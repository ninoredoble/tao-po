// What each caller carries. The practice shop sells eight things; anything else travels in a box.
import * as T from 'three';
import { Sculpt, ball, horn } from './sculpt';
import { feltMaterial } from './materials';

const mat = feltMaterial(),
  cache = new Map<string, T.BufferGeometry>();
const box = (w: number, h: number, d: number, r = 0.03) => {
  // a box with softened edges
  const g = new T.BoxGeometry(w, h, d, 6, 6, 6),
    p = g.attributes.position!,
    v = new T.Vector3(),
    q = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    q.set(
      T.MathUtils.clamp(v.x, -w / 2 + r, w / 2 - r),
      T.MathUtils.clamp(v.y, -h / 2 + r, h / 2 - r),
      T.MathUtils.clamp(v.z, -d / 2 + r, d / 2 - r),
    );
    v.sub(q);
    if (v.lengthSq() > 0) v.normalize().multiplyScalar(r);
    v.add(q);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
};
const wob = (g: T.BufferGeometry, f: (p: T.Vector3) => void) => {
  const p = g.attributes.position!,
    v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    f(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
};

/** Every model stands on y = 0 and is about half a unit wide. */
const MODELS: [RegExp, (s: Sculpt) => void][] = [
  [
    /rice/i,
    (s) => {
      s.add(
        wob(new T.BoxGeometry(0.5, 0.56, 0.24, 10, 12, 6), (p) => {
          const y = p.y / 0.28;
          const f = 1 - 0.16 * y ** 4;
          p.x *= f;
          p.z *= (1 + 0.3 * (1 - y * y)) * f;
        }),
        '#f4ead2',
        { at: [0, 0.28, 0] },
      );
      s.add(box(0.44, 0.07, 0.1, 0.03), '#f4ead2', { at: [0, 0.57, 0] });
      s.add(box(0.47, 0.012, 0.12, 0.005), '#d8321a', { at: [0, 0.54, 0] });
    },
  ],
  [
    /pan de sal|bread/i,
    (s) => {
      s.add(
        wob(new T.BoxGeometry(0.44, 0.44, 0.26, 12, 10, 4), (p) => {
          p.x += Math.sin(p.y * 22) * 0.008;
          p.z += Math.sin(p.y * 17 + p.x * 9) * 0.012;
        }),
        '#c08a52',
        { at: [0, 0.22, 0] },
      );
      for (const [x, y, z] of [
        [-0.13, 0.46, 0.02],
        [0.02, 0.5, -0.02],
        [0.15, 0.46, 0.03],
        [-0.05, 0.44, 0.07],
        [0.09, 0.43, 0.08],
      ] as const)
        s.add(ball(16, 12), '#e6a653', {
          at: [x, y, z],
          size: [0.105, 0.075, 0.085],
          tint: (p, c) => {
            if (p.y < 0.2) c.set('#f3d59b');
          },
        });
    },
  ],
  [
    /coffee/i,
    (s) => {
      s.add(box(0.46, 0.4, 0.22), '#7b2d16', { at: [0, 0.2, 0] });
      s.add(box(0.462, 0.1, 0.222), '#ffc62e', { at: [0, 0.33, 0] });
      s.add(box(0.2, 0.06, 0.2), '#5e1f0d', { at: [0, 0.41, 0] });
    },
  ],
  [
    /egg/i,
    (s) => {
      s.add(
        wob(new T.BoxGeometry(0.62, 0.13, 0.36, 18, 3, 9), (p) => {
          if (p.y > 0) p.y += Math.cos(p.x * 40) * 0.012 + Math.cos(p.z * 40) * 0.012;
          p.x *= 1 + p.y * 0.4;
        }),
        '#a08c78',
        { at: [0, 0.07, 0] },
      );
      for (let r = 0; r < 3; r++)
        for (let k = 0; k < 5; k++)
          s.add(ball(12, 10), (k + r) % 3 ? '#f3cfa6' : '#e2ab78', {
            at: [(k - 2) * 0.115, 0.17, (r - 1) * 0.11],
            size: [0.052, 0.068, 0.052],
            fuzz: 0.35,
          });
    },
  ],
  [
    /mango/i,
    (s) => {
      s.add(
        wob(new T.BoxGeometry(0.4, 0.52, 0.16, 10, 14, 4), (p) => {
          const y = p.y / 0.26;
          p.z *= 0.25 + 0.9 * (1 - ((y + 0.15) / 1.15) ** 2);
        }),
        '#ffc62e',
        { at: [0, 0.26, 0], fuzz: 0.55 },
      );
      s.add(box(0.41, 0.05, 0.05, 0.01), '#1f6f5c', { at: [0, 0.49, 0], fuzz: 0.55 });
      s.add(ball(16, 12), '#f08a1d', { at: [0.09, 0.1, 0.07], size: [0.1, 0.07, 0.04], turn: [0, 0, 0.5] });
    },
  ],
  [
    /umbrella/i,
    (s) => {
      s.add(
        wob(new T.CylinderGeometry(0.09, 0.035, 0.5, 20, 8), (p) => {
          const a = Math.atan2(p.z, p.x);
          const f = 1 + 0.22 * Math.sin(a * 6 + p.y * 7);
          p.x *= f;
          p.z *= f;
        }),
        '#d8321a',
        { at: [0, 0.3, 0], turn: [0, 0, -0.18] },
      );
      s.add(
        horn(
          [
            [0.07, 0.44, 0],
            [0.075, 0.52, 0],
            [0.03, 0.585, 0],
            [-0.04, 0.56, 0],
            [-0.05, 0.5, 0],
          ],
          [0.024, 0.024, 0.026, 0.026, 0.024],
          8,
          16,
        ),
        '#6b4326',
        { fuzz: 0.3 },
      );
      s.add(new T.CylinderGeometry(0.092, 0.092, 0.05, 16), '#fff3d6', {
        at: [0.018, 0.4, 0],
        turn: [0, 0, -0.18],
      });
      s.add(new T.CylinderGeometry(0.012, 0.012, 0.1, 8), '#d9dde0', {
        at: [-0.055, 0.02, 0],
        turn: [0, 0, -0.18],
        fuzz: 0,
      });
    },
  ],
  [
    /soap/i,
    (s) => {
      for (let i = 0; i < 3; i++)
        for (let k = 0; k < 2; k++)
          s.add(box(0.27, 0.11, 0.24, 0.025), (i + k) % 2 ? '#3f8fd0' : '#fff3d6', {
            at: [(k - 0.5) * 0.28 + (i % 2) * 0.02, 0.06 + i * 0.115, 0],
            fuzz: 0.4,
          });
    },
  ],
  [
    /calamansi/i,
    (s) => {
      for (let i = 0; i < 26; i++) {
        const y = (i / 26) * 0.36,
          a = i * 2.4,
          R = 0.19 * Math.sin(Math.min(1, (y + 0.08) / 0.3) * 1.9);
        s.add(ball(12, 10), i % 5 ? '#6da832' : '#d9b52f', {
          at: [Math.cos(a) * R, 0.07 + y, Math.sin(a) * R * 0.75],
          size: 0.075,
          fuzz: 0.5,
        });
      }
      s.add(
        horn(
          [
            [0, 0.4, 0],
            [0, 0.52, 0],
            [0.02, 0.62, 0],
          ],
          [0.09, 0.03, 0.06],
          10,
          8,
        ),
        '#e4341c',
      );
    },
  ],
];
const boxed = (s: Sculpt) => {
  s.add(box(0.5, 0.4, 0.32), '#c79055', { at: [0, 0.2, 0] });
  s.add(box(0.09, 0.404, 0.324, 0.01), '#e6c08c', { at: [0, 0.2, 0] });
};

function tag(number: string, item: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 150;
  const x = c.getContext('2d')!;
  x.fillStyle = '#fffaf0';
  x.fillRect(0, 0, 256, 150);
  x.fillStyle = '#1c2b26';
  x.textAlign = 'center';
  x.font = '104px "Protest Strike"';
  if (x.measureText(number).width > 232)
    x.font = `${Math.floor((104 * 232) / x.measureText(number).width)}px "Protest Strike"`;
  x.fillText(number, 128, item ? 86 : 112);
  if (item) {
    let z = 34;
    do x.font = `700 ${z--}px "Alegreya Sans"`;
    while (x.measureText(item).width > 236 && z > 20);
    x.fillText(item, 128, 130);
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const tagGeo = new T.PlaneGeometry(0.38, 0.2226);
{
  const p = tagGeo.attributes.position!;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getY(i) < 0 ? 0.012 : 0);
}

export function makeGoods(item: string, number: string) {
  const g = new T.Group(),
    hit = MODELS.find((m) => m[0].test(item)),
    key = hit ? String(hit[0]) : 'box';
  let geo = cache.get(key);
  if (!geo) {
    const s = new Sculpt();
    (hit?.[1] ?? boxed)(s);
    geo = s.build();
    geo.computeBoundingBox();
    cache.set(key, geo);
  }
  const m = new T.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  const tm = new T.MeshLambertMaterial({ map: tag(number, hit ? '' : item.trim()), side: T.DoubleSide }),
    t = new T.Mesh(tagGeo, tm);
  t.position.set(0, 0.22, geo.boundingBox!.max.z + 0.03);
  t.rotation.z = -0.05 + Math.random() * 0.1;
  t.castShadow = true;
  g.add(t);
  return {
    group: g,
    tag: t,
    height: geo.boundingBox!.max.y,
    free() {
      tm.map!.dispose();
      tm.dispose();
    },
  };
}
