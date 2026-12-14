/**
 * 다층 청크 타일맵. 레이어마다 타입 배열을 쓰고, 청크(기본 16×16)는 처음 쓸 때 만듭니다.
 * 크기를 정하지 않으면(`width: Infinity`) 끝없는 월드가 되고, `createChunkStreamer`로 주변만 올려 둡니다.
 */

export const MAP_FORMAT = 'studio-vault-tilemap';
export const MAP_VERSION = 1;

const ARRAY_TYPES = Object.freeze({ u8: Uint8Array, u16: Uint16Array, i32: Int32Array, f32: Float32Array });

/** 기본 레이어: 지면 타일, 장식 타일, 충돌(0 통과 / 1 막힘), 영맥 세기(0~1), 건물 점유(인스턴스 번호). */
export const DEFAULT_TILE_LAYERS = Object.freeze({ ground: 'u16', decor: 'u16', collision: 'u8', vein: 'f32', occupancy: 'i32' });

/** 런 길이 인코딩: [값, 개수, 값, 개수, …]. 대부분 비어 있는 타일 레이어를 작게 저장합니다. */
export function encodeRuns(array) {
  const out = [];
  for (let i = 0; i < array.length;) {
    const value = array[i];
    let n = 1;
    while (i + n < array.length && Object.is(array[i + n], value)) n += 1;
    out.push(value, n);
    i += n;
  }
  return out;
}

export function decodeRuns(runs, ArrayType, length) {
  const out = new ArrayType(length);
  let o = 0;
  for (let i = 0; i < runs.length; i += 2) {
    out.fill(runs[i], o, o + runs[i + 1]);
    o += runs[i + 1];
  }
  if (o !== length) throw new RangeError(`run-length data covers ${o} of ${length} tiles`);
  return out;
}

/**
 * @param {{width?: number, height?: number, chunkSize?: number, layers?: Record<string, 'u8' | 'u16' | 'i32' | 'f32'>}} [options]
 */
export function createTilemap({ width = Infinity, height = Infinity, chunkSize = 16, layers = DEFAULT_TILE_LAYERS } = {}) {
  if (!(width > 0) || !(height > 0)) throw new RangeError('width and height must be positive (or Infinity)');
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > 256) throw new RangeError('chunkSize must be an integer 1..256');
  for (const [name, type] of Object.entries(layers)) if (!ARRAY_TYPES[type]) throw new RangeError(`layer ${name} has unknown type ${type}`);
  const layerTypes = { ...layers };
  const area = chunkSize * chunkSize;
  /** @type {Map<string, {cx: number, cy: number, data: Record<string, any>, dirty: boolean}>} */
  const chunks = new Map();

  const key = (cx, cy) => `${cx},${cy}`;
  const chunkOf = v => Math.floor(v / chunkSize);
  const inBounds = (x, y) => Number.isInteger(x) && Number.isInteger(y)
    && (width === Infinity ? true : x >= 0 && x < width) && (height === Infinity ? true : y >= 0 && y < height);

  function assertLayer(layer) {
    if (!layerTypes[layer]) throw new RangeError(`Unknown layer ${layer}`);
  }

  function makeChunk(cx, cy) {
    const data = {};
    for (const [name, type] of Object.entries(layerTypes)) data[name] = new ARRAY_TYPES[type](area);
    const chunk = { cx, cy, data, dirty: false };
    chunks.set(key(cx, cy), chunk);
    return chunk;
  }

  const offset = (x, y) => (y - chunkOf(y) * chunkSize) * chunkSize + (x - chunkOf(x) * chunkSize);

  /** 타일 값. 맵 밖이나 아직 없는 청크는 `outside`(기본 0). */
  function get(layer, x, y, outside = 0) {
    assertLayer(layer);
    if (!inBounds(x, y)) return outside;
    const chunk = chunks.get(key(chunkOf(x), chunkOf(y)));
    return chunk ? chunk.data[layer][offset(x, y)] : 0;
  }

  function set(layer, x, y, value) {
    assertLayer(layer);
    if (!inBounds(x, y)) throw new RangeError(`Tile ${x},${y} is outside the map`);
    const cx = chunkOf(x);
    const cy = chunkOf(y);
    const chunk = chunks.get(key(cx, cy)) ?? makeChunk(cx, cy);
    chunk.data[layer][offset(x, y)] = value;
    chunk.dirty = true;
    return value;
  }

  /** 사각형을 한 값으로 채웁니다. */
  function fill(layer, x, y, w, h, value) {
    for (let ty = y; ty < y + h; ty += 1) for (let tx = x; tx < x + w; tx += 1) if (inBounds(tx, ty)) set(layer, tx, ty, value);
  }

  /** 사각형 안 타일마다 `fn(x, y, value)` (없는 청크는 0). */
  function forEachInRect(layer, x, y, w, h, fn) {
    for (let ty = y; ty < y + h; ty += 1) for (let tx = x; tx < x + w; tx += 1) if (inBounds(tx, ty)) fn(tx, ty, get(layer, tx, ty));
  }

  /** 청크 하나를 올립니다(이미 있으면 그대로). `generate(api)`로 처음 내용을 채웁니다. */
  function loadChunk(cx, cy, generate) {
    const existing = chunks.get(key(cx, cy));
    if (existing) return existing;
    const chunk = makeChunk(cx, cy);
    if (generate) {
      const x0 = cx * chunkSize;
      const y0 = cy * chunkSize;
      generate({
        cx, cy, x0, y0, size: chunkSize,
        set: (layer, x, y, value) => { assertLayer(layer); chunk.data[layer][(y - y0) * chunkSize + (x - x0)] = value; },
      });
    }
    chunk.dirty = false;
    return chunk;
  }

  /** 청크를 내립니다. 바뀐 적이 있으면 저장용 데이터를 돌려줍니다. */
  function unloadChunk(cx, cy) {
    const chunk = chunks.get(key(cx, cy));
    if (!chunk) return null;
    chunks.delete(key(cx, cy));
    return chunk.dirty ? serializeChunk(chunk) : null;
  }

  function serializeChunk(chunk) {
    const data = {};
    for (const [name, array] of Object.entries(chunk.data)) data[name] = encodeRuns(array);
    return { cx: chunk.cx, cy: chunk.cy, data };
  }

  function restoreChunk(saved) {
    const chunk = makeChunk(saved.cx, saved.cy);
    for (const [name, runs] of Object.entries(saved.data)) {
      assertLayer(name);
      chunk.data[name] = decodeRuns(runs, ARRAY_TYPES[layerTypes[name]], area);
    }
    chunk.dirty = true;
    return chunk;
  }

  /** JSON 저장. 한 번이라도 쓴 청크만 넣습니다. */
  function toJSON() {
    return {
      format: MAP_FORMAT, version: MAP_VERSION,
      width: width === Infinity ? null : width, height: height === Infinity ? null : height,
      chunkSize, layers: layerTypes,
      chunks: [...chunks.values()].filter(c => c.dirty).sort((a, b) => a.cy - b.cy || a.cx - b.cx).map(serializeChunk),
    };
  }

  return {
    get, set, fill, forEachInRect, inBounds, loadChunk, unloadChunk, restoreChunk, toJSON,
    hasChunk: (cx, cy) => chunks.has(key(cx, cy)),
    chunkKeys: () => [...chunks.keys()],
    chunkOf,
    width, height, chunkSize,
    get layers() { return Object.keys(layerTypes); },
  };
}

