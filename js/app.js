(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var _initHash = (global.location && global.location.hash) || '';
  DABCyclo.activeBranch = _initHash === '#buckboost' ? 'buckboost'
    : (_initHash === '#cascade' ? 'cascade'
      : (_initHash === '#magnetics' ? 'magnetics' : 'dab'));
  DABCyclo.AppModalHooks = DABCyclo.AppModalHooks || { onMosImport: null, onCoreMaterial: null };
  var Presets = DABCyclo.Presets;
  var Physics = DABCyclo.Physics;
  var Topology = DABCyclo.Topology;
  var Waveforms = DABCyclo.Waveforms;
  var Losses = DABCyclo.Losses;
  var Analysis = DABCyclo.Analysis;

  var Datasheets = DABCyclo.DatasheetParser;

  var state = {
    activePresetId: 'lv_40v_3k68',
    params: null,
    lineResult: null,
    cycle: null,
    instLoss: null,
    thermalResult: null,
    loadEffData: null,
    sweepData: null,
    bodeData: null,
    map2dData: null,
    map2dMetric: 'efficiency',
    map2dHoverCell: null,
    lutData: null,
    lutPreviewMode: 'c',
    plecsData: null,
    plecsViewMode: 'ctrl', // ctrl | pwm | guide
    tauCursor: 0.12,
    selectedSwitch: 'S1',
    activeWaveTab: 'hf',   // hf | device | line
    activeAnaTab: 'load',  // load | sweep | bode
    lossMode: 'avg',       // always full 360-deg line-cycle integrated average
    playingHf: false,
    playingLf: false,
    lastFrameTs: 0,
    topoHeight: 380,
    hfHoverTau: null,
    hfLineHoverDeg: null,
    devHoverTau: null,
    lineHoverDeg: null,
    loadHoverIdx: null,
    sweepHoverIdx: null,
    bodeHoverIdx: null,
    fftHoverIdx: null,
    allExpOpen: false
  };

  function $(id) {
    return document.getElementById(id);
  }

  function bindPair(numId, rngId, getter, setter, scale) {
    scale = scale || 1;
    var numEl = $(numId);
    var rngEl = $(rngId);
    if (numEl) {
      numEl.addEventListener('input', function () {
        var val = parseFloat(numEl.value);
        if (!isFinite(val)) return;
        if (rngEl) rngEl.value = val;
        setter(val * scale);
      });
    }
    if (rngEl) {
      rngEl.addEventListener('input', function () {
        var val = parseFloat(rngEl.value);
        if (!isFinite(val)) return;
        if (numEl) numEl.value = val;
        setter(val * scale);
      });
    }
  }

  function syncIacFromPout() {
    var cosPhi = Math.max(Math.abs(Math.cos((state.params.phiDeg || 0) * Math.PI / 180)), 0.05);
    var iac = state.params.pOut / Math.max(state.params.vacRms * cosPhi, 1);
    var numIac = $('num-iac');
    var rngIac = $('rng-iac');
    if (numIac) numIac.value = iac.toFixed(2);
    if (rngIac) rngIac.value = Math.min(Math.max(iac, 0.5), 120).toFixed(2);
  }

  function syncPoutFromIac(iacVal) {
    var cosPhi = Math.max(Math.abs(Math.cos((state.params.phiDeg || 0) * Math.PI / 180)), 0.05);
    var pout = iacVal * state.params.vacRms * cosPhi;
    state.params.pOut = Math.max(50, Math.min(15000, pout));
    var numP = $('num-pout');
    var rngP = $('rng-pout');
    if (numP) numP.value = state.params.pOut.toFixed(0);
    if (rngP) rngP.value = Math.min(Math.max(state.params.pOut, 100), 12000).toFixed(0);
  }

  function populateDeviceSelects() {
    [
      { side: 'pri', selId: 'sel-pri-dev' },
      { side: 'sec', selId: 'sel-sec-dev' }
    ].forEach(function (cfg) {
      var sel = $(cfg.selId);
      if (!sel) return;
      var devMap = Presets.getDevices(cfg.side);
      var ids = Object.keys(devMap);
      sel.innerHTML = '';
      ids.forEach(function (id) {
        var opt = document.createElement('option');
        opt.value = id;
        var isCust = Presets.isCustomDevice(cfg.side, id);
        opt.textContent = (isCust ? '[自建] ' : '') + devMap[id].name;
        sel.appendChild(opt);
      });
    });
  }

  function populatePresets() {
    var strip = $('preset-strip');
    if (!strip) return;
    strip.innerHTML = '';
    Presets.OPERATING_PRESETS.forEach(function (p) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn' + (p.id === state.activePresetId ? ' active' : '');
      btn.textContent = p.label;
      btn.title = p.desc;
      btn.addEventListener('click', function () {
        applyPreset(p.id);
      });
      strip.appendChild(btn);
    });
  }

  function populateSwitchPills() {
    var bar = $('sw-pill-bar');
    if (!bar) return;
    bar.innerHTML = '';
    Physics.ALL_SWITCH_NAMES.forEach(function (nm) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sw-pill' + (nm === state.selectedSwitch ? ' active' : '');
      btn.textContent = nm;
      btn.setAttribute('data-sw', nm);
      btn.addEventListener('click', function () {
        selectSwitch(nm);
      });
      bar.appendChild(btn);
    });
  }

  function syncInputsFromParams() {
    var p = state.params;
    var setPair = function (numId, rngId, val, decimals) {
      var vStr = decimals !== undefined ? val.toFixed(decimals) : String(val);
      if ($(numId)) $(numId).value = vStr;
      if ($(rngId)) $(rngId).value = vStr;
    };

    setPair('num-vdc', 'rng-vdc', p.vdc, 0);
    setPair('num-vac', 'rng-vac', p.vacRms, 0);
    setPair('num-pout', 'rng-pout', p.pOut, 0);
    syncIacFromPout();
    setPair('num-phig', 'rng-phig', p.phiDeg, 0);

    setPair('num-fs', 'rng-fs', p.fs / 1000, 0);
    setPair('num-n', 'rng-n', p.n, p.n < 0.5 ? 4 : 2);
    setPair('num-lr', 'rng-lr', p.lr * 1e6, (p.lr * 1e6) % 1 !== 0 ? 1 : 0);
    setPair('num-cr', 'rng-cr', p.cr * 1e9, 1);
    setPair('num-lm', 'rng-lm', p.lm * 1e6, (p.lm * 1e6) < 100 ? 1 : 0);
    setPair('num-td', 'rng-td', p.td * 1e9, 0);
    if ($('sel-fg')) $('sel-fg').value = String(p.fg);

    setPair('num-dphi', 'rng-dphi', p.dPhi, 3);
    setPair('num-d1', 'rng-d1', p.d1, 2);
    setPair('num-d2', 'rng-d2', p.d2, 2);
    setPair('num-theta', 'rng-theta', p.thetaDeg, Math.abs(p.thetaDeg - Math.round(p.thetaDeg)) > 1e-3 ? 2 : 0);
    setPair('num-tj', 'rng-tj', p.tj, 0);

    if ($('chk-var-fs')) $('chk-var-fs').checked = !!p.allowVarFs;
    if ($('num-fs-min')) $('num-fs-min').value = ((p.fsMin || 82e3) / 1000).toFixed(0);
    if ($('num-fs-max')) $('num-fs-max').value = ((p.fsMax || 300e3) / 1000).toFixed(0);
    if ($('chk-smooth-traj')) $('chk-smooth-traj').checked = !!p.smoothTrajectory;
    if ($('sel-smooth-weight')) $('sel-smooth-weight').value = String(p.smoothWeight || 1.0);
    if ($('sel-zc-mode')) $('sel-zc-mode').value = p.zeroCrossMode || 'none';
    if ($('row-zc-params')) $('row-zc-params').classList.toggle('hidden', (p.zeroCrossMode || 'none') === 'none');
    if ($('num-zc-vth')) $('num-zc-vth').value = (p.zcVacThresh || 45).toFixed(0);
    if ($('num-burst-pmin')) $('num-burst-pmin').value = (p.burstMinPower || 350).toFixed(0);

    // Direction buttons & Debugger bar
    $('dir-inv').classList.toggle('active', p.dir >= 0);
    $('dir-rect').classList.toggle('active', p.dir < 0);
    if ($('sel-power-dir')) $('sel-power-dir').value = p.dir >= 0 ? '1' : '-1';
    if ($('sel-op-point')) $('sel-op-point').value = p.opPointPreset || 'custom';
    if ($('op-vdc')) $('op-vdc').value = p.vdc.toFixed(1).replace(/\.0$/, '');
    if ($('op-vac-inst')) {
      var vInst = p.useFrozenPoint && typeof p.vacInst === 'number'
        ? p.vacInst
        : (Math.SQRT2 * p.vacRms * Math.sin(p.thetaDeg * Math.PI / 180));
      $('op-vac-inst').value = vInst.toFixed(1);
    }
    if ($('op-pload')) {
      var pVal = p.useFrozenPoint && typeof p.pInst === 'number'
        ? p.pInst
        : Math.abs(p.pOut * (1 - Math.cos(2 * p.thetaDeg * Math.PI / 180)));
      $('op-pload').value = pVal.toFixed(0);
    }

    // Modulation mode buttons
    var modBtns = document.querySelectorAll('#mod-mode-group .seg-btn');
    for (var i = 0; i < modBtns.length; i++) {
      modBtns[i].classList.toggle('active', modBtns[i].getAttribute('data-mod') === p.modMode);
    }

    // Optimization mode buttons
    var optBtns = document.querySelectorAll('#opt-mode-group .opt-btn');
    for (i = 0; i < optBtns.length; i++) {
      optBtns[i].classList.toggle('active', optBtns[i].getAttribute('data-opt') === p.optMode);
    }

    // Commutation mode
    $('comm-adaptive').classList.toggle('active', p.commMode === 'adaptive');
    $('comm-fourstep').classList.toggle('active', p.commMode === 'four_step');

    // Devices & Custom delete button visibility
    if ($('sel-pri-dev')) $('sel-pri-dev').value = p.priDevId;
    if ($('sel-sec-dev')) $('sel-sec-dev').value = p.secDevId;
    if ($('btn-del-pri-dev')) $('btn-del-pri-dev').classList.toggle('hidden', !Presets.isCustomDevice('pri', p.priDevId));
    if ($('btn-del-sec-dev')) $('btn-del-sec-dev').classList.toggle('hidden', !Presets.isCustomDevice('sec', p.secDevId));
    syncDeviceFields();

    // Magnetics & Output 2-Stage LC Filter
    var m = p.mag;
    var setVal = function (id, val, dec) {
      var el = $(id);
      if (el && val !== undefined && isFinite(val)) el.value = dec !== undefined ? val.toFixed(dec) : String(val);
    };
    populateAllCoreModelSelects();
    setVal('num-ae-tr', m.aeTr * 1e6, 0);
    setVal('num-ve-tr', m.veTr * 1e9, 0);
    setVal('num-le-tr', m.leTr * 1e3, 1);
    setVal('num-np-tr', m.np, 0);
    setVal('num-stein-k', m.steinK, 1);
    setVal('num-stein-a', m.steinAlpha, 2);
    setVal('num-stein-b', m.steinBeta, 2);
    setVal('num-tr-bsat', m.trBsat || 0.41, 2);
    setVal('num-tr-tcore', (typeof m.trTcore === 'number') ? m.trTcore : 90, 0);
    syncCoreDropdowns('tr');

    if ($('sel-trp-wire')) $('sel-trp-wire').value = m.trpWireType || 'flat';
    setVal('num-trp-lcu', m.trpLcu, 2);
    setVal('num-trp-tcu', m.trpTcu, 0);

    if ($('sel-trs-wire')) $('sel-trs-wire').value = m.trsWireType || 'litz';
    setVal('num-trs-lcu', m.trsLcu, 2);
    setVal('num-trs-tcu', m.trsTcu, 0);

    setVal('num-ae-lr', m.aeLr * 1e6, 0);
    setVal('num-ve-lr', m.veLr * 1e9, 0);
    setVal('num-le-lr', m.leLr * 1e3, 1);
    setVal('num-n-lr', m.nLr, 0);
    setVal('num-lr-k', m.lrSteinK, 1);
    setVal('num-lr-a', m.lrSteinAlpha, 2);
    setVal('num-lr-b', m.lrSteinBeta, 2);
    setVal('num-lr-bsat', m.lrBsat || 1.25, 2);
    setVal('num-lr-tcore', (typeof m.lrTcore === 'number') ? m.lrTcore : 90, 0);
    syncCoreDropdowns('lr');

    if ($('sel-lr-wire')) $('sel-lr-wire').value = m.lrWireType || 'litz';
    setVal('num-lr-lcu', m.lrLcu, 2);
    setVal('num-lr-tcu', m.lrTcu, 0);

    // IPOS Dual-Transformer (T2) & Shared Cores
    setVal('num-tr1-share', typeof m.tr1RatioShare === 'number' ? m.tr1RatioShare : 0.5, 2);
    setVal('num-ae-tr2', (m.aeTr2 || 3.5e-4) * 1e6, 0);
    setVal('num-ve-tr2', (m.veTr2 || 4.2e-5) * 1e9, 0);
    setVal('num-le-tr2', (m.leTr2 || 0.120) * 1e3, 1);
    setVal('num-np-tr2', m.np2 || 3, 0);
    setVal('num-stein2-k', m.steinK2 || 24.5, 1);
    setVal('num-stein2-a', m.steinAlpha2 || 1.42, 2);
    setVal('num-stein2-b', m.steinBeta2 || 2.68, 2);
    setVal('num-tr2-bsat', m.tr2Bsat || 0.41, 2);
    setVal('num-tr2-tcore', (typeof m.tr2Tcore === 'number') ? m.tr2Tcore : 90, 0);
    syncCoreDropdowns('tr2');

    if ($('sel-tr2p-wire')) $('sel-tr2p-wire').value = m.tr2pWireType || 'flat';
    setVal('num-tr2p-lcu', m.tr2pLcu || 0.36, 2);
    setVal('num-tr2p-tcu', m.tr2pTcu || 95, 0);

    if ($('sel-tr2s-wire')) $('sel-tr2s-wire').value = m.tr2sWireType || 'litz';
    setVal('num-tr2s-lcu', m.tr2sLcu || 1.25, 2);
    setVal('num-tr2s-tcu', m.tr2sTcu || 95, 0);

    syncAllWindingWireUI();

    if ($('chk-tr-shared-core')) $('chk-tr-shared-core').checked = !!m.trSharedCore;
    if ($('sel-tr-share-pol')) $('sel-tr-share-pol').value = m.trSharePol || 'subtractive';
    setVal('num-tr-share-ae', (m.trShareAe || 1.75e-4) * 1e6, 0);
    setVal('num-tr-share-ve', (m.trShareVe || 1.6e-5) * 1e9, 0);
    setVal('num-tr-share-k1', (typeof m.trShareK1 === 'number' ? m.trShareK1 : 0.50), 2);
    setVal('num-tr-share-k2', (typeof m.trShareK2 === 'number' ? m.trShareK2 : 0.50), 2);
    setVal('num-tr-share-klr', (typeof m.trShareKLr === 'number' ? m.trShareKLr : 0.20), 2);

    if ($('chk-lr-tr-shared')) $('chk-lr-tr-shared').checked = !!m.lrTrSharedCore;
    if ($('sel-lr-tr-share-pol')) $('sel-lr-tr-share-pol').value = m.lrTrSharePol || 'subtractive';
    setVal('num-lr-tr-share-ae', (m.lrTrShareAe || 2.0e-4) * 1e6, 0);
    setVal('num-lr-tr-share-ve', (m.lrTrShareVe || 1.4e-5) * 1e9, 0);
    setVal('num-lr-tr-share-k1', (typeof m.lrTrShareK1 === 'number' ? m.lrTrShareK1 : 0.50), 2);
    setVal('num-lr-tr-share-klr', (typeof m.lrTrShareKLr === 'number' ? m.lrTrShareKLr : 0.75), 2);
    if ($('chk-lr-has-outer-leg')) $('chk-lr-has-outer-leg').checked = !!m.lrHasOuterLeg;
    syncTrConfigUI();

    setVal('num-cdc-uf', (m.cdc || 680e-6) * 1e6, 0);
    setVal('num-esr-cdc', (m.esrCdc || 0.001) * 1e3, 1);
    setVal('num-esr-cr', (m.esrCr || 0.012) * 1e3, 1);
    setVal('num-vcr-rated', m.vCrRated || 630, 0);
    setVal('num-cac-uf', (m.cac || 4.7e-6) * 1e6, 1);
    setVal('num-esr-cac', (m.esrCac || 0.015) * 1e3, 1);

    setVal('num-pri-npar', p.priNpar || 2, 0);
    setVal('num-rbus-pri', (typeof m.rBusPri === 'number' ? m.rBusPri : 0.0005) * 1e3, 2);
    setVal('num-sec-npar', p.secNpar || 1, 0);

    if ($('chk-nl-deadtime')) $('chk-nl-deadtime').checked = p.useNonlinearDeadtime !== false;
    var isCoupled = p.thermalMode === 'coupled';
    if ($('therm-manual')) $('therm-manual').classList.toggle('active', !isCoupled);
    if ($('therm-coupled')) $('therm-coupled').classList.toggle('active', isCoupled);
    if ($('pane-therm-manual')) $('pane-therm-manual').classList.toggle('hidden', isCoupled);
    if ($('pane-therm-coupled')) $('pane-therm-coupled').classList.toggle('hidden', !isCoupled);
    setVal('num-tamb', typeof p.tAmb === 'number' ? p.tAmb : 40, 0);
    setVal('num-rth-pri-hs', p.rthPriHs || 0.45, 2);
    setVal('num-rth-pri-jhs', p.rthPriJhs || 0.9, 1);
    setVal('num-rth-sec-hs', p.rthSecHs || 0.45, 2);
    setVal('num-rth-sec-jhs', p.rthSecJhs || 1.0, 1);
    setVal('num-rth-tr', p.rthTr || 1.2, 1);
    setVal('num-rth-lr', p.rthLr || 1.0, 1);

    setVal('num-lf1-uh', (m.lf1 || 220e-6) * 1e6, 0);
    setVal('num-esr-lf1', (m.esrLf1 || 0.018) * 1e3, 1);
    setVal('num-cf1-uf', (m.cf1 || 2.2e-6) * 1e6, 1);
    setVal('num-esr-cf1', (m.esrCf1 || 0.012) * 1e3, 1);

    setVal('num-lf2-uh', (m.lf2 || 100e-6) * 1e6, 0);
    setVal('num-esr-lf2', (m.esrLf2 || 0.012) * 1e3, 1);
    setVal('num-cf2-uf', (m.cf2 || 1.0e-6) * 1e6, 1);
    setVal('num-esr-cf2', (m.esrCf2 || 0.010) * 1e3, 1);

    updateControlStates();
  }

  var DAB_WINDING_PREFIXES = ['trp', 'trs', 'tr2p', 'tr2s', 'lr'];
  var DAB_CORE_PREFIXES = ['tr', 'tr2', 'lr'];

  function populateCoreModelSelect(prefix) {
    var sel = $('sel-' + prefix + '-core-model');
    if (!sel || !DABCyclo.MagCatalog) return;
    var groups = {
      PQ: { label: 'PQ 罐形圆芯', items: [] },
      EE: { label: 'EE 矩形中柱', items: [] },
      ETD: { label: 'ETD 圆形中柱', items: [] },
      RM: { label: 'RM 紧凑屏蔽芯', items: [] },
      PLANAR: { label: '扁平 Planar E', items: [] },
      TOROID: { label: '环形磁芯 Toroid', items: [] },
      CUSTOM: { label: '★ 自建保存型号', items: [] }
    };
    var all = DABCyclo.MagCatalog.getAllCores();
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      var key = c.isCustom ? 'CUSTOM' : (groups[c.shape] ? c.shape : 'CUSTOM');
      groups[key].items.push(c);
    }
    sel.innerHTML = Object.keys(groups).filter(function (k) {
      return groups[k].items.length > 0;
    }).map(function (k) {
      return '<optgroup label="' + groups[k].label + '">' + groups[k].items.map(function (c) {
        return '<option value="' + c.id + '">' + c.name + ' (Ae=' + c.ae + 'mm² / Ve=' + (c.ve / 1000).toFixed(1) + 'cm³)</option>';
      }).join('') + '</optgroup>';
    }).join('');
    if (state.params && state.params.mag) {
      var defId = prefix === 'lr' ? 'etd49' : 'ee5521';
      var cid = state.params.mag[prefix + 'CoreId'] || defId;
      sel.value = cid;
      if (!sel.value && all.length) sel.value = all[0].id;
      var delBtn = $('btn-del-' + prefix + '-core-model');
      if (delBtn) delBtn.classList.toggle('hidden', !DABCyclo.MagCatalog.isCustomCore(sel.value));
    }
  }

  function populateAllCoreModelSelects() {
    DAB_CORE_PREFIXES.forEach(function (px) { populateCoreModelSelect(px); });
  }

  function applyCoreModelById(prefix, coreId, recompute) {
    if (!DABCyclo.MagCatalog || !state.params || !state.params.mag) return;
    var c = DABCyclo.MagCatalog.getCoreById(coreId);
    if (!c) return;
    var m = state.params.mag;
    var mltMm = c.mlt || (prefix === 'lr' ? 94 : 116);
    m[prefix + 'CoreId'] = c.id;
    m[prefix + 'CoreModelName'] = c.name;
    m[prefix + 'MltMm'] = mltMm;

    var sel = $('sel-' + prefix + '-core-model');
    if (sel) sel.value = c.id;
    var delBtn = $('btn-del-' + prefix + '-core-model');
    if (delBtn) delBtn.classList.toggle('hidden', !DABCyclo.MagCatalog.isCustomCore(c.id));

    var isIpos = state.params.trConfig === 'ipos';
    var w1 = typeof m.tr1RatioShare === 'number' ? m.tr1RatioShare : 0.5;
    var nSafe = Math.max(state.params.n || (1 / 7), 0.05);

    if (prefix === 'tr') {
      m.aeTr = c.ae * 1e-6;
      m.veTr = c.ve * 1e-9;
      m.leTr = c.le * 1e-3;
      var np1 = Math.max(m.np || 3, 1);
      var ns1 = Math.max(Math.round((np1 / nSafe) * (isIpos ? w1 : 1)), 1);
      m.trpLcu = Number(((np1 * mltMm) / 1000).toFixed(2));
      m.trsLcu = Number(((ns1 * mltMm) / 1000).toFixed(2));
      if ($('num-ae-tr')) $('num-ae-tr').value = c.ae.toFixed(0);
      if ($('num-ve-tr')) $('num-ve-tr').value = Math.round(c.ve);
      if ($('num-le-tr')) $('num-le-tr').value = c.le.toFixed(1);
      if ($('num-trp-lcu')) $('num-trp-lcu').value = m.trpLcu.toFixed(2);
      if ($('num-trs-lcu')) $('num-trs-lcu').value = m.trsLcu.toFixed(2);
    } else if (prefix === 'tr2') {
      m.aeTr2 = c.ae * 1e-6;
      m.veTr2 = c.ve * 1e-9;
      m.leTr2 = c.le * 1e-3;
      var np2 = Math.max(m.np2 || 3, 1);
      var ns2 = Math.max(Math.round((np2 / nSafe) * (1 - w1)), 1);
      m.tr2pLcu = Number(((np2 * mltMm) / 1000).toFixed(2));
      m.tr2sLcu = Number(((ns2 * mltMm) / 1000).toFixed(2));
      if ($('num-ae-tr2')) $('num-ae-tr2').value = c.ae.toFixed(0);
      if ($('num-ve-tr2')) $('num-ve-tr2').value = Math.round(c.ve);
      if ($('num-le-tr2')) $('num-le-tr2').value = c.le.toFixed(1);
      if ($('num-tr2p-lcu')) $('num-tr2p-lcu').value = m.tr2pLcu.toFixed(2);
      if ($('num-tr2s-lcu')) $('num-tr2s-lcu').value = m.tr2sLcu.toFixed(2);
    } else {
      m.aeLr = c.ae * 1e-6;
      m.veLr = c.ve * 1e-9;
      m.leLr = c.le * 1e-3;
      var nLr = Math.max(m.nLr || 12, 1);
      m.lrLcu = Number(((nLr * mltMm) / 1000).toFixed(2));
      if ($('num-ae-lr')) $('num-ae-lr').value = c.ae.toFixed(0);
      if ($('num-ve-lr')) $('num-ve-lr').value = Math.round(c.ve);
      if ($('num-le-lr')) $('num-le-lr').value = c.le.toFixed(1);
      if ($('num-lr-lcu')) $('num-lr-lcu').value = m.lrLcu.toFixed(2);
    }
    if (recompute) recomputeAll();
  }

  function ensureWindingWireFields(mag, w) {
    if (!mag) return;
    var defs = (DABCyclo.Presets && DABCyclo.Presets.DEFAULT_MAGNETICS) || {};
    var defLay = mag[w + 'Layers'] || defs[w + 'Layers'] || 2;
    if (typeof mag[w + 'FlatThick'] !== 'number') mag[w + 'FlatThick'] = defs[w + 'FlatThick'] || 0.25;
    if (typeof mag[w + 'FlatWidth'] !== 'number') mag[w + 'FlatWidth'] = defs[w + 'FlatWidth'] || 12.0;
    if (typeof mag[w + 'FlatNpar'] !== 'number') mag[w + 'FlatNpar'] = defs[w + 'FlatNpar'] || 1;
    if (typeof mag[w + 'FlatLayers'] !== 'number') mag[w + 'FlatLayers'] = defLay;
    if (typeof mag[w + 'EdgeThick'] !== 'number') mag[w + 'EdgeThick'] = defs[w + 'EdgeThick'] || 0.50;
    if (typeof mag[w + 'EdgeWidth'] !== 'number') mag[w + 'EdgeWidth'] = defs[w + 'EdgeWidth'] || 8.0;
    if (typeof mag[w + 'EdgeNpar'] !== 'number') mag[w + 'EdgeNpar'] = defs[w + 'EdgeNpar'] || 1;
    if (typeof mag[w + 'EdgeLayers'] !== 'number') mag[w + 'EdgeLayers'] = defs[w + 'EdgeLayers'] || 1;
    if (typeof mag[w + 'EdgeEta'] !== 'number') mag[w + 'EdgeEta'] = defs[w + 'EdgeEta'] || 0.80;
    if (typeof mag[w + 'EdgeFringe'] !== 'number') mag[w + 'EdgeFringe'] = defs[w + 'EdgeFringe'] || (w === 'lr' ? 1.35 : 1.00);
    if (typeof mag[w + 'EdgeAutoK2d'] !== 'boolean') mag[w + 'EdgeAutoK2d'] = (typeof defs[w + 'EdgeAutoK2d'] === 'boolean') ? defs[w + 'EdgeAutoK2d'] : true;
    if (typeof mag[w + 'EdgeLg'] !== 'number') mag[w + 'EdgeLg'] = (typeof defs[w + 'EdgeLg'] === 'number') ? defs[w + 'EdgeLg'] : (w === 'lr' ? 1.2 : 0.0);
    if (typeof mag[w + 'EdgeNg'] !== 'number') mag[w + 'EdgeNg'] = defs[w + 'EdgeNg'] || 1;
    if (typeof mag[w + 'EdgeDgap'] !== 'number') mag[w + 'EdgeDgap'] = defs[w + 'EdgeDgap'] || 2.0;
    if (typeof mag[w + 'EdgeMode'] !== 'string') mag[w + 'EdgeMode'] = defs[w + 'EdgeMode'] || 'concentric';
    if (typeof mag[w + 'EdgeGroups'] !== 'number') mag[w + 'EdgeGroups'] = defs[w + 'EdgeGroups'] || ((w === 'trp' || w === 'tr2p') ? 4 : 1);
    if (typeof mag[w + 'EdgeGroupTurns'] !== 'number') mag[w + 'EdgeGroupTurns'] = defs[w + 'EdgeGroupTurns'] || ((w === 'trs' || w === 'tr2s') ? 3 : 2);
    if (typeof mag[w + 'EdgeSym'] !== 'string') mag[w + 'EdgeSym'] = defs[w + 'EdgeSym'] || 'sym';
    if (typeof mag[w + 'LitzD'] !== 'number') mag[w + 'LitzD'] = defs[w + 'LitzD'] || 0.10;
    if (typeof mag[w + 'LitzStrands'] !== 'number') mag[w + 'LitzStrands'] = defs[w + 'LitzStrands'] || 318;
    if (typeof mag[w + 'LitzLayers'] !== 'number') mag[w + 'LitzLayers'] = defLay;
    if (typeof mag[w + 'RoundD'] !== 'number') mag[w + 'RoundD'] = defs[w + 'RoundD'] || 1.00;
    if (typeof mag[w + 'RoundNpar'] !== 'number') mag[w + 'RoundNpar'] = defs[w + 'RoundNpar'] || 4;
    if (typeof mag[w + 'RoundLayers'] !== 'number') mag[w + 'RoundLayers'] = defLay;
    if (typeof mag[w + 'PcbOz'] !== 'number') mag[w + 'PcbOz'] = defs[w + 'PcbOz'] || 3;
    if (typeof mag[w + 'PcbWidth'] !== 'number') mag[w + 'PcbWidth'] = defs[w + 'PcbWidth'] || 12.0;
    if (typeof mag[w + 'PcbLayers'] !== 'number') mag[w + 'PcbLayers'] = defs[w + 'PcbLayers'] || 4;
  }

  function applyWindingWireFromType(mag, w, doRecompute) {
    ensureWindingWireFields(mag, w);
    var wt = mag[w + 'WireType'] || 'flat';
    if (wt === 'flat') {
      var h = Math.max(mag[w + 'FlatThick'], 0.05);
      var wd = Math.max(mag[w + 'FlatWidth'], 0.5);
      var np = Math.max(Math.round(mag[w + 'FlatNpar']), 1);
      mag[w + 'Scu'] = h * wd * np;
      mag[w + 'Dim'] = h;
      mag[w + 'Layers'] = Math.max(mag[w + 'FlatLayers'] || 2, 0.5);
    } else if (wt === 'edge') {
      var et = Math.max(mag[w + 'EdgeThick'], 0.05);
      var ew = Math.max(mag[w + 'EdgeWidth'], 0.5);
      var enp = Math.max(Math.round(mag[w + 'EdgeNpar'] || 1), 1);
      var emode = mag[w + 'EdgeMode'] || 'concentric';
      var etaVal = Math.min(Math.max(mag[w + 'EdgeEta'] || 0.80, 0.2), 1.0);
      mag[w + 'EdgeEta'] = etaVal;
      var egrp = Math.max(Math.round(mag[w + 'EdgeGroups'] || 1), 1);
      var etrn = Math.max(Math.round(mag[w + 'EdgeGroupTurns'] || 1), 1);
      var esym = (mag[w + 'EdgeSym'] === 'asym') ? 'asym' : 'sym';
      if (emode === 'interleaved') {
        var mSec = etrn * enp;
        var mEff = (esym === 'asym') ? (mSec * Math.sqrt((egrp + 3) / (4 * egrp))) : (0.5 * mSec);
        mag[w + 'Scu'] = et * ew * enp * egrp;
        mag[w + 'Dim'] = et;
        mag[w + 'Layers'] = Math.max(mEff, 0.5);
        var meffRo = $(w + '-edge-meff-readout');
        if (meffRo) meffRo.textContent = '总股数=' + (egrp * enp) + ' · m_eff=' + mag[w + 'Layers'].toFixed(2);
      } else {
        var elay = Math.max(mag[w + 'EdgeLayers'] || 1, 0.5);
        mag[w + 'Scu'] = et * ew * enp;
        mag[w + 'Dim'] = ew;
        mag[w + 'Layers'] = elay;
      }
      if (mag[w + 'EdgeAutoK2d'] !== false && Physics.calcEdgeFringingK2D) {
        var corePx = (w === 'lr') ? 'lr' : (w.indexOf('tr2') === 0 ? 'tr2' : 'tr');
        var leM = corePx === 'tr' ? (mag.leTr || 0.120) : (corePx === 'tr2' ? (mag.leTr2 || 0.120) : (mag.leLr || 0.109));
        var fsNow = (state.cycle && state.cycle.fsUsed) || (state.params && state.params.fs) || 100e3;
        var k2dRes = Physics.calcEdgeFringingK2D({
          tMm: et,
          wMm: ew,
          layers: mag[w + 'Layers'],
          edgeMode: emode,
          eta: etaVal,
          lgMm: mag[w + 'EdgeLg'] || 0,
          nGaps: mag[w + 'EdgeNg'] || 1,
          dGapMm: mag[w + 'EdgeDgap'] || 2.0,
          leMm: leM * 1e3,
          coreCat: mag[corePx + 'CoreCat'] || (corePx === 'lr' ? 'powder' : 'ferrite'),
          f1: fsNow,
          tcu: mag[w + 'Tcu'] || 95
        });
        mag[w + 'EdgeFringe'] = Number(k2dRes.k2d.toFixed(3));
        var k2dEl = $('num-' + w + '-edge-k2d');
        if (k2dEl) k2dEl.value = mag[w + 'EdgeFringe'].toFixed(2);
      } else {
        mag[w + 'EdgeFringe'] = Math.max(mag[w + 'EdgeFringe'] || 1.0, 1.0);
      }
    } else if (wt === 'litz') {
      var ds = Math.max(mag[w + 'LitzD'], 0.03);
      var ns = Math.max(Math.round(mag[w + 'LitzStrands']), 1);
      mag[w + 'Scu'] = ns * Math.PI * ds * ds * 0.25;
      mag[w + 'Dim'] = ds;
      mag[w + 'Layers'] = Math.max(mag[w + 'LitzLayers'] || 2, 0.5);
    } else if (wt === 'round') {
      var dr = Math.max(mag[w + 'RoundD'], 0.1);
      var nr = Math.max(Math.round(mag[w + 'RoundNpar']), 1);
      mag[w + 'Scu'] = nr * Math.PI * dr * dr * 0.25;
      mag[w + 'Dim'] = dr;
      mag[w + 'Layers'] = Math.max(mag[w + 'RoundLayers'] || 2, 0.5);
    } else if (wt === 'pcb') {
      var oz = Math.max(mag[w + 'PcbOz'], 0.5);
      var wp = Math.max(mag[w + 'PcbWidth'], 1.0);
      var nlp = Math.max(Math.round(mag[w + 'PcbLayers']), 1);
      var tMm = oz * 0.035;
      mag[w + 'Scu'] = tMm * wp * nlp;
      mag[w + 'Dim'] = tMm;
      mag[w + 'Layers'] = nlp;
    }
    var ro = $(w + '-wire-scu-readout');
    if (ro) {
      if (wt === 'edge') {
        var eNpRo = Math.max(Math.round(mag[w + 'EdgeNpar'] || 1), 1);
        var eModeRo = mag[w + 'EdgeMode'] || 'concentric';
        if (eModeRo === 'interleaved') {
          var eGrpRo = Math.max(Math.round(mag[w + 'EdgeGroups'] || 1), 1);
          ro.textContent = (mag[w + 'Scu'] || 0).toFixed(2) + ' mm² (' + eGrpRo + '×' + eNpRo + '股)';
          ro.title = '单股 ' + (mag[w + 'EdgeThick'] || 0).toFixed(2) + '×' + (mag[w + 'EdgeWidth'] || 0).toFixed(1) + ' × ' + eGrpRo + '组 × ' + eNpRo + '股 = ' + (mag[w + 'Scu'] || 0).toFixed(2) + ' mm²';
        } else {
          ro.textContent = (mag[w + 'Scu'] || 0).toFixed(2) + ' mm²' + (eNpRo > 1 ? (' (×' + eNpRo + '股)') : '');
          ro.title = '单股 ' + (mag[w + 'EdgeThick'] || 0).toFixed(2) + '×' + (mag[w + 'EdgeWidth'] || 0).toFixed(1) + ' × ' + eNpRo + '股 = ' + (mag[w + 'Scu'] || 0).toFixed(2) + ' mm²';
        }
      } else {
        ro.textContent = (mag[w + 'Scu'] || 0).toFixed(2) + ' mm²';
        ro.title = '';
      }
    }
    if (doRecompute) scheduleRecompute();
  }

  function syncWindingWireUI(w) {
    var m = state.params && state.params.mag;
    if (!m) return;
    ensureWindingWireFields(m, w);
    var wt = m[w + 'WireType'] || 'flat';
    var setV = function (id, val) { var el = $(id); if (el) el.value = val; };
    setV('sel-' + w + '-wire', wt);
    setV('num-' + w + '-flat-h', m[w + 'FlatThick']);
    setV('num-' + w + '-flat-w', m[w + 'FlatWidth']);
    setV('num-' + w + '-flat-np', m[w + 'FlatNpar']);
    setV('num-' + w + '-flat-layers', m[w + 'FlatLayers']);
    setV('num-' + w + '-edge-t', m[w + 'EdgeThick']);
    setV('num-' + w + '-edge-w', m[w + 'EdgeWidth']);
    setV('num-' + w + '-edge-np', m[w + 'EdgeNpar']);
    setV('num-' + w + '-edge-layers', m[w + 'EdgeLayers']);
    setV('sel-' + w + '-edge-mode', m[w + 'EdgeMode'] || 'concentric');
    setV('num-' + w + '-edge-groups', m[w + 'EdgeGroups']);
    setV('num-' + w + '-edge-turns', m[w + 'EdgeGroupTurns']);
    setV('sel-' + w + '-edge-sym', m[w + 'EdgeSym'] || 'sym');
    var isIlv = (m[w + 'EdgeMode'] || 'concentric') === 'interleaved';
    if ($('cell-' + w + '-edge-layers')) $('cell-' + w + '-edge-layers').classList.toggle('hidden', isIlv);
    if ($('cell-' + w + '-edge-groups')) $('cell-' + w + '-edge-groups').classList.toggle('hidden', !isIlv);
    if ($('cell-' + w + '-edge-turns')) $('cell-' + w + '-edge-turns').classList.toggle('hidden', !isIlv);
    if ($('cell-' + w + '-edge-sym')) $('cell-' + w + '-edge-sym').classList.toggle('hidden', !isIlv);
    if ($('cell-' + w + '-edge-meff-ro')) $('cell-' + w + '-edge-meff-ro').classList.toggle('hidden', !isIlv);
    if ($('lbl-' + w + '-edge-np')) $('lbl-' + w + '-edge-np').textContent = isIlv ? '每组并绕股数 Np' : '并绕股数 Np';
    if ($('lbl-' + w + '-edge-eta')) $('lbl-' + w + '-edge-eta').textContent = isIlv ? '径向填充率 ηr' : '轴向填充率 η';
    setV('num-' + w + '-edge-eta', m[w + 'EdgeEta']);
    setV('num-' + w + '-edge-k2d', Number(m[w + 'EdgeFringe'] || 1.0).toFixed(2));
    setV('num-' + w + '-edge-lg', m[w + 'EdgeLg']);
    setV('num-' + w + '-edge-ng', m[w + 'EdgeNg']);
    setV('num-' + w + '-edge-dgap', m[w + 'EdgeDgap']);
    var autoK2dOn = m[w + 'EdgeAutoK2d'] !== false;
    var chkAutoK2d = $('chk-' + w + '-edge-auto-k2d');
    if (chkAutoK2d) chkAutoK2d.checked = autoK2dOn;
    var gapRowEl = $(w + '-edge-gap-row');
    if (gapRowEl) gapRowEl.classList.toggle('hidden', !autoK2dOn);
    var k2dInputEl = $('num-' + w + '-edge-k2d');
    if (k2dInputEl) k2dInputEl.disabled = autoK2dOn;
    setV('num-' + w + '-litz-d', m[w + 'LitzD']);
    setV('num-' + w + '-litz-n', m[w + 'LitzStrands']);
    setV('num-' + w + '-litz-layers', m[w + 'LitzLayers']);
    setV('num-' + w + '-round-d', m[w + 'RoundD']);
    setV('num-' + w + '-round-np', m[w + 'RoundNpar']);
    setV('num-' + w + '-round-layers', m[w + 'RoundLayers']);
    setV('num-' + w + '-pcb-oz', m[w + 'PcbOz']);
    setV('num-' + w + '-pcb-w', m[w + 'PcbWidth']);
    setV('num-' + w + '-pcb-layers', m[w + 'PcbLayers']);

    ['flat', 'edge', 'litz', 'round', 'pcb'].forEach(function (k) {
      var pane = $(w + '-wire-pane-' + k);
      if (pane) pane.classList.toggle('hidden', k !== wt);
    });
    applyWindingWireFromType(m, w, false);
  }

  function syncAllWindingWireUI() {
    DAB_WINDING_PREFIXES.forEach(function (w) { syncWindingWireUI(w); });
  }

  function syncCoreDropdowns(prefix) {
    var m = state.params && state.params.mag;
    if (!m) return;
    var catKey = prefix + 'CoreCat';
    var venKey = prefix + 'CoreVendor';
    var grdKey = prefix + 'CoreGrade';
    var selCat = $('sel-' + prefix + '-core-cat');
    var selVen = $('sel-' + prefix + '-core-vendor');
    var selGrd = $('sel-' + prefix + '-core-grade');
    var delBtn = $('btn-del-' + prefix + '-core');
    if (!selCat || !selVen || !selGrd) return;

    var cats = Presets.getCoreCategories();
    selCat.innerHTML = '';
    cats.forEach(function (c) {
      var o = document.createElement('option');
      o.value = c.id;
      o.textContent = c.label;
      selCat.appendChild(o);
    });
    if (!m[catKey]) m[catKey] = (prefix === 'tr' || prefix === 'tr2') ? 'ferrite' : 'powder';
    selCat.value = m[catKey];

    var vendors = Presets.getCoreVendors(m[catKey]);
    selVen.innerHTML = '';
    vendors.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v;
      o.textContent = v;
      selVen.appendChild(o);
    });
    if (vendors.indexOf(m[venKey]) < 0 && vendors.length) m[venKey] = vendors[0];
    selVen.value = m[venKey] || '';

    var grades = Presets.getCoreGrades(m[catKey], m[venKey]);
    selGrd.innerHTML = '';
    grades.forEach(function (g) {
      var o = document.createElement('option');
      o.value = g.grade;
      o.textContent = g.grade + (g.builtin ? '' : ' (自建)');
      selGrd.appendChild(o);
    });
    var found = Presets.findCoreMaterial(m[catKey], m[venKey], m[grdKey]);
    if (!found && grades.length) {
      m[grdKey] = grades[0].grade;
      found = grades[0];
    }
    selGrd.value = m[grdKey] || '';
    if (delBtn) delBtn.classList.toggle('hidden', !found || !!found.builtin);
  }

  function applyCoreMaterialSelection(prefix, triggerCalc) {
    var m = state.params.mag;
    var mat = Presets.findCoreMaterial(m[prefix + 'CoreCat'], m[prefix + 'CoreVendor'], m[prefix + 'CoreGrade']);
    if (!mat) return;
    if (prefix === 'tr') {
      m.steinK = mat.k;
      m.steinAlpha = mat.alpha;
      m.steinBeta = mat.beta;
      m.trBsat = mat.bsat;
      if ($('num-stein-k')) $('num-stein-k').value = mat.k.toFixed(1);
      if ($('num-stein-a')) $('num-stein-a').value = mat.alpha.toFixed(2);
      if ($('num-stein-b')) $('num-stein-b').value = mat.beta.toFixed(2);
      if ($('num-tr-bsat')) $('num-tr-bsat').value = mat.bsat.toFixed(2);
    } else if (prefix === 'tr2') {
      m.steinK2 = mat.k;
      m.steinAlpha2 = mat.alpha;
      m.steinBeta2 = mat.beta;
      m.tr2Bsat = mat.bsat;
      if ($('num-stein2-k')) $('num-stein2-k').value = mat.k.toFixed(1);
      if ($('num-stein2-a')) $('num-stein2-a').value = mat.alpha.toFixed(2);
      if ($('num-stein2-b')) $('num-stein2-b').value = mat.beta.toFixed(2);
      if ($('num-tr2-bsat')) $('num-tr2-bsat').value = mat.bsat.toFixed(2);
    } else {
      m.lrSteinK = mat.k;
      m.lrSteinAlpha = mat.alpha;
      m.lrSteinBeta = mat.beta;
      m.lrBsat = mat.bsat;
      if ($('num-lr-k')) $('num-lr-k').value = mat.k.toFixed(1);
      if ($('num-lr-a')) $('num-lr-a').value = mat.alpha.toFixed(2);
      if ($('num-lr-b')) $('num-lr-b').value = mat.beta.toFixed(2);
      if ($('num-lr-bsat')) $('num-lr-bsat').value = mat.bsat.toFixed(2);
    }
    if (triggerCalc) recomputeAll();
  }

  function syncTrConfigUI() {
    var p = state.params;
    if (!p) return;
    var m = p.mag || {};
    var isIpos = p.trConfig === 'ipos';
    var v = isIpos ? '1' : '0';
    if ($('rng-tr-config')) $('rng-tr-config').value = v;
    if ($('rng-tr-config-mag')) $('rng-tr-config-mag').value = v;
    if ($('lbl-tr-config-state')) $('lbl-tr-config-state').textContent = isIpos ? '原并副串 (T1+T2)' : '单变压器';
    if ($('lbl-tr-config-state-mag')) $('lbl-tr-config-state-mag').textContent = isIpos ? '原并副串 (T1+T2)' : '单变压器';
    if ($('lbl-tr-cfg-single')) $('lbl-tr-cfg-single').classList.toggle('active', !isIpos);
    if ($('lbl-tr-cfg-ipos')) $('lbl-tr-cfg-ipos').classList.toggle('active', isIpos);
    if ($('lbl-tr-cfg-single-mag')) $('lbl-tr-cfg-single-mag').classList.toggle('active', !isIpos);
    if ($('lbl-tr-cfg-ipos-mag')) $('lbl-tr-cfg-ipos-mag').classList.toggle('active', isIpos);
    if ($('title-tr1-group')) $('title-tr1-group').textContent = isIpos ? '高频变压器 T1 (原边并联 / 副边串联)' : '高频变压器 Tr (磁芯与绕组)';
    if ($('pane-tr2-config')) $('pane-tr2-config').classList.toggle('hidden', !isIpos);
    if ($('wrap-tr-shared-opt')) $('wrap-tr-shared-opt').classList.toggle('hidden', !isIpos);
    if ($('row-tr-shared-params')) $('row-tr-shared-params').classList.toggle('hidden', !isIpos || !m.trSharedCore);
    if ($('row-lr-tr-shared-params')) $('row-lr-tr-shared-params').classList.toggle('hidden', !m.lrTrSharedCore);
    if ($('row-share-presets')) $('row-share-presets').classList.toggle('hidden', !((isIpos && m.trSharedCore) || m.lrTrSharedCore));
    if ($('num-tr-share-klr')) {
      $('num-tr-share-klr').disabled = !m.lrTrSharedCore;
      $('num-tr-share-klr').title = m.lrTrSharedCore
        ? '当同时勾选 Lr/T1 共用磁芯时，Lr 经磁轭串入共用边柱 A 的分流比例'
        : '仅在同时勾选「Lr 与 Tr/T1 共用磁芯」时生效';
    }
    if ($('badge-ipos-ratio')) {
      var w1 = typeof m.tr1RatioShare === 'number' ? m.tr1RatioShare : 0.5;
      var tot = 1 / Math.max(p.n, 0.05);
      $('badge-ipos-ratio').textContent = 'T1 1:' + (tot * w1).toFixed(2) + ' + T2 1:' + (tot * (1 - w1)).toFixed(2);
    }
  }

  function syncDeviceFields() {
    var pri = state.params.priDev;
    var sec = state.params.secDev;
    var fmtRds = function (ohm) {
      var m = ohm * 1000;
      return m < 10 ? m.toFixed(1) : m.toFixed(0);
    };
    if ($('num-pri-rds')) $('num-pri-rds').value = fmtRds(pri.rds25);
    if ($('num-pri-vgs')) $('num-pri-vgs').value = pri.vgs.toFixed(1);
    if ($('num-pri-tr')) $('num-pri-tr').value = (pri.tr * 1e9).toFixed(0);
    if ($('num-pri-tf')) $('num-pri-tf').value = (pri.tf * 1e9).toFixed(0);
    if ($('num-pri-coss')) $('num-pri-coss').value = (pri.coss * 1e12).toFixed(0);
    if ($('num-pri-qrr')) $('num-pri-qrr').value = (pri.qrr * 1e9).toFixed(0);
    if ($('num-pri-vf')) $('num-pri-vf').value = pri.vf.toFixed(2);
    if ($('num-pri-qg')) $('num-pri-qg').value = (pri.qg * 1e9).toFixed(1);

    if ($('num-sec-rds')) $('num-sec-rds').value = fmtRds(sec.rds25);
    if ($('num-sec-vgs')) $('num-sec-vgs').value = sec.vgs.toFixed(1);
    if ($('num-sec-tr')) $('num-sec-tr').value = (sec.tr * 1e9).toFixed(0);
    if ($('num-sec-tf')) $('num-sec-tf').value = (sec.tf * 1e9).toFixed(0);
    if ($('num-sec-coss')) $('num-sec-coss').value = (sec.coss * 1e12).toFixed(0);
    if ($('num-sec-qrr')) $('num-sec-qrr').value = (sec.qrr * 1e9).toFixed(0);
    if ($('num-sec-vf')) $('num-sec-vf').value = sec.vf.toFixed(2);
    if ($('num-sec-qg')) $('num-sec-qg').value = (sec.qg * 1e9).toFixed(1);
  }

  function updateControlStates() {
    var p = state.params;
    var isOpt = p.optMode === 'max_eff' || p.optMode === 'min_rms' || p.optMode === 'max_zvs';
    // Keep Dphi, D1, D2, fs, td always enabled and editable!
    $('num-dphi').disabled = false;
    $('rng-dphi').disabled = false;
    $('num-d1').disabled = false;
    $('rng-d1').disabled = false;
    $('num-d2').disabled = false;
    $('rng-d2').disabled = false;

    $('wrap-var-fs').classList.toggle('hidden', !isOpt);
    $('row-fs-bounds').classList.toggle('hidden', !isOpt || !p.allowVarFs);
  }

  var recomputeTimer = null;
  function scheduleRecompute() {
    var isOpt = state.params.optMode === 'max_eff' || state.params.optMode === 'min_rms' || state.params.optMode === 'max_zvs';
    if (!isOpt) {
      recomputeAll();
      return;
    }
    if (recomputeTimer) clearTimeout(recomputeTimer);
    recomputeTimer = setTimeout(function () {
      recomputeTimer = null;
      recomputeAll();
    }, 40);
  }

  function applyPreset(presetId) {
    state.activePresetId = presetId;
    state.params = Presets.createParams(presetId);
    var btns = document.querySelectorAll('#preset-strip .preset-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', Presets.OPERATING_PRESETS[i].id === presetId);
    }
    syncInputsFromParams();
    recomputeAll();
  }

  function recomputeAll() {
    state.loadEffData = null;
    state.sweepData = null;
    state.map2dData = null;
    state.lutData = null;
    state.plecsData = null;
    if (state.params.thermalMode === 'coupled' && Physics.solveElectroThermal) {
      state.thermalResult = Physics.solveElectroThermal(state.params);
      state.params.tjPri = state.thermalResult.tjPri;
      state.params.tjSec = state.thermalResult.tjSec;
      state.params.tTr = state.thermalResult.tTr;
      state.params.tLr = state.thermalResult.tLr;
    } else {
      state.thermalResult = null;
      state.params.tjPri = state.params.tj;
      state.params.tjSec = state.params.tj;
    }
    state.lineResult = Physics.solveLineCycle(state.params);
    recomputeAngleOnly();
  }

  function recomputeAngleOnly() {
    var thetaArg = state.params.useFrozenPoint ? null : state.params.thetaDeg;
    state.cycle = Physics.solveSwitchingCycle(state.params, thetaArg, 800);
    state.instLoss = Physics.computeCycleLosses(state.cycle, state.params);

    var m = state.cycle.mod;
    if ($('op-vdc')) $('op-vdc').value = state.params.vdc.toFixed(1).replace(/\.0$/, '');
    if ($('op-vac-inst')) $('op-vac-inst').value = m.vac.toFixed(1);
    if ($('op-pload')) $('op-pload').value = Math.abs(m.pTarget).toFixed(0);
    if ($('sel-power-dir')) $('sel-power-dir').value = state.params.dir >= 0 ? '1' : '-1';
    if ($('sel-op-point')) $('sel-op-point').value = state.params.useFrozenPoint ? (state.params.opPointPreset || 'custom') : 'custom';
    if (state.params.optMode !== 'manual') {
      if ($('num-dphi')) $('num-dphi').value = m.dPhi.toFixed(3);
      if ($('rng-dphi')) $('rng-dphi').value = m.dPhi.toFixed(3);
    }
    if (state.params.optMode === 'max_eff' || state.params.optMode === 'min_rms' || state.params.optMode === 'max_zvs') {
      if ($('num-d1')) $('num-d1').value = m.d1.toFixed(2);
      if ($('rng-d1')) $('rng-d1').value = m.d1.toFixed(2);
      if ($('num-d2')) $('num-d2').value = m.d2.toFixed(2);
      if ($('rng-d2')) $('rng-d2').value = m.d2.toFixed(2);
      if (state.params.allowVarFs) {
        var fsK = (state.cycle.fsUsed / 1000).toFixed(1);
        if ($('num-fs')) $('num-fs').value = fsK;
        if ($('rng-fs')) $('rng-fs').value = fsK;
      }
    }

    if ($('lbl-dphi-deg')) $('lbl-dphi-deg').textContent = '(' + (m.dPhi >= 0 ? '+' : '') + (m.dPhi * 180).toFixed(1) + '°)';
    if ($('lbl-d1-deg')) $('lbl-d1-deg').textContent = '(' + (m.d1 * 180).toFixed(1) + '°)';
    if ($('lbl-d2-deg')) $('lbl-d2-deg').textContent = '(' + (m.d2 * 180).toFixed(1) + '°)';

    var banner = $('opt-result-banner');
    if (banner) {
      var modeNames = {
        manual: '手动自由调节 (全开环)',
        sps_track: '固定参数功率追踪',
        max_eff: '效率最高优化 (' + state.params.modMode + ')',
        min_rms: '最小电流有效值优化 (' + state.params.modMode + ')',
        max_zvs: '最大可能 ZVS 优化 (' + state.params.modMode + ')'
      };
      var zcStr = m.zcActive === 'burst'
        ? (' · Burst=' + ((m.burstDuty || 1) * 100).toFixed(0) + '%')
        : (m.zcActive === 'pfm_tps' ? ' · 过零升频降宽' : '');
      banner.textContent = (modeNames[state.params.optMode] || '') +
        ' · fs=' + (state.cycle.fsUsed / 1000).toFixed(1) + 'kHz · D1=' + m.d1.toFixed(2) +
        ' D2=' + m.d2.toFixed(2) + ' Dφ=' + (m.dPhi >= 0 ? '+' : '') + m.dPhi.toFixed(3) + zcStr;
    }

    renderAll();
  }

  function renderCompareModes() {
    var tbody = $('compare-modes-body');
    if (!tbody) return;
    var rows = Physics.compareOptimizationModes(state.params);
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var isAct = state.params.optMode === r.optMode && state.params.modMode === r.modMode;
      html += '<tr data-cmp-opt="' + r.optMode + '" data-cmp-mod="' + r.modMode + '" style="cursor:pointer" class="' + (isAct ? 'compare-row-active' : '') + '">' +
        '<td><strong>' + r.label + '</strong></td>' +
        '<td class="num-bold">' + r.efficiency.toFixed(2) + '%</td>' +
        '<td>' + r.avgLoss.toFixed(1) + ' W</td>' +
        '<td>' + r.irRms.toFixed(2) + ' A</td>' +
        '<td>' + r.ipRms.toFixed(2) + ' A</td>' +
        '<td>' + r.priZvsPct.toFixed(0) + '% / ' + r.secZvsPct.toFixed(0) + '%</td>' +
        '<td>' + r.snap.d1.toFixed(2) + ' / ' + r.snap.d2.toFixed(2) + ' / ' + r.snap.dPhi.toFixed(3) + ' / ' + r.snap.fsKhz.toFixed(0) + 'kHz</td>' +
        '</tr>';
    }
    tbody.innerHTML = html;
  }

  function renderAll(animateTick) {
    var p = state.params;
    var cyc = state.cycle;
    var line = state.lineResult;
    if (!cyc || !line) return;

    var sampleIdx = Math.min(Math.max(Math.floor((state.tauCursor % 1) * cyc.N), 0), cyc.N - 1);

    // Update KPI cards
    var lr = line.summary;
    var mod = cyc.mod;
    $('kpi-eff').textContent = lr.efficiency.toFixed(2) + '%';
    $('kpi-eff-sub').textContent = 'P = ' + (lr.avgPower / 1000).toFixed(2) + ' kW · 瞬时 ' + (Math.abs(cyc.metrics.pAvgCycle) / 1000).toFixed(2) + ' kW';

    $('kpi-loss').textContent = lr.avgLoss.toFixed(1) + ' W';
    var apKpi = line.avgLoss.passives;
    $('kpi-loss-sub').textContent = 'MOS ' + (line.avgLoss.priSum.total + line.avgLoss.secSum.total).toFixed(1) + 'W · 磁件 ' + apKpi.magTotal.toFixed(1) + 'W · 容滤 ' + (apKpi.capTotal + (apKpi.busPriLoss || 0) + apKpi.filterTotal).toFixed(1) + 'W';

    $('kpi-il').textContent = lr.irRms.toFixed(1) + ' A';
    $('kpi-il-sub').textContent = '峰值 ' + lr.irPk.toFixed(1) + ' A · 原边 ip=' + lr.ipRms.toFixed(1) + ' A';

    $('kpi-zvs').textContent = lr.priZvsPct.toFixed(0) + '% / ' + lr.secZvsPct.toFixed(0) + '%';
    $('kpi-zvs-sub').textContent = '当前相角: ' + (cyc.metrics.priZvsRatio * 100).toFixed(0) + '% / ' + (cyc.metrics.secZvsRatio * 100).toFixed(0) + '%';

    $('kpi-dphi').textContent = (mod.dPhi >= 0 ? '+' : '') + mod.dPhi.toFixed(3);
    $('kpi-dphi-sub').textContent = 'D1=' + mod.d1.toFixed(2) + ' · D2=' + mod.d2.toFixed(2) + ' · M=' + mod.M.toFixed(2);

    var tc = cyc.tank;
    var vCrRated = (p.mag && p.mag.vCrRated) || 630;
    var vcrCurPk = cyc.metrics.vcrPk || 0;
    var vcrLinePk = lr.vcrPk || vcrCurPk;
    $('kpi-m').textContent = (tc.fr / 1000).toFixed(1) + ' kHz';
    $('kpi-m-sub').textContent = 'Fn=' + tc.fn.toFixed(2) + ' · vCr=' + vcrLinePk.toFixed(0) + '/' + vCrRated.toFixed(0) + 'V' + (lr.vcrWarn ? ' ⚠' : '');
    if ($('kpi-m-sub')) $('kpi-m-sub').className = 'kpi-sub' + (lr.vcrWarn ? ' warn-text' : '');

    // Mini stats
    $('stat-idc').textContent = lr.idcAvg.toFixed(2) + ' A';
    $('stat-vac-inst').textContent = (mod.vac >= 0 ? '+' : '') + mod.vac.toFixed(1) + ' V';
    $('stat-fr').textContent = (tc.fr / 1000).toFixed(1) + ' kHz (Fn=' + tc.fn.toFixed(2) + ')';
    var fmtLm = function (h) {
      var u = h * 1e6;
      return u >= 999.5 ? (u / 1000).toFixed(2) + 'mH' : (u < 100 ? u.toFixed(1) + 'µH' : u.toFixed(0) + 'µH');
    };
    $('stat-lm-active').textContent = p.dir >= 0
      ? ('原边 ' + fmtLm(cyc.lmPri) + ' (副边' + fmtLm(cyc.lmSec) + ')')
      : ('副边 ' + fmtLm(cyc.lmSec) + ' (原边' + fmtLm(cyc.lmPri) + ')');
    if ($('lbl-n-ratio')) {
      $('lbl-n-ratio').textContent = p.n < 0.99 ? ('(1:' + (1 / p.n).toFixed(2) + ')') : ('(' + p.n.toFixed(2) + ':1)');
    }

    // Header status pill
    var pill = $('op-status-pill');
    if (pill) {
      if (state.thermalResult && state.thermalResult.warnings && state.thermalResult.warnings.length) {
        pill.textContent = '热预警 · ' + state.thermalResult.warnings[0];
        pill.className = 'status-pill warn';
      } else if (lr.vcrWarn || cyc.metrics.vcrWarn) {
        pill.textContent = 'Cr 耐压裕量不足 (' + vcrLinePk.toFixed(0) + 'V/' + vCrRated + 'V)';
        pill.className = 'status-pill warn';
      } else if (lr.anyPowerLimited || mod.powerLimited) {
        pill.textContent = '移相角饱和 · 功率受限';
        pill.className = 'status-pill warn';
      } else if (tc.fn < 1.0) {
        pill.textContent = '容性谐振区 Fn=' + tc.fn.toFixed(2) + ' · 注意反向恢复';
        pill.className = 'status-pill warn';
      } else if (lr.priZvsPct < 60 || lr.secZvsPct < 60) {
        pill.textContent = '部分硬开通 · ZVS ' + lr.priZvsPct.toFixed(0) + '%/' + lr.secZvsPct.toFixed(0) + '%';
        pill.className = 'status-pill warn';
      } else {
        pill.textContent = '感性谐振区 Fn=' + tc.fn.toFixed(2) + ' · 软开关良好';
        pill.className = 'status-pill';
      }
    }

    // Tau readout (0 .. 2Ts)
    var tUs = (state.tauCursor * (1e6 / (cyc.fsUsed || p.fs))).toFixed(2);
    $('lbl-tau-readout').textContent = state.tauCursor.toFixed(3) + ' Ts (' + tUs + ' µs)';
    $('rng-tau').value = state.tauCursor;

    // Topology SVG & Loss data (always full 0..360 line-cycle values)
    var activeLossData = line.avgLoss;
    Topology.update(cyc, sampleIdx, p, activeLossData, !!animateTick);

    // Mode chips
    renderModeChips(cyc.modes);

    // Active waveform tab
    renderWaveTab();

    // Losses charts & tables
    Losses.renderDonutChart($('canvas-loss-donut'), activeLossData);
    Losses.renderMechanismChart($('canvas-loss-mech'), activeLossData);
    Losses.renderTables(activeLossData, cyc, p);
    renderDiagStressStrip(cyc, line, p);
    renderThermalLiveGrid();

    // Update Bode & Grid quality quickly when visible or clear stale
    if (Physics.computeFilterBodeAndGridQuality) {
      state.bodeData = Physics.computeFilterBodeAndGridQuality(cyc, line, p);
      if (state.activeAnaTab === 'bode') renderAnaTab();
    }

    // Live copper Rdc & Dowell FR badges in Magnetics sidebar (full line-cycle)
    var md = line.avgLoss && line.avgLoss.magDetails;
    if (md) {
      var fmtB = function (cu) {
        var rM = cu.rdc * 1000;
        var rStr = rM < 10 ? rM.toFixed(2) : rM.toFixed(1);
        return 'Rdc=' + rStr + 'mΩ · FR(1)=' + cu.fr1.toFixed(2) + ' · FR,eff=' + cu.frEff.toFixed(2);
      };
      if ($('badge-trp-live')) $('badge-trp-live').textContent = fmtB(md.trPriCu);
      if ($('badge-trs-live')) $('badge-trs-live').textContent = fmtB(md.trSecCu);
      if ($('badge-lr-live')) $('badge-lr-live').textContent = fmtB(md.lrCu);
      if (md.tr2PriCu && $('badge-tr2p-live')) $('badge-tr2p-live').textContent = fmtB(md.tr2PriCu);
      if (md.tr2SecCu && $('badge-tr2s-live')) $('badge-tr2s-live').textContent = fmtB(md.tr2SecCu);
      // Sync live core temperature readout (fT & Bsat(T)) and lock manual input in coupled mode
      var isCpl = p.thermalMode === 'coupled';
      var syncCoreT = function (coreInfo, inpId, roId) {
        if (!coreInfo) return;
        var ro = $(roId);
        var ft = (typeof coreInfo.fTemp === 'number') ? coreInfo.fTemp : 1.0;
        var bs = (typeof coreInfo.bsatEff === 'number') ? coreInfo.bsatEff : coreInfo.bsat;
        if (ro) ro.textContent = 'fT=' + ft.toFixed(2) + ' · ' + bs.toFixed(2) + 'T';
        var inp = $(inpId);
        if (inp) {
          inp.disabled = isCpl;
          if (isCpl && typeof coreInfo.tCore === 'number') inp.value = coreInfo.tCore.toFixed(0);
        }
      };
      syncCoreT(md.trCore, 'num-tr-tcore', 'tr-core-temp-readout');
      syncCoreT(md.tr2Core, 'num-tr2-tcore', 'tr2-core-temp-readout');
      syncCoreT(md.lrCore, 'num-lr-tcore', 'lr-core-temp-readout');
      if (md.magSatSummary && $('badge-mag-sat-live')) {
        var satBadge = $('badge-mag-sat-live');
        var ss = md.magSatSummary;
        var wName = ss.worstLeg ? ss.worstLeg.name : '磁柱';
        if (ss.anySat) {
          satBadge.textContent = '⚠ ' + wName + ' 饱和 (' + ss.worstUtilPct.toFixed(0) + '%)';
          satBadge.style.color = '#f43f5e';
        } else if (ss.anyWarn) {
          satBadge.textContent = '⚠ ' + wName + ' 裕量偏紧 (' + ss.worstUtilPct.toFixed(0) + '%)';
          satBadge.style.color = '#f59e0b';
        } else {
          satBadge.textContent = '✓ 全部磁柱安全 (峰值 ' + ss.worstUtilPct.toFixed(0) + '%)';
          satBadge.style.color = '#10b981';
        }
      }
      // Keep auto-calculated edge-wound k2D display synced when fs, Tcu, Le or coreCat changes
      var cuByPx = { trp: md.trPriCu, trs: md.trSecCu, tr2p: md.tr2PriCu, tr2s: md.tr2SecCu, lr: md.lrCu };
      DAB_WINDING_PREFIXES.forEach(function (w) {
        var cuW = cuByPx[w];
        if (cuW && cuW.wireType === 'edge' && cuW.edgeAutoK2d) {
          var kEl = $('num-' + w + '-edge-k2d');
          if (kEl) kEl.value = (cuW.edgeFringe || 1.0).toFixed(2);
          if (p.mag) p.mag[w + 'EdgeFringe'] = Number((cuW.edgeFringe || 1.0).toFixed(3));
        }
      });
    }
    syncTrConfigUI();
    if (DABCyclo.CalcSheet && DABCyclo.CalcSheet.notifyUpdate) {
      DABCyclo.CalcSheet.notifyUpdate('dab');
    }
  }

  function renderThermalLiveGrid() {
    var box = $('thermal-live-grid');
    if (!box) return;
    var th = state.thermalResult;
    if (!th) {
      box.innerHTML = '<div class="mini-stat"><span>手动模式</span><strong>Tj = ' + state.params.tj.toFixed(0) + ' °C</strong></div>';
      return;
    }
    var wTag = th.warnings && th.warnings.length ? ' warn-text' : '';
    box.innerHTML =
      '<div class="mini-stat"><span>原边结温 Tj,p (散' + th.tHsPri.toFixed(0) + '°C)</span><strong class="' + (th.tjPri > 150 ? 'warn-text' : '') + '">' + th.tjPri.toFixed(1) + ' °C</strong></div>' +
      '<div class="mini-stat"><span>副边结温 Tj,s (散' + th.tHsSec.toFixed(0) + '°C)</span><strong class="' + (th.tjSec > 150 ? 'warn-text' : '') + '">' + th.tjSec.toFixed(1) + ' °C</strong></div>' +
      '<div class="mini-stat"><span>变压器 / 电感温度</span><strong class="' + wTag + '">' + th.tTr.toFixed(1) + ' / ' + th.tLr.toFixed(1) + ' °C</strong></div>' +
      '<div class="mini-stat"><span>迭代收敛状态</span><strong>' + (th.runaway ? '⚠ 热失控' : (th.converged ? '✓ ' + th.iterations + '步收敛' : '完成 (' + th.iterations + '步)')) + '</strong></div>';
  }

  function renderDiagStressStrip(cyc, line, p) {
    var box = $('diag-stress-strip');
    if (!box || !cyc || !line) return;
    var m = cyc.metrics;
    var ls = line.summary;
    var vCrRated = m.vCrRated || (p.mag && p.mag.vCrRated) || 630;
    var vcrPk = state.lossMode === 'avg' ? ls.vcrPk : m.vcrPk;
    var vcrPct = (vcrPk / Math.max(vCrRated, 1)) * 100;
    var vcrWarn = vcrPct > 85;
    var bfPri = state.lossMode === 'avg' ? ls.backflowPriPct : m.backflowPriPct;
    var bfSec = state.lossMode === 'avg' ? ls.backflowSecPct : m.backflowSecPct;
    var th = state.thermalResult;
    var thText = th
      ? ('Tj,p=' + th.tjPri.toFixed(0) + '°C · Tj,s=' + th.tjSec.toFixed(0) + '°C · Tr=' + th.tTr.toFixed(0) + '°C')
      : ('手动固定 Tj=' + p.tj.toFixed(0) + '°C (' + (p.priNpar || 1) + '并/' + (p.secNpar || 1) + '并)');
    var thWarn = th && th.warnings && th.warnings.length > 0;

    box.innerHTML =
      '<div class="diag-pill-card"><span class="diag-pill-lbl">TPS 调制工作模态</span><span class="diag-pill-val">' + (m.tpsMode ? m.tpsMode.label : p.modMode) + '</span></div>' +
      '<div class="diag-pill-card' + (bfPri > 25 ? ' warn' : '') + '"><span class="diag-pill-lbl">原/副边无功回流占比 Pref</span><span class="diag-pill-val">' + bfPri.toFixed(1) + '% / ' + bfSec.toFixed(1) + '%</span></div>' +
      '<div class="diag-pill-card' + (vcrWarn ? ' warn' : '') + '"><span class="diag-pill-lbl">Cr 电容电压应力 (额定 ' + vCrRated.toFixed(0) + 'V)</span><span class="diag-pill-val">' + vcrPk.toFixed(1) + ' V (' + vcrPct.toFixed(0) + '%)' + (vcrWarn ? ' ⚠过压预警' : '') + '</span></div>' +
      '<div class="diag-pill-card' + (thWarn ? ' warn' : '') + '"><span class="diag-pill-lbl">死区模型 & 电-热温升</span><span class="diag-pill-val">' + thText + '</span></div>';
  }

  function ensureLoadEffComputed() {
    if (!state.loadEffData && Physics.computeLoadEfficiencyCurve) {
      state.loadEffData = Physics.computeLoadEfficiencyCurve(state.params);
    }
    return state.loadEffData;
  }

  function renderLoadEffPane() {
    var data = ensureLoadEffComputed();
    if (!data || !Analysis) return;
    var kpis = $('load-eff-kpis');
    if (kpis) {
      kpis.innerHTML =
        '<div class="mini-stat"><span>欧洲加权效率 ηEU</span><strong style="color:#f59e0b">' + data.etaEU.toFixed(2) + '%</strong></div>' +
        '<div class="mini-stat"><span>CEC 加权效率 ηCEC</span><strong style="color:#38bdf8">' + data.etaCEC.toFixed(2) + '%</strong></div>' +
        '<div class="mini-stat"><span>峰值效率 ηmax</span><strong style="color:#10b981">' + data.etaMax.toFixed(2) + '%</strong></div>' +
        '<div class="mini-stat"><span>满载效率 (100%)</span><strong>' + data.etaFull.toFixed(2) + '%</strong></div>';
    }
    Analysis.renderLoadEfficiencyChart($('canvas-load-eff'), data, state.loadHoverIdx);
    var tbody = $('load-eff-body');
    if (tbody) {
      var html = '';
      for (var i = 0; i < data.points.length; i++) {
        var pt = data.points[i];
        html += '<tr>' +
          '<td><strong>' + pt.pctLabel + '</strong></td>' +
          '<td>' + pt.pLoad.toFixed(0) + ' W</td>' +
          '<td class="num-bold">' + pt.efficiency.toFixed(2) + '%</td>' +
          '<td>' + pt.totalLoss.toFixed(1) + ' W</td>' +
          '<td>' + pt.priLoss.toFixed(1) + ' / ' + pt.secLoss.toFixed(1) + ' / ' + pt.magLoss.toFixed(1) + '</td>' +
          '<td>' + pt.priZvsPct.toFixed(0) + '% / ' + pt.secZvsPct.toFixed(0) + '%</td>' +
          '<td>' + pt.vcrPk.toFixed(0) + ' V</td>' +
          '<td>' + pt.pfGrid.toFixed(3) + '</td>' +
          '</tr>';
      }
      tbody.innerHTML = html;
    }
  }

  function runSweepNow() {
    if (!Physics.runParameterSweep) return;
    var paramType = $('sel-sweep-param') ? $('sel-sweep-param').value : 'n_inv';
    var minV = parseFloat($('num-sweep-min') ? $('num-sweep-min').value : '5.5');
    var maxV = parseFloat($('num-sweep-max') ? $('num-sweep-max').value : '9.0');
    var steps = parseInt($('num-sweep-steps') ? $('num-sweep-steps').value : '8', 10);
    var keepFr = $('chk-sweep-keepfr') ? $('chk-sweep-keepfr').checked : true;
    state.sweepData = Physics.runParameterSweep(state.params, {
      param: paramType, min: minV, max: maxV, steps: steps, keepFr: keepFr
    });
    renderSweepPane();
  }

  function renderSweepPane() {
    var sw = state.sweepData;
    var btnBest = $('btn-apply-sweep-best');
    if (btnBest) btnBest.classList.toggle('hidden', !sw || sw.bestIndex < 0);
    if (!sw || !Analysis) return;
    Analysis.renderParamSweepChart($('canvas-param-sweep'), sw, state.sweepHoverIdx);
    var tbody = $('sweep-body');
    if (tbody) {
      var html = '';
      for (var i = 0; i < sw.points.length; i++) {
        var pt = sw.points[i];
        var isBest = i === sw.bestIndex;
        html += '<tr class="' + (isBest ? 'sweep-best-row' : '') + '">' +
          '<td><strong>' + pt.label + (isBest ? ' ★' : '') + '</strong></td>' +
          '<td class="num-bold">' + pt.efficiency.toFixed(2) + '%</td>' +
          '<td>' + pt.totalLoss.toFixed(1) + ' W</td>' +
          '<td class="' + (pt.vcrWarn ? 'warn-text' : '') + '">' + pt.vcrPk.toFixed(0) + ' V' + (pt.vcrWarn ? ' ⚠' : '') + '</td>' +
          '<td>' + pt.irRms.toFixed(1) + ' / ' + pt.ipRms.toFixed(1) + ' A</td>' +
          '<td>' + pt.priZvsPct.toFixed(0) + '% / ' + pt.secZvsPct.toFixed(0) + '%</td>' +
          '<td>' + pt.backflowPct.toFixed(1) + '%</td>' +
          '</tr>';
      }
      tbody.innerHTML = html;
    }
  }

  function renderBodePane() {
    if (!state.bodeData && Physics.computeFilterBodeAndGridQuality) {
      state.bodeData = Physics.computeFilterBodeAndGridQuality(state.cycle, state.lineResult, state.params);
    }
    var bd = state.bodeData;
    if (!bd || !Analysis) return;
    var g = bd.grid;
    var b = bd.bode;
    var pkStr = b.peaks.length
      ? b.peaks.map(function (pk) { return (pk.freqHz / 1000).toFixed(1) + 'k (+' + pk.magDb.toFixed(0) + 'dB)'; }).join(', ')
      : '无明显过冲峰';
    if ($('bode-kpis')) {
      $('bode-kpis').innerHTML =
        '<div class="mini-stat"><span>网侧真实功率因数 PF</span><strong>' + g.pfGrid.toFixed(4) + ' (补偿角 ' + g.phiCompDeg.toFixed(1) + '°)</strong></div>' +
        '<div class="mini-stat"><span>输出总容性无功 Qcap</span><strong>' + g.qCapVar.toFixed(0) + ' var (' + g.iCapRms.toFixed(2) + ' A)</strong></div>' +
        '<div class="mini-stat"><span>2fs 开关纹波衰减</span><strong style="color:#10b981">' + b.attAt2fsDb.toFixed(1) + ' dB</strong></div>' +
        '<div class="mini-stat"><span>LC 谐振峰</span><strong>' + pkStr + '</strong></div>' +
        '<div class="mini-stat"><span>滤波后网侧 THD</span><strong>' + g.totalThdPct.toFixed(2) + '% (低频 ' + g.lfThdPct.toFixed(2) + '%)</strong></div>';
    }
    Analysis.renderFilterBodeChart($('canvas-filter-bode'), bd, (state.cycle && state.cycle.fsUsed) || state.params.fs, state.bodeHoverIdx);
    Analysis.renderGridFftChart($('canvas-grid-fft'), bd, state.fftHoverIdx);
    if ($('bode-diagnostics')) {
      $('bode-diagnostics').innerHTML = bd.diagnostics.map(function (msg) {
        var isW = msg.indexOf('建议') >= 0 || msg.indexOf('弱于') >= 0 || msg.indexOf('补偿') >= 0;
        return '<div class="diag-item' + (isW ? ' warn' : '') + '">' + msg + '</div>';
      }).join('');
    }
  }

  function runMap2dNow() {
    if (!Physics.computeOperatingMap2D) return;
    var gridStr = $('sel-map-grid') ? $('sel-map-grid').value : '10x18';
    var parts = gridStr.split('x');
    var pRows = parseInt(parts[0], 10) || 10;
    var thetaCols = parseInt(parts[1], 10) || 18;
    state.map2dData = Physics.computeOperatingMap2D(state.params, { pRows: pRows, thetaCols: thetaCols });
    renderMap2dPane();
  }

  function renderMap2dPane() {
    var mp = state.map2dData;
    if (!mp || !Analysis) return;
    var s = mp.summary;
    if ($('map2d-kpis')) {
      $('map2d-kpis').innerHTML =
        '<div class="mini-stat"><span>全 ZVS 覆盖面积占比</span><strong style="color:#10b981">' + s.fullZvsAreaPct.toFixed(1) + '%</strong></div>' +
        '<div class="mini-stat"><span>原边 / 副边 ZVS 覆盖</span><strong>' + s.priZvsAreaPct.toFixed(0) + '% / ' + s.secZvsAreaPct.toFixed(0) + '%</strong></div>' +
        '<div class="mini-stat"><span>全域平均 / 峰值效率</span><strong>' + s.avgMapEff.toFixed(2) + '% / ' + s.maxMapEff.toFixed(2) + '%</strong></div>' +
        '<div class="mini-stat"><span>Cr 超裕量格 / Burst 格</span><strong class="' + (s.vcrOverLimitCells > 0 ? 'warn-text' : '') + '">' + s.vcrOverLimitCells + ' 格 / ' + s.burstCells + ' 格</strong></div>';
    }
    Analysis.renderOperatingMap2D($('canvas-op-map'), mp, state.map2dMetric, state.map2dHoverCell);
  }

  function runLutGenNow() {
    if (!Physics.generateDspLut) return;
    var pLevels = parseInt($('sel-lut-p') ? $('sel-lut-p').value : '8', 10) || 8;
    var thetaSteps = parseInt($('sel-lut-theta') ? $('sel-lut-theta').value : '37', 10) || 37;
    var tblName = ($('inp-lut-name') ? $('inp-lut-name').value : 'DAB_CYCLO').trim() || 'DAB_CYCLO';
    state.lutData = Physics.generateDspLut(state.params, { pLevels: pLevels, thetaSteps: thetaSteps, tableName: tblName });
    renderLutPane();
  }

  function renderLutPane() {
    var lut = state.lutData;
    if (!lut) return;
    if ($('lut-kpis')) {
      $('lut-kpis').innerHTML =
        '<div class="mini-stat"><span>二维表尺寸 (P × θg)</span><strong>' + lut.pLevels + ' × ' + lut.thetaSteps + ' (' + lut.totalEntries + ' 点)</strong></div>' +
        '<div class="mini-stat"><span>MCU Flash 占用</span><strong>' + (lut.flashBytes / 1024).toFixed(2) + ' KB (' + lut.flashBytes + ' B)</strong></div>' +
        '<div class="mini-stat"><span>相邻步最大跳变 ΔD1 / Δfs</span><strong>' + lut.maxDeltaD1.toFixed(3) + ' / ' + lut.maxDeltaFsKhz.toFixed(1) + ' kHz</strong></div>' +
        '<div class="mini-stat"><span>过零 Burst 节点数</span><strong>' + lut.burstEntryCount + ' / ' + lut.totalEntries + '</strong></div>';
    }
    if ($('lut-tab-c')) $('lut-tab-c').classList.toggle('active', state.lutPreviewMode === 'c');
    if ($('lut-tab-csv')) $('lut-tab-csv').classList.toggle('active', state.lutPreviewMode === 'csv');
    if ($('lut-preview-code')) {
      $('lut-preview-code').value = state.lutPreviewMode === 'c' ? lut.cHeader : lut.csvText;
    }
    if ($('lut-status-note')) {
      $('lut-status-note').textContent = '已生成 ' + lut.tableName + '_LUT[' + lut.pLevels + '][' + lut.thetaSteps + '] · 含 dab_lut_lookup() 双线性插值';
    }
  }

  function downloadTextFile(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function runPlecsGenNow() {
    if (!Physics.generatePlecsClosedLoop) return;
    var mode = $('sel-plecs-mode') ? $('sel-plecs-mode').value : (state.params.dir < 0 ? 'rect_vdc_pr' : 'inv_pr');
    var fCtrlKhz = parseFloat($('sel-plecs-fctrl') ? $('sel-plecs-fctrl').value : '50') || 50;
    var kpI = parseFloat($('num-plecs-kpi') ? $('num-plecs-kpi').value : '0.006');
    var krI = parseFloat($('num-plecs-kri') ? $('num-plecs-kri').value : '0.80');
    var kpV = parseFloat($('num-plecs-kpv') ? $('num-plecs-kpv').value : '40');
    var kiV = parseFloat($('num-plecs-kiv') ? $('num-plecs-kiv').value : '1200');
    var softMs = parseFloat($('num-plecs-soft') ? $('num-plecs-soft').value : '20');
    var capComp = $('chk-plecs-capcomp') ? $('chk-plecs-capcomp').checked : true;

    state.plecsData = Physics.generatePlecsClosedLoop(state.params, {
      ctrlMode: mode,
      fCtrlKhz: fCtrlKhz,
      kpI: isFinite(kpI) ? kpI : 0.006,
      krI: isFinite(krI) ? krI : 0.80,
      kpV: isFinite(kpV) ? kpV : 40,
      kiV: isFinite(kiV) ? kiV : 1200,
      softStartMs: isFinite(softMs) ? softMs : 20,
      enableCapComp: capComp
    });
    renderPlecsPane();
  }

  function renderPlecsPane() {
    var pl = state.plecsData;
    var modeVal = $('sel-plecs-mode') ? $('sel-plecs-mode').value : 'inv_pr';
    if ($('wrap-plecs-vloop')) {
      $('wrap-plecs-vloop').classList.toggle('hidden', modeVal !== 'rect_vdc_pr');
      $('wrap-plecs-vloop').style.display = modeVal === 'rect_vdc_pr' ? 'inline-flex' : 'none';
    }
    if (!pl) return;
    if ($('plecs-kpis')) {
      $('plecs-kpis').innerHTML =
        '<div class="mini-stat"><span>闭环控制架构</span><strong>' + (pl.ctrlMode === 'rect_vdc_pr' ? 'AC→DC 电压PI + PR双闭环' : 'DC→AC 准PR并网电流闭环') + '</strong></div>' +
        '<div class="mini-stat"><span>控制器中断周期</span><strong>' + pl.fCtrlKhz.toFixed(0) + ' kHz (Ts=' + (pl.tsCtrl * 1e6).toFixed(1) + ' µs)</strong></div>' +
        '<div class="mini-stat"><span>事件驱动 12 管 PWM</span><strong>Sample time=-2 (精确死区)</strong></div>' +
        '<div class="mini-stat"><span>内嵌 LUT / 容性无功前馈</span><strong>' + pl.lutDims + ' · Ctot=' + pl.cTotUf.toFixed(1) + ' µF</strong></div>';
    }
    var vm = state.plecsViewMode || 'ctrl';
    if ($('plecs-tab-ctrl')) $('plecs-tab-ctrl').classList.toggle('active', vm === 'ctrl');
    if ($('plecs-tab-pwm')) $('plecs-tab-pwm').classList.toggle('active', vm === 'pwm');
    if ($('plecs-tab-guide')) $('plecs-tab-guide').classList.toggle('active', vm === 'guide');
    if ($('plecs-cscript-view')) $('plecs-cscript-view').classList.toggle('hidden', vm === 'guide');
    if ($('plecs-guide-view')) $('plecs-guide-view').classList.toggle('hidden', vm !== 'guide');

    if (vm === 'guide') {
      if ($('plecs-guide-text')) $('plecs-guide-text').value = pl.guideMd;
    } else {
      var blk = vm === 'pwm' ? pl.pwmBlock : pl.ctrlBlock;
      var s = blk.setup;
      if ($('plecs-setup-box')) {
        $('plecs-setup-box').innerHTML =
          '<span><strong>模块名:</strong> ' + blk.name + '</span>' +
          '<span><strong>Inputs:</strong> ' + s.inputs + '</span>' +
          '<span><strong>Outputs:</strong> ' + s.outputs + '</span>' +
          '<span><strong>DiscStates:</strong> ' + s.discStates + '</span>' +
          '<span><strong>Sample time:</strong> ' + s.sampleTime + '</span>' +
          '<span><strong>Direct feedthrough:</strong> ' + s.directFeedthrough + '</span>';
      }
      if ($('plecs-code-decl')) $('plecs-code-decl').value = blk.declarations;
      if ($('plecs-code-start')) $('plecs-code-start').value = blk.start;
      if ($('plecs-code-out')) $('plecs-code-out').value = blk.output;
      if ($('plecs-code-upd')) $('plecs-code-upd').value = blk.update;
    }
  }

  function renderAnaTab() {
    if (state.activeAnaTab === 'load') renderLoadEffPane();
    else if (state.activeAnaTab === 'sweep') renderSweepPane();
    else if (state.activeAnaTab === 'bode') renderBodePane();
    else if (state.activeAnaTab === 'map2d') renderMap2dPane();
    else if (state.activeAnaTab === 'lut') renderLutPane();
    else if (state.activeAnaTab === 'plecs') renderPlecsPane();
  }

  function setAnaTab(tabName) {
    state.activeAnaTab = tabName;
    var btns = document.querySelectorAll('[data-ana-tab]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-ana-tab') === tabName);
    }
    if ($('ana-pane-load')) $('ana-pane-load').classList.toggle('hidden', tabName !== 'load');
    if ($('ana-pane-sweep')) $('ana-pane-sweep').classList.toggle('hidden', tabName !== 'sweep');
    if ($('ana-pane-bode')) $('ana-pane-bode').classList.toggle('hidden', tabName !== 'bode');
    if ($('ana-pane-map2d')) $('ana-pane-map2d').classList.toggle('hidden', tabName !== 'map2d');
    if ($('ana-pane-lut')) $('ana-pane-lut').classList.toggle('hidden', tabName !== 'lut');
    if ($('ana-pane-plecs')) $('ana-pane-plecs').classList.toggle('hidden', tabName !== 'plecs');
    if (tabName === 'sweep' && !state.sweepData) runSweepNow();
    else if (tabName === 'map2d' && !state.map2dData) runMap2dNow();
    else if (tabName === 'lut' && !state.lutData) runLutGenNow();
    else if (tabName === 'plecs' && !state.plecsData) runPlecsGenNow();
    else renderAnaTab();
  }

  function renderModeChips(modes) {
    var strip = $('mode-strip');
    if (!strip) return;
    strip.innerHTML = '';
    var tauMod = state.tauCursor % 1;
    var cycOffset = state.tauCursor >= 1 ? 1 : 0;
    for (var i = 0; i < modes.length; i++) {
      (function (m) {
        var isActive = (m.startTau <= m.endTau)
          ? (tauMod >= m.startTau && tauMod < m.endTau)
          : (tauMod >= m.startTau || tauMod < m.endTau);
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mode-chip' + (m.isDeadTime ? ' deadtime' : '') + (isActive ? ' active' : '');
        btn.innerHTML = '<strong>' + m.id + '</strong> ' + m.desc +
          ' <span class="mono" style="opacity:0.7">(' + (m.durationFrac * 100).toFixed(1) + '%)</span>';
        btn.title = '导通器件: ' + (m.activeDevices.join(', ') || '无');
        btn.addEventListener('click', function () {
          state.tauCursor = cycOffset + m.midTau;
          renderAll(false);
        });
        strip.appendChild(btn);
      })(modes[i]);
    }
  }

  function getHfScopeOptions() {
    return {
      showVcr: $('chk-show-vcr') ? $('chk-show-vcr').checked : true,
      showIm: $('chk-show-im') ? $('chk-show-im').checked : true,
      showIdc: $('chk-show-idc') ? $('chk-show-idc').checked : false,
      hoverTau: state.hfHoverTau
    };
  }

  function renderWaveTab() {
    var p = state.params;
    var cyc = state.cycle;
    if (!cyc) return;

    if (state.activeWaveTab === 'hf') {
      Waveforms.renderHfOscilloscope($('canvas-hf-scope'), cyc, p, state.tauCursor, getHfScopeOptions());
      Waveforms.renderLinePositionStrip($('canvas-hf-line-pos'), state.lineResult, cyc, p, state.hfLineHoverDeg);
      if ($('lbl-line-pos-pill')) {
        var fgP = Math.max(p.fg || 50, 1);
        var tgMsP = 1000 / fgP;
        var degP = ((p.useFrozenPoint ? cyc.mod.thetaDeg : p.thetaDeg) % 360 + 360) % 360;
        var tMsP = (degP / 360) * tgMsP;
        $('lbl-line-pos-pill').textContent = 'θg=' + degP.toFixed(1) + '° · ' + tMsP.toFixed(2) + '/' + tgMsP.toFixed(1) + 'ms (' + (cyc.mod.vac >= 0 ? '正半周' : '负半周') + ')';
      }
      Waveforms.renderStateMatrix($('canvas-mos-states'), cyc, state.tauCursor, null);
    } else if (state.activeWaveTab === 'device') {
      Waveforms.renderDeviceInspector($('canvas-dev-inspector'), cyc, p, state.selectedSwitch, state.tauCursor % 1, state.devHoverTau);
      renderInspectorSummary();
    } else if (state.activeWaveTab === 'line') {
      Waveforms.renderLineCycle($('canvas-line-cycle'), state.lineResult, p.thetaDeg, state.lineHoverDeg);
    }
  }

  function renderInspectorSummary() {
    var box = $('inspector-summary');
    if (!box || !state.cycle || !state.lineResult) return;
    var sw = state.selectedSwitch;
    var zs = state.lineResult.zvsSummary && state.lineResult.zvsSummary[sw];
    var z = zs || state.cycle.zvsInfo[sw];
    var l = state.lineResult.avgLoss.devices[sw];
    var zLabel = zs
      ? (zs.lineOnPct > 80 ? ('工频常通 ' + zs.lineOnPct.toFixed(0) + '%')
        : (zs.status === 'ZVS' ? ('ZVS ' + zs.zvsPct.toFixed(0) + '%')
          : ('硬开 ' + zs.hardPct.toFixed(0) + '% (ZVS ' + zs.zvsPct.toFixed(0) + '%)')))
      : (z.status === 'ZVS' ? 'ZVS 软开通' : (z.status === 'PARTIAL_ZVS' ? '准 ZVS' : (z.status === 'LINE_ON' ? '工频常通' : '硬开通')));
    var iOnTxt = zs ? zs.iOnAvg.toFixed(1) : z.iOn.toFixed(1);
    var iOffTxt = zs ? zs.iOffAvg.toFixed(1) : z.iOff.toFixed(1);
    box.innerHTML =
      '<div class="mini-stat"><span>当前选中器件</span><strong>' + sw + ' (' + (z.isPri ? '原边' : '副边') + ')</strong></div>' +
      '<div class="mini-stat"><span>全周期软开关特性</span><strong>' + zLabel + '</strong></div>' +
      '<div class="mini-stat"><span>全周期 Irms / 峰值 Ipk</span><strong>' + z.iRms.toFixed(2) + ' / ' + z.iPk.toFixed(2) + ' A</strong></div>' +
      '<div class="mini-stat"><span>全周期平均 Ion / Ioff</span><strong>' + iOnTxt + ' / ' + iOffTxt + ' A</strong></div>' +
      '<div class="mini-stat"><span>全周期体二极管损耗</span><strong>' + l.diode.toFixed(2) + ' W</strong></div>' +
      '<div class="mini-stat"><span>全周期单管总损耗</span><strong>' + l.total.toFixed(2) + ' W</strong></div>';
  }

  function selectSwitch(sw) {
    state.selectedSwitch = sw;
    Topology.setSelectedSwitch(state.activeWaveTab === 'device' ? sw : null);
    var pills = document.querySelectorAll('#sw-pill-bar .sw-pill');
    for (var i = 0; i < pills.length; i++) {
      pills[i].classList.toggle('active', pills[i].getAttribute('data-sw') === sw);
    }
    renderWaveTab();
  }

  function setWaveTab(tabName) {
    state.activeWaveTab = tabName;
    var btns = document.querySelectorAll('[data-wave-tab]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-wave-tab') === tabName);
    }
    $('wave-pane-hf').classList.toggle('hidden', tabName !== 'hf');
    $('wave-pane-device').classList.toggle('hidden', tabName !== 'device');
    $('wave-pane-line').classList.toggle('hidden', tabName !== 'line');
    Topology.setSelectedSwitch(tabName === 'device' ? state.selectedSwitch : null);
    renderWaveTab();
  }

  function animationLoop(ts) {
    if (!state.playingHf && !state.playingLf) {
      state.lastFrameTs = 0;
      return;
    }
    if (!state.lastFrameTs) state.lastFrameTs = ts;
    var dt = Math.min((ts - state.lastFrameTs) / 1000, 0.05);
    state.lastFrameTs = ts;

    if (state.playingHf) {
      state.tauCursor = (state.tauCursor + dt * 0.28) % 2;
      renderAll(true);
    }
    if (state.playingLf) {
      state.params.useFrozenPoint = false;
      state.params.opPointPreset = 'custom';
      state.params.thetaDeg = ((state.params.thetaDeg + dt * 36) % 359) + 1;
      if ($('num-theta')) $('num-theta').value = state.params.thetaDeg.toFixed(0);
      if ($('rng-theta')) $('rng-theta').value = state.params.thetaDeg.toFixed(0);
      recomputeAngleOnly();
    }

    global.requestAnimationFrame(animationLoop);
  }

  function togglePlayHf() {
    state.playingHf = !state.playingHf;
    $('btn-play-hf').classList.toggle('running', state.playingHf);
    $('btn-play-hf').textContent = state.playingHf ? '❚❚ 暂停高频慢放' : '▶ 高频慢放 (2Ts)';
    if (state.playingHf) global.requestAnimationFrame(animationLoop);
  }

  function togglePlayLf() {
    state.playingLf = !state.playingLf;
    $('btn-play-lf').classList.toggle('running', state.playingLf);
    $('btn-play-lf').textContent = state.playingLf ? '❚❚ 暂停工频扫描' : '▶ 工频扫描 (θg)';
    if (state.playingLf) global.requestAnimationFrame(animationLoop);
  }

  function stepHf(dir) {
    if (state.playingHf) togglePlayHf();
    var nextTau = Math.round(((state.tauCursor + dir * 0.02 + 2) % 2) * 1000) / 1000;
    if (nextTau >= 1.999) nextTau = 1.998;
    state.tauCursor = nextTau;
    renderAll(false);
  }

  function stepLf(dir) {
    if (state.playingLf) togglePlayLf();
    var stepDeg = 10;
    var baseTheta = state.params.useFrozenPoint && state.cycle ? state.cycle.mod.thetaDeg : state.params.thetaDeg;
    var nextDeg = (((baseTheta + dir * stepDeg) % 360) + 360) % 360;
    nextDeg = Math.round(nextDeg * 100) / 100;
    state.params.useFrozenPoint = false;
    state.params.opPointPreset = 'custom';
    state.params.thetaDeg = nextDeg;
    var thetaStr = Math.abs(nextDeg - Math.round(nextDeg)) > 1e-3 ? nextDeg.toFixed(1) : String(Math.round(nextDeg));
    if ($('num-theta')) $('num-theta').value = thetaStr;
    if ($('rng-theta')) $('rng-theta').value = thetaStr;
    recomputeAngleOnly();
  }

  function exportReportJson() {
    var payload = {
      exportedAt: new Date().toISOString(),
      preset: state.activePresetId,
      params: state.params,
      lineSummary: state.lineResult ? state.lineResult.summary : null,
      avgLossBreakdown: state.lineResult ? state.lineResult.avgLoss : null,
      instantAngleSnapshot: {
        thetaDeg: state.params.thetaDeg,
        modulation: state.cycle ? state.cycle.mod : null,
        losses: state.instLoss
      }
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'dab-cycloconverter-report.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function applyTopoHeight(px, persist) {
    var h = Math.min(Math.max(Math.round(px || 380), 240), 700);
    state.topoHeight = h;

    var viewport = $('topo-viewport');
    var container = $('topology-container');
    var svg = document.getElementById('dab-cyclo-svg');
    if (viewport) viewport.style.height = h + 'px';
    if ($('rng-topo-height')) $('rng-topo-height').value = String(h);
    if ($('lbl-topo-height')) $('lbl-topo-height').textContent = h + 'px';

    if (viewport && container && svg) {
      var natW = h * (1440 / 474);
      if (viewport.clientWidth > 0 && natW > viewport.clientWidth + 16) {
        var wPx = Math.round(natW) + 'px';
        svg.style.width = wPx;
        svg.style.height = h + 'px';
        container.style.width = wPx;
        container.style.justifyContent = 'flex-start';
      } else {
        svg.style.width = '100%';
        svg.style.height = '100%';
        container.style.width = '100%';
        container.style.justifyContent = 'center';
      }
    }

    if (persist) {
      try {
        global.localStorage.setItem('dab_topo_height', String(h));
      } catch (e) { /* ignore storage errors */ }
    }
  }

  function switchSidebarTab(tabKey) {
    var sideBtns = document.querySelectorAll('[data-side-tab]');
    for (var j = 0; j < sideBtns.length; j++) {
      sideBtns[j].classList.toggle('active', sideBtns[j].getAttribute('data-side-tab') === tabKey);
    }
    if ($('side-pane-port')) $('side-pane-port').classList.toggle('hidden', tabKey !== 'port');
    if ($('side-pane-device')) $('side-pane-device').classList.toggle('hidden', tabKey !== 'device');
    if ($('side-pane-magnetics')) $('side-pane-magnetics').classList.toggle('hidden', tabKey !== 'magnetics');
  }

  function wireEvents() {
    // Sidebar tabs
    var sideBtns = document.querySelectorAll('[data-side-tab]');
    for (var i = 0; i < sideBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          switchSidebarTab(btn.getAttribute('data-side-tab'));
        });
      })(sideBtns[i]);
    }

    // Wave tabs
    var waveBtns = document.querySelectorAll('[data-wave-tab]');
    for (i = 0; i < waveBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          setWaveTab(btn.getAttribute('data-wave-tab'));
        });
      })(waveBtns[i]);
    }

    // Direction
    $('dir-inv').addEventListener('click', function () {
      state.params.dir = 1;
      syncInputsFromParams();
      recomputeAll();
    });
    $('dir-rect').addEventListener('click', function () {
      state.params.dir = -1;
      syncInputsFromParams();
      recomputeAll();
    });

    // Port & Topology parameter bindings
    bindPair('num-vdc', 'rng-vdc', null, function (v) { state.params.vdc = Math.max(8, v); scheduleRecompute(); }, 1);
    bindPair('num-vac', 'rng-vac', null, function (v) { state.params.vacRms = Math.max(10, v); syncIacFromPout(); scheduleRecompute(); }, 1);
    bindPair('num-pout', 'rng-pout', null, function (v) { state.params.pOut = Math.max(10, v); state.params.pInst = state.params.pOut; syncIacFromPout(); scheduleRecompute(); }, 1);

    // Frozen Operating Point Debugger bindings
    function applyFrozenOpInputs(presetOverride) {
      var vdcVal = parseFloat($('op-vdc') ? $('op-vdc').value : state.params.vdc);
      var vacVal = parseFloat($('op-vac-inst') ? $('op-vac-inst').value : state.params.vacInst);
      var pVal = parseFloat($('op-pload') ? $('op-pload').value : state.params.pInst);
      var dirVal = $('sel-power-dir') ? parseInt($('sel-power-dir').value, 10) : state.params.dir;
      if (isFinite(vdcVal)) state.params.vdc = Math.max(8, vdcVal);
      if (isFinite(vacVal)) state.params.vacInst = vacVal;
      if (isFinite(pVal)) {
        state.params.pInst = Math.max(0, pVal);
        state.params.pOut = Math.max(10, state.params.pInst);
      }
      state.params.dir = dirVal >= 0 ? 1 : -1;
      state.params.useFrozenPoint = true;
      if (presetOverride) state.params.opPointPreset = presetOverride;
      syncInputsFromParams();
      recomputeAll();
    }

    if ($('sel-op-point')) {
      $('sel-op-point').addEventListener('change', function () {
        var mode = this.value;
        state.params.opPointPreset = mode;
        state.params.useFrozenPoint = true;
        if (mode === 'pos_rated') {
          state.params.vdc = 40;
          state.params.vacInst = 230 * Math.SQRT2;
          state.params.pInst = 3680;
          state.params.pOut = 3680;
          state.params.thetaDeg = 90;
        } else if (mode === 'neg_rated') {
          state.params.vdc = 40;
          state.params.vacInst = -230 * Math.SQRT2;
          state.params.pInst = 3680;
          state.params.pOut = 3680;
          state.params.thetaDeg = 270;
        } else if (mode === 'light_load') {
          state.params.vdc = 40;
          state.params.vacInst = 230 * Math.SQRT2 * 0.5;
          state.params.pInst = 500;
          state.params.pOut = 500;
          state.params.thetaDeg = 30;
        } else {
          applyFrozenOpInputs('custom');
          return;
        }
        syncInputsFromParams();
        recomputeAll();
      });
    }

    if ($('sel-power-dir')) {
      $('sel-power-dir').addEventListener('change', function () {
        state.params.dir = parseInt(this.value, 10) >= 0 ? 1 : -1;
        syncInputsFromParams();
        recomputeAll();
      });
    }

    if ($('btn-apply-op')) {
      $('btn-apply-op').addEventListener('click', function () {
        applyFrozenOpInputs('custom');
      });
    }
    ['op-vdc', 'op-vac-inst', 'op-pload'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') applyFrozenOpInputs('custom');
      });
    });
    bindPair('num-iac', 'rng-iac', null, function (v) { syncPoutFromIac(v); scheduleRecompute(); }, 1);
    bindPair('num-phig', 'rng-phig', null, function (v) { state.params.phiDeg = v; syncIacFromPout(); scheduleRecompute(); }, 1);

    bindPair('num-fs', 'rng-fs', null, function (v) {
      state.params.fs = Math.max(10e3, v);
      if (state.params.allowVarFs) {
        state.params.allowVarFs = false;
        if ($('chk-var-fs')) $('chk-var-fs').checked = false;
        updateControlStates();
      }
      scheduleRecompute();
    }, 1000);
    bindPair('num-n', 'rng-n', null, function (v) { state.params.n = Math.max(0.05, v); scheduleRecompute(); }, 1);
    bindPair('num-lr', 'rng-lr', null, function (v) { state.params.lr = Math.max(1e-6, v); scheduleRecompute(); }, 1e-6);
    bindPair('num-cr', 'rng-cr', null, function (v) { state.params.cr = Math.max(2e-9, v); scheduleRecompute(); }, 1e-9);
    bindPair('num-lm', 'rng-lm', null, function (v) { state.params.lm = Math.max(2e-6, v); scheduleRecompute(); }, 1e-6);
    bindPair('num-td', 'rng-td', null, function (v) { state.params.td = Math.max(10e-9, v); scheduleRecompute(); }, 1e-9);
    $('sel-fg').addEventListener('change', function () {
      state.params.fg = parseFloat(this.value) || 50;
      scheduleRecompute();
    });

    // Modulation mode
    var modBtns = document.querySelectorAll('#mod-mode-group .seg-btn');
    for (i = 0; i < modBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          state.params.modMode = btn.getAttribute('data-mod');
          if (state.params.modMode === 'SPS') {
            state.params.d1 = 0;
            state.params.d2 = 0;
          } else if (state.params.modMode === 'EPS') {
            state.params.d2 = 0;
          } else if (state.params.modMode === 'DPS') {
            state.params.d2 = state.params.d1;
          }
          syncInputsFromParams();
          recomputeAll();
        });
      })(modBtns[i]);
    }

    // Optimization mode selector
    var optBtns = document.querySelectorAll('#opt-mode-group .opt-btn');
    for (i = 0; i < optBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-opt');
          state.params.optMode = mode;
          state.params.ctrlMode = (mode === 'manual') ? 'manual' : 'auto';
          if ((mode === 'max_eff' || mode === 'min_rms' || mode === 'max_zvs') && state.params.modMode === 'SPS') {
            state.params.modMode = 'TPS';
          }
          if (mode === 'sps_track') {
            state.params.autoOptInner = false;
          }
          syncInputsFromParams();
          recomputeAll();
        });
      })(optBtns[i]);
    }

    $('chk-var-fs').addEventListener('change', function () {
      state.params.allowVarFs = this.checked;
      updateControlStates();
      recomputeAll();
    });
    $('num-fs-min').addEventListener('input', function () {
      var v = parseFloat(this.value);
      if (isFinite(v) && v >= 15) {
        state.params.fsMin = v * 1000;
        scheduleRecompute();
      }
    });
    $('num-fs-max').addEventListener('input', function () {
      var v = parseFloat(this.value);
      if (isFinite(v) && v >= 20) {
        state.params.fsMax = v * 1000;
        scheduleRecompute();
      }
    });
    if ($('chk-smooth-traj')) {
      $('chk-smooth-traj').addEventListener('change', function () {
        state.params.smoothTrajectory = this.checked;
        recomputeAll();
      });
    }
    if ($('sel-smooth-weight')) {
      $('sel-smooth-weight').addEventListener('change', function () {
        state.params.smoothWeight = parseFloat(this.value) || 1.0;
        if (state.params.smoothTrajectory) recomputeAll();
      });
    }
    if ($('sel-zc-mode')) {
      $('sel-zc-mode').addEventListener('change', function () {
        state.params.zeroCrossMode = this.value;
        if ($('row-zc-params')) $('row-zc-params').classList.toggle('hidden', this.value === 'none');
        recomputeAll();
      });
    }
    bindParamFloat('num-zc-vth', 'zcVacThresh', 1, 5);
    bindParamFloat('num-burst-pmin', 'burstMinPower', 1, 50);

    bindPair('num-dphi', 'rng-dphi', null, function (v) {
      state.params.dPhi = v;
      state.params.optMode = 'manual';
      state.params.ctrlMode = 'manual';
      syncInputsFromParams();
      recomputeAll();
    }, 1);
    bindPair('num-d1', 'rng-d1', null, function (v) {
      state.params.d1 = v;
      if (state.params.modMode === 'SPS') state.params.modMode = 'EPS';
      if (state.params.modMode === 'DPS') state.params.d2 = v;
      if (state.params.optMode !== 'manual') {
        state.params.optMode = 'sps_track';
        state.params.ctrlMode = 'auto';
      }
      state.params.autoOptInner = false;
      syncInputsFromParams();
      recomputeAll();
    }, 1);
    bindPair('num-d2', 'rng-d2', null, function (v) {
      state.params.d2 = v;
      if (state.params.modMode === 'SPS' || state.params.modMode === 'EPS') state.params.modMode = 'TPS';
      if (state.params.modMode === 'DPS') state.params.d1 = v;
      if (state.params.optMode !== 'manual') {
        state.params.optMode = 'sps_track';
        state.params.ctrlMode = 'auto';
      }
      state.params.autoOptInner = false;
      syncInputsFromParams();
      recomputeAll();
    }, 1);

    $('btn-compare-modes').addEventListener('click', renderCompareModes);
    $('compare-modes-body').addEventListener('click', function (evt) {
      var tr = evt.target.closest('tr[data-cmp-opt]');
      if (!tr) return;
      state.params.optMode = tr.getAttribute('data-cmp-opt');
      state.params.modMode = tr.getAttribute('data-cmp-mod');
      state.params.ctrlMode = 'auto';
      state.params.autoOptInner = false;
      syncInputsFromParams();
      recomputeAll();
      renderCompareModes();
    });

    $('comm-adaptive').addEventListener('click', function () {
      state.params.commMode = 'adaptive';
      syncInputsFromParams();
      recomputeAll();
    });
    $('comm-fourstep').addEventListener('click', function () {
      state.params.commMode = 'four_step';
      syncInputsFromParams();
      recomputeAll();
    });

    // Theta_g angle (fast angle-only update)
    bindPair('num-theta', 'rng-theta', null, function (v) {
      state.params.useFrozenPoint = false;
      state.params.opPointPreset = 'custom';
      state.params.thetaDeg = Math.min(Math.max(v, 0.01), 359.99);
      recomputeAngleOnly();
    }, 1);

    // Device Library Selectors, Save/Delete Custom & Datasheet Drag-and-Drop (Strictly separated pri vs sec)
    $('sel-pri-dev').addEventListener('change', function () {
      state.params.priDevId = this.value;
      state.params.priDev = Presets.getDevice('pri', this.value);
      if ($('btn-del-pri-dev')) $('btn-del-pri-dev').classList.toggle('hidden', !Presets.isCustomDevice('pri', this.value));
      syncDeviceFields();
      recomputeAll();
    });
    $('sel-sec-dev').addEventListener('change', function () {
      state.params.secDevId = this.value;
      state.params.secDev = Presets.getDevice('sec', this.value);
      if ($('btn-del-sec-dev')) $('btn-del-sec-dev').classList.toggle('hidden', !Presets.isCustomDevice('sec', this.value));
      syncDeviceFields();
      recomputeAll();
    });

    // MOSFET Datasheet Import Review Modal & Dropzone
    var mosImportCtx = { side: 'pri', fileName: '', res: null };

    function openMosImportModal(side, fileName, res, onSaveHook) {
      mosImportCtx = { side: side, fileName: fileName || '', res: res };
      if (typeof onSaveHook === 'function') {
        DABCyclo.AppModalHooks.onMosImport = onSaveHook;
      } else if (arguments.length >= 4 && onSaveHook === null) {
        DABCyclo.AppModalHooks.onMosImport = null;
      } else if (side === 'pri' || side === 'sec') {
        DABCyclo.AppModalHooks.onMosImport = null;
      }
      var d = res.device;
      var hits = res.fieldHits || {};
      var sideTag = side === 'pri' ? '原边备用库' : (side === 'sec' ? '副边备用库' : 'Buck/Boost 器件库');
      var engTag = res.engineUsed ? (' · ' + res.engineUsed) : '';
      if ($('mi-title')) $('mi-title').textContent = sideTag + ' MOS 解析核对' + (fileName ? (' — ' + fileName) : '') + engTag;
      if ($('mi-name')) $('mi-name').value = d.name || '';
      if ($('mi-type')) $('mi-type').value = d.type || 'SiC MOSFET';
      if ($('mi-vds')) $('mi-vds').value = d.vdsMax.toFixed(0);
      if ($('mi-rds')) $('mi-rds').value = (d.rds25 * 1e3).toFixed(2).replace(/\.00$/, '');
      if ($('mi-vgs')) $('mi-vgs').value = d.vgs.toFixed(1);
      if ($('mi-tr')) $('mi-tr').value = (d.tr * 1e9).toFixed(1).replace(/\.0$/, '');
      if ($('mi-tf')) $('mi-tf').value = (d.tf * 1e9).toFixed(1).replace(/\.0$/, '');
      if ($('mi-coss')) $('mi-coss').value = (d.coss * 1e12).toFixed(0);
      if ($('mi-qrr')) $('mi-qrr').value = (d.qrr * 1e9).toFixed(0);
      if ($('mi-qg')) $('mi-qg').value = (d.qg * 1e9).toFixed(1);
      if ($('mi-vf')) $('mi-vf').value = d.vf.toFixed(2);
      if ($('mi-raw-text')) $('mi-raw-text').value = res.rawPreview || '';

      if ($('mi-badges')) {
        var specs = [
          ['Vds', hits.vdsMax], ['Rds(on)', hits.rds25], ['tr', hits.tr], ['tf', hits.tf],
          ['Coss', hits.coss], ['Qrr', hits.qrr], ['Qg', hits.qg], ['Vf', hits.vf]
        ];
        $('mi-badges').innerHTML = specs.map(function (s) {
          return '<span class="mi-hit-tag ' + (s[1] ? 'ok' : 'warn') + '">' + (s[1] ? '✓ ' : '• 默认 ') + s[0] + '</span>';
        }).join('');
      }
      if ($('mos-import-modal')) $('mos-import-modal').classList.remove('hidden');
    }

    if ($('btn-mi-close')) {
      $('btn-mi-close').addEventListener('click', function () {
        if ($('mos-import-modal')) $('mos-import-modal').classList.add('hidden');
      });
    }
    if ($('mos-import-modal')) {
      $('mos-import-modal').addEventListener('click', function (e) {
        if (e.target === $('mos-import-modal')) $('mos-import-modal').classList.add('hidden');
      });
    }
    if ($('btn-mi-reparse')) {
      $('btn-mi-reparse').addEventListener('click', function () {
        var raw = $('mi-raw-text') ? $('mi-raw-text').value : '';
        if (!raw.trim() || !Datasheets) return;
        var res = Datasheets.parseText(raw, mosImportCtx.fileName);
        openMosImportModal(mosImportCtx.side, mosImportCtx.fileName, res);
      });
    }
    function openCoreMaterialModal(defaults, onSaveHook) {
      DABCyclo.AppModalHooks.onCoreMaterial = (typeof onSaveHook === 'function') ? onSaveHook : null;
      var d = defaults || {};
      var catVal = d.cat || 'ferrite';
      if ($('cm-cat')) $('cm-cat').value = catVal;
      if ($('cm-vendor-list')) {
        var vList = Presets.getCoreVendors(catVal);
        $('cm-vendor-list').innerHTML = vList.map(function (v) { return '<option value="' + v + '">'; }).join('');
      }
      if ($('cm-vendor')) $('cm-vendor').value = d.vendor || '';
      if ($('cm-grade')) $('cm-grade').value = '';
      if ($('cm-k')) $('cm-k').value = (d.k !== undefined ? d.k : 24.5);
      if ($('cm-alpha')) $('cm-alpha').value = (d.alpha !== undefined ? d.alpha : 1.42);
      if ($('cm-beta')) $('cm-beta').value = (d.beta !== undefined ? d.beta : 2.68);
      if ($('cm-bsat')) $('cm-bsat').value = (d.bsat !== undefined ? d.bsat : 0.41);
      if ($('core-material-modal')) $('core-material-modal').classList.remove('hidden');
    }

    DABCyclo.DABApp = {
      openMosImportModal: openMosImportModal,
      openCoreMaterialModal: openCoreMaterialModal,
      refreshCoreCatalog: populateAllCoreModelSelects,
      getParams: function () {
        return Presets.cloneObj(state.params);
      },
      getLiveSnapshot: function () {
        return {
          params: Presets.cloneObj(state.params),
          cycle: state.cycle,
          lineResult: state.lineResult
        };
      },
      applyExternalParams: function (nextParams) {
        if (!nextParams) return;
        state.params = Presets.cloneObj(nextParams);
        populateDeviceSelects();
        syncInputsFromParams();
        recomputeAll();
      },
      redraw: function () {
        applyTopoHeight(state.topoHeight, false);
        renderAll(false);
      }
    };

    if ($('btn-mi-save')) {
      $('btn-mi-save').addEventListener('click', function () {
        var side = mosImportCtx.side;
        var devKey = side === 'pri' ? 'priDev' : 'secDev';
        var idKey = side === 'pri' ? 'priDevId' : 'secDevId';
        var statusEl = $('status-' + side + '-drop');
        var base = mosImportCtx.res ? Presets.cloneObj(mosImportCtx.res.device) : Presets.cloneObj(state.params[devKey]);

        var rdsVal = parseFloat($('mi-rds').value);
        base.name = ($('mi-name').value || '').trim() || '自定义 MOSFET';
        base.type = $('mi-type').value || 'SiC MOSFET';
        base.vdsMax = Math.max(parseFloat($('mi-vds').value) || 650, 10);
        base.rds25 = Math.max((isFinite(rdsVal) ? rdsVal : 25) * 1e-3, 1e-4);
        base.rd = Math.max(base.rds25, 0.002);
        base.vgs = Math.max(parseFloat($('mi-vgs').value) || 15, 4);
        base.tr = Math.max((parseFloat($('mi-tr').value) || 14) * 1e-9, 1e-9);
        base.tf = Math.max((parseFloat($('mi-tf').value) || 12) * 1e-9, 1e-9);
        base.coss = Math.max((parseFloat($('mi-coss').value) || 160) * 1e-12, 1e-12);
        base.qrr = Math.max((parseFloat($('mi-qrr').value) || 0) * 1e-9, 0);
        base.qg = Math.max((parseFloat($('mi-qg').value) || 50) * 1e-9, 5e-10);
        base.vf = Math.max(parseFloat($('mi-vf').value) || 2.0, 0.2);

        if (typeof DABCyclo.AppModalHooks.onMosImport === 'function') {
          var cb = DABCyclo.AppModalHooks.onMosImport;
          DABCyclo.AppModalHooks.onMosImport = null;
          cb(base);
          if ($('mos-import-modal')) $('mos-import-modal').classList.add('hidden');
          return;
        }

        var saved = Presets.saveCustomDevice(side, base);
        populateDeviceSelects();
        state.params[idKey] = saved.id;
        state.params[devKey] = Presets.cloneObj(saved);
        syncInputsFromParams();
        recomputeAll();
        if ($('mos-import-modal')) $('mos-import-modal').classList.add('hidden');
        if (statusEl) {
          statusEl.className = 'drop-status ok';
          statusEl.textContent = '已保存至' + (side === 'pri' ? '原边' : '副边') + '独立备用库: ' + saved.name;
        }
      });
    }

    function setupMosDropzone(side) {
      var dropEl = $('drop-' + side + '-mos');
      var fileEl = $('file-' + side + '-mos');
      var statusEl = $('status-' + side + '-drop');
      var devKey = side === 'pri' ? 'priDev' : 'secDev';
      var idKey = side === 'pri' ? 'priDevId' : 'secDevId';
      if (!dropEl || !fileEl) return;

      function handleFile(file) {
        if (!file || !Datasheets) return;
        if (statusEl) {
          statusEl.className = 'drop-status';
          statusEl.textContent = '正在调用 PDF.js 解析规格书: ' + file.name + ' ...';
        }
        Datasheets.parseFile(file).then(function (res) {
          openMosImportModal(side, file.name, res);
          if (statusEl) {
            var got = res.extracted.length ? res.extracted.join(' · ') : '未提取到足够数值，可在弹窗粘贴表格重新解析';
            statusEl.className = res.extracted.length >= 2 ? 'drop-status ok' : 'drop-status warn';
            statusEl.textContent = '[' + (res.engineUsed || '解析完成') + '] ' + got;
          }
        }).catch(function (err) {
          if (statusEl) {
            statusEl.className = 'drop-status warn';
            statusEl.textContent = '解析失败: ' + (err && err.message ? err.message : '格式不支持');
          }
        });
      }

      dropEl.addEventListener('click', function () { fileEl.click(); });
      fileEl.addEventListener('change', function () {
        if (fileEl.files && fileEl.files[0]) handleFile(fileEl.files[0]);
        fileEl.value = '';
      });
      dropEl.addEventListener('dragover', function (e) {
        e.preventDefault();
        dropEl.classList.add('dragover');
      });
      dropEl.addEventListener('dragleave', function () {
        dropEl.classList.remove('dragover');
      });
      dropEl.addEventListener('drop', function (e) {
        e.preventDefault();
        dropEl.classList.remove('dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleFile(e.dataTransfer.files[0]);
        }
      });

      var saveBtn = $('btn-save-' + side + '-dev');
      if (saveBtn) {
        saveBtn.addEventListener('click', function () {
          var cur = Presets.cloneObj(state.params[devKey]);
          var sideLabel = side === 'pri' ? '原边' : '副边';
          var defName = (cur.name || 'Custom').replace(/\s*\(自定义\)$/, '') + ' (自定义)';
          var userLabel = global.prompt('输入' + sideLabel + '备用 MOSFET 名称（仅保存至' + sideLabel + '下拉库）:', defName);
          if (!userLabel) return;
          cur.id = 'custom_' + side + '_' + Date.now();
          cur.name = userLabel.trim();
          var saved = Presets.saveCustomDevice(side, cur);
          populateDeviceSelects();
          state.params[idKey] = saved.id;
          state.params[devKey] = Presets.cloneObj(saved);
          syncInputsFromParams();
          if (statusEl) {
            statusEl.className = 'drop-status ok';
            statusEl.textContent = '已保存至' + sideLabel + '独立备用库: ' + saved.name;
          }
        });
      }

      var delBtn = $('btn-del-' + side + '-dev');
      if (delBtn) {
        delBtn.addEventListener('click', function () {
          var curId = state.params[idKey];
          if (!Presets.isCustomDevice(side, curId)) return;
          Presets.deleteCustomDevice(side, curId);
          populateDeviceSelects();
          var fallbackId = side === 'pri' ? 'lv_100_1m2' : 'sic_650_25';
          state.params[idKey] = fallbackId;
          state.params[devKey] = Presets.getDevice(side, fallbackId);
          syncInputsFromParams();
          recomputeAll();
          if (statusEl) {
            statusEl.className = 'drop-status';
            statusEl.textContent = '已从' + (side === 'pri' ? '原边' : '副边') + '备用库删除，切换回默认型号。';
          }
        });
      }
    }
    setupMosDropzone('pri');
    setupMosDropzone('sec');

    // Fine device parameter overrides
    function bindDevInput(id, targetKey, field, scale) {
      var el = $(id);
      if (!el) return;
      var handler = function () {
        var v = parseFloat(el.value);
        if (!isFinite(v) || v < 0) return;
        state.params[targetKey][field] = v * scale;
        scheduleRecompute();
      };
      el.addEventListener('input', handler);
      el.addEventListener('change', handler);
    }
    function bindSelectInput(id, targetKey, field) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('change', function () {
        state.params[targetKey][field] = el.value;
        recomputeAll();
      });
    }
    bindDevInput('num-pri-rds', 'priDev', 'rds25', 1e-3);
    bindDevInput('num-pri-vgs', 'priDev', 'vgs', 1);
    bindDevInput('num-pri-tr', 'priDev', 'tr', 1e-9);
    bindDevInput('num-pri-tf', 'priDev', 'tf', 1e-9);
    bindDevInput('num-pri-coss', 'priDev', 'coss', 1e-12);
    bindDevInput('num-pri-qrr', 'priDev', 'qrr', 1e-9);
    bindDevInput('num-pri-vf', 'priDev', 'vf', 1);
    bindDevInput('num-pri-qg', 'priDev', 'qg', 1e-9);

    bindDevInput('num-sec-rds', 'secDev', 'rds25', 1e-3);
    bindDevInput('num-sec-vgs', 'secDev', 'vgs', 1);
    bindDevInput('num-sec-tr', 'secDev', 'tr', 1e-9);
    bindDevInput('num-sec-tf', 'secDev', 'tf', 1e-9);
    bindDevInput('num-sec-coss', 'secDev', 'coss', 1e-12);
    bindDevInput('num-sec-qrr', 'secDev', 'qrr', 1e-9);
    bindDevInput('num-sec-vf', 'secDev', 'vf', 1);
    bindDevInput('num-sec-qg', 'secDev', 'qg', 1e-9);

    bindPair('num-tj', 'rng-tj', null, function (v) { state.params.tj = v; scheduleRecompute(); }, 1);

    // Parallel MOSFET counts, 40V Bus Stray Resistance, Nonlinear Dead-time & Electro-Thermal Coupling
    function bindParamInt(id, field, minV, maxV) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        var v = parseInt(el.value, 10);
        if (!isFinite(v)) return;
        state.params[field] = Math.min(Math.max(v, minV), maxV);
        scheduleRecompute();
      });
    }
    function bindParamFloat(id, field, scale, minV) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        var v = parseFloat(el.value);
        if (!isFinite(v)) return;
        state.params[field] = Math.max(v * scale, minV);
        scheduleRecompute();
      });
    }
    bindParamInt('num-pri-npar', 'priNpar', 1, 8);
    bindParamInt('num-sec-npar', 'secNpar', 1, 4);
    bindDevInput('num-rbus-pri', 'mag', 'rBusPri', 1e-3);
    bindDevInput('num-vcr-rated', 'mag', 'vCrRated', 1);

    if ($('chk-nl-deadtime')) {
      $('chk-nl-deadtime').addEventListener('change', function () {
        state.params.useNonlinearDeadtime = this.checked;
        recomputeAll();
      });
    }
    if ($('therm-manual')) {
      $('therm-manual').addEventListener('click', function () {
        state.params.thermalMode = 'manual';
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('therm-coupled')) {
      $('therm-coupled').addEventListener('click', function () {
        state.params.thermalMode = 'coupled';
        syncInputsFromParams();
        recomputeAll();
      });
    }
    bindParamFloat('num-tamb', 'tAmb', 1, -40);
    bindParamFloat('num-rth-pri-hs', 'rthPriHs', 1, 0.05);
    bindParamFloat('num-rth-pri-jhs', 'rthPriJhs', 1, 0.05);
    bindParamFloat('num-rth-sec-hs', 'rthSecHs', 1, 0.05);
    bindParamFloat('num-rth-sec-jhs', 'rthSecJhs', 1, 0.05);
    bindParamFloat('num-rth-tr', 'rthTr', 1, 0.1);
    bindParamFloat('num-rth-lr', 'rthLr', 1, 0.1);

    // Engineering Deep Analysis Tabs, Sweep Controls & Hover Tooltips
    var anaBtns = document.querySelectorAll('[data-ana-tab]');
    for (i = 0; i < anaBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          setAnaTab(btn.getAttribute('data-ana-tab'));
        });
      })(anaBtns[i]);
    }
    if ($('btn-run-load-eff')) {
      $('btn-run-load-eff').addEventListener('click', function () {
        state.loadEffData = null;
        renderLoadEffPane();
      });
    }
    if ($('sel-sweep-param')) {
      $('sel-sweep-param').addEventListener('change', function () {
        var v = this.value;
        var minEl = $('num-sweep-min'), maxEl = $('num-sweep-max'), stepEl = $('num-sweep-steps');
        var keepWrap = $('wrap-sweep-keepfr');
        if (keepWrap) keepWrap.classList.toggle('hidden', v !== 'lr');
        if (v === 'n_inv') {
          if (minEl) { minEl.value = '5.5'; minEl.step = '0.5'; }
          if (maxEl) { maxEl.value = '9.0'; maxEl.step = '0.5'; }
          if (stepEl) stepEl.value = '8';
        } else if (v === 'lr') {
          if (minEl) { minEl.value = '15'; minEl.step = '2'; }
          if (maxEl) { maxEl.value = '60'; maxEl.step = '2'; }
          if (stepEl) stepEl.value = '8';
        } else if (v === 'fr') {
          if (minEl) { minEl.value = '55'; minEl.step = '5'; }
          if (maxEl) { maxEl.value = '120'; maxEl.step = '5'; }
          if (stepEl) stepEl.value = '8';
        } else if (v === 'fs') {
          if (minEl) { minEl.value = '70'; minEl.step = '5'; }
          if (maxEl) { maxEl.value = '180'; maxEl.step = '5'; }
          if (stepEl) stepEl.value = '8';
        } else if (v === 'priNpar') {
          if (minEl) { minEl.value = '1'; minEl.step = '1'; }
          if (maxEl) { maxEl.value = '6'; maxEl.step = '1'; }
          if (stepEl) stepEl.value = '6';
        }
        runSweepNow();
      });
      if ($('wrap-sweep-keepfr')) {
        $('wrap-sweep-keepfr').classList.toggle('hidden', $('sel-sweep-param').value !== 'lr');
      }
    }
    if ($('btn-run-sweep')) {
      $('btn-run-sweep').addEventListener('click', runSweepNow);
    }
    if ($('btn-apply-sweep-best')) {
      $('btn-apply-sweep-best').addEventListener('click', function () {
        var sw = state.sweepData;
        if (!sw || sw.bestIndex < 0 || !sw.points[sw.bestIndex]) return;
        var pt = sw.points[sw.bestIndex];
        var xv = pt.xVal;
        if (sw.param === 'n_inv') {
          var lmSec = state.params.lm / Math.max(state.params.n * state.params.n, 1e-4);
          state.params.n = 1 / xv;
          state.params.lm = lmSec * state.params.n * state.params.n;
        } else if (sw.param === 'lr') {
          var frOld = 1 / (2 * Math.PI * Math.sqrt(Math.max(state.params.lr * state.params.cr, 1e-18)));
          state.params.lr = xv * 1e-6;
          if (sw.keepFr) state.params.cr = 1 / (Math.pow(2 * Math.PI * frOld, 2) * state.params.lr);
        } else if (sw.param === 'fr') {
          state.params.cr = 1 / (Math.pow(2 * Math.PI * (xv * 1e3), 2) * state.params.lr);
        } else if (sw.param === 'fs') {
          state.params.fs = xv * 1e3;
        } else if (sw.param === 'priNpar') {
          state.params.priNpar = Math.round(xv);
        }
        syncInputsFromParams();
        recomputeAll();
      });
    }

    function attachAnaHover(canvasId, paneId, tipId, getCount, getIndex, onDraw, getHtml) {
      var cvs = $(canvasId), pane = $(paneId), tip = $(tipId);
      if (!cvs || !pane || !tip) return;
      function hideTip() {
        tip.classList.add('hidden');
        onDraw(null);
      }
      cvs.addEventListener('mousemove', function (e) {
        var count = getCount();
        if (!count) return;
        var rect = cvs.getBoundingClientRect();
        var pad = Analysis ? Analysis.ANA_PAD : { left: 60, right: 60, top: 34, bottom: 30 };
        var plotW = rect.width - pad.left - pad.right;
        var lx = e.clientX - rect.left;
        var ly = e.clientY - rect.top;
        if (plotW <= 10 || lx < pad.left || lx > rect.width - pad.right || ly < pad.top || ly > rect.height - pad.bottom) {
          hideTip();
          return;
        }
        var frac = Math.min(Math.max((lx - pad.left) / plotW, 0), 0.9999);
        var idx = getIndex(frac, count);
        onDraw(idx);
        var html = getHtml(idx);
        if (!html) { hideTip(); return; }
        tip.innerHTML = html;
        tip.classList.remove('hidden');
        var pRect = pane.getBoundingClientRect();
        var tw = tip.offsetWidth || 205, th = tip.offsetHeight || 130;
        var tx = e.clientX - pRect.left + 14, ty = e.clientY - pRect.top + 12;
        if (tx + tw > pRect.width - 6) tx = e.clientX - pRect.left - tw - 14;
        if (ty + th > pRect.height - 4) ty = e.clientY - pRect.top - th - 12;
        tip.style.left = Math.max(6, tx) + 'px';
        tip.style.top = Math.max(6, ty) + 'px';
      });
      cvs.addEventListener('mouseleave', hideTip);
    }

    attachAnaHover('canvas-load-eff', 'load-eff-pane', 'load-eff-tooltip',
      function () { return state.loadEffData ? state.loadEffData.points.length : 0; },
      function (f, n) { return Math.min(Math.floor(f * n), n - 1); },
      function (idx) {
        state.loadHoverIdx = idx;
        if (state.loadEffData && Analysis) Analysis.renderLoadEfficiencyChart($('canvas-load-eff'), state.loadEffData, idx);
      },
      function (idx) { return Analysis ? Analysis.formatLoadEffTooltip(state.loadEffData, idx) : ''; }
    );
    attachAnaHover('canvas-param-sweep', 'sweep-pane', 'sweep-tooltip',
      function () { return state.sweepData ? state.sweepData.points.length : 0; },
      function (f, n) { return n <= 1 ? 0 : Math.round(f * (n - 1)); },
      function (idx) {
        state.sweepHoverIdx = idx;
        if (state.sweepData && Analysis) Analysis.renderParamSweepChart($('canvas-param-sweep'), state.sweepData, idx);
      },
      function (idx) { return Analysis ? Analysis.formatSweepTooltip(state.sweepData, idx) : ''; }
    );
    attachAnaHover('canvas-filter-bode', 'bode-chart-pane', 'bode-tooltip',
      function () { return state.bodeData ? state.bodeData.bode.freqs.length : 0; },
      function (f, n) { return Math.min(Math.round(f * (n - 1)), n - 1); },
      function (idx) {
        state.bodeHoverIdx = idx;
        if (state.bodeData && Analysis) Analysis.renderFilterBodeChart($('canvas-filter-bode'), state.bodeData, (state.cycle && state.cycle.fsUsed) || state.params.fs, idx);
      },
      function (idx) { return Analysis ? Analysis.formatBodeTooltip(state.bodeData, idx) : ''; }
    );
    attachAnaHover('canvas-grid-fft', 'fft-chart-pane', 'fft-tooltip',
      function () {
        if (!state.bodeData || !state.bodeData.grid) return 0;
        return state.bodeData.grid.lfHarmonics.length + state.bodeData.grid.hfHarmonics.length;
      },
      function (f, n) { return Math.min(Math.floor(f * n), n - 1); },
      function (idx) {
        state.fftHoverIdx = idx;
        if (state.bodeData && Analysis) Analysis.renderGridFftChart($('canvas-grid-fft'), state.bodeData, idx);
      },
      function (idx) { return Analysis ? Analysis.formatFftTooltip(state.bodeData, idx) : ''; }
    );

    // Stage 3: (P, theta_g) 2D Operating Map Controls, Hover & Click-Jump + DSP LUT Controls
    if ($('sel-map-metric')) {
      $('sel-map-metric').addEventListener('change', function () {
        state.map2dMetric = this.value;
        renderMap2dPane();
      });
    }
    if ($('sel-map-grid')) {
      $('sel-map-grid').addEventListener('change', runMap2dNow);
    }
    if ($('btn-run-map2d')) {
      $('btn-run-map2d').addEventListener('click', runMap2dNow);
    }
    (function () {
      var mapCvs = $('canvas-op-map'), mapPane = $('map2d-pane'), mapTip = $('map2d-tooltip');
      if (!mapCvs || !mapPane || !mapTip) return;
      function locateMapCell(e) {
        var mp = state.map2dData;
        if (!mp) return null;
        var rect = mapCvs.getBoundingClientRect();
        var pad = Analysis ? Analysis.MAP_PAD : { left: 64, right: 92, top: 34, bottom: 34 };
        var plotW = rect.width - pad.left - pad.right;
        var plotH = rect.height - pad.top - pad.bottom;
        var lx = e.clientX - rect.left;
        var ly = e.clientY - rect.top;
        if (plotW <= 10 || plotH <= 10 || lx < pad.left || lx > rect.width - pad.right || ly < pad.top || ly > rect.height - pad.bottom) {
          return null;
        }
        var col = Math.min(Math.max(Math.floor(((lx - pad.left) / plotW) * mp.thetaCols), 0), mp.thetaCols - 1);
        var rowFromTop = Math.floor(((ly - pad.top) / plotH) * mp.pRows);
        var row = Math.min(Math.max(mp.pRows - 1 - rowFromTop, 0), mp.pRows - 1);
        return { row: row, col: col };
      }
      function hideMapTip() {
        mapTip.classList.add('hidden');
        if (state.map2dHoverCell) {
          state.map2dHoverCell = null;
          if (state.map2dData && Analysis) Analysis.renderOperatingMap2D(mapCvs, state.map2dData, state.map2dMetric, null);
        }
      }
      mapCvs.addEventListener('mousemove', function (e) {
        var cellPos = locateMapCell(e);
        if (!cellPos) { hideMapTip(); return; }
        state.map2dHoverCell = cellPos;
        if (Analysis) {
          Analysis.renderOperatingMap2D(mapCvs, state.map2dData, state.map2dMetric, cellPos);
          mapTip.innerHTML = Analysis.formatMap2DTooltip(state.map2dData, cellPos.row, cellPos.col);
        }
        mapTip.classList.remove('hidden');
        var pRect = mapPane.getBoundingClientRect();
        var tw = mapTip.offsetWidth || 230, th = mapTip.offsetHeight || 165;
        var tx = e.clientX - pRect.left + 14, ty = e.clientY - pRect.top + 12;
        if (tx + tw > pRect.width - 6) tx = e.clientX - pRect.left - tw - 14;
        if (ty + th > pRect.height - 4) ty = e.clientY - pRect.top - th - 12;
        mapTip.style.left = Math.max(6, tx) + 'px';
        mapTip.style.top = Math.max(6, ty) + 'px';
      });
      mapCvs.addEventListener('mouseleave', hideMapTip);
      mapCvs.addEventListener('click', function (e) {
        var cellPos = locateMapCell(e);
        if (!cellPos || !state.map2dData) return;
        var cell = state.map2dData.cells[cellPos.row][cellPos.col];
        if (!cell) return;
        state.params.useFrozenPoint = false;
        state.params.opPointPreset = 'custom';
        state.params.pOut = Math.max(10, Math.round(cell.pLoad));
        state.params.pInst = state.params.pOut;
        state.params.thetaDeg = cell.thetaDeg;
        syncInputsFromParams();
        var savedMap = state.map2dData;
        recomputeAll();
        state.map2dData = savedMap; // preserve map view while updating workbench
        renderMap2dPane();
        if ($('map2d-jump-note')) {
          $('map2d-jump-note').textContent = '已跳转至工况 P=' + cell.pLoad.toFixed(0) + ' W (' + cell.loadPct.toFixed(0) + '%), θg=' + cell.thetaDeg.toFixed(1) + '° (vac=' + cell.vac.toFixed(0) + 'V) — 上方主拓扑与示波器已同步刷新！';
        }
      });
    })();

    if ($('btn-gen-lut')) $('btn-gen-lut').addEventListener('click', runLutGenNow);
    if ($('sel-lut-p')) $('sel-lut-p').addEventListener('change', runLutGenNow);
    if ($('sel-lut-theta')) $('sel-lut-theta').addEventListener('change', runLutGenNow);
    if ($('lut-tab-c')) {
      $('lut-tab-c').addEventListener('click', function () {
        state.lutPreviewMode = 'c';
        renderLutPane();
      });
    }
    if ($('lut-tab-csv')) {
      $('lut-tab-csv').addEventListener('click', function () {
        state.lutPreviewMode = 'csv';
        renderLutPane();
      });
    }
    if ($('btn-dl-lut-h')) {
      $('btn-dl-lut-h').addEventListener('click', function () {
        if (!state.lutData) runLutGenNow();
        if (!state.lutData) return;
        downloadTextFile(state.lutData.tableName.toLowerCase() + '_lut.h', state.lutData.cHeader, 'text/plain;charset=utf-8');
      });
    }
    if ($('btn-dl-lut-csv')) {
      $('btn-dl-lut-csv').addEventListener('click', function () {
        if (!state.lutData) runLutGenNow();
        if (!state.lutData) return;
        downloadTextFile(state.lutData.tableName.toLowerCase() + '_lut.csv', state.lutData.csvText, 'text/csv;charset=utf-8');
      });
    }
    if ($('btn-copy-lut')) {
      $('btn-copy-lut').addEventListener('click', function () {
        if (!state.lutData) runLutGenNow();
        if (!state.lutData) return;
        var txt = state.lutPreviewMode === 'c' ? state.lutData.cHeader : state.lutData.csvText;
        var note = $('lut-status-note');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () {
            if (note) note.textContent = '已成功复制 ' + (state.lutPreviewMode === 'c' ? 'C99 头文件' : 'CSV 表格') + ' 到剪贴板！';
          }).catch(function () {
            if ($('lut-preview-code')) { $('lut-preview-code').select(); document.execCommand('copy'); }
          });
        } else if ($('lut-preview-code')) {
          $('lut-preview-code').select();
          document.execCommand('copy');
          if (note) note.textContent = '已复制代码到剪贴板！';
        }
      });
    }

    // PLECS Closed-Loop C-Script Generator Bindings
    if ($('btn-gen-plecs')) $('btn-gen-plecs').addEventListener('click', runPlecsGenNow);
    ['sel-plecs-mode', 'sel-plecs-fctrl', 'chk-plecs-capcomp'].forEach(function (id) {
      if ($(id)) $(id).addEventListener('change', runPlecsGenNow);
    });
    if ($('plecs-tab-ctrl')) {
      $('plecs-tab-ctrl').addEventListener('click', function () { state.plecsViewMode = 'ctrl'; renderPlecsPane(); });
    }
    if ($('plecs-tab-pwm')) {
      $('plecs-tab-pwm').addEventListener('click', function () { state.plecsViewMode = 'pwm'; renderPlecsPane(); });
    }
    if ($('plecs-tab-guide')) {
      $('plecs-tab-guide').addEventListener('click', function () { state.plecsViewMode = 'guide'; renderPlecsPane(); });
    }
    if ($('btn-dl-plecs-ctrl')) {
      $('btn-dl-plecs-ctrl').addEventListener('click', function () {
        if (!state.plecsData) runPlecsGenNow();
        if (state.plecsData) downloadTextFile('dab_closedloop_ctrl_plecs.c', state.plecsData.ctrlBlock.fullFile, 'text/plain;charset=utf-8');
      });
    }
    if ($('btn-dl-plecs-pwm')) {
      $('btn-dl-plecs-pwm').addEventListener('click', function () {
        if (!state.plecsData) runPlecsGenNow();
        if (state.plecsData) downloadTextFile('dab_12mos_pwm_plecs.c', state.plecsData.pwmBlock.fullFile, 'text/plain;charset=utf-8');
      });
    }
    if ($('btn-dl-plecs-guide')) {
      $('btn-dl-plecs-guide').addEventListener('click', function () {
        if (!state.plecsData) runPlecsGenNow();
        if (state.plecsData) downloadTextFile('plecs_wiring_guide.md', state.plecsData.guideMd, 'text/markdown;charset=utf-8');
      });
    }
    [
      ['btn-copy-plecs-decl', 'plecs-code-decl'],
      ['btn-copy-plecs-start', 'plecs-code-start'],
      ['btn-copy-plecs-out', 'plecs-code-out'],
      ['btn-copy-plecs-upd', 'plecs-code-upd']
    ].forEach(function (pair) {
      var btn = $(pair[0]), ta = $(pair[1]);
      if (!btn || !ta) return;
      btn.addEventListener('click', function () {
        var orig = btn.textContent;
        var markCopied = function () {
          btn.textContent = '已复制 ✓';
          setTimeout(function () { btn.textContent = orig; }, 1400);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(ta.value).then(markCopied).catch(function () {
            ta.select(); document.execCommand('copy'); markCopied();
          });
        } else {
          ta.select(); document.execCommand('copy'); markCopied();
        }
      });
    });

    // Cascading Core Material Selectors & Custom Core Modal
    var coreModalTarget = 'tr';
    function setupCoreCascade(prefix) {
      var catKey = prefix + 'CoreCat';
      var venKey = prefix + 'CoreVendor';
      var grdKey = prefix + 'CoreGrade';
      var selCat = $('sel-' + prefix + '-core-cat');
      var selVen = $('sel-' + prefix + '-core-vendor');
      var selGrd = $('sel-' + prefix + '-core-grade');
      if (selCat) {
        selCat.addEventListener('change', function () {
          state.params.mag[catKey] = this.value;
          var vs = Presets.getCoreVendors(this.value);
          state.params.mag[venKey] = vs[0] || '';
          var gs = Presets.getCoreGrades(this.value, state.params.mag[venKey]);
          state.params.mag[grdKey] = gs[0] ? gs[0].grade : '';
          syncCoreDropdowns(prefix);
          applyCoreMaterialSelection(prefix, true);
        });
      }
      if (selVen) {
        selVen.addEventListener('change', function () {
          state.params.mag[venKey] = this.value;
          var gs = Presets.getCoreGrades(state.params.mag[catKey], this.value);
          state.params.mag[grdKey] = gs[0] ? gs[0].grade : '';
          syncCoreDropdowns(prefix);
          applyCoreMaterialSelection(prefix, true);
        });
      }
      if (selGrd) {
        selGrd.addEventListener('change', function () {
          state.params.mag[grdKey] = this.value;
          syncCoreDropdowns(prefix);
          applyCoreMaterialSelection(prefix, true);
        });
      }
      var addBtn = $('btn-add-' + prefix + '-core');
      if (addBtn) {
        addBtn.addEventListener('click', function () {
          coreModalTarget = prefix;
          DABCyclo.AppModalHooks.onCoreMaterial = null;
          var m = state.params.mag;
          var catVal = m[catKey] || 'ferrite';
          if ($('cm-cat')) $('cm-cat').value = catVal;
          if ($('cm-vendor-list')) {
            var vList = Presets.getCoreVendors(catVal);
            $('cm-vendor-list').innerHTML = vList.map(function (v) { return '<option value="' + v + '">'; }).join('');
          }
          if ($('cm-vendor')) $('cm-vendor').value = m[venKey] || '';
          if ($('cm-grade')) $('cm-grade').value = '';
          if ($('cm-k')) $('cm-k').value = prefix === 'tr' ? m.steinK : (prefix === 'tr2' ? m.steinK2 : m.lrSteinK);
          if ($('cm-alpha')) $('cm-alpha').value = prefix === 'tr' ? m.steinAlpha : (prefix === 'tr2' ? m.steinAlpha2 : m.lrSteinAlpha);
          if ($('cm-beta')) $('cm-beta').value = prefix === 'tr' ? m.steinBeta : (prefix === 'tr2' ? m.steinBeta2 : m.lrSteinBeta);
          if ($('cm-bsat')) $('cm-bsat').value = prefix === 'tr' ? (m.trBsat || 0.41) : (prefix === 'tr2' ? (m.tr2Bsat || 0.41) : (m.lrBsat || 1.25));
          if ($('core-material-modal')) $('core-material-modal').classList.remove('hidden');
        });
      }
      var delBtn = $('btn-del-' + prefix + '-core');
      if (delBtn) {
        delBtn.addEventListener('click', function () {
          var m = state.params.mag;
          if (Presets.deleteCustomCoreMaterial(m[catKey], m[venKey], m[grdKey])) {
            syncCoreDropdowns(prefix);
            applyCoreMaterialSelection(prefix, true);
          }
        });
      }
    }
    setupCoreCascade('tr');
    setupCoreCascade('tr2');
    setupCoreCascade('lr');

    if ($('cm-cat')) {
      $('cm-cat').addEventListener('change', function () {
        if ($('cm-vendor-list')) {
          var vList = Presets.getCoreVendors(this.value);
          $('cm-vendor-list').innerHTML = vList.map(function (v) { return '<option value="' + v + '">'; }).join('');
        }
      });
    }
    if ($('btn-cm-close')) {
      $('btn-cm-close').addEventListener('click', function () {
        if ($('core-material-modal')) $('core-material-modal').classList.add('hidden');
      });
    }
    if ($('core-material-modal')) {
      $('core-material-modal').addEventListener('click', function (e) {
        if (e.target === $('core-material-modal')) $('core-material-modal').classList.add('hidden');
      });
    }
    if ($('btn-cm-save')) {
      $('btn-cm-save').addEventListener('click', function () {
        var cat = $('cm-cat').value || 'ferrite';
        var vendor = ($('cm-vendor').value || '').trim();
        var grade = ($('cm-grade').value || '').trim();
        if (!vendor || !grade) {
          global.alert('请填写生产厂家与材料牌号名称');
          return;
        }
        var saved = Presets.saveCustomCoreMaterial({
          cat: cat, vendor: vendor, grade: grade,
          k: parseFloat($('cm-k').value),
          alpha: parseFloat($('cm-alpha').value),
          beta: parseFloat($('cm-beta').value),
          bsat: parseFloat($('cm-bsat').value)
        });
        if (saved) {
          if (typeof DABCyclo.AppModalHooks.onCoreMaterial === 'function') {
            var cbCore = DABCyclo.AppModalHooks.onCoreMaterial;
            DABCyclo.AppModalHooks.onCoreMaterial = null;
            cbCore(saved);
            if ($('core-material-modal')) $('core-material-modal').classList.add('hidden');
            return;
          }
          var m = state.params.mag;
          m[coreModalTarget + 'CoreCat'] = saved.cat;
          m[coreModalTarget + 'CoreVendor'] = saved.vendor;
          m[coreModalTarget + 'CoreGrade'] = saved.grade;
          syncCoreDropdowns(coreModalTarget);
          applyCoreMaterialSelection(coreModalTarget, true);
          // Refresh all core selectors in case same cat/vendor was open
          ['tr', 'tr2', 'lr'].forEach(function (px) {
            if (px !== coreModalTarget) syncCoreDropdowns(px);
          });
        }
        if ($('core-material-modal')) $('core-material-modal').classList.add('hidden');
      });
    }

    // Core Model Catalog Selectors & Custom Core Save/Delete (Tr/T1, T2, Lr)
    function setupCoreModelSelector(prefix) {
      var sel = $('sel-' + prefix + '-core-model');
      if (sel) {
        sel.addEventListener('change', function () {
          applyCoreModelById(prefix, this.value, true);
        });
      }
      var btnSave = $('btn-save-' + prefix + '-core-model');
      if (btnSave) {
        btnSave.addEventListener('click', function () {
          var m = state.params.mag;
          var defId = prefix === 'lr' ? 'etd49' : 'ee5521';
          var cid = m[prefix + 'CoreId'] || defId;
          var baseCore = DABCyclo.MagCatalog ? DABCyclo.MagCatalog.getCoreById(cid) : {};
          var aeMm2 = prefix === 'tr' ? m.aeTr * 1e6 : (prefix === 'tr2' ? m.aeTr2 * 1e6 : m.aeLr * 1e6);
          var leMm = prefix === 'tr' ? m.leTr * 1e3 : (prefix === 'tr2' ? m.leTr2 * 1e3 : m.leLr * 1e3);
          var veMm3 = prefix === 'tr' ? m.veTr * 1e9 : (prefix === 'tr2' ? m.veTr2 * 1e9 : m.veLr * 1e9);
          var defName = prefix === 'tr' ? '变压器 T1' : (prefix === 'tr2' ? '变压器 T2' : '谐振电感 Lr');
          var prefill = {
            _minimal: true,
            name: (m[prefix + 'CoreModelName'] || baseCore.name || defName) + ' 自建',
            shape: (baseCore.shape && baseCore.shape !== 'CUSTOM3D') ? baseCore.shape : 'OTHER',
            ae: Math.round(aeMm2),
            le: Number(leMm.toFixed(1)),
            ve: Math.round(veMm3),
            mlt: Math.round(m[prefix + 'MltMm'] || baseCore.mlt || (prefix === 'lr' ? 94 : 116))
          };
          if (DABCyclo.MagApp && DABCyclo.MagApp.openCustomCoreModal) {
            DABCyclo.MagApp.openCustomCoreModal(prefill, function (saved) {
              populateAllCoreModelSelects();
              applyCoreModelById(prefix, saved.id, true);
              if (DABCyclo.showToast) DABCyclo.showToast('已保存自建磁芯型号：' + saved.name);
            });
          }
        });
      }
      var btnDel = $('btn-del-' + prefix + '-core-model');
      if (btnDel) {
        btnDel.addEventListener('click', function () {
          var cid = state.params.mag[prefix + 'CoreId'];
          if (DABCyclo.MagCatalog && DABCyclo.MagCatalog.deleteCustomCore(cid)) {
            var defId = prefix === 'lr' ? 'etd49' : 'ee5521';
            populateAllCoreModelSelects();
            applyCoreModelById(prefix, defId, true);
            if (DABCyclo.MagApp && DABCyclo.MagApp.refreshCoreCatalog) DABCyclo.MagApp.refreshCoreCatalog();
            if (DABCyclo.BBApp && DABCyclo.BBApp.refreshCoreCatalog) DABCyclo.BBApp.refreshCoreCatalog();
            if (DABCyclo.showToast) DABCyclo.showToast('已删除自建磁芯型号');
          }
        });
      }
    }
    DAB_CORE_PREFIXES.forEach(setupCoreModelSelector);

    // Dynamic Copper Wire Inputs (4 types x 5 windings)
    function setupWindingWireInputs(w) {
      var sel = $('sel-' + w + '-wire');
      if (sel) {
        sel.addEventListener('change', function () {
          state.params.mag[w + 'WireType'] = this.value;
          syncWindingWireUI(w);
          recomputeAll();
        });
      }
      function bindWf(id, key, isInt, allowZero) {
        var el = $(id);
        if (!el) return;
        var onUpd = function () {
          var v = isInt ? parseInt(el.value, 10) : parseFloat(el.value);
          if (!isFinite(v) || (allowZero ? v < 0 : v <= 0)) return;
          state.params.mag[key] = v;
          applyWindingWireFromType(state.params.mag, w, true);
        };
        el.addEventListener('input', onUpd);
        el.addEventListener('change', onUpd);
      }
      bindWf('num-' + w + '-flat-h', w + 'FlatThick', false);
      bindWf('num-' + w + '-flat-w', w + 'FlatWidth', false);
      bindWf('num-' + w + '-flat-np', w + 'FlatNpar', true);
      bindWf('num-' + w + '-flat-layers', w + 'FlatLayers', false);
      bindWf('num-' + w + '-edge-t', w + 'EdgeThick', false);
      bindWf('num-' + w + '-edge-w', w + 'EdgeWidth', false);
      bindWf('num-' + w + '-edge-np', w + 'EdgeNpar', true);
      bindWf('num-' + w + '-edge-layers', w + 'EdgeLayers', false);
      bindWf('num-' + w + '-edge-groups', w + 'EdgeGroups', true);
      bindWf('num-' + w + '-edge-turns', w + 'EdgeGroupTurns', true);
      var selEdgeMode = $('sel-' + w + '-edge-mode');
      if (selEdgeMode) {
        selEdgeMode.addEventListener('change', function () {
          state.params.mag[w + 'EdgeMode'] = this.value;
          syncWindingWireUI(w);
          recomputeAll();
        });
      }
      var selEdgeSym = $('sel-' + w + '-edge-sym');
      if (selEdgeSym) {
        selEdgeSym.addEventListener('change', function () {
          state.params.mag[w + 'EdgeSym'] = this.value;
          applyWindingWireFromType(state.params.mag, w, true);
        });
      }
      bindWf('num-' + w + '-edge-eta', w + 'EdgeEta', false);
      bindWf('num-' + w + '-edge-k2d', w + 'EdgeFringe', false);
      bindWf('num-' + w + '-edge-lg', w + 'EdgeLg', false, true);
      bindWf('num-' + w + '-edge-ng', w + 'EdgeNg', true);
      bindWf('num-' + w + '-edge-dgap', w + 'EdgeDgap', false);
      var chkAutoEl = $('chk-' + w + '-edge-auto-k2d');
      if (chkAutoEl) {
        chkAutoEl.addEventListener('change', function () {
          state.params.mag[w + 'EdgeAutoK2d'] = !!this.checked;
          syncWindingWireUI(w);
          recomputeAll();
        });
      }
      bindWf('num-' + w + '-litz-d', w + 'LitzD', false);
      bindWf('num-' + w + '-litz-n', w + 'LitzStrands', true);
      bindWf('num-' + w + '-litz-layers', w + 'LitzLayers', false);
      bindWf('num-' + w + '-round-d', w + 'RoundD', false);
      bindWf('num-' + w + '-round-np', w + 'RoundNpar', true);
      bindWf('num-' + w + '-round-layers', w + 'RoundLayers', false);
      bindWf('num-' + w + '-pcb-oz', w + 'PcbOz', false);
      bindWf('num-' + w + '-pcb-w', w + 'PcbWidth', false);
      bindWf('num-' + w + '-pcb-layers', w + 'PcbLayers', true);
    }
    DAB_WINDING_PREFIXES.forEach(setupWindingWireInputs);

    function bindCoreTemp(id, key) {
      var el = $(id);
      if (!el) return;
      var onUpd = function () {
        var v = parseFloat(el.value);
        if (!isFinite(v)) return;
        state.params.mag[key] = Math.min(Math.max(v, -20), 200);
        recomputeAll();
      };
      el.addEventListener('input', onUpd);
      el.addEventListener('change', onUpd);
    }
    bindCoreTemp('num-tr-tcore', 'trTcore');
    bindCoreTemp('num-tr2-tcore', 'tr2Tcore');
    bindCoreTemp('num-lr-tcore', 'lrTcore');

    // Magnetics Core & Winding Geometry Inputs
    bindDevInput('num-ae-tr', 'mag', 'aeTr', 1e-6);
    bindDevInput('num-ve-tr', 'mag', 'veTr', 1e-9);
    bindDevInput('num-le-tr', 'mag', 'leTr', 1e-3);
    bindDevInput('num-np-tr', 'mag', 'np', 1);
    bindDevInput('num-stein-k', 'mag', 'steinK', 1);
    bindDevInput('num-stein-a', 'mag', 'steinAlpha', 1);
    bindDevInput('num-stein-b', 'mag', 'steinBeta', 1);
    bindDevInput('num-tr-bsat', 'mag', 'trBsat', 1);

    bindDevInput('num-trp-lcu', 'mag', 'trpLcu', 1);
    bindDevInput('num-trp-tcu', 'mag', 'trpTcu', 1);

    bindDevInput('num-trs-lcu', 'mag', 'trsLcu', 1);
    bindDevInput('num-trs-tcu', 'mag', 'trsTcu', 1);

    bindDevInput('num-ae-lr', 'mag', 'aeLr', 1e-6);
    bindDevInput('num-ve-lr', 'mag', 'veLr', 1e-9);
    bindDevInput('num-le-lr', 'mag', 'leLr', 1e-3);
    bindDevInput('num-n-lr', 'mag', 'nLr', 1);
    bindDevInput('num-lr-k', 'mag', 'lrSteinK', 1);
    bindDevInput('num-lr-a', 'mag', 'lrSteinAlpha', 1);
    bindDevInput('num-lr-b', 'mag', 'lrSteinBeta', 1);
    bindDevInput('num-lr-bsat', 'mag', 'lrBsat', 1);

    bindDevInput('num-lr-lcu', 'mag', 'lrLcu', 1);
    bindDevInput('num-lr-tcu', 'mag', 'lrTcu', 1);

    // IPOS Dual-Transformer Slider Toggle (synchronized between Port & Magnetics tabs)
    function setTrConfig(isIpos) {
      state.params.trConfig = isIpos ? 'ipos' : 'single';
      syncTrConfigUI();
      recomputeAll();
    }
    ['rng-tr-config', 'rng-tr-config-mag'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('input', function () { setTrConfig(this.value === '1'); });
    });
    ['lbl-tr-cfg-single', 'lbl-tr-cfg-single-mag'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('click', function () { setTrConfig(false); });
    });
    ['lbl-tr-cfg-ipos', 'lbl-tr-cfg-ipos-mag'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('click', function () { setTrConfig(true); });
    });

    // IPOS T2 Core & Winding Inputs
    bindDevInput('num-tr1-share', 'mag', 'tr1RatioShare', 1);
    bindDevInput('num-ae-tr2', 'mag', 'aeTr2', 1e-6);
    bindDevInput('num-ve-tr2', 'mag', 'veTr2', 1e-9);
    bindDevInput('num-le-tr2', 'mag', 'leTr2', 1e-3);
    bindDevInput('num-np-tr2', 'mag', 'np2', 1);
    bindDevInput('num-stein2-k', 'mag', 'steinK2', 1);
    bindDevInput('num-stein2-a', 'mag', 'steinAlpha2', 1);
    bindDevInput('num-stein2-b', 'mag', 'steinBeta2', 1);
    bindDevInput('num-tr2-bsat', 'mag', 'tr2Bsat', 1);

    bindDevInput('num-tr2p-lcu', 'mag', 'tr2pLcu', 1);
    bindDevInput('num-tr2p-tcu', 'mag', 'tr2pTcu', 1);

    bindDevInput('num-tr2s-lcu', 'mag', 'tr2sLcu', 1);
    bindDevInput('num-tr2s-tcu', 'mag', 'tr2sTcu', 1);

    if ($('btn-sync-t1-t2')) {
      $('btn-sync-t1-t2').addEventListener('click', function () {
        var m = state.params.mag;
        m.tr2CoreId = m.trCoreId; m.tr2CoreModelName = m.trCoreModelName; m.tr2MltMm = m.trMltMm;
        m.tr2CoreCat = m.trCoreCat; m.tr2CoreVendor = m.trCoreVendor; m.tr2CoreGrade = m.trCoreGrade;
        m.tr2Bsat = m.trBsat; m.tr2Tcore = m.trTcore; m.np2 = m.np; m.aeTr2 = m.aeTr; m.veTr2 = m.veTr; m.leTr2 = m.leTr;
        m.steinK2 = m.steinK; m.steinAlpha2 = m.steinAlpha; m.steinBeta2 = m.steinBeta;
        var wireKeys = ['WireType', 'Scu', 'Tcu', 'Dim', 'Layers',
          'FlatThick', 'FlatWidth', 'FlatNpar', 'FlatLayers',
          'EdgeThick', 'EdgeWidth', 'EdgeNpar', 'EdgeLayers', 'EdgeEta', 'EdgeFringe',
          'EdgeAutoK2d', 'EdgeLg', 'EdgeNg', 'EdgeDgap',
          'EdgeMode', 'EdgeGroups', 'EdgeGroupTurns', 'EdgeSym',
          'LitzD', 'LitzStrands', 'LitzLayers',
          'RoundD', 'RoundNpar', 'RoundLayers',
          'PcbOz', 'PcbWidth', 'PcbLayers'];
        wireKeys.forEach(function (k) {
          m['tr2p' + k] = m['trp' + k];
          m['tr2s' + k] = m['trs' + k];
        });
        m.tr2pLcu = m.trpLcu;
        m.tr2sLcu = +(m.trsLcu * 0.5).toFixed(2);
        syncInputsFromParams();
        recomputeAll();
      });
    }

    // Shared Core ① (T1/T2) & Shared Core ② (Lr/Tr)
    function bindRatioInput(id, field) {
      var el = $(id);
      if (!el) return;
      var handler = function () {
        var v = parseFloat(el.value);
        if (!isFinite(v)) return;
        v = Math.max(0, Math.min(1, v));
        state.params.mag[field] = v;
        scheduleRecompute();
      };
      el.addEventListener('input', handler);
      el.addEventListener('change', handler);
    }
    if ($('chk-tr-shared-core')) {
      $('chk-tr-shared-core').addEventListener('change', function () {
        state.params.mag.trSharedCore = !!this.checked;
        syncTrConfigUI();
        recomputeAll();
      });
    }
    bindSelectInput('sel-tr-share-pol', 'mag', 'trSharePol');
    bindDevInput('num-tr-share-ae', 'mag', 'trShareAe', 1e-6);
    bindDevInput('num-tr-share-ve', 'mag', 'trShareVe', 1e-9);
    bindRatioInput('num-tr-share-k1', 'trShareK1');
    bindRatioInput('num-tr-share-k2', 'trShareK2');
    bindRatioInput('num-tr-share-klr', 'trShareKLr');

    if ($('chk-lr-tr-shared')) {
      $('chk-lr-tr-shared').addEventListener('change', function () {
        state.params.mag.lrTrSharedCore = !!this.checked;
        syncTrConfigUI();
        recomputeAll();
      });
    }
    bindSelectInput('sel-lr-tr-share-pol', 'mag', 'lrTrSharePol');
    bindDevInput('num-lr-tr-share-ae', 'mag', 'lrTrShareAe', 1e-6);
    bindDevInput('num-lr-tr-share-ve', 'mag', 'lrTrShareVe', 1e-9);
    bindRatioInput('num-lr-tr-share-k1', 'lrTrShareK1');
    bindRatioInput('num-lr-tr-share-klr', 'lrTrShareKLr');
    if ($('chk-lr-has-outer-leg')) {
      $('chk-lr-has-outer-leg').addEventListener('change', function () {
        state.params.mag.lrHasOuterLeg = !!this.checked;
        recomputeAll();
      });
    }
    if ($('btn-share-preset-pq')) {
      $('btn-share-preset-pq').addEventListener('click', function () {
        var m = state.params.mag;
        m.trShareK1 = 0.50; m.trShareK2 = 0.50; m.trShareKLr = 0.20;
        m.lrTrShareK1 = 0.50; m.lrTrShareKLr = 0.75; m.lrHasOuterLeg = false;
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('btn-share-preset-ui')) {
      $('btn-share-preset-ui').addEventListener('click', function () {
        var m = state.params.mag;
        m.trShareK1 = 1.00; m.trShareK2 = 1.00; m.trShareKLr = 0.00;
        m.lrTrShareK1 = 1.00; m.lrTrShareKLr = 1.00; m.lrHasOuterLeg = false;
        syncInputsFromParams();
        recomputeAll();
      });
    }

    // Capacitors & 2-Stage Output LC Filter
    bindDevInput('num-cdc-uf', 'mag', 'cdc', 1e-6);
    bindDevInput('num-esr-cdc', 'mag', 'esrCdc', 1e-3);
    bindDevInput('num-esr-cr', 'mag', 'esrCr', 1e-3);
    bindDevInput('num-cac-uf', 'mag', 'cac', 1e-6);
    bindDevInput('num-esr-cac', 'mag', 'esrCac', 1e-3);
    bindDevInput('num-lf1-uh', 'mag', 'lf1', 1e-6);
    bindDevInput('num-esr-lf1', 'mag', 'esrLf1', 1e-3);
    bindDevInput('num-cf1-uf', 'mag', 'cf1', 1e-6);
    bindDevInput('num-esr-cf1', 'mag', 'esrCf1', 1e-3);
    bindDevInput('num-lf2-uh', 'mag', 'lf2', 1e-6);
    bindDevInput('num-esr-lf2', 'mag', 'esrLf2', 1e-3);
    bindDevInput('num-cf2-uf', 'mag', 'cf2', 1e-6);
    bindDevInput('num-esr-cf2', 'mag', 'esrCf2', 1e-3);

    // Scrubber & Play buttons
    $('rng-tau').addEventListener('input', function () {
      state.tauCursor = parseFloat(this.value) || 0;
      renderAll(false);
    });
    $('btn-play-hf').addEventListener('click', togglePlayHf);
    $('btn-play-lf').addEventListener('click', togglePlayLf);
    if ($('btn-hf-prev')) $('btn-hf-prev').addEventListener('click', function () { stepHf(-1); });
    if ($('btn-hf-next')) $('btn-hf-next').addEventListener('click', function () { stepHf(1); });
    if ($('btn-lf-prev')) $('btn-lf-prev').addEventListener('click', function () { stepLf(-1); });
    if ($('btn-lf-next')) $('btn-lf-next').addEventListener('click', function () { stepLf(1); });

    // Canvas Scrubbers (HF oscilloscope & 12-MOS PWM span 0..2Ts)
    Waveforms.attachScrubber($('canvas-hf-scope'), function (frac) {
      state.tauCursor = Math.min(Math.max(frac * 2, 0), 1.998);
      renderAll(false);
    }, Waveforms.HF_PAD);

    // Full Line-Cycle Position Strip directly below HF oscilloscope (scrub & hover)
    if ($('canvas-hf-line-pos')) {
      Waveforms.attachScrubber($('canvas-hf-line-pos'), function (frac) {
        if (state.playingLf) togglePlayLf();
        var nextDeg = Math.min(Math.max(frac * 360, 0), 359.9);
        state.params.useFrozenPoint = false;
        state.params.opPointPreset = 'custom';
        state.params.thetaDeg = nextDeg;
        if ($('num-theta')) $('num-theta').value = nextDeg.toFixed(1);
        if ($('rng-theta')) $('rng-theta').value = nextDeg.toFixed(1);
        recomputeAngleOnly();
      }, Waveforms.HF_PAD);
      (function () {
        var lpCanvas = $('canvas-hf-line-pos');
        var lpPane = $('hf-line-pos-pane');
        var lpTip = $('hf-line-pos-tooltip');
        if (!lpCanvas || !lpPane || !lpTip) return;
        function hideLpHover() {
          lpTip.classList.add('hidden');
          if (state.hfLineHoverDeg !== null) {
            state.hfLineHoverDeg = null;
            if (state.activeWaveTab === 'hf' && state.lineResult) {
              Waveforms.renderLinePositionStrip(lpCanvas, state.lineResult, state.cycle, state.params, null);
            }
          }
        }
        lpCanvas.addEventListener('mousemove', function (e) {
          if (!state.lineResult || state.activeWaveTab !== 'hf') return;
          var rect = lpCanvas.getBoundingClientRect();
          var pad = Waveforms.HF_PAD;
          var plotW = rect.width - pad.left - pad.right;
          var localX = e.clientX - rect.left;
          if (plotW <= 10 || localX < pad.left || localX > rect.width - pad.right) {
            hideLpHover();
            return;
          }
          var hDeg = ((localX - pad.left) / plotW) * 360;
          state.hfLineHoverDeg = hDeg;
          Waveforms.renderLinePositionStrip(lpCanvas, state.lineResult, state.cycle, state.params, hDeg);
          lpTip.innerHTML = Waveforms.formatLineTooltipHtml(state.lineResult, hDeg);
          lpTip.classList.remove('hidden');
          var paneRect = lpPane.getBoundingClientRect();
          var tx = e.clientX - paneRect.left + 14;
          var ty = e.clientY - paneRect.top - 10;
          if (tx + 215 > paneRect.width) tx = tx - 230;
          if (ty + 170 > paneRect.height) ty = paneRect.height - 175;
          lpTip.style.left = Math.max(8, tx) + 'px';
          lpTip.style.top = Math.max(4, ty) + 'px';
        });
        lpCanvas.addEventListener('mouseleave', hideLpHover);
      })();
    }

    // Mouse hover crosshair & floating real-time tooltip on HF oscilloscope
    (function () {
      var hfCanvas = $('canvas-hf-scope');
      var hfPane = $('hf-scope-pane');
      var hfTip = $('hf-scope-tooltip');
      if (!hfCanvas || !hfPane || !hfTip) return;

      function hideHfHover() {
        hfTip.classList.add('hidden');
        if (state.hfHoverTau !== null) {
          state.hfHoverTau = null;
          if (state.activeWaveTab === 'hf' && state.cycle) {
            Waveforms.renderHfOscilloscope(hfCanvas, state.cycle, state.params, state.tauCursor, getHfScopeOptions());
          }
        }
      }

      hfCanvas.addEventListener('mousemove', function (e) {
        if (!state.cycle || state.activeWaveTab !== 'hf') return;
        var rect = hfCanvas.getBoundingClientRect();
        var pad = Waveforms.HF_PAD;
        var plotW = rect.width - pad.left - pad.right;
        var localX = e.clientX - rect.left;
        var localY = e.clientY - rect.top;
        if (plotW <= 10 || localX < pad.left || localX > rect.width - pad.right ||
            localY < pad.top || localY > rect.height - pad.bottom) {
          hideHfHover();
          return;
        }
        var frac = (localX - pad.left) / plotW;
        var hoverTau = Math.min(Math.max(frac * 2, 0), 1.999);
        state.hfHoverTau = hoverTau;
        var opts = getHfScopeOptions();
        Waveforms.renderHfOscilloscope(hfCanvas, state.cycle, state.params, state.tauCursor, opts);

        hfTip.innerHTML = Waveforms.formatHfTooltipHtml(state.cycle, state.params, hoverTau, opts);
        hfTip.classList.remove('hidden');

        var paneRect = hfPane.getBoundingClientRect();
        var tipW = hfTip.offsetWidth || 205;
        var tipH = hfTip.offsetHeight || 165;
        var tx = e.clientX - paneRect.left + 14;
        var ty = e.clientY - paneRect.top + 12;
        if (tx + tipW > paneRect.width - 6) tx = e.clientX - paneRect.left - tipW - 14;
        if (ty + tipH > paneRect.height - 4) ty = e.clientY - paneRect.top - tipH - 12;
        hfTip.style.left = Math.max(6, tx) + 'px';
        hfTip.style.top = Math.max(6, ty) + 'px';
      });

      hfCanvas.addEventListener('mouseleave', hideHfHover);
    })();
    Waveforms.attachScrubber($('canvas-mos-states'), function (frac) {
      state.tauCursor = Math.min(Math.max(frac * 2, 0), 1.998);
      renderAll(false);
    });
    Waveforms.attachScrubber($('canvas-dev-inspector'), function (frac) {
      state.tauCursor = Math.min(Math.max(frac, 0), 0.999);
      renderAll(false);
    });
    Waveforms.attachScrubber($('canvas-line-cycle'), function (frac) {
      var deg = Math.min(Math.max(Math.round(frac * 360), 1), 359);
      state.params.useFrozenPoint = false;
      state.params.opPointPreset = 'custom';
      state.params.thetaDeg = deg;
      if ($('num-theta')) $('num-theta').value = deg;
      if ($('rng-theta')) $('rng-theta').value = deg;
      recomputeAngleOnly();
    });

    // Mouse hover crosshair & floating tooltip on Single-Device Inspector
    (function () {
      var devCanvas = $('canvas-dev-inspector');
      var devPane = $('dev-scope-pane');
      var devTip = $('dev-scope-tooltip');
      if (!devCanvas || !devPane || !devTip) return;

      function hideDevHover() {
        devTip.classList.add('hidden');
        if (state.devHoverTau !== null) {
          state.devHoverTau = null;
          if (state.activeWaveTab === 'device' && state.cycle) {
            Waveforms.renderDeviceInspector(devCanvas, state.cycle, state.params, state.selectedSwitch, state.tauCursor % 1, null);
          }
        }
      }

      devCanvas.addEventListener('mousemove', function (e) {
        if (!state.cycle || state.activeWaveTab !== 'device') return;
        var rect = devCanvas.getBoundingClientRect();
        var pad = Waveforms.PLOT_PAD;
        var plotW = rect.width - pad.left - pad.right;
        var localX = e.clientX - rect.left;
        var localY = e.clientY - rect.top;
        if (plotW <= 10 || localX < pad.left || localX > rect.width - pad.right ||
            localY < pad.top || localY > rect.height - pad.bottom) {
          hideDevHover();
          return;
        }
        var hoverTau = Math.min(Math.max((localX - pad.left) / plotW, 0), 0.999);
        state.devHoverTau = hoverTau;
        Waveforms.renderDeviceInspector(devCanvas, state.cycle, state.params, state.selectedSwitch, state.tauCursor % 1, hoverTau);

        devTip.innerHTML = Waveforms.formatDevTooltipHtml(state.cycle, state.params, state.selectedSwitch, hoverTau);
        devTip.classList.remove('hidden');

        var paneRect = devPane.getBoundingClientRect();
        var tipW = devTip.offsetWidth || 205;
        var tipH = devTip.offsetHeight || 150;
        var tx = e.clientX - paneRect.left + 14;
        var ty = e.clientY - paneRect.top + 12;
        if (tx + tipW > paneRect.width - 6) tx = e.clientX - paneRect.left - tipW - 14;
        if (ty + tipH > paneRect.height - 4) ty = e.clientY - paneRect.top - tipH - 12;
        devTip.style.left = Math.max(6, tx) + 'px';
        devTip.style.top = Math.max(6, ty) + 'px';
      });

      devCanvas.addEventListener('mouseleave', hideDevHover);
    })();

    // Mouse hover crosshair & floating tooltip on Line-Cycle Macro
    (function () {
      var lineCanvas = $('canvas-line-cycle');
      var linePane = $('line-scope-pane');
      var lineTip = $('line-scope-tooltip');
      if (!lineCanvas || !linePane || !lineTip) return;

      function hideLineHover() {
        lineTip.classList.add('hidden');
        if (state.lineHoverDeg !== null) {
          state.lineHoverDeg = null;
          if (state.activeWaveTab === 'line' && state.lineResult) {
            Waveforms.renderLineCycle(lineCanvas, state.lineResult, state.params.thetaDeg, null);
          }
        }
      }

      lineCanvas.addEventListener('mousemove', function (e) {
        if (!state.lineResult || state.activeWaveTab !== 'line') return;
        var rect = lineCanvas.getBoundingClientRect();
        var pad = Waveforms.PLOT_PAD;
        var plotW = rect.width - pad.left - pad.right;
        var localX = e.clientX - rect.left;
        var localY = e.clientY - rect.top;
        if (plotW <= 10 || localX < pad.left || localX > rect.width - pad.right ||
            localY < pad.top || localY > rect.height - pad.bottom) {
          hideLineHover();
          return;
        }
        var frac = Math.min(Math.max((localX - pad.left) / plotW, 0), 1);
        var hoverDeg = frac * 360;
        state.lineHoverDeg = hoverDeg;
        Waveforms.renderLineCycle(lineCanvas, state.lineResult, state.params.thetaDeg, hoverDeg);

        lineTip.innerHTML = Waveforms.formatLineTooltipHtml(state.lineResult, hoverDeg);
        lineTip.classList.remove('hidden');

        var paneRect = linePane.getBoundingClientRect();
        var tipW = lineTip.offsetWidth || 210;
        var tipH = lineTip.offsetHeight || 185;
        var tx = e.clientX - paneRect.left + 14;
        var ty = e.clientY - paneRect.top + 12;
        if (tx + tipW > paneRect.width - 6) tx = e.clientX - paneRect.left - tipW - 14;
        if (ty + tipH > paneRect.height - 4) ty = e.clientY - paneRect.top - tipH - 12;
        lineTip.style.left = Math.max(6, tx) + 'px';
        lineTip.style.top = Math.max(6, ty) + 'px';
      });

      lineCanvas.addEventListener('mouseleave', hideLineHover);
    })();

    // Checkboxes on HF scope
    $('chk-show-vcr').addEventListener('change', function () { renderWaveTab(); });
    $('chk-show-im').addEventListener('change', function () { renderWaveTab(); });
    $('chk-show-idc').addEventListener('change', function () { renderWaveTab(); });

    // Full line-cycle loss mode is always active (0..360 deg integrated average)
    state.lossMode = 'avg';

    // Separated Expandable Loss Tables & Jump Controls
    function bindLossTableExpand(tbodyId) {
      var tbody = $(tbodyId);
      if (!tbody) return;
      tbody.addEventListener('click', function (evt) {
        var inspectBtn = evt.target.closest('button[data-inspect-sw]');
        if (inspectBtn) {
          evt.stopPropagation();
          selectSwitch(inspectBtn.getAttribute('data-inspect-sw'));
          setWaveTab('device');
          return;
        }
        var tr = evt.target.closest('tr[data-exp-key]');
        if (!tr) return;
        Losses.toggleRow(tr.getAttribute('data-exp-key'));
        var activeLossData = state.lossMode === 'avg' ? state.lineResult.avgLoss : state.instLoss;
        Losses.renderTables(activeLossData, state.cycle, state.params);
      });
    }
    bindLossTableExpand('loss-mos-body');
    bindLossTableExpand('loss-mag-body');
    bindLossTableExpand('loss-cap-body');
    bindLossTableExpand('loss-filter-body');

    if ($('btn-toggle-all-exp')) {
      $('btn-toggle-all-exp').addEventListener('click', function () {
        state.allExpOpen = !state.allExpOpen;
        Losses.setAllExpanded(state.allExpOpen);
        this.textContent = state.allExpOpen ? '收起全部计算过程' : '展开全部计算过程';
        var activeLossData = state.lossMode === 'avg' ? state.lineResult.avgLoss : state.instLoss;
        Losses.renderTables(activeLossData, state.cycle, state.params);
      });
    }
    if ($('btn-jump-mag')) {
      $('btn-jump-mag').addEventListener('click', function () {
        switchSidebarTab('magnetics');
        var sb = document.querySelector('.sidebar');
        if (sb) sb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }

    // Header Actions (Eye-Care Light / Dark theme toggle with localStorage persistence)
    function syncThemeButtonLabel() {
      var btn = $('btn-theme');
      if (!btn) return;
      var isLight = document.documentElement.getAttribute('data-theme') === 'light';
      btn.textContent = isLight ? '🌙 深色模式' : '🌿 护眼亮色';
      btn.title = isLight ? '切换为深色暗夜主题' : '切换为暖纸低蓝光护眼亮色主题';
    }
    syncThemeButtonLabel();
    $('btn-theme').addEventListener('click', function () {
      var isLight = document.documentElement.getAttribute('data-theme') === 'light';
      if (isLight) document.documentElement.removeAttribute('data-theme');
      else document.documentElement.setAttribute('data-theme', 'light');
      try { global.localStorage.setItem('dab_ui_theme', isLight ? 'dark' : 'light'); } catch (e) {}
      syncThemeButtonLabel();
      if (DABCyclo.activeBranch === 'buckboost' && DABCyclo.BBApp && DABCyclo.BBApp.redraw) {
        DABCyclo.BBApp.redraw();
      } else if (DABCyclo.activeBranch === 'cascade' && DABCyclo.SysApp && DABCyclo.SysApp.redraw) {
        DABCyclo.SysApp.redraw();
      } else if (DABCyclo.activeBranch === 'magnetics' && DABCyclo.MagApp && DABCyclo.MagApp.redraw) {
        DABCyclo.MagApp.redraw();
      } else {
        renderAll(false);
      }
      if (DABCyclo.CalcSheet && DABCyclo.CalcSheet.notifyUpdate) DABCyclo.CalcSheet.notifyUpdate();
    });
    var _toastTimer = null;
    DABCyclo.showToast = function (msg, isErr) {
      var el = $('app-toast');
      if (!el) return;
      el.textContent = msg;
      el.classList.toggle('error', !!isErr);
      el.classList.remove('hidden');
      if (_toastTimer) clearTimeout(_toastTimer);
      _toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 3200);
    };

    $('btn-export').addEventListener('click', function () {
      if (DABCyclo.activeBranch === 'buckboost' && DABCyclo.BBApp && DABCyclo.BBApp.exportJson) {
        DABCyclo.BBApp.exportJson();
        return;
      }
      if (DABCyclo.activeBranch === 'cascade' && DABCyclo.SysApp && DABCyclo.SysApp.exportJson) {
        DABCyclo.SysApp.exportJson();
        return;
      }
      if (DABCyclo.activeBranch === 'magnetics' && DABCyclo.MagApp && DABCyclo.MagApp.exportJson) {
        DABCyclo.MagApp.exportJson();
        return;
      }
      exportReportJson();
      DABCyclo.showToast('已保存当前 DAB 参数文件');
    });

    if ($('btn-import') && $('file-import-params')) {
      $('btn-import').addEventListener('click', function () {
        $('file-import-params').click();
      });
      $('file-import-params').addEventListener('change', function () {
        var file = this.files && this.files[0];
        if (!file) return;
        var fileInput = this;
        var reader = new FileReader();
        reader.onload = function (evt) {
          try {
            var data = JSON.parse(String(evt.target.result || ''));
            var br = data.branch || '';
            if (br === 'bidirectional_interleaved_buck_boost' || (DABCyclo.activeBranch === 'buckboost' && !br)) {
              if (DABCyclo.BBApp && DABCyclo.BBApp.importJson) DABCyclo.BBApp.importJson(data, file.name);
            } else if (br === 'magnetics_3d_studio' || (DABCyclo.activeBranch === 'magnetics' && !br)) {
              if (DABCyclo.MagApp && DABCyclo.MagApp.importJson) DABCyclo.MagApp.importJson(data, file.name);
            } else if (data.params) {
              var baseP = Presets.createParams(state.activePresetId);
              state.params = Object.assign({}, baseP, data.params);
              state.params.mag = Object.assign({}, baseP.mag, data.params.mag || {});
              populateDeviceSelects();
              syncInputsFromParams();
              recomputeAll();
              DABCyclo.showToast('已导入 DAB 参数：' + file.name);
            } else {
              DABCyclo.showToast('无法识别的参数文件格式', true);
            }
          } catch (err) {
            DABCyclo.showToast('JSON 解析失败：' + err.message, true);
          } finally {
            fileInput.value = '';
          }
        };
        reader.readAsText(file, 'utf-8');
      });
    }
    $('btn-formulas').addEventListener('click', function () {
      if (DABCyclo.activeBranch === 'buckboost' && $('bb-formula-modal')) {
        $('bb-formula-modal').classList.remove('hidden');
        return;
      }
      if (DABCyclo.activeBranch === 'cascade' && $('sys-formula-modal')) {
        $('sys-formula-modal').classList.remove('hidden');
        return;
      }
      if (DABCyclo.activeBranch === 'magnetics' && $('mag-formula-modal')) {
        $('mag-formula-modal').classList.remove('hidden');
        return;
      }
      $('formula-modal').classList.remove('hidden');
    });
    $('btn-close-modal').addEventListener('click', function () {
      $('formula-modal').classList.add('hidden');
    });
    $('formula-modal').addEventListener('click', function (e) {
      if (e.target === $('formula-modal')) $('formula-modal').classList.add('hidden');
    });

    // Spacebar toggles HF playback when not typing in an input
    window.addEventListener('keydown', function (e) {
      if (e.code === 'Space' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
        e.preventDefault();
        if (DABCyclo.activeBranch === 'buckboost' && DABCyclo.BBApp && DABCyclo.BBApp.togglePlayHf) {
          DABCyclo.BBApp.togglePlayHf();
        } else if (DABCyclo.activeBranch === 'dab') {
          togglePlayHf();
        }
      }
    });

    // Topology viewport resize slider, reset button & drag handle
    if ($('rng-topo-height')) {
      $('rng-topo-height').addEventListener('input', function () {
        applyTopoHeight(parseFloat(this.value), true);
      });
    }
    if ($('btn-topo-reset')) {
      $('btn-topo-reset').addEventListener('click', function () {
        applyTopoHeight(380, true);
      });
    }
    if ($('topo-resize-handle')) {
      var dragHandle = $('topo-resize-handle');
      var draggingTopo = false;
      var dragStartY = 0;
      var dragStartH = 380;

      dragHandle.addEventListener('pointerdown', function (e) {
        draggingTopo = true;
        dragStartY = e.clientY;
        dragStartH = state.topoHeight;
        dragHandle.classList.add('dragging');
        if (dragHandle.setPointerCapture) dragHandle.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      dragHandle.addEventListener('pointermove', function (e) {
        if (!draggingTopo) return;
        applyTopoHeight(dragStartH + (e.clientY - dragStartY), false);
      });
      var endTopoDrag = function (e) {
        if (!draggingTopo) return;
        draggingTopo = false;
        dragHandle.classList.remove('dragging');
        if (dragHandle.releasePointerCapture && e && e.pointerId !== undefined) {
          try { dragHandle.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        }
        applyTopoHeight(state.topoHeight, true);
      };
      dragHandle.addEventListener('pointerup', endTopoDrag);
      dragHandle.addEventListener('pointercancel', endTopoDrag);
      dragHandle.addEventListener('dblclick', function () {
        applyTopoHeight(380, true);
      });
    }

    // Responsive redraw on resize
    window.addEventListener('resize', function () {
      if (DABCyclo.activeBranch === 'buckboost' && DABCyclo.BBApp && DABCyclo.BBApp.redraw) {
        DABCyclo.BBApp.redraw();
      } else if (DABCyclo.activeBranch === 'cascade' && DABCyclo.SysApp && DABCyclo.SysApp.redraw) {
        DABCyclo.SysApp.redraw();
      } else if (DABCyclo.activeBranch === 'magnetics' && DABCyclo.MagApp && DABCyclo.MagApp.redraw) {
        DABCyclo.MagApp.redraw();
      } else {
        applyTopoHeight(state.topoHeight, false);
        renderAll(false);
      }
    });
  }

  function bootstrap() {
    try {
      var savedTheme = global.localStorage.getItem('dab_ui_theme');
      if (savedTheme === 'light') document.documentElement.setAttribute('data-theme', 'light');
      var savedH = parseFloat(global.localStorage.getItem('dab_topo_height'));
      if (isFinite(savedH) && savedH >= 240 && savedH <= 700) {
        state.topoHeight = Math.round(savedH);
      }
    } catch (e) { /* ignore */ }
    state.params = Presets.createParams(state.activePresetId);
    populatePresets();
    populateDeviceSelects();
    populateSwitchPills();
    Topology.init('topology-container', function (sw) {
      state.selectedSwitch = sw;
      setWaveTab('device');
      selectSwitch(sw);
    });
    applyTopoHeight(state.topoHeight, false);
    syncInputsFromParams();
    wireEvents();
    if (DABCyclo.CalcSheet && DABCyclo.CalcSheet.init) {
      DABCyclo.CalcSheet.init(function () {
        return {
          params: state.params,
          cycle: state.cycle,
          instLoss: state.instLoss,
          lineResult: state.lineResult,
          setTheta: function (deg) {
            state.params.useFrozenPoint = false;
            var d = ((deg % 360) + 360) % 360;
            state.params.thetaDeg = d;
            if ($('num-theta')) $('num-theta').value = d.toFixed(1);
            if ($('rng-theta')) $('rng-theta').value = d.toFixed(1);
            recomputeAngleOnly();
          },
          stepTheta: function (deltaDeg) {
            state.params.useFrozenPoint = false;
            var cur = typeof state.params.thetaDeg === 'number' ? state.params.thetaDeg : 90;
            var next = (((cur + deltaDeg) % 360) + 360) % 360;
            state.params.thetaDeg = next;
            if ($('num-theta')) $('num-theta').value = next.toFixed(1);
            if ($('rng-theta')) $('rng-theta').value = next.toFixed(1);
            recomputeAngleOnly();
          }
        };
      });
    }
    recomputeAll();
    renderAnaTab();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
