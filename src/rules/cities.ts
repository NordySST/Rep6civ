import { BUILDINGS, type BuildingDef } from '../data/buildings';
import { PROJECT_LIST, PROJECTS } from '../data/projects';
import { TECH_BY_ID, TECHS } from '../data/techs';
import { RESOURCE_BY_ID } from '../data/resources';
import { UNIT_ORDER, UNITS, type UnitDef } from '../data/units';
import { addYields, emptyYields, type Yields } from '../data/yields';
import type { City, CityFocus, FocusYield, GameState, ProductionItem, Unit } from '../state/types';
import { distance, neighbors, tilesInRadius } from './hex';
import { CIVIC_BY_ID } from '../data/civics';
import { DISTRICT_LIST, DISTRICTS, SPECIALIST_BASE_SLOTS, type DistrictId } from '../data/districts';
import { WORLD_WONDER_BY_ID, WORLD_WONDERS } from '../data/worldWonders';
import {
  abilityCityBonus,
  abilityTileBonus,
  cannotBuildDistrict,
  cannotBuildWonder,
  cannotPlaceDistrict,
  cannotPlaceWonder,
  completeDistrict,
  completeWonder,
  districtCost,
  districtSites,
  districtYields,
  hasDistrict,
  wonderCityYields,
  wonderOwner,
  wonderSites,
} from './districts';
import { cityAmenities } from './economy';
import { modifiersFor } from './effects';
import { religionCityYields } from './religion';
import { tradeYieldsForCity } from './trade';
import { isPassableLand, isWater, tileYields as rawTileYields, visibleResource } from './tiles';
import type { Tile } from '../state/types';

/**
 * Gestão de cidades: rendimentos, cidadãos, crescimento, moradia, produção,
 * cultura/fronteiras e compra de hexágonos. Funções que mutam recebem um
 * estado já clonado (ver rules/actions.ts).
 */

/** Raio máximo de hexágonos trabalháveis / do território de uma cidade. */
export const CITY_WORK_RADIUS = 3;
/** Comida consumida por cidadão. */
export const FOOD_PER_POP = 2;
/** Multiplicador ouro/produção ao comprar unidades e edifícios. */
export const PURCHASE_GOLD_PER_PRODUCTION = 3;

export const FOCUS_YIELDS: FocusYield[] = ['food', 'production', 'gold', 'science', 'culture', 'faith'];

// ------------------------------------------------------------------ rendimentos

/** Tecnologias do dono da cidade (para recursos revelados). */
function ownerTechs(state: GameState, city: City): readonly string[] {
  return state.players[city.owner]?.techs ?? [];
}

/** Rendimento de um hexágono do ponto de vista do dono da cidade. */
export function cityTileYields(state: GameState, city: City, t: Tile): Yields {
  const y = rawTileYields(t, ownerTechs(state, city));
  const bonus = abilityTileBonus(state.players[city.owner]?.civId, t);
  if (bonus) addYields(y, bonus);
  return y;
}

function visibleResourceFor(state: GameState, city: City, t: Tile): string | undefined {
  return visibleResource(t, ownerTechs(state, city));
}

/** Rendimento do centro da cidade: mínimo de 2 comida e 1 produção. */
export function cityCenterYields(state: GameState, city: City): Yields {
  const t = state.map.tiles[city.pos];
  const y = rawTileYields({ ...t, feature: undefined, improvement: undefined }, ownerTechs(state, city));
  y.food = Math.max(y.food, 2);
  y.production = Math.max(y.production, 1);
  return y;
}

export function buildingYields(city: City): Yields {
  const y = emptyYields();
  for (const b of city.buildings) addYields(y, BUILDINGS[b]?.yields);
  return y;
}

/** Ciência e cultura geradas pelos cidadãos: +1 ciência a cada 2 e +1 cultura a cada 3. */
export function citizenYields(city: City): Yields {
  const y = emptyYields();
  y.science = Math.floor(city.population / 2);
  y.culture = Math.floor(city.population / 3);
  return y;
}

/**
 * Rendimento por turno: centro + hexágonos trabalhados + edifícios + cidadãos +
 * governo/políticas (bônus fixos, depois percentuais arredondados para baixo).
 */
