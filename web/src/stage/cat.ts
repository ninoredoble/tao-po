// The shop's cat. It is the app: asleep on the counter while the gate is closed.
import * as T from 'three';
import { Sculpt, ball, horn, type V3 } from './sculpt';
import { feltMaterial } from './materials';
import { Puppet } from './puppets';

const mat = feltMaterial(),
  WHITE = '#fff2dd',
  ORANGE = '#ee8a35',
  DARK = '#3a322f';

export class Cat {
  root = new T.Group();
  face = new Puppet('cat');
  private chest: T.Mesh;
  private loaf: T.Mesh;
  private tail: T.Group;
  private paw: T.Mesh;
  awake = 0;
  private aim = 0;
  private v = 0;
  private t = 0;
  private tap = 0;
  constructor() {
    const s = new Sculpt();
    s.add(ball(34, 24), WHITE, {
      size: [0.52, 0.24, 0.27],
      at: [-0.52, 0.23, 0],
      tint: (p, c) => {
        if (Math.sin(p.x * 5 + 1.2) + p.y * 1.4 > 0.75) c.set(ORANGE);
        if (p.x < -0.45 && p.y > 0.1 + Math.sin(p.z * 7) * 0.15) c.set(DARK);
      },
    });
    s.add(ball(22, 16), DARK, {
      size: [0.27, 0.24, 0.16],
      at: [-0.76, 0.23, 0.16],
      tint: (p, c) => {
        if (p.y < -0.25) c.set(WHITE);
      },
    });
    s.add(ball(16, 12), WHITE, { size: [0.16, 0.065, 0.075], at: [-0.62, 0.07, 0.28] });
    this.loaf = new T.Mesh(s.build(), mat);
    this.loaf.castShadow = this.loaf.receiveShadow = true;
    const ch = new Sculpt();
    ch.add(ball(24, 18), WHITE, {
      size: [0.25, 0.3, 0.23],
      tint: (p, c) => {
        if (p.x < -0.5 && p.y < 0.4) c.set(ORANGE);
      },
    });
    this.chest = new T.Mesh(ch.build(), mat);
    this.chest.castShadow = this.chest.receiveShadow = true;
    const paws = (at: V3) => {
      const g = new Sculpt();
      g.add(ball(18, 12), WHITE, { size: [0.105, 0.07, 0.17], at });
      for (const k of [-1, 0, 1])
        g.add(ball(8, 6), WHITE, {
          size: [0.036, 0.045, 0.035],
          at: [at[0] + k * 0.052, at[1] - 0.008, at[2] + 0.15],
        });
      const m = new T.Mesh(g.build(), mat);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    this.paw = paws([0.2, 0.07, 0.24]);
    this.root.add(paws([-0.06, 0.07, 0.25]), this.paw);
    this.tail = new T.Group();
    const tg = new Sculpt();
    tg.add(
      horn(
        [
          [0, 0, 0],
          [-0.18, -0.02, 0.12],
          [-0.16, -0.05, 0.32],
          [0.1, -0.06, 0.4],
          [0.36, -0.06, 0.37],
        ],
        [0.075, 0.075, 0.07, 0.068, 0.045],
        12,
        26,
      ),
      DARK,
      {
        tint: (p, c) => {
          if (p.x > 0.22) c.set(WHITE);
          else if (Math.sin(p.x * 26 + p.z * 20) > 0.55) c.set(ORANGE);
        },
      },
    );
    this.tail.position.set(-0.98, 0.12, 0);
    const tm = new T.Mesh(tg.build(), mat);
    tm.castShadow = tm.receiveShadow = true;
    this.tail.add(tm);
    this.root.add(this.loaf, this.chest, this.tail);
    const h = this.face.head;
    h.removeFromParent();
    this.root.add(h);
    h.scale.setScalar(0.72);
    this.place();
  }
  wake(on: boolean) {
    this.aim = on ? 1 : 0;
  }
  settle() {
    this.awake = this.aim;
    this.v = 0;
    this.place();
  }
  /** One firm pat on the counter: "got it". */
  pat() {
    this.tap = 1;
    this.face.push('jaw', 9);
    this.face.push('hx', 5);
  }
  private place() {
    const a = this.awake,
      up = Math.max(0, a),
      br = Math.sin(this.t * (1.3 + up)) * 0.5 + 0.5;
    this.face.head.position.set(0.1 + 0.02 * up, 0.115 + up * 0.44 + br * 0.008, 0.13 + 0.02 * up);
    this.chest.position.set(0.06, 0.12 + up * 0.17, 0);
    this.chest.scale.set(1, 0.55 + up * 0.52, 1);
    this.loaf.scale.set(1, 1 + br * (0.035 - 0.02 * up), 1 + br * 0.02);
    this.paw.position.set(0, Math.sin(this.tap * Math.PI) * 0.2, 0);
  }
  update(dt: number, look: number, lookY: number, hear: number) {
    this.t += dt;
    this.v += ((this.aim - this.awake) * 95 - this.v * 12) * dt;
    this.awake += this.v * dt;
    this.tap = Math.max(0, this.tap - dt * 3.4);
    const f = this.face,
      up = Math.min(1, Math.max(0, this.awake));
    f.aim.lids = up > 0.4 ? -0.96 : 0;
    f.aim.hz = -0.16 * (1 - up) + 0.04 * up;
    f.aim.hx = 0.1 * (1 - up) - 0.04 * up;
    f.aim.look = look * up;
    f.aim.lookY = lookY * up;
    f.aim.hy = look * 0.35 * up;
    f.aim.jaw = 0;
    if (hear) for (const e of f.flaps) e.v += hear * (e.s || 1) * 5; // ears twitch at each knock, asleep or not
    f.update(dt);
    this.tail.rotation.y = Math.sin(this.t * (0.6 + up * 1.6)) * (0.05 + up * 0.12);
    this.place();
    f.head.scale.setScalar(0.72);
  }
}
