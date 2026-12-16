import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Item, Room, area2, attachWall, doorSwing, inWall } from './model';
import { placeItem } from './placement';

const M = 0.001; // mm -> metres
const WHITE = new THREE.Color('#ffffff');
const TRIM = new THREE.Color('#f3f4f6');
const SEL = 0x4f46e5;

interface Look {
  opacity?: number;
  glow?: number; // emissive colour, for screens and lamp shades
  edges?: boolean;
}

function material(color: THREE.ColorRepresentation, sel: boolean, look: Look = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.82,
    emissive: sel ? SEL : (look.glow ?? 0x000000),
    emissiveIntensity: sel ? 0.45 : look.glow ? 0.6 : 0,
    transparent: look.opacity !== undefined,
    opacity: look.opacity ?? 1,
  });
}

function finish(g: THREE.Object3D, mesh: THREE.Mesh, sel: boolean, look: Look, edgeAngle = 1) {
  mesh.castShadow = look.opacity === undefined;
  mesh.receiveShadow = true;
  g.add(mesh);
  if (look.edges === false) return;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(mesh.geometry, edgeAngle),
    new THREE.LineBasicMaterial({ color: sel ? 0x4338ca : 0x111827, transparent: true, opacity: sel ? 0.9 : 0.16 }),
  );
  edges.position.copy(mesh.position);
  edges.scale.copy(mesh.scale);
  g.add(edges);
}

/** A box whose underside is at height y. */
function part(g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, sel: boolean, look: Look = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material(color, sel, look));
  mesh.position.set(x, y + h / 2, z);
  finish(g, mesh, sel, look);
}

/** An upright cylinder (or cone section) whose underside is at height y. */
function cyl(g: THREE.Object3D, rTop: number, rBottom: number, h: number, y: number, color: THREE.ColorRepresentation, sel: boolean, look: Look = {}) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, 28), material(color, sel, look));
  mesh.position.y = y + h / 2;
  finish(g, mesh, sel, look, 30);
}