export function cityYields(state: GameState, city: City): Yields {
  const y = cityCenterYields(state, city);
  for (const i of city.worked) addYields(y, cityTileYields(state, city, state.map.tiles[i]));
  addYields(y, buildingYields(city));
  addYields(y, citizenYields(city));
  addYields(y, specialistYields(city));
  addYields(y, districtYields(state, city));
  addYields(y, wonderCityYields(city));
  addYields(y, abilityCityBonus(state, city));
  addYields(y, tradeYieldsForCity(state, city));
  addYields(y, religionCityYields(state, city));
  const m = modifiersFor(state, city.owner);
  addYields(y, m.cityYields);
  if (city.isCapital) addYields(y, m.capitalYields);
  // humor (comodidades) afeta todos os rendimentos exceto comida
  const mood = cityAmenities(state, city).yieldPct;
  for (const k of Object.keys(y) as (keyof Yields)[]) {
    const pct = (m.yieldPercent[k] ?? 0) + (k === 'food' ? 0 : mood);
    if (pct) y[k] = Math.max(0, Math.floor(y[k] * (1 + pct / 100)));
  }
  return y;
}

export function foodSurplus(state: GameState, city: City, yields = cityYields(state, city)): number {
  return yields.food - city.population * FOOD_PER_POP;
}

// ------------------------------------------------------------------ moradia e crescimento

export function hasFreshWater(state: GameState, city: City): boolean {
  return state.map.tiles[city.pos].rivers !== 0;
}

export function isCoastalCity(state: GameState, city: City): boolean {
  return neighbors(state.map, city.pos).some((n) => n >= 0 && isWater(state.map.tiles[n]));
}

export function cityHousing(state: GameState, city: City): number {
  let h = 2;
  if (hasFreshWater(state, city)) h += 3;
  else if (isCoastalCity(state, city)) h += 1;
  for (const b of city.buildings) h += BUILDINGS[b]?.housing ?? 0;
  return h;
}

/** Comida necessária para crescer de `pop` para `pop + 1`. */
export function growthThreshold(pop: number): number {
  const n = pop - 1;
  return Math.floor(15 + 8 * n + Math.pow(n, 1.5));
}

/** Multiplicador de crescimento pela moradia. */
export function housingGrowthModifier(pop: number, housing: number): number {
  if (pop >= housing + 4) return 0;
  if (pop >= housing) return 0.25;
  if (pop >= housing - 1) return 0.5;
  return 1;
}

/** Turnos até crescer (Infinity se não cresce). */
export function turnsToGrow(state: GameState, city: City): number {
  const surplus = foodSurplus(state, city) * housingGrowthModifier(city.population, cityHousing(state, city));
  if (surplus <= 0) return Infinity;
  return Math.max(1, Math.ceil((growthThreshold(city.population) - city.foodStored) / surplus));
}

// ------------------------------------------------------------------ cidadãos

/** Hexágonos que a cidade pode trabalhar (próprios, no raio, não centro de cidade). */
export function workableTiles(state: GameState, city: City): number[] {
  return tilesInRadius(state.map, city.pos, CITY_WORK_RADIUS).filter((i) => {
    const t = state.map.tiles[i];
    if (i === city.pos || t.cityId !== city.id) return false;
    if (t.district || t.builtWonder) return false;
    if (state.cities.some((c) => c.pos === i)) return false;
    return true;
  });
}

/**
 * Valor de um hexágono para os cidadãos. Pesos-base (equilibrado) e, como no original,
 * cada rendimento priorizado vale bem mais e cada evitado quase nada. Mesmo com comida
 * evitada, a cidade não passa fome: saldo ≤ 0 mantém a comida valiosa.
 */
export function tileScore(y: Yields, focus: CityFocus | undefined, surplus: number): number {
  const w: Record<FocusYield, number> = { food: surplus < 2 ? 1.6 : 1, production: 1, gold: 0.5, science: 0.6, culture: 0.6, faith: 0.6 };
  for (const k of FOCUS_YIELDS) {
    const f = focus?.[k];
    if (f === 1) w[k] += 2;
    else if (f === -1) w[k] *= 0.1;
  }
  if (surplus <= 0) w.food = Math.max(w.food, 3);
  return FOCUS_YIELDS.reduce((a, k) => a + y[k] * w[k], 0);
}

/** Alterna o foco de um rendimento (muta). */
export function setYieldFocus(city: City, key: FocusYield, value: 1 | -1 | 0): void {
  const f = { ...(city.focus ?? {}) };
  if (value) f[key] = value;
  else delete f[key];
  city.focus = f;
}

