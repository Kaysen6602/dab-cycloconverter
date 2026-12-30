(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var ALL_EXP_KEYS = ['bb_qh', 'bb_ql', 'bb_ind_core', 'bb_ind_cu', 'bb_shunt', 'bb_cap_l', 'bb_cap_h', 'bb_line_l', 'bb_line_h', 'bb_bus'];
  var expandedKeys = {};
  for (var _ei = 0; _ei < ALL_EXP_KEYS.length; _ei++) {
    expandedKeys[ALL_EXP_KEYS[_ei]] = true;
  }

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
      text: isLight ? '#525c55' : '#94a3b8',
      textStrong: isLight ? '#262c28' : '#f1f5f9',
      track: isLight ? '#dedad0' : '#1e293b'
    };
  }

  function statusBadgeHtml(status) {
    if (status === 'ZVS') return '<span class="badge badge-zvs">ZVS 软开通</span>';
    if (status === 'PARTIAL_ZVS') return '<span class="badge badge-pzvs">准 ZVS</span>';
    return '<span class="badge badge-hard">硬开通</span>';
  }

  function toggleRow(key) {
    expandedKeys[key] = !expandedKeys[key];
  }

  function setAllExpanded(flag) {
    for (var i = 0; i < ALL_EXP_KEYS.length; i++) {
      if (flag) expandedKeys[ALL_EXP_KEYS[i]] = true;
      else delete expandedKeys[ALL_EXP_KEYS[i]];
    }
  }

  function stepCard(title, formula, value) {
    return '<div class="calc-step"><div class="calc-step-title">' + title + '</div>' +
      '<div class="calc-formula">' + formula + '</div>' +
      '<div class="calc-val">' + value + '</div></div>';
  }

  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderDonutChart(canvas, sol) {
    var setup = setupChartCanvas(canvas);
    if (!setup || !sol || !sol.losses) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var l = sol.losses;

    ctx.clearRect(0, 0, W, H);
    var segments = [
      { label: '上管 QH (' + sol.cycle.nActive + '相)', value: l.qhTot, color: '#0ea5e9' },
      { label: '下管 QL (' + sol.cycle.nActive + '相)', value: l.qlTot, color: '#10b981' },
      { label: '电感 Lk (铁+铜)', value: l.indTot, color: '#f59e0b' },
      { label: '电解电容 (CL+CH)', value: l.capTot, color: '#a855f7' },
      { label: '采样+线路+母排', value: l.pShuntTot + (l.pLineTot || 0) + l.pBusTot, color: '#64748b' }
    ];

    var total = Math.max(l.totalLoss, 1e-4);
    var cx = Math.min(W * 0.21, 90);
    var cy = H * 0.5;
    var rOuter = Math.min(cx - 10, H * 0.40, 76);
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
    ctx.font = '700 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(l.efficiency.toFixed(2) + '%', cx, cy - 8);

    ctx.fillStyle = T.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('总损 ' + l.totalLoss.toFixed(1) + ' W', cx, cy + 12);

    var lx = cx + rOuter + 14;
    var lyStart = cy - ((segments.length - 1) * 28) / 2;
    for (i = 0; i < segments.length; i++) {
      var s = segments[i];
      var ly = lyStart + i * 28;
      var pct = (s.value / total) * 100;
      ctx.fillStyle = s.color;
      ctx.fillRect(lx, ly - 5, 10, 10);

      ctx.fillStyle = T.textStrong;
      ctx.font = '11.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.label, lx + 15, ly);

      ctx.fillStyle = T.text;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(s.value.toFixed(2) + ' W (' + pct.toFixed(1) + '%)', W - 8, ly);
    }
  }

  function renderMechanismChart(canvas, sol) {
    var setup = setupChartCanvas(canvas);
    if (!setup || !sol || !sol.losses) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var m = sol.losses.mechanisms;

    ctx.clearRect(0, 0, W, H);
    var items = [
      { label: 'MOS 沟道导通损耗', value: m.mosCond, color: '#10b981' },
      { label: 'MOS 开通 (Overlap+Coss+Qrr)', value: m.mosOn, color: '#f43f5e' },
      { label: 'MOS 关断损耗 (容性缓冲)', value: m.mosOff, color: '#38bdf8' },
      { label: '死区体二极管导通损耗', value: m.mosDiode, color: '#f97316' },
      { label: '门极驱动损耗 Qg·Vgs·fs', value: m.mosGate, color: '#64748b' },
      { label: '电感磁芯铁损 (iGSE)', value: m.coreLoss, color: '#f59e0b' },
      { label: '电感绕组铜损 (DC+Dowell)', value: m.copperLoss, color: '#eab308' },
      { label: '电解电容 ESR 损耗 (CL+CH)', value: m.capEsr, color: '#a855f7' },
      { label: '端口线路阻抗 (LV±/HV±)', value: m.lineImp || 0, color: '#0ea5e9' },
      { label: '采样电阻 + 母排铜损', value: m.shuntLoss + m.busLoss, color: '#06b6d4' }
    ];

    var total = Math.max(sol.losses.totalLoss, 1e-4);
    var maxItem = 1e-4;
    for (var i = 0; i < items.length; i++) {
      if (items[i].value > maxItem) maxItem = items[i].value;
    }

    var labelW = 192;
    var valW = 104;
    var barMaxW = Math.max(W - labelW - valW - 14, 60);
    var rowH = (H - 12) / items.length;

    for (i = 0; i < items.length; i++) {
      var it = items[i];
      var y = 6 + i * rowH;
      var barH = Math.min(rowH - 7, 13);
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

  function buildMosDrawerHtml(label, swLoss, effDev, tj, nAct, vBus) {
    var fsKhz = (swLoss.fs || 100e3) / 1e3;
    var rds25Mo = ((swLoss.rds25_1 || effDev.rds25_1) * 1e3).toFixed(3);
    var rdsEqMo = (swLoss.rdsTj * 1e3).toFixed(3);
    var iCh = swLoss.iChRms || 0;
    var nPar = swLoss.nPar || effDev.nPar || 1;
    var alphaT = swLoss.alphaT || effDev.alphaT || 0.0055;
    var vB = swLoss.vBus || vBus || 50;
    var trNs = ((swLoss.tr || effDev.tr) * 1e9).toFixed(1);
    var tfNs = ((swLoss.tf || effDev.tf) * 1e9).toFixed(1);
    var eOssUj = ((swLoss.eOssVrem1 || 0) * 1e6).toFixed(3);
    var qrrNc = ((swLoss.qrrEff || 0) * 1e9).toFixed(1);
    var qrrK = (swLoss.qrrScale || 0).toFixed(2);
    var tInNs = ((swLoss.tDiodeIn || 0) * 1e9).toFixed(1);
    var tOutNs = ((swLoss.tDiodeOut || 0) * 1e9).toFixed(1);
    var tTotNs = ((swLoss.tDiodeTot || 0) * 1e9).toFixed(1);
    var rdMo = ((swLoss.rdEff || effDev.rdEff || 0) * 1e3).toFixed(2);
    var vf = (swLoss.vf || effDev.vf || 0.85).toFixed(2);
    var iD = (swLoss.iDiode || 0).toFixed(2);
    var qg1Nc = (((swLoss.qgEff || effDev.qgEff || 0) / nPar) * 1e9).toFixed(1);
    var vgs = (swLoss.vgs || effDev.vgs || 10).toFixed(1);

    var s1 = stepCard(
      '1. 沟道导通损耗 Pcond (' + nPar + '管并联 · Tj=' + tj.toFixed(1) + '°C)',
      'Rds,eq(Tj) = Rds25·[1 + αT·(Tj − 25)] / Npar\n' +
      '           = ' + rds25Mo + 'mΩ × [1 + ' + alphaT + '×(' + tj.toFixed(1) + ' − 25)] / ' + nPar + ' = ' + rdsEqMo + ' mΩ\n' +
      'Pcond,ph   = Ich,rms² × Rds,eq(Tj) = (' + iCh.toFixed(2) + 'A)² × ' + rdsEqMo + 'mΩ = ' + swLoss.pCond.toFixed(3) + ' W',
      '单相 ' + swLoss.pCond.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + (swLoss.pCond * nAct).toFixed(2) + ' W</strong>'
    );
    var s2 = stepCard(
      '2. 开通损耗 Pon = Pov,on + PCoss + PQrr',
      'Pov,on = 0.5·Vrem·Ion·tr·fs = 0.5×' + swLoss.vRem.toFixed(1) + 'V×' + swLoss.iOnAbs.toFixed(2) + 'A×' + trNs + 'ns×' + fsKhz.toFixed(1) + 'kHz = ' + swLoss.pOverlapOn.toFixed(3) + ' W\n' +
      'PCoss  = Npar·Eoss(Vrem)·fs = ' + nPar + '×' + eOssUj + 'µJ×' + fsKhz.toFixed(1) + 'kHz = ' + swLoss.pCossOn.toFixed(3) + ' W\n' +
      'PQrr   = (Npar·Qrr)·k·Vrem·fs = ' + qrrNc + 'nC×' + qrrK + '×' + swLoss.vRem.toFixed(1) + 'V×' + fsKhz.toFixed(1) + 'kHz = ' + swLoss.pQrr.toFixed(3) + ' W',
      '单相 ' + swLoss.pOn.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + (swLoss.pOn * nAct).toFixed(2) + ' W</strong>'
    );
    var s3 = stepCard(
      '3. 关断损耗 Poff (容性缓冲系数 0.28)',
      'Poff,ph = 0.5 × Vbus × Ioff × tf × fs × 0.28\n' +
      '        = 0.5 × ' + vB.toFixed(1) + 'V × ' + swLoss.iOffAbs.toFixed(2) + 'A × ' + tfNs + 'ns × ' + fsKhz.toFixed(1) + 'kHz × 0.28',
      '单相 ' + swLoss.pOff.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + (swLoss.pOff * nAct).toFixed(2) + ' W</strong>'
    );
    var s4 = stepCard(
      '4. 死区体二极管导通损耗 Pdiode',
      'Pdiode,ph = (Vf·Id + Rd,eq·Id²) × (t_in + t_out) × fs\n' +
      '          = (' + vf + '×' + iD + ' + ' + rdMo + 'mΩ×' + iD + '²) × (' + tInNs + '+' + tOutNs + '=' + tTotNs + 'ns) × ' + fsKhz.toFixed(1) + 'kHz',
      '单相 ' + swLoss.pDiode.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + (swLoss.pDiode * nAct).toFixed(2) + ' W</strong>'
    );
    var pChip = (swLoss.total - swLoss.pGate) / nPar;
    var s5 = stepCard(
      '5. 门极驱动损耗 Pgate & 合计',
      'Pgate,ph = Npar × Qg × Vgs × fs = ' + nPar + ' × ' + qg1Nc + 'nC × ' + vgs + 'V × ' + fsKhz.toFixed(1) + 'kHz = ' + swLoss.pGate.toFixed(3) + ' W\n' +
      'Ptot,ph  = Pcond + Pon + Poff + Pdiode + Pgate = ' + swLoss.total.toFixed(2) + ' W\n' +
      '单颗管芯功耗 (含结温反算) = (Ptot,ph − Pgate,ph) / Npar',
      '单管芯 <strong>' + pChip.toFixed(2) + ' W</strong> · 整机 <strong>' + (swLoss.total * nAct).toFixed(2) + ' W</strong>'
    );
    return '<div class="calc-grid">' + s1 + s2 + s3 + s4 + s5 + '</div>';
  }

  function renderTables(sol, params) {
    var l = sol.losses;
    var cyc = sol.cycle;
    var total = Math.max(l.totalLoss, 1e-4);
    var nAct = cyc.nActive;

    // 4 summary cards
    var strip = document.getElementById('bb-loss-cat-strip');
    if (strip) {
      var card = function (title, val, sub, cls) {
        return '<div class="loss-cat-card ' + cls + '">' +
          '<div class="loss-cat-title">' + title + '</div>' +
          '<div class="loss-cat-val">' + val.toFixed(2) + ' W <span class="loss-cat-pct">(' + ((val / total) * 100).toFixed(1) + '%)</span></div>' +
          '<div class="loss-cat-sub">' + sub + '</div></div>';
      };
      strip.innerHTML =
        card('① MOSFET 半桥阵列', l.mosTot, 'QH ' + l.qhTot.toFixed(1) + 'W · QL ' + l.qlTot.toFixed(1) + 'W (' + nAct + '相×' + params.nParH + '/' + params.nParL + '并)', 'cat-mos') +
        card('② 储能电感 Lk (×' + nAct + ')', l.indTot, '铁损 ' + l.coreTot.toFixed(1) + 'W · 铜损 ' + l.copperTot.toFixed(1) + 'W', 'cat-mag') +
        card('③ 采样 + 线路阻抗 + 母排', l.pShuntTot + (l.pLineTot || 0) + l.pBusTot, '采样 ' + l.pShuntTot.toFixed(2) + 'W · 线路 ' + (l.pLineTot || 0).toFixed(2) + 'W · 母排 ' + l.pBusTot.toFixed(2) + 'W', 'cat-flt') +
        card('④ 输入/输出电解电容', l.capTot, 'CL ' + l.pCapL.toFixed(2) + 'W (i=' + l.iClPerCap.toFixed(2) + 'A/颗) · CH ' + l.pCapH.toFixed(2) + 'W (' + l.iChPerCap.toFixed(2) + 'A/颗)', 'cat-cap');
    }

    // Total loss & efficiency formula summary box
    var totBox = document.getElementById('bb-loss-total-formula');
    if (totBox) {
      totBox.innerHTML =
        '<div class="bb-tf-title">整机总损耗与效率完整计算公式</div>' +
        '<div class="calc-formula">' +
        'Ploss,tot = P_QH + P_QL + P_core + P_cu + P_shunt + P_CL + P_CH + P_line(LV±/HV±) + P_bus\n' +
        '          = ' + l.qhTot.toFixed(2) + ' + ' + l.qlTot.toFixed(2) + ' + ' + l.coreTot.toFixed(2) + ' + ' + l.copperTot.toFixed(2) +
        ' + ' + l.pShuntTot.toFixed(2) + ' + ' + l.pCapL.toFixed(2) + ' + ' + l.pCapH.toFixed(2) + ' + ' + (l.pLineTot || 0).toFixed(2) + ' + ' + l.pBusTot.toFixed(2) +
        ' = <strong>' + l.totalLoss.toFixed(2) + ' W</strong>\n' +
        'Pin = Pout + Ploss,tot = ' + cyc.pOut.toFixed(1) + ' + ' + l.totalLoss.toFixed(2) + ' = ' + l.pIn.toFixed(2) + ' W\n' +
        'η   = (Pout / Pin) × 100% = (' + cyc.pOut.toFixed(1) + ' / ' + l.pIn.toFixed(2) + ') × 100% = <strong>' + l.efficiency.toFixed(2) + '%</strong>' +
        '</div>';
    }

    // Stress diagnostics strip
    var diag = document.getElementById('bb-diag-stress-strip');
    if (diag) {
      var chips = [];
      var vdsMin = Math.min(cyc.effH.vdsMax, cyc.effL.vdsMax);
      var vdsMargin = vdsMin / Math.max(cyc.vH, 1);
      var vdsState = vdsMargin <= 1.0 ? ' (过压风险!)' : (vdsMargin < 1.25 ? ' (裕量偏紧)' : '');
      chips.push('<span class="diag-chip ' + (vdsMargin < 1.25 ? 'warn' : 'ok') + '">耐压裕量: ' + vdsMin + 'V / ' + cyc.vH.toFixed(1) + 'V (' + vdsMargin.toFixed(2) + '×)' + vdsState + '</span>');
      chips.push('<span class="diag-chip ' + (l.corePh.satWarn ? 'warn' : 'ok') + '">电感峰值磁密 Bpk,tot: ' + (cyc.bPkTot * 1e3).toFixed(0) + ' mT / Bsat ' + (l.corePh.bsat * 1e3).toFixed(0) + ' mT</span>');
      chips.push('<span class="diag-chip ' + (l.capLUtil > 1.0 ? 'warn' : 'ok') + '">CL纹波利用: ' + (l.capLUtil * 100).toFixed(0) + '% (ΔVL=' + (cyc.deltaVLpp * 1e3).toFixed(0) + 'mV)</span>');
      chips.push('<span class="diag-chip ' + (l.capHUtil > 1.0 ? 'warn' : 'ok') + '">CH纹波利用: ' + (l.capHUtil * 100).toFixed(0) + '% (ΔVH=' + (cyc.deltaVHpp * 1e3).toFixed(0) + 'mV)</span>');
      if (l.thermal) {
        chips.push('<span class="diag-chip ' + (l.thermal.overTemp ? 'warn' : 'ok') + '">热闭环 TjH=' + l.thermal.tjH.toFixed(1) + '°C / TjL=' + l.thermal.tjL.toFixed(1) + '°C / TL=' + l.thermal.tInd.toFixed(1) + '°C</span>');
      }
      diag.innerHTML = chips.join('');
    }

    // Table 1: MOSFETs
    var mosBody = document.getElementById('bb-loss-mos-body');
    if (mosBody) {
      var rows = [
        { key: 'bb_qh', name: 'QH (上管 · ' + nAct + '相×' + cyc.effH.nPar + '并)', d: l.qhPh, eff: cyc.effH, tj: cyc.temps.tjH, swId: 'QH1' },
        { key: 'bb_ql', name: 'QL (下管 · ' + nAct + '相×' + cyc.effL.nPar + '并)', d: l.qlPh, eff: cyc.effL, tj: cyc.temps.tjL, swId: 'QL1' }
      ];
      var html = '';
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var open = !!expandedKeys[r.key];
        var totRow = r.d.total * nAct;
        html += '<tr class="exp-row' + (open ? ' expanded' : '') + '" data-exp-key="' + r.key + '">' +
          '<td><span class="exp-chevron">' + (open ? '▼' : '▶') + '</span><strong>' + r.name + '</strong> <button type="button" class="btn-tiny" data-inspect-sw="' + r.swId + '">波形</button></td>' +
          '<td>' + r.d.pCond.toFixed(2) + ' / ' + (r.d.pCond * nAct).toFixed(2) + '</td>' +
          '<td>' + r.d.pOn.toFixed(2) + ' / ' + (r.d.pOn * nAct).toFixed(2) + '</td>' +
          '<td>' + r.d.pOff.toFixed(2) + ' / ' + (r.d.pOff * nAct).toFixed(2) + '</td>' +
          '<td>' + r.d.pDiode.toFixed(2) + ' / ' + (r.d.pDiode * nAct).toFixed(2) + '</td>' +
          '<td>' + (r.d.pGate * nAct).toFixed(2) + '</td>' +
          '<td class="num-bold">' + totRow.toFixed(2) + '</td>' +
          '<td>' + ((totRow / total) * 100).toFixed(1) + '%</td>' +
          '<td>' + statusBadgeHtml(r.d.status) + '</td></tr>';
        if (open) {
          html += '<tr class="calc-drawer-row"><td colspan="9"><div class="calc-drawer">' + buildMosDrawerHtml(r.name, r.d, r.eff, r.tj, nAct, cyc.vH) + '</div></td></tr>';
        }
      }
      mosBody.innerHTML = html;
    }

    // Table 2: Inductor Magnetics
    var magBody = document.getElementById('bb-loss-mag-body');
    if (magBody) {
      var core = l.corePh;
      var cu = l.copperPh;
      var openCore = !!expandedKeys['bb_ind_core'];
      var openCu = !!expandedKeys['bb_ind_cu'];
      var tCoreBb = (typeof core.tCore === 'number') ? core.tCore : 90;
      var fTempBb = (typeof core.fTemp === 'number') ? core.fTemp : 1.0;
      var bsatEffBb = (typeof core.bsatEff === 'number') ? core.bsatEff : core.bsat;
      var coreTag = (core.coreModelName ? (core.coreModelName + ' · ') : '') + core.matLabel + ' · ' + core.turns + 'T · ' + Math.round(tCoreBb) + '°C';
      if (core.is2in1) {
        coreTag = '二合一(' + core.nPairs + '套·Δφ=' + Math.round(core.pairDeltaDeg) + '°) · ' + coreTag;
      }
      var mHtml = '<tr class="exp-row' + (openCore ? ' expanded' : '') + '" data-exp-key="bb_ind_core">' +
        '<td><span class="exp-chevron">' + (openCore ? '▼' : '▶') + '</span><strong>' + (core.is2in1 ? 'Lk 二合一磁芯铁损' : ('Lk 磁芯铁损 (×' + nAct + '相)')) + '</strong></td>' +
        '<td>' + coreTag + '</td>' +
        '<td>' + (cyc.fs / 1e3).toFixed(1) + ' kHz</td>' +
        '<td>' + (core.is2in1 ? ('边' + (core.bPkLeg * 1e3).toFixed(0) + '/共' + (core.bPkSh * 1e3).toFixed(0) + 'mT') : ('ΔB=' + (cyc.deltaB * 1e3).toFixed(1) + 'mT · Bpk=' + (cyc.bPkTot * 1e3).toFixed(0) + 'mT')) + '</td>' +
        '<td>ki=' + core.ki.toFixed(3) + '</td>' +
        '<td class="num-bold">' + l.coreTot.toFixed(2) + '</td>' +
        '<td>' + ((l.coreTot / total) * 100).toFixed(1) + '%</td></tr>';
      if (openCore) {
        if (core.is2in1) {
          var cModeLbl = core.coupledType === 'inverse_ui' ? '反向耦合·DC全对消' : (core.coupledType === 'direct_ee' ? '正向耦合·DC对消' : '反向耦合·EE共用中柱(AC对消)');
          var mStr = (core.M >= 0 ? '+' : '−') + Math.abs(core.M * 1e6).toFixed(2);
          mHtml += '<tr class="calc-drawer-row"><td colspan="7"><div class="calc-drawer"><div class="calc-grid">' +
            stepCard('1. 二合一耦合电感与两路相位参数',
              '结构: ' + cModeLbl + '\n' +
              'Ls = ' + (cyc.L * 1e6).toFixed(2) + ' µH,  kc = ' + core.couplingK.toFixed(2) + ',  M = ' + mStr + ' µH\n' +
              '配对: ' + (core.pairSummaryText || '') + ' (Δφ=' + Math.round(core.pairDeltaDeg) + '°)',
              '耦合后单相纹波 ΔIL = <strong>' + cyc.deltaILPh.toFixed(2) + ' A</strong>') +
            stepCard('2. 绕组边柱 vs 共用磁柱磁密校验 (防饱和)',
              '绕组边柱 Ae=' + (core.ae * 1e6).toFixed(0) + 'mm²: Bdc=' + (core.bDcLeg * 1e3).toFixed(1) + 'mT, ΔB=' + (core.deltaBLeg * 1e3).toFixed(1) + 'mT, Bpk=' + (core.bPkLeg * 1e3).toFixed(1) + 'mT\n' +
              '共用磁柱 Ae,sh=' + (core.aeSh * 1e6).toFixed(0) + 'mm²: Bdc=' + (core.bDcSh * 1e3).toFixed(1) + 'mT, ΔB=' + (core.deltaBSh * 1e3).toFixed(1) + 'mT, Bpk=' + (core.bPkSh * 1e3).toFixed(1) + 'mT',
              '最坏峰值 Bpk,max = <strong>' + (cyc.bPkTot * 1e3).toFixed(1) + ' mT</strong> (Bsat(' + tCoreBb.toFixed(0) + '°C)=' + (bsatEffBb * 1e3).toFixed(0) + ' mT)') +
            stepCard('3. 分区 iGSE 磁芯铁损 (边柱 + 共用磁柱)',
              'Ve,leg=' + (core.veLeg * 1e9).toFixed(0) + 'mm³ → Pleg=' + core.pCoreLeg.toFixed(3) + ' W/柱\n' +
              'Ve,sh=' + (core.veSh * 1e9).toFixed(0) + 'mm³ → Psh=' + core.pCoreShared.toFixed(3) + ' W/套\n' +
              'Pcore,tot = ' + core.nPairs + '×(2×' + core.pCoreLeg.toFixed(3) + ' + ' + core.pCoreShared.toFixed(3) + ')' + (core.nStandalone ? (' + ' + core.nStandalone + '×' + core.pCoreStandalone.toFixed(3)) : ''),
              '单套 ' + (2 * core.pCoreLeg + core.pCoreShared).toFixed(2) + ' W · 整机 <strong>' + l.coreTot.toFixed(2) + ' W</strong>') +
            '</div></div></td></tr>';
        } else {
          var iPkAbs = Math.max(Math.abs(cyc.iMax), Math.abs(cyc.iMin));
          mHtml += '<tr class="calc-drawer-row"><td colspan="7"><div class="calc-drawer"><div class="calc-grid">' +
            stepCard('1. 直流偏置磁密、交流摆幅与峰值磁密',
              'Bdc = L·|IL,ph,dc| / (N·Ae) = ' + (cyc.L * 1e6).toFixed(2) + 'µH×' + Math.abs(cyc.iLPhDc).toFixed(2) + 'A / (' + core.turns + '×' + (core.ae * 1e6).toFixed(0) + 'mm²) = ' + (cyc.bDc * 1e3).toFixed(1) + ' mT\n' +
              'ΔB  = L·ΔIL,ph / (N·Ae) = ' + (cyc.L * 1e6).toFixed(2) + 'µH×' + cyc.deltaILPh.toFixed(2) + 'A / (' + core.turns + '×' + (core.ae * 1e6).toFixed(0) + 'mm²) = ' + (cyc.deltaB * 1e3).toFixed(1) + ' mT\n' +
              'Bpk,tot = L·Ipk / (N·Ae) = ' + (cyc.L * 1e6).toFixed(2) + 'µH×' + iPkAbs.toFixed(2) + 'A / (' + core.turns + '×' + (core.ae * 1e6).toFixed(0) + 'mm²)',
              '总峰值 Bpk,tot = <strong>' + (cyc.bPkTot * 1e3).toFixed(1) + ' mT</strong> (Bsat(' + tCoreBb.toFixed(0) + '°C)=' + (bsatEffBb * 1e3).toFixed(0) + ' mT)') +
            stepCard('2. 改进 Steinmetz (iGSE) 铁损积分',
              'ki = (1000·k) / [(2000π)^α · 2^(β−α) · Iα] = ' + core.ki.toFixed(4) + '\n' +
              'Pv = (1/Ts)·∫ ki·|dB/dt|^α·(ΔB)^(β−α) dt = ' + (core.pvWm3 / 1e3).toFixed(2) + ' kW/m³ · fT(' + tCoreBb.toFixed(0) + '°C)=' + fTempBb.toFixed(3) + '\n' +
              'Pcore,ph = fT × Ve × Pv = ' + fTempBb.toFixed(3) + ' × ' + (core.ve * 1e9).toFixed(0) + 'mm³ × ' + (core.pvWm3 / 1e3).toFixed(2) + 'kW/m³ (k=' + core.steinK + ', α=' + core.steinAlpha + ', β=' + core.steinBeta + ')',
              '单相 ' + core.pCore.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + l.coreTot.toFixed(2) + ' W</strong>') +
            '</div></div></td></tr>';
        }
      }
      mHtml += '<tr class="exp-row' + (openCu ? ' expanded' : '') + '" data-exp-key="bb_ind_cu">' +
        '<td><span class="exp-chevron">' + (openCu ? '▼' : '▶') + '</span><strong>Lk 绕组铜损 (×' + nAct + '相)</strong></td>' +
        '<td>Scu=' + cu.scu.toFixed(1) + 'mm² · T=' + cu.tcu.toFixed(0) + '°C</td>' +
        '<td>Rdc=' + (cu.rdc * 1e3).toFixed(2) + 'mΩ</td>' +
        '<td>IL,ph=' + cyc.iLPhRms.toFixed(1) + 'A rms</td>' +
        '<td>FR,eff=' + cu.frEff.toFixed(3) + '</td>' +
        '<td class="num-bold">' + l.copperTot.toFixed(2) + '</td>' +
        '<td>' + ((l.copperTot / total) * 100).toFixed(1) + '%</td></tr>';
      if (openCu) {
        var i0Abs = Math.abs(cu.i0 !== undefined ? cu.i0 : cyc.iLPhDc);
        var pDcOnly = (cu.pDcOnly !== undefined) ? cu.pDcOnly : (i0Abs * i0Abs * cu.rdc);
        var pAcOnly = (cu.pAcOnly !== undefined) ? cu.pAcOnly : Math.max(cu.pCu - pDcOnly, 0);
        var iAcRms = (cu.iAcRms !== undefined) ? cu.iAcRms : Math.sqrt(Math.max(cyc.iLPhRms * cyc.iLPhRms - i0Abs * i0Abs, 0));
        var dBase = (cu.dBaseMm !== undefined) ? cu.dBaseMm : (cu.dim || 0.5);
        var dEff = (cu.dEffMm !== undefined) ? cu.dEffMm : dBase;
        var mEff = (cu.mEff !== undefined) ? cu.mEff : (cu.layers || 1);
        var x1 = (cu.x1 !== undefined) ? cu.x1 : (dEff / Math.max(cu.delta1Mm || 0.25, 1e-6));
        var mReal1 = (cu.mReal1 !== undefined) ? cu.mReal1 : 0;
        var dReal1 = (cu.dReal1 !== undefined) ? cu.dReal1 : 0;
        var fr1Val = (cu.fr1 !== undefined) ? cu.fr1 : 1;
        var rdcMo = cu.rdc * 1e3;
        var fsKhz = (cu.fs || cyc.fs) / 1e3;
        var maxH = cu.maxH || 12;

        var wireConvLine = '';
        if (cu.wireType === 'litz') {
          wireConvLine = '利兹线: d_eff = 0.8342×ds = 0.8342×' + dBase.toFixed(3) + ' = ' + dEff.toFixed(4) + ' mm\n' +
            'm_eff = m×(1 + 0.12·lg Ns) = ' + (cu.layers || 1).toFixed(1) + '×(1 + 0.12×lg ' + Math.round(cu.nStrands || 1) + ') = ' + mEff.toFixed(3);
        } else if (cu.wireType === 'round') {
          wireConvLine = '圆铜线: d_eff = 0.8342×d = 0.8342×' + dBase.toFixed(3) + ' = ' + dEff.toFixed(4) + ' mm\n' +
            '等效层数 m_eff = ' + mEff.toFixed(2);
        } else if (cu.wireType === 'edge') {
          var etaE = (typeof cu.edgeEta === 'number') ? cu.edgeEta : 0.80;
          var k2dE = (typeof cu.edgeFringe === 'number') ? cu.edgeFringe : 1.35;
          var gapInfoE = cu.edgeAutoK2d
            ? ((cu.edgeLg || 0) > 0.01
              ? (' · 自动2D磁荷积分: lg=' + (cu.edgeLg || 0).toFixed(1) + 'mm/' + (cu.edgeNg || 1) + '段, d=' + (cu.edgeDgap || 1.8).toFixed(1) + 'mm')
              : ' · 自动2D (无集中气隙)')
            : ' · 手动';
          wireConvLine = '立绕扁铜线 (×' + Math.round(cu.edgeNpar || 1) + '并): d_eff = w·√η = ' + dBase.toFixed(2) + '×√' + etaE.toFixed(2) + ' = ' + dEff.toFixed(3) + ' mm\n' +
            '径向层数 m_eff = ' + mEff.toFixed(2) + ' · k2D = ' + k2dE.toFixed(2) + gapInfoE;
        } else if (cu.wireType === 'pcb') {
          wireConvLine = 'PCB 铜箔: d_eff = h_cu = ' + dEff.toFixed(3) + ' mm\n' +
            '等效层数 m_eff = ' + mEff.toFixed(2);
        } else {
          wireConvLine = '扁铜线: d_eff = h = ' + dEff.toFixed(3) + ' mm\n' +
            '等效层数 m_eff = ' + mEff.toFixed(2);
        }

        var edgeFixLine = '';
        if (cu.wireType === 'edge' && typeof cu.fr1d1 === 'number') {
          var k2dVal = (typeof cu.edgeFringe === 'number') ? cu.edgeFringe : 1.35;
          edgeFixLine = '\nFR,1 = 1 + k2D·(FR,1D − 1) = 1 + ' + k2dVal.toFixed(2) + '×(' + cu.fr1d1.toFixed(4) + ' − 1) = ' + fr1Val.toFixed(4);
        }
        var dowellLine = cu.usedTaylor1
          ? ('ξ₁ = ' + x1.toFixed(4) + ' < 0.05 (采用 Taylor 展开避免数值相消)\n' +
            'FR,1 = 1 + [(5·m_eff² − 1)/45]·ξ₁⁴ = ' + (cu.wireType === 'edge' && typeof cu.fr1d1 === 'number' ? cu.fr1d1 : fr1Val).toFixed(4) + edgeFixLine + '\n' +
            'Rac,1 = Rdc × FR,1 = ' + rdcMo.toFixed(3) + ' × ' + fr1Val.toFixed(4) + ' = ' + (rdcMo * fr1Val).toFixed(3) + ' mΩ')
          : ('M(ξ) = [sinh(2ξ)+sin(2ξ)] / [cosh(2ξ)−cos(2ξ)]  ⇒ M(ξ₁) = ' + mReal1.toFixed(4) + '\n' +
            'D(ξ) = [sinh(ξ)−sin(ξ)] / [cosh(ξ)+cos(ξ)]     ⇒ D(ξ₁) = ' + dReal1.toFixed(4) + '\n' +
            'FR,1D = ξ₁·[M(ξ₁) + (2/3)·(m_eff²−1)·D(ξ₁)] = ' + (cu.wireType === 'edge' && typeof cu.fr1d1 === 'number' ? cu.fr1d1 : fr1Val).toFixed(4) + edgeFixLine + '  (Rac,1=' + (rdcMo * fr1Val).toFixed(3) + 'mΩ)');

        var harmRowsHtml = '';
        var allH = cu.allHarmonics || [];
        var sumH1_6 = 0, sumH7_12 = 0, sumI7_12Sq = 0;
        for (var hi = 0; hi < allH.length; hi++) {
          var hm = allH[hi];
          if (hm.h <= 6) {
            sumH1_6 += hm.loss;
            harmRowsHtml += '<tr>' +
              '<td>h = ' + hm.h + '</td>' +
              '<td>' + (hm.fh / 1e3).toFixed(1) + '</td>' +
              '<td>' + hm.ihRms.toFixed(3) + '</td>' +
              '<td>' + hm.deltaMm.toFixed(3) + '</td>' +
              '<td>' + hm.x.toFixed(3) + '</td>' +
              '<td>' + hm.fr.toFixed(4) + '</td>' +
              '<td>' + (hm.rac * 1e3).toFixed(3) + '</td>' +
              '<td class="num-bold">' + hm.loss.toFixed(4) + '</td></tr>';
          } else {
            sumH7_12 += hm.loss;
            sumI7_12Sq += hm.ihRms * hm.ihRms;
          }
        }
        if (allH.length > 6) {
          var i7_12 = Math.sqrt(sumI7_12Sq);
          var frEq7_12 = (sumI7_12Sq > 1e-9) ? (sumH7_12 / (sumI7_12Sq * cu.rdc)) : 1;
          harmRowsHtml += '<tr>' +
            '<td>h = 7..' + maxH + ' (合并)</td>' +
            '<td>' + ((7 * (cu.fs || cyc.fs)) / 1e3).toFixed(0) + '~' + ((maxH * (cu.fs || cyc.fs)) / 1e3).toFixed(0) + '</td>' +
            '<td>' + i7_12.toFixed(3) + '</td>' +
            '<td>—</td>' +
            '<td>—</td>' +
            '<td>' + frEq7_12.toFixed(3) + '</td>' +
            '<td>' + (rdcMo * frEq7_12).toFixed(3) + '</td>' +
            '<td>' + sumH7_12.toFixed(4) + '</td></tr>';
        }
        if ((cu.tailLoss || 0) > 1e-5) {
          harmRowsHtml += '<tr>' +
            '<td>h &gt; ' + maxH + ' (高次残差)</td>' +
            '<td>&gt;' + ((maxH * (cu.fs || cyc.fs)) / 1e3).toFixed(0) + '</td>' +
            '<td>' + (cu.tailIrms || 0).toFixed(3) + '</td>' +
            '<td>—</td>' +
            '<td>—</td>' +
            '<td>' + (cu.tailFr || 1).toFixed(3) + '</td>' +
            '<td>' + (rdcMo * (cu.tailFr || 1)).toFixed(3) + '</td>' +
            '<td>' + (cu.tailLoss || 0).toFixed(4) + '</td></tr>';
        }

        var harmTableHtml = allH.length ? (
          '<div class="mini-harm-wrap">' +
            '<div class="mini-harm-title">逐次谐波 DFT 分解与 Dowell 交流铜损明细（单相 · Pac,h = Ih,rms² × Rac,h）</div>' +
            '<div class="table-scroll"><table class="mini-harm-table">' +
              '<thead><tr>' +
                '<th>谐波阶次</th><th>频率 fh (kHz)</th><th>Ih,rms (A)</th><th>趋肤深度 δh (mm)</th>' +
                '<th>穿透比 ξh</th><th>Dowell FR,h</th><th>Rac,h (mΩ)</th><th>单相 Pac,h (W)</th>' +
              '</tr></thead>' +
              '<tbody>' + harmRowsHtml + '</tbody>' +
              '<tfoot><tr>' +
                '<td colspan="7"><strong>交流铜损小计 Pac,ph = Σ Pac,h</strong> &nbsp;(直流 Pdc,ph=' + pDcOnly.toFixed(3) + 'W，总计 Pcu,ph=' + cu.pCu.toFixed(3) + 'W × ' + nAct + '相 = ' + l.copperTot.toFixed(2) + 'W)</td>' +
                '<td class="num-bold">' + pAcOnly.toFixed(4) + ' W</td>' +
              '</tr></tfoot>' +
            '</table></div>' +
          '</div>'
        ) : '';

        mHtml += '<tr class="calc-drawer-row"><td colspan="7"><div class="calc-drawer"><div class="calc-grid">' +
          stepCard('1. 温度修正电阻率 ρ(Tcu)、Rdc 与直流铜损',
            'ρ(Tcu) = 1.724×10⁻⁸ × [1 + 0.00393×(' + cu.tcu.toFixed(1) + ' − 20)] = ' + (cu.rho * 1e8).toFixed(3) + '×10⁻⁸ Ω·m\n' +
            'Rdc    = ρ·Lcu / Scu = ' + (cu.rho * 1e8).toFixed(3) + '×10⁻⁸ × ' + cu.lcu.toFixed(3) + ' / ' + cu.scu.toFixed(2) + 'mm² = ' + rdcMo.toFixed(3) + ' mΩ\n' +
            'Pdc,ph = I0² × Rdc = (' + i0Abs.toFixed(2) + 'A)² × ' + rdcMo.toFixed(3) + 'mΩ = ' + pDcOnly.toFixed(3) + ' W',
            '直流分量 I0 = <strong>' + i0Abs.toFixed(2) + ' A</strong> · Pdc = <strong>' + pDcOnly.toFixed(3) + ' W</strong>') +
          stepCard('2. 导线等效厚度 d_eff、层数 m_eff 与趋肤深度 δ₁',
            wireConvLine + '\n' +
            'δ₁ = √[ρ / (π·μ₀·fs)] = √[' + (cu.rho * 1e8).toFixed(3) + 'e-8 / (π·4πe-7·' + fsKhz.toFixed(1) + 'kHz)]\n' +
            'ξ₁ = d_eff / δ₁ = ' + dEff.toFixed(4) + ' / ' + (cu.delta1Mm || 0).toFixed(4) + ' = ' + x1.toFixed(4),
            '趋肤深度 δ₁ = <strong>' + (cu.delta1Mm || 0).toFixed(3) + ' mm</strong> @ ' + fsKhz.toFixed(1) + ' kHz') +
          stepCard('3. Dowell 交流电阻系数 FR,h (基波 h=1 代入)',
            dowellLine,
            '基波交流系数 FR,1 = <strong>' + fr1Val.toFixed(4) + '</strong>') +
          stepCard('4. 直流 + 谐波交流铜损汇总',
            'Iac,rms = √(IL,rms² − I0²) = √(' + cyc.iLPhRms.toFixed(2) + '² − ' + i0Abs.toFixed(2) + '²) = ' + iAcRms.toFixed(2) + ' A\n' +
            'Pac,ph  = Σ(h=1..' + maxH + ') Ih,rms²·Rdc·FR,h + P_tail = ' + pAcOnly.toFixed(4) + ' W\n' +
            'FR,eff  = (Pdc,ph + Pac,ph) / (IL,rms²·Rdc) = ' + cu.frEff.toFixed(4),
            '单相 ' + cu.pCu.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + l.copperTot.toFixed(2) + ' W</strong>') +
          '</div>' + harmTableHtml + '</div></td></tr>';
      }
      magBody.innerHTML = mHtml;
    }

    // Table 3: 0.3mOhm Shunt + Electrolytic Caps + Busbar
    var passBody = document.getElementById('bb-loss-pass-body');
    if (passBody) {
      var cap = params.cap || {};
      var pHtml = '';
      var addPassRow = function (key, title, spec, esrStr, iStr, lossW, formulaTitle, formulaText, formulaVal) {
        var open = !!expandedKeys[key];
        pHtml += '<tr class="exp-row' + (open ? ' expanded' : '') + '" data-exp-key="' + key + '">' +
          '<td><span class="exp-chevron">' + (open ? '▼' : '▶') + '</span><strong>' + title + '</strong></td>' +
          '<td>' + spec + '</td>' +
          '<td>' + esrStr + '</td>' +
          '<td>' + iStr + '</td>' +
          '<td class="num-bold">' + lossW.toFixed(2) + '</td>' +
          '<td>' + ((lossW / total) * 100).toFixed(1) + '%</td></tr>';
        if (open) {
          pHtml += '<tr class="calc-drawer-row"><td colspan="6"><div class="calc-drawer">' +
            stepCard(formulaTitle, formulaText, formulaVal) + '</div></td></tr>';
        }
      };
      var rUnitMo = ((cyc.rShuntUnit || cyc.rShunt) * 1e3).toFixed(2);
      var rEqMo = (cyc.rShunt * 1e3).toFixed(2);
      var nParR = cyc.rShuntNpar || 1;
      addPassRow(
        'bb_shunt', '电感电流采样电阻 Rshunt (×' + nAct + '相)',
        '电感后方 VL 侧 · ' + nParR + '并 × ' + rUnitMo + 'mΩ',
        '等效 ' + rEqMo + ' mΩ',
        'Irms=' + cyc.iLPhRms.toFixed(1) + 'A/相 (Vs,avg=' + l.vSenseAvgMv.toFixed(1) + 'mV)',
        l.pShuntTot,
        '电感电流采样电阻功耗 (按每相实际电感 RMS 电流与并联数)',
        'Pshunt = Nact × IL,ph,rms² × (Runit / Npar) = ' + nAct + ' × (' + cyc.iLPhRms.toFixed(2) + ')² × (' + rUnitMo + '/' + nParR + ')mΩ',
        '单颗 ' + (l.pShuntPerRes || l.pShuntPh).toFixed(3) + ' W · 单相 ' + l.pShuntPh.toFixed(3) + ' W · 合计 <strong>' + l.pShuntTot.toFixed(2) + ' W</strong> · 峰值信号 ' + l.vSensePkMv.toFixed(1) + ' mV'
      );
      addPassRow(
        'bb_cap_l', '低压侧电解电容组 CL (端口 ' + cyc.vL.toFixed(1) + 'V / 电容 ' + (cyc.vCapL || cyc.vL).toFixed(2) + 'V)',
        (cap.cLCount || 6) + ' 颗 × ' + ((cap.cLUnit || 1000e-6) * 1e6).toFixed(0) + 'µF (总 ' + (cyc.cLTot * 1e6).toFixed(0) + 'µF)',
        '等效 ' + (cyc.esrLTot * 1e3).toFixed(2) + ' mΩ',
        '总 Icl=' + cyc.iClRms.toFixed(2) + 'A (单颗 ' + l.iClPerCap.toFixed(2) + 'A)',
        l.pCapL,
        'CL 纹波电流损耗与电压纹波',
        'P_CL = I_CL,rms² × ESR_CL,eq = (' + cyc.iClRms.toFixed(2) + 'A)² × ' + (cyc.esrLTot * 1e3).toFixed(2) + 'mΩ',
        '<strong>' + l.pCapL.toFixed(2) + ' W</strong> · 峰峰值纹波 ΔVL = ' + (cyc.deltaVLpp * 1e3).toFixed(1) + ' mV'
      );
      addPassRow(
        'bb_cap_h', '高压侧电解电容组 CH (端口 ' + cyc.vH.toFixed(1) + 'V / 电容 ' + (cyc.vCapH || cyc.vH).toFixed(2) + 'V)',
        (cap.cHCount || 6) + ' 颗 × ' + ((cap.cHUnit || 680e-6) * 1e6).toFixed(0) + 'µF (总 ' + (cyc.cHTot * 1e6).toFixed(0) + 'µF)',
        '等效 ' + (cyc.esrHTot * 1e3).toFixed(2) + ' mΩ',
        '总 Ich=' + cyc.iChRms.toFixed(2) + 'A (单颗 ' + l.iChPerCap.toFixed(2) + 'A)',
        l.pCapH,
        'CH 纹波电流损耗与电压纹波',
        'P_CH = I_CH,rms² × ESR_CH,eq = (' + cyc.iChRms.toFixed(2) + 'A)² × ' + (cyc.esrHTot * 1e3).toFixed(2) + 'mΩ',
        '<strong>' + l.pCapH.toFixed(2) + ' W</strong> · 峰峰值纹波 ΔVH = ' + (cyc.deltaVHpp * 1e3).toFixed(1) + ' mV'
      );
      addPassRow(
        'bb_line_l', '低压侧线路电阻 R_LV+ / R_LV− (端口 ↔ CL)',
        '正极 ' + ((cyc.rLvPos || 0) * 1e3).toFixed(2) + 'mΩ · 负极 ' + ((cyc.rLvNeg || 0) * 1e3).toFixed(2) + 'mΩ',
        '合计 ' + ((cyc.rLineL || 0) * 1e3).toFixed(2) + ' mΩ',
        'IL,dc=' + Math.abs(cyc.iLTotDc).toFixed(1) + 'A · ΔV=' + Math.abs(cyc.vDropLineL || 0).toFixed(3) + 'V',
        l.pLineL || 0,
        '低压侧正/负极线路电阻压降与损耗 (端口 ↔ CL)',
        'ΔV_L = |IL,dc|·(R_LV+ + R_LV−) = ' + Math.abs(cyc.iLTotDc).toFixed(1) + 'A × ' + ((cyc.rLineL || 0) * 1e3).toFixed(2) + 'mΩ = ' + Math.abs(cyc.vDropLineL || 0).toFixed(3) + ' V (VCL=' + (cyc.vCapL || cyc.vL).toFixed(2) + 'V)\n' +
        'P_LV+ = IL,dc²·R_LV+ = (' + Math.abs(cyc.iPortLRms || 0).toFixed(2) + ')² × ' + ((cyc.rLvPos || 0) * 1e3).toFixed(2) + 'mΩ = ' + (l.pLineLvPos || 0).toFixed(3) + ' W\n' +
        'P_LV− = IL,dc²·R_LV− = (' + Math.abs(cyc.iPortLRms || 0).toFixed(2) + ')² × ' + ((cyc.rLvNeg || 0) * 1e3).toFixed(2) + 'mΩ = ' + (l.pLineLvNeg || 0).toFixed(3) + ' W',
        'LV+ ' + (l.pLineLvPos || 0).toFixed(2) + ' W + LV− ' + (l.pLineLvNeg || 0).toFixed(2) + ' W = <strong>' + (l.pLineL || 0).toFixed(2) + ' W</strong>'
      );
      addPassRow(
        'bb_line_h', '高压侧线路电阻 R_HV+ / R_HV− (CH ↔ 端口)',
        '正极 ' + ((cyc.rHvPos || 0) * 1e3).toFixed(2) + 'mΩ · 负极 ' + ((cyc.rHvNeg || 0) * 1e3).toFixed(2) + 'mΩ',
        '合计 ' + ((cyc.rLineH || 0) * 1e3).toFixed(2) + ' mΩ',
        'IH,dc=' + Math.abs(cyc.iHTotDc).toFixed(1) + 'A · ΔV=' + Math.abs(cyc.vDropLineH || 0).toFixed(3) + 'V',
        l.pLineH || 0,
        '高压侧正/负极线路电阻压降与损耗 (CH ↔ 端口)',
        'ΔV_H = |IH,dc|·(R_HV+ + R_HV−) = ' + Math.abs(cyc.iHTotDc).toFixed(1) + 'A × ' + ((cyc.rLineH || 0) * 1e3).toFixed(2) + 'mΩ = ' + Math.abs(cyc.vDropLineH || 0).toFixed(3) + ' V (VCH=' + (cyc.vCapH || cyc.vH).toFixed(2) + 'V)\n' +
        'P_HV+ = IH,dc²·R_HV+ = (' + Math.abs(cyc.iPortHRms || 0).toFixed(2) + ')² × ' + ((cyc.rHvPos || 0) * 1e3).toFixed(2) + 'mΩ = ' + (l.pLineHvPos || 0).toFixed(3) + ' W\n' +
        'P_HV− = IH,dc²·R_HV− = (' + Math.abs(cyc.iPortHRms || 0).toFixed(2) + ')² × ' + ((cyc.rHvNeg || 0) * 1e3).toFixed(2) + 'mΩ = ' + (l.pLineHvNeg || 0).toFixed(3) + ' W',
        'HV+ ' + (l.pLineHvPos || 0).toFixed(2) + ' W + HV− ' + (l.pLineHvNeg || 0).toFixed(2) + ' W = <strong>' + (l.pLineH || 0).toFixed(2) + ' W</strong>'
      );
      addPassRow(
        'bb_bus', '内部板级汇流母排与 PCB 寄生电阻',
        'Rbus,L + Rbus,H',
        ((cap.rBusL || 0.00015) * 1e3).toFixed(2) + ' / ' + ((cap.rBusH || 0.0003) * 1e3).toFixed(2) + ' mΩ',
        'IL,tot=' + cyc.iLTotRms.toFixed(1) + 'A · IH,tot=' + cyc.iHTotRms.toFixed(1) + 'A',
        l.pBusTot,
        '母排汇流损耗 (电容阵列至半桥)',
        'Pbus = IL,tot,rms²·Rbus,L + IH,tot,rms²·Rbus,H\n' +
        '     = (' + cyc.iLTotRms.toFixed(2) + ')²×' + ((cap.rBusL || 0.00015) * 1e3).toFixed(2) + 'mΩ + (' + cyc.iHTotRms.toFixed(2) + ')²×' + ((cap.rBusH || 0.0003) * 1e3).toFixed(2) + 'mΩ',
        '低压侧 ' + l.pBusL.toFixed(2) + ' W + 高压侧 ' + l.pBusH.toFixed(2) + ' W = <strong>' + l.pBusTot.toFixed(2) + ' W</strong>'
      );
      passBody.innerHTML = pHtml;
    }

    // Table 4: ZVS Transients
    var zvsBody = document.getElementById('bb-zvs-table-body');
    if (zvsBody) {
      var z = cyc.zvs;
      var zRows = [
        { name: 'QH1..QH' + nAct + ' (上管)', iRms: cyc.iQhChRms, iOn: cyc.iMax, iOff: cyc.iMin, zi: z.qh },
        { name: 'QL1..QL' + nAct + ' (下管)', iRms: cyc.iQlChRms, iOn: -cyc.iMin, iOff: -cyc.iMax, zi: z.ql }
      ];
      zvsBody.innerHTML = zRows.map(function (zr) {
        return '<tr><td><strong>' + zr.name + '</strong></td>' +
          '<td>' + cyc.vH.toFixed(1) + ' V</td>' +
          '<td>' + zr.iRms.toFixed(1) + ' A</td>' +
          '<td>' + zr.zi.iTurnOnDrv.toFixed(1) + ' A (驱动死区)</td>' +
          '<td>' + zr.zi.vRem.toFixed(1) + ' V</td>' +
          '<td>' + (zr.zi.eInd * 1e6).toFixed(1) + ' / ' + (zr.zi.eReq * 1e6).toFixed(1) + ' µJ</td>' +
          '<td>' + statusBadgeHtml(zr.zi.status) + '</td></tr>';
      }).join('');
    }
  }

  function renderInductorExpr(sol, params) {
    var box = document.getElementById('bb-il-expr-box');
    if (!box || !sol || !sol.cycle) return;
    var cyc = sol.cycle;
    var segs = cyc.iL1Segments || [];
    var TsUs = cyc.Ts * 1e6;
    var dirDesc = cyc.isBoost
      ? 'Boost 正向参考：iL1 > 0 表示电流从 VL 流向 SW1（实际功率流向）'
      : 'Buck 统一参考：iL1 定义为从 VL 流向 SW1（Buck 时 iL1 < 0，实际负载输出电流幅值为 |iL1| = −iL1）';

    var coupNote = cyc.is2in1
      ? ('<span><strong>二合一耦合:</strong> k=' + cyc.couplingK.toFixed(2) + ', M=' + (cyc.M >= 0 ? '+' : '−') + Math.abs(cyc.M * 1e6).toFixed(2) + ' µH · ' + escHtml(cyc.pairSummaryText || '') + '</span>')
      : ('<span><strong>交错移相:</strong> iLk(t) = iL1(t − (k−1)·Ts / ' + cyc.nActive + ') (k = 1..' + cyc.nActive + ')</span>');
    var metaHtml = '<div class="bb-il-meta">' +
      '<span><strong>周期与频率:</strong> Ts = ' + TsUs.toFixed(3) + ' µs (fs = ' + (cyc.fs / 1e3).toFixed(1) + ' kHz, td = ' + (cyc.td * 1e9).toFixed(0) + ' ns)</span>' +
      '<span><strong>有效电容电压:</strong> VCL = ' + (cyc.vCapL || cyc.vL).toFixed(2) + ' V · VCH = ' + (cyc.vCapH || cyc.vH).toFixed(2) + ' V · Ls = ' + (cyc.L * 1e6).toFixed(2) + ' µH</span>' +
      '<span><strong>周期重复性:</strong> iL1(t + k·Ts) = iL1(t) (k ∈ Z)</span>' +
      coupNote +
      '</div>' +
      '<div class="bb-il-dir-note">' + dirDesc + (cyc.is2in1 ? ' · 二合一耦合方程: Ls·diL1/dt + M·diLp/dt = vL1 ⇒ diL1/dt = (Ls·vL1 − M·vLp)/(Ls² − M²)' : '') + '</div>';

    var cardsHtml = '<div class="bb-il-expr-grid">' + segs.map(function (s) {
      var cls = 'bb-il-seg-card' + (s.isDeadTime ? ' deadtime' : '');
      var badge = s.isDeadTime ? '<span class="bb-seg-badge dt">死区换流 / 二极管</span>' : '<span class="bb-seg-badge">主/同步导通</span>';
      var slopeTxt = (s.slopeApUs >= 0 ? '+' : '−') + Math.abs(s.slopeApUs).toFixed(3) + ' A/µs';
      var vLTxt = (s.vL >= 0 ? '+' : '−') + Math.abs(s.vL).toFixed(2) + ' V';
      return '<div class="' + cls + '">' +
        '<div class="bb-il-seg-head">' +
          '<strong>' + escHtml(s.stage + ' ' + s.tag) + '</strong>' + badge +
        '</div>' +
        '<div class="bb-il-seg-range">区间: ' + s.tStartUs.toFixed(3) + ' µs ≤ t &lt; ' + s.tEndUs.toFixed(3) + ' µs (' + s.durNs.toFixed(1) + ' ns) &nbsp;·&nbsp; vL1 = <strong>' + vLTxt + '</strong> &nbsp;·&nbsp; diL1/dt = <strong>' + slopeTxt + '</strong></div>' +
        '<div class="bb-il-seg-eq">' +
          '<div class="sym">' + escHtml(s.symEq) + '</div>' +
          '<div class="num">' + escHtml(s.numEq) + '</div>' +
          (s.buckMagEq ? '<div class="mag">' + escHtml(s.buckMagEq) + '  <em>(Buck 负载电流幅值)</em></div>' : '') +
        '</div>' +
        '<div class="bb-il-seg-foot">iL1: ' + s.iStart.toFixed(2) + ' A → ' + s.iEnd.toFixed(2) + ' A' + (s.note ? ' &nbsp;|&nbsp; ' + escHtml(s.note) : '') + '</div>' +
      '</div>';
    }).join('') + '</div>';

    box.innerHTML = metaHtml + cardsHtml;
  }

  function getInductorExprPlainText(sol) {
    if (!sol || !sol.cycle) return '';
    var cyc = sol.cycle;
    var segs = cyc.iL1Segments || [];
    var lines = [
      '# 单相电感电流分段解析表达式 iL1(t) — ' + (cyc.isBoost ? 'Boost' : 'Buck') + ' ' + cyc.nActive + '相',
      'Ts = ' + (cyc.Ts * 1e6).toFixed(3) + ' us, fs = ' + (cyc.fs / 1e3).toFixed(1) + ' kHz, td = ' + (cyc.td * 1e9).toFixed(0) + ' ns, L = ' + (cyc.L * 1e6).toFixed(2) + ' uH',
      'VCL = ' + (cyc.vCapL || cyc.vL).toFixed(2) + ' V, VCH = ' + (cyc.vCapH || cyc.vH).toFixed(2) + ' V',
      '周期重复: iL1(t + k*Ts) = iL1(t);  交错移相: iLk(t) = iL1(t - (k-1)*Ts/' + cyc.nActive + ')',
      ''
    ];
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      lines.push(s.stage + ' ' + s.tag + ' [' + s.tStartUs.toFixed(3) + ' us, ' + s.tEndUs.toFixed(3) + ' us):');
      lines.push('   vL1 = ' + s.vL.toFixed(2) + ' V, diL1/dt = ' + s.slopeApUs.toFixed(3) + ' A/us');
      lines.push('   ' + s.numEq);
      if (s.buckMagEq) lines.push('   ' + s.buckMagEq);
    }
    return lines.join('\n');
  }

  DABCyclo.BBLosses = {
    toggleRow: toggleRow,
    setAllExpanded: setAllExpanded,
    renderDonutChart: renderDonutChart,
    renderMechanismChart: renderMechanismChart,
    renderTables: renderTables,
    renderInductorExpr: renderInductorExpr,
    getInductorExprPlainText: getInductorExprPlainText
  };
})(window);
