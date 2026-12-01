// 3D scene of a round (ADR 0017): two teams of three figures each pull the rope.
// On the left the player's own team, on the right the other side: the personal best in a sprint (semi-transparent), later the opponent in a duel.
// Everything built from primitives, no external models or images (CSP, ADR 0005). Loaded only when needed.
import {
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshToonMaterial,
  NearestFilter,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  BoxGeometry,
  RedFormat,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
} from 'three';

/** Outcome of a round from the player's point of view; `none` = interrupted */
export type Outcome = 'win' | 'lose' | 'draw' | 'none';
type FinaleRole = 'winner' | 'loser' | 'neutral';

export interface ScenePalette {
  bg: string;
  surface: string;
  line: string;
  mute: string;
  accent: string;
  ghost: string;
  rope: string;
  ropeDark: string;
}

/** Rope height above the ground (world units; a figure is about 1.4 tall) */
const ROPE_Y = 0.95;
/** How far the rope moves at a deflection of ±1; the winning lines are there. */
const REACH = 1.2;
/** Distance of the figures from the centre */
const SLOTS = [1.35, 2.15, 2.95];
/** slightly different body heights so the team does not look cloned */
const SIZES = [1, 0.95, 1.05];
/** Figures stand a little behind the rope so it stays visible in front of their bodies. */
const FIGURE_Z = -0.25;
/** The scene should fit the width up to here */
const HALF_WIDTH = 4.5;

/** Finale: winners let go of the rope and cheer, losers topple forward one after another. */
const RELEASE_AT = 0.75;
const FALL_AT = 0.5;

const UP = new Vector3(0, 1, 0);
const tmp = new Vector3();
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

interface Pose {
  /** Lean back in radians, negative = bent forward */
  lean: number;
  /** Step phase, only runs while the rope is moving */
  step: number;
  /** Step size 0 … 1 */
  stride: number;
  /** 0 = hands on the rope, 1 = arms raised in cheer */
  armsUp: number;
  /** 0 = hands on the rope, 1 = arms stretched forward (fall) */
  armsForward: number;
  /** Height above the ground while jumping */
  jump: number;
  /** 0 = standing, 1 = lying on the belly */
  fall: number;
  /** current rope height; drops when the rope falls to the ground */
  ropeY: number;
  /** Phase for waving */
  wave: number;
  /** Facial expression */
  mood: Mood;
}

interface TeamLook {
  shirt: MeshToonMaterial;
  shorts: MeshToonMaterial;
  skin: MeshToonMaterial;
  shoe: MeshToonMaterial;
}

interface Shared {
  torso: CapsuleGeometry;
  shorts: CapsuleGeometry;
  thigh: CapsuleGeometry;
  shin: CapsuleGeometry;
  upperArm: CapsuleGeometry;
  forearm: CapsuleGeometry;
  shoe: SphereGeometry;
  head: SphereGeometry;
  band: TorusGeometry;
  eyeWhite: SphereGeometry;
  pupil: SphereGeometry;
  brow: BoxGeometry;
  mouth: BoxGeometry;
  hand: SphereGeometry;
  shadow: CircleGeometry;
  eyeWhiteMat: MeshBasicMaterial;
  darkMat: MeshBasicMaterial;
  shadowMat: MeshBasicMaterial;
}

/** Limb lengths (centre to centre of the joints) */
const THIGH = 0.4;
const SHIN = 0.4;
const UPPER_ARM = 0.36;
const FOREARM = 0.36;
/** The head is turned towards the camera so the faces are visible (cartoon trick) */
const FACE_YAW = 0.75;

type Mood = 'calm' | 'strain' | 'worried' | 'happy' | 'dazed';

const tmp2 = new Vector3();
const tmp3 = new Vector3();

/** Places a capsule between two joints. `length` = length of the geometry's cylinder part. */
function between(mesh: Mesh, a: Vector3, b: Vector3, length: number): void {
  tmp.subVectors(b, a);
  const len = tmp.length();
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, tmp.normalize());
  mesh.scale.set(1, len / length, 1);
}

/** Two-bone IK: middle joint j between a and b, bent towards pole. Too far away: stretched. */
function solveJoint(a: Vector3, b: Vector3, l1: number, l2: number, pole: Vector3, j: Vector3): void {
  const dir = tmp2.subVectors(b, a);
  let d = dir.length();
  dir.divideScalar(d || 1);
  if (d >= (l1 + l2) * 0.999) {
    j.copy(a).addScaledVector(dir, d * (l1 / (l1 + l2)));
    return;
  }
  d = Math.max(d, Math.abs(l1 - l2) + 1e-4);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const n = tmp3.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  j.copy(a).addScaledVector(dir, x).addScaledVector(n, h);
}

