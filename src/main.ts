import './style.css';
import { CATALOG, CatalogEntry } from './catalog';
import {
  FT,
  IN,
  Item,
  Units,
  conflicts,
  fmt,
  halfExtents,
  inPoly,
  inWall,
  isRect,
  outsideRoom,
  parseLen,
  rectPts,
  setWallLength,
  uid,
  wallLength,
} from './model';
import { placeItem } from './placement';
import { Plan2D } from './plan2d';
import * as S from './store';
import type { View3D } from './view3d';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const dialog = (id: string) => $<HTMLDialogElement>(id);
const units = (): Units => S.state.units;
const grid = () => (units() === 'imperial' ? IN : 10);

const plan = new Plan2D($<HTMLCanvasElement>('plan'));
let view3d: View3D | null = null;
let mode: '2d' | '3d' = '2d';

// ---------- item editor ----------

function flashInvalid(el: HTMLInputElement) {
  el.classList.add('invalid');
  setTimeout(() => el.classList.remove('invalid'), 900);
}

const syncers: (() => void)[] = [];

/** Wire a length input to a property of the selected item. */
function lenField(id: string, get: (it: Item) => number, set: (it: Item, mm: number) => void, min: number) {
  const el = input(id);
  el.addEventListener('change', () => {
    const it = S.selected();
    if (!it) return;
    const v = parseLen(el.value, units());
    if (v === null || v < min) flashInvalid(el);
    else set(it, v);
    el.value = fmt(get(it), units());
    S.commit();
  });
  el.addEventListener('focus', () => el.select());
  syncers.push(() => {
    const it = S.selected();
    if (it && document.activeElement !== el) el.value = fmt(get(it), units());
  });
}

// Keep the item's top-left corner in place when its size changes, so "from wall" distances stay put.
function resize(it: Item, apply: () => void) {
  const before = halfExtents(it);
  const left = it.x - before.hx;
  const top = it.y - before.hy;
  apply();
  const after = halfExtents(it);
  it.x = left + after.hx;
  it.y = top + after.hy;
}

lenField('fW', (it) => it.w, (it, v) => resize(it, () => (it.w = v)), 1);
lenField('fD', (it) => it.d, (it, v) => resize(it, () => (it.d = v)), 1);
lenField('fH', (it) => it.h, (it, v) => (it.h = v), 1);
lenField('fZ', (it) => it.z, (it, v) => (it.z = v), 0);
lenField('fX', (it) => it.x - halfExtents(it).hx, (it, v) => (it.x = v + halfExtents(it).hx), 0);
lenField('fY', (it) => it.y - halfExtents(it).hy, (it, v) => (it.y = v + halfExtents(it).hy), 0);

input('fName').addEventListener('change', () => {
  const it = S.selected();
  if (!it) return;
  it.name = input('fName').value.trim() || it.name;
  S.commit();
});

function setRotation(it: Item, deg: number) {
  resize(it, () => (it.rot = ((deg % 360) + 360) % 360));
}

input('fR').addEventListener('change', () => {
  const it = S.selected();
  const v = Number(input('fR').value);
  if (!it) return;
  if (Number.isFinite(v)) setRotation(it, v);
  else flashInvalid(input('fR'));
  S.commit();
});

input('fC').addEventListener('input', () => {
  const it = S.selected();
  if (!it) return;
  it.color = input('fC').value;
  S.notify();
});
input('fC').addEventListener('change', () => S.commit());

$('rot90').addEventListener('click', () => {
  const it = S.selected();
  if (!it) return;
  // Rotate around the item's centre, then nudge it back inside the walls if the turn pushed it out
  it.rot = (it.rot + 90) % 360;
  const r = S.room();
  const { hx, hy } = halfExtents(it);
  if (hx * 2 <= r.w) it.x = Math.min(r.w - hx, Math.max(hx, it.x));
  if (hy * 2 <= r.l) it.y = Math.min(r.l - hy, Math.max(hy, it.y));
  S.commit();
});

