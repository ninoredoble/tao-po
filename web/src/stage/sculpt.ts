// Small modelling kit: every puppet part is built from a few shaped solids, merged into one
// geometry with a colour and a "fuzz" value per point, so a whole head is a single draw.
import * as T from 'three';

export type V3 = [number, number, number];
const tmp = new T.Vector3(),
  n3 = new T.Matrix3(),
  col = new T.Color();

export interface Put {
  at?: V3;
  turn?: V3;
  size?: V3 | number;
  fuzz?: number;
  tint?: (p: T.Vector3, c: T.Color) => void;
}

export class Sculpt {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  f: number[] = [];
  i: number[] = [];

  add(g: T.BufferGeometry, color: T.ColorRepresentation, o: Put = {}) {
    const m = new T.Matrix4().compose(
      new T.Vector3(...(o.at ?? [0, 0, 0])),
      new T.Quaternion().setFromEuler(new T.Euler(...(o.turn ?? [0, 0, 0]))),
      typeof o.size === 'number'
        ? new T.Vector3(o.size, o.size, o.size)
        : new T.Vector3(...(o.size ?? [1, 1, 1])),
    );
    n3.getNormalMatrix(m);
    const P = g.attributes.position!,
      N = g.attributes.normal!,
      C = g.attributes.color,
      base = this.p.length / 3;
    const flip = m.determinant() < 0;
    for (let k = 0; k < P.count; k++) {
      tmp.fromBufferAttribute(P, k);
      col.set(color);
      if (C) col.setRGB(C.getX(k), C.getY(k), C.getZ(k));
      o.tint?.(tmp, col);
      tmp.applyMatrix4(m);
      this.p.push(tmp.x, tmp.y, tmp.z);
      tmp.fromBufferAttribute(N, k).applyMatrix3(n3).normalize();
      this.n.push(tmp.x, tmp.y, tmp.z);
      this.c.push(col.r, col.g, col.b);
      this.f.push(o.fuzz ?? 1);
    }
    const I = g.index ? Array.from(g.index.array) : Array.from({ length: P.count }, (_, k) => k);
    for (let k = 0; k < I.length; k += 3)
      flip
        ? this.i.push(base + I[k]!, base + I[k + 2]!, base + I[k + 1]!)
        : this.i.push(base + I[k]!, base + I[k + 1]!, base + I[k + 2]!);
    return this;
  }

  build() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('fuzz', new T.Float32BufferAttribute(this.f, 1));
    g.setIndex(this.i);
    return g;
  }
}

export const ball = (w = 28, h = 20) => new T.SphereGeometry(1, w, h);

/** One half of a head, cut flat at y = 0 so it can open like a mouth. `shape` bends the unit ball. */
export function halfHead(
  up: boolean,
  shape: (p: T.Vector3) => void,
  skin: T.ColorRepresentation,
  inside: T.ColorRepresentation,
  paint?: (p: T.Vector3, c: T.Color) => void,
) {
  const nu = 44,
    nv = 16,
    nd = 5,
    P: number[] = [],
    C: number[] = [],
    I: number[] = [],
    s = up ? 1 : -1,
    v = new T.Vector3(),
    u0 = new T.Vector3();
  const cs = new T.Color();
  const ring = (r: number, y: number, inner: boolean) => {
    for (let u = 0; u < nu; u++) {
      const a = (u / nu) * Math.PI * 2;
      v.set(Math.sin(a) * r, y, Math.cos(a) * r);
      u0.copy(v);
      shape(v);
      cs.set(inner ? inside : skin);
      if (!inner) paint?.(u0, cs);
      P.push(v.x, v.y, v.z);
      C.push(cs.r, cs.g, cs.b);
    }
  };
  for (let k = 0; k <= nv; k++) {
    const t = ((k / nv) * Math.PI) / 2;
    ring(Math.sin(t), Math.cos(t) * s, false);
  }
  for (let k = 0; k <= nd; k++) ring(1 - k / nd, 0, true);
  const quad = (a: number, b: number) => {
    for (let u = 0; u < nu; u++) {
      const w = (u + 1) % nu;
      const q = [a + u, b + u, b + w, a + u, b + w, a + w];
      if (!up) q.reverse();
      I.push(...q);
    }
  };
  for (let k = 0; k < nv; k++) quad(k * nu, (k + 1) * nu);
  for (let k = 0; k < nd; k++) quad((nv + 1 + k) * nu, (nv + 2 + k) * nu);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/** A tube along points, with a radius for each point. */
export function horn(pts: V3[], radii: number[], sides = 12, steps = 20) {
  const curve = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)));
  const fr = curve.computeFrenetFrames(steps, false),
    P: number[] = [],
    I: number[] = [],
    c = new T.Vector3();
  const R = (t: number) => {
    const x = t * (radii.length - 1),
      i = Math.min(radii.length - 2, Math.floor(x));
    return radii[i]! + (radii[i + 1]! - radii[i]!) * (x - i);
  };
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    curve.getPointAt(t, c);
    const r = R(t);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2,
        N = fr.normals[k]!,
        B = fr.binormals[k]!;
      P.push(
        c.x + r * (Math.cos(a) * N.x + Math.sin(a) * B.x),
        c.y + r * (Math.cos(a) * N.y + Math.sin(a) * B.y),
        c.z + r * (Math.cos(a) * N.z + Math.sin(a) * B.z),
      );
    }
  }
  for (let k = 0; k < steps; k++)
    for (let s = 0; s < sides; s++) {
      const w = (s + 1) % sides,
        a = k * sides,
        b = a + sides;
      I.push(a + s, a + w, b + w, a + s, b + w, b + s);
    }
  const e0 = P.length / 3;
  const e = curve.getPointAt(1),
    b0 = curve.getPointAt(0);
  P.push(e.x, e.y, e.z, b0.x, b0.y, b0.z);
  for (let s = 0; s < sides; s++) {
    const w = (s + 1) % sides,
      a = steps * sides;
    I.push(a + s, a + w, e0);
    I.push(w, s, e0 + 1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/** A flat felt shape with rounded thick edges: ears, combs, tags. */
export function felt(shape: T.Shape, thick = 0.05) {
  const g = new T.ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: true,
    bevelThickness: thick * 0.5,
    bevelSize: thick * 0.5,
    bevelSegments: 3,
    curveSegments: 14,
  });
  g.translate(0, 0, -thick / 2);
  return g;
}
export function outline(pts: [number, number][]) {
  const s = new T.Shape();
  s.setFromPoints(
    new T.CatmullRomCurve3(
      pts.map((p) => new T.Vector3(p[0], p[1], 0)),
      true,
    )
      .getPoints(pts.length * 7)
      .map((p) => new T.Vector2(p.x, p.y)),
  );
  return s;
}