/**
 * Distribui os cidadãos: primeiro os hexágonos fixados, depois escolha gulosa
 * conforme o foco, priorizando comida enquanto o saldo for baixo. Muta `city`.
 */
/** Vagas de especialista de um distrito na cidade. */
export function specialistSlots(city: City, district: string): number {
  if (!city.districts.some((d) => d.type === district)) return 0;
  return SPECIALIST_BASE_SLOTS + city.buildings.filter((b) => BUILDINGS[b]?.district === district).length;
}

export function specialistCount(city: City): number {
  return Object.values(city.specialists ?? {}).reduce((a, b) => a + b, 0);
}

export function specialistYields(city: City): Yields {
  const y = emptyYields();
  for (const [d, n] of Object.entries(city.specialists ?? {})) {
    const def = DISTRICTS[d as DistrictId];
    for (let k = 0; k < n; k++) addYields(y, def?.specialist);
  }
  return y;
}

/** Ajusta especialistas às vagas e à população (muta). */
function clampSpecialists(city: City): void {
  const sp = city.specialists ?? {};
  let total = 0;
  for (const d of Object.keys(sp)) {
    sp[d] = Math.max(0, Math.min(sp[d], specialistSlots(city, d), city.population - total));
    total += sp[d];
    if (!sp[d]) delete sp[d];
  }
  city.specialists = sp;
}

/** Define quantos especialistas trabalham num distrito (muta). */
export function setSpecialists(state: GameState, city: City, district: string, count: number): string | null {
  const slots = specialistSlots(city, district);
  if (!slots) return 'A cidade não tem este distrito.';
  const others = specialistCount(city) - (city.specialists?.[district] ?? 0);
  if (count < 0 || count > slots) return `Vagas: ${slots}.`;
  if (count + others > city.population) return 'População insuficiente.';
  city.specialists = { ...(city.specialists ?? {}), [district]: count };
  if (!count) delete city.specialists[district];
  assignCitizens(state, city);
  return null;
}

export function assignCitizens(state: GameState, city: City): void {
  clampSpecialists(city);
  const workable = new Set(workableTiles(state, city));
  const tileWorkers = city.population - specialistCount(city);
  city.locked = city.locked.filter((i) => workable.has(i)).slice(0, tileWorkers);
  const worked: number[] = [...city.locked];
  const base = cityCenterYields(state, city);
  addYields(base, buildingYields(city));
  let food = base.food;
  const ty = (i: number) => cityTileYields(state, city, state.map.tiles[i]);
  for (const i of worked) food += ty(i).food;
  const free = [...workable].filter((i) => !worked.includes(i));
  while (worked.length < tileWorkers && free.length) {
    const surplus = food - city.population * FOOD_PER_POP;
    let best = 0;
    let bestScore = -Infinity;
    free.forEach((i, k) => {
      const s = tileScore(ty(i), city.focus, surplus) - i * 1e-9;
      if (s > bestScore) {
        bestScore = s;
        best = k;
      }
    });
    const [pick] = free.splice(best, 1);
    worked.push(pick);
    food += ty(pick).food;
  }
  city.worked = worked;
  // sobraram cidadãos sem hexágono: viram especialistas nas vagas livres
  let idle = tileWorkers - worked.length;
  if (idle > 0) {
    for (const d of city.districts) {
      if (idle <= 0) break;
      const cur = city.specialists?.[d.type] ?? 0;
      const add = Math.min(idle, specialistSlots(city, d.type) - cur);
      if (add > 0) {
        city.specialists = { ...(city.specialists ?? {}), [d.type]: cur + add };
        idle -= add;
      }
    }
  }
}

function expectedWorked(state: GameState, city: City): number {
  return Math.min(city.population - specialistCount(city), workableTiles(state, city).length);
}

/** Alterna um hexágono entre trabalhado/fixado e livre. Retorna mensagem de erro, se houver. */
export function toggleWorkedTile(state: GameState, city: City, idx: number): string | null {
  if (!workableTiles(state, city).includes(idx)) return 'Este hexágono não pertence à cidade.';
  if (city.locked.includes(idx)) {
    city.locked = city.locked.filter((i) => i !== idx);
    assignCitizens(state, city);
    return null;
  }
  if (city.population === 0) return 'Sem cidadãos disponíveis.';
  // fixa o hexágono; se exceder, libera o fixado mais antigo
  city.locked.push(idx);
  if (city.locked.length > city.population - specialistCount(city)) city.locked.shift();
  assignCitizens(state, city);
  return null;
}

