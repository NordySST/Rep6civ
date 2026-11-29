import { UNITS } from '../data/units';
import type { GameState, Unit } from '../state/types';
import { canEnterTerritory } from './diplomacy';
import { neighbor, tilesInRadius } from './hex';
import { canEnterTerrain, findPath } from './movement';

/**
 * Exploração automática (como "Explorar" no original): a unidade escolhe, entre os
 * hexágonos conhecidos que consegue alcançar, o que revela mais terreno inexplorado por
 * passo de caminho, e anda até lá; a cada turno escolhe de novo. Determinístico.
 */

/** Unidades que podem explorar sozinhas: militares (inclui batedor e navios). */
export function canExplore(unit: Unit): boolean {
  return UNITS[unit.type]?.class === 'military';
}

const SEARCH_LIMIT = 2500;
const MAX_STEPS = 30;

/** Melhores destinos (ordenados) que revelam terreno inexplorado; [] se não há mais nada. */
export function exploreTargets(state: GameState, unit: Unit, max = 6): number[] {
  const { map } = state;
  const explored = state.players[unit.owner]?.explored;
  if (!explored) return [];
  const religious = !!UNITS[unit.type]?.religiousStrength;
  const passable = (i: number) => {
    if (!canEnterTerrain(state, unit, i)) return false;
    if (!religious && !canEnterTerritory(state, unit.owner, map.tiles[i].owner)) return false;
    return !state.units.some((o) => o.pos === i && o.owner !== unit.owner);
  };
  const sight = Math.max(1, UNITS[unit.type]?.sight ?? 2);
  const steps = new Map<number, number>([[unit.pos, 0]]);
  const queue = [unit.pos];
  const scored: { i: number; v: number }[] = [];
  for (let q = 0; q < queue.length && steps.size < SEARCH_LIMIT; q++) {
    const cur = queue[q];
    const st = steps.get(cur)!;
    if (cur !== unit.pos) {
      let unknown = 0;
      for (const t of tilesInRadius(map, cur, sight)) if (!explored[t]) unknown++;
      if (unknown > 0) scored.push({ i: cur, v: unknown / (st + 1.5) });
    }
    if (st >= MAX_STEPS) continue;
    for (let d = 0; d < 6; d++) {
      const nb = neighbor(map, cur, d);
      if (nb < 0 || steps.has(nb) || !explored[nb] || !passable(nb)) continue;
      steps.set(nb, st + 1);
      queue.push(nb);
    }
  }
  scored.sort((a, b) => b.v - a.v || a.i - b.i);
  return scored.slice(0, max).map((s) => s.i);
}

/**
 * Define o caminho de exploração da unidade (muta). Devolve false se não há mais nada a
 * explorar (a exploração termina).
 */
export function planExploration(state: GameState, unit: Unit): boolean {
  for (const t of exploreTargets(state, unit)) {
    const res = findPath(state, unit, t);
    if (res && res.path.length) {
      unit.path = res.path;
      return true;
    }
  }
  delete unit.path;
  return false;
}
