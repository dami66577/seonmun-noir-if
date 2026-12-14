/**
 * 건축 배치: 발자국(footprint) 정의 · 90도 회전 · 충돌/점유 검사 · 배치/철거 · 저장.
 * 맵의 `collision` 레이어(1 = 막힘)와 `occupancy` 레이어(건물 인스턴스 번호)를 씁니다.
 */

/**
 * @typedef {object} BuildingDef
 * @property {string} id
 * @property {string} [name]
 * @property {string[]} footprint 행 문자열. '#' 차지하고 막음, 'o' 차지하지만 통과(마당·출입구), '.' 비움.
 * @property {boolean} [rotatable] 기본 true
 * @property {number[]} [allowedGround] 이 ground 값 위에만 지을 수 있음
 * @property {{x: number, y: number}} [door] 출입구 칸(footprint 기준, 회전하면 같이 돕니다). 막힌 건물이면 발자국 바로 바깥 칸을 주세요. 길찾기 목적지로 씁니다.
 * @property {string} [texture] 렌더러 텍스처 ID
 * @property {string[]} [tags]
 */

/** 문파 기본 건물. 영전·영수 우리·거처·창고·진안(陣眼). */
export const SECT_BUILDINGS = Object.freeze({
  'spirit-field': Object.freeze({ id: 'spirit-field', name: '영전', footprint: Object.freeze(['ooo', 'ooo', 'ooo']), door: Object.freeze({ x: 1, y: 2 }), texture: 'original/building_farm.png', tags: Object.freeze(['field']) }),
  'beast-pen': Object.freeze({ id: 'beast-pen', name: '영수 우리', footprint: Object.freeze(['####', '#oo#', '#oo#']), door: Object.freeze({ x: 1, y: 2 }), tags: Object.freeze(['ranch']) }),
  dwelling: Object.freeze({ id: 'dwelling', name: '거처', footprint: Object.freeze(['##', '##']), door: Object.freeze({ x: 0, y: 2 }), texture: 'original/building_house.png', tags: Object.freeze(['housing']) }),
  storehouse: Object.freeze({ id: 'storehouse', name: '창고', footprint: Object.freeze(['###', '###']), door: Object.freeze({ x: 1, y: 2 }), texture: 'original/building_warehouse.png', tags: Object.freeze(['storage']) }),
  'array-eye': Object.freeze({ id: 'array-eye', name: '진안', footprint: Object.freeze(['#']), rotatable: false, tags: Object.freeze(['formation']) }),
});

/** 발자국 문자열 → 칸 목록과 크기. */
export function parseFootprint(rows) {
  if (!Array.isArray(rows) || rows.length === 0) throw new TypeError('footprint must be a non-empty array of strings');
  const width = Math.max(...rows.map(r => r.length));
  const cells = [];
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '#' || ch === 'o') cells.push({ x, y, solid: ch === '#' });
    else if (ch !== '.') throw new RangeError(`footprint has unknown symbol ${ch}`);
  }));
  if (!cells.length) throw new RangeError('footprint has no cells');
  return { width, height: rows.length, cells };
}

/** 칸 하나를 시계 방향 90°×rotation 돌립니다(발자국 왼쪽 위가 원점이 되게). */
export function rotateCell(cell, width, height, rotation) {
  const r = ((rotation % 4) + 4) % 4;
  if (r === 0) return { ...cell };
  if (r === 1) return { ...cell, x: height - 1 - cell.y, y: cell.x };
  if (r === 2) return { ...cell, x: width - 1 - cell.x, y: height - 1 - cell.y };
  return { ...cell, x: cell.y, y: width - 1 - cell.x };
}

/**
 * @param {ReturnType<typeof import('./tilemap.js').createTilemap>} map
 * @param {{defs?: Record<string, BuildingDef>, collisionLayer?: string, occupancyLayer?: string, groundLayer?: string}} [options]
 */