// ------------------------------------------------------------------ produção

export function itemKey(item: ProductionItem): string {
  return `${item.kind}:${item.id}`;
}

export function itemDef(item: ProductionItem): UnitDef | BuildingDef | undefined {
  return item.kind === 'unit' ? UNITS[item.id] : item.kind === 'building' ? BUILDINGS[item.id] : undefined;
}

export function itemCost(item: ProductionItem): number {
  if (item.kind === 'project') return PROJECTS[item.id]?.cost ?? 0;
  if (item.kind === 'district') return item.cost ?? districtCost();
  if (item.kind === 'wonder') return WORLD_WONDER_BY_ID[item.id]?.cost ?? 0;
  return itemDef(item)?.cost ?? 0;
}

export function itemName(item: ProductionItem): string {
  if (item.kind === 'project') return PROJECTS[item.id]?.name ?? item.id;
  if (item.kind === 'district') return DISTRICTS[item.id as DistrictId]?.name ?? item.id;
  if (item.kind === 'wonder') return WORLD_WONDER_BY_ID[item.id]?.name ?? item.id;
  return itemDef(item)?.name ?? item.id;
}

export function itemDescription(item: ProductionItem): string {
  if (item.kind === 'project') return PROJECTS[item.id]?.description ?? '';
  if (item.kind === 'district') return DISTRICTS[item.id as DistrictId]?.description ?? '';
  if (item.kind === 'wonder') return WORLD_WONDER_BY_ID[item.id]?.description ?? '';
  return itemDef(item)?.description ?? '';
}

/** Por que a cidade não pode produzir o item (ou null se pode). */
export function cannotProduce(state: GameState, city: City, item: ProductionItem): string | null {
  if (item.kind === 'project') {
    const def = PROJECTS[item.id];
    if (!def) return 'Projeto desconhecido.';
    if (def.requiresAllTechs && !hasAllTechs(state, city.owner)) return 'Exige todas as tecnologias.';
    if (def.requiresTech && !ownerTechs(state, city).includes(def.requiresTech)) return `Exige ${TECH_BY_ID[def.requiresTech]?.name}.`;
    if (!def.repeatable && state.cities.some((c) => c.owner === city.owner && c.id !== city.id && c.queue.some((q) => q.kind === 'project' && q.id === item.id))) {
      return 'Outra cidade sua já está neste projeto.';
    }
    return null;
  }
  if (item.kind === 'district') {
    if (item.tile !== undefined) {
      // já na fila: o hexágono reservado é o próprio item
      const queued = city.queue.some((q) => q.kind === 'district' && q.id === item.id && q.tile === item.tile);
      if (queued) return null;
      return cannotPlaceDistrict(state, city, item.id, item.tile);
    }
    return cannotBuildDistrict(state, city, item.id) ?? (districtSites(state, city, item.id).length ? null : 'Sem hexágono válido.');
  }
  if (item.kind === 'wonder') {
    if (item.tile !== undefined) {
      const queued = city.queue.some((q) => q.kind === 'wonder' && q.id === item.id && q.tile === item.tile);
      if (queued) return wonderOwner(state, item.id) ? 'Já construída por outra cidade.' : null;
      return cannotPlaceWonder(state, city, item.id, item.tile);
    }
    return cannotBuildWonder(state, city, item.id) ?? (wonderSites(state, city, item.id).length ? null : 'Sem hexágono válido.');
  }
  if (item.kind === 'unit') {
    const def = UNITS[item.id];
    if (!def || def.barbarianOnly) return 'Unidade desconhecida.';
    if (def.greatPerson) return 'Grandes personalidades não são produzidas.';
    if (def.faithCost && !def.cost) return 'Comprado apenas com fé.';
    if (def.requiresCivic && !state.players[city.owner].civics.includes(def.requiresCivic)) {
      return `Exige ${CIVIC_BY_ID[def.requiresCivic]?.name ?? def.requiresCivic}.`;
    }
    if (def.needsCoast && !isCoastalCity(state, city)) return 'Exige cidade costeira.';
    if (def.requiresTech && !ownerTechs(state, city).includes(def.requiresTech)) {
      return `Exige ${TECH_BY_ID[def.requiresTech]?.name ?? def.requiresTech}.`;
    }
    if (def.requiresResource && !ownsResource(state, city.owner, def.requiresResource)) {
      return `Exige ${RESOURCE_BY_ID[def.requiresResource]?.name ?? def.requiresResource} no território.`;
    }
    if (def.popCost && city.population <= def.popCost) return `Exige população ${def.popCost + 1}.`;
    return null;
  }
  const def = BUILDINGS[item.id];
  if (!def || def.auto) return 'Indisponível.';
  if (def.requiresTech && !ownerTechs(state, city).includes(def.requiresTech)) {
    return `Exige ${TECH_BY_ID[def.requiresTech]?.name ?? def.requiresTech}.`;
  }
  if (def.requiresCivic && !state.players[city.owner].civics.includes(def.requiresCivic)) {
    return `Exige ${CIVIC_BY_ID[def.requiresCivic]?.name ?? def.requiresCivic}.`;
  }
  if (city.buildings.includes(item.id)) return 'Já construído.';
  if (def.district && !hasDistrict(city, def.district) && !city.buildings.includes(item.id)) {
    return `Exige o distrito ${DISTRICTS[def.district as DistrictId]?.name ?? def.district}.`;
  }
  if (def.requiresBuilding && !city.buildings.includes(def.requiresBuilding)) {
    return `Exige ${BUILDINGS[def.requiresBuilding]?.name ?? def.requiresBuilding}.`;
  }
  if (def.needsRiver && !hasFreshWater(state, city)) return 'Exige rio no centro da cidade.';
  if (def.needsCoast && !isCoastalCity(state, city)) return 'Exige cidade costeira.';
  return null;
}

