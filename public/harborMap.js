/**
 * 선문야사: 흑야 IF — V6.2 2:1 아이소메트릭 도트 야간 항구 지도 엔진
 * - 640×360 3×3 Domino Reforge 도트 마스터(/assets/pixel/harbor_master_640x360.png) 기반
 * - imageSmoothingEnabled=false 로 정수형 도트 선명도 보존 + 흑야/원화 조명 전환
 * - 10개 구역 랜드마크 인터랙티브 핀 · 드래그 패닝 · 줌 · 실시간 해상 항로 · 세관 경광등 · 심야 항쟁 펄스 · 빗줄기
 */

const MASTER_W = 640;
const MASTER_H = 360;
const MASTER_SRC = '/assets/pixel/harbor_master_640x360.png';

/** 640×360 도트 마스터의 실제 건축 랜드마크 좌표 (서·북·중앙·동·남동 10개 구역 정밀 매핑) */
const DISTRICT_PINS = Object.freeze({
  cheongsong:    { x: 78,  y: 86,  boxW: 66, boxH: 48 }, // 북서 붉은 벽돌 법조관
  jeogyeom:      { x: 148, y: 138, boxW: 68, boxH: 52 }, // 서측 아케이드 제당관
  okcheonggu:    { x: 64,  y: 206, boxW: 60, boxH: 44 }, // 서남 수변 상가·은행가
  unmu:          { x: 206, y: 294, boxW: 78, boxH: 48 }, // 목재 잔교 & 화물 목선
  hwahu_bakery:  { x: 312, y: 72,  boxW: 112, boxH: 58 }, // 북측 성지 섬 (양과자점 & 백약의원)
  hanbing:       { x: 318, y: 202, boxW: 120, boxH: 66 }, // 중앙 제0부두 한빙보세창고
  heugyeomak:    { x: 528, y: 102, boxW: 94, boxH: 56 }, // 동북 붉은 철제 밀수창고
  hyeollyeontaek:{ x: 594, y: 162, boxW: 70, boxH: 52 }, // 동측 철문 적재소 & 요정 입구
  nakhagu:       { x: 554, y: 242, boxW: 74, boxH: 52 }, // 남동 석조 증권·경매장 & 전당포
  yumyeong:      { x: 466, y: 292, boxW: 76, boxH: 52 }, // 유명골목 약국·홍등 국수집·주점
});

/** 흑야 조명 모드에서 은은하게 점등되는 창문·등불 도트 광원 좌표 (640×360 기준) */
const WARM_GLOWS = Object.freeze([
  // 북측 성지: 화후 양과자점 오븐/차양 & 백약의원
  { x: 214, y: 56, r: 16, c: '255, 168, 76', a: 0.42 },
  { x: 248, y: 56, r: 18, c: '255, 206, 120', a: 0.36 },
  { x: 372, y: 46, r: 18, c: '255, 214, 140', a: 0.30 },
  // 중앙 한빙보세창고 아치 창문 & 잔교 선박 등불
  { x: 248, y: 222, r: 22, c: '255, 198, 108', a: 0.34 },
  { x: 318, y: 220, r: 24, c: '255, 198, 108', a: 0.28 },
  { x: 356, y: 196, r: 20, c: '255, 198, 108', a: 0.26 },
  { x: 238, y: 296, r: 18, c: '255, 180, 96', a: 0.34 },
  // 서측 백도 아케이드 창문
  { x: 90,  y: 86,  r: 16, c: '255, 212, 138', a: 0.26 },
  { x: 136, y: 140, r: 20, c: '255, 212, 138', a: 0.28 },
  { x: 18,  y: 190, r: 16, c: '140, 224, 214', a: 0.24 },
  // 동측 흑도 밀수창고 붉은 등불
  { x: 522, y: 120, r: 24, c: '255, 96, 82', a: 0.34 },
  { x: 598, y: 168, r: 22, c: '255, 148, 86', a: 0.30 },
  // 남동 유명골목·낙하가 홍등 & 약국·증권사 쇼윈도
  { x: 438, y: 316, r: 20, c: '180, 236, 170', a: 0.30 },
  { x: 486, y: 274, r: 26, c: '255, 148, 66', a: 0.56 },
  { x: 498, y: 292, r: 22, c: '255, 118, 64', a: 0.50 },
  { x: 538, y: 254, r: 22, c: '255, 214, 136', a: 0.32 },
  { x: 584, y: 232, r: 20, c: '255, 176, 88', a: 0.36 },
]);

