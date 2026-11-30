import * as THREE from 'three';
import { UNITS } from '../data/units';
import { buildRig, solvePose, type LeaderAsset, type LeaderPack, type PoseSpec, type SolvedPose } from './leaders';
import { Kit, catapult, ironclad } from './models';
import type { Pack, PackModel } from './pack';

/**
 * Unidades animadas (visão 3D). Cada unidade vira UM `SkinnedMesh` com um esqueleto que
 * junta os ossos de todas as figuras (3 soldados, cavalo + cavaleiro…), mais um osso raiz
 * (índice 0) para as peças fixas (carroça, casco, catapulta). Armas, escudos e capacetes
 * ficam presos ao osso da mão/cabeça, então seguem os gestos. Uma chamada de desenho por
 * unidade. As poses são descritas por direção dos ossos (`solvePose`) e misturadas por
 * interpolação esférica a cada quadro: parado (respira), andando (passos, cavalo a galope),
 * golpe, disparo (arco/mosquete/funda), susto ao levar dano e queda ao morrer.
 */

type V3 = [number, number, number];
type Gear = { weapon?: string; ws?: number; helmet?: string; shield?: string; wrz?: number };
export type Style = 'club' | 'spear' | 'sword' | 'bow' | 'sling' | 'musket' | 'none';
type Role = 'foot' | 'rider' | 'horse';

export type UnitMode = 'idle' | 'walk' | 'attack' | 'shoot' | 'hit' | 'die';

// ------------------------------------------------------------------ poses

const mirror = (v: V3): V3 => [-v[0], v[1], v[2]];
const arms = (r: V3, rl: V3, l?: V3, ll?: V3): Record<string, V3> => ({
  UpperArm_R: r,
  LowerArm_R: rl,
  UpperArm_L: l ?? mirror(r),
  LowerArm_L: ll ?? mirror(rl),
});
const DOWN = arms([-0.25, -1, 0.12], [-0.12, -1, 0.3]);
const LEGS = { UpperLeg_L: [0.06, -1, 0] as V3, LowerLeg_L: [0.04, -1, 0] as V3, UpperLeg_R: [-0.06, -1, 0] as V3, LowerLeg_R: [-0.04, -1, 0] as V3 };

const HUMAN: Record<string, PoseSpec> = {
  base: { aim: { ...DOWN, ...LEGS } },
  walkA: {
    aim: {
      ...arms([-0.25, -1, 0.5], [-0.15, -0.7, 0.75], [0.25, -1, -0.4], [0.15, -1, -0.15]),
      UpperLeg_L: [0.06, -1, 0.5],
      LowerLeg_L: [0.04, -1, 0.15],
      UpperLeg_R: [-0.06, -1, -0.38],
      LowerLeg_R: [-0.04, -0.7, -0.75],
    },
  },
  walkB: {
    aim: {
      ...arms([-0.25, -1, -0.4], [-0.15, -1, -0.15], [0.25, -1, 0.5], [0.15, -0.7, 0.75]),
      UpperLeg_L: [0.06, -1, -0.38],
      LowerLeg_L: [0.04, -0.7, -0.75],
      UpperLeg_R: [-0.06, -1, 0.5],
      LowerLeg_R: [-0.04, -1, 0.15],
    },
  },
  // golpe de cima para baixo (clava, espada, machado)
  windup: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.35, 0.9, -0.35], LowerArm_R: [-0.1, 0.7, -0.7], UpperArm_L: [0.35, -0.4, 0.85], LowerArm_L: [0.1, -0.1, 1] }, rot: { Torso: [-8, 10, 0] } },
  strike: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.2, -0.25, 1], LowerArm_R: [-0.05, -0.75, 0.7], UpperArm_L: [0.35, -0.6, 0.6], LowerArm_L: [0.1, -0.4, 0.9], UpperLeg_L: [0.06, -1, 0.45] }, rot: { Torso: [14, -12, 0] } },
  // estocada (lança)
  pull: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.4, -0.2, -0.9], LowerArm_R: [0.1, -0.1, 1], UpperArm_L: [0.3, -0.5, 0.8], LowerArm_L: [0, -0.1, 1] }, rot: { Torso: [-5, 15, 0] } },
  thrust: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.15, -0.1, 1], LowerArm_R: [0, 0, 1], UpperArm_L: [0.3, -0.3, 0.9], LowerArm_L: [0, 0, 1], UpperLeg_L: [0.06, -1, 0.5] }, rot: { Torso: [12, -10, 0] } },
  // arco: braço esquerdo estendido, direito puxa a corda
  draw: { aim: { ...DOWN, ...LEGS, UpperArm_L: [0.2, 0.05, 1], LowerArm_L: [0.1, 0.08, 1], UpperArm_R: [-0.9, 0.08, 0.3], LowerArm_R: [0.95, 0.05, 0.3] }, rot: { Torso: [0, -25, 0], Head: [0, 25, 0] } },
  // mosquete: mira e recuo
  aim: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.5, -0.1, 0.85], LowerArm_R: [0.45, 0.12, 0.9], UpperArm_L: [0.25, -0.15, 1], LowerArm_L: [0, 0.08, 1] }, rot: { Head: [10, 0, 0] } },
  recoil: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.5, 0.05, 0.75], LowerArm_R: [0.45, 0.35, 0.8], UpperArm_L: [0.25, 0.05, 0.95], LowerArm_L: [0, 0.3, 1] }, rot: { Torso: [-10, 0, 0] } },
  // funda: braço girando por cima da cabeça
  spinA: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.35, 0.95, 0.1], LowerArm_R: [0.3, 0.6, 0.6] } },
  spinB: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.35, 0.95, -0.1], LowerArm_R: [-0.9, 0.4, -0.2] } },
  fling: { aim: { ...DOWN, ...LEGS, UpperArm_R: [-0.2, 0.3, 1], LowerArm_R: [-0.05, 0, 1] }, rot: { Torso: [10, -10, 0] } },
  // susto ao levar dano
  flinch: { aim: { ...arms([-0.45, -0.6, 0.5], [-0.2, 0.2, 0.9]), ...LEGS, UpperLeg_L: [0.06, -1, -0.2] }, rot: { Torso: [-16, 0, 0], Head: [-12, 0, 0] } },
  // montado
  seated: {
    aim: {
      ...arms([-0.25, -0.75, 0.6], [-0.05, -0.3, 1]),
      UpperLeg_L: [0.35, -0.25, 1],
      LowerLeg_L: [0.2, -1, 0.05],
      UpperLeg_R: [-0.35, -0.25, 1],
      LowerLeg_R: [-0.2, -1, 0.05],
    },
  },
  seatedStrike: {
    aim: {
      ...arms([-0.25, -0.75, 0.6], [-0.05, -0.3, 1]),
      UpperArm_R: [-0.3, 0.2, 1],
      LowerArm_R: [-0.05, -0.2, 1],
      UpperLeg_L: [0.35, -0.25, 1],
      LowerLeg_L: [0.2, -1, 0.05],
      UpperLeg_R: [-0.35, -0.25, 1],
      LowerLeg_R: [-0.2, -1, 0.05],
    },
    rot: { Torso: [15, 0, 0] },
  },
};

