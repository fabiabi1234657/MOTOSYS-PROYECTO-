import { test } from 'node:test';
import assert from 'node:assert/strict';
import { panels, prepare } from '../../shared/features.ts';
import { colombianDate, documentDownload, documentName, monthlyExpenses, shiftMonth, canAutoRun, optionLabel, loadBikeInsights, missingContext, operationValues, resultFields, shortcuts } from '../../shared/garage.ts';

const motorcycleId = '12345678-1234-4321-9876-123456789abc';
const workshopId = '02345678-1234-4321-9876-123456789abc';

test('manual model formatting preserves the catalog segment and oil interval', async () => {
  const { findCatalogModel, oilReviewSuggestion } = await import('../../shared/garage.ts');
  const catalog = [{ make: 'Yamaha', model: 'NMAX 155', segment: 'scooter', oil_interval_km: 4000 }];
  const bike = { id: motorcycleId, plate: 'ABC12D', make: ' yamaha ', model: 'Nmax-155', odometer_km: 0 };
  assert.equal(findCatalogModel(catalog, bike)?.segment, 'scooter');
  assert.equal(oilReviewSuggestion(catalog, bike), 4000);
  assert.equal(oilReviewSuggestion(catalog, { ...bike, make: 'Honda' }), undefined);
});

test('part review travels with the maintenance event and validates its limits', () => {
  const action = panels[0].actions.find(item => item.id === 'part');
  const values = { motorcycleId, partType: 'Llanta', partPosition: 'Trasera', amountCop: '95000',
    occurredAt: '2026-01-12', reviewDueAt: '2026-02-12', reviewKilometers: '12000' };
  const request = prepare(action, values);
  assert.deepEqual(request.errors, {});
  assert.equal(request.body.kind, 'MAINTENANCE');
  assert.equal(request.body.reviewDueAt, '2026-02-12T05:00:00.000Z');
  assert.equal(request.body.reviewKilometers, 12000);
  assert.match(prepare(action, { ...values, reviewDueAt: '2026-02-30' }).errors.reviewDueAt, /fecha válida/);
  assert.ok(prepare(action, { ...values, partType: 'Otra pieza' }).errors.partName);
});

test('quick actions use the active motorcycle and produce valid event requests', () => {
  for (const item of shortcuts.filter(shortcut => shortcut.action === 'event')) {
    const event = panels[0].actions.find(action => action.id === item.action);
    const values = { ...item.values, motorcycleId, amountCop: '95000', occurredAt: '2026-01-12' };
    const request = prepare(event, values);
    assert.equal(missingContext(event, values), '');
    assert.equal(missingContext(event, { ...values, motorcycleId: '' }), 'Selecciona o indica una motocicleta.');
    assert.deepEqual(request.errors, {});
    assert.equal(request.path, '/api/core/motorcycles/' + motorcycleId + '/events');
    assert.deepEqual(request.body, { ...item.values, amountCop: 95000, occurredAt: '2026-01-12T12:00:00.000Z' });
  }
});

test('role assignment only sends workshop scope for a workshop administrator', () => {
  const action = panels.find(panel => panel.id === 'admin').actions.find(item => item.id === 'role');
  const promoted = { userId: motorcycleId, role: 'WORKSHOP_ADMIN', workshopId };
  assert.equal(missingContext(action, { ...promoted, workshopId: '' }), 'Selecciona o indica un taller.');
  assert.deepEqual(prepare(action, operationValues(action, promoted)).body, { role: 'WORKSHOP_ADMIN', workshopId });
  assert.deepEqual(prepare(action, operationValues(action, { ...promoted, role: 'RIDER' })).body, { role: 'RIDER' });
});

test('summary preserves zero costs when predictions are unavailable', async () => {
  const paths = [];
  const insights = await loadBikeInsights(async path => {
    paths.push(path);
    if (path.endsWith('/recommendation')) throw new Error('Falta historial');
    return { tco_cop: 0 };
  }, motorcycleId);
  assert.deepEqual(insights, { tco: { tco_cop: 0 }, recommendation: undefined });
  assert.ok(paths.every(path => path.startsWith('/api/analytics/motorcycles/' + motorcycleId)));
});