// Doors: step through hinge left/right, opening in/out, then sliding (no swing)
$('flipBtn').addEventListener('click', () => {
  const it = S.selected();
  if (!it) return;
  it.flip = ((it.flip ?? 0) + 1) % 5;
  S.commit();
});

$('dup').addEventListener('click', () => {
  const it = S.selected();
  if (!it) return;
  const r = S.room();
  const copy: Item = { ...it, id: uid() };
  const { hx, hy } = halfExtents(copy);
  copy.x = Math.min(Math.max(hx, r.w - hx), it.x + 6 * IN);
  copy.y = Math.min(Math.max(hy, r.l - hy), it.y + 6 * IN);
  if (inWall(copy) || copy.wall) placeItem(r, copy, it.x + copy.w + 2 * IN, it.y + copy.w + 2 * IN, 100, grid(), true);
  r.items.push(copy);
  S.ui.selectedId = copy.id;
  S.commit();
});

$('del').addEventListener('click', () => {
  const r = S.room();
  r.items = r.items.filter((i) => i.id !== S.ui.selectedId);
  S.ui.selectedId = null;
  S.commit();
});

$('closeSheet').addEventListener('click', () => {
  S.ui.selectedId = null;
  S.notify();
});

// ---------- header ----------

const roomSel = $<HTMLSelectElement>('roomSel');
const NEW_ROOM = '__new__';

roomSel.addEventListener('change', () => {
  S.ui.selectedId = null;
  S.ui.shape = null;
  if (roomSel.value === NEW_ROOM) {
    const id = uid();
    S.state.rooms.push({ id, name: `Room ${S.state.rooms.length + 1}`, w: 12 * FT, l: 10 * FT, h: 8 * FT, pts: rectPts(12 * FT, 10 * FT), items: [] });
    S.state.activeRoom = id;
    S.commit();
    openRoomDialog();
  } else {
    S.state.activeRoom = roomSel.value;
    S.commit();
  }
});

$('undo').addEventListener('click', () => S.undo());
$('redo').addEventListener('click', () => S.redo());
$('b2d').addEventListener('click', () => setMode('2d'));
$('b3d').addEventListener('click', () => setMode('3d'));
$('fitBtn').addEventListener('click', () => (mode === '2d' ? plan.refit() : view3d?.resetCamera()));

async function setMode(m: '2d' | '3d') {
  mode = m;
  if (m === '3d') S.ui.shape = null;
  $('b2d').classList.toggle('on', m === '2d');
  $('b3d').classList.toggle('on', m === '3d');
  $('plan').hidden = m === '3d';
  $('three').hidden = m === '2d';
  if (m === '3d' && !view3d) {
    const { View3D } = await import('./view3d');
    view3d = new View3D($('three'));
    view3d.onSelect = (id) => {
      if (S.ui.selectedId === id) return;
      S.ui.selectedId = id;
      S.notify();
    };
    view3d.onMove = () => S.notify();
    view3d.onDrop = () => S.commit();
  }
  render();
}

// ---------- dialogs ----------

document.querySelectorAll<HTMLElement>('[data-close]').forEach((b) =>
  b.addEventListener('click', () => b.closest('dialog')!.close()),
);
// Tapping the dimmed backdrop closes a dialog
document.querySelectorAll('dialog').forEach((d) =>
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  }),
);

/** If an item clashes with something where it is, move it to the nearest free spot: along the walls, or across the floor. */
function settle(it: Item, spot: { x: number; y: number }) {
  const r = S.room();
  const onWall = inWall(it) || !!it.wall;
  if (!conflicts(r).has(it.id)) return;
  const tries: { x: number; y: number }[] = [];
  if (onWall) {
    r.pts.forEach((a, i) => {
      const b = r.pts[(i + 1) % r.pts.length];
      const steps = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / (6 * IN)));
      if (!a.open) for (let k = 1; k < steps; k++) tries.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps });
    });
  } else {
    for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) tries.push({ x: (r.w * i) / 16, y: (r.l * j) / 16 });
  }
  tries.sort((p, q) => Math.hypot(p.x - spot.x, p.y - spot.y) - Math.hypot(q.x - spot.x, q.y - spot.y));
  const first = { x: it.x, y: it.y, rot: it.rot };
  const free = tries.some((p) => {
    if (onWall) placeItem(r, it, p.x, p.y, 100, grid(), true);
    else Object.assign(it, p);
    return !conflicts(r).has(it.id);
  });
  if (!free) Object.assign(it, first);
}

