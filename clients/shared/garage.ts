import type { Api } from './api.ts';
import type { Action } from './features.ts';
import { normalizedModelName } from './moto-visuals.ts';

export type Bike = { id: string; plate: string; make: string; model: string; odometer_km: number; model_year?: number | null };
export type CatalogModel = { make: string; model: string; segment?: string; oil_interval_km?: number };
export const otherModel = 'Otro modelo';
export type Workshop = { id: string; name: string };
export type BikeInsights = {
  tco?: { tco_cop: number };
  recommendation?: { next_maintenance_date: string; expected_cost_cop: number; source?: string; model_reference?: string | null; recommended_km_interval?: number };
};

export async function loadBikeInsights(api: Api, bike: string): Promise<BikeInsights> {
  const path = '/api/analytics/motorcycles/' + encodeURIComponent(bike);
  const [tco, recommendation] = await Promise.all([
    api<BikeInsights['tco']>(path + '/tco').catch(() => undefined),
    api<BikeInsights['recommendation']>(path + '/recommendation').catch(() => undefined),
  ]);
  return { tco, recommendation };
}

export const shortcuts = [
  { id: 'fuel', action: 'event', label: 'Registrar tanqueo', values: { kind: 'EXPENSE', category: 'combustible', description: 'Tanqueo' } },
  { id: 'oil', action: 'event', label: 'Cambio de aceite', values: { kind: 'MAINTENANCE', category: 'preventivo', description: 'Cambio de aceite' } },
  { id: 'distance', action: 'odo', label: 'Actualizar km', values: {} },
] as const;

export function fixedContext(name: string, defaults: Record<string, string>) {
  return (name === 'motorcycleId' || name === 'workshopId') && Boolean(defaults[name]);
}

export function catalogChoices(catalog: CatalogModel[], make: string) {
  return {
    makes: [...new Set(catalog.map(item => item.make)), otherModel],
    models: [...catalog.filter(item => item.make === make).map(item => item.model), otherModel],
  };
}

export function recommendationSource(value?: Pick<NonNullable<BikeInsights['recommendation']>, 'source' | 'model_reference'>) {
  if (value?.source === 'ml_random_forest') {
    return 'IA personalizada';
  }
  if (value?.source === 'catalog_baseline') {
    return value.model_reference ? 'Referencia fabricante · estimación MotoSys' : 'Referencia general MotoSys';
  }
  return '';
}

export function missingContext(action: Action, values: Record<string, string>) {
  if (action.fields?.some(field => field.name === 'motorcycleId') && !values.motorcycleId) {
    return 'Selecciona o indica una motocicleta.';
  }
  const requiresWorkshop = action.id === 'role'
    ? values.role === 'WORKSHOP_ADMIN'
    : action.fields?.some(field => field.name === 'workshopId' && !field.optional);
  if (requiresWorkshop && !values.workshopId) {
    return 'Selecciona o indica un taller.';
  }
  return '';
}

export function operationValues(action: Action, values: Record<string, string>) {
  if (action.id === 'part' && values.partType !== 'Otra pieza') {
    return { ...values, partName: '' };
  }
  return action.id === 'role' && values.role !== 'WORKSHOP_ADMIN' ? { ...values, workshopId: '' } : values;
}

export function findCatalogModel(catalog: CatalogModel[], bike?: Pick<Bike, 'make' | 'model'>) {
  if (!bike) return undefined;
  const make = normalizedModelName(bike.make);
  const model = normalizedModelName(bike.model);
  if (!make || !model) return undefined;
  return catalog.find(item => normalizedModelName(item.make) === make && normalizedModelName(item.model) === model);
}

export function oilReviewSuggestion(catalog: CatalogModel[], bike?: Bike) {
  return findCatalogModel(catalog, bike)?.oil_interval_km;
}

const number = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const date = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const pesos = (value: number) => '$ ' + number.format(value) + ' COP';
export const distance = (value: number) => number.format(value) + ' km';