test('results format currency, dates and labels without displaying vehicle scope UUIDs', () => {
  const fields = resultFields({ motorcycle_id: motorcycleId, workshopId, amountCop: 95000, occurred_at: '2026-01-12', kind: 'MAINTENANCE' });
  assert.equal(fields.length, 3);
  assert.equal(fields[0].value, '$ 95.000 COP');
  assert.match(fields[1].value, /^12 (?:de )?ene\.? (?:de )?2026$/);
  assert.equal(fields[2].value, 'Mantenimiento');
  assert.equal(fields.at(-1).badge, 'MAINTENANCE');
});

test('automatic reads exclude writes, downloads and missing required fields', () => {
  const lookup = (panelId, actionId) => panels.find(panel => panel.id === panelId).actions.find(action => action.id === actionId);
  assert.equal(canAutoRun(lookup('vehicles', 'motos'), {}), true);
  assert.equal(canAutoRun(lookup('vehicles', 'history'), {}), false);
  assert.equal(canAutoRun(lookup('vehicles', 'history'), { motorcycleId }), true);
  assert.equal(canAutoRun(lookup('analytics', 'monthly'), { motorcycleId }), false);
  assert.equal(canAutoRun(lookup('vehicles', 'odo'), { motorcycleId }), false);
  assert.equal(canAutoRun(lookup('documents', 'report-pdf'), { motorcycleId }), false);
  assert.equal(canAutoRun(lookup('admin', 'audit'), {}), true);
});

test('Spanish option labels preserve unknown options', () => {
  assert.equal(optionLabel('MAINTENANCE'), 'Mantenimiento');
  assert.equal(optionLabel('workshop'), 'Taller');
  assert.equal(optionLabel('WORKSHOP_ADMIN'), 'Administrador de taller');
  assert.equal(optionLabel('otro'), 'otro');
});

test('the default business date stays on the Colombian day after UTC midnight', () => {
  assert.equal(colombianDate(new Date('2026-12-02T00:30:00Z')), '2026-12-01');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});

test('document cards derive a scoped download URL without exposing the ID', () => {
  const document = { id: 'archivo', fileHash: 'abc' };
  assert.equal(documentDownload(motorcycleId, document), '/api/notify/documents/' + motorcycleId + '/archivo');
  assert.equal(documentDownload('', document), '');
  assert.equal(documentDownload(motorcycleId, { id: 'una-moto' }), '');
});

test('monthly chart queries scoped expense rows and sorts categories by amount', async () => {
  const rows = await monthlyExpenses(async path => {
    const query = new URL(path, 'https://motosys.example.invalid').searchParams;
    assert.equal(query.get('kind'), 'EXPENSE');
    assert.equal(query.get('since'), '2026-12-01');
    assert.equal(query.get('until'), '2027-01-01');
    return [{ bucket: 'otros', total_cop: 100 }, { bucket: 'combustible', total_cop: 300 }];
  }, '2026-12');
  assert.deepEqual(rows.map(row => row.category), ['combustible', 'otros']);
});

test('document cards show the original name and size while hiding the hash', () => {
  const record = { id: 'prueba', fileName: 'Póliza 2026.pdf', fileHash: 'interno', size: 2048, createdAt: '2026-12-02T17:00:00Z' };
  assert.equal(documentName(record), 'Póliza 2026.pdf');
  assert.equal(documentName({ fileName: '../foto.jpg' }), 'documento.bin');
  assert.equal(documentName({ fileHash: 'legacy' }), 'documento.bin');
  assert.equal(documentDownload(motorcycleId, { id: 'prueba', fileName: record.fileName }), '/api/notify/documents/' + motorcycleId + '/prueba');
  const fields = resultFields(record);
  assert.equal(fields.some(field => field.value === 'interno'), false);
  assert.equal(fields.find(field => field.label === 'Tamaño')?.value, '2 KiB');
});
