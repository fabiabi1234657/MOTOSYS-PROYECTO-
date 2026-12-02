/// <reference types="vite/client" />
import type { BikeImage, MotoIconName } from '../../shared/moto-visuals.ts';

const assets = import.meta.glob('../../shared/moto-assets/*.{webp,png}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export function webBikeImage(key: BikeImage) {
  return assets['../../shared/moto-assets/' + key + '.webp'];
}

export function MotoIcon({ name }: Readonly<{ name: MotoIconName }>) {
  return <span className="moto-icon" aria-hidden="true"
    style={{ maskImage: 'url(' + assets['../../shared/moto-assets/' + name + '.png'] + ')' }} />;
}
