(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  var ANA_PAD = { left: 60, right: 60, top: 34, bottom: 30 };
  var MAP_PAD = { left: 64, right: 92, top: 34, bottom: 34 };

  function setupCanvas(canvas) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 320);
    var h = Math.max(rect.height, 220);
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
      bg: isLight ? '#f2efe6' : '#0b1220',
      grid: isLight ? 'rgba(45, 52, 46, 0.09)' : 'rgba(148, 163, 184, 0.12)',
      axis: isLight ? 'rgba(45, 52, 46, 0.28)' : 'rgba(148, 163, 184, 0.30)',
      text: isLight ? '#525c55' : '#94a3b8',
      textStrong: isLight ? '#262c28' : '#f1f5f9',
      eff: isLight ? '#1f7a55' : '#10b981',
      euLine: isLight ? '#b86812' : '#f59e0b',
      cecLine: isLight ? '#1d6f8a' : '#38bdf8',
      lossBar: isLight ? 'rgba(184, 59, 78, 0.20)' : 'rgba(244, 63, 94, 0.28)',
      lossBorder: isLight ? '#b83b4e' : '#f43f5e',
      zvsPri: isLight ? '#1d6f8a' : '#0ea5e9',
      zvsSec: isLight ? '#6b4fa1' : '#a855f7',
      vcr: isLight ? '#b86812' : '#f59e0b',
      ir: isLight ? '#1d6f8a' : '#38bdf8',
      warn: isLight ? '#b83b4e' : '#ef4444',
      mag: isLight ? '#1d6f8a' : '#38bdf8',
      phase: isLight ? '#6b4fa1' : '#a78bfa',
      fftRaw: isLight ? 'rgba(85, 95, 88, 0.42)' : 'rgba(148, 163, 184, 0.35)',
      fftFilt: isLight ? '#1f7a55' : '#10b981',
      fftLf: isLight ? '#b86812' : '#f59e0b'
    };
  }

  function drawLegendItems(ctx, xStart, y, items, C) {
    var curX = xStart;
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      ctx.fillStyle = it.color;
      if (it.box) {
        ctx.fillRect(curX, y - 4, 10, 8);
      } else {
        ctx.fillRect(curX, y - 1.5, 12, 3);
      }
      ctx.fillStyle = C.textStrong;
      ctx.fillText(it.text, curX + 16, y);
      curX += ctx.measureText(it.text).width + 30;
    }
  }

  function drawHGrid(ctx, x, y, w, h, C, lMin, lMax, lFmt, lCol, rMin, rMax, rFmt, rCol) {
    ctx.fillStyle = C.bg;
    ctx.fillRect(x, y, w, h);

    ctx.lineWidth = 1;
    for (var j = 0; j <= 4; j++) {
      var gy = y + (h * j) / 4;
      ctx.strokeStyle = C.grid;
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();

      var lv = lMax - ((lMax - lMin) * j) / 4;
      ctx.fillStyle = lCol;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(lFmt(lv), x - 6, gy);

      if (rFmt) {
        var rv = rMax - ((rMax - rMin) * j) / 4;
        ctx.fillStyle = rCol;
        ctx.textAlign = 'left';
        ctx.fillText(rFmt(rv), x + w + 6, gy);
      }
    }
    ctx.strokeStyle = C.axis;
    ctx.strokeRect(x, y, w, h);
  }

  // 1. Load Efficiency Curve (eta vs Load %, eta_EU / eta_CEC / Losses / ZVS)
  function renderLoadEfficiencyChart(canvas, data, hoverIdx) {
    var setup = setupCanvas(canvas);
    if (!setup || !data || !data.points || !data.points.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getTheme();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var pts = data.points;
    var N = pts.length;
    var plotX = ANA_PAD.left;
    var plotY = ANA_PAD.top;
    var plotW = W - ANA_PAD.left - ANA_PAD.right;
    var plotH = H - ANA_PAD.top - ANA_PAD.bottom;

    var minEta = 100, maxEta = 0, maxLoss = 10;
    for (var i = 0; i < N; i++) {
      if (pts[i].efficiency < minEta) minEta = pts[i].efficiency;
      if (pts[i].efficiency > maxEta) maxEta = pts[i].efficiency;
      if (pts[i].totalLoss > maxLoss) maxLoss = pts[i].totalLoss;
    }
    var yMin = Math.max(Math.floor((minEta - 2) / 2) * 2, 50);
    var yMax = Math.min(Math.ceil((maxEta + 0.8) * 2) / 2, 100);
    if (yMax - yMin < 4) yMin = Math.max(yMax - 4, 0);
    var lossMax = Math.ceil((maxLoss * 1.18) / 10) * 10;

    drawHGrid(
      ctx, plotX, plotY, plotW, plotH, C,
      yMin, yMax, function (v) { return v.toFixed(1) + '%'; }, C.eff,
      0, lossMax, function (v) { return v.toFixed(0) + 'W'; }, C.lossBorder
    );

    drawLegendItems(ctx, plotX, 15, [
      { text: '整机效率 η (%)', color: C.eff },
      { text: 'ηEU=' + data.etaEU.toFixed(2) + '%', color: C.euLine },
      { text: 'ηCEC=' + data.etaCEC.toFixed(2) + '%', color: C.cecLine },
      { text: '总损耗 (W)', color: C.lossBorder, box: true },
      { text: '原边ZVS%', color: C.zvsPri },
      { text: '副边ZVS%', color: C.zvsSec }
    ], C);

    var xOf = function (idx) { return plotX + ((idx + 0.5) / N) * plotW; };
    var yEtaOf = function (e) { return plotY + plotH * (1 - (e - yMin) / Math.max(yMax - yMin, 1)); };

    // Total Loss bars (right axis)
    var barW = Math.min(plotW / N * 0.42, 34);
    for (i = 0; i < N; i++) {
      var bx = xOf(i) - barW * 0.5;
      var bh = (pts[i].totalLoss / Math.max(lossMax, 1)) * plotH;
      var by = plotY + plotH - bh;
      ctx.fillStyle = C.lossBar;
      ctx.fillRect(bx, by, barW, bh);
      ctx.strokeStyle = C.lossBorder;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, barW, bh);
    }

    // EU & CEC weighted reference lines
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = C.euLine;
    var yEu = yEtaOf(data.etaEU);
    ctx.beginPath(); ctx.moveTo(plotX, yEu); ctx.lineTo(plotX + plotW, yEu); ctx.stroke();
    ctx.strokeStyle = C.cecLine;
    var yCec = yEtaOf(data.etaCEC);
    ctx.beginPath(); ctx.moveTo(plotX, yCec); ctx.lineTo(plotX + plotW, yCec); ctx.stroke();
    ctx.restore();

    // ZVS% curves mapped onto 0..100 -> plotY..plotY+plotH lightly dashed
    function drawScaledZvs(field, color) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      for (var k = 0; k < N; k++) {
        var px = xOf(k);
        var py = plotY + plotH * (1 - pts[k][field] / 100);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }
    drawScaledZvs('priZvsPct', C.zvsPri);
    drawScaledZvs('secZvsPct', C.zvsSec);

    // Efficiency main polyline + markers
    ctx.save();
    ctx.strokeStyle = C.eff;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (i = 0; i < N; i++) {
      var ex = xOf(i);
      var ey = yEtaOf(pts[i].efficiency);
      if (i === 0) ctx.moveTo(ex, ey);
      else ctx.lineTo(ex, ey);
    }
    ctx.stroke();

    for (i = 0; i < N; i++) {
      ex = xOf(i);
      ey = yEtaOf(pts[i].efficiency);
      ctx.fillStyle = C.eff;
      ctx.beginPath(); ctx.arc(ex, ey, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.textStrong;
      ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(pts[i].efficiency.toFixed(2) + '%', ex, ey - 6);

      ctx.fillStyle = C.text;
      ctx.textBaseline = 'top';
      ctx.fillText(pts[i].pctLabel, ex, plotY + plotH + 6);
    }
    ctx.restore();

    if (typeof hoverIdx === 'number' && hoverIdx >= 0 && hoverIdx < N) {
      var hx = xOf(hoverIdx);
      ctx.save();
      ctx.strokeStyle = C.textStrong;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(hx, plotY); ctx.lineTo(hx, plotY + plotH); ctx.stroke();
      ctx.restore();
    }
  }

  function formatLoadEffTooltip(data, idx) {
    if (!data || !data.points || !data.points[idx]) return '';
    var p = data.points[idx];
    return '<div class="tip-head">负载率 ' + p.pctLabel + ' (' + p.pLoad.toFixed(0) + ' W)</div>' +
      '<div class="tip-row"><span style="color:#10b981">● 整机效率 η</span><strong>' + p.efficiency.toFixed(2) + '%</strong></div>' +
      '<div class="tip-row"><span style="color:#f43f5e">● 平均总损耗</span><strong>' + p.totalLoss.toFixed(1) + ' W</strong></div>' +
      '<div class="tip-row"><span>原/副边/磁件</span><strong>' + p.priLoss.toFixed(1) + ' / ' + p.secLoss.toFixed(1) + ' / ' + p.magLoss.toFixed(1) + ' W</strong></div>' +
      '<div class="tip-row"><span style="color:#0ea5e9">● ZVS (原/副)</span><strong>' + p.priZvsPct.toFixed(0) + '% / ' + p.secZvsPct.toFixed(0) + '%</strong></div>' +
      '<div class="tip-row"><span>vCr,pk / 网侧PF</span><strong>' + p.vcrPk.toFixed(0) + ' V / ' + p.pfGrid.toFixed(3) + '</strong></div>';
  }

  // 2. Parameter Pareto Sweep Chart
  function renderParamSweepChart(canvas, sweep, hoverIdx) {
    var setup = setupCanvas(canvas);
    if (!setup || !sweep || !sweep.points || !sweep.points.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getTheme();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var pts = sweep.points;
    var N = pts.length;
    var plotX = ANA_PAD.left;
    var plotY = ANA_PAD.top;
    var plotW = W - ANA_PAD.left - ANA_PAD.right;
    var plotH = H - ANA_PAD.top - ANA_PAD.bottom;

    var minEta = 100, maxEta = 0, maxVcr = sweep.vCrRated || 630;
    for (var i = 0; i < N; i++) {
      if (pts[i].efficiency < minEta) minEta = pts[i].efficiency;
      if (pts[i].efficiency > maxEta) maxEta = pts[i].efficiency;
      if (pts[i].vcrPk > maxVcr) maxVcr = pts[i].vcrPk;
    }
    var yMin = Math.max(Math.floor((minEta - 1.5) * 2) / 2, 50);
    var yMax = Math.min(Math.ceil((maxEta + 0.8) * 2) / 2, 100);
    if (yMax - yMin < 3) yMin = Math.max(yMax - 3, 0);
    var vMax = Math.ceil((maxVcr * 1.1) / 50) * 50;

    drawHGrid(
      ctx, plotX, plotY, plotW, plotH, C,
      yMin, yMax, function (v) { return v.toFixed(1) + '%'; }, C.eff,
      0, vMax, function (v) { return v.toFixed(0) + 'V'; }, C.vcr
    );

    drawLegendItems(ctx, plotX, 15, [
      { text: '整机效率 η (%)', color: C.eff },
      { text: 'vCr,pk 峰值 (V)', color: C.vcr },
      { text: '0.85·Vrated 红线', color: C.warn },
      { text: '★ 最优可行点', color: C.euLine }
    ], C);

    var xOf = function (idx) { return N === 1 ? (plotX + plotW * 0.5) : (plotX + (idx / (N - 1)) * plotW); };
    var yEtaOf = function (e) { return plotY + plotH * (1 - (e - yMin) / Math.max(yMax - yMin, 1)); };
    var yVcrOf = function (v) { return plotY + plotH * (1 - v / Math.max(vMax, 1)); };

    // 0.85 * vCrRated threshold line
    var vWarnLim = 0.85 * (sweep.vCrRated || 630);
    if (vWarnLim <= vMax) {
      ctx.save();
      ctx.strokeStyle = C.warn;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.3;
      var yWarn = yVcrOf(vWarnLim);
      ctx.beginPath(); ctx.moveTo(plotX, yWarn); ctx.lineTo(plotX + plotW, yWarn); ctx.stroke();
      ctx.restore();
    }

    // vCr_pk curve
    ctx.save();
    ctx.strokeStyle = C.vcr;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (i = 0; i < N; i++) {
      var vx = xOf(i), vy = yVcrOf(pts[i].vcrPk);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.stroke();
    ctx.restore();

    // Efficiency curve
    ctx.save();
    ctx.strokeStyle = C.eff;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (i = 0; i < N; i++) {
      var ex = xOf(i), ey = yEtaOf(pts[i].efficiency);
      if (i === 0) ctx.moveTo(ex, ey);
      else ctx.lineTo(ex, ey);
    }
    ctx.stroke();

    for (i = 0; i < N; i++) {
      ex = xOf(i); ey = yEtaOf(pts[i].efficiency);
      var isBest = i === sweep.bestIndex;
      ctx.fillStyle = isBest ? C.euLine : (pts[i].vcrWarn ? C.warn : C.eff);
      ctx.beginPath(); ctx.arc(ex, ey, isBest ? 6 : 3.8, 0, Math.PI * 2); ctx.fill();
      if (isBest) {
        ctx.fillStyle = C.euLine;
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('★ ' + pts[i].efficiency.toFixed(2) + '%', ex, ey - 7);
      }

      if (N <= 10 || i % 2 === 0 || i === N - 1) {
        ctx.fillStyle = C.text;
        ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(pts[i].label, ex, plotY + plotH + 6);
      }
    }
    ctx.restore();

    if (typeof hoverIdx === 'number' && hoverIdx >= 0 && hoverIdx < N) {
      var hx = xOf(hoverIdx);
      ctx.save();
      ctx.strokeStyle = C.textStrong;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(hx, plotY); ctx.lineTo(hx, plotY + plotH); ctx.stroke();
      ctx.restore();
    }
  }

  function formatSweepTooltip(sweep, idx) {
    if (!sweep || !sweep.points || !sweep.points[idx]) return '';
    var p = sweep.points[idx];
    return '<div class="tip-head">扫参点: ' + p.label + (idx === sweep.bestIndex ? ' ★最优' : '') + '</div>' +
      '<div class="tip-row"><span style="color:#10b981">● 整机效率 η</span><strong>' + p.efficiency.toFixed(2) + '%</strong></div>' +
      '<div class="tip-row"><span>总损耗</span><strong>' + p.totalLoss.toFixed(1) + ' W</strong></div>' +
      '<div class="tip-row"><span style="color:#f59e0b">● vCr,pk 峰值</span><strong>' + p.vcrPk.toFixed(1) + ' V' + (p.vcrWarn ? ' (超裕量)' : '') + '</strong></div>' +
      '<div class="tip-row"><span style="color:#38bdf8">● ir / ip RMS</span><strong>' + p.irRms.toFixed(1) + ' / ' + p.ipRms.toFixed(1) + ' A</strong></div>' +
      '<div class="tip-row"><span>ZVS (原/副) · 回流</span><strong>' + p.priZvsPct.toFixed(0) + '%/' + p.secZvsPct.toFixed(0) + '% · ' + p.backflowPct.toFixed(1) + '%</strong></div>';
  }

  // 3. Two-Stage Output Filter Bode Plot (Magnitude dB + Phase deg)
  function renderFilterBodeChart(canvas, data, fs, hoverIdx) {
    var setup = setupCanvas(canvas);
    if (!setup || !data || !data.bode) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getTheme();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var b = data.bode;
    var N = b.freqs.length;
    var padL = 54, padR = 22, padT = 30, padB = 26, gap = 24;
    var plotW = W - padL - padR;
    var subH = Math.floor((H - padT - padB - gap) / 2);
    var topY = padT;
    var botY = topY + subH + gap;

    var logMin = Math.log(b.freqs[0]) / Math.LN10;
    var logMax = Math.log(b.freqs[N - 1]) / Math.LN10;
    var xOfFreq = function (f) {
      var lf = Math.log(Math.max(f, 1)) / Math.LN10;
      return padL + ((lf - logMin) / Math.max(logMax - logMin, 1)) * plotW;
    };

    var dbMin = -100, dbMax = 40;
    for (var i = 0; i < N; i++) {
      if (b.magDb[i] > dbMax - 5) dbMax = Math.ceil((b.magDb[i] + 10) / 10) * 10;
      if (b.magDb[i] < dbMin + 5) dbMin = Math.max(Math.floor((b.magDb[i] - 10) / 20) * 20, -140);
    }

    drawHGrid(ctx, padL, topY, plotW, subH, C, dbMin, dbMax, function (v) { return v.toFixed(0) + 'dB'; }, C.mag);
    drawHGrid(ctx, padL, botY, plotW, subH, C, -360, 45, function (v) { return v.toFixed(0) + '°'; }, C.phase);

    // Decade gridlines (100, 1k, 10k, 100k, 1M)
    var decades = [100, 1000, 10000, 100000, 1000000];
    var decLbls = ['100Hz', '1kHz', '10kHz', '100kHz', '1MHz'];
    ctx.save();
    for (i = 0; i < decades.length; i++) {
      var dx = xOfFreq(decades[i]);
      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(dx, topY); ctx.lineTo(dx, topY + subH);
      ctx.moveTo(dx, botY); ctx.lineTo(dx, botY + subH);
      ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(decLbls[i], dx, botY + subH + 6);
    }
    ctx.restore();

    drawLegendItems(ctx, padL, 14, [
      { text: '电流传递函数 |HI(jω)| (dB)', color: C.mag },
      { text: '相位 ∠HI (°)', color: C.phase },
      { text: '2fs=' + (2 * fs / 1000).toFixed(0) + 'kHz (' + b.attAt2fsDb.toFixed(1) + ' dB)', color: C.eff }
    ], C);

    // 0 dB line
    if (0 >= dbMin && 0 <= dbMax) {
      var y0 = topY + subH * (1 - (0 - dbMin) / (dbMax - dbMin));
      ctx.save();
      ctx.strokeStyle = C.axis;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(padL, y0); ctx.lineTo(padL + plotW, y0); ctx.stroke();
      ctx.restore();
    }

    // 2*fs marker line
    var x2fs = xOfFreq(2 * fs);
    ctx.save();
    ctx.strokeStyle = C.eff;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x2fs, topY); ctx.lineTo(x2fs, topY + subH);
    ctx.moveTo(x2fs, botY); ctx.lineTo(x2fs, botY + subH);
    ctx.stroke();
    ctx.restore();

    // Magnitude curve
    ctx.save();
    ctx.beginPath(); ctx.rect(padL, topY, plotW, subH); ctx.clip();
    ctx.strokeStyle = C.mag;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (i = 0; i < N; i++) {
      var mx = xOfFreq(b.freqs[i]);
      var my = topY + subH * (1 - (b.magDb[i] - dbMin) / (dbMax - dbMin));
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.stroke();
    ctx.restore();

    // Resonant peaks markers
    for (i = 0; i < b.peaks.length; i++) {
      var pk = b.peaks[i];
      var px = xOfFreq(pk.freqHz);
      var py = topY + subH * (1 - (pk.magDb - dbMin) / (dbMax - dbMin));
      ctx.fillStyle = C.warn;
      ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
      ctx.font = '600 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText((pk.freqHz / 1000).toFixed(1) + 'k (+' + pk.magDb.toFixed(0) + 'dB)', px, Math.max(py - 5, topY + 12));
    }

    // Phase curve
    ctx.save();
    ctx.beginPath(); ctx.rect(padL, botY, plotW, subH); ctx.clip();
    ctx.strokeStyle = C.phase;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    for (i = 0; i < N; i++) {
      var phx = xOfFreq(b.freqs[i]);
      var phy = botY + subH * (1 - (b.phaseDeg[i] - (-360)) / (45 - (-360)));
      if (i === 0) ctx.moveTo(phx, phy);
      else ctx.lineTo(phx, phy);
    }
    ctx.stroke();
    ctx.restore();

    if (typeof hoverIdx === 'number' && hoverIdx >= 0 && hoverIdx < N) {
      var hx = xOfFreq(b.freqs[hoverIdx]);
      ctx.save();
      ctx.strokeStyle = C.textStrong;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(hx, topY); ctx.lineTo(hx, topY + subH);
      ctx.moveTo(hx, botY); ctx.lineTo(hx, botY + subH);
      ctx.stroke();
      ctx.restore();
    }
  }

  function formatBodeTooltip(data, idx) {
    if (!data || !data.bode || idx < 0 || idx >= data.bode.freqs.length) return '';
    var b = data.bode;
    var f = b.freqs[idx];
    var fStr = f >= 1000 ? (f / 1000).toFixed(2) + ' kHz' : f.toFixed(0) + ' Hz';
    return '<div class="tip-head">频率 f = ' + fStr + '</div>' +
      '<div class="tip-row"><span style="color:#38bdf8">● 电流增益 |HI|</span><strong>' + b.magDb[idx].toFixed(2) + ' dB</strong></div>' +
      '<div class="tip-row"><span style="color:#a78bfa">● 相位 ∠HI</span><strong>' + b.phaseDeg[idx].toFixed(1) + '°</strong></div>' +
      '<div class="tip-row"><span>输入阻抗 |Zin|</span><strong>' + b.zInOhm[idx].toFixed(2) + ' Ω</strong></div>';
  }

  // 4. Grid Current FFT Spectrum & 2-Stage Filter Attenuation Comparison
  function renderGridFftChart(canvas, data, hoverIdx) {
    var setup = setupCanvas(canvas);
    if (!setup || !data || !data.grid) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getTheme();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var g = data.grid;
    var bars = [];
    var i;
    for (i = 0; i < g.lfHarmonics.length; i++) {
      var lh = g.lfHarmonics[i];
      bars.push({ kind: 'lf', label: lh.label, rawPct: lh.pctFund, filtPct: lh.pctFund, iRaw: lh.iRms, iFilt: lh.iRms });
    }
    for (i = 0; i < g.hfHarmonics.length; i++) {
      var hh = g.hfHarmonics[i];
      bars.push({
        kind: 'hf',
        label: hh.label,
        rawPct: (hh.iRawRms / Math.max(g.iFundRms, 0.1)) * 100,
        filtPct: (hh.iGridRms / Math.max(g.iFundRms, 0.1)) * 100,
        iRaw: hh.iRawRms,
        iFilt: hh.iGridRms,
        attDb: hh.attDb
      });
    }
    var N = bars.length;
    if (!N) return;

    var plotX = ANA_PAD.left;
    var plotY = ANA_PAD.top;
    var plotW = W - ANA_PAD.left - 24;
    var plotH = H - ANA_PAD.top - ANA_PAD.bottom;

    var maxPct = 5;
    for (i = 0; i < N; i++) {
      if (bars[i].rawPct > maxPct) maxPct = bars[i].rawPct;
    }
    var yMax = Math.ceil((maxPct * 1.15) / 5) * 5;
    drawHGrid(ctx, plotX, plotY, plotW, plotH, C, 0, yMax, function (v) { return v.toFixed(0) + '%'; }, C.textStrong);

    drawLegendItems(ctx, plotX, 15, [
      { text: '工频谐波 (占基波%)', color: C.fftLf, box: true },
      { text: '滤波前开关纹波', color: C.fftRaw, box: true },
      { text: '经两级LC滤波后网侧纹波', color: C.fftFilt, box: true }
    ], C);

    var slotW = plotW / N;
    for (i = 0; i < N; i++) {
      var b = bars[i];
      var cx = plotX + (i + 0.5) * slotW;
      if (b.kind === 'lf') {
        var bw = Math.min(slotW * 0.45, 28);
        var bh = (b.filtPct / Math.max(yMax, 1)) * plotH;
        ctx.fillStyle = C.fftLf;
        ctx.fillRect(cx - bw * 0.5, plotY + plotH - bh, bw, bh);
      } else {
        var bw2 = Math.min(slotW * 0.34, 20);
        var bhRaw = (b.rawPct / Math.max(yMax, 1)) * plotH;
        var bhFilt = (b.filtPct / Math.max(yMax, 1)) * plotH;
        ctx.fillStyle = C.fftRaw;
        ctx.fillRect(cx - bw2 - 1, plotY + plotH - bhRaw, bw2, bhRaw);
        ctx.fillStyle = C.fftFilt;
        ctx.fillRect(cx + 1, plotY + plotH - Math.max(bhFilt, 2), bw2, Math.max(bhFilt, 2));
      }

      ctx.fillStyle = C.text;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(b.label, cx, plotY + plotH + 6);
    }

    if (typeof hoverIdx === 'number' && hoverIdx >= 0 && hoverIdx < N) {
      var hx = plotX + (hoverIdx + 0.5) * slotW;
      ctx.save();
      ctx.strokeStyle = C.textStrong;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(hx, plotY); ctx.lineTo(hx, plotY + plotH); ctx.stroke();
      ctx.restore();
    }
  }

  function formatFftTooltip(data, idx) {
    if (!data || !data.grid) return '';
    var g = data.grid;
    var lfLen = g.lfHarmonics.length;
    if (idx >= 0 && idx < lfLen) {
      var lh = g.lfHarmonics[idx];
      return '<div class="tip-head">工频谐波 ' + lh.label + '</div>' +
        '<div class="tip-row"><span style="color:#f59e0b">● 电流幅值</span><strong>' + lh.iRms.toFixed(3) + ' A</strong></div>' +
        '<div class="tip-row"><span>占基波比例</span><strong>' + lh.pctFund.toFixed(2) + '%</strong></div>';
    }
    var hIdx = idx - lfLen;
    if (hIdx >= 0 && hIdx < g.hfHarmonics.length) {
      var hh = g.hfHarmonics[hIdx];
      return '<div class="tip-head">高频纹波 ' + hh.label + '</div>' +
        '<div class="tip-row"><span>滤波前 Icyc</span><strong>' + hh.iRawRms.toFixed(2) + ' A</strong></div>' +
        '<div class="tip-row"><span style="color:#10b981">● 滤波后网侧 Igrid</span><strong>' + (hh.iGridRms * 1000).toFixed(2) + ' mA</strong></div>' +
        '<div class="tip-row"><span>两级LC衰减</span><strong>' + hh.attDb.toFixed(1) + ' dB</strong></div>';
    }
    return '';
  }

  function lerpRgb(stops, t) {
    var tt = t < 0 ? 0 : (t > 1 ? 1 : t);
    var seg = tt * (stops.length - 1);
    var idx = Math.min(Math.floor(seg), stops.length - 2);
    var f = seg - idx;
    var a = stops[idx], b = stops[idx + 1];
    var r = Math.round(a[0] + f * (b[0] - a[0]));
    var g = Math.round(a[1] + f * (b[1] - a[1]));
    var bl = Math.round(a[2] + f * (b[2] - a[2]));
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
  }

  var EFF_STOPS = [[30, 58, 138], [6, 182, 212], [16, 185, 129], [250, 204, 21]];
  var STRESS_STOPS = [[16, 185, 129], [245, 158, 11], [239, 68, 68]];
  var ZVS_ZONE_COLORS = ['#f43f5e', '#a855f7', '#0ea5e9', '#10b981']; // 0:Hard, 1:SecOnly, 2:PriOnly, 3:FullZVS

  // 5. (P, theta_g) 2D Operating Map Heatmap
  function renderOperatingMap2D(canvas, mapData, metric, hoverCell) {
    var setup = setupCanvas(canvas);
    if (!setup || !mapData || !mapData.cells || !mapData.cells.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var C = getTheme();

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);

    var R = mapData.pRows;
    var K = mapData.thetaCols;
    var mKey = metric || 'efficiency';
    var plotX = MAP_PAD.left;
    var plotY = MAP_PAD.top;
    var plotW = W - MAP_PAD.left - MAP_PAD.right;
    var plotH = H - MAP_PAD.top - MAP_PAD.bottom;
    var cellW = plotW / K;
    var cellH = plotH / R;

    var valMin = 0, valMax = 100;
    if (mKey === 'efficiency') {
      valMin = Math.max(Math.floor((mapData.summary.minMapEff - 1) / 2) * 2, 55);
      valMax = Math.min(Math.ceil((mapData.summary.maxMapEff + 0.5) * 2) / 2, 100);
      if (valMax - valMin < 5) valMin = Math.max(valMax - 5, 0);
    } else if (mKey === 'vcr') {
      valMin = 0;
      valMax = Math.max(mapData.vCrRated || 630, mapData.summary.maxVcrPk || 630);
    } else if (mKey === 'backflow') {
      valMin = 0;
      valMax = Math.min(Math.max(mapData.summary.maxBackflowPct || 40, 20), 100);
    }

    var titleTxt = mKey === 'efficiency'
      ? '效率 η (%) 二维工作图谱 (横轴 θg · 纵轴负载率 P/Prated)'
      : (mKey === 'zvs'
        ? '原/副边 ZVS 软开关分区云图 (斜线=过零 Burst 脉冲区)'
        : (mKey === 'vcr' ? '谐振电容峰值电压 vCr,pk 应力分布 (V)' : '原边无功回流功率占比 Pref (%) 分布'));
    ctx.fillStyle = C.textStrong;
    ctx.font = '600 11.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(titleTxt, plotX, 16);

    for (var r = 0; r < R; r++) {
      var y = plotY + plotH - (r + 1) * cellH;
      for (var c = 0; c < K; c++) {
        var cell = mapData.cells[r][c];
        var x = plotX + c * cellW;
        var fillCol;
        if (mKey === 'efficiency') {
          var tE = (cell.efficiency - valMin) / Math.max(valMax - valMin, 1e-3);
          fillCol = lerpRgb(EFF_STOPS, tE);
        } else if (mKey === 'zvs') {
          fillCol = ZVS_ZONE_COLORS[cell.zvsZone] || ZVS_ZONE_COLORS[0];
        } else if (mKey === 'vcr') {
          fillCol = lerpRgb(STRESS_STOPS, cell.vcrPk / Math.max(valMax, 1));
        } else {
          fillCol = lerpRgb(STRESS_STOPS, cell.backflowPriPct / Math.max(valMax, 1));
        }

        ctx.fillStyle = fillCol;
        ctx.fillRect(x + 0.5, y + 0.5, Math.max(cellW - 1, 1), Math.max(cellH - 1, 1));

        // Hatch overlay for Burst zero-crossing cells
        if (cell.zcActive === 'burst') {
          ctx.save();
          ctx.strokeStyle = 'rgba(255,255,255,0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x + 2, y + cellH - 2);
          ctx.lineTo(x + cellW - 2, y + 2);
          ctx.stroke();
          ctx.restore();
        }

        // Cell numeric text when cell is wide enough
        if (cellW >= 28 && cellH >= 20) {
          var lbl = '';
          if (mKey === 'efficiency') lbl = cell.efficiency.toFixed(1);
          else if (mKey === 'vcr') lbl = cell.vcrPk.toFixed(0) + (cell.vcrWarn ? '!' : '');
          else if (mKey === 'backflow') lbl = cell.backflowPriPct.toFixed(0);
          else lbl = cell.zvsZone === 3 ? '全' : (cell.zvsZone === 2 ? '原' : (cell.zvsZone === 1 ? '副' : '硬'));
          ctx.fillStyle = (mKey === 'efficiency' && cell.efficiency > (valMin + 0.65 * (valMax - valMin))) ? '#0f172a' : '#f8fafc';
          ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, x + cellW * 0.5, y + cellH * 0.5);
        }
      }
    }

    // Hover highlight
    if (hoverCell && hoverCell.row >= 0 && hoverCell.row < R && hoverCell.col >= 0 && hoverCell.col < K) {
      var hx = plotX + hoverCell.col * cellW;
      var hy = plotY + plotH - (hoverCell.row + 1) * cellH;
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(hx + 1, hy + 1, cellW - 2, cellH - 2);
      ctx.restore();
    }

    ctx.strokeStyle = C.axis;
    ctx.lineWidth = 1;
    ctx.strokeRect(plotX, plotY, plotW, plotH);

    // Y-axis ticks (Load %)
    ctx.fillStyle = C.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (r = 0; r < R; r++) {
      if (R > 8 && r % 2 === 1 && r !== R - 1) continue;
      var ty = plotY + plotH - (r + 0.5) * cellH;
      ctx.fillText(mapData.loadPctAxis[r].toFixed(0) + '%', plotX - 6, ty);
    }

    // X-axis ticks (theta_g deg)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (c = 0; c < K; c++) {
      if (K > 12 && c % 2 === 1 && c !== K - 1) continue;
      var tx = plotX + (c + 0.5) * cellW;
      ctx.fillText(mapData.thetaAxis[c].toFixed(0) + '°', tx, plotY + plotH + 6);
    }

    // Right colorbar / ZVS legend
    var barX = plotX + plotW + 14;
    if (mKey === 'zvs') {
      var zItems = [
        { lbl: '全 ZVS 软开关', col: ZVS_ZONE_COLORS[3] },
        { lbl: '仅原边 ZVS', col: ZVS_ZONE_COLORS[2] },
        { lbl: '仅副边 ZVS', col: ZVS_ZONE_COLORS[1] },
        { lbl: '硬开关区', col: ZVS_ZONE_COLORS[0] }
      ];
      for (var zi = 0; zi < zItems.length; zi++) {
        var zy = plotY + 14 + zi * 32;
        ctx.fillStyle = zItems[zi].col;
        ctx.fillRect(barX, zy, 12, 12);
        ctx.fillStyle = C.textStrong;
        ctx.font = '10.5px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(zItems[zi].lbl, barX + 16, zy + 6);
      }
    } else {
      var barW = 14;
      var stops = mKey === 'efficiency' ? EFF_STOPS : STRESS_STOPS;
      var steps = 40;
      for (var si = 0; si < steps; si++) {
        var frac = 1 - si / (steps - 1);
        ctx.fillStyle = lerpRgb(stops, frac);
        ctx.fillRect(barX, plotY + (si / steps) * plotH, barW, Math.ceil(plotH / steps) + 1);
      }
      ctx.strokeStyle = C.axis;
      ctx.strokeRect(barX, plotY, barW, plotH);
      ctx.fillStyle = C.textStrong;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      var suffix = mKey === 'vcr' ? 'V' : '%';
      for (var ti = 0; ti <= 4; ti++) {
        var tv = valMax - ((valMax - valMin) * ti) / 4;
        ctx.fillText(tv.toFixed(mKey === 'efficiency' ? 1 : 0) + suffix, barX + barW + 6, plotY + (ti / 4) * plotH);
      }
    }
  }

  function formatMap2DTooltip(mapData, r, c) {
    if (!mapData || !mapData.cells || !mapData.cells[r] || !mapData.cells[r][c]) return '';
    var d = mapData.cells[r][c];
    var zoneTxt = d.zvsZone === 3 ? '全 ZVS' : (d.zvsZone === 2 ? '仅原边 ZVS' : (d.zvsZone === 1 ? '仅副边 ZVS' : '硬开关'));
    return '<div class="tip-head">P=' + d.pLoad.toFixed(0) + 'W (' + d.loadPct.toFixed(0) + '%) · θg=' + d.thetaDeg.toFixed(1) + '° (vac=' + d.vac.toFixed(0) + 'V)</div>' +
      '<div class="tip-row"><span style="color:#10b981">● 效率 η / 损耗</span><strong>' + d.efficiency.toFixed(2) + '% / ' + d.totalLoss.toFixed(1) + ' W</strong></div>' +
      '<div class="tip-row"><span style="color:#0ea5e9">● ZVS (' + zoneTxt + ')</span><strong>' + d.priZvsPct.toFixed(0) + '% / ' + d.secZvsPct.toFixed(0) + '%</strong></div>' +
      '<div class="tip-row"><span style="color:#f59e0b">● vCr,pk / 回流</span><strong>' + d.vcrPk.toFixed(0) + ' V / ' + d.backflowPriPct.toFixed(1) + '%</strong></div>' +
      '<div class="tip-row"><span>D1 / D2 / Dφ / fs</span><strong>' + d.d1.toFixed(2) + ' / ' + d.d2.toFixed(2) + ' / ' + d.dPhi.toFixed(3) + ' / ' + d.fsKhz.toFixed(0) + 'k</strong></div>' +
      (d.zcActive === 'burst' ? '<div class="tip-row"><span style="color:#f59e0b">● 过零 Burst 占空比</span><strong>' + (d.burstDuty * 100).toFixed(1) + '%</strong></div>' : '') +
      '<div style="margin-top:4px; font-size:10px; color:#38bdf8;">点击该网格直接跳转至此工况观察波形 →</div>';
  }

  DABCyclo.Analysis = {
    ANA_PAD: ANA_PAD,
    MAP_PAD: MAP_PAD,
    renderLoadEfficiencyChart: renderLoadEfficiencyChart,
    formatLoadEffTooltip: formatLoadEffTooltip,
    renderParamSweepChart: renderParamSweepChart,
    formatSweepTooltip: formatSweepTooltip,
    renderFilterBodeChart: renderFilterBodeChart,
    formatBodeTooltip: formatBodeTooltip,
    renderGridFftChart: renderGridFftChart,
    formatFftTooltip: formatFftTooltip,
    renderOperatingMap2D: renderOperatingMap2D,
    formatMap2DTooltip: formatMap2DTooltip
  };
})(window);
