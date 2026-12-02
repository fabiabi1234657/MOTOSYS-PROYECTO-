export const photoCredits = {
  'honda-cb125f': { model: 'Honda CB125F', author: 'Biker6676', version: '4.0',
    source: 'https://commons.wikimedia.org/wiki/File:Example_of_a_2015_model_CB125F._.png' },
  'yamaha-nmax155': { model: 'Yamaha NMAX 155', author: 'Yama kujira', version: '4.0',
    source: 'https://commons.wikimedia.org/wiki/File:NMAX155.jpg' },
  'bajaj-ct100': { model: 'Bajaj Boxer CT100', author: 'Cherubino', version: '3.0',
    source: 'https://commons.wikimedia.org/wiki/File:Bajaj_CT100.JPG' },
} as const;

export type PhotoKey = keyof typeof photoCredits;
export type BikeImage = PhotoKey | 'street' | 'scooter' | 'adventure';

export const normalizedModelName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export function bikeImage(make: string, model: string, segment?: string): BikeImage {
  const brand = normalizedModelName(make);
  const name = normalizedModelName(model);
  if (brand === 'honda' && name === 'cb125f') { return 'honda-cb125f'; }
  if (brand === 'yamaha' && name === 'nmax155') { return 'yamaha-nmax155'; }
  if (brand === 'bajaj' && (name === 'boxerct100' || name === 'ct100')) { return 'bajaj-ct100'; }
  if (segment === 'scooter') { return 'scooter'; }
  if (segment === 'aventura' || segment === 'doble propósito') { return 'adventure'; }
  return 'street';
}

export function bikeCredit(key: BikeImage) {
  return key in photoCredits ? photoCredits[key as PhotoKey] : undefined;
}

export function licenseUrl(version: string) {
  return 'https://creativecommons.org/licenses/by-sa/' + version + '/';
}

export const tabIcons = {
  vehicles: 'garage', documents: 'alerts', analytics: 'data', account: 'account', workshop: 'workshop', directory: 'workshop', admin: 'admin',
} as const;

export type MotoIconName = typeof tabIcons[keyof typeof tabIcons] | 'fuel' | 'oil' | 'distance' | 'download';

export function panelIcon(id: string): MotoIconName {
  return tabIcons[id as keyof typeof tabIcons] ?? 'garage';
}