class Figure {
  readonly root = new Group();
  private readonly torso: Mesh;
  private readonly shorts: Mesh;
  private readonly thighs: Mesh[];
  private readonly shins: Mesh[];
  private readonly shoes: Mesh[];
  private readonly upperArms: Mesh[];
  private readonly forearms: Mesh[];
  private readonly hands: Mesh[];
  private readonly face = new Group();
  private readonly eyes: Group[] = [];
  private readonly brows: Mesh[] = [];
  private readonly mouth: Mesh;
  private readonly shadow: Mesh;
  private readonly hip = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly j = new Vector3();
  private readonly pole = new Vector3();
  private blinkIn = 1 + Math.random() * 3;
  /** The figure's place on the rope (relative to the rope centre) */
  baseX = 0;

  constructor(
    /** Facing towards the rope centre: +1 for the left team, −1 for the right */
    private readonly facing: 1 | -1,
    look: TeamLook,
    shared: Shared,
    readonly phase: number,
    /** Body height, slightly different per figure */
    private readonly size: number,
  ) {
    const mesh = (geo: BufferGeometry, mat: Material, parent: Object3D = this.root) => {
      const m = new Mesh(geo, mat);
      parent.add(m);
      return m;
    };
    this.thighs = [mesh(shared.thigh, look.shorts), mesh(shared.thigh, look.shorts)];
    this.shins = [mesh(shared.shin, look.skin), mesh(shared.shin, look.skin)];
    this.shoes = [mesh(shared.shoe, look.shoe), mesh(shared.shoe, look.shoe)];
    for (const shoe of this.shoes) shoe.scale.set(1.75, 0.62, 1.05);
    this.shorts = mesh(shared.shorts, look.shorts);
    this.torso = mesh(shared.torso, look.shirt);
    this.upperArms = [mesh(shared.upperArm, look.shirt), mesh(shared.upperArm, look.shirt)];
    this.forearms = [mesh(shared.forearm, look.skin), mesh(shared.forearm, look.skin)];
    this.hands = [mesh(shared.hand, look.skin), mesh(shared.hand, look.skin)];

    // Head as its own group: local +x = the face's viewing direction
    this.root.add(this.face);
    mesh(shared.head, look.skin, this.face);
    const band = mesh(shared.band, look.shorts, this.face);
    // Headband at the top of the forehead, leaving room for the eyebrows below
    band.rotation.set(Math.PI / 2, 0.1, 0);
    band.position.y = 0.128;
    for (const side of [1, -1]) {
      const eye = new Group();
      eye.position.set(0.158, 0.012, side * 0.078);
      mesh(shared.eyeWhite, shared.eyeWhiteMat, eye);
      const pupil = mesh(shared.pupil, shared.darkMat, eye);
      pupil.position.set(0.042, -0.004, side * 0.004);
      this.face.add(eye);
      this.eyes.push(eye);
      const brow = mesh(shared.brow, shared.darkMat, this.face);
      brow.position.set(0.176, 0.078, side * 0.082);
      this.brows.push(brow);
    }
    this.mouth = mesh(shared.mouth, shared.darkMat, this.face);
    this.mouth.position.set(0.19, -0.088, 0);
    this.face.rotation.order = 'YZX';
    this.face.rotation.y = facing === 1 ? -FACE_YAW : Math.PI + FACE_YAW;

    this.shadow = mesh(shared.shadow, shared.shadowMat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.root.position.z = FIGURE_Z;
    this.root.scale.setScalar(size);
  }

  /** Position of the rear foot relative to the rope centre, for dust on a jerk */
  backFootX(): number {
    return this.baseX - this.facing * 0.2;
  }

  /** Where the head lies after a fall, relative to the rope centre */
  landingX(): number {
    return this.baseX + this.facing * 1.1;
  }

  update(p: Pose, dt: number): void {
    const f = this.facing;
    const k = 1 / this.size;
    const s = Math.sin(p.lean);
    const c = Math.cos(p.lean);
    // Jump and fall forward, tilted around the feet
    this.root.position.x = this.baseX + f * 0.28 * p.fall;
    this.root.position.y = p.jump;
    this.root.rotation.z = -f * p.fall * 1.42;
    const hip = this.hip.set(-f * 0.3 * s, 0.78 - 0.16 * s, 0);

    // Legs with knees: bent in the pulling stance, knees pointing forward
    this.pole.set(f, 0.2, 0);
    for (let i = 0; i < 2; i++) {
      const ph = p.step + i * Math.PI;
      const lift = Math.max(0, Math.sin(ph)) * 0.1 * p.stride;
      const slide = Math.cos(ph) * 0.1 * p.stride;
      const footX = (i === 0 ? f * 0.36 : -f * 0.16) + slide;
      const z = i === 0 ? 0.12 : -0.12;
      this.a.set(hip.x, hip.y, z * 0.85);
      this.b.set(footX, 0.11 + lift, z);
      solveJoint(this.a, this.b, THIGH, SHIN, this.pole, this.j);
      between(this.thighs[i] as Mesh, this.a, this.j, THIGH);
      between(this.shins[i] as Mesh, this.j, this.b, SHIN);
      (this.shoes[i] as Mesh).position.set(footX + f * 0.05, 0.055 + lift, z);
    }

    // Torso: trousers below, jersey above, both along the lean
    const dx = -f * s;
    const dy = c;
    tmp.set(dx, dy, 0);
    this.shorts.position.set(hip.x + dx * 0.06, hip.y + dy * 0.06, 0);
    this.shorts.quaternion.setFromUnitVectors(UP, tmp);
    this.torso.position.set(hip.x + dx * 0.4, hip.y + dy * 0.4, 0);
    this.torso.quaternion.setFromUnitVectors(UP, tmp);
    this.face.position.set(hip.x + dx * 0.97, hip.y + dy * 0.97, 0);
    // Leaning back means looking up; when falling forward, at the ground
    this.face.rotation.z = p.lean * 0.4;

    // Arms with elbows: grip the rope in front of the shoulder; in the finale up (cheer) or forward (fall)
    const shX = hip.x + dx * 0.64;
    const shY = hip.y + dy * 0.64;
    const ropeY = (p.ropeY - p.jump) * k;
    const ropeZ = -FIGURE_Z * k;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      this.a.set(shX, shY, side * 0.2);
      this.b.set(shX + f * (i === 0 ? 0.62 : 0.38), ropeY, ropeZ);
      if (p.armsUp > 0) {
        // V-shaped: one arm angled forward, one angled back, both waving
        this.c.set(shX + f * (i === 0 ? 0.36 : -0.3) + Math.sin(p.wave + i * Math.PI) * 0.08, shY + 0.58, side * 0.24);
        this.b.lerp(this.c, p.armsUp);
      }
      if (p.armsForward > 0) {
        this.c.set(shX + f * 0.68, shY + 0.02, side * 0.18);
        this.b.lerp(this.c, p.armsForward);
      }
      this.pole.set(-f * 0.3, -1, side * 0.6);
      solveJoint(this.a, this.b, UPPER_ARM, FOREARM, this.pole, this.j);
      between(this.upperArms[i] as Mesh, this.a, this.j, UPPER_ARM);
      between(this.forearms[i] as Mesh, this.j, this.b, FOREARM);
      (this.hands[i] as Mesh).position.copy(this.b);
    }

    this.expression(p.mood, dt);

    // The shadow stays on the ground: smaller while jumping, not needed while lying
    this.shadow.visible = p.fall < 0.05;
    const shrink = Math.max(0.45, 1 - p.jump * 1.6);
    this.shadow.position.set(hip.x * 0.6, (0.005 - p.jump) * k, 0);
    this.shadow.scale.set((1 + s * 0.5) * shrink, shrink, 1);
  }

