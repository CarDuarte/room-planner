// All lengths are stored in millimetres. 1 in = 25.4 mm exactly, so both unit systems stay exact.
export type Units = 'imperial' | 'metric';
export type Shape =
  | 'box'
  | 'bed'
  | 'sofa'
  | 'table'
  | 'chair'
  | 'rug'
  | 'tv'
  | 'shelf'
  | 'bookcase'
  | 'drawers'
  | 'picture'
  | 'round'
  | 'roundtable'
  | 'plant'
  | 'lamp'
  | 'door'
  | 'window'
  | 'opening';

export interface Item {
  id: string;
  name: string;
  w: number; // width (along the item's own x axis)
  d: number; // depth
  h: number; // height, used in 3D
  x: number; // centre, from the room's left wall
  y: number; // centre, from the room's top wall
  rot: number; // degrees, clockwise
  color: string;
  shape: Shape;
  z: number; // height of the item's underside above the floor (0 = standing on the floor)
  wall?: boolean; // hangs on a wall: snaps flat against the nearest wall when dragged close
  flip?: number; // doors: 0-3 = hinge side and swing direction, 4 = no swing (sliding)
}

/** Doors, windows and doorways sit inside a wall rather than in the room. */
export const inWall = (it: Item) => it.shape === 'door' || it.shape === 'window' || it.shape === 'opening';
export const isRound = (it: Item) =>
  it.shape === 'round' || it.shape === 'roundtable' || it.shape === 'plant' || it.shape === 'lamp';

export interface Pt {
  x: number;
  y: number;
  open?: boolean; // room corners only: no wall from this corner to the next (open-plan side)
}

export interface Room {
  id: string;
  name: string;
  w: number; // width of the shape's bounding box
  l: number; // length of the shape's bounding box
  h: number;
  pts: Pt[]; // floor outline, one point per corner; its bounding box starts at 0,0
  items: Item[];
}

export interface AppState {
  units: Units;
  rooms: Room[];
  activeRoom: string;
}

export const IN = 25.4;
export const FT = 304.8;
export const uid = () => Math.random().toString(36).slice(2, 10);

/** Format a length: 7' 6 1/2" (to the nearest 1/16") or 229.9 cm. */
export function fmt(mm: number, units: Units): string {
  if (units === 'metric') return `${+(Math.round(mm) / 10).toFixed(1)} cm`;
  const neg = mm < -0.01 ? '-' : '';
  let t = Math.round((Math.abs(mm) / IN) * 16);
  const ft = Math.floor(t / 192);
  t -= ft * 192;
  const inch = Math.floor(t / 16);
  let n = t - inch * 16;
  let den = 16;
  while (n && n % 2 === 0) {
    n /= 2;
    den /= 2;
  }
  const frac = n ? `${n}/${den}` : '';
  const inPart = inch || frac ? `${inch || ''}${inch && frac ? ' ' : ''}${frac}"` : '';
  if (!ft) return neg + (inPart || '0"');
  return `${neg}${ft}'${inPart ? ' ' + inPart : ''}`;
}

/** Parse what a person types: 7' 6", 7ft 6 1/2in, 90, 90", 2.5m, 240cm. Returns mm or null. */
export function parseLen(input: string, units: Units): number | null {
  const s = input.trim().toLowerCase().replace(/[”″]/g, '"').replace(/[’′]/g, "'");
  if (!s) return null;
  let m = s.match(/^(\d*\.?\d+)\s*(mm|cm|m)$/);
  if (m) return +m[1] * { mm: 1, cm: 10, m: 1000 }[m[2] as 'mm' | 'cm' | 'm'];
  if (units === 'metric' && /^\d*\.?\d+$/.test(s)) return +s * 10;
  m = s.match(
    /^(?:(\d*\.?\d+)\s*(?:'|ft|feet|foot))?\s*(\d*\.?\d+)?\s*(?:(\d+)\s*\/\s*(\d+))?\s*(?:"|in|inch|inches)?$/,
  );
  if (!m || (m[1] === undefined && m[2] === undefined && m[3] === undefined)) return null;
  if (m[3] !== undefined && +m[4] === 0) return null;
  const inches = +(m[1] ?? 0) * 12 + +(m[2] ?? 0) + (m[3] !== undefined ? +m[3] / +m[4] : 0);
  return inches * IN;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Half the size of the item's axis-aligned bounding box. */
export function halfExtents(it: Item) {
  const c = Math.abs(Math.cos(rad(it.rot)));
  const s = Math.abs(Math.sin(rad(it.rot)));
  return { hx: (c * it.w + s * it.d) / 2, hy: (s * it.w + c * it.d) / 2 };
}

export function corners(it: Item) {
  const c = Math.cos(rad(it.rot));
  const s = Math.sin(rad(it.rot));
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]) => {
    const lx = (a * it.w) / 2;
    const ly = (b * it.d) / 2;
    return { x: it.x + lx * c - ly * s, y: it.y + lx * s + ly * c };
  });
}

