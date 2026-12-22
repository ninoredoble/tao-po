// The place: a painted steel gate, the street behind it, and the shop's counter in front of us.
import * as T from 'three';
import { Sculpt, ball, felt, horn, outline } from './sculpt';
import { feltMaterial } from './materials';

export const C = {
  mint: '#9edcc0',
  mintDeep: '#5fb596',
  red: '#d8321a',
  sky: '#ffdc8f',
  skyLow: '#ffe9b8',
  ink: '#1c2b26',
  paper: '#fffaf0',
  wood: '#a8653a',
};
export const GATE_TOP = 1.5;

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Both leaves share one painted picture, so the word runs across the gap. */
function paintGate(W: number) {
  const px = 330,
    w = Math.round(W * 2 * px),
    h = Math.round(1.22 * px),
    c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  seed = 11;
  x.fillStyle = C.mint;
  x.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) {
    const X = rnd() * w,
      Y = rnd() * h,
      r = 60 + rnd() * 180,
      g = x.createRadialGradient(X, Y, 0, X, Y, r);
    const a = rnd() > 0.5 ? '255,255,240' : '40,130,105';
    g.addColorStop(0, `rgba(${a},.1)`);
    g.addColorStop(1, `rgba(${a},0)`);
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }
  // the lettering: a dark block shade first, then red enamel with brush marks left in it
  const word = (t: string, cx: number, max: number) => {
    let z = h * 0.98;
    x.font = `${z}px "Protest Strike"`;
    const m = x.measureText(t).width;
    if (m > max) z *= max / m;
    x.font = `${z}px "Protest Strike"`;
    x.textAlign = 'center';
    const y = h * (W < 1.9 ? 0.4 : 0.5) + z * 0.355,
      d = Math.max(4, z * 0.03);
    x.fillStyle = '#17634f';
    for (let i = d; i > 0; i--) x.fillText(t, cx - i, y + i);
    const l = document.createElement('canvas');
    l.width = w;
    l.height = h;
    const q = l.getContext('2d')!;
    q.font = x.font;
    q.textAlign = 'center';
    q.fillStyle = C.red;
    q.fillText(t, cx, y);
    q.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 300; i++) {
      q.strokeStyle = rnd() > 0.5 ? `rgba(255,120,80,${rnd() * 0.2})` : `rgba(110,10,0,${rnd() * 0.17})`;
      q.lineWidth = 1 + rnd() * 4;
      const X = cx - max / 2 + rnd() * max,
        Y = rnd() * h;
      q.beginPath();
      q.moveTo(X, Y);
      q.lineTo(X + (rnd() - 0.5) * 8, Y + 40 + rnd() * 160);
      q.stroke();
    }
    q.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 46; i++) {
      q.globalAlpha = 0.6;
      q.beginPath();
      q.ellipse(
        cx - max / 2 + rnd() * max,
        y - rnd() * z * 0.7,
        1 + rnd() * 4,
        1 + rnd() * 3,
        rnd() * 3,
        0,
        7,
      );
      q.fill();
    }
    x.drawImage(l, 0, 0);
  };
  const gap = Math.min(0.42, W * 0.19) * px;
  word('TAO', w / 4 - gap * 0.22, w / 2 - gap - 0.16 * px);
  word('PO!', w * 0.75 + gap * 0.3, w / 2 - gap - 0.16 * px);
  // rust where water sits: along the bottom and in the corners
  for (let i = 0; i < 210; i++) {
    const X = rnd() * w,
      low = rnd() < 0.8,
      Y = low ? h - rnd() ** 2 * h * 0.13 : rnd() * h,
      r = 2 + rnd() * (low ? 14 : 4);
    x.fillStyle = `rgba(${(130 + rnd() * 50) | 0},${(60 + rnd() * 30) | 0},25,${0.12 + rnd() * 0.3})`;
    x.beginPath();
    x.ellipse(X, Y, r, r * (0.4 + rnd() * 0.5), rnd() * 3, 0, 7);
    x.fill();
    if (low && rnd() < 0.3) x.fillRect(X - 1, Y, 2, 10 + rnd() * 30);
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Ribbed sheet steel, the ribs really stand out from it. */
function sheet(W: number, H: number, side: number) {
  const P: number[] = [],
    U: number[] = [],
    I: number[] = [],
    xs: [number, number][] = [],
    step = 0.23,
    n = Math.floor(W / step);
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * (W / n);
    for (const [o, z] of [
      [-0.055, 0],
      [-0.036, 0.022],
      [0.036, 0.022],
      [0.055, 0],
    ] as const)
      xs.push([a + o, z]);
  }
  xs.unshift([0, 0]);
  xs.push([W, 0]);
  for (const [x, z] of xs)
    for (const y of [0, 1]) {
      P.push(side < 0 ? x : -W + x, y * H, z);
      U.push(side < 0 ? x / W / 2 : 0.5 + x / W / 2, y);
    }
  const V: number[] = [],
    UV: number[] = []; // flat faces: do not share points
  for (let i = 0; i < xs.length - 1; i++) {
    const a = i * 2;
    for (const k of [a, a + 2, a + 3, a, a + 3, a + 1]) {
      V.push(P[k * 3]!, P[k * 3 + 1]!, P[k * 3 + 2]!);
      UV.push(U[k * 2]!, U[k * 2 + 1]!);
      I.push(I.length);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(V, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(UV, 2));
  g.computeVertexNormals();
  return g;
}

export interface Gate {
  group: T.Group;
  left: T.Group;
  right: T.Group;
  bolt: T.Group;
  boltAt: T.Vector3;
  W: number;
}

const paintMat = (o: T.MeshStandardMaterialParameters) =>
  new T.MeshStandardMaterial({ roughness: 0.38, metalness: 0, envMapIntensity: 0.55, ...o });

export function makeGate(W: number): Gate {
  const group = new T.Group(),
    tex = paintGate(W),
    front = paintMat({ map: tex, side: T.FrontSide }),
    back = paintMat({ color: '#86cdb0', side: T.BackSide }),
    frame = paintMat({ color: '#8fd4b6' }),
    gold = paintMat({ color: '#ffc62e', roughness: 0.3 }),
    grey = paintMat({ color: '#c9d3d0', roughness: 0.25, metalness: 0.5 });
  const sheetH = 1.13,
    H = GATE_TOP,
    bar = (w: number, h: number, d: number, x: number, y: number, z = 0, m: T.Material = frame) => {
      const b = new T.Mesh(new T.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z);
      b.castShadow = b.receiveShadow = true;
      return b;
    };
  const leaf = (side: number) => {
    const g = new T.Group();
    g.position.x = side * W;
    const L = W - 0.012,
      cx = (-side * L) / 2;
    for (const m of [front, back]) {
      const s = new T.Mesh(sheet(L, sheetH, side), m);
      if (side < 0) s.position.x = 0;
      s.position.y = 0.06;
      s.receiveShadow = true;
      s.castShadow = m === front;
      g.add(s);
    }
    g.add(
      bar(L, 0.075, 0.09, cx, 0.06),
      bar(L, 0.065, 0.085, cx, sheetH + 0.05),
      bar(0.075, H - 0.02, 0.09, -side * 0.04, H / 2),
      bar(0.07, H - 0.02, 0.09, -side * (L - 0.035), H / 2),
    );
    const rail = new T.Mesh(new T.CylinderGeometry(0.058, 0.058, L, 18), frame);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(cx, H - 0.03, 0);
    rail.castShadow = rail.receiveShadow = true;
    g.add(rail);
    // ironwork between the sheet and the rail: rings and little suns
    const n = Math.max(4, Math.round(L / 0.3)),
      y0 = sheetH + 0.08,
      gh = H - 0.09 - y0,
      r = gh / 2,
      ringG = new T.TorusGeometry(r, 0.016, 8, 28),
      stickG = new T.CylinderGeometry(0.013, 0.013, gh, 8),
      petal = felt(
        outline([
          [0, -0.055],
          [0.045, 0],
          [0, 0.055],
          [-0.045, 0],
        ]),
        0.02,
      );
    const rings = new T.InstancedMesh(ringG, frame, n),
      sticks = new T.InstancedMesh(stickG, frame, n + 1),
      suns = new T.InstancedMesh(petal, gold, n),
      M = new T.Matrix4();
    for (let i = 0; i <= n; i++) {
      const X = -side * (0.08 + (L - 0.16) * (i / n));
      M.makeTranslation(X, y0 + r, 0);
      sticks.setMatrixAt(i, M);
      if (i < n) {
        M.makeTranslation(X - (side * (L - 0.16)) / n / 2, y0 + r, 0);
        rings.setMatrixAt(i, M);
        suns.setMatrixAt(i, M);
      }
    }
    for (const m of [rings, sticks, suns]) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      g.add(m);
    }
    group.add(g);
    return g;
  };
  const left = leaf(-1),
    right = leaf(1);
  // the sliding bolt; it lives on the right leaf and holds the left one
  const bolt = new T.Group(),
    boltAt = new T.Vector3(0, W < 1.9 ? 0.4 : 0.66, 0.085);
  const rod = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, 0.56, 16), grey);
  rod.rotation.z = Math.PI / 2;
  const knob = new T.Mesh(new T.CylinderGeometry(0.026, 0.026, 0.13, 12), grey);
  knob.position.set(0.1, -0.05, 0.05);
  knob.rotation.x = 0.9;
  const end = new T.Mesh(ball(16, 12), new T.MeshStandardMaterial({ color: C.red, roughness: 0.3 }));
  end.scale.setScalar(0.055);
  end.position.set(0.1, -0.1, 0.1);
  for (const m of [rod, knob, end]) {
    m.castShadow = true;
    bolt.add(m);
  }
  bolt.position.set(-W, boltAt.y, boltAt.z);
  right.add(bolt);
  const strap = (g: T.Group, x: number) => {
    const s = bar(0.05, 0.13, 0.1, x, boltAt.y, 0.07, gold);
    g.add(s);
  };
  strap(left, W - 0.13);
  strap(right, -W + 0.15);
  strap(right, -W + 0.33);
  const plate = bar(0.46, 0.17, 0.012, -W + 0.25, boltAt.y, 0.05, gold);
  right.add(plate);
  return { group, left, right, bolt, boltAt, W };
}

