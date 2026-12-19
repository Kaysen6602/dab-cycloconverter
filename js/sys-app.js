(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var SysOpt = DABCyclo.SysOptimizer;
  var SysVis = DABCyclo.SysVisuals;

  var state = {
    activePresetId: 'sys_3k68_inv',
    params: null,
    baseBb: null,
    baseDab: null,
    result: null,
    loadData: null,
    running: false,
    vbusHoverIdx: null
  };

  function $(id) {
    return document.getElementById(id);
  }

  function pullBaselinesFromPages() {
    state.baseBb = (DABCyclo.BBApp && DABCyclo.BBApp.getParams)
      ? DABCyclo.BBApp.getParams()
      : DABCyclo.BBPresets.createParams();
    state.baseDab = (DABCyclo.DABApp && DABCyclo.DABApp.getParams)
      ? DABCyclo.DABApp.getParams()
      : DABCyclo.Presets.createParams();
    renderBaselineSummary();
  }

  function renderBaselineSummary() {
    var box = $('sys-baseline-summary');
    if (!box || !state.baseBb || !state.baseDab) return;
    var bb = state.baseBb;
    var dab = state.baseDab;
    box.innerHTML =
      '<div class="mag-subbox" style="margin-top:8px;">' +
        '<div class="mag-sub-title">第 1 级 Buck/Boost 基线</div>' +
        '<div>MOS: ' + (bb.qhDev ? bb.qhDev.name : bb.pkgPreset) + ' (' + bb.nParH + '/' + bb.nParL + '并)</div>' +
        '<div>采样: ' + ((bb.rShuntUnit || bb.rShunt) * 1e3).toFixed(2) + 'mΩ × ' + (bb.rShuntNpar || 1) + '并 · 电感磁芯: ' + bb.mag.coreVendor + ' ' + bb.mag.coreGrade + '</div>' +
      '</div>' +
      '<div class="mag-subbox" style="margin-top:8px;">' +
        '<div class="mag-sub-title">第 2 级 DAB 周波基线</div>' +
        '<div>原边 MOS: ' + (dab.priDev ? dab.priDev.name : '') + ' (×' + dab.priNpar + '并)</div>' +
        '<div>副边 MOS: ' + (dab.secDev ? dab.secDev.name : '') + ' (×' + dab.secNpar + '并)</div>' +
        '<div>Tr / Lr 磁芯: ' + (dab.mag.trCoreGrade || 'DMR95') + ' / ' + (dab.mag.lrCoreGrade || 'NPV') + ' · Cr耐压 ' + (dab.mag.vCrRated || 630) + 'V</div>' +
      '</div>';
  }

  function populatePresets() {
    var strip = $('sys-preset-strip');
    if (!strip) return;
    strip.innerHTML = SysOpt.SYS_PRESETS.map(function (p) {
      return '<button type="button" class="preset-btn' + (p.id === state.activePresetId ? ' active' : '') +
        '" data-sys-preset="' + p.id + '" title="' + p.desc + '">' + p.label + '</button>';
    }).join('');
  }

  function syncIacFromPout() {
    var p = state.params;
    var cosPhi = Math.max(Math.abs(Math.cos((p.phiDeg || 0) * Math.PI / 180)), 0.05);
    var iac = p.pOut / Math.max(p.vAcRms * cosPhi, 1);
    if ($('sys-num-iac')) $('sys-num-iac').value = iac.toFixed(2);
    if ($('sys-rng-iac')) $('sys-rng-iac').value = Math.min(Math.max(iac, 1), 35).toFixed(2);
  }

  function syncPoutFromIac(iacVal) {
    var p = state.params;
    var cosPhi = Math.max(Math.abs(Math.cos((p.phiDeg || 0) * Math.PI / 180)), 0.05);
    p.pOut = Math.max(200, Math.min(8000, iacVal * p.vAcRms * cosPhi));
    if ($('sys-num-pout')) $('sys-num-pout').value = p.pOut.toFixed(0);
    if ($('sys-rng-pout')) $('sys-rng-pout').value = Math.min(Math.max(p.pOut, 200), 6000).toFixed(0);
  }

  function syncInputsFromParams() {
    var p = state.params;
    var setVal = function (id, val) { var el = $(id); if (el) el.value = val; };
    if ($('sys-dir-inv')) $('sys-dir-inv').classList.toggle('active', p.dir >= 0);
    if ($('sys-dir-rect')) $('sys-dir-rect').classList.toggle('active', p.dir < 0);
    setVal('sys-num-vdclow', p.vDcLow.toFixed(1));
    setVal('sys-rng-vdclow', Math.min(Math.max(p.vDcLow, 10), 54));
    setVal('sys-num-vac', p.vAcRms.toFixed(0));
    setVal('sys-sel-fg', String(p.fg));
    setVal('sys-num-pout', p.pOut.toFixed(0));
    setVal('sys-rng-pout', Math.min(Math.max(p.pOut, 200), 6000));
    setVal('sys-num-phig', p.phiDeg);
    syncIacFromPout();

    if ($('sys-dec-cap')) $('sys-dec-cap').classList.toggle('active', p.busDecouple !== 'pulsating');
    if ($('sys-dec-pulse')) $('sys-dec-pulse').classList.toggle('active', p.busDecouple === 'pulsating');
    if ($('sys-buscap-inputs')) $('sys-buscap-inputs').classList.toggle('hidden', p.busDecouple === 'pulsating');
    setVal('sys-num-vbrip', p.vBusRipplePct.toFixed(1));
    setVal('sys-num-cbus-uf', p.cBusUnitUf);
    setVal('sys-num-cbus-esr', p.esrBusUnitMo);

    setVal('sys-num-vbmin', p.vBusMin);
    setVal('sys-num-vbmax', p.vBusMax);
    setVal('sys-num-vbsteps', p.vBusSteps);

    if ($('sys-chk-ph2')) $('sys-chk-ph2').checked = p.stage1Phases.indexOf(2) >= 0;
    if ($('sys-chk-ph3')) $('sys-chk-ph3').checked = p.stage1Phases.indexOf(3) >= 0;
    if ($('sys-chk-ph4')) $('sys-chk-ph4').checked = p.stage1Phases.indexOf(4) >= 0;
    setVal('sys-sel-s1ctrl', p.stage1Ctrl);
    setVal('sys-sel-s1pkg', p.stage1PkgMode);
    setVal('sys-num-fs1min', (p.stage1FsMin / 1e3).toFixed(0));
    setVal('sys-num-fs1max', (p.stage1FsMax / 1e3).toFixed(0));
    if ($('sys-chk-autol1')) $('sys-chk-autol1').checked = p.autoDesignL1 !== false;

    setVal('sys-sel-s2mod', p.stage2ModMode);
    setVal('sys-sel-therm', p.thermalMode);
    setVal('sys-num-fs2min', (p.stage2FsMin / 1e3).toFixed(0));
    setVal('sys-num-fs2max', (p.stage2FsMax / 1e3).toFixed(0));
    if ($('sys-chk-s2varfs')) $('sys-chk-s2varfs').checked = p.stage2AllowVarFs !== false;
    if ($('sys-chk-autodabmag')) $('sys-chk-autodabmag').checked = p.autoDesignDabMag !== false;
    setVal('sys-num-tj', p.tj);
  }

  function updateHeaderStatusPill() {
    var pill = $('op-status-pill');
    if (!pill || DABCyclo.activeBranch !== 'cascade' || !state.result || !state.result.best) return;
    var b = state.result.best;
    pill.classList.toggle('warn', b.warnings && b.warnings.length > 0);
    pill.textContent = (b.isInv ? '级联逆变 ' : '级联整流 ') + 'Vbus*=' + b.vBus.toFixed(1) + 'V · η_sys=' + b.etaSys.toFixed(2) + '%';
  }

  function updateKpis() {
    if (!state.result || !state.result.best) return;
    var b = state.result.best;
    var bb = b.bbSol.cycle;
    var dp = b.dabParams;
    var line = b.dabLine;
    var np = dp.mag ? dp.mag.np : 3;
    var ns = dp._trNs || Math.round(np / Math.max(dp.n, 0.05));
    var frKhz = 1 / (2 * Math.PI * Math.sqrt(dp.lr * dp.cr)) / 1e3;

    if ($('sys-dir-badge')) {
      $('sys-dir-badge').textContent = b.isInv ? 'DC → AC 逆变放电模式' : 'AC → DC 整流充电模式';
    }
    if ($('sys-headline-summary')) {
      $('sys-headline-summary').textContent =
        '最优系统方案: Vbus* = ' + b.vBus.toFixed(1) + ' V · η_sys = ' + b.etaSys.toFixed(2) + '% (总损耗 ' + b.pLossTot.toFixed(1) + ' W)';
    }

    if ($('sys-kpi-eff')) $('sys-kpi-eff').textContent = b.etaSys.toFixed(2) + '%';
    if ($('sys-kpi-eff-sub')) $('sys-kpi-eff-sub').textContent = 'Stage1 ' + b.eta1.toFixed(2) + '% × Stage2 ' + b.eta2.toFixed(2) + '%';
    if ($('sys-kpi-loss')) $('sys-kpi-loss').textContent = b.pLossTot.toFixed(1) + ' W';
    if ($('sys-kpi-loss-sub')) $('sys-kpi-loss-sub').textContent = '前级 ' + b.pLoss1.toFixed(1) + 'W · 母线 ' + b.pLossBus.toFixed(1) + 'W · 后级 ' + b.pLoss2.toFixed(1) + 'W';
    if ($('sys-kpi-vbus')) $('sys-kpi-vbus').textContent = b.vBus.toFixed(1) + ' V';
    if ($('sys-kpi-vbus-sub')) {
      var vdsLim = Math.min(b.bbParams.qhDev ? b.bbParams.qhDev.vdsMax : 100, dp.priDev ? dp.priDev.vdsMax : 100);
      $('sys-kpi-vbus-sub').textContent = '前级 D=' + (bb.dutyH * 100).toFixed(1) + '% · ' + vdsLim + 'V管裕量 ' + (vdsLim / Math.max(b.vBus, 1)).toFixed(2) + '×';
    }
    if ($('sys-kpi-fs')) $('sys-kpi-fs').textContent = (bb.fs / 1e3).toFixed(1) + ' / ' + (dp.fs / 1e3).toFixed(1) + ' kHz';
    if ($('sys-kpi-fs-sub')) $('sys-kpi-fs-sub').textContent = 'S1 ' + bb.nActive + '相' + b.bbSol.subMode + ' · S2 ' + dp.modMode + ' (fr=' + frKhz.toFixed(0) + 'k)';
    if ($('sys-kpi-dab')) $('sys-kpi-dab').textContent = np + ':' + ns + ' (' + dp.modMode + ')';
    if ($('sys-kpi-dab-sub')) {
      var prof = line ? line.profile : null;
      var d85 = prof ? ('85°: Dφ=' + prof.dPhi[8].toFixed(2) + ', D1=' + prof.d1[8].toFixed(2) + ', D2=' + prof.d2[8].toFixed(2)) : '--';
      $('sys-kpi-dab-sub').textContent = d85;
    }
    if ($('sys-kpi-ports')) $('sys-kpi-ports').textContent = Math.abs(b.iDcAvg).toFixed(1) + 'A ↔ ' + b.iAcRms.toFixed(1) + 'A';
    if ($('sys-kpi-ports-sub')) $('sys-kpi-ports-sub').textContent = 'Pdc=' + b.pDc.toFixed(0) + 'W ↔ Pac=' + b.pAc.toFixed(0) + 'W';
  }

  function renderAll() {
    if (!state.result || !state.result.best) return;
    updateKpis();
    updateHeaderStatusPill();
    SysVis.renderCascadeSvg('sys-cascade-svg-box', state.result, function (targetBranch) {
      applyBestToBothPages(false);
      if (DABCyclo.BBApp && DABCyclo.BBApp.switchBranch) DABCyclo.BBApp.switchBranch(targetBranch);
    });
    SysVis.renderVbusEffChart($('sys-canvas-vbus-eff'), state.result, state.vbusHoverIdx);
    SysVis.renderVbusLossChart($('sys-canvas-vbus-loss'), state.result, state.vbusHoverIdx);
    SysVis.renderModTrajectoryChart($('sys-canvas-mod-traj'), state.result);
    SysVis.renderDesignCards('sys-design-cards', state.result);
    SysVis.renderSystemDonut($('sys-canvas-loss-donut'), state.result);
    SysVis.renderSystemMechBars($('sys-canvas-loss-mech'), state.result);
    SysVis.renderFullLossTable('sys-full-loss-body', state.result);
    SysVis.renderTopCandidatesTable('sys-top5-body', state.result);
    if (state.loadData) SysVis.renderSystemLoadCurve($('sys-canvas-load-eff'), state.loadData);
  }

  function runOptimization() {
    if (state.running) return;
    state.running = true;
    state.loadData = null;
    if (!state.baseBb || !state.baseDab) pullBaselinesFromPages();

    var btn = $('sys-btn-run-opt');
    if (btn) btn.disabled = true;

    SysOpt.runCascadeOptimization(
      state.params,
      state.baseBb,
      state.baseDab,
      function (pct, msg) {
        if ($('sys-progress-bar')) $('sys-progress-bar').style.width = Math.round(pct * 100) + '%';
        if ($('sys-progress-text')) $('sys-progress-text').textContent = msg;
      },
      function (res) {
        state.running = false;
        state.result = res;
        if (btn) btn.disabled = false;
        renderAll();
      }
    );
  }

  function selectCandidateHighPrecision(candItem, curveIdx) {
    if (!state.result || !candItem) return;
    var full = SysOpt.evaluateCascadedPoint(state.params, state.baseBb, state.baseDab, candItem.cand, true);
    state.result.best = full;
    if (typeof curveIdx === 'number' && curveIdx >= 0 && curveIdx < state.result.vbusCurve.length) {
      state.result.bestCurveIdx = curveIdx;
      state.result.vbusCurve[curveIdx] = full;
    } else {
      for (var i = 0; i < state.result.vbusCurve.length; i++) {
        if (Math.abs(state.result.vbusCurve[i].vBus - full.vBus) <= 2.5) {
          state.result.bestCurveIdx = i;
          break;
        }
      }
    }
    state.loadData = null;
    renderAll();
  }

  function applyBestToBothPages(showNote) {
    if (!state.result || !state.result.best) return;
    var b = state.result.best;
    if (DABCyclo.BBApp && DABCyclo.BBApp.applyExternalParams) {
      DABCyclo.BBApp.applyExternalParams(b.bbParams);
    }
    if (DABCyclo.DABApp && DABCyclo.DABApp.applyExternalParams) {
      DABCyclo.DABApp.applyExternalParams(b.dabParams);
    }
    if (showNote && $('sys-progress-text')) {
      $('sys-progress-text').textContent = '✓ 已将最优方案 (Vbus*=' + b.vBus.toFixed(1) + 'V, S1 ' + b.bbSol.cycle.nActive + '相, S2 ' + b.dabParams.modMode + ') 下发至 Buck/Boost 与 DAB 分页！';
    }
  }

  function exportJson() {
    if (!state.result || !state.result.best) return;
    var b = state.result.best;
    var payload = {
      branch: 'two_stage_cascade_system_optimizer',
      timestamp: new Date().toISOString(),
      sysParams: state.params,
      optimalSummary: {
        direction: b.isInv ? 'DC_TO_AC' : 'AC_TO_DC',
        vBusOptV: b.vBus,
        etaSysPct: b.etaSys,
        etaStage1Pct: b.eta1,
        etaStage2Pct: b.eta2,
        totalLossW: b.pLossTot,
        stage1LossW: b.pLoss1,
        busCapLossW: b.pLossBus,
        stage2LossW: b.pLoss2,
        stage1: {
          nPhases: b.bbSol.cycle.nPhasesTotal,
          nActive: b.bbSol.cycle.nActive,
          subMode: b.bbSol.subMode,
          fs1Hz: b.bbSol.cycle.fs,
          L1H: b.bbSol.cycle.L,
          turns: b.bbParams.mag.turns,
          pkg: b.bbParams.pkgPreset
        },
        stage2: {
          modMode: b.dabParams.modMode,
          fs2Hz: b.dabParams.fs,
          nRatio: b.dabParams.n,
          np: b.dabParams.mag.np,
          ns: b.dabParams._trNs,
          lrH: b.dabParams.lr,
          crF: b.dabParams.cr,
          lmH: b.dabParams.lm
        }
      },
      vbusSweep: state.result.vbusCurve.map(function (pt) {
        return { vBus: pt.vBus, etaSys: pt.etaSys, eta1: pt.eta1, eta2: pt.eta2, pLossTot: pt.pLossTot };
      })
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'cascade-system-opt-' + (b.isInv ? 'inv' : 'rect') + '-' + b.vBus.toFixed(0) + 'V.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function wireEvents() {
    // Presets
    if ($('sys-preset-strip')) {
      $('sys-preset-strip').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-sys-preset]');
        if (!btn) return;
        state.activePresetId = btn.getAttribute('data-sys-preset');
        state.params = SysOpt.createSysParams(state.activePresetId);
        populatePresets();
        syncInputsFromParams();
        runOptimization();
      });
    }

    // Sidebar tabs
    var sTabs = document.querySelectorAll('[data-sys-side-tab]');
    for (var i = 0; i < sTabs.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var t = btn.getAttribute('data-sys-side-tab');
          for (var j = 0; j < sTabs.length; j++) sTabs[j].classList.toggle('active', sTabs[j] === btn);
          ['port', 'bounds', 'dev'].forEach(function (k) {
            var pane = $('sys-side-pane-' + k);
            if (pane) pane.classList.toggle('hidden', k !== t);
          });
        });
      })(sTabs[i]);
    }

    // Direction & decoupling toggles
    if ($('sys-dir-inv')) $('sys-dir-inv').addEventListener('click', function () { state.params.dir = 1; syncInputsFromParams(); runOptimization(); });
    if ($('sys-dir-rect')) $('sys-dir-rect').addEventListener('click', function () { state.params.dir = -1; syncInputsFromParams(); runOptimization(); });
    if ($('sys-dec-cap')) $('sys-dec-cap').addEventListener('click', function () { state.params.busDecouple = 'cap'; syncInputsFromParams(); });
    if ($('sys-dec-pulse')) $('sys-dec-pulse').addEventListener('click', function () { state.params.busDecouple = 'pulsating'; syncInputsFromParams(); });

    // Port numeric/slider bindings
    var bindPair = function (numId, rngId, prop) {
      var n = $(numId), r = $(rngId);
      if (n) n.addEventListener('input', function () { var v = parseFloat(this.value); if (isFinite(v)) { if (r) r.value = v; state.params[prop] = v; if (prop === 'pOut') syncIacFromPout(); } });
      if (r) r.addEventListener('input', function () { var v = parseFloat(this.value); if (isFinite(v)) { if (n) n.value = v; state.params[prop] = v; if (prop === 'pOut') syncIacFromPout(); } });
    };
    bindPair('sys-num-vdclow', 'sys-rng-vdclow', 'vDcLow');
    bindPair('sys-num-pout', 'sys-rng-pout', 'pOut');

    if ($('sys-num-iac')) $('sys-num-iac').addEventListener('input', function () { var v = parseFloat(this.value); if (isFinite(v) && v > 0) { if ($('sys-rng-iac')) $('sys-rng-iac').value = v; syncPoutFromIac(v); } });
    if ($('sys-rng-iac')) $('sys-rng-iac').addEventListener('input', function () { var v = parseFloat(this.value); if (isFinite(v) && v > 0) { if ($('sys-num-iac')) $('sys-num-iac').value = v; syncPoutFromIac(v); } });
    if ($('sys-num-vac')) $('sys-num-vac').addEventListener('input', function () { var v = parseFloat(this.value); if (isFinite(v) && v >= 80) { state.params.vAcRms = v; syncIacFromPout(); } });
    if ($('sys-sel-fg')) $('sys-sel-fg').addEventListener('change', function () { state.params.fg = parseInt(this.value, 10) || 50; });
    if ($('sys-num-phig')) $('sys-num-phig').addEventListener('input', function () { var v = parseFloat(this.value); if (isFinite(v)) { state.params.phiDeg = v; syncIacFromPout(); } });

    var bindSimple = function (id, prop, scale) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () { var v = parseFloat(this.value); if (isFinite(v)) state.params[prop] = v * (scale || 1); });
    };
    bindSimple('sys-num-vbrip', 'vBusRipplePct', 1);
    bindSimple('sys-num-cbus-uf', 'cBusUnitUf', 1);
    bindSimple('sys-num-cbus-esr', 'esrBusUnitMo', 1);
    bindSimple('sys-num-vbmin', 'vBusMin', 1);
    bindSimple('sys-num-vbmax', 'vBusMax', 1);
    bindSimple('sys-num-vbsteps', 'vBusSteps', 1);
    bindSimple('sys-num-fs1min', 'stage1FsMin', 1e3);
    bindSimple('sys-num-fs1max', 'stage1FsMax', 1e3);
    bindSimple('sys-num-fs2min', 'stage2FsMin', 1e3);
    bindSimple('sys-num-fs2max', 'stage2FsMax', 1e3);
    bindSimple('sys-num-tj', 'tj', 1);

    var updatePhaseChecks = function () {
      var arr = [];
      if ($('sys-chk-ph2') && $('sys-chk-ph2').checked) arr.push(2);
      if ($('sys-chk-ph3') && $('sys-chk-ph3').checked) arr.push(3);
      if ($('sys-chk-ph4') && $('sys-chk-ph4').checked) arr.push(4);
      if (!arr.length) { arr.push(4); if ($('sys-chk-ph4')) $('sys-chk-ph4').checked = true; }
      state.params.stage1Phases = arr;
    };
    ['sys-chk-ph2', 'sys-chk-ph3', 'sys-chk-ph4'].forEach(function (id) {
      if ($(id)) $(id).addEventListener('change', updatePhaseChecks);
    });
    if ($('sys-sel-s1ctrl')) $('sys-sel-s1ctrl').addEventListener('change', function () { state.params.stage1Ctrl = this.value; });
    if ($('sys-sel-s1pkg')) $('sys-sel-s1pkg').addEventListener('change', function () { state.params.stage1PkgMode = this.value; });
    if ($('sys-chk-autol1')) $('sys-chk-autol1').addEventListener('change', function () { state.params.autoDesignL1 = this.checked; });
    if ($('sys-sel-s2mod')) $('sys-sel-s2mod').addEventListener('change', function () { state.params.stage2ModMode = this.value; });
    if ($('sys-sel-therm')) $('sys-sel-therm').addEventListener('change', function () { state.params.thermalMode = this.value; });
    if ($('sys-chk-s2varfs')) $('sys-chk-s2varfs').addEventListener('change', function () { state.params.stage2AllowVarFs = this.checked; });
    if ($('sys-chk-autodabmag')) $('sys-chk-autodabmag').addEventListener('change', function () { state.params.autoDesignDabMag = this.checked; });

    // Buttons
    if ($('sys-btn-run-opt')) $('sys-btn-run-opt').addEventListener('click', runOptimization);
    if ($('sys-btn-reopt-top')) $('sys-btn-reopt-top').addEventListener('click', runOptimization);
    if ($('sys-btn-sync-from-pages')) {
      $('sys-btn-sync-from-pages').addEventListener('click', function () {
        pullBaselinesFromPages();
        runOptimization();
      });
    }
    if ($('sys-btn-apply-both')) {
      $('sys-btn-apply-both').addEventListener('click', function () { applyBestToBothPages(true); });
    }
    if ($('sys-btn-load-curve')) {
      $('sys-btn-load-curve').addEventListener('click', function () {
        if (!state.result || !state.result.best) return;
        state.loadData = SysOpt.computeCascadedLoadCurve(state.result.best, state.params);
        SysVis.renderSystemLoadCurve($('sys-canvas-load-eff'), state.loadData);
      });
    }

    // Top-5 candidate click
    if ($('sys-top5-body')) {
      $('sys-top5-body').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-sys-pick]');
        if (!btn || !state.result) return;
        var idx = parseInt(btn.getAttribute('data-sys-pick'), 10);
        if (state.result.topCandidates[idx]) selectCandidateHighPrecision(state.result.topCandidates[idx]);
      });
    }

    // Clickable Vbus curves (eff & stacked loss)
    ['sys-canvas-vbus-eff', 'sys-canvas-vbus-loss'].forEach(function (cid) {
      var cv = $(cid);
      if (!cv) return;
      cv.addEventListener('click', function (e) {
        if (!state.result || !state.result.vbusCurve || !state.result.vbusCurve.length) return;
        var rect = cv.getBoundingClientRect();
        var padL = 50, padR = 20;
        var rel = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / Math.max(rect.width - padL - padR, 10)));
        var idx = Math.round(rel * (state.result.vbusCurve.length - 1));
        selectCandidateHighPrecision(state.result.vbusCurve[idx], idx);
      });
    });

    // Formula modal close
    if ($('sys-btn-close-modal')) {
      $('sys-btn-close-modal').addEventListener('click', function () {
        if ($('sys-formula-modal')) $('sys-formula-modal').classList.add('hidden');
      });
    }
    if ($('sys-formula-modal')) {
      $('sys-formula-modal').addEventListener('click', function (e) {
        if (e.target === $('sys-formula-modal')) $('sys-formula-modal').classList.add('hidden');
      });
    }
  }

  function onActivate() {
    pullBaselinesFromPages();
    if (!state.result && !state.running) {
      runOptimization();
    } else if (state.result) {
      renderAll();
    }
  }

  function bootstrap() {
    state.params = SysOpt.createSysParams(state.activePresetId);
    populatePresets();
    syncInputsFromParams();
    wireEvents();
    pullBaselinesFromPages();

    if (DABCyclo.activeBranch === 'cascade' && DABCyclo.BBApp && DABCyclo.BBApp.switchBranch) {
      DABCyclo.BBApp.switchBranch('cascade');
    }
  }

  DABCyclo.SysApp = {
    onActivate: onActivate,
    redraw: renderAll,
    exportJson: exportJson
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