export function readableDate(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : date.format(parsed);
}

const labels: Record<string, string> = {
  plate: 'Placa', make: 'Marca', model: 'Modelo', year: 'Año', odometer_km: 'Odómetro', kilometers: 'Kilómetros',
  kind: 'Tipo', occurred_at: 'Fecha', due_at: 'Vencimiento', description: 'Descripción', category: 'Categoría',
  amount_cop: 'Importe', total_cop: 'Total', tco_cop: 'Costo acumulado', expenses_cop: 'Gastos',
  maintenance_cop: 'Mantenimiento', next_maintenance_date: 'Fecha estimada', expected_cost_cop: 'Costo estimado',
  source: 'Origen', model_reference: 'Modelo de referencia', recommended_km_interval: 'Intervalo orientativo',
  events: 'Eventos', preventive: 'Preventivos', corrective: 'Correctivos', unclassified: 'Sin clasificar',
  file_name: 'Archivo', size: 'Tamaño', created_at: 'Fecha de subida',
  name: 'Nombre', title: 'Título', message: 'Mensaje', month: 'Mes', bucket: 'Grupo',
  part_label: 'Pieza', part_position: 'Posición',
  model_year: 'Año del modelo', neighborhood: 'Barrio', city: 'Ciudad', address: 'Dirección',
  manufacturer: 'Fabricante', warranty: 'Garantía', origin: 'Origen', availability: 'Disponibilidad',
  stock_updated_at: 'Stock actualizado', reviewed_at: 'Fecha de revisión', requested_brand: 'Marca solicitada',
  verified_brand: 'Marca acreditada', application_note: 'Nota privada', evidence: 'Fuente de verificación',
  phone: 'Teléfono', whatsapp: 'WhatsApp', sku: 'SKU', latitude: 'Latitud', longitude: 'Longitud',
};

type ResultField = { key: string; label: string; value: string; badge?: string };

function readableSize(value: number): string {
  const amount = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });
  if (value >= 1024 * 1024) return amount.format(value / (1024 * 1024)) + ' MiB';
  if (value >= 1024) return amount.format(value / 1024) + ' KiB';
  return amount.format(value) + ' B';
}

function displayValue(name: string, value: unknown, reference: unknown): string {
  if (value == null) {
    return '—';
  }
  if (typeof value === 'boolean') {
    return value ? 'Sí' : 'No';
  }
  if (name === 'size' && typeof value === 'number') return readableSize(value);
  if (['availability', 'origin', 'status'].includes(name) && typeof value === 'string') {
    return optionLabel(value);
  }
  if (name === 'source' && typeof value === 'string') {
    return recommendationSource({ source: value, model_reference: String(reference ?? '') }) || value;
  }
  if (name.endsWith('_cop') && Number.isFinite(Number(value))) {
    return pesos(Number(value));
  }
  if (typeof value === 'number' && ['odometer_km', 'kilometers', 'recommended_km_interval'].includes(name)) {
    return distance(value);
  }
  return displayText(value);
}

function displayText(value: unknown): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) ? readableDate(value) : String(value);
}

function describeField(key: string, item: unknown, prefix: string, reference: unknown): ResultField[] {
  const name = key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase());
  if (['id', 'motorcycle_id', 'workshop_id', 'owner_id', 'user_id', 'file_hash', 'random_state'].includes(name) ||
      ((name === 'plate' || name === 'message' || name === 'due_at' || name === 'kilometers') && item == null)) {
    return [];
  }
  const path = prefix + '/' + key;
  const label = labels[name] ?? name.replaceAll('_', ' ');
  if (item && typeof item === 'object') {
    return resultFields(item, path);
  }
  if (name === 'kind' && (item === 'MAINTENANCE' || item === 'EXPENSE')) {
    return [{ key: path, label, value: item === 'MAINTENANCE' ? 'Mantenimiento' : 'Gasto', badge: item }];
  }
  if (name === 'kind' && item === 'PART_REVIEW') {
    return [{ key: path, label, value: 'Revisión de pieza' }];
  }
  return [{ key: path, label, value: displayValue(name, item, reference) }];
}

