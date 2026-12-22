// The callers. Each is a felt glove puppet: a cloth sleeve, a head whose jaw really opens,
// soft arms, and eyes that look at things. All made here in code from shaped solids.
import * as T from 'three';
import { Sculpt, ball, felt, halfHead, horn, outline, type V3 } from './sculpt';
import { feltMaterial } from './materials';

export type Kind = 'tarsier' | 'carabao' | 'rooster' | 'dog' | 'gecko' | 'cat';
export const CALLERS: Kind[] = ['rooster', 'tarsier', 'carabao', 'dog', 'gecko'];

const MOUTH = '#6b1420',
  TONGUE = '#f0705f',
  INK = '#1a1512',
  WHITE = '#fffdf4';
const clamp = T.MathUtils.clamp,
  smooth = T.MathUtils.smoothstep;

interface Look {
  skin: string;
  hand: string;
  headY: number; // height of the mouth line above the shoulders
  top: (p: T.Vector3) => void;
  jaw: (p: T.Vector3) => void;
  hinge: V3; // where the jaw turns
  eyes: {
    at: V3;
    r: number;
    iris?: string;
    pupil: number;
    white?: string;
    slit?: boolean;
    lid?: string;
    rest: number;
  }[];
  paint?: (p: T.Vector3, c: T.Color) => void;
  extra: (head: Sculpt, jaw: Sculpt, flap: (g: Sculpt, at: V3) => void, body: Sculpt) => void;
  cloth: (x: CanvasRenderingContext2D, w: number, h: number) => void;
  wide?: number;
  tall?: number;
  mouthMax?: number;
}

const stripe =
  (a: string, b: string, n: number, thin = 0.5) =>
  (x: CanvasRenderingContext2D, w: number, h: number) => {
    x.fillStyle = a;
    x.fillRect(0, 0, w, h);
    x.fillStyle = b;
    for (let i = 0; i < n; i++) x.fillRect(0, (i / n) * h, w, (h / n) * thin);
  };
const flowers = (a: string, b: string, c: string) => (x: CanvasRenderingContext2D, w: number, h: number) => {
  x.fillStyle = a;
  x.fillRect(0, 0, w, h);
  for (let r = 0; r < 6; r++)
    for (let k = 0; k < 9; k++) {
      const cx = ((k + (r % 2) * 0.5) / 9) * w,
        cy = ((r + 0.5) / 6) * h,
        s = w / 44;
      x.fillStyle = b;
      for (let q = 0; q < 5; q++) {
        const t = (q / 5) * 6.283 + r;
        x.beginPath();
        x.arc(cx + Math.cos(t) * s, cy + Math.sin(t) * s, s * 0.72, 0, 7);
        x.fill();
      }
      x.fillStyle = c;
      x.beginPath();
      x.arc(cx, cy, s * 0.6, 0, 7);
      x.fill();
    }
};
const jersey = (a: string, b: string) => (x: CanvasRenderingContext2D, w: number, h: number) => {
  x.fillStyle = a;
  x.fillRect(0, 0, w, h);
  x.fillStyle = b;
  for (const c of [0.0, 0.5]) {
    x.fillRect(w * (c + 0.22), 0, w * 0.035, h);
    x.fillRect(w * (c + 0.275), 0, w * 0.012, h);
  }
};