function addFromCatalog(c: CatalogEntry) {
  const r = S.room();
  // Drop it at the spot inside the walls that is nearest the middle (the middle of an L-shaped room can be outside it)
  let spot = { x: r.w / 2, y: r.l / 2 };
  let best = Infinity;
  for (let i = 1; i < 12; i++)
    for (let j = 1; j < 12; j++) {
      const p = { x: (r.w * i) / 12, y: (r.l * j) / 12 };
      const dist = Math.hypot(p.x - r.w / 2, p.y - r.l / 2);
      if (dist < best && inPoly(p, r.pts)) {
        best = dist;
        spot = p;
      }
    }
  const it: Item = {
    id: uid(),
    name: c.name,
    w: c.w * IN,
    d: c.d * IN,
    h: c.h * IN,
    x: spot.x,
    y: spot.y,
    rot: 0,
    color: c.color,
    shape: c.shape,
    z: (c.z ?? 0) * IN,
  };
  if (c.wall) it.wall = true;
  // Doors, windows and wall-hung things start on the wall nearest the middle of the room
  if (inWall(it) || it.wall) placeItem(r, it, spot.x, spot.y, 100, grid(), true);
  r.items.push(it);
  settle(it, spot);
  S.ui.selectedId = it.id;
  dialog('catalogDlg').close();
  S.commit();
}

$('addBtn').addEventListener('click', () => {
  const host = $('catalog');
  host.replaceChildren();
  for (const group of CATALOG) {
    const h = document.createElement('h3');
    h.textContent = group.group;
    if (group.note) {
      const note = document.createElement('span');
      note.textContent = group.note;
      h.append(note);
    }
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (const c of group.items) {
      const b = document.createElement('button');
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = c.color;
      const text = document.createElement('span');
      text.textContent = c.name;
      const dims = document.createElement('small');
      dims.textContent =
        group.group === 'Custom'
          ? 'Any size you enter'
          : inWall({ shape: c.shape } as Item)
            ? `${fmt(c.w * IN, units())} wide, ${fmt(c.h * IN, units())} high`
            : `${fmt(c.w * IN, units())} × ${fmt(c.d * IN, units())} × ${fmt(c.h * IN, units())}`;
      text.append(dims);
      b.append(sw, text);
      b.addEventListener('click', () => addFromCatalog(c));
      grid.append(b);
    }
    host.append(h, grid);
  }
  dialog('catalogDlg').showModal();
});

function openRoomDialog() {
  const r = S.room();
  input('rName').value = r.name;
  input('rW').value = fmt(r.w, units());
  input('rL').value = fmt(r.l, units());
  input('rH').value = fmt(r.h, units());
  $('rErr').hidden = true;
  // Width and length only describe a plain rectangle; other shapes are sized wall by wall
  const rect = isRect(r);
  $('rWLabel').hidden = $('rLLabel').hidden = !rect;
  $('rCustom').hidden = rect;
  $('rCustom').textContent = `Custom shape, ${fmt(r.w, units())} × ${fmt(r.l, units())} overall. Use "Draw or reshape walls" to change it.`;
  $<HTMLButtonElement>('rDelete').disabled = S.state.rooms.length < 2;
  dialog('roomDlg').showModal();
}

$('roomEdit').addEventListener('click', openRoomDialog);

$('roomForm').addEventListener('submit', (e) => {
  const r = S.room();
  const rect = isRect(r);
  const w = rect ? parseLen(input('rW').value, units()) : r.w;
  const l = rect ? parseLen(input('rL').value, units()) : r.l;
  const h = parseLen(input('rH').value, units());
  if (!w || !l || !h || w < 300 || l < 300 || h < 300) {
    e.preventDefault();
    $('rErr').textContent =
      units() === 'imperial'
        ? 'Enter each size like 12\' 6" or 150 (inches). The minimum is 1 ft.'
        : 'Enter each size like 380 (cm) or 3.8m. The minimum is 30 cm.';
    $('rErr').hidden = false;
    return;
  }
  r.name = input('rName').value.trim() || r.name;
  if (rect && (w !== r.w || l !== r.l)) r.pts = rectPts(w, l);
  r.w = w;
  r.l = l;
  r.h = h;
  S.commit();
});