export function createBuildingPlacer(map, { defs = SECT_BUILDINGS, collisionLayer = 'collision', occupancyLayer = 'occupancy', groundLayer = 'ground' } = {}) {
  const definitions = new Map();
  /** @type {Map<number, {uid: number, defId: string, x: number, y: number, rotation: number, cells: {x: number, y: number, solid: boolean}[]}>} */
  const instances = new Map();
  let nextUid = 1;

  function define(def) {
    if (typeof def?.id !== 'string' || !def.id) throw new TypeError('building id must be a non-empty string');
    definitions.set(def.id, { rotatable: true, ...def, shape: parseFootprint(def.footprint) });
  }
  for (const def of Object.values(defs)) define(def);

  function def(defId) {
    const d = definitions.get(defId);
    if (!d) throw new RangeError(`Unknown building ${defId}`);
    return d;
  }

  /** 배치될 칸들(맵 좌표). */
  function cellsFor(defId, x, y, rotation = 0) {
    const d = def(defId);
    if (rotation % 4 !== 0 && !d.rotatable) throw new RangeError(`${defId} cannot rotate`);
    return d.shape.cells.map(c => {
      const r = rotateCell(c, d.shape.width, d.shape.height, rotation);
      return { x: x + r.x, y: y + r.y, solid: c.solid };
    });
  }

  /**
   * 지을 수 있는지. 안 되면 막힌 칸과 이유를 돌려줍니다(미리보기에서 빨갛게 칠할 칸).
   * @returns {{ok: boolean, problems: {x: number, y: number, reason: 'outOfBounds' | 'blocked' | 'occupied' | 'terrain'}[]}}
   */
  function canPlace(defId, x, y, rotation = 0) {
    const d = def(defId);
    const problems = [];
    for (const c of cellsFor(defId, x, y, rotation)) {
      if (!map.inBounds(c.x, c.y)) problems.push({ x: c.x, y: c.y, reason: 'outOfBounds' });
      else if (map.get(occupancyLayer, c.x, c.y) !== 0) problems.push({ x: c.x, y: c.y, reason: 'occupied' });
      else if (map.get(collisionLayer, c.x, c.y) !== 0) problems.push({ x: c.x, y: c.y, reason: 'blocked' });
      else if (d.allowedGround && !d.allowedGround.includes(map.get(groundLayer, c.x, c.y))) problems.push({ x: c.x, y: c.y, reason: 'terrain' });
    }
    return { ok: problems.length === 0, problems };
  }

  /** 짓습니다. 못 지으면 RangeError. 인스턴스를 돌려줍니다. */
  function place(defId, x, y, rotation = 0, extra = {}) {
    const check = canPlace(defId, x, y, rotation);
    if (!check.ok) throw new RangeError(`Cannot place ${defId} at ${x},${y}: ${check.problems[0].reason}`);
    const uid = nextUid++;
    const cells = cellsFor(defId, x, y, rotation);
    for (const c of cells) {
      map.set(occupancyLayer, c.x, c.y, uid);
      if (c.solid) map.set(collisionLayer, c.x, c.y, 1);
    }
    const instance = { uid, defId, x, y, rotation: ((rotation % 4) + 4) % 4, cells, ...extra };
    instances.set(uid, instance);
    return instance;
  }

  /** 철거합니다. 점유·충돌을 지웁니다. */
  function remove(uid) {
    const instance = instances.get(uid);
    if (!instance) return false;
    for (const c of instance.cells) {
      if (map.get(occupancyLayer, c.x, c.y) === uid) map.set(occupancyLayer, c.x, c.y, 0);
      if (c.solid) map.set(collisionLayer, c.x, c.y, 0);
    }
    instances.delete(uid);
    return true;
  }

  /** 이 칸을 차지한 건물. */
  function at(x, y) {
    const uid = map.inBounds(x, y) ? map.get(occupancyLayer, x, y) : 0;
    return uid ? instances.get(uid) ?? null : null;
  }

  /** 출입구 칸(맵 좌표). 문이 없으면 발자국 가운데 아래 칸. */
  function doorOf(instance) {
    const d = def(instance.defId);
    const door = d.door ?? { x: Math.floor(d.shape.width / 2), y: d.shape.height - 1 };
    const r = rotateCell(door, d.shape.width, d.shape.height, instance.rotation);
    return { x: instance.x + r.x, y: instance.y + r.y };
  }

  /** 렌더러용 스프라이트 정보(타일 좌표 기준 발자국 아래 가운데). 투영은 호출하는 쪽에서. */
  function footprintBox(instance) {
    const xs = instance.cells.map(c => c.x);
    const ys = instance.cells.map(c => c.y);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs) + 1, maxY: Math.max(...ys) + 1 };
  }

  const list = () => [...instances.values()];
  const toJSON = () => ({ nextUid, instances: list().map(({ cells: _cells, ...rest }) => rest) });

  /** 저장본을 다시 깝니다. 맵이 이미 그 상태(맵 저장본으로 복원)라면 `rewrite: false`. */
  function load(saved, { rewrite = true } = {}) {
    for (const inst of saved.instances) {
      const cells = cellsFor(inst.defId, inst.x, inst.y, inst.rotation);
      if (rewrite) {
        for (const c of cells) {
          map.set(occupancyLayer, c.x, c.y, inst.uid);
          if (c.solid) map.set(collisionLayer, c.x, c.y, 1);
        }
      }
      instances.set(inst.uid, { ...inst, cells });
    }
    nextUid = Math.max(nextUid, saved.nextUid);
  }

  return { define, def, cellsFor, canPlace, place, remove, at, doorOf, footprintBox, list, toJSON, load };
}
