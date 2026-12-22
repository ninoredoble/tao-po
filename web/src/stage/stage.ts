// The show. It is told what the server says and acts it out; it never decides that anything happened.
import * as T from 'three';
import { Cat } from './cat';
import { makeGoods } from './goods';
import { CALLERS, Puppet, REST, type Pose } from './puppets';
import {
  C,
  COUNTER,
  Flags,
  GATE_TOP,
  makeCounter,
  makeGate,
  makePlant,
  makePosts,
  makeSign,
  makeStreet,
  type Gate,
} from './set';

export interface Caller {
  id: string;
  seq: number;
  number: string;
  item: string;
  tries: number;
  first: boolean;
  nextTryAt: number | null;
}
export interface Scene {
  open: boolean;
  line: Caller[];
  delivered: Caller[];
  gaveUp: Set<string>;
}
export interface Marks {
  cat: { x: number; y: number };
  busy: boolean;
  height: number;
  head: { x: number; y: number } | null;
  bolt: { x: number; y: number };
  sign: { x: number; y: number; w: number; h: number };
  beside: boolean;
  gate: { x: number; y: number; w: number; h: number };
  first: string | null;
}

const D = 11,
  CAM_Y = 1.95,
  SHOULDER = GATE_TOP + 0.3;
interface Actor {
  c: Caller;
  p: Puppet;
  goods: ReturnType<typeof makeGoods>;
  mode: 'line' | 'in' | 'off';
  slot: number;
  todo: { at: number; run: () => void }[];
  busy: number;
  wound: boolean;
  hop: number;
  bob: number;
  side: number;
  fit: number;
}

export class Stage {
  private r: T.WebGLRenderer;
  private s = new T.Scene();
  private cam = new T.PerspectiveCamera(30, 1, 1, 40);
  private key: T.DirectionalLight;
  private hemi: T.HemisphereLight;
  private rim: T.DirectionalLight;
  private gate!: Gate;
  private posts!: T.Group;
  private world = new T.Group();
  private cat = new Cat();
  private sign = makeSign();
  private flags: Flags;
  private sun: T.Mesh;
  private plants = [makePlant(), makePlant()];
  private actors = new Map<string, Actor>();
  private shelf: {
    id: string;
    g: ReturnType<typeof makeGoods>;
    x: number;
    aim: number;
    y: number;
    v: number;
  }[] = [];
  private t = 0;
  private last = 0;
  private running = false;
  private raf = 0;
  private W = 0;
  private H = 0;
  private ppu = 200;
  private horizon = 300;
  private narrow = false;
  private clear = 0;
  private gx = 0;
  private swing = 0;
  private swingV = 0;
  private shake = 0;
  private shakeV = 0;
  private boltX = 0;
  boltDrag = 0;
  private open = false;
  private openAt = -9;
  private signTurn = 0;
  private signV = 0;
  private nextIn = 0;
  private px = 0;
  private py = 0;
  private pxs = 0;
  private pys = 0;
  private hear = 0;
  private ready = false;
  private slow = 0;
  private dpr: number;
  onStrike: (force: number) => void = () => {};
  onArrive: () => void = () => {};
  onFrame: (m: Marks) => void = () => {};
  onGate: (open: boolean) => void = () => {};
  calm: boolean;

