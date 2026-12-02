import type { Api } from './api.ts';
import type { Bike } from './garage.ts';

export type DirectoryFilters = {
  city: string; neighborhood: string; part: string; make: string; model: string; year: string; kind: string;
};
export type Coordinates = { latitude: number; longitude: number };
export type DirectoryItem = {
  workshopId: string; workshopName: string; verifiedBrand: string | null;
  profile: { city: string; neighborhood: string; address: string; phone?: string; whatsapp?: string } & Partial<Coordinates>;
  sku: string | null; partName: string | null; distanceKm: number | null; stockUpdatedAt: string | null;
  listing: {
    manufacturer: string; origin: keyof typeof origins; availability: keyof typeof availabilityLabels;
    warranty?: string; compatibility: { make: string; model: string; year: number }[];
  } | null;
};
export type DirectoryPage = { items: DirectoryItem[]; nextOffset: number | null };

export const origins = {
  ORIGINAL: 'Original declarado por el taller',
  COMPATIBLE: 'Alternativo compatible',
  UNVERIFIED: 'Origen sin verificar',
};
export const availabilityLabels = { IN_STOCK: 'Disponible', ON_ORDER: 'Por encargo', OUT_OF_STOCK: 'Sin stock' };
export const directoryFilters = [
  ['city', 'Ciudad'], ['neighborhood', 'Barrio'], ['part', 'Nombre o SKU del repuesto'],
  ['make', 'Marca de la moto'], ['model', 'Modelo'], ['year', 'Año'],
] as const;

export function initialDirectoryFilters(bike?: Bike): DirectoryFilters {
  return {
    city: '', neighborhood: '', part: '', make: bike?.make ?? '', model: bike?.model ?? '',
    year: bike?.model_year?.toString() ?? '', kind: '',
  };
}

export function searchWorkshops(api: Api, filters: DirectoryFilters, location?: Coordinates, offset = 0) {
  const { year, ...terms } = filters;
  if (year.trim() && !/^(19\d{2}|20\d{2}|2100)$/.test(year.trim())) {
    throw new Error('Indica un año de cuatro dígitos entre 1900 y 2100.');
  }
  const query = Object.fromEntries(Object.entries(terms).map(([key, value]) => [key, value.trim()])
    .filter(([, value]) => value));
  const coordinates = location && {
    latitude: Math.round(location.latitude * 1000) / 1000,
    longitude: Math.round(location.longitude * 1000) / 1000,
  };
  return api<DirectoryPage>('/api/core/directory/search', 'POST', {
    ...query, ...coordinates, ...(year.trim() && { year: Number(year) }), offset,
  });
}

export function directoryLinks(profile: DirectoryItem['profile']) {
  const destination = profile.latitude != null && profile.longitude != null
    ? `${profile.latitude},${profile.longitude}` : `${profile.address}, ${profile.city}`;
  return {
    maps: 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destination),
    phone: profile.phone && /^\+[1-9]\d{7,14}$/.test(profile.phone) ? 'tel:' + profile.phone : undefined,
    whatsapp: profile.whatsapp && /^\+[1-9]\d{7,14}$/.test(profile.whatsapp)
      ? 'https://wa.me/' + profile.whatsapp.slice(1) : undefined,
  };
}

export function stockNeedsConfirmation(updatedAt: string | null, now = Date.now()) {
  return updatedAt !== null && now - Date.parse(updatedAt) >= 7 * 86400000;
}

export function workshopType(item: DirectoryItem) {
  return item.verifiedBrand ? 'Servicio autorizado por ' + item.verifiedBrand : 'Taller afiliado independiente';
}

export async function workshopProfileDefaults(api: Api, workshopId: string) {
  const path = '/api/core/workshops/' + encodeURIComponent(workshopId) + '/directory';
  const { profile } = await api<{ profile: Record<string, string | number> | null }>(path);
  return Object.fromEntries(Object.entries(profile ?? {}).map(([field, value]) => [field, String(value)]));
}