const HORSE: Record<string, PoseSpec> = {
  base: {},
  gallopA: {
    aim: {
      FrontUpLeg_L: [0, -0.8, 0.6],
      FrontLowLeg_L: [0, -0.6, 0.8],
      FrontUpLeg_R: [0, -0.9, 0.45],
      FrontLowLeg_R: [0, -0.8, 0.6],
      BackUpLeg_L: [0, -0.8, -0.6],
      BackLowLeg_L: [0, -0.6, -0.8],
      BackUpLeg_R: [0, -0.85, -0.5],
      BackLowLeg_R: [0, -0.7, -0.7],
    },
    rot: { Neck: [-8, 0, 0] },
  },
  gallopB: {
    aim: {
      FrontUpLeg_L: [0, -0.85, -0.5],
      FrontLowLeg_L: [0, -0.4, -0.9],
      FrontUpLeg_R: [0, -0.8, -0.6],
      FrontLowLeg_R: [0, -0.45, -0.9],
      BackUpLeg_L: [0, -0.8, 0.55],
      BackLowLeg_L: [0, -1, 0.1],
      BackUpLeg_R: [0, -0.85, 0.5],
      BackLowLeg_R: [0, -1, 0.05],
    },
    rot: { Neck: [10, 0, 0] },
  },
  rear: { aim: { FrontUpLeg_L: [0, -0.2, 1], FrontLowLeg_L: [0, -0.9, 0.4], FrontUpLeg_R: [0, -0.1, 1], FrontLowLeg_R: [0, -0.9, 0.3] }, rot: { Neck: [-20, 0, 0] } },
};

// ------------------------------------------------------------------ corpos

