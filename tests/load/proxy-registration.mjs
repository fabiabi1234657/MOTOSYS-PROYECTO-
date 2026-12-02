import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';

const ca = readFileSync('/checks/localhost.crt');
const batch = randomBytes(8).toString('hex');
const password = randomBytes(24).toString('base64url');
const count = Number(process.env.ATTEMPTS ?? '1');
const proxyOrigin = 'https://proxy:8443';

function resourceId(value) {
  assert.equal(typeof value, 'string');
  assert.match(value, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  return value;
}

function send(path, method = 'GET', data, headers = {}) {
  const url = new URL(path, proxyOrigin);
  assert.equal(url.origin, proxyOrigin);
  assert.match(url.pathname, /^\/api\/(core|notify|analytics)\//);
  const pathname = url.pathname.split('/').map(segment => encodeURIComponent(decodeURIComponent(segment))).join('/');
  const query = url.searchParams.toString();
  const body = Buffer.isBuffer(data) ? data : data === undefined ? '' : JSON.stringify(data);
  return new Promise((resolve, reject) => {
    const outgoing = request({
      host: 'proxy', port: 8443, servername: 'localhost', ca,
      path: pathname + (query ? '?' + query : ''), method, timeout: 10000,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers },
    }, response => {
      response.setEncoding('utf8');
      let payload = '';
      response.on('data', chunk => { payload += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, payload }));
      response.on('error', reject);
    });
    outgoing.on('timeout', () => outgoing.destroy(new Error('Tiempo de espera agotado')));
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

function credentials(index) {
  return { email: 'proxy-' + batch + '-' + index + '@example.invalid', password };
}

async function verifyDocuments(headers, motorcycle) {
  const documents = '/api/notify/documents/' + motorcycle;
  const boundary = 'motosys-test-' + batch;
  async function upload(index) {
    const content = String(index).padEnd(2_097_152, 'x');
    const form = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="prueba.txt"\r\n'
      + 'Content-Type: text/plain\r\n\r\n' + content + '\r\n--' + boundary + '--\r\n');
    const response = await send(documents, 'POST', form, { ...headers, 'content-type': 'multipart/form-data; boundary=' + boundary });
    assert.equal(response.status, 201);
    return { file: JSON.parse(response.payload), content };
  }
  const [{ file, content }] = await Promise.all([0, 1, 2, 3].map(upload));
  const list = await send(documents, 'GET', undefined, headers);
  assert.equal(list.status, 200);
  assert.ok(JSON.parse(list.payload).some(item => item.id === file.id));
  const download = documents + '/' + resourceId(file.id);
  const downloaded = await send(download, 'GET', undefined, headers);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.payload, content);
  console.log('Documentos por HTTPS: cuatro archivos de 2 MiB simultáneos y descarga idéntica.');

  const report = '/api/notify/reports/motorcycles/' + motorcycle + '/pdf';
  for (let batchIndex = 0; batchIndex < 30; batchIndex++) {
    const results = await Promise.all([documents, download, report, '/api/notify/reminders'].map(path =>
      send(path, 'GET', undefined, headers)));
    assert.ok(results.every(result => result.status === 200), 'Un servicio Java devolvió un error');
  }
  console.log('Java: 120 consultas HTTPS correctas, con cuatro simultáneas.');
}

async function verifyMonthlyExpenses(headers, events, expense) {
  const service = { ...expense, kind: 'MAINTENANCE', category: 'preventivo', amountCop: 65000 };
  assert.equal((await send(events, 'POST', service, { ...headers, 'idempotency-key': batch + '-service' })).status, 201);
  const path = '/api/analytics/monthly?dimension=category&since=2026-12-01&until=2027-01-01';
  const expected = [{ month: '2026-12-01', bucket: 'combustible', total_cop: 35000, events: 1 }];
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    const all = await send(path, 'GET', undefined, headers);
    assert.equal(all.status, 200);
    if (JSON.parse(all.payload).length === 2) {
      ready = true;
      break;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.ok(ready, 'No se proyectaron ambos eventos a ClickHouse');
  const filtered = await send(path + '&kind=EXPENSE', 'GET', undefined, headers);
  assert.equal(filtered.status, 200);
  assert.deepEqual(JSON.parse(filtered.payload), expected);
  console.log('Panel mensual HTTPS: ClickHouse devuelve el gasto y excluye el mantenimiento.');
}

async function verifyBurst(headers, events, expense) {
  const size = 20;
  const start = performance.now();
  const writes = await Promise.all(Array.from({ length: size }, (_, index) =>
    send(events, 'POST', { ...expense, category: 'sincronización' },
      { ...headers, 'idempotency-key': batch + '-burst-' + index })));
  assert.ok(writes.every(result => result.status === 201));
  const path = '/api/analytics/monthly?dimension=category&kind=EXPENSE&since=2026-12-01&until=2027-01-01';
  while (performance.now() - start < 10000) {
    const result = await send(path, 'GET', undefined, headers);
    assert.equal(result.status, 200);
    const row = JSON.parse(result.payload).find(item => item.bucket === 'sincronización');
    if (row?.events === size) {
      console.log('ClickHouse: 20 eventos proyectados en ' + ((performance.now() - start) / 1000).toFixed(2) + ' s.');
      if (process.env.CHECK_NOTIFY === '1') {
        await verifyNotificationBurst(headers, size + 2, start);
      }
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.fail('Los 20 eventos no se proyectaron dentro de 10 segundos');
}

async function verifyNotificationBurst(headers, expected, start) {
  while (performance.now() - start < 10000) {
    const result = await send('/api/notify/notifications', 'GET', undefined, headers);
    assert.equal(result.status, 200);
    if (JSON.parse(result.payload).length === expected) {
      console.log('Java: ' + expected + ' avisos de la prueba recibidos en '
        + ((performance.now() - start) / 1000).toFixed(2) + ' s desde el inicio de la ráfaga.');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.fail('La cola de avisos no se vació dentro de 10 segundos');
}

async function verifyRecommendations(headers, motorcycle, events, expense) {
  const writes = await Promise.all(Array.from({ length: 5 }, (_, index) => send(events, 'POST', {
    ...expense, kind: 'MAINTENANCE', category: 'preventivo', amountCop: 65000,
    occurredAt: '2026-11-0' + (index + 1) + 'T12:00:00.000Z',
  }, { ...headers, 'idempotency-key': batch + '-recommendation-' + index })));
  assert.ok(writes.every(result => result.status === 201));
  const root = '/api/analytics/motorcycles/' + motorcycle;
  const deadline = performance.now() + 10000;
  while (performance.now() < deadline) {
    const maintenance = await send(root + '/maintenance', 'GET', undefined, headers);
    assert.equal(maintenance.status, 200);
    if (JSON.parse(maintenance.payload).preventive === 6) {
      const results = await Promise.all([0, 1].map(() => send(root + '/recommendation', 'GET', undefined, headers)));
      for (const result of results) {
        assert.equal(result.status, 200);
        assert.equal(JSON.parse(result.payload).source, 'ml_random_forest');
      }
      console.log('FastAPI: dos recomendaciones ML simultáneas devolvieron HTTP 200.');
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.fail('No se proyectó todo el historial de mantenimiento para probar el ML');
}

async function verifySessionAndRetry() {
  const login = await send('/api/core/auth/login', 'POST', { ...credentials(0), client: 'web' });
  assert.equal(login.status, 201);
  const cookies = login.headers['set-cookie'].map(cookie => cookie.split(';', 1)[0]);
  const csrf = cookies.find(cookie => cookie.startsWith('__Host-motosys-csrf=')).split('=')[1];
  const headers = { cookie: cookies.join('; '), 'x-csrf-token': csrf };
  const bike = await send('/api/core/motorcycles', 'POST', { plate: 'LAB12A', make: 'Honda', model: 'CB125F' }, headers);
  assert.equal(bike.status, 201);
  const motorcycle = resourceId(JSON.parse(bike.payload).id);
  const events = '/api/core/motorcycles/' + motorcycle + '/events';
  const expense = { kind: 'EXPENSE', category: 'combustible', description: 'Tanqueo de prueba',
    amountCop: 35000, occurredAt: '2026-12-01T12:00:00.000Z' };
  const eventHeaders = { ...headers, 'idempotency-key': batch };
  assert.equal((await send(events, 'POST', expense, eventHeaders)).status, 201);
  assert.equal((await send(events, 'POST', expense, eventHeaders)).status, 200);
  const history = await send(events, 'GET', undefined, headers);
  assert.equal(history.status, 200);
  assert.equal(JSON.parse(history.payload).length, 1);
  console.log('Reintento HTTPS: mismo gasto, un solo registro.');

  if (process.env.CHECK_ANALYTICS === '1') {
    await verifyMonthlyExpenses(headers, events, expense);
    await verifyBurst(headers, events, expense);
    await verifyRecommendations(headers, motorcycle, events, expense);
  }
  if (process.env.CHECK_NOTIFY === '1') {
    await verifyDocuments(headers, motorcycle);
  }
  const logout = '/api/core/auth/logout';
  assert.equal((await send(logout, 'POST', {}, headers)).status, 201);
  const retry = await send(logout, 'POST', {}, headers);
  assert.equal(retry.status, 201);
  assert.ok(retry.headers['set-cookie'].some(cookie => cookie.startsWith('__Host-motosys=;')));
  assert.equal((await send('/api/core/auth/session', 'GET', undefined, headers)).status, 401);
  console.log('Sesión revocada: el cierre limpia las cookies y la sesión sigue inválida.');
}

for (let index = 0; index < count; index++) {
  const expected = index < 10 ? 201 : 429;
  assert.equal((await send('/api/core/auth/register', 'POST', credentials(index))).status, expected);
}
console.log(count === 11 ? 'Cliente A: 10 altas y límite 429 en la siguiente.' : 'Cliente B: alta HTTPS exitosa.');
if (count === 1) {
  await verifySessionAndRetry();
}