/** O jogador tem o recurso (visível para ele) em algum hexágono do território? */
export function ownsResource(state: GameState, playerId: number, resource: string): boolean {
  const techs = state.players[playerId]?.techs ?? [];
  return state.map.tiles.some((t) => t.owner === playerId && visibleResource(t, techs) === resource);
}

export function hasAllTechs(state: GameState, playerId: number): boolean {
  const known = state.players[playerId]?.techs ?? [];
  return TECHS.every((t) => known.includes(t.id));
}

/** Itens listados no menu de produção (inclui bloqueados por população, para mostrar o motivo). */
/** O dono já conhece a tecnologia/cívica exigida (o item foi "liberado"). */
function unlocked(state: GameState, owner: number, def: { requiresTech?: string; requiresCivic?: string } | undefined): boolean {
  const p = state.players[owner];
  if (!def || !p) return false;
  return (!def.requiresTech || p.techs.includes(def.requiresTech)) && (!def.requiresCivic || p.civics.includes(def.requiresCivic));
}

/**
 * Unidade obsoleta para o dono: a substituta já foi liberada e o recurso dela está
 * disponível (sem o recurso, a antiga continua na lista, como no original).
 */
export function isObsoleteUnit(state: GameState, owner: number, id: string): boolean {
  let next = UNITS[id]?.obsoletedBy;
  for (let guard = 0; next && guard < 8; guard++) {
    const n = UNITS[next];
    if (n && unlocked(state, owner, n) && (!n.requiresResource || ownsResource(state, owner, n.requiresResource))) return true;
    next = n?.obsoletedBy;
  }
  return false;
}

/**
 * Itens que aparecem na lista de produção: só o que a pesquisa/cívica já liberou (como no
 * original), sem unidades obsoletas, sem o que não se produz (grandes personalidades,
 * compras só com fé) e sem o que a cidade nunca poderá fazer (costa).
 */
