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
      text: isLight ? '#334155' : '#94a3b8',
      textStrong: isLight ? '#0f172a' : '#f1f5f9',
      track: isLight ? '#e2e8f0' : '#1e293b'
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
    var keys = ['bb_qh', 'bb_ql', 'bb_ind_core', 'bb_ind_cu', 'bb_shunt', 'bb_cap_l', 'bb_cap_h', 'bb_bus'];
    for (var i = 0; i < keys.length; i++) {
      if (flag) expandedKeys[keys[i]] = true;
      else delete expandedKeys[keys[i]];
    }
  }

  function stepCard(title, formula, value) {
    return '<div class="calc-step"><div class="calc-step-title">' + title + '</div>' +
      '<div class="calc-formula">' + formula + '</div>' +
      '<div class="calc-val">' + value + '</div></div>';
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
      { label: '采样 + 母排', value: l.pShuntTot + l.pBusTot, color: '#64748b' }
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
      { label: '0.3mΩ 采样 + 母排铜损', value: m.shuntLoss + m.busLoss, color: '#06b6d4' }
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

  function buildMosDrawerHtml(label, swLoss, effDev, tj, nAct, vH) {
    var s1 = stepCard(
      '1. 沟道导通损耗 (' + effDev.nPar + '管并联 · Tj=' + tj.toFixed(0) + '°C)',
      'Rds(Tj) = ' + (effDev.rds25_1 * 1e3).toFixed(2) + 'mΩ × [1+' + effDev.alphaT + '×(' + tj.toFixed(0) + '-25)] ÷ ' + effDev.nPar + ' = ' + (swLoss.rdsTj * 1e3).toFixed(3) + ' mΩ',
      '单相 ' + swLoss.pCond.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + (swLoss.pCond * nAct).toFixed(2) + ' W</strong>'
    );
    var s2 = stepCard(
      '2. 开通损耗 (Overlap + Coss + Qrr)',
      'Vrem=' + swLoss.vRem.toFixed(1) + 'V, Ion=' + swLoss.iOnAbs.toFixed(1) + 'A → Overlap=' + swLoss.pOverlapOn.toFixed(2) + 'W, Coss=' + swLoss.pCossOn.toFixed(2) + 'W, Qrr=' + swLoss.pQrr.toFixed(2) + 'W',
      '单相 ' + swLoss.pOn.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + (swLoss.pOn * nAct).toFixed(2) + ' W</strong>'
    );
    var s3 = stepCard(
      '3. 关断 / 死区体二极管 / 驱动',
      'Poff=' + swLoss.pOff.toFixed(2) + 'W (Ioff=' + swLoss.iOffAbs.toFixed(1) + 'A), Pdiode=' + swLoss.pDiode.toFixed(2) + 'W, Pgate=' + swLoss.pGate.toFixed(3) + 'W',
      '单管合计 ' + (swLoss.total / effDev.nPar).toFixed(2) + ' W · 整机 <strong>' + (swLoss.total * nAct).toFixed(2) + ' W</strong>'
    );
    return '<div class="calc-grid">' + s1 + s2 + s3 + '</div>';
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
        card('③ 0.3mΩ 采样 + 母排', l.pShuntTot + l.pBusTot, '采样 ' + l.pShuntTot.toFixed(2) + 'W (Vs=' + l.vSenseAvgMv.toFixed(1) + 'mV) · 母排 ' + l.pBusTot.toFixed(2) + 'W', 'cat-flt') +
        card('④ 输入/输出电解电容', l.capTot, 'CL ' + l.pCapL.toFixed(2) + 'W (i=' + l.iClPerCap.toFixed(2) + 'A/颗) · CH ' + l.pCapH.toFixed(2) + 'W (' + l.iChPerCap.toFixed(2) + 'A/颗)', 'cat-cap');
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
      var mHtml = '<tr class="exp-row' + (openCore ? ' expanded' : '') + '" data-exp-key="bb_ind_core">' +
        '<td><span class="exp-chevron">' + (openCore ? '▼' : '▶') + '</span><strong>Lk 磁芯铁损 (×' + nAct + '相)</strong></td>' +
        '<td>' + core.matLabel + ' · ' + core.turns + 'T</td>' +
        '<td>' + (cyc.fs / 1e3).toFixed(1) + ' kHz</td>' +
        '<td>ΔB=' + (cyc.deltaB * 1e3).toFixed(1) + 'mT · Bpk=' + (cyc.bPkTot * 1e3).toFixed(0) + 'mT</td>' +
        '<td>ki=' + core.ki.toFixed(3) + '</td>' +
        '<td class="num-bold">' + l.coreTot.toFixed(2) + '</td>' +
        '<td>' + ((l.coreTot / total) * 100).toFixed(1) + '%</td></tr>';
      if (openCore) {
        mHtml += '<tr class="calc-drawer-row"><td colspan="7"><div class="calc-drawer"><div class="calc-grid">' +
          stepCard('1. DC偏置 + 脉动磁密', 'Bdc = L·|IL_dc|/(N·Ae) = ' + (cyc.bDc * 1e3).toFixed(1) + ' mT, ΔB = ' + (cyc.deltaB * 1e3).toFixed(1) + ' mT', '总峰值 Bpk,tot = <strong>' + (cyc.bPkTot * 1e3).toFixed(1) + ' mT</strong> (Bsat=' + (core.bsat * 1e3).toFixed(0) + ' mT)') +
          stepCard('2. iGSE 铁损积分', 'Ve=' + (core.ve * 1e6).toFixed(0) + 'mm³, k=' + core.steinK + ', α=' + core.steinAlpha + ', β=' + core.steinBeta, '单相 ' + core.pCore.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + l.coreTot.toFixed(2) + ' W</strong>') +
          '</div></div></td></tr>';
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
        mHtml += '<tr class="calc-drawer-row"><td colspan="7"><div class="calc-drawer"><div class="calc-grid">' +
          stepCard('1. 直流与谐波铜损', 'Pdc=' + cu.pDc.toFixed(2) + ' W, 综合交流系数 FR,eff=' + cu.frEff.toFixed(3), '单相 Pcu=' + cu.pCu.toFixed(2) + ' W × ' + nAct + '相 = <strong>' + l.copperTot.toFixed(2) + ' W</strong>') +
          '</div></div></td></tr>';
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
        'bb_cap_l', '低压侧电解电容组 CL (19.2V侧)',
        (cap.cLCount || 6) + ' 颗 × ' + ((cap.cLUnit || 1000e-6) * 1e6).toFixed(0) + 'µF (总 ' + (cyc.cLTot * 1e6).toFixed(0) + 'µF)',
        '等效 ' + (cyc.esrLTot * 1e3).toFixed(2) + ' mΩ',
        '总 Icl=' + cyc.iClRms.toFixed(2) + 'A (单颗 ' + l.iClPerCap.toFixed(2) + 'A)',
        l.pCapL,
        'CL 纹波电流损耗与电压纹波',
        'P_CL = I_CL,rms² × ESR_CL,eq = (' + cyc.iClRms.toFixed(2) + ')² × ' + (cyc.esrLTot * 1e3).toFixed(2) + 'mΩ',
        '<strong>' + l.pCapL.toFixed(2) + ' W</strong> · 峰峰值纹波 ΔVL = ' + (cyc.deltaVLpp * 1e3).toFixed(1) + ' mV'
      );
      addPassRow(
        'bb_cap_h', '高压侧电解电容组 CH (50V侧)',
        (cap.cHCount || 6) + ' 颗 × ' + ((cap.cHUnit || 680e-6) * 1e6).toFixed(0) + 'µF (总 ' + (cyc.cHTot * 1e6).toFixed(0) + 'µF)',
        '等效 ' + (cyc.esrHTot * 1e3).toFixed(2) + ' mΩ',
        '总 Ich=' + cyc.iChRms.toFixed(2) + 'A (单颗 ' + l.iChPerCap.toFixed(2) + 'A)',
        l.pCapH,
        'CH 纹波电流损耗与电压纹波',
        'P_CH = I_CH,rms² × ESR_CH,eq = (' + cyc.iChRms.toFixed(2) + ')² × ' + (cyc.esrHTot * 1e3).toFixed(2) + 'mΩ',
        '<strong>' + l.pCapH.toFixed(2) + ' W</strong> · 峰峰值纹波 ΔVH = ' + (cyc.deltaVHpp * 1e3).toFixed(1) + ' mV'
      );
      addPassRow(
        'bb_bus', '低压/高压母排与 PCB 寄生阻抗',
        'Rbus,L + Rbus,H',
        ((cap.rBusL || 0.00015) * 1e3).toFixed(2) + ' / ' + ((cap.rBusH || 0.0003) * 1e3).toFixed(2) + ' mΩ',
        'IL,tot=' + cyc.iLTotRms.toFixed(1) + 'A · IH,tot=' + cyc.iHTotRms.toFixed(1) + 'A',
        l.pBusTot,
        '母排汇流损耗',
        'Pbus = IL,tot,rms²·Rbus,L + IH,tot,rms²·Rbus,H',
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

  DABCyclo.BBLosses = {
    toggleRow: toggleRow,
    setAllExpanded: setAllExpanded,
    renderDonutChart: renderDonutChart,
    renderMechanismChart: renderMechanismChart,
    renderTables: renderTables
  };
})(window);