// ---------- walls (room shape) ----------

function editWalls() {
  dialog('roomDlg').close();
  S.ui.selectedId = null;
  S.ui.shape = { sel: null, drawing: null };
  if (mode === '3d') setMode('2d');
  else S.notify();
}

function doneWalls() {
  S.ui.shape = null;
  // Anything the new walls left stranded outside the room, or a door whose wall moved, comes back in
  const r = S.room();
  for (const it of r.items) if (outsideRoom(it, r)) settle(it, { x: it.x, y: it.y });
  S.commit();
}

$('wallsBtn').addEventListener('click', () => (S.ui.shape ? doneWalls() : editWalls()));
$('rWalls').addEventListener('click', editWalls);
$('sbDone').addEventListener('click', doneWalls);

$('sbLen').addEventListener('change', () => {
  const sel = S.ui.shape?.sel;
  const el = input('sbLen');
  if (sel?.kind !== 'wall') return;
  const v = parseLen(el.value, units());
  if (v === null || v < 10) {
    flashInvalid(el);
    S.notify();
    return;
  }
  setWallLength(S.room().pts, sel.i, v);
  plan.shapeChanged();
  el.value = fmt(wallLength(S.room().pts, sel.i), units());
});
input('sbLen').addEventListener('focus', () => input('sbLen').select());

function deleteCorner() {
  const shape = S.ui.shape;
  const pts = S.room().pts;
  if (shape?.sel?.kind !== 'corner' || pts.length <= 3) return;
  pts.splice(shape.sel.i, 1);
  shape.sel = null;
  plan.shapeChanged();
}
$('sbDelete').addEventListener('click', deleteCorner);

$('sbRect').addEventListener('click', () => {
  const r = S.room();
  r.pts = rectPts(r.w, r.l);
  S.ui.shape!.sel = null;
  plan.shapeChanged();
});

$('sbDraw').addEventListener('click', () => {
  S.ui.shape = { sel: null, drawing: [] };
  S.notify();
});
$('sbUndoPt').addEventListener('click', () => {
  S.ui.shape?.drawing?.pop();
  S.notify();
});
$('sbCancel').addEventListener('click', () => {
  S.ui.shape = { sel: null, drawing: null };
  S.notify();
});
$('sbFinish').addEventListener('click', () => plan.finishDrawing(false));

$('sbOpen').addEventListener('click', () => {
  const sel = S.ui.shape?.sel;
  if (sel?.kind !== 'wall') return;
  const p = S.room().pts[sel.i];
  if (p.open) delete p.open;
  else p.open = true;
  S.commit();
});

function renderShapeBar() {
  const shape = S.ui.shape;
  $('shapeBar').hidden = !shape;
  $('wallsBtn').classList.toggle('active', !!shape);
  if (!shape) return;
  const drawing = shape.drawing;
  const pts = S.room().pts;
  const sel = drawing ? null : shape.sel;
  $('sbTitle').textContent = drawing ? 'Draw the room' : 'Walls';
  $('sbHint').textContent = drawing
    ? drawing.length < 3
      ? 'Tap to place each corner, going around the room. Press and drag to see the wall length before you let go.'
      : 'Keep adding corners. Tap the first corner to close the room, or "Finish, leave open" to leave the last side without a wall.'
    : sel?.kind === 'wall'
      ? 'Type the exact length for this wall, or remove it to leave this side open to the next space.'
      : sel?.kind === 'corner'
        ? 'Drag the corner to move it. Corners snap into line with each other.'
        : 'Drag a corner to move it, tap + to add a corner, or tap a wall to type its exact length.';
  $('sbWall').hidden = $('sbOpen').hidden = sel?.kind !== 'wall';
  if (sel?.kind === 'wall') $('sbOpen').textContent = pts[sel.i]?.open ? 'Put the wall back' : 'Remove this wall (leave open)';
  if (sel?.kind === 'wall' && document.activeElement !== input('sbLen')) input('sbLen').value = fmt(wallLength(pts, sel.i), units());
  $('sbDelete').hidden = sel?.kind !== 'corner' || pts.length <= 3;
  $('sbDone').hidden = !!drawing;
  // Keep the panel short on phones: whole-shape actions only show when nothing is selected
  $('sbDraw').hidden = $('sbRect').hidden = !!drawing || !!sel;
  $('sbUndoPt').hidden = $('sbCancel').hidden = $('sbFinish').hidden = !drawing;
  $<HTMLButtonElement>('sbUndoPt').disabled = !drawing?.length;
  $<HTMLButtonElement>('sbFinish').disabled = (drawing?.length ?? 0) < 3;
}

