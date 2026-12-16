import { AppState, FT, IN, Item, Pt, Room, rectPts, uid } from './model';

const KEY = 'room-planner-v1';

function defaultState(): AppState {
  const id = uid();
  return {
    units: 'imperial',
    activeRoom: id,
    rooms: [
      {
        id,
        name: 'Living room',
        w: 14 * FT,
        l: 12 * FT,
        h: 8 * FT,
        pts: rectPts(14 * FT, 12 * FT),
        items: [
          { id: uid(), name: 'Sofa', w: 84 * IN, d: 36 * IN, h: 34 * IN, x: 7 * FT, y: 18 * IN, rot: 0, color: '#7c9cbf', shape: 'sofa', z: 0 },
          { id: uid(), name: 'Coffee table', w: 48 * IN, d: 24 * IN, h: 18 * IN, x: 7 * FT, y: 66 * IN, rot: 0, color: '#b08968', shape: 'table', z: 0 },
        ],
      },
    ],
  };
}

export function isValidState(s: unknown): s is AppState {
  const a = s as AppState;
  return (
    !!a &&
    (a.units === 'imperial' || a.units === 'metric') &&
    Array.isArray(a.rooms) &&
    a.rooms.length > 0 &&
    a.rooms.every(
      (r) =>
        typeof r.id === 'string' &&
        [r.w, r.l, r.h].every((n) => Number.isFinite(n) && n > 0) &&
        (r.pts === undefined ||
          (Array.isArray(r.pts) && r.pts.length >= 3 && r.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))) &&
        Array.isArray(r.items) &&
        r.items.every((i) => typeof i.id === 'string' && [i.w, i.d, i.h, i.x, i.y, i.rot].every(Number.isFinite)),
    )
  );
}

/** Bring plans saved by earlier versions up to date. */
function migrate(s: AppState): AppState {
  for (const r of s.rooms) {
    if (!r.pts) r.pts = rectPts(r.w, r.l);
    for (const it of r.items) if (!Number.isFinite(it.z)) it.z = 0; // plans from before items had a height off the floor
  }
  return s;
}

function load(): AppState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (isValidState(s)) return migrate(s);
  } catch {
    /* fall through to a fresh plan */
  }
  return defaultState();
}

export let state: AppState = load();
export interface ShapeEdit {
  sel: { kind: 'corner' | 'wall'; i: number } | null;
  drawing: Pt[] | null; // corners placed so far while drawing a new outline
}

export const ui = {
  selectedId: null as string | null,
  shape: null as ShapeEdit | null, // non-null while the walls are being edited
};

let history = [JSON.stringify(state)];
let hIndex = 0;
const listeners: (() => void)[] = [];

export const subscribe = (f: () => void) => listeners.push(f);
export const notify = () => listeners.forEach((f) => f());

export function room(): Room {
  return state.rooms.find((r) => r.id === state.activeRoom) ?? state.rooms[0];
}

export function selected(): Item | undefined {
  return room().items.find((i) => i.id === ui.selectedId);
}

/** Record the current state as an undo step, save it, and redraw. */
export function commit() {
  const s = JSON.stringify(state);
  if (s !== history[hIndex]) {
    history = history.slice(0, hIndex + 1);
    history.push(s);
    if (history.length > 100) history.shift();
    hIndex = history.length - 1;
    localStorage.setItem(KEY, s);
  }
  notify();
}

function restore(i: number) {
  hIndex = i;
  state = JSON.parse(history[i]);
  localStorage.setItem(KEY, history[i]);
  if (!selected()) ui.selectedId = null;
  if (ui.shape) ui.shape.sel = null;
  notify();
}

export const canUndo = () => hIndex > 0;
export const canRedo = () => hIndex < history.length - 1;
export const undo = () => canUndo() && restore(hIndex - 1);
export const redo = () => canRedo() && restore(hIndex + 1);

export function replaceState(s: AppState) {
  state = migrate(s);
  if (!state.rooms.some((r) => r.id === state.activeRoom)) state.activeRoom = state.rooms[0].id;
  ui.selectedId = null;
  commit();
}
