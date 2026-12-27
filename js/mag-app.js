(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var MagCat = DABCyclo.MagCatalog;
  var MagMesh = DABCyclo.MagMesh;
  var MagCAD2D = DABCyclo.MagCAD2D;
  var MagPhys = DABCyclo.MagPhysics;
  var Mag3D = DABCyclo.Mag3D;
  var MagVis = DABCyclo.MagVisuals;
  var DABPresets = DABCyclo.Presets;

  var state = {
    activePresetId: 'mag_bb_ccm',
    params: null,
    sol: null,
    sweeps: null,
    optRes: null,
    lastSpecMd: '',
    view3D: {
      mode: 'thermal',    // 'thermal' | 'flux' | 'current' | 'cad'
      cutaway: 0.45,
      yaw: 0.58,
      pitch: 0.36,
      zoom: 1.05,
      autoRotate: false,
      animT: 0,
      importedMesh: null
    },
    map2DMode: 'CAD',     // 'CAD' | 'H' | 'T' | 'P'
    rafId: null,
    lastTs: 0
  };

  function $(id) {
    return document.getElementById(id);
  }

  function populatePresets() {
    var strip = $('mag-preset-strip');
    if (!strip) return;
    strip.innerHTML = MagCat.MAG_PRESETS.map(function (p) {
      return '<button type="button" class="preset-btn' + (p.id === state.activePresetId ? ' active' : '') +
        '" data-mag-preset="' + p.id + '" title="' + p.desc + '">' + p.label + '</button>';
    }).join('');
  }

  var customCoreOnSaved = null;

  function openCustomCoreModal(prefill, onSaved) {
    customCoreOnSaved = (typeof onSaved === 'function') ? onSaved : null;
    var c = prefill || MagPhys.resolveCore(state.params);
    var isMin = !!(prefill && prefill._minimal);
    if ($('mc-name')) $('mc-name').value = (c.name || '自定义磁芯').replace(/\s*\(自定义\)$/, '') + (prefill ? '' : ' (定制)');
    if ($('mc-shape')) $('mc-shape').value = (c.shape && c.shape !== 'CUSTOM3D') ? c.shape : 'OTHER';
    if ($('mc-ae')) $('mc-ae').value = (c.ae !== undefined && c.ae !== null) ? c.ae : '';
    if ($('mc-le')) $('mc-le').value = (c.le !== undefined && c.le !== null) ? c.le : '';
    if ($('mc-ve')) $('mc-ve').value = (c.ve !== undefined && c.ve !== null) ? c.ve : '';
    if ($('mc-mlt')) $('mc-mlt').value = isMin ? (c.mlt || '') : (c.mlt !== undefined ? c.mlt : '');
    if ($('mc-aw')) $('mc-aw').value = isMin ? '' : (c.aw !== undefined ? c.aw : '');
    if ($('mc-bw')) $('mc-bw').value = isMin ? '' : (c.bw !== undefined ? c.bw : '');
    if ($('mc-hw')) $('mc-hw').value = isMin ? '' : (c.hw !== undefined ? c.hw : '');
    if ($('mc-cdim')) $('mc-cdim').value = isMin ? '' : (c.centerDim !== undefined ? c.centerDim : '');
    if ($('mc-ol')) $('mc-ol').value = isMin ? '' : (c.outerL !== undefined ? c.outerL : '');
    if ($('mc-ow')) $('mc-ow').value = isMin ? '' : (c.outerW !== undefined ? c.outerW : '');
    if ($('mc-oh')) $('mc-oh').value = isMin ? '' : (c.outerH !== undefined ? c.outerH : '');
    if ($('mc-mass')) $('mc-mass').value = isMin ? '' : (c.massG !== undefined ? c.massG : '');
    if ($('mc-cost')) $('mc-cost').value = isMin ? '' : (c.unitCostCny !== undefined ? c.unitCostCny : '');
    if ($('mag-custom-core-modal')) $('mag-custom-core-modal').classList.remove('hidden');
  }

  function populateCoreSelect() {
    var sel = $('mag-sel-core');
    if (!sel) return;
    var groups = {
      PQ: { label: 'PQ 罐形圆芯', items: [] },
      EE: { label: 'EE 矩形中柱', items: [] },
      ETD: { label: 'ETD 圆形中柱', items: [] },
      RM: { label: 'RM 紧凑屏蔽芯', items: [] },
      PLANAR: { label: '扁平 Planar E', items: [] },
      TOROID: { label: '环形磁芯 Toroid', items: [] },
      CUSTOM: { label: '自定义 / 3D 导入磁芯', items: [] }
    };
    var all = MagCat.getAllCores ? MagCat.getAllCores() : MagCat.CORE_CATALOG;
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      if (c.isCustom) groups.CUSTOM.items.push(c);
      else if (groups[c.shape]) groups[c.shape].items.push(c);
    }
    sel.innerHTML = Object.keys(groups).filter(function (k) { return groups[k].items.length > 0; }).map(function (k) {
      var g = groups[k];
      return '<optgroup label="' + g.label + '">' + g.items.map(function (c) {
        return '<option value="' + c.id + '">' + c.name + ' (Ae=' + c.ae + 'mm², Aw=' + c.aw + 'mm²)</option>';
      }).join('') + '</optgroup>';
    }).join('');
    if (state.params) {
      sel.value = state.params.coreId;
      if ($('mag-btn-del-core')) {
        $('mag-btn-del-core').classList.toggle('hidden', !MagCat.isCustomCore(state.params.coreId));
      }
    }
  }

  function syncMaterialDropdowns() {
    var p = state.params;
    var catSel = $('mag-sel-mat-cat');
    var venSel = $('mag-sel-mat-vendor');
    var grdSel = $('mag-sel-mat-grade');
    if (!catSel || !venSel || !grdSel || !DABPresets) return;

    var cats = DABPresets.getCoreCategories();
    catSel.innerHTML = cats.map(function (c) { return '<option value="' + c.id + '">' + c.label + '</option>'; }).join('');
    catSel.value = p.coreCat;

    var vens = DABPresets.getCoreVendors(p.coreCat);
    venSel.innerHTML = vens.map(function (v) { return '<option value="' + v + '">' + v + '</option>'; }).join('');
    if (vens.indexOf(p.coreVendor) < 0 && vens.length) p.coreVendor = vens[0];
    venSel.value = p.coreVendor;

    var grades = DABPresets.getCoreGrades(p.coreCat, p.coreVendor);
    grdSel.innerHTML = grades.map(function (g) { return '<option value="' + g.grade + '">' + g.grade + '</option>'; }).join('');
    if (!grades.some(function (g) { return g.grade === p.coreGrade; }) && grades.length) p.coreGrade = grades[0].grade;
    grdSel.value = p.coreGrade;
  }

  function applySelectedMaterial(recompute) {
    var p = state.params;
    var mat = DABPresets && DABPresets.findCoreMaterial(p.coreCat, p.coreVendor, p.coreGrade);
    if (mat) {
      p.steinK = mat.k;
      p.steinA = mat.alpha;
      p.steinB = mat.beta;
      p.bsat = mat.bsat;
    }
    var meta = MagCat.getMaterialMeta(p.coreCat, p.coreGrade);
    p.coreMuR = meta.muR;
    p.tCurie = meta.tCurie;
    if (meta.distributedGap) p.autoGap = false;
    syncInputsFromParams();
    if (recompute) recomputeAll();
  }

  function populateStandardWireSelect() {
    var sel = $('mag-sel-stdwire-p');
    if (!sel || !state.params || !MagCat.STANDARD_WIRES) return;
    var list = MagCat.STANDARD_WIRES[state.params.wireTypePri] || [];
    sel.innerHTML = '<option value="">— 点选标准可采购线规一键填入 —</option>' + list.map(function (it, idx) {
      return '<option value="' + idx + '">' + it.label + '</option>';
    }).join('');
  }

  function syncInputsFromParams() {
    var p = state.params;
    var isTr = p.compType === 'transformer';
    var setVal = function (id, val) { var el = $(id); if (el) el.value = val; };

    if ($('mag-type-ind')) $('mag-type-ind').classList.toggle('active', !isTr);
    if ($('mag-type-tr')) $('mag-type-tr').classList.toggle('active', isTr);
    if ($('mag-sec-winding-box')) $('mag-sec-winding-box').classList.toggle('hidden', !isTr);
    if ($('mag-tr-excit-row')) $('mag-tr-excit-row').classList.toggle('hidden', !isTr);
    if ($('mag-ind-excit-row')) $('mag-ind-excit-row').classList.toggle('hidden', isTr);
    if ($('mag-row-faraday')) $('mag-row-faraday').classList.toggle('hidden', !isTr);

    var hasLc = !!(p.importedWave && p.importedWave.lineCycleEnv);
    if ($('mag-row-linecycle')) $('mag-row-linecycle').classList.toggle('hidden', !hasLc);
    if ($('mag-chk-linecycle')) $('mag-chk-linecycle').checked = p.useLineCycleAvg !== false;

    if ($('mag-wave-source-badge')) $('mag-wave-source-badge').textContent = p.waveSourceLabel || '参数化激励';
    setVal('mag-num-fs', (p.fs / 1e3).toFixed(1));
    setVal('mag-num-targetl', (p.targetL * 1e6).toFixed(2));
    setVal('mag-num-idc', p.iDc.toFixed(1));
    setVal('mag-num-di', p.deltaI.toFixed(1));
    setVal('mag-num-duty', (p.duty * 100).toFixed(1));
    setVal('mag-num-ovl', (p.overloadFactor || 1.3).toFixed(1));
    setVal('mag-num-ovl-tr', (p.overloadFactor || 1.3).toFixed(1));
    setVal('mag-num-irms-p', p.iRmsPri.toFixed(1));
    setVal('mag-num-irms-s', p.iRmsSec.toFixed(1));
    setVal('mag-num-vpri', p.vPriExcit.toFixed(1));

    setVal('mag-sel-core', p.coreId);
    setVal('mag-sel-nstack', String(p.nStack || 1));
    if ($('mag-btn-del-core')) $('mag-btn-del-core').classList.toggle('hidden', !MagCat.isCustomCore(p.coreId));
    var curCore = MagPhys.resolveCore(p);
    setVal('mag-cal-ae', curCore.ae);
    setVal('mag-cal-amin', curCore.amin);
    setVal('mag-cal-ve', curCore.ve);
    setVal('mag-cal-le', curCore.le);
    setVal('mag-cal-aw', curCore.aw);
    setVal('mag-cal-bw', curCore.bw);
    setVal('mag-cal-hw', curCore.hw);
    setVal('mag-cal-mlt', curCore.mlt);
    setVal('mag-cal-cdim', curCore.centerDim);
    if ($('mag-core-meta-line')) {
      $('mag-core-meta-line').textContent = '外形 ' + curCore.outerL + '×' + curCore.outerW + '×' + curCore.outerH + 'mm · Amin/Ae=' + ((curCore.amin / Math.max(curCore.ae, 1)) * 100).toFixed(0) + '% · 质量 ' + curCore.massG + 'g';
    }
    if ($('mag-mesh-ctrl-box')) $('mag-mesh-ctrl-box').classList.toggle('hidden', !state.view3D.importedMesh);
    if ($('mag-btn-view-slice')) $('mag-btn-view-slice').classList.toggle('hidden', !state.view3D.importedMesh);
    if ($('mag-chk-use-mesh')) $('mag-chk-use-mesh').checked = !!p.useImportedMesh;

    // Shared-Leg Magnetic Integration inputs sync
    if (!p.integrated) p.integrated = JSON.parse(JSON.stringify(MagCat.DEFAULT_MAG_INTEGRATED));
    var ig = p.integrated;
    var igOn = !!ig.enabled;
    var igTopo = ig.topo || 'tr_lr';
    var is3U = igTopo === 'tr1_tr2_lr';
    var isDualTr = igTopo === 'tr1_tr2';
    if ($('mag-chk-integ-en')) $('mag-chk-integ-en').checked = igOn;
    if ($('mag-integ-body')) $('mag-integ-body').classList.toggle('hidden', !igOn);
    if ($('mag-integ-status-badge')) {
      $('mag-integ-status-badge').textContent = igOn ? (is3U ? '3单元磁集成' : (isDualTr ? '双变磁集成' : '2单元磁集成')) : '独立磁芯';
    }
    setVal('mag-sel-integ-topo', igTopo);
    setVal('mag-ig-laux', (ig.auxIndUh || 30).toFixed(1));
    setVal('mag-ig-naux', Math.round(ig.auxTurns || 12));
    setVal('mag-ig-irms', (ig.auxIRms || 0).toFixed(1));
    setVal('mag-ig-phase', (ig.auxPhaseDeg || 0).toFixed(0));
    setVal('mag-ig-idc', (ig.auxIDc || 0).toFixed(1));
    setVal('mag-ig-bsataux', (ig.auxBsat || 0.41).toFixed(2));
    setVal('mag-ig-aeaux', Math.round(ig.auxAeMm2 || curCore.ae));
    setVal('mag-ig-veaux', Math.round(ig.auxVeMm3 || curCore.ve));
    setVal('mag-ig-shA-pol', ig.shAPol || 'subtractive');
    setVal('mag-ig-shA-ae', Math.round(ig.shAAeMm2 || 165));
    setVal('mag-ig-shA-ve', Math.round(ig.shAVeMm3 || 11000));
    setVal('mag-ig-kA1', (typeof ig.kA1 === 'number' ? ig.kA1 : 0.50).toFixed(2));
    setVal('mag-ig-kA2', (typeof ig.kA2 === 'number' ? ig.kA2 : 0.50).toFixed(2));
    setVal('mag-ig-kALr', (typeof ig.kALr === 'number' ? ig.kALr : 0.20).toFixed(2));
    setVal('mag-ig-shB-pol', ig.shBPol || 'subtractive');
    setVal('mag-ig-shB-ae', Math.round(ig.shBAeMm2 || 185));
    setVal('mag-ig-shB-ve', Math.round(ig.shBVeMm3 || 11500));
    setVal('mag-ig-kB1', (typeof ig.kB1 === 'number' ? ig.kB1 : 0.50).toFixed(2));
    setVal('mag-ig-kBLr', (typeof ig.kBLr === 'number' ? ig.kBLr : 0.75).toFixed(2));
    if ($('mag-ig-lrout')) $('mag-ig-lrout').checked = !!ig.lrHasOuterLeg;
    if ($('mag-ig-shB-box')) $('mag-ig-shB-box').classList.toggle('hidden', !is3U);
    if ($('mag-ig-cell-kALr')) $('mag-ig-cell-kALr').classList.toggle('hidden', !is3U);
    ['mag-ig-cell-laux', 'mag-ig-cell-naux', 'mag-ig-cell-irms', 'mag-ig-cell-phase', 'mag-ig-cell-idc'].forEach(function (cid) {
      if ($(cid)) $(cid).classList.toggle('hidden', isDualTr);
    });
    if ($('mag-ig-shA-title')) {
      $('mag-ig-shA-title').textContent = is3U ? '共用边柱 A (T1 / T2) 参数' : (isDualTr ? '共用边柱 (T1 / T2) 参数' : '共用边柱 (主磁件 / Lr) 参数');
    }
    if ($('mag-ig-aux-title')) {
      $('mag-ig-aux-title').textContent = isDualTr ? '辅助变压器 T2 磁芯参数 (与 T1 电压同源)' : '辅助电感 Lr 励磁与磁芯参数';
    }
    if ($('mag-ig-flux-src-note')) {
      $('mag-ig-flux-src-note').textContent = (ig.importedAuxFlux && ig.importedAuxFlux.label)
        ? ('✓ ' + ig.importedAuxFlux.label)
        : (isDualTr ? 'T2 与 T1 原边并联同电压励磁，可切换反相/同相观测共用柱抵消效果' : '当前辅助磁通：参数化合成（可点上方一键导入 DAB 实测波形）');
    }

    syncMaterialDropdowns();
    setVal('mag-num-mur', p.coreMuR);
    setVal('mag-num-bsat', p.bsat);
    setVal('mag-num-tcurie', p.tCurie || 220);

    if ($('mag-chk-autogap')) $('mag-chk-autogap').checked = !!p.autoGap;
    setVal('mag-num-gap', p.gapTotalMm.toFixed(2));
    setVal('mag-sel-ngaps', String(p.nGaps));
    setVal('mag-sel-gaploc', p.gapLocation || 'center');
    setVal('mag-num-standoff', p.gapStandoffMm.toFixed(1));
    if ($('mag-num-gap')) $('mag-num-gap').disabled = !!p.autoGap;

    setVal('mag-num-np', p.turnsPri);
    setVal('mag-sel-wire-p', p.wireTypePri);
    populateStandardWireSelect();
    setVal('mag-num-dim-p', p.wireDimPri);
    setVal('mag-num-wid-p', p.wireWidthPri);
    setVal('mag-num-litz-p', p.litzStrandsPri);
    setVal('mag-num-npar-p', p.nParPri);
    if ($('mag-cell-litz-p')) $('mag-cell-litz-p').classList.toggle('hidden', p.wireTypePri !== 'litz');
    if ($('mag-cell-wid-p')) $('mag-cell-wid-p').classList.toggle('hidden', p.wireTypePri === 'round' || p.wireTypePri === 'litz');
    if ($('mag-lbl-dim-p')) {
      $('mag-lbl-dim-p').textContent = p.wireTypePri === 'edgewise' ? '立绕轴向厚度 (mm)' : (p.wireTypePri === 'litz' ? '单股线径 (mm)' : '线径/铜厚 (mm)');
    }
    if ($('mag-lbl-wid-p')) {
      $('mag-lbl-wid-p').textContent = p.wireTypePri === 'edgewise' ? '立绕径向宽边 (mm)' : '线宽/箔宽 (mm)';
    }
    if ($('mag-row-transposed')) {
      $('mag-row-transposed').classList.toggle('hidden', p.wireTypePri === 'litz' || (p.nParPri || 1) <= 1);
    }
    if ($('mag-chk-transposed')) $('mag-chk-transposed').checked = !!p.transposedPar;

    setVal('mag-sel-insul-std', p.insulStd || (isTr ? 'reinforced_margin' : 'functional'));
    if ($('mag-chk-faraday')) $('mag-chk-faraday').checked = !!p.faradayShield;

    setVal('mag-num-ns', p.turnsSec);
    setVal('mag-sel-wire-s', p.wireTypeSec);
    setVal('mag-num-dim-s', p.wireDimSec);
    setVal('mag-num-litz-s', p.litzStrandsSec);
    setVal('mag-sel-interleave', p.interleave || 'PSP');

    setVal('mag-sel-cooling', p.coolingMode);
    setVal('mag-sel-potting', p.pottingMode || 'air');
    setVal('mag-sel-insul-class', p.insulClass || 'F');
    setVal('mag-sel-opt-goal', p.optGoal || 'balanced');
    setVal('mag-num-airv', p.airVelocity);
    setVal('mag-num-tamb', p.tAmb);
    setVal('mag-num-rthc', p.rthContact);
    setVal('mag-num-maxt', p.maxHotspotC);
    setVal('mag-num-maxku', (p.maxFillFactor * 100).toFixed(0));
    if ($('mag-cell-airv')) $('mag-cell-airv').classList.toggle('hidden', p.coolingMode !== 'forced');
    if ($('mag-cell-rthc')) $('mag-cell-rthc').classList.toggle('hidden', p.coolingMode !== 'coldplate');
  }

  // Import live current & voltage waveforms directly from Page 1 (DAB) or Page 2 (Buck/Boost)
  function importFromTopology(srcType) {
    var p = state.params;
    if (srcType === 'bb_ind') {
      var bbSnap = (DABCyclo.BBApp && DABCyclo.BBApp.getLiveSnapshot) ? DABCyclo.BBApp.getLiveSnapshot() : null;
      if (!bbSnap || !bbSnap.sol) return;
      var cyc = bbSnap.sol.cycle;
      var bbp = bbSnap.params;
      p.compType = 'inductor';
      p.waveSource = 'bb_ind';
      p.fs = cyc.fs;
      p.duty = cyc.dutyH;
      p.targetL = cyc.L;
      p.iDc = cyc.iLPhDc;
      p.deltaI = cyc.deltaILPh;
      p.iRmsPri = cyc.iLPhRms;
      p.vPriExcit = cyc.vH;
      p.turnsPri = Math.max(Math.round((bbp.mag && bbp.mag.turns) || 6), 2);
      var iArr = Array.prototype.slice.call(cyc.iPh[0]);
      var vArr = [];
      for (var i = 0; i < iArr.length; i++) {
        var vSw = (cyc.vSwPh && cyc.vSwPh[0]) ? cyc.vSwPh[0][i] : ((cyc.gsHPh && cyc.gsHPh[0] && cyc.gsHPh[0][i]) ? cyc.vH : 0);
        vArr.push(cyc.vL - vSw);
      }
      p.waveSourceLabel = '✓ 已导入 Buck/Boost (' + (cyc.isBoost ? 'Boost' : 'Buck') + ' ' + cyc.nActive + '相 ' + bbSnap.sol.subMode + ' @ ' + (cyc.fs / 1e3).toFixed(1) + 'kHz)';
      p.importedWave = { iPri: iArr, vPri: vArr, fs: cyc.fs, label: p.waveSourceLabel };
      p.insulStd = 'functional';
      p.faradayShield = false;
      p.autoGap = true;
    } else if (srcType === 'dab_tr' || srcType === 'dab_lr' || srcType === 'dab_integ') {
      var dabSnap = (DABCyclo.DABApp && DABCyclo.DABApp.getLiveSnapshot) ? DABCyclo.DABApp.getLiveSnapshot() : null;
      if (!dabSnap || !dabSnap.cycle) return;
      var dp = dabSnap.params;
      var lrRes = dabSnap.lineResult;

      // Always solve the TRUE 90° grid-peak switching cycle for worst-case peak saturation check,
      // while integrating the 50Hz full line cycle for true average thermal loss!
      var dc = dabSnap.cycle;
      var peakDeg = dp.thetaDeg || 90;
      if (DABCyclo.Physics && DABCyclo.Physics.solveSwitchingCycle) {
        try {
          var peakSol = DABCyclo.Physics.solveSwitchingCycle(dp, 90);
          if (peakSol && peakSol.ip && peakSol.ir && peakSol.metrics) {
            dc = peakSol;
            peakDeg = 90;
          }
        } catch (e) { /* fallback to current dabSnap.cycle */ }
      }
      var fsDab = dc.fsUsed || dp.fs;

      // Build 50Hz full line-cycle average thermal envelope from DAB lineResult!
      var lcEnv = null;
      if (lrRes && lrRes.profile && lrRes.summary) {
        var prof = lrRes.profile;
        var sm = lrRes.summary;
        var samples = [];
        var nAng = (prof.angles && prof.angles.length) || 0;
        for (var ai = 0; ai < nAng; ai++) {
          samples.push({
            deg: prof.angles[ai],
            fs: (prof.fsArr && prof.fsArr[ai]) || fsDab,
            d1: (prof.d1 && prof.d1[ai]) || 0,
            irRms: (prof.irRms && prof.irRms[ai]) || 0,
            burstDuty: (prof.burstDutyArr && prof.burstDutyArr[ai]) || 1.0
          });
        }
        lcEnv = {
          ipRmsLine: sm.ipRms || dc.metrics.ipRms * 0.72,
          irRmsLine: sm.irRms || dc.metrics.irRms * 0.72,
          fsPeak: fsDab,
          d1Peak: (dc.mod && dc.mod.d1) || 0,
          irRmsPeak: dc.metrics.irRms,
          samples: samples,
          summaryLabel: '50Hz 全工频周期 (' + nAng + '相位点积分均损)'
        };
      }

      if (srcType === 'dab_tr' || srcType === 'dab_integ') {
        p.compType = 'transformer';
        p.waveSource = 'dab_tr';
        p.fs = fsDab;
        p.turnsPri = Math.max(Math.round((dp.mag && dp.mag.np) || 4), 2);
        p.turnsSec = Math.max(Math.round(p.turnsPri / Math.max(dp.n || 0.25, 0.05)), 2);
        p.vPriExcit = dp.vdc;
        p.iRmsPri = dc.metrics.ipRms;
        p.iRmsSec = dc.metrics.irRms;
        p.targetL = dp.lm || 120e-6;
        p.autoGap = false;
        p.gapTotalMm = 0.08;
        p.nGaps = 1;
        p.coreId = 'pq5050';
        p.nStack = 1;
        p.wireTypePri = 'foil';
        p.wireDimPri = 0.50;
        p.wireWidthPri = 24.0;
        p.nParPri = 1;
        p.wireTypeSec = 'litz';
        p.wireDimSec = 0.10;
        p.litzStrandsSec = 240;
        p.interleave = 'PSP';
        p.insulStd = 'reinforced_margin';
        p.useLineCycleAvg = true;
        p.waveSourceLabel = '✓ 已导入 DAB 主变 Tr' + (srcType === 'dab_integ' ? ' + 集成电感 Lr 双波形' : '') + ' (' + peakDeg + '°峰值饱和校核 + 50Hz均损 · ' + dp.modMode + ')';
        p.importedWave = {
          iPri: Array.prototype.slice.call(dc.ip),
          iSec: Array.prototype.slice.call(dc.ir),
          vPri: Array.prototype.slice.call(dc.vab),
          fs: fsDab,
          label: p.waveSourceLabel,
          lineCycleEnv: lcEnv
        };
        if (srcType === 'dab_integ') {
          var dm = dp.mag || {};
          if (!p.integrated) p.integrated = JSON.parse(JSON.stringify(MagCat.DEFAULT_MAG_INTEGRATED));
          var igD = p.integrated;
          igD.enabled = true;
          var isIposDab = dp.trConfig === 'ipos';
          igD.topo = (isIposDab && dm.trSharedCore && dm.lrTrSharedCore) ? 'tr1_tr2_lr' : ((isIposDab && dm.trSharedCore && !dm.lrTrSharedCore) ? 'tr1_tr2' : 'tr_lr');
          var nLrD = Math.max(Math.round(dm.nLr || 12), 1);
          var lrHD = Math.max(dp.lr || 30e-6, 1e-7);
          var phiLrArr = [];
          for (var ji = 0; ji < dc.ir.length; ji++) {
            phiLrArr.push((lrHD * dc.ir[ji]) / nLrD);
          }
          igD.auxIndUh = Number((lrHD * 1e6).toFixed(1));
          igD.auxTurns = nLrD;
          igD.auxIRms = Number(dc.metrics.irRms.toFixed(1));
          igD.auxIDc = 0;
          igD.auxAeMm2 = Number(((dm.aeLr || 2.2e-4) * 1e6).toFixed(1));
          igD.auxVeMm3 = Math.round((dm.veLr || 2.4e-5) * 1e9);
          igD.auxBsat = dm.lrBsat || 0.41;
          igD.auxSteinK = dm.lrSteinK || p.steinK;
          igD.auxSteinA = dm.lrSteinAlpha || p.steinA;
          igD.auxSteinB = dm.lrSteinBeta || p.steinB;
          igD.importedAuxFlux = {
            phiAux: phiLrArr,
            label: '已同步 DAB 实测 Lr(ir) 磁通波形 (' + dc.ir.length + '点 @ ' + peakDeg + '°)'
          };
          if (igD.topo === 'tr1_tr2_lr') {
            igD.shAAeMm2 = Number(((dm.trShareAe || 1.75e-4) * 1e6).toFixed(1));
            igD.shAVeMm3 = Math.round((dm.trShareVe || 1.6e-5) * 1e9);
            igD.shAPol = dm.trSharePol || 'subtractive';
            igD.kA1 = typeof dm.trShareK1 === 'number' ? dm.trShareK1 : 0.50;
            igD.kA2 = typeof dm.trShareK2 === 'number' ? dm.trShareK2 : 0.50;
            igD.kALr = typeof dm.trShareKLr === 'number' ? dm.trShareKLr : 0.20;
            igD.shBAeMm2 = Number(((dm.lrTrShareAe || 1.75e-4) * 1e6).toFixed(1));
            igD.shBVeMm3 = Math.round((dm.lrTrShareVe || 1.4e-5) * 1e9);
            igD.shBPol = dm.lrTrSharePol || 'subtractive';
            igD.kB1 = typeof dm.lrTrShareK1 === 'number' ? dm.lrTrShareK1 : 0.50;
            igD.kBLr = typeof dm.lrTrShareKLr === 'number' ? dm.lrTrShareKLr : 0.75;
            igD.lrHasOuterLeg = !!dm.lrHasOuterLeg;
          } else if (igD.topo === 'tr1_tr2') {
            igD.shAAeMm2 = Number(((dm.trShareAe || 1.75e-4) * 1e6).toFixed(1));
            igD.shAVeMm3 = Math.round((dm.trShareVe || 1.6e-5) * 1e9);
            igD.shAPol = dm.trSharePol || 'subtractive';
            igD.kA1 = typeof dm.trShareK1 === 'number' ? dm.trShareK1 : 0.50;
            igD.kA2 = typeof dm.trShareK2 === 'number' ? dm.trShareK2 : 0.50;
          } else {
            igD.shAAeMm2 = Number(((dm.lrTrShareAe || 1.75e-4) * 1e6).toFixed(1));
            igD.shAVeMm3 = Math.round((dm.lrTrShareVe || 1.4e-5) * 1e9);
            igD.shAPol = dm.lrTrSharePol || 'subtractive';
            igD.kA1 = typeof dm.lrTrShareK1 === 'number' ? dm.lrTrShareK1 : 0.50;
            igD.kA2 = typeof dm.lrTrShareKLr === 'number' ? dm.lrTrShareKLr : 0.75;
          }
          // Also apply DAB main core Ae/Ve/Le override
          var curBase = MagPhys.resolveCore(p);
          p.coreOverride = Object.assign({}, curBase, {
            ae: Number(((dm.aeTr || 3.5e-4) * 1e6).toFixed(1)),
            ve: Math.round((dm.veTr || 4.2e-5) * 1e9),
            le: Number(((dm.leTr || 0.12) * 1e3).toFixed(1))
          });
        }
      } else {
        p.compType = 'inductor';
        p.waveSource = 'dab_lr';
        p.fs = fsDab;
        p.targetL = dp.lr || 35e-6;
        p.iDc = 0;
        p.deltaI = 2 * dc.metrics.irPk;
        p.iRmsPri = dc.metrics.irRms;
        p.vPriExcit = Math.abs(dc.mod.vac) || 230;
        p.turnsPri = Math.max(Math.round((dp.mag && dp.mag.nLr) || 16), 3);
        p.autoGap = true;
        p.nGaps = 4;
        p.coreId = 'etd59';
        p.nStack = 1;
        p.wireTypePri = 'litz';
        p.wireDimPri = 0.10;
        p.litzStrandsPri = 500;
        p.nParPri = 1;
        p.insulStd = 'functional';
        p.useLineCycleAvg = true;
        p.waveSourceLabel = '✓ 已导入 DAB 谐振电感 Lr (' + peakDeg + '°峰值饱和校核 + 50Hz全周期等效热损)';
        p.importedWave = {
          iPri: Array.prototype.slice.call(dc.ir),
          fs: fsDab,
          label: p.waveSourceLabel,
          lineCycleEnv: lcEnv
        };
      }
    }
    syncInputsFromParams();
    recomputeAll();
    runOptimization();
  }

  // Push engineered magnetics parameters back to Buck/Boost or DAB page
  function writeBackToTopology() {
    if (!state.sol || !state.params) return;
    var p = state.params, s = state.sol;
    var note = $('mag-sync-status');
    if (p.compType === 'inductor' && p.waveSource !== 'dab_lr' && DABCyclo.BBApp && DABCyclo.BBApp.getParams) {
      var bbp = DABCyclo.BBApp.getParams();
      bbp.L = s.magCkt.L;
      bbp.mag.coreCat = p.coreCat;
      bbp.mag.coreVendor = p.coreVendor;
      bbp.mag.coreGrade = p.coreGrade;
      bbp.mag.k = p.steinK;
      bbp.mag.alpha = p.steinA;
      bbp.mag.beta = p.steinB;
      bbp.mag.bsat = p.bsat;
      bbp.mag.ae = s.core.ae * 1e-6;
      bbp.mag.ve = s.core.ve * 1e-9;
      bbp.mag.le = s.core.le * 1e-3;
      bbp.mag.turns = s.windPri.turns;
      bbp.mag.scu = Number(s.windPri.acuMm2.toFixed(2));
      bbp.mag.lcu = Number(s.windPri.lcuM.toFixed(3));
      bbp.mag.dim = p.wireDimPri;
      bbp.mag.layers = s.windPri.layers;
      bbp.mag.wireType = (p.wireTypePri === 'litz' || p.wireTypePri === 'round') ? p.wireTypePri : 'flat';
      DABCyclo.BBApp.applyExternalParams(bbp);
      if (note) note.textContent = '✓ 已将 ' + s.core.name + ' (' + p.coreGrade + ', ' + s.windPri.turns + 'T, ' + (s.magCkt.L * 1e6).toFixed(2) + 'µH) 写回 Buck/Boost 分页！';
    } else if (DABCyclo.DABApp && DABCyclo.DABApp.getParams) {
      var dp = DABCyclo.DABApp.getParams();
      if (p.compType === 'transformer') {
        dp.n = p.turnsPri / Math.max(p.turnsSec, 1);
        dp.mag.trCoreCat = p.coreCat;
        dp.mag.trCoreVendor = p.coreVendor;
        dp.mag.trCoreGrade = p.coreGrade;
        dp.mag.kTr = p.steinK;
        dp.mag.alphaTr = p.steinA;
        dp.mag.betaTr = p.steinB;
        dp.mag.trBsat = p.bsat;
        dp.mag.aeTr = s.core.ae * 1e-6;
        dp.mag.veTr = s.core.ve * 1e-9;
        dp.mag.np = p.turnsPri;
        dp.mag.trPri.scu = Number(s.windPri.acuMm2.toFixed(2));
        dp.mag.trPri.lcu = Number(s.windPri.lcuM.toFixed(3));
        if (s.windSec) {
          dp.mag.trSec.scu = Number(s.windSec.acuMm2.toFixed(2));
          dp.mag.trSec.lcu = Number(s.windSec.lcuM.toFixed(3));
        }
        if (p.integrated && p.integrated.enabled) {
          var igW = p.integrated;
          if (igW.topo === 'tr1_tr2_lr') {
            dp.trConfig = 'ipos';
            dp.mag.trSharedCore = true;
            dp.mag.lrTrSharedCore = true;
            dp.mag.trShareAe = (igW.shAAeMm2 || 165) * 1e-6;
            dp.mag.trShareVe = (igW.shAVeMm3 || 11000) * 1e-9;
            dp.mag.trSharePol = igW.shAPol || 'subtractive';
            dp.mag.trShareK1 = igW.kA1; dp.mag.trShareK2 = igW.kA2; dp.mag.trShareKLr = igW.kALr;
            dp.mag.lrTrShareAe = (igW.shBAeMm2 || 185) * 1e-6;
            dp.mag.lrTrShareVe = (igW.shBVeMm3 || 11500) * 1e-9;
            dp.mag.lrTrSharePol = igW.shBPol || 'subtractive';
            dp.mag.lrTrShareK1 = igW.kB1; dp.mag.lrTrShareKLr = igW.kBLr;
            dp.mag.lrHasOuterLeg = !!igW.lrHasOuterLeg;
          } else if (igW.topo === 'tr1_tr2') {
            dp.trConfig = 'ipos';
            dp.mag.trSharedCore = true;
            dp.mag.trShareAe = (igW.shAAeMm2 || 165) * 1e-6;
            dp.mag.trShareVe = (igW.shAVeMm3 || 11000) * 1e-9;
            dp.mag.trSharePol = igW.shAPol || 'subtractive';
            dp.mag.trShareK1 = igW.kA1; dp.mag.trShareK2 = igW.kA2;
          } else {
            dp.mag.lrTrSharedCore = true;
            dp.mag.lrTrShareAe = (igW.shAAeMm2 || 165) * 1e-6;
            dp.mag.lrTrShareVe = (igW.shAVeMm3 || 11000) * 1e-9;
            dp.mag.lrTrSharePol = igW.shAPol || 'subtractive';
            dp.mag.lrTrShareK1 = igW.kA1; dp.mag.lrTrShareKLr = igW.kA2;
          }
        }
        DABCyclo.DABApp.applyExternalParams(dp);
        if (note) note.textContent = '✓ 已将主变 ' + s.core.name + ' (' + p.turnsPri + ':' + p.turnsSec + (p.integrated && p.integrated.enabled ? ' · 含磁集成共用柱' : '') + ') 参数写回 DAB 周波分页！';
      } else {
        dp.lr = s.magCkt.L;
        dp.mag.lrCoreCat = p.coreCat;
        dp.mag.lrCoreVendor = p.coreVendor;
        dp.mag.lrCoreGrade = p.coreGrade;
        dp.mag.kLr = p.steinK;
        dp.mag.alphaLr = p.steinA;
        dp.mag.betaLr = p.steinB;
        dp.mag.lrBsat = p.bsat;
        dp.mag.aeLr = s.core.ae * 1e-6;
        dp.mag.veLr = s.core.ve * 1e-9;
        dp.mag.nLr = p.turnsPri;
        dp.mag.lrWind.scu = Number(s.windPri.acuMm2.toFixed(2));
        dp.mag.lrWind.lcu = Number(s.windPri.lcuM.toFixed(3));
        DABCyclo.DABApp.applyExternalParams(dp);
        if (note) note.textContent = '✓ 已将谐振电感 ' + s.core.name + ' (' + (s.magCkt.L * 1e6).toFixed(1) + 'µH) 写回 DAB 周波分页！';
      }
    }
  }

  function updateHeaderStatusPill() {
    var pill = $('op-status-pill');
    if (!pill || DABCyclo.activeBranch !== 'magnetics' || !state.sol) return;
    var s = state.sol;
    var warn = s.warnings && s.warnings.length > 0;
    pill.classList.toggle('warn', warn);
    pill.textContent = warn
      ? ('⚠ ' + s.warnings[0])
      : (s.core.name + ' · Ptot=' + s.pTot.toFixed(2) + 'W · Thot=' + s.thermal.tHotspot.toFixed(1) + '°C');
  }

  function updateKpis() {
    var s = state.sol;
    if (!s) return;
    var p = state.params;

    var lcAct = s.lineCycleSummary && s.lineCycleSummary.active;
    if ($('mag-kpi-loss')) $('mag-kpi-loss').textContent = s.pTot.toFixed(2) + ' W';
    if ($('mag-kpi-loss-sub')) {
      $('mag-kpi-loss-sub').textContent = (lcAct ? '50Hz均损 (峰值' + s.pTotPeak.toFixed(1) + 'W) · ' : '') +
        '铁 ' + s.pCoreEff.toFixed(2) + 'W · 铜 ' + (s.pCuPriTot + s.pCuSecTot - s.pFringeTotEff).toFixed(2) + 'W · 边缘 ' + s.pFringeTotEff.toFixed(2) + 'W';
    }

    if ($('mag-kpi-temp')) $('mag-kpi-temp').textContent = s.thermal.tHotspot.toFixed(1) + ' °C';
    if ($('mag-kpi-temp-sub')) $('mag-kpi-temp-sub').textContent = '温升 +' + (s.thermal.tHotspot - s.thermal.tAmb).toFixed(1) + 'K · ' + s.thermal.hotspotName.slice(0, 14);

    if ($('mag-kpi-bpk')) $('mag-kpi-bpk').textContent = (s.magCkt.bPkMin * 1e3).toFixed(0) + ' mT';
    if ($('mag-kpi-bpk-sub')) {
      $('mag-kpi-bpk-sub').textContent = 'Amin局部 (均值' + (s.magCkt.bPk * 1e3).toFixed(0) + ') / Bsat(' + s.thermal.tCoreCenter.toFixed(0) + '°C)=' + (s.magCkt.bsat * 1e3).toFixed(0) + 'mT (' + (s.magCkt.satRatio * 100).toFixed(0) + '%)';
    }
    if ($('mag-bsat-temp-note') && s.magCkt.bsatInfo) {
      var bi = s.magCkt.bsatInfo;
      $('mag-bsat-temp-note').textContent =
        'Bsat 温度降额 (Tc=' + bi.tCurie + '°C): 25°C=' + (bi.bsat25 * 1e3).toFixed(0) + 'mT → 100°C=' + (bi.bsat100 * 1e3).toFixed(0) +
        'mT → 当前芯温 ' + s.thermal.tCoreCenter.toFixed(0) + '°C=' + (bi.bsatEff * 1e3).toFixed(0) + 'mT';
    }

    if ($('mag-kpi-ind')) $('mag-kpi-ind').textContent = (s.magCkt.L * 1e6).toFixed(2) + ' µH';
    if ($('mag-kpi-ind-sub')) {
      $('mag-kpi-ind-sub').textContent = s.magCkt.isDistPowder
        ? ('磁粉芯 μeff=' + s.magCkt.muEff.toFixed(0) + ' · 额定L保留 ' + (s.magCkt.biasCurve ? s.magCkt.biasCurve.lRetRatedPct.toFixed(0) : '--') + '%')
        : ('气隙 ' + s.magCkt.gapTotalMm.toFixed(2) + 'mm (' + s.magCkt.nGaps + '段) · Ff=' + s.magCkt.Ff.toFixed(2));
    }

    if ($('mag-kpi-ku')) $('mag-kpi-ku').textContent = (s.ku * 100).toFixed(1) + '%';
    if ($('mag-kpi-ku-sub')) {
      $('mag-kpi-ku-sub').textContent = 'J=' + s.cuPri.jRms.toFixed(2) + ' A/mm² · FR=' + s.cuPri.frEff.toFixed(2) + ' · MLT=' + s.windPri.actualMltMm.toFixed(0) + 'mm';
    }

    if ($('mag-kpi-cost')) $('mag-kpi-cost').textContent = '¥' + s.cost.totalCny.toFixed(2);
    if ($('mag-kpi-cost-sub')) $('mag-kpi-cost-sub').textContent = s.cost.volCm3.toFixed(1) + ' cm³ · ' + s.cost.totalMassG.toFixed(0) + ' g · 磁芯 ¥' + s.cost.coreCost.toFixed(1);

    // Update auto-solved gap readout if autoGap is active
    if (p.autoGap && $('mag-num-gap')) {
      p.gapTotalMm = Number(s.magCkt.gapTotalMm.toFixed(2));
      $('mag-num-gap').value = p.gapTotalMm.toFixed(2);
    }

    // Warnings bar (Amin + Overload + Window + Thermal Class & Runaway)
    var warnEl = $('mag-diag-strip');
    if (warnEl) {
      var ic = s.thermal.insulClass;
      var rw = s.thermal.runaway;
      var chips = [
        '<span class="diag-chip ' + (s.magCkt.satWarn ? 'warn' : 'ok') + '">Amin 热态饱和: ' + (s.magCkt.bPkMin * 1e3).toFixed(0) + ' / ' + (s.magCkt.bsat * 1e3).toFixed(0) + 'mT (' + (s.magCkt.satRatio * 100).toFixed(0) + '%)</span>',
        '<span class="diag-chip ' + (s.magCkt.ovlSatWarn ? 'warn' : 'ok') + '">' + s.magCkt.overloadFactor.toFixed(1) + '×过流校验: ' + (s.magCkt.bPkOvl * 1e3).toFixed(0) + 'mT' + (s.magCkt.biasCurve ? (' · L留' + s.magCkt.biasCurve.lRetOvlPct.toFixed(0) + '%') : '') + '</span>',
        '<span class="diag-chip ' + (s.fillWarn ? 'warn' : 'ok') + '">窗口利用: 铜 Ku=' + (s.ku * 100).toFixed(1) + '% · 径向 ' + (s.envFillRatio * 100).toFixed(0) + '%</span>',
        '<span class="diag-chip ' + ((ic && ic.warn) || (rw && rw.status === 'danger') ? 'warn' : 'ok') + '">' + (ic ? (ic.id + '级耐温裕量 ' + (ic.marginC >= 0 ? '+' : '') + ic.marginC.toFixed(0) + '°C') : ('热点 ' + s.thermal.tHotspot.toFixed(1) + '°C')) + (rw ? (' · 热失控 G=' + rw.gain.toFixed(2)) : '') + '</span>'
      ];
      warnEl.innerHTML = chips.join('');
    }
    if ($('mag-thermal-safety-note') && s.thermal.insulClass && s.thermal.runaway) {
      var ic2 = s.thermal.insulClass, rw2 = s.thermal.runaway;
      $('mag-thermal-safety-note').textContent =
        '2D FDM 顶/底磁轭 ' + s.thermal.tTopYoke.toFixed(1) + '/' + s.thermal.tBotYoke.toFixed(1) + '°C · ' +
        ic2.id + '级 (' + ic2.limitC + '°C) 裕量 ' + (ic2.marginC >= 0 ? '+' : '') + ic2.marginC.toFixed(0) + '°C · ' + rw2.label;
    }

    // High-Frequency Parasitics, Layer MLT & Safety Insulation Strip (Card 2)
    var paraEl = $('mag-parasitic-strip');
    if (paraEl && s.parasitics) {
      var pr = s.parasitics;
      var pChips = [
        '<span class="diag-chip ok">逐层实算 MLT: ' + s.windPri.actualMltMm.toFixed(1) + 'mm (线长 ' + s.windPri.lcuM.toFixed(2) + 'm · Rdc=' + (s.cuPri.rdc * 1e3).toFixed(2) + 'mΩ)</span>',
        '<span class="diag-chip ' + (pr.srfWarn ? 'warn' : 'ok') + '">层间自电容 Cw=' + pr.cSelfEqPf.toFixed(1) + 'pF · 自谐振 SRF=' + pr.srfMhz.toFixed(2) + 'MHz (' + pr.srfRatio.toFixed(1) + '×fs)</span>'
      ];
      if (p.compType === 'transformer') {
        pChips.push('<span class="diag-chip ' + (pr.cPsEffPf > 180 ? 'warn' : 'ok') + '">共模电容 Cps=' + pr.cPsEffPf.toFixed(0) + 'pF' + (pr.faradayShield ? ' [法拉第屏蔽✓]' : '') + ' · 20V/ns Icm≈' + pr.iCmPeakA.toFixed(1) + 'A</span>');
        pChips.push('<span class="diag-chip ok">漏感 Llk=' + pr.lLeakUh.toFixed(2) + 'µH (副边' + pr.lLeakSecUh.toFixed(2) + 'µH) · 安规 ' + pr.insulStd.hipotKv.toFixed(1) + 'kV</span>');
      } else {
        pChips.push('<span class="diag-chip ' + (s.cuPri.circWarn ? 'warn' : 'ok') + '">气隙端面铁损 ' + (s.buckets.gapCore || 0).toFixed(2) + 'W · 边缘涡流 ' + s.pFringeTotEff.toFixed(2) + 'W' + (s.cuPri.circWarn ? ' · ⚠并绕未换位' : '') + '</span>');
        if (s.magCkt.biasCurve) {
          pChips.push('<span class="diag-chip ok">饱和拐点 Isat(80%)≈' + s.magCkt.biasCurve.iSat80.toFixed(0) + 'A · 额定 L保留 ' + s.magCkt.biasCurve.lRetRatedPct.toFixed(0) + '%</span>');
        }
      }
      paraEl.innerHTML = pChips.join('');
    }
  }

  function update2DLegendText() {
    var el = $('mag-2d-legend-bar');
    if (!el || !state.params) return;
    var standStr = (state.params.gapStandoffMm || 1.5).toFixed(1) + ' mm';
    var baseGapTip = '<strong>① 中柱与线圈间空隙 (' + standStr + ')</strong> = 骨架筒壁 + 气隙避让垫层，用于隔开气隙处向外弧形扩散的强边缘漏磁，大幅抑制内层铜线涡流发热（可在「绕组与气隙」页调节避让距离）；';
    var modeTip = '';
    if (state.map2DMode === 'CAD') {
      modeTip = '<strong>② 当前为纯结构剖面图</strong>：直接按真实毫米比例显示每一匝铜线、气隙位置、黄色虚线边缘漏磁范围与顶部窗口利用率进度条（不含云图底色）。';
    } else if (state.map2DMode === 'H') {
      modeTip = '<strong>② 当前为平滑磁场云图 |H(r,z)|</strong>：背景连续色带表示窗口内磁场强度（深蓝弱 → 青绿中 → 黄红强），气隙口附近的黄红色亮斑即向外扩散的边缘漏磁集中区。';
    } else if (state.map2DMode === 'T') {
      modeTip = '<strong>② 当前为内部温度云图 T(r,z)</strong>：连续色带表示稳态温度分布（蓝低 → 橙高 → 亮黄为最热点 ⊕），可直观观察气隙涡流或铁芯中柱温升集中位置。';
    } else {
      modeTip = '<strong>② 当前为铜内涡流热源图</strong>：仅对铜导体内部着色，显示气隙边缘漏磁在导线内部激发的局部涡流发热密度 (W/cm³)，越靠近气隙越亮。';
    }
    el.innerHTML = baseGapTip + ' ' + modeTip;
  }

  function renderAll() {
    if (!state.sol) return;
    updateKpis();
    updateHeaderStatusPill();
    update2DLegendText();
    Mag3D.render3DView($('mag-canvas-3d'), state.sol, state.params, state.view3D);
    Mag3D.renderWindowCrossSection($('mag-canvas-2d'), state.sol, state.params, state.map2DMode);
    var igCard = $('mag-integ-card');
    var hasIg = !!(state.sol.integrated && state.sol.integrated.enabled);
    if (igCard) igCard.classList.toggle('hidden', !hasIg);
    if (hasIg) {
      if ($('mag-integ-card-badge')) {
        var igR = state.sol.integrated;
        $('mag-integ-card-badge').textContent = igR.topoLabel + ' · ' + (igR.satCount > 0 ? ('⚠ ' + igR.satCount + '柱饱和') : '✓ 各柱安全');
      }
      if (MagVis.renderIntegratedLegFluxChart) MagVis.renderIntegratedLegFluxChart($('mag-canvas-integ-flux'), state.sol);
      if (MagVis.renderIntegratedLegTable) MagVis.renderIntegratedLegTable('mag-integ-leg-table', state.sol);
    }
    MagVis.renderWaveFluxChart($('mag-canvas-wave'), state.sol);
    if (MagVis.renderBiasCurveChart) MagVis.renderBiasCurveChart($('mag-canvas-bias'), state.sol);
    MagVis.renderHarmonicChart($('mag-canvas-harm'), state.sol);
    MagVis.renderLossDonut($('mag-canvas-donut'), state.sol);
    MagVis.renderThermalBars($('mag-canvas-thermal'), state.sol);
    if (state.sweeps) {
      if (MagVis.renderTurnsSweepChart) MagVis.renderTurnsSweepChart($('mag-canvas-sweep-turns'), state.sweeps);
      if (MagVis.renderSecondSweepChart) MagVis.renderSecondSweepChart($('mag-canvas-sweep-second'), state.sweeps);
      if ($('mag-btn-apply-opt-n') && state.sweeps.turnsSweep) {
        $('mag-btn-apply-opt-n').textContent = '一键应用最优匝数 (' + state.sweeps.turnsSweep.optN + 'T)';
      }
    }
    MagVis.renderCalcSteps('mag-calc-steps', state.sol);
    if (state.optRes) {
      MagVis.renderParetoChart($('mag-canvas-pareto'), state.optRes, state.sol);
      MagVis.renderOptRecommendations('mag-opt-cards', 'mag-opt-table-body', state.optRes);
    }
  }

  function recomputeAll() {
    if (!state.params) return;
    state.sol = MagPhys.solveMagnetics(state.params, false);
    if (MagPhys.runSensitivitySweeps) {
      state.sweeps = MagPhys.runSensitivitySweeps(state.params);
    }
    if (DABCyclo.activeBranch === 'magnetics') {
      renderAll();
    }
  }

  function runOptimization() {
    if (!state.params) return;
    state.optRes = MagPhys.runMagneticsOptimization(state.params);
    if ($('mag-opt-summary')) {
      var r = state.optRes;
      var modeTag = r.optGoal === 'weighted' ? '加权效率最优 ' : '效率最优 ';
      $('mag-opt-summary').textContent =
        '已遍历评估 ' + r.totalEvaluated + ' 组标准规格方案（' + r.feasibleCount + ' 组满足约束）· ' +
        '🏆 ' + modeTag + r.effOpt.pTot.toFixed(2) + 'W (' + r.effOpt.sol.core.name + ') · ' +
        '💰 成本最优 ¥' + r.costOpt.costCny.toFixed(2) + ' (' + r.costOpt.sol.core.name + ')' +
        (r.volOpt ? (' · 📦 最小体积 ' + r.volOpt.volCm3.toFixed(1) + 'cm³ (' + r.volOpt.sol.core.name + ')') : '');
    }
    if (DABCyclo.activeBranch === 'magnetics') {
      MagVis.renderParetoChart($('mag-canvas-pareto'), state.optRes, state.sol);
      MagVis.renderOptRecommendations('mag-opt-cards', 'mag-opt-table-body', state.optRes);
    }
  }

  function animTick(ts) {
    if (DABCyclo.activeBranch !== 'magnetics') {
      state.rafId = null;
      return;
    }
    var dt = state.lastTs ? Math.min((ts - state.lastTs) / 1000, 0.05) : 0.016;
    state.lastTs = ts;
    state.view3D.animT = (state.view3D.animT + dt * 0.65) % 1000;
    if (state.view3D.autoRotate) {
      state.view3D.yaw += dt * 0.55;
    }
    if (state.sol) {
      Mag3D.render3DView($('mag-canvas-3d'), state.sol, state.params, state.view3D);
    }
    state.rafId = global.requestAnimationFrame(animTick);
  }

  function ensureAnimRunning() {
    if (!state.rafId && DABCyclo.activeBranch === 'magnetics') {
      state.lastTs = 0;
      state.rafId = global.requestAnimationFrame(animTick);
    }
  }

  function exportJson() {
    if (!state.sol) return;
    var s = state.sol;
    var payload = {
      branch: 'magnetics_3d_design_studio',
      timestamp: new Date().toISOString(),
      params: state.params,
      results: {
        core: s.core.name,
        inductanceUH: s.magCkt.L * 1e6,
        gapTotalMm: s.magCkt.gapTotalMm,
        gapSegments: s.magCkt.nGaps,
        fringingFactor: s.magCkt.Ff,
        bPkMt: s.magCkt.bPk * 1e3,
        bPkMinMt: s.magCkt.bPkMin * 1e3,
        bPkOvlMt: s.magCkt.bPkOvl * 1e3,
        deltaBMt: s.magCkt.deltaB * 1e3,
        actualMltMm: s.windPri.actualMltMm,
        cSelfEqPf: s.parasitics.cSelfEqPf,
        cPsEffPf: s.parasitics.cPsEffPf,
        srfMhz: s.parasitics.srfMhz,
        lLeakUh: s.parasitics.lLeakUh,
        insulStd: s.insulProf.id,
        nStack: s.core.nStack,
        totalLossW: s.pTot,
        coreLossW: s.coreLoss.pTotal,
        copperLossPriW: s.cuPri.pTotal,
        fringingEddyLossW: s.field2D.pFringeTot,
        hotspotC: s.thermal.tHotspot,
        hotspotLocation: s.thermal.hotspotName,
        fillFactor: s.ku,
        bomCostCny: s.cost.totalCny
      }
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'magnetics-' + s.core.id + '-' + state.params.compType + '.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function wireEvents() {
    if ($('branch-btn-mag')) {
      $('branch-btn-mag').addEventListener('click', function () {
        if (DABCyclo.BBApp && DABCyclo.BBApp.switchBranch) DABCyclo.BBApp.switchBranch('magnetics');
      });
    }

    // Presets
    if ($('mag-preset-strip')) {
      $('mag-preset-strip').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-mag-preset]');
        if (!btn) return;
        state.activePresetId = btn.getAttribute('data-mag-preset');
        state.params = MagCat.createParams(state.activePresetId);
        populatePresets();
        syncInputsFromParams();
        recomputeAll();
        runOptimization();
      });
    }

    // Sidebar tabs
    var sTabs = document.querySelectorAll('[data-mag-side-tab]');
    for (var i = 0; i < sTabs.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var t = btn.getAttribute('data-mag-side-tab');
          for (var j = 0; j < sTabs.length; j++) sTabs[j].classList.toggle('active', sTabs[j] === btn);
          ['core', 'wind', 'therm'].forEach(function (k) {
            var pane = $('mag-side-pane-' + k);
            if (pane) pane.classList.toggle('hidden', k !== t);
          });
        });
      })(sTabs[i]);
    }

    // Component type toggle
    if ($('mag-type-ind')) $('mag-type-ind').addEventListener('click', function () { state.params.compType = 'inductor'; state.params.insulStd = 'functional'; state.params.faradayShield = false; state.params.importedWave = null; syncInputsFromParams(); recomputeAll(); });
    if ($('mag-type-tr')) $('mag-type-tr').addEventListener('click', function () { state.params.compType = 'transformer'; state.params.insulStd = 'reinforced_margin'; state.params.importedWave = null; syncInputsFromParams(); recomputeAll(); });

    // Topology waveform import buttons
    if ($('mag-btn-imp-bb')) $('mag-btn-imp-bb').addEventListener('click', function () { importFromTopology('bb_ind'); });
    if ($('mag-btn-imp-dab-tr')) $('mag-btn-imp-dab-tr').addEventListener('click', function () { importFromTopology('dab_tr'); });
    if ($('mag-btn-imp-dab-lr')) $('mag-btn-imp-dab-lr').addEventListener('click', function () { importFromTopology('dab_lr'); });
    if ($('mag-btn-writeback')) $('mag-btn-writeback').addEventListener('click', writeBackToTopology);

    // Core & material inputs + manual geometry calibration + custom core modal + 3D STL/OBJ/STEP dropzone
    if ($('mag-sel-core')) {
      $('mag-sel-core').addEventListener('change', function () {
        state.params.coreId = this.value;
        state.params.coreOverride = null;
        state.params.useImportedMesh = false;
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('mag-sel-nstack')) {
      $('mag-sel-nstack').addEventListener('change', function () {
        state.params.nStack = parseInt(this.value, 10) || 1;
        state.params.coreOverride = null;
        syncInputsFromParams();
        recomputeAll();
      });
    }

    // Inline manual geometry calibration inputs
    var calMap = [
      ['mag-cal-ae', 'ae'], ['mag-cal-amin', 'amin'], ['mag-cal-ve', 've'], ['mag-cal-le', 'le'], ['mag-cal-aw', 'aw'],
      ['mag-cal-bw', 'bw'], ['mag-cal-hw', 'hw'], ['mag-cal-mlt', 'mlt'], ['mag-cal-cdim', 'centerDim']
    ];
    calMap.forEach(function (pair) {
      var el = $(pair[0]);
      if (!el) return;
      el.addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!isFinite(v) || v <= 0) return;
        if (!state.params.coreOverride) {
          var baseC = MagPhys.resolveCore(state.params);
          state.params.coreOverride = JSON.parse(JSON.stringify(baseC));
        }
        state.params.coreOverride[pair[1]] = v;
        if (pair[1] === 'bw' || pair[1] === 'hw') {
          state.params.coreOverride.aw = Number((state.params.coreOverride.bw * state.params.coreOverride.hw).toFixed(1));
          if ($('mag-cal-aw')) $('mag-cal-aw').value = state.params.coreOverride.aw;
        } else if (pair[1] === 'ae' || pair[1] === 'le') {
          state.params.coreOverride.ve = Math.round(state.params.coreOverride.ae * state.params.coreOverride.le);
          if ($('mag-cal-ve')) $('mag-cal-ve').value = state.params.coreOverride.ve;
        }
        recomputeAll();
      });
    });

    if ($('mag-btn-reset-calib')) {
      $('mag-btn-reset-calib').addEventListener('click', function () {
        state.params.coreOverride = null;
        syncInputsFromParams();
        recomputeAll();
      });
    }

    if ($('mag-btn-new-core')) $('mag-btn-new-core').addEventListener('click', function () { openCustomCoreModal(null, null); });
    if ($('mag-btn-save-calib')) $('mag-btn-save-calib').addEventListener('click', function () { openCustomCoreModal(MagPhys.resolveCore(state.params), null); });
    if ($('mag-btn-del-core')) {
      $('mag-btn-del-core').addEventListener('click', function () {
        if (MagCat.deleteCustomCore(state.params.coreId)) {
          state.params.coreId = 'pq3535';
          state.params.coreOverride = null;
          populateCoreSelect();
          syncInputsFromParams();
          recomputeAll();
          if (DABCyclo.BBApp && DABCyclo.BBApp.refreshCoreCatalog) DABCyclo.BBApp.refreshCoreCatalog();
          if (DABCyclo.DABApp && DABCyclo.DABApp.refreshCoreCatalog) DABCyclo.DABApp.refreshCoreCatalog();
        }
      });
    }
    if ($('btn-mc-close')) $('btn-mc-close').addEventListener('click', function () {
      customCoreOnSaved = null;
      if ($('mag-custom-core-modal')) $('mag-custom-core-modal').classList.add('hidden');
    });
    if ($('mag-custom-core-modal')) {
      $('mag-custom-core-modal').addEventListener('click', function (e) {
        if (e.target === $('mag-custom-core-modal')) {
          customCoreOnSaved = null;
          $('mag-custom-core-modal').classList.add('hidden');
        }
      });
    }
    if ($('btn-mc-auto')) {
      $('btn-mc-auto').addEventListener('click', function () {
        var ae = parseFloat($('mc-ae').value) || 200;
        var le = parseFloat($('mc-le').value) || 90;
        var bw = parseFloat($('mc-bw').value) || 24;
        var hw = parseFloat($('mc-hw').value) || 8;
        var cd = parseFloat($('mc-cdim').value) || Math.sqrt((4 / Math.PI) * ae);
        var sh = $('mc-shape') ? $('mc-shape').value : 'PQ';
        var isR = (sh === 'PQ' || sh === 'ETD' || sh === 'RM');
        var ve = Math.round(ae * le);
        var aw = Number((bw * hw).toFixed(1));
        var mlt = Number((isR ? Math.PI * (cd + hw) : (2 * (cd + ae / Math.max(cd, 2)) + Math.PI * hw)).toFixed(1));
        var mass = Math.round(ve * 4.8e-3);
        if ($('mc-ve')) $('mc-ve').value = ve;
        if ($('mc-aw')) $('mc-aw').value = aw;
        if ($('mc-mlt')) $('mc-mlt').value = mlt;
        if ($('mc-mass')) $('mc-mass').value = mass;
        if ($('mc-cost')) $('mc-cost').value = (3.8 + mass * 0.085).toFixed(1);
      });
    }
    if ($('btn-mc-save')) {
      $('btn-mc-save').addEventListener('click', function () {
        var valOrUndef = function (id) {
          var el = $(id);
          if (!el) return undefined;
          var s = String(el.value || '').trim();
          return s === '' ? undefined : s;
        };
        var saved = MagCat.saveCustomCore({
          name: valOrUndef('mc-name') || '自定义磁芯',
          shape: valOrUndef('mc-shape') || 'OTHER',
          ae: valOrUndef('mc-ae') || 200,
          le: valOrUndef('mc-le') || 90,
          ve: valOrUndef('mc-ve'),
          aw: valOrUndef('mc-aw'),
          bw: valOrUndef('mc-bw'),
          hw: valOrUndef('mc-hw'),
          mlt: valOrUndef('mc-mlt'),
          centerDim: valOrUndef('mc-cdim'),
          outerL: valOrUndef('mc-ol'),
          outerW: valOrUndef('mc-ow'),
          outerH: valOrUndef('mc-oh'),
          massG: valOrUndef('mc-mass'),
          unitCostCny: valOrUndef('mc-cost')
        });
        if (saved) {
          populateCoreSelect();
          if (customCoreOnSaved) {
            var cb = customCoreOnSaved;
            customCoreOnSaved = null;
            cb(saved);
          } else {
            state.params.coreId = saved.id;
            state.params.coreOverride = null;
            syncInputsFromParams();
            recomputeAll();
            runOptimization();
          }
          if (DABCyclo.BBApp && DABCyclo.BBApp.refreshCoreCatalog) DABCyclo.BBApp.refreshCoreCatalog();
          if (DABCyclo.DABApp && DABCyclo.DABApp.refreshCoreCatalog) DABCyclo.DABApp.refreshCoreCatalog();
        }
        if ($('mag-custom-core-modal')) $('mag-custom-core-modal').classList.add('hidden');
      });
    }

    // External 3D STL/OBJ/STEP + 2D DXF/SVG/PNG/JPG/PDF Unified Importer & IEC 60205 Calculator
    function applyCadCoreResult(coreObj, sharedLegObj) {
      if (!coreObj) return;
      state.params.coreOverride = JSON.parse(JSON.stringify(coreObj));
      if (sharedLegObj) {
        if (!state.params.integrated) state.params.integrated = JSON.parse(JSON.stringify(MagCat.DEFAULT_MAG_INTEGRATED));
        state.params.integrated.enabled = true;
        if (sharedLegObj.suggestedTopo) state.params.integrated.topo = sharedLegObj.suggestedTopo;
        state.params.integrated.shAAeMm2 = sharedLegObj.aeMm2;
        state.params.integrated.shAVeMm3 = sharedLegObj.veMm3;
        state.params.integrated.shALeMm = sharedLegObj.leMm;
        if (sharedLegObj.auxAeMm2) state.params.integrated.auxAeMm2 = sharedLegObj.auxAeMm2;
      }
      if ($('mag-iec-meta-badge')) {
        $('mag-iec-meta-badge').classList.remove('hidden');
        $('mag-iec-meta-badge').textContent = '✓ IEC 60205 自动计算完成: Ae=' + coreObj.ae + 'mm² · Amin=' + coreObj.amin + 'mm² · Le=' + coreObj.le + 'mm · Ve=' + coreObj.ve + 'mm³' +
          (sharedLegObj ? (' · 🔗 共用柱 Ae=' + sharedLegObj.aeMm2 + 'mm²') : '');
      }
      syncInputsFromParams();
      recomputeAll();
    }

    function saveCadCoreToLib(coreObj) {
      if (!coreObj) return;
      var saved = MagCat.saveCustomCore(coreObj);
      if (saved) {
        populateCoreSelect();
        state.params.coreId = saved.id;
        state.params.coreOverride = null;
        syncInputsFromParams();
        recomputeAll();
        runOptimization();
        if (DABCyclo.BBApp && DABCyclo.BBApp.refreshCoreCatalog) DABCyclo.BBApp.refreshCoreCatalog();
        if (DABCyclo.DABApp && DABCyclo.DABApp.refreshCoreCatalog) DABCyclo.DABApp.refreshCoreCatalog();
        if (DABCyclo.showToast) DABCyclo.showToast('已保存自定义磁芯：' + saved.name);
      }
    }

    function applyImported3DMesh(meshObj) {
      if (!meshObj) return;
      state.view3D.importedMesh = meshObj;
      state.params.useImportedMesh = !!meshObj.hasMesh;
      state.params.coreOverride = JSON.parse(JSON.stringify(meshObj.estimatedCore));
      var an = meshObj.analysis;
      if (an && an.integratedDetected && an.sharedLeg) {
        if (!state.params.integrated) state.params.integrated = JSON.parse(JSON.stringify(MagCat.DEFAULT_MAG_INTEGRATED));
        state.params.integrated.enabled = true;
        state.params.integrated.topo = an.sharedLeg.suggestedTopo || 'tr_lr';
        state.params.integrated.shAAeMm2 = an.sharedLeg.aeMm2;
        state.params.integrated.shAVeMm3 = an.sharedLeg.veMm3;
        state.params.integrated.shALeMm = an.sharedLeg.leMm;
        if (an.sharedLeg.auxAeMm2) state.params.integrated.auxAeMm2 = an.sharedLeg.auxAeMm2;
      }
      if ($('mag-status-3d')) {
        $('mag-status-3d').textContent = '✓ 已导入 ' + meshObj.fileName + ' (' + meshObj.format +
          (meshObj.hasMesh ? (', ' + meshObj.rawTriCount + '面') : '') + ') · ' + (an ? an.method : '已提取尺寸');
      }
      if ($('mag-iec-meta-badge') && an) {
        $('mag-iec-meta-badge').classList.remove('hidden');
        $('mag-iec-meta-badge').textContent = 'IEC 60205: C1=' + an.c1 + ' · C2=' + an.c2 +
          (an.detectedLegs && an.detectedLegs.length ? (' · 识别 ' + an.detectedLegs.length + ' 根磁柱') : '') +
          (an.gapDetectedMm > 0 ? (' · 气隙≈' + an.gapDetectedMm + 'mm') : '') +
          (an.sharedLeg ? (' · 🔗 自动识别共用边柱 Ae=' + an.sharedLeg.aeMm2 + 'mm²') : '');
      }
      syncInputsFromParams();
      recomputeAll();
    }

    if ($('mag-drop-3d') && $('mag-file-3d')) {
      var drop3d = $('mag-drop-3d');
      var file3d = $('mag-file-3d');
      var handle3dFile = function (file) {
        if (!file) return;
        var ext = (file.name || '').toLowerCase().split('.').pop();
        if (['dxf', 'svg', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'pdf'].indexOf(ext) >= 0) {
          if (MagCAD2D && MagCAD2D.openModal) {
            MagCAD2D.openModal({
              file: file,
              currentCore: MagPhys.resolveCore(state.params),
              onApplyCore: applyCadCoreResult,
              onSaveToLib: saveCadCoreToLib
            });
          }
          return;
        }
        if (!MagMesh) return;
        var unit = $('mag-sel-mesh-unit') ? parseFloat($('mag-sel-mesh-unit').value) : 1.0;
        var axis = $('mag-sel-mesh-axis') ? $('mag-sel-mesh-axis').value : 'Y';
        if ($('mag-status-3d')) $('mag-status-3d').textContent = '正在执行 3D 分层切片与 IEC 60205 计算: ' + file.name + ' ...';
        MagMesh.parseFile(file, unit, axis).then(applyImported3DMesh).catch(function (err) {
          if ($('mag-status-3d')) $('mag-status-3d').textContent = '⚠ 解析失败: ' + (err && err.message ? err.message : String(err));
        });
      };
      drop3d.addEventListener('click', function () { file3d.click(); });
      file3d.addEventListener('change', function () { if (file3d.files && file3d.files[0]) handle3dFile(file3d.files[0]); });
      drop3d.addEventListener('dragover', function (e) { e.preventDefault(); drop3d.classList.add('dragover'); });
      drop3d.addEventListener('dragleave', function () { drop3d.classList.remove('dragover'); });
      drop3d.addEventListener('drop', function (e) {
        e.preventDefault();
        drop3d.classList.remove('dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) handle3dFile(e.dataTransfer.files[0]);
      });
    }
    if ($('mag-btn-open-cad2d')) {
      $('mag-btn-open-cad2d').addEventListener('click', function () {
        if (!MagCAD2D || !MagCAD2D.openModal) return;
        MagCAD2D.openModal({
          currentCore: MagPhys.resolveCore(state.params),
          onApplyCore: applyCadCoreResult,
          onSaveToLib: saveCadCoreToLib
        });
      });
    }
    if ($('mag-btn-view-slice')) {
      $('mag-btn-view-slice').addEventListener('click', function () {
        if (!MagCAD2D || !MagCAD2D.openModal || !state.view3D.importedMesh) return;
        MagCAD2D.openModal({
          mesh3D: state.view3D.importedMesh,
          onApplyCore: applyCadCoreResult,
          onSaveToLib: saveCadCoreToLib
        });
      });
    }
    if ($('mag-chk-use-mesh')) {
      $('mag-chk-use-mesh').addEventListener('change', function () {
        state.params.useImportedMesh = this.checked;
        Mag3D.render3DView($('mag-canvas-3d'), state.sol, state.params, state.view3D);
      });
    }
    function reorientCurrentMesh() {
      if (!state.view3D.importedMesh || !MagMesh) return;
      var unit = $('mag-sel-mesh-unit') ? parseFloat($('mag-sel-mesh-unit').value) : 1.0;
      var axis = $('mag-sel-mesh-axis') ? $('mag-sel-mesh-axis').value : 'Y';
      var updated = MagMesh.reorientMesh(state.view3D.importedMesh, unit, axis);
      applyImported3DMesh(updated);
    }
    if ($('mag-sel-mesh-unit')) $('mag-sel-mesh-unit').addEventListener('change', reorientCurrentMesh);
    if ($('mag-sel-mesh-axis')) $('mag-sel-mesh-axis').addEventListener('change', reorientCurrentMesh);
    if ($('mag-btn-clear-mesh')) {
      $('mag-btn-clear-mesh').addEventListener('click', function () {
        state.view3D.importedMesh = null;
        state.params.useImportedMesh = false;
        state.params.coreOverride = null;
        if ($('mag-status-3d')) $('mag-status-3d').textContent = '已清除导入 3D 网格，恢复内置参数化磁芯';
        if ($('mag-iec-meta-badge')) $('mag-iec-meta-badge').classList.add('hidden');
        syncInputsFromParams();
        recomputeAll();
      });
    }

    // Shared-Leg Magnetic Integration Event Wiring
    function ensureInteg() {
      if (!state.params.integrated) state.params.integrated = JSON.parse(JSON.stringify(MagCat.DEFAULT_MAG_INTEGRATED));
      return state.params.integrated;
    }
    if ($('mag-chk-integ-en')) {
      $('mag-chk-integ-en').addEventListener('change', function () {
        ensureInteg().enabled = this.checked;
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('mag-sel-integ-topo')) {
      $('mag-sel-integ-topo').addEventListener('change', function () {
        ensureInteg().topo = this.value;
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('mag-btn-imp-dab-integ')) {
      $('mag-btn-imp-dab-integ').addEventListener('click', function () { importFromTopology('dab_integ'); });
    }
    if ($('mag-btn-integ-preset-pq3')) {
      $('mag-btn-integ-preset-pq3').addEventListener('click', function () {
        var ig = ensureInteg();
        ig.enabled = true; ig.topo = 'tr1_tr2_lr';
        ig.shAPol = 'subtractive'; ig.kA1 = 0.50; ig.kA2 = 0.50; ig.kALr = 0.20;
        ig.shBPol = 'subtractive'; ig.kB1 = 0.50; ig.kBLr = 0.75; ig.lrHasOuterLeg = false;
        syncInputsFromParams(); recomputeAll();
      });
    }
    if ($('mag-btn-integ-preset-2u')) {
      $('mag-btn-integ-preset-2u').addEventListener('click', function () {
        var ig = ensureInteg();
        ig.enabled = true; ig.topo = 'tr_lr';
        ig.shAPol = 'subtractive'; ig.kA1 = 0.50; ig.kA2 = 0.50;
        syncInputsFromParams(); recomputeAll();
      });
    }
    function bindIgNum(id, prop, clearImpFlux) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!isFinite(v)) return;
        var ig = ensureInteg();
        ig[prop] = v;
        if (clearImpFlux) ig.importedAuxFlux = null;
        recomputeAll();
      });
    }
    bindIgNum('mag-ig-laux', 'auxIndUh', true);
    bindIgNum('mag-ig-naux', 'auxTurns', true);
    bindIgNum('mag-ig-irms', 'auxIRms', true);
    bindIgNum('mag-ig-phase', 'auxPhaseDeg', true);
    bindIgNum('mag-ig-idc', 'auxIDc', true);
    bindIgNum('mag-ig-bsataux', 'auxBsat', false);
    bindIgNum('mag-ig-aeaux', 'auxAeMm2', false);
    bindIgNum('mag-ig-veaux', 'auxVeMm3', false);
    bindIgNum('mag-ig-shA-ae', 'shAAeMm2', false);
    bindIgNum('mag-ig-shA-ve', 'shAVeMm3', false);
    bindIgNum('mag-ig-kA1', 'kA1', false);
    bindIgNum('mag-ig-kA2', 'kA2', false);
    bindIgNum('mag-ig-kALr', 'kALr', false);
    bindIgNum('mag-ig-shB-ae', 'shBAeMm2', false);
    bindIgNum('mag-ig-shB-ve', 'shBVeMm3', false);
    bindIgNum('mag-ig-kB1', 'kB1', false);
    bindIgNum('mag-ig-kBLr', 'kBLr', false);
    if ($('mag-ig-shA-pol')) $('mag-ig-shA-pol').addEventListener('change', function () { ensureInteg().shAPol = this.value; recomputeAll(); });
    if ($('mag-ig-shB-pol')) $('mag-ig-shB-pol').addEventListener('change', function () { ensureInteg().shBPol = this.value; recomputeAll(); });
    if ($('mag-ig-lrout')) $('mag-ig-lrout').addEventListener('change', function () { ensureInteg().lrHasOuterLeg = this.checked; recomputeAll(); });

    if ($('mag-sel-mat-cat')) $('mag-sel-mat-cat').addEventListener('change', function () { state.params.coreCat = this.value; syncMaterialDropdowns(); applySelectedMaterial(true); });
    if ($('mag-sel-mat-vendor')) $('mag-sel-mat-vendor').addEventListener('change', function () { state.params.coreVendor = this.value; syncMaterialDropdowns(); applySelectedMaterial(true); });
    if ($('mag-sel-mat-grade')) $('mag-sel-mat-grade').addEventListener('change', function () { state.params.coreGrade = this.value; applySelectedMaterial(true); });

    function bindNum(id, prop, scale, clearImp) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!isFinite(v)) return;
        state.params[prop] = v * (scale || 1);
        if (clearImp) {
          state.params.importedWave = null;
          state.params.waveSourceLabel = '手动参数化励磁波形';
          if ($('mag-wave-source-badge')) $('mag-wave-source-badge').textContent = state.params.waveSourceLabel;
        }
        recomputeAll();
      });
    }
    bindNum('mag-num-fs', 'fs', 1e3, true);
    bindNum('mag-num-targetl', 'targetL', 1e-6, false);
    bindNum('mag-num-idc', 'iDc', 1, true);
    bindNum('mag-num-di', 'deltaI', 1, true);
    bindNum('mag-num-duty', 'duty', 0.01, true);
    bindNum('mag-num-ovl', 'overloadFactor', 1, false);
    bindNum('mag-num-ovl-tr', 'overloadFactor', 1, false);
    bindNum('mag-num-irms-p', 'iRmsPri', 1, true);
    bindNum('mag-num-irms-s', 'iRmsSec', 1, true);
    bindNum('mag-num-vpri', 'vPriExcit', 1, true);
    bindNum('mag-num-mur', 'coreMuR', 1, false);
    bindNum('mag-num-bsat', 'bsat', 1, false);
    bindNum('mag-num-tcurie', 'tCurie', 1, false);
    bindNum('mag-num-gap', 'gapTotalMm', 1, false);
    bindNum('mag-num-standoff', 'gapStandoffMm', 1, false);
    bindNum('mag-num-np', 'turnsPri', 1, false);
    bindNum('mag-num-dim-p', 'wireDimPri', 1, false);
    bindNum('mag-num-wid-p', 'wireWidthPri', 1, false);
    bindNum('mag-num-litz-p', 'litzStrandsPri', 1, false);
    bindNum('mag-num-npar-p', 'nParPri', 1, false);
    bindNum('mag-num-ns', 'turnsSec', 1, false);
    bindNum('mag-num-dim-s', 'wireDimSec', 1, false);
    bindNum('mag-num-litz-s', 'litzStrandsSec', 1, false);
    bindNum('mag-num-airv', 'airVelocity', 1, false);
    bindNum('mag-num-tamb', 'tAmb', 1, false);
    bindNum('mag-num-rthc', 'rthContact', 1, false);
    bindNum('mag-num-maxt', 'maxHotspotC', 1, false);
    bindNum('mag-num-maxku', 'maxFillFactor', 0.01, false);

    if ($('mag-chk-autogap')) {
      $('mag-chk-autogap').addEventListener('change', function () {
        state.params.autoGap = this.checked;
        if ($('mag-num-gap')) $('mag-num-gap').disabled = this.checked;
        recomputeAll();
      });
    }
    if ($('mag-sel-ngaps')) $('mag-sel-ngaps').addEventListener('change', function () { state.params.nGaps = parseInt(this.value, 10) || 1; recomputeAll(); });
    if ($('mag-sel-gaploc')) $('mag-sel-gaploc').addEventListener('change', function () { state.params.gapLocation = this.value; recomputeAll(); });
    if ($('mag-chk-linecycle')) {
      $('mag-chk-linecycle').addEventListener('change', function () {
        state.params.useLineCycleAvg = this.checked;
        recomputeAll();
      });
    }
    if ($('mag-sel-wire-p')) {
      $('mag-sel-wire-p').addEventListener('change', function () {
        state.params.wireTypePri = this.value;
        if (this.value === 'litz') { state.params.wireDimPri = 0.10; state.params.litzStrandsPri = 400; }
        else if (this.value === 'edgewise') { state.params.wireDimPri = 1.50; state.params.wireWidthPri = 5.0; }
        else if (this.value === 'foil') { state.params.wireDimPri = 0.45; }
        else if (this.value === 'pcb') { state.params.wireDimPri = 0.105; }
        else if (this.value === 'round') { state.params.wireDimPri = 1.60; }
        else { state.params.wireDimPri = 1.00; state.params.wireWidthPri = 9.5; }
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('mag-sel-stdwire-p')) {
      $('mag-sel-stdwire-p').addEventListener('change', function () {
        var idx = parseInt(this.value, 10);
        var list = (MagCat.STANDARD_WIRES && MagCat.STANDARD_WIRES[state.params.wireTypePri]) || [];
        var pick = list[idx];
        if (!pick) return;
        if (pick.dim) state.params.wireDimPri = pick.dim;
        if (pick.wid) state.params.wireWidthPri = pick.wid;
        if (pick.strands) state.params.litzStrandsPri = pick.strands;
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('mag-num-npar-p')) {
      $('mag-num-npar-p').addEventListener('input', function () {
        if ($('mag-row-transposed')) {
          $('mag-row-transposed').classList.toggle('hidden', state.params.wireTypePri === 'litz' || (parseInt(this.value, 10) || 1) <= 1);
        }
      });
    }
    if ($('mag-chk-transposed')) {
      $('mag-chk-transposed').addEventListener('change', function () {
        state.params.transposedPar = this.checked;
        recomputeAll();
      });
    }
    if ($('mag-sel-insul-std')) {
      $('mag-sel-insul-std').addEventListener('change', function () {
        state.params.insulStd = this.value;
        recomputeAll();
      });
    }
    if ($('mag-chk-faraday')) {
      $('mag-chk-faraday').addEventListener('change', function () {
        state.params.faradayShield = this.checked;
        recomputeAll();
      });
    }
    if ($('mag-sel-wire-s')) $('mag-sel-wire-s').addEventListener('change', function () { state.params.wireTypeSec = this.value; recomputeAll(); });
    if ($('mag-sel-interleave')) $('mag-sel-interleave').addEventListener('change', function () { state.params.interleave = this.value; recomputeAll(); });
    if ($('mag-sel-cooling')) {
      $('mag-sel-cooling').addEventListener('change', function () {
        state.params.coolingMode = this.value;
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('mag-sel-potting')) {
      $('mag-sel-potting').addEventListener('change', function () {
        state.params.pottingMode = this.value;
        recomputeAll();
      });
    }
    if ($('mag-sel-insul-class')) {
      $('mag-sel-insul-class').addEventListener('change', function () {
        state.params.insulClass = this.value;
        var cls = MagCat.INSUL_CLASSES && MagCat.INSUL_CLASSES[this.value];
        if (cls) {
          state.params.maxHotspotC = cls.designMaxC;
          if ($('mag-num-maxt')) $('mag-num-maxt').value = cls.designMaxC;
        }
        recomputeAll();
      });
    }
    if ($('mag-sel-opt-goal')) {
      $('mag-sel-opt-goal').addEventListener('change', function () {
        state.params.optGoal = this.value;
        runOptimization();
      });
    }
    if ($('mag-btn-apply-opt-n')) {
      $('mag-btn-apply-opt-n').addEventListener('click', function () {
        if (!state.sweeps || !state.sweeps.turnsSweep) return;
        var nBest = state.sweeps.turnsSweep.optN;
        if (state.params.compType === 'transformer') {
          var ratio = state.params.turnsSec / Math.max(state.params.turnsPri, 1);
          state.params.turnsSec = Math.max(2, Math.round(nBest * ratio));
        }
        state.params.turnsPri = nBest;
        syncInputsFromParams();
        recomputeAll();
      });
    }

    // Prototype Winding Spec Sheet Modal (Preview, Copy Markdown, Download .md, Print/PDF)
    function openSpecSheetModal() {
      if (!state.sol || !MagVis.generateWindingSpecSheet) return;
      var doc = MagVis.generateWindingSpecSheet(state.sol, state.params);
      state.lastSpecMd = doc.md;
      if ($('mag-spec-preview')) $('mag-spec-preview').innerHTML = doc.html;
      if ($('mag-spec-status')) $('mag-spec-status').textContent = '已按当前 2D FDM 与电磁仿真结果生成可直接发往磁件厂打样的绕制工艺规格书。';
      if ($('mag-spec-modal')) $('mag-spec-modal').classList.remove('hidden');
    }
    if ($('mag-btn-spec-sheet')) $('mag-btn-spec-sheet').addEventListener('click', openSpecSheetModal);
    if ($('mag-btn-spec-sheet-top')) $('mag-btn-spec-sheet-top').addEventListener('click', openSpecSheetModal);
    if ($('btn-mag-spec-close')) $('btn-mag-spec-close').addEventListener('click', function () { if ($('mag-spec-modal')) $('mag-spec-modal').classList.add('hidden'); });
    if ($('mag-spec-modal')) {
      $('mag-spec-modal').addEventListener('click', function (e) {
        if (e.target === $('mag-spec-modal')) $('mag-spec-modal').classList.add('hidden');
      });
    }
    if ($('btn-mag-spec-copy')) {
      $('btn-mag-spec-copy').addEventListener('click', function () {
        if (!state.lastSpecMd) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(state.lastSpecMd).then(function () {
            if ($('mag-spec-status')) $('mag-spec-status').textContent = '✓ 已复制 Markdown 格式打样规格书到剪贴板！';
          });
        } else {
          if ($('mag-spec-status')) $('mag-spec-status').textContent = '请点击「下载 .md 工艺单」保存完整规格书。';
        }
      });
    }
    if ($('btn-mag-spec-dl')) {
      $('btn-mag-spec-dl').addEventListener('click', function () {
        if (!state.lastSpecMd || !state.sol) return;
        var blob = new Blob([state.lastSpecMd], { type: 'text/markdown;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'winding-spec-' + state.sol.core.id + '-' + state.params.compType + '.md';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        if ($('mag-spec-status')) $('mag-spec-status').textContent = '✓ 已导出 ' + a.download + '！';
      });
    }
    if ($('btn-mag-spec-print')) {
      $('btn-mag-spec-print').addEventListener('click', function () {
        if (!$('mag-spec-preview')) return;
        var w = window.open('', '_blank', 'width=820,height=900');
        if (!w) { window.print(); return; }
        w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>磁件打样绕制工艺规格书</title><style>body{font-family:system-ui,-apple-system,sans-serif;padding:20px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;font-size:12px}th{background:#f1f5f9}.sys-kv-row{display:flex;justify-content:space-between;border-bottom:1px dashed #cbd5e1;padding:3px 0}</style></head><body>' + $('mag-spec-preview').innerHTML + '</body></html>');
        w.document.close();
        w.focus();
        w.print();
      });
    }

    // 3D viewport mode pills, cutaway slider, camera presets & mouse drag/zoom
    var v3Btns = document.querySelectorAll('[data-mag-3d-mode]');
    for (i = 0; i < v3Btns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.view3D.mode = btn.getAttribute('data-mag-3d-mode');
          for (var j = 0; j < v3Btns.length; j++) v3Btns[j].classList.toggle('active', v3Btns[j] === btn);
          Mag3D.render3DView($('mag-canvas-3d'), state.sol, state.params, state.view3D);
        });
      })(v3Btns[i]);
    }
    var m2Btns = document.querySelectorAll('[data-mag-2d-mode]');
    for (i = 0; i < m2Btns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.map2DMode = btn.getAttribute('data-mag-2d-mode');
          for (var j = 0; j < m2Btns.length; j++) m2Btns[j].classList.toggle('active', m2Btns[j] === btn);
          update2DLegendText();
          Mag3D.renderWindowCrossSection($('mag-canvas-2d'), state.sol, state.params, state.map2DMode);
        });
      })(m2Btns[i]);
    }

    if ($('mag-rng-cutaway')) {
      $('mag-rng-cutaway').addEventListener('input', function () {
        state.view3D.cutaway = parseFloat(this.value) || 0;
        if ($('mag-lbl-cutaway')) $('mag-lbl-cutaway').textContent = Math.round(state.view3D.cutaway * 100) + '%';
      });
    }
    if ($('mag-btn-cam-iso')) $('mag-btn-cam-iso').addEventListener('click', function () { state.view3D.yaw = 0.58; state.view3D.pitch = 0.36; state.view3D.zoom = 1.05; });
    if ($('mag-btn-cam-front')) $('mag-btn-cam-front').addEventListener('click', function () { state.view3D.yaw = 0.0; state.view3D.pitch = 0.04; state.view3D.zoom = 1.12; });
    if ($('mag-btn-cam-top')) $('mag-btn-cam-top').addEventListener('click', function () { state.view3D.yaw = 0.0; state.view3D.pitch = 1.35; state.view3D.zoom = 1.05; });
    if ($('mag-btn-spin')) {
      $('mag-btn-spin').addEventListener('click', function () {
        state.view3D.autoRotate = !state.view3D.autoRotate;
        this.classList.toggle('active', state.view3D.autoRotate);
      });
    }

    var cv3d = $('mag-canvas-3d');
    if (cv3d) {
      var dragging = false, lx = 0, ly = 0;
      cv3d.addEventListener('pointerdown', function (e) {
        dragging = true; lx = e.clientX; ly = e.clientY;
        state.view3D.autoRotate = false;
        if ($('mag-btn-spin')) $('mag-btn-spin').classList.remove('active');
        if (cv3d.setPointerCapture) cv3d.setPointerCapture(e.pointerId);
      });
      cv3d.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        var dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        state.view3D.yaw += dx * 0.011;
        state.view3D.pitch = Math.max(-1.35, Math.min(1.42, state.view3D.pitch + dy * 0.010));
      });
      var endDrag = function () { dragging = false; };
      cv3d.addEventListener('pointerup', endDrag);
      cv3d.addEventListener('pointercancel', endDrag);
      cv3d.addEventListener('wheel', function (e) {
        e.preventDefault();
        state.view3D.zoom = Math.max(0.55, Math.min(2.1, state.view3D.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
      }, { passive: false });
    }

    // Optimization triggers & apply candidate buttons
    if ($('mag-btn-run-opt')) $('mag-btn-run-opt').addEventListener('click', runOptimization);
    if ($('mag-btn-run-opt-top')) $('mag-btn-run-opt-top').addEventListener('click', runOptimization);

    function applyCandidateParams(pCand) {
      if (!pCand) return;
      var impKeep = state.params.importedWave;
      var lblKeep = state.params.waveSourceLabel;
      state.params = JSON.parse(JSON.stringify(pCand));
      state.params.importedWave = impKeep;
      state.params.waveSourceLabel = lblKeep;
      syncInputsFromParams();
      recomputeAll();
    }

    if ($('mag-opt-cards')) {
      $('mag-opt-cards').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-mag-apply-opt]');
        if (!btn || !state.optRes) return;
        var k = btn.getAttribute('data-mag-apply-opt');
        var pick = k === 'eff' ? state.optRes.effOpt : (k === 'cost' ? state.optRes.costOpt : (k === 'vol' ? state.optRes.volOpt : state.optRes.balOpt));
        if (pick) applyCandidateParams(pick.params);
      });
    }
    if ($('mag-opt-table-body')) {
      $('mag-opt-table-body').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-mag-apply-row]');
        if (!btn || !state.optRes) return;
        var idx = parseInt(btn.getAttribute('data-mag-apply-row'), 10);
        if (state.optRes.top8[idx]) applyCandidateParams(state.optRes.top8[idx].item.params);
      });
    }

    // Formula modal close
    if ($('mag-btn-close-modal')) {
      $('mag-btn-close-modal').addEventListener('click', function () {
        if ($('mag-formula-modal')) $('mag-formula-modal').classList.add('hidden');
      });
    }
    if ($('mag-formula-modal')) {
      $('mag-formula-modal').addEventListener('click', function (e) {
        if (e.target === $('mag-formula-modal')) $('mag-formula-modal').classList.add('hidden');
      });
    }
  }

  function bootstrap() {
    if (!state.params) state.params = MagCat.createParams(state.activePresetId);
    populatePresets();
    populateCoreSelect();
    syncInputsFromParams();
    wireEvents();
    state.sol = MagPhys.solveMagnetics(state.params, false);
    if (DABCyclo.activeBranch === 'magnetics') {
      onActivate();
    }
  }

  function onActivate() {
    if (!state.params) {
      state.params = MagCat.createParams(state.activePresetId);
      populatePresets();
      populateCoreSelect();
      syncInputsFromParams();
    }
    if (!state.sol) state.sol = MagPhys.solveMagnetics(state.params, false);
    if (!state.sweeps && MagPhys.runSensitivitySweeps) state.sweeps = MagPhys.runSensitivitySweeps(state.params);
    if (!state.optRes) runOptimization();
    renderAll();
    ensureAnimRunning();
  }

  function importJson(data, fileName) {
    if (!data || !data.params) {
      if (DABCyclo.showToast) DABCyclo.showToast('参数文件格式无效', true);
      return false;
    }
    var base = MagCat.createParams(state.activePresetId);
    state.params = Object.assign({}, base, data.params);
    state.params.integrated = Object.assign({}, base.integrated, data.params.integrated || {});
    populateCoreSelect();
    syncInputsFromParams();
    recomputeAll();
    runOptimization();
    if (DABCyclo.showToast) DABCyclo.showToast('已导入磁件参数' + (fileName ? '：' + fileName : ''));
    return true;
  }

  DABCyclo.MagApp = {
    onActivate: onActivate,
    redraw: renderAll,
    exportJson: exportJson,
    importJson: importJson,
    importFromTopology: importFromTopology,
    openCustomCoreModal: openCustomCoreModal,
    refreshCoreCatalog: populateCoreSelect
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