  /** Facial expression: eyebrows, eyes and mouth depending on the mood, plus occasional blinking. */
  private expression(mood: Mood, dt: number): void {
    let eyeOpen = 1;
    let brow = 0; // > 0 determined (inner ends low), < 0 worried (inner ends high)
    let browUp = 0;
    let mouthH = 0.018;
    let mouthW = 0.085;
    switch (mood) {
      case 'strain':
        eyeOpen = 0.65;
        brow = 0.45;
        mouthH = 0.016;
        mouthW = 0.1;
        break;
      case 'worried':
        eyeOpen = 1.1;
        brow = -0.4;
        browUp = 0.012;
        mouthH = 0.045;
        mouthW = 0.045;
        break;
      case 'happy':
        eyeOpen = 0.35;
        browUp = 0.025;
        mouthH = 0.06;
        mouthW = 0.11;
        break;
      case 'dazed':
        eyeOpen = 0.12;
        brow = -0.15;
        mouthH = 0.03;
        mouthW = 0.06;
        break;
      default:
        break;
    }
    // Blink every few seconds, not when the eyes are already closed
    this.blinkIn -= dt;
    if (this.blinkIn < 0) {
      if (eyeOpen > 0.5) eyeOpen = 0.08;
      if (this.blinkIn < -0.13) this.blinkIn = 2 + Math.random() * 3.5;
    }
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      (this.eyes[i] as Group).scale.set(1, eyeOpen, 1);
      const b = this.brows[i] as Mesh;
      b.rotation.x = -side * brow;
      b.position.y = 0.078 + browUp - (brow > 0 ? 0.008 : 0);
    }
    this.mouth.scale.set(1, mouthH, mouthW);
  }
}

class Team {
  readonly figures: Figure[];
  private impulse = 0;
  private step = 0;
  private readonly landed = new Set<Figure>();
  private readonly pose: Pose = { lean: 0, step: 0, stride: 0, armsUp: 0, armsForward: 0, jump: 0, fall: 0, ropeY: ROPE_Y, wave: 0, mood: 'strain' };

  constructor(
    parent: Group,
    readonly facing: 1 | -1,
    look: TeamLook,
    shared: Shared,
  ) {
    this.figures = SLOTS.map((x, i) => {
      const fig = new Figure(facing, look, shared, i * 1.7, SIZES[i] ?? 1);
      fig.baseX = -facing * x;
      fig.root.position.x = fig.baseX;
      parent.add(fig.root);
      return fig;
    });
  }