export function makePosts(W: number, lamps: number[]) {
  const g = new T.Group(),
    wall = new T.MeshStandardMaterial({ color: '#fff0d4', roughness: 0.95 }),
    cap = new T.MeshStandardMaterial({ color: '#f6d9a8', roughness: 0.9 }),
    lamp = new T.MeshStandardMaterial({
      color: '#fffaf0',
      roughness: 0.25,
      emissive: '#ffd27a',
      emissiveIntensity: 0.25,
    });
  const add = (w: number, h: number, d: number, x: number, y: number, m: T.Material, z = 0) => {
    const b = new T.Mesh(new T.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = b.receiveShadow = true;
    g.add(b);
  };
  for (const s of [-1, 1]) {
    add(0.42, 1.78, 0.42, s * (W + 0.22), 0.89, wall);
    add(0.54, 0.1, 0.54, s * (W + 0.22), 1.83, cap);
    add(0.46, 0.07, 0.46, s * (W + 0.22), 1.91, wall);
    if (lamps.includes(s)) {
      const b = new T.Mesh(ball(24, 18), lamp);
      b.scale.setScalar(0.17);
      b.position.set(s * (W + 0.22), 2.1, 0);
      b.castShadow = true;
      g.add(b);
    }
    add(7, 1.36, 0.2, s * (W + 0.43 + 3.5), 0.68, wall);
    add(7, 0.08, 0.32, s * (W + 0.43 + 3.5), 1.4, cap);
  }
  return g;
}

export function makeStreet() {
  const g = new T.Group(),
    flat = (c: string) => new T.MeshBasicMaterial({ color: c });
  const ground = new T.Mesh(
    new T.PlaneGeometry(40, 9),
    new T.MeshStandardMaterial({ color: '#f3cf93', roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, -4.4);
  ground.receiveShadow = true;
  g.add(ground);
  const house = (
    x: number,
    w: number,
    h: number,
    roof: number,
    z: number,
    c: string,
    r: string,
    door = true,
  ) => {
    const s = new T.Shape(
      [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ].map((p) => new T.Vector2(p[0], p[1])),
    );
    const m = new T.Mesh(new T.ShapeGeometry(s), flat(c));
    m.position.set(x, 0, z);
    g.add(m);
    const t = new T.Mesh(
      new T.ShapeGeometry(
        new T.Shape(
          [
            [-0.25, h - 0.05],
            [w + 0.25, h - 0.05],
            [w * 0.76, h + roof],
            [w * 0.24, h + roof],
          ].map((p) => new T.Vector2(p[0], p[1])),
        ),
      ),
      flat(r),
    );
    t.position.set(x, 0, z + 0.02);
    g.add(t);
    if (door)
      for (const [dx, dy, dw, dh] of [
        [0.18, 0.9, 0.22, 0.5],
        [0.6, 0.9, 0.22, 0.5],
      ] as const) {
        const q = new T.Mesh(new T.PlaneGeometry(w * dw, h * dh * 0.8), flat(r));
        q.position.set(x + w * (dx + dw / 2), h * 0.58 * dy, z + 0.01);
        g.add(q);
      }
  };
  house(-9.4, 3.6, 2.5, 1, -7.5, '#ffcf76', '#f7b95a');
  house(-5.2, 3.1, 1.9, 0.9, -7.4, '#ffc568', '#f2ad4e');
  house(-1.6, 3.4, 2.3, 1.1, -7.6, '#ffcf76', '#f7b95a');
  house(2.3, 3, 1.8, 0.8, -7.4, '#ffc568', '#f2ad4e');
  house(5.8, 4, 2.7, 1.1, -7.5, '#ffcf76', '#f7b95a');
  // trees, a lamp post with its tangle of wires, and a little store across the road; all kept close to the sky's colour
  const tr = new Sculpt();
  const tree = (x: number, z: number, k: number, c: string) => {
    tr.add(
      horn(
        [
          [x, 0, z],
          [x + 0.06 * k, 0.9 * k, z],
          [x, 1.7 * k, z],
        ],
        [0.13 * k, 0.09 * k, 0.08 * k],
        8,
        6,
      ),
      '#c98f4c',
    );
    for (const [a, b, r] of [
      [0, 2.3, 0.8],
      [-0.7, 1.95, 0.6],
      [0.72, 2, 0.62],
      [-0.3, 2.75, 0.55],
      [0.42, 2.7, 0.5],
    ] as const)
      tr.add(ball(18, 14), c, {
        at: [x + a * k, b * k, z],
        size: r * k,
        tint: (p, q) => q.offsetHSL(0, 0, p.y * 0.05),
      });
  };
  tree(5.1, -6.4, 0.92, '#b9c06a');
  tree(-7.6, -6.6, 1, '#b9c06a');
  tree(1.95, -6.8, 0.74, '#c5c572');
  const tm = new T.Mesh(tr.build(), feltMaterial());
  g.add(tm);
  const pole = (x: number) => {
    const p = new T.Mesh(new T.BoxGeometry(0.09, 5.4, 0.09), flat('#d99a4e'));
    p.position.set(x, 2.7, -5.6);
    const c = new T.Mesh(new T.BoxGeometry(0.9, 0.08, 0.08), flat('#d99a4e'));
    c.position.set(x, 4.6, -5.6);
    g.add(p, c);
  };
  pole(3.1);
  for (let i = 0; i < 4; i++) {
    const a = new T.Vector3(3.1 + (i - 1.5) * 0.26, 4.62, -5.6),
      pts = Array.from({ length: 22 }, (_, k) => {
        const t = k / 21;
        return new T.Vector3(a.x + t * 14, a.y + t * 0.5 - (1.1 + i * 0.16) * 4 * t * (1 - t) * 0.5, a.z);
      });
    g.add(
      new T.Line(new T.BufferGeometry().setFromPoints(pts), new T.LineBasicMaterial({ color: '#d99a4e' })),
    );
  }
  const aw = 9,
    w0 = 1.9;
  for (let i = 0; i < aw; i++) {
    const q = new T.Mesh(
      new T.ShapeGeometry(
        new T.Shape([
          new T.Vector2(0, 0),
          new T.Vector2(w0 / aw, 0),
          new T.Vector2(w0 / aw, 0.34),
          new T.Vector2(0, 0.34),
        ]),
      ),
      flat(i % 2 ? '#fff0c9' : '#ee7a4a'),
    );
    q.position.set(-1.05 + (i * w0) / aw, 1.28, -7.5);
    g.add(q);
  }
  return g;
}

/** Fiesta flags. They hang on a sagging string and stir in the wind. */
export class Flags {
  mesh: T.InstancedMesh;
  string: T.Line;
  private at: { x: number; y: number; z: number; p: number }[] = [];
  constructor(a: T.Vector3, b: T.Vector3, sag: number, n: number, colors: string[]) {
    const s = new T.Shape([
      new T.Vector2(-0.1, 0),
      new T.Vector2(0.1, 0),
      new T.Vector2(0.1, -0.24),
      new T.Vector2(0, -0.17),
      new T.Vector2(-0.1, -0.24),
    ]);
    this.mesh = new T.InstancedMesh(
      new T.ShapeGeometry(s),
      new T.MeshLambertMaterial({ side: T.DoubleSide }),
      n,
    );
    this.mesh.frustumCulled = false;
    const c = new T.Color();
    const pt = (t: number) =>
      new T.Vector3().lerpVectors(a, b, t).add(new T.Vector3(0, -sag * 4 * t * (1 - t), 0));
    for (let i = 0; i < n; i++) {
      const p = pt((i + 0.5) / n);
      this.at.push({ x: p.x, y: p.y, z: p.z, p: i * 0.7 });
      this.mesh.setColorAt(i, c.set(colors[i % colors.length]!));
    }
    this.string = new T.Line(
      new T.BufferGeometry().setFromPoints(Array.from({ length: 40 }, (_, i) => pt(i / 39))),
      new T.LineBasicMaterial({ color: '#8a5a36' }),
    );
    this.update(0);
  }
  private o = new T.Object3D();
  update(t: number) {
    this.at.forEach((p, i) => {
      this.o.position.set(p.x, p.y, p.z);
      this.o.rotation.set(
        Math.sin(t * 1.7 + p.p) * 0.3 + Math.sin(t * 0.6 + p.x) * 0.25,
        Math.sin(t * 1.1 + p.p * 2) * 0.2,
        0,
      );
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export const COUNTER = { y: 0.3, z: 3.05, d: 0.95 };
export function makeCounter() {
  const g = new T.Group(),
    c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const x = c.getContext('2d')!;
  seed = 5;
  x.fillStyle = C.wood;
  x.fillRect(0, 0, 1024, 128);
  for (let i = 0; i < 90; i++) {
    x.strokeStyle = rnd() > 0.5 ? `rgba(70,30,10,${rnd() * 0.28})` : `rgba(255,190,120,${rnd() * 0.2})`;
    x.lineWidth = 1 + rnd() * 3;
    const y = rnd() * 128;
    x.beginPath();
    x.moveTo(0, y);
    x.bezierCurveTo(300, y + rnd() * 14 - 7, 700, y + rnd() * 14 - 7, 1024, y);
    x.stroke();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = T.RepeatWrapping;
  t.repeat.set(3, 1);
  t.anisotropy = 8;
  const m = new T.MeshStandardMaterial({ map: t, roughness: 0.62 }),
    top = new T.Mesh(new T.BoxGeometry(24, 0.09, COUNTER.d), m);
  top.position.set(0, COUNTER.y - 0.045, COUNTER.z + COUNTER.d / 2);
  top.receiveShadow = top.castShadow = true;
  g.add(top);
  const face = new T.Mesh(
    new T.PlaneGeometry(24, 3),
    new T.MeshStandardMaterial({ color: '#7c4424', roughness: 0.9 }),
  );
  face.position.set(0, COUNTER.y - 1.6, COUNTER.z + COUNTER.d - 0.06);
  face.receiveShadow = true;
  g.add(face);
  const yard = new T.Mesh(
    new T.PlaneGeometry(24, 3.6),
    new T.MeshStandardMaterial({ color: '#d9c9a6', roughness: 1 }),
  );
  yard.rotation.x = -Math.PI / 2;
  yard.position.set(0, 0.001, 1.75);
  yard.receiveShadow = true;
  g.add(yard);
  return g;
}

/** The sign on the counter. Two painted faces, one behind the other. */
export function makeSign() {
  const pivot = new T.Group(),
    g = new T.Group();
  pivot.add(g);
  const face = (a: string, b: string, bg: string, fg: string, back = false) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 330;
    const x = c.getContext('2d')!;
    x.fillStyle = bg;
    x.fillRect(0, 0, 512, 330);
    x.strokeStyle = fg;
    x.lineWidth = 9;
    x.beginPath();
    x.roundRect(19, 19, 474, 292, 20);
    x.stroke();
    x.fillStyle = fg;
    x.textAlign = 'center';
    x.font = '800 68px "Alegreya Sans"';
    x.fillText('Your app is', 256, 86);
    let z = 126;
    x.font = `${z}px "Protest Strike"`;
    const w = x.measureText(a).width;
    if (w > 420) x.font = `${(z * 420) / w}px "Protest Strike"`;
    x.fillText(a, 256, 196);
    x.font = '800 70px "Alegreya Sans"';
    x.fillText(b, 256, 268);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 8;
    if (back) {
      t.center.set(0.5, 0.5);
      t.rotation = Math.PI;
    }
    return new T.MeshStandardMaterial({ map: t, roughness: 0.5 });
  };
  const edge = new T.MeshStandardMaterial({ color: '#8a4d2a', roughness: 0.7 }),
    b = new T.Mesh(new T.BoxGeometry(0.72, 0.464, 0.04), [
      edge,
      edge,
      edge,
      edge,
      face('SARADO', 'closed', C.paper, C.red),
      face('BUKAS', 'open', C.red, C.paper, true),
    ]);
  b.castShadow = b.receiveShadow = true;
  g.add(b);
  g.position.y = 0.33;
  const s = new Sculpt();
  for (const x of [-0.4, 0.4])
    s.add(
      horn(
        [
          [x, 0, 0],
          [x, 0.3, 0],
          [x, 0.6, 0],
        ],
        [0.022, 0.022, 0.022],
        8,
        6,
      ),
      '#8a4d2a',
      { fuzz: 0.3 },
    );
  s.add(
    horn(
      [
        [-0.42, 0.33, 0],
        [0, 0.33, 0],
        [0.42, 0.33, 0],
      ],
      [0.01, 0.01, 0.01],
      6,
      6,
    ),
    '#c9d3d0',
    { fuzz: 0 },
  );
  for (const x of [-0.4, 0.4])
    s.add(new T.BoxGeometry(0.06, 0.04, 0.26), '#8a4d2a', { at: [x, 0.02, 0], fuzz: 0.3 });
  const st = new T.Mesh(s.build(), feltMaterial());
  st.castShadow = true;
  pivot.add(st);
  return { pivot, board: g };
}

/** A snake plant in an old biscuit tin, as every yard has. */
export function makePlant() {
  const s = new Sculpt();
  s.add(new T.CylinderGeometry(0.2, 0.19, 0.34, 28), C.red, { at: [0, 0.17, 0], fuzz: 0.3 });
  s.add(new T.CylinderGeometry(0.204, 0.204, 0.05, 28), '#ffc62e', { at: [0, 0.26, 0], fuzz: 0.3 });
  s.add(new T.CylinderGeometry(0.18, 0.18, 0.02, 20), '#6b4326', { at: [0, 0.335, 0] });
  const leaf = outline([
    [-0.05, 0],
    [0.05, 0],
    [0.075, 0.34],
    [0.02, 0.74],
    [0, 0.82],
    [-0.02, 0.74],
    [-0.075, 0.34],
  ]);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4,
      r = 0.03 + (i % 3) * 0.035;
    s.add(felt(leaf, 0.022), i % 2 ? '#3f8a5c' : '#2f7350', {
      at: [Math.cos(a) * r, 0.3, Math.sin(a) * r],
      turn: [Math.sin(a) * 0.22, a, Math.cos(a) * -0.24],
      size: [1, 0.72 + (i % 4) * 0.13, 1],
      tint: (p, c) => {
        if (Math.abs(p.x) > 0.045) c.lerp(new T.Color('#e8d97a'), 0.75);
      },
    });
  }
  const m = new T.Mesh(s.build(), feltMaterial());
  m.castShadow = m.receiveShadow = true;
  return m;
}
