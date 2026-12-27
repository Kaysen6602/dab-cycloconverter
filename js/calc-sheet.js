(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  var state = {
    provider: null,
    bbProvider: null,
    activeSheet: 'dab', // 'dab' | 'buckboost'
    isModalOpen: false,
    popupWin: null,
    selectedSw: 'S1',
    selectedBbSw: 'QH', // 'QH' | 'QL'
    selectedWinding: 'trPriCu',
    paperTheme: 'paper', // 'paper' (Mathcad warm eye-care grid) | 'dark'
    baselines: { dab: null, buckboost: null },
    rafPending: false
  };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmt(v, dec) {
    if (typeof v !== 'number' || !isFinite(v)) return 'NaN';
    return v.toFixed(dec !== undefined ? dec : 2);
  }

  function fmtSigned(v, dec) {
    if (typeof v !== 'number' || !isFinite(v)) return 'NaN';
    return (v >= 0 ? '+' : '') + v.toFixed(dec !== undefined ? dec : 2);
  }

  function fmtRes(ohm) {
    var m = (ohm || 0) * 1000;
    return (m < 10 ? m.toFixed(2) : m.toFixed(1)) + ' mΩ';
  }

  function frac(numHtml, denHtml) {
    return '<span class="cs-frac"><span class="cs-num">' + numHtml + '</span><span class="cs-den">' + denHtml + '</span></span>';
  }

  function sqrtHtml(inner) {
    return '<span class="cs-sqrt"><span class="cs-rad">√</span><span class="cs-rad-body">' + inner + '</span></span>';
  }

  function wireLabel(wt, edgeMode) {
    if (wt === 'edge') return edgeMode === 'interleaved' ? '立绕扁铜线 (轴向交错饼式)' : '立绕扁铜线 (径向同心)';
    if (wt === 'flat') return '扁铜线 (平绕)';
    if (wt === 'litz') return '多股利兹线';
    if (wt === 'pcb') return 'PCB 铜箔';
    return '圆铜线';
  }

  function statusLabel(st) {
    if (st === 'ZVS') return 'ZVS 软开通';
    if (st === 'PARTIAL_ZVS') return '准 ZVS';
    if (st === 'HARD') return '硬开通';
    if (st === 'LINE_ON') return '工频常通';
    if (st === 'OFF_IDLE') return '常断';
    return String(st || '—');
  }

  // Extract flat metric dictionary for A/B baseline snapshot diff
  function extractBaselineMetrics(data) {
    if (!data || !data.cycle || !data.instLoss) return {};
    var p = data.params || {};
    var cyc = data.cycle;
    var il = data.instLoss;
    var lr = data.lineResult;
    var al = lr ? lr.avgLoss : il;
    var md = al.magDetails || il.magDetails || {};
    var sat = md.magSatSummary || {};
    var tc = cyc.tank || {};
    return {
      frKhz: (tc.fr || 0) / 1000,
      zrOhm: tc.zr || 0,
      fsKhz: (cyc.fsUsed || p.fs || 100e3) / 1000,
      dPhi: cyc.mod ? cyc.mod.dPhi : 0,
      d1: cyc.mod ? cyc.mod.d1 : 0,
      d2: cyc.mod ? cyc.mod.d2 : 0,
      irRmsInst: cyc.metrics ? cyc.metrics.irRms : 0,
      irPkInst: cyc.metrics ? cyc.metrics.irPk : 0,
      ipRmsInst: cyc.metrics ? cyc.metrics.ipRms : 0,
      vcrPkInst: cyc.metrics ? cyc.metrics.vcrPk : 0,
      mosInst: il.priSum.total + il.secSum.total,
      magInst: il.passives.magTotal,
      totalInst: il.totalLoss,
      etaInst: il.efficiency,
      irRmsLine: lr ? lr.summary.irRms : (cyc.metrics ? cyc.metrics.irRms : 0),
      ipRmsLine: lr ? lr.summary.ipRms : (cyc.metrics ? cyc.metrics.ipRms : 0),
      mosLine: al.priSum.total + al.secSum.total,
      trCoreLine: al.passives.trCore,
      trCuLine: al.passives.trCopper,
      lrCoreLine: al.passives.lrCore,
      lrCuLine: al.passives.lrCopper,
      magLine: al.passives.magTotal,
      capBusLine: al.passives.capTotal + (al.passives.busPriLoss || 0),
      fltLine: al.passives.filterTotal,
      totalLine: al.totalLoss,
      etaLine: al.efficiency,
      worstBmaxMt: sat.worstLeg ? sat.worstLeg.bMax * 1000 : 0,
      worstUtilPct: sat.worstUtilPct || 0
    };
  }

  function extractBbBaselineMetrics(data) {
    if (!data || !data.sol || !data.sol.cycle || !data.sol.losses) return {};
    var cyc = data.sol.cycle;
    var los = data.sol.losses;
    return {
      fsKhz: cyc.fs / 1e3,
      dutyEff: cyc.dutyEff * 100,
      iLPhDc: Math.abs(cyc.iLPhDc),
      deltaILPh: cyc.deltaILPh,
      deltaILTot: cyc.deltaILTot,
      kCancel: cyc.kCancel,
      iLPhRms: cyc.iLPhRms,
      mosTot: los.mosTot,
      coreTot: los.coreTot,
      copperTot: los.copperTot,
      indTot: los.indTot,
      shuntTot: los.pShuntTot,
      capTot: los.capTot,
      lineBusTot: (los.pLineTot || 0) + los.pBusTot,
      totalLoss: los.totalLoss,
      efficiency: los.efficiency,
      bPkMt: cyc.bPkTot * 1e3,
      deltaVLmv: cyc.deltaVLpp * 1e3,
      deltaVHmv: cyc.deltaVHpp * 1e3
    };
  }

  function getActiveBaseline(branchOverride) {
    var br = branchOverride || state.activeSheet || 'dab';
    return state.baselines[br] || null;
  }

  function deltaBadge(key, curVal, unit, dec, lowerIsBetter, branchOverride) {
    var base = getActiveBaseline(branchOverride);
    if (!base || !base.metrics) return '';
    var baseVal = base.metrics[key];
    if (typeof baseVal !== 'number' || !isFinite(baseVal) || typeof curVal !== 'number' || !isFinite(curVal)) return '';
    var diff = curVal - baseVal;
    var tol = Math.pow(10, -(dec !== undefined ? dec : 2)) * 0.6;
    if (Math.abs(diff) <= tol) {
      return '<span class="cs-delta cs-delta-flat">Δ0</span>';
    }
    var pct = Math.abs(baseVal) > 1e-6 ? ((diff / Math.abs(baseVal)) * 100) : null;
    var good = lowerIsBetter === null ? null : (lowerIsBetter ? (diff < 0) : (diff > 0));
    var cls = good === null ? 'cs-delta-neu' : (good ? 'cs-delta-good' : 'cs-delta-bad');
    var pctStr = (pct !== null && isFinite(pct) && Math.abs(pct) < 999) ? (' (' + (diff > 0 ? '+' : '') + pct.toFixed(1) + '%)') : '';
    return '<span class="cs-delta ' + cls + '" title="基准 A: ' + baseVal.toFixed(dec !== undefined ? dec : 2) + ' ' + esc(unit || '') + '">Δ' + (diff > 0 ? '+' : '') + diff.toFixed(dec !== undefined ? dec : 2) + (unit ? ' ' + esc(unit) : '') + pctStr + '</span>';
  }

  function eqRow(lhs, formulaHtml, substHtml, resHtml, opts) {
    opts = opts || {};
    var opDef = opts.opDef !== undefined ? opts.opDef : ':=';
    var opSub = opts.opSub !== undefined ? opts.opSub : '=';
    var opRes = opts.opRes !== undefined ? opts.opRes : '=';
    var delta = opts.deltaKey ? deltaBadge(opts.deltaKey, opts.val, opts.unit, opts.dec, opts.lowerIsBetter, opts.branch) : '';
    var tag = opts.badgeHtml ? (' ' + opts.badgeHtml) : '';
    var note = opts.note ? ('<div class="cs-eq-note">' + opts.note + '</div>') : '';
    return '<div class="cs-eq">' +
      '<div class="cs-eq-grid">' +
      '<div class="cs-eq-sym"><span class="cs-var">' + lhs + '</span>' + (opDef ? (' <span class="cs-op">' + opDef + '</span> ') : ' ') + formulaHtml + '</div>' +
      '<div class="cs-eq-sub">' + (opSub ? ('<span class="cs-op">' + opSub + '</span> ') : '') + substHtml + '</div>' +
      '<div class="cs-eq-res">' + (opRes ? ('<span class="cs-op">' + opRes + '</span> ') : '') + '<strong>' + resHtml + '</strong>' + delta + tag + '</div>' +
      '</div>' + note + '</div>';
  }

  // Structured non-equality block for governing ODE sets, logical criteria, and parameter tuples (no bogus := / =)
  function infoRow(labelHtml, leftHtml, midHtml, rightHtml, opts) {
    opts = opts || {};
    var delta = opts.deltaKey ? deltaBadge(opts.deltaKey, opts.val, opts.unit, opts.dec, opts.lowerIsBetter, opts.branch) : '';
    var tag = opts.badgeHtml ? (' ' + opts.badgeHtml) : '';
    var note = opts.note ? ('<div class="cs-eq-note">' + opts.note + '</div>') : '';
    return '<div class="cs-eq cs-info-eq">' +
      '<div class="cs-eq-grid">' +
      '<div class="cs-eq-sym"><span class="cs-info-lbl">' + labelHtml + '</span> ' + leftHtml + '</div>' +
      '<div class="cs-eq-sub">' + midHtml + '</div>' +
      '<div class="cs-eq-res"><strong>' + rightHtml + '</strong>' + delta + tag + '</div>' +
      '</div>' + note + '</div>';
  }

  // ==================== Inline Vector SVG Charts ====================

  function svgColors(isDark) {
    return isDark ? {
      bg: '#0f172a', grid: '#1e293b', axis: '#475569', text: '#cbd5e1', muted: '#94a3b8',
      c1: '#38bdf8', c2: '#fb923c', c3: '#a78bfa', c4: '#34d399', c5: '#f43f5e', c6: '#facc15',
      dtFill: 'rgba(244,63,94,0.14)', segAlt: 'rgba(148,163,184,0.06)'
    } : {
      bg: '#f7f5ee', grid: '#dedad0', axis: '#8b928b', text: '#2b312d', muted: '#555f58',
      c1: '#1d6f8a', c2: '#b86812', c3: '#6b4fa1', c4: '#1f7a55', c5: '#b83b4e', c6: '#9a7014',
      dtFill: 'rgba(184,59,78,0.09)', segAlt: 'rgba(45,52,46,0.032)'
    };
  }

  function makePath(arr, x0, y0, w, h, yMin, yMax, step) {
    var N = arr.length;
    var span = Math.max(yMax - yMin, 1e-6);
    var st = step || Math.max(1, Math.floor(N / 220));
    var pts = [];
    for (var i = 0; i < N; i += st) {
      var x = x0 + (i / (N - 1)) * w;
      var y = y0 + h - ((arr[i] - yMin) / span) * h;
      pts.push((pts.length ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1));
    }
    if ((N - 1) % st !== 0) {
      var xe = x0 + w;
      var ye = y0 + h - ((arr[N - 1] - yMin) / span) * h;
      pts.push('L' + xe.toFixed(1) + ',' + ye.toFixed(1));
    }
    return pts.join(' ');
  }

  function niceSymLim(arrs, minAbs) {
    var mx = minAbs || 1;
    for (var a = 0; a < arrs.length; a++) {
      var ar = arrs[a];
      if (!ar) continue;
      for (var i = 0; i < ar.length; i++) {
        var v = Math.abs(ar[i]);
        if (v > mx) mx = v;
      }
    }
    return mx * 1.15;
  }

  // SVG Chart 1 (Ch.3): Resonant Tank Voltages & Currents with Modal Segments M1..Mk
  function buildResonantSvg(cycle, audit, isDark) {
    var C = svgColors(isDark);
    var W = 880, H = 310;
    var x0 = 62, x1 = W - 62, pw = x1 - x0;
    var topY = 30, topH = 112, botY = 168, botH = 112;
    var TsUs = cycle.Ts * 1e6;

    var vPriLim = niceSymLim([cycle.vab], 10);
    var vSecLim = niceSymLim([cycle.vcd, cycle.vcr], 20);
    var iSecLim = niceSymLim([cycle.ir], 1);
    var iPriLim = niceSymLim([cycle.ip, cycle.imp], 2);

    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';

    // Modal segment bands & labels
    var segs = (audit && audit.segments) ? audit.segments : [];
    for (var k = 0; k < segs.length; k++) {
      var sg = segs[k];
      var sx0 = x0 + sg.startTau * pw;
      var sw = Math.max((sg.endTau - sg.startTau) * pw, 1);
      var fill = sg.isDeadTime ? C.dtFill : (k % 2 === 1 ? C.segAlt : 'none');
      if (fill !== 'none') {
        s += '<rect x="' + sx0.toFixed(1) + '" y="' + topY + '" width="' + sw.toFixed(1) + '" height="' + topH + '" fill="' + fill + '"/>';
        s += '<rect x="' + sx0.toFixed(1) + '" y="' + botY + '" width="' + sw.toFixed(1) + '" height="' + botH + '" fill="' + fill + '"/>';
      }
      s += '<line x1="' + sx0.toFixed(1) + '" y1="' + topY + '" x2="' + sx0.toFixed(1) + '" y2="' + (botY + botH) + '" stroke="' + C.grid + '" stroke-dasharray="2,2" stroke-width="0.8"/>';
      if (sw >= 22) {
        s += '<text x="' + (sx0 + sw / 2).toFixed(1) + '" y="' + (topY - 6) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="' + (sg.isDeadTime ? C.c5 : C.muted) + '">' + esc(sg.id) + '</text>';
      }
    }

    // Panel frames & zero lines
    function drawBox(y, h, lMax, lUnit, rMax, rUnit, title) {
      s += '<rect x="' + x0 + '" y="' + y + '" width="' + pw + '" height="' + h + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';
      var ym = y + h / 2;
      s += '<line x1="' + x0 + '" y1="' + ym + '" x2="' + x1 + '" y2="' + ym + '" stroke="' + C.axis + '" stroke-dasharray="4,3" stroke-width="0.8"/>';
      s += '<text x="' + (x0 - 6) + '" y="' + (y + 9) + '" text-anchor="end" font-size="9.5" fill="' + C.c1 + '">+' + lMax.toFixed(0) + lUnit + '</text>';
      s += '<text x="' + (x0 - 6) + '" y="' + (ym + 3) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">0</text>';
      s += '<text x="' + (x0 - 6) + '" y="' + (y + h - 2) + '" text-anchor="end" font-size="9.5" fill="' + C.c1 + '">-' + lMax.toFixed(0) + lUnit + '</text>';
      s += '<text x="' + (x1 + 6) + '" y="' + (y + 9) + '" text-anchor="start" font-size="9.5" fill="' + C.c2 + '">+' + rMax.toFixed(0) + rUnit + '</text>';
      s += '<text x="' + (x1 + 6) + '" y="' + (ym + 3) + '" text-anchor="start" font-size="9" fill="' + C.muted + '">0</text>';
      s += '<text x="' + (x1 + 6) + '" y="' + (y + h - 2) + '" text-anchor="start" font-size="9.5" fill="' + C.c2 + '">-' + rMax.toFixed(0) + rUnit + '</text>';
      s += '<text x="' + (x0 + 6) + '" y="' + (y + 12) + '" font-size="10" font-weight="700" fill="' + C.text + '">' + title + '</text>';
    }
    drawBox(topY, topH, vPriLim, 'V', vSecLim, 'V', '电压波形 (左: vab / 右: vcd, vCr)');
    drawBox(botY, botH, iPriLim, 'A', iSecLim, 'A', '电流波形 (左: ip, imp / 右: ir)');

    // Curves
    s += '<path d="' + makePath(cycle.vab, x0, topY, pw, topH, -vPriLim, vPriLim) + '" fill="none" stroke="' + C.c1 + '" stroke-width="1.8"/>';
    s += '<path d="' + makePath(cycle.vcd, x0, topY, pw, topH, -vSecLim, vSecLim) + '" fill="none" stroke="' + C.c2 + '" stroke-width="1.6"/>';
    s += '<path d="' + makePath(cycle.vcr, x0, topY, pw, topH, -vSecLim, vSecLim) + '" fill="none" stroke="' + C.c3 + '" stroke-width="1.5" stroke-dasharray="5,3"/>';

    s += '<path d="' + makePath(cycle.ip, x0, botY, pw, botH, -iPriLim, iPriLim) + '" fill="none" stroke="' + C.c1 + '" stroke-width="1.8"/>';
    s += '<path d="' + makePath(cycle.imp, x0, botY, pw, botH, -iPriLim, iPriLim) + '" fill="none" stroke="' + C.c6 + '" stroke-width="1.3" stroke-dasharray="4,2"/>';
    s += '<path d="' + makePath(cycle.ir, x0, botY, pw, botH, -iSecLim, iSecLim) + '" fill="none" stroke="' + C.c4 + '" stroke-width="1.9"/>';

    // X-axis ticks
    for (var ti = 0; ti <= 4; ti++) {
      var tx = x0 + (ti / 4) * pw;
      s += '<text x="' + tx.toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="9.5" fill="' + C.muted + '">' + (ti * 0.25 * TsUs).toFixed(2) + ' µs (' + (ti * 0.25).toFixed(2) + 'Ts)</text>';
    }

    // Legend
    var ly = 13;
    s += '<g font-size="10" font-weight="600">';
    s += '<line x1="62" y1="' + (ly - 3) + '" x2="78" y2="' + (ly - 3) + '" stroke="' + C.c1 + '" stroke-width="2"/><text x="82" y="' + ly + '" fill="' + C.text + '">vab / ip (左轴)</text>';
    s += '<line x1="185" y1="' + (ly - 3) + '" x2="201" y2="' + (ly - 3) + '" stroke="' + C.c2 + '" stroke-width="2"/><text x="205" y="' + ly + '" fill="' + C.text + '">vcd (右轴)</text>';
    s += '<line x1="280" y1="' + (ly - 3) + '" x2="296" y2="' + (ly - 3) + '" stroke="' + C.c3 + '" stroke-width="2" stroke-dasharray="4,2"/><text x="300" y="' + ly + '" fill="' + C.text + '">vCr (右轴)</text>';
    s += '<line x1="378" y1="' + (ly - 3) + '" x2="394" y2="' + (ly - 3) + '" stroke="' + C.c4 + '" stroke-width="2"/><text x="398" y="' + ly + '" fill="' + C.text + '">ir (右轴)</text>';
    s += '<line x1="472" y1="' + (ly - 3) + '" x2="488" y2="' + (ly - 3) + '" stroke="' + C.c6 + '" stroke-width="2" stroke-dasharray="4,2"/><text x="492" y="' + ly + '" fill="' + C.text + '">imp 励磁 (左轴)</text>';
    s += '<rect x="598" y="' + (ly - 9) + '" width="12" height="9" fill="' + C.dtFill + '" stroke="' + C.c5 + '" stroke-width="0.6"/><text x="614" y="' + ly + '" fill="' + C.muted + '">死区换流区间</text>';
    s += '</g></svg>';
    return s;
  }

  // SVG Chart 2 (Ch.4): Single MOSFET Turn-On Dead-Time Zoom (Vds, Id, Gate)
  function buildMosDeadtimeSvg(cycle, swName, isDark) {
    var C = svgColors(isDark);
    var dev = cycle.dev && cycle.dev[swName];
    var zvs = cycle.zvsInfo && cycle.zvsInfo[swName];
    if (!dev || !zvs) return '';
    var N = cycle.N;
    var gArr = dev.gate, vArr = dev.vds, iArr = dev.iDrain, stArr = dev.state;
    var onIdx = -1;
    for (var j = 0; j < N; j++) {
      var prev = j === 0 ? N - 1 : j - 1;
      if (gArr[prev] === 0 && gArr[j] === 1) { onIdx = j; break; }
    }
    var isStatic = (zvs.status === 'LINE_ON' || zvs.status === 'OFF_IDLE' || onIdx < 0);
    var halfWin = isStatic ? Math.floor(N / 2) : Math.max(Math.round(N * 0.14), 24);
    var winLen = isStatic ? N : Math.min(N, halfWin * 2);
    var startIdx = isStatic ? 0 : ((onIdx - halfWin + N) % N);

    var vWin = new Float64Array(winLen);
    var iWin = new Float64Array(winLen);
    var gWin = new Float64Array(winLen);
    var bdWin = new Uint8Array(winLen);
    var vMax = Math.max(zvs.vSw || 10, 10) * 1.15;
    var iMax = 2;
    for (var k = 0; k < winLen; k++) {
      var idx = (startIdx + k) % N;
      vWin[k] = vArr[idx];
      iWin[k] = iArr[idx];
      gWin[k] = gArr[idx];
      bdWin[k] = stArr[idx] === 3 ? 1 : 0; // BODY_DIODE
      if (Math.abs(iWin[k]) > iMax) iMax = Math.abs(iWin[k]);
      if (vWin[k] > vMax) vMax = vWin[k] * 1.1;
    }
    iMax *= 1.18;

    var W = 880, H = 205;
    var x0 = 60, x1 = W - 60, pw = x1 - x0, y0 = 26, ph = 148;
    var winUs = (winLen / N) * cycle.Ts * 1e6;
    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';
    s += '<rect x="' + x0 + '" y="' + y0 + '" width="' + pw + '" height="' + ph + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';

    // Body-diode conduction highlight
    for (k = 0; k < winLen; k++) {
      if (bdWin[k]) {
        var bx = x0 + (k / Math.max(winLen - 1, 1)) * pw;
        var bw = pw / Math.max(winLen - 1, 1) + 0.6;
        s += '<rect x="' + bx.toFixed(1) + '" y="' + y0 + '" width="' + bw.toFixed(1) + '" height="' + ph + '" fill="' + C.dtFill + '"/>';
      }
    }

    // Zero line for Id
    var ym = y0 + ph / 2;
    s += '<line x1="' + x0 + '" y1="' + ym + '" x2="' + x1 + '" y2="' + ym + '" stroke="' + C.axis + '" stroke-dasharray="4,3" stroke-width="0.8"/>';

    // Gate waveform (scaled to bottom 28% band)
    var gPts = [];
    for (k = 0; k < winLen; k++) {
      var gx = x0 + (k / Math.max(winLen - 1, 1)) * pw;
      var gy = y0 + ph - (gWin[k] ? 0.25 * ph : 2);
      gPts.push((k ? 'L' : 'M') + gx.toFixed(1) + ',' + gy.toFixed(1));
    }
    s += '<path d="' + gPts.join(' ') + '" fill="none" stroke="' + C.c6 + '" stroke-width="1.5"/>';
    // Vds (0..vMax on left axis)
    s += '<path d="' + makePath(vWin, x0, y0, pw, ph, 0, vMax, 1) + '" fill="none" stroke="' + C.c1 + '" stroke-width="2.0"/>';
    // Id (-iMax..+iMax on right axis)
    s += '<path d="' + makePath(iWin, x0, y0, pw, ph, -iMax, iMax, 1) + '" fill="none" stroke="' + C.c4 + '" stroke-width="1.9"/>';

    // Mark turn-on edge & residual Vds(ton)
    if (!isStatic) {
      var txOn = x0 + (halfWin / Math.max(winLen - 1, 1)) * pw;
      var tyVds = y0 + ph - (Math.max(zvs.vdsAtOn || 0, 0) / vMax) * ph;
      s += '<line x1="' + txOn.toFixed(1) + '" y1="' + y0 + '" x2="' + txOn.toFixed(1) + '" y2="' + (y0 + ph) + '" stroke="' + C.c5 + '" stroke-dasharray="3,2" stroke-width="1.2"/>';
      s += '<circle cx="' + txOn.toFixed(1) + '" cy="' + tyVds.toFixed(1) + '" r="4" fill="' + C.c5 + '"/>';
      s += '<text x="' + (txOn + 6).toFixed(1) + '" y="' + Math.max(y0 + 13, tyVds - 5).toFixed(1) + '" font-size="10" font-weight="700" fill="' + C.c5 + '">开通边沿 ton · Vds(ton)=' + (zvs.vdsAtOn || 0).toFixed(1) + 'V (' + statusLabel(zvs.status) + ')</text>';
    }

    // Axes labels
    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + 9) + '" text-anchor="end" font-size="9.5" fill="' + C.c1 + '">' + vMax.toFixed(0) + 'V</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + ph) + '" text-anchor="end" font-size="9.5" fill="' + C.c1 + '">0V</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (y0 + 9) + '" text-anchor="start" font-size="9.5" fill="' + C.c4 + '">+' + iMax.toFixed(0) + 'A</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (ym + 3) + '" text-anchor="start" font-size="9" fill="' + C.muted + '">0A</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (y0 + ph) + '" text-anchor="start" font-size="9.5" fill="' + C.c4 + '">-' + iMax.toFixed(0) + 'A</text>';

    s += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="9.5" fill="' + C.muted + '">' + (isStatic ? ('全开关周期 (0 ~ ' + winUs.toFixed(2) + ' µs)') : ('开通边沿局部放大窗 (总宽 ' + winUs.toFixed(2) + ' µs · 中心为 Gate 上升沿)')) + '</text>';

    s += '<g font-size="10" font-weight="600">';
    s += '<text x="' + x0 + '" y="16" fill="' + C.text + '">' + esc(swName) + ' 死区换流与 ZVS 细节:</text>';
    s += '<line x1="215" y1="12" x2="231" y2="12" stroke="' + C.c1 + '" stroke-width="2"/><text x="235" y="16" fill="' + C.text + '">Vds (左轴)</text>';
    s += '<line x1="312" y1="12" x2="328" y2="12" stroke="' + C.c4 + '" stroke-width="2"/><text x="332" y="16" fill="' + C.text + '">Id (右轴)</text>';
    s += '<line x1="402" y1="12" x2="418" y2="12" stroke="' + C.c6 + '" stroke-width="2"/><text x="422" y="16" fill="' + C.text + '">Gate 驱动</text>';
    s += '<rect x="495" y="7" width="12" height="9" fill="' + C.dtFill + '" stroke="' + C.c5 + '" stroke-width="0.6"/><text x="511" y="16" fill="' + C.muted + '">体二极管续流</text>';
    s += '</g></svg>';
    return s;
  }

  // SVG Chart 3 (Ch.5): Per-Leg Instantaneous Flux Density B(t) vs Bsat(Tcore) Red Lines
  function buildFluxSvg(cycle, audit, instLoss, isDark) {
    var C = svgColors(isDark);
    var fw = audit && audit.fluxWaves;
    if (!fw) return '';
    var md = instLoss.magDetails || {};
    var bsatTrMt = (md.trCore ? (md.trCore.bsatEff || md.trCore.bsat || 0.41) : 0.41) * 1000;
    var bsatLrMt = (md.lrCore ? (md.lrCore.bsatEff || md.lrCore.bsat || 1.25) : 1.25) * 1000;

    var series = [
      { label: instLoss.isIpos ? 'T1 中柱' : 'Tr 中柱', arr: fw.tr1Mt, color: C.c1, dash: '' },
      { label: 'Lr 中柱', arr: fw.lrMt, color: C.c4, dash: '' }
    ];
    if (fw.tr2Mt) series.push({ label: 'T2 中柱', arr: fw.tr2Mt, color: C.c3, dash: '5,3' });
    if (fw.shAMt) series.push({ label: '共用边柱 A (T1/T2)', arr: fw.shAMt, color: C.c6, dash: '' });
    if (fw.shBMt) series.push({ label: instLoss.isIpos ? '共用边柱 B (T1/Lr)' : '共用边柱 (Tr/Lr)', arr: fw.shBMt, color: C.c2, dash: '' });

    var allArrs = series.map(function (sObj) { return sObj.arr; });
    var yLim = Math.max(niceSymLim(allArrs, 50), bsatTrMt * 1.12);

    var W = 880, H = 220;
    var x0 = 64, x1 = W - 26, pw = x1 - x0, y0 = 32, ph = 152;
    var ym = y0 + ph / 2;
    var TsUs = cycle.Ts * 1e6;

    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';
    s += '<rect x="' + x0 + '" y="' + y0 + '" width="' + pw + '" height="' + ph + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';
    s += '<line x1="' + x0 + '" y1="' + ym + '" x2="' + x1 + '" y2="' + ym + '" stroke="' + C.axis + '" stroke-dasharray="4,3" stroke-width="0.8"/>';

    // ±Bsat(Tcore) Tr ferrite limit lines
    var ySatP = y0 + ph - ((bsatTrMt + yLim) / (2 * yLim)) * ph;
    var ySatN = y0 + ph - ((-bsatTrMt + yLim) / (2 * yLim)) * ph;
    s += '<line x1="' + x0 + '" y1="' + ySatP.toFixed(1) + '" x2="' + x1 + '" y2="' + ySatP.toFixed(1) + '" stroke="' + C.c5 + '" stroke-dasharray="6,3" stroke-width="1.3"/>';
    s += '<line x1="' + x0 + '" y1="' + ySatN.toFixed(1) + '" x2="' + x1 + '" y2="' + ySatN.toFixed(1) + '" stroke="' + C.c5 + '" stroke-dasharray="6,3" stroke-width="1.3"/>';
    s += '<text x="' + (x1 - 4) + '" y="' + (ySatP - 4).toFixed(1) + '" text-anchor="end" font-size="9.5" font-weight="700" fill="' + C.c5 + '">+Bsat,Tr(T) = ' + bsatTrMt.toFixed(0) + ' mT</text>';
    if (bsatLrMt < yLim * 0.96 && Math.abs(bsatLrMt - bsatTrMt) > 30) {
      var ySatLr = y0 + ph - ((bsatLrMt + yLim) / (2 * yLim)) * ph;
      s += '<line x1="' + x0 + '" y1="' + ySatLr.toFixed(1) + '" x2="' + x1 + '" y2="' + ySatLr.toFixed(1) + '" stroke="' + C.c4 + '" stroke-dasharray="3,3" stroke-width="1.1"/>';
      s += '<text x="' + (x1 - 4) + '" y="' + (ySatLr - 3).toFixed(1) + '" text-anchor="end" font-size="9" fill="' + C.c4 + '">+Bsat,Lr(T)=' + bsatLrMt.toFixed(0) + 'mT</text>';
    }

    // Plot curves & legend
    var lx = x0;
    for (var si = 0; si < series.length; si++) {
      var se = series[si];
      var pk = 0;
      for (var i = 0; i < se.arr.length; i++) if (Math.abs(se.arr[i]) > pk) pk = Math.abs(se.arr[i]);
      s += '<path d="' + makePath(se.arr, x0, y0, pw, ph, -yLim, yLim) + '" fill="none" stroke="' + se.color + '" stroke-width="' + (se.label.indexOf('共用') >= 0 ? '2.2' : '1.7') + '"' + (se.dash ? ' stroke-dasharray="' + se.dash + '"' : '') + '/>';
      s += '<line x1="' + lx + '" y1="15" x2="' + (lx + 14) + '" y2="15" stroke="' + se.color + '" stroke-width="2.2"' + (se.dash ? ' stroke-dasharray="' + se.dash + '"' : '') + '/>';
      var lbl = se.label + ' (' + pk.toFixed(0) + 'mT)';
      s += '<text x="' + (lx + 18) + '" y="19" font-size="9.8" font-weight="600" fill="' + C.text + '">' + esc(lbl) + '</text>';
      lx += Math.max(lbl.length * 7.2 + 28, 128);
    }

    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + 9) + '" text-anchor="end" font-size="9.5" fill="' + C.muted + '">+' + yLim.toFixed(0) + 'mT</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (ym + 3) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">0</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + ph) + '" text-anchor="end" font-size="9.5" fill="' + C.muted + '">-' + yLim.toFixed(0) + 'mT</text>';
    for (var ti = 0; ti <= 4; ti++) {
      var tx = x0 + (ti / 4) * pw;
      s += '<text x="' + tx.toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="9.5" fill="' + C.muted + '">' + (ti * 0.25 * TsUs).toFixed(2) + ' µs</text>';
    }
    s += '</svg>';
    return s;
  }

  // SVG Chart 4 (Ch.6): Harmonic Spectrum (Ih,rms + per-harmonic AC Copper Loss + FR(h))
  function buildHarmonicSvg(cu, label, isDark) {
    if (!cu || !cu.allHarmonics || !cu.allHarmonics.length) return '';
    var C = svgColors(isDark);
    var items = cu.allHarmonics.filter(function (h) { return h.h % 2 === 1 || h.ihRms > cu.iRms * 0.03; });
    if (items.length > 10) items = items.slice(0, 10);
    if (!items.length) items = cu.allHarmonics.slice(0, 8);

    var maxI = 0.1, maxP = 0.05;
    for (var i = 0; i < items.length; i++) {
      if (items[i].ihRms > maxI) maxI = items[i].ihRms;
      if (items[i].loss > maxP) maxP = items[i].loss;
    }
    maxI *= 1.22; maxP *= 1.22;

    var W = 880, H = 195;
    var x0 = 58, x1 = W - 58, pw = x1 - x0, y0 = 28, ph = 132;
    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';
    s += '<rect x="' + x0 + '" y="' + y0 + '" width="' + pw + '" height="' + ph + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';

    var slotW = pw / items.length;
    var bw = Math.min(slotW * 0.30, 26);
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      var cx = x0 + (i + 0.5) * slotW;
      var hI = (it.ihRms / maxI) * ph;
      var hP = (it.loss / maxP) * ph;
      s += '<rect x="' + (cx - bw - 1.5).toFixed(1) + '" y="' + (y0 + ph - hI).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hI.toFixed(1) + '" rx="2" fill="' + C.c1 + '"/>';
      s += '<rect x="' + (cx + 1.5).toFixed(1) + '" y="' + (y0 + ph - hP).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hP.toFixed(1) + '" rx="2" fill="' + C.c2 + '"/>';
      s += '<text x="' + (cx - bw / 2 - 1.5).toFixed(1) + '" y="' + (y0 + ph - hI - 3).toFixed(1) + '" text-anchor="middle" font-size="8.5" fill="' + C.c1 + '">' + it.ihRms.toFixed(1) + 'A</text>';
      s += '<text x="' + (cx + bw / 2 + 1.5).toFixed(1) + '" y="' + (y0 + ph - hP - 3).toFixed(1) + '" text-anchor="middle" font-size="8.5" fill="' + C.c2 + '">' + it.loss.toFixed(2) + 'W</text>';
      s += '<text x="' + cx.toFixed(1) + '" y="' + (y0 + ph + 13) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="' + C.text + '">h' + it.h + '</text>';
      s += '<text x="' + cx.toFixed(1) + '" y="' + (y0 + ph + 24) + '" text-anchor="middle" font-size="8.5" fill="' + C.muted + '">FR=' + it.fr.toFixed(2) + '</text>';
    }

    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + 9) + '" text-anchor="end" font-size="9.5" fill="' + C.c1 + '">' + maxI.toFixed(1) + 'A</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + ph) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">0</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (y0 + 9) + '" text-anchor="start" font-size="9.5" fill="' + C.c2 + '">' + maxP.toFixed(1) + 'W</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (y0 + ph) + '" text-anchor="start" font-size="9" fill="' + C.muted + '">0</text>';

    s += '<g font-size="10" font-weight="600">';
    s += '<text x="' + x0 + '" y="16" fill="' + C.text + '">' + esc(label) + ' 傅里叶谐波电流与交流铜损分解:</text>';
    s += '<rect x="330" y="7" width="11" height="9" fill="' + C.c1 + '"/><text x="345" y="16" fill="' + C.text + '">谐波电流 Ih,rms (左轴)</text>';
    s += '<rect x="488" y="7" width="11" height="9" fill="' + C.c2 + '"/><text x="503" y="16" fill="' + C.text + '">该次谐波铜损 Pcu,h (右轴)</text>';
    s += '</g></svg>';
    return s;
  }

  // SVG Chart 5 (Ch.8): Full Line-Cycle 0..360 deg Power, Loss & Current Cursor
  function buildLineCycleSvg(lineResult, curTheta, isDark) {
    if (!lineResult || !lineResult.profile) return '';
    var C = svgColors(isDark);
    var prof = lineResult.profile;
    var nPts = prof.angles.length;
    var pAbsArr = new Float64Array(nPts);
    var maxP = 100, maxL = 10, maxVac = 10;
    for (var i = 0; i < nPts; i++) {
      pAbsArr[i] = Math.abs(prof.pActual[i]);
      if (pAbsArr[i] > maxP) maxP = pAbsArr[i];
      if (prof.pLoss[i] > maxL) maxL = prof.pLoss[i];
      if (Math.abs(prof.vac[i]) > maxVac) maxVac = Math.abs(prof.vac[i]);
    }
    maxP *= 1.15; maxL *= 1.18;

    var W = 880, H = 195;
    var x0 = 62, x1 = W - 62, pw = x1 - x0, y0 = 28, ph = 135;
    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';
    s += '<rect x="' + x0 + '" y="' + y0 + '" width="' + pw + '" height="' + ph + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';

    function polyAtAngles(vals, yMin, yMax) {
      var span = Math.max(yMax - yMin, 1e-6);
      var pts = [];
      for (var k = 0; k < nPts; k++) {
        var x = x0 + (prof.angles[k] / 360) * pw;
        var y = y0 + ph - ((vals[k] - yMin) / span) * ph;
        pts.push((k ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1));
      }
      return pts.join(' ');
    }

    s += '<path d="' + polyAtAngles(prof.vac, -maxVac * 1.15, maxVac * 1.15) + '" fill="none" stroke="' + C.muted + '" stroke-dasharray="4,3" stroke-width="1.2"/>';
    s += '<path d="' + polyAtAngles(pAbsArr, 0, maxP) + '" fill="none" stroke="' + C.c1 + '" stroke-width="1.9"/>';
    s += '<path d="' + polyAtAngles(prof.pLoss, 0, maxL) + '" fill="none" stroke="' + C.c2 + '" stroke-width="2.0"/>';

    // Average loss reference dashed line
    var avgL = lineResult.summary.avgLoss;
    var yAvgL = y0 + ph - (avgL / maxL) * ph;
    s += '<line x1="' + x0 + '" y1="' + yAvgL.toFixed(1) + '" x2="' + x1 + '" y2="' + yAvgL.toFixed(1) + '" stroke="' + C.c2 + '" stroke-dasharray="5,3" stroke-width="1.1"/>';
    s += '<text x="' + (x1 - 4) + '" y="' + (yAvgL - 4).toFixed(1) + '" text-anchor="end" font-size="9.5" font-weight="700" fill="' + C.c2 + '">全周期均损 P̄loss = ' + avgL.toFixed(1) + ' W</text>';

    // Current angle vertical cursor
    var thNorm = ((curTheta % 360) + 360) % 360;
    var cx = x0 + (thNorm / 360) * pw;
    s += '<line x1="' + cx.toFixed(1) + '" y1="' + y0 + '" x2="' + cx.toFixed(1) + '" y2="' + (y0 + ph) + '" stroke="' + C.c5 + '" stroke-width="1.5"/>';
    s += '<text x="' + Math.min(cx + 5, x1 - 95).toFixed(1) + '" y="' + (y0 + 13) + '" font-size="9.5" font-weight="700" fill="' + C.c5 + '">当前剖面 θg=' + thNorm.toFixed(1) + '°</text>';

    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + 9) + '" text-anchor="end" font-size="9.5" fill="' + C.c1 + '">' + (maxP / 1000).toFixed(1) + 'kW</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + ph) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">0</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (y0 + 9) + '" text-anchor="start" font-size="9.5" fill="' + C.c2 + '">' + maxL.toFixed(0) + 'W</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (y0 + ph) + '" text-anchor="start" font-size="9" fill="' + C.muted + '">0</text>';
    for (var deg = 0; deg <= 360; deg += 90) {
      var tx = x0 + (deg / 360) * pw;
      s += '<text x="' + tx.toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="9.5" fill="' + C.muted + '">' + deg + '°</text>';
    }

    s += '<g font-size="10" font-weight="600">';
    s += '<line x1="62" y1="12" x2="78" y2="12" stroke="' + C.c1 + '" stroke-width="2"/><text x="82" y="16" fill="' + C.text + '">瞬时传输功率 |p(θg)| (左轴)</text>';
    s += '<line x1="255" y1="12" x2="271" y2="12" stroke="' + C.c2 + '" stroke-width="2"/><text x="275" y="16" fill="' + C.text + '">总损耗 Ploss(θg) (右轴)</text>';
    s += '<line x1="435" y1="12" x2="451" y2="12" stroke="' + C.muted + '" stroke-width="1.4" stroke-dasharray="4,2"/><text x="455" y="16" fill="' + C.muted + '">电网电压 vac(θg) 参考轮廓</text>';
    s += '</g></svg>';
    return s;
  }

  // ==================== Full 8-Chapter HTML Builder ====================

  function buildSheetHtml(data) {
    if (!data || !data.params || !data.cycle || !data.instLoss) {
      return '<div class="cs-empty">暂无计算数据，请先在主界面完成一次仿真计算。</div>';
    }
    var Physics = DABCyclo.Physics;
    var p = data.params;
    var cyc = data.cycle;
    var instLoss = data.instLoss;
    var lineRes = data.lineResult;
    var avgLoss = lineRes ? lineRes.avgLoss : instLoss;
    var isDark = state.paperTheme === 'dark';
    var audit = Physics.buildCalcSheetAudit(cyc, instLoss, lineRes, p);
    var tc = cyc.tank || Physics.getTankConstants(p, cyc.fsUsed);
    var mag = p.mag || {};
    var isIpos = !!cyc.isIpos || p.trConfig === 'ipos';
    var n = Math.max(p.n || 1, 0.05);
    var invN = 1 / n;
    var mod = cyc.mod;
    var curTheta = typeof mod.thetaDeg === 'number' ? mod.thetaDeg : (p.thetaDeg || 90);
    var instMd = instLoss.magDetails || {};
    var lineMd = avgLoss.magDetails || instMd;

    // Ensure selectedWinding is valid in single-Tr mode
    if (!isIpos && (state.selectedWinding === 'tr2PriCu' || state.selectedWinding === 'tr2SecCu')) {
      state.selectedWinding = 'trPriCu';
    }

    // Top Audit Status Strip
    var aSum = audit.summary;
    var stripCls = aSum.fail > 0 ? 'cs-audit-fail' : (aSum.warn > 0 ? 'cs-audit-warn' : 'cs-audit-pass');
    var stripHead = aSum.fail > 0
      ? ('⚠ 发现 ' + aSum.fail + ' 项守恒/越界异常，' + aSum.warn + ' 项预警（' + aSum.pass + '/' + aSum.total + ' 通过）')
      : (aSum.warn > 0
        ? ('✓ 守恒全部闭合 · ' + aSum.warn + ' 项设计预警（' + aSum.pass + '/' + aSum.total + ' 通过）')
        : ('✓ 全部 ' + aSum.total + '/' + aSum.total + ' 项物理守恒与量纲审计通过'));
    var auditPills = audit.checks.map(function (ck) {
      var pCls = ck.status === 'PASS' ? 'cs-pill-pass' : (ck.status === 'WARN' ? 'cs-pill-warn' : 'cs-pill-fail');
      var sym = ck.status === 'PASS' ? '✓' : (ck.status === 'WARN' ? '!' : '✕');
      return '<a href="#cs-ch' + ck.chapter + '" class="cs-audit-pill ' + pCls + '" title="' + esc(ck.detail) + '">' + sym + ' ' + esc(ck.title.replace(/^\d+\.\s*/, '')) + '</a>';
    }).join('');

    var dabBase = getActiveBaseline('dab');
    var auditBanner = '<div class="cs-audit-bar ' + stripCls + '">' +
      '<div class="cs-audit-head"><strong>' + stripHead + '</strong>' +
      (dabBase ? ('<span class="cs-base-chip">📌 正在对比基准 A (' + esc(dabBase.label) + ')</span>') : '') +
      '</div><div class="cs-audit-pills">' + auditPills + '</div></div>';

    // ==================== Chapter 1: Given Inputs ====================
    var priEff = Physics.getEffectiveDevice(p.priDev, p.priNpar);
    var secEff = Physics.getEffectiveDevice(p.secDev, p.secNpar);
    var rhoTr = (mag.veTr || 4.2e-5) / Math.max((mag.aeTr || 3.5e-4) * (mag.leTr || 0.12), 1e-12);
    var rhoLr = (mag.veLr || 2.4e-5) / Math.max((mag.aeLr || 2.2e-4) * (mag.leLr || 0.109), 1e-12);
    var rhoTr2 = isIpos ? ((mag.veTr2 || 4.2e-5) / Math.max((mag.aeTr2 || 3.5e-4) * (mag.leTr2 || 0.12), 1e-12)) : 1.0;

    var ch1 = '<section class="cs-chapter" id="cs-ch1">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">1</span> 设计输入与全局已知量 <code>Given</code></h2>' +
      '<div class="cs-given-grid">' +
      '<div class="cs-given-card"><h4>① 主电路拓扑与电气规格</h4><table class="cs-kv-tbl">' +
      '<tr><td>功率流向</td><td><strong>' + (p.dir >= 0 ? 'DC → AC (逆变 · 原边励磁)' : 'AC → DC (整流 · 副边励磁)') + '</strong></td></tr>' +
      '<tr><td>直流母线 Vdc</td><td><strong>' + fmt(p.vdc, 1) + ' V</strong></td></tr>' +
      '<tr><td>交流网压 Vac,rms</td><td><strong>' + fmt(p.vacRms, 1) + ' V</strong> (峰值 ' + fmt(Math.SQRT2 * p.vacRms, 1) + ' V · ' + (p.fg || 50) + ' Hz)</td></tr>' +
      '<tr><td>额定功率 Pout</td><td><strong>' + fmt(p.pOut, 0) + ' W</strong> (cosφ=' + fmt(Math.cos((p.phiDeg || 0) * Math.PI / 180), 3) + ')</td></tr>' +
      '<tr><td>变压器架构 / 匝比</td><td><strong>' + (isIpos ? 'IPOS 原并副串 (T1+T2)' : '单变压器') + ' · 1:' + fmt(invN, 2) + '</strong> (n=' + fmt(n, 4) + ')</td></tr>' +
      '<tr><td>谐振槽 Lr / Cr</td><td><strong>Lr = ' + fmt(p.lr * 1e6, 2) + ' µH</strong>, <strong>Cr = ' + fmt(p.cr * 1e9, 2) + ' nF</strong></td></tr>' +
      '<tr><td>原边折算励磁 Lm,p</td><td><strong>' + fmt(cyc.lmPri * 1e6, 2) + ' µH</strong> (副边 Lm,s = ' + fmt(cyc.lmSec * 1e3, 3) + ' mH)</td></tr>' +
      '<tr><td>开关频率 / 死区</td><td><strong>fs = ' + fmt(cyc.fsUsed / 1e3, 2) + ' kHz</strong> (Ts=' + fmt(cyc.Ts * 1e6, 3) + ' µs), <strong>td = ' + fmt(p.td * 1e9, 0) + ' ns</strong></td></tr>' +
      '</table></div>' +

      '<div class="cs-given-card"><h4>② 原副边 MOSFET 器件参数</h4><table class="cs-kv-tbl">' +
      '<tr><td>原边器件 (S1–S4)</td><td><strong>' + esc(p.priDev.name || '原边MOS') + '</strong> ×' + priEff.nPar + ' 并</td></tr>' +
      '<tr><td>原边 Rds25 / Coss / Qg</td><td>' + fmt(priEff.rds25_1 * 1e3, 2) + ' mΩ (并 ' + fmt(priEff.rds25Eff * 1e3, 2) + ' mΩ) · ' + fmt(priEff.coss_1 * 1e12, 0) + ' pF · ' + fmt(priEff.qg_1 * 1e9, 0) + ' nC</td></tr>' +
      '<tr><td>原边结温 Tj,pri</td><td><strong>' + fmt(p.tjPri || p.tj, 1) + ' °C</strong> (αT=' + fmt(priEff.alphaT * 1e3, 2) + '×10⁻³/°C)</td></tr>' +
      '<tr><td>副边器件 (Q1a–Q4b)</td><td><strong>' + esc(p.secDev.name || '副边MOS') + '</strong> ×' + secEff.nPar + ' 并</td></tr>' +
      '<tr><td>副边 Rds25 / Coss / Qg</td><td>' + fmt(secEff.rds25_1 * 1e3, 1) + ' mΩ (并 ' + fmt(secEff.rds25Eff * 1e3, 1) + ' mΩ) · ' + fmt(secEff.coss_1 * 1e12, 0) + ' pF · ' + fmt(secEff.qg_1 * 1e9, 0) + ' nC</td></tr>' +
      '<tr><td>副边结温 Tj,sec</td><td><strong>' + fmt(p.tjSec || p.tj, 1) + ' °C</strong> (αT=' + fmt(secEff.alphaT * 1e3, 2) + '×10⁻³/°C)</td></tr>' +
      '<tr><td>驱动模式 / 死区模型</td><td>' + (p.commMode === 'adaptive' ? '极性自适应' : '固定高频') + ' · ' + (p.useNonlinearDeadtime !== false ? '非线性 Coss(V)' : '线性定电容') + '</td></tr>' +
      '</table></div>' +

      '<div class="cs-given-card"><h4>③ 磁芯与共用柱几何 (带量纲对照)</h4><table class="cs-kv-tbl">' +
      '<tr><td>' + (isIpos ? 'T1' : 'Tr') + ' 磁芯 (' + esc(mag.trCoreGrade || 'DMR95') + ')</td><td>Ae=<strong>' + fmt((mag.aeTr || 3.5e-4) * 1e6, 0) + '</strong>mm², Le=<strong>' + fmt((mag.leTr || 0.12) * 1e3, 1) + '</strong>mm, Ve=<strong>' + fmt((mag.veTr || 4.2e-5) * 1e9, 0) + '</strong>mm³, Np=' + (mag.np || 3) + 'T</td></tr>' +
      (isIpos ? ('<tr><td>T2 磁芯 (' + esc(mag.tr2CoreGrade || 'DMR95') + ')</td><td>Ae=<strong>' + fmt((mag.aeTr2 || 3.5e-4) * 1e6, 0) + '</strong>mm², Le=<strong>' + fmt((mag.leTr2 || 0.12) * 1e3, 1) + '</strong>mm, Ve=<strong>' + fmt((mag.veTr2 || 4.2e-5) * 1e9, 0) + '</strong>mm³, Np=' + (mag.np2 || 3) + 'T</td></tr>') : '') +
      '<tr><td>Lr 磁芯 (' + esc(mag.lrCoreGrade || 'NPV') + ')</td><td>Ae=<strong>' + fmt((mag.aeLr || 2.2e-4) * 1e6, 0) + '</strong>mm², Le=<strong>' + fmt((mag.leLr || 0.109) * 1e3, 1) + '</strong>mm, Ve=<strong>' + fmt((mag.veLr || 2.4e-5) * 1e9, 0) + '</strong>mm³, NLr=' + (mag.nLr || 12) + 'T</td></tr>' +
      '<tr><td>T1/T2 共用边柱 A</td><td>' + (isIpos && mag.trSharedCore ? ('启用 (' + (mag.trSharePol === 'additive' ? '叠磁+' : '消磁−') + ') · Ae=' + fmt((mag.trShareAe || 1.75e-4) * 1e6, 0) + 'mm², Ve=' + fmt((mag.trShareVe || 1.6e-5) * 1e9, 0) + 'mm³') : '未启用') + '</td></tr>' +
      '<tr><td>T1/Lr 共用边柱 B</td><td>' + (mag.lrTrSharedCore ? ('启用 (' + (mag.lrTrSharePol === 'additive' ? '叠磁+' : '消磁−') + ') · Ae=' + fmt((mag.lrTrShareAe || 2e-4) * 1e6, 0) + 'mm², Ve=' + fmt((mag.lrTrShareVe || 1.4e-5) * 1e9, 0) + 'mm³') : '未启用') + '</td></tr>' +
      '<tr><td>量纲防呆 Ve/(Ae·Le)</td><td>Tr=' + fmt(rhoTr, 2) + (isIpos ? ' · T2=' + fmt(rhoTr2, 2) : '') + ' · Lr=' + fmt(rhoLr, 2) + ' ' + ((rhoTr < 0.35 || rhoTr > 2.8 || rhoLr < 0.35 || rhoLr > 2.8) ? '<span class="cs-badge-fail">⚠ 单位异常</span>' : '<span class="cs-badge-pass">✓ 量纲正常</span>') + '</td></tr>' +
      '</table></div></div></section>';

    // ==================== Chapter 2: Tank Constants & Modulation ====================
    var stLegs = Physics.getLegStarts(mod.d1, mod.d2, mod.dPhi);
    var ch2 = '<section class="cs-chapter" id="cs-ch2">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">2</span> 谐振槽特征参数与当前相角调制工作点</h2>' +
      eqRow('f<sub>r</sub>', frac('1', '2π' + sqrtHtml('L<sub>r</sub> · C<sub>r</sub>')),
        frac('1', '2π' + sqrtHtml(fmt(p.lr * 1e6, 2) + ' µH × ' + fmt(p.cr * 1e9, 2) + ' nF')),
        fmt(tc.fr / 1e3, 2) + ' kHz',
        { deltaKey: 'frKhz', val: tc.fr / 1e3, unit: 'kHz', dec: 2, lowerIsBetter: null, note: '归一化开关频率 f<sub>n</sub> = f<sub>s</sub> / f<sub>r</sub> = ' + fmt(cyc.fsUsed / 1e3, 2) + ' / ' + fmt(tc.fr / 1e3, 2) + ' = <strong>' + fmt(tc.fn, 3) + '</strong>' }) +
      eqRow('Z<sub>r</sub>', sqrtHtml(frac('L<sub>r</sub>', 'C<sub>r</sub>')),
        sqrtHtml(frac(fmt(p.lr * 1e6, 2) + ' µH', fmt(p.cr * 1e9, 2) + ' nF')),
        fmt(tc.zr, 2) + ' Ω',
        { deltaKey: 'zrOhm', val: tc.zr, unit: 'Ω', dec: 2, lowerIsBetter: null, note: '等效回路阻尼 R<sub>damp</sub> = ' + fmt(tc.rDamp * 1e3, 1) + ' mΩ，衰减率 α = R<sub>damp</sub>/(2L<sub>r</sub>) = ' + fmt(tc.alpha, 0) + ' s⁻¹，有阻尼角频率 ω<sub>d</sub> = ' + fmt(tc.wd / 1e3, 2) + ' krad/s' }) +
      eqRow('v<sub>ac</sub>(θ<sub>g</sub>)', '√2 · V<sub>ac,rms</sub> · sin(θ<sub>g</sub>)',
        '1.4142 × ' + fmt(p.vacRms, 1) + ' V × sin(' + fmt(curTheta, 1) + '°)',
        fmtSigned(mod.vac, 2) + ' V',
        { note: '目标瞬时功率 p*(θ<sub>g</sub>) = <strong>' + fmtSigned(mod.pTarget, 1) + ' W</strong>，电压增益 M = n·|v<sub>ac</sub>|/V<sub>dc</sub> = ' + fmt(n, 4) + '×' + fmt(mod.vacAbs, 1) + '/' + fmt(p.vdc, 1) + ' = <strong>' + fmt(mod.M, 3) + '</strong>' }) +
      infoRow('调制工作点 (' + esc(p.modMode) + (cyc.metrics.tpsMode ? ' · ' + esc(cyc.metrics.tpsMode.code) : '') + ')',
        '',
        'D<sub>1</sub> = ' + fmt(mod.d1, 3) + ' ,  D<sub>2</sub> = ' + fmt(mod.d2, 3) + ' ,  D<sub>φ</sub> = ' + fmtSigned(mod.dPhi, 4) + ' (' + fmtSigned(mod.dPhi * 180, 1) + '°)',
        'f<sub>s</sub> = ' + fmt(cyc.fsUsed / 1e3, 2) + ' kHz',
        { deltaKey: 'dPhi', val: mod.dPhi, unit: 'pu(Dφ)', dec: 3, lowerIsBetter: null, note: '桥臂基准跳变归一化时刻: τ<sub>A</sub>=' + fmt(stLegs.sA, 3) + ', τ<sub>B</sub>=' + fmt(stLegs.sB_S3, 3) + ', τ<sub>C</sub>=' + fmt(stLegs.sVc, 3) + ', τ<sub>D</sub>=' + fmt(stLegs.sVdHigh, 3) + ' · 死区占比 δ<sub>d</sub> = t<sub>d</sub>·f<sub>s</sub> = ' + fmt(p.td * cyc.fsUsed * 100, 2) + '%' + (mod.burstDuty < 0.999 ? (' · Burst 占空比 = ' + fmt(mod.burstDuty * 100, 1) + '%') : '') }) +
      '</section>';

    // ==================== Chapter 3: Piecewise RLC Waveform Derivation ====================
    var rm = audit.rlcMatrix;
    var segRows = audit.segments.map(function (sg) {
      return '<tr class="' + (sg.isDeadTime ? 'cs-row-dt' : '') + '">' +
        '<td><strong>' + esc(sg.id) + '</strong>' + (sg.isDeadTime ? ' <span class="cs-badge-warn">死区</span>' : '') + '</td>' +
        '<td>' + fmt(sg.t0Us, 2) + ' → ' + fmt(sg.t1Us, 2) + ' (' + fmt(sg.dtUs, 2) + ')</td>' +
        '<td>' + fmtSigned(sg.vab, 1) + ' / ' + fmtSigned(sg.vcd, 1) + '</td>' +
        '<td><strong>' + fmtSigned(sg.u, 1) + ' V</strong></td>' +
        '<td>' + fmtSigned(sg.ir0, 2) + ' → ' + fmtSigned(sg.ir1, 2) + '</td>' +
        '<td>' + fmtSigned(sg.vcr0, 1) + ' → ' + fmtSigned(sg.vcr1, 1) + '</td>' +
        '<td>' + fmtSigned(sg.ip0, 1) + ' → ' + fmtSigned(sg.ip1, 1) + '</td>' +
        '<td>' + fmtSigned(sg.diLmDt / 1e6, 3) + ' A/µs</td>' +
        '<td class="cs-dev-list">' + esc(sg.activeDevices.slice(0, 6).join(', ')) + '</td></tr>';
    }).join('');

    var matrixHtml = '<div class="cs-matrix-box">' +
      '<div class="cs-matrix-title">周期稳态边界方程 (I − Φ)·x(0) = b （精确二阶 RLC 状态转移矩阵实测数值）</div>' +
      '<div class="cs-matrix-eq">' +
      '<div class="cs-mat"><span>' + fmt(rm.a11, 5) + '</span><span>' + fmt(rm.a12, 6) + '</span><span>' + fmt(rm.a21, 4) + '</span><span>' + fmt(rm.a22, 5) + '</span></div>' +
      '<span class="cs-op">·</span>' +
      '<div class="cs-vec"><span>i<sub>r</sub>(0)</span><span>v<sub>Cr</sub>(0)</span></div>' +
      '<span class="cs-op">=</span>' +
      '<div class="cs-vec"><span>' + fmt(rm.b0, 3) + ' A</span><span>' + fmt(rm.b1, 2) + ' V</span></div>' +
      '<span class="cs-op">⇒</span>' +
      '<div class="cs-vec cs-vec-res"><span><strong>' + fmtSigned(rm.ir0, 3) + ' A</strong></span><span><strong>' + fmtSigned(rm.vcr0, 2) + ' V</strong></span></div>' +
      '<span class="cs-matrix-meta">det = ' + fmt(rm.det, 5) + ' · 周期闭合残差 Δi<sub>r</sub>=' + rm.closeErrIr.toExponential(1) + 'A, Δv<sub>Cr</sub>=' + rm.closeErrVcr.toExponential(1) + 'V</span>' +
      '</div></div>';

    var ch3 = '<section class="cs-chapter" id="cs-ch3">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">3</span> 拓扑电流与电压波形的精确分段解析推导</h2>' +
      infoRow('控制微分方程组',
        'L<sub>r</sub>·' + frac('di<sub>r</sub>', 'dt') + ' + R<sub>damp</sub>·i<sub>r</sub> + v<sub>Cr</sub> = ' + frac('v<sub>ab</sub>', 'n') + ' − v<sub>cd</sub>',
        'C<sub>r</sub>·' + frac('dv<sub>Cr</sub>', 'dt') + ' = i<sub>r</sub>(t) ,  ' + frac('di<sub>m,p</sub>', 'dt') + ' = ' + frac('v<sub>ab</sub>(t)', 'L<sub>m,p</sub>'),
        'i<sub>p</sub>(t) = ' + frac('i<sub>r</sub>(t)', 'n') + ' + i<sub>m,p</sub>(t)',
        { note: '在一个开关周期 T<sub>s</sub> = ' + fmt(cyc.Ts * 1e6, 3) + ' µs 内共划分 ' + audit.segments.length + ' 个分段状态区间，并经 4 次周期迭代收敛死区非线性 C<sub>oss</sub>(V) 电压轨迹。' }) +
      matrixHtml +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr>' +
      '<th>分段</th><th>时刻 t (µs · Δt)</th><th>vab / vcd (V)</th><th>激励 u (V)</th>' +
      '<th>ir 起→终 (A)</th><th>vCr 起→终 (V)</th><th>ip 起→终 (A)</th><th>dim/dt</th><th>导通器件</th>' +
      '</tr></thead><tbody>' + segRows + '</tbody></table></div>' +
      '<div class="cs-chart-card">' + buildResonantSvg(cyc, audit, isDark) + '</div>' +
      eqRow('I<sub>r,rms</sub>', sqrtHtml(frac('1', 'T<sub>s</sub>') + '∫<sub>0</sub><sup>T<sub>s</sub></sup> i<sub>r</sub>²(t) dt'),
        sqrtHtml(frac('1', String(cyc.N)) + '∑<sub>j=1</sub><sup>' + cyc.N + '</sup> i<sub>r</sub>[j]²'),
        fmt(cyc.metrics.irRms, 2) + ' A',
        { deltaKey: 'irRmsInst', val: cyc.metrics.irRms, unit: 'A', dec: 2, lowerIsBetter: true, note: '本周期峰值：I<sub>r,pk</sub> = <strong>' + fmt(cyc.metrics.irPk, 2) + ' A</strong> · 谐振电容峰值 v<sub>Cr,pk</sub> = <strong>' + fmt(cyc.metrics.vcrPk, 1) + ' V</strong>（额定 ' + fmt(cyc.metrics.vCrRated || 630, 0) + ' V，占比 ' + fmt(cyc.metrics.vcrUtilPct || 0, 1) + '%）' }) +
      eqRow('I<sub>p,rms</sub>', sqrtHtml(frac('1', 'T<sub>s</sub>') + '∫<sub>0</sub><sup>T<sub>s</sub></sup> (i<sub>r</sub>/n + i<sub>m,p</sub>)² dt'),
        sqrtHtml(frac('1', String(cyc.N)) + '∑<sub>j=1</sub><sup>' + cyc.N + '</sup> i<sub>p</sub>[j]²'),
        fmt(cyc.metrics.ipRms, 2) + ' A',
        { deltaKey: 'ipRmsInst', val: cyc.metrics.ipRms, unit: 'A', dec: 2, lowerIsBetter: true, note: '原边峰值 I<sub>p,pk</sub> = <strong>' + fmt(cyc.metrics.ipPk, 1) + ' A</strong> · 本周期平均传输功率 P<sub>cyc</sub> = ⟨v<sub>cd</sub>·i<sub>r</sub>⟩ = <strong>' + fmtSigned(cyc.metrics.pAvgCycle, 1) + ' W</strong>' }) +
      '</section>';

    // ==================== Chapter 4: 12 MOSFETs & ZVS Derivation ====================
    var swName = state.selectedSw;
    var swInst = instLoss.devices[swName] || instLoss.devices.S1;
    var swLine = avgLoss.devices[swName] || swInst;
    var swDet = swInst.detail || {};
    var swLineDet = swLine.detail || swDet;
    var swPills = Physics.ALL_SWITCH_NAMES.map(function (nm) {
      return '<button type="button" class="cs-sw-btn' + (nm === swName ? ' active' : '') + '" data-cs-sw="' + nm + '">' + nm + '</button>';
    }).join('');

    var swTableRows = Physics.ALL_SWITCH_NAMES.map(function (nm) {
      var di = instLoss.devices[nm];
      var dl = avgLoss.devices[nm] || di;
      var z = cyc.zvsInfo[nm];
      return '<tr class="' + (nm === swName ? 'cs-row-hl' : '') + '">' +
        '<td><strong>' + nm + '</strong>' + (di.nPar > 1 ? ' ×' + di.nPar : '') + '</td>' +
        '<td>' + fmt(z.iRms, 2) + ' / ' + fmt(dl.detail && dl.detail.iRmsLine ? dl.detail.iRmsLine : z.iRms, 2) + '</td>' +
        '<td>' + (z.status === 'LINE_ON' || z.status === 'OFF_IDLE' ? '—' : (fmt(z.vdsAtOn || 0, 1) + ' V')) + '</td>' +
        '<td>' + esc(statusLabel(z.status)) + '</td>' +
        '<td>' + fmt(di.cond, 2) + ' / ' + fmt(dl.cond, 2) + '</td>' +
        '<td>' + fmt(di.on + di.off, 2) + ' / ' + fmt(dl.on + dl.off, 2) + '</td>' +
        '<td>' + fmt(di.diode, 2) + ' / ' + fmt(dl.diode, 2) + '</td>' +
        '<td><strong>' + fmt(di.total, 2) + ' / ' + fmt(dl.total, 2) + ' W</strong></td></tr>';
    }).join('');

    var ch4 = '<section class="cs-chapter" id="cs-ch4">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">4</span> 12 管电流分配、死区非线性 C<sub>oss</sub>(V) 与单管损耗推导</h2>' +
      '<div class="cs-sub-toolbar"><span>精查单管切换：</span><div class="cs-sw-bar">' + swPills + '</div></div>' +
      eqRow('R<sub>ds,eq</sub>(T<sub>j</sub>) [' + esc(swName) + ']',
        frac('R<sub>ds,25°C</sub> · [1 + α<sub>T</sub>(T<sub>j</sub> − 25)]', 'N<sub>par</sub>'),
        frac(fmt((swDet.rds25 || 0) * 1e3, 2) + ' mΩ × [1 + ' + fmt((swDet.alphaT || 0) * 1e3, 2) + '×10⁻³ × (' + fmt(swDet.tj || 100, 1) + '−25)]', String(swDet.nPar || 1)),
        fmtRes(swDet.rdsTj),
        { note: '单芯片 R<sub>ds,1</sub>(T<sub>j</sub>) = ' + fmtRes(swDet.rds1Tj) + '，并联 ' + (swDet.nPar || 1) + ' 管。' }) +
      eqRow('P<sub>cond</sub>(' + esc(swName) + ')',
        'I<sub>ch,rms</sub>² · R<sub>ds,eq</sub>(T<sub>j</sub>)',
        '(' + fmt(swDet.iChRms || 0, 2) + ' A)² × ' + fmtRes(swDet.rdsTj),
        fmt(swInst.cond, 3) + ' W <span class="cs-inline-muted">(全工频均值 ' + fmt(swLine.cond, 3) + ' W)</span>') +
      infoRow('ZVS 判据 [' + esc(swName) + ']',
        'Q<sub>del</sub> ≥ Q<sub>req</sub> 且 E<sub>ind</sub> ≥ E<sub>req</sub> ⇒ V<sub>ds</sub>(t<sub>on</sub>) ≤ 0.03·V<sub>sw</sub>',
        'Q<sub>del</sub>/Q<sub>req</sub> = ' + fmt((swDet.qDel || 0) * 1e9, 0) + '/' + fmt((swDet.qReq || 0) * 1e9, 0) + ' nC · E<sub>ind</sub>/E<sub>req</sub> = ' + fmt((swDet.eInd || 0) * 1e6, 1) + '/' + fmt((swDet.eReq || 0) * 1e6, 1) + ' µJ · V<sub>ds</sub>(t<sub>on</sub>) = ' + fmt(swDet.vdsAtOn || 0, 1) + ' V',
        '⇒ P<sub>on</sub> = ' + fmt(swInst.on, 3) + ' W <span class="cs-inline-muted">(全工频 ' + fmt(swLine.on, 3) + ' W)</span>',
        { badgeHtml: swInst.status === 'HARD' ? '<span class="cs-badge-fail">硬开通</span>' : (swInst.status === 'PARTIAL_ZVS' ? '<span class="cs-badge-warn">准ZVS</span>' : '<span class="cs-badge-pass">' + esc(statusLabel(swInst.status)) + '</span>') }) +
      eqRow('P<sub>off</sub> + P<sub>di</sub> + P<sub>gate</sub>',
        'min(E<sub>snub</sub>, E<sub>lin</sub>)·f<sub>s</sub> + (V<sub>f</sub>·Ī<sub>di</sub> + R<sub>d</sub>·I<sub>di,rms</sub>²) + Q<sub>g</sub>·V<sub>gs</sub>·f<sub>sw</sub>',
        fmt(swInst.off, 3) + ' W + ' + fmt(swInst.diode, 3) + ' W + ' + fmt(swInst.gate, 4) + ' W',
        fmt(swInst.off + swInst.diode + swInst.gate, 3) + ' W <span class="cs-inline-muted">(I<sub>off</sub>=' + fmt(swDet.iOff || 0, 2) + ' A)</span>') +
      eqRow('P<sub>tot</sub>(' + esc(swName) + ')',
        'P<sub>cond</sub> + P<sub>on</sub> + P<sub>off</sub> + P<sub>diode</sub> + P<sub>gate</sub>',
        fmt(swInst.cond, 3) + ' + ' + fmt(swInst.on, 3) + ' + ' + fmt(swInst.off, 3) + ' + ' + fmt(swInst.diode, 3) + ' + ' + fmt(swInst.gate, 3) + ' W',
        fmt(swInst.total, 3) + ' W <span class="cs-inline-muted">(全工频 ' + fmt(swLine.total, 2) + ' W)</span>',
        { note: '12 管瞬时合计 = ' + fmt(instLoss.priSum.total + instLoss.secSum.total, 2) + ' W（原边4管 ' + fmt(instLoss.priSum.total, 2) + 'W + 副边8管 ' + fmt(instLoss.secSum.total, 2) + 'W）· 全工频 36 相角合计 = <strong>' + fmt(avgLoss.priSum.total + avgLoss.secSum.total, 2) + ' W</strong> ' + deltaBadge('mosLine', avgLoss.priSum.total + avgLoss.secSum.total, 'W', 2, true) }) +
      '<div class="cs-chart-card">' + buildMosDeadtimeSvg(cyc, swName, isDark) + '</div>' +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr>' +
      '<th>器件</th><th>Irms (瞬时/全周期 A)</th><th>Vds(ton)</th><th>当前状态</th><th>Pcond (瞬/均)</th><th>Psw (瞬/均)</th><th>Pdiode (瞬/均)</th><th>合计 (瞬/全周期)</th>' +
      '</tr></thead><tbody>' + swTableRows + '</tbody></table></div></section>';

    // ==================== Chapter 5: Core Flux, Per-Leg Bmax & iGSE Core Loss ====================
    var trC = instMd.trCore || {};
    var lrC = instMd.lrCore || {};
    var legsLine = (lineMd && lineMd.magLegs) ? lineMd.magLegs : (instMd.magLegs || []);
    var legRows = legsLine.map(function (lg) {
      var stCls = lg.status === 'SAT' ? 'cs-badge-fail' : (lg.status === 'WARN' ? 'cs-badge-warn' : 'cs-badge-pass');
      var stTxt = lg.status === 'SAT' ? '⚠ 饱和超限' : (lg.status === 'WARN' ? '⚠ 裕量不足' : '✓ 安全');
      return '<tr>' +
        '<td><strong>' + esc(lg.name) + '</strong></td>' +
        '<td><code>' + esc(lg.formula) + '</code></td>' +
        '<td>' + fmt(lg.aeMm2, 0) + ' mm²</td>' +
        '<td>' + fmt(lg.phiPkUwb, 1) + ' µWb</td>' +
        '<td><strong>' + fmt(lg.bMax * 1000, 1) + ' mT</strong> (@' + fmt(lg.worstTheta, 0) + '°)</td>' +
        '<td>' + fmt(lg.bEnv * 1000, 1) + ' mT</td>' +
        '<td>' + fmt(lg.bsatEff * 1000, 0) + ' mT (@' + Math.round(lg.tCore) + '°C)</td>' +
        '<td><strong>' + fmt(lg.utilPct, 1) + '%</strong> <span class="' + stCls + '">' + stTxt + '</span></td></tr>';
    }).join('');

    var irMinC = cyc.ir[0], irMaxC = cyc.ir[0];
    for (var ji = 1; ji < cyc.N; ji++) {
      if (cyc.ir[ji] < irMinC) irMinC = cyc.ir[ji];
      if (cyc.ir[ji] > irMaxC) irMaxC = cyc.ir[ji];
    }
    var irSpanC = irMaxC - irMinC;
    var trPsiUvs = (trC.deltaB || 0) * (trC.ae || 0) * (trC.turns || 3) * 1e6;
    var bdCyc = (mod && typeof mod.burstDuty === 'number') ? mod.burstDuty : 1.0;
    var bdTag = bdCyc < 0.999 ? (' × ' + fmt(bdCyc, 3)) : '';

    var ch5 = '<section class="cs-chapter" id="cs-ch5">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">5</span> 磁通波形、逐磁柱 B<sub>max</sub> 饱和校核与铁损 (iGSE) 推导</h2>' +
      eqRow('ΔB<sub>' + (isIpos ? 'T1' : 'Tr') + '</sub>',
        frac('ΔΨ<sub>ab</sub>', 'N<sub>p</sub> · A<sub>e</sub>'),
        frac(fmt(trPsiUvs, 2) + ' µV·s', (trC.turns || 3) + ' × ' + fmt((trC.ae || 3.5e-4) * 1e6, 0) + ' mm²'),
        fmt((trC.deltaB || 0) * 1000, 1) + ' mT <span class="cs-inline-muted">(B<sub>pk</sub>=' + fmt((trC.bPk || 0) * 1000, 1) + ' mT)</span>',
        { note: '伏秒法（不含负载电流）：单匝磁通摆幅 ΔΦ<sub>1,pk-pk</sub> = ΔΨ<sub>ab</sub>/N<sub>p</sub> = ' + fmt((trC.deltaB || 0) * (trC.ae || 0) * 1e6, 2) + ' µWb，与励磁电流法 Φ = L<sub>m</sub>i<sub>m</sub>/N<sub>p</sub> 严格等价；内移相 0 V 平台自动呈平顶梯形波。' }) +
      eqRow('ΔB<sub>Lr</sub>',
        frac('L<sub>r</sub> · (i<sub>r,max</sub> − i<sub>r,min</sub>)', 'N<sub>Lr</sub> · A<sub>e,Lr</sub>'),
        frac(fmt(p.lr * 1e6, 2) + ' µH × ' + fmt(irSpanC, 2) + ' A', (lrC.turns || 12) + ' × ' + fmt((lrC.ae || 2.2e-4) * 1e6, 0) + ' mm²'),
        fmt((lrC.deltaB || 0) * 1000, 1) + ' mT <span class="cs-inline-muted">(B<sub>pk</sub>=' + fmt((lrC.bPk || 0) * 1000, 1) + ' mT)</span>') +
      eqRow('P<sub>core,' + (isIpos ? 'T1' : 'Tr') + '</sub>',
        'f<sub>T</sub>(T<sub>core</sub>) · V<sub>e,ind</sub> · P<sub>v,iGSE</sub>',
        fmt(trC.fTemp || 1, 3) + ' × ' + (trC.ve || 0).toExponential(3) + ' m³ × ' + fmt(trC.pvWm3 || 0, 0) + ' W/m³' + bdTag,
        fmt(trC.pCore || 0, 2) + ' W <span class="cs-inline-muted">(全工频 Tr 合计 ' + fmt(avgLoss.passives.trCore, 2) + ' W)</span>',
        { deltaKey: 'trCoreLine', val: avgLoss.passives.trCore, unit: 'W(Tr)', dec: 2, lowerIsBetter: true, note: 'iGSE 系数 k<sub>i</sub> = ' + fmt(trC.ki || 0, 4) + ' · V<sub>e,ind</sub> = ' + fmt((trC.ve || 0) * 1e9, 0) + ' mm³ · 全工频铁损明细：Tr/T1=' + fmt(avgLoss.passives.tr1Core, 2) + 'W' + (isIpos ? ', T2=' + fmt(avgLoss.passives.tr2Core, 2) + 'W' : '') + (avgLoss.passives.trSharedCore > 0 ? ', 共用柱A=' + fmt(avgLoss.passives.trSharedCore, 2) + 'W' : '') + (avgLoss.passives.lrTrSharedCore > 0 ? ', 共用柱B=' + fmt(avgLoss.passives.lrTrSharedCore, 2) + 'W' : '') }) +
      eqRow('P<sub>core,Lr</sub>',
        'f<sub>T</sub>(T<sub>core</sub>) · V<sub>e,ind</sub> · P<sub>v,iGSE</sub>',
        fmt(lrC.fTemp || 1, 3) + ' × ' + (lrC.ve || 0).toExponential(3) + ' m³ × ' + fmt(lrC.pvWm3 || 0, 0) + ' W/m³' + bdTag,
        fmt(lrC.pCore || 0, 2) + ' W <span class="cs-inline-muted">(全工频 ' + fmt(avgLoss.passives.lrCore, 2) + ' W)</span>',
        { deltaKey: 'lrCoreLine', val: avgLoss.passives.lrCore, unit: 'W', dec: 2, lowerIsBetter: true, note: 'Lr iGSE 系数 k<sub>i</sub> = ' + fmt(lrC.ki || 0, 4) + ' · V<sub>e,ind</sub> = ' + fmt((lrC.ve || 0) * 1e9, 0) + ' mm³ · 全工频总铁损 (Tr + Lr) = <strong>' + fmt(avgLoss.passives.trCore + avgLoss.passives.lrCore, 2) + ' W</strong>' }) +
      '<div class="cs-chart-card">' + buildFluxSvg(cyc, audit, instLoss, isDark) + '</div>' +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr>' +
      '<th>磁柱名称</th><th>磁通叠加关系</th><th>截面积 Ae</th><th>峰值磁通 Φpk</th><th>0°–360° Bmax</th><th>最坏同向包络 Benv</th><th>Bsat(Tcore)</th><th>利用率与判定</th>' +
      '</tr></thead><tbody>' + legRows + '</tbody></table></div></section>';

    // ==================== Chapter 6: Winding AC Copper Loss (Dowell + Harmonics + k2D) ====================
    var wList = [
      { key: 'trPriCu', label: isIpos ? 'T1 原边' : 'Tr 原边' },
      { key: 'trSecCu', label: isIpos ? 'T1 副边' : 'Tr 副边' }
    ];
    if (isIpos) {
      wList.push({ key: 'tr2PriCu', label: 'T2 原边' }, { key: 'tr2SecCu', label: 'T2 副边' });
    }
    wList.push({ key: 'lrCu', label: 'Lr 绕组' });

    var wPills = wList.map(function (w) {
      return '<button type="button" class="cs-sw-btn' + (w.key === state.selectedWinding ? ' active' : '') + '" data-cs-wind="' + w.key + '">' + w.label + '</button>';
    }).join('');
    var wMeta = wList.find(function (w) { return w.key === state.selectedWinding; }) || wList[0];
    var cuInst = instMd[wMeta.key] || instMd.trPriCu;
    var cuLine = (lineMd && lineMd[wMeta.key]) ? lineMd[wMeta.key] : cuInst;

    var wSumRows = wList.map(function (w) {
      var ci = instMd[w.key];
      var cl = (lineMd && lineMd[w.key]) ? lineMd[w.key] : ci;
      if (!ci) return '';
      return '<tr class="' + (w.key === wMeta.key ? 'cs-row-hl' : '') + '">' +
        '<td><strong>' + w.label + '</strong></td>' +
        '<td>' + esc(wireLabel(ci.wireType, ci.edgeMode)) + (ci.wireSpec ? (' · ' + esc(ci.wireSpec)) : '') + '</td>' +
        '<td>' + fmt(ci.scu, 2) + ' mm²</td>' +
        '<td>' + fmtRes(ci.rdc) + '</td>' +
        '<td>' + fmt(ci.iRms, 2) + ' / ' + fmt(cl.iRms, 2) + ' A</td>' +
        '<td>' + fmt(ci.frEff, 2) + ' / ' + fmt(cl.frEff, 2) + '</td>' +
        '<td><strong>' + fmt(ci.pCu, 2) + ' / ' + fmt(cl.pCu, 2) + ' W</strong></td></tr>';
    }).join('');

    var ch6 = '<section class="cs-chapter" id="cs-ch6">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">6</span> 绕组交流铜损推导（Dowell + 气隙 k<sub>2D</sub> + 傅里叶谐波累加）</h2>' +
      '<div class="cs-sub-toolbar"><span>精查绕组切换：</span><div class="cs-sw-bar">' + wPills + '</div></div>' +
      eqRow('R<sub>dc</sub>(' + esc(wMeta.label) + ')',
        frac('ρ(T<sub>cu</sub>) · L<sub>cu</sub>', 'S<sub>cu</sub>'),
        frac(fmt(cuInst.rho * 1e8, 3) + '×10⁻⁸ Ω·m × ' + fmt(cuInst.lcu, 2) + ' m', fmt(cuInst.scu, 2) + ' mm²'),
        fmtRes(cuInst.rdc),
        { note: '线型: ' + esc(wireLabel(cuInst.wireType, cuInst.edgeMode)) + (cuInst.wireSpec ? (' (' + esc(cuInst.wireSpec) + ')') : '') + ' · 铜温 T<sub>cu</sub> = ' + fmt(cuInst.tcu, 0) + ' °C' }) +
      eqRow('δ<sub>1</sub>',
        sqrtHtml(frac('ρ(T<sub>cu</sub>)', 'π · f<sub>s</sub> · μ<sub>0</sub>')),
        sqrtHtml(frac(fmt(cuInst.rho * 1e8, 3) + '×10⁻⁸ Ω·m', 'π × ' + fmt(cyc.fsUsed / 1e3, 2) + ' kHz × 4π×10⁻⁷ H/m')),
        fmt(cuInst.delta1Mm, 3) + ' mm') +
      eqRow('x<sub>1</sub>',
        frac('d<sub>eff</sub>', 'δ<sub>1</sub>'),
        frac(fmt(cuInst.dEffMm, 3) + ' mm', fmt(cuInst.delta1Mm, 3) + ' mm'),
        fmt(cuInst.x1 || 0, 3),
        { note: '等效层数 m<sub>eff</sub> = ' + fmt(cuInst.mEff || cuInst.layers, 2) + ' · ' + (cuInst.wireType === 'edge' ? ('立绕多孔 Dowell: F<sub>R,1D</sub>(1) = ' + fmt(cuInst.fr1d1 || cuInst.fr1, 3) + '，2D 气隙扩散系数 k<sub>2D</sub> = ' + fmt(cuInst.edgeFringe || 1, 2) + ' ⇒ F<sub>R</sub>(1) = 1 + k<sub>2D</sub>·(F<sub>R,1D</sub>−1) = <strong>' + fmt(cuInst.fr1, 3) + '</strong>') : ('基波 Dowell 交流系数 F<sub>R</sub>(1) = <strong>' + fmt(cuInst.fr1, 3) + '</strong>')) + ' · 综合谐波等效 F<sub>R,eff</sub> = <strong>' + fmt(cuInst.frEff, 3) + '</strong>' }) +
      eqRow('P<sub>cu</sub>(' + esc(wMeta.label) + ')',
        'I<sub>rms</sub>² · R<sub>dc</sub> · F<sub>R,eff</sub>',
        '(' + fmt(cuInst.iRms, 2) + ' A)² × ' + fmtRes(cuInst.rdc) + ' × ' + fmt(cuInst.frEff, 3) + bdTag,
        fmt(cuInst.pCu, 2) + ' W <span class="cs-inline-muted">(全工频 ' + fmt(cuLine.pCu, 2) + ' W · I<sub>rms,line</sub>=' + fmt(cuLine.iRms, 2) + ' A)</span>',
        { note: '由谐波累加 I<sub>0</sub>²R<sub>dc</sub> + ∑<sub>h=1</sub><sup>' + (cuInst.maxH || 15) + '</sup> I<sub>h,rms</sub>²·R<sub>dc</sub>·F<sub>R</sub>(h) + P<sub>tail</sub> 精确求得（P<sub>dc</sub>=' + fmt(cuInst.pDc, 2) + ' W） · 全工频绕组总铜损：Tr/T1+T2 = ' + fmt(avgLoss.passives.trCopper, 2) + ' W ' + deltaBadge('trCuLine', avgLoss.passives.trCopper, 'W', 2, true) + ' · Lr = ' + fmt(avgLoss.passives.lrCopper, 2) + ' W ' + deltaBadge('lrCuLine', avgLoss.passives.lrCopper, 'W', 2, true) }) +
      '<div class="cs-chart-card">' + buildHarmonicSvg(cuInst, wMeta.label, isDark) + '</div>' +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr>' +
      '<th>绕组</th><th>铜线规格</th><th>Scu</th><th>Rdc</th><th>Irms (瞬/全周期)</th><th>FR,eff (瞬/全周期)</th><th>铜损 (瞬/全周期)</th>' +
      '</tr></thead><tbody>' + wSumRows + '</tbody></table></div></section>';

    // ==================== Chapter 7: Capacitors, Busbar & 2-Stage LC Filter ====================
    var capInst = instLoss.capDetails || {};
    var capLine = avgLoss.capDetails || capInst;
    var fltInst = instLoss.filterDetails || {};
    var fltLine = avgLoss.filterDetails || fltInst;

    var cfRows = [
      { nm: 'Cdc 直流支撑电容', ci: capInst.cdc, cl: capLine.cdc, isBus: false },
      { nm: 'Cr 副边谐振电容', ci: capInst.cr, cl: capLine.cr, isBus: false },
      { nm: 'Cac 第一级输出电容', ci: capInst.cac, cl: capLine.cac, isBus: false },
      { nm: '40V 原边铜排/母排 Rbus', ci: capInst.busPri, cl: capLine.busPri, isBus: true },
      { nm: '第1级滤波电感 Lf1', ci: fltInst.lf1, cl: fltLine.lf1, isBus: false },
      { nm: '第1级滤波电容 Cf1', ci: fltInst.cf1, cl: fltLine.cf1, isBus: false },
      { nm: '第2级滤波电感 Lf2', ci: fltInst.lf2, cl: fltLine.lf2, isBus: false },
      { nm: '第2级滤波电容 Cf2', ci: fltInst.cf2, cl: fltLine.cf2, isBus: false }
    ].map(function (r) {
      if (!r.ci || !r.cl) return '';
      var esr = r.isBus ? r.ci.rBus : r.ci.esr;
      var att = typeof r.ci.attFrac === 'number' ? (fmt(r.ci.attFrac * 100, 2) + '%') : '100%';
      return '<tr><td><strong>' + r.nm + '</strong></td>' +
        '<td>' + fmtRes(esr) + '</td>' +
        '<td>' + att + '</td>' +
        '<td>' + fmt(r.ci.iRms, 2) + ' / ' + fmt(r.cl.iRms, 2) + ' A</td>' +
        '<td><strong>' + fmt(r.ci.loss, 3) + ' / ' + fmt(r.cl.loss, 3) + ' W</strong></td></tr>';
    }).join('');

    var ch7 = '<section class="cs-chapter" id="cs-ch7">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">7</span> 电容 ESR、40V 铜排与两级输出 LC 滤波损耗</h2>' +
      infoRow('2f<sub>s</sub> 阻抗分流模型',
        'I<sub>rms</sub> = ' + sqrtHtml('I<sub>lf</sub>² + (I<sub>rip0</sub> · k<sub>att</sub>)²') + ' ,  P = I<sub>rms</sub>² · ESR',
        '主纹波 2f<sub>s</sub> = ' + fmt((fltInst.fRip || 2 * cyc.fsUsed) / 1e3, 0) + ' kHz · I<sub>rip0,line</sub> = ' + fmt(fltLine.iRip0 || 0, 2) + ' A · k<sub>Hf1</sub>=' + fmt((fltInst.kHf1 || 0) * 100, 2) + '%, k<sub>Hf2</sub>=' + fmt((fltInst.kHf2 || 0) * 100, 3) + '%',
        '⇒ 电容+铜排 ' + fmt(avgLoss.passives.capTotal + (avgLoss.passives.busPriLoss || 0), 2) + ' W · 滤波 ' + fmt(avgLoss.passives.filterTotal, 2) + ' W',
        { deltaKey: 'capBusLine', val: avgLoss.passives.capTotal + (avgLoss.passives.busPriLoss || 0), unit: 'W', dec: 2, lowerIsBetter: true }) +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr>' +
      '<th>器件</th><th>ESR / Rbus</th><th>2fs 纹波分流比</th><th>Irms (瞬时/全工频)</th><th>损耗 I²R (瞬时/全工频)</th>' +
      '</tr></thead><tbody>' + cfRows + '</tbody></table></div></section>';

    // ==================== Chapter 8: Full Line-Cycle Summary & 8-Point Audit ====================
    var auditRows = audit.checks.map(function (ck) {
      var stCls = ck.status === 'PASS' ? 'cs-badge-pass' : (ck.status === 'WARN' ? 'cs-badge-warn' : 'cs-badge-fail');
      return '<tr><td><strong>' + esc(ck.title) + '</strong></td>' +
        '<td><code>' + esc(ck.formula) + '</code></td>' +
        '<td>' + esc(ck.detail) + '</td>' +
        '<td><span class="' + stCls + '">' + ck.status + '</span></td>' +
        '<td><a href="#cs-ch' + ck.chapter + '" class="cs-jump">第 ' + ck.chapter + ' 章</a></td></tr>';
    }).join('');

    var ledgerRows = [
      { nm: '原边 MOSFET (S1–S4)', inst: instLoss.priSum.total, line: avgLoss.priSum.total, dk: null },
      { nm: '副边 MOSFET (Q1a–Q4b)', inst: instLoss.secSum.total, line: avgLoss.secSum.total, dk: null },
      { nm: '高频变压器铁损 (含共用柱)', inst: instLoss.passives.trCore, line: avgLoss.passives.trCore, dk: 'trCoreLine' },
      { nm: '高频变压器绕组铜损', inst: instLoss.passives.trCopper, line: avgLoss.passives.trCopper, dk: 'trCuLine' },
      { nm: '谐振电感 Lr 铁损 + 铜损', inst: instLoss.passives.lrTotal, line: avgLoss.passives.lrTotal, dk: null },
      { nm: '电容 ESR + 40V 铜排 Rbus', inst: instLoss.passives.capTotal + (instLoss.passives.busPriLoss || 0), line: avgLoss.passives.capTotal + (avgLoss.passives.busPriLoss || 0), dk: 'capBusLine' },
      { nm: '两级输出 LC 滤波损耗', inst: instLoss.passives.filterTotal, line: avgLoss.passives.filterTotal, dk: 'fltLine' }
    ].map(function (lrw) {
      var pct = (lrw.line / Math.max(avgLoss.totalLoss, 1e-4)) * 100;
      var dB = lrw.dk ? deltaBadge(lrw.dk, lrw.line, 'W', 2, true) : '';
      return '<tr><td>' + lrw.nm + '</td><td>' + fmt(lrw.inst, 2) + ' W</td><td><strong>' + fmt(lrw.line, 2) + ' W</strong> ' + dB + '</td><td>' + fmt(pct, 1) + '%</td></tr>';
    }).join('');

    var avgPLineVal = lineRes ? lineRes.summary.avgPower : Math.abs(cyc.metrics.pAvgCycle);
    var sum36LossVal = avgLoss.totalLoss * (avgLoss.numSteps || 36);
    var ch8 = '<section class="cs-chapter" id="cs-ch8">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">8</span> 完整工频周期（36 相角）总账闭合与物理守恒审计</h2>' +
      eqRow('P̄<sub>loss</sub>',
        frac('1', '36') + '∑<sub>k=1</sub><sup>36</sup> P<sub>loss</sub>(θ<sub>k</sub>)',
        frac(fmt(sum36LossVal, 1) + ' W', '36'),
        fmt(avgLoss.totalLoss, 2) + ' W',
        { deltaKey: 'totalLine', val: avgLoss.totalLoss, unit: 'W', dec: 2, lowerIsBetter: true, note: '全工频等效电流：I<sub>r,rms,line</sub> = ' + fmt(lineRes ? lineRes.summary.irRms : cyc.metrics.irRms, 2) + ' A ' + deltaBadge('irRmsLine', lineRes ? lineRes.summary.irRms : cyc.metrics.irRms, 'A', 2, true) + ' · I<sub>p,rms,line</sub> = ' + fmt(lineRes ? lineRes.summary.ipRms : cyc.metrics.ipRms, 2) + ' A' }) +
      eqRow('η<sub>line</sub>',
        frac('P̄<sub>out</sub>', 'P̄<sub>out</sub> + P̄<sub>loss</sub>'),
        frac(fmt(avgPLineVal, 1) + ' W', fmt(avgPLineVal, 1) + ' W + ' + fmt(avgLoss.totalLoss, 2) + ' W'),
        fmt(avgLoss.efficiency, 2) + '%',
        { deltaKey: 'etaLine', val: avgLoss.efficiency, unit: '%', dec: 2, lowerIsBetter: false }) +
      '<div class="cs-chart-card">' + buildLineCycleSvg(lineRes, curTheta, isDark) + '</div>' +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr><th>子系统损耗项</th><th>当前相角瞬时 (W)</th><th>0°–360° 全工频均值 (W)</th><th>整机占比</th></tr></thead><tbody>' +
      ledgerRows +
      '<tr class="cs-row-total"><td><strong>整机总损耗 / 效率</strong></td><td><strong>' + fmt(instLoss.totalLoss, 2) + ' W (' + fmt(instLoss.efficiency, 2) + '%)</strong></td><td><strong>' + fmt(avgLoss.totalLoss, 2) + ' W (' + fmt(avgLoss.efficiency, 2) + '%)</strong> ' + deltaBadge('totalLine', avgLoss.totalLoss, 'W', 2, true) + '</td><td><strong>100.0%</strong></td></tr>' +
      '</tbody></table></div>' +
      '<h3 class="cs-sub-head">★ 8 项物理守恒与量纲防呆独立审计明细</h3>' +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr><th>审计项目</th><th>物理不变量 / 校验判据</th><th>实测数值与残差</th><th>判定</th><th>定位</th></tr></thead><tbody>' +
      auditRows + '</tbody></table></div></section>';

    return auditBanner + ch1 + ch2 + ch3 + ch4 + ch5 + ch6 + ch7 + ch8;
  }

  // ==================== Buck/Boost Inline Vector SVG Charts ====================

  // BB SVG Chart 1 (Ch.3): Switching Node vSW1/vL1 + Multi-Phase Interleaved Inductor Currents & Total Sum
  function buildBbInterleavedSvg(cyc, isDark) {
    var C = svgColors(isDark);
    var W = 880, H = 310;
    var x0 = 64, x1 = W - 64, pw = x1 - x0;
    var topY = 28, topH = 108, botY = 166, botH = 114;
    var TsUs = cyc.Ts * 1e6;
    var nAct = cyc.nActive;

    var vLim = Math.max(cyc.vCapH * 1.18, 20);
    var vMin = -Math.max(cyc.vCapH - cyc.vCapL, 10) * 1.18;
    var phCols = [C.c4, C.c1, C.c2, C.c3];

    var iMinP = 0, iMaxP = 1;
    for (var ph = 0; ph < nAct; ph++) {
      for (var k = 0; k < cyc.iPh[ph].length; k++) {
        var v = cyc.iPh[ph][k];
        if (v < iMinP) iMinP = v;
        if (v > iMaxP) iMaxP = v;
      }
    }
    var padP = Math.max((iMaxP - iMinP) * 0.16, 2);
    iMinP -= padP; iMaxP += padP;

    var iMinT = cyc.iLTotArr[0], iMaxT = cyc.iLTotArr[0];
    for (k = 0; k < cyc.iLTotArr.length; k++) {
      if (cyc.iLTotArr[k] < iMinT) iMinT = cyc.iLTotArr[k];
      if (cyc.iLTotArr[k] > iMaxT) iMaxT = cyc.iLTotArr[k];
    }
    var padT = Math.max((iMaxT - iMinT) * 0.35, Math.abs(cyc.iLTotDc) * 0.08, 2);
    iMinT -= padT; iMaxT += padT;

    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';

    // Top panel: vSW1 & vL1
    s += '<rect x="' + x0 + '" y="' + topY + '" width="' + pw + '" height="' + topH + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';
    var y0Top = topY + topH - ((0 - vMin) / Math.max(vLim - vMin, 1)) * topH;
    s += '<line x1="' + x0 + '" y1="' + y0Top.toFixed(1) + '" x2="' + x1 + '" y2="' + y0Top.toFixed(1) + '" stroke="' + C.axis + '" stroke-dasharray="4,3" stroke-width="0.8"/>';
    s += '<path d="' + makePath(cyc.vSwPh[0], x0, topY, pw, topH, vMin, vLim) + '" fill="none" stroke="' + C.c1 + '" stroke-width="1.8"/>';
    s += '<path d="' + makePath(cyc.vLPh[0], x0, topY, pw, topH, vMin, vLim) + '" fill="none" stroke="' + C.c2 + '" stroke-width="1.5" stroke-dasharray="5,3"/>';
    s += '<text x="' + (x0 - 6) + '" y="' + (topY + 9) + '" text-anchor="end" font-size="9.5" fill="' + C.c1 + '">+' + vLim.toFixed(0) + 'V</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (y0Top + 3) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">0V</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (topY + topH) + '" text-anchor="end" font-size="9.5" fill="' + C.c2 + '">' + vMin.toFixed(0) + 'V</text>';
    s += '<text x="' + (x0 + 6) + '" y="' + (topY + 12) + '" font-size="10" font-weight="700" fill="' + C.text + '">第 1 相开关节点 vSW1 与电感电压 vL1</text>';

    // Bottom panel: active phase currents iL1..iLN (left) + total iL,tot (right)
    s += '<rect x="' + x0 + '" y="' + botY + '" width="' + pw + '" height="' + botH + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';
    if (iMinP < 0 && iMaxP > 0) {
      var y0Bot = botY + botH - ((0 - iMinP) / Math.max(iMaxP - iMinP, 1)) * botH;
      s += '<line x1="' + x0 + '" y1="' + y0Bot.toFixed(1) + '" x2="' + x1 + '" y2="' + y0Bot.toFixed(1) + '" stroke="' + C.axis + '" stroke-dasharray="4,3" stroke-width="0.8"/>';
    }
    for (ph = 0; ph < nAct; ph++) {
      s += '<path d="' + makePath(cyc.iPh[ph], x0, botY, pw, botH, iMinP, iMaxP) + '" fill="none" stroke="' + phCols[ph % 4] + '" stroke-width="' + (ph === 0 ? '2.0' : '1.2') + '"' + (ph > 0 ? ' opacity="0.72"' : '') + '/>';
    }
    s += '<path d="' + makePath(cyc.iLTotArr, x0, botY, pw, botH, iMinT, iMaxT) + '" fill="none" stroke="' + C.c5 + '" stroke-width="2.1"/>';
    s += '<text x="' + (x0 - 6) + '" y="' + (botY + 9) + '" text-anchor="end" font-size="9.5" fill="' + C.c4 + '">' + iMaxP.toFixed(1) + 'A</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (botY + botH) + '" text-anchor="end" font-size="9.5" fill="' + C.c4 + '">' + iMinP.toFixed(1) + 'A</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (botY + 9) + '" text-anchor="start" font-size="9.5" fill="' + C.c5 + '">' + iMaxT.toFixed(1) + 'A</text>';
    s += '<text x="' + (x1 + 6) + '" y="' + (botY + botH) + '" text-anchor="start" font-size="9.5" fill="' + C.c5 + '">' + iMinT.toFixed(1) + 'A</text>';
    s += '<text x="' + (x0 + 6) + '" y="' + (botY + 12) + '" font-size="10" font-weight="700" fill="' + C.text + '">多相电感电流 iL1..iL' + nAct + ' (左轴) 与交错总电流 iL,tot (右轴 · K_cancel=' + cyc.kCancel.toFixed(3) + ')</text>';

    for (var ti = 0; ti <= 4; ti++) {
      var tx = x0 + (ti / 4) * pw;
      s += '<text x="' + tx.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="9.5" fill="' + C.muted + '">' + (ti * 0.25 * TsUs).toFixed(2) + ' µs (' + (ti * 0.25).toFixed(2) + 'Ts)</text>';
    }

    s += '<g font-size="10" font-weight="600">';
    s += '<line x1="64" y1="12" x2="80" y2="12" stroke="' + C.c1 + '" stroke-width="2"/><text x="84" y="16" fill="' + C.text + '">vSW1</text>';
    s += '<line x1="130" y1="12" x2="146" y2="12" stroke="' + C.c2 + '" stroke-width="2" stroke-dasharray="4,2"/><text x="150" y="16" fill="' + C.text + '">vL1</text>';
    s += '<line x1="190" y1="12" x2="206" y2="12" stroke="' + C.c4 + '" stroke-width="2"/><text x="210" y="16" fill="' + C.text + '">iL1 (主相)</text>';
    s += '<line x1="286" y1="12" x2="302" y2="12" stroke="' + C.c5 + '" stroke-width="2.2"/><text x="306" y="16" fill="' + C.text + '">iL,tot 合成电流 (ΔIL,tot=' + cyc.deltaILTot.toFixed(2) + ' A)</text>';
    s += '</g></svg>';
    return s;
  }

  // BB SVG Chart 2 (Ch.4): Side-by-side Nonlinear L-Coss Dead-Time Voltage Trajectories (QH & QL Turn-On)
  function buildBbDeadtimeSvg(cyc, isDark) {
    var C = svgColors(isDark);
    var W = 880, H = 195;
    var tdNs = cyc.td * 1e9;
    var vHi = Math.max(cyc.vCapH * 1.12, 10);
    var vLo = -Math.max(cyc.vCapH * 0.10, 2);

    function drawPane(x0, pw, title, zi, targetV, strokeCol) {
      var y0 = 30, ph = 132;
      var tr = (zi && zi.vTrace && zi.vTrace.length) ? zi.vTrace : [cyc.vCapH * 0.5, cyc.vCapH * 0.5];
      var out = '<rect x="' + x0 + '" y="' + y0 + '" width="' + pw + '" height="' + ph + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';
      var y0V = y0 + ph - ((0 - vLo) / (vHi - vLo)) * ph;
      var yBus = y0 + ph - ((cyc.vCapH - vLo) / (vHi - vLo)) * ph;
      out += '<line x1="' + x0 + '" y1="' + y0V.toFixed(1) + '" x2="' + (x0 + pw) + '" y2="' + y0V.toFixed(1) + '" stroke="' + C.axis + '" stroke-dasharray="3,3" stroke-width="0.8"/>';
      out += '<line x1="' + x0 + '" y1="' + yBus.toFixed(1) + '" x2="' + (x0 + pw) + '" y2="' + yBus.toFixed(1) + '" stroke="' + C.axis + '" stroke-dasharray="3,3" stroke-width="0.8"/>';
      out += '<path d="' + makePath(tr, x0, y0, pw, ph, vLo, vHi, 1) + '" fill="none" stroke="' + strokeCol + '" stroke-width="2.2"/>';
      var vEnd = tr[tr.length - 1];
      var yEnd = y0 + ph - ((vEnd - vLo) / (vHi - vLo)) * ph;
      out += '<circle cx="' + (x0 + pw).toFixed(1) + '" cy="' + yEnd.toFixed(1) + '" r="4" fill="' + (zi.status === 'ZVS' ? C.c4 : C.c5) + '"/>';
      out += '<text x="' + (x0 + 6) + '" y="18" font-size="10.5" font-weight="700" fill="' + C.text + '">' + esc(title) + ' — ' + esc(statusLabel(zi.status)) + ' (Vrem=' + (zi.vRem || 0).toFixed(1) + 'V, tslew=' + ((zi.tSlew || 0) * 1e9).toFixed(0) + 'ns)</text>';
      out += '<text x="' + (x0 - 5) + '" y="' + (yBus + 3).toFixed(1) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">' + cyc.vCapH.toFixed(0) + 'V</text>';
      out += '<text x="' + (x0 - 5) + '" y="' + (y0V + 3).toFixed(1) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">0V</text>';
      out += '<text x="' + (x0 + pw / 2) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="9.5" fill="' + C.muted + '">死区窗口 0 → td = ' + tdNs.toFixed(0) + ' ns (目标 ' + targetV + ')</text>';
      return out;
    }

    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';
    s += drawPane(54, 370, '死区 A · QH 开通前 vSW(t)', cyc.zvs.qh, 'VCH=' + cyc.vCapH.toFixed(0) + 'V', C.c1);
    s += drawPane(486, 370, '死区 B · QL 开通前 vSW(t)', cyc.zvs.ql, '0 V', C.c3);
    s += '</svg>';
    return s;
  }

  // BB SVG Chart 3 (Ch.5): Phase-1 Inductor Instantaneous B(t) (DC Bias + AC Ripple) vs Bsat(Tcore)
  function buildBbFluxSvg(cyc, audit, los, isDark) {
    var C = svgColors(isDark);
    var bw = audit && audit.bWaveMt;
    if (!bw) return '';
    var bsatMt = (los.corePh.bsatEff || los.corePh.bsat || 0.41) * 1000;
    var bDcMt = (cyc.isBoost ? 1 : -1) * cyc.bDc * 1000;
    var bMin = 0, bMax = 0;
    for (var i = 0; i < bw.length; i++) {
      if (bw[i] < bMin) bMin = bw[i];
      if (bw[i] > bMax) bMax = bw[i];
    }
    var absLim = Math.max(Math.abs(bMin), Math.abs(bMax), bsatMt) * 1.14;
    var yMin = cyc.isBoost ? Math.min(bMin * 1.15, -absLim * 0.15) : -absLim;
    var yMax = cyc.isBoost ? absLim : Math.max(bMax * 1.15, absLim * 0.15);

    var W = 880, H = 205;
    var x0 = 64, x1 = W - 26, pw = x1 - x0, y0 = 28, ph = 144;
    var TsUs = cyc.Ts * 1e6;
    var yOf = function (v) { return y0 + ph - ((v - yMin) / Math.max(yMax - yMin, 1)) * ph; };

    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';
    s += '<rect x="' + x0 + '" y="' + y0 + '" width="' + pw + '" height="' + ph + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';

    var yZero = yOf(0);
    s += '<line x1="' + x0 + '" y1="' + yZero.toFixed(1) + '" x2="' + x1 + '" y2="' + yZero.toFixed(1) + '" stroke="' + C.axis + '" stroke-dasharray="3,3" stroke-width="0.8"/>';
    var yDc = yOf(bDcMt);
    s += '<line x1="' + x0 + '" y1="' + yDc.toFixed(1) + '" x2="' + x1 + '" y2="' + yDc.toFixed(1) + '" stroke="' + C.c2 + '" stroke-dasharray="5,3" stroke-width="1.2"/>';
    s += '<text x="' + (x0 + 6) + '" y="' + (yDc - 4).toFixed(1) + '" font-size="9.5" font-weight="700" fill="' + C.c2 + '">直流偏置 Bdc = ' + bDcMt.toFixed(1) + ' mT</text>';

    var satSigned = cyc.isBoost ? bsatMt : -bsatMt;
    var ySat = yOf(satSigned);
    s += '<line x1="' + x0 + '" y1="' + ySat.toFixed(1) + '" x2="' + x1 + '" y2="' + ySat.toFixed(1) + '" stroke="' + C.c5 + '" stroke-dasharray="6,3" stroke-width="1.4"/>';
    s += '<text x="' + (x1 - 6) + '" y="' + (cyc.isBoost ? (ySat - 4) : (ySat + 11)).toFixed(1) + '" text-anchor="end" font-size="9.5" font-weight="700" fill="' + C.c5 + '">Bsat(' + Math.round(los.corePh.tCore || 90) + '°C) = ' + satSigned.toFixed(0) + ' mT</text>';

    s += '<path d="' + makePath(bw, x0, y0, pw, ph, yMin, yMax) + '" fill="none" stroke="' + C.c1 + '" stroke-width="2.1"/>';

    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + 9) + '" text-anchor="end" font-size="9.5" fill="' + C.muted + '">' + yMax.toFixed(0) + 'mT</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (yZero + 3).toFixed(1) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">0</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (y0 + ph) + '" text-anchor="end" font-size="9.5" fill="' + C.muted + '">' + yMin.toFixed(0) + 'mT</text>';
    for (var ti = 0; ti <= 4; ti++) {
      var tx = x0 + (ti / 4) * pw;
      s += '<text x="' + tx.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="9.5" fill="' + C.muted + '">' + (ti * 0.25 * TsUs).toFixed(2) + ' µs</text>';
    }
    s += '<text x="' + x0 + '" y="16" font-size="10" font-weight="700" fill="' + C.text + '">单相储能电感瞬时磁密 B(t)：Bdc=' + (cyc.bDc * 1e3).toFixed(1) + 'mT · ΔB=' + (cyc.deltaB * 1e3).toFixed(1) + 'mT · 总峰值 Bpk,tot=' + (cyc.bPkTot * 1e3).toFixed(1) + 'mT (' + ((cyc.bPkTot / Math.max(los.corePh.bsatEff || 0.41, 0.01)) * 100).toFixed(1) + '% Bsat)</text>';
    s += '</svg>';
    return s;
  }

  // BB SVG Chart 5 (Ch.7): LV/HV Capacitor Ripple Currents & Voltage Ripples
  function buildBbCapRippleSvg(cyc, isDark) {
    var C = svgColors(isDark);
    var W = 880, H = 220;
    var x0 = 64, x1 = W - 64, pw = x1 - x0;
    var topY = 26, topH = 78, botY = 122, botH = 74;
    var TsUs = cyc.Ts * 1e6;

    var iLim = niceSymLim([cyc.iClArr, cyc.iChArr], 1);
    var vLMv = new Float64Array(cyc.vRippleLArr.length);
    var vHMv = new Float64Array(cyc.vRippleHArr.length);
    for (var i = 0; i < vLMv.length; i++) {
      vLMv[i] = cyc.vRippleLArr[i] * 1000;
      vHMv[i] = cyc.vRippleHArr[i] * 1000;
    }
    var vLim = niceSymLim([vLMv, vHMv], 5);

    var s = '<svg class="cs-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="6" fill="' + C.bg + '"/>';
    s += '<rect x="' + x0 + '" y="' + topY + '" width="' + pw + '" height="' + topH + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';
    s += '<line x1="' + x0 + '" y1="' + (topY + topH / 2) + '" x2="' + x1 + '" y2="' + (topY + topH / 2) + '" stroke="' + C.axis + '" stroke-dasharray="3,3" stroke-width="0.8"/>';
    s += '<path d="' + makePath(cyc.iClArr, x0, topY, pw, topH, -iLim, iLim) + '" fill="none" stroke="' + C.c4 + '" stroke-width="1.8"/>';
    s += '<path d="' + makePath(cyc.iChArr, x0, topY, pw, topH, -iLim, iLim) + '" fill="none" stroke="' + C.c3 + '" stroke-width="1.6"/>';
    s += '<text x="' + (x0 - 6) + '" y="' + (topY + 9) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">+' + iLim.toFixed(1) + 'A</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (topY + topH) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">-' + iLim.toFixed(1) + 'A</text>';
    s += '<text x="' + (x0 + 6) + '" y="' + (topY + 12) + '" font-size="9.5" font-weight="700" fill="' + C.text + '">电解电容高频纹波电流 iCL (绿) / iCH (紫)</text>';

    s += '<rect x="' + x0 + '" y="' + botY + '" width="' + pw + '" height="' + botH + '" fill="none" stroke="' + C.axis + '" stroke-width="0.9"/>';
    s += '<line x1="' + x0 + '" y1="' + (botY + botH / 2) + '" x2="' + x1 + '" y2="' + (botY + botH / 2) + '" stroke="' + C.axis + '" stroke-dasharray="3,3" stroke-width="0.8"/>';
    s += '<path d="' + makePath(vLMv, x0, botY, pw, botH, -vLim, vLim) + '" fill="none" stroke="' + C.c4 + '" stroke-width="1.8"/>';
    s += '<path d="' + makePath(vHMv, x0, botY, pw, botH, -vLim, vLim) + '" fill="none" stroke="' + C.c2 + '" stroke-width="1.6"/>';
    s += '<text x="' + (x0 - 6) + '" y="' + (botY + 9) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">+' + vLim.toFixed(0) + 'mV</text>';
    s += '<text x="' + (x0 - 6) + '" y="' + (botY + botH) + '" text-anchor="end" font-size="9" fill="' + C.muted + '">-' + vLim.toFixed(0) + 'mV</text>';
    s += '<text x="' + (x0 + 6) + '" y="' + (botY + 12) + '" font-size="9.5" font-weight="700" fill="' + C.text + '">端电压纹波 ΔvL (pp=' + (cyc.deltaVLpp * 1e3).toFixed(1) + 'mV) / ΔvH (pp=' + (cyc.deltaVHpp * 1e3).toFixed(1) + 'mV)</text>';

    for (var ti = 0; ti <= 4; ti++) {
      var tx = x0 + (ti / 4) * pw;
      s += '<text x="' + tx.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="9" fill="' + C.muted + '">' + (ti * 0.25 * TsUs).toFixed(2) + ' µs</text>';
    }
    s += '</svg>';
    return s;
  }

  // ==================== Full 8-Chapter Buck/Boost HTML Builder ====================

  function buildBbSheetHtml(data) {
    if (!data || !data.params || !data.sol || !data.sol.cycle || !data.sol.losses) {
      return '<div class="cs-empty">暂无 Buck/Boost 计算数据，请先切换至双向交错 Buck/Boost 界面完成求解。</div>';
    }
    var BBPhys = DABCyclo.BBPhysics;
    var p = data.params;
    var sol = data.sol;
    var cyc = sol.cycle;
    var los = sol.losses;
    var isDark = state.paperTheme === 'dark';
    var audit = BBPhys.buildCalcSheetAudit(sol, p);
    var mag = p.mag || {};
    var cap = p.cap || {};
    var nAct = cyc.nActive;
    var br = 'buckboost';

    // Top Audit Banner
    var aSum = audit.summary;
    var stripCls = aSum.fail > 0 ? 'cs-audit-fail' : (aSum.warn > 0 ? 'cs-audit-warn' : 'cs-audit-pass');
    var stripHead = aSum.fail > 0
      ? ('⚠ 发现 ' + aSum.fail + ' 项守恒/越界异常，' + aSum.warn + ' 项预警（' + aSum.pass + '/' + aSum.total + ' 通过）')
      : (aSum.warn > 0
        ? ('✓ 守恒全部闭合 · ' + aSum.warn + ' 项设计预警（' + aSum.pass + '/' + aSum.total + ' 通过）')
        : ('✓ 全部 ' + aSum.total + '/' + aSum.total + ' 项物理守恒与量纲审计通过'));
    var auditPills = audit.checks.map(function (ck) {
      var pCls = ck.status === 'PASS' ? 'cs-pill-pass' : (ck.status === 'WARN' ? 'cs-pill-warn' : 'cs-pill-fail');
      var sym = ck.status === 'PASS' ? '✓' : (ck.status === 'WARN' ? '!' : '✕');
      return '<a href="#cs-ch' + ck.chapter + '" class="cs-audit-pill ' + pCls + '" title="' + esc(ck.detail) + '">' + sym + ' ' + esc(ck.title.replace(/^\d+\.\s*/, '')) + '</a>';
    }).join('');
    var bbBase = getActiveBaseline(br);
    var auditBanner = '<div class="cs-audit-bar ' + stripCls + '">' +
      '<div class="cs-audit-head"><strong>' + stripHead + '</strong>' +
      (bbBase ? ('<span class="cs-base-chip">📌 正在对比基准 A (' + esc(bbBase.label) + ')</span>') : '') +
      '</div><div class="cs-audit-pills">' + auditPills + '</div></div>';

    // Chapter 1: Given Inputs
    var ch1 = '<section class="cs-chapter" id="cs-ch1">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">1</span> 设计输入与全局已知量 <code>Given (Buck/Boost)</code></h2>' +
      '<div class="cs-given-grid">' +
      '<div class="cs-given-card"><h4>① 主拓扑与多相交错规格</h4><table class="cs-kv-tbl">' +
      '<tr><td>工作模式</td><td><strong>' + (cyc.isBoost ? 'Boost 升压 (LV → HV)' : 'Buck 降压 (HV → LV)') + '</strong></td></tr>' +
      '<tr><td>控制策略</td><td><strong>' + esc(String(p.ctrlMode || 'ccm').toUpperCase()) + '</strong>' + (sol.optLabel ? (' · ' + esc(sol.optLabel)) : '') + '</td></tr>' +
      '<tr><td>低压端 VL / 高压端 VH</td><td><strong>' + fmt(cyc.vL, 2) + ' V</strong> / <strong>' + fmt(cyc.vH, 2) + ' V</strong></td></tr>' +
      '<tr><td>传输功率 Pout</td><td><strong>' + fmt(cyc.pOut, 0) + ' W</strong></td></tr>' +
      '<tr><td>总相数 / 激活相数</td><td><strong>' + cyc.nPhasesTotal + ' 相设计 · ' + nAct + ' 相激活</strong> (相移 ' + fmt(360 / nAct, 0) + '°)</td></tr>' +
      '<tr><td>单相电感 / 频率 / 死区</td><td><strong>L=' + fmt(cyc.L * 1e6, 2) + ' µH</strong> · <strong>fs=' + fmt(cyc.fs / 1e3, 1) + ' kHz</strong> · <strong>td=' + fmt(cyc.td * 1e9, 0) + ' ns</strong></td></tr>' +
      '<tr><td>正负线路阻抗 RL / RH</td><td>LV: ' + fmt(cyc.rLvPos * 1e3, 2) + '+' + fmt(cyc.rLvNeg * 1e3, 2) + ' mΩ · HV: ' + fmt(cyc.rHvPos * 1e3, 2) + '+' + fmt(cyc.rHvNeg * 1e3, 2) + ' mΩ</td></tr>' +
      '</table></div>' +

      '<div class="cs-given-card"><h4>② 半桥 MOSFET (QH / QL) 器件参数</h4><table class="cs-kv-tbl">' +
      '<tr><td>上管 QH 型号 / 并联</td><td><strong>' + esc(p.qhDev.name || 'QH') + '</strong> ×' + cyc.effH.nPar + ' 并 (' + cyc.effH.vdsMax + 'V)</td></tr>' +
      '<tr><td>QH Rds25 / Coss / Qg</td><td>' + fmt(cyc.effH.rds25_1 * 1e3, 2) + ' mΩ (并 ' + fmt(cyc.effH.rds25Eff * 1e3, 2) + ' mΩ) · ' + fmt(cyc.effH.coss_1 * 1e12, 0) + ' pF · ' + fmt(cyc.effH.qg_1 * 1e9, 0) + ' nC</td></tr>' +
      '<tr><td>QH 结温 Tj,H</td><td><strong>' + fmt(cyc.temps.tjH, 1) + ' °C</strong> (αT=' + fmt(cyc.effH.alphaT * 1e3, 2) + '×10⁻³/°C)</td></tr>' +
      '<tr><td>下管 QL 型号 / 并联</td><td><strong>' + esc(p.qlDev.name || 'QL') + '</strong> ×' + cyc.effL.nPar + ' 并 (' + cyc.effL.vdsMax + 'V)</td></tr>' +
      '<tr><td>QL Rds25 / Coss / Qg</td><td>' + fmt(cyc.effL.rds25_1 * 1e3, 2) + ' mΩ (并 ' + fmt(cyc.effL.rds25Eff * 1e3, 2) + ' mΩ) · ' + fmt(cyc.effL.coss_1 * 1e12, 0) + ' pF · ' + fmt(cyc.effL.qg_1 * 1e9, 0) + ' nC</td></tr>' +
      '<tr><td>QL 结温 Tj,L</td><td><strong>' + fmt(cyc.temps.tjL, 1) + ' °C</strong> (热模式: ' + (p.thermalMode === 'coupled' ? '电-热闭环' : '手动定温') + ')</td></tr>' +
      '</table></div>' +

      '<div class="cs-given-card"><h4>③ 磁芯、电解电容与采样电阻</h4><table class="cs-kv-tbl">' +
      '<tr><td>电感磁芯 (' + esc(los.corePh.coreModelName || '自定义') + ')</td><td>' + esc(los.corePh.matLabel || '铁氧体') + ' · N=<strong>' + los.corePh.turns + 'T</strong> · Tcore=<strong>' + fmt(los.corePh.tCore || 90, 0) + '°C</strong></td></tr>' +
      '<tr><td>磁芯几何 Ae / Le / Ve</td><td>Ae=<strong>' + fmt(los.corePh.ae * 1e6, 0) + '</strong>mm², Le=<strong>' + fmt(los.corePh.le * 1e3, 1) + '</strong>mm, Ve=<strong>' + fmt(los.corePh.ve * 1e9, 0) + '</strong>mm³</td></tr>' +
      '<tr><td>量纲防呆 Ve/(Ae·Le)</td><td><strong>' + fmt(audit.rhoV, 2) + '</strong> ' + ((audit.rhoV < 0.35 || audit.rhoV > 2.8) ? '<span class="cs-badge-fail">⚠ 单位异常</span>' : '<span class="cs-badge-pass">✓ 量纲正常</span>') + '</td></tr>' +
      '<tr><td>绕组铜线</td><td>' + esc(wireLabel(los.copperPh.wireType, 'concentric')) + ' · Scu=' + fmt(los.copperPh.scu, 2) + 'mm² · Lcu=' + fmt(los.copperPh.lcu, 2) + 'm</td></tr>' +
      '<tr><td>单相采样电阻 Rshunt</td><td>' + fmt(cyc.rShuntUnit * 1e3, 2) + ' mΩ / ' + cyc.rShuntNpar + '并 = <strong>' + fmt(cyc.rShunt * 1e3, 3) + ' mΩ</strong></td></tr>' +
      '<tr><td>低压侧 CL / 高压侧 CH</td><td>CL=' + fmt(cyc.cLTot * 1e6, 0) + 'µF (ESR ' + fmt(cyc.esrLTot * 1e3, 2) + 'mΩ) · CH=' + fmt(cyc.cHTot * 1e6, 0) + 'µF (ESR ' + fmt(cyc.esrHTot * 1e3, 2) + 'mΩ)</td></tr>' +
      '</table></div></div></section>';

    // Chapter 2: Line Drop, Effective Duty & Interleaved Ripple Cancellation
    var ch2 = '<section class="cs-chapter" id="cs-ch2">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">2</span> 直流工作点、线阻压降、占空比与交错纹波抵消</h2>' +
      eqRow('I<sub>L,dc</sub>',
        frac((cyc.isBoost ? '+' : '−') + 'P<sub>out</sub>', 'V<sub>L</sub>'),
        frac((cyc.isBoost ? '+' : '−') + fmt(cyc.pOut, 0) + ' W', fmt(cyc.vL, 2) + ' V'),
        fmtSigned(cyc.iLTotDc, 2) + ' A',
        { note: '高压端直流电流 I<sub>H,dc</sub> = ' + (cyc.isBoost ? '+' : '−') + fmt(cyc.pOut, 0) + ' / ' + fmt(cyc.vH, 2) + ' = <strong>' + fmtSigned(cyc.iHTotDc, 2) + ' A</strong>' }) +
      eqRow('I<sub>L,ph</sub>',
        frac('I<sub>L,dc</sub>', 'N<sub>act</sub>'),
        frac(fmtSigned(cyc.iLTotDc, 2) + ' A', String(nAct)),
        fmtSigned(cyc.iLPhDc, 2) + ' A/相',
        { branch: br, deltaKey: 'iLPhDc', val: Math.abs(cyc.iLPhDc), unit: 'A', dec: 2, lowerIsBetter: true, note: '当前 ' + nAct + ' 相均流激活（总设计 ' + cyc.nPhasesTotal + ' 相，相移 ' + fmt(360 / nAct, 0) + '°）' }) +
      eqRow('V<sub>CL</sub>',
        'V<sub>L</sub> − I<sub>L,dc</sub> · (R<sub>LV+</sub> + R<sub>LV−</sub>)',
        fmt(cyc.vL, 2) + ' V − (' + fmtSigned(cyc.iLTotDc, 2) + ' A) × ' + fmt(cyc.rLineL * 1e3, 2) + ' mΩ',
        fmt(cyc.vCapL, 3) + ' V',
        { note: '高压侧电容端电压 V<sub>CH</sub> = V<sub>H</sub> + I<sub>H,dc</sub>·(R<sub>HV+</sub>+R<sub>HV−</sub>) = ' + fmt(cyc.vH, 2) + ' + (' + fmtSigned(cyc.iHTotDc, 2) + ')×' + fmt(cyc.rLineH * 1e3, 2) + 'mΩ = <strong>' + fmt(cyc.vCapH, 3) + ' V</strong>' }) +
      eqRow('D<sub>eff</sub>',
        frac('V<sub>CL</sub>', 'V<sub>CH</sub>'),
        frac(fmt(cyc.vCapL, 3) + ' V', fmt(cyc.vCapH, 3) + ' V'),
        fmt(cyc.dutyEff * 100, 2) + '%',
        { branch: br, deltaKey: 'dutyEff', val: cyc.dutyEff * 100, unit: '%', dec: 2, lowerIsBetter: null, note: '含死区驱动占空比：D<sub>QH</sub> = ' + fmt(cyc.dutyH * 100, 2) + '%，D<sub>QL</sub> = ' + fmt(cyc.dutyL * 100, 2) + '%，开关频率 f<sub>s</sub> = <strong>' + fmt(cyc.fs / 1e3, 2) + ' kHz</strong> ' + deltaBadge('fsKhz', cyc.fs / 1e3, 'kHz', 1, null, br) }) +
      eqRow('ΔI<sub>L,ph</sub> (解析基准)',
        frac('V<sub>CL</sub> · (1 − D<sub>eff</sub>)', 'f<sub>s</sub> · L'),
        frac(fmt(cyc.vCapL, 2) + ' V × ' + fmt(1 - cyc.dutyEff, 4), fmt(cyc.fs / 1e3, 2) + ' kHz × ' + fmt(cyc.L * 1e6, 2) + ' µH'),
        fmt(audit.dIlAna, 2) + ' A',
        { branch: br, deltaKey: 'deltaILPh', val: cyc.deltaILPh, unit: 'A', dec: 2, lowerIsBetter: true, note: '计入非线性死区换流后的实际波形纹波 ΔI<sub>L,ph</sub> = <strong>' + fmt(cyc.deltaILPh, 2) + ' A</strong>（谷值 I<sub>min</sub>=' + fmt(cyc.iMin, 2) + ' A，峰值 I<sub>max</sub>=' + fmt(cyc.iMax, 2) + ' A）' }) +
      eqRow('K<sub>cancel</sub>',
        frac('ΔI<sub>L,tot</sub>', 'ΔI<sub>L,ph</sub>'),
        frac(fmt(cyc.deltaILTot, 2) + ' A', fmt(cyc.deltaILPh, 2) + ' A'),
        fmt(cyc.kCancel, 3),
        { branch: br, deltaKey: 'kCancel', val: cyc.kCancel, unit: '', dec: 3, lowerIsBetter: true, note: nAct + ' 相交错纹波抵消率 = (1 − K<sub>cancel</sub>) = <strong>' + fmt((1 - cyc.kCancel) * 100, 1) + '%</strong>（理想解析值 K<sub>ana</sub> = ' + fmt(audit.kAna, 3) + '）' }) +
      '</section>';

    // Chapter 3: Piecewise Inductor Waveform & Multi-Phase Interleaved Sum
    var segRows = (cyc.iL1Segments || []).map(function (sg) {
      return '<tr class="' + (sg.isDeadTime ? 'cs-row-dt' : '') + '">' +
        '<td><strong>' + esc(sg.stage) + '</strong> ' + esc(sg.tag) + '</td>' +
        '<td>' + fmt(sg.tStartUs, 3) + ' → ' + fmt(sg.tEndUs, 3) + ' (' + fmt(sg.durNs, 0) + 'ns)</td>' +
        '<td>' + fmtSigned(sg.vL, 2) + ' V</td>' +
        '<td>' + fmtSigned(sg.slopeApUs, 3) + ' A/µs</td>' +
        '<td>' + fmtSigned(sg.iStart, 2) + ' → ' + fmtSigned(sg.iEnd, 2) + ' A</td>' +
        '<td class="cs-dev-list">' + esc(sg.numEq) + '</td></tr>';
    }).join('');

    var ch3 = '<section class="cs-chapter" id="cs-ch3">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">3</span> 单相电感电流分段解析与多相交错叠加</h2>' +
      infoRow('电感分段控制方程',
        'L · ' + frac('di<sub>Lk</sub>', 'dt') + ' = v<sub>CL</sub> − v<sub>SW,k</sub>(t)',
        'i<sub>L,tot</sub>(t) = ∑<sub>k=1</sub><sup>' + nAct + '</sup> i<sub>Lk</sub>(t − ' + frac('k−1', String(nAct)) + 'T<sub>s</sub>)',
        '死区内：C<sub>leg</sub>(v<sub>SW</sub>)·' + frac('dv<sub>SW</sub>', 'dt') + ' = i<sub>L1</sub>(t)') +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr>' +
      '<th>阶段</th><th>时刻 (µs · Δt)</th><th>电感电压 vL1</th><th>斜率 diL1/dt</th><th>电流起→终</th><th>闭式分段表达式</th>' +
      '</tr></thead><tbody>' + segRows + '</tbody></table></div>' +
      '<div class="cs-chart-card">' + buildBbInterleavedSvg(cyc, isDark) + '</div>' +
      eqRow('I<sub>L,ph,rms</sub>',
        sqrtHtml(frac('1', 'T<sub>s</sub>') + '∫<sub>0</sub><sup>T<sub>s</sub></sup> i<sub>L1</sub>²(t) dt'),
        sqrtHtml(frac('1', String(cyc.iPh[0].length)) + '∑<sub>j</sub> i<sub>L1</sub>[j]²'),
        fmt(cyc.iLPhRms, 2) + ' A',
        { branch: br, deltaKey: 'iLPhRms', val: cyc.iLPhRms, unit: 'A', dec: 2, lowerIsBetter: true, note: '三角波解析近似 √(I<sub>L,ph,dc</sub>² + ΔI<sub>L,ph</sub>²/12) = ' + fmt(Math.sqrt(cyc.iLPhDc * cyc.iLPhDc + cyc.deltaILPh * cyc.deltaILPh / 12), 2) + ' A · 总低压母线 I<sub>L,tot,rms</sub> = <strong>' + fmt(cyc.iLTotRms, 2) + ' A</strong> · 总高压桥臂 I<sub>H,tot,rms</sub> = <strong>' + fmt(cyc.iHTotRms, 2) + ' A</strong>' }) +
      '</section>';

    // Chapter 4: Half-Bridge MOSFETs (QH / QL) Dead-Time ZVS & Loss Derivation
    var isQh = state.selectedBbSw !== 'QL';
    var swL = isQh ? los.qhPh : los.qlPh;
    var swEff = isQh ? cyc.effH : cyc.effL;
    var swZvs = isQh ? cyc.zvs.qh : cyc.zvs.ql;
    var swLbl = isQh ? 'QH 上管' : 'QL 下管';

    var ch4 = '<section class="cs-chapter" id="cs-ch4">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">4</span> 半桥上下管（QH / QL）非线性死区 C<sub>oss</sub>(V) 与损耗推导</h2>' +
      '<div class="cs-sub-toolbar"><span>精查开关管切换：</span><div class="cs-sw-bar">' +
      '<button type="button" class="cs-sw-btn' + (isQh ? ' active' : '') + '" data-cs-bbsw="QH">QH 上管 (×' + nAct + '相×' + cyc.effH.nPar + '并)</button>' +
      '<button type="button" class="cs-sw-btn' + (!isQh ? ' active' : '') + '" data-cs-bbsw="QL">QL 下管 (×' + nAct + '相×' + cyc.effL.nPar + '并)</button>' +
      '</div></div>' +
      eqRow('R<sub>ds,eq</sub>(T<sub>j</sub>) [' + swLbl + ']',
        frac('R<sub>ds,25°C</sub> · [1 + α<sub>T</sub>(T<sub>j</sub> − 25)]', 'N<sub>par</sub>'),
        frac(fmt(swL.rds25_1 * 1e3, 2) + ' mΩ × [1 + ' + fmt(swL.alphaT * 1e3, 2) + '×10⁻³ × (' + fmt(swL.tj, 1) + '−25)]', String(swL.nPar)),
        fmtRes(swL.rdsTj)) +
      eqRow('P<sub>cond,ph</sub>(' + swLbl + ')',
        'I<sub>ch,rms</sub>² · R<sub>ds,eq</sub>(T<sub>j</sub>)',
        '(' + fmt(swL.iChRms, 2) + ' A)² × ' + fmtRes(swL.rdsTj),
        fmt(swL.pCond, 3) + ' W/相 <span class="cs-inline-muted">(×' + nAct + '相 = ' + fmt(swL.pCond * nAct, 2) + ' W)</span>') +
      infoRow('非线性死区 ZVS [' + swLbl + ']',
        'C<sub>leg</sub>(v<sub>SW</sub>)·dv<sub>SW</sub>/dt = i<sub>L1</sub>(t)',
        't<sub>slew</sub> = ' + fmt((swZvs.tSlew || 0) * 1e9, 1) + ' ns / t<sub>d</sub> = ' + fmt(cyc.td * 1e9, 0) + ' ns · 残压 V<sub>rem</sub> = ' + fmt(swL.vRem, 1) + ' V',
        '⇒ P<sub>on,ph</sub> = ' + fmt(swL.pOn, 3) + ' W/相',
        { badgeHtml: swL.status === 'HARD' ? '<span class="cs-badge-fail">硬开通</span>' : (swL.status === 'PARTIAL_ZVS' ? '<span class="cs-badge-warn">准ZVS</span>' : '<span class="cs-badge-pass">ZVS 软开通</span>'), note: '开通分解：P<sub>ov,on</sub>=' + fmt(swL.pOverlapOn, 3) + ' W + P<sub>Coss</sub>=' + fmt(swL.pCossOn, 3) + ' W + P<sub>Qrr</sub>=' + fmt(swL.pQrr, 3) + ' W = ' + fmt(swL.pOn, 3) + ' W/相' }) +
      eqRow('P<sub>off,ph</sub>(' + swLbl + ')',
        '0.5 · V<sub>CH</sub> · |I<sub>off</sub>| · t<sub>f</sub> · f<sub>s</sub> · 0.28',
        '0.5 × ' + fmt(cyc.vCapH, 1) + ' V × ' + fmt(swL.iOffAbs, 2) + ' A × ' + fmt(swL.tf * 1e9, 1) + ' ns × ' + fmt(cyc.fs / 1e3, 1) + ' kHz × 0.28',
        fmt(swL.pOff, 3) + ' W/相') +
      eqRow('P<sub>diode,ph</sub> + P<sub>gate,ph</sub>',
        '(V<sub>f</sub>·I<sub>d</sub> + R<sub>d</sub>·I<sub>d</sub>²)·t<sub>di</sub>·f<sub>s</sub> + N<sub>par</sub>·Q<sub>g</sub>·V<sub>gs</sub>·f<sub>s</sub>',
        fmt(swL.pDiode, 3) + ' W + ' + fmt(swL.pGate, 3) + ' W',
        fmt(swL.pDiode + swL.pGate, 3) + ' W/相',
        { note: '体二极管续流时间 t<sub>di</sub> = ' + fmt((swL.tDiodeTot || 0) * 1e9, 1) + ' ns（进线 ' + fmt((swL.tDiodeIn || 0) * 1e9, 1) + 'ns + 出线 ' + fmt((swL.tDiodeOut || 0) * 1e9, 1) + 'ns）' }) +
      eqRow('P<sub>tot,ph</sub>(' + swLbl + ')',
        'P<sub>cond</sub> + P<sub>on</sub> + P<sub>off</sub> + P<sub>diode</sub> + P<sub>gate</sub>',
        fmt(swL.pCond, 3) + ' + ' + fmt(swL.pOn, 3) + ' + ' + fmt(swL.pOff, 3) + ' + ' + fmt(swL.pDiode, 3) + ' + ' + fmt(swL.pGate, 3) + ' W',
        fmt(swL.total, 3) + ' W/相 <span class="cs-inline-muted">(×' + nAct + '相 = ' + fmt(swL.total * nAct, 2) + ' W)</span>',
        { branch: br, deltaKey: 'mosTot', val: los.mosTot, unit: 'W(MOS总)', dec: 2, lowerIsBetter: true, note: '整机 MOS 合计：QH (' + fmt(los.qhTot, 2) + ' W) + QL (' + fmt(los.qlTot, 2) + ' W) = <strong>' + fmt(los.mosTot, 2) + ' W</strong> · 单颗管芯功耗 = ' + fmt((swL.total - swL.pGate) / swEff.nPar, 2) + ' W' }) +
      '<div class="cs-chart-card">' + buildBbDeadtimeSvg(cyc, isDark) + '</div></section>';

    // Chapter 5: Inductor Flux Density & iGSE Core Loss
    var core = los.corePh;
    var iPkAbs = Math.max(Math.abs(cyc.iMax), Math.abs(cyc.iMin));
    var bsatEff = core.bsatEff || core.bsat || 0.41;
    var bUtil = (cyc.bPkTot / Math.max(bsatEff, 0.01)) * 100;
    var ch5 = '<section class="cs-chapter" id="cs-ch5">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">5</span> 电感磁通密度（直流偏置 + 交流摆幅）与铁损 (iGSE)</h2>' +
      eqRow('B<sub>dc</sub>',
        frac('L · |I<sub>L,ph,dc</sub>|', 'N · A<sub>e</sub>'),
        frac(fmt(cyc.L * 1e6, 2) + ' µH × ' + fmt(Math.abs(cyc.iLPhDc), 2) + ' A', core.turns + ' × ' + fmt(core.ae * 1e6, 0) + ' mm²'),
        fmt(cyc.bDc * 1e3, 1) + ' mT') +
      eqRow('ΔB',
        frac('L · ΔI<sub>L,ph</sub>', 'N · A<sub>e</sub>'),
        frac(fmt(cyc.L * 1e6, 2) + ' µH × ' + fmt(cyc.deltaILPh, 2) + ' A', core.turns + ' × ' + fmt(core.ae * 1e6, 0) + ' mm²'),
        fmt(cyc.deltaB * 1e3, 1) + ' mT') +
      eqRow('B<sub>pk,tot</sub>',
        frac('L · I<sub>L,pk</sub>', 'N · A<sub>e</sub>'),
        frac(fmt(cyc.L * 1e6, 2) + ' µH × ' + fmt(iPkAbs, 2) + ' A', core.turns + ' × ' + fmt(core.ae * 1e6, 0) + ' mm²'),
        fmt(cyc.bPkTot * 1e3, 1) + ' mT',
        { branch: br, deltaKey: 'bPkMt', val: cyc.bPkTot * 1e3, unit: 'mT', dec: 1, lowerIsBetter: true, badgeHtml: bUtil >= 100 ? '<span class="cs-badge-fail">⚠ 饱和超限 ' + fmt(bUtil, 0) + '%</span>' : (bUtil >= 85 ? '<span class="cs-badge-warn">⚠ 偏紧 ' + fmt(bUtil, 0) + '%</span>' : '<span class="cs-badge-pass">✓ 安全 ' + fmt(bUtil, 1) + '%</span>'), note: '对照磁芯温度 T<sub>core</sub>=' + fmt(core.tCore || 90, 0) + '°C 下折算饱和磁密 B<sub>sat</sub>(T) = <strong>' + fmt(bsatEff * 1e3, 0) + ' mT</strong>' }) +
      eqRow('P<sub>core,ph</sub>',
        'f<sub>T</sub>(T<sub>core</sub>) · V<sub>e</sub> · P<sub>v,iGSE</sub>',
        fmt(core.fTemp || 1, 3) + ' × ' + core.ve.toExponential(3) + ' m³ × ' + fmt(core.pvWm3 || 0, 0) + ' W/m³',
        fmt(core.pCore, 2) + ' W/相 <span class="cs-inline-muted">(×' + nAct + '相 = ' + fmt(los.coreTot, 2) + ' W)</span>',
        { branch: br, deltaKey: 'coreTot', val: los.coreTot, unit: 'W(总铁损)', dec: 2, lowerIsBetter: true, note: 'Steinmetz 参数: k=' + fmt(core.steinK, 1) + ', α=' + fmt(core.steinAlpha, 2) + ', β=' + fmt(core.steinBeta, 2) + ' → iGSE k<sub>i</sub>=' + fmt(core.ki, 4) + '（GSE 参考 ' + fmt(core.pGse, 2) + ' W/相）' }) +
      '<div class="cs-chart-card">' + buildBbFluxSvg(cyc, audit, los, isDark) + '</div></section>';

    // Chapter 6: Inductor Winding AC Copper Loss (DC + Dowell + k2D + Harmonics)
    var cu = los.copperPh;
    var ch6 = '<section class="cs-chapter" id="cs-ch6">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">6</span> 储能电感绕组交流铜损（DC + Dowell + 气隙 k<sub>2D</sub> + 谐波）</h2>' +
      eqRow('R<sub>dc,ph</sub>',
        frac('ρ(T<sub>cu</sub>) · L<sub>cu</sub>', 'S<sub>cu</sub>'),
        frac(fmt(cu.rho * 1e8, 3) + '×10⁻⁸ Ω·m × ' + fmt(cu.lcu, 2) + ' m', fmt(cu.scu, 2) + ' mm²'),
        fmtRes(cu.rdc),
        { note: '线型：' + esc(wireLabel(cu.wireType, 'concentric')) + ' · 铜温 T<sub>cu</sub>=' + fmt(cu.tcu, 0) + ' °C' }) +
      eqRow('δ<sub>1</sub>',
        sqrtHtml(frac('ρ(T<sub>cu</sub>)', 'π · f<sub>s</sub> · μ<sub>0</sub>')),
        sqrtHtml(frac(fmt(cu.rho * 1e8, 3) + '×10⁻⁸ Ω·m', 'π × ' + fmt(cyc.fs / 1e3, 2) + ' kHz × 4π×10⁻⁷ H/m')),
        fmt(cu.delta1Mm, 3) + ' mm') +
      eqRow('x<sub>1</sub>',
        frac('d<sub>eff</sub>', 'δ<sub>1</sub>'),
        frac(fmt(cu.dEffMm, 3) + ' mm', fmt(cu.delta1Mm, 3) + ' mm'),
        fmt(cu.x1 || 0, 3),
        { note: '等效层数 m<sub>eff</sub>=' + fmt(cu.mEff || cu.layers, 2) + ' · ' + (cu.wireType === 'edge' ? ('立绕多孔 Dowell F<sub>R,1D</sub>(1)=' + fmt(cu.fr1d1 || cu.fr1, 3) + ', k<sub>2D</sub>=' + fmt(cu.edgeFringe || 1, 2) + ' ⇒ F<sub>R</sub>(1)=' + fmt(cu.fr1, 3)) : ('基波 F<sub>R</sub>(1)=' + fmt(cu.fr1, 3))) + ' · 计入直流分量后的综合等效 F<sub>R,eff</sub> = <strong>' + fmt(cu.frEff, 3) + '</strong>' }) +
      eqRow('P<sub>cu,ph</sub>',
        'I<sub>L,ph,rms</sub>² · R<sub>dc,ph</sub> · F<sub>R,eff</sub>',
        '(' + fmt(cu.iRms, 2) + ' A)² × ' + fmtRes(cu.rdc) + ' × ' + fmt(cu.frEff, 3),
        fmt(cu.pCu, 2) + ' W/相 <span class="cs-inline-muted">(×' + nAct + '相 = ' + fmt(los.copperTot, 2) + ' W)</span>',
        { branch: br, deltaKey: 'copperTot', val: los.copperTot, unit: 'W(总铜损)', dec: 2, lowerIsBetter: true, note: '直流分量铜损 P<sub>dc,0</sub> = I<sub>0</sub>²R<sub>dc</sub> = ' + fmt(cu.pDcOnly || 0, 2) + ' W/相，高频谐波交流铜损 P<sub>ac</sub> = ' + fmt(cu.pAcOnly || 0, 2) + ' W/相（合计 ' + fmt(cu.pCu, 2) + ' W/相）' }) +
      '<div class="cs-chart-card">' + buildHarmonicSvg(cu, 'Lk 单相电感绕组', isDark) + '</div></section>';

    // Chapter 7: Shunt, Electrolytic Capacitors & Line/Busbar Impedance
    var ch7 = '<section class="cs-chapter" id="cs-ch7">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">7</span> 采样电阻、电解电容纹波与正负线路/母排损耗</h2>' +
      eqRow('P<sub>shunt,tot</sub>',
        'N<sub>act</sub> · I<sub>L,ph,rms</sub>² · ' + frac('R<sub>sh,1</sub>', 'N<sub>par,sh</sub>'),
        nAct + ' × (' + fmt(cyc.iLPhRms, 2) + ' A)² × ' + fmt(cyc.rShunt * 1e3, 3) + ' mΩ',
        fmt(los.pShuntTot, 2) + ' W',
        { branch: br, deltaKey: 'shuntTot', val: los.pShuntTot, unit: 'W', dec: 2, lowerIsBetter: true, note: '单相采样功耗 ' + fmt(los.pShuntPh, 2) + ' W（单颗电阻 ' + fmt(los.pShuntPerRes, 2) + ' W）· 采样压降 均=' + fmt(los.vSenseAvgMv, 1) + ' mV / 峰=' + fmt(los.vSensePkMv, 1) + ' mV' }) +
      eqRow('P<sub>CL</sub> + P<sub>CH</sub>',
        'I<sub>CL,rms</sub>² · ESR<sub>L,tot</sub> + I<sub>CH,rms</sub>² · ESR<sub>H,tot</sub>',
        '(' + fmt(cyc.iClRms, 2) + ' A)²×' + fmt(cyc.esrLTot * 1e3, 2) + 'mΩ + (' + fmt(cyc.iChRms, 2) + ' A)²×' + fmt(cyc.esrHTot * 1e3, 2) + 'mΩ',
        fmt(los.capTot, 2) + ' W',
        { branch: br, deltaKey: 'capTot', val: los.capTot, unit: 'W', dec: 2, lowerIsBetter: true, note: 'CL: ' + fmt(los.pCapL, 2) + ' W（单颗 ' + fmt(los.iClPerCap, 2) + ' A，利用率 ' + fmt(los.capLUtil * 100, 0) + '%，ΔVL=' + fmt(cyc.deltaVLpp * 1e3, 1) + ' mV） · CH: ' + fmt(los.pCapH, 2) + ' W（单颗 ' + fmt(los.iChPerCap, 2) + ' A，利用率 ' + fmt(los.capHUtil * 100, 0) + '%，ΔVH=' + fmt(cyc.deltaVHpp * 1e3, 1) + ' mV）' }) +
      eqRow('P<sub>line</sub> + P<sub>bus</sub>',
        'I<sub>port,L</sub>²·R<sub>line,L</sub> + I<sub>port,H</sub>²·R<sub>line,H</sub> + I<sub>L,tot</sub>²·R<sub>bus,L</sub> + I<sub>H,tot</sub>²·R<sub>bus,H</sub>',
        fmt(los.pLineL, 2) + ' W + ' + fmt(los.pLineH, 2) + ' W + ' + fmt(los.pBusL, 2) + ' W + ' + fmt(los.pBusH, 2) + ' W',
        fmt((los.pLineTot || 0) + los.pBusTot, 2) + ' W',
        { branch: br, deltaKey: 'lineBusTot', val: (los.pLineTot || 0) + los.pBusTot, unit: 'W', dec: 2, lowerIsBetter: true, note: '接线柱→电容正负线路损耗 P<sub>line</sub>=' + fmt(los.pLineTot || 0, 2) + ' W · 内部铜排/PCB 走线损耗 P<sub>bus</sub>=' + fmt(los.pBusTot, 2) + ' W' }) +
      '<div class="cs-chart-card">' + buildBbCapRippleSvg(cyc, isDark) + '</div></section>';

    // Chapter 8: Total Loss Ledger, Efficiency & 8-Item Audit
    var ledgerItems = [
      { nm: '上管 QH 阵列 (×' + nAct + '相×' + cyc.effH.nPar + '并)', val: los.qhTot, dk: null },
      { nm: '下管 QL 阵列 (×' + nAct + '相×' + cyc.effL.nPar + '并)', val: los.qlTot, dk: null },
      { nm: '储能电感 Lk 磁芯铁损 (×' + nAct + ')', val: los.coreTot, dk: 'coreTot' },
      { nm: '储能电感 Lk 绕组铜损 (×' + nAct + ')', val: los.copperTot, dk: 'copperTot' },
      { nm: '单相采样电阻 Rshunt (×' + nAct + ')', val: los.pShuntTot, dk: 'shuntTot' },
      { nm: '低压/高压电解电容 ESR (CL + CH)', val: los.capTot, dk: 'capTot' },
      { nm: '正负线路阻抗 + 内部铜排母排', val: (los.pLineTot || 0) + los.pBusTot, dk: 'lineBusTot' }
    ];
    var ledgerRows = ledgerItems.map(function (it) {
      var pct = (it.val / Math.max(los.totalLoss, 1e-4)) * 100;
      var dB = it.dk ? deltaBadge(it.dk, it.val, 'W', 2, true, br) : '';
      return '<tr><td>' + it.nm + '</td><td><strong>' + fmt(it.val, 2) + ' W</strong> ' + dB + '</td><td>' + fmt(pct, 1) + '%</td></tr>';
    }).join('');

    var auditRows = audit.checks.map(function (ck) {
      var stCls = ck.status === 'PASS' ? 'cs-badge-pass' : (ck.status === 'WARN' ? 'cs-badge-warn' : 'cs-badge-fail');
      return '<tr><td><strong>' + esc(ck.title) + '</strong></td>' +
        '<td><code>' + esc(ck.formula) + '</code></td>' +
        '<td>' + esc(ck.detail) + '</td>' +
        '<td><span class="' + stCls + '">' + ck.status + '</span></td>' +
        '<td><a href="#cs-ch' + ck.chapter + '" class="cs-jump">第 ' + ck.chapter + ' 章</a></td></tr>';
    }).join('');

    var ch8 = '<section class="cs-chapter" id="cs-ch8">' +
      '<h2 class="cs-ch-title"><span class="cs-ch-num">8</span> 整机损耗总账闭合、效率与 8 项物理守恒审计</h2>' +
      eqRow('P<sub>loss,tot</sub>',
        'P<sub>QH</sub> + P<sub>QL</sub> + P<sub>core</sub> + P<sub>cu</sub> + P<sub>sh</sub> + P<sub>cap</sub> + P<sub>line+bus</sub>',
        fmt(los.qhTot, 2) + ' + ' + fmt(los.qlTot, 2) + ' + ' + fmt(los.coreTot, 2) + ' + ' + fmt(los.copperTot, 2) + ' + ' + fmt(los.pShuntTot, 2) + ' + ' + fmt(los.capTot, 2) + ' + ' + fmt((los.pLineTot || 0) + los.pBusTot, 2) + ' W',
        fmt(los.totalLoss, 2) + ' W',
        { branch: br, deltaKey: 'totalLoss', val: los.totalLoss, unit: 'W', dec: 2, lowerIsBetter: true }) +
      eqRow('η',
        frac('P<sub>out</sub>', 'P<sub>out</sub> + P<sub>loss,tot</sub>'),
        frac(fmt(cyc.pOut, 1) + ' W', fmt(cyc.pOut, 1) + ' W + ' + fmt(los.totalLoss, 2) + ' W'),
        fmt(los.efficiency, 2) + '%',
        { branch: br, deltaKey: 'efficiency', val: los.efficiency, unit: '%', dec: 2, lowerIsBetter: false, note: los.thermal ? ('电-热稳态闭环温度：T<sub>j,H</sub>=' + fmt(los.thermal.tjH, 1) + '°C · T<sub>j,L</sub>=' + fmt(los.thermal.tjL, 1) + '°C · T<sub>L</sub>=' + fmt(los.thermal.tInd, 1) + '°C（环境 ' + fmt(p.tAmb || 40, 0) + '°C）') : ('手动温度设定：T<sub>j,H</sub>=' + fmt(cyc.temps.tjH, 0) + '°C · T<sub>j,L</sub>=' + fmt(cyc.temps.tjL, 0) + '°C · T<sub>L</sub>=' + fmt(cyc.temps.tInd, 0) + '°C') }) +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr><th>子系统损耗项</th><th>整机损耗 (W)</th><th>整机占比</th></tr></thead><tbody>' +
      ledgerRows +
      '<tr class="cs-row-total"><td><strong>整机总损耗 / 效率 (Pin = ' + fmt(los.pIn, 1) + ' W)</strong></td><td><strong>' + fmt(los.totalLoss, 2) + ' W (' + fmt(los.efficiency, 2) + '%)</strong> ' + deltaBadge('totalLoss', los.totalLoss, 'W', 2, true, br) + '</td><td><strong>100.0%</strong></td></tr>' +
      '</tbody></table></div>' +
      '<h3 class="cs-sub-head">★ 8 项物理守恒与量纲防呆独立审计明细</h3>' +
      '<div class="cs-tbl-wrap"><table class="cs-tbl"><thead><tr><th>审计项目</th><th>物理不变量 / 校验判据</th><th>实测数值与残差</th><th>判定</th><th>定位</th></tr></thead><tbody>' +
      auditRows + '</tbody></table></div></section>';

    return auditBanner + ch1 + ch2 + ch3 + ch4 + ch5 + ch6 + ch7 + ch8;
  }

  // ==================== Rendering to In-Page Modal & Dual-Screen Popup ====================

  var TOC_ITEMS = {
    dab: [
      '1. 设计输入与量纲自检',
      '2. 谐振槽与调制工作点',
      '3. 电流波形分段解析',
      '4. 12 管 ZVS 与单管损耗',
      '5. 磁通、Bmax 与铁损',
      '6. Dowell 铜损与谐波',
      '7. 电容 ESR 与 LC 滤波',
      '8. 全周期汇总与审计'
    ],
    buckboost: [
      '1. 设计输入与量纲自检',
      '2. 线阻压降与交错抵消',
      '3. 电感分段与多相叠加',
      '4. QH/QL 死区与损耗',
      '5. 电感偏置磁密与铁损',
      '6. Dowell 铜损与谐波',
      '7. 采样、电容与线阻',
      '8. 总账效率与守恒审计'
    ]
  };

  function getActiveData() {
    if (state.activeSheet === 'buckboost') {
      if (state.bbProvider) return state.bbProvider();
      if (DABCyclo.BBApp && DABCyclo.BBApp.getLiveSnapshot) return DABCyclo.BBApp.getLiveSnapshot();
      return null;
    }
    return state.provider ? state.provider() : null;
  }

  function bindInteractiveButtons(doc) {
    if (!doc) return;
    var swBtns = doc.querySelectorAll('[data-cs-sw]');
    for (var i = 0; i < swBtns.length; i++) {
      swBtns[i].addEventListener('click', function () {
        state.selectedSw = this.getAttribute('data-cs-sw');
        renderAllOpen();
      });
    }
    var bbSwBtns = doc.querySelectorAll('[data-cs-bbsw]');
    for (var bi = 0; bi < bbSwBtns.length; bi++) {
      bbSwBtns[bi].addEventListener('click', function () {
        state.selectedBbSw = this.getAttribute('data-cs-bbsw');
        renderAllOpen();
      });
    }
    var wBtns = doc.querySelectorAll('[data-cs-wind]');
    for (var j = 0; j < wBtns.length; j++) {
      wBtns[j].addEventListener('click', function () {
        state.selectedWinding = this.getAttribute('data-cs-wind');
        renderAllOpen();
      });
    }
  }

  function syncToolbarInDoc(doc, data) {
    if (!doc) return;
    var isBb = state.activeSheet === 'buckboost';
    var root = doc.getElementById('cs-shell');
    if (root) root.setAttribute('data-cs-theme', state.paperTheme);

    var brBtns = doc.querySelectorAll('[data-cs-branch]');
    for (var i = 0; i < brBtns.length; i++) {
      brBtns[i].classList.toggle('active', brBtns[i].getAttribute('data-cs-branch') === state.activeSheet);
    }

    var toc = doc.getElementById('cs-toc-nav');
    if (toc) {
      var list = TOC_ITEMS[isBb ? 'buckboost' : 'dab'];
      var links = toc.querySelectorAll('a');
      for (var ti = 0; ti < links.length && ti < list.length; ti++) {
        links[ti].textContent = list[ti];
      }
    }

    var thWrap = doc.getElementById('cs-theta-wrap');
    if (thWrap) thWrap.style.display = isBb ? 'none' : 'inline-flex';
    var thInp = doc.getElementById('cs-theta-inp');
    if (!isBb && thInp && data && data.cycle && data.cycle.mod) {
      thInp.value = (typeof data.cycle.mod.thetaDeg === 'number' ? data.cycle.mod.thetaDeg : 90).toFixed(1);
    }

    var curBase = getActiveBaseline();
    var btnBase = doc.getElementById('cs-btn-baseline');
    var btnClr = doc.getElementById('cs-btn-clear-base');
    if (btnBase) btnBase.textContent = curBase ? '📌 更新基准 A' : '📌 锁定为基准 A';
    if (btnClr) btnClr.style.display = curBase ? 'inline-flex' : 'none';
    var btnTheme = doc.getElementById('cs-btn-paper-theme');
    if (btnTheme) btnTheme.textContent = state.paperTheme === 'paper' ? '🌙 暗色纸面' : '🌿 护眼暖纸';
    var meta = doc.getElementById('cs-header-meta');
    if (meta && data && data.params) {
      var p = data.params;
      if (isBb && data.sol && data.sol.cycle) {
        var bc = data.sol.cycle;
        meta.textContent = (bc.isBoost ? 'Boost' : 'Buck') + ' ' + bc.nActive + '/' + bc.nPhasesTotal + '相 · ' + fmt(bc.vL, 0) + 'V↔' + fmt(bc.vH, 0) + 'V · ' + fmt(bc.pOut, 0) + 'W · fs=' + fmt(bc.fs / 1e3, 1) + 'kHz';
      } else if (!isBb && data.cycle) {
        meta.textContent = 'Vdc=' + fmt(p.vdc, 0) + 'V · Vac=' + fmt(p.vacRms, 0) + 'V · P=' + fmt(p.pOut, 0) + 'W · fs=' + fmt(data.cycle.fsUsed / 1e3, 1) + 'kHz · θg=' + fmt(data.cycle.mod.thetaDeg || 90, 1) + '°';
      }
    }
  }

  function renderIntoDoc(doc, data) {
    if (!doc) return;
    var bodyEl = doc.getElementById('cs-paper-body');
    if (!bodyEl) return;
    var scroller = doc.getElementById('cs-scroll-area');
    var prevScroll = scroller ? scroller.scrollTop : 0;
    syncToolbarInDoc(doc, data);
    bodyEl.innerHTML = state.activeSheet === 'buckboost' ? buildBbSheetHtml(data) : buildSheetHtml(data);
    bindInteractiveButtons(doc);
    if (scroller) scroller.scrollTop = prevScroll;
  }

  function renderAllOpen() {
    var popOpen = state.popupWin && !state.popupWin.closed;
    if (!state.isModalOpen && !popOpen) return;
    var data = getActiveData();
    if (!data) return;
    if (state.isModalOpen) renderIntoDoc(document, data);
    if (popOpen) {
      try {
        renderIntoDoc(state.popupWin.document, data);
      } catch (e) {
        state.popupWin = null;
      }
    }
  }

  function wireShellToolbar(doc, isPopup) {
    if (!doc) return;
    var bind = function (id, fn) {
      var el = doc.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    var brBtns = doc.querySelectorAll('[data-cs-branch]');
    for (var bi = 0; bi < brBtns.length; bi++) {
      brBtns[bi].addEventListener('click', function () {
        state.activeSheet = this.getAttribute('data-cs-branch') === 'buckboost' ? 'buckboost' : 'dab';
        renderAllOpen();
      });
    }
    bind('cs-btn-close', function () {
      if (isPopup && state.popupWin) state.popupWin.close();
      else closeModal();
    });
    bind('cs-btn-popup', function () { openPopup(); });
    bind('cs-btn-print', function () {
      if (isPopup && state.popupWin) {
        state.popupWin.print();
      } else {
        document.body.classList.add('cs-printing-modal');
        var cleanup = function () {
          document.body.classList.remove('cs-printing-modal');
          global.removeEventListener('afterprint', cleanup);
        };
        global.addEventListener('afterprint', cleanup);
        global.print();
        setTimeout(cleanup, 1200);
      }
    });
    bind('cs-btn-paper-theme', function () {
      state.paperTheme = state.paperTheme === 'paper' ? 'dark' : 'paper';
      renderAllOpen();
    });
    bind('cs-btn-baseline', function () { lockBaseline(); });
    bind('cs-btn-clear-base', function () { clearBaseline(); });

    var thInp = doc.getElementById('cs-theta-inp');
    if (thInp) {
      thInp.addEventListener('change', function () {
        var v = parseFloat(this.value);
        if (!isFinite(v) || !state.provider) return;
        var ctx = state.provider();
        if (ctx && ctx.setTheta) ctx.setTheta(v);
      });
    }
    bind('cs-btn-theta-prev', function () {
      var ctx = state.provider && state.provider();
      if (ctx && ctx.stepTheta) ctx.stepTheta(-10);
    });
    bind('cs-btn-theta-next', function () {
      var ctx = state.provider && state.provider();
      if (ctx && ctx.stepTheta) ctx.stepTheta(10);
    });
  }

  function buildShellInnerHtml(isPopup) {
    return '<div class="cs-shell" id="cs-shell" data-cs-theme="' + state.paperTheme + '">' +
      '<div class="cs-topbar">' +
        '<div class="cs-topbar-left">' +
          '<span class="cs-logo">📐 工程计算书</span>' +
          '<div class="cs-branch-switch">' +
            '<button type="button" class="cs-br-btn' + (state.activeSheet === 'dab' ? ' active' : '') + '" data-cs-branch="dab">DAB 周波</button>' +
            '<button type="button" class="cs-br-btn' + (state.activeSheet === 'buckboost' ? ' active' : '') + '" data-cs-branch="buckboost">Buck/Boost</button>' +
          '</div>' +
          '<span class="cs-meta" id="cs-header-meta">实时 Mathcad 白盒推导视图</span>' +
        '</div>' +
        '<div class="cs-topbar-right">' +
          '<div class="cs-theta-ctrl" id="cs-theta-wrap" title="切换单周期详细推导的电网相角 θg">' +
            '<button type="button" class="cs-tbtn" id="cs-btn-theta-prev">◀</button>' +
            '<span>θg</span><input type="number" id="cs-theta-inp" class="cs-theta-inp" min="0" max="360" step="5" value="90"><span>°</span>' +
            '<button type="button" class="cs-tbtn" id="cs-btn-theta-next">▶</button>' +
          '</div>' +
          '<button type="button" class="cs-tbtn" id="cs-btn-baseline">📌 锁定为基准 A</button>' +
          '<button type="button" class="cs-tbtn" id="cs-btn-clear-base" style="display:none;">清除基准</button>' +
          '<button type="button" class="cs-tbtn" id="cs-btn-paper-theme">🌙 暗色纸面</button>' +
          (!isPopup ? '<button type="button" class="cs-tbtn cs-tbtn-accent" id="cs-btn-popup" title="弹出独立浏览器窗口拖到副屏，与主界面实时联动">↗ 弹出副屏窗</button>' : '<span class="cs-live-dot">● 实时联动中</span>') +
          '<button type="button" class="cs-tbtn" id="cs-btn-print">🖨 打印 / PDF</button>' +
          '<button type="button" class="cs-tbtn cs-tbtn-close" id="cs-btn-close">' + (isPopup ? '关闭窗口' : '✕ 关闭') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="cs-main-layout">' +
        '<nav class="cs-toc" id="cs-toc-nav">' +
          '<div class="cs-toc-title">计算书章节目录</div>' +
          '<a href="#cs-ch1">1. 设计输入与量纲自检</a>' +
          '<a href="#cs-ch2">2. 谐振槽与调制工作点</a>' +
          '<a href="#cs-ch3">3. 电流波形分段解析</a>' +
          '<a href="#cs-ch4">4. 12 管 ZVS 与单管损耗</a>' +
          '<a href="#cs-ch5">5. 磁通、Bmax 与铁损</a>' +
          '<a href="#cs-ch6">6. Dowell 铜损与谐波</a>' +
          '<a href="#cs-ch7">7. 电容 ESR 与 LC 滤波</a>' +
          '<a href="#cs-ch8">8. 全周期汇总与审计</a>' +
        '</nav>' +
        '<div class="cs-scroll-area" id="cs-scroll-area">' +
          '<div class="cs-paper" id="cs-paper-body"></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function extractCsStylesText() {
    var css = '';
    try {
      var sheets = document.styleSheets;
      for (var i = 0; i < sheets.length; i++) {
        var rules;
        try { rules = sheets[i].cssRules; } catch (e) { continue; }
        if (!rules) continue;
        for (var j = 0; j < rules.length; j++) {
          var txt = rules[j].cssText || '';
          if (txt.indexOf('.cs-') >= 0 || txt.indexOf('@media print') >= 0) {
            css += txt + '\n';
          }
        }
      }
    } catch (e2) {}
    return css;
  }

  function openModal(branchOverride) {
    if (branchOverride === 'buckboost' || branchOverride === 'dab') {
      state.activeSheet = branchOverride;
    } else if (DABCyclo.activeBranch === 'buckboost') {
      state.activeSheet = 'buckboost';
    } else {
      state.activeSheet = 'dab';
    }
    var bd = document.getElementById('calc-sheet-modal');
    if (!bd) return;
    if (!bd.querySelector('#cs-shell')) {
      bd.innerHTML = buildShellInnerHtml(false);
      wireShellToolbar(document, false);
    }
    bd.classList.remove('hidden');
    state.isModalOpen = true;
    renderAllOpen();
  }

  function closeModal() {
    var bd = document.getElementById('calc-sheet-modal');
    if (bd) bd.classList.add('hidden');
    state.isModalOpen = false;
  }

  function openPopup() {
    if (state.popupWin && !state.popupWin.closed) {
      state.popupWin.focus();
      renderAllOpen();
      return;
    }
    var pop = global.open('', 'dab_mathcad_calc_sheet', 'width=1280,height=920,resizable=yes,scrollbars=yes');
    if (!pop) {
      if (DABCyclo.showToast) DABCyclo.showToast('浏览器拦截了弹出窗口，请允许弹窗或直接使用页内计算书', true);
      return;
    }
    var cssText = extractCsStylesText();
    pop.document.open();
    pop.document.write(
      '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">' +
      '<title>电力电子工程计算书 (DAB / Buck-Boost Mathcad 实时联动)</title>' +
      '<style>html,body{margin:0;padding:0;height:100%;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;}' +
      cssText + '</style></head><body>' +
      buildShellInnerHtml(true) +
      '</body></html>'
    );
    pop.document.close();
    state.popupWin = pop;
    wireShellToolbar(pop.document, true);
    pop.addEventListener('beforeunload', function () { state.popupWin = null; });
    closeModal();
    renderAllOpen();
    if (DABCyclo.showToast) DABCyclo.showToast('已弹出副屏工程计算书窗口，主界面调参将实时同步');
  }

  function lockBaseline() {
    var data = getActiveData();
    if (!data || !data.params) return;
    var br = state.activeSheet;
    if (br === 'buckboost') {
      if (!data.sol || !data.sol.cycle) return;
      var bc = data.sol.cycle;
      state.baselines.buckboost = {
        label: (bc.isBoost ? 'Boost' : 'Buck') + ' ' + bc.nActive + '相, fs=' + fmt(bc.fs / 1e3, 0) + 'kHz, L=' + fmt(bc.L * 1e6, 1) + 'µH',
        capturedAt: new Date().toLocaleTimeString(),
        metrics: extractBbBaselineMetrics(data)
      };
    } else {
      if (!data.cycle) return;
      var p = data.params;
      state.baselines.dab = {
        label: 'fs=' + fmt(data.cycle.fsUsed / 1e3, 0) + 'kHz, Lr=' + fmt(p.lr * 1e6, 0) + 'µH, θ=' + fmt(data.cycle.mod.thetaDeg || 90, 0) + '°',
        capturedAt: new Date().toLocaleTimeString(),
        metrics: extractBaselineMetrics(data)
      };
    }
    renderAllOpen();
    if (DABCyclo.showToast) DABCyclo.showToast('已锁定当前工况为基准 A，调整主界面参数即可查看 Δ 变化');
  }

  function clearBaseline() {
    state.baselines[state.activeSheet] = null;
    renderAllOpen();
  }

  function notifyUpdate(sourceBranch) {
    var popOpen = state.popupWin && !state.popupWin.closed;
    if (!state.isModalOpen && !popOpen) return;
    if (sourceBranch && (sourceBranch === 'dab' || sourceBranch === 'buckboost') && sourceBranch !== state.activeSheet) {
      // If user switches main branch while popup is open, auto-follow on explicit branch switch or ignore background recomputes
      return;
    }
    if (state.rafPending) return;
    state.rafPending = true;
    var raf = global.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
    raf(function () {
      state.rafPending = false;
      renderAllOpen();
    });
  }

  function syncBranchFollow(branch) {
    if (branch === 'dab' || branch === 'buckboost') {
      state.activeSheet = branch;
      notifyUpdate();
    }
  }

  function init(providerFn) {
    state.provider = providerFn;
    var btnOpen = document.getElementById('btn-calc-sheet');
    if (btnOpen) {
      btnOpen.addEventListener('click', function () {
        var target = DABCyclo.activeBranch === 'buckboost' ? 'buckboost' : 'dab';
        if (DABCyclo.activeBranch && DABCyclo.activeBranch !== 'dab' && DABCyclo.activeBranch !== 'buckboost') {
          if (DABCyclo.showToast) DABCyclo.showToast('工程计算书支持 DAB 与 Buck/Boost，可在顶部切换');
        }
        openModal(target);
      });
    }
    var bd = document.getElementById('calc-sheet-modal');
    if (bd) {
      bd.addEventListener('click', function (e) {
        if (e.target === bd) closeModal();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.isModalOpen) closeModal();
    });
  }

  function registerBBProvider(fn) {
    state.bbProvider = fn;
  }

  DABCyclo.CalcSheet = {
    init: init,
    registerBBProvider: registerBBProvider,
    openModal: openModal,
    closeModal: closeModal,
    openPopup: openPopup,
    lockBaseline: lockBaseline,
    clearBaseline: clearBaseline,
    notifyUpdate: notifyUpdate,
    syncBranchFollow: syncBranchFollow,
    buildSheetHtml: buildSheetHtml,
    buildBbSheetHtml: buildBbSheetHtml,
    extractBaselineMetrics: extractBaselineMetrics,
    extractBbBaselineMetrics: extractBbBaselineMetrics,
    setActiveSheet: function (br) { state.activeSheet = br === 'buckboost' ? 'buckboost' : 'dab'; },
    setSelectedSw: function (sw) { state.selectedSw = sw; },
    setSelectedBbSw: function (sw) { state.selectedBbSw = sw === 'QL' ? 'QL' : 'QH'; },
    setSelectedWinding: function (w) { state.selectedWinding = w; }
  };
})(window);
