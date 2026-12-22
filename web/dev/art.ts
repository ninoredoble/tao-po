// Renders the pictures in src/art from the same puppets as the show. Development only.
import * as T from 'three';
import { Cat } from '../src/stage/cat';
import { makeGoods } from '../src/stage/goods';
import { feltMaterial } from '../src/stage/materials';
import { Puppet, type Kind, type Pose } from '../src/stage/puppets';
import { Sculpt, horn } from '../src/stage/sculpt';
await document.fonts.load('40px "Protest Strike"');
await document.fonts.load('800 40px "Alegreya Sans"');
const k = new URLSearchParams(location.search).get('k')!,
  r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setClearColor(0, 0);
r.setPixelRatio(devicePixelRatio);
r.setSize(innerWidth, innerHeight);
document.body.append(r.domElement);
r.shadowMap.enabled = true;
r.toneMapping = T.NeutralToneMapping;
const s = new T.Scene(),
  cam = new T.PerspectiveCamera(22, innerWidth / innerHeight, 0.1, 50);
s.add(new T.HemisphereLight('#fff3d8', '#c9b98a', 1.6));
const key = new T.DirectionalLight('#fff0d6', 2.8);
key.position.set(-5, 8, 7);
key.castShadow = true;
key.shadow.mapSize.setScalar(2048);
key.shadow.normalBias = 0.025;
key.shadow.bias = -0.0006;
key.shadow.radius = 5;
Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -3 });
s.add(key);
const rim = new T.DirectionalLight('#ffc98a', 1.9);
rim.position.set(5, 6, -7);
s.add(rim);
const floor = new T.Mesh(
  new T.PlaneGeometry(30, 30),
  new T.ShadowMaterial({ color: '#8a4a10', opacity: 0.3 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
s.add(floor);
const put = (kind: Kind, pose: Partial<Pose>, item?: string, no = '1042') => {
  const p = new Puppet(kind);
  Object.assign(p.aim, { y: 1.48 }, pose);
  p.settle();
  if (item) {
    const g = makeGoods(item, no);
    g.group.position.set(-0.28 * p.wide, -0.3, 0.46);
    p.body.add(g.group);
    if (pose.lx === undefined)
      Object.assign(p.aim, {
        lx: -0.28 * p.wide - 0.34,
        ly: -0.26 + g.height * 0.35,
        lz: 0.52,
        rx: -0.28 * p.wide + 0.34,
        ry: -0.26 + g.height * 0.35,
        rz: 0.54,
      });
    p.settle();
  }
  s.add(p.root);
  p.blink = 0;
  p.update(0.0001);
  return p;
};
const view = (x: number, y: number, z: number, tx: number, ty: number) => {
  cam.position.set(x, y, z);
  cam.lookAt(tx, ty, 0);
};
if (k === 'saved') {
  const p = put('gecko', {
    x: -0.25,
    yaw: 0.28,
    hx: 0.16,
    hy: 0.1,
    look: 0.1,
    lookY: -0.45,
    lx: -0.34,
    ly: -0.42,
    lz: 0.52,
    rx: 0.34,
    ry: -0.2,
    rz: 0.62,
    fist: 0.3,
    jaw: 0.12,
  });
  const b = new Sculpt();
  b.add(new T.BoxGeometry(0.98, 0.05, 0.62), '#123f34', { fuzz: 0.4 });
  for (const q of [-1, 1]) {
    b.add(new T.BoxGeometry(0.45, 0.05, 0.56), '#fffaf0', {
      at: [q * 0.23, 0.045, 0],
      turn: [0, 0, q * 0.07],
      fuzz: 0.2,
    });
    b.add(new T.BoxGeometry(0.13, 0.056, 0.13), '#d8321a', { at: [q * 0.44, 0, 0.26], fuzz: 0.3 });
    b.add(new T.BoxGeometry(0.13, 0.056, 0.13), '#d8321a', { at: [q * 0.44, 0, -0.26], fuzz: 0.3 });
    for (let i = 0; i < 6; i++)
      b.add(new T.BoxGeometry(q < 0 ? 0.3 : i < 3 ? 0.3 : 0.001, 0.004, 0.014), '#1c2b26', {
        at: [q * 0.23, 0.074 + (q < 0 ? 0.0 : 0.0), -0.19 + i * 0.07],
        turn: [0, 0, q * 0.07],
        fuzz: 0.2,
      });
  }
  const bm = new T.Mesh(b.build(), feltMaterial());
  bm.castShadow = bm.receiveShadow = true;
  bm.position.set(0.02, -0.4, 0.66);
  bm.rotation.set(0.85, 0, 0);
  p.body.add(bm);
  const pc = new Sculpt();
  pc.add(
    horn(
      [
        [0, 0, 0],
        [0, 0.3, 0],
        [0, 0.46, 0],
      ],
      [0.027, 0.027, 0.027],
      6,
      4,
    ),
    '#d8321a',
    { fuzz: 0.3 },
  );
  pc.add(new T.ConeGeometry(0.027, 0.08, 6), '#f3d59b', {
    at: [0, -0.04, 0],
    turn: [Math.PI, 0, 0],
    fuzz: 0.3,
  });
  const pm = new T.Mesh(pc.build(), feltMaterial());
  pm.castShadow = true;
  pm.position.set(0.27, -0.31, 0.84);
  pm.rotation.set(0.5, 0, -0.5);
  p.body.add(pm);
  const g = makeGoods('Eggs, one tray', '1042');
  g.group.position.set(1.15, 0, 0.3);
  g.group.rotation.y = -0.25;
  g.group.scale.setScalar(1.25);
  s.add(g.group);
  const g2 = makeGoods('Calamansi, 1 kg', '1049');
  g2.group.position.set(-1.35, 0, 0.1);
  g2.group.rotation.y = 0.3;
  g2.group.scale.setScalar(1.2);
  s.add(g2.group);
  view(0, 1.9, 9.6, -0.05, 1.22);
} else if (k === 'line') {
  put(
    'dog',
    {
      x: -1.75,
      z: 0.35,
      yaw: -0.62,
      hy: 0.15,
      rx: 0.86,
      ry: 0.5,
      rz: 0.1,
      fist: 1,
      lx: -0.64,
      ly: -0.16,
      lz: 0.5,
      jaw: 0.9,
      hx: -0.2,
      lean: 0.06,
    },
    'Umbrella',
    '1042',
  );
  put('tarsier', { x: -0.55, yaw: -0.5, look: -0.35, hy: -0.1 }, 'Pan de sal, 20 pieces', '1049');
  put('carabao', { x: 0.72, z: -0.35, y: 1.55, yaw: -0.42, lids: 0.15, look: -0.2 }, 'Rice, 5 kg', '1056');
  put('gecko', { x: 1.95, yaw: -0.5, hx: 0.1, look: -0.3, tip: -0.04 }, 'Laundry soap, 6 bars', '1063');
  view(0, 1.9, 12.6, 0, 1.42);
} else if (k === 'twice') {
  put('dog', { x: -0.62, yaw: 0.2, jaw: 0.8, hz: -0.08, hx: -0.08 }, 'Coffee, 3-in-1', '1042');
  put(
    'dog',
    { x: 0.78, yaw: -0.1, jaw: 0.15, hz: 0.14, hx: 0.1, look: -0.5, lids: -0.1, z: -0.1 },
    'Coffee, 3-in-1',
    '1042',
  );
  const c = new Cat();
  c.wake(true);
  c.settle();
  for (let i = 0; i < 60; i++) c.update(0.016, 0.6, 0.35, 0);
  c.face.aim.lids = -0.5;
  c.face.settle();
  c.face.blink = 0;
  c.face.update(0.0001);
  c.face.head.rotation.y = 0.35;
  c.face.head.scale.setScalar(0.72);
  c.root.position.set(-0.55, 0, 1.5);
  c.root.scale.setScalar(0.92);
  s.add(c.root);
  view(0, 1.9, 10.4, 0.02, 1.22);
} else if (k === 'stop') {
  const p = put('rooster', {
    x: -0.1,
    y: 1.12,
    yaw: 0.35,
    squash: 0.22,
    hx: 0.42,
    hz: 0.2,
    lids: 0.55,
    lean: -0.12,
    lx: -0.5,
    ly: -0.55,
    lz: 0.4,
    rx: 0.5,
    ry: -0.6,
    rz: 0.42,
    jaw: 0.1,
  });
  void p;
  const g = makeGoods('Eggs, one tray', '1042');
  g.group.position.set(-1.05, 0, 0.55);
  g.group.rotation.y = 0.3;
  g.group.scale.setScalar(1.3);
  s.add(g.group);
  view(0, 1.8, 8.6, -0.2, 0.98);
} else if (k === 'yours') {
  put(
    'carabao',
    {
      x: 0,
      y: 1.55,
      yaw: 0.28,
      jaw: 1,
      hx: -0.16,
      hz: -0.06,
      rx: 0.74,
      ry: 0.5,
      rz: 0.3,
      fist: 1,
      lx: -0.6,
      ly: -0.12,
      lz: 0.54,
      look: 0.3,
      lids: -0.25,
    },
    ' ',
    '1042',
  );
  view(0, 2.1, 10.5, 0.02, 2.02);
}
r.render(s, cam);
document.title = 'done';