export function productionOptions(state: GameState, city: City): ProductionItem[] {
  const coastal = isCoastalCity(state, city);
  const units: ProductionItem[] = UNIT_ORDER.filter((id) => {
    const d = UNITS[id];
    if (!d || d.barbarianOnly || d.greatPerson || (d.faithCost && !d.cost)) return false;
    if (d.needsCoast && !coastal) return false;
    return unlocked(state, city.owner, d) && !isObsoleteUnit(state, city.owner, id);
  }).map((id) => ({ kind: 'unit', id }));
  const buildings: ProductionItem[] = Object.values(BUILDINGS)
    .filter((b) => !b.auto && !city.buildings.includes(b.id) && unlocked(state, city.owner, b))
    .filter((b) => (!b.needsRiver || hasFreshWater(state, city)) && (!b.needsCoast || isCoastalCity(state, city)))
    .map((b) => ({ kind: 'building', id: b.id }));
  const districts: ProductionItem[] = DISTRICT_LIST.filter(
    (d) => unlocked(state, city.owner, d) && !hasDistrict(city, d.id) && !city.queue.some((q) => q.kind === 'district' && q.id === d.id),
  ).map((d) => ({ kind: 'district', id: d.id, cost: districtCost(state, city.owner) }));
  const wonders: ProductionItem[] = WORLD_WONDERS.filter((w) => unlocked(state, city.owner, w) && !wonderOwner(state, w.id)).map((w) => ({ kind: 'wonder', id: w.id }));
  const projects: ProductionItem[] = PROJECT_LIST.filter((p) => unlocked(state, city.owner, p) && (!p.requiresAllTechs || hasAllTechs(state, city.owner))).map((p) => ({ kind: 'project', id: p.id }));
  return [...units, ...buildings, ...districts, ...wonders, ...projects];
}

/** Bônus percentual de produção (políticas/governo) para o item. */
export function productionBonus(state: GameState, city: City, item: ProductionItem): number {
  const m = modifiersFor(state, city.owner).productionPercent;
  let pct = m.all;
  if (item.kind === 'building') pct += m.building;
  else if (item.kind === 'unit') {
    const def = UNITS[item.id];
    if (def?.class === 'military') pct += m.military;
    if (def?.class === 'military' && hasDistrict(city, 'encampment')) pct += 25;
    if (item.id === 'settler') pct += m.settler;
    if (item.id === 'builder') pct += m.builder;
  }
  return pct;
}

export function effectiveProduction(state: GameState, city: City, item: ProductionItem, base?: number): number {
  const b = base ?? cityYields(state, city).production;
  return b * (1 + productionBonus(state, city, item) / 100);
}

export function turnsToProduce(state: GameState, city: City, item: ProductionItem): number {
  const prod = Math.max(1, effectiveProduction(state, city, item));
  const remaining = itemCost(item) - (city.progress[itemKey(item)] ?? 0);
  return Math.max(1, Math.ceil(remaining / prod));
}

export function purchaseCost(city: City, item: ProductionItem): number {
  const remaining = Math.max(0, itemCost(item) - (city.progress[itemKey(item)] ?? 0));
  return Math.ceil(remaining * PURCHASE_GOLD_PER_PRODUCTION);
}

/** Hexágono onde uma unidade nova aparece (centro ou vizinho livre). */
function spawnTile(state: GameState, city: City, def: UnitDef): number | null {
  const sea = def.domain === 'sea';
  const free = (i: number) =>
    (sea ? isWater(state.map.tiles[i]) : isPassableLand(state.map.tiles[i])) &&
    !state.units.some((u) => u.pos === i && (u.owner !== city.owner || UNITS[u.type].class === def.class));
  if (!sea && free(city.pos)) return city.pos;
  for (const i of tilesInRadius(state.map, city.pos, 1)) if (free(i)) return i;
  for (const i of tilesInRadius(state.map, city.pos, 2)) if (free(i)) return i;
  return null;
}

export type CityEvent =
  | { type: 'produced'; cityId: number; item: ProductionItem; unitId?: number }
  | { type: 'grew'; cityId: number; population: number }
  | { type: 'starved'; cityId: number; population: number }
  | { type: 'borderGrew'; cityId: number; tile: number }
  | { type: 'needsProduction'; cityId: number };