const LOOKS: Record<Kind, Look> = {
  tarsier: {
    skin: '#b8794a',
    hand: '#c98a58',
    headY: 0.16,
    hinge: [0, 0, -0.12],
    mouthMax: 0.55,
    top: (p) => {
      const w = 1 + 0.06 * p.y;
      p.set(p.x * 0.5 * w, p.y * 0.72, p.z * 0.42);
    },
    jaw: (p) => {
      p.set(p.x * 0.47, p.y * 0.17, p.z * 0.4);
    },
    paint: (p, c) => {
      const d = Math.hypot(p.x * 1.1, (p.y - 0.12) * 2.2);
      if (p.z > 0) c.lerp(new T.Color('#e8bd8b'), 1 - smooth(d, 0.2, 0.5));
    },
    eyes: [-1, 1].map((s) => ({
      at: [s * 0.225, 0.335, 0.27] as V3,
      r: 0.215,
      iris: '#f08a1d',
      pupil: 0.42,
      white: '#ffd96a',
      rest: 0.06,
    })),
    extra: (h, j, flap) => {
      for (const s of [-1, 1]) {
        const e = new Sculpt();
        const o = outline([
          [0, -0.12],
          [0.2, -0.06],
          [0.36, 0.14],
          [0.34, 0.36],
          [0.16, 0.4],
          [0, 0.22],
          [-0.06, 0.02],
        ]);
        e.add(felt(o, 0.05), '#a86a3e', { size: [s, 1, 1] });
        e.add(felt(o, 0.02), '#ec9a86', { size: [s * 0.68, 0.7, 1], at: [s * 0.045, 0.03, 0.05] });
        flap(e, [s * 0.4, 0.42, -0.05]);
      }
      h.add(ball(14, 10), '#6d3f2a', { at: [0, 0.13, 0.43], size: [0.06, 0.045, 0.05], fuzz: 0.3 });
      for (let i = 0; i < 5; i++)
        h.add(
          horn(
            [
              [(i - 2) * 0.05, 0.68, 0],
              [(i - 2) * 0.1, 0.8, 0.02],
              [(i - 2) * 0.15, 0.86, 0.06],
            ],
            [0.03, 0.02, 0.004],
            6,
            6,
          ),
          '#8d5631',
        );
      j.add(ball(16, 10), TONGUE, { at: [0, -0.01, 0.16], size: [0.16, 0.035, 0.17], fuzz: 0.6 });
    },
    cloth: flowers('#d8321a', '#fff3d6', '#ffc62e'),
    wide: 0.9,
  },
  carabao: {
    skin: '#54616f',
    hand: '#46525f',
    headY: 0.1,
    hinge: [0, 0.02, -0.2],
    mouthMax: 0.5,
    wide: 1.25,
    tall: 1.05,
    top: (p) => {
      const y = p.y,
        z = p.z;
      const low = 1 - smooth(y, 0.05, 0.62);
      const front = clamp(z, 0, 1);
      p.set(p.x * (0.4 + 0.15 * low), y * 0.84, z * (0.42 + 0.24 * low * front));
    },
    jaw: (p) => {
      const f = clamp(p.z, 0, 1);
      p.set(p.x * 0.49, p.y * 0.2, p.z * (0.42 + 0.18 * f));
    },
    paint: (p, c) => {
      if (p.z > -0.1)
        c.lerp(new T.Color('#a9a6a6'), (1 - smooth(p.y, 0.2, 0.42)) * smooth(p.z, -0.1, 0.5) * 0.85);
    },
    eyes: [-1, 1].map((s) => ({
      at: [s * 0.25, 0.52, 0.24] as V3,
      r: 0.125,
      pupil: 0.62,
      white: WHITE,
      lid: '#465260',
      rest: 0.5,
    })),
    extra: (h, j, flap) => {
      for (const s of [-1, 1]) {
        h.add(
          horn(
            [
              [s * 0.2, 0.7, -0.02],
              [s * 0.52, 0.74, -0.05],
              [s * 0.84, 0.86, -0.08],
              [s * 0.92, 1.1, -0.02],
              [s * 0.76, 1.26, 0.06],
            ],
            [0.12, 0.125, 0.1, 0.065, 0.012],
            12,
            26,
          ),
          '#d9c39a',
          {
            fuzz: 0.45,
            tint: (p, c) => {
              c.multiplyScalar(0.86 + 0.14 * Math.sin(p.length() * 52));
              if (p.y > 1.08) c.lerp(new T.Color('#4a3b30'), smooth(p.y, 1.08, 1.24));
            },
          },
        );
        const e = new Sculpt();
        e.add(ball(18, 12), '#46525f', {
          at: [s * 0.23, -0.03, 0],
          size: [0.25, 0.1, 0.05],
          turn: [0, 0, s * -0.3],
        });
        e.add(ball(18, 12), '#d98f86', {
          at: [s * 0.24, -0.04, 0.032],
          size: [0.17, 0.055, 0.03],
          turn: [0, 0, s * -0.3],
        });
        flap(e, [s * 0.38, 0.56, -0.02]);
        h.add(ball(14, 10), '#2c343d', {
          at: [s * 0.17, 0.17, 0.62],
          size: [0.062, 0.046, 0.03],
          turn: [-0.1, 0, s * 0.5],
          fuzz: 0.5,
        });
      }
      for (let i = 0; i < 9; i++)
        h.add(
          horn(
            [
              [(i - 4) * 0.045, 0.82, 0.02],
              [(i - 4) * 0.05, 0.84, 0.16],
              [(i - 4) * 0.06, 0.7 - (i % 3) * 0.03, 0.3],
            ],
            [0.03, 0.035, 0.006],
            6,
            8,
          ),
          '#2f2a2b',
        );
      j.add(ball(16, 10), TONGUE, { at: [0, 0, 0.24], size: [0.24, 0.045, 0.27], fuzz: 0.6 });
    },
    cloth: (x, w, h) => {
      x.fillStyle = '#fff6e2';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#d8321a';
      for (let i = 0; i < 24; i++) x.fillRect((i / 24) * w, 0, w / 80, h);
    },
  },
  rooster: {
    skin: '#fff3dc',
    hand: '#fff3dc',
    headY: 0.16,
    hinge: [0, 0.0, 0.16],
    mouthMax: 0.75,
    top: (p) => {
      p.set(p.x * 0.4, p.y * 0.68, p.z * 0.4);
    },
    jaw: (p) => {
      p.set(p.x * 0.38, p.y * 0.2, p.z * 0.36);
    },
    paint: (p, c) => {
      if (p.z > 0.2)
        c.lerp(
          new T.Color('#e4442b'),
          1 - smooth(Math.hypot((Math.abs(p.x) - 0.42) * 1.5, p.y - 0.5), 0.3, 0.42),
        );
    },
    eyes: [-1, 1].map((s) => ({
      at: [s * 0.185, 0.36, 0.28] as V3,
      r: 0.13,
      pupil: 0.42,
      iris: '#ffb01f',
      white: WHITE,
      lid: '#e4442b',
      rest: 0.22,
    })),
    extra: (h, j, flap, body) => {
      const comb = new Sculpt();
      comb.add(
        felt(
          outline([
            [-0.04, -0.06],
            [0.3, -0.1],
            [0.36, 0.06],
            [0.3, 0.24],
            [0.2, 0.14],
            [0.14, 0.36],
            [0.03, 0.18],
            [-0.07, 0.4],
            [-0.15, 0.18],
            [-0.29, 0.27],
            [-0.28, 0.06],
            [-0.2, -0.08],
          ]),
          0.09,
        ),
        '#e4341c',
        { turn: [0, 1.15, 0] },
      );
      flap(comb, [0, 0.68, 0.02]);
      h.add(new T.ConeGeometry(0.17, 0.5, 20, 4), '#ffa41c', {
        at: [0, 0.13, 0.52],
        turn: [Math.PI / 2 + 0.12, 0, 0],
        size: [1.15, 1, 0.8],
        fuzz: 0.5,
      });
      j.add(new T.ConeGeometry(0.14, 0.36, 20, 4), '#ef8a12', {
        at: [0, -0.035, 0.46],
        turn: [Math.PI / 2, 0, 0],
        size: [1.1, 1, 0.55],
        fuzz: 0.5,
      });
      j.add(new T.ConeGeometry(0.08, 0.26, 12, 2), TONGUE, {
        at: [0, 0.012, 0.42],
        turn: [Math.PI / 2, 0, 0],
        size: [1, 1, 0.3],
        fuzz: 0.6,
      });
      for (const s of [-1, 1])
        j.add(ball(16, 14), '#e4341c', {
          at: [s * 0.085, -0.2, 0.33],
          size: [0.085, 0.16, 0.06],
          turn: [0, 0, s * 0.12],
        });
      for (let r = 0; r < 3; r++)
        for (let k = 0; k < 14; k++) {
          const a = ((k + (r % 2) / 2) / 14) * 6.283,
            R = 0.3 + r * 0.07;
          body.add(ball(10, 8), ['#ffce4a', '#f59a23', '#d9601b'][r]!, {
            at: [Math.sin(a) * R, 0.13 - r * 0.1, Math.cos(a) * R * 0.85],
            size: [0.085, 0.15, 0.035],
            turn: [-0.35, a, 0],
          });
        }
    },
    cloth: (x, w, h) => {
      x.fillStyle = '#1f6f5c';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#ffce4a';
      x.fillRect(0, h * 0.8, w, h * 0.05);
      x.fillRect(0, h * 0.88, w, h * 0.02);
    },
  },
  dog: {
    skin: '#e09a4b',
    hand: '#e8ab63',
    headY: 0.14,
    hinge: [0, 0.02, -0.08],
    mouthMax: 0.6,
    top: (p) => {
      const low = 1 - smooth(p.y, 0.12, 0.5),
        f = smooth(p.z, 0.1, 1);
      const m = low * f;
      p.set(p.x * (0.46 - 0.12 * m), p.y * (0.72 - 0.06 * m), p.z * (0.4 + 0.3 * m));
    },
    jaw: (p) => {
      const f = smooth(p.z, 0.1, 1);
      p.set(p.x * (0.42 - 0.1 * f), p.y * 0.16, p.z * (0.38 + 0.25 * f));
    },
    paint: (p, c) => {
      if (p.z > 0)
        c.lerp(new T.Color('#fff0d8'), 1 - smooth(Math.hypot(p.x * 1.5, (p.y - 0.1) * 0.95), 0.42, 0.56));
      if (p.x > 0.22 && p.y > 0.3 && Math.hypot(p.x - 0.5, p.y - 0.62) < 0.36) c.set('#7a4526');
    },
    eyes: [-1, 1].map((s) => ({
      at: [s * 0.185, 0.42, 0.295] as V3,
      r: 0.1,
      pupil: 0.74,
      white: WHITE,
      iris: '#5a2f18',
      lid: '#c9813a',
      rest: 0.1,
    })),
    extra: (h, j, flap) => {
      const L = new Sculpt(),
        R = new Sculpt();
      L.add(
        felt(
          outline([
            [-0.13, -0.08],
            [0.14, -0.04],
            [0.1, 0.22],
            [-0.04, 0.47],
            [-0.14, 0.24],
          ]),
          0.06,
        ),
        '#c67d38',
      );
      L.add(
        felt(
          outline([
            [-0.07, -0.02],
            [0.07, 0],
            [0.04, 0.2],
            [-0.04, 0.34],
            [-0.08, 0.18],
          ]),
          0.02,
        ),
        '#f0b48c',
        { at: [0, 0.01, 0.056] },
      );
      flap(L, [-0.3, 0.6, -0.04]);
      R.add(
        felt(
          outline([
            [-0.14, -0.06],
            [0.12, -0.08],
            [0.2, 0.06],
            [0.33, -0.04],
            [0.42, -0.02],
            [0.36, 0.16],
            [0.22, 0.3],
            [0.06, 0.33],
            [-0.1, 0.22],
          ]),
          0.06,
        ),
        '#7a4526',
      );
      flap(R, [0.3, 0.6, -0.04]);
      h.add(ball(16, 12), INK, { at: [0, 0.17, 0.69], size: [0.1, 0.07, 0.065], fuzz: 0.15 });
      j.add(ball(18, 10), TONGUE, { at: [0.02, -0.0, 0.34], size: [0.13, 0.035, 0.3], fuzz: 0.6 });
    },
    cloth: jersey('#ffc62e', '#d8321a'),
  },
  gecko: {
    skin: '#5fa8b5',
    hand: '#79bdc8',
    headY: 0.12,
    hinge: [0, 0.02, -0.24],
    mouthMax: 0.7,
    wide: 0.95,
    top: (p) => {
      const f = clamp(p.z, 0, 1);
      p.set(p.x * (0.6 - 0.07 * f), p.y * (0.44 - 0.05 * f), p.z * (0.42 + 0.1 * f));
    },
    jaw: (p) => {
      const f = clamp(p.z, 0, 1);
      p.set(p.x * (0.58 - 0.07 * f), p.y * 0.2, p.z * (0.42 + 0.08 * f));
    },
    paint: (p, c) => {
      if (p.y < 0) c.lerp(new T.Color('#e4efd9'), 0.75);
    },
    eyes: [-1, 1].map((s) => ({
      at: [s * 0.33, 0.42, 0.13] as V3,
      r: 0.185,
      pupil: 0.3,
      iris: '#ffce4a',
      white: '#ffe59a',
      slit: true,
      lid: '#4b95a3',
      rest: 0.16,
    })),
    extra: (h, j) => {
      const q = new T.Vector3(),
        up = new T.Vector3(0, 0, 1),
        e = new T.Euler();
      for (const [x, y, z] of SPOTS) {
        q.set(x, y, z).normalize();
        const n = new T.Vector3(q.x / 0.6, q.y / 0.44, q.z / 0.46).normalize();
        LOOKS.gecko.top(q);
        e.setFromQuaternion(new T.Quaternion().setFromUnitVectors(up, n));
        h.add(ball(12, 8), '#f26a2e', {
          at: [q.x, q.y, q.z],
          size: [0.062, 0.05, 0.016],
          turn: [e.x, e.y, e.z],
        });
      }
      for (const s of [-1, 1])
        h.add(ball(10, 8), '#26454c', { at: [s * 0.09, 0.2, 0.505], size: [0.022, 0.018, 0.015], fuzz: 0.2 });
      j.add(ball(18, 10), TONGUE, { at: [0, 0.0, 0.2], size: [0.3, 0.04, 0.24], fuzz: 0.6 });
    },
    cloth: stripe('#fff3d6', '#1f6f5c', 9, 0.45),
  },
  cat: {
    skin: '#fff2dd',
    hand: '#fff2dd',
    headY: 0.04,
    hinge: [0, 0, -0.06],
    mouthMax: 0.5,
    top: (p) => {
      p.set(p.x * 0.5, p.y * 0.56, p.z * 0.42);
    },
    jaw: (p) => {
      p.set(p.x * 0.42, p.y * 0.14, p.z * 0.42);
    },
    paint: (p, c) => {
      if (p.x > 0.12 + Math.sin(p.z * 5) * 0.06 && p.y > 0.34) c.set('#ee8a35');
      else if (p.x < -0.2 && p.y > 0.42 + Math.sin(p.x * 9) * 0.06) c.set('#3a322f');
    },
    eyes: [-1, 1].map((s) => ({
      at: [s * 0.2, 0.25, 0.315] as V3,
      r: 0.1,
      pupil: 0.4,
      iris: '#8fce5a',
      white: '#d9efa0',
      slit: true,
      lid: s < 0 ? '#fff2dd' : '#ee8a35',
      rest: 1,
    })),
    extra: (h, j, flap) => {
      for (const s of [-1, 1]) {
        const e = new Sculpt();
        const o = outline([
          [-0.15, -0.08],
          [0.15, -0.08],
          [0.1, 0.12],
          [0, 0.3],
          [-0.1, 0.12],
        ]);
        e.add(felt(o, 0.06), s < 0 ? '#3a322f' : '#ee8a35', { turn: [0, 0, s * -0.24] });
        e.add(felt(o, 0.02), '#f2a493', {
          size: [0.6, 0.62, 1],
          at: [0, 0.0, 0.056],
          turn: [0, 0, s * -0.24],
        });
        flap(e, [s * 0.27, 0.5, 0]);
      }
      for (const s of [-1, 1]) {
        h.add(ball(16, 12), '#fffaf0', { at: [s * 0.085, 0.07, 0.39], size: [0.12, 0.085, 0.08] });
        for (let k = -1; k < 2; k++)
          h.add(
            horn(
              [
                [s * 0.13, 0.07 + k * 0.02, 0.44],
                [s * 0.3, 0.08 + k * 0.05, 0.46],
                [s * 0.46, 0.06 + k * 0.09, 0.4],
              ],
              [0.006, 0.005, 0.002],
              5,
              6,
            ),
            '#4a4038',
            { fuzz: 0 },
          );
      }
      h.add(ball(12, 10), '#ef7d72', { at: [0, 0.13, 0.465], size: [0.045, 0.032, 0.03], fuzz: 0.3 });
      j.add(ball(16, 10), TONGUE, { at: [0, 0, 0.2], size: [0.14, 0.03, 0.2], fuzz: 0.6 });
    },
    cloth: stripe('#fff2dd', '#ee8a35', 7, 0.4),
  },
};
const SPOTS: V3[] = [
  [0, 0.95, 0.3],
  [-0.42, 0.72, 0.52],
  [0.42, 0.72, 0.52],
  [0, 0.62, 0.78],
  [-0.72, 0.5, 0.4],
  [0.72, 0.5, 0.4],
  [-0.3, 0.35, 0.9],
  [0.32, 0.32, 0.9],
  [-0.86, 0.22, 0.42],
  [0.86, 0.24, 0.4],
  [-0.4, 0.9, -0.1],
  [0.4, 0.9, -0.1],
  [0.12, 0.82, 0.58],
];

