(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  var PLOT_PAD = { left: 66, right: 20, top: 28, bottom: 26 };
  var HF_PAD = { left: 56, right: 108, top: 28, bottom: 26 };

  function getThemeColors() {
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      bg: isLight ? '#f2efe6' : '#0b1220',
      grid: isLight ? 'rgba(45, 52, 46, 0.09)' : 'rgba(148, 163, 184, 0.11)',
      axis: isLight ? 'rgba(45, 52, 46, 0.28)' : 'rgba(148, 163, 184, 0.28)',
      text: isLight ? '#525c55' : '#94a3b8',
      textStrong: isLight ? '#262c28' : '#e2e8f0',
      cursor: isLight ? '#b83b4e' : '#f43f5e',
      vab: isLight ? '#1d6f8a' : '#0ea5e9',
      vcd: isLight ? '#b86812' : '#f59e0b',
      il: isLight ? '#1f7a55' : '#10b981',
      isRef: isLight ? '#b53864' : '#ec4899',
      idc: isLight ? '#6b4fa1' : '#8b5cf6',
      vac: isLight ? '#1d6f8a' : '#38bdf8',
      iac: isLight ? '#1f7a55' : '#10b981',
      pInst: isLight ? '#b86812' : '#f59e0b',
      dPhi: isLight ? '#6b4fa1' : '#a78bfa',
      pLoss: isLight ? '#b83b4e' : '#f43f5e',
      vgs: isLight ? '#1d6f8a' : '#38bdf8',
      vds: isLight ? '#6b4fa1' : '#a78bfa',
      ich: isLight ? '#1f7a55' : '#10b981',
      idiode: isLight ? '#c2571a' : '#f97316',
      stateColors: {
        0: isLight ? '#d5d1c5' : '#1e293b', // OFF_BLOCK
        1: isLight ? '#227a56' : '#10b981', // FWD_ON
        2: isLight ? '#187b88' : '#06b6d4', // REV_SYNC
        3: isLight ? '#c2571a' : '#f97316', // BODY_DIODE
        4: isLight ? '#7eb899' : '#166534'  // ON_ZERO
      }
    };
  }

  function setupCanvas(canvas) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 300);
    var h = Math.max(rect.height, 140);
    var dpr = window.devicePixelRatio || 1;
    var targetW = Math.round(w * dpr);
    var targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  function niceRange(minV, maxV, padFrac) {
    if (!isFinite(minV) || !isFinite(maxV)) return [-1, 1];
    var span = maxV - minV;
    if (span < 1e-3) {
      var mag = Math.max(Math.abs(maxV), 1);
      return [-mag * 1.2, mag * 1.2];
    }
    var maxAbs = Math.max(Math.abs(minV), Math.abs(maxV));
    var lim = maxAbs * (1 + (padFrac || 0.15));
    return [-lim, lim];
  }

  function fmtAxisVal(val) {
    var a = Math.abs(val);
    return a >= 100 ? val.toFixed(0) : (a >= 10 ? val.toFixed(1) : val.toFixed(2));
  }

  function drawGridBox(ctx, x, y, w, h, C, yMin, yMax, unitLabel, leftTickColor) {
    ctx.fillStyle = C.bg;
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    // Vertical grid (10 divisions = 0.1 Ts)
    for (var i = 0; i <= 10; i++) {
      var gx = x + (w * i) / 10;
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    // Horizontal grid (4 divisions)
    for (var j = 0; j <= 4; j++) {
      var gy = y + (h * j) / 4;
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();

      var val = yMax - ((yMax - yMin) * j) / 4;
      ctx.fillStyle = leftTickColor || C.text;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(fmtAxisVal(val), x - 6, gy);
    }

    // Zero line highlight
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

    if (unitLabel) {
      ctx.fillStyle = C.textStrong;
      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(unitLabel, x + 8, y + 6);
    }
  }

  function drawRightAxisTicks(ctx, x, y, w, h, yMin, yMax, color) {
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    for (var j = 0; j <= 4; j++) {
      var gy = y + (h * j) / 4;
      var val = yMax - ((yMax - yMin) * j) / 4;
      ctx.fillText(fmtAxisVal(val), x + w + 6, gy);
    }
  }

  function drawOuterRightAxis(ctx, axisX, y, h, yMin, yMax, color, axisLabel) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(axisX, y);
    ctx.lineTo(axisX, y + h);
    for (var j = 0; j <= 4; j++) {
      var gy = y + (h * j) / 4;
      ctx.moveTo(axisX, gy);
      ctx.lineTo(axisX + 4, gy);
    }
    ctx.stroke();

    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    for (j = 0; j <= 4; j++) {
      gy = y + (h * j) / 4;
      var val = yMax - ((yMax - yMin) * j) / 4;
      ctx.fillText(fmtAxisVal(val), axisX + 6, gy);
    }

    if (axisLabel) {
      ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(axisLabel, axisX, y - 17);
    }
    ctx.restore();
  }

  function plotSeries(ctx, x, y, w, h, arr, yMin, yMax, color, lineW, dashed, cycles) {
    var N = arr.length;
    var cycCount = cycles || 1;
    var total = N * cycCount;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    ctx.strokeStyle = color;
    ctx.lineWidth = lineW || 2;
    if (dashed) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    var span = yMax - yMin;
    for (var i = 0; i < total; i++) {
      var px = x + ((i + 0.5) / total) * w;
      var py = y + h * (1 - (arr[i % N] - yMin) / span);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawCursorLine(ctx, x, y, w, h, tau, C, alpha) {
    var cx = x + tau * w;
    ctx.save();
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, y);
    ctx.lineTo(cx, y + h);
    ctx.stroke();
    ctx.restore();
  }

  function drawCycleDivider(ctx, x, y, w, h, C) {
    var mx = x + w * 0.5;
    ctx.save();
    ctx.strokeStyle = C.axis;
    ctx.lineWidth = 1.3;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(mx, y);
    ctx.lineTo(mx, y + h);
    ctx.stroke();
    ctx.restore();
  }

  // 1. HF Oscilloscope Canvas (2 Switching Cycles: 0 .. 2Ts, Dual Y-Axes: Left=Primary, Right=Secondary)
  function renderHfOscilloscope(canvas, cycle, params, tauCursor, options) {
    var setup = setupCanvas(canvas);
    if (!setup || !cycle) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var plotX = HF_PAD.left;
    var plotW = W - HF_PAD.left - HF_PAD.right;
    var gap = 30;
    var subH = Math.floor((H - HF_PAD.top - HF_PAD.bottom - gap) / 2);
    var topY = HF_PAD.top;
    var botY = topY + subH + gap;

    var N = cycle.N;
    var cycles = 2;
    var isDcToAc = params.dir >= 0;
    var showVcr = !options || options.showVcr !== false;
    var showIm = !options || options.showIm !== false;
    var showIdc = options && options.showIdc;

    var vPriMin = 1e9, vPriMax = -1e9;
    var vSecMin = 1e9, vSecMax = -1e9;
    var iPriMin = 1e9, iPriMax = -1e9;
    var iSecMin = 1e9, iSecMax = -1e9;
    var imArr = isDcToAc ? cycle.imp : cycle.ims;
    var imMin = 1e9, imMax = -1e9;

    for (var j = 0; j < N; j++) {
      var vp = cycle.vab[j];
      if (vp < vPriMin) vPriMin = vp; if (vp > vPriMax) vPriMax = vp;

      var vs = cycle.vcd[j];
      if (vs < vSecMin) vSecMin = vs; if (vs > vSecMax) vSecMax = vs;
      if (showVcr) {
        var vc = cycle.vcr[j];
        if (vc < vSecMin) vSecMin = vc; if (vc > vSecMax) vSecMax = vc;
      }

      var ipVal = cycle.ip[j];
      if (ipVal < iPriMin) iPriMin = ipVal; if (ipVal > iPriMax) iPriMax = ipVal;
      if (showIdc) {
        var idcVal = cycle.idc[j];
        if (idcVal < iPriMin) iPriMin = idcVal; if (idcVal > iPriMax) iPriMax = idcVal;
      }

      var irVal = cycle.ir[j];
      if (irVal < iSecMin) iSecMin = irVal; if (irVal > iSecMax) iSecMax = irVal;

      var imVal = imArr[j];
      if (imVal < imMin) imMin = imVal; if (imVal > imMax) imMax = imVal;
    }

    var vPriLim = niceRange(vPriMin, vPriMax, 0.22);
    var vSecLim = niceRange(vSecMin, vSecMax, 0.20);
    var iPriLim = niceRange(iPriMin, iPriMax, 0.20);
    var iSecLim = niceRange(iSecMin, iSecMax, 0.20);
    var imLim = niceRange(imMin, imMax, 0.22);

    // Top subplot: Voltages (Left = Primary vab, Right = Secondary vcd & vCr)
    drawGridBox(ctx, plotX, topY, plotW, subH, C, vPriLim[0], vPriLim[1], '', C.vab);
    drawRightAxisTicks(ctx, plotX, topY, plotW, subH, vSecLim[0], vSecLim[1], C.vcd);
    drawCycleDivider(ctx, plotX, topY, plotW, subH, C);

    plotSeries(ctx, plotX, topY, plotW, subH, cycle.vab, vPriLim[0], vPriLim[1], C.vab, 2.0, false, cycles);
    plotSeries(ctx, plotX, topY, plotW, subH, cycle.vcd, vSecLim[0], vSecLim[1], C.vcd, 1.9, false, cycles);
    if (showVcr) {
      plotSeries(ctx, plotX, topY, plotW, subH, cycle.vcr, vSecLim[0], vSecLim[1], C.dPhi, 1.9, true, cycles);
    }
    drawCursorLine(ctx, plotX, topY, plotW, subH, tauCursor * 0.5, C, 1.0);

    // Bottom subplot: Currents (Left = Primary ip / idc, Right1 = Secondary ir, Right2 = Independent im,p / im,s)
    drawGridBox(ctx, plotX, botY, plotW, subH, C, iPriLim[0], iPriLim[1], '', C.isRef);
    drawRightAxisTicks(ctx, plotX, botY, plotW, subH, iSecLim[0], iSecLim[1], C.il);
    if (showIm) {
      drawOuterRightAxis(ctx, plotX + plotW + 52, botY, subH, imLim[0], imLim[1], C.vgs, isDcToAc ? 'im,p(A)' : 'im,s(A)');
    }
    drawCycleDivider(ctx, plotX, botY, plotW, subH, C);

    if (showIdc) {
      plotSeries(ctx, plotX, botY, plotW, subH, cycle.idc, iPriLim[0], iPriLim[1], C.idc, 1.3, false, cycles);
    }
    if (showIm) {
      plotSeries(ctx, plotX, botY, plotW, subH, imArr, imLim[0], imLim[1], C.vgs, 1.85, true, cycles);
    }
    plotSeries(ctx, plotX, botY, plotW, subH, cycle.ip, iPriLim[0], iPriLim[1], C.isRef, 1.8, true, cycles);
    plotSeries(ctx, plotX, botY, plotW, subH, cycle.ir, iSecLim[0], iSecLim[1], C.il, 2.3, false, cycles);
    drawCursorLine(ctx, plotX, botY, plotW, subH, tauCursor * 0.5, C, 1.0);

    // Hover crosshair & marker dots when mouse hovers over oscilloscope
    var hoverTau = (options && typeof options.hoverTau === 'number' && isFinite(options.hoverTau)) ? options.hoverTau : null;
    if (hoverTau !== null) {
      var hx = plotX + (hoverTau * 0.5) * plotW;
      var hIdx = Math.min(Math.max(Math.floor((hoverTau % 1) * N), 0), N - 1);
      ctx.save();
      ctx.strokeStyle = C.textStrong;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(hx, topY);
      ctx.lineTo(hx, topY + subH);
      ctx.moveTo(hx, botY);
      ctx.lineTo(hx, botY + subH);
      ctx.stroke();
      ctx.restore();

      var drawDot = function (boxY, val, lim, col) {
        var py = boxY + subH * (1 - (val - lim[0]) / (lim[1] - lim[0]));
        if (py < boxY || py > boxY + subH) return;
        ctx.beginPath();
        ctx.arc(hx, py, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = C.bg;
        ctx.stroke();
      };
      drawDot(topY, cycle.vab[hIdx], vPriLim, C.vab);
      drawDot(topY, cycle.vcd[hIdx], vSecLim, C.vcd);
      if (showVcr) drawDot(topY, cycle.vcr[hIdx], vSecLim, C.dPhi);
      drawDot(botY, cycle.ip[hIdx], iPriLim, C.isRef);
      drawDot(botY, cycle.ir[hIdx], iSecLim, C.il);
      if (showIm) {
        drawDot(botY, imArr[hIdx], imLim, C.vgs);
      }
      if (showIdc) drawDot(botY, cycle.idc[hIdx], iPriLim, C.idc);
    }

    // Outside-top real-time values (above each box so waveforms never cover them)
    var dispTau = hoverTau !== null ? hoverTau : tauCursor;
    var sIdx = Math.min(Math.max(Math.floor((dispTau % 1) * N), 0), N - 1);
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'top';

    // Above voltage box (y = topY - 17): Left=Primary, Right=Secondary
    ctx.textAlign = 'left';
    ctx.fillStyle = C.vab;
    ctx.fillText('左(原边): vab=' + cycle.vab[sIdx].toFixed(0) + 'V', plotX, topY - 17);

    var drawRightSegments = function (yPos, segs) {
      var rx = plotX + plotW;
      ctx.textAlign = 'right';
      for (var si = segs.length - 1; si >= 0; si--) {
        ctx.fillStyle = segs[si].color;
        ctx.fillText(segs[si].text, rx, yPos);
        rx -= ctx.measureText(segs[si].text).width + 8;
      }
    };
    var drawLeftSegments = function (yPos, segs) {
      var lx = plotX;
      ctx.textAlign = 'left';
      for (var si = 0; si < segs.length; si++) {
        ctx.fillStyle = segs[si].color;
        ctx.fillText(segs[si].text, lx, yPos);
        lx += ctx.measureText(segs[si].text).width + 8;
      }
    };

    var vRightSegs = [
      { text: '右(副边): vcd=' + cycle.vcd[sIdx].toFixed(0) + 'V', color: C.vcd }
    ];
    if (showVcr) vRightSegs.push({ text: 'vCr=' + cycle.vcr[sIdx].toFixed(0) + 'V', color: C.dPhi });
    drawRightSegments(topY - 17, vRightSegs);

    // Above current box (y = botY - 17): Left=Primary, Right1=Secondary, Right2=Independent im
    var iLeftSegs = [
      { text: '左(原边): ip=' + cycle.ip[sIdx].toFixed(1) + 'A', color: C.isRef }
    ];
    if (showIdc) iLeftSegs.push({ text: 'idc=' + cycle.idc[sIdx].toFixed(1) + 'A', color: C.idc });
    drawLeftSegments(botY - 17, iLeftSegs);

    var iRightSegs = [
      { text: '右1(副边): ir=' + cycle.ir[sIdx].toFixed(1) + 'A', color: C.il }
    ];
    if (showIm) {
      iRightSegs.push({
        text: '右2(独立): ' + (isDcToAc ? 'im,p=' : 'im,s=') + imArr[sIdx].toFixed(2) + 'A',
        color: C.vgs
      });
    }
    drawRightSegments(botY - 17, iRightSegs);

    // X-axis labels (0.0Ts .. 2.0Ts)
    var TsUs = (1e6 / (cycle.fsUsed || params.fs));
    ctx.fillStyle = C.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var k = 0; k <= 4; k++) {
      var lx = plotX + (plotW * k) / 4;
      var tsFrac = (k * 0.5).toFixed(1);
      var tUs = (TsUs * k * 0.5).toFixed(2);
      ctx.fillText(tsFrac + 'Ts (' + tUs + 'µs)', lx, botY + subH + 6);
    }
  }

  // 2. 12-MOSFET PWM Gate Waveforms + Body-Diode / Conduction States (2 Switching Cycles: 0 .. 2Ts)
  function renderStateMatrix(canvas, cycle, tauCursor, selectedSwitch) {
    var setup = setupCanvas(canvas);
    if (!setup || !cycle) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var names = DABCyclo.Physics.ALL_SWITCH_NAMES;
    var N = cycle.N;
    var cycles = 2;
    var total = N * cycles;
    var plotX = PLOT_PAD.left;
    var plotW = W - PLOT_PAD.left - PLOT_PAD.right;
    var topPad = 20;
    var botPad = 24;
    var availH = H - topPad - botPad;
    var groupGap = 10;
    var rowH = (availH - groupGap) / names.length;

    // Title caption
    ctx.fillStyle = C.textStrong;
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('12 管高频 PWM 驱动方波 (g=1/0) 与死区体二极管续流区 (橙色阴影) · 2Ts', plotX, 4);

    // Subtle vertical grid (10 divisions matching oscilloscope)
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    for (var gi = 0; gi <= 10; gi++) {
      var gx = plotX + (plotW * gi) / 10;
      ctx.beginPath();
      ctx.moveTo(gx, topPad);
      ctx.lineTo(gx, topPad + availH);
      ctx.stroke();
    }

    var stateFill = {
      0: 'transparent',
      1: 'rgba(16, 185, 129, 0.24)',  // FWD_ON
      2: 'rgba(6, 182, 212, 0.24)',   // REV_SYNC
      3: 'rgba(249, 115, 22, 0.58)',  // BODY_DIODE
      4: 'rgba(34, 197, 94, 0.14)'    // ON_ZERO
    };

    for (var r = 0; r < names.length; r++) {
      var nm = names[r];
      var y = topPad + r * rowH + (r >= 4 ? groupGap : 0);
      var trackH = Math.max(rowH - 4, 12);
      var yHigh = y + 2;
      var yLow = y + trackH - 2;
      var gArr = cycle.dev[nm].gate;
      var stArr = cycle.dev[nm].state;
      var isPri = nm.charAt(0) === 'S';

      // Selected row highlight
      if (nm === selectedSwitch) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
        ctx.fillRect(4, y - 1, W - 8, trackH + 2);
      }

      // Row label
      ctx.fillStyle = nm === selectedSwitch ? '#38bdf8' : C.textStrong;
      ctx.font = (nm === selectedSwitch ? '700 ' : '600 ') + '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(nm, plotX - 10, y + trackH / 2);

      // Track background border
      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(plotX, y, plotW, trackH);

      // 1. Conduction & body-diode state fill across 2 cycles
      var runStart = 0;
      var runSt = stArr[0];
      for (var j = 1; j <= total; j++) {
        var curSt = j < total ? stArr[j % N] : -1;
        if (j === total || curSt !== runSt) {
          if (runSt !== 0) {
            var rx = plotX + (runStart / total) * plotW;
            var rw = ((j - runStart) / total) * plotW;
            ctx.fillStyle = stateFill[runSt] || 'transparent';
            ctx.fillRect(rx, yHigh, Math.ceil(rw), yLow - yHigh);
          }
          if (j < total) {
            runStart = j;
            runSt = curSt;
          }
        }
      }

      // 2. Stepped PWM Square-Wave Polyline (0 -> yLow, 1 -> yHigh)
      ctx.strokeStyle = isPri ? '#38bdf8' : '#10b981';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      var prevG = gArr[0];
      var prevY = prevG ? yHigh : yLow;
      ctx.moveTo(plotX, prevY);
      for (j = 1; j < total; j++) {
        var curG = gArr[j % N];
        if (curG !== prevG) {
          var tx = plotX + (j / total) * plotW;
          var newY = curG ? yHigh : yLow;
          ctx.lineTo(tx, prevY);
          ctx.lineTo(tx, newY);
          prevG = curG;
          prevY = newY;
        }
      }
      ctx.lineTo(plotX + plotW, prevY);
      ctx.stroke();

      // 3. ZVS / Hard-Sw marker at rising edges in both cycles
      var z = cycle.zvsInfo[nm];
      if (z && z.onTau !== null) {
        var dotColor = z.status === 'ZVS' ? '#22c55e' : (z.status === 'PARTIAL_ZVS' ? '#eab308' : '#f43f5e');
        ctx.fillStyle = dotColor;
        for (var cy = 0; cy < cycles; cy++) {
          var zx = plotX + ((z.onTau + cy) / cycles) * plotW;
          ctx.beginPath();
          ctx.arc(zx, yHigh + 3, 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Group divider between Primary (S1..S4) and Secondary (Q1a..Q4b)
    var divY = topPad + 4 * rowH + groupGap * 0.5;
    ctx.strokeStyle = C.axis;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(10, divY);
    ctx.lineTo(W - 10, divY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 1.0 Ts cycle divider & synchronized 2-cycle cursor
    drawCycleDivider(ctx, plotX, topPad, plotW, availH, C);
    drawCursorLine(ctx, plotX, topPad, plotW, availH, tauCursor * 0.5, C, 1.0);

    // Bottom X-axis labels (0.0Ts .. 2.0Ts)
    ctx.fillStyle = C.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var k = 0; k <= 4; k++) {
      ctx.fillText((k * 0.5).toFixed(1) + ' Ts', plotX + (plotW * k) / 4, topPad + availH + 6);
    }
  }

  function drawHoverCrosshair(ctx, hx, topY, botY, subH, C) {
    ctx.save();
    ctx.strokeStyle = C.textStrong;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(hx, topY);
    ctx.lineTo(hx, topY + subH);
    ctx.moveTo(hx, botY);
    ctx.lineTo(hx, botY + subH);
    ctx.stroke();
    ctx.restore();
  }

  function drawHoverDot(ctx, hx, boxY, subH, val, lim, col, bgCol) {
    var py = boxY + subH * (1 - (val - lim[0]) / (lim[1] - lim[0]));
    if (py < boxY || py > boxY + subH) return;
    ctx.beginPath();
    ctx.arc(hx, py, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = bgCol;
    ctx.stroke();
  }

  function drawRightSegments(ctx, rightX, yPos, segs) {
    var rx = rightX;
    ctx.textAlign = 'right';
    for (var si = segs.length - 1; si >= 0; si--) {
      ctx.fillStyle = segs[si].color;
      ctx.fillText(segs[si].text, rx, yPos);
      rx -= ctx.measureText(segs[si].text).width + 8;
    }
  }

  function sampleLinear(arr, frac) {
    var N = arr.length;
    if (!N) return 0;
    var pos = frac * N - 0.5;
    if (pos <= 0) return arr[0];
    if (pos >= N - 1) return arr[N - 1];
    var i0 = Math.floor(pos);
    var f = pos - i0;
    return arr[i0] * (1 - f) + arr[i0 + 1] * f;
  }

  // 3. Single-Device Inspector Canvas (vGS, vDS, iCh, iDiode)
  function renderDeviceInspector(canvas, cycle, params, switchName, tauCursor, hoverTau) {
    var setup = setupCanvas(canvas);
    if (!setup || !cycle) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var d = cycle.dev[switchName];
    if (!d) return;
    var N = cycle.N;
    var plotX = PLOT_PAD.left;
    var plotW = W - PLOT_PAD.left - PLOT_PAD.right;
    var gap = 30;
    var subH = Math.floor((H - PLOT_PAD.top - PLOT_PAD.bottom - gap) / 2);
    var topY = PLOT_PAD.top;
    var botY = topY + subH + gap;

    // Gate voltage scaled for visibility
    var isPri = switchName.charAt(0) === 'S';
    var vgsHigh = isPri ? params.priDev.vgs : params.secDev.vgs;
    var vgsArr = new Float64Array(N);
    var vdsMax = 10, iMin = 1e9, iMax = -1e9;
    for (var j = 0; j < N; j++) {
      vgsArr[j] = d.gate[j] ? vgsHigh : 0;
      if (d.vds[j] > vdsMax) vdsMax = d.vds[j];
      if (d.iCh[j] < iMin) iMin = d.iCh[j];
      if (d.iCh[j] > iMax) iMax = d.iCh[j];
      var idiNeg = -d.iDiode[j]; // show body diode current on negative drain axis
      if (idiNeg < iMin) iMin = idiNeg;
      if (d.iDrain[j] > iMax) iMax = d.iDrain[j];
      if (d.iDrain[j] < iMin) iMin = d.iDrain[j];
    }

    var vTopLim = [ -0.1 * vdsMax, Math.max(vdsMax * 1.2, 50) ];
    var iLim = niceRange(iMin, iMax, 0.2);

    // Top: Vds + scaled Vgs pulse
    drawGridBox(ctx, plotX, topY, plotW, subH, C, vTopLim[0], vTopLim[1], '');
    plotSeries(ctx, plotX, topY, plotW, subH, d.vds, vTopLim[0], vTopLim[1], C.vds, 2.2, false);
    // Draw Vgs scaled to 35% of top box height
    var vgsScaled = new Float64Array(N);
    for (j = 0; j < N; j++) vgsScaled[j] = d.gate[j] ? (vTopLim[1] * 0.35) : 0;
    plotSeries(ctx, plotX, topY, plotW, subH, vgsScaled, vTopLim[0], vTopLim[1], C.vgs, 1.8, true);
    drawCursorLine(ctx, plotX, topY, plotW, subH, tauCursor, C);

    // Bottom: Channel current (iCh) vs Body Diode current (-iDiode highlighted in orange)
    drawGridBox(ctx, plotX, botY, plotW, subH, C, iLim[0], iLim[1], '');
    // Highlight diode conduction regions with orange shading
    var spanI = iLim[1] - iLim[0];
    var zeroY = botY + subH * (iLim[1] / spanI);
    ctx.fillStyle = 'rgba(249, 115, 22, 0.25)';
    for (j = 0; j < N; j++) {
      if (d.iDiode[j] > 0.05) {
        var px = plotX + (j / N) * plotW;
        var pw = Math.max(plotW / N, 1.2);
        var py = botY + subH * (1 - (-d.iDiode[j] - iLim[0]) / spanI);
        ctx.fillRect(px, zeroY, pw, py - zeroY);
      }
    }
    var idiPlot = new Float64Array(N);
    for (j = 0; j < N; j++) idiPlot[j] = -d.iDiode[j];
    plotSeries(ctx, plotX, botY, plotW, subH, d.iCh, iLim[0], iLim[1], C.ich, 2.2, false);
    plotSeries(ctx, plotX, botY, plotW, subH, idiPlot, iLim[0], iLim[1], C.idiode, 2.0, false);
    drawCursorLine(ctx, plotX, botY, plotW, subH, tauCursor, C);

    var hasHover = typeof hoverTau === 'number' && isFinite(hoverTau);
    if (hasHover) {
      var hx = plotX + hoverTau * plotW;
      var hIdx = Math.min(Math.max(Math.floor(hoverTau * N), 0), N - 1);
      drawHoverCrosshair(ctx, hx, topY, botY, subH, C);
      drawHoverDot(ctx, hx, topY, subH, d.vds[hIdx], vTopLim, C.vds, C.bg);
      drawHoverDot(ctx, hx, topY, subH, vgsScaled[hIdx], vTopLim, C.vgs, C.bg);
      drawHoverDot(ctx, hx, botY, subH, d.iCh[hIdx], iLim, C.ich, C.bg);
      drawHoverDot(ctx, hx, botY, subH, idiPlot[hIdx], iLim, C.idiode, C.bg);
    }

    // Outside-top titles & real-time values (above each subplot box)
    var dispTau = hasHover ? hoverTau : tauCursor;
    var sIdx = Math.min(Math.max(Math.floor(dispTau * N), 0), N - 1);
    ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = C.textStrong;
    ctx.fillText(switchName + ' 漏源电压 Vds(V) 与驱动脉冲 g', plotX, topY - 17);
    ctx.fillText(switchName + ' 沟道电流 Ich(绿) / 体二极管 -Idiode(橙)', plotX, botY - 17);

    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    drawRightSegments(ctx, plotX + plotW, topY - 17, [
      { text: 'Vds=' + d.vds[sIdx].toFixed(1) + 'V', color: C.vds },
      { text: 'g=' + d.gate[sIdx], color: C.vgs }
    ]);
    drawRightSegments(ctx, plotX + plotW, botY - 17, [
      { text: 'Ich=' + d.iCh[sIdx].toFixed(2) + 'A', color: C.ich },
      { text: 'Idiode=' + d.iDiode[sIdx].toFixed(2) + 'A', color: C.idiode }
    ]);

    var TsUs = 1e6 / (cycle.fsUsed || params.fs);
    ctx.fillStyle = C.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    for (var k = 0; k <= 10; k += 2) {
      ctx.fillText((TsUs * k / 10).toFixed(2) + ' µs', plotX + (plotW * k) / 10, botY + subH + 6);
    }
  }

  // 4. 50/60 Hz Line-Cycle Macro Canvas
  function renderLineCycle(canvas, lineResult, thetaDeg, hoverDeg) {
    var setup = setupCanvas(canvas);
    if (!setup || !lineResult) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();
    var prof = lineResult.profile;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var plotX = PLOT_PAD.left;
    var plotW = W - PLOT_PAD.left - PLOT_PAD.right;
    var gap = 30;
    var subH = Math.floor((H - PLOT_PAD.top - PLOT_PAD.bottom - gap) / 2);
    var topY = PLOT_PAD.top;
    var botY = topY + subH + gap;

    // Top: vac (left axis) & iac * scale for visibility
    var vacMax = 10, iacMax = 1, pMax = 100, lossMax = 10;
    for (var i = 0; i < prof.angles.length; i++) {
      if (Math.abs(prof.vac[i]) > vacMax) vacMax = Math.abs(prof.vac[i]);
      if (Math.abs(prof.iac[i]) > iacMax) iacMax = Math.abs(prof.iac[i]);
      if (Math.abs(prof.pActual[i]) > pMax) pMax = Math.abs(prof.pActual[i]);
      if (prof.pLoss[i] > lossMax) lossMax = prof.pLoss[i];
    }
    var vLim = [-vacMax * 1.2, vacMax * 1.2];
    var scaleI = (vacMax * 0.85) / Math.max(iacMax, 0.5);
    var iacScaled = new Float64Array(prof.iac.length);
    for (i = 0; i < prof.iac.length; i++) iacScaled[i] = prof.iac[i] * scaleI;

    drawGridBox(ctx, plotX, topY, plotW, subH, C, vLim[0], vLim[1], '');
    plotSeries(ctx, plotX, topY, plotW, subH, prof.vac, vLim[0], vLim[1], C.vac, 2.2, false);
    plotSeries(ctx, plotX, topY, plotW, subH, iacScaled, vLim[0], vLim[1], C.iac, 2.0, false);

    // Bottom: D_phi, D1, D2 trajectories & instantaneous power/loss scaled
    var dLim = [-0.55, 0.90];
    drawGridBox(ctx, plotX, botY, plotW, subH, C, dLim[0], dLim[1], '');
    var pScaled = new Float64Array(prof.pActual.length);
    var lossScaled = new Float64Array(prof.pLoss.length);
    for (i = 0; i < prof.pActual.length; i++) {
      pScaled[i] = (prof.pActual[i] / Math.max(pMax, 1)) * 0.45;
      lossScaled[i] = (prof.pLoss[i] / Math.max(lossMax, 1)) * 0.45;
    }
    plotSeries(ctx, plotX, botY, plotW, subH, pScaled, dLim[0], dLim[1], C.pInst, 1.4, true);
    plotSeries(ctx, plotX, botY, plotW, subH, lossScaled, dLim[0], dLim[1], C.pLoss, 1.8, false);
    plotSeries(ctx, plotX, botY, plotW, subH, prof.d1, dLim[0], dLim[1], C.vgs, 1.8, true);
    plotSeries(ctx, plotX, botY, plotW, subH, prof.d2, dLim[0], dLim[1], C.il, 1.7, true);
    plotSeries(ctx, plotX, botY, plotW, subH, prof.dPhi, dLim[0], dLim[1], C.dPhi, 2.3, false);

    // Cursor for thetaDeg (0..360)
    var frac = (thetaDeg % 360) / 360;
    drawCursorLine(ctx, plotX, topY, plotW, subH, frac, C);
    drawCursorLine(ctx, plotX, botY, plotW, subH, frac, C);

    var hasHover = typeof hoverDeg === 'number' && isFinite(hoverDeg);
    var vacVal, iacVal, d1Val, d2Val, dPhiVal, pLossVal, fsVal, dispDeg;
    if (hasHover) {
      var normDeg = ((hoverDeg % 360) + 360) % 360;
      var hFrac = normDeg / 360;
      var hx = plotX + hFrac * plotW;
      dispDeg = normDeg;
      vacVal = sampleLinear(prof.vac, hFrac);
      iacVal = sampleLinear(prof.iac, hFrac);
      d1Val = sampleLinear(prof.d1, hFrac);
      d2Val = sampleLinear(prof.d2, hFrac);
      dPhiVal = sampleLinear(prof.dPhi, hFrac);
      pLossVal = sampleLinear(prof.pLoss, hFrac);
      fsVal = prof.fsArr ? sampleLinear(prof.fsArr, hFrac) : null;

      drawHoverCrosshair(ctx, hx, topY, botY, subH, C);
      drawHoverDot(ctx, hx, topY, subH, vacVal, vLim, C.vac, C.bg);
      drawHoverDot(ctx, hx, topY, subH, iacVal * scaleI, vLim, C.iac, C.bg);
      drawHoverDot(ctx, hx, botY, subH, sampleLinear(pScaled, hFrac), dLim, C.pInst, C.bg);
      drawHoverDot(ctx, hx, botY, subH, sampleLinear(lossScaled, hFrac), dLim, C.pLoss, C.bg);
      drawHoverDot(ctx, hx, botY, subH, d1Val, dLim, C.vgs, C.bg);
      drawHoverDot(ctx, hx, botY, subH, d2Val, dLim, C.il, C.bg);
      drawHoverDot(ctx, hx, botY, subH, dPhiVal, dLim, C.dPhi, C.bg);
    } else {
      var nearIdx = Math.min(Math.max(Math.round((thetaDeg - 5) / 10), 0), prof.angles.length - 1);
      dispDeg = thetaDeg;
      vacVal = prof.vac[nearIdx];
      iacVal = prof.iac[nearIdx];
      d1Val = prof.d1[nearIdx];
      d2Val = prof.d2[nearIdx];
      dPhiVal = prof.dPhi[nearIdx];
      pLossVal = prof.pLoss[nearIdx];
      fsVal = prof.fsArr ? prof.fsArr[nearIdx] : null;
    }

    // X-axis labels (0°..360°)
    ctx.fillStyle = C.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var deg = 0; deg <= 360; deg += 60) {
      ctx.fillText(deg + '°', plotX + (plotW * deg) / 360, botY + subH + 6);
    }

    // Outside-top titles & real-time values (above each subplot box)
    ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = C.textStrong;
    ctx.fillText('工频网压 vac(蓝,V) 与电流 iac(绿,缩放)', plotX, topY - 17);
    ctx.fillText('移相 Dφ(紫)/D1(青)/D2(绿) · P(橙) · Ploss(红)', plotX, botY - 17);

    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    drawRightSegments(ctx, plotX + plotW, topY - 17, [
      { text: 'θg=' + dispDeg.toFixed(1) + '°', color: C.text },
      { text: 'vac=' + vacVal.toFixed(1) + 'V', color: C.vac },
      { text: 'iac=' + iacVal.toFixed(1) + 'A', color: C.iac }
    ]);

    var fsTag = fsVal !== null ? (' fs=' + (fsVal / 1000).toFixed(0) + 'k') : '';
    drawRightSegments(ctx, plotX + plotW, botY - 17, [
      { text: 'D1=' + d1Val.toFixed(2) + ' D2=' + d2Val.toFixed(2) + fsTag, color: C.vgs },
      { text: 'Dφ=' + dPhiVal.toFixed(3), color: C.dPhi },
      { text: 'Ploss=' + pLossVal.toFixed(1) + 'W', color: C.pLoss }
    ]);
  }

  // Attach click & drag scrubbing to a canvas returning normalized x in [0, 1]
  function attachScrubber(canvas, onChangeFrac, padOverride) {
    if (!canvas) return;
    var dragging = false;
    var pad = padOverride || PLOT_PAD;
    function updateFromEvent(evt) {
      var rect = canvas.getBoundingClientRect();
      var plotX = pad.left;
      var plotW = Math.max(rect.width - pad.left - pad.right, 10);
      var frac = (evt.clientX - rect.left - plotX) / plotW;
      if (frac < 0) frac = 0;
      if (frac > 1) frac = 1;
      onChangeFrac(frac);
    }
    canvas.addEventListener('mousedown', function (e) {
      dragging = true;
      updateFromEvent(e);
    });
    window.addEventListener('mousemove', function (e) {
      if (dragging) updateFromEvent(e);
    });
    window.addEventListener('mouseup', function () {
      dragging = false;
    });
  }

  function formatHfTooltipHtml(cycle, params, hoverTau, options) {
    if (!cycle) return '';
    var C = getThemeColors();
    var N = cycle.N;
    var idx = Math.min(Math.max(Math.floor((hoverTau % 1) * N), 0), N - 1);
    var isDcToAc = params.dir >= 0;
    var showVcr = !options || options.showVcr !== false;
    var showIm = !options || options.showIm !== false;
    var showIdc = options && options.showIdc;
    var TsUs = 1e6 / (cycle.fsUsed || params.fs);
    var tUs = (hoverTau * TsUs).toFixed(2);

    var row = function (color, label, val) {
      return '<div class="scope-tip-row"><span><i class="scope-tip-dot" style="background:' + color + '"></i>' + label + '</span><strong>' + val + '</strong></div>';
    };

    var html = '<div class="scope-tip-head">τ = ' + hoverTau.toFixed(3) + ' Ts (' + tUs + ' µs)</div>';
    html += '<div class="scope-tip-group">原边 (左轴)</div>';
    html += row(C.vab, '原边方波 vab', cycle.vab[idx].toFixed(1) + ' V');
    html += row(C.isRef, '原边电流 ip', cycle.ip[idx].toFixed(2) + ' A');
    if (showIdc) html += row(C.idc, '直流电流 idc', cycle.idc[idx].toFixed(2) + ' A');

    html += '<div class="scope-tip-group">副边 (右1轴)</div>';
    html += row(C.vcd, '副边方波 vcd', cycle.vcd[idx].toFixed(1) + ' V');
    if (showVcr) html += row(C.dPhi, '谐振电容 vCr', cycle.vcr[idx].toFixed(1) + ' V');
    html += row(C.il, '谐振电流 ir', cycle.ir[idx].toFixed(2) + ' A');

    if (showIm) {
      html += '<div class="scope-tip-group">励磁电流 (独立右2轴)</div>';
      if (isDcToAc) html += row(C.vgs, '原边励磁 im,p', cycle.imp[idx].toFixed(2) + ' A');
      else html += row(C.vgs, '副边励磁 im,s', cycle.ims[idx].toFixed(2) + ' A');
    }
    return html;
  }

  function formatDevTooltipHtml(cycle, params, switchName, hoverTau) {
    if (!cycle || !cycle.dev[switchName]) return '';
    var C = getThemeColors();
    var d = cycle.dev[switchName];
    var N = cycle.N;
    var idx = Math.min(Math.max(Math.floor(hoverTau * N), 0), N - 1);
    var TsUs = 1e6 / (cycle.fsUsed || params.fs);
    var tUs = (hoverTau * TsUs).toFixed(2);
    var stateNames = {
      0: '关断阻断',
      1: '正向导通',
      2: '反向同步导通',
      3: '体二极管续流',
      4: '零流常通'
    };
    var stLabel = stateNames[d.state[idx]] || '关断';
    var row = function (color, label, val) {
      return '<div class="scope-tip-row"><span><i class="scope-tip-dot" style="background:' + color + '"></i>' + label + '</span><strong>' + val + '</strong></div>';
    };

    var html = '<div class="scope-tip-head">' + switchName + ' · τ = ' + hoverTau.toFixed(3) + ' Ts (' + tUs + ' µs)</div>';
    html += '<div class="scope-tip-group">工作状态: ' + stLabel + '</div>';
    html += row(C.vds, '漏源电压 Vds', d.vds[idx].toFixed(1) + ' V');
    html += row(C.vgs, '门极驱动 g', d.gate[idx] ? '1 (开通)' : '0 (关断)');
    html += row(C.ich, '沟道电流 Ich', d.iCh[idx].toFixed(2) + ' A');
    html += row(C.idiode, '体二极管 Idiode', d.iDiode[idx].toFixed(2) + ' A');
    html += row(C.textStrong, '漏极总电流 Id', d.iDrain[idx].toFixed(2) + ' A');
    return html;
  }

  function formatLineTooltipHtml(lineResult, hoverDeg) {
    if (!lineResult || !lineResult.profile) return '';
    var C = getThemeColors();
    var prof = lineResult.profile;
    var normDeg = ((hoverDeg % 360) + 360) % 360;
    var hFrac = normDeg / 360;
    var vacVal = sampleLinear(prof.vac, hFrac);
    var iacVal = sampleLinear(prof.iac, hFrac);
    var pVal = sampleLinear(prof.pActual, hFrac);
    var lossVal = sampleLinear(prof.pLoss, hFrac);
    var dPhiVal = sampleLinear(prof.dPhi, hFrac);
    var d1Val = sampleLinear(prof.d1, hFrac);
    var d2Val = sampleLinear(prof.d2, hFrac);
    var zvsPri = sampleLinear(prof.zvsPri, hFrac) * 100;
    var zvsSec = sampleLinear(prof.zvsSec, hFrac) * 100;
    var fsVal = prof.fsArr ? sampleLinear(prof.fsArr, hFrac) : null;

    var row = function (color, label, val) {
      return '<div class="scope-tip-row"><span><i class="scope-tip-dot" style="background:' + color + '"></i>' + label + '</span><strong>' + val + '</strong></div>';
    };

    var html = '<div class="scope-tip-head">θg = ' + normDeg.toFixed(1) + '° (' + (vacVal >= 0 ? '正半周' : '负半周') + ')</div>';
    html += '<div class="scope-tip-group">交流端口与功率</div>';
    html += row(C.vac, '网压 vac', vacVal.toFixed(1) + ' V');
    html += row(C.iac, '网侧电流 iac', iacVal.toFixed(2) + ' A');
    html += row(C.pInst, '瞬时功率 P', pVal.toFixed(0) + ' W');
    html += row(C.pLoss, '瞬时损耗 Ploss', lossVal.toFixed(1) + ' W');
    html += '<div class="scope-tip-group">调制与软开关</div>';
    html += row(C.dPhi, '外移相 Dφ', (dPhiVal >= 0 ? '+' : '') + dPhiVal.toFixed(3));
    html += row(C.vgs, '内移相 D1 / D2', d1Val.toFixed(2) + ' / ' + d2Val.toFixed(2));
    if (fsVal !== null) html += row(C.il, '开关频率 fs', (fsVal / 1000).toFixed(1) + ' kHz');
    html += row(C.il, '原/副边 ZVS', zvsPri.toFixed(0) + '% / ' + zvsSec.toFixed(0) + '%');
    return html;
  }

  // 5. Compact Full Line-Cycle Position Strip (0..360 deg) directly below HF oscilloscope
  function renderLinePositionStrip(canvas, lineResult, cycle, params, hoverDeg) {
    var setup = setupCanvas(canvas);
    if (!setup || !lineResult || !lineResult.profile) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getThemeColors();
    var prof = lineResult.profile;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var pad = { left: HF_PAD.left, right: HF_PAD.right, top: 24, bottom: 22 };
    var plotX = pad.left;
    var plotW = W - pad.left - pad.right;
    var plotY = pad.top;
    var plotH = Math.max(H - pad.top - pad.bottom, 60);

    var fg = Math.max((params && params.fg) || 50, 1);
    var tgMs = 1000 / fg;
    var vPkSine = Math.SQRT2 * Math.max((params && params.vacRms) || 230, 1);
    var iacMax = 1;
    for (var i = 0; i < prof.iac.length; i++) {
      if (Math.abs(prof.iac[i]) > iacMax) iacMax = Math.abs(prof.iac[i]);
    }
    var vLim = [-vPkSine * 1.22, vPkSine * 1.22];
    var iLim = [-iacMax * 1.28, iacMax * 1.28];

    // Background half-cycle shading
    ctx.fillStyle = 'rgba(16, 185, 129, 0.045)';
    ctx.fillRect(plotX, plotY, plotW * 0.5, plotH);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.045)';
    ctx.fillRect(plotX + plotW * 0.5, plotY, plotW * 0.5, plotH);

    // Horizontal grid & ticks (left=vac, right=iac)
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = plotY + (plotH * g) / 4;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();

      var vTick = vLim[1] - ((vLim[1] - vLim[0]) * g) / 4;
      ctx.fillStyle = C.vac;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(fmtAxisVal(vTick), plotX - 6, gy);

      var iTick = iLim[1] - ((iLim[1] - iLim[0]) * g) / 4;
      ctx.fillStyle = C.iac;
      ctx.textAlign = 'left';
      ctx.fillText(fmtAxisVal(iTick), plotX + plotW + 6, gy);
    }

    // Vertical grid every 45 deg
    for (var d = 0; d <= 360; d += 45) {
      var gx = plotX + (d / 360) * plotW;
      ctx.strokeStyle = (d === 180) ? C.axis : C.grid;
      ctx.beginPath();
      ctx.moveTo(gx, plotY);
      ctx.lineTo(gx, plotY + plotH);
      ctx.stroke();
    }

    // Zero line
    var zeroY = plotY + plotH * 0.5;
    ctx.strokeStyle = C.axis;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(plotX, zeroY);
    ctx.lineTo(plotX + plotW, zeroY);
    ctx.stroke();

    // Smooth 180-point vac sine & interpolated iac curve
    var M = 180;
    var vacSmooth = new Float64Array(M);
    var iacSmooth = new Float64Array(M);
    for (var m = 0; m < M; m++) {
      var fr = (m + 0.5) / M;
      vacSmooth[m] = vPkSine * Math.sin(fr * Math.PI * 2);
      iacSmooth[m] = sampleLinear(prof.iac, fr);
    }
    plotSeries(ctx, plotX, plotY, plotW, plotH, vacSmooth, vLim[0], vLim[1], C.vac, 2.0, false);
    plotSeries(ctx, plotX, plotY, plotW, plotH, iacSmooth, iLim[0], iLim[1], C.iac, 1.8, false);

    // Current switching-cycle position band & marker
    var rawDeg = (params && params.useFrozenPoint && cycle && cycle.mod)
      ? cycle.mod.thetaDeg
      : ((params && typeof params.thetaDeg === 'number') ? params.thetaDeg : 90);
    var curDeg = ((rawDeg % 360) + 360) % 360;
    var curFrac = curDeg / 360;
    var cx = plotX + curFrac * plotW;
    var bandW = Math.max((5 / 360) * plotW, 6);

    ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
    ctx.fillRect(Math.max(plotX, cx - bandW * 0.5), plotY, Math.min(bandW, plotX + plotW - Math.max(plotX, cx - bandW * 0.5)), plotH);

    ctx.save();
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(cx, plotY);
    ctx.lineTo(cx, plotY + plotH);
    ctx.stroke();
    ctx.restore();

    var vacCur = vPkSine * Math.sin(curFrac * Math.PI * 2);
    var iacCur = sampleLinear(prof.iac, curFrac);
    var drawDot = function (px, val, lim, col) {
      var py = plotY + plotH * (1 - (val - lim[0]) / (lim[1] - lim[0]));
      ctx.beginPath();
      ctx.arc(px, py, 4.0, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = C.bg;
      ctx.stroke();
    };
    drawDot(cx, vacCur, vLim, C.vac);
    drawDot(cx, iacCur, iLim, C.iac);

    // Callout badge near cursor
    var tag = '▶ 当前开关周期 ' + curDeg.toFixed(1) + '°';
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    var tw = ctx.measureText(tag).width + 10;
    var bx = cx + 6;
    if (bx + tw > plotX + plotW - 2) bx = cx - tw - 6;
    ctx.fillStyle = C.cursor;
    ctx.fillRect(bx, plotY + 4, tw, 15);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, bx + 5, plotY + 11.5);

    // Optional hover crosshair
    var hasHover = typeof hoverDeg === 'number' && isFinite(hoverDeg);
    if (hasHover) {
      var hDeg = ((hoverDeg % 360) + 360) % 360;
      var hFrac = hDeg / 360;
      var hx = plotX + hFrac * plotW;
      drawHoverCrosshair(ctx, hx, plotY, plotY, plotH, C);
      drawHoverDot(ctx, hx, plotY, plotH, vPkSine * Math.sin(hFrac * Math.PI * 2), vLim, C.vac, C.bg);
      drawHoverDot(ctx, hx, plotY, plotH, sampleLinear(prof.iac, hFrac), iLim, C.iac, C.bg);
    }

    // Half-cycle watermark labels
    ctx.font = '600 9.5px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('正半周 (vac ≥ 0)', plotX + 6, plotY + plotH - 3);
    ctx.fillText('负半周 (vac < 0)', plotX + plotW * 0.5 + 6, plotY + plotH - 3);

    // Outer frame
    ctx.strokeStyle = C.axis;
    ctx.lineWidth = 1;
    ctx.strokeRect(plotX, plotY, plotW, plotH);

    // Outside-top legend & live values
    var dispDeg = hasHover ? (((hoverDeg % 360) + 360) % 360) : curDeg;
    var dispFrac = dispDeg / 360;
    var dispVac = vPkSine * Math.sin(dispFrac * Math.PI * 2);
    var dispIac = sampleLinear(prof.iac, dispFrac);
    var dispMs = dispFrac * tgMs;
    ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = C.textStrong;
    ctx.fillText('完整工频周期 (' + fg.toFixed(0) + 'Hz · Tg=' + tgMs.toFixed(1) + 'ms) — 左轴 vac(V) / 右轴 iac(A)', plotX, 6);
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    drawRightSegments(ctx, plotX + plotW, 6, [
      { text: 'θg=' + dispDeg.toFixed(1) + '° (' + dispMs.toFixed(2) + 'ms)', color: C.cursor },
      { text: 'vac=' + (dispVac >= 0 ? '+' : '') + dispVac.toFixed(1) + 'V', color: C.vac },
      { text: 'iac=' + (dispIac >= 0 ? '+' : '') + dispIac.toFixed(1) + 'A', color: C.iac }
    ]);

    // X-axis labels
    ctx.fillStyle = C.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [0, 90, 180, 270, 360].forEach(function (dg) {
      var lx = plotX + (dg / 360) * plotW;
      var txtLbl = dg === 0 ? '0° (0ms)' : (dg === 360 ? ('360° (' + tgMs.toFixed(1) + 'ms)') : (dg + '°'));
      ctx.fillText(txtLbl, lx, plotY + plotH + 5);
    });
  }

  DABCyclo.Waveforms = {
    PLOT_PAD: PLOT_PAD,
    HF_PAD: HF_PAD,
    renderHfOscilloscope: renderHfOscilloscope,
    formatHfTooltipHtml: formatHfTooltipHtml,
    formatDevTooltipHtml: formatDevTooltipHtml,
    formatLineTooltipHtml: formatLineTooltipHtml,
    renderStateMatrix: renderStateMatrix,
    renderDeviceInspector: renderDeviceInspector,
    renderLineCycle: renderLineCycle,
    renderLinePositionStrip: renderLinePositionStrip,
    attachScrubber: attachScrubber
  };
})(window);
