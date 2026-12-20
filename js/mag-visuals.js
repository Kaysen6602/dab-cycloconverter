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
      bg: isLight ? '#f8fafc' : '#0b1220',
      grid: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.12)',
      axis: isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(148, 163, 184, 0.28)',
      text: isLight ? '#334155' : '#94a3b8',
      textStrong: isLight ? '#0f172a' : '#f1f5f9',
      track: isLight ? '#e2e8f0' : '#1e293b'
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
      { label: '内层绕组 (气隙邻近)', temp: th.tWindInner, color: '#ef4444' },
      { label: '中心柱铁芯内部', temp: th.tCoreCenter, color: '#f97316' },
      { label: '外层绕组表面', temp: th.tWindOuter, color: '#f59e0b' },
      { label: '外柱 / 磁轭表面', temp: th.tCoreOuter, color: '#eab308' },
      { label: '磁件等效外表面', temp: th.tSurf, color: '#10b981' },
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

  // 7. Render 3 Gold-Standard Reference Cards (Efficiency-Opt, Cost-Opt, Balanced) + Top-8 Table
  function renderOptRecommendations(cardsId, tbodyId, optRes) {
    var box = document.getElementById(cardsId);
    if (box && optRes) {
      var specs = [
        { key: 'eff', title: '🏆 效率最优参考方案', color: '#10b981', item: optRes.effOpt, desc: '总损耗最低 · 多段气隙 + 低损磁材' },
        { key: 'cost', title: '💰 成本最优参考方案', color: '#f59e0b', item: optRes.costOpt, desc: '满足饱和与温升约束下的最低 BOM 成本' },
        { key: 'bal', title: '⚖️ 综合性价比最优方案', color: '#a855f7', item: optRes.balOpt, desc: '损耗、成本与体积帕累托拐点' }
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
    renderLossDonut: renderLossDonut,
    renderThermalBars: renderThermalBars,
    renderCalcSteps: renderCalcSteps,
    renderParetoChart: renderParetoChart,
    renderOptRecommendations: renderOptRecommendations
  };
})(window);