/** `toJSON()`으로 저장한 맵을 되살립니다. */
export function restoreTilemap(input) {
  const data = typeof input === 'string' ? JSON.parse(input) : input;
  if (data?.format !== MAP_FORMAT) throw new TypeError('Not a tilemap save');
  if (data.version !== MAP_VERSION) throw new RangeError(`Unsupported tilemap version ${data.version}`);
  const map = createTilemap({ width: data.width ?? Infinity, height: data.height ?? Infinity, chunkSize: data.chunkSize, layers: data.layers });
  for (const chunk of data.chunks) map.restoreChunk(chunk);
  return map;
}

/**
 * 카메라 주변 청크만 올리고 먼 청크는 내립니다. 바뀐 청크는 내릴 때 `store`에 보관했다가 다시 올 때 되살립니다.
 * @param {ReturnType<typeof createTilemap>} map
 * @param {{radius?: number, generate?: (api: any) => void, store?: Map<string, any>}} [options] radius: 청크 단위
 */
export function createChunkStreamer(map, { radius = 2, generate, store = new Map() } = {}) {
  /**
   * @param {number} tileX @param {number} tileY 중심 타일(플레이어·카메라 위치)
   * @returns {{loaded: string[], unloaded: string[]}}
   */
  function update(tileX, tileY) {
    const ccx = map.chunkOf(Math.floor(tileX));
    const ccy = map.chunkOf(Math.floor(tileY));
    const wanted = new Set();
    const loaded = [];
    for (let cy = ccy - radius; cy <= ccy + radius; cy += 1) {
      for (let cx = ccx - radius; cx <= ccx + radius; cx += 1) {
        const x0 = cx * map.chunkSize;
        const y0 = cy * map.chunkSize;
        const last = map.chunkSize - 1;
        if (!map.inBounds(x0, y0) && !map.inBounds(x0 + last, y0 + last) && !map.inBounds(x0 + last, y0) && !map.inBounds(x0, y0 + last)) continue;
        const k = `${cx},${cy}`;
        wanted.add(k);
        if (map.hasChunk(cx, cy)) continue;
        if (store.has(k)) { map.restoreChunk(store.get(k)); store.delete(k); } else map.loadChunk(cx, cy, generate);
        loaded.push(k);
      }
    }
    const unloaded = [];
    for (const k of map.chunkKeys()) {
      if (wanted.has(k)) continue;
      const [cx, cy] = k.split(',').map(Number);
      const saved = map.unloadChunk(cx, cy);
      if (saved) store.set(k, saved);
      unloaded.push(k);
    }
    return { loaded, unloaded };
  }

  return { update, store };
}