interface BodyInfo {
  asset: LeaderAsset;
  /** Matriz raiz (espaço do esqueleto → espaço do personagem). */
  root: THREE.Matrix4;
  height: number;
  minY: number;
  rest: { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[];
  poses: Map<string, SolvedPose>;
}

const bodyCache = new WeakMap<LeaderPack, Map<string, BodyInfo | null>>();

function bodyInfo(rigs: LeaderPack, name: string): BodyInfo | null {
  let m = bodyCache.get(rigs);
  if (!m) bodyCache.set(rigs, (m = new Map()));
  if (m.has(name)) return m.get(name)!;
  const asset = rigs.get(name);
  if (!asset) {
    m.set(name, null);
    return null;
  }
  const d = asset.data;
  const root = new THREE.Matrix4().fromArray(d.root);
  if (d.upZ) root.premultiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  const box = new THREE.Box3(new THREE.Vector3(...d.min), new THREE.Vector3(...d.max)).applyMatrix4(root);
  const rest = d.rest.map((a) => {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    new THREE.Matrix4().fromArray(a).decompose(p, q, s);
    return { p, q, s };
  });
  // esqueleto de referência só para resolver as poses (no espaço do personagem)
  const rig = buildRig(asset, { team: '#ffffff', second: '#ffffff' });
  const poses = new Map<string, SolvedPose>();
  for (const [k, spec] of Object.entries(name === 'horse' ? HORSE : HUMAN)) poses.set(k, solvePose(rig, spec));
  rig.mesh.geometry.dispose();
  const info: BodyInfo = { asset, root, height: box.max.y - box.min.y, minY: box.min.y, rest, poses };
  m.set(name, info);
  return info;
}

/** Matrizes de mundo (espaço do esqueleto) de cada articulação numa pose. */
function poseWorld(b: BodyInfo, pose: SolvedPose | null): THREE.Matrix4[] {
  const d = b.asset.data;
  const out: THREE.Matrix4[] = [];
  d.joints.forEach((name, i) => {
    const r = b.rest[i];
    const q = pose?.get(name) ?? r.q;
    const local = new THREE.Matrix4().compose(r.p, q, r.s);
    const p = d.parents[i];
    out.push(p >= 0 ? out[p].clone().multiply(local) : local);
  });
  return out;
}

// ------------------------------------------------------------------ montagem

interface BoneSpec {
  parent: number;
  local: THREE.Matrix4;
  inverse: THREE.Matrix4;
}

export interface FigureSpec {
  body: string;
  role: Role;
  style: Style;
  /** Índices globais por nome de articulação. */
  bones: Record<string, number>;
  /** Osso-raiz da figura (pai do esqueleto do corpo). */
  root: number;
  /** Escala da figura (para o pulo ao andar). */
  scale: number;
  /** Figura de cavalo que ela monta. */
  mount?: number;
  phase: number;
}

export interface UnitTemplate {
  position: Float32Array;
  color: Float32Array;
  /** 0 = cor própria; 1 = cor da civilização; 2 = tingido pela cor da civilização. */
  flag: Uint8Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  index: Uint32Array;
  bones: BoneSpec[];
  figures: FigureSpec[];
  /** Navio (balança no mar). */
  ship: boolean;
  /** Veículo (sem gestos: só treme ao andar/disparar). */
  vehicle: boolean;
}

const srgb = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

class Builder {
  pos: number[] = [];
  col: number[] = [];
  flag: number[] = [];
  si: number[] = [];
  sw: number[] = [];
  idx: number[] = [];
  bones: BoneSpec[] = [{ parent: -1, local: new THREE.Matrix4(), inverse: new THREE.Matrix4() }];
  figures: FigureSpec[] = [];
  restWorld: THREE.Matrix4[] = [new THREE.Matrix4()];
  /** Matriz de ligação (pose em que a malha foi modelada) de cada osso, no espaço da unidade. */
  bindWorld: THREE.Matrix4[] = [new THREE.Matrix4()];

  constructor(
    private rigs: LeaderPack,
    private pack: Pack,
  ) {}

  private addBone(parent: number, local: THREE.Matrix4, bind?: THREE.Matrix4): number {
    const world = this.restWorld[parent].clone().multiply(local);
    const b = bind ?? world;
    this.bones.push({ parent, local, inverse: b.clone().invert() });
    this.restWorld.push(world);
    this.bindWorld.push(b.clone());
    return this.bones.length - 1;
  }

  /** Geometria fixa (não indexada, com `color`) presa a um osso; `m` leva ao espaço da unidade na pose de repouso. */
  addGeo(g: THREE.BufferGeometry | null, team: boolean, bone: number, m: THREE.Matrix4): void {
    if (!g) return;
    const p = g.attributes.position;
    const c = g.attributes.color;
    const v = new THREE.Vector3();
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      this.col.push(c ? c.getX(i) : 1, c ? c.getY(i) : 1, c ? c.getZ(i) : 1);
      this.flag.push(team ? 1 : 0);
      this.si.push(bone, 0, 0, 0);
      this.sw.push(1, 0, 0, 0);
      this.idx.push(base + i);
    }
  }

  /** Peças do `Kit` (procedurais ou do pacote) presas ao osso raiz. */
  addKit(k: Kit, m = new THREE.Matrix4()): void {
    const b = k.build();
    this.addGeo(b.neutral, false, 0, m);
    this.addGeo(b.team, true, 0, m);
  }