const skinMat = feltMaterial(),
  handGeo = new Map<string, T.BufferGeometry>();
let clothMats = new Map<Kind, T.Material>();

function clothFor(kind: Kind) {
  let m = clothMats.get(kind);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  LOOKS[kind].cloth(c.getContext('2d')!, 512, 256);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = T.RepeatWrapping;
  t.anisotropy = 4;
  m = feltMaterial({ map: t });
  clothMats.set(kind, m);
  return m;
}

function sleeve(wide: number, tall: number, neck: number) {
  const nu = 40,
    nv = 22,
    P: number[] = [],
    U: number[] = [],
    C: number[] = [],
    F: number[] = [],
    I: number[] = [];
  for (let v = 0; v <= nv; v++) {
    const t = v / nv,
      y = neck - t * (1.48 * tall + neck); // from the neck down to the hem
    const r = (0.13 + 0.27 * smooth(t, 0.05, 0.24) + 0.05 * t + 0.07 * smooth(t, 0.75, 1)) * wide;
    for (let u = 0; u <= nu; u++) {
      const a = (u / nu) * 6.28319 + Math.PI,
        fold =
          1 +
          smooth(t, 0.35, 1) * 0.11 * Math.sin(a * 7 + t * 2) +
          smooth(t, 0.1, 0.4) * 0.02 * Math.sin(a * 11);
      P.push(Math.sin(a) * r * fold, y, Math.cos(a) * r * fold * 0.62);
      U.push(u / nu, 1 - t);
      C.push(1, 1, 1);
      F.push(0.75);
    }
  }
  for (let v = 0; v < nv; v++)
    for (let u = 0; u < nu; u++) {
      const a = v * (nu + 1) + u,
        b = a + nu + 1;
      I.push(a, b, b + 1, a, b + 1, a + 1);
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(U, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(C, 3));
  g.setAttribute('fuzz', new T.Float32BufferAttribute(F, 1));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/** A mitten: palm, three fingers curled into a loose fist, and a thumb. */
function mitten(color: string) {
  let g = handGeo.get(color);
  if (g) return g;
  const s = new Sculpt();
  s.add(ball(18, 14), color, { size: [0.115, 0.12, 0.085], at: [0, 0.05, 0] });
  for (let i = -1; i <= 1; i++)
    s.add(
      horn(
        [
          [i * 0.062, 0.11, 0.01],
          [i * 0.07, 0.19, 0.025],
          [i * 0.066, 0.2, 0.085],
          [i * 0.058, 0.13, 0.1],
        ],
        [0.05, 0.05, 0.047, 0.042],
        9,
        10,
      ),
      color,
    );
  s.add(
    horn(
      [
        [0.09, 0.02, 0.03],
        [0.15, 0.08, 0.06],
        [0.13, 0.14, 0.09],
      ],
      [0.045, 0.044, 0.038],
      9,
      8,
    ),
    color,
  );
  g = s.build();
  handGeo.set(color, g);
  return g;
}

const SIDES = 9,
  RINGS = 11;
class Arm {
  mesh: T.Mesh;
  hand: T.Mesh;
  to = new T.Vector3();
  from = new T.Vector3();
  mid = new T.Vector3();
  private g = new T.BufferGeometry();
  private pos = new Float32Array(RINGS * SIDES * 3);
  constructor(
    public side: number,
    cloth: T.Material,
    skin: string,
  ) {
    const uv: number[] = [],
      col: number[] = [],
      fz: number[] = [],
      I: number[] = [];
    for (let r = 0; r < RINGS; r++)
      for (let s = 0; s < SIDES; s++) {
        uv.push((s / SIDES) * 0.4, 0.2 + (r / RINGS) * 0.6);
        col.push(1, 1, 1);
        fz.push(0.75);
      }
    for (let r = 0; r < RINGS - 1; r++)
      for (let s = 0; s < SIDES; s++) {
        const w = (s + 1) % SIDES,
          a = r * SIDES,
          b = a + SIDES;
        I.push(a + s, a + w, b + w, a + s, b + w, b + s);
      }
    this.g.setAttribute('position', new T.BufferAttribute(this.pos, 3));
    this.g.setAttribute('normal', new T.BufferAttribute(new Float32Array(this.pos.length), 3));
    this.g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    this.g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    this.g.setAttribute('fuzz', new T.Float32BufferAttribute(fz, 1));
    this.g.setIndex(I);
    this.mesh = new T.Mesh(this.g, cloth);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.hand = new T.Mesh(mitten(skin), skinMat);
    this.hand.castShadow = true;
    this.hand.scale.x = -side;
  }
  /** Bend the sleeve from shoulder to hand; slack hangs down like cloth. */
  place(bend: number) {
    const a = this.from,
      c = this.to,
      d = a.distanceTo(c),
      slack = Math.max(0, 0.78 - d) * 0.75;
    this.mid.copy(a).lerp(c, 0.5);
    this.mid.x += this.side * (0.1 + slack * 0.7) * bend;
    this.mid.y -= slack * 0.75;
    this.mid.z += 0.05;
    const p = P0,
      q = P1,
      n = N0,
      b = B0;
    const N = this.g.attributes.normal as T.BufferAttribute;
    for (let r = 0; r < RINGS; r++) {
      const t = r / (RINGS - 1),
        u = 1 - t;
      p.set(0, 0, 0)
        .addScaledVector(a, u * u)
        .addScaledVector(this.mid, 2 * u * t)
        .addScaledVector(c, t * t);
      q.set(0, 0, 0)
        .addScaledVector(a, -2 * u)
        .addScaledVector(this.mid, 2 * (u - t))
        .addScaledVector(c, 2 * t)
        .normalize();
      n.set(0, 0, 1).cross(q);
      if (n.lengthSq() < 0.01) n.set(1, 0, 0);
      n.normalize();
      b.crossVectors(q, n);
      const R = 0.125 - 0.03 * t + (r === RINGS - 1 ? 0.018 : 0);
      for (let s = 0; s < SIDES; s++) {
        const w = (s / SIDES) * 6.28319,
          cs = Math.cos(w),
          sn = Math.sin(w),
          k = r * SIDES + s;
        const nx = n.x * cs + b.x * sn,
          ny = n.y * cs + b.y * sn,
          nz = n.z * cs + b.z * sn;
        this.pos[k * 3] = p.x + nx * R;
        this.pos[k * 3 + 1] = p.y + ny * R;
        this.pos[k * 3 + 2] = p.z + nz * R;
        N.setXYZ(k, nx, ny, nz);
      }
    }
    this.g.attributes.position!.needsUpdate = true;
    N.needsUpdate = true;
    this.hand.position.copy(c).addScaledVector(q, -0.02);
  }
}
const P0 = new T.Vector3(),
  P1 = new T.Vector3(),
  N0 = new T.Vector3(),
  B0 = new T.Vector3();

/** Everything a puppeteer can do with one puppet. Values are targets; springs carry them there. */
export const REST = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  lean: 0,
  tip: 0,
  squash: 0,
  hx: 0,
  hy: 0,
  hz: 0,
  jaw: 0,
  lids: 0,
  look: 0,
  lookY: 0,
  lx: -0.3,
  ly: -0.3,
  lz: 0.5,
  rx: 0.3,
  ry: -0.3,
  rz: 0.5,
  fist: 0,
  fistTip: 0,
};
export type Pose = typeof REST;
type Key = keyof Pose;
const STIFF: Partial<Record<Key, [number, number]>> = {
  x: [60, 13],
  z: [60, 13],
  y: [190, 17],
  squash: [260, 13],
  jaw: [420, 24],
  lids: [520, 40],
  look: [160, 22],
  lookY: [160, 22],
  lean: [90, 12],
  tip: [90, 11],
  hx: [130, 12],
  hy: [110, 15],
  hz: [100, 11],
};

export class Puppet {
  root = new T.Group();
  body = new T.Group();
  head = new T.Group();
  jaw = new T.Group();
  now: Pose = { ...REST };
  aim: Pose = { ...REST };
  private vel: Pose = Object.fromEntries(Object.keys(REST).map((k) => [k, 0])) as Pose;
  arms: Arm[] = [];
  flaps: { g: T.Group; a: number; v: number; s: number }[] = [];
  private eyes: { ball: T.Group; lid: T.Mesh; rest: number }[] = [];
  parcelSpot = new T.Group();
  wide: number;
  blink = 0;
  private nextBlink = 1 + Math.random() * 4;
  private t = Math.random() * 20;
  private last = 0;
  tall: number;
  constructor(public kind: Kind) {
    const L = LOOKS[kind],
      cloth = clothFor(kind);
    this.wide = L.wide ?? 1;
    this.tall = L.headY + 0.7;
    const mk = (g: T.BufferGeometry, m: T.Material = skinMat, shadow = true) => {
      const o = new T.Mesh(g, m);
      o.castShadow = shadow;
      o.receiveShadow = true;
      return o;
    };
    const hs = new Sculpt(),
      js = new Sculpt(),
      bs = new Sculpt();
    hs.add(halfHead(true, L.top, L.skin, MOUTH, L.paint), '#fff');
    js.add(halfHead(false, L.jaw, L.skin, MOUTH, L.paint), '#fff');
    L.extra(
      hs,
      js,
      (g, at) => {
        const f = new T.Group();
        f.position.set(...at);
        f.add(mk(g.build()));
        this.head.add(f);
        this.flaps.push({ g: f, a: 0, v: 0, s: at[0] < -0.01 ? -1 : at[0] > 0.01 ? 1 : 0 });
      },
      bs,
    );
    this.head.add(mk(hs.build()));
    this.head.position.y = L.headY + 0.1;
    this.jaw.position.set(...L.hinge);
    const jm = mk(js.build());
    jm.position.set(-L.hinge[0], -L.hinge[1], -L.hinge[2]);
    this.jaw.add(jm);
    this.head.add(this.jaw);
    for (const e of L.eyes) {
      const b = new T.Group(),
        s = new Sculpt();
      b.position.set(...e.at);
      s.add(ball(22, 18), e.white ?? WHITE, {
        size: e.r,
        fuzz: 0,
        turn: [Math.PI / 2, 0, 0],
        tint: (p, c) => {
          const d = Math.acos(clamp(p.y, -1, 1));
          if (!e.slit && d < e.pupil) c.set(INK);
          else if (e.iris && d < e.pupil + (e.slit ? 0.6 : 0.42)) c.set(e.iris);
        },
      });
      if (e.slit)
        s.add(ball(12, 12), INK, {
          size: [e.r * 0.15, e.r * 0.56, e.r * 0.2],
          at: [0, 0, e.r * 0.84],
          fuzz: 0,
        });
      s.add(ball(8, 6), '#ffffff', { size: e.r * 0.15, at: [-e.r * 0.29, e.r * 0.34, e.r * 0.82], fuzz: 0 });
      const m = mk(s.build(), skinMat, false);
      m.receiveShadow = false;
      b.add(m);
      this.head.add(b);
      const ls = new Sculpt();
      ls.add(new T.SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), e.lid ?? L.skin, {
        size: e.r * 1.09,
      });
      ls.add(
        new T.TorusGeometry(1, kind === 'cat' ? 0.066 : 0.05, 8, 30),
        kind === 'cat' ? INK : new T.Color(e.lid ?? L.skin).multiplyScalar(0.45),
        { size: e.r * 1.075, turn: [Math.PI / 2, 0, 0], fuzz: 0.5 },
      );
      const lid = mk(ls.build(), skinMat, false);
      lid.position.copy(b.position);
      this.head.add(lid);
      this.eyes.push({ ball: b, lid, rest: e.rest });
    }
    const bm = mk(sleeve(this.wide, L.tall ?? 1, L.headY - 0.03), cloth);
    this.body.add(bm);
    if (bs.p.length) this.body.add(mk(bs.build()));
    for (const s of [-1, 1]) {
      const a = new Arm(s, cloth, L.hand);
      a.from.set(s * 0.3 * this.wide, -0.16, 0.06);
      this.arms.push(a);
      this.body.add(a.mesh, a.hand);
    }
    this.body.add(this.head, this.parcelSpot);
    this.root.add(this.body);
  }

  /** Jump straight to the target pose. */
  settle() {
    for (const k in this.aim) {
      this.now[k as Key] = this.aim[k as Key];
      this.vel[k as Key] = 0;
    }
  }
  push(k: Key, v: number) {
    this.vel[k] += v;
  }

  update(dt: number) {
    this.t += dt;
    const n = this.now,
      a = this.aim,
      v = this.vel;
    const steps = Math.max(1, Math.ceil(dt / 0.012)),
      h = dt / steps;
    for (let i = 0; i < steps; i++)
      for (const key in n) {
        const k = key as Key,
          [s, d] = STIFF[k] ?? [150, 17];
        v[k] += ((a[k] - n[k]) * s - v[k] * d) * h;
        n[k] += v[k] * h;
      }
    const br = Math.sin(this.t * 1.9) * 0.5 + 0.5;
    this.root.position.set(n.x, n.y, n.z);
    this.root.rotation.y = n.yaw;
    const sq = clamp(n.squash, -0.4, 0.4);
    this.body.rotation.set(n.lean, 0, n.tip);
    this.body.scale.set(1 + sq * 0.5, 1 - sq + br * 0.008, 1 + sq * 0.5);
    this.head.rotation.set(
      n.hx + Math.sin(this.t * 0.9) * 0.015,
      n.hy + Math.sin(this.t * 0.53) * 0.03,
      n.hz + Math.sin(this.t * 0.7) * 0.015,
    );
    this.jaw.rotation.x = clamp(n.jaw, -0.02, 1.1) * (LOOKS[this.kind].mouthMax ?? 0.6);
    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.nextBlink = 1.6 + Math.random() * 4.5;
      this.blink = 1;
    }
    this.blink = Math.max(0, this.blink - dt * 7);
    for (const e of this.eyes) {
      e.ball.rotation.set(clamp(-n.lookY, -0.5, 0.5), clamp(n.look, -0.6, 0.6), 0);
      const shut = clamp(e.rest + n.lids + Math.sin(this.blink * Math.PI) * 1.2, 0, 1);
      e.lid.rotation.x = -0.95 + shut * (this.kind === 'cat' ? 1.56 : 1.42);
    }
    const [L, R] = this.arms as [Arm, Arm];
    L.to.set(n.lx * this.wide, n.ly, n.lz);
    R.to.set(n.rx * this.wide, n.ry, n.rz);
    L.place(1);
    R.place(1);
    L.hand.rotation.set(0.5, 0.2, 0.5);
    R.hand.rotation.set(0.5 - n.fist * 0.9 + n.fistTip, -0.2, -0.5 + n.fist * 0.35);
    // ears and combs lag behind the head
    const hv = v.hz * 0.25 + v.y * 0.06 + v.hx * 0.12,
      dv = clamp(hv - this.last, -2, 2);
    this.last = hv;
    for (const f of this.flaps) {
      f.v += (-f.a * 210 - f.v * 9) * dt - dv * 0.8;
      f.a += f.v * dt;
      f.a = clamp(f.a, -0.6, 0.6);
      f.g.rotation.set(
        f.s ? 0 : f.a * 0.5,
        0,
        (f.s || 0.6) * f.a + (f.s ? Math.sin(this.t * 1.3 + f.s) * 0.02 : 0),
      );
    }
  }
}
