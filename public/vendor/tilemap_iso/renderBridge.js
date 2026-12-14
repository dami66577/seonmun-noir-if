/**
 * 타일맵을 `vault_web_2d_renderer` 장면에 올립니다. 좌표는 투영(projection)의 화면 좌표라,
 * 카메라는 `pixelsPerUnit: 1`로 만들면 됩니다.
 */

/**
 * 타일 레이어를 장면 스프라이트로 올립니다(보이는 범위만). 0인 타일은 건너뜁니다.
 * @param {import('../vault_web_2d_renderer/scene.js').Scene} scene
 * @param {ReturnType<typeof import('./tilemap.js').createTilemap>} map
 * @param {import('./projection.js').Projection} projection
 * @param {{layer?: string, sceneLayer?: string, rect: {minX: number, minY: number, maxX: number, maxY: number},
 *   tileSprite: (value: number, x: number, y: number) => object | null, idPrefix?: string}} options
 *   rect: 타일 범위(`projection.visibleTileRange(camera.getViewRect())`)
 *   tileSprite: 타일 값 → {texture, frame, color…}. null이면 그리지 않음.
 * @returns {number} 올린 스프라이트 수
 */
export function drawTileLayer(scene, map, projection, { layer = 'ground', sceneLayer = 'ground', rect, tileSprite, idPrefix = `tile:${layer}:` }) {
  let count = 0;
  const iso = projection.kind === 'iso';
  for (let y = rect.minY; y <= rect.maxY; y += 1) {
    for (let x = rect.minX; x <= rect.maxX; x += 1) {
      if (!map.inBounds(x, y)) continue;
      const value = map.get(layer, x, y);
      const id = `${idPrefix}${x},${y}`;
      const look = value ? tileSprite(value, x, y) : null;
      if (!look) { scene.remove(id); continue; }
      const top = projection.tileToScreen(x, y);
      scene.upsert({
        id, layer: sceneLayer,
        // iso: 마름모 위 꼭짓점 기준, 폭 = tileWidth. 탑다운: 왼쪽 위 기준.
        x: top.x, y: top.y,
        width: projection.tileWidth, height: projection.tileHeight,
        anchorX: iso ? 0.5 : 0, anchorY: 0,
        ...look,
      });
      count += 1;
    }
  }
  return count;
}

/**
 * 건물을 actor 레이어에 올립니다. 발자국 아래쪽 가운데를 발밑으로 삼아 캐릭터와 함께 Y-sort됩니다.
 * @param {import('../vault_web_2d_renderer/scene.js').Scene} scene
 * @param {ReturnType<typeof import('./buildings.js').createBuildingPlacer>} placer
 * @param {import('./projection.js').Projection} projection
 * @param {{look?: (instance: any, def: any) => object | null, heightRatio?: number}} [options]
 */
export function drawBuildings(scene, placer, projection, { look, heightRatio = 1.2 } = {}) {
  const ids = new Set();
  for (const inst of placer.list()) {
    const d = placer.def(inst.defId);
    const box = placer.footprintBox(inst);
    const id = `building:${inst.uid}`;
    ids.add(id);
    const extra = look ? look(inst, d) : d.texture ? { texture: d.texture } : { color: '#8b6b4a' };
    if (!extra) continue;
    let foot;
    let width;
    if (projection.kind === 'iso') {
      foot = projection.tileToScreen(box.maxX, box.maxY); // 마름모 맨 아래 꼭짓점
      width = ((box.maxX - box.minX) + (box.maxY - box.minY)) * projection.tileWidth / 2;
    } else {
      foot = projection.tileToScreen((box.minX + box.maxX) / 2, box.maxY);
      width = (box.maxX - box.minX) * projection.tileWidth;
    }
    scene.upsert({ id, layer: 'actor', x: foot.x, y: foot.y, width, height: width * heightRatio, anchorX: 0.5, anchorY: 1, ...extra });
  }
  return ids.size;
}

/**
 * 영맥 히트맵 오버레이(청록→금빛). `vfx` 레이어에 add 블렌드로 올립니다.
 * @returns {number}
 */
export function drawVeinOverlay(scene, map, projection, { rect, layer = 'vein', threshold = 0.05, alpha = 0.45 }) {
  return drawTileLayer(scene, {
    inBounds: map.inBounds,
    get: (l, x, y) => (map.get(layer, x, y) >= threshold ? Math.round(map.get(layer, x, y) * 1000) : 0),
  }, projection, {
    layer, sceneLayer: 'vfx', rect, idPrefix: 'vein:',
    tileSprite: v => {
      const t = v / 1000;
      const r = Math.round(40 + 215 * t); const g = Math.round(200 + 20 * t); const b = Math.round(220 - 150 * t);
      return { color: `rgb(${r}, ${g}, ${b})`, alpha: alpha * t, blend: 'add' };
    },
  });
}
