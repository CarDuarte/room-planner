import {
  FT,
  IN,
  Item,
  Pt,
  Room,
  area2,
  attachWall,
  conflicts,
  distToWall,
  doorSwing,
  fmt,
  halfExtents,
  inWall,
  isRound,
  normalizeRoom,
  selfIntersects,
} from './model';
import { placeItem } from './placement';
import { commit, notify, room, state, ui } from './store';

const ACCENT = '#4f46e5';
const BAD = '#e11d48';
const INK = '#111827';

/** Bottom to top: doors and windows, rugs, then everything else by height off the floor. */
export function drawOrder(r: Room): Item[] {
  const rank = (i: Item) => (inWall(i) ? -2 : i.shape === 'rug' ? -1 : i.z);
  return [...r.items].sort((a, b) => rank(a) - rank(b));
}
const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function textColorFor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 150 ? INK : '#ffffff';
}

/**
 * Top-down editor. Normally: drag items, pinch or scroll to zoom, drag empty space to pan.
 * While ui.shape is set it edits the room outline instead: drag corners, add corners, or draw a new outline.
 */
export class Plan2D {
  private ctx: CanvasRenderingContext2D;
  private scale = 0.1; // screen px per mm
  private ox = 0;
  private oy = 0;
  private fitKey = '';
  private sizeKey = '';
  private userView = false; // true once the person has panned or zoomed; stops auto-refit on resize
  private pointers = new Map<number, { x: number; y: number }>();
  private drag: { id: string; dx: number; dy: number; sx: number; sy: number; moved: boolean } | null = null;
  private pan: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
  private pinch: { dist: number; wx: number; wy: number; scale: number } | null = null;
  private corner: { i: number; moved: boolean } | null = null; // corner being dragged
  private cursor: Pt | null = null; // where the next drawn corner would go
  private placing = false;
  private labels: { x: number; y: number; r: number }[] = []; // wall length labels, for tapping

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.draw()).observe(canvas);
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const p = this.pos(e);
        this.zoomAt(p.x, p.y, this.scale * Math.exp(-e.deltaY * 0.0015));
        this.draw();
      },
      { passive: false },
    );
  }

  fit() {
    const r = room();
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    const pad = Math.min(72, W * 0.14);
    this.scale = Math.max(0.005, Math.min((W - pad * 2) / r.w, (H - pad * 2) / r.l));
    this.ox = (W - r.w * this.scale) / 2;
    this.oy = (H - r.l * this.scale) / 2;
    this.userView = false;
  }

  refit() {
    this.fitKey = '';
    this.draw();
  }

  /** Call after the outline changed: keeps it anchored at 0,0 without the picture jumping, then saves. */
  shapeChanged() {
    const off = normalizeRoom(room());
    this.ox += off.x * this.scale;
    this.oy += off.y * this.scale;
    commit();
  }

  /** Turn the corners drawn so far into the room's outline. If not closed, the last side is left without a wall. */
  finishDrawing(closed: boolean) {
    const s = ui.shape;
    if (!s?.drawing || s.drawing.length < 3) return;
    if (!closed) s.drawing[s.drawing.length - 1].open = true;
    room().pts = s.drawing;
    s.drawing = null;
    s.sel = null;
    this.cursor = null;
    this.shapeChanged();
    this.refit();
  }

  private pos(e: MouseEvent) {
    const b = this.canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  private world(p: Pt): Pt {
    return { x: (p.x - this.ox) / this.scale, y: (p.y - this.oy) / this.scale };
  }

  private screen(p: Pt): Pt {
    return { x: p.x * this.scale + this.ox, y: p.y * this.scale + this.oy };
  }

  private get grid() {
    return state.units === 'imperial' ? IN : 10;
  }

  private zoomAt(sx: number, sy: number, next: number) {
    const w = this.world({ x: sx, y: sy });
    this.userView = true;
    this.scale = Math.min(3, Math.max(0.005, next));
    this.ox = sx - w.x * this.scale;
    this.oy = sy - w.y * this.scale;
  }

  // ---------- hit testing ----------

  private hitItem(p: Pt): Item | undefined {
    const w = this.world(p);
    const slop = 10 / this.scale; // makes small items easier to grab with a finger
    const test = (it: Item) => {
      const a = (-it.rot * Math.PI) / 180;
      const dx = w.x - it.x;
      const dy = w.y - it.y;
      const lx = dx * Math.cos(a) - dy * Math.sin(a);
      const ly = dx * Math.sin(a) + dy * Math.cos(a);
      return Math.abs(lx) <= Math.max(it.w / 2, slop) && Math.abs(ly) <= Math.max(it.d / 2, slop);
    };
    const order = drawOrder(room());
    for (let i = order.length - 1; i >= 0; i--) if (test(order[i])) return order[i];
    return undefined;
  }

  private hitShape(p: Pt): { kind: 'corner' | 'plus' | 'wall'; i: number } | null {
    const pts = room().pts.map((q) => this.screen(q));
    const n = pts.length;
    const near = (q: Pt, r: number) => Math.hypot(p.x - q.x, p.y - q.y) <= r;
    for (let i = 0; i < n; i++) if (near(pts[i], 18)) return { kind: 'corner', i };
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      if (Math.hypot(b.x - a.x, b.y - a.y) >= 64 && near({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 14)) return { kind: 'plus', i };
    }
    for (let i = 0; i < this.labels.length; i++) if (near(this.labels[i], this.labels[i].r)) return { kind: 'wall', i };
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
      if (near({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, 12)) return { kind: 'wall', i };
    }
    return null;
  }

  // ---------- snapping ----------

  /** Snap a point to the grid, then line it up with any of `others` that is nearly level or plumb with it. */
  private snapPoint(w: Pt, others: Pt[]): Pt {
    const g = this.grid;
    const tol = 10 / this.scale;
    const out = { x: Math.round(w.x / g) * g, y: Math.round(w.y / g) * g };
    for (const o of others) {
      if (Math.abs(w.x - o.x) < tol) out.x = o.x;
      if (Math.abs(w.y - o.y) < tol) out.y = o.y;
    }
    return out;
  }

  // ---------- pointer handling ----------

  private drawTarget(p: Pt): Pt {
    const d = ui.shape!.drawing!;
    return this.snapPoint(this.world(p), d.length ? [d[d.length - 1], d[0]] : []);
  }

  private down(e: PointerEvent) {
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.pos(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      if (this.drag?.moved) commit();
      if (this.corner?.moved) this.shapeChanged();
      this.drag = this.pan = this.corner = null;
      this.placing = false;
      const [a, b] = [...this.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const w = this.world(mid);
      this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, wx: w.x, wy: w.y, scale: this.scale };
      return;
    }
    if (this.pointers.size > 2) return;

    const shape = ui.shape;
    // Once the walls are being worked on, hold the view still even if the panel below changes height
    if (shape) this.userView = true;
    if (shape?.drawing) {
      this.placing = true;
      this.cursor = this.drawTarget(p);
      this.draw();
      return;
    }
    if (shape) {
      const hit = this.hitShape(p);
      const pts = room().pts;
      if (hit?.kind === 'corner') {
        shape.sel = { kind: 'corner', i: hit.i };
        this.corner = { i: hit.i, moved: false };
      } else if (hit?.kind === 'plus') {
        const a = pts[hit.i];
        const b = pts[(hit.i + 1) % pts.length];
        pts.splice(hit.i + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, open: a.open });
        shape.sel = { kind: 'corner', i: hit.i + 1 };
        this.corner = { i: hit.i + 1, moved: true }; // a new corner is a change even if it is not dragged
      } else if (hit) {
        shape.sel = { kind: 'wall', i: hit.i };
      } else {
        this.pan = { x: p.x, y: p.y, ox: this.ox, oy: this.oy, moved: false };
        return;
      }
      notify();
      return;
    }

    const it = this.hitItem(p);
    if (it) {
      const w = this.world(p);
      this.drag = { id: it.id, dx: w.x - it.x, dy: w.y - it.y, sx: p.x, sy: p.y, moved: false };
      if (ui.selectedId !== it.id) {
        ui.selectedId = it.id;
        notify();
      }
    } else {
      this.pan = { x: p.x, y: p.y, ox: this.ox, oy: this.oy, moved: false };
    }
  }

  private move(e: PointerEvent) {
    const p = this.pos(e);
    if (!this.pointers.has(e.pointerId)) {
      // Mouse hover while drawing: preview the next wall
      if (ui.shape?.drawing && e.pointerType === 'mouse') {
        this.cursor = this.drawTarget(p);
        this.draw();
      }
      return;
    }
    this.pointers.set(e.pointerId, p);
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      this.userView = true;
      this.scale = Math.min(3, Math.max(0.005, (this.pinch.scale * Math.hypot(a.x - b.x, a.y - b.y)) / this.pinch.dist));
      this.ox = mid.x - this.pinch.wx * this.scale;
      this.oy = mid.y - this.pinch.wy * this.scale;
      this.draw();
    } else if (this.placing) {
      this.cursor = this.drawTarget(p);
      this.draw();
    } else if (this.corner) {
      const pts = room().pts;
      const i = this.corner.i;
      this.corner.moved = true;
      Object.assign(pts[i], this.snapPoint(this.world(p), pts.filter((_, k) => k !== i)));
      notify();
    } else if (this.drag) {
      const d = this.drag;
      if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < 4) return;
      d.moved = true;
      const it = room().items.find((i) => i.id === d.id);
      if (!it) return;
      const w = this.world(p);
      placeItem(room(), it, w.x - d.dx, w.y - d.dy, 9 / this.scale, this.grid);
      notify();
    } else if (this.pan) {
      const dx = p.x - this.pan.x;
      const dy = p.y - this.pan.y;
      if (Math.hypot(dx, dy) > 4) this.pan.moved = true;
      if (this.pan.moved) {
        this.userView = true;
        this.ox = this.pan.ox + dx;
        this.oy = this.pan.oy + dy;
        this.draw();
      }
    }
  }

  private up(e: PointerEvent) {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pinch) {
      if (this.pointers.size < 2) this.pinch = null;
      return;
    }
    const shape = ui.shape;
    if (this.placing && shape?.drawing) {
      this.placing = false;
      const d = shape.drawing;
      const c = this.cursor;
      if (!c) return;
      const first = d[0] && this.screen(d[0]);
      const at = this.screen(c);
      if (d.length >= 3 && Math.hypot(at.x - first.x, at.y - first.y) < 18) {
        this.finishDrawing(true);
        return;
      }
      const last = d[d.length - 1];
      if (!last || Math.hypot(c.x - last.x, c.y - last.y) > 1) d.push(c);
      if (e.pointerType !== 'mouse') this.cursor = null;
      notify();
    } else if (this.corner) {
      if (this.corner.moved) this.shapeChanged();
      this.corner = null;
    } else if (this.drag) {
      if (this.drag.moved) commit();
      this.drag = null;
    } else if (this.pan) {
      if (!this.pan.moved) {
        if (shape?.sel) {
          shape.sel = null;
          notify();
        } else if (ui.selectedId) {
          ui.selectedId = null;
          notify();
        }
      }
      this.pan = null;
    }
  }

  // ---------- drawing ----------

  draw() {
    const c = this.canvas;
    const W = c.clientWidth;
    const H = c.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    const r = room();
    const shape = ui.shape;
    // While the walls are being edited the size changes constantly, so only refit on entering or leaving.
    const key = shape ? `${r.id}|shape` : `${r.id}|${r.w}|${r.l}`;
    const size = `${W}|${H}`;
    if (key !== this.fitKey || (size !== this.sizeKey && !this.userView)) this.fit();
    this.fitKey = key;
    this.sizeKey = size;

    const ctx = this.ctx;
    const s = this.scale;
    const u = state.units;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Dotted backdrop on a 1 ft / 50 cm grid
    const step = u === 'imperial' ? FT : 500;
    if (step * s >= 14) {
      ctx.fillStyle = 'rgba(17,24,39,0.13)';
      const x0 = this.ox - Math.ceil(this.ox / (step * s)) * step * s;
      const y0 = this.oy - Math.ceil(this.oy / (step * s)) * step * s;
      for (let x = x0; x < W; x += step * s) for (let y = y0; y < H; y += step * s) ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
    }

    const pts = r.pts.map((p) => this.screen(p));
    const path = new Path2D();
    pts.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
    path.closePath();

    ctx.save();
    if (shape?.drawing) ctx.globalAlpha = 0.3;
    // Floor with a soft shadow, walls drawn outside it so the inner edge is the true room size
    ctx.save();
    ctx.shadowColor = 'rgba(17,24,39,0.16)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.lineWidth = 10;
    ctx.strokeStyle = INK;
    if (r.pts.some((p) => p.open)) {
      // Only the sides that have a wall
      const walls = new Path2D();
      pts.forEach((a, i) => {
        if (r.pts[i].open) return;
        const b = pts[(i + 1) % pts.length];
        walls.moveTo(a.x, a.y);
        walls.lineTo(b.x, b.y);
      });
      ctx.lineCap = 'round';
      ctx.stroke(walls);
    } else {
      ctx.lineJoin = 'miter';
      ctx.stroke(path);
    }
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.fill(path);
    // Open sides: a faint dashed edge where the floor ends
    ctx.beginPath();
    pts.forEach((a, i) => {
      if (!r.pts[i].open) return;
      const b = pts[(i + 1) % pts.length];
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    });
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#9ca3af';
    ctx.stroke();
    ctx.setLineDash([]);
    if (step * s >= 7) {
      ctx.save();
      ctx.clip(path);
      ctx.beginPath();
      for (let x = step; x < r.w - 1; x += step) {
        const sx = Math.round(x * s + this.ox) + 0.5;
        ctx.moveTo(sx, this.oy);
        ctx.lineTo(sx, r.l * s + this.oy);
      }
      for (let y = step; y < r.l - 1; y += step) {
        const sy = Math.round(y * s + this.oy) + 0.5;
        ctx.moveTo(this.ox, sy);
        ctx.lineTo(r.w * s + this.ox, sy);
      }
      ctx.strokeStyle = 'rgba(17,24,39,0.06)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Selected wall
    if (shape?.sel?.kind === 'wall' && pts[shape.sel.i]) {
      const a = pts[shape.sel.i];
      const b = pts[(shape.sel.i + 1) % pts.length];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    this.drawWallLabels(pts, shape?.sel?.kind === 'wall' ? shape.sel.i : -1);

    const bad = shape ? new Set<string>() : conflicts(r);
    if (shape) ctx.globalAlpha *= 0.4;
    for (const it of drawOrder(r)) this.drawItem(it, it.id === ui.selectedId, bad.has(it.id));
    ctx.restore();

    const sel = r.items.find((i) => i.id === ui.selectedId);
    if (sel && !shape) this.drawGuides(sel);

    if (shape?.drawing) this.drawNewOutline(shape.drawing);
    else if (shape) this.drawHandles(pts, shape.sel?.kind === 'corner' ? shape.sel.i : -1);

    ctx.font = `600 12px ${FONT}`;
    if (shape && !shape.drawing && selfIntersects(r.pts)) this.pill('Walls cross each other', 14, 24, BAD, 'left');
    else if (bad.size) this.pill('Red items clash, block a door or cross a wall', 14, 24, BAD, 'left');
  }

  /** Length of every wall, written just outside it. */
  private drawWallLabels(pts: Pt[], selected: number) {
    const ctx = this.ctx;
    const r = room();
    const out = area2(r.pts) > 0 ? 1 : -1;
    const n = pts.length;
    this.labels = [];
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const wa = r.pts[i];
      const wb = r.pts[(i + 1) % n];
      const text = fmt(Math.hypot(wb.x - wa.x, wb.y - wa.y), state.units);
      const tw = ctx.measureText(text).width;
      const x = (a.x + b.x) / 2 + (((b.y - a.y) / len) * 22 * out);
      const y = (a.y + b.y) / 2 - (((b.x - a.x) / len) * 22 * out);
      this.labels.push({ x, y, r: Math.max(16, tw / 2 + 4) });
      if (len < tw + 4 && i !== selected) continue;
      let ang = Math.atan2(b.y - a.y, b.x - a.x);
      if (ang > Math.PI / 2 + 0.001 || ang < -Math.PI / 2 - 0.001) ang += Math.PI;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      if (i === selected) {
        ctx.fillStyle = ACCENT;
        ctx.beginPath();
        ctx.roundRect(-tw / 2 - 8, -11, tw + 16, 22, 11);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.fillStyle = '#4b5563';
      }
      ctx.fillText(text, 0, 0.5);
      ctx.restore();
    }
  }

  private drawItem(it: Item, selected: boolean, bad: boolean) {
    const ctx = this.ctx;
    const s = this.scale;
    const w = it.w * s;
    const d = it.d * s;
    if (inWall(it)) return this.drawWallItem(it, selected, bad);
    const rad = Math.min(6, w / 4, d / 4);
    const alpha = ctx.globalAlpha;
    const raised = it.z > 0.5; // off the floor: drawn see-through with a dashed edge
    const box = () => {
      ctx.beginPath();
      if (isRound(it)) ctx.ellipse(0, 0, w / 2, d / 2, 0, 0, Math.PI * 2);
      else ctx.roundRect(-w / 2, -d / 2, w, d, rad);
    };
    ctx.save();
    ctx.translate(it.x * s + this.ox, it.y * s + this.oy);
    ctx.rotate((it.rot * Math.PI) / 180);

    if (selected) {
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 4, -d / 2 - 4, w + 8, d + 8, rad + 4);
      ctx.fillStyle = 'rgba(79,70,229,0.18)';
      ctx.fill();
    }
    ctx.save();
    if (raised) {
      ctx.globalAlpha = alpha * 0.6;
    } else if (it.shape !== 'rug') {
      ctx.shadowColor = 'rgba(17,24,39,0.22)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
    } else {
      ctx.globalAlpha = alpha * 0.75;
    }
    ctx.fillStyle = it.color;
    box();
    ctx.fill();
    ctx.restore();

    // A few top-down details so the front and back of an item are obvious
    ctx.strokeStyle = 'rgba(17,24,39,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (it.shape === 'bed') {
      const pw = w * 0.36;
      const pd = Math.min(d * 0.16, w * 0.3);
      ctx.roundRect(-w / 2 + w * 0.09, -d / 2 + d * 0.05, pw, pd, Math.min(4, pd / 3));
      ctx.roundRect(w / 2 - w * 0.09 - pw, -d / 2 + d * 0.05, pw, pd, Math.min(4, pd / 3));
      ctx.moveTo(-w / 2, -d / 2 + d * 0.3);
      ctx.lineTo(w / 2, -d / 2 + d * 0.3);
    } else if (it.shape === 'sofa') {
      const arm = Math.min(w * 0.12, 200 * s);
      ctx.moveTo(-w / 2, -d / 2 + d * 0.25);
      ctx.lineTo(w / 2, -d / 2 + d * 0.25);
      ctx.moveTo(-w / 2 + arm, -d / 2 + d * 0.25);
      ctx.lineTo(-w / 2 + arm, d / 2);
      ctx.moveTo(w / 2 - arm, -d / 2 + d * 0.25);
      ctx.lineTo(w / 2 - arm, d / 2);
    } else if (it.shape === 'chair') {
      ctx.moveTo(-w / 2, -d / 2 + d * 0.18);
      ctx.lineTo(w / 2, -d / 2 + d * 0.18);
    } else if (it.shape === 'bookcase' || it.shape === 'drawers') {
      // open front
      ctx.moveTo(-w / 2 + 3, d / 2 - Math.min(3, d / 3));
      ctx.lineTo(w / 2 - 3, d / 2 - Math.min(3, d / 3));
    } else if (it.shape === 'roundtable' || it.shape === 'plant' || it.shape === 'lamp') {
      ctx.ellipse(0, 0, w * 0.2, d * 0.2, 0, 0, Math.PI * 2);
    } else if (it.shape === 'rug') {
      ctx.roundRect(-w / 2 + 5, -d / 2 + 5, Math.max(0, w - 10), Math.max(0, d - 10), Math.max(0, rad - 3));
    }
    ctx.stroke();

    box();
    if (bad) {
      ctx.fillStyle = 'rgba(225,29,72,0.3)';
      ctx.fill();
    }
    ctx.lineWidth = selected || bad ? 2 : 1;
    ctx.strokeStyle = bad ? BAD : selected ? ACCENT : raised ? 'rgba(17,24,39,0.5)' : 'rgba(17,24,39,0.28)';
    if (raised) ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.restore();

    // Label stays upright whatever the rotation
    const { hx, hy } = halfExtents(it);
    const bw = hx * 2 * s;
    const bh = hy * 2 * s;
    const cx = it.x * s + this.ox;
    const cy = it.y * s + this.oy;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColorFor(it.color);
    ctx.font = `600 12px ${FONT}`;
    if (bh < 16 || ctx.measureText(it.name).width + 8 > bw) return;
    const dims = raised ? `↑ ${fmt(it.z, state.units)}` : `${fmt(it.w, state.units)} × ${fmt(it.d, state.units)}`;
    ctx.font = `11px ${FONT}`;
    const showDims = bh >= 36 && ctx.measureText(dims).width + 8 <= bw;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(it.name, cx, cy - (showDims ? 7 : 0));
    if (showDims) {
      ctx.font = `11px ${FONT}`;
      ctx.globalAlpha = alpha * 0.75;
      ctx.fillText(dims, cx, cy + 8);
      ctx.globalAlpha = alpha;
    }
  }

  /** Doors, windows and doorways: a gap in the wall, plus the door's swing. */
  private drawWallItem(it: Item, selected: boolean, bad: boolean) {
    const ctx = this.ctx;
    const s = this.scale;
    const w = it.w * s;
    const d = Math.max(it.d * s, 13); // always wide enough to cover the drawn wall
    ctx.save();
    ctx.translate(it.x * s + this.ox, it.y * s + this.oy);
    ctx.rotate((it.rot * Math.PI) / 180);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-w / 2, -d / 2, w, d);
    ctx.lineCap = 'butt';

    const sw = doorSwing(it);
    if (sw) {
      const hx = (sw.hinge * w) / 2;
      const a0 = sw.hinge === 1 ? Math.PI : 0;
      const a1 = (sw.dir * Math.PI) / 2;
      let diff = a1 - a0;
      if (diff > Math.PI) diff -= Math.PI * 2;
      if (diff < -Math.PI) diff += Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.arc(hx, 0, w, a0, a1, diff < 0);
      ctx.closePath();
      ctx.fillStyle = bad ? 'rgba(225,29,72,0.14)' : 'rgba(17,24,39,0.05)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(hx, 0, w, a0, a1, diff < 0);
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = bad ? BAD : 'rgba(17,24,39,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, sw.dir * w);
      ctx.strokeStyle = it.color;
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (it.shape === 'door') {
      // sliding door: the panel lies along the wall
      ctx.fillStyle = it.color;
      ctx.fillRect(-w / 2, -2, w * 0.55, 4);
      ctx.fillRect(-w * 0.05, 2, w * 0.55, 4);
    } else if (it.shape === 'window') {
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-w / 2, 0);
      ctx.lineTo(w / 2, 0);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(17,24,39,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-w / 2, -d / 2 + 0.5, w, d - 1);
    }
    // Ends of the opening
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const x of [-w / 2, w / 2]) {
      ctx.moveTo(x, -d / 2);
      ctx.lineTo(x, d / 2);
    }
    ctx.stroke();
    if (selected || bad) {
      ctx.strokeStyle = bad ? BAD : ACCENT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 3, -d / 2 - 3, w + 6, d + 6, 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Clearance from each side of the selected item to the nearest wall. */
  private drawGuides(it: Item) {
    const ctx = this.ctx;
    const pts = room().pts;
    const { hx, hy } = halfExtents(it);
    const lines: { a: Pt; b: Pt; len: number }[] = [];
    const on = inWall(it) || it.wall ? attachWall(room(), it) : null;
    if (on) {
      // On a wall: what matters is how far it is from each end of that wall
      const a = pts[on.i];
      const b = pts[(on.i + 1) % pts.length];
      const ex = (b.x - a.x) / on.len;
      const ey = (b.y - a.y) / on.len;
      const sign = area2(pts) > 0 ? 1 : -1;
      const off = 20 / this.scale;
      const at = (t: number) => this.screen({ x: a.x + ex * t - ey * sign * off, y: a.y + ey * t + ex * sign * off });
      const gaps: [number, number][] = [
        [0, on.t - it.w / 2],
        [on.t + it.w / 2, on.len],
      ];
      for (const [t0, t1] of gaps) if (t1 - t0 > 0.5) lines.push({ a: at(t0), b: at(t1), len: t1 - t0 });
    }
    const rays: [number, number, 'x' | 'y', 1 | -1][] = [
      [it.x - hx, it.y, 'x', -1],
      [it.x + hx, it.y, 'x', 1],
      [it.x, it.y - hy, 'y', -1],
      [it.x, it.y + hy, 'y', 1],
    ];
    for (const [x, y, axis, sign] of on ? [] : rays) {
      const len = distToWall(pts, x, y, axis, sign);
      if (len === null || len <= 0.5) continue;
      const end = axis === 'x' ? { x: x + len * sign, y } : { x, y: y + len * sign };
      lines.push({ a: this.screen({ x, y }), b: this.screen(end), len });
    }
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (const l of lines) {
      ctx.moveTo(l.a.x, l.a.y);
      ctx.lineTo(l.b.x, l.b.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `600 12px ${FONT}`;
    for (const l of lines) this.pill(fmt(l.len, state.units), (l.a.x + l.b.x) / 2, (l.a.y + l.b.y) / 2, ACCENT, 'center');
  }

  private dot(p: Pt, r: number, fill: string) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = ACCENT;
    ctx.stroke();
  }

  /** Corner handles, and a + on each wall to add a corner there. */
  private drawHandles(pts: Pt[], selected: number) {
    const ctx = this.ctx;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 64) continue;
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      ctx.beginPath();
      ctx.arc(m.x, m.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(79,70,229,0.55)';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(m.x - 4, m.y);
      ctx.lineTo(m.x + 4, m.y);
      ctx.moveTo(m.x, m.y - 4);
      ctx.lineTo(m.x, m.y + 4);
      ctx.strokeStyle = ACCENT;
      ctx.stroke();
    }
    pts.forEach((p, i) => this.dot(p, i === selected ? 9 : 7, i === selected ? ACCENT : '#ffffff'));
  }

  /** The outline being drawn: placed corners, the wall being stretched, and each length. */
  private drawNewOutline(d: Pt[]) {
    const ctx = this.ctx;
    const pts = d.map((p) => this.screen(p));
    const cur = this.cursor && this.screen(this.cursor);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (pts.length) {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.stroke();
      if (cur) {
        ctx.beginPath();
        ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        ctx.lineTo(cur.x, cur.y);
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.font = `600 12px ${FONT}`;
    const all = cur && d.length ? [...d, this.cursor!] : d;
    for (let i = 0; i + 1 < all.length; i++) {
      const a = this.screen(all[i]);
      const b = this.screen(all[i + 1]);
      const len = Math.hypot(all[i + 1].x - all[i].x, all[i + 1].y - all[i].y);
      if (len > 1) this.pill(fmt(len, state.units), (a.x + b.x) / 2, (a.y + b.y) / 2, i + 1 === d.length ? ACCENT : INK, 'center');
    }
    pts.forEach((p, i) => this.dot(p, i === 0 && d.length >= 3 ? 10 : 6, i === 0 && d.length >= 3 ? ACCENT : '#ffffff'));
    if (cur) this.dot(cur, 5, ACCENT);
  }

  private pill(text: string, x: number, y: number, color: string, align: 'left' | 'center') {
    const ctx = this.ctx;
    const tw = ctx.measureText(text).width;
    const left = align === 'center' ? x - tw / 2 - 8 : x;
    ctx.save();
    ctx.shadowColor = 'rgba(17,24,39,0.18)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(left, y - 11, tw + 16, 22, 11);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, left + 8, y + 0.5);
  }
}
