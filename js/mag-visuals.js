(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function setupCanvas(canvas, minH) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 300);
    var h = Math.max(rect.height, minH || 230);
    var dpr = window.devicePixelRatio || 1;
    var tw = Math.round(w * dpr);
    var th = Math.round(h * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  function getTheme() {
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      isLight: isLight,
      bg: isLight ? '#f2efe6' : '#0b1220',
      grid: isLight ? 'rgba(45, 52, 46, 0.09)' : 'rgba(148, 163, 184, 0.12)',
      axis: isLight ? 'rgba(45, 52, 46, 0.28)' : 'rgba(148, 163, 184, 0.28)',
      text: isLight ? '#525c55' : '#94a3b8',
      textStrong: isLight ? '#262c28' : '#f1f5f9',
      track: isLight ? '#dedad0' : '#1e293b'
    };
  }

  // 1. Current i(t) & Flux Density B(t) Dual-Axis Waveform Scope (2Ts)
  function renderWaveFluxChart(canvas, sol) {
    var setup = setupCanvas(canvas, 235);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var wv = sol.wave;
    var mc = sol.magCkt;

    var pad = { left: 54, right: 56, top: 32, bottom: 28 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    var iMin = wv.iMinPri, iMax = wv.iMaxPri;
    var iSpan = Math.max(iMax - iMin, 2);
    var iLo = iMin - iSpan * 0.14;
    var iHi = iMax + iSpan * 0.14;
    if (iLo < 0 && iHi > 0) {
      var iAbs = Math.max(Math.abs(iLo), Math.abs(iHi));
      iLo = -iAbs; iHi = iAbs;
    }

    var bMinMt = mc.bMin * 1e3, bMaxMt = mc.bMax * 1e3, bSatMt = mc.bsat * 1e3;
    var bPkMinMt = (mc.bPkMin || mc.bPk) * 1e3;
    var bLo = Math.min(bMinMt, 0) - Math.max((bMaxMt - bMinMt) * 0.16, 15);
    var bHi = Math.max(bMaxMt * 1.12, bPkMinMt * 1.08, bSatMt * 1.06);
    if (bMinMt < -10) {
      var bAbs = Math.max(Math.abs(bMinMt), Math.abs(bMaxMt), bPkMinMt * 1.06, bSatMt * 1.04);
      bLo = -bAbs; bHi = bAbs;
    }

    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();

      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = '#10b981';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText((iHi - ((iHi - iLo) * g) / 4).toFixed(1) + 'A', pad.left - 6, gy);

      ctx.fillStyle = '#f59e0b';
      ctx.textAlign = 'left';
      ctx.fillText((bHi - ((bHi - bLo) * g) / 4).toFixed(0) + 'mT', pad.left + pw + 6, gy);
    }

    for (var gxIdx = 0; gxIdx <= 4; gxIdx++) {
      var gx = pad.left + (pw * gxIdx) / 4;
      ctx.beginPath(); ctx.moveTo(gx, pad.top); ctx.lineTo(gx, pad.top + ph); ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText((gxIdx * 0.5).toFixed(1) + ' Ts', gx, pad.top + ph + 6);
    }

    // Bsat dashed red limit line + Amin bottleneck peak marker
    var ySat = pad.top + ph * (1 - (bSatMt - bLo) / Math.max(bHi - bLo, 1));
    if (ySat >= pad.top && ySat <= pad.top + ph) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(pad.left, ySat); ctx.lineTo(pad.left + pw, ySat); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#f87171';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      var tCoreStr = sol.thermal ? sol.thermal.tCoreCenter.toFixed(0) : '100';
      ctx.fillText('Bsat(' + tCoreStr + '°C)=' + bSatMt.toFixed(0) + 'mT', pad.left + pw - 4, ySat - 2);
    }
    if (mc.aminFactor && mc.aminFactor > 1.03) {
      var yAmin = pad.top + ph * (1 - (bPkMinMt - bLo) / Math.max(bHi - bLo, 1));
      if (yAmin >= pad.top && yAmin <= pad.top + ph) {
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.72)';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(pad.left, yAmin); ctx.lineTo(pad.left + pw, yAmin); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#fb923c';
        ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText('Amin局部峰值 ' + bPkMinMt.toFixed(0) + 'mT', pad.left + 4, yAmin - 2);
      }
    }

    // Plot iPri(t) over 2 cycles
    var N = wv.N;
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (var k = 0; k <= 2 * N; k++) {
      var idx = k % N;
      var px = pad.left + (pw * k) / (2 * N);
      var py = pad.top + ph * (1 - (wv.iPri[idx] - iLo) / Math.max(iHi - iLo, 1e-6));
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Plot B(t) over 2 cycles
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    for (k = 0; k <= 2 * N; k++) {
      idx = k % N;
      px = pad.left + (pw * k) / (2 * N);
      py = pad.top + ph * (1 - (mc.B[idx] * 1e3 - bLo) / Math.max(bHi - bLo, 1e-6));
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    // Legend
    var leg = [
      { label: '励磁电流 i(t) [左轴 A]', color: '#10b981' },
      { label: '磁通密度 B(t) [右轴 mT]', color: '#f59e0b' },
      { label: '饱和上限 Bsat', color: '#ef4444' }
    ];
    var lx = pad.left + 4;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (var l = 0; l < leg.length; l++) {
      ctx.fillStyle = leg[l].color;
      ctx.fillRect(lx, 14, 11, 4);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(leg[l].label, lx + 14, 16);
      lx += ctx.measureText(leg[l].label).width + 22;
    }
  }

  // 2. Current Harmonic Spectrum & Dowell FR(h) Bar Chart
  function renderHarmonicChart(canvas, sol) {
    var setup = setupCanvas(canvas, 235);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var hb = sol.cuPri.harmBreakdown.slice(0, 12); // DC + h=1..11

    var pad = { left: 48, right: 48, top: 32, bottom: 28 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    var maxI = 1, maxFr = 2;
    for (var i = 0; i < hb.length; i++) {
      if (hb[i].iRms > maxI) maxI = hb[i].iRms;
      if (hb[i].fr > maxFr) maxFr = hb[i].fr;
    }
    maxI *= 1.18;
    maxFr = Math.min(Math.ceil(maxFr * 1.15), 25);

    ctx.strokeStyle = T.grid;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText((maxI * (1 - g / 4)).toFixed(1) + 'A', pad.left - 5, gy);
      ctx.fillStyle = '#f43f5e';
      ctx.textAlign = 'left';
      ctx.fillText((maxFr * (1 - g / 4)).toFixed(1) + '×', pad.left + pw + 5, gy);
    }

    var slot = pw / hb.length;
    var bw = Math.min(Math.max(slot * 0.56, 10), 28);
    for (i = 0; i < hb.length; i++) {
      var cx = pad.left + (i + 0.5) * slot;
      var bh = (hb[i].iRms / maxI) * ph;
      ctx.fillStyle = i === 0 ? '#10b981' : '#38bdf8';
      ctx.fillRect(cx - bw * 0.5, pad.top + ph - bh, bw, bh);

      ctx.fillStyle = T.text;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(i === 0 ? 'DC' : (hb[i].h + 'f'), cx, pad.top + ph + 6);
    }

    // Overlay Dowell FR(h) curve
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    for (i = 0; i < hb.length; i++) {
      cx = pad.left + (i + 0.5) * slot;
      var py = pad.top + ph * (1 - Math.min(hb[i].fr, maxFr) / maxFr);
      if (i === 0) ctx.moveTo(cx, py); else ctx.lineTo(cx, py);
    }
    ctx.stroke();
    for (i = 0; i < hb.length; i++) {
      cx = pad.left + (i + 0.5) * slot;
      py = pad.top + ph * (1 - Math.min(hb[i].fr, maxFr) / maxFr);
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath(); ctx.arc(cx, py, 3.0, 0, Math.PI * 2); ctx.fill();
    }

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    var leg = [
      { label: 'DC 直流分量', color: '#10b981' },
      { label: '高频谐波 RMS [左轴]', color: '#38bdf8' },
      { label: 'Dowell 交流电阻倍率 FR [右轴]', color: '#f43f5e' }
    ];
    var lx = pad.left + 4;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (var l = 0; l < leg.length; l++) {
      ctx.fillStyle = leg[l].color;
      ctx.fillRect(lx, 14, 10, 4);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(leg[l].label, lx + 13, 16);
      lx += ctx.measureText(leg[l].label).width + 20;
    }
  }

  // 2B. Nonlinear DC-Bias Inductance Roll-Off L(I) & Amin Saturation Knee Curve
  function renderBiasCurveChart(canvas, sol) {
    var setup = setupCanvas(canvas, 235);
    if (!setup || !sol || !sol.magCkt || !sol.magCkt.biasCurve) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var bc = sol.magCkt.biasCurve;

    var pad = { left: 54, right: 56, top: 34, bottom: 28 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    var iMax = Math.max(bc.iArr[bc.iArr.length - 1], 5);
    var lHi = Math.max(bc.l0Uh * 1.12, 0.5);
    var bHi = Math.max(bc.bsatHotMt * 1.22, bc.bMinOvlMt * 1.08, 200);

    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();

      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText((lHi * (1 - g / 4)).toFixed(lHi >= 20 ? 1 : 2) + 'µH', pad.left - 5, gy);

      ctx.fillStyle = '#f59e0b';
      ctx.textAlign = 'left';
      ctx.fillText((bHi * (1 - g / 4)).toFixed(0) + 'mT', pad.left + pw + 5, gy);
    }
    for (var gxIdx = 0; gxIdx <= 4; gxIdx++) {
      var gx = pad.left + (pw * gxIdx) / 4;
      ctx.beginPath(); ctx.moveTo(gx, pad.top); ctx.lineTo(gx, pad.top + ph); ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(((iMax * gxIdx) / 4).toFixed(0) + 'A', gx, pad.top + ph + 6);
    }

    // 80% L0 retention reference line
    var yL80 = pad.top + ph * (1 - (bc.l0Uh * 0.80) / lHi);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(pad.left, yL80); ctx.lineTo(pad.left + pw, yL80); ctx.stroke();

    // Hot Bsat(Tcore) ceiling line
    var ySat = pad.top + ph * (1 - bc.bsatHotMt / bHi);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(pad.left, ySat); ctx.lineTo(pad.left + pw, ySat); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f87171';
    ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.fillText('Bsat(T)=' + bc.bsatHotMt.toFixed(0) + 'mT', pad.left + pw - 4, ySat - 2);

    // Plot L(I) curve (left axis)
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (var i = 0; i < bc.iArr.length; i++) {
      var px = pad.left + (bc.iArr[i] / iMax) * pw;
      var py = pad.top + ph * (1 - clamp01(bc.lArr[i] / lHi));
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Plot Bmin(I) curve (right axis)
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.0;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    for (i = 0; i < bc.iArr.length; i++) {
      px = pad.left + (bc.iArr[i] / iMax) * pw;
      py = pad.top + ph * (1 - clamp01(bc.bMinArr[i] / bHi));
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical markers for Rated Peak Current & Overload Protection Current (staggered vertically so labels never overlap!)
    function drawMarker(iVal, col, tag, yOffset) {
      var mx = pad.left + clamp01(iVal / iMax) * pw;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 2]);
      ctx.beginPath(); ctx.moveTo(mx, pad.top); ctx.lineTo(mx, pad.top + ph); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = col;
      ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      var alignRight = mx > pad.left + pw * 0.64;
      ctx.textAlign = alignRight ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(tag, alignRight ? (mx - 4) : (mx + 4), pad.top + (yOffset || 4));
    }
    var iTag = bc.isTransformer ? '励磁Im' : '额定Ipk';
    drawMarker(bc.iRatedPk, '#10b981', iTag + '=' + bc.iRatedPk.toFixed(bc.iRatedPk < 15 ? 1 : 0) + 'A (L留' + bc.lRetRatedPct.toFixed(0) + '%)', 4);
    drawMarker(bc.iOvlPk, '#f43f5e', sol.magCkt.overloadFactor.toFixed(1) + '×过流=' + bc.iOvlPk.toFixed(bc.iOvlPk < 15 ? 1 : 0) + 'A (L留' + bc.lRetOvlPct.toFixed(0) + '%)', 18);

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    var leg = [
      { label: (bc.isTransformer ? '励磁感量 Lm(Im)' : '有效感量 L(I)') + ' [左轴 µH]', color: '#38bdf8' },
      { label: '局部磁密 Bmin [右轴 mT]', color: '#f59e0b' },
      { label: 'Isat(80%)≈' + bc.iSat80.toFixed(bc.iSat80 < 20 ? 1 : 0) + 'A', color: '#f43f5e' }
    ];
    var lx = pad.left + 4;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (var l = 0; l < leg.length; l++) {
      ctx.fillStyle = leg[l].color;
      ctx.fillRect(lx, 14, 10, 4);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(leg[l].label, lx + 13, 16);
      lx += ctx.measureText(leg[l].label).width + 18;
    }
    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  }

  // 3. Magnetic Loss Donut Chart
  function renderLossDonut(canvas, sol) {
    var setup = setupCanvas(canvas, 225);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var bk = sol.buckets;

    ctx.clearRect(0, 0, W, H);
    var segs = [
      { label: '铁芯 iGSE 基础铁损', value: bk.coreBase, color: '#a855f7' },
      { label: 'DC 偏置 + 气隙端面铁损', value: (bk.coreDc || 0) + (bk.gapCore || 0), color: '#ec4899' },
      { label: '原边直流铜损 Pcu,DC', value: bk.priDc, color: '#10b981' },
      { label: '原边交流趋肤/邻近损', value: bk.priAc, color: '#38bdf8' },
      { label: '气隙边缘涡流 / 屏蔽损', value: bk.fringe, color: '#f43f5e' },
      { label: '副边绕组总铜损', value: bk.secCu, color: '#f59e0b' }
    ];

    var total = Math.max(sol.pTot, 1e-4);
    var cx = Math.min(W * 0.21, 88);
    var cy = H * 0.5;
    var rOuter = Math.min(cx - 10, H * 0.40, 74);
    var rInner = rOuter * 0.62;

    var ang = -Math.PI / 2;
    for (var i = 0; i < segs.length; i++) {
      var sl = (segs[i].value / total) * Math.PI * 2;
      if (sl > 0.002) {
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, ang, ang + sl);
        ctx.arc(cx, cy, rInner, ang + sl, ang, true);
        ctx.closePath();
        ctx.fillStyle = segs[i].color;
        ctx.fill();
        ang += sl;
      }
    }

    ctx.fillStyle = T.textStrong;
    ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(sol.pTot.toFixed(2) + ' W', cx, cy - 8);
    ctx.fillStyle = T.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('热点 ' + sol.thermal.tHotspot.toFixed(1) + '°C', cx, cy + 12);

    var lx = cx + rOuter + 14;
    var lyStart = cy - ((segs.length - 1) * 24) / 2;
    for (i = 0; i < segs.length; i++) {
      var s = segs[i];
      var ly = lyStart + i * 24;
      ctx.fillStyle = s.color;
      ctx.fillRect(lx, ly - 4.5, 9, 9);
      ctx.fillStyle = T.textStrong;
      ctx.font = '11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(s.label, lx + 14, ly);
      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(s.value.toFixed(2) + 'W (' + ((s.value / total) * 100).toFixed(1) + '%)', W - 8, ly);
    }
  }

  // 4. Thermal Node Temperatures & Loss Bar Chart
  function renderThermalBars(canvas, sol) {
    var setup = setupCanvas(canvas, 225);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var th = sol.thermal;

    var nodes = [
      { label: '内层绕组 (2D FDM 热点)', temp: th.tWindInner, color: '#ef4444' },
      { label: '中心柱铁芯内部', temp: th.tCoreCenter, color: '#f97316' },
      { label: '外层绕组表面', temp: th.tWindOuter, color: '#f59e0b' },
      { label: '顶磁轭 / 上表面', temp: typeof th.tTopYoke === 'number' ? th.tTopYoke : th.tCoreOuter, color: '#eab308' },
      { label: '底磁轭 / 下表面', temp: typeof th.tBotYoke === 'number' ? th.tBotYoke : th.tCoreOuter, color: '#10b981' },
      { label: '环境 / 冷板基准 Tamb', temp: th.tAmb, color: '#38bdf8' }
    ];
    if (sol.cuSec) {
      nodes.splice(2, 0, { label: '副边绕组均温', temp: th.tSecAvg, color: '#a855f7' });
    }

    var tMax = Math.max(th.tHotspot * 1.12, 125);
    var labelW = 148;
    var valW = 84;
    var barMaxW = Math.max(W - labelW - valW - 14, 50);
    var rowH = (H - 12) / nodes.length;

    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var y = 6 + i * rowH;
      var barH = Math.min(rowH - 7, 13);
      var barY = y + (rowH - barH) / 2;

      ctx.fillStyle = T.textStrong;
      ctx.font = '10.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(n.label, 8, barY + barH / 2);

      ctx.fillStyle = T.track;
      ctx.fillRect(labelW, barY, barMaxW, barH);
      ctx.fillStyle = n.color;
      ctx.fillRect(labelW, barY, Math.max((n.temp / tMax) * barMaxW, 3), barH);

      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(n.temp.toFixed(1) + '°C (+' + Math.max(n.temp - th.tAmb, 0).toFixed(0) + 'K)', W - 8, barY + barH / 2);
    }
  }

  // 5. Render Detailed 5-Step Engineering Calculation Process
  function renderCalcSteps(containerId, sol) {
    var box = document.getElementById(containerId);
    if (!box || !sol || !sol.calcSteps) return;

    box.innerHTML = sol.calcSteps.map(function (st) {
      return '<div class="mag-calc-step">' +
        '<div class="mag-calc-step-title">' + st.title + '</div>' +
        '<div class="mag-calc-formula">' + st.formula + '</div>' +
        '<ul class="mag-calc-list">' +
          st.values.map(function (v) { return '<li>' + v + '</li>'; }).join('') +
        '</ul>' +
      '</div>';
    }).join('');
  }

  // 6. Pareto Frontier Scatter Plot (BOM Cost ¥ vs Total Loss W)
  function renderParetoChart(canvas, optRes, curSol) {
    var setup = setupCanvas(canvas, 250);
    if (!setup || !optRes || !optRes.pool || !optRes.pool.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var pool = optRes.pool;

    var minC = Infinity, maxC = 1, minP = Infinity, maxP = 1;
    for (var i = 0; i < pool.length; i++) {
      if (pool[i].costCny < minC) minC = pool[i].costCny;
      if (pool[i].costCny > maxC) maxC = pool[i].costCny;
      if (pool[i].pTot < minP) minP = pool[i].pTot;
      if (pool[i].pTot > maxP) maxP = pool[i].pTot;
    }
    if (curSol) {
      minC = Math.min(minC, curSol.cost.totalCny);
      maxC = Math.max(maxC, curSol.cost.totalCny);
      minP = Math.min(minP, curSol.pTot);
      maxP = Math.max(maxP, curSol.pTot);
    }
    var cPad = Math.max((maxC - minC) * 0.12, 2);
    var pPad = Math.max((maxP - minP) * 0.15, 0.5);
    var xMin = Math.max(0, minC - cPad), xMax = maxC + cPad;
    var yMin = Math.max(0, minP - pPad), yMax = maxP + pPad;

    var pad = { left: 54, right: 24, top: 34, bottom: 32 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    function mapX(c) { return pad.left + ((c - xMin) / Math.max(xMax - xMin, 1e-4)) * pw; }
    function mapY(p) { return pad.top + ph * (1 - (p - yMin) / Math.max(yMax - yMin, 1e-4)); }

    ctx.strokeStyle = T.grid;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText((yMax - ((yMax - yMin) * g) / 4).toFixed(1) + 'W', pad.left - 6, gy);

      var gx = pad.left + (pw * g) / 4;
      ctx.beginPath(); ctx.moveTo(gx, pad.top); ctx.lineTo(gx, pad.top + ph); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText('¥' + (xMin + ((xMax - xMin) * g) / 4).toFixed(0), gx, pad.top + ph + 7);
    }
    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    // Cloud of feasible candidates
    for (i = 0; i < pool.length; i++) {
      var item = pool[i];
      var rBub = Math.max(3, Math.min(8, Math.sqrt(item.volCm3) * 0.55));
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.beginPath();
      ctx.arc(mapX(item.costCny), mapY(item.pTot), rBub, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pareto frontier polyline
    var pf = optRes.pareto || [];
    if (pf.length > 1) {
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (i = 0; i < pf.length; i++) {
        var px = mapX(pf[i].costCny), py = mapY(pf[i].pTot);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Highlight key pins
    function drawPin(costVal, lossVal, color, label, dy) {
      var x = mapX(costVal), y = mapY(lossVal);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x, y, 6.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = T.textStrong;
      ctx.font = '700 10.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = dy < 0 ? 'bottom' : 'top';
      var tx = Math.max(pad.left + 44, Math.min(pad.left + pw - 44, x));
      ctx.fillText(label, tx, y + dy);
    }
    if (optRes.effOpt) drawPin(optRes.effOpt.costCny, optRes.effOpt.pTot, '#10b981', '🏆 效率最优', -10);
    if (optRes.costOpt) drawPin(optRes.costOpt.costCny, optRes.costOpt.pTot, '#f59e0b', '💰 成本最优', 11);
    if (optRes.balOpt) drawPin(optRes.balOpt.costCny, optRes.balOpt.pTot, '#a855f7', '⚖️ 综合最优', -10);
    if (curSol) {
      var cx0 = mapX(curSol.cost.totalCny), cy0 = mapY(curSol.pTot);
      var nearTop = [optRes.effOpt, optRes.balOpt].some(function (o) {
        return o && Math.abs(cx0 - mapX(o.costCny)) < 78 && Math.abs(cy0 - mapY(o.pTot)) < 36;
      });
      var curDy = nearTop ? 13 : -10;
      drawPin(curSol.cost.totalCny, curSol.pTot, '#f43f5e', '● 当前设计', curDy);
    }

    // Legend
    ctx.fillStyle = T.textStrong;
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('横轴: BOM 成本 (¥) · 纵轴: 磁件总损耗 (W) · 气泡大小: 外形体积 (cm³) · 绿线: 帕累托最优前沿', pad.left + 4, 15);
  }

  // 6B. Turns Sensitivity Sweep Chart (Iron vs Copper vs Total Loss & Amin Bpk)
  function renderTurnsSweepChart(canvas, sweeps) {
    var setup = setupCanvas(canvas, 235);
    if (!setup || !sweeps || !sweeps.turnsSweep) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var ts = sweeps.turnsSweep;
    var pts = ts.points || [];
    if (!pts.length) return;

    var pad = { left: 48, right: 52, top: 34, bottom: 28 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    var maxP = 1, maxB = 200;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].pTot > maxP) maxP = pts[i].pTot;
      if (pts[i].bPkMinMt > maxB) maxB = pts[i].bPkMinMt;
      if (pts[i].bsatMt > maxB) maxB = pts[i].bsatMt;
    }
    maxP *= 1.18;
    maxB *= 1.12;

    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = '#10b981';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText((maxP * (1 - g / 4)).toFixed(1) + 'W', pad.left - 5, gy);
      ctx.fillStyle = '#f59e0b';
      ctx.textAlign = 'left';
      ctx.fillText((maxB * (1 - g / 4)).toFixed(0) + 'mT', pad.left + pw + 5, gy);
    }

    function pxOf(idx) { return pad.left + (pts.length > 1 ? (pw * idx) / (pts.length - 1) : pw * 0.5); }
    function pyP(val) { return pad.top + ph * (1 - Math.min(val / maxP, 1)); }
    function pyB(val) { return pad.top + ph * (1 - Math.min(val / maxB, 1)); }

    for (i = 0; i < pts.length; i++) {
      var x = pxOf(i);
      ctx.strokeStyle = T.grid;
      ctx.beginPath(); ctx.moveTo(x, pad.top); ctx.lineTo(x, pad.top + ph); ctx.stroke();
      ctx.fillStyle = pts[i].isCurrent ? '#38bdf8' : (pts[i].n === ts.optN ? '#10b981' : T.text);
      ctx.font = (pts[i].isCurrent || pts[i].n === ts.optN ? '700 ' : '') + '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(pts[i].n + 'T' + (pts[i].n === ts.optN ? '★' : ''), x, pad.top + ph + 6);
      if (pts[i].isCurrent) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(x, pad.top); ctx.lineTo(x, pad.top + ph); ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    function drawSeries(getter, color, lw, dashed) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      if (dashed) ctx.setLineDash([5, 3]);
      ctx.beginPath();
      for (var k = 0; k < pts.length; k++) {
        var xx = pxOf(k), yy = getter(pts[k]);
        if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    drawSeries(function (p) { return pyP(p.pCore); }, '#a855f7', 1.8, false);
    drawSeries(function (p) { return pyP(p.pCu); }, '#38bdf8', 1.8, false);
    drawSeries(function (p) { return pyP(p.pTot); }, '#10b981', 2.5, false);
    drawSeries(function (p) { return pyB(p.bPkMinMt); }, '#f59e0b', 1.7, true);

    for (i = 0; i < pts.length; i++) {
      ctx.fillStyle = pts[i].n === ts.optN ? '#10b981' : (pts[i].feasible ? '#34d399' : '#f43f5e');
      ctx.beginPath(); ctx.arc(pxOf(i), pyP(pts[i].pTot), pts[i].n === ts.optN ? 4.5 : 3.0, 0, Math.PI * 2); ctx.fill();
    }

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    var leg = [
      { label: '总损 Ptot (★最优=' + ts.optN + 'T)', color: '#10b981' },
      { label: '铁损', color: '#a855f7' },
      { label: '铜损', color: '#38bdf8' },
      { label: 'Amin Bpk [右轴]', color: '#f59e0b' }
    ];
    var lx = pad.left + 4;
    ctx.font = '10px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (var l = 0; l < leg.length; l++) {
      ctx.fillStyle = leg[l].color;
      ctx.fillRect(lx, 14, 9, 4);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(leg[l].label, lx + 12, 16);
      lx += ctx.measureText(leg[l].label).width + 16;
    }
  }

  // 6C. Secondary Sensitivity Chart: Gap Standoff (1-seg vs Multi-seg) OR Transformer Interleaving×Shield OR Powder muR
  function renderSecondSweepChart(canvas, sweeps) {
    var setup = setupCanvas(canvas, 235);
    if (!setup || !sweeps || !sweeps.secondSweep) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var sw = sweeps.secondSweep;
    var pts = sw.points || [];
    if (!pts.length) return;

    var pad = { left: 48, right: 54, top: 34, bottom: 28 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    if (sw.kind === 'gap_standoff') {
      var maxP = 1;
      for (var i = 0; i < pts.length; i++) {
        if (pts[i].pTot1 > maxP) maxP = pts[i].pTot1;
        if (pts[i].pTotM > maxP) maxP = pts[i].pTotM;
      }
      maxP *= 1.15;
      var minMlt = pts[0].mltMm * 0.96, maxMlt = pts[pts.length - 1].mltMm * 1.04;

      ctx.strokeStyle = T.grid;
      for (var g = 0; g <= 4; g++) {
        var gy = pad.top + (ph * g) / 4;
        ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = '#10b981';
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText((maxP * (1 - g / 4)).toFixed(1) + 'W', pad.left - 5, gy);
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'left';
        ctx.fillText((maxMlt - ((maxMlt - minMlt) * g) / 4).toFixed(0) + 'mm', pad.left + pw + 5, gy);
      }

      function pxG(idx) { return pad.left + (pw * idx) / Math.max(pts.length - 1, 1); }
      function pyG(val) { return pad.top + ph * (1 - Math.min(val / maxP, 1)); }

      for (i = 0; i < pts.length; i++) {
        var gx = pxG(i);
        ctx.fillStyle = Math.abs(pts[i].standoffMm - sw.optStandoff) < 0.05 ? '#10b981' : T.text;
        ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(pts[i].standoffMm.toFixed(1) + (Math.abs(pts[i].standoffMm - sw.optStandoff) < 0.05 ? '★' : ''), gx, pad.top + ph + 6);
      }

      var xCur = pad.left + clamp01((sw.curStandoff - pts[0].standoffMm) / Math.max(pts[pts.length - 1].standoffMm - pts[0].standoffMm, 0.1)) * pw;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(xCur, pad.top); ctx.lineTo(xCur, pad.top + ph); ctx.stroke();
      ctx.setLineDash([]);

      function drawG(fn, col, lw, dash) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        if (dash) ctx.setLineDash([5, 3]);
        ctx.beginPath();
        for (var k = 0; k < pts.length; k++) {
          var xx = pxG(k), yy = fn(pts[k]);
          if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      drawG(function (p) { return pyG(p.pTot1); }, '#f43f5e', 2.0, true);
      drawG(function (p) { return pyG(p.pTotM); }, '#10b981', 2.5, false);
      drawG(function (p) { return pyG(p.pDcM); }, '#38bdf8', 1.6, false);
      drawG(function (p) { return pyG(p.pFringe1); }, '#f59e0b', 1.5, true);

      ctx.strokeStyle = T.axis;
      ctx.strokeRect(pad.left, pad.top, pw, ph);

      var legG = [
        { label: sw.kMulti + '段总损 (★最优' + sw.optStandoff.toFixed(1) + 'mm)', color: '#10b981' },
        { label: '1段总损', color: '#f43f5e' },
        { label: 'DC铜损(随MLT增)', color: '#38bdf8' },
        { label: '1段边缘涡流', color: '#f59e0b' }
      ];
      var lx = pad.left + 4;
      ctx.font = '10px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      for (var l = 0; l < legG.length; l++) {
        ctx.fillStyle = legG[l].color; ctx.fillRect(lx, 14, 9, 4);
        ctx.fillStyle = T.textStrong; ctx.fillText(legG[l].label, lx + 12, 16);
        lx += ctx.measureText(legG[l].label).width + 14;
      }
    } else if (sw.kind === 'transformer_interleave') {
      var maxP2 = 1, maxC = 50;
      for (i = 0; i < pts.length; i++) {
        if (pts[i].pTot > maxP2) maxP2 = pts[i].pTot;
        if (pts[i].cPsPf > maxC) maxC = pts[i].cPsPf;
      }
      maxP2 *= 1.18; maxC *= 1.18;
      ctx.strokeStyle = T.grid;
      for (g = 0; g <= 4; g++) {
        gy = pad.top + (ph * g) / 4;
        ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = '#10b981'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText((maxP2 * (1 - g / 4)).toFixed(1) + 'W', pad.left - 5, gy);
        ctx.fillStyle = '#f43f5e'; ctx.textAlign = 'left';
        ctx.fillText((maxC * (1 - g / 4)).toFixed(0) + 'pF', pad.left + pw + 5, gy);
      }
      var slot = pw / pts.length;
      var bw2 = Math.min(slot * 0.34, 22);
      for (i = 0; i < pts.length; i++) {
        var cx = pad.left + (i + 0.5) * slot;
        var hP = (pts[i].pTot / maxP2) * ph;
        var hC = (pts[i].cPsPf / maxC) * ph;
        ctx.fillStyle = pts[i].isCurrent ? '#10b981' : 'rgba(16, 185, 129, 0.65)';
        ctx.fillRect(cx - bw2 - 1, pad.top + ph - hP, bw2, hP);
        ctx.fillStyle = pts[i].isCurrent ? '#f43f5e' : 'rgba(244, 63, 94, 0.72)';
        ctx.fillRect(cx + 1, pad.top + ph - hC, bw2, hC);
        ctx.fillStyle = pts[i].isCurrent ? '#38bdf8' : T.text;
        ctx.font = (pts[i].isCurrent ? '700 ' : '') + '9px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(pts[i].label, cx, pad.top + ph + 6);
      }
      ctx.strokeStyle = T.axis;
      ctx.strokeRect(pad.left, pad.top, pw, ph);
      var legT = [
        { label: '总损耗 Ptot [左轴 W]', color: '#10b981' },
        { label: '共模电容 Cps [右轴 pF] (交错 vs 法拉第屏蔽权衡)', color: '#f43f5e' }
      ];
      lx = pad.left + 4;
      ctx.font = '10px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      for (l = 0; l < legT.length; l++) {
        ctx.fillStyle = legT[l].color; ctx.fillRect(lx, 14, 9, 4);
        ctx.fillStyle = T.textStrong; ctx.fillText(legT[l].label, lx + 12, 16);
        lx += ctx.measureText(legT[l].label).width + 16;
      }
    } else {
      var maxPP = 1;
      for (i = 0; i < pts.length; i++) if (pts[i].pTot > maxPP) maxPP = pts[i].pTot;
      maxPP *= 1.18;
      ctx.strokeStyle = T.grid;
      for (g = 0; g <= 4; g++) {
        gy = pad.top + (ph * g) / 4;
        ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = '#10b981'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText((maxPP * (1 - g / 4)).toFixed(1) + 'W', pad.left - 5, gy);
        ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
        ctx.fillText((100 * (1 - g / 4)).toFixed(0) + '%', pad.left + pw + 5, gy);
      }
      var slP = pw / pts.length;
      var bwP = Math.min(slP * 0.36, 24);
      for (i = 0; i < pts.length; i++) {
        cx = pad.left + (i + 0.5) * slP;
        var h1 = (pts[i].pTot / maxPP) * ph;
        var h2 = (pts[i].lRetPct / 100) * ph;
        ctx.fillStyle = '#10b981'; ctx.fillRect(cx - bwP - 1, pad.top + ph - h1, bwP, h1);
        ctx.fillStyle = '#38bdf8'; ctx.fillRect(cx + 1, pad.top + ph - h2, bwP, h2);
        ctx.fillStyle = pts[i].isCurrent ? '#f59e0b' : T.text;
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText('μ' + pts[i].muR, cx, pad.top + ph + 6);
      }
      ctx.strokeStyle = T.axis;
      ctx.strokeRect(pad.left, pad.top, pw, ph);
      ctx.fillStyle = T.textStrong; ctx.font = '10px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('磁粉芯磁导率 μr 扫参：总损耗 Ptot [绿左] vs 额定感量保留率 [蓝右]', pad.left + 4, 15);
    }
    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  }

  // 8. Generate Factory-Ready Prototype Winding Spec Sheet (Markdown + Printable HTML)
  function generateWindingSpecSheet(sol, params) {
    if (!sol || !params) return { md: '', html: '' };
    var c = sol.core, m = sol.magCkt, wp = sol.windPri, ws = sol.windSec;
    var th = sol.thermal, pr = sol.parasitics, ins = sol.insulProf;
    var isTr = params.compType === 'transformer';
    var rdc25PriMo = (sol.cuPri.rdc / (1 + 0.00393 * Math.max(th.tCuAvg - 25, 0))) * 1e3;
    var rdc25SecMo = sol.cuSec ? ((sol.cuSec.rdc / (1 + 0.00393 * Math.max(th.tCuAvg - 25, 0))) * 1e3) : 0;
    var dateStr = new Date().toISOString().slice(0, 10);

    var buildRows = [];
    buildRows.push(['0 (骨架/垫层)', '骨架筒壁 + 气隙避让垫层', 'Nomex / 麦拉胶带垫厚 ' + (params.gapStandoffMm || 1.5).toFixed(1) + ' mm', '隔离中柱气隙边缘漏磁']);
    if (!isTr) {
      buildRows.push(['1 (主绕组)', wp.wireLabel, wp.turns + ' 匝 · ' + wp.layers + ' 层 (实际 MLT ' + wp.actualMltMm.toFixed(1) + 'mm)', '层间绝缘 ' + (params.insulMm || 0.22) + 'mm' + (wp.nPar > 1 ? (params.transposedPar ? ' · 要求层间换位' : ' · 并绕') : '')]);
    } else if (params.interleave === 'PSP' && ws) {
      var nP1 = Math.ceil(wp.turns * 0.5), nP2 = wp.turns - nP1;
      buildRows.push(['1 (原边 P1)', wp.wireLabel, nP1 + ' 匝 (内半原边)', '两侧挡墙 ' + ins.marginMm.toFixed(1) + 'mm']);
      buildRows.push(['2 (原副边绝缘)', ins.label, '麦拉胶带 ≥ ' + ins.psTapeMm.toFixed(2) + ' mm (≥3层)', pr.faradayShield ? '★ 含 0.05mm 铜箔法拉第屏蔽层 (接原边静点)' : '无屏蔽箔']);
      buildRows.push(['3 (副边 S)', ws.wireLabel, ws.turns + ' 匝 · ' + ws.layers + ' 层 (实际 MLT ' + ws.actualMltMm.toFixed(1) + 'mm)', '出线引至副边引脚']);
      buildRows.push(['4 (原副边绝缘)', ins.label, '麦拉胶带 ≥ ' + ins.psTapeMm.toFixed(2) + ' mm (≥3层)', pr.faradayShield ? '★ 含 0.05mm 铜箔法拉第屏蔽层 (接原边静点)' : '无屏蔽箔']);
      buildRows.push(['5 (原边 P2)', wp.wireLabel, nP2 + ' 匝 (外半原边, 与 P1 串联)', '外包 2 层黄色麦拉胶带固定']);
    } else {
      buildRows.push(['1 (原边 P)', wp.wireLabel, wp.turns + ' 匝 · ' + wp.layers + ' 层 (MLT ' + wp.actualMltMm.toFixed(1) + 'mm)', '两侧挡墙 ' + ins.marginMm.toFixed(1) + 'mm']);
      if (ws) {
        buildRows.push(['2 (原副边绝缘)', ins.label, '麦拉胶带 ≥ ' + ins.psTapeMm.toFixed(2) + ' mm', pr.faradayShield ? '★ 含 0.05mm 法拉第铜箔屏蔽层' : '无屏蔽箔']);
        buildRows.push(['3 (副边 S)', ws.wireLabel, ws.turns + ' 匝 · ' + ws.layers + ' 层 (MLT ' + ws.actualMltMm.toFixed(1) + 'mm)', '外包 2 层麦拉胶带']);
      }
    }
    buildRows.push(['末道工艺', th.potting.label, '绝缘耐温等级: ' + th.insulClass.label, '磁芯外包耐高温胶带 + 浸漆/灌封']);

    var md = [
      '# 高频磁件打样绕制工艺规格书 (Winding Spec Sheet)',
      '',
      '- **生成日期**: ' + dateStr,
      '- **器件类型**: ' + (isTr ? '高频隔离变压器 (Transformer)' : '高频储能 / 谐振电感 (Inductor)'),
      '- **激励工况来源**: ' + (params.waveSourceLabel || '参数化波形'),
      '',
      '## 1. 电气性能与验收指标',
      '| 参数项 | 目标规格 | 验收 / 测试条件 |',
      '| :--- | :--- | :--- |',
      '| 工作频率 fs | ' + (sol.wave.fs / 1e3).toFixed(1) + ' kHz | 额定工况 |',
      '| 有效电感 L' + (isTr ? 'm (原边)' : '') + ' | **' + (m.L * 1e6).toFixed(2) + ' µH ± 5%** | LCR 表 @ ' + Math.min(Math.round(sol.wave.fs / 1e3), 100) + ' kHz / 1.0 Vrms |',
      isTr ? ('| 匝比 Np : Ns & 原边漏感 Llk | **' + wp.turns + ' : ' + ws.turns + '** · Llk ≈ ' + pr.lLeakUh.toFixed(2) + ' µH (副边 ' + pr.lLeakSecUh.toFixed(2) + ' µH) | 短路副边测原边 @ 100 kHz |') : ('| 直流偏置 & 过流抗饱和 | 额定 Ipk=' + sol.wave.iPkPri.toFixed(1) + 'A (L保留 ' + (m.biasCurve ? m.biasCurve.lRetRatedPct.toFixed(0) : '--') + '%) · ' + m.overloadFactor.toFixed(1) + '×过流 Iovl=' + (sol.wave.iPkPri * m.overloadFactor).toFixed(1) + 'A | Isat(80%) ≈ ' + (m.biasCurve ? m.biasCurve.iSat80.toFixed(0) : '--') + ' A |'),
      '| 额定电流 | Idc=' + sol.wave.iDc.toFixed(1) + 'A · Irms=' + sol.wave.iRmsPri.toFixed(1) + 'A · ΔI=' + sol.wave.deltaIPri.toFixed(1) + 'A | ' + (sol.lineCycleSummary && sol.lineCycleSummary.active ? ('50Hz 等效 Irms=' + sol.lineCycleSummary.ipRmsLine.toFixed(1) + 'A') : '连续稳态') + ' |',
      '| 原边最大直流内阻 DCR | **≤ ' + (rdc25PriMo * 1.10).toFixed(2) + ' mΩ** (@25°C, 理论 ' + rdc25PriMo.toFixed(2) + ' mΩ) | 热态 (' + th.tCuAvg.toFixed(0) + '°C) ' + (sol.cuPri.rdc * 1e3).toFixed(2) + ' mΩ |',
      isTr ? ('| 副边最大直流内阻 DCR | **≤ ' + (rdc25SecMo * 1.10).toFixed(2) + ' mΩ** (@25°C) | 热态 ' + (sol.cuSec.rdc * 1e3).toFixed(2) + ' mΩ |') : ('| 气隙边缘涡流 / 端面铁损 | Pfringe=' + sol.pFringeTotEff.toFixed(2) + 'W · Pgap,core=' + (sol.buckets.gapCore || 0).toFixed(2) + 'W | 避让 ' + (params.gapStandoffMm || 1.5).toFixed(1) + 'mm |'),
      '| 分布电容 & 自谐振 SRF | Cw ≈ ' + pr.cSelfEqPf.toFixed(1) + ' pF · **SRF ≈ ' + pr.srfMhz.toFixed(2) + ' MHz** (' + pr.srfRatio.toFixed(1) + '× fs)' + (isTr ? (' · Cps ≈ ' + pr.cPsEffPf.toFixed(0) + ' pF') : '') + ' | 阻抗分析仪扫频校验 |',
      '| 安规耐压 (Hi-Pot) | **' + ins.hipotKv.toFixed(1) + ' kVrms / 60 s** (漏电流 ≤ 1 mA) | ' + ins.label + ' |',
      '',
      '## 2. 磁芯选型与气隙研磨要求',
      '- **磁芯型号**: `' + c.name + '` (' + c.shapeLabel + (c.nStack > 1 ? (' · **' + c.nStack + ' 副并芯**') : '') + ')',
      '- **磁芯材质**: `' + params.coreVendor + ' ' + params.coreGrade + '` (μr=' + params.coreMuR + ', Bsat@100°C=' + (m.bsatInfo.bsat100 * 1e3).toFixed(0) + ' mT, Tc=' + m.bsatInfo.tCurie + '°C)',
      '- **关键尺寸**: Ae=' + c.ae + ' mm² · Amin=' + c.amin + ' mm² · Ve=' + c.ve + ' mm³ · Aw=' + c.aw + ' mm² · 窗高 bw=' + c.bw + ' mm · 窗宽 hw=' + c.hw + ' mm',
      '- **气隙加工**: ' + (m.isDistPowder ? '磁粉芯分布式微气隙（无需磨气隙）' : ('总气隙 **lg = ' + m.gapTotalMm.toFixed(2) + ' mm**，采用 **' + m.nGaps + ' 段分布气隙**（每段垫片/研磨 **' + m.gapSubMm.toFixed(2) + ' mm**），位置：**' + (params.gapLocation === 'all' ? '中柱 + 外柱齐磨' : '仅磨中心柱') + '**，边缘扩散系数 Ff=' + m.Ff.toFixed(3))),
      '- **最窄截面磁密**: Bpk(Amin) = **' + (m.bPkMin * 1e3).toFixed(0) + ' mT** / 热态 Bsat(' + th.tCoreCenter.toFixed(0) + '°C) ' + (m.bsat * 1e3).toFixed(0) + ' mT (' + (m.satRatio * 100).toFixed(0) + '%)',
      '',
      '## 3. 从内到外逐层绕制工艺顺序 (Layer Build-Up)',
      '| 序号 | 绕组 / 绝缘材料 | 规格与匝数 | 工艺与安规说明 |',
      '| :--- | :--- | :--- | :--- |'
    ].concat(buildRows.map(function (r) {
      return '| ' + r[0] + ' | ' + r[1] + ' | ' + r[2] + ' | ' + r[3] + ' |';
    })).concat([
      '',
      '## 4. 热仿真评估 (2D FDM) 与预估 BOM',
      '- **总损耗**: **' + sol.pTot.toFixed(2) + ' W** (铁损 ' + sol.pCoreEff.toFixed(2) + ' W + 铜损 ' + (sol.pCuPriTot + sol.pCuSecTot - sol.pFringeTotEff).toFixed(2) + ' W + 边缘涡流/屏蔽 ' + sol.pFringeTotEff.toFixed(2) + ' W)',
      '- **最热点温度 (2D FDM)**: **' + th.tHotspot.toFixed(1) + ' °C** (ΔT=+' + (th.tHotspot - th.tAmb).toFixed(1) + ' K @ Tamb=' + th.tAmb + '°C · 热点位置: ' + th.hotspotName + ')',
      '- **绝缘等级与热失控**: ' + th.insulClass.label + ' (裕量 ' + (th.insulClass.marginC >= 0 ? '+' : '') + th.insulClass.marginC.toFixed(0) + '°C) · ' + th.runaway.label,
      '- **窗口利用率**: 纯铜 Ku = ' + (sol.ku * 100).toFixed(1) + '% · 径向占窗 = ' + (sol.envFillRatio * 100).toFixed(0) + '%',
      '- **预估 BOM 与质量**: 单颗约 **¥' + sol.cost.totalCny.toFixed(2) + '** · 总重 **' + sol.cost.totalMassG.toFixed(0) + ' g** · 外形 ' + c.outerL + '×' + c.outerW + '×' + c.outerH + ' mm'
    ]).join('\n');

    var html = '<div class="spec-sheet-doc">' +
      '<div style="display:flex; justify-content:space-between; align-items:baseline; border-bottom:2px solid var(--accent); padding-bottom:6px; margin-bottom:10px;">' +
        '<strong style="font-size:15px;">高频磁件打样绕制工艺规格书 · ' + c.name + ' (' + params.coreGrade + ')</strong>' +
        '<span style="font-size:11px; color:var(--text-muted); font-family:var(--font-mono);">' + dateStr + ' · ' + (isTr ? 'Transformer' : 'Inductor') + '</span>' +
      '</div>' +
      '<div class="sys-kv-list" style="display:grid; grid-template-columns:1fr 1fr; gap:6px 14px; margin-bottom:10px; font-size:12px;">' +
        '<div class="sys-kv-row"><span>有效电感 / 测试条件</span><strong>' + (m.L * 1e6).toFixed(2) + ' µH ±5% @ ' + Math.min(Math.round(sol.wave.fs / 1e3), 100) + 'kHz/1V</strong></div>' +
        '<div class="sys-kv-row"><span>磁芯与材质</span><strong>' + c.name + ' · ' + params.coreVendor + ' ' + params.coreGrade + '</strong></div>' +
        '<div class="sys-kv-row"><span>气隙加工方案</span><strong>' + (m.isDistPowder ? '磁粉芯无集中气隙' : (m.gapTotalMm.toFixed(2) + 'mm (' + m.nGaps + '×' + m.gapSubMm.toFixed(2) + 'mm · ' + (params.gapLocation === 'all' ? '中+外柱' : '仅中柱') + ')')) + '</strong></div>' +
        '<div class="sys-kv-row"><span>25°C 最大 DCR 上限</span><strong>原边 ≤ ' + (rdc25PriMo * 1.10).toFixed(2) + ' mΩ' + (isTr ? (' · 副边 ≤ ' + (rdc25SecMo * 1.10).toFixed(2) + ' mΩ') : '') + '</strong></div>' +
        '<div class="sys-kv-row"><span>寄生参数 / 漏感</span><strong>Cw=' + pr.cSelfEqPf.toFixed(1) + 'pF · SRF=' + pr.srfMhz.toFixed(2) + 'MHz' + (isTr ? (' · Llk=' + pr.lLeakUh.toFixed(2) + 'µH') : '') + '</strong></div>' +
        '<div class="sys-kv-row"><span>安规耐压 / 绝缘等级</span><strong>' + ins.hipotKv.toFixed(1) + ' kVrms · ' + th.insulClass.id + '级 (' + th.insulClass.limitC + '°C)</strong></div>' +
        '<div class="sys-kv-row"><span>2D FDM 热点 / 灌封</span><strong>' + th.tHotspot.toFixed(1) + '°C · ' + th.potting.label.split(' ')[0] + '</strong></div>' +
        '<div class="sys-kv-row"><span>预估 BOM / 重量</span><strong>¥' + sol.cost.totalCny.toFixed(2) + ' · ' + sol.cost.totalMassG.toFixed(0) + 'g · Ku=' + (sol.ku * 100).toFixed(1) + '%</strong></div>' +
      '</div>' +
      '<div style="font-size:12px; font-weight:700; margin:8px 0 4px;">从内到外逐层绕制顺序表 (Layer-by-Layer Build)</div>' +
      '<table class="data-table" style="font-size:11.5px;"><thead><tr><th>工序层序</th><th>材料 / 线材规格</th><th>匝数与尺寸</th><th>工艺与安规要求</th></tr></thead><tbody>' +
      buildRows.map(function (r) {
        return '<tr><td><strong>' + r[0] + '</strong></td><td>' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[3] + '</td></tr>';
      }).join('') +
      '</tbody></table></div>';

    if (sol.integrated && sol.integrated.enabled) {
      var igS = sol.integrated;
      md += '\n\n## 5. 磁集成共用边柱磁通与逐柱饱和校核\n' +
        '- **集成构型**: ' + igS.topoLabel + '\n' +
        '- **体积守恒校验**: 集成总有效体积 ' + igS.veIntegratedMm3 + ' mm³ vs 分立 ' + igS.veSeparateMm3 + ' mm³（共用段 ' + igS.veSharedMm3 + ' mm³，误差 ' + igS.volErrPct.toFixed(2) + '%）\n' +
        '- **铁损抵消效益**: 集成总铁损 **' + igS.pCoreIntegratedW.toFixed(2) + ' W** vs 分立 ' + igS.pCoreSeparateW.toFixed(2) + ' W（净节省 ' + (igS.pCoreSavingW >= 0 ? '+' : '') + igS.pCoreSavingW.toFixed(2) + ' W / ' + igS.savingPct.toFixed(1) + '%）\n' +
        '| 磁柱 | 磁通叠加式 | Ae (mm²) | 瞬时 Bmax | 包络 Benv | %Bsat | 判定 |\n| :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n' +
        igS.legs.map(function (l) {
          return '| ' + l.name + ' | ' + l.formula + ' | ' + l.aeMm2 + ' | ' + l.bMaxMt.toFixed(1) + ' mT | ' + l.bEnvMt.toFixed(1) + ' mT | ' + l.utilPct.toFixed(1) + '% | ' + l.status + ' |';
        }).join('\n');
    }

    return { md: md, html: html };
  }

  // 9. Magnetic Integration Multi-Leg Instantaneous Flux Density Chart B_leg(t) vs Bsat(T)
  function renderIntegratedLegFluxChart(canvas, sol) {
    var setup = setupCanvas(canvas, 245);
    if (!setup || !sol || !sol.integrated || !sol.integrated.enabled) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var ig = sol.integrated;
    var legs = ig.legs || [];
    if (!legs.length) return;

    var pad = { left: 54, right: 20, top: 38, bottom: 26 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    var bLim = 120;
    var bsatMin = Infinity;
    for (var i = 0; i < legs.length; i++) {
      if (legs[i].bMaxMt > bLim) bLim = legs[i].bMaxMt;
      if (legs[i].bsatMt < bsatMin) bsatMin = legs[i].bsatMt;
    }
    bLim = Math.max(bLim * 1.16, bsatMin * 1.08);

    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText((bLim * (1 - 2 * g / 4)).toFixed(0) + 'mT', pad.left - 6, gy);
    }
    for (var gxIdx = 0; gxIdx <= 4; gxIdx++) {
      var gx = pad.left + (pw * gxIdx) / 4;
      ctx.beginPath(); ctx.moveTo(gx, pad.top); ctx.lineTo(gx, pad.top + ph); ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText((gxIdx * 0.25).toFixed(2) + ' Ts', gx, pad.top + ph + 5);
    }

    function yOf(bMt) { return pad.top + ph * (0.5 - 0.5 * (bMt / bLim)); }

    // ±Bsat red dashed limits
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    var yPosSat = yOf(bsatMin), yNegSat = yOf(-bsatMin);
    ctx.beginPath();
    ctx.moveTo(pad.left, yPosSat); ctx.lineTo(pad.left + pw, yPosSat);
    ctx.moveTo(pad.left, yNegSat); ctx.lineTo(pad.left + pw, yNegSat);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f87171';
    ctx.font = '9.5px ui-monospace, monospace';
    ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.fillText('±Bsat(T) = ' + bsatMin.toFixed(0) + ' mT', pad.left + pw - 4, yPosSat - 2);

    var palette = {
      main_center: '#38bdf8',
      tr2_center: '#60a5fa',
      lr_center: '#10b981',
      shared_a: '#a855f7',
      shared_b: '#f43f5e',
      t2_outer: '#f59e0b',
      main_outer: '#f59e0b',
      lr_outer: '#94a3b8'
    };

    var lx = pad.left + 2, ly = 12;
    ctx.font = '10px system-ui, -apple-system, sans-serif';
    for (i = 0; i < legs.length; i++) {
      var lg = legs[i];
      var arr = lg.bWaveMt;
      var col = palette[lg.id] || '#38bdf8';
      ctx.strokeStyle = col;
      ctx.lineWidth = lg.isShared ? 2.6 : 1.65;
      if (lg.id.indexOf('outer') >= 0) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (var k = 0; k < arr.length; k++) {
        var px = pad.left + (pw * k) / Math.max(arr.length - 1, 1);
        var py = yOf(arr[k]);
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Legend chip
      var lbl = lg.name.replace(/\s*\(.*?\)/g, '') + ' ' + lg.bMaxMt.toFixed(0) + 'mT';
      var tw = ctx.measureText(lbl).width + 18;
      if (lx + tw > W - 10) { lx = pad.left + 2; ly += 13; }
      ctx.fillStyle = col;
      ctx.fillRect(lx, ly - 2, 9, lg.isShared ? 4.5 : 3);
      ctx.fillStyle = T.textStrong;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(lbl, lx + 12, ly);
      lx += tw;
    }

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);
  }

  // 10. Magnetic Integration Per-Leg Bmax/Benv Saturation & Core Loss Table
  function renderIntegratedLegTable(containerId, sol) {
    var box = document.getElementById(containerId);
    if (!box) return;
    if (!sol || !sol.integrated || !sol.integrated.enabled) {
      box.innerHTML = '';
      return;
    }
    var ig = sol.integrated;
    var warnHtml = (ig.splitWarnings && ig.splitWarnings.length)
      ? ('<div class="opt-banner" style="border-color:rgba(244,63,94,0.55); color:#f43f5e; margin-bottom:8px;">⚠ ' + ig.splitWarnings.join(' · ') + '</div>')
      : '';
    var summaryHtml =
      '<div class="mag-integ-summary-strip">' +
        '<div class="mag-integ-kpi"><span>集成总铁损 vs 分立</span><strong>' + ig.pCoreIntegratedW.toFixed(2) + ' W <small>vs ' + ig.pCoreSeparateW.toFixed(2) + ' W</small></strong></div>' +
        '<div class="mag-integ-kpi"><span>磁集成铁损净节省</span><strong style="color:' + (ig.pCoreSavingW >= 0 ? 'var(--green)' : 'var(--red)') + ';">' + (ig.pCoreSavingW >= 0 ? '+' : '') + ig.pCoreSavingW.toFixed(2) + ' W (' + ig.savingPct.toFixed(1) + '%)</strong></div>' +
        '<div class="mag-integ-kpi"><span>共用柱磁通抵消率</span><strong>柱A ' + ig.cancelAPct.toFixed(1) + '%' + (ig.topo === 'tr1_tr2_lr' ? (' · 柱B ' + ig.cancelBPct.toFixed(1) + '%') : '') + '</strong></div>' +
        '<div class="mag-integ-kpi"><span>总体积守恒校验</span><strong>' + ig.veIntegratedMm3 + ' / ' + ig.veSeparateMm3 + ' mm³ (误差 ' + ig.volErrPct.toFixed(2) + '%)</strong></div>' +
      '</div>';

    var rows = ig.legs.map(function (lg) {
      var stCls = lg.status === 'SAT' ? 'badge-hard' : (lg.status === 'WARN' ? 'badge-pzvs' : 'badge-zvs');
      var stTxt = lg.status === 'SAT' ? '⚠ 饱和超限' : (lg.status === 'WARN' ? '⚠ 裕量偏紧' : '✓ 安全');
      return '<tr' + (lg.isShared ? ' style="background:rgba(168,85,247,0.08);"' : '') + '>' +
        '<td><strong>' + lg.name + '</strong></td>' +
        '<td style="font-family:var(--font-mono); font-size:11px;">' + lg.formula + '</td>' +
        '<td>' + lg.aeMm2 + '</td>' +
        '<td class="num-bold">' + lg.bMaxMt.toFixed(1) + ' mT</td>' +
        '<td>' + lg.bEnvMt.toFixed(1) + ' mT</td>' +
        '<td>' + lg.deltaBMt.toFixed(1) + ' mT</td>' +
        '<td class="num-bold">' + lg.utilPct.toFixed(1) + '%</td>' +
        '<td>' + (lg.veMm3 > 0 ? (lg.pCoreW.toFixed(2) + ' W') : '—') + '</td>' +
        '<td><span class="badge ' + stCls + '">' + stTxt + '</span></td>' +
      '</tr>';
    }).join('');

    box.innerHTML = warnHtml + summaryHtml +
      '<div class="table-scroll" style="margin-top:8px;"><table class="data-table" style="font-size:11.5px;">' +
        '<thead><tr><th>物理磁柱</th><th>磁通叠加公式</th><th>Ae (mm²)</th><th>瞬时 Bmax</th><th>包络 Benv</th><th>ΔB</th><th>%Bsat(T)</th><th>分段铁损</th><th>饱和判定</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table></div>';
  }

  // 7. Render 4 Gold-Standard Reference Cards (Efficiency, Cost, Balanced, Min-Volume) + Top-8 Table
  function renderOptRecommendations(cardsId, tbodyId, optRes) {
    var box = document.getElementById(cardsId);
    if (box && optRes) {
      var isW = optRes.optGoal === 'weighted';
      var specs = [
        { key: 'eff', title: isW ? '🏆 加权效率最优方案' : '🏆 效率最优参考方案', color: '#10b981', item: optRes.effOpt, desc: isW ? '25%/50%/100% 轻满载加权总损最低' : '满载总损耗最低 · 多段气隙 + 低损磁材' },
        { key: 'cost', title: '💰 成本最优参考方案', color: '#f59e0b', item: optRes.costOpt, desc: '满足饱和与温升约束下的最低 BOM 成本' },
        { key: 'bal', title: '⚖️ 综合性价比最优方案', color: '#a855f7', item: optRes.balOpt, desc: '损耗、成本与体积帕累托拐点' },
        { key: 'vol', title: '📦 最高功率密度方案', color: '#38bdf8', item: optRes.volOpt, desc: '满足所有热磁约束下的最小封装体积' }
      ];
      box.innerHTML = specs.map(function (sp) {
        var it = sp.item;
        if (!it) return '';
        var p = it.params, s = it.sol;
        var gapTxt = s.magCkt.isDistPowder ? '磁粉芯微气隙' : (s.magCkt.gapTotalMm.toFixed(2) + 'mm (' + s.magCkt.nGaps + '段)');
        return '<div class="sys-design-card">' +
          '<div class="sys-design-head" style="color:' + sp.color + ';">' + sp.title + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted); margin-bottom:8px;">' + sp.desc + '</div>' +
          '<div class="sys-kv-list">' +
            '<div class="sys-kv-row"><span>磁芯与材料</span><strong>' + s.core.name + ' · ' + p.coreGrade + '</strong></div>' +
            '<div class="sys-kv-row"><span>总损耗 / 效率</span><strong style="color:' + sp.color + ';">' + s.pTot.toFixed(2) + ' W (' + s.compEffPct.toFixed(2) + '%)</strong></div>' +
            '<div class="sys-kv-row"><span>预估 BOM 成本</span><strong>¥' + s.cost.totalCny.toFixed(2) + ' (' + s.cost.volCm3.toFixed(1) + ' cm³)</strong></div>' +
            '<div class="sys-kv-row"><span>匝数与绕组</span><strong>' + p.turnsPri + 'T' + (p.compType === 'transformer' ? ':' + p.turnsSec + 'T' : '') + ' · ' + s.windPri.wireLabel + '</strong></div>' +
            '<div class="sys-kv-row"><span>气隙与磁密</span><strong>' + gapTxt + ' · Amin=' + ((s.magCkt.bPkMin || s.magCkt.bPk) * 1e3).toFixed(0) + 'mT</strong></div>' +
            '<div class="sys-kv-row"><span>热点温升 / 填充</span><strong>Thot=' + s.thermal.tHotspot.toFixed(1) + '°C · Ku=' + (s.ku * 100).toFixed(1) + '%</strong></div>' +
          '</div>' +
          '<button type="button" class="btn-outline" style="width:100%; margin-top:10px;" data-mag-apply-opt="' + sp.key + '">一键应用到 3D 仿真模型</button>' +
        '</div>';
      }).join('');
    }

    var tb = document.getElementById(tbodyId);
    if (tb && optRes && optRes.top8) {
      tb.innerHTML = optRes.top8.map(function (entry, idx) {
        var it = entry.item;
        var p = it.params, s = it.sol;
        var badges = entry.tags.map(function (tg) {
          var cls = tg.indexOf('效率') >= 0 ? 'badge-zvs' : (tg.indexOf('成本') >= 0 ? 'badge-pzvs' : 'badge-line');
          return '<span class="badge ' + cls + '">' + tg + '</span>';
        }).join(' ');
        var gapTxt = s.magCkt.isDistPowder ? '分布微气隙' : (s.magCkt.gapTotalMm.toFixed(2) + 'mm/' + s.magCkt.nGaps + '段');
        return '<tr class="' + (idx === 0 ? 'bb-matrix-best' : '') + '">' +
          '<td>' + (badges || ('#' + (idx + 1))) + '</td>' +
          '<td><strong>' + s.core.name + '</strong> · ' + p.coreGrade + '</td>' +
          '<td>' + p.turnsPri + 'T' + (p.compType === 'transformer' ? ':' + p.turnsSec + 'T' : '') + ' · ' + s.windPri.wireLabel + '</td>' +
          '<td>' + gapTxt + '</td>' +
          '<td class="num-bold">' + s.pTot.toFixed(2) + ' W <span style="color:var(--text-muted);font-weight:400;">(' + (s.pCoreEff || s.coreLoss.pTotal).toFixed(1) + '铁+' + (s.pCuPriTot + s.pCuSecTot).toFixed(1) + '铜)</span></td>' +
          '<td>' + s.thermal.tHotspot.toFixed(1) + '°C · ' + ((s.magCkt.bPkMin || s.magCkt.bPk) * 1e3).toFixed(0) + 'mT</td>' +
          '<td class="num-bold">¥' + s.cost.totalCny.toFixed(2) + '</td>' +
          '<td><button type="button" class="btn-mini" data-mag-apply-row="' + idx + '">应用</button></td></tr>';
      }).join('');
    }
  }

  DABCyclo.MagVisuals = {
    renderWaveFluxChart: renderWaveFluxChart,
    renderHarmonicChart: renderHarmonicChart,
    renderBiasCurveChart: renderBiasCurveChart,
    renderTurnsSweepChart: renderTurnsSweepChart,
    renderSecondSweepChart: renderSecondSweepChart,
    generateWindingSpecSheet: generateWindingSpecSheet,
    renderIntegratedLegFluxChart: renderIntegratedLegFluxChart,
    renderIntegratedLegTable: renderIntegratedLegTable,
    renderLossDonut: renderLossDonut,
    renderThermalBars: renderThermalBars,
    renderCalcSteps: renderCalcSteps,
    renderParetoChart: renderParetoChart,
    renderOptRecommendations: renderOptRecommendations
  };
})(window);
