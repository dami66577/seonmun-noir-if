/**
 * 타일 좌표 ↔ 화면 좌표 변환. 탑다운(정사각 격자)과 2.5D 아이소메트릭(2:1 마름모)을 같은 함수 모양으로 씁니다.
 * 화면 좌표는 렌더러의 월드 좌표로 그대로 넘기면 됩니다(카메라 pixelsPerUnit = 1).
 */

/**
 * @param {{kind?: 'topdown' | 'iso', tileWidth?: number, tileHeight?: number}} [options]
 *   iso의 tileWidth·tileHeight는 마름모의 가로·세로 폭(보통 64×32).
 */
export function createProjection({ kind = 'topdown', tileWidth = 32, tileHeight = kind === 'iso' ? tileWidth / 2 : tileWidth } = {}) {
  if (kind !== 'topdown' && kind !== 'iso') throw new RangeError('kind must be topdown or iso');
  if (!(tileWidth > 0) || !(tileHeight > 0)) throw new RangeError('tile size must be positive');
  const hw = tileWidth / 2;
  const hh = tileHeight / 2;

  /** 타일(소수 가능)의 화면 좌표. 정수 타일이면 탑다운은 왼쪽 위, iso는 마름모 위 꼭짓점. */
  function tileToScreen(tx, ty) {
    if (kind === 'iso') return { x: (tx - ty) * hw, y: (tx + ty) * hh };
    return { x: tx * tileWidth, y: ty * tileHeight };
  }

  /** 타일 가운데의 화면 좌표(스프라이트 발밑을 놓을 자리). */
  function tileCenter(tx, ty) {
    return tileToScreen(tx + 0.5, ty + 0.5);
  }

  /** 화면 좌표 → 소수 타일 좌표. */
  function screenToTileExact(x, y) {
    if (kind === 'iso') return { x: (x / hw + y / hh) / 2, y: (y / hh - x / hw) / 2 };
    return { x: x / tileWidth, y: y / tileHeight };
  }

  /** 화면 좌표 → 그 점이 들어 있는 타일(정수). 마우스 선택에 씁니다. */
  function screenToTile(x, y) {
    const t = screenToTileExact(x, y);
    return { x: Math.floor(t.x), y: Math.floor(t.y) };
  }

  /** 타일 외곽 꼭짓점 4개(화면 좌표, 시계 방향). 선택 하이라이트·디버그 격자용. */
  function tileOutline(tx, ty) {
    return [tileToScreen(tx, ty), tileToScreen(tx + 1, ty), tileToScreen(tx + 1, ty + 1), tileToScreen(tx, ty + 1)];
  }

  /**
   * 화면 사각형을 덮는 타일 범위(컬링·청크 스트리밍용). iso는 마름모라 네 꼭짓점을 모두 봅니다.
   * @param {{minX: number, minY: number, maxX: number, maxY: number}} rect
   */
  function visibleTileRange(rect) {
    const corners = [[rect.minX, rect.minY], [rect.maxX, rect.minY], [rect.minX, rect.maxY], [rect.maxX, rect.maxY]]
      .map(([x, y]) => screenToTileExact(x, y));
    return {
      minX: Math.floor(Math.min(...corners.map(c => c.x))) - 1,
      minY: Math.floor(Math.min(...corners.map(c => c.y))) - 1,
      maxX: Math.ceil(Math.max(...corners.map(c => c.x))) + 1,
      maxY: Math.ceil(Math.max(...corners.map(c => c.y))) + 1,
    };
  }

  /** 같은 화면에서 그리는 순서 키(작을수록 먼저). iso는 x+y 대각선 순서입니다. */
  function depth(tx, ty) {
    return kind === 'iso' ? tx + ty : ty;
  }

  return { kind, tileWidth, tileHeight, tileToScreen, tileCenter, screenToTile, screenToTileExact, tileOutline, visibleTileRange, depth };
}

/** @typedef {ReturnType<typeof createProjection>} Projection */
