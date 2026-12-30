(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var HF_PAD = { left: 58, right: 58, top: 24, bottom: 24 };
  var PHASE_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a855f7'];

  function getThemeColors() {
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      bg: isLight ? '#f2efe6' : '#0b1220',
      grid: isLight ? 'rgba(45, 52, 46, 0.09)' : 'rgba(148, 163, 184, 0.11)',
      axis: isLight ? 'rgba(45, 52, 46, 0.28)' : 'rgba(148, 163, 184, 0.28)',
      text: isLight ? '#525c55' : '#94a3b8',
      textStrong: isLight ? '#262c28' : '#e2e8f0',
      cursor: isLight ? '#b83b4e' : '#f43f5e',
      vsw: isLight ? '#1d6f8a' : '#0ea5e9',
      vsense: isLight ? '#b86812' : '#fbbf24',
      itot: isLight ? '#b53864' : '#ec4899',
      icl: isLight ? '#1f7a55' : '#10b981',
      ich: isLight ? '#6b4fa1' : '#8b5cf6',
      dvh: isLight ? '#b86812' : '#f59e0b',
      vgs: isLight ? '#1d6f8a' : '#38bdf8',
      vds: isLight ? '#6b4fa1' : '#a78bfa',
      ichDev: isLight ? '#1f7a55' : '#10b981',
      idiode: isLight ? '#c2571a' : '#f97316',
      stateColors: {
        0: isLight ? '#d5d1c5' : '#1e293b',
        1: isLight ? '#227a56' : '#10b981',
        2: isLight ? '#187b88' : '#06b6d4',
        3: isLight ? '#c2571a' : '#f97316',
        4: isLight ? '#7eb899' : '#166534'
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

  function minMaxPadding(minV, maxV, padFrac, includeZero, minSpan) {
    var lo = includeZero ? Math.min(minV, 0) : minV;
    var hi = includeZero ? Math.max(maxV, 0) : maxV;
    var span = hi - lo;
    var floorSpan = minSpan || 1e-3;
    if (span < floorSpan) {
      var mid = 0.5 * (lo + hi);
      var half = 0.5 * Math.max(floorSpan, Math.abs(mid) * 0.08);
      return [mid - half, mid + half];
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
    for (var j = 0; j <= 4; j++) {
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
    var showDv = !!(opts && opts.showDv);
    var includeZero = !!(opts && opts.includeZero);

    ctx.clearRect(0, 0, W, H);
    var pw = W - HF_PAD.left - HF_PAD.right;
    var gap = 13;
    var nPanels = showDv ? 4 : 3;
    var availH = H - HF_PAD.top - HF_PAD.bottom - gap * (nPanels - 1);
    var h1 = Math.round(availH * (showDv ? 0.36 : 0.44));
    var h2 = Math.round(availH * (showDv ? 0.20 : 0.26));
    var h3 = showDv ? Math.round(availH * 0.22) : (availH - h1 - h2);
    var h4 = showDv ? (availH - h1 - h2 - h3) : 0;

    var y1 = HF_PAD.top;
    var y2 = y1 + h1 + gap;
    var y3 = y2 + h2 + gap;
    var y4 = y3 + h3 + gap;
    var yBotAll = showDv ? (y4 + h4) : (y3 + h3);

    // Panel 1: Multi-phase inductor currents (adaptive zoomed axis by default) + iL_tot
    var minI = Infinity, maxI = -Infinity;
    for (var ph = 0; ph < cyc.nActive; ph++) {
      var arr = cyc.iPh[ph];
      for (var k = 0; k < arr.length; k++) {
        if (arr[k] < minI) minI = arr[k];
        if (arr[k] > maxI) maxI = arr[k];
      }
    }
    var range1 = minMaxPadding(minI, maxI, 0.14, includeZero, 2.0);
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
      var rangeTot = minMaxPadding(minTot, maxTot, 0.18, includeZero, 1.0);
      drawLineSeries(ctx, HF_PAD.left, y1, pw, h1, rangeTot[0], rangeTot[1], tile2Ts(cyc.iLTotArr), C.itot, 2.1, true);
      drawRightTicks(ctx, HF_PAD.left, y1, pw, h1, rangeTot[0], rangeTot[1], C.itot, 'A');
      leg1.push({ label: '总电流 iL_tot (右轴)', color: C.itot });
    }
    drawLegend(ctx, HF_PAD.left + 6, y1 - 12, leg1, C);

    // Panel 2: Phase-1 Inductor Voltage vL1 (= VL - vSW1, V) and optional vsense1 (mV)
    var vL1Arr = (cyc.vLPh && cyc.vLPh[0]) ? cyc.vLPh[0] : (function () {
      var tmp = new Float64Array(cyc.vSwPh[0].length);
      for (var ii = 0; ii < tmp.length; ii++) tmp[ii] = cyc.vL - cyc.vSwPh[0][ii];
      return tmp;
    })();
    var minVl1 = Infinity, maxVl1 = -Infinity;
    for (k = 0; k < vL1Arr.length; k++) {
      if (vL1Arr[k] < minVl1) minVl1 = vL1Arr[k];
      if (vL1Arr[k] > maxVl1) maxVl1 = vL1Arr[k];
    }
    var range2 = minMaxPadding(minVl1, maxVl1, 0.16, true, 2.0);
    drawGridBox(ctx, HF_PAD.left, y2, pw, h2, C, range2[0], range2[1], C.vsw);
    drawLineSeries(ctx, HF_PAD.left, y2, pw, h2, range2[0], range2[1], tile2Ts(vL1Arr), C.vsw, 2.0, false);
    var leg2 = [{ label: '第一路电感电压 vL1 (V)', color: C.vsw }];

    if (showVsense) {
      var vsMv = new Float64Array(cyc.vSensePh[0].length);
      var minS = Infinity, maxS = -Infinity;
      for (k = 0; k < vsMv.length; k++) {
        vsMv[k] = cyc.vSensePh[0][k] * 1e3;
        if (vsMv[k] < minS) minS = vsMv[k];
        if (vsMv[k] > maxS) maxS = vsMv[k];
      }
      var rangeS = minMaxPadding(minS, maxS, 0.14, includeZero, 1.0);
      drawLineSeries(ctx, HF_PAD.left, y2, pw, h2, rangeS[0], rangeS[1], tile2Ts(vsMv), C.vsense, 1.6, true);
      drawRightTicks(ctx, HF_PAD.left, y2, pw, h2, rangeS[0], rangeS[1], C.vsense, 'mV');
      var rEqMo = (cyc.rShunt * 1e3).toFixed(2);
      leg2.push({ label: rEqMo + 'mΩ 采样 vsense1 (mV 右轴)', color: C.vsense });
    }
    drawLegend(ctx, HF_PAD.left + 6, y2 - 10, leg2, C);

    // Panel 3: Dual-axis Electrolytic Capacitor Currents: iCH (left axis) & iCL (right axis)
    var minCh = Infinity, maxCh = -Infinity, minCl = Infinity, maxCl = -Infinity;
    for (k = 0; k < cyc.iClArr.length; k++) {
      if (cyc.iChArr[k] < minCh) minCh = cyc.iChArr[k];
      if (cyc.iChArr[k] > maxCh) maxCh = cyc.iChArr[k];
      if (cyc.iClArr[k] < minCl) minCl = cyc.iClArr[k];
      if (cyc.iClArr[k] > maxCl) maxCl = cyc.iClArr[k];
    }
    var rangeCh = minMaxPadding(minCh, maxCh, 0.16, true, 1.0);
    var rangeCl = minMaxPadding(minCl, maxCl, 0.16, true, 1.0);
    drawGridBox(ctx, HF_PAD.left, y3, pw, h3, C, rangeCh[0], rangeCh[1], C.ich);
    drawLineSeries(ctx, HF_PAD.left, y3, pw, h3, rangeCh[0], rangeCh[1], tile2Ts(cyc.iChArr), C.ich, 2.0, false);
    drawLineSeries(ctx, HF_PAD.left, y3, pw, h3, rangeCl[0], rangeCl[1], tile2Ts(cyc.iClArr), C.icl, 1.9, false);
    drawRightTicks(ctx, HF_PAD.left, y3, pw, h3, rangeCl[0], rangeCl[1], C.icl, 'A');
    drawLegend(ctx, HF_PAD.left + 6, y3 - 10, [
      { label: '高压电解电容 iCH (A 左轴)', color: C.ich },
      { label: '低压电解电容 iCL (A 右轴)', color: C.icl }
    ], C);

    // Optional Panel 4: Capacitor voltage ripples dVH (mV left) & dVL (mV right)
    if (showDv) {
      var dvhMv = new Float64Array(cyc.vRippleHArr.length);
      var dvlMv = new Float64Array(cyc.vRippleLArr.length);
      var minVh = Infinity, maxVh = -Infinity, minVl = Infinity, maxVl = -Infinity;
      for (k = 0; k < dvhMv.length; k++) {
        dvhMv[k] = cyc.vRippleHArr[k] * 1e3;
        dvlMv[k] = cyc.vRippleLArr[k] * 1e3;
        if (dvhMv[k] < minVh) minVh = dvhMv[k];
        if (dvhMv[k] > maxVh) maxVh = dvhMv[k];
        if (dvlMv[k] < minVl) minVl = dvlMv[k];
        if (dvlMv[k] > maxVl) maxVl = dvlMv[k];
      }
      var rVh = minMaxPadding(minVh, maxVh, 0.18, true, 1.0);
      var rVl = minMaxPadding(minVl, maxVl, 0.18, true, 1.0);
      drawGridBox(ctx, HF_PAD.left, y4, pw, h4, C, rVh[0], rVh[1], C.dvh);
      drawLineSeries(ctx, HF_PAD.left, y4, pw, h4, rVh[0], rVh[1], tile2Ts(dvhMv), C.dvh, 1.9, false);
      drawLineSeries(ctx, HF_PAD.left, y4, pw, h4, rVl[0], rVl[1], tile2Ts(dvlMv), C.icl, 1.7, true);
      drawRightTicks(ctx, HF_PAD.left, y4, pw, h4, rVl[0], rVl[1], C.icl, 'mV');
      drawLegend(ctx, HF_PAD.left + 6, y4 - 10, [
        { label: '高压电容纹波 ΔvCH (mV 左轴)', color: C.dvh },
        { label: '低压电容纹波 ΔvCL (mV 右轴)', color: C.icl }
      ], C);
    }

    // X-axis ticks (0 .. 2 Ts)
    ctx.fillStyle = C.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var tx = 0; tx <= 4; tx++) {
      var tauVal = tx * 0.5;
      var px = HF_PAD.left + (pw * tauVal) / 2;
      ctx.fillText(tauVal.toFixed(1) + ' Ts', px, yBotAll + 5);
    }

    // Hover & main cursor lines
    if (typeof hoverTau === 'number' && isFinite(hoverTau)) {
      var hx = HF_PAD.left + pw * (Math.max(0, Math.min(2, hoverTau)) / 2);
      ctx.strokeStyle = C.text;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, y1);
      ctx.lineTo(hx, yBotAll);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    var cx = HF_PAD.left + pw * (Math.max(0, Math.min(2, tauCursor)) / 2);
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, y1 - 4);
    ctx.lineTo(cx, yBotAll + 2);
    ctx.stroke();
  }

  function renderPwmTimeline(canvas, sol, tauCursor) {
    var setup = setupCanvas(canvas);
    if (!setup || !sol || !sol.cycle) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();
    var cyc = sol.cycle;
    var N = cyc.tau.length;
    var total = 2 * N;

    ctx.clearRect(0, 0, W, H);
    var padL = 96, padR = 16, padT = 24, padB = 24;
    var pw = W - padL - padR;

    // Header hint showing active turn-on order (+ 2-in-1 pairing if active)
    ctx.fillStyle = C.text;
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    var orderHint = cyc.isBoost
      ? 'Boost 升压: 先开 QL (主管) → 死区 → 后开 QH (同步)'
      : 'Buck 降压: 先开 QH (主管) → 死区 → 后开 QL (同步)';
    if (cyc.indStruct === 'dual_2in1' && cyc.pairDeltaDeg !== undefined) {
      orderHint += ' · 二合一 Δφ=' + Math.round(cyc.pairDeltaDeg) + '°';
    } else {
      orderHint += ' · 高/低电平 (2Ts)';
    }
    ctx.fillText(orderHint, padL, 5);

    // Vertical grid (10 divisions = 0.2 Ts each)
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    for (var gi = 0; gi <= 10; gi++) {
      var gx = padL + (pw * gi) / 10;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, H - padB);
      ctx.stroke();
    }

    var rows = [];
    for (var ph = 0; ph < cyc.nPhasesTotal; ph++) {
      var pNum = ph + 1;
      var shed = ph >= cyc.nActive;
      var phAng = (cyc.phaseDegs && typeof cyc.phaseDegs[ph] === 'number') ? Math.round(cyc.phaseDegs[ph]) : Math.round(360 * ph / cyc.nActive);
      var lblSuffix = (cyc.indStruct === 'dual_2in1') ? (' (' + phAng + '°)') : (cyc.isBoost ? ' (主管)' : ' (同步)');
      var lblMain = (cyc.indStruct === 'dual_2in1') ? (' (' + phAng + '°)') : ' (主管)';
      var lblSync = (cyc.indStruct === 'dual_2in1') ? (' (' + phAng + '°)') : ' (同步)';
      if (cyc.isBoost) {
        rows.push({ label: 'QL' + pNum + lblMain, g: cyc.gsLPh[ph], st: cyc.stateLPh[ph], isH: false, shed: shed, zvs: cyc.zvs.ql.zvs });
        rows.push({ label: 'QH' + pNum + lblSync, g: cyc.gsHPh[ph], st: cyc.stateHPh[ph], isH: true, shed: shed, zvs: cyc.zvs.qh.zvs });
      } else {
        rows.push({ label: 'QH' + pNum + lblMain, g: cyc.gsHPh[ph], st: cyc.stateHPh[ph], isH: true, shed: shed, zvs: cyc.zvs.qh.zvs });
        rows.push({ label: 'QL' + pNum + lblSuffix, g: cyc.gsLPh[ph], st: cyc.stateLPh[ph], isH: false, shed: shed, zvs: cyc.zvs.ql.zvs });
      }
    }

    var stateFill = {
      0: 'transparent',
      1: 'rgba(16, 185, 129, 0.22)',
      2: 'rgba(6, 182, 212, 0.22)',
      3: 'rgba(249, 115, 22, 0.56)',
      4: 'rgba(34, 197, 94, 0.14)'
    };

    var rowH = (H - padT - padB) / rows.length;
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      var y = padT + r * rowH;
      var trackH = Math.max(rowH - 4, 14);
      var yHigh = y + 3;
      var yLow = y + trackH - 3;

      ctx.fillStyle = row.shed ? C.text : C.textStrong;
      ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(row.label, padL - 8, y + trackH / 2);

      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(padL, y, pw, trackH);

      ctx.globalAlpha = row.shed ? 0.25 : 1;

      // 1. Conduction & body-diode state shading
      var runStart = 0;
      var runSt = row.st[0];
      for (var j = 1; j <= total; j++) {
        var curSt = j < total ? row.st[j % N] : -1;
        if (j === total || curSt !== runSt) {
          if (runSt !== 0) {
            var rx = padL + (runStart / total) * pw;
            var rw = ((j - runStart) / total) * pw;
            ctx.fillStyle = stateFill[runSt] || 'transparent';
            ctx.fillRect(rx, yHigh, Math.ceil(rw), yLow - yHigh);
          }
          if (j < total) {
            runStart = j;
            runSt = curSt;
          }
        }
      }

      // 2. Stepped PWM High/Low Square-Wave Polyline (0 -> yLow, 1 -> yHigh)
      var gArr = row.g;
      ctx.strokeStyle = row.isH ? '#38bdf8' : '#10b981';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      var prevG = gArr[0];
      var prevY = prevG ? yHigh : yLow;
      ctx.moveTo(padL, prevY);
      var risingEdges = [];
      for (j = 1; j < total; j++) {
        var curG = gArr[j % N];
        if (curG !== prevG) {
          var tx = padL + (j / total) * pw;
          var newY = curG ? yHigh : yLow;
          ctx.lineTo(tx, prevY);
          ctx.lineTo(tx, newY);
          if (curG === 1 && !row.shed) risingEdges.push(tx);
          prevG = curG;
          prevY = newY;
        }
      }
      ctx.lineTo(padL + pw, prevY);
      ctx.stroke();

      // ZVS / Hard indicator at rising edges
      for (var re = 0; re < risingEdges.length; re++) {
        ctx.fillStyle = row.zvs ? '#10b981' : '#f43f5e';
        ctx.beginPath();
        ctx.arc(risingEdges[re], yHigh, 2.7, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
    }

    // X-axis ticks & cursor
    ctx.fillStyle = C.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var tx2 = 0; tx2 <= 4; tx2++) {
      var tv = tx2 * 0.5;
      ctx.fillText(tv.toFixed(1) + ' Ts', padL + (pw * tv) / 2, H - padB + 5);
    }

    var cx = padL + pw * (Math.max(0, Math.min(2, tauCursor)) / 2);
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, padT - 2);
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