  /** Jerk after confirmed pulls: the team briefly leans further back. */
  yank(count: number): void {
    this.impulse = Math.min(0.45, this.impulse + 0.12 + 0.04 * Math.min(count, 5));
  }

  /**
   * @param advantage this team's lead, −1 … 1: whoever wins leans far back, whoever loses is pulled forward.
   * @param speed speed of the rope (world units per second)
   */
  update(
    dt: number,
    t: number,
    advantage: number,
    speed: number,
    animate: boolean,
    ropeY: number,
    finale: { role: FinaleRole; t: number } | null,
    onLand: (fig: Figure) => void,
  ): void {
    this.impulse *= Math.exp(-dt * 5);
    this.step += dt * Math.min(speed, 2) * 10;
    const stride = Math.min(1, speed * 1.6);
    const p = this.pose;
    this.figures.forEach((fig, i) => {
      const sway = animate ? 0.035 * Math.sin(t * 2.2 + fig.phase) : 0;
      const lean = Math.max(0.08, Math.min(0.95, 0.48 + 0.24 * advantage + this.impulse + sway));
      p.lean = lean;
      p.step = this.step + fig.phase;
      p.stride = animate ? stride : 0;
      p.armsUp = 0;
      p.armsForward = 0;
      p.jump = 0;
      p.fall = 0;
      p.ropeY = ropeY;
      p.wave = 0;
      // determined while it is going well; worried when the team is being pulled forward
      p.mood = advantage < -0.3 ? 'worried' : 'strain';
      if (finale) this.finalePose(p, fig, i, lean, finale.role, finale.t, onLand);
      fig.update(p, dt);
    });
  }

  private finalePose(p: Pose, fig: Figure, i: number, lean: number, role: FinaleRole, ft: number, onLand: (fig: Figure) => void): void {
    if (role === 'winner') {
      // one last big pull, then let go, arms up and jump
      const release = ease((ft - RELEASE_AT) / 0.25);
      p.lean = mix(Math.min(0.95, lean + 0.25 * ease(ft / 0.3)), 0.03, release);
      p.armsUp = release;
      p.stride *= 1 - release;
      p.mood = release > 0.3 ? 'happy' : 'strain';
      const fade = ft < 2.8 ? 1 : clamp01(1 - (ft - 2.8) / 0.8);
      p.jump = release * Math.max(0, Math.sin((ft - RELEASE_AT) * 8.5 + fig.phase * 1.3)) * 0.3 * fade;
      p.wave = ft * 10 + fig.phase;
    } else if (role === 'loser') {
      // pulled forward, then one after another topples into the dust
      const start = FALL_AT + i * 0.13;
      const k = clamp01((ft - start) / 0.42);
      p.lean = mix(lean, -0.32, ease(ft / 0.45));
      p.fall = k * k;
      p.armsForward = ease((ft - start) / 0.3);
      p.mood = k >= 1 ? 'dazed' : 'worried';
      if (k >= 1 && !this.landed.has(fig)) {
        this.landed.add(fig);
        onLand(fig);
      }
    } else {
      // tie or aborted: both straighten up
      p.lean = mix(lean, 0.12, ease(ft / 0.5));
      p.stride = 0;
      p.mood = 'calm';
    }
  }
}