const EPS = 0.5; // mm; touching edges do not count as overlapping

/** Separating-axis test for two rotated rectangles. */
export function overlaps(a: Item, b: Item): boolean {
  const A = corners(a);
  const B = corners(b);
  for (const P of [A, B]) {
    for (let i = 0; i < 2; i++) {
      const ax = P[i + 1].x - P[i].x;
      const ay = P[i + 1].y - P[i].y;
      const len = Math.hypot(ax, ay) || 1;
      const pa = A.map((p) => (p.x * ax + p.y * ay) / len);
      const pb = B.map((p) => (p.x * ax + p.y * ay) / len);
      if (Math.max(...pa) - Math.min(...pb) < EPS || Math.max(...pb) - Math.min(...pa) < EPS) return false;
    }
  }
  return true;
}

export const rectPts = (w: number, l: number): Pt[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: l },
  { x: 0, y: l },
];

/** Twice the signed area; positive when the corners run clockwise on screen. */
export function area2(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a;
}

export function inPoly(p: Pt, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) inside = !inside;
  }
  return inside;
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** True when the two segments properly cross (touching ends do not count). */
export function segCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

export function selfIntersects(pts: Pt[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  return false;
}

export const wallLength = (pts: Pt[], i: number) => {
  const a = pts[i];
  const b = pts[(i + 1) % pts.length];
  return Math.hypot(b.x - a.x, b.y - a.y);
};

/**
 * Set wall i to an exact length by sliding the next wall along it, so the next wall keeps its
 * own length and angle and the wall after that absorbs the change.
 */
export function setWallLength(pts: Pt[], i: number, len: number) {
  const n = pts.length;
  const a = pts[i];
  const b = pts[(i + 1) % n];
  const cur = Math.hypot(b.x - a.x, b.y - a.y);
  if (cur < 0.01) return;
  const dx = ((b.x - a.x) / cur) * (len - cur);
  const dy = ((b.y - a.y) / cur) * (len - cur);
  const move = n >= 4 ? [(i + 1) % n, (i + 2) % n] : [(i + 1) % n];
  for (const k of move) {
    pts[k].x += dx;
    pts[k].y += dy;
  }
}

/** Shift the outline so its bounding box starts at 0,0 (items move with it). Returns the shift applied. */
export function normalizeRoom(room: Room): Pt {
  const minX = Math.min(...room.pts.map((p) => p.x));
  const minY = Math.min(...room.pts.map((p) => p.y));
  for (const p of room.pts) {
    p.x -= minX;
    p.y -= minY;
  }
  for (const it of room.items) {
    it.x -= minX;
    it.y -= minY;
  }
  room.w = Math.max(...room.pts.map((p) => p.x));
  room.l = Math.max(...room.pts.map((p) => p.y));
  return { x: minX, y: minY };
}

export function isRect(room: Room): boolean {
  const r = rectPts(room.w, room.l);
  return room.pts.length === 4 && room.pts.every((p) => r.some((q) => Math.abs(p.x - q.x) < 0.5 && Math.abs(p.y - q.y) < 0.5));
}

/** Distance from (x, y) to the nearest wall straight along one axis, or null if there is none. */
export function distToWall(pts: Pt[], x: number, y: number, axis: 'x' | 'y', sign: 1 | -1): number | null {
  let best: number | null = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    let dist: number;
    if (axis === 'x') {
      if (a.y > y === b.y > y) continue;
      dist = (a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x) - x) * sign;
    } else {
      if (a.x > x === b.x > x) continue;
      dist = (a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y) - y) * sign;
    }
    if (dist >= -EPS && (best === null || dist < best)) best = Math.max(0, dist);
  }
  return best;
}

/** A point given in the item's own frame (lx along its width, ly along its depth) in room coordinates. */
export function toRoom(it: Item, lx: number, ly: number): Pt {
  const c = Math.cos(rad(it.rot));
  const s = Math.sin(rad(it.rot));
  return { x: it.x + lx * c - ly * s, y: it.y + lx * s + ly * c };
}

