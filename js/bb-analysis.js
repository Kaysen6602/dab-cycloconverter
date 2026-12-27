(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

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
      axis: isLight ? 'rgba(45, 52, 46, 0.28)' : 'rgba(148, 163, 184, 0.28)',
      text: isLight ? '#525c55' : '#94a3b8',
      textStrong: isLight ? '#262c28' : '#f1f5f9',
      ccm: isLight ? '#1d6f8a' : '#38bdf8',
      tcm: isLight ? '#b86812' : '#f59e0b',
      opt: isLight ? '#1f7a55' : '#10b981',
      loss: isLight ? '#b83b4e' : '#f43f5e'
    };
  }

  function renderLoadEffChart(canvas, data, hoverIdx) {
    var setup = setupCanvas(canvas);
    if (!setup || !data || !data.points || !data.points.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var pts = data.points;

    var minEff = 100, maxEff = 80;
    for (var i = 0; i < pts.length; i++) {
      var arrE = [pts[i].ccm.losses.efficiency, pts[i].tcm.losses.efficiency, pts[i].opt.losses.efficiency];
      for (var j = 0; j < arrE.length; j++) {
        if (arrE[j] < minEff) minEff = arrE[j];
        if (arrE[j] > maxEff) maxEff = arrE[j];
      }
    }
    var yMin = Math.max(70, Math.floor(minEff - 1.5));
    var yMax = Math.min(100, Math.ceil(maxEff + 0.6));
    if (yMax - yMin < 3) yMin = Math.max(70, yMax - 3);

    var pad = { left: 54, right: 26, top: 34, bottom: 32 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(pad.left + pw, gy);
      ctx.stroke();
      var ev = yMax - ((yMax - yMin) * g) / 4;
      ctx.fillStyle = T.text;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(ev.toFixed(1) + '%', pad.left - 6, gy);
    }

    for (i = 0; i < pts.length; i++) {
      var gx = pad.left + (pw * i) / (pts.length - 1);
      ctx.beginPath();
      ctx.moveTo(gx, pad.top);
      ctx.lineTo(gx, pad.top + ph);
      ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(pts[i].pct + '%', gx, pad.top + ph + 7);
    }

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    var series = [
      { key: 'ccm', label: 'CCM 定频交错', color: T.ccm, w: 2.2 },
      { key: 'tcm', label: 'TCM 变频 ZVS', color: T.tcm, w: 2.2 },
      { key: 'opt', label: '★ 最优效率 (OPT_EFF)', color: T.opt, w: 3.0 }
    ];

    for (var s = 0; s < series.length; s++) {
      var sr = series[s];
      ctx.strokeStyle = sr.color;
      ctx.lineWidth = sr.w;
      ctx.beginPath();
      for (i = 0; i < pts.length; i++) {
        var eff = pts[i][sr.key].losses.efficiency;
        var px = pad.left + (pw * i) / (pts.length - 1);
        var py = pad.top + ph * (1 - (eff - yMin) / Math.max(yMax - yMin, 1e-6));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      for (i = 0; i < pts.length; i++) {
        var effP = pts[i][sr.key].losses.efficiency;
        var cx = pad.left + (pw * i) / (pts.length - 1);
        var cy = pad.top + ph * (1 - (effP - yMin) / Math.max(yMax - yMin, 1e-6));
        ctx.fillStyle = sr.color;
        ctx.beginPath();
        ctx.arc(cx, cy, (hoverIdx === i ? 5.2 : 3.4), 0, Math.PI * 2);
        ctx.fill();

        if (sr.key === 'opt') {
          var nAct = pts[i].opt.cycle.nActive;
          var sub = pts[i].opt.subMode;
          ctx.fillStyle = T.textStrong;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(nAct + '相/' + sub, cx, Math.max(pad.top + 11, cy - 11));
        }
      }
    }

    // Legend
    var lx = pad.left + 8;
    ctx.font = '11.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (s = 0; s < series.length; s++) {
      ctx.fillStyle = series[s].color;
      ctx.fillRect(lx, 14, 14, 4);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(series[s].label, lx + 18, 16);
      lx += ctx.measureText(series[s].label).width + 34;
    }

    if (typeof hoverIdx === 'number' && hoverIdx >= 0 && hoverIdx < pts.length) {
      var hx = pad.left + (pw * hoverIdx) / (pts.length - 1);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + ph);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function renderSweepChart(canvas, sweep, hoverIdx) {
    var setup = setupCanvas(canvas);
    if (!setup || !sweep || !sweep.points || !sweep.points.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var pts = sweep.points;

    var minEff = 100, maxEff = 80, minLoss = Infinity, maxLoss = 0;
    for (var i = 0; i < pts.length; i++) {
      var l = pts[i].sol.losses;
      if (l.efficiency < minEff) minEff = l.efficiency;
      if (l.efficiency > maxEff) maxEff = l.efficiency;
      if (l.totalLoss < minLoss) minLoss = l.totalLoss;
      if (l.totalLoss > maxLoss) maxLoss = l.totalLoss;
    }
    var eMin = Math.max(70, Math.floor(minEff - 1.0));
    var eMax = Math.min(100, Math.ceil(maxEff + 0.5));
    var lMin = Math.max(0, minLoss * 0.85);
    var lMax = Math.max(lMin + 5, maxLoss * 1.12);

    var pad = { left: 56, right: 56, top: 32, bottom: 32 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(pad.left + pw, gy);
      ctx.stroke();

      ctx.fillStyle = T.opt;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText((eMax - ((eMax - eMin) * g) / 4).toFixed(1) + '%', pad.left - 6, gy);

      ctx.fillStyle = T.loss;
      ctx.textAlign = 'left';
      ctx.fillText((lMax - ((lMax - lMin) * g) / 4).toFixed(0) + 'W', pad.left + pw + 6, gy);
    }

    for (i = 0; i < pts.length; i++) {
      var gx = pts.length === 1 ? pad.left + pw * 0.5 : pad.left + (pw * i) / (pts.length - 1);
      ctx.beginPath();
      ctx.moveTo(gx, pad.top);
      ctx.lineTo(gx, pad.top + ph);
      ctx.stroke();

      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(pts[i].xLabel, gx, pad.top + ph + 7);
    }

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    // Efficiency line
    ctx.strokeStyle = T.opt;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) {
      var px = pts.length === 1 ? pad.left + pw * 0.5 : pad.left + (pw * i) / (pts.length - 1);
      var py = pad.top + ph * (1 - (pts[i].sol.losses.efficiency - eMin) / Math.max(eMax - eMin, 1e-6));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Loss line
    ctx.strokeStyle = T.loss;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) {
      var lx = pts.length === 1 ? pad.left + pw * 0.5 : pad.left + (pw * i) / (pts.length - 1);
      var ly = pad.top + ph * (1 - (pts[i].sol.losses.totalLoss - lMin) / Math.max(lMax - lMin, 1e-6));
      if (i === 0) ctx.moveTo(lx, ly);
      else ctx.lineTo(lx, ly);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    for (i = 0; i < pts.length; i++) {
      var cx = pts.length === 1 ? pad.left + pw * 0.5 : pad.left + (pw * i) / (pts.length - 1);
      var cyE = pad.top + ph * (1 - (pts[i].sol.losses.efficiency - eMin) / Math.max(eMax - eMin, 1e-6));
      ctx.fillStyle = T.opt;
      ctx.beginPath();
      ctx.arc(cx, cyE, hoverIdx === i ? 5.5 : 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = T.opt;
    ctx.fillRect(pad.left + 8, 13, 14, 4);
    ctx.fillStyle = T.textStrong;
    ctx.font = '11.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('整机效率 η (左轴)', pad.left + 26, 15);

    ctx.fillStyle = T.loss;
    ctx.fillRect(pad.left + 150, 13, 14, 4);
    ctx.fillStyle = T.textStrong;
    ctx.fillText('总损耗 Ploss (右轴)', pad.left + 168, 15);
  }

  function renderSelectionMatrix(tbody, matrix) {
    if (!tbody || !matrix) return;
    tbody.innerHTML = matrix.map(function (row, idx) {
      var c = row.sol.cycle;
      var l = row.sol.losses;
      var zvsTag = (c.zvs.qh.zvs ? 'QH:ZVS' : 'QH:硬') + ' / ' + (c.zvs.ql.zvs ? 'QL:ZVS' : 'QL:硬');
      var tjMax = l.thermal ? Math.max(l.thermal.tjH, l.thermal.tjL).toFixed(1) + '°C' : c.temps.tjH.toFixed(0) + '°C';
      return '<tr class="' + (row.isBest ? 'bb-matrix-best' : '') + '">' +
        '<td><strong>' + row.nPhases + ' 相交错</strong>' + (row.isBest ? ' <span class="badge badge-zvs">★ 推荐</span>' : '') + '</td>' +
        '<td>' + row.pkgTitle + '</td>' +
        '<td class="num-bold">' + l.efficiency.toFixed(2) + '%</td>' +
        '<td>' + l.totalLoss.toFixed(2) + ' W</td>' +
        '<td>' + l.mosTot.toFixed(1) + ' / ' + l.indTot.toFixed(1) + ' / ' + l.capTot.toFixed(1) + '</td>' +
        '<td>' + c.deltaILPh.toFixed(1) + 'A → ' + c.deltaILTot.toFixed(1) + 'A (K=' + c.kCancel.toFixed(2) + ')</td>' +
        '<td>' + c.iChRms.toFixed(1) + ' A (' + (c.deltaVHpp * 1e3).toFixed(0) + 'mV)</td>' +
        '<td>' + zvsTag + ' · ' + tjMax + '</td>' +
        '<td><button type="button" class="btn-mini" data-apply-matrix="' + idx + '">应用方案</button></td></tr>';
    }).join('');
  }

  DABCyclo.BBAnalysis = {
    renderLoadEffChart: renderLoadEffChart,
    renderSweepChart: renderSweepChart,
    renderSelectionMatrix: renderSelectionMatrix
  };
})(window);
