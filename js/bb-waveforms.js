(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var HF_PAD = { left: 58, right: 58, top: 26, bottom: 24 };
  var PHASE_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a855f7'];

  function getThemeColors() {
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      bg: isLight ? '#f8fafc' : '#0b1220',
      grid: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.11)',
      axis: isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(148, 163, 184, 0.28)',
      text: isLight ? '#334155' : '#94a3b8',
      textStrong: isLight ? '#0f172a' : '#e2e8f0',
      cursor: '#f43f5e',
      vsw: '#0ea5e9',
      vsense: '#fbbf24',
      itot: '#ec4899',
      icl: '#10b981',
      ich: '#8b5cf6',
      dvh: '#f59e0b',
      vgs: '#38bdf8',
      vds: '#a78bfa',
      ichDev: '#10b981',
      idiode: '#f97316',
      stateColors: {
        0: isLight ? '#cbd5e1' : '#1e293b',
        1: '#10b981',
        2: '#06b6d4',
        3: '#f97316',
        4: isLight ? '#86efac' : '#166534'
      }
    };
  }

  function setupCanvas(canvas) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 300);
    var h = Math.max(rect.height, 150);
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

  function fmtAxis(v) {
    var a = Math.abs(v);
    return a >= 100 ? v.toFixed(0) : (a >= 10 ? v.toFixed(1) : v.toFixed(2));
  }

  function minMaxPadding(minV, maxV, padFrac, includeZero) {
    var lo = includeZero ? Math.min(minV, 0) : minV;
    var hi = includeZero ? Math.max(maxV, 0) : maxV;
    var span = hi - lo;
    if (span < 1e-4) {
      var mag = Math.max(Math.abs(hi), 1);
      return [lo - 0.5 * mag, hi + 0.5 * mag];
    }
    var p = span * (padFrac || 0.14);
    return [lo - p, hi + p];
  }

  function drawGridBox(ctx, x, y, w, h, C, yMin, yMax, tickColor) {
    ctx.fillStyle = C.bg;
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    for (var i = 0; i <= 10; i++) {
      var gx = x + (w * i) / 10;
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (var j = 0; j <= 4; j++) {
      var gy = y + (h * j) / 4;
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();

      var val = yMax - ((yMax - yMin) * j) / 4;
      ctx.fillStyle = tickColor || C.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(fmtAxis(val), x - 6, gy);
    }

    if (yMin < 0 && yMax > 0) {
      var zy = y + h * (yMax / (yMax - yMin));
      ctx.strokeStyle = C.axis;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, zy);
      ctx.lineTo(x + w, zy);
      ctx.stroke();
    }

    ctx.strokeStyle = C.axis;
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
  }

  function drawRightTicks(ctx, x, y, w, h, rMin, rMax, color, unitLabel) {
    ctx.fillStyle = color;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (var j = 0; j <= 4; j += 2) {
      var gy = y + (h * j) / 4;
      var val = rMax - ((rMax - rMin) * j) / 4;
      ctx.fillText(fmtAxis(val) + (j === 0 && unitLabel ? unitLabel : ''), x + w + 5, gy);
    }
  }

  function drawLineSeries(ctx, x, y, w, h, yMin, yMax, arr2Ts, color, lineW, dashed) {
    var M = arr2Ts.length;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW || 2;
    if (dashed) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (var i = 0; i < M; i++) {
      var px = x + (w * i) / (M - 1);
      var py = y + h * (1 - (arr2Ts[i] - yMin) / Math.max(yMax - yMin, 1e-9));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  function tile2Ts(arr) {
    var N = arr.length;
    var out = new Float64Array(2 * N);
    for (var i = 0; i < N; i++) {
      out[i] = arr[i];
      out[i + N] = arr[i];
    }
    return out;
  }

  function drawLegend(ctx, x, y, items, C) {
    var curX = x;
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      ctx.fillStyle = it.color;
      ctx.fillRect(curX, y - 2, 11, 4);
      ctx.fillStyle = C.textStrong;
      ctx.fillText(it.label, curX + 15, y);
      curX += ctx.measureText(it.label).width + 26;
    }
  }

  function renderHfScope(canvas, sol, tauCursor, opts, hoverTau) {
    var setup = setupCanvas(canvas);
    if (!setup || !sol || !sol.cycle) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();
    var cyc = sol.cycle;
    var showItot = !opts || opts.showItot !== false;
    var showVsense = !opts || opts.showVsense !== false;
    var showDv = opts && opts.showDv;

    ctx.clearRect(0, 0, W, H);
    var pw = W - HF_PAD.left - HF_PAD.right;
    var availH = H - HF_PAD.top - HF_PAD.bottom - 26;
    var h1 = Math.round(availH * 0.44);
    var h2 = Math.round(availH * 0.28);
    var h3 = availH - h1 - h2;

    var y1 = HF_PAD.top;
    var y2 = y1 + h1 + 13;
    var y3 = y2 + h2 + 13;

    // Panel 1: Multi-phase inductor currents + iL_tot
    var minI = Infinity, maxI = -Infinity;
    for (var ph = 0; ph < cyc.nActive; ph++) {
      var arr = cyc.iPh[ph];
      for (var k = 0; k < arr.length; k++) {
        if (arr[k] < minI) minI = arr[k];
        if (arr[k] > maxI) maxI = arr[k];
      }
    }
    var range1 = minMaxPadding(minI, maxI, 0.16, true);
    drawGridBox(ctx, HF_PAD.left, y1, pw, h1, C, range1[0], range1[1], PHASE_COLORS[0]);

    var leg1 = [];
    for (ph = 0; ph < cyc.nActive; ph++) {
      drawLineSeries(ctx, HF_PAD.left, y1, pw, h1, range1[0], range1[1], tile2Ts(cyc.iPh[ph]), PHASE_COLORS[ph], 2.0, false);
      leg1.push({ label: 'iL' + (ph + 1), color: PHASE_COLORS[ph] });
    }

    if (showItot) {
      var minTot = Infinity, maxTot = -Infinity;
      for (k = 0; k < cyc.iLTotArr.length; k++) {
        if (cyc.iLTotArr[k] < minTot) minTot = cyc.iLTotArr[k];
        if (cyc.iLTotArr[k] > maxTot) maxTot = cyc.iLTotArr[k];
      }
      var rangeTot = minMaxPadding(minTot, maxTot, 0.22, true);
      drawLineSeries(ctx, HF_PAD.left, y1, pw, h1, rangeTot[0], rangeTot[1], tile2Ts(cyc.iLTotArr), C.itot, 2.2, true);
      drawRightTicks(ctx, HF_PAD.left, y1, pw, h1, rangeTot[0], rangeTot[1], C.itot, 'A');
      leg1.push({ label: '总电流 iL_tot (右轴)', color: C.itot });
    }
    drawLegend(ctx, HF_PAD.left + 6, y1 - 12, leg1, C);

    // Panel 2: vSW1 and optional vsense1 (mV)
    var range2 = [-0.08 * cyc.vH, 1.15 * cyc.vH];
    drawGridBox(ctx, HF_PAD.left, y2, pw, h2, C, range2[0], range2[1], C.vsw);
    drawLineSeries(ctx, HF_PAD.left, y2, pw, h2, range2[0], range2[1], tile2Ts(cyc.vSwPh[0]), C.vsw, 2.0, false);
    var leg2 = [{ label: '桥臂电压 vSW1 (V)', color: C.vsw }];

    if (showVsense) {
      var vsMv = new Float64Array(cyc.vSensePh[0].length);
      var minS = Infinity, maxS = -Infinity;
      for (k = 0; k < vsMv.length; k++) {
        vsMv[k] = cyc.vSensePh[0][k] * 1e3;
        if (vsMv[k] < minS) minS = vsMv[k];
        if (vsMv[k] > maxS) maxS = vsMv[k];
      }
      var rangeS = minMaxPadding(minS, maxS, 0.18, true);
      drawLineSeries(ctx, HF_PAD.left, y2, pw, h2, rangeS[0], rangeS[1], tile2Ts(vsMv), C.vsense, 1.6, true);
      drawRightTicks(ctx, HF_PAD.left, y2, pw, h2, rangeS[0], rangeS[1], C.vsense, 'mV');
      leg2.push({ label: '0.3mΩ 采样 vsense1 (mV 右轴)', color: C.vsense });
    }
    drawLegend(ctx, HF_PAD.left + 6, y2 - 10, leg2, C);

    // Panel 3: Electrolytic Capacitor Currents iCL, iCH (+ optional dVH ripple)
    var minC = Infinity, maxC = -Infinity;
    for (k = 0; k < cyc.iClArr.length; k++) {
      if (cyc.iClArr[k] < minC) minC = cyc.iClArr[k];
      if (cyc.iClArr[k] > maxC) maxC = cyc.iClArr[k];
      if (cyc.iChArr[k] < minC) minC = cyc.iChArr[k];
      if (cyc.iChArr[k] > maxC) maxC = cyc.iChArr[k];
    }
    var range3 = minMaxPadding(minC, maxC, 0.18, true);
    drawGridBox(ctx, HF_PAD.left, y3, pw, h3, C, range3[0], range3[1], C.ich);
    drawLineSeries(ctx, HF_PAD.left, y3, pw, h3, range3[0], range3[1], tile2Ts(cyc.iChArr), C.ich, 2.0, false);
    drawLineSeries(ctx, HF_PAD.left, y3, pw, h3, range3[0], range3[1], tile2Ts(cyc.iClArr), C.icl, 1.8, false);
    var leg3 = [
      { label: '高压电解电容 iCH (A)', color: C.ich },
      { label: '低压电解电容 iCL (A)', color: C.icl }
    ];
    if (showDv) {
      var dvhMv = new Float64Array(cyc.vRippleHArr.length);
      var minV = Infinity, maxV = -Infinity;
      for (k = 0; k < dvhMv.length; k++) {
        dvhMv[k] = cyc.vRippleHArr[k] * 1e3;
        if (dvhMv[k] < minV) minV = dvhMv[k];
        if (dvhMv[k] > maxV) maxV = dvhMv[k];
      }
      var rV = minMaxPadding(minV, maxV, 0.2, true);
      drawLineSeries(ctx, HF_PAD.left, y3, pw, h3, rV[0], rV[1], tile2Ts(dvhMv), C.dvh, 1.6, true);
      drawRightTicks(ctx, HF_PAD.left, y3, pw, h3, rV[0], rV[1], C.dvh, 'mV');
      leg3.push({ label: 'ΔvCH 纹波 (mV 右轴)', color: C.dvh });
    }
    drawLegend(ctx, HF_PAD.left + 6, y3 - 10, leg3, C);

    // X-axis ticks (0 .. 2 Ts)
    ctx.fillStyle = C.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var tx = 0; tx <= 4; tx++) {
      var tauVal = tx * 0.5;
      var px = HF_PAD.left + (pw * tauVal) / 2;
      ctx.fillText(tauVal.toFixed(1) + ' Ts', px, y3 + h3 + 5);
    }

    // Hover & main cursor lines
    if (typeof hoverTau === 'number' && isFinite(hoverTau)) {
      var hx = HF_PAD.left + pw * (Math.max(0, Math.min(2, hoverTau)) / 2);
      ctx.strokeStyle = C.text;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, y1);
      ctx.lineTo(hx, y3 + h3);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    var cx = HF_PAD.left + pw * (Math.max(0, Math.min(2, tauCursor)) / 2);
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, y1 - 4);
    ctx.lineTo(cx, y3 + h3 + 2);
    ctx.stroke();
  }

  function renderPwmTimeline(canvas, sol, tauCursor) {
    var setup = setupCanvas(canvas);
    if (!setup || !sol || !sol.cycle) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();
    var cyc = sol.cycle;
    var N = cyc.tau.length;

    ctx.clearRect(0, 0, W, H);
    var padL = 56, padR = 16, padT = 18, padB = 24;
    var pw = W - padL - padR;
    var rows = [];
    for (var ph = 0; ph < cyc.nPhasesTotal; ph++) {
      rows.push({ label: 'QH' + (ph + 1), arr: cyc.stateHPh[ph], shed: ph >= cyc.nActive });
      rows.push({ label: 'QL' + (ph + 1), arr: cyc.stateLPh[ph], shed: ph >= cyc.nActive });
    }
    var rowH = (H - padT - padB) / rows.length;
    var barH = Math.max(Math.min(rowH * 0.62, 22), 10);

    for (var r = 0; r < rows.length; r++) {
      var ry = padT + r * rowH + 0.5 * rowH;
      var row = rows[r];

      ctx.fillStyle = row.shed ? C.text : C.textStrong;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(row.label, padL - 8, ry);

      ctx.globalAlpha = row.shed ? 0.28 : 1;
      for (var c = 0; c < 2 * N; c++) {
        var code = row.arr[c % N];
        var bx = padL + (pw * c) / (2 * N);
        var bw = Math.ceil(pw / (2 * N)) + 0.4;
        ctx.fillStyle = C.stateColors[code] || C.stateColors[0];
        ctx.fillRect(bx, ry - barH / 2, bw, barH);
      }
      ctx.globalAlpha = 1;
    }

    // X-axis ticks & cursor
    ctx.fillStyle = C.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var tx = 0; tx <= 4; tx++) {
      var tv = tx * 0.5;
      ctx.fillText(tv.toFixed(1) + ' Ts', padL + (pw * tv) / 2, H - padB + 5);
    }

    var cx = padL + pw * (Math.max(0, Math.min(2, tauCursor)) / 2);
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, padT - 4);
    ctx.lineTo(cx, H - padB);
    ctx.stroke();
  }

  function renderDeviceInspector(canvas, sol, swId, tauCursor, hoverTau) {
    var setup = setupCanvas(canvas);
    if (!setup || !sol || !sol.cycle) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();
    var cyc = sol.cycle;

    var isH = /^QH/.test(swId);
    var phIdx = Math.max(0, Math.min(cyc.nPhasesTotal - 1, (parseInt(swId.slice(2), 10) || 1) - 1));
    var N = cyc.tau.length;
    var gsArr = isH ? cyc.gsHPh[phIdx] : cyc.gsLPh[phIdx];
    var iChArr = isH ? cyc.iQHPh[phIdx] : cyc.iQLPh[phIdx];
    var iDiArr = isH ? cyc.iDhPh[phIdx] : cyc.iDlPh[phIdx];
    var vSwArr = cyc.vSwPh[phIdx];

    var vdsArr = new Float64Array(N);
    var vgsArr = new Float64Array(N);
    var vgsDrive = isH ? cyc.effH.vgs : cyc.effL.vgs;
    for (var i = 0; i < N; i++) {
      vdsArr[i] = isH ? Math.max(cyc.vH - vSwArr[i], 0) : Math.max(vSwArr[i], 0);
      vgsArr[i] = gsArr[i] ? vgsDrive : 0;
    }

    ctx.clearRect(0, 0, W, H);
    var pw = W - HF_PAD.left - HF_PAD.right;
    var availH = H - HF_PAD.top - HF_PAD.bottom - 14;
    var hTop = Math.round(availH * 0.48);
    var hBot = availH - hTop;
    var yTop = HF_PAD.top;
    var yBot = yTop + hTop + 14;

    // Top: Vds and Vgs
    var rV = [-0.08 * cyc.vH, 1.15 * cyc.vH];
    drawGridBox(ctx, HF_PAD.left, yTop, pw, hTop, C, rV[0], rV[1], C.vds);
    drawLineSeries(ctx, HF_PAD.left, yTop, pw, hTop, rV[0], rV[1], tile2Ts(vdsArr), C.vds, 2.1, false);
    drawLineSeries(ctx, HF_PAD.left, yTop, pw, hTop, -2, vgsDrive * 1.4, tile2Ts(vgsArr), C.vgs, 1.7, true);
    drawRightTicks(ctx, HF_PAD.left, yTop, pw, hTop, -2, vgsDrive * 1.4, C.vgs, 'V');
    drawLegend(ctx, HF_PAD.left + 6, yTop - 12, [
      { label: swId + ' Vds (V)', color: C.vds },
      { label: 'Vgs 驱动 (V 右轴)', color: C.vgs }
    ], C);

    // Bottom: Channel current and body diode current
    var minI = Infinity, maxI = -Infinity;
    for (i = 0; i < N; i++) {
      if (iChArr[i] < minI) minI = iChArr[i];
      if (iChArr[i] > maxI) maxI = iChArr[i];
      if (iDiArr[i] > maxI) maxI = iDiArr[i];
    }
    var rI = minMaxPadding(minI, maxI, 0.18, true);
    drawGridBox(ctx, HF_PAD.left, yBot, pw, hBot, C, rI[0], rI[1], C.ichDev);
    drawLineSeries(ctx, HF_PAD.left, yBot, pw, hBot, rI[0], rI[1], tile2Ts(iChArr), C.ichDev, 2.1, false);
    drawLineSeries(ctx, HF_PAD.left, yBot, pw, hBot, rI[0], rI[1], tile2Ts(iDiArr), C.idiode, 1.9, false);
    drawLegend(ctx, HF_PAD.left + 6, yBot - 10, [
      { label: '沟道电流 Id,ch (A)', color: C.ichDev },
      { label: '体二极管电流 Idiode (A)', color: C.idiode }
    ], C);

    ctx.fillStyle = C.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var tx = 0; tx <= 4; tx++) {
      var tv = tx * 0.5;
      ctx.fillText(tv.toFixed(1) + ' Ts', HF_PAD.left + (pw * tv) / 2, yBot + hBot + 5);
    }

    if (typeof hoverTau === 'number' && isFinite(hoverTau)) {
      var hx = HF_PAD.left + pw * (Math.max(0, Math.min(2, hoverTau)) / 2);
      ctx.strokeStyle = C.text;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, yTop);
      ctx.lineTo(hx, yBot + hBot);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    var cx = HF_PAD.left + pw * (Math.max(0, Math.min(2, tauCursor)) / 2);
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, yTop - 4);
    ctx.lineTo(cx, yBot + hBot + 2);
    ctx.stroke();
  }

  function renderRippleCurves(canvas, sol, hoverD) {
    var setup = setupCanvas(canvas);
    if (!setup || !sol || !sol.cycle) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();
    var data = DABCyclo.BBPhysics.computeRippleCancellationCurves();
    var dArr = data.dArr;
    var M = dArr.length;

    ctx.clearRect(0, 0, W, H);
    var pad = { left: 56, right: 24, top: 30, bottom: 30 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    drawGridBox(ctx, pad.left, pad.top, pw, ph, C, 0, 1.05, C.text);
    var colors = { 1: '#64748b', 2: '#38bdf8', 3: '#f59e0b', 4: '#10b981' };
    var leg = [];

    for (var N = 1; N <= 4; N++) {
      var arr = data.kCancel[N];
      ctx.strokeStyle = colors[N];
      ctx.lineWidth = N === sol.cycle.nActive ? 2.8 : 1.7;
      ctx.beginPath();
      for (var i = 0; i < M; i++) {
        var px = pad.left + pw * ((dArr[i] - 0.02) / 0.96);
        var py = pad.top + ph * (1 - arr[i] / 1.05);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      leg.push({ label: N + '相 K_cancel' + (N === sol.cycle.nActive ? ' (当前)' : ''), color: colors[N] });
    }
    drawLegend(ctx, pad.left + 8, pad.top - 14, leg, C);

    // X-axis ticks D = 0.1..0.9
    ctx.fillStyle = C.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var d = 0.1; d <= 0.91; d += 0.1) {
      var dx = pad.left + pw * ((d - 0.02) / 0.96);
      ctx.fillText('D=' + d.toFixed(1), dx, pad.top + ph + 6);
    }

    // Operating point D vertical cursor
    var curD = sol.cycle.dutyH;
    var cx = pad.left + pw * ((curD - 0.02) / 0.96);
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx, pad.top);
    ctx.lineTo(cx, pad.top + ph);
    ctx.stroke();

    var cy = pad.top + ph * (1 - sol.cycle.kCancel / 1.05);
    ctx.fillStyle = C.cursor;
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = C.textStrong;
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = curD > 0.72 ? 'right' : 'left';
    ctx.fillText('当前 D=' + curD.toFixed(3) + ' · K=' + sol.cycle.kCancel.toFixed(3), curD > 0.72 ? cx - 8 : cx + 8, Math.max(pad.top + 14, cy - 10));

    if (typeof hoverD === 'number' && isFinite(hoverD)) {
      var hx = pad.left + pw * ((Math.max(0.02, Math.min(0.98, hoverD)) - 0.02) / 0.96);
      ctx.strokeStyle = C.text;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + ph);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  DABCyclo.BBWaveforms = {
    HF_PAD: HF_PAD,
    renderHfScope: renderHfScope,
    renderPwmTimeline: renderPwmTimeline,
    renderDeviceInspector: renderDeviceInspector,
    renderRippleCurves: renderRippleCurves
  };
})(window);