/** Small dust clouds at the feet when a team jerks. One InstancedMesh for all grains. */
class Dust {
  readonly mesh: InstancedMesh;
  private readonly parts: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; size: number }[] = [];
  private readonly m = new Matrix4();
  private next = 0;
  private readonly count: number;

  constructor(geo: IcosahedronGeometry, mat: MeshLambertMaterial, count = 72) {
    this.count = count;
    this.mesh = new InstancedMesh(geo, mat, count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      this.parts.push({ x: 0, y: -1, z: 0, vx: 0, vy: 0, vz: 0, life: 0, size: 0 });
      this.m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, this.m);
    }
  }

  /** Dust at point x (world), away from the rope centre: dir = −1 left, +1 right */
  puff(x: number, dir: number, amount: number): void {
    for (let k = 0; k < amount; k++) {
      const p = this.parts[this.next] as Dust['parts'][number];
      this.next = (this.next + 1) % this.count;
      p.x = x + (Math.random() - 0.5) * 0.2;
      p.y = 0.05;
      p.z = FIGURE_Z + (Math.random() - 0.5) * 0.35;
      p.vx = dir * (0.4 + Math.random() * 0.8);
      p.vy = 0.5 + Math.random() * 0.7;
      p.vz = (Math.random() - 0.3) * 0.6;
      p.life = 1;
      p.size = 0.07 + Math.random() * 0.08;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.count; i++) {
      const p = this.parts[i] as Dust['parts'][number];
      if (p.life <= 0) continue;
      p.life -= dt * 1.6;
      p.vy -= dt * 1.8;
      p.vx *= Math.exp(-dt * 2.5);
      p.x += p.vx * dt;
      p.y = Math.max(0.02, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const sc = p.life > 0 ? p.size * (1.4 - 0.4 * p.life) * Math.min(1, p.life * 3) : 0;
      this.m.makeScale(sc, sc, sc).setPosition(p.x, p.y, p.z);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Confetti for a player win: flat scraps that flutter, fall and briefly lie on the ground. */
class Confetti {
  readonly mesh: InstancedMesh;
  private readonly parts: {
    x: number; y: number; z: number; vx: number; vy: number; vz: number;
    rx: number; ry: number; rz: number; sx: number; sy: number; sz: number; life: number;
  }[] = [];
  private readonly dummy = new Object3D();
  private readonly count: number;

  constructor(geo: PlaneGeometry, mat: MeshBasicMaterial, count = 150) {
    this.count = count;
    this.mesh = new InstancedMesh(geo, mat, count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const white = new Color(1, 1, 1);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < count; i++) {
      this.parts.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, sx: 0, sy: 0, sz: 0, life: 0 });
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, white);
    }
  }

  /** Throws all scraps into the air above point x (world). */
  burst(x: number, colors: readonly Color[]): void {
    const r = Math.random;
    for (let i = 0; i < this.count; i++) {
      const p = this.parts[i] as Confetti['parts'][number];
      p.x = x + (r() - 0.5) * 3.4;
      p.y = 2.2 + r() * 1.4;
      p.z = -0.5 + (r() - 0.5) * 1.8;
      p.vx = (r() - 0.5) * 1.8;
      p.vy = 0.6 + r() * 2.4;
      p.vz = (r() - 0.5) * 0.9;
      p.rx = r() * 6;
      p.ry = r() * 6;
      p.rz = r() * 6;
      p.sx = (r() - 0.5) * 12;
      p.sy = (r() - 0.5) * 12;
      p.sz = (r() - 0.5) * 12;
      p.life = 2.6 + r() * 1.3;
      this.mesh.setColorAt(i, colors[i % colors.length] as Color);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    const d = this.dummy;
    for (let i = 0; i < this.count; i++) {
      const p = this.parts[i] as Confetti['parts'][number];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.y > 0.02) {
        p.vy = Math.max(-1.4, p.vy - 2.6 * dt); // flutters: low terminal velocity
        p.vx *= Math.exp(-dt * 1.2);
        p.x += (p.vx + Math.sin(p.life * 5 + i) * 0.35) * dt;
        p.y = Math.max(0.02, p.y + p.vy * dt);
        p.z += p.vz * dt;
        p.rx += p.sx * dt;
        p.ry += p.sy * dt;
        p.rz += p.sz * dt;
      } else {
        p.rx = -Math.PI / 2; // lies flat on the ground
      }
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(p.rx, p.ry, p.rz);
      d.scale.setScalar(p.life > 0 ? Math.min(1, p.life * 2) : 0);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function ropeTexture(p: ScenePalette, canvas: HTMLCanvasElement): void {
  canvas.width = 64;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = p.rope;
  ctx.fillRect(0, 0, 64, 32);
  ctx.strokeStyle = p.ropeDark;
  ctx.lineWidth = 7;
  for (let x = -64; x < 128; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 32, 32);
    ctx.stroke();
  }
}

export class TugScene {
  /** Called when the browser revokes the WebGL context. The view then falls back to 2D. */
  onLost: (() => void) | null = null;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(30, 2, 0.1, 80);
  /** Moves with the rope: rope, flag, both teams */
  private readonly world = new Group();
  /** Rope with flag: falls to the ground in the finale when the winners let go */
  private readonly ropeGroup = new Group();
  private readonly flag = new Group();
  private readonly mine: Team;
  private readonly theirs: Team;
  private readonly disposables: { dispose(): void }[] = [];
  private readonly mats: {
    mine: TeamLook;
    theirs: TeamLook;
    ground: MeshLambertMaterial;
    center: MeshBasicMaterial;
    lineMine: MeshBasicMaterial;
    lineTheirs: MeshBasicMaterial;
    rope: MeshLambertMaterial;
    flag: MeshLambertMaterial;
    pole: MeshLambertMaterial;
    zoneMine: MeshBasicMaterial;
    zoneTheirs: MeshBasicMaterial;
    dust: MeshLambertMaterial;
    confetti: MeshBasicMaterial;
  };
  private readonly dust: Dust;
  private readonly confetti: Confetti;
  private confettiColors: Color[] = [];
  private finale: { outcome: Outcome; t: number; rope: number; ropeV: number; burst: boolean } | null = null;
  private lastRopeX = 0;
  private readonly ropeCanvas = document.createElement('canvas');
  private readonly ropeTex: CanvasTexture;
  private readonly fog: Fog;
  private t = 0;
  private camDist = 8;
  private follow = 0.65;
  private lastShift = 0;
  private jerk = 0;
  private destroyed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    palette: ScenePalette,
    private readonly animate = true,
  ) {
    // Phones (ADR 0029): fewer pixels and no antialiasing. At high pixel density the difference is barely visible,
    // but the GPU has only about half the work. Otherwise Tug of War stuttered on the iPhone.
    const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    this.renderer = new WebGLRenderer({ canvas, antialias: !touch, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2));
    this.renderer.setClearColor(0x000000, 0);
    canvas.addEventListener('webglcontextlost', this.lost);

    const keep = <T extends { dispose(): void }>(x: T): T => {
      this.disposables.push(x);
      return x;
    };
    const lambert = (opts: ConstructorParameters<typeof MeshLambertMaterial>[0] = {}) => keep(new MeshLambertMaterial({ flatShading: true, ...opts }));
    // Cartoon shading for the figures: three hard brightness steps
    const steps = keep(new DataTexture(new Uint8Array([105, 185, 255]), 3, 1, RedFormat));
    steps.minFilter = NearestFilter;
    steps.magFilter = NearestFilter;
    steps.needsUpdate = true;
    const toon = (opts: ConstructorParameters<typeof MeshToonMaterial>[0] = {}) => keep(new MeshToonMaterial({ gradientMap: steps, ...opts }));
    const ghostly = { transparent: true, opacity: 0.5 };
    const look = (opts = {}): TeamLook => ({ shirt: toon(opts), shorts: toon(opts), skin: toon(opts), shoe: toon(opts) });
    this.mats = {
      mine: look(),
      theirs: look(ghostly),
      ground: keep(new MeshLambertMaterial()),
      center: keep(new MeshBasicMaterial({ transparent: true, opacity: 0.55 })),
      lineMine: keep(new MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false })),
      lineTheirs: keep(new MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false })),
      zoneMine: keep(new MeshBasicMaterial({ transparent: true, opacity: 0.07, depthWrite: false })),
      zoneTheirs: keep(new MeshBasicMaterial({ transparent: true, opacity: 0.07, depthWrite: false })),
      dust: lambert({ transparent: true, opacity: 0.55, depthWrite: false }),
      confetti: keep(new MeshBasicMaterial({ side: DoubleSide })),
      rope: lambert(),
      flag: keep(new MeshLambertMaterial({ side: DoubleSide })),
      pole: lambert(),
    };
    this.ropeTex = keep(new CanvasTexture(this.ropeCanvas));
    this.ropeTex.colorSpace = SRGBColorSpace;
    this.ropeTex.wrapS = RepeatWrapping;
    this.ropeTex.repeat.set(90, 1);
    this.mats.rope.map = this.ropeTex;
    this.fog = new Fog(0xffffff, 12, 26);
    this.scene.fog = this.fog;

    const shared: Shared = {
      torso: keep(new CapsuleGeometry(0.21, 0.3, 6, 14)),
      shorts: keep(new CapsuleGeometry(0.205, 0.08, 6, 14)),
      thigh: keep(new CapsuleGeometry(0.085, THIGH, 4, 8)),
      shin: keep(new CapsuleGeometry(0.068, SHIN, 4, 8)),
      upperArm: keep(new CapsuleGeometry(0.068, UPPER_ARM, 4, 8)),
      forearm: keep(new CapsuleGeometry(0.056, FOREARM, 4, 8)),
      shoe: keep(new SphereGeometry(0.09, 12, 8)),
      head: keep(new SphereGeometry(0.21, 24, 16)),
      band: keep(new TorusGeometry(0.17, 0.03, 8, 28)),
      eyeWhite: keep(new SphereGeometry(0.052, 12, 10)),
      pupil: keep(new SphereGeometry(0.027, 10, 8)),
      brow: keep(new BoxGeometry(0.03, 0.022, 0.075)),
      mouth: keep(new BoxGeometry(0.03, 1, 1)),
      hand: keep(new SphereGeometry(0.072, 10, 8)),
      shadow: keep(new CircleGeometry(0.42, 20)),
      eyeWhiteMat: keep(new MeshBasicMaterial({ color: 0xffffff })),
      darkMat: keep(new MeshBasicMaterial({ color: 0x14212a })),
      shadowMat: keep(new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false })),
    };

    // Light: sky and ground plus a sun at an angle from the front
    this.scene.add(new HemisphereLight(0xffffff, 0x8a8f86, 1.9));
    const sun = new DirectionalLight(0xffffff, 1.7);
    sun.position.set(-3, 7, 6);
    this.scene.add(sun);

    // Ground with a centre line (dashed) and the two winning lines. They do not move.
    // large enough that the edge disappears in the fog and blends seamlessly into the page background
    const ground = new Mesh(keep(new PlaneGeometry(240, 240)), this.mats.ground);
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    const dash = keep(new BoxGeometry(0.05, 0.01, 0.32));
    for (let z = -1.6; z <= 0.6; z += 0.45) {
      const d = new Mesh(dash, this.mats.center);
      d.position.set(0, 0.006, z);
      this.scene.add(d);
    }
    // Winning lines as if painted on, behind them half of each team's area slightly tinted
    // deep enough that the rear ends disappear in the fog
    const winLine = keep(new PlaneGeometry(0.12, 16));
    const zone = keep(new PlaneGeometry(9, 16));
    for (const [side, line, area] of [
      [-1, this.mats.lineMine, this.mats.zoneMine],
      [1, this.mats.lineTheirs, this.mats.zoneTheirs],
    ] as const) {
      const l = new Mesh(winLine, line);
      l.rotation.x = -Math.PI / 2;
      l.position.set(side * REACH, 0.008, -5.5);
      this.scene.add(l);
      const z = new Mesh(zone, area);
      z.rotation.x = -Math.PI / 2;
      z.position.set(side * (REACH + 4.5), 0.004, -5.5);
      this.scene.add(z);
    }

    // Rope: taut between the teams, behind the last figures it hangs down to the ground
    const end = SLOTS[SLOTS.length - 1] ?? 3.25;
    const curve = new CatmullRomCurve3(
      [
        [-end - 1.5, 0.04, 0.35],
        [-end - 0.9, 0.3, 0.12],
        [-end - 0.35, ROPE_Y - 0.06, 0],
        [-end + 0.2, ROPE_Y, 0],
        [0, ROPE_Y + 0.01, 0],
        [end - 0.2, ROPE_Y, 0],
        [end + 0.35, ROPE_Y - 0.06, 0],
        [end + 0.9, 0.3, 0.12],
        [end + 1.5, 0.04, 0.35],
      ].map(([x, y, z]) => new Vector3(x, y, z)),
    );
    this.ropeGroup.add(new Mesh(keep(new TubeGeometry(curve, 180, 0.05, 8, false)), this.mats.rope));
    this.world.add(this.ropeGroup);

    // Flag in the middle of the rope, as in the 2D rope
    const pole = new Mesh(keep(new CylinderGeometry(0.018, 0.018, 0.62, 6)), this.mats.pole);
    pole.position.y = ROPE_Y + 0.31;
    this.ropeGroup.add(pole);
    const cloth = new Mesh(keep(new PlaneGeometry(0.36, 0.22, 6, 1)), this.mats.flag);
    cloth.position.set(0.18, 0, 0);
    this.flag.add(cloth);
    this.flag.position.set(0, ROPE_Y + 0.5, 0);
    this.ropeGroup.add(this.flag);

    this.mine = new Team(this.world, 1, this.mats.mine, shared);
    this.theirs = new Team(this.world, -1, this.mats.theirs, shared);
    this.scene.add(this.world);
    this.dust = new Dust(keep(new IcosahedronGeometry(1, 1)), this.mats.dust);
    this.scene.add(this.dust.mesh);
    this.confetti = new Confetti(keep(new PlaneGeometry(0.07, 0.11)), this.mats.confetti);
    this.scene.add(this.confetti.mesh);

    this.setPalette(palette);
    this.resize();
  }

  private readonly lost = (e: Event): void => {
    e.preventDefault();
    if (!this.destroyed) this.onLost?.();
  };

  setPalette(p: ScenePalette): void {
    const team = (look: TeamLook, color: string) => {
      look.shirt.color.set(color);
      look.shorts.color.set(color).multiplyScalar(0.45);
      look.skin.color.set('#f4e9da');
      look.shoe.color.set('#2a3439');
    };
    team(this.mats.mine, p.accent);
    team(this.mats.theirs, p.ghost);
    const ground = new Color(p.surface).lerp(new Color(p.line), 0.55);
    this.mats.ground.color.copy(ground);
    this.mats.center.color.set(p.mute);
    this.mats.lineMine.color.set(p.accent);
    this.mats.lineTheirs.color.set(p.ghost);
    this.mats.zoneMine.color.set(p.accent);
    this.mats.zoneTheirs.color.set(p.ghost);
    this.mats.dust.color.copy(ground).lerp(new Color('#d9cbb4'), 0.6);
    this.mats.flag.color.set(p.accent);
    this.mats.pole.color.set(p.ropeDark);
    this.fog.color.set(p.bg);
    this.confettiColors = [p.accent, '#ffffff', '#f6c344', p.rope, '#ff7a9c'].map((c) => new Color(c));
    ropeTexture(p, this.ropeCanvas);
    this.ropeTex.needsUpdate = true;
  }

  /**
   * Too few frames per second (ADR 0029): keep drawing at a pixel density of 1.
   * Returns false if it is already at the lowest level.
   */
  lowerResolution(): boolean {
    if (this.renderer.getPixelRatio() <= 1) return false;
    this.renderer.setPixelRatio(1);
    this.resize();
    return true;
  }

  /** Fits drawing buffer and camera to the canvas size. The whole scene always fits the width. */
  resize(): void {
    const w = this.canvas.clientWidth || 320;
    const h = this.canvas.clientHeight || 200;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    const halfFov = Math.atan(Math.tan(((this.camera.fov / 2) * Math.PI) / 180) * aspect);
    // Narrow screens (phone in portrait): closer in, but the camera follows the rope more
    const narrow = aspect < 2;
    this.follow = narrow ? 0.95 : 0.65;
    const dist = Math.max(6, (narrow ? HALF_WIDTH * 0.93 : HALF_WIDTH) / Math.tan(halfFov));
    this.camDist = dist;
    this.placeCamera();
    this.camera.updateProjectionMatrix();
    this.fog.near = dist + 3;
    this.fog.far = dist + 16;
  }

  /** The camera follows the rope a bit: the scene stays in view, and the movement against the ground lines stays visible. */
  private placeCamera(): void {
    let x = this.lastShift * this.follow;
    let dist = this.camDist;
    const fin = this.finale;
    if (fin && (fin.outcome === 'win' || fin.outcome === 'lose')) {
      // in the finale, move a bit towards the winning team
      const k = ease(fin.t / 1.4);
      const winner = this.lastShift + (fin.outcome === 'win' ? -1 : 1) * 2.2;
      x = mix(x, winner, 0.45 * k);
      dist *= 1 - 0.1 * k;
    }
    // Look a little above rope height: room for heads, cheering arms and confetti
    this.camera.position.set(x, 1.5 + dist * 0.17, dist);
    this.camera.lookAt(x, 1.0, 0);
  }

  /** Starts the finale. The scene then keeps running by itself; `ropeX` from `frame` no longer counts. */
  finish(outcome: Outcome): void {
    if (this.finale) return;
    this.finale = { outcome, t: 0, rope: this.lastRopeX, ropeV: 0, burst: false };
    if (outcome === 'win') this.yank('mine', 4);
    else if (outcome === 'lose') this.yank('theirs', 4);
  }

  /** Confirmed pulls of one side make its team jerk briefly, with dust at the feet. */
  yank(side: 'mine' | 'theirs', count: number): void {
    if (!this.animate || count <= 0) return;
    const team = side === 'mine' ? this.mine : this.theirs;
    team.yank(count);
    this.jerk += (side === 'mine' ? -0.045 : 0.045) * Math.min(count, 4);
    const dir = side === 'mine' ? -1 : 1;
    const amount = Math.min(4, 1 + count);
    for (const fig of team.figures) this.dust.puff(this.world.position.x + fig.backFootX(), dir, amount);
  }

  /**
   * Draws a frame.
   * @param ropeX smoothed rope deflection, −1 … 1, positive = towards one's own side (left)
   */
  frame(dt: number, ropeX: number): void {
    if (this.destroyed) return;
    this.t += dt;
    this.jerk *= Math.exp(-dt * 9);
    let x = ropeX;
    let drop = 0;
    const fin = this.finale;
    if (fin) {
      fin.t += dt;
      if (fin.outcome === 'win' || fin.outcome === 'lose') {
        // The winners pull the rope over their line, then it falls to the ground.
        const target = fin.outcome === 'win' ? 1 : -1;
        const omega = 7;
        fin.ropeV += (omega * omega * (target - fin.rope) - 2 * omega * fin.ropeV) * dt;
        fin.rope += fin.ropeV * dt;
        const k = clamp01((fin.t - RELEASE_AT) / 0.35);
        drop = k * k * (ROPE_Y - 0.07);
      }
      x = fin.rope;
      if (fin.outcome === 'win' && !fin.burst && fin.t >= RELEASE_AT) {
        fin.burst = true;
        this.confetti.burst(this.world.position.x - 2.3, this.confettiColors);
      }
      if (fin.outcome === 'win') {
        // The ghosts of the old personal best fade
        const o = mix(0.5, 0.14, ease((fin.t - 1.1) / 1.0));
        for (const m of Object.values(this.mats.theirs)) m.opacity = o;
      }
    }
    this.lastRopeX = x;
    const shift = -x * REACH + this.jerk;
    const speed = dt > 0 ? Math.abs(shift - this.lastShift) / dt : 0;
    this.lastShift = shift;
    this.world.position.x = shift;
    this.ropeGroup.position.y = -drop;
    this.flag.rotation.y = this.animate ? Math.sin(this.t * 3.1) * 0.35 : 0;
    const ropeY = ROPE_Y - drop;
    const role = (team: 'mine' | 'theirs'): FinaleRole => {
      if (!fin || fin.outcome === 'draw' || fin.outcome === 'none') return 'neutral';
      return (fin.outcome === 'win') === (team === 'mine') ? 'winner' : 'loser';
    };
    const land = (team: Team) => (fig: Figure) =>
      this.dust.puff(this.world.position.x + fig.landingX(), team.facing, 6);
    this.mine.update(dt, this.t, x, speed, this.animate, ropeY, fin ? { role: role('mine'), t: fin.t } : null, land(this.mine));
    this.theirs.update(dt, this.t, -x, speed, this.animate, ropeY, fin ? { role: role('theirs'), t: fin.t } : null, land(this.theirs));
    this.dust.update(dt);
    this.confetti.update(dt);
    this.placeCamera();
    this.renderer.render(this.scene, this.camera);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    for (const d of this.disposables) d.dispose();
    this.renderer.dispose();
    // Release the context right away: every round builds a new scene, and browsers only allow a few at once.
    this.renderer.forceContextLoss();
  }
}