/** Conclui um item (produção ou compra). Muta. Retorna o evento ou null se não foi possível. */
export function completeItem(state: GameState, city: City, item: ProductionItem): CityEvent | null {
  if (item.kind === 'unit') {
    const def = UNITS[item.id];
    const pos = spawnTile(state, city, def);
    if (pos === null) return null;
    const u: Unit = { id: state.nextId++, type: def.id, owner: city.owner, pos, movesLeft: 0, hp: 100, xp: 0, promotions: [] };
    if (def.charges) u.charges = def.charges + modifiersFor(state, city.owner).builderCharges;
    if (def.class === 'military') {
      if (hasDistrict(city, 'encampment')) u.xp += 10;
      if (city.buildings.includes('barracks')) u.xp += 15;
    }
    state.units.push(u);
    if (def.popCost) {
      city.population = Math.max(1, city.population - def.popCost);
      city.foodStored = 0;
      assignCitizens(state, city);
    }
    return { type: 'produced', cityId: city.id, item, unitId: u.id };
  }
  if (item.kind === 'project') {
    const player = state.players[city.owner];
    if (item.id === 'festival') {
      player.gold += 60;
      player.culture += 30;
      player.lifetimeCulture += 30;
    } else if (item.id === 'star-expedition' && !state.winner) {
      state.winner = { player: city.owner, type: 'science', turn: state.turn };
    }
    return { type: 'produced', cityId: city.id, item };
  }
  if (item.kind === 'district') {
    if (item.tile === undefined || cannotPlaceDistrictOnComplete(state, city, item)) return null;
    completeDistrict(state, city, item.id, item.tile);
    assignCitizens(state, city);
    return { type: 'produced', cityId: city.id, item };
  }
  if (item.kind === 'wonder') {
    if (item.tile === undefined || wonderOwner(state, item.id)) return null;
    completeWonder(state, city, item.id, item.tile);
    assignCitizens(state, city);
    return { type: 'produced', cityId: city.id, item };
  }
  city.buildings.push(item.id);
  if (item.id === 'walls') city.hp += 100; // muralhas chegam com a vida extra cheia
  assignCitizens(state, city);
  return { type: 'produced', cityId: city.id, item };
}

/** O hexágono do distrito ainda é válido na conclusão? (pode ter sido perdido) */
function cannotPlaceDistrictOnComplete(state: GameState, city: City, item: ProductionItem): boolean {
  const t = state.map.tiles[item.tile!];
  return !t || t.cityId !== city.id || !!t.district || !!t.builtWonder;
}

export function purchaseItem(state: GameState, city: City, item: ProductionItem): string | null {
  if (item.kind === 'district' || item.kind === 'wonder' || item.kind === 'project') return 'Distritos, maravilhas e projetos não podem ser comprados.';
  const why = cannotProduce(state, city, item);
  if (why) return why;
  const player = state.players[city.owner];
  const cost = purchaseCost(city, item);
  if (player.gold < cost) return `Ouro insuficiente (precisa de ${cost}).`;
  const ev = completeItem(state, city, item);
  if (!ev) return 'Não há espaço para a nova unidade.';
  player.gold -= cost;
  delete city.progress[itemKey(item)];
  const k = city.queue.findIndex((q) => itemKey(q) === itemKey(item));
  if (k >= 0) city.queue.splice(k, 1);
  return null;
}

// ------------------------------------------------------------------ cultura e fronteiras

/** Cultura necessária para o próximo hexágono. */
export function borderThreshold(cultureTiles: number): number {
  return Math.floor(10 + Math.pow(6 * cultureTiles, 1.3));
}

/** Hexágonos livres adjacentes ao território da cidade, dentro do raio. */
export function expansionCandidates(state: GameState, city: City): number[] {
  const out: number[] = [];
  for (const i of tilesInRadius(state.map, city.pos, CITY_WORK_RADIUS)) {
    const t = state.map.tiles[i];
    if (t.owner !== undefined) continue;
    const adj = neighbors(state.map, i).some((n) => n >= 0 && state.map.tiles[n].cityId === city.id);
    if (adj) out.push(i);
  }
  return out;
}

export function claimTile(state: GameState, city: City, idx: number): void {
  const t = state.map.tiles[idx];
  t.owner = city.owner;
  t.cityId = city.id;
}

function expansionScore(state: GameState, city: City, i: number): number {
  const t = state.map.tiles[i];
  const y = cityTileYields(state, city, t);
  let s = y.food * 1.2 + y.production + y.gold * 0.6 + y.science + y.culture + y.faith;
  if (visibleResourceFor(state, city, t)) s += 2.5;
  if (t.wonder) s += 3;
  if (isWater(t)) s -= 0.5;
  s -= distance(state.map, city.pos, i) * 0.8;
  return s - i * 1e-9; // desempate determinístico
}

export function pickExpansionTile(state: GameState, city: City): number | null {
  const c = expansionCandidates(state, city);
  if (!c.length) return null;
  return c.reduce((best, i) => (expansionScore(state, city, i) > expansionScore(state, city, best) ? i : best));
}

export function tilePurchaseCost(state: GameState, city: City, idx: number): number {
  const d = distance(state.map, city.pos, idx);
  const owned = state.map.tiles.filter((t) => t.cityId === city.id).length;
  const t = state.map.tiles[idx];
  const base = 15 + 10 * (d - 1) + 2 * owned + (visibleResourceFor(state, city, t) ? 10 : 0) + (t.wonder ? 20 : 0);
  const discount = modifiersFor(state, city.owner).tilePurchaseDiscount;
  return Math.round(base * (1 - discount / 100));
}

