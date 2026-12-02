import type { Account } from './api.ts';

export type Field = {
  name: string;
  label: string;
  type?: 'number' | 'decimal' | 'date' | 'file' | 'password' | 'email';
  optional?: boolean;
  options?: string[];
};

export type Action = {
  id: string;
  label: string;
  path: string;
  method?: string;
  fields?: Field[];
  binary?: string;
  event?: boolean;
};

const f = (name: string, label: string, type?: Field['type'], optional?: boolean): Field => ({
  name,
  label,
  type,
  optional,
});
const select = (name: string, label: string, options: string[], optional = false): Field => ({ name, label, options, optional });
const moto = f('motorcycleId', 'ID de motocicleta');
const shop = f('workshopId', 'ID de taller');
const details = [f('plate', 'Placa'), f('make', 'Marca'), f('model', 'Modelo'), f('modelYear', 'Año del modelo', 'number', true)];
const brands = ['Yamaha', 'Bajaj', 'Honda'];
const availability = select('availability', 'Disponibilidad', ['IN_STOCK', 'ON_ORDER', 'OUT_OF_STOCK']);
const workshopPath = '/api/core/workshops/{workshopId}';

export const panels = [
  {
    id: 'vehicles',
    label: 'Motocicletas',
    actions: [
      { id: 'motos', label: 'Mis motocicletas', path: '/api/core/motorcycles' },
      { id: 'create', label: 'Registrar motocicleta', path: '/api/core/motorcycles', method: 'POST', fields: details },
      { id: 'edit', label: 'Editar motocicleta', path: '/api/core/motorcycles/{motorcycleId}', method: 'PATCH', fields: [moto, ...details] },
      { id: 'delete', label: 'Eliminar motocicleta', path: '/api/core/motorcycles/{motorcycleId}', method: 'DELETE', fields: [moto] },
      { id: 'odo', label: 'Actualizar odómetro', path: '/api/core/motorcycles/{motorcycleId}/odometer', method: 'PATCH', fields: [moto, f('kilometers', 'Kilómetros', 'number')] },
      { id: 'history', label: 'Consultar historial', path: '/api/core/motorcycles/{motorcycleId}/events', fields: [moto] },
      {
        id: 'part', label: 'Registrar cambio de pieza', path: '/api/core/motorcycles/{motorcycleId}/events',
        method: 'POST', event: true,
        fields: [
          moto, select('partType', 'Pieza o consumible', ['Llanta', 'Frenos', 'Kit de arrastre', 'Batería', 'Aceite', 'Otra pieza']),
          f('partName', 'Nombre de la pieza', undefined, true),
          select('partPosition', 'Posición', ['General', 'Delantera', 'Trasera']),
          f('description', 'Descripción', undefined, true), f('amountCop', 'Importe COP', 'number'),
          f('occurredAt', 'Fecha del cambio', 'date'), f('reviewDueAt', 'Revisar el día', 'date', true),
          f('reviewKilometers', 'Revisar cuando el odómetro marque (km)', 'number', true),
        ],
      },
      {
        id: 'event',
        label: 'Registrar gasto o mantenimiento',
        path: '/api/core/motorcycles/{motorcycleId}/events',
        method: 'POST',
        event: true,
        fields: [
          moto,
          select('kind', 'Tipo', ['MAINTENANCE', 'EXPENSE']),
          f('category', 'Categoría'),
          f('description', 'Descripción'),
          f('amountCop', 'Importe COP', 'number'),
          f('occurredAt', 'Fecha', 'date'),
        ],
      },
    ],
  },
  {
    id: 'documents',
    label: 'Documentos y alertas',
    actions: [
      { id: 'docs', label: 'Consultar documentos', path: '/api/notify/documents/{motorcycleId}', fields: [moto] },
      { id: 'upload', label: 'Subir documento', path: '/api/notify/documents/{motorcycleId}', method: 'POST', fields: [moto, f('file', 'Archivo', 'file')] },
      { id: 'notifications', label: 'Notificaciones', path: '/api/notify/notifications' },
      { id: 'reminders', label: 'Recordatorios', path: '/api/notify/reminders' },
      { id: 'remind', label: 'Crear recordatorio', path: '/api/notify/reminders', method: 'POST', fields: [moto, f('dueAt', 'Vencimiento', 'date', true), f('kilometers', 'Kilómetros', 'number', true)] },
      ...['csv', 'pdf'].map(format => ({
        id: 'report-' + format,
        label: 'Descargar historial ' + format.toUpperCase(),
        path: '/api/notify/reports/motorcycles/{motorcycleId}/' + format,
        fields: [moto],
        binary: 'historial.' + format,
      })),
    ],
  },
  {
    id: 'analytics',
    label: 'Analítica',
    actions: [
      ...[['tco', 'Costo registrado'], ['maintenance', 'Preventivos y correctivos'], ['recommendation', 'Próximo mantenimiento']].map(
        ([slug, label]) => ({ id: slug, label, path: '/api/analytics/motorcycles/{motorcycleId}/' + slug, fields: [moto] }),
      ),
      {
        id: 'monthly',
        label: 'Gastos mensuales',
        path: '/api/analytics/monthly',
        fields: [
          select('dimension', 'Agrupar por', ['category', 'make', 'workshop']),
          f('since', 'Desde', 'date', true),
          f('until', 'Hasta (excluido)', 'date', true),
        ],
      },
    ],
  },
  {
    id: 'directory', label: 'Buscar talleres', actions: [],
  },
  {
    id: 'workshop',
    label: 'Taller y facturas',
    actions: [
      { id: 'shops', label: 'Consultar talleres', path: '/api/core/workshops' },
      { id: 'shop-add', label: 'Crear taller', path: '/api/core/workshops', method: 'POST', fields: [f('name', 'Nombre'), f('documentId', 'Documento')] },
      { id: 'shop-profile', label: 'Consultar ficha y estado', path: workshopPath + '/directory', fields: [shop] },
      {
        id: 'shop-profile-save', label: 'Guardar ficha y solicitar publicación', path: workshopPath + '/directory', method: 'PATCH',
        fields: [shop, f('city', 'Ciudad'), f('neighborhood', 'Barrio'), f('address', 'Dirección pública'),
          f('phone', 'Teléfono con código de país (+57…)', undefined, true),
          f('whatsapp', 'WhatsApp con código de país (+57…)', undefined, true),
          f('latitude', 'Latitud del taller', 'decimal', true), f('longitude', 'Longitud del taller', 'decimal', true),
          select('requestedBrand', 'Solicitar acreditación de marca', brands, true),
          f('applicationNote', 'Nota privada para revisión', undefined, true)],
      },
      { id: 'shop-inventory', label: 'Consultar inventario publicado', path: workshopPath + '/inventory', fields: [shop] },
      {
        id: 'shop-listing', label: 'Guardar repuesto', path: workshopPath + '/inventory', method: 'PATCH',
        fields: [shop, f('sku', 'SKU'), f('name', 'Nombre del repuesto'), f('manufacturer', 'Fabricante'),
          select('origin', 'Origen', ['ORIGINAL', 'COMPATIBLE', 'UNVERIFIED']), availability,
          f('warranty', 'Garantía ofrecida', undefined, true),
          f('compatibility', 'Compatibilidad (Marca | Modelo | Año; …)')],
      },
      {
        id: 'shop-stock', label: 'Actualizar disponibilidad', path: workshopPath + '/stock', method: 'PATCH',
        fields: [shop, f('sku', 'SKU'), availability],
      },
      { id: 'products', label: 'Consultar catálogo', path: '/api/core/workshops/{workshopId}/products', fields: [shop] },
      { id: 'sku', label: 'Registrar producto', path: '/api/core/workshops/{workshopId}/products', method: 'POST', fields: [shop, f('sku', 'SKU'), f('name', 'Nombre')] },
      { id: 'invoices', label: 'Consultar facturas', path: '/api/core/workshops/{workshopId}/invoices', fields: [shop] },
      {
        id: 'invoice',
        label: 'Emitir factura',
        path: '/api/core/workshops/{workshopId}/invoices',
        method: 'POST',
        fields: [shop, moto, f('series', 'Serie'), f('invoiceNumber', 'Número de factura', 'number'), f('amountCop', 'Importe COP', 'number')],
      },
    ],
  },
  {
    id: 'admin',
    label: 'Administración',
    actions: [
      { id: 'directory-inbox', label: 'Solicitudes del directorio', path: '/api/core/admin/directory' },
      {
        id: 'directory-review', label: 'Revisar publicación del taller',
        path: '/api/core/admin/directory/{workshopId}', method: 'PATCH',
        fields: [shop, select('decision', 'Decisión', ['APPROVE', 'UNPUBLISH']),
          select('brand', 'Marca verificada', brands, true), f('evidence', 'Fuente privada de verificación', undefined, true)],
      },
      {
        id: 'role',
        label: 'Asignar rol',
        path: '/api/core/admin/users/{userId}/role',
        method: 'PATCH',
        fields: [f('userId', 'ID de cuenta'), select('role', 'Rol', ['RIDER', 'WORKSHOP_ADMIN', 'SUPER_ADMIN']), f('workshopId', 'ID de taller', undefined, true)],
      },
      { id: 'cache', label: 'Métricas Redis', path: '/api/core/admin/cache-metrics' },
      { id: 'audit', label: 'Auditoría Cassandra', path: '/api/core/admin/audit', fields: [f('day', 'Día UTC', 'date', true)] },
    ],
  },
] satisfies { id: string; label: string; actions: Action[] }[];

