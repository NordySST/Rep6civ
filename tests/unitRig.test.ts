import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { UNITS } from '../src/data/units';
import { decodeLeaders, type LeaderManifest } from '../src/render3d/leaders';
import { decodePack } from '../src/render3d/pack';
import { animateUnit, buildUnitTemplate, instantiate, type UnitMode } from '../src/render3d/unitRig';

const buf = (p: string) => {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const pack = decodePack(JSON.parse(readFileSync('public/models/pack.json', 'utf8')), buf('public/models/pack.bin'));
const rigs = decodeLeaders(JSON.parse(readFileSync('public/models/rigs.json', 'utf8')) as LeaderManifest, buf('public/models/rigs.bin'));

const ANIMATED = ['warrior', 'slinger', 'archer', 'spearman', 'swordsman', 'musketeer', 'line-infantry', 'scout', 'horseman', 'builder', 'settler', 'trader', 'missionary', 'apostle', 'inquisitor', 'catapult', 'barbarian-raider', 'great-scientist'];

describe('unidades animadas (esqueleto)', () => {
  it('monta as unidades com figuras, ossos e pesos válidos', () => {
    for (const type of ANIMATED) {
      const t = buildUnitTemplate(type, false, rigs, pack);
      expect(t, type).toBeTruthy();
      expect(t!.figures.length, type).toBeGreaterThan(0);
      const n = t!.position.length / 3;
      let bad = 0;
      for (let v = 0; v < n; v++) {
        const w = t!.skinWeight[v * 4] + t!.skinWeight[v * 4 + 1] + t!.skinWeight[v * 4 + 2] + t!.skinWeight[v * 4 + 3];
        if (Math.abs(w - 1) > 0.02 || t!.skinIndex[v * 4] >= t!.bones.length) bad++;
      }
      for (let i = 0; i < t!.index.length; i++) if (t!.index[i] >= n) bad++;
      expect(bad, type).toBe(0);
    }
    // navios e unidades embarcadas também (casco no osso raiz)
    expect(buildUnitTemplate('galley', false, rigs, pack)?.ship).toBe(true);
    expect(buildUnitTemplate('warrior', true, rigs, pack)?.figures.length).toBe(1);
    // cavaleiros montados: cada um preso ao lombo de um cavalo
    const h = buildUnitTemplate('horseman', false, rigs, pack)!;
    const riders = h.figures.filter((f) => f.role === 'rider');
    expect(riders.length).toBe(2);
    for (const r of riders) expect(h.figures[r.mount!].role).toBe('horse');
  }, 60000);

  it('as animações não geram valores inválidos', () => {
    const t = buildUnitTemplate('swordsman', false, rigs, pack)!;
    const inst = instantiate(t, '#c0392b', new THREE.MeshBasicMaterial());
    for (const mode of ['idle', 'walk', 'attack', 'shoot', 'hit', 'die'] as UnitMode[]) {
      for (const tt of [0, 0.3, 0.6, 1]) {
        animateUnit(inst, rigs, mode, tt, 1234, 0.2);
        for (const b of inst.bones) {
          expect(Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w), mode).toBe(true);
          expect(Number.isFinite(b.position.y), mode).toBe(true);
        }
      }
    }
  });

  it('andar e golpear mexem os braços e as pernas', () => {
    const t = buildUnitTemplate('warrior', false, rigs, pack)!;
    const inst = instantiate(t, '#c0392b', new THREE.MeshBasicMaterial());
    const f = t.figures[0];
    const q = (name: string) => inst.bones[f.bones[name]].quaternion.clone();
    animateUnit(inst, rigs, 'idle', 0, 0, 0);
    const legIdle = q('UpperLeg_L');
    const armIdle = q('UpperArm_R');
    animateUnit(inst, rigs, 'walk', 0, 90, 0);
    expect(q('UpperLeg_L').angleTo(legIdle)).toBeGreaterThan(0.2);
    animateUnit(inst, rigs, 'attack', 0.35, 0, 0);
    expect(q('UpperArm_R').angleTo(armIdle)).toBeGreaterThan(0.5);
  });

  it('toda unidade produzível tem modelo animado ou cai no modelo fixo sem erro', () => {
    for (const id of Object.keys(UNITS)) expect(() => buildUnitTemplate(id, false, rigs, pack)).not.toThrow();
  }, 60000);
});