  /** Figura com esqueleto: pés em (x, y, z), virada `ry`, altura `height`. */
  figure(body: string, x: number, z: number, opts: { ry?: number; height?: number; y?: number; gear?: Gear; role?: Role; style?: Style; parent?: number; idle?: string } = {}): number {
    const b = bodyInfo(this.rigs, body);
    if (!b) return -1;
    const d = b.asset.data;
    const height = opts.height ?? 9;
    const S = height / b.height;
    const T = new THREE.Matrix4().compose(
      new THREE.Vector3(x, (opts.y ?? 0) - b.minY * S, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), opts.ry ?? 0),
      new THREE.Vector3(S, S, S),
    );
    const F = T.clone().multiply(b.root);
    const parent = opts.parent ?? 0;
    const rootIdx = this.addBone(parent, this.restWorld[parent].clone().invert().multiply(F));
    const map: Record<string, number> = {};
    const first = this.bones.length;
    d.joints.forEach((name, i) => {
      const p = d.parents[i];
      const r = b.rest[i];
      const bind = F.clone().multiply(new THREE.Matrix4().fromArray(d.inverseBind[i]).invert());
      map[name] = this.addBone(p >= 0 ? first + p : rootIdx, new THREE.Matrix4().compose(r.p, r.q, r.s), bind);
    });
    // malha do corpo (espaço do esqueleto → unidade)
    const a = b.asset;
    const base = this.pos.length / 3;
    const v = new THREE.Vector3();
    for (let i = 0; i < d.count; i++) {
      v.fromArray(a.position, i * 3).applyMatrix4(F);
      this.pos.push(v.x, v.y, v.z);
      for (let k = 0; k < 3; k++) this.col.push(srgb(a.color[i * 3 + k]));
      const f = a.flag[i];
      this.flag.push(f === 1 || f === 3 ? 1 : f === 2 ? 2 : 0);
      for (let k = 0; k < 4; k++) {
        this.si.push(first + a.skinIndex[i * 4 + k]);
        this.sw.push(a.skinWeight[i * 4 + k]);
      }
    }
    for (let i = 0; i < a.index.length; i++) this.idx.push(base + a.index[i]);
    const fig: FigureSpec = { body, role: opts.role ?? 'foot', style: opts.style ?? 'none', bones: map, root: rootIdx, scale: S, phase: (this.figures.length * 0.37) % 1 };
    this.figures.push(fig);
    // equipamento: posicionado na pose de descanso e preso ao osso
    const idle = b.poses.get(opts.idle ?? (fig.role === 'rider' ? 'seated' : 'base')) ?? null;
    if (opts.gear && idle) this.gear(b, F, map, idle, opts.gear, body);
    return this.figures.length - 1;
  }

  /** Move a figura (já criada) para que o quadril fique sobre a sela do cavalo e a prende às costas dele. */
  mount(rider: number, horse: number, lift = 0.6): void {
    const r = this.figures[rider];
    const h = this.figures[horse];
    const hb = bodyInfo(this.rigs, 'horse');
    const rb = bodyInfo(this.rigs, r.body);
    if (!hb || !rb) return;
    const back = h.bones.Back ?? h.bones.Body;
    const saddle = new THREE.Vector3().setFromMatrixPosition(this.restWorld[back]);
    // altura do lombo na pose de descanso do cavalo
    saddle.y += lift;
    const seated = poseWorld(rb, rb.poses.get('seated') ?? null);
    const hipsI = rb.asset.data.joints.indexOf('Hips');
    const F = this.restWorld[r.root];
    const hips = new THREE.Vector3().setFromMatrixPosition(F.clone().multiply(seated[hipsI]));
    const delta = saddle.sub(hips);
    // desloca a figura e todos os vértices dela
    const shift = new THREE.Matrix4().makeTranslation(delta.x, delta.y, delta.z);
    const fig = new Set<number>([r.root, ...Object.values(r.bones)]);
    for (let v = 0; v < this.pos.length / 3; v++) {
      if (!fig.has(this.si[v * 4])) continue;
      this.pos[v * 3] += delta.x;
      this.pos[v * 3 + 1] += delta.y;
      this.pos[v * 3 + 2] += delta.z;
    }
    for (const i of fig) {
      this.restWorld[i] = shift.clone().multiply(this.restWorld[i]);
      this.bindWorld[i] = shift.clone().multiply(this.bindWorld[i]);
      this.bones[i].inverse = this.bindWorld[i].clone().invert();
    }
    // a figura passa a ser filha do lombo (acompanha o galope)
    this.bones[r.root].parent = back;
    this.bones[r.root].local = this.restWorld[back].clone().invert().multiply(this.restWorld[r.root]);
    r.mount = horse;
  }

  private gear(b: BodyInfo, F: THREE.Matrix4, map: Record<string, number>, idle: SolvedPose, g: Gear, body: string): void {
    const idleW = poseWorld(b, idle);
    const joints = b.asset.data.joints;
    const j = (names: string[]) => names.map((n) => joints.indexOf(n)).find((i) => i >= 0) ?? -1;
    const knight = bodyInfo(this.rigs, 'knight');
    // armas foram ajustadas ao cavaleiro: compensa outros corpos
    const rel = body === 'knight' || !knight ? 1 : knight.height / b.height;
    const attach = (ji: number, place: (at: THREE.Vector3) => THREE.Matrix4, part: PackModel | undefined) => {
      if (ji < 0 || !part) return;
      const Wi = F.clone().multiply(idleW[ji]);
      const Wr = this.bindWorld[map[joints[ji]]].clone();
      const at = new THREE.Vector3().setFromMatrixPosition(b.root.clone().multiply(idleW[ji]));
      // posição na pose de descanso (espaço do personagem) → unidade → repouso do osso
      const local = place(at);
      const toUnit = F.clone().multiply(b.root.clone().invert()).multiply(local);
      const m = Wr.multiply(Wi.invert()).multiply(toUnit);
      this.addGeo(part.neutral, false, map[joints[ji]], m);
      this.addGeo(part.team, true, map[joints[ji]], m);
    };
    if (g.weapon) {
      const part = this.pack.get(g.weapon);
      if (part) {
        const s = (g.ws ?? 0.45) / rel;
        const cx = (part.min[0] + part.max[0]) / 2;
        const cz = (part.min[2] + part.max[2]) / 2;
        const gy = part.min[1] + 0.25 * (part.max[1] - part.min[1]);
        attach(
          j(['Palm_R', 'Fist_R', 'Hand_R']),
          (at) =>
            new THREE.Matrix4()
              .makeTranslation(at.x - cx * s, at.y - gy * s, at.z - cz * s)
              .multiply(new THREE.Matrix4().makeRotationZ(g.wrz ?? 0))
              .multiply(new THREE.Matrix4().makeScale(s, s, s)),
          part,
        );
      }
    }
    if (g.shield) {
      const sh = this.pack.get(g.shield);
      if (sh) {
        const cy = (sh.min[1] + sh.max[1]) / 2;
        attach(
          j(['Palm_L', 'Fist_L', 'Hand_L']),
          (at) =>
            new THREE.Matrix4()
              .makeTranslation(at.x + 0.25, at.y - cy * 0.75, at.z + 0.35)
              .multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2))
              .multiply(new THREE.Matrix4().makeScale(0.75, 0.75, 0.75)),
          sh,
        );
      }
    }
    if (g.helmet) {
      const hm = this.pack.get(g.helmet);
      if (hm)
        attach(
          j(['Head']),
          (at) =>
            new THREE.Matrix4()
              .makeTranslation(at.x - ((hm.min[0] + hm.max[0]) / 2) * 1.05, at.y - 0.15 - hm.min[1] * 1.05, at.z - ((hm.min[2] + hm.max[2]) / 2) * 1.05)
              .multiply(new THREE.Matrix4().makeScale(1.05, 1.05, 1.05)),
          hm,
        );
    }
  }

  build(ship: boolean, vehicle: boolean): UnitTemplate | null {
    if (!this.figures.length && !this.pos.length) return null;
    return {
      position: new Float32Array(this.pos),
      color: new Float32Array(this.col),
      flag: new Uint8Array(this.flag),
      skinIndex: new Uint16Array(this.si),
      skinWeight: new Float32Array(this.sw),
      index: new Uint32Array(this.idx),
      bones: this.bones,
      figures: this.figures,
      ship,
      vehicle,
    };
  }
}