export function accountPanels(account: Account) {
  return panels
    .filter(p => (p.id !== 'workshop' || account.role !== 'RIDER') && (p.id !== 'admin' || account.role === 'SUPER_ADMIN'))
    .map(p => ({
      ...p,
      actions: (p.actions as Action[]).filter(
        a => !(account.role === 'WORKSHOP_ADMIN' && ['create', 'delete', 'shop-add'].includes(a.id)),
      ),
    }));
}

const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function validateTypedValue(field: Field, raw: string): string | undefined {
  if (field.type === 'decimal' && (!/^-?\d+(?:[.,]\d+)?$/.test(raw) || !Number.isFinite(Number(raw.replace(',', '.'))))) {
    return 'Escribe un número válido.';
  }
  if (field.type === 'number' && (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))) {
    return 'Escribe un entero válido.';
  }
  if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return 'Usa el formato AAAA-MM-DD.';
  }
  return undefined;
}

function toTypedBodyValue(field: Field, raw: string): unknown {
  if (field.type === 'decimal') {
    return Number(raw.replace(',', '.'));
  }
  if (field.type === 'number') {
    return Number(raw);
  }
  if (field.type === 'date') {
    return raw + 'T12:00:00.000Z';
  }
  return raw;
}

function processField(
  field: Field,
  action: Action,
  values: Record<string, string>,
  file: FormData | undefined,
  state: { path: string; query: URLSearchParams; body: Record<string, unknown>; errors: Record<string, string> },
) {
  if (field.type === 'file') {
    if (!file) {
      state.errors[field.name] = 'Selecciona un archivo.';
    }
    return;
  }

  const value = values[field.name] ?? '';
  const raw = field.type === 'password' ? value : value.trim();
  if (!raw) {
    if (!field.optional) {
      state.errors[field.name] = 'Completa este campo.';
    }
    return;
  }

  const formatError = validateTypedValue(field, raw);
  if (formatError) {
    state.errors[field.name] = formatError;
    return;
  }

  const placeholder = '{' + field.name + '}';
  if (state.path.includes(placeholder)) {
    if (!UUID_PATTERN.test(raw)) {
      state.errors[field.name] = 'Escribe un ID válido.';
    }
    state.path = state.path.replace(placeholder, encodeURIComponent(raw));
  } else if (!action.method) {
    state.query.set(field.name, raw);
  } else {
    state.body[field.name] = field.name === 'reviewDueAt' ? raw + 'T05:00:00.000Z' : toTypedBodyValue(field, raw);
  }
}