export function mountHarborMap(canvas, { districts, onSelectDistrict }) {
  const ctx = canvas.getContext('2d');
  let nightMode = true;
  let cam = { x: MASTER_W / 2, y: MASTER_H / 2, zoom: 1.0 };
  let hoverDistId = null;
  let rafId = null;
  let destroyed = false;

  let currentData = {
    state: null,
    selectedDistrictId: 'hanbing',
  };

  // 도트 마스터 이미지 비동기 로드
  const masterImg = new Image();
  let masterReady = false;
  masterImg.decoding = 'async';
  masterImg.onload = () => {
    masterReady = true;
    markInteract();
    startLoop();
  };
  masterImg.src = MASTER_SRC;

  function getSize() {
    const rect = canvas.getBoundingClientRect();
    return { w: Math.max(280, rect.width || 640), h: Math.max(180, rect.height || 220) };
  }

  /** 캔버스 크기에 맞춰 640×360 마스터가 빈틈없이 또렷하게 채워지는 기본 배율 (모바일은 좌우 끝 구역 짤림 방지) */
  function getBaseScale(w, h) {
    if (w < 540) return Math.min(w / MASTER_W, h / MASTER_H);
    return Math.max(w / MASTER_W, h / MASTER_H);
  }

  function clampCam(w, h) {
    const scale = getBaseScale(w, h) * cam.zoom;
    const halfViewW = w / (2 * scale);
    const halfViewH = h / (2 * scale);
    const minX = Math.min(MASTER_W / 2, halfViewW - 24);
    const maxX = Math.max(MASTER_W / 2, MASTER_W - halfViewW + 24);
    const minY = Math.min(MASTER_H / 2, halfViewH - 20);
    const maxY = Math.max(MASTER_H / 2, MASTER_H - halfViewH + 20);
    cam.x = Math.max(minX, Math.min(maxX, cam.x));
    cam.y = Math.max(minY, Math.min(maxY, cam.y));
  }

  function toCanvas(mx, my, w, h) {
    const scale = getBaseScale(w, h) * cam.zoom;
    return {
      x: (mx - cam.x) * scale + w / 2,
      y: (my - cam.y) * scale + h / 2,
    };
  }

  function fromCanvas(cx, cy, w, h) {
    const scale = getBaseScale(w, h) * cam.zoom;
    return {
      x: (cx - w / 2) / scale + cam.x,
      y: (cy - h / 2) / scale + cam.y,
    };
  }

  function getPin(d) {
    return DISTRICT_PINS[d.id] || { x: (d.x / 100) * MASTER_W, y: (d.y / 100) * MASTER_H, boxW: 64, boxH: 44 };
  }

  // 최근 프레임에 그려진 명패 히트박스 캐시 (이름표 직접 클릭 지원)
  let labelRects = [];

  function hitTestDistrict(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;

    // 1. 구역 명패 클릭 우선
    for (let i = labelRects.length - 1; i >= 0; i -= 1) {
      const r = labelRects[i];
      if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
        return r.id;
      }
    }

    // 2. 도트 건물 랜드마크 히트박스
    const m = fromCanvas(cx, cy, rect.width, rect.height);
    let bestId = null;
    let bestDist = 42;
    for (const d of districts) {
      const pin = getPin(d);
      const dist = Math.hypot(m.x - pin.x, m.y - pin.y);
      if (Math.abs(m.x - pin.x) <= pin.boxW * 0.55 && Math.abs(m.y - pin.y) <= pin.boxH * 0.55) {
        if (dist < bestDist + 20) {
          bestDist = dist;
          bestId = d.id;
        }
      } else if (dist < bestDist) {
        bestDist = dist;
        bestId = d.id;
      }
    }
    return bestId;
  }

  let lastFrameAt = 0;
  let lastInteractAt = performance.now();
  function markInteract() {
    lastInteractAt = performance.now();
  }

  function drawPixelBrackets(cx, cy, bw, bh, color, lineW = 2) {
    const len = Math.max(6, Math.min(12, Math.round(bw * 0.22)));
    const x0 = Math.round(cx - bw / 2);
    const y0 = Math.round(cy - bh / 2);
    const x1 = Math.round(cx + bw / 2);
    const y1 = Math.round(cy + bh / 2);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    // 좌상
    ctx.moveTo(x0, y0 + len); ctx.lineTo(x0, y0); ctx.lineTo(x0 + len, y0);
    // 우상
    ctx.moveTo(x1 - len, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + len);
    // 우하
    ctx.moveTo(x1, y1 - len); ctx.lineTo(x1, y1); ctx.lineTo(x1 - len, y1);
    // 좌하
    ctx.moveTo(x0 + len, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - len);
    ctx.stroke();
    ctx.restore();
  }

  function drawFrame(ts) {
    if (destroyed) return;
    const isActive = dragging || (ts - lastInteractAt < 400);
    if (!isActive && ts - lastFrameAt < 90) {
      if (!document.hidden) rafId = requestAnimationFrame(drawFrame);
      else rafId = null;
      return;
    }
    lastFrameAt = ts;

    const { w, h } = getSize();
    clampCam(w, h);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#09141d';
    ctx.fillRect(0, 0, w, h);

    const scale = getBaseScale(w, h) * cam.zoom;
    const topLeft = toCanvas(0, 0, w, h);
    const drawW = MASTER_W * scale;
    const drawH = MASTER_H * scale;

    const st = currentData.state;
    const me = st?.me;
    const travel = me?.travel;
    const isCurfew = Boolean(st?.noir?.curfew?.active);
    const hasTurfWar = Boolean(st?.noir?.turfWar);

    // 1. V6.2 640×360 도트 마스터 선명 렌더링 (보간 OFF!)
    if (masterReady) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        masterImg,
        Math.round(topLeft.x),
        Math.round(topLeft.y),
        Math.round(drawW),
        Math.round(drawH),
      );
      ctx.restore();
    } else {
      ctx.fillStyle = '#0f202c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#9db4c4';
      ctx.font = '600 13px "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('선문항구 도트 마스터 불러오는 중...', w / 2, h / 2);
    }

    // 2. 흑야(야간) 느와르 동적 조명 레이어 (주간 원화 모드에서는 생략해 원화 픽셀 감상 가능)
    if (nightMode && masterReady) {
      ctx.save();
      // 깊은 흑야 네이비·청록 그레이딩 (통금/항쟁 시 더 극적)
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = hasTurfWar
        ? 'rgba(72, 68, 102, 0.56)'
        : isCurfew
          ? 'rgba(46, 66, 102, 0.62)'
          : 'rgba(66, 92, 126, 0.50)';
      ctx.fillRect(0, 0, w, h);

      // 따뜻한 창문·등불 가산 글로우 (미세 깜박임)
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < WARM_GLOWS.length; i += 1) {
        const g = WARM_GLOWS[i];
        const pt = toCanvas(g.x, g.y, w, h);
        const rad = g.r * scale;
        const flicker = 0.88 + 0.12 * Math.sin(ts * 0.0032 + i * 1.7);
        const grad = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, rad);
        grad.addColorStop(0, `rgba(${g.c}, ${(g.a * flicker).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(${g.c}, ${(g.a * 0.35 * flicker).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${g.c}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }

      // 제0부두 한빙보세창고 탐조등(서치라이트) 스윕 빔
      const origin = toCanvas(318, 198, w, h);
      const beamAngle = Math.sin(ts * 0.00055) * 1.25 - Math.PI * 0.42;
      const beamLen = 210 * scale;
      const spread = 0.24;
      const bGrad = ctx.createRadialGradient(origin.x, origin.y, 4, origin.x, origin.y, beamLen);
      bGrad.addColorStop(0, isCurfew ? 'rgba(255, 190, 140, 0.24)' : 'rgba(170, 224, 245, 0.16)');
      bGrad.addColorStop(1, 'rgba(170, 224, 245, 0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.moveTo(origin.x, origin.y);
      ctx.arc(origin.x, origin.y, beamLen, beamAngle - spread, beamAngle + spread);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 가장자리 느와르 비네트
      ctx.save();
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.32, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(4, 10, 16, 0.46)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 3. 실시간 이동 해상 항로 점선 + 선박 마커
    if (travel) {
      const fromD = districts.find((d) => d.id === travel.fromId);
      const toD = districts.find((d) => d.id === travel.toId);
      if (fromD && toD) {
        const p1 = getPin(fromD);
        const p2 = getPin(toD);
        const c1 = toCanvas(p1.x, p1.y, w, h);
        const c2 = toCanvas(p2.x, p2.y, w, h);
        ctx.save();
        ctx.strokeStyle = '#5eead4';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([7, 5]);
        ctx.lineDashOffset = -(ts * 0.03);
        ctx.beginPath();
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.stroke();

        const prog = Math.max(0, Math.min(1, (Date.now() - travel.startedAt) / Math.max(1, travel.arriveAt - travel.startedAt)));
        const mx = c1.x + (c2.x - c1.x) * prog;
        const my = c1.y + (c2.y - c1.y) * prog;
        ctx.setLineDash([]);
        ctx.fillStyle = '#2dd4bf';
        ctx.beginPath();
        ctx.arc(mx, my, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 4. 10개 구역 랜드마크 핀 · 진영 링 · 경광등 · 항쟁 펄스 · 고가독성 명패
    const pulse = (Math.sin(ts * 0.006) + 1) / 2;
    labelRects = [];

    for (const d of districts) {
      const ds = st?.districts?.[d.id];
      const pin = getPin(d);
      const pos = toCanvas(pin.x, pin.y, w, h);
      const isSelected = currentData.selectedDistrictId === d.id;
      const isHover = hoverDistId === d.id;
      const isHere = !travel && me?.currentDistrictId === d.id;
      const isCustoms = ds?.customsAlert || st?.market?.customsDistrictId === d.id;
      const isTurf = st?.noir?.turfWar?.districtId === d.id;
      const isRally = st?.noir?.rallyDistrict?.baek === d.id || st?.noir?.rallyDistrict?.heuk === d.id;
      const hereCount = (st?.roster || []).filter((u) => u.currentDistrictId === d.id).length;
      const hereNpcCount = (st?.noir?.npcs || []).filter((n) => n.districtId === d.id && (n.status || 'active') === 'active').length;

      const ownerColor = d.isSanctuary
        ? '#eab04d'
        : ds?.owner === 'baek'
          ? '#4da6de'
          : ds?.owner === 'heuk'
            ? '#e05876'
            : '#eab04d';

      // 선택/호버 시 픽셀 스타일 코너 조준 브래킷
      if (isSelected || isHover) {
        drawPixelBrackets(
          pos.x,
          pos.y,
          pin.boxW * scale * 0.85,
          pin.boxH * scale * 0.85,
          isSelected ? '#f6c86b' : 'rgba(255, 255, 255, 0.78)',
          isSelected ? 2.4 : 1.6,
        );
      }

      // 심야 항쟁 붉은 충격파 링
      if (isTurf) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 76, 68, ${(0.55 + pulse * 0.45).toFixed(2)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, (16 + pulse * 14) * Math.max(0.85, cam.zoom), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 불시검문 세관 경광등 링 (청·적 교차)
      if (isCustoms) {
        ctx.save();
        const isRed = Math.floor(ts / 260) % 2 === 0;
        ctx.strokeStyle = isRed ? 'rgba(244, 78, 72, 0.88)' : 'rgba(72, 168, 255, 0.88)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, (13 + pulse * 8) * Math.max(0.85, cam.zoom), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 내 현재 위치 청록 펄스 마커
      if (isHere) {
        ctx.save();
        ctx.strokeStyle = `rgba(67, 197, 183, ${(0.55 + pulse * 0.45).toFixed(2)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, (11 + pulse * 4) * Math.max(0.85, cam.zoom), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 랜드마크 다이아몬드 앵커 도트
      ctx.save();
      ctx.fillStyle = ownerColor;
      ctx.strokeStyle = '#0d151e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y - 5.5);
      ctx.lineTo(pos.x + 5.5, pos.y);
      ctx.lineTo(pos.x, pos.y + 5.5);
      ctx.lineTo(pos.x - 5.5, pos.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 고가독성 구역 명패 (핀 바로 위 배치, 모바일 좁은 화면에서는 겹침 방지를 위해 컴팩트 표기)
      const isCompact = w < 540 && cam.zoom < 1.35;
      let countBadge = '';
      if (hereCount || hereNpcCount) {
        if (isCompact) {
          countBadge = `·${hereCount ? `👤${hereCount}/` : ''}${hereNpcCount}`;
        } else {
          countBadge = ` (${hereCount ? `👤${hereCount}` : ''}${hereCount && hereNpcCount ? '·' : ''}${hereNpcCount ? `NPC ${hereNpcCount}` : ''})`;
        }
      }
      const shortTitle = isCompact && d.shortName.length > 4 ? d.shortName.slice(0, 4) : d.shortName;
      const tag = `${isTurf ? '🔥' : ''}${shortTitle}${countBadge}${isRally ? '👑' : ''}${isCustoms ? '🚨' : ''}${isHere ? '★' : ''}`;
      const baseFont = isCompact ? 10 : 12;
      const fontSize = Math.max(10, Math.min(14, Math.round(baseFont * Math.min(1.18, Math.max(0.92, cam.zoom)))));
      ctx.font = `700 ${fontSize}px "Noto Sans KR", sans-serif`;
      const tw = Math.ceil(ctx.measureText(tag).width) + (isCompact ? 9 : 14);
      const th = fontSize + (isCompact ? 7 : 10);
      const lx = Math.max(4, Math.min(w - tw - 4, Math.round(pos.x - tw / 2)));
      const ly = Math.max(4, Math.min(h - th - 4, Math.round(pos.y - (isCompact ? 9 : 12) - th)));

      labelRects.push({ id: d.id, x: lx, y: ly, w: tw, h: th });

      ctx.save();
      ctx.fillStyle = isSelected || isHover ? 'rgba(14, 22, 32, 0.96)' : 'rgba(9, 15, 22, 0.86)';
      ctx.strokeStyle = isSelected ? '#f6c86b' : ownerColor;
      ctx.lineWidth = isSelected ? 2 : 1.25;
      ctx.beginPath();
      ctx.roundRect(lx, ly, tw, th, 4);
      ctx.fill();
      ctx.stroke();

      // 진영 컬러 좌측 바
      ctx.fillStyle = ownerColor;
      ctx.fillRect(lx + 1, ly + 2, 3, th - 4);

      ctx.fillStyle = isSelected ? '#fff6dc' : '#f3f7fa';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, lx + tw / 2 + 1, ly + th / 2 + 0.5);
      ctx.restore();
    }

    // 5. 야간 항구 느와르 대각선 빗줄기 오버레이 (흑야 조명 시)
    if (nightMode) {
      ctx.save();
      ctx.strokeStyle = hasTurfWar ? 'rgba(255, 170, 152, 0.16)' : 'rgba(174, 218, 240, 0.14)';
      ctx.lineWidth = 1;
      const rainShift = (ts * 0.25) % h;
      ctx.beginPath();
      for (let i = 0; i < 32; i += 1) {
        const rx = ((i * 97 + ts * 0.05) % (w + 40)) - 20;
        const ry = (i * 53 + rainShift) % h;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 5, ry + 15);
      }
      ctx.stroke();
      ctx.restore();
    }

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

  // 마우스/터치 패닝 + 2손가락 핀치 줌 + 모바일 관대한 탭 판정
  const activePointers = new Map();
  let dragging = false;
  let moved = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let lastPinchDist = 0;

  function getPinchState() {
    const pts = Array.from(activePointers.values());
    if (pts.length < 2) return null;
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    return {
      dist: Math.hypot(dx, dy),
      midX: (pts[0].x + pts[1].x) / 2,
      midY: (pts[0].y + pts[1].y) / 2,
    };
  }

  const onPointerDown = (e) => {
    markInteract();
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    canvas.setPointerCapture?.(e.pointerId);
    if (activePointers.size === 1) {
      dragging = true;
      moved = false;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      lastPinchDist = 0;
    } else if (activePointers.size === 2) {
      dragging = true;
      moved = true;
      const pinch = getPinchState();
      lastPinchDist = pinch ? pinch.dist : 0;
      if (pinch) {
        lastX = pinch.midX;
        lastY = pinch.midY;
      }
    }
  };
  const onPointerMove = (e) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    }
    if (activePointers.size >= 2) {
      markInteract();
      const pinch = getPinchState();
      if (pinch && lastPinchDist > 10) {
        const { w, h } = getSize();
        const factor = pinch.dist / lastPinchDist;
        cam.zoom = Math.max(0.85, Math.min(2.6, cam.zoom * factor));
        const scale = getBaseScale(w, h) * cam.zoom;
        cam.x -= (pinch.midX - lastX) / scale;
        cam.y -= (pinch.midY - lastY) / scale;
        clampCam(w, h);
        lastPinchDist = pinch.dist;
        lastX = pinch.midX;
        lastY = pinch.midY;
      }
      return;
    }
    if (dragging) {
      markInteract();
      const { w, h } = getSize();
      const scale = getBaseScale(w, h) * cam.zoom;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      const tapThreshold = e.pointerType === 'touch' ? 9 : 4;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > tapThreshold) moved = true;
      if (moved) {
        cam.x -= dx / scale;
        cam.y -= dy / scale;
        clampCam(w, h);
      }
      lastX = e.clientX;
      lastY = e.clientY;
    } else if (e.pointerType !== 'touch') {
      const hit = hitTestDistrict(e.clientX, e.clientY);
      if (hit !== hoverDistId) {
        hoverDistId = hit;
        markInteract();
      }
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    }
  };
  const onPointerUp = (e) => {
    const wasSingle = activePointers.size <= 1;
    activePointers.delete(e.pointerId);
    if (activePointers.size === 1) {
      const rem = Array.from(activePointers.values())[0];
      lastX = rem.x;
      lastY = rem.y;
      lastPinchDist = 0;
      return;
    }
    if (!dragging) return;
    dragging = false;
    lastPinchDist = 0;
    if (wasSingle && !moved) {
      const hit = hitTestDistrict(e.clientX, e.clientY);
      if (hit && onSelectDistrict) onSelectDistrict(hit);
    }
  };
  const onPointerCancel = (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size === 0) {
      dragging = false;
      lastPinchDist = 0;
    }
  };
  const onWheel = (e) => {
    e.preventDefault();
    markInteract();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    cam.zoom = Math.max(0.85, Math.min(2.6, cam.zoom * factor));
  };
  const onVis = () => {
    if (!document.hidden) startLoop();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('visibilitychange', onVis);

  startLoop();

  return {
    update(next) {
      markInteract();
      currentData = { ...currentData, ...next };
      startLoop();
    },
    /** 흑야 느와르 조명 ↔ 주간 도트 원화 전환 */
    toggleProjection() {
      markInteract();
      nightMode = !nightMode;
      return nightMode;
    },
    zoomBy(mult) {
      markInteract();
      cam.zoom = Math.max(0.85, Math.min(2.6, cam.zoom * mult));
    },
    resetView() {
      markInteract();
      cam.zoom = 1.0;
      cam.x = MASTER_W / 2;
      cam.y = MASTER_H / 2;
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('wheel', onWheel);
      document.removeEventListener('visibilitychange', onVis);
    },
  };
}