$('rDelete').addEventListener('click', () => {
  const r = S.room();
  if (!confirm(`Delete "${r.name}" and everything in it?`)) return;
  S.state.rooms = S.state.rooms.filter((x) => x.id !== r.id);
  S.state.activeRoom = S.state.rooms[0].id;
  S.ui.selectedId = null;
  dialog('roomDlg').close();
  S.commit();
});

$('menuBtn').addEventListener('click', () => {
  $<HTMLSelectElement>('units').value = units();
  dialog('menuDlg').showModal();
});

$('units').addEventListener('change', () => {
  S.state.units = $<HTMLSelectElement>('units').value as Units;
  S.commit();
});

$('exportBtn').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S.state, null, 2)], { type: 'application/json' }));
  a.download = 'room-plan.json';
  a.click();
  URL.revokeObjectURL(a.href);
});

$('importBtn').addEventListener('click', () => input('importFile').click());
input('importFile').addEventListener('change', async () => {
  const file = input('importFile').files?.[0];
  input('importFile').value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!S.isValidState(data)) throw new Error('not a plan');
    if (!confirm('Replace the current plan with the imported one?')) return;
    S.ui.shape = null;
    S.replaceState(data);
    dialog('menuDlg').close();
  } catch {
    alert('That file is not a Room Planner export.');
  }
});

// ---------- keyboard (desktop) ----------

window.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    if (typing) return;
    e.preventDefault();
    e.shiftKey ? S.redo() : S.undo();
  } else if (e.key === 'Escape' && S.ui.shape && !document.querySelector('dialog[open]')) {
    S.ui.shape.drawing ? $('sbCancel').click() : doneWalls();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && S.ui.shape) {
    deleteCorner();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && S.selected()) {
    $('del').click();
  } else if (e.key === 'r' && !typing && S.selected()) {
    $('rot90').click();
  }
});

// ---------- render ----------

function render() {
  const r = S.room();
  roomSel.replaceChildren(
    ...S.state.rooms.map((x) => new Option(x.name, x.id, false, x.id === r.id)),
    new Option('+ New room…', NEW_ROOM),
  );
  $<HTMLButtonElement>('undo').disabled = !S.canUndo();
  $<HTMLButtonElement>('redo').disabled = !S.canRedo();

  const it = S.ui.shape ? undefined : S.selected();
  $('sheet').hidden = !it;
  $('addBtn').hidden = !!S.ui.shape;
  renderShapeBar();
  if (it) {
    if (document.activeElement !== input('fName')) input('fName').value = it.name;
    if (document.activeElement !== input('fR')) input('fR').value = String(+it.rot.toFixed(1));
    input('fC').value = it.color;
    $('flipBtn').hidden = it.shape !== 'door';
    $('rot90').hidden = inWall(it); // a door or window always follows its wall
    syncers.forEach((f) => f());
  }

  if (mode === '2d') plan.draw();
  else view3d?.update(r, S.ui.selectedId, grid());
}

S.subscribe(render);
render();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    // Fetch the 3D code once so it is cached for offline use
    setTimeout(() => import('./view3d').catch(() => {}), 2000);
  });
}