export function containsPt(it: Item, p: Pt): boolean {
  const c = Math.cos(rad(-it.rot));
  const s = Math.sin(rad(-it.rot));
  const dx = p.x - it.x;
  const dy = p.y - it.y;
  return Math.abs(dx * c - dy * s) < it.w / 2 - EPS && Math.abs(dx * s + dy * c) < it.d / 2 - EPS;
}

/** Hinge side (-1 left, 1 right) and swing direction (1 into the room, -1 out) of a door, or null if it slides. */
export function doorSwing(door: Item): { hinge: 1 | -1; dir: 1 | -1 } | null {
  const f = door.flip ?? 0;
  if (door.shape !== 'door' || f >= 4) return null;
  return { hinge: f & 1 ? 1 : -1, dir: f & 2 ? -1 : 1 };
}

/** Sample points across the floor area a door sweeps through as it opens. */
export function swingPts(door: Item): Pt[] {
  const sw = doorSwing(door);
  if (!sw) return [];
  const out: Pt[] = [];
  for (const r of [0.35, 0.65, 0.95])
    for (let k = 1; k <= 5; k++) {
      const th = (k / 5) * (Math.PI / 2);
      out.push(toRoom(door, sw.hinge * (door.w / 2 - Math.cos(th) * r * door.w), sw.dir * Math.sin(th) * r * door.w));
    }
  return out;
}

/**
 * The wall an item is sitting in or flat against: its index, how far along it the item's centre is,
 * and the wall's length. Null when the item is not lined up on any wall.
 */
export function attachWall(room: Room, it: Item, slack = 60): { i: number; t: number; len: number } | null {
  let best: { i: number; t: number; len: number } | null = null;
  let bestDist = Infinity;
  const n = room.pts.length;
  const c = Math.cos(rad(it.rot));
  const s = Math.sin(rad(it.rot));
  for (let i = 0; i < n; i++) {
    const a = room.pts[i];
    const b = room.pts[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1 || a.open) continue;
    const ex = (b.x - a.x) / len;
    const ey = (b.y - a.y) / len;
    const t = (it.x - a.x) * ex + (it.y - a.y) * ey;
    const dist = Math.abs((it.x - a.x) * ey - (it.y - a.y) * ex);
    if (t < -slack || t > len + slack || dist > it.d / 2 + slack || Math.abs(c * ey - s * ex) > 0.05) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = { i, t, len };
    }
  }
  return best;
}

export function outsideRoom(it: Item, room: Room): boolean {
  if (inWall(it)) return attachWall(room, it) === null; // a door or window has to be in a wall
  // Pull the corners 1 mm towards the centre so an item flush against a wall still counts as inside.
  const cs = corners(it).map((p) => {
    const dist = Math.hypot(it.x - p.x, it.y - p.y) || 1;
    return { x: p.x + (it.x - p.x) / dist, y: p.y + (it.y - p.y) / dist };
  });
  const n = room.pts.length;
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < n; j++)
      if (!room.pts[j].open && segCross(cs[i], cs[(i + 1) % 4], room.pts[j], room.pts[(j + 1) % n])) return true;
  // It may reach out through an open side, but not sit wholly outside the room.
  return !inPoly(it, room.pts) && !cs.some((p) => inPoly(p, room.pts));
}

const stacked = (a: Item, b: Item) => a.z >= b.z + b.h - EPS || b.z >= a.z + a.h - EPS;

/**
 * Ids of items with a problem: overlapping another item at the same height, crossing a wall,
 * poking through the ceiling, blocking a doorway, or standing in the way of a door's swing.
 * Rugs can sit under furniture, and things can stand in front of or under a window.
 */
export function conflicts(room: Room): Set<string> {
  const bad = new Set<string>();
  const items = room.items;
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (outsideRoom(a, room) || a.z + a.h > room.h + EPS) bad.add(a.id);
    if (a.shape === 'rug') continue;
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      if (b.shape === 'rug' || stacked(a, b)) continue;
      let clash: boolean;
      if (inWall(a) !== inWall(b)) {
        const w = inWall(a) ? a : b;
        const o = inWall(a) ? b : a;
        clash = w.shape !== 'window' && (overlaps(w, o) || swingPts(w).some((p) => containsPt(o, p)));
      } else {
        clash = overlaps(a, b);
      }
      if (clash) {
        bad.add(a.id);
        bad.add(b.id);
      }
    }
  }
  return bad;
}