const fitTo = (m: PackModel | undefined, size: number, axis: 0 | 1 | 2 = 2) => (m ? size / Math.max(1e-6, m.max[axis] - m.min[axis]) : 1);

/**
 * Monta a unidade animada (mesma composição de `packUnit`). Devolve null quando faltam
 * corpos — a visão usa então o modelo fixo.
 */
export function buildUnitTemplate(type: string, embarked: boolean, rigs: LeaderPack, pack: Pack): UnitTemplate | null {
  if (!rigs.get('knight')) return null;
  const B = new Builder(rigs, pack);
  const k = new Kit();
  const ship = (name: string, len: number) => {
    const m = pack.get(name);
    if (!m) return false;
    const s = fitTo(m, len);
    k.model(m, -((m.min[0] + m.max[0]) / 2) * s, -1.2, -((m.min[2] + m.max[2]) / 2) * s, 0, s);
    return true;
  };
  const squad = (g: Gear, style: Style) => {
    for (const [x, z] of [
      [-3.8, -1.8],
      [3.8, -1.8],
      [0, 2.8],
    ])
      B.figure('knight', x, z, { gear: g, style });
  };
  let isShip = false;
  let vehicle = false;
  if (embarked) {
    if (!ship('boatSail', 13)) return null;
    B.addKit(k);
    B.figure('knight', 0, -1, { style: 'none' });
    return B.build(true, false);
  }
  switch (type) {
    case 'warrior':
      squad({ weapon: 'club', ws: 1, shield: 'shieldRound' }, 'club');
      break;
    case 'barbarian-raider':
      squad({ weapon: 'axe', ws: 0.45 }, 'club');
      break;
    case 'slinger':
      squad({}, 'sling');
      break;
    case 'archer':
      squad({ weapon: 'bow', ws: 0.55, helmet: 'helmet1' }, 'bow');
      break;
    case 'spearman':
      squad({ weapon: 'spear', ws: 0.8, helmet: 'helmet1', shield: 'shieldRound' }, 'spear');
      break;
    case 'swordsman':
      squad({ weapon: 'sword', ws: 0.45, helmet: 'helmet2', shield: 'shieldHeater' }, 'sword');
      break;
    case 'musketeer':
    case 'line-infantry':
      squad({ weapon: 'rifle', ws: 1.25, wrz: Math.PI / 2, helmet: type === 'musketeer' ? 'helmet3' : undefined }, 'musket');
      if (type === 'line-infantry') B.figure('knight', -7, 2.6, { gear: { weapon: 'rifle', ws: 1.25, wrz: Math.PI / 2 }, style: 'musket' });
      break;
    case 'scout':
      B.figure('knight', 0, 0, { gear: { weapon: 'spear', ws: 0.8 }, style: 'spear' });
      break;
    case 'builder':
      if (B.figure('worker', -2, 1, { gear: { weapon: 'hammer', ws: 0.5 } }) < 0) return null;
      k.box(4, 1.2, 2.2, '#7a5532', 3, 0, -1);
      k.box(3.6, 1.2, 2.2, '#7a5532', 3, 1.2, -1, 0.4);
      k.box(1.2, 2.4, 1.2, '#8d8478', 4.5, 0, 2);
      break;
    case 'missionary':
      if (B.figure('monk', 0, 0, { height: 10, gear: { weapon: 'spear', ws: 0.55 } }) < 0) return null;
      break;
    case 'apostle':
      k.cyl(3.2, 3.2, 0.25, '#ffd23f', 0, 0.1, 0, 14);
      if (B.figure('wizard', 0, 0, { height: 11 }) < 0) return null;
      break;
    case 'inquisitor':
      if (B.figure('inquisitor', 0, 0, { height: 11, gear: { weapon: 'hammer', ws: 0.5 } }) < 0) return null;
      break;
    case 'catapult':
      catapult(k);
      vehicle = true;
      B.figure('worker', -6, 3.5, { ry: 0.4, height: 8 });
      B.figure('worker', 6, 4, { ry: -0.4, height: 8 });
      break;
    case 'ironclad':
      ironclad(k);
      isShip = true;
      break;
    case 'horseman': {
      if (!rigs.get('horse')) return null;
      for (const [hx, hz, wpn] of [
        [-4, 0.5, 'sword'],
        [4, -1.5, 'spear'],
      ] as const) {
        const h = B.figure('horse', hx, hz, { height: 10.45, role: 'horse' });
        const r = B.figure('knight', hx, hz - 0.6, {
          role: 'rider',
          style: wpn,
          gear: { weapon: wpn, ws: wpn === 'spear' ? 0.8 : 0.45, helmet: 'helmet2' },
        });
        if (h >= 0 && r >= 0) B.mount(r, h);
      }
      break;
    }
    case 'tank': {
      const m = pack.get('tank');
      if (!m) return null;
      const s = fitTo(m, 15, 0);
      k.model(m, 0, -m.min[1] * s, 0, Math.PI / 2, s);
      vehicle = true;
      break;
    }
    case 'settler':
    case 'trader': {
      const cart = pack.get('cart');
      if (!cart) return null;
      const s = fitTo(cart, 10);
      k.model(cart, 3 - ((cart.min[0] + cart.max[0]) / 2) * s, -cart.min[1] * s, -((cart.min[2] + cart.max[2]) / 2) * s, 0, s);
      if (B.figure(type === 'settler' ? 'farmer' : 'merchant', -3.5, 1) < 0) B.figure('knight', -3.5, 1);
      break;
    }
    case 'galley':
      if (!ship('vikingBoat', 15)) return null;
      isShip = true;
      break;
    case 'quadrireme':
      if (!ship('vikingBoat', 19)) return null;
      isShip = true;
      break;
    case 'caravel':
      if (!ship('sailShip', 18)) return null;
      isShip = true;
      break;
    default: {
      if (UNITS[type]?.greatPerson) {
        k.cyl(3.4, 3.4, 0.25, '#ffd23f', 0, 0.1, 0, 14);
        if (B.figure('king', 0, 0, { height: 11 }) >= 0) break;
      }
      return null;
    }
  }
  B.addKit(k);
  return B.build(isShip, vehicle);
}