/** Small repeatable random numbers, so an item's books look the same on every redraw. */
function seeded(id: string) {
  let s = 0;
  for (const ch of id) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const BOOKS = ['#b45309', '#1d4ed8', '#047857', '#9f1239', '#6d28d9', '#374151', '#d97706', '#0e7490'];

/**
 * Furniture built from simple solids. In the item's own frame x is its width, z its depth and y is up.
 * The back of an item is -z (the top edge in the 2D plan), so its front faces +z, into the room when on a wall.
 */
function buildItem(it: Item, sel: boolean): THREE.Group {
  const g = new THREE.Group();
  const w = it.w * M;
  const d = it.d * M;
  const h = Math.max(it.h * M, 0.005);
  const c = new THREE.Color(it.color);
  const dark = c.clone().multiplyScalar(0.8);
  const light = c.clone().lerp(WHITE, 0.3);
  const leg = Math.min(0.06, w / 4, d / 4);
  const legs = (height: number) => {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) part(g, leg, height, leg, sx * (w / 2 - leg / 2), 0, sz * (d / 2 - leg / 2), dark, sel);
  };
  // Round things are modelled as circles of diameter w, then stretched to the item's depth
  const round = new THREE.Group();
  round.scale.z = d / w;

  switch (it.shape) {
    case 'table': {
      const top = Math.min(0.05, h * 0.2);
      legs(h - top);
      part(g, w, top, d, 0, h - top, 0, c, sel);
      break;
    }
    case 'chair': {
      const seat = h * 0.45;
      const back = Math.min(0.06, d * 0.2);
      legs(seat - 0.04);
      part(g, w, 0.04, d, 0, seat - 0.04, 0, c, sel);
      part(g, w, h - seat, back, 0, seat, -d / 2 + back / 2, c, sel);
      break;
    }
    case 'sofa': {
      const seat = h * 0.45;
      const back = d * 0.25;
      const arm = Math.min(w * 0.12, 0.2);
      part(g, w, seat * 0.55, d, 0, 0, 0, dark, sel);
      part(g, w - arm * 2, seat * 0.45, d - back, 0, seat * 0.55, back / 2, light, sel);
      part(g, w, h - seat * 0.55, back, 0, seat * 0.55, -d / 2 + back / 2, c, sel);
      for (const sx of [-1, 1]) part(g, arm, h * 0.3 + seat * 0.45, d - back, sx * (w / 2 - arm / 2), seat * 0.55, back / 2, c, sel);
      break;
    }
    case 'bed': {
      const head = Math.min(0.08, d * 0.05);
      const base = h * 0.35;
      const mattress = h * 0.25;
      const pw = w * 0.36;
      const pd = Math.min(d * 0.16, w * 0.3);
      part(g, w, h, head, 0, 0, -d / 2 + head / 2, dark, sel);
      part(g, w, base, d - head, 0, 0, head / 2, dark, sel);
      part(g, w * 0.98, mattress, d - head, 0, base, head / 2, c.clone().lerp(WHITE, 0.75), sel);
      part(g, w * 0.98, 0.03, (d - head) * 0.6, 0, base + mattress, head / 2 + (d - head) * 0.2, c, sel);
      for (const sx of [-1, 1])
        part(g, pw, 0.1, pd, sx * (w / 2 - w * 0.09 - pw / 2), base + mattress, -d / 2 + head + d * 0.04 + pd / 2, WHITE, sel);
      break;
    }
    case 'tv': {
      part(g, w, h, d, 0, 0, 0, '#1f2937', sel);
      part(g, w * 0.97, h * 0.94, 0.004, 0, h * 0.03, d / 2 + 0.002, '#0b1220', sel, { glow: 0x172554, edges: false });
      break;
    }
    case 'picture': {
      part(g, w, h, d, 0, 0, 0, '#374151', sel);
      part(g, w * 0.88, h * 0.88, 0.004, 0, h * 0.06, d / 2 + 0.002, c, sel, { edges: false });
      break;
    }
    case 'bookcase': {
      const t = Math.min(0.02, w / 10);
      const levels = Math.max(1, Math.round(h / 0.36));
      const gap = (h - t) / levels;
      for (const sx of [-1, 1]) part(g, t, h, d, sx * (w / 2 - t / 2), 0, 0, c, sel);
      part(g, w - t * 2, h, 0.008, 0, 0, -d / 2 + 0.004, dark, sel, { edges: false });
      const rnd = seeded(it.id);
      for (let k = 0; k <= levels; k++) {
        part(g, w - t * 2, t, d - 0.008, 0, k * gap, 0.004, c, sel);
        if (k === levels) break;
        // a few runs of books on each shelf
        let x = -w / 2 + t + 0.01;
        while (x < w / 2 - t - 0.06) {
          const bw = Math.min(0.05 + rnd() * 0.16, w / 2 - t - 0.01 - x);
          const bh = (gap - t) * (0.55 + rnd() * 0.35);
          if (rnd() > 0.2) part(g, bw, bh, d * 0.65, x + bw / 2, k * gap + t, -d * 0.1, BOOKS[Math.floor(rnd() * BOOKS.length)], sel);
          x += bw + 0.008;
        }
      }
      break;
    }
    case 'drawers': {
      const n = Math.min(6, Math.max(1, Math.round(h / 0.25)));
      const space = 0.012;
      const fh = (h - 0.03 - space * (n - 1)) / n;
      part(g, w, h, d, 0, 0, 0, c, sel);
      for (let k = 0; k < n; k++) {
        const y = 0.015 + k * (fh + space);
        part(g, w - 0.03, fh, 0.015, 0, y, d / 2 + 0.0075, light, sel);
        part(g, Math.min(0.14, w * 0.3), 0.012, 0.018, 0, y + fh * 0.6, d / 2 + 0.024, '#4b5563', sel, { edges: false });
      }
      break;
    }
    case 'round':
      cyl(round, w / 2, w / 2, h, 0, c, sel);
      break;
    case 'roundtable': {
      const top = Math.min(0.04, h * 0.2);
      cyl(round, w * 0.28, w * 0.3, 0.03, 0, dark, sel);
      cyl(round, 0.05, 0.05, h - top - 0.03, 0.03, dark, sel);
      cyl(round, w / 2, w / 2, top, h - top, c, sel);
      break;
    }
    case 'plant': {
      const pot = h * 0.28;
      cyl(round, w * 0.3, w * 0.22, pot, 0, '#b4613c', sel);
      const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(w / 2, 1), material(c, sel));
      leaves.scale.y = (h - pot) / w;
      leaves.position.y = pot + (h - pot) / 2;
      finish(round, leaves, sel, { edges: false });
      break;
    }
    case 'lamp': {
      const shade = Math.min(h * 0.22, 0.35);
      cyl(round, w * 0.32, w * 0.35, 0.03, 0, '#374151', sel);
      cyl(round, 0.015, 0.015, h - shade - 0.03, 0.03, '#374151', sel, { edges: false });
      cyl(round, w * 0.32, w / 2, shade, h - shade, c, sel, { glow: 0xfde68a });
      break;
    }
    case 'door': {
      const j = 0.05;
      const sw = doorSwing(it);
      for (const sx of [-1, 1]) part(g, j, h, d, sx * (w / 2 - j / 2), 0, 0, TRIM, sel);
      part(g, w - j * 2, j, d, 0, h - j, 0, TRIM, sel);
      part(g, w - j * 2, h - j, 0.04, 0, 0, 0, c, sel);
      // handle on the side away from the hinge
      part(g, 0.03, 0.03, 0.12, -(sw?.hinge ?? -1) * (w / 2 - j - 0.08), Math.min(1, h * 0.5), 0, '#6b7280', sel, { edges: false });
      break;
    }
    case 'window': {
      const f = Math.min(0.05, w / 6, h / 6);
      for (const sx of [-1, 1]) part(g, f, h, d, sx * (w / 2 - f / 2), 0, 0, TRIM, sel);
      for (const y of [0, h - f]) part(g, w - f * 2, f, d, 0, y, 0, TRIM, sel);
      part(g, 0.03, h - f * 2, 0.03, 0, f, 0, TRIM, sel);
      part(g, w - f * 2, h - f * 2, 0.008, 0, f, 0, '#bfdbfe', sel, { opacity: 0.35, edges: false });
      break;
    }
    case 'opening': {
      const j = 0.03;
      for (const sx of [-1, 1]) part(g, j, h, d, sx * (w / 2 - j / 2), 0, 0, TRIM, sel);
      part(g, w - j * 2, j, d, 0, h - j, 0, TRIM, sel);
      break;
    }
    default:
      part(g, w, h, d, 0, 0, 0, c, sel);
  }

  if (round.children.length) g.add(round);
  g.position.set(it.x * M, it.z * M, it.y * M);
  g.rotation.y = (-it.rot * Math.PI) / 180;
  g.userData.id = it.id;
  return g;
}

