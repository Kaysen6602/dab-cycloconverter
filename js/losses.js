(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var expandedKeys = {};

  function setupChartCanvas(canvas) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 280);
    var h = Math.max(rect.height, 210);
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
      text: isLight ? '#525c55' : '#94a3b8',
      textStrong: isLight ? '#262c28' : '#f1f5f9',
      track: isLight ? '#dedad0' : '#1e293b'
    };
  }

  function statusBadgeHtml(status, zvsMeta) {
    if (zvsMeta && typeof zvsMeta.zvsPct === 'number') {
      if (zvsMeta.lineOnPct > 80) return '<span class="badge badge-line">工频常通 ' + zvsMeta.lineOnPct.toFixed(0) + '%</span>';
      if (zvsMeta.offIdlePct > 80) return '<span class="badge badge-off">常断</span>';
      if (status === 'ZVS') return '<span class="badge badge-zvs">ZVS ' + zvsMeta.zvsPct.toFixed(0) + '%</span>';
      if (status === 'PARTIAL_ZVS') return '<span class="badge badge-pzvs">ZVS ' + zvsMeta.zvsPct.toFixed(0) + '% / 准' + (zvsMeta.pZvsPct || 0).toFixed(0) + '%</span>';
      return '<span class="badge badge-hard">硬开 ' + (zvsMeta.hardPct || 0).toFixed(0) + '% (ZVS ' + zvsMeta.zvsPct.toFixed(0) + '%)</span>';
    }
    if (status === 'ZVS') return '<span class="badge badge-zvs">ZVS 软开通</span>';
    if (status === 'PARTIAL_ZVS') return '<span class="badge badge-pzvs">准 ZVS</span>';
    if (status === 'LINE_ON') return '<span class="badge badge-line">工频常通</span>';
    if (status === 'OFF_IDLE') return '<span class="badge badge-off">常断</span>';
    return '<span class="badge badge-hard">硬开通</span>';
  }

  function shortStatusTxt(st) {
    if (st === 'ZVS') return 'ZVS';
    if (st === 'PARTIAL_ZVS') return '准ZVS';
    if (st === 'LINE_ON') return '常通';
    if (st === 'OFF_IDLE') return '常断';
    return '硬开';
  }

  function buildAngleTableHtml(title, headers, rows, footerCells) {
    if (!rows || !rows.length) return '';
    var h = '<div class="mini-harm-wrap"><div class="mini-harm-title">' + title + '</div>';
    h += '<table class="mini-harm-table"><thead><tr>' + headers.map(function (t) { return '<th>' + t + '</th>'; }).join('') + '</tr></thead><tbody>';
    for (var i = 0; i < rows.length; i++) {
      h += '<tr>' + rows[i].map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
    }
    h += '</tbody>';
    if (footerCells && footerCells.length) {
      h += '<tfoot><tr>' + footerCells.map(function (c) { return '<td><strong>' + c + '</strong></td>'; }).join('') + '</tr></tfoot>';
    }
    h += '</table></div>';
    return h;
  }

  function wireTypeLabel(wt) {
    if (wt === 'flat') return '扁铜线 (平绕)';
    if (wt === 'edge') return '立绕扁铜线';
    if (wt === 'litz') return '利兹线';
    if (wt === 'pcb') return 'PCB铜箔';
    return '圆铜线';
  }

  function fmtInd(H) {
    return H >= 1e-3 ? (H * 1e3).toFixed(2) + ' mH' : (H * 1e6).toFixed(1) + ' µH';
  }

  function fmtCap(F) {
    return F >= 1e-6 ? (F * 1e6).toFixed(1) + ' µF' : (F * 1e9).toFixed(1) + ' nF';
  }

  function fmtRes(ohm) {
    var m = ohm * 1000;
    return m < 10 ? m.toFixed(2) + ' mΩ' : m.toFixed(1) + ' mΩ';
  }

  function toggleRow(key) {
    expandedKeys[key] = !expandedKeys[key];
  }

  function setAllExpanded(flag) {
    var keys = ['S1', 'S2', 'S3', 'S4', 'Q1a', 'Q1b', 'Q2a', 'Q2b', 'Q3a', 'Q3b', 'Q4a', 'Q4b',
      'mag_tr_core', 'mag_tr_pri', 'mag_tr_sec',
      'mag_tr2_core', 'mag_tr2_pri', 'mag_tr2_sec',
      'mag_tr_shared', 'mag_lr_tr_shared',
      'mag_lr_core', 'mag_lr_cu',
      'cap_cdc', 'cap_cr', 'cap_cac', 'cap_bus_pri', 'flt_lf1', 'flt_cf1', 'flt_lf2', 'flt_cf2'];
    for (var i = 0; i < keys.length; i++) {
      if (flag) expandedKeys[keys[i]] = true;
      else delete expandedKeys[keys[i]];
    }
  }

  function renderDonutChart(canvas, lossData) {
    var setup = setupChartCanvas(canvas);
    if (!setup || !lossData) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();

    ctx.clearRect(0, 0, W, H);
    var p = lossData.passives;
    var L = T.isLight;
    var segments = [
      { label: '原边 MOS (4管)', value: lossData.priSum.total, color: L ? '#1d6f8a' : '#0ea5e9' },
      { label: '副边 MOS (8管)', value: lossData.secSum.total, color: L ? '#227a56' : '#10b981' },
      { label: '磁件 (Tr+Lr)', value: p.magTotal, color: L ? '#b86812' : '#f59e0b' },
      { label: '电容+铜排 (Cdc/Cr/Cac/Bus)', value: p.capTotal + (p.busPriLoss || 0), color: L ? '#6b4fa1' : '#a855f7' },
      { label: '两级 LC 滤波', value: p.filterTotal, color: L ? '#6b746d' : '#64748b' }
    ];

    var total = Math.max(lossData.totalLoss, 1e-4);
    var cx = Math.min(W * 0.28, 114);
    var cy = H * 0.5;
    var rOuter = Math.min(cx - 12, H * 0.42, 84);
    var rInner = rOuter * 0.62;

    var angle = -Math.PI / 2;
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      var slice = (seg.value / total) * Math.PI * 2;
      if (slice > 0.002) {
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, angle, angle + slice);
        ctx.arc(cx, cy, rInner, angle + slice, angle, true);
        ctx.closePath();
        ctx.fillStyle = seg.color;
        ctx.fill();
        angle += slice;
      }
    }

    ctx.fillStyle = T.textStrong;
    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lossData.efficiency.toFixed(2) + '%', cx, cy - 8);

    ctx.fillStyle = T.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('总损 ' + lossData.totalLoss.toFixed(1) + ' W', cx, cy + 12);

    var lx = cx + rOuter + 22;
    var lyStart = cy - ((segments.length - 1) * 28) / 2;
    for (i = 0; i < segments.length; i++) {
      var s = segments[i];
      var ly = lyStart + i * 28;
      var pct = (s.value / total) * 100;
      ctx.fillStyle = s.color;
      ctx.fillRect(lx, ly - 5, 10, 10);

      ctx.fillStyle = T.textStrong;
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.label, lx + 16, ly);

      ctx.fillStyle = T.text;
      ctx.font = '11.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(s.value.toFixed(2) + ' W (' + pct.toFixed(1) + '%)', W - 10, ly);
    }
  }

  function renderMechanismChart(canvas, lossData) {
    var setup = setupChartCanvas(canvas);
    if (!setup || !lossData) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();

    ctx.clearRect(0, 0, W, H);
    var m = lossData.mechanisms;
    var L = T.isLight;
    var items = [
      { label: 'MOS 沟道导通损耗', value: m.mosCond, color: L ? '#227a56' : '#10b981' },
      { label: 'MOS 开通 (Overlap+Coss+Qrr)', value: m.mosOn, color: L ? '#b83b4e' : '#f43f5e' },
      { label: 'MOS 关断损耗 (容性缓冲)', value: m.mosOff, color: L ? '#1d6f8a' : '#38bdf8' },
      { label: '死区体二极管导通损耗', value: m.mosDiode, color: L ? '#c2571a' : '#f97316' },
      { label: '磁芯铁损 (iGSE 波形积分)', value: m.coreLoss, color: L ? '#b86812' : '#f59e0b' },
      { label: '磁件绕组铜损 (含FR(h))', value: m.copperLoss, color: L ? '#9a7014' : '#eab308' },
      { label: '电容 ESR + 40V铜排 Rbus', value: m.capEsr + (m.busLoss || 0), color: L ? '#6b4fa1' : '#a855f7' },
      { label: '两级LC滤波 + 门极驱动', value: m.filterLoss + m.gateLoss, color: L ? '#6b746d' : '#64748b' }
    ];

    var total = Math.max(lossData.totalLoss, 1e-4);
    var maxItem = 1e-4;
    for (var i = 0; i < items.length; i++) {
      if (items[i].value > maxItem) maxItem = items[i].value;
    }

    var labelW = 186;
    var valW = 104;
    var barMaxW = Math.max(W - labelW - valW - 14, 60);
    var rowH = (H - 12) / items.length;

    for (i = 0; i < items.length; i++) {
      var it = items[i];
      var y = 6 + i * rowH;
      var barH = Math.min(rowH - 8, 13);
      var barY = y + (rowH - barH) / 2;

      ctx.fillStyle = T.textStrong;
      ctx.font = '11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label, 8, barY + barH / 2);

      ctx.fillStyle = T.track;
      ctx.fillRect(labelW, barY, barMaxW, barH);

      var bw = (it.value / maxItem) * barMaxW;
      ctx.fillStyle = it.color;
      ctx.fillRect(labelW, barY, Math.max(bw, it.value > 0.005 ? 2 : 0), barH);

      var pct = (it.value / total) * 100;
      ctx.fillStyle = T.text;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(it.value.toFixed(2) + 'W (' + pct.toFixed(1) + '%)', W - 8, barY + barH / 2);
    }
  }

  function renderSummaryStrip(lossData) {
    var strip = document.getElementById('loss-cat-strip');
    if (!strip || !lossData) return;
    var p = lossData.passives;
    var tot = Math.max(lossData.totalLoss, 1e-4);
    var mosTot = lossData.priSum.total + lossData.secSum.total;
    var card = function (title, val, sub, cls) {
      return '<div class="loss-cat-card ' + cls + '">' +
        '<div class="loss-cat-title">' + title + '</div>' +
        '<div class="loss-cat-val">' + val.toFixed(2) + ' W <span class="loss-cat-pct">(' + ((val / tot) * 100).toFixed(1) + '%)</span></div>' +
        '<div class="loss-cat-sub">' + sub + '</div></div>';
    };
    var magLbl = lossData.isIpos ? '② 磁件铁损+铜损 (T1+T2+Lr)' : '② 磁件铁损+铜损 (Tr+Lr)';
    strip.innerHTML =
      card('① MOSFET 开关损耗 (12管)', mosTot, '原边4管 ' + lossData.priSum.total.toFixed(1) + 'W · 副边8管 ' + lossData.secSum.total.toFixed(1) + 'W', 'cat-mos') +
      card(magLbl, p.magTotal, '铁损 ' + (p.trCore + p.lrCore).toFixed(1) + 'W · 铜损 ' + (p.trCopper + p.lrCopper).toFixed(1) + 'W', 'cat-mag') +
      card('③ 电容与40V铜排损耗', p.capTotal + (p.busPriLoss || 0), 'Cdc ' + p.cdcEsr.toFixed(1) + ' · Cr ' + p.crEsr.toFixed(1) + ' · Cac ' + p.cacEsr.toFixed(1) + ' · Bus ' + (p.busPriLoss || 0).toFixed(1) + 'W', 'cat-cap') +
      card('④ 两级 LC 滤波损耗', p.filterTotal, 'Lf1+Cf1 ' + (p.lf1Loss + p.cf1Loss).toFixed(2) + 'W · Lf2+Cf2 ' + (p.lf2Loss + p.cf2Loss).toFixed(2) + 'W', 'cat-flt');
  }

  function stepCard(title, formula, value) {
    return '<div class="calc-step"><div class="calc-step-title">' + title + '</div>' +
      '<div class="calc-formula">' + formula + '</div>' +
      '<div class="calc-val">' + value + '</div></div>';
  }

  function buildMosDrawerHtml(nm, d, isLineAvg) {
    var det = d.detail;
    if (!det) return '<div class="calc-note">暂无单管明细快照</div>';
    var nSteps = det.numSteps || 36;
    var avgNote = isLineAvg
      ? '<div class="calc-note">※ 完整工频周期积分平均 (0°–360° 共 ' + nSteps + ' 个相角)：P̄ = (1/' + nSteps + ') ∑ P(θk)；以下电流/残压/损耗均为全工频周期等效值，公式精确闭合。</div>'
      : '';

    var nPar = det.nPar || d.nPar || 1;
    var rds1 = (det.rdsTj || 0) * nPar;
    var sCond = stepCard(
      '1. 沟道导通损耗 P̄cond (' + nPar + ' 管并联 · 全周期 RMS)',
      'Rds,1(' + det.tj.toFixed(0) + '°C)=' + (rds1 * 1000).toFixed(2) + 'mΩ → Rds,eq=' + (det.rdsTj * 1000).toFixed(2) + 'mΩ · Ich,rms,line = √[(1/' + nSteps + ')∑Ich²·bd]',
      '(' + det.iChRms.toFixed(2) + ' A)² × ' + (det.rdsTj * 1000).toFixed(2) + ' mΩ = <strong>' + d.cond.toFixed(3) + ' W</strong> (单管 ' + (d.cond / nPar).toFixed(2) + 'W)'
    );

    var qReqNc = (det.qReqAvg !== undefined ? det.qReqAvg : (det.qReq || 0)) * 1e9;
    var qDelNc = (det.qDelAvg !== undefined ? det.qDelAvg : (det.qDel || 0)) * 1e9;
    var vdsOnAvg = det.vdsAtOnAvg !== undefined ? det.vdsAtOnAvg : (det.vdsAtOn || 0);
    var vdsOnMax = det.vdsAtOnMax !== undefined ? det.vdsAtOnMax : vdsOnAvg;
    var rebTag = (det.reboundCount || 0) > 0 ? (' ⚠' + det.reboundCount + '相角回弹') : '';
    var zRatioTxt = isLineAvg && typeof det.zvsPct === 'number'
      ? ('ZVS ' + det.zvsPct.toFixed(0) + '% · 准ZVS ' + (det.pZvsPct || 0).toFixed(0) + '% · 硬开 ' + (det.hardPct || 0).toFixed(0) + '% · 常通 ' + (det.lineOnPct || 0).toFixed(0) + '%')
      : shortStatusTxt(d.status);

    var sOn = stepCard(
      '2. 开通损耗 P̄on (双判据 Coss(V) · 全周期均值)',
      zRatioTxt + rebTag + ' · Vds(ton)均=' + vdsOnAvg.toFixed(1) + 'V / 峰=' + vdsOnMax.toFixed(1) + 'V',
      'Vsw,pk=' + (det.vSwMax || det.vSw).toFixed(1) + 'V, Qdel/Qreq=' + qDelNc.toFixed(0) + '/' + qReqNc.toFixed(0) + 'nC → <strong>P̄on=' + d.on.toFixed(3) + ' W</strong>'
    );

    var sOff = stepCard(
      '3. 关断损耗 P̄off (能量等效 Co(er) · 全周期均值)',
      'Īoff=' + (det.iOffAvg !== undefined ? det.iOffAvg : det.iOff).toFixed(2) + 'A · min(Esnub, Elin) × fs',
      'Ēsnub=' + (det.eSnub * 1e6).toFixed(2) + 'µJ, Ēlin=' + (det.eLinear * 1e6).toFixed(2) + 'µJ → <strong>P̄off=' + d.off.toFixed(3) + ' W</strong>'
    );

    var sDiode = stepCard(
      '4. 死区体二极管损耗 P̄diode (全周期闭合)',
      'Vf·Īdi,line + Rd,eff·Idi,rms,line² (Vf=' + det.vf.toFixed(2) + 'V, Rd,eff=' + (det.rd * 1000).toFixed(1) + 'mΩ)',
      'Īdi=' + det.iDiodeAvg.toFixed(3) + 'A, Idi,rms=' + det.iDiodeRms.toFixed(2) + 'A → <strong>P̄di=' + d.diode.toFixed(3) + ' W</strong>'
    );

    var sGate = stepCard(
      '5. 门极驱动损耗 P̄gate (' + nPar + ' 管合计)',
      'Npar×Qg1 × Vgs × f̄_drive (f̄=' + (det.fSwUsed >= 1000 ? (det.fSwUsed / 1000).toFixed(1) + 'kHz' : det.fSwUsed.toFixed(0) + 'Hz') + ')',
      (det.qg * 1e9).toFixed(1) + ' nC × ' + det.vgs.toFixed(1) + ' V × f̄ → <strong>P̄gate=' + d.gate.toFixed(4) + ' W</strong> (单管总耗 ' + (d.total / nPar).toFixed(2) + 'W)'
    );

    var tbl = '';
    if (isLineAvg && det.angleSamples && det.angleSamples.length) {
      var rows = det.angleSamples.map(function (sp) {
        return [
          sp.theta.toFixed(0) + '°',
          (sp.vac >= 0 ? '+' : '') + sp.vac.toFixed(0) + 'V',
          sp.iRms.toFixed(2) + 'A',
          shortStatusTxt(sp.status),
          sp.cond.toFixed(2),
          sp.on.toFixed(2),
          sp.off.toFixed(2),
          sp.diode.toFixed(2),
          sp.total.toFixed(2)
        ];
      });
      tbl = buildAngleTableHtml(
        nm + ' 完整工频周期抽样明细 (12/36 相角代表点，单位: W)',
        ['相角 θg', '网压 vac', 'Irms', '状态', 'Pcond', 'Pon', 'Poff', 'Pdiode', 'Ptot'],
        rows,
        ['36相角均值', '0°–360°', (det.iRmsLine || det.iChRms).toFixed(2) + 'A', shortStatusTxt(d.status), d.cond.toFixed(2), d.on.toFixed(2), d.off.toFixed(2), d.diode.toFixed(2), d.total.toFixed(2) + 'W']
      );
    }

    return avgNote + '<div class="calc-grid">' + sCond + sOn + sOff + sDiode + sGate + '</div>' + tbl;
  }

  function buildCoreDrawerHtml(info, titlePrefix, isLineAvg, lossVal) {
    if (!info) return '';
    var nSteps = info.numSteps || 36;
    var avgNote = isLineAvg
      ? '<div class="calc-note">※ 完整工频周期 iGSE 积分均值 (0°–360° 共 ' + nSteps + ' 个相角)：P̄core = (1/' + nSteps + ') ∑ Pcore(θk) = ' + lossVal.toFixed(2) + ' W。</div>'
      : '';
    var modelTag = info.coreModelName ? ('型号 <strong>' + info.coreModelName + '</strong> · ') : '';
    var tCoreVal = (typeof info.tCore === 'number') ? info.tCore : 90;
    var fTempVal = (typeof info.fTemp === 'number') ? info.fTemp : 1.0;
    var bsatShow = (typeof info.bsatEff === 'number') ? info.bsatEff : info.bsat;
    var matTag = info.matLabel ? ('材料 <strong>' + info.matLabel + '</strong> (Tcore=' + tCoreVal.toFixed(0) + '°C, Bsat(T)=' + bsatShow.toFixed(2) + 'T) · ') : '';
    var warnTag = info.satWarn ? ' <span class="badge badge-hard">⚠ 峰值接近饱和 (&gt;0.85·Bsat)</span>' : '';
    var veNote = (typeof info.veFull === 'number' && info.ve < info.veFull * 0.999)
      ? ('Ve=' + (info.ve * 1e9).toFixed(0) + 'mm³ (独立腿, 总Ve=' + (info.veFull * 1e9).toFixed(0) + 'mm³)')
      : ('Ve=' + (info.ve * 1e9).toFixed(0) + 'mm³');
    var bPkMax = typeof info.bPkMax === 'number' ? info.bPkMax : info.bPk;
    var dBMax = typeof info.deltaBMax === 'number' ? info.deltaBMax : info.deltaB;

    var tbl = '';
    if (isLineAvg && info.angleSamples && info.angleSamples.length) {
      var rows = info.angleSamples.map(function (sp) {
        return [
          sp.theta.toFixed(0) + '°',
          (sp.vac >= 0 ? '+' : '') + sp.vac.toFixed(0) + 'V',
          (sp.deltaB * 1000).toFixed(1) + 'mT',
          (sp.bPk * 1000).toFixed(1) + 'mT',
          sp.pCore.toFixed(2)
        ];
      });
      tbl = buildAngleTableHtml(
        titlePrefix + ' 工频周期铁损抽样明细 (12/36 相角)',
        ['相角 θg', '网压 vac', 'ΔB(θg)', 'Bpk(θg)', 'Pcore (W)'],
        rows,
        ['36相角均值 / 峰值', '0°–360°', '均 ' + (info.deltaB * 1000).toFixed(1) + 'mT', '峰 ' + (bPkMax * 1000).toFixed(1) + 'mT', info.pCore.toFixed(2) + 'W']
      );
    }

    return avgNote + '<div class="calc-grid">' +
      stepCard('1. 磁芯材料与有效体积', modelTag + matTag + 'Ae=' + (info.ae * 1e6).toFixed(0) + 'mm², ' + veNote + ', Le=' + (info.le * 1000).toFixed(1) + 'mm, N=' + info.turns + 'T',
        'Steinmetz: k=' + info.steinK.toFixed(1) + ', α=' + info.steinAlpha.toFixed(2) + ', β=' + info.steinBeta.toFixed(2)) +
      stepCard('2. 全工频周期磁密应力', titlePrefix + ' → 全周期均 ΔB_avg / 峰 Bpk,max' + warnTag,
        'ΔB_avg=' + (info.deltaB * 1000).toFixed(1) + 'mT (峰 ' + (dBMax * 1000).toFixed(1) + 'mT) · <strong>Bpk,max=' + (bPkMax * 1000).toFixed(1) + 'mT</strong>') +
      stepCard('3. 改进型 iGSE 铁损积分', 'ki = 1000·k / [(2π·1000)^α · 2^(β−α) · Iα] = ' + info.ki.toFixed(4) + ' · fT(' + tCoreVal.toFixed(0) + '°C)=' + fTempVal.toFixed(3),
        'P̄core = (1/' + nSteps + ')∑ fT·Ve·⟨ki·|dB/dt|^α·ΔB^(β−α)⟩ = <strong>' + info.pCore.toFixed(2) + ' W</strong> (GSE参考: ' + info.pGse.toFixed(2) + ' W)') +
      '</div>' + tbl;
  }

  function buildSharedCoreDrawerHtml(info, labelA, labelB, isLineAvg, lossVal) {
    if (!info) return '';
    var nSteps = info.numSteps || 36;
    var avgNote = isLineAvg
      ? '<div class="calc-note">※ 完整工频周期共用磁柱磁通矢量叠加 iGSE 均值 (0°–360° 共 ' + nSteps + ' 相角)：P̄core,sh = ' + lossVal.toFixed(2) + ' W。</div>'
      : '';
    var signSym = info.pol === 'additive' ? '+' : '−';
    var polTxt = info.pol === 'additive' ? '同向叠磁 (+)' : '反向消磁 (−)';
    var k1 = typeof info.k1 === 'number' ? info.k1 : 1.0;
    var k2 = typeof info.k2 === 'number' ? info.k2 : 1.0;
    var kLr = (labelB !== 'Lr' && typeof info.kLr === 'number') ? info.kLr : 0;
    var lrSignSym = (info.polLr === 'additive') ? '+' : '−';
    var supFormula = k1.toFixed(2) + '·Φ_' + labelA + '(t) ' + signSym + ' ' + k2.toFixed(2) + '·Φ_' + labelB + '(t)' + (kLr > 0.001 ? (' ' + lrSignSym + ' ' + kLr.toFixed(2) + '·Φ_Lr(t)') : '');
    var warnTag = info.satWarn ? ' <span class="badge badge-hard">⚠ 峰值接近饱和</span>' : '';
    var cancelTxt = info.cancelPct >= 0
      ? ('消磁率 <strong>' + info.cancelPct.toFixed(1) + '%</strong>')
      : ('叠加增强 <strong>+' + Math.abs(info.cancelPct).toFixed(1) + '%</strong>');
    var p1Pk = info.phi1PkMax !== undefined ? info.phi1PkMax : (info.phi1Pk || 0);
    var p2Pk = info.phi2PkMax !== undefined ? info.phi2PkMax : (info.phi2Pk || 0);
    var psPk = info.phiShPkMax !== undefined ? info.phiShPkMax : (info.phiShPk || 0);
    var bPkMax = typeof info.bPkMax === 'number' ? info.bPkMax : info.bPk;
    var bEnvShow = typeof info.bEnvMax === 'number' ? info.bEnvMax : (typeof info.bEnv === 'number' ? info.bEnv : bPkMax);
    var bsatShow = typeof info.bsatEff === 'number' ? info.bsatEff : (info.bsat || 0.40);

    var tbl = '';
    if (isLineAvg && info.angleSamples && info.angleSamples.length) {
      var rows = info.angleSamples.map(function (sp) {
        return [
          sp.theta.toFixed(0) + '°',
          (sp.vac >= 0 ? '+' : '') + sp.vac.toFixed(0) + 'V',
          (sp.deltaB * 1000).toFixed(1) + 'mT',
          (sp.bPk * 1000).toFixed(1) + 'mT',
          sp.pCore.toFixed(2)
        ];
      });
      tbl = buildAngleTableHtml(
        labelA + '/' + labelB + ' 共用磁柱工频周期铁损抽样明细 (12/36 相角)',
        ['相角 θg', '网压 vac', 'ΔBsh(θg)', 'Bpk,sh(θg)', 'Pcore,sh (W)'],
        rows,
        ['36相角均值 / 峰值', '0°–360°', '均 ' + (info.deltaB * 1000).toFixed(1) + 'mT', '峰 ' + (bPkMax * 1000).toFixed(1) + 'mT', info.pCore.toFixed(2) + 'W']
      );
    }

    return avgNote + '<div class="calc-grid">' +
      stepCard('1. 共用磁柱几何与体积归属', '极性: ' + polTxt + ' · Ae,sh=' + (info.ae * 1e6).toFixed(0) + 'mm², Ve,sh=' + (info.ve * 1e9).toFixed(0) + 'mm³',
        '从 ' + labelA + ' 划拨 ' + ((info.veFromA || 0) * 1e9).toFixed(0) + 'mm³ + ' + labelB + ' 划拨 ' + ((info.veFromB || 0) * 1e9).toFixed(0) + 'mm³ (无重复计损)') +
      stepCard('2. 瞬时磁通分流矢量叠加 (全周期峰值)', 'Φsh(t) = ' + supFormula + warnTag,
        'Φ1,pk=' + (p1Pk * 1e6).toFixed(1) + 'µWb, Φ2,pk=' + (p2Pk * 1e6).toFixed(1) + 'µWb → <strong>Φsh,pk=' + (psPk * 1e6).toFixed(1) + 'µWb</strong> (' + cancelTxt + ') · Bmax=' + (bPkMax * 1000).toFixed(1) + 'mT / 包络 Benv=' + (bEnvShow * 1000).toFixed(1) + 'mT (Bsat=' + (bsatShow * 1000).toFixed(0) + 'mT)') +
      stepCard('3. 共用磁柱全周期 iGSE 铁损', 'ΔBsh,avg=' + (info.deltaB * 1000).toFixed(1) + 'mT, Bmax=' + (bPkMax * 1000).toFixed(1) + 'mT, ki=' + info.ki.toFixed(4) + ' · Tcore=' + ((typeof info.tCore === 'number') ? info.tCore : 90).toFixed(0) + '°C (fT=' + ((typeof info.fTemp === 'number') ? info.fTemp : 1.0).toFixed(3) + ')',
        'P̄core,sh = <strong>' + info.pCore.toFixed(2) + ' W</strong>') +
      '</div>' + tbl;
  }

  function buildCopperDrawerHtml(cu, label, isLineAvg, lossVal) {
    if (!cu) return '';
    var nSteps = cu.numSteps || 36;
    var avgNote = isLineAvg
      ? '<div class="calc-note">※ 完整工频周期铜损积分 (0°–360° 共 ' + nSteps + ' 相角)：Irms,line = √[(1/' + nSteps + ')∑Irms(θk)²·bd]，精确闭合 Irms,line² × Rdc × FR,eff,line = ' + lossVal.toFixed(2) + ' W。</div>'
      : '';
    var hText = '';
    for (var i = 0; i < cu.harmonics.length; i++) {
      var hm = cu.harmonics[i];
      hText += 'h' + hm.h + ': ' + hm.ihRms.toFixed(1) + 'A (FR=' + hm.fr.toFixed(2) + ', ' + hm.loss.toFixed(2) + 'W)  ';
    }
    var specTag = cu.wireSpec ? (' (' + cu.wireSpec + ')') : '';
    var maxTag = (isLineAvg && typeof cu.iRmsMax === 'number') ? (' / 峰相角 ' + cu.iRmsMax.toFixed(1) + 'A') : '';

    var tbl = '';
    if (isLineAvg && cu.angleSamples && cu.angleSamples.length) {
      var rows = cu.angleSamples.map(function (sp) {
        return [
          sp.theta.toFixed(0) + '°',
          (sp.vac >= 0 ? '+' : '') + sp.vac.toFixed(0) + 'V',
          sp.iRms.toFixed(2) + 'A',
          sp.frEff.toFixed(2),
          sp.pDc.toFixed(2),
          sp.pCu.toFixed(2)
        ];
      });
      tbl = buildAngleTableHtml(
        label + ' 工频周期铜损抽样明细 (12/36 相角)',
        ['相角 θg', '网压 vac', 'Irms(θg)', 'FR(θg)', 'Pdc (W)', 'Pcu (W)'],
        rows,
        ['36相角等效/均值', '0°–360°', cu.iRms.toFixed(2) + 'A', cu.frEff.toFixed(2), cu.pDc.toFixed(2), cu.pCu.toFixed(2) + 'W']
      );
    }

    var step1Label = (cu.wireType === 'edge' && cu.edgeMode === 'interleaved') ? '立绕扁铜线 (轴向交错)' : wireTypeLabel(cu.wireType);
    var step2Formula;
    if (cu.wireType === 'edge') {
      var gapDesc = cu.edgeAutoK2d
        ? ((cu.edgeLg || 0) > 0.01
          ? (' · 自动k2D (lg=' + (cu.edgeLg || 0).toFixed(1) + 'mm/' + (cu.edgeNg || 1) + '段, d=' + (cu.edgeDgap || 2.0).toFixed(1) + 'mm → ' + (cu.edgeFringe || 1.0).toFixed(2) + ')')
          : (' · 自动k2D (无集中气隙 → ' + (cu.edgeFringe || 1.0).toFixed(2) + ')'))
        : (' · 手动k2D=' + (cu.edgeFringe || 1.0).toFixed(2));
      if (cu.edgeMode === 'interleaved') {
        step2Formula = '基波趋肤深度 δ₁=' + cu.delta1Mm.toFixed(3) + 'mm, 轴向交错饼式 m_eff=' + Number(cu.layers).toFixed(2) + ', d_eff=t√ηr=' + (cu.dEffMm || 0).toFixed(3) + 'mm (ηr=' + (cu.edgeEta || 0.8).toFixed(2) + ')' + gapDesc;
      } else {
        step2Formula = '基波趋肤深度 δ₁=' + cu.delta1Mm.toFixed(3) + 'mm, 立绕层数 m=' + cu.layers + ', d_eff=w√η=' + (cu.dEffMm || 0).toFixed(2) + 'mm (η=' + (cu.edgeEta || 0.8).toFixed(2) + ')' + gapDesc;
      }
    } else {
      step2Formula = '基波趋肤深度 δ₁=' + cu.delta1Mm.toFixed(3) + 'mm, 等效层数 m_eff=' + cu.layers;
    }
    var step2Val = (cu.wireType === 'edge' && typeof cu.fr1d1 === 'number')
      ? ('FR,1D(1)=' + cu.fr1d1.toFixed(3) + ' → FR(1)=' + cu.fr1.toFixed(3) + ' · 全周期综合 <strong>FR,eff=' + cu.frEff.toFixed(3) + '</strong> · Rac,eff=' + fmtRes(cu.racEff))
      : ('FR(1)=' + cu.fr1.toFixed(3) + ' · 全周期综合 <strong>FR,eff=' + cu.frEff.toFixed(3) + '</strong> · Rac,eff=' + fmtRes(cu.racEff));

    return avgNote + '<div class="calc-grid">' +
      stepCard('1. 铜线几何与温度电阻率', step1Label + specTag + ' · Scu=' + cu.scu.toFixed(2) + 'mm², Lcu=' + cu.lcu.toFixed(2) + 'm, Tcu=' + cu.tcu.toFixed(0) + '°C',
        'ρ(Tcu) = ' + (cu.rho * 1e8).toFixed(3) + '×10⁻⁸ Ω·m → <strong>Rdc = ' + fmtRes(cu.rdc) + '</strong>') +
      stepCard('2. Dowell 高频趋肤/邻近系数', step2Formula, step2Val) +
      stepCard('3. 全周期谐波叠加铜损闭合', 'Irms,line=' + cu.iRms.toFixed(2) + 'A' + maxTag + ' · P̄cu = Irms,line²·Rdc·FR,eff',
        (hText || '工频/直流为主') + '→ Pdc=' + cu.pDc.toFixed(2) + 'W → <strong>P̄cu=' + cu.pCu.toFixed(2) + 'W</strong>') +
      '</div>' + tbl;
  }

  function renderTables(lossData, cycle, params) {
    renderSummaryStrip(lossData);
    var mosBody = document.getElementById('loss-mos-body');
    var magBody = document.getElementById('loss-mag-body');
    var capBody = document.getElementById('loss-cap-body');
    var fltBody = document.getElementById('loss-filter-body');
    var zvsBody = document.getElementById('zvs-table-body');
    if (!lossData) return;

    var total = Math.max(lossData.totalLoss, 1e-4);
    var names = DABCyclo.Physics.ALL_SWITCH_NAMES;
    var isLineAvg = !!lossData.isLineAvg;

    // 1. MOSFET Losses Table (Separated)
    if (mosBody) {
      var mRows = '';
      for (var i = 0; i < names.length; i++) {
        var nm = names[i];
        var d = lossData.devices[nm];
        var isOpen = !!expandedKeys[nm];
        var chev = isOpen ? '▼' : '▶';
        var pct = (d.total / total) * 100;
        var nParSw = d.nPar || (d.detail && d.detail.nPar) || 1;
        var grpTag = (d.isPri ? '原边' : '副边') + (nParSw > 1 ? ' ×' + nParSw + '并' : '');
        mRows += '<tr class="exp-row' + (isOpen ? ' expanded' : '') + '" data-exp-key="' + nm + '">' +
          '<td><span class="exp-chevron">' + chev + '</span><strong>' + nm + '</strong> <span class="muted-tag">' + grpTag + '</span> <button type="button" class="btn-tiny" data-inspect-sw="' + nm + '" title="跳转单管 Vds/Id 详析">波形</button></td>' +
          '<td>' + d.cond.toFixed(2) + '</td>' +
          '<td>' + d.on.toFixed(2) + '</td>' +
          '<td>' + d.off.toFixed(2) + '</td>' +
          '<td>' + d.diode.toFixed(2) + '</td>' +
          '<td>' + d.gate.toFixed(3) + '</td>' +
          '<td class="num-bold">' + d.total.toFixed(2) + '</td>' +
          '<td>' + pct.toFixed(1) + '%</td>' +
          '<td>' + statusBadgeHtml(d.status, isLineAvg && lossData.zvsSummary ? lossData.zvsSummary[nm] : null) + '</td></tr>';
        if (isOpen) {
          mRows += '<tr class="calc-drawer-row"><td colspan="9"><div class="calc-drawer">' + buildMosDrawerHtml(nm, d, isLineAvg) + '</div></td></tr>';
        }
      }
      var ps = lossData.priSum, ss = lossData.secSum;
      var mosTot = ps.total + ss.total;
      mRows += '<tr class="subtotal-row"><td><strong>原边 4 管小计 (S1–S4)</strong></td><td>' + ps.cond.toFixed(2) + '</td><td>' + ps.on.toFixed(2) + '</td><td>' + ps.off.toFixed(2) + '</td><td>' + ps.diode.toFixed(2) + '</td><td>' + ps.gate.toFixed(2) + '</td><td class="num-bold">' + ps.total.toFixed(2) + '</td><td>' + ((ps.total / total) * 100).toFixed(1) + '%</td><td>—</td></tr>';
      mRows += '<tr class="subtotal-row"><td><strong>副边 8 管小计 (Q1a–Q4b)</strong></td><td>' + ss.cond.toFixed(2) + '</td><td>' + ss.on.toFixed(2) + '</td><td>' + ss.off.toFixed(2) + '</td><td>' + ss.diode.toFixed(2) + '</td><td>' + ss.gate.toFixed(2) + '</td><td class="num-bold">' + ss.total.toFixed(2) + '</td><td>' + ((ss.total / total) * 100).toFixed(1) + '%</td><td>—</td></tr>';
      mRows += '<tr class="total-row"><td><strong>MOSFET 总计 (12 管)</strong></td><td>' + (ps.cond + ss.cond).toFixed(2) + '</td><td>' + (ps.on + ss.on).toFixed(2) + '</td><td>' + (ps.off + ss.off).toFixed(2) + '</td><td>' + (ps.diode + ss.diode).toFixed(2) + '</td><td>' + (ps.gate + ss.gate).toFixed(2) + '</td><td class="num-bold">' + mosTot.toFixed(2) + ' W</td><td>' + ((mosTot / total) * 100).toFixed(1) + '%</td><td>—</td></tr>';
      mosBody.innerHTML = mRows;
    }

    // 2. Magnetics Core & Copper Losses Table (Separated, supports IPOS T1+T2 & Shared Cores)
    var p = lossData.passives;
    var md = lossData.magDetails;
    if (magBody) {
      var isIpos = !!lossData.isIpos || (md && md.isIpos);
      var t1Tag = isIpos ? 'T1 高频变压器' : 'Tr 高频变压器';
      var fsKhzTxt = (cycle ? (cycle.fsUsed / 1000).toFixed(0) : (params.fs / 1000).toFixed(0)) + ' kHz';
      var t1CoreVal = typeof p.tr1Core === 'number' ? p.tr1Core : p.trCore;
      var t1PriCuVal = typeof p.tr1CopperPri === 'number' ? p.tr1CopperPri : p.trCopperPri;
      var t1SecCuVal = typeof p.tr1CopperSec === 'number' ? p.tr1CopperSec : p.trCopperSec;
      var t1CuTot = t1PriCuVal + t1SecCuVal;

      var fmtBmaxSub = function (ci) {
        var bm = (typeof ci.bPkMax === 'number' ? ci.bPkMax : ci.bPk) * 1000;
        return 'Bmax=' + bm.toFixed(1) + 'mT' + (ci.satWarn ? ' ⚠' : '');
      };
      var magItems = [
        {
          key: 'mag_tr_core', name: t1Tag + ' · 磁芯铁损 (iGSE)',
          sub: md ? ((md.trCore.matLabel ? md.trCore.matLabel + ' · ' : '') + fmtBmaxSub(md.trCore) + ' · ' + Math.round(md.trCore.tCore || 90) + '°C' + (md.trCore.ve < (md.trCore.veFull || md.trCore.ve) * 0.999 ? ' · 独立腿' : '')) : 'Steinmetz iGSE',
          resOrFreq: fsKhzTxt,
          stress: md ? ('ΔB=' + (md.trCore.deltaB * 1000).toFixed(1) + ' mT') : '—',
          frOrKi: md ? ('ki=' + md.trCore.ki.toFixed(3)) : '—',
          loss: t1CoreVal,
          drawer: md ? buildCoreDrawerHtml(md.trCore, t1Tag + ' vab 伏秒积分', isLineAvg, t1CoreVal) : ''
        },
        {
          key: 'mag_tr_pri', name: t1Tag + ' · 原边绕组铜损',
          sub: md ? (wireTypeLabel(md.trPriCu.wireType) + ' · Scu=' + md.trPriCu.scu.toFixed(1) + 'mm² · ' + md.trPriCu.tcu.toFixed(0) + '°C') : '原边铜损',
          resOrFreq: md ? fmtRes(md.trPriCu.rdc) : '—',
          stress: md ? ('Irms=' + md.trPriCu.iRms.toFixed(1) + ' A') : '—',
          frOrKi: md ? ('FR=' + md.trPriCu.frEff.toFixed(2)) : '—',
          loss: t1PriCuVal,
          drawer: md ? buildCopperDrawerHtml(md.trPriCu, t1Tag + ' 原边绕组', isLineAvg, t1PriCuVal) : ''
        },
        {
          key: 'mag_tr_sec', name: t1Tag + ' · 副边绕组铜损',
          sub: md ? (wireTypeLabel(md.trSecCu.wireType) + ' · Scu=' + md.trSecCu.scu.toFixed(1) + 'mm² · ' + md.trSecCu.tcu.toFixed(0) + '°C') : '副边铜损',
          resOrFreq: md ? fmtRes(md.trSecCu.rdc) : '—',
          stress: md ? ('Irms=' + md.trSecCu.iRms.toFixed(1) + ' A') : '—',
          frOrKi: md ? ('FR=' + md.trSecCu.frEff.toFixed(2)) : '—',
          loss: t1SecCuVal,
          drawer: md ? buildCopperDrawerHtml(md.trSecCu, t1Tag + ' 副边绕组', isLineAvg, t1SecCuVal) : ''
        }
      ];

      if (isIpos && md && md.tr2Core) {
        var t2CoreVal = p.tr2Core || 0;
        var t2PriCuVal = p.tr2CopperPri || 0;
        var t2SecCuVal = p.tr2CopperSec || 0;
        magItems.push(
          {
            key: 'mag_tr2_core', name: 'T2 高频变压器 · 磁芯铁损 (iGSE)',
            sub: (md.tr2Core.matLabel ? md.tr2Core.matLabel + ' · ' : '') + fmtBmaxSub(md.tr2Core) + ' · ' + Math.round(md.tr2Core.tCore || 90) + '°C' + (md.tr2Core.ve < (md.tr2Core.veFull || md.tr2Core.ve) * 0.999 ? ' · 独立腿' : ''),
            resOrFreq: fsKhzTxt,
            stress: 'ΔB=' + (md.tr2Core.deltaB * 1000).toFixed(1) + ' mT',
            frOrKi: 'ki=' + md.tr2Core.ki.toFixed(3),
            loss: t2CoreVal,
            drawer: buildCoreDrawerHtml(md.tr2Core, 'T2 vab 伏秒积分', isLineAvg, t2CoreVal)
          },
          {
            key: 'mag_tr2_pri', name: 'T2 高频变压器 · 原边绕组铜损',
            sub: wireTypeLabel(md.tr2PriCu.wireType) + ' · Scu=' + md.tr2PriCu.scu.toFixed(1) + 'mm² · ' + md.tr2PriCu.tcu.toFixed(0) + '°C',
            resOrFreq: fmtRes(md.tr2PriCu.rdc),
            stress: 'Irms=' + md.tr2PriCu.iRms.toFixed(1) + ' A',
            frOrKi: 'FR=' + md.tr2PriCu.frEff.toFixed(2),
            loss: t2PriCuVal,
            drawer: buildCopperDrawerHtml(md.tr2PriCu, 'T2 原边绕组', isLineAvg, t2PriCuVal)
          },
          {
            key: 'mag_tr2_sec', name: 'T2 高频变压器 · 副边绕组铜损',
            sub: wireTypeLabel(md.tr2SecCu.wireType) + ' · Scu=' + md.tr2SecCu.scu.toFixed(1) + 'mm² · ' + md.tr2SecCu.tcu.toFixed(0) + '°C',
            resOrFreq: fmtRes(md.tr2SecCu.rdc),
            stress: 'Irms=' + md.tr2SecCu.iRms.toFixed(1) + ' A',
            frOrKi: 'FR=' + md.tr2SecCu.frEff.toFixed(2),
            loss: t2SecCuVal,
            drawer: buildCopperDrawerHtml(md.tr2SecCu, 'T2 副边绕组', isLineAvg, t2SecCuVal)
          }
        );
      }

      if (md && md.trSharedCore && (lossData.trSharedActive || md.trSharedActive)) {
        var tShVal = p.trSharedCore || 0;
        magItems.push({
          key: 'mag_tr_shared', name: 'T1/T2 共用磁芯柱 · 铁损 (iGSE)',
          sub: (md.trSharedCore.pol === 'additive' ? '同向叠磁(+)' : '反向消磁(−)') + ' · ' + fmtBmaxSub(md.trSharedCore),
          resOrFreq: fsKhzTxt,
          stress: 'ΔBsh=' + (md.trSharedCore.deltaB * 1000).toFixed(1) + ' mT',
          frOrKi: 'ki=' + md.trSharedCore.ki.toFixed(3),
          loss: tShVal,
          drawer: buildSharedCoreDrawerHtml(md.trSharedCore, 'T1', 'T2', isLineAvg, tShVal)
        });
      }

      magItems.push(
        {
          key: 'mag_lr_core', name: 'Lr 副边谐振电感 · 磁芯铁损 (iGSE)',
          sub: md ? ((md.lrCore.matLabel ? md.lrCore.matLabel + ' · ' : '') + fmtBmaxSub(md.lrCore) + ' · ' + Math.round(md.lrCore.tCore || 90) + '°C' + (md.lrCore.ve < (md.lrCore.veFull || md.lrCore.ve) * 0.999 ? ' · 独立腿' : '')) : 'Lr 磁芯损耗',
          resOrFreq: fsKhzTxt,
          stress: md ? ('ΔB=' + (md.lrCore.deltaB * 1000).toFixed(1) + ' mT') : '—',
          frOrKi: md ? ('ki=' + md.lrCore.ki.toFixed(3)) : '—',
          loss: p.lrCore,
          drawer: md ? buildCoreDrawerHtml(md.lrCore, 'Lr·ir(t) 磁通摆幅', isLineAvg, p.lrCore) : ''
        },
        {
          key: 'mag_lr_cu', name: 'Lr 副边谐振电感 · 绕组铜损',
          sub: md ? (wireTypeLabel(md.lrCu.wireType) + ' · Scu=' + md.lrCu.scu.toFixed(1) + 'mm² · ' + md.lrCu.tcu.toFixed(0) + '°C') : 'Lr 绕组铜损',
          resOrFreq: md ? fmtRes(md.lrCu.rdc) : '—',
          stress: md ? ('Irms=' + md.lrCu.iRms.toFixed(1) + ' A') : '—',
          frOrKi: md ? ('FR=' + md.lrCu.frEff.toFixed(2)) : '—',
          loss: p.lrCopper,
          drawer: md ? buildCopperDrawerHtml(md.lrCu, 'Lr 谐振绕组', isLineAvg, p.lrCopper) : ''
        }
      );

      if (md && md.lrTrSharedCore && (lossData.lrTrSharedActive || md.lrTrSharedActive)) {
        var lrShVal = p.lrTrSharedCore || 0;
        var baseTrName = isIpos ? 'T1' : 'Tr';
        magItems.push({
          key: 'mag_lr_tr_shared', name: baseTrName + '+Lr 磁集成共用柱 · 铁损 (iGSE)',
          sub: (md.lrTrSharedCore.pol === 'additive' ? '同向叠磁(+)' : '反向消磁(−)') + ' · ' + fmtBmaxSub(md.lrTrSharedCore),
          resOrFreq: fsKhzTxt,
          stress: 'ΔBsh=' + (md.lrTrSharedCore.deltaB * 1000).toFixed(1) + ' mT',
          frOrKi: 'ki=' + md.lrTrSharedCore.ki.toFixed(3),
          loss: lrShVal,
          drawer: buildSharedCoreDrawerHtml(md.lrTrSharedCore, baseTrName, 'Lr', isLineAvg, lrShVal)
        });
      }

      var magHtml = '';
      for (i = 0; i < magItems.length; i++) {
        var mi = magItems[i];
        var mOpen = !!expandedKeys[mi.key];
        magHtml += '<tr class="exp-row' + (mOpen ? ' expanded' : '') + '" data-exp-key="' + mi.key + '">' +
          '<td><span class="exp-chevron">' + (mOpen ? '▼' : '▶') + '</span><strong>' + mi.name + '</strong></td>' +
          '<td>' + mi.sub + '</td>' +
          '<td>' + mi.resOrFreq + '</td>' +
          '<td>' + mi.stress + '</td>' +
          '<td>' + mi.frOrKi + '</td>' +
          '<td class="num-bold">' + mi.loss.toFixed(2) + '</td>' +
          '<td>' + ((mi.loss / total) * 100).toFixed(1) + '%</td></tr>';
        if (mOpen && mi.drawer) {
          magHtml += '<tr class="calc-drawer-row"><td colspan="7"><div class="calc-drawer">' + mi.drawer + '</div></td></tr>';
        }
      }
      if (isIpos) {
        var t1Tot = t1CoreVal + t1CuTot;
        var t2Tot = (p.tr2Core || 0) + (p.tr2Copper || 0);
        magHtml += '<tr class="subtotal-row"><td colspan="5"><strong>T1 独立腿合计 (铁损 ' + t1CoreVal.toFixed(2) + 'W + 铜损 ' + t1CuTot.toFixed(2) + 'W)</strong></td><td class="num-bold">' + t1Tot.toFixed(2) + ' W</td><td>' + ((t1Tot / total) * 100).toFixed(1) + '%</td></tr>';
        magHtml += '<tr class="subtotal-row"><td colspan="5"><strong>T2 独立腿合计 (铁损 ' + (p.tr2Core || 0).toFixed(2) + 'W + 铜损 ' + (p.tr2Copper || 0).toFixed(2) + 'W)</strong></td><td class="num-bold">' + t2Tot.toFixed(2) + ' W</td><td>' + ((t2Tot / total) * 100).toFixed(1) + '%</td></tr>';
        if ((p.trSharedCore || 0) > 0 || (p.lrTrSharedCore || 0) > 0) {
          var shTot = (p.trSharedCore || 0) + (p.lrTrSharedCore || 0);
          magHtml += '<tr class="subtotal-row"><td colspan="5"><strong>共用磁柱合计 (T1/T2 ' + (p.trSharedCore || 0).toFixed(2) + 'W + T1/Lr ' + (p.lrTrSharedCore || 0).toFixed(2) + 'W)</strong></td><td class="num-bold">' + shTot.toFixed(2) + ' W</td><td>' + ((shTot / total) * 100).toFixed(1) + '%</td></tr>';
        }
      } else {
        magHtml += '<tr class="subtotal-row"><td colspan="5"><strong>高频变压器 Tr 合计 (铁损 ' + p.trCore.toFixed(2) + 'W + 铜损 ' + p.trCopper.toFixed(2) + 'W' + ((p.lrTrSharedCore || 0) > 0 ? ', 含共用柱 ' + (p.lrTrSharedCore || 0).toFixed(2) + 'W' : '') + ')</strong></td><td class="num-bold">' + p.trTotal.toFixed(2) + ' W</td><td>' + ((p.trTotal / total) * 100).toFixed(1) + '%</td></tr>';
      }
      magHtml += '<tr class="subtotal-row"><td colspan="5"><strong>副边谐振电感 Lr 合计 (铁损 ' + p.lrCore.toFixed(2) + 'W + 铜损 ' + p.lrCopper.toFixed(2) + 'W)</strong></td><td class="num-bold">' + p.lrTotal.toFixed(2) + ' W</td><td>' + ((p.lrTotal / total) * 100).toFixed(1) + '%</td></tr>';
      magHtml += '<tr class="total-row"><td colspan="5"><strong>磁件总损耗 (' + (isIpos ? 'T1 + T2 + 共用柱 + Lr' : 'Tr + Lr') + ' · 铁损 ' + (p.trCore + p.lrCore).toFixed(2) + 'W + 铜损 ' + (p.trCopper + p.lrCopper).toFixed(2) + 'W)</strong></td><td class="num-bold">' + p.magTotal.toFixed(2) + ' W</td><td>' + ((p.magTotal / total) * 100).toFixed(1) + '%</td></tr>';
      magBody.innerHTML = magHtml;
    }

    // 2B. Per-leg Bmax Saturation Verification Table
    var satBanner = document.getElementById('mag-sat-banner');
    var bmaxBody = document.getElementById('loss-mag-bmax-body');
    if (bmaxBody && md && md.magLegs && md.magLegs.length) {
      var ss = md.magSatSummary || {};
      if (satBanner) {
        var satList = md.magLegs.filter(function (l) { return l.status === 'SAT'; }).map(function (l) { return l.name; });
        var warnList = md.magLegs.filter(function (l) { return l.status === 'WARN'; }).map(function (l) { return l.name; });
        var bannerMsg;
        if (satList.length) {
          bannerMsg = '<span class="badge badge-hard">⚠ 饱和超限</span> 以下磁柱超过高温 Bsat(Tcore)：<strong>' + satList.join('、') + '</strong>' + (warnList.length ? '；裕量偏紧：' + warnList.join('、') : '') + '。请加宽对应磁柱截面积 Ae 或增设独立边柱。';
        } else if (warnList.length) {
          bannerMsg = '<span class="badge badge-pzvs">⚠ 裕量偏紧</span> 以下磁柱波形峰值 ≥80% Bsat 或最坏同向包络 Benv ≥95% Bsat：<strong>' + warnList.join('、') + '</strong>。';
        } else {
          bannerMsg = '<span class="badge badge-zvs">✓ 全部安全</span> 全部 <strong>' + md.magLegs.length + '</strong> 个磁柱在 0°–360° 工频周期内均位于 Bsat(Tcore) 安全区内（最高利用率 <strong>' + (ss.worstUtilPct || 0).toFixed(1) + '%</strong>，位于 ' + (ss.worstLeg ? ss.worstLeg.name : '—') + '）。';
        }
        bannerMsg += ' <span class="muted-tag">注：Benv 为双向/移相极性反转时的最坏同向绝对值叠加包络，用于防止极端工况饱和。</span>';
        if (ss.warnings && ss.warnings.length) {
          bannerMsg += '<div style="margin-top:4px;color:#f59e0b;">⚠ ' + ss.warnings.join('；') + '</div>';
        }
        satBanner.innerHTML = bannerMsg;
      }
      var bRows = '';
      for (i = 0; i < md.magLegs.length; i++) {
        var lg = md.magLegs[i];
        var stBadge = lg.status === 'SAT'
          ? '<span class="badge badge-hard">⚠ 饱和超限</span>'
          : (lg.status === 'WARN' ? '<span class="badge badge-pzvs">⚠ 裕量不足</span>' : '<span class="badge badge-zvs">✓ 安全</span>');
        var envNote = (lg.envUtilPct >= 95 && lg.utilPct < 100) ? ' <span class="warn-text">(包络 ' + lg.envUtilPct.toFixed(0) + '%)</span>' : '';
        bRows += '<tr>' +
          '<td><strong>' + lg.name + '</strong></td>' +
          '<td><code>' + lg.formula + '</code></td>' +
          '<td>' + lg.aeMm2.toFixed(0) + ' mm²</td>' +
          '<td>' + lg.phiPkUwb.toFixed(1) + ' µWb</td>' +
          '<td class="num-bold">' + (lg.bMax * 1000).toFixed(1) + ' mT <span class="muted-tag">(@' + lg.worstTheta.toFixed(0) + '°)</span></td>' +
          '<td>' + (lg.bEnv * 1000).toFixed(1) + ' mT' + envNote + '</td>' +
          '<td>' + (lg.bsatEff * 1000).toFixed(0) + ' mT <span class="muted-tag">(@' + Math.round(lg.tCore) + '°C)</span></td>' +
          '<td><strong>' + lg.utilPct.toFixed(1) + '%</strong> ' + stBadge + '</td>' +
          '</tr>';
      }
      bmaxBody.innerHTML = bRows;
    } else if (bmaxBody) {
      bmaxBody.innerHTML = '';
      if (satBanner) satBanner.innerHTML = '';
    }

    // 3. Capacitor ESR & 40V Bus Stray Losses Table
    var cd = lossData.capDetails;
    if (capBody) {
      var capSpecs = [
        { key: 'cap_cdc', title: 'Cdc 直流支撑电容', role: '滤除原边高频脉动电流', item: cd ? cd.cdc : null, loss: p.cdcEsr, isBus: false },
        { key: 'cap_cr', title: 'Cr 副边谐振电容', role: '承载全额高频谐振电流 ir', item: cd ? cd.cr : null, loss: p.crEsr, isBus: false },
        { key: 'cap_cac', title: 'Cac 输出分流电容', role: '周波桥输出第一级旁路分流', item: cd ? cd.cac : null, loss: p.cacEsr, isBus: false },
        { key: 'cap_bus_pri', title: '40V 原边铜排 / PCB 走线 Rbus', role: '低压大电流侧功率回路寄生损耗', item: cd ? cd.busPri : null, loss: p.busPriLoss || 0, isBus: true }
      ];
      var capHtml = '';
      for (i = 0; i < capSpecs.length; i++) {
        var cs = capSpecs[i], ci = cs.item;
        var cOpen = !!expandedKeys[cs.key];
        capHtml += '<tr class="exp-row' + (cOpen ? ' expanded' : '') + '" data-exp-key="' + cs.key + '">' +
          '<td><span class="exp-chevron">' + (cOpen ? '▼' : '▶') + '</span><strong>' + cs.title + '</strong> <span class="muted-tag">' + cs.role + '</span></td>' +
          '<td>' + (ci ? (cs.isBus ? '寄生回路' : fmtCap(ci.val)) : '—') + '</td>' +
          '<td>' + (ci ? fmtRes(cs.isBus ? ci.rBus : ci.esr) : '—') + '</td>' +
          '<td>' + (ci ? ci.iRms.toFixed(2) + ' A' : '—') + '</td>' +
          '<td class="num-bold">' + cs.loss.toFixed(3) + '</td>' +
          '<td>' + ((cs.loss / total) * 100).toFixed(1) + '%</td></tr>';
        if (cOpen && ci) {
          var capTbl = '';
          if (isLineAvg && ci.angleSamples && ci.angleSamples.length) {
            capTbl = buildAngleTableHtml(
              cs.title + ' 工频周期抽样明细 (12/36 相角)',
              ['相角 θg', '网压 vac', 'Ilf', 'Ihf', 'Irms', '损耗 (W)'],
              ci.angleSamples.map(function (sp) {
                return [sp.theta.toFixed(0) + '°', (sp.vac >= 0 ? '+' : '') + sp.vac.toFixed(0) + 'V', sp.iLf.toFixed(2) + 'A', sp.iHf.toFixed(2) + 'A', sp.iRms.toFixed(2) + 'A', sp.loss.toFixed(3)];
              }),
              ['36相角等效/均值', '0°–360°', typeof ci.iLf === 'number' ? ci.iLf.toFixed(2) + 'A' : '—', typeof ci.iHf === 'number' ? ci.iHf.toFixed(2) + 'A' : '—', ci.iRms.toFixed(2) + 'A', cs.loss.toFixed(3) + 'W']
            );
          }
          var capDrawer = '<div class="calc-grid">' +
            stepCard(cs.isBus ? '全周期原边母排 RMS 电流' : '全周期电容等效纹波 Irms,line', cs.role + (isLineAvg ? ' (0°–360° 36相角RMS)' : ''), (typeof ci.iHf === 'number' ? ('Ilf=' + ci.iLf.toFixed(2) + 'A, Ihf=' + ci.iHf.toFixed(2) + 'A → ') : '') + '<strong>Irms,line = ' + ci.iRms.toFixed(2) + ' A</strong>') +
            stepCard(cs.isBus ? '全周期走线铜损闭合' : '全周期 ESR 损耗闭合', cs.isBus ? 'P̄bus = Ip,rms,line² × Rbus' : 'P̄cap = Irms,line² × ESR', '(' + ci.iRms.toFixed(2) + ' A)² × ' + fmtRes(cs.isBus ? ci.rBus : ci.esr) + ' = <strong>' + cs.loss.toFixed(3) + ' W</strong>') +
            '</div>' + capTbl;
          capHtml += '<tr class="calc-drawer-row"><td colspan="6"><div class="calc-drawer">' + capDrawer + '</div></td></tr>';
        }
      }
      var capBusTot = p.capTotal + (p.busPriLoss || 0);
      capHtml += '<tr class="total-row"><td colspan="4"><strong>电容与 40V 走线损耗总计 (Cdc + Cr + Cac + Rbus)</strong></td><td class="num-bold">' + capBusTot.toFixed(2) + ' W</td><td>' + ((capBusTot / total) * 100).toFixed(1) + '%</td></tr>';
      capBody.innerHTML = capHtml;
    }

    // 4. Two-Stage Output LC Filter Losses Table
    var fd = lossData.filterDetails;
    if (fltBody) {
      var fltSpecs = [
        { key: 'flt_lf1', title: '第1级滤波电感 Lf1', isInd: true, item: fd ? fd.lf1 : null, loss: p.lf1Loss },
        { key: 'flt_cf1', title: '第1级滤波电容 Cf1', isInd: false, item: fd ? fd.cf1 : null, loss: p.cf1Loss },
        { key: 'flt_lf2', title: '第2级滤波电感 Lf2', isInd: true, item: fd ? fd.lf2 : null, loss: p.lf2Loss },
        { key: 'flt_cf2', title: '第2级滤波电容 Cf2', isInd: false, item: fd ? fd.cf2 : null, loss: p.cf2Loss }
      ];
      var fltHtml = '';
      for (i = 0; i < fltSpecs.length; i++) {
        var fs = fltSpecs[i], fi = fs.item;
        var fOpen = !!expandedKeys[fs.key];
        fltHtml += '<tr class="exp-row' + (fOpen ? ' expanded' : '') + '" data-exp-key="' + fs.key + '">' +
          '<td><span class="exp-chevron">' + (fOpen ? '▼' : '▶') + '</span><strong>' + fs.title + '</strong></td>' +
          '<td>' + (fi ? (fs.isInd ? fmtInd(fi.val) : fmtCap(fi.val)) : '—') + '</td>' +
          '<td>' + (fi ? fmtRes(fi.esr) : '—') + '</td>' +
          '<td>' + (fi ? (fi.iLf.toFixed(2) + ' / ' + fi.iHf.toFixed(2) + ' A') : '—') + '</td>' +
          '<td>' + (fi ? fi.iRms.toFixed(2) + ' A' : '—') + '</td>' +
          '<td class="num-bold">' + fs.loss.toFixed(3) + '</td>' +
          '<td>' + ((fs.loss / total) * 100).toFixed(1) + '%</td></tr>';
        if (fOpen && fi) {
          var fltTbl = '';
          if (isLineAvg && fi.angleSamples && fi.angleSamples.length) {
            fltTbl = buildAngleTableHtml(
              fs.title + ' 工频周期抽样明细 (12/36 相角)',
              ['相角 θg', '网压 vac', 'Ilf', 'Ihf', 'Irms', '损耗 (W)'],
              fi.angleSamples.map(function (sp) {
                return [sp.theta.toFixed(0) + '°', (sp.vac >= 0 ? '+' : '') + sp.vac.toFixed(0) + 'V', sp.iLf.toFixed(2) + 'A', sp.iHf.toFixed(3) + 'A', sp.iRms.toFixed(2) + 'A', sp.loss.toFixed(3)];
              }),
              ['36相角等效/均值', '0°–360°', fi.iLf.toFixed(2) + 'A', fi.iHf.toFixed(3) + 'A', fi.iRms.toFixed(2) + 'A', fs.loss.toFixed(3) + 'W']
            );
          }
          var fltDrawer = '<div class="calc-grid">' +
            stepCard('1. 全周期多级阻抗分流 (2fs=' + ((fd.fRip / 1000).toFixed(0)) + 'kHz)',
              '桥臂脉动均方根 Irip0,line=' + fd.iRip0.toFixed(2) + 'A × 分流比 ' + (fi.attFrac * 100).toFixed(2) + '%',
              '高频纹波 Ihf=' + fi.iHf.toFixed(3) + 'A, 工频分量 Ilf=' + fi.iLf.toFixed(2) + 'A → <strong>Irms,line=' + fi.iRms.toFixed(2) + 'A</strong>') +
            stepCard('2. 全周期 ESR/DCR 损耗闭合',
              'P̄ = Irms,line² × ESR',
              '(' + fi.iRms.toFixed(2) + ' A)² × ' + fmtRes(fi.esr) + ' = <strong>' + fs.loss.toFixed(3) + ' W</strong>') +
            '</div>' + fltTbl;
          fltHtml += '<tr class="calc-drawer-row"><td colspan="7"><div class="calc-drawer">' + fltDrawer + '</div></td></tr>';
        }
      }
      fltHtml += '<tr class="total-row"><td colspan="5"><strong>两级 LC 滤波总损耗 (Lf1+Cf1+Lf2+Cf2)</strong></td><td class="num-bold">' + p.filterTotal.toFixed(2) + ' W</td><td>' + ((p.filterTotal / total) * 100).toFixed(1) + '%</td></tr>';
      fltBody.innerHTML = fltHtml;
    }

    if (zvsBody) {
      var zSum = lossData.zvsSummary;
      var zRows = '';
      if (zSum) {
        for (i = 0; i < names.length; i++) {
          var swL = names[i];
          var zs = zSum[swL];
          if (!zs) continue;
          var isAlwaysStatic = zs.lineOnPct > 80 || zs.offIdlePct > 80;
          var qRatioL = isAlwaysStatic ? '—' : (((zs.qDelAvg || 0) * 1e9).toFixed(0) + ' / ' + ((zs.qReqAvg || 0) * 1e9).toFixed(0) + ' nC');
          var vdsTxtL = isAlwaysStatic ? '—' : ((zs.vdsAtOnAvg || 0).toFixed(1) + ' / 峰 ' + (zs.vdsAtOnMax || 0).toFixed(1) + 'V' + (zs.reboundCount > 0 ? ' ⚠' + zs.reboundCount : ''));
          zRows += '<tr>' +
            '<td><strong>' + swL + '</strong>' + (zs.nPar > 1 ? ' <span class="muted-tag">×' + zs.nPar + '</span>' : '') + '</td>' +
            '<td>' + zs.vSwMax.toFixed(1) + ' V</td>' +
            '<td>' + zs.iRms.toFixed(2) + ' A</td>' +
            '<td>' + zs.iPk.toFixed(2) + ' A</td>' +
            '<td>' + (isAlwaysStatic ? '—' : zs.iOnAvg.toFixed(2) + ' A') + '</td>' +
            '<td>' + (isAlwaysStatic ? '—' : zs.iOffAvg.toFixed(2) + ' A') + '</td>' +
            '<td class="' + (zs.reboundCount > 0 ? 'warn-text' : '') + '">' + vdsTxtL + '</td>' +
            '<td>' + qRatioL + '</td>' +
            '<td>' + statusBadgeHtml(zs.status, zs) + '</td>' +
            '</tr>';
        }
      } else if (cycle) {
        for (i = 0; i < names.length; i++) {
          var sw = names[i];
          var z = cycle.zvsInfo[sw];
          var isStatic = z.status === 'LINE_ON' || z.status === 'OFF_IDLE';
          var qRatioTxt = isStatic ? '—' : (((z.qDel || 0) * 1e9).toFixed(0) + ' / ' + ((z.qReq || 0) * 1e9).toFixed(0) + ' nC');
          var vdsTxt = isStatic ? '—' : ((z.vdsAtOn || 0).toFixed(1) + ' V' + (z.rebound ? ' ⚠回弹' : ''));
          zRows += '<tr>' +
            '<td><strong>' + sw + '</strong>' + (z.nPar > 1 ? ' <span class="muted-tag">×' + z.nPar + '</span>' : '') + '</td>' +
            '<td>' + z.vSw.toFixed(1) + ' V</td>' +
            '<td>' + z.iRms.toFixed(2) + ' A</td>' +
            '<td>' + z.iPk.toFixed(2) + ' A</td>' +
            '<td>' + (isStatic ? '—' : z.iOn.toFixed(2) + ' A') + '</td>' +
            '<td>' + (isStatic ? '—' : z.iOff.toFixed(2) + ' A') + '</td>' +
            '<td class="' + (z.rebound ? 'warn-text' : '') + '">' + vdsTxt + '</td>' +
            '<td>' + qRatioTxt + '</td>' +
            '<td>' + statusBadgeHtml(z.status) + '</td>' +
            '</tr>';
        }
      }
      zvsBody.innerHTML = zRows;
    }
  }

  DABCyclo.Losses = {
    renderDonutChart: renderDonutChart,
    renderMechanismChart: renderMechanismChart,
    renderTables: renderTables,
    toggleRow: toggleRow,
    setAllExpanded: setAllExpanded
  };
})(window);