// ------------------------------------------------------------------ instância e animação

export interface UnitInstance {
  object: THREE.Group;
  mesh: THREE.SkinnedMesh;
  bones: THREE.Bone[];
  template: UnitTemplate;
  rest: THREE.Quaternion[];
  restPos: THREE.Vector3[];
}

const geoCache = new WeakMap<UnitTemplate, Map<string, THREE.BufferGeometry>>();

/** Geometria com as cores da civilização assadas (compartilhada por todas as unidades daquele dono). */
function geometryFor(t: UnitTemplate, color: string): THREE.BufferGeometry {
  let m = geoCache.get(t);
  if (!m) geoCache.set(t, (m = new Map()));
  let g = m.get(color);
  if (g) return g;
  const c = new THREE.Color(color);
  const n = t.position.length / 3;
  const col = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const f = t.flag[v];
    for (let k = 0; k < 3; k++) {
      const base = t.color[v * 3 + k];
      const tc = k === 0 ? c.r : k === 1 ? c.g : c.b;
      col[v * 3 + k] = f === 1 ? base * tc : f === 2 ? Math.min(1, base + 0.55) * tc : base;
    }
  }
  g = new THREE.BufferGeometry();
  // geometria "facetada" (sem índice) para o visual low-poly
  const idx = t.index;
  const pos = new Float32Array(idx.length * 3);
  const cc = new Float32Array(idx.length * 3);
  const si = new Uint16Array(idx.length * 4);
  const sw = new Float32Array(idx.length * 4);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i];
    pos.set(t.position.subarray(v * 3, v * 3 + 3), i * 3);
    cc.set(col.subarray(v * 3, v * 3 + 3), i * 3);
    si.set(t.skinIndex.subarray(v * 4, v * 4 + 4), i * 4);
    sw.set(t.skinWeight.subarray(v * 4, v * 4 + 4), i * 4);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  m.set(color, g);
  return g;
}

