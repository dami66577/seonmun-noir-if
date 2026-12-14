/**
 * 문파 마당 배치: `vault_web_spirit_field` 영전, `vault_web_spirit_beast` 영수 목장, 거처·창고를 2D 맵에 깝니다.
 * 영전의 영맥 세기·영기는 `vein` 레이어 히트맵으로 칠해 화면 오버레이와 진법 배치 판단에 씁니다.
 */

/**
 * 영맥 히트맵을 칠합니다. 각 원천에서 거리에 따라 부드럽게 줄어들고, 겹치면 더해서 1에서 자릅니다.
 * @param {ReturnType<typeof import('./tilemap.js').createTilemap>} map
 * @param {{x: number, y: number, strength: number, radius: number}[]} sources 타일 좌표
 * @param {{layer?: string, reset?: {x: number, y: number, width: number, height: number}}} [options]
 */
export function paintVeinHeatmap(map, sources, { layer = 'vein', reset } = {}) {
  if (reset) map.fill(layer, reset.x, reset.y, reset.width, reset.height, 0);
  for (const s of sources) {
    const r = Math.max(0.5, s.radius);
    for (let y = Math.floor(s.y - r); y <= Math.ceil(s.y + r); y += 1) {
      for (let x = Math.floor(s.x - r); x <= Math.ceil(s.x + r); x += 1) {
        if (!map.inBounds(x, y)) continue;
        const d = Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y) / r;
        if (d >= 1) continue;
        const falloff = 1 - d * d * (3 - 2 * d); // smoothstep
        map.set(layer, x, y, Math.min(1, map.get(layer, x, y) + s.strength * falloff));
      }
    }
  }
}

/**
 * 영전 상태로 맵에 영전 터를 깔고 영맥을 칠합니다. 이미 깔린 영전(fieldId가 같은 인스턴스)은 다시 깔지 않습니다.
 * @param {ReturnType<typeof import('./buildings.js').createBuildingPlacer>} placer
 * @param {{fields: {id: string, element: string, veinStrength: number, capacity: number, qi: number, formations: string[]}[]}} fieldState `createSpiritFieldState` 결과
 * @param {{map: any, origin?: {x: number, y: number}, columns?: number, gap?: number, defId?: string, veinRadius?: number}} options
 * @returns {Record<string, any>} fieldId → 인스턴스
 */
export function layoutSpiritFields(placer, fieldState, { map, origin = { x: 1, y: 1 }, columns = 3, gap = 1, defId = 'spirit-field', veinRadius = 4 }) {
  const shape = placer.def(defId).shape;
  const byField = {};
  for (const inst of placer.list()) if (inst.fieldId) byField[inst.fieldId] = inst;
  const sources = [];
  fieldState.fields.forEach((field, i) => {
    let inst = byField[field.id];
    if (!inst) {
      const x = origin.x + (i % columns) * (shape.width + gap);
      const y = origin.y + Math.floor(i / columns) * (shape.height + gap);
      inst = placer.place(defId, x, y, 0, { fieldId: field.id, element: field.element });
      byField[field.id] = inst;
    }
    const box = placer.footprintBox(inst);
    const fullness = field.capacity > 0 ? field.qi / field.capacity : 0;
    sources.push({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, strength: field.veinStrength * (0.5 + 0.5 * fullness), radius: veinRadius });
  });
  paintVeinHeatmap(map, sources);
  return byField;
}

/**
 * 영수 수에 맞춰 우리를 깝니다(우리 하나에 `perPen`마리). 모자라면 더 짓고, 남는 우리는 그대로 둡니다.
 * @param {ReturnType<typeof import('./buildings.js').createBuildingPlacer>} placer
 * @param {{beasts: {id: string}[]}} ranchState `vault_web_spirit_beast` 목장 상태
 * @param {{origin?: {x: number, y: number}, perPen?: number, gap?: number, defId?: string, columns?: number}} [options]
 * @returns {{pens: any[], assignment: Record<string, number>}} assignment: beastId → 우리 uid
 */
export function layoutRanchPens(placer, ranchState, { origin = { x: 1, y: 12 }, perPen = 4, gap = 1, defId = 'beast-pen', columns = 4 } = {}) {
  const shape = placer.def(defId).shape;
  const pens = placer.list().filter(inst => inst.defId === defId);
  const needed = Math.ceil(ranchState.beasts.length / perPen);
  for (let i = pens.length; i < needed; i += 1) {
    const x = origin.x + (i % columns) * (shape.width + gap);
    const y = origin.y + Math.floor(i / columns) * (shape.height + gap);
    pens.push(placer.place(defId, x, y, 0, { pen: i }));
  }
  const assignment = {};
  ranchState.beasts.forEach((beast, i) => { assignment[beast.id] = pens[Math.floor(i / perPen)].uid; });
  return { pens, assignment };
}

/**
 * 문파 마당 전체를 한 번에: 영전, 영수 우리, 거처, 창고. 길찾기에 쓸 출입구 좌표도 함께 돌려줍니다.
 * @param {{map: any, placer: any, fieldState?: any, ranchState?: any, dwellings?: number, origin?: {x: number, y: number}}} options
 */
export function layoutSect({ map, placer, fieldState = { fields: [] }, ranchState = { beasts: [] }, dwellings = 2, origin = { x: 1, y: 1 } }) {
  const fields = layoutSpiritFields(placer, fieldState, { map, origin });
  const fieldRows = Math.ceil(fieldState.fields.length / 3);
  const ranchY = origin.y + fieldRows * 4 + 1;
  const ranch = layoutRanchPens(placer, ranchState, { origin: { x: origin.x, y: ranchY } });
  const ranchRows = Math.ceil(ranch.pens.length / 4);
  const homeY = ranchY + ranchRows * 4 + 1;
  const homes = [];
  for (let i = 0; i < dwellings; i += 1) homes.push(placer.place('dwelling', origin.x + i * 3, homeY));
  const storehouse = placer.place('storehouse', origin.x + dwellings * 3 + 1, homeY);
  return {
    fields, ranch, homes, storehouse,
    doors: {
      fields: Object.fromEntries(Object.entries(fields).map(([id, inst]) => [id, placer.doorOf(inst)])),
      pens: ranch.pens.map(p => placer.doorOf(p)),
      storehouse: placer.doorOf(storehouse),
      homes: homes.map(h => placer.doorOf(h)),
    },
  };
}