export function purchaseTile(state: GameState, city: City, idx: number): string | null {
  if (!expansionCandidates(state, city).includes(idx)) return 'Este hexágono não pode ser comprado por esta cidade.';
  const cost = tilePurchaseCost(state, city, idx);
  const p = state.players[city.owner];
  if (p.gold < cost) return `Ouro insuficiente (precisa de ${cost}).`;
  p.gold -= cost;
  claimTile(state, city, idx);
  assignCitizens(state, city);
  return null;
}

// ------------------------------------------------------------------ turno da cidade

/** Processa o turno de uma cidade (muta). */
export function processCity(state: GameState, city: City): CityEvent[] {
  const events: CityEvent[] = [];
  const player = state.players[city.owner];
  if (city.worked.length !== expectedWorked(state, city)) assignCitizens(state, city);
  const y = cityYields(state, city);

  // comida e crescimento
  const surplus = foodSurplus(state, city, y);
  const growthPct = modifiersFor(state, city.owner).growthPercent + cityAmenities(state, city).growthPct;
  const mod = surplus > 0 ? housingGrowthModifier(city.population, cityHousing(state, city)) * Math.max(0, 1 + growthPct / 100) : 1;
  city.foodStored += surplus * mod;
  const need = growthThreshold(city.population);
  if (city.foodStored >= need) {
    city.foodStored -= need;
    city.population++;
    assignCitizens(state, city);
    events.push({ type: 'grew', cityId: city.id, population: city.population });
  } else if (city.foodStored < 0) {
    if (city.population > 1) {
      city.population--;
      city.foodStored = growthThreshold(city.population) / 2;
      assignCitizens(state, city);
      events.push({ type: 'starved', cityId: city.id, population: city.population });
    } else city.foodStored = 0;
  }
  city.foodStored = Math.round(city.foodStored * 100) / 100;

  // produção (com excedente passando ao próximo item)
  let prod = y.production;
  while (prod > 0 && city.queue.length) {
    const item = city.queue[0];
    if (cannotProduce(state, city, item)) {
      city.queue.shift();
      continue;
    }
    const key = itemKey(item);
    const cost = itemCost(item);
    const mult = 1 + productionBonus(state, city, item) / 100;
    const have = (city.progress[key] ?? 0) + prod * mult;
    if (have >= cost) {
      const ev = completeItem(state, city, item);
      if (!ev) {
        city.progress[key] = cost; // espera espaço livre
        prod = 0;
        break;
      }
      events.push(ev);
      delete city.progress[key];
      city.queue.shift();
      prod = (have - cost) / mult;
    } else {
      city.progress[key] = have;
      prod = 0;
    }
  }
  if (!city.queue.length) events.push({ type: 'needsProduction', cityId: city.id });

  // cultura e fronteiras
  city.cultureStored += y.culture;
  const th = borderThreshold(city.cultureTiles);
  if (city.cultureStored >= th) {
    const tile = pickExpansionTile(state, city);
    if (tile !== null) {
      city.cultureStored -= th;
      city.cultureTiles++;
      claimTile(state, city, tile);
      assignCitizens(state, city);
      events.push({ type: 'borderGrew', cityId: city.id, tile });
    }
  }

  // estoques do jogador
  player.gold += y.gold;
  player.science += y.science;
  player.culture += y.culture;
  player.lifetimeCulture += y.culture;
  player.faith += y.faith;
  return events;
}

/** Rendimentos totais por turno do jogador (para a barra superior). */
export function playerIncome(state: GameState, playerId: number): Yields {
  const total = emptyYields();
  for (const c of state.cities) if (c.owner === playerId) addYields(total, cityYields(state, c));
  return total;
}

export function citiesNeedingProduction(state: GameState, playerId: number): City[] {
  return state.cities.filter((c) => c.owner === playerId && c.queue.length === 0);
}

/** Garante invariantes após carregar um save (ex.: cidadãos distribuídos). Muta. */
export function normalizeState(state: GameState): GameState {
  for (const c of state.cities) {
    if (c.worked.length !== expectedWorked(state, c)) assignCitizens(state, c);
  }
  return state;
}