function resolveRequestBody(action: Action, body: Record<string, unknown>, file?: FormData) {
  if (file) {
    return file;
  }
  if (!action.method || action.method === 'DELETE') {
    return undefined;
  }
  return body;
}

function preparePart(body: Record<string, unknown>, errors: Record<string, string>) {
  const { partType, partName, partPosition, reviewDueAt, reviewKilometers } = body;
  if (partType === 'Otra pieza' && !partName) {
    errors.partName = 'Escribe el nombre de la pieza.';
  }
  if (typeof partName === 'string' && partName.length > 60) {
    errors.partName = 'Usa hasta 60 caracteres.';
  }
  if (typeof reviewDueAt === 'string' && (new Date(reviewDueAt).toString() === 'Invalid Date'
    || new Date(reviewDueAt).toISOString() !== reviewDueAt || reviewDueAt <= String(body.occurredAt))) {
    errors.reviewDueAt = 'Elige una fecha válida posterior al cambio.';
  }
  if (typeof reviewKilometers === 'number' && (reviewKilometers <= 0 || reviewKilometers > 2147483647)) {
    errors.reviewKilometers = 'Indica una lectura de odómetro válida.';
  }
  body.kind = 'MAINTENANCE';
  body.category = 'preventivo';
  body.description ||= 'Cambio de ' + String(partName || partType)
    + (partPosition === 'General' ? '' : ' · ' + String(partPosition).toLowerCase());
}

export function prepare(action: Action, values: Record<string, string>, file?: FormData) {
  const state = {
    path: action.path,
    query: new URLSearchParams(),
    body: {} as Record<string, unknown>,
    errors: {} as Record<string, string>,
  };

  for (const field of action.fields ?? []) {
    processField(field, action, values, file, state);
  }

  if (action.id === 'remind' && !state.body.dueAt && state.body.kilometers === undefined) {
    state.errors.dueAt = 'Elige fecha o kilometraje.';
  }
  if (action.id === 'part') preparePart(state.body, state.errors);

  const suffix = state.query.toString();
  return {
    errors: state.errors,
    path: state.path + (suffix ? '?' + suffix : ''),
    body: resolveRequestBody(action, state.body, file),
  };
}
