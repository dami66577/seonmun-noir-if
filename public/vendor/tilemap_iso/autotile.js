/**
 * 47-타일 오토타일(블롭 방식). 이웃 8칸 중 같은 지형인 칸으로 비트마스크를 만들고,
 * 모서리는 맞닿은 두 변이 모두 같을 때만 셉니다. 그러면 256가지가 47가지로 줄어듭니다.
 *
 * 비트: N=1, NE=2, E=4, SE=8, S=16, SW=32, W=64, NW=128
 */

export const DIR_BITS = Object.freeze({ N: 1, NE: 2, E: 4, SE: 8, S: 16, SW: 32, W: 64, NW: 128 });
const NEIGHBORS = Object.freeze([
  [0, -1, 1], [1, -1, 2], [1, 0, 4], [1, 1, 8], [0, 1, 16], [-1, 1, 32], [-1, 0, 64], [-1, -1, 128],
]);

/** 모서리 비트를 맞닿은 두 변이 있을 때만 남깁니다. */
export function reduceBlobMask(mask) {
  let m = mask & 0xff;
  if (!(m & 1 && m & 4)) m &= ~2;
  if (!(m & 4 && m & 16)) m &= ~8;
  if (!(m & 16 && m & 64)) m &= ~32;
  if (!(m & 64 && m & 1)) m &= ~128;
  return m;
}

/** 47개 축약 마스크(오름차순). 타일셋을 이 순서로 그리면 인덱스가 곧 프레임 번호입니다. */
export const BLOB47_MASKS = Object.freeze([...new Set(Array.from({ length: 256 }, (_, m) => reduceBlobMask(m)))].sort((a, b) => a - b));

const INDEX = new Map(BLOB47_MASKS.map((m, i) => [m, i]));

/** 아무 8비트 마스크 → 0~46 타일 번호. */
export function blobIndex(mask) {
  return INDEX.get(reduceBlobMask(mask));
}

/**
 * 한 칸의 이웃 마스크.
 * @param {(x: number, y: number) => boolean} isSame 이웃이 같은 지형인지
 */
export function neighborMask(x, y, isSame) {
  let mask = 0;
  for (const [dx, dy, bit] of NEIGHBORS) if (isSame(x + dx, y + dy)) mask |= bit;
  return mask;
}

/**
 * 사각형 영역을 오토타일합니다. `source` 레이어에서 `terrain` 값인 칸에 대해 `target` 레이어에 `baseTile + 0~46`을 씁니다.
 * 바뀐 칸 주변 한 칸까지 함께 다시 계산하려면 영역을 1칸 넓혀서 부르세요.
 * @param {ReturnType<typeof import('./tilemap.js').createTilemap>} map
 * @param {{source: string, target: string, terrain: number, baseTile: number, rect: {x: number, y: number, width: number, height: number},
 *   edgeIsSame?: boolean, matches?: (value: number) => boolean}} options
 *   edgeIsSame: 맵 밖을 같은 지형으로 볼지(기본 true, 맵 가장자리에 테두리가 안 생김)
 */
export function autotileRegion(map, { source, target, terrain, baseTile, rect, edgeIsSame = true, matches }) {
  const same = matches ?? (v => v === terrain);
  const isSame = (x, y) => (map.inBounds(x, y) ? same(map.get(source, x, y)) : edgeIsSame);
  let written = 0;
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      if (!map.inBounds(x, y) || !same(map.get(source, x, y))) continue;
      map.set(target, x, y, baseTile + blobIndex(neighborMask(x, y, isSame)));
      written += 1;
    }
  }
  return written;
}
