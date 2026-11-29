import { describe, expect, it } from 'vitest';
import { applyAction, endTurn, unitsNeedingOrders } from '../src/rules/actions';
import { assignCitizens, isObsoleteUnit, productionOptions, tileScore } from '../src/rules/cities';
import { foundCity } from '../src/rules/city';
import { exploreTargets } from '../src/rules/explore';
import { neighbor } from '../src/rules/hex';
import { MIGRATIONS } from '../src/state/save';
import { emptyYields } from '../src/data/yields';
import { flatGame } from './helpers';

function fogged(): ReturnType<typeof flatGame> {
  const s = flatGame(16, 10);
  // só a faixa oeste é conhecida
  s.players[0].explored = s.map.tiles.map((_, i) => ((i % 16) < 4 ? 1 : 0));
  return s;
}

describe('exploração automática', () => {
  it('escolhe destinos que revelam terreno e anda até lá', () => {
    const s = fogged();
    s.units.push({ id: 900, type: 'scout', owner: 0, pos: 4 * 16 + 1, movesLeft: 3, hp: 100, xp: 0, promotions: [] });
    expect(exploreTargets(s, s.units[0]).length).toBeGreaterThan(0);
    const { state, events } = applyAction(s, { type: 'autoExplore', unitId: 900 });
    const u = state.units[0];
    expect(u.exploring).toBe(true);
    expect(u.pos % 16).toBeGreaterThan(1);
    expect(events.some((e) => e.type === 'unitMoved')).toBe(true);
    // não pede ordens e continua sozinha no fim do turno
    expect(unitsNeedingOrders(state, 0).some((x) => x.id === 900)).toBe(false);
    const before = state.players[0].explored.filter(Boolean).length;
    endTurn(state);
    expect(state.players[0].explored.filter(Boolean).length).toBeGreaterThan(before);
  });

  it('termina quando não há mais nada a explorar e outra ordem interrompe', () => {
    const s = flatGame();
    s.units.push({ id: 900, type: 'scout', owner: 0, pos: 30, movesLeft: 3, hp: 100, xp: 0, promotions: [] });
    expect(applyAction(s, { type: 'autoExplore', unitId: 900 }).events[0].type).toBe('error');
    const f = fogged();
    f.units.push({ id: 901, type: 'scout', owner: 0, pos: 4 * 16 + 1, movesLeft: 3, hp: 100, xp: 0, promotions: [] });
    const { state } = applyAction(f, { type: 'autoExplore', unitId: 901 });
    const r = applyAction(state, { type: 'fortify', unitId: 901 });
    expect(r.state.units[0].exploring).toBeUndefined();
    // sem nada mais a revelar: avisa e para
    const done = applyAction(f, { type: 'autoExplore', unitId: 901 }).state;
    done.players[0].explored = done.players[0].explored.map(() => 1);
    const evs = endTurn(done);
    expect(evs.some((e) => e.type === 'exploreDone')).toBe(true);
    expect(done.units[0].exploring).toBeUndefined();
    // civis não exploram sozinhos
    f.units.push({ id: 902, type: 'builder', owner: 0, pos: 2, movesLeft: 2, hp: 100, xp: 0, promotions: [], charges: 3 });
    expect(applyAction(f, { type: 'autoExplore', unitId: 902 }).events[0].type).toBe('error');
  });
});

describe('lista de produção só com o que foi liberado', () => {
  it('esconde itens sem a tecnologia/cívica e unidades obsoletas', () => {
    const s = flatGame();
    s.units.push({ id: 900, type: 'settler', owner: 0, pos: 30, movesLeft: 2, hp: 100, xp: 0, promotions: [] });
    const city = foundCity(s, s.units[0]);
    const ids = () => productionOptions(s, city).map((o) => `${o.kind}:${o.id}`);
    let list = ids();
    expect(list).toContain('unit:warrior');
    expect(list).not.toContain('unit:archer');
    expect(list).not.toContain('district:campus');
    expect(list).not.toContain('unit:great-scientist');
    expect(list).not.toContain('unit:missionary');
    expect(list.some((x) => x.startsWith('wonder:'))).toBe(false);
    s.players[0].techs.push('archery', 'writing');
    list = ids();
    expect(list).toContain('unit:archer');
    expect(list).toContain('district:campus');
    expect(list).not.toContain('unit:slinger'); // o arqueiro substitui o fundibulário
    // espadachim exige ferro: sem ferro o guerreiro continua disponível
    s.players[0].techs.push('bronze-working');
    expect(isObsoleteUnit(s, 0, 'warrior')).toBe(false);
    expect(ids()).toContain('unit:warrior');
  });
});

describe('foco dos cidadãos por rendimento', () => {
  it('priorizar e evitar mudam o valor do hexágono; fome sempre pesa', () => {
    const y = { ...emptyYields(), gold: 3 };
    expect(tileScore(y, { gold: 1 }, 5)).toBeGreaterThan(tileScore(y, {}, 5));
    expect(tileScore(y, { gold: -1 }, 5)).toBeLessThan(tileScore(y, {}, 5));
    const f = { ...emptyYields(), food: 2 };
    expect(tileScore(f, { food: -1 }, 0)).toBeGreaterThanOrEqual(6);
  });

  it('ação setFocus combina vários rendimentos e redistribui os cidadãos', () => {
    const s = flatGame();
    s.units.push({ id: 900, type: 'settler', owner: 0, pos: 30, movesLeft: 2, hp: 100, xp: 0, promotions: [] });
    const city = foundCity(s, s.units[0]);
    const n = neighbor(s.map, city.pos, 0);
    s.map.tiles[n].hills = true;
    const m = neighbor(s.map, city.pos, 3);
    s.map.tiles[m].resource = 'cotton';
    assignCitizens(s, city);
    let r = applyAction(s, { type: 'setFocus', cityId: city.id, yield: 'production', value: 1 });
    r = applyAction(r.state, { type: 'setFocus', cityId: city.id, yield: 'gold', value: -1 });
    const c = r.state.cities[0];
    expect(c.focus).toEqual({ production: 1, gold: -1 });
    expect(c.worked).toEqual([n]);
    r = applyAction(r.state, { type: 'setFocus', cityId: city.id, yield: 'gold', value: 0 });
    expect(r.state.cities[0].focus).toEqual({ production: 1 });
  });

  it('migra o foco antigo (v9 → v10)', () => {
    const out = MIGRATIONS[9]({ cities: [{ focus: 'food' }, { focus: 'balanced' }, { focus: { gold: 1 } }] });
    expect(out.cities.map((c: { focus: unknown }) => c.focus)).toEqual([{ food: 1 }, {}, { gold: 1 }]);
  });
});
