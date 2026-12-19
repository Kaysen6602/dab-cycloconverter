(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function setupCanvas(canvas, minH) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 300);
    var h = Math.max(rect.height, minH || 220);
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

  function el(tag, attrs, parent) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, attrs[k]);
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function txt(content, attrs, parent) {
    var t = el('text', attrs, parent);
    t.textContent = content;
    return t;
  }

  function renderCascadeSvg(containerId, result, onJumpStage) {
    var wrap = document.getElementById(containerId);
    if (!wrap || !result || !result.best) return;
    var b = result.best;
    var bb = b.bbSol.cycle;
    var dp = b.dabParams;
    var isInv = b.isInv;
    var flowColor = isInv ? '#10b981' : '#38bdf8';
    var arrowRot = isInv ? 0 : 180;

    wrap.innerHTML = '<svg id="sys-topo-svg" class="topology-svg" viewBox="0 0 1120 250" preserveAspectRatio="xMidYMid meet"></svg>';
    var svg = document.getElementById('sys-topo-svg');

    function drawArrowLink(x1, x2, y, topLabel, botLabel) {
      var mx = 0.5 * (x1 + x2);
      el('line', { x1: x1, y1: y, x2: x2, y2: y, stroke: flowColor, 'stroke-width': 3.2, 'stroke-dasharray': '7 5' }, svg);
      el('polygon', {
        points: '-7,-5.5 8,0 -7,5.5',
        fill: flowColor,
        stroke: '#0f172a',
        'stroke-width': 1,
        transform: 'translate(' + mx + ',' + y + ') rotate(' + arrowRot + ')'
      }, svg);
      if (topLabel) txt(topLabel, { x: mx, y: y - 13, 'text-anchor': 'middle', 'class': 'bb-topo-label', style: 'fill:' + flowColor + ';' }, svg);
      if (botLabel) txt(botLabel, { x: mx, y: y + 20, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svg);
    }

    var yMid = 128;

    // 1. Low-Voltage DC Port (x=14..152)
    el('rect', { x: 14, y: 44, width: 138, height: 168, rx: 10, 'class': 'bb-port-box' }, svg);
    txt('低压直流端口', { x: 83, y: 69, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svg);
    txt('Vdc = ' + result.sysParams.vDcLow.toFixed(1) + ' V', { x: 83, y: 97, 'text-anchor': 'middle', 'class': 'bb-topo-port-v' }, svg);
    txt('Idc = ' + (b.iDcAvg >= 0 ? '+' : '') + b.iDcAvg.toFixed(1) + ' A', { x: 83, y: 125, 'text-anchor': 'middle', 'class': 'bb-topo-label', style: 'fill:' + flowColor + ';' }, svg);
    txt('Pdc = ' + b.pDc.toFixed(0) + ' W', { x: 83, y: 150, 'text-anchor': 'middle', 'class': 'bb-topo-label' }, svg);
    txt(isInv ? '电池放电输入' : '电池充电输出', { x: 83, y: 184, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svg);

    drawArrowLink(152, 220, yMid, isInv ? 'DC→' : '←DC', b.pDc.toFixed(0) + 'W');

    // 2. Stage 1: Interleaved Buck/Boost (x=220..462, clickable)
    var g1 = el('g', { style: 'cursor:pointer', id: 'sys-svg-stage1' }, svg);
    el('rect', { x: 220, y: 26, width: 242, height: 204, rx: 12, 'class': 'topo-zone', style: 'stroke:#10b981;stroke-width:1.8;' }, g1);
    txt('第 1 级 · 交错同步 ' + (isInv ? 'Boost' : 'Buck'), { x: 341, y: 50, 'text-anchor': 'middle', 'class': 'bb-topo-label', style: 'font-size:12.5px;fill:#10b981;' }, g1);
    txt('η₁ = ' + b.eta1.toFixed(2) + '% · 损耗 ' + b.pLoss1.toFixed(1) + ' W', { x: 341, y: 74, 'text-anchor': 'middle', 'class': 'bb-topo-port-v', style: 'font-size:12.5px;' }, g1);
    txt(bb.nActive + '/' + bb.nPhasesTotal + '相交错 · ' + b.bbSol.subMode + ' @ ' + (bb.fs / 1e3).toFixed(1) + ' kHz', { x: 341, y: 100, 'text-anchor': 'middle', 'class': 'bb-topo-label' }, g1);
    txt('L₁ = ' + (bb.L * 1e6).toFixed(1) + 'µH (' + b.bbParams.mag.turns + 'T) · D=' + (bb.dutyH * 100).toFixed(1) + '%', { x: 341, y: 124, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, g1);
    var s1Vds = Math.min(b.bbParams.qhDev ? b.bbParams.qhDev.vdsMax : 100, b.bbParams.qlDev ? b.bbParams.qlDev.vdsMax : 100);
    txt('器件: ' + s1Vds + 'V ' + (b.bbParams.pkgPreset || '') + ' ×' + b.bbParams.nParH + '并 · ' + (bb.rShunt * 1e3).toFixed(2) + 'mΩ采样', { x: 341, y: 148, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, g1);
    txt('ZVS: QH ' + (bb.zvs.qh.zvs ? '✓' : '×') + ' / QL ' + (bb.zvs.ql.zvs ? '✓' : '×') + ' · Bpk=' + (bb.bPkTot * 1e3).toFixed(0) + 'mT', { x: 341, y: 172, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, g1);
    txt('[点击跳转至 Buck/Boost 分页详析]', { x: 341, y: 206, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'fill:#38bdf8;' }, g1);

    drawArrowLink(462, 514, yMid, '', '');

    // 3. Intermediate Bus Vbus* (x=514..632)
    el('rect', { x: 514, y: 38, width: 118, height: 180, rx: 10, fill: 'rgba(245,158,11,0.10)', stroke: '#f59e0b', 'stroke-width': 1.8 }, svg);
    txt('最优中间母线', { x: 573, y: 62, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'fill:#fbbf24;' }, svg);
    txt('Vbus*=' + b.vBus.toFixed(1) + 'V', { x: 573, y: 90, 'text-anchor': 'middle', 'class': 'bb-topo-port-v', style: 'fill:#f59e0b;font-size:13.5px;' }, svg);
    txt('Pbus=' + b.pBus.toFixed(0) + 'W', { x: 573, y: 116, 'text-anchor': 'middle', 'class': 'bb-topo-label' }, svg);
    txt('Ibus=' + (b.pBus / Math.max(b.vBus, 1)).toFixed(1) + 'A', { x: 573, y: 138, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svg);
    txt('Cbus=' + (b.busCap.cActualUf / 1000).toFixed(1) + 'mF', { x: 573, y: 162, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'fill:#fbbf24;' }, svg);
    txt('损 ' + b.pLossBus.toFixed(1) + 'W (' + (b.busCap.mode === 'cap' ? '2fg解耦' : '直通') + ')', { x: 573, y: 186, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svg);

    drawArrowLink(632, 684, yMid, '', '');

    // 4. Stage 2: DAB Cycloconverter (x=684..916, clickable)
    var g2 = el('g', { style: 'cursor:pointer', id: 'sys-svg-stage2' }, svg);
    var np = dp.mag ? dp.mag.np : 3;
    var ns = dp._trNs || Math.round(np / Math.max(dp.n, 0.05));
    var frKhz = 1 / (2 * Math.PI * Math.sqrt(dp.lr * dp.cr)) / 1e3;
    el('rect', { x: 684, y: 26, width: 232, height: 204, rx: 12, 'class': 'topo-zone', style: 'stroke:#38bdf8;stroke-width:1.8;' }, g2);
    txt('第 2 级 · 谐振全桥 DAB 周波', { x: 800, y: 50, 'text-anchor': 'middle', 'class': 'bb-topo-label', style: 'font-size:12.5px;fill:#38bdf8;' }, g2);
    txt('η₂ = ' + b.eta2.toFixed(2) + '% · 损耗 ' + b.pLoss2.toFixed(1) + ' W', { x: 800, y: 74, 'text-anchor': 'middle', 'class': 'bb-topo-port-v', style: 'font-size:12.5px;' }, g2);
    txt(dp.modMode + ' · fs₂=' + (dp.fs / 1e3).toFixed(1) + 'kHz (fr=' + frKhz.toFixed(1) + 'kHz)', { x: 800, y: 100, 'text-anchor': 'middle', 'class': 'bb-topo-label' }, g2);
    txt('变比 n = ' + np + ':' + ns + ' (1:' + (1 / dp.n).toFixed(2) + ')', { x: 800, y: 124, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, g2);
    txt('Lr=' + (dp.lr * 1e6).toFixed(1) + 'µH · Cr=' + (dp.cr * 1e9).toFixed(0) + 'nF · vCr=' + b.vcrPk.toFixed(0) + 'V', { x: 800, y: 148, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, g2);
    txt('全周期 ZVS: 原边 ' + b.priZvsPct.toFixed(0) + '% / 副边 ' + b.secZvsPct.toFixed(0) + '%', { x: 800, y: 172, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, g2);
    txt('[点击跳转至 DAB 周波分页详析]', { x: 800, y: 206, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'fill:#10b981;' }, g2);

    drawArrowLink(916, 972, yMid, isInv ? 'AC→' : '←AC', b.pAc.toFixed(0) + 'W');

    // 5. AC Grid / Load Port (x=972..1106)
    el('rect', { x: 972, y: 44, width: 134, height: 168, rx: 10, 'class': 'bb-port-box' }, svg);
    txt('单相交流端口', { x: 1039, y: 69, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svg);
    txt('Vac = ' + result.sysParams.vAcRms.toFixed(0) + ' Vrms', { x: 1039, y: 97, 'text-anchor': 'middle', 'class': 'bb-topo-port-v' }, svg);
    txt('Iac = ' + b.iAcRms.toFixed(2) + ' Arms', { x: 1039, y: 125, 'text-anchor': 'middle', 'class': 'bb-topo-label', style: 'fill:' + flowColor + ';' }, svg);
    txt('Pac = ' + b.pAc.toFixed(0) + ' W', { x: 1039, y: 150, 'text-anchor': 'middle', 'class': 'bb-topo-label' }, svg);
    txt(result.sysParams.fg + ' Hz · φ=' + result.sysParams.phiDeg + '°', { x: 1039, y: 184, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svg);

    if (onJumpStage) {
      g1.addEventListener('click', function () { onJumpStage('buckboost'); });
      g2.addEventListener('click', function () { onJumpStage('dab'); });
    }
  }

  function renderVbusEffChart(canvas, result, hoverIdx) {
    var setup = setupCanvas(canvas, 240);
    if (!setup || !result || !result.vbusCurve || !result.vbusCurve.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var pts = result.vbusCurve;

    var minE = 100, maxE = 75;
    for (var i = 0; i < pts.length; i++) {
      var vals = [pts[i].etaSys, pts[i].eta1, pts[i].eta2];
      for (var j = 0; j < vals.length; j++) {
        if (vals[j] < minE) minE = vals[j];
        if (vals[j] > maxE) maxE = vals[j];
      }
    }
    var yMin = Math.max(60, Math.floor(minE - 1.5));
    var yMax = Math.min(100, Math.ceil(maxE + 0.8));
    if (yMax - yMin < 4) yMin = Math.max(60, yMax - 4);

    var pad = { left: 52, right: 20, top: 34, bottom: 30 };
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
      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText((yMax - ((yMax - yMin) * g) / 4).toFixed(1) + '%', pad.left - 6, gy);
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
      ctx.fillText(pts[i].vBus.toFixed(0) + 'V', gx, pad.top + ph + 7);
    }

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    var series = [
      { key: 'eta1', label: 'Stage1 Buck/Boost η₁', color: '#38bdf8', w: 2.0 },
      { key: 'eta2', label: 'Stage2 DAB 周波 η₂', color: '#f59e0b', w: 2.0 },
      { key: 'etaSys', label: '★ 系统总效率 η_sys', color: '#10b981', w: 3.0 }
    ];

    for (var s = 0; s < series.length; s++) {
      var sr = series[s];
      ctx.strokeStyle = sr.color;
      ctx.lineWidth = sr.w;
      ctx.beginPath();
      for (i = 0; i < pts.length; i++) {
        var px = pts.length === 1 ? pad.left + pw * 0.5 : pad.left + (pw * i) / (pts.length - 1);
        var py = pad.top + ph * (1 - (pts[i][sr.key] - yMin) / Math.max(yMax - yMin, 1e-6));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      for (i = 0; i < pts.length; i++) {
        var cx = pts.length === 1 ? pad.left + pw * 0.5 : pad.left + (pw * i) / (pts.length - 1);
        var cy = pad.top + ph * (1 - (pts[i][sr.key] - yMin) / Math.max(yMax - yMin, 1e-6));
        var isStar = (sr.key === 'etaSys' && i === result.bestCurveIdx);
        ctx.fillStyle = isStar ? '#facc15' : sr.color;
        ctx.beginPath();
        ctx.arc(cx, cy, isStar ? 6.0 : (hoverIdx === i ? 4.8 : 3.2), 0, Math.PI * 2);
        ctx.fill();
        if (isStar) {
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = T.textStrong;
          ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textAlign = 'center';
          var labelTxt = '★ ' + pts[i].vBus.toFixed(1) + 'V (' + pts[i].etaSys.toFixed(2) + '%)';
          var tx = Math.max(pad.left + 58, Math.min(pad.left + pw - 58, cx));
          ctx.fillText(labelTxt, tx, Math.max(pad.top + 12, cy - 13));
        }
      }
    }

    // Legend
    var lx = pad.left + 4;
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (s = 0; s < series.length; s++) {
      ctx.fillStyle = series[s].color;
      ctx.fillRect(lx, 13, 12, 4);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(series[s].label, lx + 16, 15);
      lx += ctx.measureText(series[s].label).width + 26;
    }

    if (typeof hoverIdx === 'number' && hoverIdx >= 0 && hoverIdx < pts.length) {
      var hx = pts.length === 1 ? pad.left + pw * 0.5 : pad.left + (pw * hoverIdx) / (pts.length - 1);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + ph);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function renderVbusLossChart(canvas, result, hoverIdx) {
    var setup = setupCanvas(canvas, 240);
    if (!setup || !result || !result.vbusCurve || !result.vbusCurve.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var pts = result.vbusCurve;

    var maxLoss = 10;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].pLossTot > maxLoss) maxLoss = pts[i].pLossTot;
    }
    var yMax = Math.ceil((maxLoss * 1.18) / 10) * 10;

    var pad = { left: 50, right: 16, top: 38, bottom: 30 };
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
      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText((yMax * (1 - g / 4)).toFixed(0) + 'W', pad.left - 6, gy);
    }

    var buckets = [
      { key: 's1Mos', label: 'S1 MOS', color: '#10b981' },
      { key: 's1Pass', label: 'S1 磁+无源', color: '#06b6d4' },
      { key: 'busCap', label: 'Cbus', color: '#f59e0b' },
      { key: 's2PriMos', label: 'S2 原MOS', color: '#0ea5e9' },
      { key: 's2SecMos', label: 'S2 副MOS', color: '#a855f7' },
      { key: 's2MagFlt', label: 'S2 磁+滤', color: '#f43f5e' }
    ];

    var slotW = pw / pts.length;
    var barW = Math.min(Math.max(slotW * 0.62, 12), 36);

    for (i = 0; i < pts.length; i++) {
      var pt = pts[i];
      var cx = pad.left + (i + 0.5) * slotW;
      var bx = cx - barW / 2;
      var accY = pad.top + ph;

      for (var k = 0; k < buckets.length; k++) {
        var val = Math.max(pt.buckets[buckets[k].key] || 0, 0);
        var bh = (val / Math.max(yMax, 1)) * ph;
        ctx.fillStyle = buckets[k].color;
        ctx.fillRect(bx, accY - bh, barW, bh);
        accY -= bh;
      }

      if (i === result.bestCurveIdx || hoverIdx === i) {
        ctx.strokeStyle = i === result.bestCurveIdx ? '#facc15' : T.textStrong;
        ctx.lineWidth = 2;
        ctx.strokeRect(bx - 1, accY - 1, barW + 2, (pad.top + ph - accY) + 2);
      }

      ctx.fillStyle = i === result.bestCurveIdx ? '#facc15' : T.text;
      ctx.font = (i === result.bestCurveIdx ? '700 ' : '') + '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(pt.pLossTot.toFixed(0) + 'W', cx, accY - 3);

      ctx.fillStyle = T.text;
      ctx.textBaseline = 'top';
      ctx.fillText(pt.vBus.toFixed(0) + 'V', cx, pad.top + ph + 7);
    }

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    var lx = pad.left;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (k = 0; k < buckets.length; k++) {
      ctx.fillStyle = buckets[k].color;
      ctx.fillRect(lx, 14, 9, 9);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(buckets[k].label, lx + 12, 18.5);
      lx += ctx.measureText(buckets[k].label).width + 20;
    }
  }

  function renderModTrajectoryChart(canvas, result) {
    var setup = setupCanvas(canvas, 240);
    if (!setup || !result || !result.best || !result.best.dabLine || !result.best.dabLine.profile) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var prof = result.best.dabLine.profile;
    var halfN = Math.min(18, prof.angles.length);

    var pad = { left: 48, right: 54, top: 32, bottom: 28 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    var fsMin = Infinity, fsMax = -Infinity;
    for (var i = 0; i < halfN; i++) {
      var fk = prof.fsArr[i] / 1e3;
      if (fk < fsMin) fsMin = fk;
      if (fk > fsMax) fsMax = fk;
    }
    if (fsMax - fsMin < 10) { fsMin -= 10; fsMax += 10; }

    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(pad.left + pw, gy);
      ctx.stroke();

      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText((1.0 - 0.25 * g).toFixed(2), pad.left - 6, gy);

      ctx.fillStyle = '#f59e0b';
      ctx.textAlign = 'left';
      ctx.fillText((fsMax - ((fsMax - fsMin) * g) / 4).toFixed(0) + 'k', pad.left + pw + 6, gy);
    }

    for (var ang = 0; ang <= 180; ang += 30) {
      var gx = pad.left + (pw * ang) / 180;
      ctx.beginPath();
      ctx.moveTo(gx, pad.top);
      ctx.lineTo(gx, pad.top + ph);
      ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(ang + '°', gx, pad.top + ph + 6);
    }

    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    function plotCurve(arr, mapFn, color, lineW, dashed) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineW || 2;
      if (dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (var k = 0; k < halfN; k++) {
        var px = pad.left + (pw * prof.angles[k]) / 180;
        var norm = Math.max(0, Math.min(1, mapFn(arr[k])));
        var py = pad.top + ph * (1 - norm);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    plotCurve(prof.dPhi, function (v) { return Math.abs(v); }, '#a855f7', 2.4, false);
    plotCurve(prof.d1, function (v) { return v; }, '#38bdf8', 2.0, false);
    plotCurve(prof.d2, function (v) { return v; }, '#10b981', 2.0, false);
    plotCurve(prof.fsArr, function (v) { return (v / 1e3 - fsMin) / Math.max(fsMax - fsMin, 1); }, '#f59e0b', 1.8, true);

    var leg = [
      { label: '|Dφ| 外移相', color: '#a855f7' },
      { label: 'D1 原边内移相', color: '#38bdf8' },
      { label: 'D2 副边内移相', color: '#10b981' },
      { label: 'fs₂ (kHz 右轴)', color: '#f59e0b' }
    ];
    var lx = pad.left + 4;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (var l = 0; l < leg.length; l++) {
      ctx.fillStyle = leg[l].color;
      ctx.fillRect(lx, 13, 11, 4);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(leg[l].label, lx + 14, 15);
      lx += ctx.measureText(leg[l].label).width + 20;
    }
  }

  function renderSystemDonut(canvas, result) {
    var setup = setupCanvas(canvas, 225);
    if (!setup || !result || !result.best) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var b = result.best;
    var bk = b.buckets;

    ctx.clearRect(0, 0, W, H);
    var segs = [
      { label: 'Stage1 MOS (QH+QL)', value: bk.s1Mos, color: '#10b981' },
      { label: 'Stage1 电感/采样/电容', value: bk.s1Pass, color: '#06b6d4' },
      { label: '中间母线解耦 Cbus', value: bk.busCap, color: '#f59e0b' },
      { label: 'Stage2 原边 MOS (4管)', value: bk.s2PriMos, color: '#0ea5e9' },
      { label: 'Stage2 副边 MOS (8管)', value: bk.s2SecMos, color: '#a855f7' },
      { label: 'Stage2 磁件/电容/滤波', value: bk.s2MagFlt, color: '#f43f5e' }
    ];

    var total = Math.max(b.pLossTot, 1e-4);
    var cx = Math.min(W * 0.21, 90);
    var cy = H * 0.5;
    var rOuter = Math.min(cx - 10, H * 0.40, 76);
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
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.etaSys.toFixed(2) + '%', cx, cy - 8);
    ctx.fillStyle = T.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('总损 ' + b.pLossTot.toFixed(1) + ' W', cx, cy + 12);

    var lx = cx + rOuter + 14;
    var lyStart = cy - ((segs.length - 1) * 24) / 2;
    for (i = 0; i < segs.length; i++) {
      var s = segs[i];
      var ly = lyStart + i * 24;
      ctx.fillStyle = s.color;
      ctx.fillRect(lx, ly - 4.5, 9, 9);
      ctx.fillStyle = T.textStrong;
      ctx.font = '11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.label, lx + 14, ly);
      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(s.value.toFixed(1) + 'W (' + ((s.value / total) * 100).toFixed(1) + '%)', W - 8, ly);
    }
  }

  function renderSystemMechBars(canvas, result) {
    var setup = setupCanvas(canvas, 225);
    if (!setup || !result || !result.best || !result.best.dabLine) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var b = result.best;
    var m1 = b.bbSol.losses.mechanisms;
    var m2 = b.dabLine.avgLoss.mechanisms;

    var items = [
      { label: 'S1 MOS 导通', value: m1.mosCond, color: '#10b981' },
      { label: 'S1 MOS 开关+体管+驱动', value: m1.mosOn + m1.mosOff + m1.mosDiode + m1.mosGate, color: '#34d399' },
      { label: 'S1 电感铁铜损', value: m1.coreLoss + m1.copperLoss, color: '#06b6d4' },
      { label: 'S1 采样+电解电容+母排', value: m1.shuntLoss + m1.capEsr + m1.busLoss, color: '#22d3ee' },
      { label: '中间母线解耦 Cbus', value: b.pLossBus, color: '#f59e0b' },
      { label: 'S2 DAB MOS 导通', value: m2.mosCond, color: '#0ea5e9' },
      { label: 'S2 DAB MOS 开关+体管', value: m2.mosOn + m2.mosOff + m2.mosDiode + m2.gateLoss, color: '#6366f1' },
      { label: 'S2 Tr+Lr 磁件铁铜损', value: m2.coreLoss + m2.copperLoss, color: '#a855f7' },
      { label: 'S2 电容+两级LC滤波', value: m2.capEsr + m2.busLoss + m2.filterLoss, color: '#f43f5e' }
    ];

    var total = Math.max(b.pLossTot, 1e-4);
    var maxV = 1e-4;
    for (var i = 0; i < items.length; i++) if (items[i].value > maxV) maxV = items[i].value;

    var labelW = 165;
    var valW = 96;
    var barMaxW = Math.max(W - labelW - valW - 14, 50);
    var rowH = (H - 10) / items.length;

    ctx.clearRect(0, 0, W, H);
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      var y = 5 + i * rowH;
      var barH = Math.min(rowH - 6, 12);
      var barY = y + (rowH - barH) / 2;

      ctx.fillStyle = T.textStrong;
      ctx.font = '10.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label, 8, barY + barH / 2);

      ctx.fillStyle = T.track;
      ctx.fillRect(labelW, barY, barMaxW, barH);
      ctx.fillStyle = it.color;
      ctx.fillRect(labelW, barY, Math.max((it.value / maxV) * barMaxW, it.value > 0.05 ? 2 : 0), barH);

      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(it.value.toFixed(1) + 'W (' + ((it.value / total) * 100).toFixed(1) + '%)', W - 8, barY + barH / 2);
    }
  }

  function renderSystemLoadCurve(canvas, loadData) {
    var setup = setupCanvas(canvas, 220);
    if (!setup || !loadData || !loadData.points || !loadData.points.length) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var pts = loadData.points;

    var minE = 100, maxE = 80;
    for (var i = 0; i < pts.length; i++) {
      var arr = [pts[i].etaSys, pts[i].eta1, pts[i].eta2];
      for (var j = 0; j < arr.length; j++) {
        if (arr[j] < minE) minE = arr[j];
        if (arr[j] > maxE) maxE = arr[j];
      }
    }
    var yMin = Math.max(65, Math.floor(minE - 1.5));
    var yMax = Math.min(100, Math.ceil(maxE + 0.8));

    var pad = { left: 52, right: 20, top: 32, bottom: 28 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bg;
    ctx.fillRect(pad.left, pad.top, pw, ph);

    ctx.strokeStyle = T.grid;
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (ph * g) / 4;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(pad.left + pw, gy); ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText((yMax - ((yMax - yMin) * g) / 4).toFixed(1) + '%', pad.left - 6, gy);
    }
    for (i = 0; i < pts.length; i++) {
      var gx = pad.left + (pw * i) / (pts.length - 1);
      ctx.beginPath(); ctx.moveTo(gx, pad.top); ctx.lineTo(gx, pad.top + ph); ctx.stroke();
      ctx.fillStyle = T.text;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(pts[i].pct + '%', gx, pad.top + ph + 6);
    }
    ctx.strokeStyle = T.axis;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    var srList = [
      { key: 'eta1', label: 'Stage1 η₁', color: '#38bdf8', w: 2.0 },
      { key: 'eta2', label: 'Stage2 η₂', color: '#f59e0b', w: 2.0 },
      { key: 'etaSys', label: '★ 系统两级总效率 η_sys', color: '#10b981', w: 3.0 }
    ];
    for (var s = 0; s < srList.length; s++) {
      var sr = srList[s];
      ctx.strokeStyle = sr.color;
      ctx.lineWidth = sr.w;
      ctx.beginPath();
      for (i = 0; i < pts.length; i++) {
        var px = pad.left + (pw * i) / (pts.length - 1);
        var py = pad.top + ph * (1 - (pts[i][sr.key] - yMin) / Math.max(yMax - yMin, 1e-6));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      for (i = 0; i < pts.length; i++) {
        var cx = pad.left + (pw * i) / (pts.length - 1);
        var cy = pad.top + ph * (1 - (pts[i][sr.key] - yMin) / Math.max(yMax - yMin, 1e-6));
        ctx.fillStyle = sr.color;
        ctx.beginPath(); ctx.arc(cx, cy, 3.6, 0, Math.PI * 2); ctx.fill();
        if (sr.key === 'etaSys') {
          ctx.fillStyle = T.textStrong;
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(pts[i].etaSys.toFixed(2) + '%', cx, Math.max(pad.top + 11, cy - 10));
        }
      }
    }

    var lx = pad.left + 6;
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (s = 0; s < srList.length; s++) {
      ctx.fillStyle = srList[s].color;
      ctx.fillRect(lx, 13, 12, 4);
      ctx.fillStyle = T.textStrong;
      ctx.fillText(srList[s].label, lx + 16, 15);
      lx += ctx.measureText(srList[s].label).width + 28;
    }
  }

  function renderDesignCards(containerId, result) {
    var box = document.getElementById(containerId);
    if (!box || !result || !result.best) return;
    var b = result.best;
    var bb = b.bbSol.cycle;
    var bbp = b.bbParams;
    var dp = b.dabParams;
    var line = b.dabLine;
    var np = dp.mag ? dp.mag.np : 3;
    var ns = dp._trNs || Math.round(np / Math.max(dp.n, 0.05));
    var frKhz = 1 / (2 * Math.PI * Math.sqrt(dp.lr * dp.cr)) / 1e3;
    var fn = (dp.fs / 1e3) / frKhz;

    // Extract key phase-shift snapshots at theta=45° (idx 4) and 85° (idx 8)
    var prof = line ? line.profile : null;
    var snap45 = prof ? ('Dφ=' + prof.dPhi[4].toFixed(3) + ', D1=' + prof.d1[4].toFixed(2) + ', D2=' + prof.d2[4].toFixed(2)) : '--';
    var snap85 = prof ? ('Dφ=' + prof.dPhi[8].toFixed(3) + ', D1=' + prof.d1[8].toFixed(2) + ', D2=' + prof.d2[8].toFixed(2)) : '--';

    function kv(k, v) {
      return '<div class="sys-kv-row"><span>' + k + '</span><strong>' + v + '</strong></div>';
    }

    box.innerHTML =
      '<div class="sys-design-card">' +
        '<div class="sys-design-head" style="color:#10b981;">① 第 1 级 Buck/Boost 控制与磁件方案</div>' +
        '<div class="sys-kv-list">' +
          kv('工作模式 / 路数', (b.isInv ? 'Boost 升压' : 'Buck 降压') + ' · ' + bb.nActive + '/' + bb.nPhasesTotal + ' 相交错') +
          kv('控制策略 / 频率', b.bbSol.subMode + ' @ ' + (bb.fs / 1e3).toFixed(1) + ' kHz (DH=' + (bb.dutyH * 100).toFixed(1) + '%)') +
          kv('电感量 / 纹波', (bb.L * 1e6).toFixed(1) + ' µH/相 · ΔIL=' + bb.deltaILPh.toFixed(1) + 'A (K=' + bb.kCancel.toFixed(2) + ')') +
          kv('电感磁芯与匝数', (bbp.mag.coreVendor || '') + ' ' + (bbp.mag.coreGrade || '') + ' · ' + bbp.mag.turns + 'T · Ae=' + (bbp.mag.ae * 1e6).toFixed(0) + 'mm²') +
          kv('电感磁密 / 绕组', 'Bpk=' + (bb.bPkTot * 1e3).toFixed(0) + '/' + (bbp.mag.bsat * 1e3).toFixed(0) + 'mT · Scu=' + bbp.mag.scu + 'mm²') +
          kv('MOS 器件 / 采样', (bbp.qhDev ? (bbp.qhDev.vdsMax + 'V ' + (bbp.qhDev.pkg || bbp.pkgPreset)) : bbp.pkgPreset) + ' (' + bbp.nParH + '/' + bbp.nParL + '并) · ' + (bb.rShunt * 1e3).toFixed(2) + 'mΩ') +
        '</div>' +
      '</div>' +
      '<div class="sys-design-card">' +
        '<div class="sys-design-head" style="color:#f59e0b;">② 中间母线与 2fg 解耦设计</div>' +
        '<div class="sys-kv-list">' +
          kv('最优母线电压 Vbus*', b.vBus.toFixed(1) + ' V (耐压裕量 ' + (Math.min(bbp.qhDev ? bbp.qhDev.vdsMax : 100, dp.priDev ? dp.priDev.vdsMax : 100) / Math.max(b.vBus, 1)).toFixed(2) + '×)') +
          kv('母线传输功率 / 电流', b.pBus.toFixed(0) + ' W · Ibus=' + (b.pBus / Math.max(b.vBus, 1)).toFixed(1) + ' A') +
          kv('解耦方式', b.busCap.mode === 'cap' ? '电解电容平抑 2fg 脉动' : '2fg 脉动直通 (薄膜滤波)') +
          kv('2fg 纹波电流 RMS', b.busCap.i2fgRms.toFixed(1) + ' A (' + (result.sysParams.fg * 2) + ' Hz)') +
          kv('推荐母线电容组', b.busCap.nCaps + ' 颗 × ' + result.sysParams.cBusUnitUf + 'µF (总 ' + (b.busCap.cActualUf / 1000).toFixed(1) + ' mF)') +
          kv('母线纹波 / 损耗', 'ΔVbus=' + b.busCap.dvBusV.toFixed(2) + ' V · P_Cbus=' + b.pLossBus.toFixed(2) + ' W') +
        '</div>' +
      '</div>' +
      '<div class="sys-design-card">' +
        '<div class="sys-design-head" style="color:#38bdf8;">③ 第 2 级 DAB 周波控制、移相角与磁件方案</div>' +
        '<div class="sys-kv-list">' +
          kv('调制与开关频率', dp.modMode + ' (' + dp.optMode + ') · fs₂=' + (dp.fs / 1e3).toFixed(1) + ' kHz') +
          kv('θg=45° 移相角', snap45) +
          kv('θg=85° 峰值移相角', snap85) +
          kv('高频变压器变比/匝数', 'n = ' + np + ':' + ns + ' (1:' + (1 / dp.n).toFixed(2) + ') · ' + (dp.mag.trCoreGrade || 'DMR95')) +
          kv('副边谐振槽 Lr/Cr', 'Lr=' + (dp.lr * 1e6).toFixed(1) + 'µH (' + dp.mag.nLr + 'T) · Cr=' + (dp.cr * 1e9).toFixed(0) + 'nF (fr=' + frKhz.toFixed(1) + 'k, Fn=' + fn.toFixed(2) + ')') +
          kv('励磁电感 / ZVS 覆盖', 'Lm,p=' + (dp.lm * 1e6).toFixed(1) + 'µH · 原/副 ZVS ' + b.priZvsPct.toFixed(0) + '%/' + b.secZvsPct.toFixed(0) + '%') +
        '</div>' +
      '</div>';
  }

  function renderFullLossTable(tbodyId, result) {
    var tb = document.getElementById(tbodyId);
    if (!tb || !result || !result.best || !result.best.dabLine) return;
    var b = result.best;
    var l1 = b.bbSol.losses;
    var c1 = b.bbSol.cycle;
    var l2 = b.dabLine.avgLoss;
    var p2 = l2.passives;
    var tot = Math.max(b.pLossTot, 1e-4);

    var rows = [
      ['Stage 1', '上管 QH (' + c1.nActive + '相×' + b.bbParams.nParH + '并 ' + b.bbParams.pkgPreset + ')', l1.qhTot, '导通 ' + (l1.qhPh.pCond * c1.nActive).toFixed(1) + 'W · 开关 ' + ((l1.qhPh.pOn + l1.qhPh.pOff) * c1.nActive).toFixed(1) + 'W · ' + c1.zvs.qh.status],
      ['Stage 1', '下管 QL (' + c1.nActive + '相×' + b.bbParams.nParL + '并 ' + b.bbParams.pkgPreset + ')', l1.qlTot, '导通 ' + (l1.qlPh.pCond * c1.nActive).toFixed(1) + 'W · 开关 ' + ((l1.qlPh.pOn + l1.qlPh.pOff) * c1.nActive).toFixed(1) + 'W · ' + c1.zvs.ql.status],
      ['Stage 1', '交错储能电感 Lk (×' + c1.nActive + ')', l1.indTot, '铁损 ' + l1.coreTot.toFixed(2) + 'W · 铜损 ' + l1.copperTot.toFixed(2) + 'W · Bpk=' + (c1.bPkTot * 1e3).toFixed(0) + 'mT'],
      ['Stage 1', '电感采样电阻 + 电解电容 CL/CH + 母排', l1.pShuntTot + l1.capTot + l1.pBusTot, '采样 ' + l1.pShuntTot.toFixed(2) + 'W · CL/CH ' + l1.capTot.toFixed(2) + 'W · 母排 ' + l1.pBusTot.toFixed(2) + 'W'],
      ['中间母线', '中间母线解耦电容 Cbus (' + b.busCap.nCaps + '颗)', b.pLossBus, '2fg 纹波 ' + b.busCap.i2fgRms.toFixed(1) + 'A · ΔVbus=' + b.busCap.dvBusV.toFixed(2) + 'V'],
      ['Stage 2', 'DAB 原边全桥 MOS (S1–S4 ×' + b.dabParams.priNpar + '并)', l2.priSum.total, '导通 ' + l2.priSum.cond.toFixed(1) + 'W · 开关 ' + (l2.priSum.on + l2.priSum.off).toFixed(1) + 'W · ZVS ' + b.priZvsPct.toFixed(0) + '%'],
      ['Stage 2', 'DAB 副边周波 MOS (Q1a–Q4b ×' + b.dabParams.secNpar + '并)', l2.secSum.total, '导通 ' + l2.secSum.cond.toFixed(1) + 'W · 开关 ' + (l2.secSum.on + l2.secSum.off).toFixed(1) + 'W · ZVS ' + b.secZvsPct.toFixed(0) + '%'],
      ['Stage 2', '高频变压器 Tr (铁损 + 原副边铜损)', p2.trTotal, '铁损 ' + p2.trCore.toFixed(1) + 'W · 铜损 ' + p2.trCopper.toFixed(1) + 'W'],
      ['Stage 2', '副边谐振电感 Lr (铁损 + 铜损)', p2.lrTotal, '铁损 ' + p2.lrCore.toFixed(1) + 'W · 铜损 ' + p2.lrCopper.toFixed(1) + 'W'],
      ['Stage 2', '支撑/谐振电容 + 铜排 + 两级 LC 滤波', p2.capTotal + (p2.busPriLoss || 0) + p2.filterTotal, 'Cr 峰值 ' + b.vcrPk.toFixed(0) + 'V · 滤波 ' + p2.filterTotal.toFixed(2) + 'W']
    ];

    tb.innerHTML = rows.map(function (r) {
      var cls = r[0] === 'Stage 1' ? 'badge-zvs' : (r[0] === '中间母线' ? 'badge-pzvs' : 'badge-line');
      return '<tr>' +
        '<td><span class="badge ' + cls + '">' + r[0] + '</span></td>' +
        '<td><strong>' + r[1] + '</strong></td>' +
        '<td class="num-bold">' + r[2].toFixed(2) + ' W</td>' +
        '<td>' + ((r[2] / tot) * 100).toFixed(1) + '%</td>' +
        '<td style="color:var(--text-muted);">' + r[3] + '</td></tr>';
    }).join('') +
    '<tr style="font-weight:700; background:var(--bg-inset);">' +
      '<td>合计</td><td>两级级联系统总损耗</td><td class="num-bold">' + b.pLossTot.toFixed(2) + ' W</td>' +
      '<td>100.0%</td><td>系统总效率 η_sys = ' + b.etaSys.toFixed(2) + '% (η₁=' + b.eta1.toFixed(2) + '% × η₂=' + b.eta2.toFixed(2) + '%)</td></tr>';
  }

  function renderTopCandidatesTable(tbodyId, result) {
    var tb = document.getElementById(tbodyId);
    if (!tb || !result || !result.topCandidates) return;
    tb.innerHTML = result.topCandidates.map(function (c, idx) {
      var bb = c.bbSol.cycle;
      var dp = c.dabParams;
      var np = dp.mag ? dp.mag.np : 3;
      var ns = dp._trNs || Math.round(np / Math.max(dp.n, 0.05));
      return '<tr class="' + (idx === 0 ? 'bb-matrix-best' : '') + '">' +
        '<td><strong>#' + (idx + 1) + (idx === 0 ? ' ★ 最优' : '') + '</strong></td>' +
        '<td class="num-bold">' + c.vBus.toFixed(1) + ' V</td>' +
        '<td class="num-bold">' + c.etaSys.toFixed(2) + '%</td>' +
        '<td>' + c.pLossTot.toFixed(1) + ' W (' + c.pLoss1.toFixed(0) + '+' + c.pLossBus.toFixed(0) + '+' + c.pLoss2.toFixed(0) + ')</td>' +
        '<td>' + bb.nActive + '相 ' + c.bbParams.pkgPreset + ' · ' + c.bbSol.subMode + ' @ ' + (bb.fs / 1e3).toFixed(0) + 'kHz</td>' +
        '<td>' + dp.modMode + ' @ ' + (dp.fs / 1e3).toFixed(0) + 'kHz · ' + np + ':' + ns + '</td>' +
        '<td><button type="button" class="btn-mini" data-sys-pick="' + idx + '">' + (idx === 0 ? '当前方案' : '查看并设为当前') + '</button></td></tr>';
    }).join('');
  }

  DABCyclo.SysVisuals = {
    renderCascadeSvg: renderCascadeSvg,
    renderVbusEffChart: renderVbusEffChart,
    renderVbusLossChart: renderVbusLossChart,
    renderModTrajectoryChart: renderModTrajectoryChart,
    renderSystemDonut: renderSystemDonut,
    renderSystemMechBars: renderSystemMechBars,
    renderSystemLoadCurve: renderSystemLoadCurve,
    renderDesignCards: renderDesignCards,
    renderFullLossTable: renderFullLossTable,
    renderTopCandidatesTable: renderTopCandidatesTable
  };
})(window);