export function resultFields(value: unknown, prefix = ''): ResultField[] {
  if (value == null) {
    return [];
  }
  if (typeof value !== 'object') {
    return [{ key: prefix, label: '', value: String(value) }];
  }
  const record = value as Record<string, unknown>;
  return Object.entries(record).flatMap(([key, item]) => describeField(key, item, prefix, record.model_reference));
}

export function showRegistrationField(name: string, make: string, model: string) {
  if (name === 'make') {
    return make === otherModel;
  }
  if (name === 'model') {
    return make === otherModel || model === otherModel;
  }
  return true;
}

export function availability(settled: boolean) {
  return settled ? 'No disponible' : 'Consultando…';
}

export function predictionStatus(settled: boolean) {
  return settled ? 'Estimación no disponible' : 'Consultando…';
}

const optionLabels: Record<string, string> = {
  MAINTENANCE: 'Mantenimiento',
  EXPENSE: 'Gasto',
  category: 'Categoría',
  make: 'Marca',
  workshop: 'Taller',
  RIDER: 'Motociclista',
  WORKSHOP_ADMIN: 'Administrador de taller',
  SUPER_ADMIN: 'Superadministrador',
  ORIGINAL: 'Original declarado por el taller',
  COMPATIBLE: 'Alternativo compatible',
  UNVERIFIED: 'Origen sin verificar',
  IN_STOCK: 'Disponible', ON_ORDER: 'Por encargo', OUT_OF_STOCK: 'Sin stock',
  APPROVE: 'Aprobar publicación', UNPUBLISH: 'Retirar del directorio',
  APPROVED: 'Publicado', PENDING: 'Pendiente', UNPUBLISHED: 'Retirado',
};

export function canAutoRun(action: Action, defaults: Record<string, string>): boolean {
  if (action.method || action.binary) {
    return false;
  }
  const fields = action.fields ?? [];
  return fields.every(field => field.optional || fixedContext(field.name, defaults));
}

export function optionLabel(value: string) {
  return optionLabels[value] ?? value;
}

export function colombianDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return [fields.year, fields.month, fields.day].join('-');
}

export function documentDownload(motorcycle: string, record: unknown) {
  if (!motorcycle || !record || typeof record !== 'object') {
    return '';
  }
  const item = record as Record<string, unknown>;
  if ((typeof item.fileHash !== 'string' && typeof item.fileName !== 'string') || typeof item.id !== 'string') {
    return '';
  }
  return '/api/notify/documents/' + encodeURIComponent(motorcycle) + '/' + encodeURIComponent(item.id);
}

export function documentName(record: unknown) {
  if (!record || typeof record !== 'object' || !('fileName' in record) || typeof record.fileName !== 'string') {
    return 'documento.bin';
  }
  const name = record.fileName.trim();
  return name && !/[/\\:\u0000-\u001f]/.test(name) && name !== '.' && name !== '..' ? name : 'documento.bin';
}

export function shiftMonth(month: string, offset: number) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function monthTitle(month: string) {
  return new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', month: 'long', year: 'numeric' })
    .format(new Date(month + '-01'));
}

export async function monthlyExpenses(api: Api, month: string) {
  const params = new URLSearchParams({
    dimension: 'category', kind: 'EXPENSE', since: month + '-01', until: shiftMonth(month, 1) + '-01',
  });
  const rows = await api<{ bucket: string; total_cop: number }[]>('/api/analytics/monthly?' + params);
  return rows.map(row => ({ category: row.bucket, amount: row.total_cop }))
    .sort((a, b) => b.amount - a.amount);
}
