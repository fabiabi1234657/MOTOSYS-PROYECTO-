import type { ImageSourcePropType } from 'react-native';
import type { BikeImage, MotoIconName } from '../shared/moto-visuals';

export const bikeImages: Record<BikeImage, ImageSourcePropType> = {
  'honda-cb125f': require('../shared/moto-assets/honda-cb125f.webp'),
  'yamaha-nmax155': require('../shared/moto-assets/yamaha-nmax155.webp'),
  'bajaj-ct100': require('../shared/moto-assets/bajaj-ct100.webp'),
  'street': require('../shared/moto-assets/street.webp'),
  'scooter': require('../shared/moto-assets/scooter.webp'),
  'adventure': require('../shared/moto-assets/adventure.webp'),
};

export const motoIcons: Record<MotoIconName, ImageSourcePropType> = {
  garage: require('../shared/moto-assets/garage.png'),
  alerts: require('../shared/moto-assets/alerts.png'),
  data: require('../shared/moto-assets/data.png'),
  account: require('../shared/moto-assets/account.png'),
  workshop: require('../shared/moto-assets/workshop.png'),
  admin: require('../shared/moto-assets/admin.png'),
  fuel: require('../shared/moto-assets/fuel.png'),
  oil: require('../shared/moto-assets/oil.png'),
  distance: require('../shared/moto-assets/distance.png'),
  download: require('../shared/moto-assets/download.png'),
};