  constructor(
    public canvas: HTMLCanvasElement,
    o: { calm: boolean },
  ) {
    this.calm = o.calm;
    const phone = matchMedia('(pointer:coarse)').matches;
    this.dpr = Math.min(devicePixelRatio, phone ? 1.75 : 2);
    const r = (this.r = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFShadowMap;
    r.toneMapping = T.NeutralToneMapping;
    r.toneMappingExposure = 1;
    const s = this.s;
    s.background = new T.Color(C.sky);
    s.fog = null;
    const pm = new T.PMREMGenerator(r),
      e = new T.Scene();
    e.background = new T.Color('#e9d9ae');
    const soft = (x: number, y: number, z: number, w: number, h: number, c: string, k: number) => {
      const m = new T.Mesh(
        new T.PlaneGeometry(w, h),
        new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide }),
      );
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      e.add(m);
    };
    soft(-6, 7, 5, 6, 3, '#fff6e0', 7);
    soft(5, 4, 8, 2, 6, '#fff0d0', 2.4);
    soft(0, -6, 0, 16, 16, '#7a5a3c', 0.7);
    s.environment = pm.fromScene(e, 0.05).texture;
    pm.dispose();
    s.environmentIntensity = 0.3;
    s.add((this.hemi = new T.HemisphereLight('#fff3d8', '#8fc4a4', 1.5)));
    const k = (this.key = new T.DirectionalLight('#fff0d6', 2.7));
    k.position.set(-5.2, 8.2, 8.5);
    k.castShadow = true;
    k.shadow.mapSize.setScalar(phone ? 1536 : 2048);
    k.shadow.normalBias = 0.025;
    k.shadow.bias = -0.0006;
    k.shadow.radius = 4.5;
    s.add(k, k.target);
    s.add((this.rim = new T.DirectionalLight('#ffc98a', 1.9)));
    this.rim.position.set(5, 6, -7);
    this.flags = new Flags(new T.Vector3(-0.9, 4.6, -2.2), new T.Vector3(8, 3.1, -1.8), 0.5, 22, [
      C.red,
      C.mint,
      C.paper,
      '#ffb82e',
    ]);
    const wedge = new T.BufferGeometry();
    wedge.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(12), 3));
    wedge.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    wedge.setIndex([0, 2, 1, 0, 3, 2]);
    this.sun = new T.Mesh(
      wedge,
      new T.MeshBasicMaterial({
        color: '#ffd98c',
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    );
    this.sun.position.y = 0.012;
    this.sun.frustumCulled = false;
    this.world.add(
      makeStreet(),
      this.flags.mesh,
      this.flags.string,
      makeCounter(),
      this.cat.root,
      this.sign.pivot,
      this.sun,
      ...this.plants,
    );
    s.add(this.world);
    addEventListener(
      'pointermove',
      (ev) => {
        this.px = (ev.clientX / innerWidth) * 2 - 1;
        this.py = (ev.clientY / innerHeight) * 2 - 1;
      },
      { passive: true },
    );
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.start()));
    new IntersectionObserver((en) => (en[0]!.isIntersecting ? this.start() : this.stop())).observe(canvas);
  }

  /** The counter's edge sits on the bottom of the picture; `clear` is the height the headline takes on narrow screens. */
  resize(w: number, h: number, clear = 0) {
    if (!w || !h || (w === this.W && h === this.H && clear === this.clear)) return;
    this.clear = clear;
    const panelTop = h;
    this.W = w;
    this.H = h;
    this.narrow = w / panelTop < 1.32;
    this.r.setPixelRatio(this.dpr);
    this.r.setSize(w, h, false);
    this.ppu = this.narrow
      ? Math.min(w / 2.95, (panelTop - clear - (clear ? 62 : 30)) / 3.72)
      : Math.min(panelTop * 0.247, w * 0.125);
    this.horizon = panelTop - ((CAM_Y - COUNTER.y) * this.ppu * D) / (D - COUNTER.z - COUNTER.d);
    const half = w / this.ppu / 2,
      leaf = Math.round(T.MathUtils.clamp(half - (this.narrow ? 0.2 : 0.75), 1.1, 2.9) * 20) / 20;
    if (!this.gate || this.gate.W !== leaf) {
      if (this.gate) this.world.remove(this.gate.group, this.posts);
      this.gate = makeGate(leaf);
      this.posts = makePosts(leaf, this.narrow ? [-1, 1] : [1]);
      this.world.add(this.gate.group, this.posts);
    }
    this.gx = this.narrow ? 0 : Math.max(0, Math.min(0.42, half - leaf - 0.5));
    this.gate.group.position.x = this.posts.position.x = this.gx;
    this.plants[0]!.position.set(this.gx + leaf + 0.72, 0, 0.62);
    this.plants[1]!.position.set(this.gx - leaf - 0.5, 0, 0.95);
    this.plants[1]!.scale.setScalar(0.82);
    for (const p of this.plants) p.visible = !this.narrow;
    this.flags.mesh.visible = this.flags.string.visible = !this.narrow;
    this.cam.fov = (2 * Math.atan(h / (2 * this.ppu * D)) * 180) / Math.PI;
    this.cam.aspect = w / h;
    this.cam.position.set(0, CAM_Y, D);
    this.cam.setViewOffset(w, h, 0, h / 2 - this.horizon, w, h);
    this.cam.updateProjectionMatrix();
    const hc = w / ((this.ppu * D) / (D - COUNTER.z - 0.4)) / 2; // half the counter that can be seen
    const cs = this.narrow ? 0.62 : Math.min(0.86, hc / 2.6);
    this.cat.root.scale.setScalar(cs);
    this.cat.root.position.set(-hc + (this.narrow ? 0.84 : 1.36) * cs, COUNTER.y, COUNTER.z + 0.4);
    const near = (this.ppu * D) / (D - COUNTER.z - 0.4),
      ss = this.narrow ? Math.max(0.66, 114 / (0.8 * near)) : cs * 0.92; // on small screens the sign keeps its words at 14 px
    this.sign.pivot.position.set(
      -hc + (this.narrow ? 0.8 + 0.4 * ss : 2.22 * cs),
      COUNTER.y,
      COUNTER.z + 0.4,
    );
    this.sign.pivot.scale.setScalar(ss);
    this.sign.pivot.rotation.y = 0.1;
    {
      const foot = this.point(this.sign.pivot.position.x, COUNTER.y, COUNTER.z + 0.4).y;
      this.beside = foot + 20 > h;
    } // no room for a label under the sign, so it sits beside it
    this.shelfFrom =
      this.sign.pivot.position.x + (this.narrow ? 0.4 * ss + 0.15 : 0.98) + (this.beside ? 50 / near : 0);
    this.shelfTo = hc - (this.narrow ? 0.15 : 0.24);
    this.shelfScale = this.narrow ? 0.6 : cs * 0.95;
    this.arrange();
    const L = this.key.shadow.camera;
    L.left = -leaf - 1;
    L.right = leaf + 1.5;
    L.top = 3.4;
    L.bottom = -3.2;
    L.near = 4;
    L.far = 22;
    L.updateProjectionMatrix();
    this.key.target.position.set(0, 0.9, 0.6);
    this.actors.forEach((a) => {
      if (a.mode === 'line') {
        this.stand(a, true);
        if (!a.wound && a.busy < this.t) this.hold(a);
      }
    });
    this.draw(0);
  }
  /** How much bigger a tag must be so its number stays readable (14 px or more) at this size. */
  private tagUp(scale: number, z: number) {
    return T.MathUtils.clamp(14.6 / ((0.154 * scale * this.ppu * D) / (D - z)), 1, 1.9);
  }
  private beside = false;
  private shelfFrom = 0;
  private shelfTo = 2;
  private shelfScale = 1;
  private arrange() {
    const up = this.tagUp(this.shelfScale, COUNTER.z + 0.4),
      gap = Math.max(this.narrow ? 0.54 : 0.62, 0.41 * up) * this.shelfScale,
      n = Math.max(1, Math.floor((this.shelfTo - this.shelfFrom) / gap) + 1);
    this.shelf.forEach((g, i) => {
      g.g.tag.scale.setScalar(up);
      const k = this.shelf.length - 1 - i;
      g.aim = this.shelfFrom + (k < n ? k : n + 3 + k) * gap;
    });
    while (this.shelf.length > n + 3) {
      const g = this.shelf.shift()!;
      this.world.remove(g.g.group);
      g.g.free();
    }
  }

  private spot(i: number) {
    if (this.narrow) {
      const S = [
        [-0.4, -0.5, 0],
        [0.66, -1.2, 0.1],
        [-0.98, -1.95, 0.42],
      ][i] ?? [1.4, -3, 0.7];
      return { x: S[0]!, z: S[1]!, y: SHOULDER + S[2]! };
    }
    const f = Math.min(1, this.gate.W / 2.9);
    return {
      x: this.gx + 0.02 + (i ? 0.22 + i * 0.87 : 0) * f,
      z: i % 2 ? -1.15 : -0.5,
      y: SHOULDER + (i % 2 ? 0.12 : 0),
    };
  }
  private get room() {
    return this.narrow ? 3 : 4;
  }
  private stand(a: Actor, now = false) {
    const p = this.spot(a.slot),
      q = a.p.aim;
    q.x = p.x;
    q.y = p.y - (this.open ? 0.28 : 0);
    q.z = p.z;
    q.yaw = a.slot ? -0.32 : 0.12;
    if (now) {
      a.p.settle();
    }
  }
  /** The first in line keeps one side free to knock; the others hug their goods in the middle. */
  private hold(a: Actor) {
    const h = a.goods.height * a.fit,
      up = this.tagUp(a.fit, a.p.aim.z),
      w = Math.max(0.31, 0.19 * up * a.fit + 0.11),
      side = a.slot === 0 || a.mode === 'in' ? -0.28 : -0.02;
    a.side = side * a.p.wide;
    a.goods.tag.scale.setScalar(up);
    Object.assign(a.p.aim, {
      lx: side - w,
      ly: -0.26 + h * 0.35,
      lz: 0.52,
      rx: side + w,
      ry: -0.26 + h * 0.35,
      rz: 0.54,
      fist: 0,
      fistTip: 0,
    });
  }

  private cast(c: Caller, slot: number, now: boolean) {
    const p = new Puppet(CALLERS[c.seq % CALLERS.length]!),
      goods = makeGoods(c.item, c.number),
      a: Actor = {
        c,
        p,
        goods,
        mode: 'line',
        slot,
        todo: [],
        busy: 0,
        wound: false,
        hop: 0,
        bob: Math.random() * 9,
        side: 0,
        fit: Math.min(1, 0.47 / goods.height),
      };
    goods.group.scale.setScalar(a.fit);
    p.body.add(goods.group);
    this.world.add(p.root);
    this.actors.set(c.id, a);
    this.hold(a);
    goods.group.position.set(a.side, -0.3, 0.46);
    const s = this.spot(slot);
    this.stand(a);
    if (!now) {
      p.now.x = this.gx + this.gate.W + 1.4;
      p.now.y = s.y - 1.1;
      p.now.z = s.z - 0.1;
      p.now.lx = -0.56;
      this.hopTo(a, s.x, 0.34 + Math.random() * 0.1);
    } else p.settle();
    return a;
  }
  private hopTo(a: Actor, _x: number, beat: number) {
    a.hop = 0;
    a.busy = Math.max(a.busy, this.t + 0.5);
    for (let i = 0; i < 4; i++)
      a.todo.push(
        {
          at: this.t + i * beat,
          run: () => {
            a.p.push('y', 2.1);
            a.p.push('squash', -2.2);
            a.p.push('tip', i % 2 ? 1.6 : -1.6);
          },
        },
        { at: this.t + i * beat + 0.24, run: () => a.p.push('squash', 2.6) },
      );
  }
  private leave(a: Actor) {
    this.actors.delete(a.c.id);
    this.world.remove(a.p.root);
    a.p.root.traverse((o) => {
      const m = o as T.Mesh;
      if (m.isMesh && a.p.arms.some((x) => x.mesh === m)) m.geometry.dispose();
    });
  }

  /** Take the newest facts. `now` skips the acting: first paint, or coming back to a hidden tab. */
  show(v: Scene, now = false) {
    if (!this.gate) return;
    const first = !this.ready;
    this.ready = true;
    if (this.calm) now = true;
    if (v.open !== this.open || first) {
      this.open = v.open;
      this.openAt = this.t;
      this.cat.wake(v.open);
      if (now) {
        this.swing = v.open ? 1 : 0;
        this.swingV = 0;
        this.boltX = v.open ? 1 : 0;
        this.signTurn = v.open ? 1 : 0;
        this.cat.settle();
      }
      if (!first) this.onGate(v.open);
      this.actors.forEach((a) => {
        if (a.mode === 'line') {
          this.stand(a, now);
          if (v.open && !now) {
            a.p.push('y', 3.2);
            a.p.push('jaw', 14);
            a.p.aim.lids = -0.4;
          }
        }
      });
    }
    // who went in, oldest first
    for (const d of v.delivered) {
      const a = this.actors.get(d.id);
      if (a && a.mode === 'line') {
        if (now) {
          this.leave(a);
          this.put(a.goods, d.id, true);
        } else this.goIn(a);
      } else if (!a && !this.shelf.some((g) => g.id === d.id)) {
        if (first || now) this.put(makeGoods(d.item, d.number), d.id, true);
        else {
          const b = this.cast(d, 0, false);
          this.goIn(b, 0.5);
        }
      }
    }
    this.actors.forEach((a) => {
      if (v.gaveUp.has(a.c.id) && a.mode === 'line') this.giveUp(a, now);
    });
    v.line.slice(0, this.room).forEach((c, i) => {
      let a = this.actors.get(c.id);
      if (!a) a = this.cast(c, i, now || (first && c.tries > 0));
      if (a.mode !== 'line') return;
      if (a.slot !== i) {
        a.slot = i;
        this.stand(a, now);
        this.hold(a);
        if (now) a.goods.group.position.x = a.side;
        if (!now) this.hopTo(a, 0, 0.26);
      }
      if (c.tries > a.c.tries && !now) this.knock(a, !v.open);
      a.c = c;
    });
    this.actors.forEach((a) => {
      if (a.mode === 'line' && !v.line.some((c) => c.id === a.c.id)) this.leave(a);
    });
    if (!this.running) this.draw(0);
  }

  private put(g: ReturnType<typeof makeGoods>, id: string, now: boolean) {
    g.group.removeFromParent();
    this.world.add(g.group);
    g.group.rotation.set(0, (Math.random() - 0.5) * 0.3, 0);
    g.group.scale.setScalar(this.shelfScale);
    this.shelf.push({ id, g, x: this.shelfFrom, aim: this.shelfFrom, y: now ? 0 : 0.22, v: 0 });
    this.arrange();
    if (now) this.shelf.forEach((q) => (q.x = q.aim));
  }

  private wind(a: Actor) {
    a.wound = true;
    const q = a.p.aim;
    q.rx = 0.52;
    q.ry = 0.34;
    q.rz = 0.5;
    q.fist = 1;
    q.lean = -0.1;
    q.hx = -0.12;
    q.squash = 0.05;
    q.lids = -0.2;
  }
  private knock(a: Actor, refused: boolean) {
    const p = a.p,
      t = this.t,
      q = p.aim,
      late = a.wound ? 0 : 0.2;
    if (!a.wound) this.wind(a);
    a.wound = false;
    a.busy = t + late + 2.1;
    a.todo = a.todo.filter((x) => x.at > t && x.at < t);
    const at = (d: number, run: () => void) => a.todo.push({ at: t + late + d, run });
    const strike = (d: number, f: number) => {
      at(d - 0.07, () => {
        q.ry = -0.17;
        q.rx = 0.44;
        q.rz = 0.4;
        q.lean = 0.1;
        p.push('ry', -7);
      });
      at(d, () => {
        this.shakeV += 2.6 * f;
        this.hear = f;
        p.push('squash', 1.6);
        this.onStrike(f);
      });
      at(d + 0.09, () => {
        q.ry = 0.22;
        q.lean = 0;
      });
    };
    at(0, () => {
      q.jaw = 1;
      q.hx = -0.3;
      q.look = 0;
    });
    strike(0.07, 1);
    strike(0.27, 0.8);
    at(0.3, () => {
      q.jaw = 0.15;
    });
    strike(0.47, 1.1);
    at(0.46, () => {
      q.jaw = 1.1;
      q.hx = -0.38;
      p.push('y', 1.6);
      p.push('squash', -2);
    });
    at(0.86, () => {
      q.jaw = 0;
      q.hx = 0.05;
    });
    if (refused)
      at(1.15, () => {
        this.hold(a);
        q.squash = 0.13;
        q.hx = 0.3;
        q.lids = 0.32;
        q.lean = 0.06;
        q.hz = Math.random() > 0.5 ? 0.14 : -0.14;
      });
    else at(0.9, () => this.hold(a));
    at(2.1, () => {
      q.squash = 0;
      q.hx = 0;
      q.lids = 0;
      q.lean = 0;
      q.hz = 0;
    });
  }
  private goIn(a: Actor, wait = 0) {
    a.mode = 'in';
    const p = a.p,
      q = p.aim,
      base = Math.max(this.t + wait, this.openAt + 1.05, this.nextIn);
    this.nextIn = base + 0.95;
    const at = (d: number, run: () => void) => a.todo.push({ at: base + d, run });
    a.busy = base + 9;
    a.wound = false;
    const floor = SHOULDER - 0.3,
      x1 = this.shelfFrom + (this.narrow ? -0.2 : 0.12),
      z1 = COUNTER.z - 0.62;
    at(-0.35, () => {
      this.hold(a);
      q.squash = 0.16;
      q.lids = -0.4;
      q.hx = 0;
      q.hz = 0;
      q.lean = 0;
      q.jaw = 0.5;
    });
    const N = 4,
      x0 = this.gx + Math.min(0.2, this.gate.W * 0.2);
    for (let i = 0; i < N; i++) {
      const f = (i + 1) / N;
      at(i * 0.25, () => {
        q.squash = 0;
        q.x = f < 0.3 ? x0 : x0 + (x1 - x0) * f;
        q.z = -0.3 + (z1 + 0.3) * f;
        q.y = floor;
        q.yaw = 0;
        p.push('y', 2.6);
        p.push('squash', -2);
        p.push('tip', i % 2 ? 1.5 : -1.5);
      });
      at(i * 0.25 + 0.2, () => p.push('squash', 2));
    }
    at(1.12, () => {
      q.lean = 0.3;
      q.lz = 0.8;
      q.rz = 0.8;
      q.jaw = 0.9;
      q.hx = -0.1;
    });
    at(1.36, () => {
      this.put(a.goods, a.c.id, false);
      this.cat.pat();
      this.onArrive();
      q.lean = 0;
      q.rx = 0.5;
      q.ry = 0.5;
      q.rz = 0.3;
      q.lx = -0.4;
      q.ly = -0.3;
      q.jaw = 1;
      q.hz = 0.16;
      p.push('y', 1.6);
    });
    at(1.56, () => {
      q.rx = 0.7;
    });
    at(1.72, () => {
      q.rx = 0.42;
    });
    at(1.88, () => {
      q.rx = 0.7;
      q.jaw = 0.2;
    });
    at(2.05, () => {
      q.squash = 0.2;
    });
    at(2.2, () => {
      q.squash = -0.05;
      q.y = -1.4;
    });
    at(2.9, () => this.leave(a));
  }
  private giveUp(a: Actor, now: boolean) {
    if (now) return this.leave(a);
    a.mode = 'off';
    const q = a.p.aim,
      at = (d: number, run: () => void) => a.todo.push({ at: this.t + 1.6 + d, run });
    a.busy = this.t + 99;
    const aside = this.narrow ? -0.62 : -1.02;
    a.todo.push({
      at: this.t + 0.1,
      run: () => {
        q.x += aside;
        q.z -= 0.35;
      },
    }); // makes room for the next in line
    at(-0.3, () => {
      q.hy = 0.4;
      q.lids = 0.5;
      q.hx = 0.3;
    });
    at(-0.05, () => {
      q.hy = -0.4;
    });
    at(0.2, () => {
      q.hy = 0.4;
    });
    at(0.45, () => {
      q.hy = 0;
      q.yaw = -0.9;
      q.squash = 0.16;
    });
    at(0.9, () => {
      q.y -= 1.7;
      q.x -= 0.3;
    });
    at(1.7, () => this.leave(a));
  }

  start() {
    if (this.running || document.hidden || !this.W) return;
    this.running = true;
    this.last = performance.now();
    const tick = (n: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      const dt = T.MathUtils.clamp((n - this.last) / 1000, 0, 0.05);
      this.pace(n - this.last);
      this.last = n;
      this.draw(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
  get asleep() {
    return !this.running;
  }
  /** If frames come late, draw fewer pixels. */
  private pace(ms: number) {
    this.slow = this.slow * 0.96 + (ms > 26 ? 0.04 : 0);
    if (this.slow > 0.55 && this.dpr > 1) {
      this.dpr = Math.max(1, this.dpr - 0.25);
      this.slow = 0;
      this.r.setPixelRatio(this.dpr);
      this.r.setSize(this.W, this.H, false);
    }
  }

  private point(x: number, y: number, z: number) {
    const k = (this.ppu * D) / (D - z);
    return { x: this.W / 2 + (x - this.cam.position.x) * k, y: this.horizon - (y - this.cam.position.y) * k };
  }

  private draw(dt: number) {
    if (!this.W) return;
    this.t += dt;
    const t = this.t,
      calm = this.calm,
      wall = Date.now();
    this.pxs += (this.px - this.pxs) * Math.min(1, dt * 4);
    this.pys += (this.py - this.pys) * Math.min(1, dt * 4);
    if (!calm) this.cam.position.x = this.pxs * (this.narrow ? 0.05 : 0.16);
    // the gate: bolt first, then heavy leaves that overshoot a little and settle
    const want = this.open ? 1 : 0,
      go = this.open ? t - this.openAt > 0.28 : true;
    this.boltX +=
      ((this.open ? 1 : Math.max(this.boltDrag, t - this.openAt > 0.5 ? 0 : 1)) - this.boltX) *
      Math.min(1, dt * 14);
    if (go) {
      const st = Math.min(dt, 0.03);
      this.swingV += ((want - this.swing) * (this.open ? 16 : 26) - this.swingV * (this.open ? 4.4 : 5)) * st;
      this.swing += this.swingV * st;
      if (this.swing < 0) {
        this.swing = 0;
        if (this.swingV < -0.6) {
          this.shakeV += 3;
          this.onStrike(1.4);
        }
        this.swingV *= -0.22;
      }
    }
    if (calm) {
      this.swing = want;
      this.swingV = 0;
    }
    this.shakeV += (-this.shake * 900 - this.shakeV * 13) * dt;
    this.shake += this.shakeV * dt;
    const ang = this.swing * 1.32,
      rattle = calm ? 0 : this.shake * 0.16,
      peek = this.boltDrag * 0.03;
    this.gate.left.rotation.y = -ang - rattle * 0.5 - peek;
    this.gate.right.rotation.y = ang + rattle * 0.42 + peek;
    this.gate.group.position.z = rattle * 0.25;
    this.gate.bolt.position.x = -this.gate.W + 0.02 + this.boltX * 0.26;
    this.gate.bolt.rotation.x = rattle * 3;
    // sunlight on the yard floor, only as wide as the gap
    const c = Math.cos(ang),
      gap = this.gate.W * (1 - c),
      w = this.sun.geometry.attributes.position as T.BufferAttribute,
      lz = COUNTER.z + 0.1;
    const o = this.gx;
    w.setXYZ(0, o - gap, 0, 0);
    w.setXYZ(1, o + gap, 0, 0);
    w.setXYZ(2, o + gap - 1.1, 0, lz);
    w.setXYZ(3, o - gap - 1.5, 0, lz);
    w.needsUpdate = true;
    (this.sun.material as T.MeshBasicMaterial).opacity = 0.62 * T.MathUtils.clamp(this.swing * 1.6, 0, 1);
    this.key.intensity = 2.45 + this.swing * 0.55;
    this.hemi.intensity = 1.35 + this.swing * 0.3;
    this.signV += ((want - this.signTurn) * 120 - this.signV * 11) * dt;
    this.signTurn += this.signV * dt;
    if (calm) this.signTurn = want;
    this.sign.board.rotation.x = this.signTurn * Math.PI + rattle * 0.6;
    let head: Marks['head'] = null,
      firstId: string | null = null;
    this.actors.forEach((a) => {
      for (let i = 0; i < a.todo.length;) {
        if (a.todo[i]!.at <= t) {
          const f = a.todo.splice(i, 1)[0]!;
          f.run();
          i = 0;
        } else i++;
      }
      const q = a.p.aim;
      if (a.mode === 'line' && t > a.busy) {
        // small, slow business while they wait
        const b = t * 0.5 + a.bob,
          k = Math.floor(b) % 5;
        q.hy = (a.slot ? -0.3 : 0) + [0, 0.35, 0, -0.35, 0.1][k]! * 0.8;
        q.look = [0, 0.3, 0, -0.3, 0][k]! * 0.8 + (k === 0 || k === 2 ? this.pxs * 0.3 : 0);
        q.lookY = k === 2 ? 0.1 : -this.pys * 0.15;
        q.hx = k === 4 ? 0.16 : 0;
        q.tip = Math.sin(t * 0.8 + a.bob) * 0.025;
        if (a.slot === 0 && !this.open && a.c.nextTryAt) {
          const left = (a.c.nextTryAt - wall) / 1000;
          if (left < 0.55 && left > -4 && !a.wound && !calm) this.wind(a);
        }
      }
      if (calm) a.p.settle();
      a.p.update(dt);
      if (a.goods.group.parent === a.p.body)
        a.goods.group.position.x += (a.side - a.goods.group.position.x) * (calm ? 1 : Math.min(1, dt * 9));
      if (a.mode === 'line' && a.slot === 0) {
        head = this.point(a.p.now.x, a.p.now.y + a.p.tall, a.p.now.z);
        firstId = a.c.id;
      }
    });
    this.shelf.forEach((g) => {
      g.x += (g.aim - g.x) * Math.min(1, dt * 9);
      g.v -= 9 * dt;
      g.y += g.v * dt;
      if (g.y < 0) {
        g.y = 0;
        g.v *= -0.3;
      }
      if (calm) {
        g.x = g.aim;
        g.y = 0;
      }
      g.g.group.position.set(g.x, COUNTER.y + g.y, COUNTER.z + 0.42);
    });
    this.cat.update(
      dt,
      this.pxs * 0.5 + (this.actors.size && this.open ? 0.3 : 0),
      -this.pys * 0.3,
      this.hear,
    );
    this.hear = 0;
    if (!calm) this.flags.update(t);
    this.r.render(this.s, this.cam);
    const g0 = this.point(this.gx - this.gate.W, GATE_TOP, 0),
      g1 = this.point(this.gx + this.gate.W, 0, 0),
      sp = this.sign.pivot.position,
      ss = this.sign.pivot.scale.x,
      s0 = this.point(sp.x - 0.4 * ss, sp.y + 0.6 * ss, sp.z),
      s1 = this.point(sp.x + 0.4 * ss, sp.y, sp.z);
    const cr = this.cat.root,
      ck = cr.scale.x;
    this.onFrame({
      beside: this.beside,
      cat: this.point(cr.position.x + 0.3 * ck, cr.position.y + 0.85 * ck, cr.position.z),
      busy: this.actors.size > 0,
      height: this.H,
      head,
      first: firstId,
      bolt: this.point(this.gx, this.gate.boltAt.y, 0.1),
      gate: { x: g0.x, y: g0.y, w: g1.x - g0.x, h: g1.y - g0.y },
      sign: { x: s0.x, y: s0.y, w: s1.x - s0.x, h: s1.y - s0.y },
    });
  }
}
export type { Pose };
export { REST };