export function instantiate(t: UnitTemplate, color: string, material: THREE.Material): UnitInstance {
  const geo = geometryFor(t, color);
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  const bones = t.bones.map(() => new THREE.Bone());
  const rest: THREE.Quaternion[] = [];
  const restPos: THREE.Vector3[] = [];
  t.bones.forEach((b, i) => {
    const s = new THREE.Vector3();
    b.local.decompose(bones[i].position, bones[i].quaternion, s);
    bones[i].scale.copy(s);
    rest.push(bones[i].quaternion.clone());
    restPos.push(bones[i].position.clone());
    if (b.parent >= 0) bones[b.parent].add(bones[i]);
  });
  mesh.add(bones[0]);
  mesh.bind(
    new THREE.Skeleton(
      bones,
      t.bones.map((b) => b.inverse),
    ),
    new THREE.Matrix4(),
  );
  const object = new THREE.Group();
  object.add(mesh);
  return { object, mesh, bones, template: t, rest, restPos };
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const qx = new THREE.Quaternion();
const eul = new THREE.Euler();
const DEG = Math.PI / 180;
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Interpola duas poses resolvidas nos ossos de uma figura, com rotações extras (graus). */
function pose(inst: UnitInstance, fig: FigureSpec, b: BodyInfo, a: string, c: string, t: number, add?: Record<string, V3>): void {
  const A = b.poses.get(a);
  const C = b.poses.get(c);
  for (const [name, i] of Object.entries(fig.bones)) {
    const rest = inst.rest[i];
    qa.copy(A?.get(name) ?? rest);
    if (t > 0) qa.slerp(qb.copy(C?.get(name) ?? rest), Math.min(1, t));
    const r = add?.[name];
    if (r) qa.multiply(qx.setFromEuler(eul.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'ZYX')));
    inst.bones[i].quaternion.copy(qa);
  }
}

/** Sequência de poses por fração `t` do gesto: [pose, instante]. */
function sequence(steps: [string, number][], t: number): [string, string, number] {
  for (let k = 0; k < steps.length - 1; k++) {
    const [a, ta] = steps[k];
    const [b, tb] = steps[k + 1];
    if (t <= tb) return [a, b, smooth((t - ta) / Math.max(1e-6, tb - ta))];
  }
  const last = steps[steps.length - 1][0];
  return [last, last, 0];
}

const GESTURES: Record<Style, [string, number][]> = {
  club: [['base', 0], ['windup', 0.35], ['strike', 0.6], ['base', 1]],
  sword: [['base', 0], ['windup', 0.35], ['strike', 0.6], ['base', 1]],
  spear: [['base', 0], ['pull', 0.35], ['thrust', 0.6], ['base', 1]],
  bow: [['base', 0], ['draw', 0.45], ['draw', 0.6], ['base', 1]],
  musket: [['base', 0], ['aim', 0.4], ['recoil', 0.55], ['base', 1]],
  sling: [['base', 0], ['spinA', 0.2], ['spinB', 0.35], ['spinA', 0.5], ['fling', 0.65], ['base', 1]],
  none: [['base', 0], ['base', 1]],
};

