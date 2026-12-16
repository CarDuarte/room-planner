import { Item, Room, area2, halfExtents, inWall } from './model';

/** The closed wall nearest to a point, with how far along it the point falls and the wall's inward direction. */
export function nearestWall(room: Room, x: number, y: number) {
  const n = room.pts.length;
  const sign = area2(room.pts) > 0 ? 1 : -1;
  let best: { i: number; t: number; len: number; dist: number; ex: number; ey: number; nx: number; ny: number } | null = null;
  for (let i = 0; i < n; i++) {
    const a = room.pts[i];
    const b = room.pts[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1 || a.open) continue;
    const ex = (b.x - a.x) / len;
    const ey = (b.y - a.y) / len;
    const t = Math.min(len, Math.max(0, (x - a.x) * ex + (y - a.y) * ey));
    const dist = Math.hypot(x - (a.x + ex * t), y - (a.y + ey * t));
    if (!best || dist < best.dist) best = { i, t, len, dist, ex, ey, nx: -ey * sign, ny: ex * sign };
  }
  return best;
}

/**
 * Move an item so its centre is near (cx, cy).
 * - Doors and windows always land in the nearest wall, turned to match it.
 * - Wall-hung items (TVs, shelves, pictures) snap flat against a wall when dragged close to one.
 * - Everything else snaps its edges to walls and neighbours, otherwise to the grid.
 * `tol` is the snapping distance in mm; `force` puts a wall-hung item on the nearest wall however far away.
 */
export function placeItem(room: Room, it: Item, cx: number, cy: number, tol: number, grid: number, force = false) {
  if (inWall(it) || it.wall) {
    const nw = nearestWall(room, cx, cy);
    if (nw && (inWall(it) || force || nw.dist < it.d / 2 + tol * 2.5)) {
      let t = Math.round(nw.t / grid) * grid;
      t = it.w <= nw.len ? Math.min(nw.len - it.w / 2, Math.max(it.w / 2, t)) : nw.len / 2;
      const off = inWall(it) ? 0 : it.d / 2;
      const a = room.pts[nw.i];
      it.x = a.x + nw.ex * t + nw.nx * off;
      it.y = a.y + nw.ey * t + nw.ny * off;
      // Turn the item so its back is to the wall and its front faces into the room
      const deg = (Math.atan2(nw.ny, nw.nx) * 180) / Math.PI - 90;
      it.rot = Math.round((((deg % 360) + 360) % 360) * 100) / 100;
      return;
    }
  }

  const { hx, hy } = halfExtents(it);
  const xs: number[] = [];
  const ys: number[] = [];
  const n = room.pts.length;
  for (let i = 0; i < n; i++) {
    const a = room.pts[i];
    const b = room.pts[(i + 1) % n];
    if (a.open) continue;
    // Straight walls that run alongside the item
    if (Math.abs(a.x - b.x) < 0.5 && Math.min(a.y, b.y) < cy + hy - 1 && Math.max(a.y, b.y) > cy - hy + 1) xs.push(a.x);
    if (Math.abs(a.y - b.y) < 0.5 && Math.min(a.x, b.x) < cx + hx - 1 && Math.max(a.x, b.x) > cx - hx + 1) ys.push(a.y);
  }
  for (const o of room.items) {
    if (o.id === it.id || o.shape === 'rug' || it.shape === 'rug' || inWall(o)) continue;
    const h = halfExtents(o);
    // Only snap to neighbours the item could actually touch.
    if (Math.abs(o.y - cy) < h.hy + hy + tol) xs.push(o.x - h.hx, o.x + h.hx);
    if (Math.abs(o.x - cx) < h.hx + hx + tol) ys.push(o.y - h.hy, o.y + h.hy);
  }
  const snap = (c: number, half: number, targets: number[]) => {
    let best = Infinity;
    let out = Math.round((c - half) / grid) * grid + half;
    for (const t of targets) {
      for (const edge of [-half, half]) {
        const dist = Math.abs(c + edge - t);
        if (dist < tol && dist < best) {
          best = dist;
          out = t - edge;
        }
      }
    }
    return out;
  };
  cx = snap(cx, hx, xs);
  cy = snap(cy, hy, ys);
  if (hx * 2 <= room.w) cx = Math.min(room.w - hx, Math.max(hx, cx));
  if (hy * 2 <= room.l) cy = Math.min(room.l - hy, Math.max(hy, cy));
  it.x = cx;
  it.y = cy;
}
