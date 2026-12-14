/**
 * 선문야사: 흑야 IF — 2.5D 아이소메트릭 야간 항구 도시 지도 엔진
 * - studio-vault `vendor/tilemap_iso` (createTilemap, createProjection, autotileRegion, BLOB47_MASKS) 기반
 * - 드래그 패닝 · 줌 · 아이소↔탑다운 전환 · 구역 건물 클릭 선택 · 실시간 항로 이동 · 세관 불시검문 경광등
 */
import {
  BLOB47_MASKS,
  DIR_BITS,
  autotileRegion,
  createProjection,
  createTilemap,
} from '/vendor/tilemap_iso/index.js';

const MAP_W = 30;
const MAP_H = 22;
const T = Object.freeze({ WATER: 1, LAND: 2, DOCK: 3, ROAD: 4 });

function shadeHex(hex, k) {
  const clean = String(hex || '#888888').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c + (k > 0 ? (255 - c) * k : c * k))));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function buildHarborTilemap(districts) {
  const map = createTilemap({ width: MAP_W, height: MAP_H, chunkSize: 16 });
  map.fill('ground', 0, 0, MAP_W, MAP_H, T.WATER);

  // 서측 백도 상회권 대지
  for (let y = 1; y <= 20; y += 1) {
    for (let x = 1; x <= 11; x += 1) {
      if (x + (y > 13 ? 0 : 1) <= 12) map.set('ground', x, y, T.LAND);
    }
  }
  // 동측 흑도 방파권 대지
  for (let y = 2; y <= 20; y += 1) {
    for (let x = 20; x <= 28; x += 1) {
      map.set('ground', x, y, T.LAND);
    }
  }
  // 북측 중립 성지 섬 (화후 양과자점 & 백약의원)
  for (let y = 3; y <= 8; y += 1) {
    for (let x = 14; x <= 19; x += 1) {
      map.set('ground', x, y, T.LAND);
    }
  }
  // 중앙 제0부두 한빙보세창고 인공섬
  for (let y = 9; y <= 13; y += 1) {
    for (let x = 12; x <= 17; x += 1) {
      map.set('ground', x, y, T.DOCK);
    }
  }
  // 남측 은행가 연결 지대
  for (let y = 16; y <= 20; y += 1) {
    for (let x = 11; x <= 20; x += 1) {
      map.set('ground', x, y, T.LAND);
    }
  }

  // 부두 목재 잔교 & 도로망
  for (let x = 4; x <= 25; x += 1) map.set('ground', x, 11, T.ROAD);
  for (let y = 3; y <= 18; y += 1) map.set('ground', 15, y, T.ROAD);
  for (let y = 4; y <= 18; y += 1) map.set('ground', 7, y, T.ROAD);
  for (let y = 4; y <= 18; y += 1) map.set('ground', 23, y, T.ROAD);

  // 각 구역 부지 평탄화
  for (const d of districts) {
    for (let dy = 0; dy < (d.tileH || 2); dy += 1) {
      for (let dx = 0; dx < (d.tileW || 3); dx += 1) {
        const tx = (d.tileX || 10) + dx;
        const ty = (d.tileY || 10) + dy;
        if (map.inBounds(tx, ty)) map.set('ground', tx, ty, d.id === 'hanbing' ? T.DOCK : T.LAND);
      }
    }
  }

  // 47-타일 오토타일 계산 (수변 경계/도로 테두리 — rect 필수!)
  autotileRegion(map, {
    source: 'ground',
    target: 'decor',
    terrain: T.WATER,
    baseTile: 100,
    rect: { x: 0, y: 0, width: MAP_W, height: MAP_H },
  });
  return map;
}