/**
 * Anima a unidade. `t` = fração do gesto (ataque/disparo/susto/queda); `now` em ms move os
 * ciclos (passos, galope, respiração). `rigs` dá as poses de cada corpo.
 */
export function animateUnit(inst: UnitInstance, rigs: LeaderPack, mode: UnitMode, t: number, now: number, seed: number): void {
  const tpl = inst.template;
  const sec = now / 1000;
  const root = inst.bones[0];
  // peças fixas: navios balançam; veículos tremem ao andar
  root.quaternion.copy(inst.rest[0]);
  root.position.copy(inst.restPos[0]);
  if (tpl.ship) root.quaternion.setFromEuler(eul.set(Math.sin(sec * 1.3 + seed) * 0.05, 0, Math.sin(sec * 0.9 + seed) * 0.07));
  if (tpl.vehicle && (mode === 'walk' || mode === 'shoot' || mode === 'attack')) root.position.y += Math.abs(Math.sin(sec * 22 + seed)) * 0.25;
  for (const fig of tpl.figures) {
    const b = bodyInfo(rigs, fig.body);
    if (!b) continue;
    const ph = sec + fig.phase + seed;
    const ri = fig.root;
    inst.bones[ri].quaternion.copy(inst.rest[ri]);
    inst.bones[ri].position.copy(inst.restPos[ri]);
    const lift = 1; // o osso-raiz da figura está no espaço da unidade
    if (fig.role === 'horse') {
      if (mode === 'walk') {
        const p = (Math.sin(ph * 11) + 1) / 2;
        pose(inst, fig, b, 'gallopA', 'gallopB', p, { Body: [Math.sin(ph * 11) * 4, 0, 0] });
        inst.bones[ri].position.y += Math.abs(Math.sin(ph * 11)) * 0.6 * lift;
      } else if (mode === 'attack') {
        const r = Math.sin(Math.min(1, t) * Math.PI);
        pose(inst, fig, b, 'base', 'rear', r);
      } else if (mode === 'die') {
        pose(inst, fig, b, 'base', 'base', 0);
        inst.bones[ri].quaternion.premultiply(qx.setFromEuler(eul.set(0, 0, smooth(t) * 1.45)));
        inst.bones[ri].position.y -= smooth(t) * 2 * lift;
      } else {
        pose(inst, fig, b, 'base', 'base', 0, { Neck: [Math.sin(ph * 0.9) * 6, 0, 0], Tail1: [0, Math.sin(ph * 2.3) * 12, 0] });
      }
      continue;
    }
    const breath: Record<string, V3> = {
      Torso: [Math.sin(ph * 2.1) * 2.2, Math.sin(ph * 0.5) * 3, 0],
      Head: [Math.sin(ph * 0.7) * 3, Math.sin(ph * 0.43 + 1) * 10, 0],
    };
    if (fig.role === 'rider') {
      if (mode === 'attack') {
        const s = Math.sin(Math.min(1, t) * Math.PI);
        pose(inst, fig, b, 'seated', 'seatedStrike', s, breath);
      } else pose(inst, fig, b, 'seated', 'seated', 0, breath);
      if (mode === 'die') inst.bones[ri].quaternion.premultiply(qx.setFromEuler(eul.set(-smooth(t) * 1.2, 0, 0)));
      continue;
    }
    switch (mode) {
      case 'walk': {
        const p = (Math.sin(ph * 9) + 1) / 2;
        pose(inst, fig, b, 'walkA', 'walkB', p, { Torso: [6, Math.sin(ph * 9) * 6, 0] });
        inst.bones[ri].position.y += Math.abs(Math.cos(ph * 9)) * 0.35 * lift;
        break;
      }
      case 'attack':
      case 'shoot': {
        const style = fig.style === 'none' ? 'club' : fig.style;
        // cada figura do esquadrão começa um pouco defasada
        const tt = Math.max(0, Math.min(1, t * 1.15 - fig.phase * 0.15));
        const [a, c, k] = sequence(GESTURES[style], tt);
        pose(inst, fig, b, a, c, k);
        break;
      }
      case 'hit': {
        const s = Math.sin(Math.min(1, t) * Math.PI);
        pose(inst, fig, b, 'base', 'flinch', s);
        break;
      }
      case 'die': {
        const s = smooth(Math.min(1, t * 1.4 - fig.phase * 0.3));
        pose(inst, fig, b, 'base', 'flinch', Math.min(1, s * 2));
        // cai de costas e afunda um pouco
        inst.bones[ri].quaternion.premultiply(qx.setFromEuler(eul.set(-s * 1.5, 0, 0)));
        inst.bones[ri].position.y -= s * 0.6 * lift;
        break;
      }
      default:
        pose(inst, fig, b, 'base', 'base', 0, breath);
    }
  }
}
