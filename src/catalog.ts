import { Shape } from './model';

export interface CatalogEntry {
  name: string;
  w: number; // inches
  d: number;
  h: number;
  shape: Shape;
  color: string;
  z?: number; // inches off the floor
  wall?: boolean; // hangs on a wall
}

const e = (
  name: string,
  w: number,
  d: number,
  h: number,
  shape: Shape,
  color: string,
  extra: { z?: number; wall?: boolean } = {},
): CatalogEntry => ({ name, w, d, h, shape, color, ...extra });

const WOOD = '#b08968';
const OAK = '#a68a64';
const WALNUT = '#8d7b68';
const STEEL = '#cbd5e1';

// Typical sizes in inches (width × depth × height). Everything can be edited after adding.
export const CATALOG: { group: string; note?: string; items: CatalogEntry[] }[] = [
  {
    group: 'Custom',
    items: [
      e('Custom box', 24, 24, 24, 'box', '#94a3b8'),
      e('Custom round', 24, 24, 24, 'round', '#94a3b8'),
      e('Custom wall item', 24, 6, 18, 'box', '#94a3b8', { z: 48, wall: true }),
    ],
  },
  {
    group: 'Doors, windows & structure',
    note: 'Doors and windows snap into the nearest wall.',
    items: [
      e('Door', 32, 5, 80, 'door', '#c4a57b'),
      e('Double door', 60, 5, 80, 'door', '#c4a57b'),
      e('Doorway (no door)', 36, 5, 80, 'opening', '#e5e7eb'),
      e('Wide opening', 72, 5, 84, 'opening', '#e5e7eb'),
      e('Window', 36, 5, 48, 'window', '#bfdbfe', { z: 36 }),
      e('Large window', 72, 5, 60, 'window', '#bfdbfe', { z: 24 }),
      e('Column / pillar', 12, 12, 96, 'box', '#e5e7eb'),
      e('Round column', 12, 12, 96, 'round', '#e5e7eb'),
      e('Closet (built-in)', 48, 24, 96, 'box', '#e5e7eb'),
      e('Fireplace', 48, 18, 42, 'box', '#9ca3af'),
      e('Radiator', 36, 5, 24, 'box', '#e5e7eb', { z: 4, wall: true }),
      e('Step / platform', 48, 36, 7, 'box', '#d6c4a8'),
    ],
  },
  {
    group: 'On the wall',
    note: 'These hang at a height you set and snap flat against walls.',
    items: [
      e('TV 55"', 49, 3, 28, 'tv', '#1f2937', { z: 40, wall: true }),
      e('TV 65"', 57, 3, 33, 'tv', '#1f2937', { z: 38, wall: true }),
      e('TV 75"', 66, 3, 38, 'tv', '#1f2937', { z: 36, wall: true }),
      e('Wall shelf', 36, 10, 1.5, 'shelf', OAK, { z: 54, wall: true }),
      e('Long wall shelf', 60, 10, 1.5, 'shelf', OAK, { z: 60, wall: true }),
      e('Wall cabinet', 30, 12, 30, 'drawers', '#e5e7eb', { z: 54, wall: true }),
      e('Picture', 24, 1.5, 18, 'picture', '#e7c9a9', { z: 54, wall: true }),
      e('Mirror', 24, 1.5, 36, 'picture', '#cfe3ee', { z: 40, wall: true }),
      e('Wall AC unit', 32, 9, 12, 'box', '#f3f4f6', { z: 78, wall: true }),
    ],
  },
  {
    group: 'Living room',
    items: [
      e('Sofa', 84, 36, 34, 'sofa', '#7c9cbf'),
      e('Loveseat', 60, 36, 34, 'sofa', '#7c9cbf'),
      e('Armchair', 34, 34, 34, 'sofa', '#8fb39a'),
      e('Coffee table', 48, 24, 18, 'table', WOOD),
      e('Side table', 20, 20, 22, 'table', WOOD),
      e('TV stand', 60, 18, 24, 'drawers', WALNUT),
      e('Bookshelf', 32, 12, 72, 'bookcase', OAK),
      e('Wide bookshelf', 60, 12, 72, 'bookcase', OAK),
      e('Low shelf unit', 48, 14, 30, 'bookcase', OAK),
      e('Floor lamp', 14, 14, 60, 'lamp', '#fde68a'),
      e('Plant', 18, 18, 42, 'plant', '#4d8b5a'),
      e('Ottoman', 24, 24, 16, 'round', '#8fb39a'),
      e('Rug', 96, 60, 0.5, 'rug', '#d8b4a0'),
    ],
  },
  {
    group: 'Bedroom',
    items: [
      e('Twin bed', 38, 75, 36, 'bed', '#9db4c0'),
      e('Full bed', 54, 75, 36, 'bed', '#9db4c0'),
      e('Queen bed', 60, 80, 36, 'bed', '#9db4c0'),
      e('King bed', 76, 80, 36, 'bed', '#9db4c0'),
      e('Nightstand', 20, 16, 24, 'drawers', OAK),
      e('Dresser', 60, 18, 34, 'drawers', OAK),
      e('Tall dresser', 34, 18, 50, 'drawers', OAK),
      e('Wardrobe', 48, 24, 72, 'box', WALNUT),
    ],
  },
  {
    group: 'Dining & kitchen',
    items: [
      e('Dining table', 72, 36, 30, 'table', WOOD),
      e('Round table', 42, 42, 30, 'roundtable', WOOD),
      e('Dining chair', 18, 20, 36, 'chair', '#c9a27e'),
      e('Bar stool', 15, 15, 30, 'round', '#c9a27e'),
      e('Base cabinets', 36, 24, 36, 'drawers', '#e5e7eb'),
      e('Upper cabinets', 36, 12, 30, 'drawers', '#e5e7eb', { z: 54, wall: true }),
      e('Kitchen island', 60, 30, 36, 'box', STEEL),
      e('Refrigerator', 36, 30, 70, 'box', STEEL),
      e('Stove', 30, 26, 36, 'box', '#9ca3af'),
      e('Dishwasher', 24, 24, 34, 'box', STEEL),
    ],
  },
  {
    group: 'Office',
    items: [
      e('Desk', 60, 30, 30, 'table', WOOD),
      e('Office chair', 24, 24, 40, 'chair', '#6b7280'),
      e('Filing cabinet', 15, 25, 28, 'drawers', '#9ca3af'),
      e('Monitor', 24, 8, 16, 'tv', '#1f2937', { z: 30 }),
    ],
  },
  {
    group: 'Bath & laundry',
    items: [
      e('Bathtub', 60, 30, 20, 'box', '#e2e8f0'),
      e('Shower', 36, 36, 80, 'box', '#dbeafe'),
      e('Toilet', 20, 28, 30, 'box', '#e2e8f0'),
      e('Vanity', 36, 21, 34, 'drawers', STEEL),
      e('Washer / dryer', 27, 30, 39, 'box', STEEL),
    ],
  },
];