export function mountHarborMap(canvas, { districts, onSelectDistrict }) {
  const ctx = canvas.getContext('2d');
  const map = buildHarborTilemap(districts);
  let iso = true;
  let proj = createProjection({ kind: 'iso', tileWidth: 46, tileHeight: 23 });
  let cam = { x: 0, y: 0, zoom: 1.0 };
  let hoverDistId = null;
  let rafId = null;
  let destroyed = false;

  let currentData = {
    state: null,
    selectedDistrictId: 'hanbing',
  };

  function centerCamera() {
    const c = proj.tileCenter(MAP_W / 2, MAP_H / 2);
    cam.x = c.x;
    cam.y = c.y;
  }
  centerCamera();

  function getSize() {
    const rect = canvas.getBoundingClientRect();
    return { w: Math.max(300, rect.width || 640), h: Math.max(240, rect.height || 400) };
  }

  const toCanvas = (sx, sy, w, h) => ({
    x: (sx - cam.x) * cam.zoom + w / 2,
    y: (sy - cam.y) * cam.zoom + h / 2,
  });
  const fromCanvas = (cx, cy, w, h) => ({
    x: (cx - w / 2) / cam.zoom + cam.x,
    y: (cy - h / 2) / cam.zoom + cam.y,
  });

  function hitTestDistrict(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const world = fromCanvas(cx, cy, rect.width, rect.height);
    const tile = proj.screenToTile(world.x, world.y);

    // 1. 타일 히트박스 우선 체크 (지붕 높이 감안해 위쪽 1타일 여유)
    for (const d of districts) {
      const tx = d.tileX || 0;
      const ty = d.tileY || 0;
      const tw = d.tileW || 3;
      const th = d.tileH || 2;
      if (tile.x >= tx - 1 && tile.x <= tx + tw && tile.y >= ty - 1 && tile.y <= ty + th) {
        return d.id;
      }
    }
    // 2. 가장 가까운 건물 중심 (클릭 편의성)
    let bestId = null;
    let bestDist = 42;
    for (const d of districts) {
      const sc = proj.tileToScreen((d.tileX || 0) + (d.tileW || 3) / 2, (d.tileY || 0) + (d.tileH || 2) / 2);
      const pt = toCanvas(sc.x, sc.y - (iso ? 16 : 0), rect.width, rect.height);
      const dist = Math.hypot(pt.x - cx, pt.y - cy);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = d.id;
      }
    }
    return bestId;
  }

  function poly(points, w, h, fill, stroke, lw = 1) {
    ctx.beginPath();
    points.forEach((p, i) => {
      const c = toCanvas(p.x, p.y, w, h);
      if (i === 0) ctx.moveTo(c.x, c.y);
      else ctx.lineTo(c.x, c.y);
    });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }

  let lastFrameAt = 0;
  let lastInteractAt = performance.now();

  function markInteract() {
    lastInteractAt = performance.now();
  }

  function drawFrame(ts) {
    if (destroyed) return;
    // 상호작용 중/직후 350ms는 60fps, 정지 상태에서는 10fps(100ms) 절전 렌더로 모바일 배터리·CPU 80%+ 절감
    const isActive = dragging || (ts - lastInteractAt < 350);
    if (!isActive && ts - lastFrameAt < 100) {
      if (!document.hidden) rafId = requestAnimationFrame(drawFrame);
      else rafId = null;
      return;
    }
    lastFrameAt = ts;
    const { w, h } = getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 심야 항구 바탕 그라데이션
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#07111a');
    bgGrad.addColorStop(1, '#0d1c29');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 보이는 타일 범위 컬링 & 깊이 정렬
    const a = fromCanvas(0, 0, w, h);
    const b = fromCanvas(w, h, w, h);
    const vr = proj.visibleTileRange({
      minX: Math.min(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxX: Math.max(a.x, b.x),
      maxY: Math.max(a.y, b.y),
    });

    const tiles = [];
    for (let y = Math.max(0, vr.minY); y <= Math.min(MAP_H - 1, vr.maxY); y += 1) {
      for (let x = Math.max(0, vr.minX); x <= Math.min(MAP_W - 1, vr.maxX); x += 1) {
        tiles.push([x, y]);
      }
    }
    tiles.sort((p, q) => proj.depth(p[0], p[1]) - proj.depth(q[0], q[1]));

    const wavePhase = ts * 0.002;
    for (const [x, y] of tiles) {
      const g = map.get('ground', x, y);
      const o = proj.tileOutline(x, y);
      let fill = '#0c1f30';
      let stroke = 'rgba(255,255,255,0.03)';
      if (g === T.WATER) {
        const shimmer = ((x * 7 + y * 13) % 5 === 0) ? 0.04 * Math.sin(wavePhase + x + y) : 0;
        fill = shimmer > 0.02 ? '#112c42' : '#0b1e2e';
        stroke = null;
      } else if (g === T.LAND) {
        fill = x < 13 ? '#1a2733' : x > 18 ? '#241b24' : '#24221c';
      } else if (g === T.DOCK) {
        fill = '#342c24';
        stroke = 'rgba(234,176,77,0.16)';
      } else if (g === T.ROAD) {
        fill = '#2e3842';
        stroke = 'rgba(255,255,255,0.06)';
      }
      poly(o, w, h, fill, stroke, 0.8);

      // 오토타일 수변 해안선 강조
      if (g === T.WATER) {
        const dec = map.get('decor', x, y);
        if (dec >= 100) {
          const mask = BLOB47_MASKS[dec % 100] || 0;
          const edges = [[DIR_BITS.N, 0, 1], [DIR_BITS.E, 1, 2], [DIR_BITS.S, 2, 3], [DIR_BITS.W, 3, 0]];
          ctx.strokeStyle = 'rgba(130, 198, 224, 0.35)';
          ctx.lineWidth = Math.max(1, 1.8 * cam.zoom);
          for (const [bit, i1, i2] of edges) {
            if (mask & bit) continue;
            const p1 = toCanvas(o[i1].x, o[i1].y, w, h);
            const p2 = toCanvas(o[i2].x, o[i2].y, w, h);
            ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
          }
        }
      }
    }

    const st = currentData.state;
    const me = st?.me;
    const travel = me?.travel;

    // 이동 중 해상 항로 점선 + 이동 마커
    if (travel) {
      const fromD = districts.find((d) => d.id === travel.fromId);
      const toD = districts.find((d) => d.id === travel.toId);
      if (fromD && toD) {
        const s1 = proj.tileToScreen(fromD.tileX + fromD.tileW / 2, fromD.tileY + fromD.tileH / 2);
        const s2 = proj.tileToScreen(toD.tileX + toD.tileW / 2, toD.tileY + toD.tileH / 2);
        const c1 = toCanvas(s1.x, s1.y - 10, w, h);
        const c2 = toCanvas(s2.x, s2.y - 10, w, h);
        ctx.save();
        ctx.strokeStyle = '#43c5b7';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([7, 5]);
        ctx.beginPath(); ctx.moveTo(c1.x, c1.y); ctx.lineTo(c2.x, c2.y); ctx.stroke();
        const prog = Math.max(0, Math.min(1, (Date.now() - travel.startedAt) / Math.max(1, travel.arriveAt - travel.startedAt)));
        const mx = c1.x + (c2.x - c1.x) * prog;
        const my = c1.y + (c2.y - c1.y) * prog;
        ctx.setLineDash([]);
        ctx.fillStyle = '#43c5b7';
        ctx.beginPath(); ctx.arc(mx, my, 6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        ctx.restore();
      }
    }

    // 10개 구역 2.5D 입체 건물 깊이 순 렌더링
    const sortedDistricts = [...districts].sort(
      (a1, b1) => proj.depth(a1.tileX + a1.tileW / 2, a1.tileY + a1.tileH / 2) - proj.depth(b1.tileX + b1.tileW / 2, b1.tileY + b1.tileH / 2)
    );

    const pulse = (Math.sin(ts * 0.006) + 1) / 2;

    for (const d of sortedDistricts) {
      const ds = st?.districts?.[d.id];
      const isSelected = currentData.selectedDistrictId === d.id;
      const isHover = hoverDistId === d.id;
      const isHere = !travel && me?.currentDistrictId === d.id;
      const isCustoms = ds?.customsAlert || st?.market?.customsDistrictId === d.id;
      const isTurf = st?.noir?.turfWar?.districtId === d.id;
      const isRally = st?.noir?.rallyDistrict?.baek === d.id || st?.noir?.rallyDistrict?.heuk === d.id;
      const hereCount = (st?.roster || []).filter((u) => u.currentDistrictId === d.id).length;

      const ownerColor = d.isSanctuary
        ? '#eab04d'
        : ds?.owner === 'baek'
          ? '#4da6de'
          : ds?.owner === 'heuk'
            ? '#e05876'
            : '#eab04d';

      const bHeight = iso ? (d.id === 'hanbing' ? 28 : 20) : 0;
      for (let dy = 0; dy < d.tileH; dy += 1) {
        for (let dx = 0; dx < d.tileW; dx += 1) {
          const o = proj.tileOutline(d.tileX + dx, d.tileY + dy);
          if (iso) {
            const up = o.map((p) => ({ x: p.x, y: p.y - bHeight }));
            poly([o[1], o[2], up[2], up[1]], w, h, shadeHex(d.roofColor, -0.45), 'rgba(0,0,0,0.35)', 0.8);
            poly([o[2], o[3], up[3], up[2]], w, h, shadeHex(d.roofColor, -0.6), 'rgba(0,0,0,0.35)', 0.8);
            poly(up, w, h, shadeHex(d.roofColor, isSelected ? 0.12 : -0.1), isSelected ? '#fff' : ownerColor, isSelected ? 1.8 : 1);
            // 건물 창문 불빛
            const winC = toCanvas((o[1].x + o[2].x) / 2, (o[1].y + o[2].y) / 2 - bHeight * 0.5, w, h);
            ctx.fillStyle = 'rgba(255, 224, 150, 0.72)';
            ctx.fillRect(winC.x - 2 * cam.zoom, winC.y - 2 * cam.zoom, 3.5 * cam.zoom, 3.5 * cam.zoom);
          } else {
            poly(o, w, h, d.roofColor, isSelected ? '#fff' : ownerColor, isSelected ? 2 : 1);
          }
        }
      }

      const center = proj.tileToScreen(d.tileX + d.tileW / 2, d.tileY + d.tileH / 2);
      const labelPos = toCanvas(center.x, center.y - bHeight - 10, w, h);

      // 심야 항쟁 붉은 펄스 네온 링
      if (isTurf) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 72, 66, ${0.55 + pulse * 0.45})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(labelPos.x, labelPos.y + 14, (24 + pulse * 14) * cam.zoom, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 불시검문 세관 경광등 링
      if (isCustoms) {
        ctx.save();
        ctx.strokeStyle = `rgba(220, 81, 70, ${0.4 + pulse * 0.6})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(labelPos.x, labelPos.y + 14, (18 + pulse * 10) * cam.zoom, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 내 현재 위치 링
      if (isHere) {
        ctx.save();
        ctx.strokeStyle = '#43c5b7';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(labelPos.x, labelPos.y + 14, 16 * cam.zoom, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 구역 명패
      const tag = `${isTurf ? '🔥항쟁 ' : ''}${d.shortName}${hereCount ? ` (${hereCount})` : ''}${isRally ? ' 👑' : ''}${isCustoms ? ' 🚨' : ''}${isHere ? ' ★' : ''}`;
      ctx.font = `700 ${Math.max(10, Math.round(11.5 * Math.min(1.2, cam.zoom)))}px "Noto Sans KR", sans-serif`;
      const tw = ctx.measureText(tag).width + 12;
      const th = 20;
      ctx.fillStyle = isSelected || isHover ? 'rgba(18, 28, 38, 0.96)' : 'rgba(11, 18, 24, 0.84)';
      ctx.strokeStyle = isSelected ? '#eab04d' : ownerColor;
      ctx.lineWidth = isSelected ? 1.8 : 1;
      ctx.beginPath();
      ctx.roundRect(labelPos.x - tw / 2, labelPos.y - th / 2, tw, th, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f3f6f8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, labelPos.x, labelPos.y + 0.5);
    }

    // 야간 항구 느와르 대각선 빗줄기 오버레이 (28줄 초경량)
    ctx.save();
    ctx.strokeStyle = st?.noir?.turfWar ? 'rgba(255, 165, 150, 0.16)' : 'rgba(164, 210, 232, 0.14)';
    ctx.lineWidth = 1;
    const rainShift = (ts * 0.24) % h;
    ctx.beginPath();
    for (let i = 0; i < 28; i += 1) {
      const rx = ((i * 97 + ts * 0.05) % (w + 40)) - 20;
      const ry = (i * 53 + rainShift) % h;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 5, ry + 16);
    }
    ctx.stroke();
    ctx.restore();

    if (!document.hidden) {
      rafId = requestAnimationFrame(drawFrame);
    } else {
      rafId = null;
    }
  }

  function startLoop() {
    if (!rafId && !destroyed && !document.hidden) {
      rafId = requestAnimationFrame(drawFrame);
    }
  }

  // 마우스/터치 패닝 + 클릭 판정
  let dragging = false;
  let moved = false;
  let lastX = 0;
  let lastY = 0;

  const onPointerDown = (e) => {
    markInteract();
    dragging = true;
    moved = false;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (dragging) {
      markInteract();
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      cam.x -= dx / cam.zoom;
      cam.y -= dy / cam.zoom;
      lastX = e.clientX;
      lastY = e.clientY;
    } else {
      const hit = hitTestDistrict(e.clientX, e.clientY);
      hoverDistId = hit;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    }
  };
  const onPointerUp = (e) => {
    if (!dragging) return;
    dragging = false;
    if (!moved) {
      const hit = hitTestDistrict(e.clientX, e.clientY);
      if (hit && onSelectDistrict) onSelectDistrict(hit);
    }
  };
  const onWheel = (e) => {
    e.preventDefault();
    markInteract();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    cam.zoom = Math.max(0.6, Math.min(2.0, cam.zoom * factor));
  };
  const onVis = () => {
    if (!document.hidden) startLoop();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('visibilitychange', onVis);

  startLoop();

  return {
    update(next) {
      markInteract();
      currentData = { ...currentData, ...next };
      startLoop();
    },
    toggleProjection() {
      markInteract();
      iso = !iso;
      proj = createProjection(iso ? { kind: 'iso', tileWidth: 46, tileHeight: 23 } : { kind: 'topdown', tileWidth: 26 });
      centerCamera();
      return iso;
    },
    zoomBy(mult) {
      markInteract();
      cam.zoom = Math.max(0.6, Math.min(2.0, cam.zoom * mult));
    },
    resetView() {
      cam.zoom = 1.0;
      centerCamera();
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      document.removeEventListener('visibilitychange', onVis);
    },
  };
}