/** A plank floor drawn once onto a canvas; one tile covers 1.6 m. */
function woodTexture(): THREE.Texture {
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const rnd = seeded('floor');
  const rows = 8;
  const ph = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * size * 0.5;
    while (x < size) {
      const len = size * (0.35 + rnd() * 0.35);
      const shade = 205 + Math.floor(rnd() * 26);
      // The tile repeats, so a plank that runs off the right edge continues from the left
      for (const at of x + len > size ? [x, x - size] : [x]) {
        ctx.fillStyle = `rgb(${shade}, ${shade - 22}, ${shade - 58})`;
        ctx.fillRect(at, r * ph, len, ph);
        ctx.fillStyle = 'rgba(90,60,30,0.22)';
        ctx.fillRect(at + len - 1, r * ph, 1.5, ph);
      }
      x += len;
    }
    ctx.fillStyle = 'rgba(90,60,30,0.22)';
    ctx.fillRect(0, r * ph, size, 1.5);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / 1.6, 1 / 1.6);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 3D view of the active room. Drag empty space to orbit, pinch or scroll to zoom,
 * tap an item to select it and drag an item to slide it across the floor or along a wall.
 */
export class View3D {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.05, 300);
  private controls: OrbitControls;
  private content = new THREE.Group();
  private items: THREE.Group[] = [];
  private camKey = '';
  private room: Room | null = null;
  private grid = 25.4;
  private queued = false;
  private sun = new THREE.DirectionalLight(0xffffff, 1.5);
  private wood = woodTexture();
  private drag: { id: string; plane: THREE.Plane; dx: number; dy: number; moved: boolean } | null = null;
  onSelect: (id: string | null) => void = () => {};
  onMove: () => void = () => {}; // an item is being dragged
  onDrop: () => void = () => {}; // the drag finished

  constructor(private el: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    el.appendChild(this.renderer.domElement);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color('#f3f4f6');
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xe5e7eb, 1.6), new THREE.AmbientLight(0xffffff, 1.1));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target, this.content);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.addEventListener('change', () => this.render());
    new ResizeObserver(() => this.resize()).observe(el);

    const dom = this.renderer.domElement;
    let start: { x: number; y: number } | null = null;
    // Capture phase, so an item is grabbed before the orbit controls start turning the camera
    dom.addEventListener(
      'pointerdown',
      (e) => {
        start = { x: e.clientX, y: e.clientY };
        if (!e.isPrimary || !this.room) return;
        const hit = this.ray(e)
          .intersectObjects(this.items, true)
          .find((h) => (h.object as THREE.Mesh).isMesh);
        if (!hit) return;
        let o: THREE.Object3D = hit.object;
        while (o.parent && !o.userData.id) o = o.parent;
        const it = this.room.items.find((i) => i.id === o.userData.id);
        if (!it) return;
        // Slide on a level plane through the point that was grabbed
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hit.point.y);
        this.drag = { id: it.id, plane, dx: hit.point.x / M - it.x, dy: hit.point.z / M - it.y, moved: false };
        this.controls.enabled = false;
        dom.setPointerCapture(e.pointerId);
      },
      { capture: true },
    );
    dom.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || !this.room || !start) return;
      if (!d.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      const p = this.ray(e).ray.intersectPlane(d.plane, new THREE.Vector3());
      const it = this.room.items.find((i) => i.id === d.id);
      if (!p || !it) return;
      d.moved = true;
      placeItem(this.room, it, p.x / M - d.dx, p.z / M - d.dy, 70, this.grid);
      this.onMove();
    });
    const end = (e: PointerEvent) => {
      if (this.drag) {
        const { moved, id } = this.drag;
        this.drag = null;
        this.controls.enabled = true;
        if (moved) this.onDrop();
        // Selecting waits until the finger lifts: opening the editor mid-drag would resize the view under it
        this.onSelect(id);
      } else if (start && e.type === 'pointerup' && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) {
        this.onSelect(null); // tapped empty space
      }
      start = null;
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
  }

  private ray(e: PointerEvent) {
    const b = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1),
      this.camera,
    );
    return ray;
  }

  private resize() {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  private render() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.renderer.render(this.scene, this.camera);
    });
  }

  resetCamera() {
    if (!this.room) return;
    const w = this.room.w * M;
    const l = this.room.l * M;
    const h = this.room.h * M;
    // Back the camera off until the whole room fits, whichever way the screen is turned.
    const radius = Math.hypot(w, l, h) / 2;
    const vFov = (this.camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const dist = (radius / Math.sin(Math.min(vFov, hFov) / 2)) * 0.82;
    const dir = new THREE.Vector3(0.35, 0.75, 0.9).normalize();
    this.controls.target.set(w / 2, h * 0.3, l / 2);
    this.camera.position.copy(this.controls.target).addScaledVector(dir, dist);
    this.controls.minDistance = 0.3;
    this.controls.maxDistance = dist * 3;
    this.controls.update();
    this.render();
  }

  update(room: Room, selectedId: string | null, grid: number) {
    this.room = room;
    this.grid = grid;
    this.content.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.content.clear();
    this.items = [];

    const w = room.w * M;
    const l = room.l * M;
    const h = room.h * M;

    // Sun follows the room so its shadow covers the whole floor
    const diag = Math.hypot(w, l);
    this.sun.position.set(w / 2 + diag * 0.6, h + diag * 0.9, l / 2 + diag * 0.45);
    this.sun.target.position.set(w / 2, 0, l / 2);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -diag * 0.75;
    cam.right = cam.top = diag * 0.75;
    cam.near = 0.1;
    cam.far = h + diag * 3;
    cam.updateProjectionMatrix();

    // Floor follows the room's outline. A shape drawn in x/-y lands on x/z once laid flat.
    const pts = room.pts.map((p) => ({ x: p.x * M, z: p.y * M }));
    const floor = new THREE.Mesh(
      new THREE.ShapeGeometry(new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)))),
      new THREE.MeshStandardMaterial({ map: this.wood, roughness: 0.85, side: THREE.DoubleSide }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.content.add(floor);

    // One panel per wall, showing only its inside face, so walls nearest the camera never block the view.
    // Doors, windows and doorways cut holes through the wall they sit in.
    const clockwise = area2(room.pts) > 0;
    const holesFor = new Map<number, { x0: number; x1: number; y0: number; y1: number }[]>();
    for (const it of room.items) {
      const on = inWall(it) ? attachWall(room, it) : null;
      if (!on) continue;
      const along = (clockwise ? on.t : on.len - on.t) * M;
      const hole = {
        x0: Math.max(0.002, along - (it.w * M) / 2),
        x1: Math.min(on.len * M - 0.002, along + (it.w * M) / 2),
        y0: Math.max(0.002, it.z * M),
        y1: Math.min(h - 0.002, (it.z + it.h) * M),
      };
      const list = holesFor.get(on.i) ?? [];
      const clash = list.some((o) => hole.x0 < o.x1 + 0.005 && o.x0 < hole.x1 + 0.005 && hole.y0 < o.y1 + 0.005 && o.y0 < hole.y1 + 0.005);
      if (!clash && hole.x1 - hole.x0 > 0.01 && hole.y1 - hole.y0 > 0.01) list.push(hole);
      holesFor.set(on.i, list);
    }

    const frame: number[] = [];
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.001 || room.pts[i].open) return;
      // Lay the panel out from whichever end makes its face point into the room
      const from = clockwise ? a : b;
      const to = clockwise ? b : a;
      const shape = new THREE.Shape([
        new THREE.Vector2(0, 0),
        new THREE.Vector2(len, 0),
        new THREE.Vector2(len, h),
        new THREE.Vector2(0, h),
      ]);
      for (const o of holesFor.get(i) ?? [])
        shape.holes.push(
          new THREE.Path([
            new THREE.Vector2(o.x0, o.y0),
            new THREE.Vector2(o.x0, o.y1),
            new THREE.Vector2(o.x1, o.y1),
            new THREE.Vector2(o.x1, o.y0),
          ]),
        );
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: '#fbfbfa', roughness: 1 }));
      m.position.set(from.x, 0, from.z);
      m.rotation.y = -Math.atan2(to.z - from.z, to.x - from.x);
      m.receiveShadow = true;
      this.content.add(m);
      frame.push(a.x, 0, a.z, b.x, 0, b.z, a.x, h, a.z, b.x, h, b.z, a.x, 0, a.z, a.x, h, a.z, b.x, 0, b.z, b.x, h, b.z);
    });
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.Float32BufferAttribute(frame, 3));
    this.content.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x111827, transparent: true, opacity: 0.3 })));

    for (const it of room.items) {
      const g = buildItem(it, it.id === selectedId);
      this.items.push(g);
      this.content.add(g);
    }

    const key = `${room.id}|${room.w}|${room.l}`;
    this.resize();
    if (key !== this.camKey && this.el.clientWidth) {
      this.camKey = key;
      this.resetCamera();
    }
  }
}
