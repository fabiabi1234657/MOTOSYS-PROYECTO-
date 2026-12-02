import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { performance } from 'node:perf_hooks';
import pg from 'pg';

const attempts = 1000;
const sources = 100;
const workers = 4;
const batch = 'load-' + randomBytes(8).toString('hex');
const password = randomBytes(24).toString('base64url');

function register(index, source) {
  const body = JSON.stringify({ email: batch + '-' + index + '@example.invalid', password });
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: 3000, path: '/auth/register', method: 'POST',
      localAddress: '127.0.0.' + (source + 2),
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      agent: false, timeout: 15000,
    }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
      response.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Tiempo de espera agotado')));
    req.on('error', reject);
    req.end(body);
  });
}

async function recordAttempts() {
  const statuses = {};
  let next = 0;
  async function worker() {
    while (next < attempts) {
      const index = next++;
      const status = await register(index, index % sources).catch(() => 'transport_error');
      statuses[status] = (statuses[status] ?? 0) + 1;
    }
  }
  await Promise.all(Array.from({ length: workers }, worker));
  return statuses;
}

async function countStored() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const result = await db.query(
      'SELECT count(*)::int AS total, count(DISTINCT email)::int AS unique FROM users WHERE email LIKE $1',
      [batch + '-%@example.invalid'],
    );
    return result.rows[0];
  } finally {
    await db.end();
  }
}

const start = performance.now();
const statuses = await recordAttempts();
const elapsed_seconds = Number(((performance.now() - start) / 1000).toFixed(2));
const control_11th = await register(attempts, 0);
const stored = await countStored();
console.log(JSON.stringify({ attempts, sources, workers, statuses, stored, control_11th, elapsed_seconds }, null, 2));
if (statuses[201] !== attempts || stored.total !== attempts || stored.unique !== attempts || control_11th !== 429) {
  process.exitCode = 1;
}
