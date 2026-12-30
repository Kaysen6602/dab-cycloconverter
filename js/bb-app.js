(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var DABPresets = DABCyclo.Presets;
  var BBPresets = DABCyclo.BBPresets;
  var BBPhysics = DABCyclo.BBPhysics;
  var BBTopology = DABCyclo.BBTopology;
  var BBWaveforms = DABCyclo.BBWaveforms;
  var BBLosses = DABCyclo.BBLosses;
  var BBAnalysis = DABCyclo.BBAnalysis;
  var Datasheets = DABCyclo.DatasheetParser;

  var DAB_BRAND = {
    badge: 'DAB',
    title: '副边谐振型全桥 DAB 周波变换器交互式研究平台',
    sub: 'Secondary-Series-Resonant DAB Cycloconverter · 双向励磁切换、12管状态与实时电流路径'
  };

  var BB_BRAND = {
    badge: 'B/B',
    title: '双向多相交错并联 Buck / Boost 波形与损耗分析平台',
    sub: '2~4路交错 · 19.2V↔50V 4kW · 多耐压/多封装 MOS 选型 · 线路阻抗 · 电感磁芯库 · CCM / TCM / 最优效率'
  };

  var SYS_BRAND = {
    badge: 'SYS',
    title: 'Buck/Boost + DAB 周波两级级联系统寻优工作台',
    sub: '双向级联能量流 · 中间母线 Vbus*、两级频率、内外移相角、磁件协同设计与全景损耗优化'
  };

  var MAG_BRAND = {
    badge: 'MAG',
    title: '高频磁件设计与 3D 场热仿真平台',
    sub: 'PQ/EE/ETD/RM/扁平/环形磁芯 · 3D 磁场/电流/温升热点 · 分段气隙边缘涡流 · 拓扑波形导入与效率/成本双寻优'
  };

  var state = {
    activePresetId: 'bb_4kw_boost_4ph_tolt',
    params: null,
    sol: null,
    loadData: null,
    sweepData: null,
    matrixData: null,
    tauCursor: 0.18,
    selectedSwitch: 'QH1',
    activeWaveTab: 'hf', // hf | device | ripple
    activeAnaTab: 'load', // load | sweep | matrix
    playingHf: false,
    lastFrameTs: 0,
    topoHeight: 440,
    hfHoverTau: null,
    devHoverTau: null,
    rippleHoverD: null,
    loadHoverIdx: null,
    allExpOpen: true
  };

  function $(id) {
    return document.getElementById(id);
  }

  function updateHeaderStatusPill() {
    var pill = $('op-status-pill');
    if (!pill || DABCyclo.activeBranch !== 'buckboost' || !state.sol) return;
    var cyc = state.sol.cycle;
    var los = state.sol.losses;
    var vdsMin = Math.min(cyc.effH.vdsMax, cyc.effL.vdsMax);
    var vdsOver = vdsMin <= cyc.vH;
    var vdsTight = vdsMin < cyc.vH * 1.20;
    var warn = cyc.voltageWarn || vdsOver || vdsTight || los.corePh.satWarn || (los.thermal && los.thermal.overTemp);
    pill.classList.toggle('warn', !!warn);
    if (cyc.voltageWarn) {
      pill.textContent = '压差过小 · VH 须 > VL';
    } else if (vdsOver) {
      pill.textContent = '⚠ 器件过压! Vds=' + vdsMin + 'V ≤ VH=' + cyc.vH.toFixed(1) + 'V';
    } else if (vdsTight) {
      pill.textContent = '⚠ 耐压裕量偏紧 (' + vdsMin + 'V / ' + cyc.vH.toFixed(1) + 'V)';
    } else if (los.corePh.satWarn) {
      pill.textContent = '⚠ 电感磁密接近饱和 (' + (cyc.bPkTot * 1e3).toFixed(0) + 'mT)';
    } else if (los.thermal && los.thermal.overTemp) {
      pill.textContent = '⚠ 结温偏高 (' + Math.max(los.thermal.tjH, los.thermal.tjL).toFixed(0) + '°C)';
    } else {
      var zvsTxt = (cyc.zvs.qh.zvs && cyc.zvs.ql.zvs) ? '全ZVS' : (cyc.zvs.qh.zvs ? 'QH ZVS' : (cyc.zvs.ql.zvs ? 'QL ZVS' : '硬开关'));
      pill.textContent = (cyc.isBoost ? 'Boost ' : 'Buck ') + cyc.nActive + '相 · ' + state.sol.subMode + ' · ' + zvsTxt + ' · ' + los.efficiency.toFixed(2) + '%';
    }
  }

  function switchBranch(branch) {
    var mode = (branch === 'buckboost' || branch === 'cascade' || branch === 'magnetics') ? branch : 'dab';
    var isDab = mode === 'dab';
    var isBB = mode === 'buckboost';
    var isSys = mode === 'cascade';
    var isMag = mode === 'magnetics';
    if (DABCyclo.CalcSheet && DABCyclo.CalcSheet.syncBranchFollow) {
      DABCyclo.CalcSheet.syncBranchFollow(mode);
    }
    DABCyclo.activeBranch = mode;

    if ($('branch-btn-dab')) $('branch-btn-dab').classList.toggle('active', isDab);
    if ($('branch-btn-bb')) $('branch-btn-bb').classList.toggle('active', isBB);
    if ($('branch-btn-sys')) $('branch-btn-sys').classList.toggle('active', isSys);
    if ($('branch-btn-mag')) $('branch-btn-mag').classList.toggle('active', isMag);

    if ($('workspace-dab')) $('workspace-dab').classList.toggle('hidden', !isDab);
    if ($('workspace-bb')) $('workspace-bb').classList.toggle('hidden', !isBB);
    if ($('workspace-sys')) $('workspace-sys').classList.toggle('hidden', !isSys);
    if ($('workspace-mag')) $('workspace-mag').classList.toggle('hidden', !isMag);

    if ($('preset-strip')) $('preset-strip').classList.toggle('hidden', !isDab);
    if ($('bb-preset-strip')) $('bb-preset-strip').classList.toggle('hidden', !isBB);
    if ($('sys-preset-strip')) $('sys-preset-strip').classList.toggle('hidden', !isSys);
    if ($('mag-preset-strip')) $('mag-preset-strip').classList.toggle('hidden', !isMag);

    var b = isMag ? MAG_BRAND : (isSys ? SYS_BRAND : (isBB ? BB_BRAND : DAB_BRAND));
    if ($('main-brand-badge')) {
      $('main-brand-badge').textContent = b.badge;
      $('main-brand-badge').classList.toggle('bb-badge', isBB);
      $('main-brand-badge').classList.toggle('sys-badge', isSys);
      $('main-brand-badge').classList.toggle('mag-badge', isMag);
    }
    if ($('main-brand-title')) $('main-brand-title').textContent = b.title;
    if ($('main-brand-sub')) $('main-brand-sub').textContent = b.sub;

    try {
      if (global.history && global.history.replaceState) {
        global.history.replaceState(null, '', isMag ? '#magnetics' : (isSys ? '#cascade' : (isBB ? '#buckboost' : '#dab')));
      }
    } catch (e) { /* ignore */ }

    if (!isBB) {
      state.playingHf = false;
      if ($('bb-btn-play-hf')) $('bb-btn-play-hf').textContent = '▶ 高频慢放 (2Ts)';
    }

    if (isBB) {
      applyTopoHeight(state.topoHeight, false);
      renderAll();
      updateHeaderStatusPill();
    } else if (isSys) {
      if (DABCyclo.SysApp && DABCyclo.SysApp.onActivate) DABCyclo.SysApp.onActivate();
    } else if (isMag) {
      if (DABCyclo.MagApp && DABCyclo.MagApp.onActivate) DABCyclo.MagApp.onActivate();
    } else {
      if (DABCyclo.DABApp && DABCyclo.DABApp.redraw) DABCyclo.DABApp.redraw();
    }
  }

  function applyTopoHeight(h, persist) {
    var clamped = Math.round(Math.max(250, Math.min(650, h || 440)));
    state.topoHeight = clamped;
    var vp = $('bb-topo-viewport');
    if (vp) vp.style.height = clamped + 'px';
    if ($('bb-rng-topo-height')) $('bb-rng-topo-height').value = clamped;
    if ($('bb-lbl-topo-height')) $('bb-lbl-topo-height').textContent = clamped + 'px';
    if (persist) {
      try { global.localStorage.setItem('bb_topo_height_v2', String(clamped)); } catch (e) { /* ignore */ }
    }
  }

  function populatePresets() {
    var strip = $('bb-preset-strip');
    if (!strip) return;
    strip.innerHTML = BBPresets.BB_OPERATING_PRESETS.map(function (p) {
      return '<button type="button" class="preset-btn' + (p.id === state.activePresetId ? ' active' : '') +
        '" data-bb-preset="' + p.id + '" title="' + p.desc + '">' + p.label + '</button>';
    }).join('');
  }

  function populateDeviceSelects() {
    var devs = BBPresets.getDevices();
    var keys = Object.keys(devs);
    var groups = [
      { label: '40V / 60V 低压 MOSFET', items: [] },
      { label: '80V MOSFET', items: [] },
      { label: '100V MOSFET', items: [] },
      { label: '150V+ MOSFET', items: [] },
      { label: '自定义 / 已导入 MOSFET', items: [] }
    ];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var d = devs[k];
      if (BBPresets.isCustomDevice(k)) groups[4].items.push(k);
      else if (d.vdsMax <= 65) groups[0].items.push(k);
      else if (d.vdsMax <= 85) groups[1].items.push(k);
      else if (d.vdsMax <= 120) groups[2].items.push(k);
      else groups[3].items.push(k);
    }
    var optHtml = groups.filter(function (g) { return g.items.length > 0; }).map(function (g) {
      return '<optgroup label="' + g.label + '">' + g.items.map(function (k) {
        return '<option value="' + k + '">' + devs[k].name + '</option>';
      }).join('') + '</optgroup>';
    }).join('');

    ['bb-sel-qh', 'bb-sel-ql', 'bb-op-dev'].forEach(function (selId) {
      var sel = $(selId);
      if (sel) sel.innerHTML = optHtml;
    });
    if ($('bb-sel-qh')) $('bb-sel-qh').value = state.params.qhDevId;
    if ($('bb-sel-ql')) $('bb-sel-ql').value = state.params.qlDevId;
    if ($('bb-op-dev')) $('bb-op-dev').value = state.params.qhDevId;
    if ($('bb-btn-del-qh')) {
      $('bb-btn-del-qh').classList.toggle('hidden', !BBPresets.isCustomDevice(state.params.qhDevId));
    }
    if ($('bb-btn-del-ql')) {
      $('bb-btn-del-ql').classList.toggle('hidden', !BBPresets.isCustomDevice(state.params.qlDevId));
    }
  }

  function sync2in1UI() {
    var p = state.params;
    var m = p && p.mag;
    if (!m) return;
    if (!m.indStruct) m.indStruct = 'discrete';
    if (!m.coupledType) m.coupledType = 'inverse_ee';
    if (typeof m.couplingK !== 'number') m.couplingK = 0.45;
    if (!m.pairMode) m.pairMode = p.nPhases === 3 ? 'tri_120' : 'anti_180';
    if (typeof m.pairPhaseDeg !== 'number') m.pairPhaseDeg = p.nPhases === 3 ? 120 : 180;
    if (typeof m.sharedAeRatio !== 'number') m.sharedAeRatio = 1.60;
    if (typeof m.sharedVeRatio !== 'number') m.sharedVeRatio = 0.35;

    var is2 = m.indStruct === 'dual_2in1';
    if ($('bb-ind-struct-disc')) $('bb-ind-struct-disc').classList.toggle('active', !is2);
    if ($('bb-ind-struct-2in1')) $('bb-ind-struct-2in1').classList.toggle('active', is2);
    if ($('bb-ind-struct-disc-p1')) $('bb-ind-struct-disc-p1').classList.toggle('active', !is2);
    if ($('bb-ind-struct-2in1-p1')) $('bb-ind-struct-2in1-p1').classList.toggle('active', is2);
    if ($('bb-pane-2in1')) $('bb-pane-2in1').classList.toggle('hidden', !is2);
    if ($('bb-2in1-quick-note')) $('bb-2in1-quick-note').classList.toggle('hidden', !is2);

    var selMode = $('bb-sel-pair-mode');
    if (selMode) {
      var opts = [];
      if (p.nPhases === 2) {
        opts = [
          { v: 'anti_180', t: 'Ph1+Ph2 反相 180° (推荐)' },
          { v: 'custom', t: '自定义两路相位差 Δφ' }
        ];
      } else if (p.nPhases === 3) {
        opts = [
          { v: 'tri_120', t: 'Ph1+Ph2 120° (Ph3 240° 独立)' },
          { v: 'custom', t: '自定义 Ph1+Ph2 相位差 Δφ' }
        ];
      } else {
        opts = [
          { v: 'anti_180', t: '(Ph1+Ph3) & (Ph2+Ph4) · 180° 反相 (推荐)' },
          { v: 'adj_90', t: '(Ph1+Ph2) & (Ph3+Ph4) · 90° 相邻' },
          { v: 'custom', t: '自定义两路相位差 Δφ' }
        ];
      }
      selMode.innerHTML = opts.map(function (o) {
        return '<option value="' + o.v + '">' + o.t + '</option>';
      }).join('');
      if (!opts.some(function (o) { return o.v === m.pairMode; })) m.pairMode = opts[0].v;
      selMode.value = m.pairMode;
    }

    var layout = BBPhysics.resolvePhaseLayout ? BBPhysics.resolvePhaseLayout(p, p.nPhases, p.nPhases) : null;
    if ($('bb-num-pair-phase')) {
      $('bb-num-pair-phase').value = Math.round(layout ? layout.pairDeltaDeg : m.pairPhaseDeg);
    }
    if ($('bb-sel-coupled-type')) $('bb-sel-coupled-type').value = m.coupledType;
    if ($('bb-num-coupling-k')) $('bb-num-coupling-k').value = m.couplingK.toFixed(2);
    if ($('bb-num-shared-ae')) $('bb-num-shared-ae').value = m.sharedAeRatio.toFixed(2);
    if ($('bb-num-shared-ve')) $('bb-num-shared-ve').value = m.sharedVeRatio.toFixed(2);
    if (layout) {
      var mUh = (layout.M * 1e6);
      var mStr = (mUh >= 0 ? '+' : '−') + Math.abs(mUh).toFixed(2) + ' µH';
      if ($('bb-lbl-mutual-m')) $('bb-lbl-mutual-m').textContent = mStr;
      if ($('bb-lbl-pair-phases')) $('bb-lbl-pair-phases').textContent = layout.pairSummaryText;
      if ($('bb-2in1-quick-note')) {
        $('bb-2in1-quick-note').textContent = '二合一已启用 · ' + layout.pairSummaryText + ' · M=' + mStr + ' (详参在“电感/采样/电容”)';
      }
    }
  }

  function populateSwitchPills() {
    var bar = $('bb-sw-pill-bar');
    if (!bar || !state.params) return;
    var nPh = state.params.nPhases;
    var list = [];
    for (var ph = 1; ph <= nPh; ph++) {
      list.push('QH' + ph);
      list.push('QL' + ph);
    }
    if (list.indexOf(state.selectedSwitch) < 0) state.selectedSwitch = 'QH1';
    bar.innerHTML = list.map(function (sw) {
      return '<button type="button" class="sw-pill' + (sw === state.selectedSwitch ? ' active' : '') +
        '" data-bb-sw="' + sw + '">' + sw + '</button>';
    }).join('');
  }

  function populateCoreModelSelect() {
    var sel = $('bb-sel-core-model');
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
    var html = Object.keys(groups).filter(function (k) { return groups[k].items.length > 0; }).map(function (k) {
      return '<optgroup label="' + groups[k].label + '">' + groups[k].items.map(function (c) {
        return '<option value="' + c.id + '">' + c.name + ' (Ae=' + c.ae + 'mm² / Ve=' + (c.ve / 1000).toFixed(1) + 'cm³)</option>';
      }).join('') + '</optgroup>';
    }).join('');
    sel.innerHTML = html;
    if (state.params && state.params.mag) {
      var cid = state.params.mag.coreId || 'pq4040';
      sel.value = cid;
      if (!sel.value && all.length) sel.value = all[0].id;
      if ($('bb-btn-del-core-model')) {
        $('bb-btn-del-core-model').classList.toggle('hidden', !DABCyclo.MagCatalog.isCustomCore(sel.value));
      }
    }
  }

  function applyCoreModelById(coreId, recompute) {
    if (!DABCyclo.MagCatalog || !state.params || !state.params.mag) return;
    var c = DABCyclo.MagCatalog.getCoreById(coreId);
    if (!c) return;
    var m = state.params.mag;
    m.coreId = c.id;
    m.coreModelName = c.name;
    m.mltMm = c.mlt || 84;
    m.ae = c.ae * 1e-6;
    m.ve = c.ve * 1e-9;
    m.le = c.le * 1e-3;
    m.lcu = Number(((m.turns || 5) * (m.mltMm / 1000)).toFixed(3));
    if ($('bb-sel-core-model')) $('bb-sel-core-model').value = c.id;
    if ($('bb-num-ae')) $('bb-num-ae').value = c.ae.toFixed(0);
    if ($('bb-num-ve')) $('bb-num-ve').value = Math.round(c.ve);
    if ($('bb-num-le')) $('bb-num-le').value = c.le.toFixed(1);
    if ($('bb-num-lcu')) $('bb-num-lcu').value = m.lcu.toFixed(3);
    if ($('bb-btn-del-core-model')) {
      $('bb-btn-del-core-model').classList.toggle('hidden', !DABCyclo.MagCatalog.isCustomCore(c.id));
    }
    if (recompute) recomputeAll();
  }

  function syncCoreDropdowns() {
    var m = state.params.mag;
    var catSel = $('bb-sel-core-cat');
    var venSel = $('bb-sel-core-vendor');
    var grdSel = $('bb-sel-core-grade');
    if (!catSel || !venSel || !grdSel) return;

    var cats = DABPresets.getCoreCategories();
    catSel.innerHTML = cats.map(function (c) {
      return '<option value="' + c.id + '">' + c.label + '</option>';
    }).join('');
    if (!m.coreCat) m.coreCat = 'ferrite';
    catSel.value = m.coreCat;

    var vens = DABPresets.getCoreVendors(m.coreCat);
    venSel.innerHTML = vens.map(function (v) { return '<option value="' + v + '">' + v + '</option>'; }).join('');
    if (vens.indexOf(m.coreVendor) < 0 && vens.length) m.coreVendor = vens[0];
    venSel.value = m.coreVendor;

    var grades = DABPresets.getCoreGrades(m.coreCat, m.coreVendor);
    grdSel.innerHTML = grades.map(function (g) { return '<option value="' + g.grade + '">' + g.grade + '</option>'; }).join('');
    if (!grades.some(function (g) { return g.grade === m.coreGrade; }) && grades.length) {
      m.coreGrade = grades[0].grade;
    }
    grdSel.value = m.coreGrade;
  }

  function applyCoreMaterialSelection(recompute) {
    var m = state.params.mag;
    var mat = DABPresets.findCoreMaterial(m.coreCat, m.coreVendor, m.coreGrade);
    if (mat) {
      m.k = mat.k;
      m.alpha = mat.alpha;
      m.beta = mat.beta;
      m.bsat = mat.bsat;
      if ($('bb-num-stein-k')) $('bb-num-stein-k').value = mat.k;
      if ($('bb-num-stein-a')) $('bb-num-stein-a').value = mat.alpha;
      if ($('bb-num-stein-b')) $('bb-num-stein-b').value = mat.beta;
      if ($('bb-num-bsat')) $('bb-num-bsat').value = mat.bsat;
      if (recompute) recomputeAll();
    }
  }

  function syncInputsFromParams() {
    var p = state.params;
    var isBoost = p.mode !== 'buck';
    if ($('bb-mode-boost')) $('bb-mode-boost').classList.toggle('active', isBoost);
    if ($('bb-mode-buck')) $('bb-mode-buck').classList.toggle('active', !isBoost);

    var setVal = function (id, val) { var el = $(id); if (el) el.value = val; };
    setVal('bb-num-vl', p.vL.toFixed(1));
    setVal('bb-rng-vl', Math.min(Math.max(p.vL, 10), 60));
    setVal('bb-num-vh', p.vH.toFixed(1));
    setVal('bb-rng-vh', Math.min(Math.max(p.vH, 24), 85));
    setVal('bb-num-pout', p.pOut.toFixed(0));
    setVal('bb-rng-pout', Math.min(Math.max(p.pOut, 100), 6000));
    setVal('bb-num-l', (p.L * 1e6).toFixed(2).replace(/\.00$/, ''));
    setVal('bb-rng-l', Math.min(Math.max(p.L * 1e6, 0.5), 20));
    setVal('bb-num-td', (p.td * 1e9).toFixed(0));
    setVal('bb-rng-td', Math.min(Math.max(p.td * 1e9, 10), 300));
    setVal('bb-num-fs', (p.fs / 1e3).toFixed(1).replace(/\.0$/, ''));
    setVal('bb-rng-fs', Math.min(Math.max(p.fs / 1e3, 20), 300));
    setVal('bb-num-fs-min', (p.fsMin / 1e3).toFixed(0));
    setVal('bb-num-fs-max', (p.fsMax / 1e3).toFixed(0));
    setVal('bb-num-irev', p.tcmIrevMargin.toFixed(1));
    setVal('bb-rng-irev', Math.min(Math.max(p.tcmIrevMargin, 0), 15));

    if ($('bb-chk-shed')) $('bb-chk-shed').checked = p.optAllowPhaseShed !== false;
    if ($('bb-chk-opt-tcm')) $('bb-chk-opt-tcm').checked = p.optAllowTcm !== false;

    // Phase buttons
    var phBtns = document.querySelectorAll('#bb-phase-group [data-bb-ph]');
    for (var i = 0; i < phBtns.length; i++) {
      phBtns[i].classList.toggle('active', parseInt(phBtns[i].getAttribute('data-bb-ph'), 10) === p.nPhases);
    }

    // Ctrl buttons
    var cBtns = document.querySelectorAll('#bb-ctrl-group [data-bb-ctrl]');
    for (i = 0; i < cBtns.length; i++) {
      cBtns[i].classList.toggle('active', cBtns[i].getAttribute('data-bb-ctrl') === p.ctrlMode);
    }
    if ($('bb-row-fs')) $('bb-row-fs').classList.toggle('hidden', p.ctrlMode === 'TCM');
    if ($('bb-tcm-opts')) $('bb-tcm-opts').classList.toggle('hidden', p.ctrlMode !== 'TCM');
    if ($('bb-opt-opts')) $('bb-opt-opts').classList.toggle('hidden', p.ctrlMode !== 'OPT_EFF');

    // Quick bar
    setVal('bb-op-mode', p.mode);
    setVal('bb-op-ctrl', p.ctrlMode);
    setVal('bb-op-phases', String(p.nPhases));
    setVal('bb-op-dev', p.qhDevId);
    setVal('bb-op-pout', p.pOut.toFixed(0));

    // Devices & thermal
    if ($('bb-chk-link-dev')) $('bb-chk-link-dev').checked = p.linkDevices !== false;
    if ($('bb-ql-custom-box')) $('bb-ql-custom-box').classList.toggle('hidden', p.linkDevices !== false);
    if ($('bb-sel-qh')) $('bb-sel-qh').value = p.qhDevId;
    if ($('bb-sel-ql')) $('bb-sel-ql').value = p.qlDevId;
    if ($('bb-btn-del-qh')) $('bb-btn-del-qh').classList.toggle('hidden', !BBPresets.isCustomDevice(p.qhDevId));
    if ($('bb-btn-del-ql')) $('bb-btn-del-ql').classList.toggle('hidden', !BBPresets.isCustomDevice(p.qlDevId));

    setVal('bb-num-npar-h', p.nParH);
    setVal('bb-num-npar-l', p.nParL);
    setVal('bb-num-qh-vds', p.qhDev.vdsMax.toFixed(0));
    setVal('bb-num-qh-rds', (p.qhDev.rds25 * 1e3).toFixed(2));
    setVal('bb-num-qh-coss', (p.qhDev.coss * 1e12).toFixed(0));
    setVal('bb-num-qh-tr', (p.qhDev.tr * 1e9).toFixed(1));
    setVal('bb-num-qh-tf', (p.qhDev.tf * 1e9).toFixed(1));
    setVal('bb-num-qh-qrr', (p.qhDev.qrr * 1e9).toFixed(0));
    setVal('bb-num-qh-qg', (p.qhDev.qg * 1e9).toFixed(0));
    setVal('bb-num-qh-vf', p.qhDev.vf.toFixed(2));
    setVal('bb-num-qh-vgs', p.qhDev.vgs.toFixed(1));

    setVal('bb-num-ql-vds', p.qlDev.vdsMax.toFixed(0));
    setVal('bb-num-ql-rds', (p.qlDev.rds25 * 1e3).toFixed(2));
    setVal('bb-num-ql-coss', (p.qlDev.coss * 1e12).toFixed(0));
    setVal('bb-num-ql-tr', (p.qlDev.tr * 1e9).toFixed(1));
    setVal('bb-num-ql-tf', (p.qlDev.tf * 1e9).toFixed(1));
    setVal('bb-num-ql-qrr', (p.qlDev.qrr * 1e9).toFixed(0));
    setVal('bb-num-ql-qg', (p.qlDev.qg * 1e9).toFixed(0));
    setVal('bb-num-ql-vf', p.qlDev.vf.toFixed(2));
    setVal('bb-num-ql-vgs', p.qlDev.vgs.toFixed(1));

    if ($('bb-chk-nlzvs')) $('bb-chk-nlzvs').checked = p.useNonlinearZvs !== false;
    if ($('bb-therm-manual')) $('bb-therm-manual').classList.toggle('active', p.thermalMode !== 'coupled');
    if ($('bb-therm-coupled')) $('bb-therm-coupled').classList.toggle('active', p.thermalMode === 'coupled');
    if ($('bb-pane-therm-manual')) $('bb-pane-therm-manual').classList.toggle('hidden', p.thermalMode === 'coupled');
    if ($('bb-pane-therm-coupled')) $('bb-pane-therm-coupled').classList.toggle('hidden', p.thermalMode !== 'coupled');
    setVal('bb-num-tj', p.tj);
    setVal('bb-rng-tj', p.tj);
    setVal('bb-num-tamb', p.tAmb);
    setVal('bb-num-rth-hs', p.rthHs);
    setVal('bb-num-rth-h', p.rthJhsH);
    setVal('bb-num-rth-l', p.rthJhsL);
    setVal('bb-num-rth-ind', p.rthInd);

    // Passives
    var shuntUnitMo = (((p.rShuntUnit || p.rShunt) * 1e3)).toFixed(2);
    var shuntNpar = Math.max(1, Math.round(p.rShuntNpar || 1));
    setVal('bb-num-shunt', shuntUnitMo);
    setVal('bb-num-shunt-npar', shuntNpar);
    setVal('bb-num-shunt-p1', shuntUnitMo);
    setVal('bb-num-shunt-npar-p1', shuntNpar);
    setVal('bb-num-cl-uf', (p.cap.cLUnit * 1e6).toFixed(0));
    setVal('bb-num-cl-cnt', p.cap.cLCount);
    setVal('bb-num-cl-esr', (p.cap.esrLUnit * 1e3).toFixed(1));
    setVal('bb-num-cl-irip', p.cap.iRipLUnit.toFixed(1));
    setVal('bb-num-ch-uf', (p.cap.cHUnit * 1e6).toFixed(0));
    setVal('bb-num-ch-cnt', p.cap.cHCount);
    setVal('bb-num-ch-esr', (p.cap.esrHUnit * 1e3).toFixed(1));
    setVal('bb-num-ch-irip', p.cap.iRipHUnit.toFixed(1));
    setVal('bb-num-rbus-l', (p.cap.rBusL * 1e3).toFixed(2));
    setVal('bb-num-rbus-h', (p.cap.rBusH * 1e3).toFixed(2));

    var li = p.lineImp || BBPresets.DEFAULT_BB_LINE_IMP;
    p.lineImp = li;
    setVal('bb-num-rlv-pos', ((li.rLvPos || 0) * 1e3).toFixed(2));
    setVal('bb-num-rlv-neg', ((li.rLvNeg || 0) * 1e3).toFixed(2));
    setVal('bb-num-rhv-pos', ((li.rHvPos || 0) * 1e3).toFixed(2));
    setVal('bb-num-rhv-neg', ((li.rHvNeg || 0) * 1e3).toFixed(2));

    populateCoreModelSelect();
    syncCoreDropdowns();
    sync2in1UI();
    setVal('bb-num-ae', (p.mag.ae * 1e6).toFixed(0));
    setVal('bb-num-ve', (p.mag.ve * 1e9).toFixed(0));
    setVal('bb-num-le', (p.mag.le * 1e3).toFixed(0));
    setVal('bb-num-turns', p.mag.turns);
    setVal('bb-num-stein-k', p.mag.k);
    setVal('bb-num-stein-a', p.mag.alpha);
    setVal('bb-num-stein-b', p.mag.beta);
    setVal('bb-num-bsat', p.mag.bsat);
    setVal('bb-num-tcore', (typeof p.mag.tcore === 'number') ? p.mag.tcore : 90);
    setVal('bb-sel-wire', p.mag.wireType || 'flat');
    setVal('bb-num-tcu', p.mag.tcu);
    setVal('bb-num-lcu', p.mag.lcu);
    ensureWireFields(p.mag);
    syncWireTypeUI();

    populateSwitchPills();
  }

  function ensureWireFields(mag) {
    if (!mag) return;
    if (typeof mag.flatThick !== 'number') mag.flatThick = 0.50;
    if (typeof mag.flatWidth !== 'number') mag.flatWidth = 12.0;
    if (typeof mag.flatNpar !== 'number') mag.flatNpar = 2;
    if (typeof mag.flatLayers !== 'number') mag.flatLayers = mag.layers || 1.5;
    if (typeof mag.edgeThick !== 'number') mag.edgeThick = 0.50;
    if (typeof mag.edgeWidth !== 'number') mag.edgeWidth = 12.0;
    if (typeof mag.edgeNpar !== 'number') mag.edgeNpar = 2;
    if (typeof mag.edgeLayers !== 'number') mag.edgeLayers = 1;
    if (typeof mag.edgeEta !== 'number') mag.edgeEta = 0.80;
    if (typeof mag.edgeFringe !== 'number') mag.edgeFringe = 1.35;
    if (typeof mag.edgeAutoK2d !== 'boolean') mag.edgeAutoK2d = true;
    if (typeof mag.edgeLg !== 'number') mag.edgeLg = 1.2;
    if (typeof mag.edgeNg !== 'number') mag.edgeNg = 1;
    if (typeof mag.edgeDgap !== 'number') mag.edgeDgap = 1.8;
    if (typeof mag.litzD !== 'number') mag.litzD = 0.10;
    if (typeof mag.litzStrands !== 'number') mag.litzStrands = 1500;
    if (typeof mag.litzLayers !== 'number') mag.litzLayers = mag.layers || 1.5;
    if (typeof mag.roundD !== 'number') mag.roundD = 1.60;
    if (typeof mag.roundNpar !== 'number') mag.roundNpar = 6;
    if (typeof mag.roundLayers !== 'number') mag.roundLayers = mag.layers || 1.5;
    if (typeof mag.pcbOz !== 'number') mag.pcbOz = 4;
    if (typeof mag.pcbWidth !== 'number') mag.pcbWidth = 14.0;
    if (typeof mag.pcbLayers !== 'number') mag.pcbLayers = 6;
  }

  function applyWireParamsFromType(mag, doRecompute) {
    ensureWireFields(mag);
    var wt = mag.wireType || 'flat';
    if (wt === 'flat') {
      var h = Math.max(mag.flatThick, 0.05);
      var w = Math.max(mag.flatWidth, 0.5);
      var np = Math.max(Math.round(mag.flatNpar), 1);
      mag.scu = h * w * np;
      mag.dim = h;
      mag.layers = Math.max(mag.flatLayers || 1.5, 0.5);
    } else if (wt === 'edge') {
      var et = Math.max(mag.edgeThick, 0.05);
      var ew = Math.max(mag.edgeWidth, 0.5);
      var enp = Math.max(Math.round(mag.edgeNpar || 1), 1);
      var elay = Math.max(mag.edgeLayers || 1, 0.5);
      var etaVal = Math.min(Math.max(mag.edgeEta || 0.80, 0.2), 1.0);
      mag.edgeEta = etaVal;
      mag.scu = et * ew * enp;
      mag.dim = ew;
      mag.layers = elay;
      if (mag.edgeAutoK2d !== false && DABCyclo.Physics && DABCyclo.Physics.calcEdgeFringingK2D) {
        var fsNow = (state.params && state.params.fs) || 100e3;
        var k2dRes = DABCyclo.Physics.calcEdgeFringingK2D({
          tMm: et,
          wMm: ew,
          layers: elay,
          eta: etaVal,
          lgMm: mag.edgeLg || 0,
          nGaps: mag.edgeNg || 1,
          dGapMm: mag.edgeDgap || 1.8,
          leMm: (mag.le || 0.102) * 1e3,
          coreCat: mag.coreCat || 'ferrite',
          f1: fsNow,
          tcu: mag.tcu || 90
        });
        mag.edgeFringe = Number(k2dRes.k2d.toFixed(3));
        if ($('bb-num-edge-k2d')) $('bb-num-edge-k2d').value = mag.edgeFringe.toFixed(2);
      } else {
        mag.edgeFringe = Math.max(mag.edgeFringe || 1.0, 1.0);
      }
    } else if (wt === 'litz') {
      var ds = Math.max(mag.litzD, 0.03);
      var ns = Math.max(Math.round(mag.litzStrands), 1);
      mag.scu = ns * Math.PI * ds * ds * 0.25;
      mag.dim = ds;
      mag.layers = Math.max(mag.litzLayers || 1.5, 0.5);
    } else if (wt === 'round') {
      var dr = Math.max(mag.roundD, 0.1);
      var nr = Math.max(Math.round(mag.roundNpar), 1);
      mag.scu = nr * Math.PI * dr * dr * 0.25;
      mag.dim = dr;
      mag.layers = Math.max(mag.roundLayers || 1.5, 0.5);
    } else if (wt === 'pcb') {
      var oz = Math.max(mag.pcbOz, 0.5);
      var wp = Math.max(mag.pcbWidth, 1.0);
      var nlp = Math.max(Math.round(mag.pcbLayers), 1);
      var tMm = oz * 0.035;
      mag.scu = tMm * wp * nlp;
      mag.dim = tMm;
      mag.layers = nlp;
    }
    var bbRo = $('bb-wire-scu-readout');
    if (bbRo) {
      if (wt === 'edge') {
        var bNpRo = Math.max(Math.round(mag.edgeNpar || 1), 1);
        bbRo.textContent = (mag.scu || 0).toFixed(2) + ' mm²' + (bNpRo > 1 ? (' (×' + bNpRo + '股)') : '');
        bbRo.title = '单股 ' + (mag.edgeThick || 0).toFixed(2) + '×' + (mag.edgeWidth || 0).toFixed(1) + ' × ' + bNpRo + '股 = ' + (mag.scu || 0).toFixed(2) + ' mm²';
      } else {
        bbRo.textContent = (mag.scu || 0).toFixed(2) + ' mm²';
        bbRo.title = '';
      }
    }
    if (doRecompute) recomputeAll();
  }

  function syncWireTypeUI() {
    var m = state.params && state.params.mag;
    if (!m) return;
    ensureWireFields(m);
    var wt = m.wireType || 'flat';
    var setV = function (id, val) { var el = $(id); if (el) el.value = val; };
    setV('bb-num-flat-h', m.flatThick);
    setV('bb-num-flat-w', m.flatWidth);
    setV('bb-num-flat-np', m.flatNpar);
    setV('bb-num-flat-layers', m.flatLayers);
    setV('bb-num-edge-t', m.edgeThick);
    setV('bb-num-edge-w', m.edgeWidth);
    setV('bb-num-edge-np', m.edgeNpar);
    setV('bb-num-edge-layers', m.edgeLayers);
    setV('bb-num-edge-eta', m.edgeEta);
    setV('bb-num-edge-k2d', Number(m.edgeFringe || 1.35).toFixed(2));
    setV('bb-num-edge-lg', m.edgeLg);
    setV('bb-num-edge-ng', m.edgeNg);
    setV('bb-num-edge-dgap', m.edgeDgap);
    var bbAutoK2d = m.edgeAutoK2d !== false;
    if ($('bb-chk-edge-auto-k2d')) $('bb-chk-edge-auto-k2d').checked = bbAutoK2d;
    if ($('bb-edge-gap-row')) $('bb-edge-gap-row').classList.toggle('hidden', !bbAutoK2d);
    if ($('bb-num-edge-k2d')) $('bb-num-edge-k2d').disabled = bbAutoK2d;
    setV('bb-num-litz-d', m.litzD);
    setV('bb-num-litz-n', m.litzStrands);
    setV('bb-num-litz-layers', m.litzLayers);
    setV('bb-num-round-d', m.roundD);
    setV('bb-num-round-np', m.roundNpar);
    setV('bb-num-round-layers', m.roundLayers);
    setV('bb-num-pcb-oz', m.pcbOz);
    setV('bb-num-pcb-w', m.pcbWidth);
    setV('bb-num-pcb-layers', m.pcbLayers);

    ['flat', 'edge', 'litz', 'round', 'pcb'].forEach(function (k) {
      var pane = $('bb-wire-pane-' + k);
      if (pane) pane.classList.toggle('hidden', k !== wt);
    });
    applyWireParamsFromType(m, false);
  }

  function recomputeAll() {
    if (!state.params) return;
    state.sol = BBPhysics.solveOperatingPoint(state.params);
    if (DABCyclo.CalcSheet && DABCyclo.CalcSheet.registerBBProvider) {
      DABCyclo.CalcSheet.registerBBProvider(function () {
        return { params: state.params, sol: state.sol };
      });
    }
    if (DABCyclo.activeBranch === 'buckboost') {
      renderAll();
      updateHeaderStatusPill();
    }
    if (DABCyclo.CalcSheet && DABCyclo.CalcSheet.notifyUpdate) {
      DABCyclo.CalcSheet.notifyUpdate('buckboost');
    }
  }

  function updateReadoutsAndKpis() {
    var sol = state.sol;
    if (!sol) return;
    var cyc = sol.cycle;
    var los = sol.losses;

    if ($('bb-stat-il')) $('bb-stat-il').textContent = (cyc.iLTotDc >= 0 ? '+' : '') + cyc.iLTotDc.toFixed(1) + ' A';
    if ($('bb-stat-ih')) $('bb-stat-ih').textContent = (cyc.iHTotDc >= 0 ? '+' : '') + cyc.iHTotDc.toFixed(1) + ' A';
    if ($('bb-stat-vsense-dc')) $('bb-stat-vsense-dc').textContent = (cyc.rShunt * 1e3).toFixed(2) + 'mΩ · ' + los.vSenseAvgMv.toFixed(1) + 'mV';
    if ($('bb-stat-pshunt')) $('bb-stat-pshunt').textContent = los.pShuntTot.toFixed(2) + ' W';
    if ($('bb-stat-line-l')) $('bb-stat-line-l').textContent = Math.abs(cyc.vDropLineL || 0).toFixed(2) + 'V · ' + (los.pLineL || 0).toFixed(1) + 'W';
    if ($('bb-stat-line-h')) $('bb-stat-line-h').textContent = Math.abs(cyc.vDropLineH || 0).toFixed(2) + 'V · ' + (los.pLineH || 0).toFixed(1) + 'W';
    if ($('bb-shunt-pill')) $('bb-shunt-pill').textContent = (cyc.rShunt * 1e3).toFixed(2) + 'mΩ 采样 · Vs=' + los.vSenseAvgMv.toFixed(1) + 'mV (' + los.pShuntTot.toFixed(2) + 'W)';
    if ($('bb-badge-ind-cu')) $('bb-badge-ind-cu').textContent = 'Rdc=' + (los.copperPh.rdc * 1e3).toFixed(2) + 'mΩ · FR=' + los.copperPh.frEff.toFixed(2);
    if (los.corePh) {
      var bbFt = (typeof los.corePh.fTemp === 'number') ? los.corePh.fTemp : 1.0;
      var bbBs = (typeof los.corePh.bsatEff === 'number') ? los.corePh.bsatEff : los.corePh.bsat;
      if ($('bb-core-temp-readout')) $('bb-core-temp-readout').textContent = 'fT=' + bbFt.toFixed(2) + ' · ' + bbBs.toFixed(2) + 'T';
      var bbTcInp = $('bb-num-tcore');
      if (bbTcInp) {
        var bbCpl = state.params && state.params.thermalMode === 'coupled';
        bbTcInp.disabled = bbCpl;
        if (bbCpl && typeof los.corePh.tCore === 'number') bbTcInp.value = los.corePh.tCore.toFixed(0);
      }
    }

    if ($('bb-mos-stress-note')) {
      var vMin = Math.min(cyc.effH.vdsMax, cyc.effL.vdsMax);
      var mRatio = vMin / Math.max(cyc.vH, 1);
      var noteEl = $('bb-mos-stress-note');
      if (mRatio <= 1.0) {
        noteEl.textContent = '⚠ 过压风险: 耐压 ' + vMin + 'V ≤ VH ' + cyc.vH.toFixed(1) + 'V (' + mRatio.toFixed(2) + '×)，请换用更高耐压 MOS';
        noteEl.style.borderColor = '#ef4444';
        noteEl.style.color = '#f87171';
      } else if (mRatio < 1.25) {
        noteEl.textContent = '⚠ 耐压裕量偏紧: ' + vMin + 'V / ' + cyc.vH.toFixed(1) + 'V (' + mRatio.toFixed(2) + '×，建议 ≥1.25×)';
        noteEl.style.borderColor = '#f59e0b';
        noteEl.style.color = '#fbbf24';
      } else {
        noteEl.textContent = '✓ 耐压裕量充足: ' + vMin + 'V / ' + cyc.vH.toFixed(1) + 'V (' + mRatio.toFixed(2) + '×) · 满足应力要求';
        noteEl.style.borderColor = '';
        noteEl.style.color = '';
      }
    }

    if ($('bb-opt-banner')) {
      if (sol.ctrlMode === 'CCM') {
        $('bb-opt-banner').textContent = '当前控制: CCM 定频交错 (' + (cyc.fs / 1e3).toFixed(1) + ' kHz · ' + cyc.nActive + '相)';
      } else if (sol.ctrlMode === 'TCM') {
        var clampStr = sol.tcmInfo && sol.tcmInfo.clamped ? (' [已钳位:' + sol.tcmInfo.clamped + ']') : '';
        $('bb-opt-banner').textContent = 'TCM 变频软开关: fs=' + (cyc.fs / 1e3).toFixed(1) + ' kHz' + clampStr + ' · Ival=' + cyc.iMin.toFixed(1) + 'A';
      } else if (sol.optInfo) {
        var oi = sol.optInfo;
        $('bb-opt-banner').textContent = '★ 最优效率: ' + oi.chosenPhases + '/' + oi.totalPhases + '相 · ' + oi.chosenSubMode + ' @ ' + (oi.chosenFs / 1e3).toFixed(1) + 'kHz (比定频CCM降损 ' + oi.lossSavedW.toFixed(1) + 'W)';
      }
    }

    if ($('bb-thermal-live')) {
      if (los.thermal) {
        $('bb-thermal-live').innerHTML =
          '<span class="mini-stat"><span>散热器 Ths</span><strong>' + los.thermal.tHs.toFixed(1) + '°C</strong></span>' +
          '<span class="mini-stat"><span>QH / QL 结温</span><strong>' + los.thermal.tjH.toFixed(1) + ' / ' + los.thermal.tjL.toFixed(1) + '°C</strong></span>' +
          '<span class="mini-stat"><span>电感温度 TL</span><strong>' + los.thermal.tInd.toFixed(1) + '°C</strong></span>';
      } else {
        $('bb-thermal-live').innerHTML = '';
      }
    }

    // 6 KPI Cards
    if ($('bb-kpi-eff')) $('bb-kpi-eff').textContent = los.efficiency.toFixed(2) + '%';
    if ($('bb-kpi-eff-sub')) $('bb-kpi-eff-sub').textContent = sol.subMode + ' · ' + cyc.nActive + '/' + cyc.nPhasesTotal + '相 · ' + (cyc.fs / 1e3).toFixed(1) + ' kHz';
    if ($('bb-kpi-loss')) $('bb-kpi-loss').textContent = los.totalLoss.toFixed(1) + ' W';
    if ($('bb-kpi-loss-sub')) $('bb-kpi-loss-sub').textContent = 'MOS ' + los.mosTot.toFixed(1) + 'W · 电感 ' + los.indTot.toFixed(1) + 'W · 采样+电容 ' + (los.pShuntTot + los.capTot + los.pBusTot).toFixed(1) + 'W';
    if ($('bb-kpi-il')) $('bb-kpi-il').textContent = (cyc.iLPhDc >= 0 ? '+' : '') + cyc.iLPhDc.toFixed(1) + ' A';
    if ($('bb-kpi-il-sub')) $('bb-kpi-il-sub').textContent = (cyc.is2in1 ? ('二合一k=' + cyc.couplingK.toFixed(2) + ' · ') : '') + '谷~峰: ' + cyc.iMin.toFixed(1) + ' ~ ' + cyc.iMax.toFixed(1) + ' A (ΔIL=' + cyc.deltaILPh.toFixed(1) + 'A)';
    if (cyc.is2in1 && los.corePh && los.corePh.is2in1) {
      if ($('bb-stat-2in1-bpk')) $('bb-stat-2in1-bpk').textContent = (los.corePh.bPkLeg * 1e3).toFixed(0) + ' / ' + (los.corePh.bPkSh * 1e3).toFixed(0) + ' mT';
      if ($('bb-stat-2in1-pcore')) $('bb-stat-2in1-pcore').textContent = (2 * los.corePh.pCoreLeg + los.corePh.pCoreShared).toFixed(2) + ' W';
    }
    if ($('bb-kpi-cancel')) $('bb-kpi-cancel').textContent = 'K = ' + cyc.kCancel.toFixed(3);
    if ($('bb-kpi-cancel-sub')) $('bb-kpi-cancel-sub').textContent = 'iCH=' + cyc.iChRms.toFixed(1) + 'A · ΔVH=' + (cyc.deltaVHpp * 1e3).toFixed(0) + 'mV';
    if ($('bb-kpi-zvs')) {
      var sH = cyc.zvs.qh.zvs ? 'ZVS' : (cyc.zvs.qh.partial ? '准ZVS' : '硬');
      var sL = cyc.zvs.ql.zvs ? 'ZVS' : (cyc.zvs.ql.partial ? '准ZVS' : '硬');
      $('bb-kpi-zvs').textContent = 'QH:' + sH + ' / QL:' + sL;
    }
    if ($('bb-kpi-zvs-sub')) $('bb-kpi-zvs-sub').textContent = 'td=' + (cyc.td * 1e9).toFixed(0) + 'ns · 占空比 D=' + (cyc.dutyH * 100).toFixed(1) + '%';
    if ($('bb-kpi-sense')) $('bb-kpi-sense').textContent = los.vSenseAvgMv.toFixed(1) + ' mV';
    if ($('bb-kpi-sense-sub')) {
      var tjMax = los.thermal ? Math.max(los.thermal.tjH, los.thermal.tjL) : Math.max(cyc.temps.tjH, cyc.temps.tjL);
      $('bb-kpi-sense-sub').textContent = 'Pshunt=' + los.pShuntTot.toFixed(2) + 'W · Tj,max=' + tjMax.toFixed(0) + '°C';
    }
  }

  function updateTauReadout() {
    if (!state.sol) return;
    var us = state.tauCursor * state.sol.cycle.Ts * 1e6;
    if ($('bb-rng-tau')) $('bb-rng-tau').value = state.tauCursor.toFixed(3);
    if ($('bb-lbl-tau-readout')) $('bb-lbl-tau-readout').textContent = state.tauCursor.toFixed(3) + ' Ts (' + us.toFixed(2) + ' µs)';
  }

  function renderWaveTab() {
    if (!state.sol) return;
    if (state.activeWaveTab === 'hf') {
      var opts = {
        showItot: $('bb-chk-show-itot') ? $('bb-chk-show-itot').checked : true,
        showVsense: $('bb-chk-show-vsense') ? $('bb-chk-show-vsense').checked : true,
        showDv: $('bb-chk-show-dv') ? $('bb-chk-show-dv').checked : false,
        includeZero: $('bb-chk-zero-axis') ? $('bb-chk-zero-axis').checked : false
      };
      BBWaveforms.renderHfScope($('bb-canvas-hf-scope'), state.sol, state.tauCursor, opts, state.hfHoverTau);
      BBWaveforms.renderPwmTimeline($('bb-canvas-pwm-states'), state.sol, state.tauCursor);
    } else if (state.activeWaveTab === 'device') {
      BBWaveforms.renderDeviceInspector($('bb-canvas-dev-inspector'), state.sol, state.selectedSwitch, state.tauCursor, state.devHoverTau);
      var sumEl = $('bb-inspector-summary');
      if (sumEl) {
        var cyc = state.sol.cycle;
        var los = state.sol.losses;
        var isH = /^QH/.test(state.selectedSwitch);
        var swL = isH ? los.qhPh : los.qlPh;
        var zi = isH ? cyc.zvs.qh : cyc.zvs.ql;
        var selDev = isH ? state.params.qhDev : state.params.qlDev;
        var devTag = selDev ? (selDev.vdsMax + 'V ' + (selDev.pkg || '')) : '';
        sumEl.innerHTML =
          '<span class="mini-stat"><span>选中器件</span><strong>' + state.selectedSwitch + ' (' + devTag.trim() + ')</strong></span>' +
          '<span class="mini-stat"><span>开通状态</span><strong>' + zi.status + ' (Vrem=' + zi.vRem.toFixed(1) + 'V)</strong></span>' +
          '<span class="mini-stat"><span>沟道导通 / 开关</span><strong>' + swL.pCond.toFixed(2) + 'W / ' + (swL.pOn + swL.pOff).toFixed(2) + 'W</strong></span>' +
          '<span class="mini-stat"><span>单相该管总损</span><strong>' + swL.total.toFixed(2) + ' W</strong></span>';
      }
    } else if (state.activeWaveTab === 'ripple') {
      BBWaveforms.renderRippleCurves($('bb-canvas-ripple-curves'), state.sol, state.rippleHoverD);
    }
  }

  function renderAll() {
    if (!state.sol) return;
    updateReadoutsAndKpis();
    updateTauReadout();
    BBTopology.update(state.sol, state.params, state.tauCursor, false);
    renderWaveTab();
    BBLosses.renderDonutChart($('bb-canvas-loss-donut'), state.sol);
    BBLosses.renderMechanismChart($('bb-canvas-loss-mech'), state.sol);
    BBLosses.renderTables(state.sol, state.params);
    if (BBLosses.renderInductorExpr) BBLosses.renderInductorExpr(state.sol, state.params);
  }

  function setWaveTab(tab) {
    state.activeWaveTab = tab;
    var btns = document.querySelectorAll('[data-bb-wave-tab]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-bb-wave-tab') === tab);
    }
    if ($('bb-wave-pane-hf')) $('bb-wave-pane-hf').classList.toggle('hidden', tab !== 'hf');
    if ($('bb-wave-pane-device')) $('bb-wave-pane-device').classList.toggle('hidden', tab !== 'device');
    if ($('bb-wave-pane-ripple')) $('bb-wave-pane-ripple').classList.toggle('hidden', tab !== 'ripple');
    renderWaveTab();
  }

  function setAnaTab(tab) {
    state.activeAnaTab = tab;
    var btns = document.querySelectorAll('[data-bb-ana-tab]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-bb-ana-tab') === tab);
    }
    if ($('bb-ana-pane-load')) $('bb-ana-pane-load').classList.toggle('hidden', tab !== 'load');
    if ($('bb-ana-pane-sweep')) $('bb-ana-pane-sweep').classList.toggle('hidden', tab !== 'sweep');
    if ($('bb-ana-pane-matrix')) $('bb-ana-pane-matrix').classList.toggle('hidden', tab !== 'matrix');

    if (tab === 'load' && !state.loadData) runLoadCurves();
    if (tab === 'sweep' && !state.sweepData) runSweep();
    if (tab === 'matrix' && !state.matrixData) runMatrix();
    if (tab === 'load' && state.loadData) BBAnalysis.renderLoadEffChart($('bb-canvas-load-eff'), state.loadData, state.loadHoverIdx);
    if (tab === 'sweep' && state.sweepData) BBAnalysis.renderSweepChart($('bb-canvas-sweep'), state.sweepData, null);
  }

  function runLoadCurves() {
    state.loadData = BBPhysics.computeLoadEfficiencyCurves(state.params);
    BBAnalysis.renderLoadEffChart($('bb-canvas-load-eff'), state.loadData, state.loadHoverIdx);
    var tbody = $('bb-load-eff-body');
    if (tbody) {
      tbody.innerHTML = state.loadData.points.map(function (pt) {
        var saved = pt.ccm.losses.totalLoss - pt.opt.losses.totalLoss;
        return '<tr>' +
          '<td><strong>' + pt.pct + '%</strong></td>' +
          '<td>' + pt.pOut.toFixed(0) + ' W</td>' +
          '<td>' + pt.ccm.losses.efficiency.toFixed(2) + '% (' + pt.ccm.losses.totalLoss.toFixed(1) + 'W)</td>' +
          '<td>' + pt.tcm.losses.efficiency.toFixed(2) + '% (' + (pt.tcm.cycle.fs / 1e3).toFixed(0) + 'kHz)</td>' +
          '<td class="num-bold">' + pt.opt.losses.efficiency.toFixed(2) + '% (' + pt.opt.losses.totalLoss.toFixed(1) + 'W)</td>' +
          '<td>' + pt.opt.cycle.nActive + '相 · ' + pt.opt.subMode + ' @ ' + (pt.opt.cycle.fs / 1e3).toFixed(1) + 'kHz</td>' +
          '<td style="color:var(--emerald); font-weight:600;">-' + saved.toFixed(2) + ' W</td></tr>';
      }).join('');
    }
  }

  function runSweep() {
    var varKey = $('bb-sel-sweep-var') ? $('bb-sel-sweep-var').value : 'fs';
    var minV = parseFloat($('bb-num-sweep-min').value) || 40;
    var maxV = parseFloat($('bb-num-sweep-max').value) || 220;
    var steps = parseInt($('bb-num-sweep-steps').value, 10) || 9;
    state.sweepData = BBPhysics.runParameterSweep(state.params, varKey, minV, maxV, steps);
    BBAnalysis.renderSweepChart($('bb-canvas-sweep'), state.sweepData, null);
    var tbody = $('bb-sweep-body');
    if (tbody) {
      tbody.innerHTML = state.sweepData.points.map(function (pt) {
        var c = pt.sol.cycle;
        var l = pt.sol.losses;
        return '<tr>' +
          '<td><strong>' + pt.xLabel + '</strong></td>' +
          '<td class="num-bold">' + l.efficiency.toFixed(2) + '%</td>' +
          '<td>' + l.totalLoss.toFixed(2) + ' W</td>' +
          '<td>' + l.mosTot.toFixed(1) + ' / ' + l.indTot.toFixed(1) + ' / ' + l.capTot.toFixed(1) + '</td>' +
          '<td>' + c.deltaILPh.toFixed(1) + ' A</td>' +
          '<td>' + c.deltaILTot.toFixed(1) + ' A (K=' + c.kCancel.toFixed(3) + ')</td>' +
          '<td>' + (c.zvs.qh.zvs ? 'QH:ZVS' : 'QH:硬') + ' / ' + (c.zvs.ql.zvs ? 'QL:ZVS' : 'QL:硬') + '</td></tr>';
      }).join('');
    }
  }

  function runMatrix() {
    state.matrixData = BBPhysics.computeSelectionMatrix(state.params);
    BBAnalysis.renderSelectionMatrix($('bb-matrix-body'), state.matrixData);
  }

  function runCompareStrategies() {
    var rows = BBPhysics.compareStrategies(state.params);
    var tbody = $('bb-compare-body');
    if (!tbody) return;
    tbody.innerHTML = rows.map(function (r, idx) {
      var c = r.sol.cycle;
      var l = r.sol.losses;
      return '<tr style="cursor:pointer" data-bb-cmp="' + idx + '">' +
        '<td><strong>' + r.label + '</strong></td>' +
        '<td class="num-bold">' + l.efficiency.toFixed(2) + '%</td>' +
        '<td>' + l.totalLoss.toFixed(2) + ' W</td>' +
        '<td>' + (c.fs / 1e3).toFixed(1) + ' kHz · ' + c.nActive + '/' + c.nPhasesTotal + '相</td>' +
        '<td>' + c.iMin.toFixed(1) + ' ~ ' + c.iMax.toFixed(1) + ' A (' + c.deltaILPh.toFixed(1) + 'A)</td>' +
        '<td>' + c.deltaILTot.toFixed(1) + ' A (K=' + c.kCancel.toFixed(3) + ')</td>' +
        '<td>' + (c.zvs.qh.zvs ? 'QH:ZVS' : 'QH:硬') + ' / ' + (c.zvs.ql.zvs ? 'QL:ZVS' : 'QL:硬') + '</td></tr>';
    }).join('');
    tbody._cmpRows = rows;
  }

  function animLoop(ts) {
    if (!state.playingHf || DABCyclo.activeBranch !== 'buckboost') return;
    var dt = state.lastFrameTs ? Math.min((ts - state.lastFrameTs) / 1000, 0.05) : 0.016;
    state.lastFrameTs = ts;
    state.tauCursor = (state.tauCursor + dt * 0.28) % 2.0;
    updateTauReadout();
    BBTopology.update(state.sol, state.params, state.tauCursor, true);
    renderWaveTab();
    global.requestAnimationFrame(animLoop);
  }

  function togglePlayHf() {
    state.playingHf = !state.playingHf;
    state.lastFrameTs = 0;
    if ($('bb-btn-play-hf')) $('bb-btn-play-hf').textContent = state.playingHf ? '⏸ 暂停慢放' : '▶ 高频慢放 (2Ts)';
    if (state.playingHf) global.requestAnimationFrame(animLoop);
  }

  function exportJson() {
    if (!state.sol) return;
    var customCores = [];
    if (DABCyclo.MagCatalog && DABCyclo.MagCatalog.getAllCores) {
      var allCores = DABCyclo.MagCatalog.getAllCores();
      for (var i = 0; i < allCores.length; i++) {
        if (allCores[i].isCustom) customCores.push(allCores[i]);
      }
    }
    var payload = {
      schemaVersion: 2,
      branch: 'bidirectional_interleaved_buck_boost',
      timestamp: new Date().toISOString(),
      params: state.params,
      customDevices: BBPresets.getCustomDevicesList ? BBPresets.getCustomDevicesList() : [],
      customCores: customCores,
      uiState: {
        topoHeight: state.topoHeight,
        activeWaveTab: state.activeWaveTab,
        selectedSwitch: state.selectedSwitch,
        tauCursor: state.tauCursor
      },
      summary: {
        mode: state.sol.cycle.mode,
        ctrlMode: state.sol.ctrlMode,
        subMode: state.sol.subMode,
        nPhasesTotal: state.sol.cycle.nPhasesTotal,
        nActive: state.sol.cycle.nActive,
        fsHz: state.sol.cycle.fs,
        dutyH: state.sol.cycle.dutyH,
        vCapL: state.sol.cycle.vCapL,
        vCapH: state.sol.cycle.vCapH,
        efficiencyPct: state.sol.losses.efficiency,
        totalLossW: state.sol.losses.totalLoss,
        shuntLossW: state.sol.losses.pShuntTot,
        lineLossW: state.sol.losses.pLineTot,
        kCancel: state.sol.cycle.kCancel
      }
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'buck-boost-' + state.params.mode + '-' + state.params.nPhases + 'ph-params.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    if (DABCyclo.showToast) DABCyclo.showToast('已保存参数文件：' + a.download);
  }

  function importJson(data, fileName) {
    if (!data || !data.params) {
      if (DABCyclo.showToast) DABCyclo.showToast('导入失败：参数文件格式无效', true);
      return false;
    }
    try {
      // Restore custom MOSFET devices if embedded
      if (Array.isArray(data.customDevices) && BBPresets.saveCustomDevice) {
        for (var i = 0; i < data.customDevices.length; i++) {
          BBPresets.saveCustomDevice(data.customDevices[i]);
        }
      }
      // Restore custom inductor cores if embedded
      if (Array.isArray(data.customCores) && DABCyclo.MagCatalog && DABCyclo.MagCatalog.saveCustomCore) {
        for (var j = 0; j < data.customCores.length; j++) {
          DABCyclo.MagCatalog.saveCustomCore(data.customCores[j]);
        }
        if (DABCyclo.MagApp && DABCyclo.MagApp.refreshCoreCatalog) DABCyclo.MagApp.refreshCoreCatalog();
      }
      // Deep merge onto clean default params so older exports stay compatible
      var base = BBPresets.createParams(state.activePresetId);
      var inc = BBPresets.cloneObj(data.params);
      var merged = Object.assign({}, base, inc);
      merged.mag = Object.assign({}, base.mag, inc.mag || {});
      merged.cap = Object.assign({}, base.cap, inc.cap || {});
      merged.lineImp = Object.assign({}, base.lineImp, inc.lineImp || {});
      if (inc.qhDev) merged.qhDev = BBPresets.cloneObj(inc.qhDev);
      if (inc.qlDev) merged.qlDev = BBPresets.cloneObj(inc.qlDev);
      var unit = Math.max(merged.rShuntUnit || merged.rShunt || 0.0003, 1e-6);
      var npar = Math.max(1, Math.min(6, Math.round(merged.rShuntNpar || 1)));
      merged.rShuntUnit = unit;
      merged.rShuntNpar = npar;
      merged.rShunt = unit / npar;

      state.params = merged;
      state.loadData = null;
      state.sweepData = null;
      state.matrixData = null;
      if (data.uiState) {
        if (typeof data.uiState.topoHeight === 'number') state.topoHeight = data.uiState.topoHeight;
        if (data.uiState.selectedSwitch) state.selectedSwitch = data.uiState.selectedSwitch;
        if (typeof data.uiState.tauCursor === 'number') state.tauCursor = data.uiState.tauCursor;
      }
      populateDeviceSelects();
      populateCoreModelSelect();
      applyTopoHeight(state.topoHeight, false);
      syncInputsFromParams();
      if (DABCyclo.activeBranch !== 'buckboost') {
        switchBranch('buckboost');
      } else {
        recomputeAll();
      }
      if (DABCyclo.showToast) DABCyclo.showToast('已导入 Buck/Boost 参数' + (fileName ? '：' + fileName : ''));
      return true;
    } catch (err) {
      if (DABCyclo.showToast) DABCyclo.showToast('导入参数出错：' + err.message, true);
      return false;
    }
  }

  function bindNumRng(numId, rngId, prop, scale) {
    scale = scale || 1;
    var num = $(numId), rng = $(rngId);
    if (num) {
      num.addEventListener('input', function () {
        var v = parseFloat(num.value);
        if (!isFinite(v)) return;
        if (rng) rng.value = v;
        state.params[prop] = v * scale;
        recomputeAll();
      });
    }
    if (rng) {
      rng.addEventListener('input', function () {
        var v = parseFloat(rng.value);
        if (!isFinite(v)) return;
        if (num) num.value = v;
        state.params[prop] = v * scale;
        recomputeAll();
      });
    }
  }

  function applyDeviceById(devId) {
    var p = state.params;
    var dev = BBPresets.getDevice(devId);
    if (!dev) return;
    p.qhDevId = dev.id;
    p.qhDev = BBPresets.cloneObj(dev);
    p.pkgPreset = dev.pkg || 'Custom';
    p.rthJhsH = dev.rthJhs || 0.60;
    if (p.linkDevices) {
      p.qlDevId = dev.id;
      p.qlDev = BBPresets.cloneObj(dev);
      p.rthJhsL = p.rthJhsH;
    }
    syncInputsFromParams();
    recomputeAll();
  }

  function wireEvents() {
    if ($('branch-btn-dab')) $('branch-btn-dab').addEventListener('click', function () { switchBranch('dab'); });
    if ($('branch-btn-bb')) $('branch-btn-bb').addEventListener('click', function () { switchBranch('buckboost'); });
    if ($('branch-btn-sys')) $('branch-btn-sys').addEventListener('click', function () { switchBranch('cascade'); });

    // Presets
    if ($('bb-preset-strip')) {
      $('bb-preset-strip').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-bb-preset]');
        if (!btn) return;
        var id = btn.getAttribute('data-bb-preset');
        state.activePresetId = id;
        state.params = BBPresets.createParams(id);
        state.loadData = null;
        state.sweepData = null;
        state.matrixData = null;
        populatePresets();
        syncInputsFromParams();
        recomputeAll();
      });
    }

    // Sidebar tabs
    var sTabs = document.querySelectorAll('[data-bb-side-tab]');
    for (var i = 0; i < sTabs.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var t = btn.getAttribute('data-bb-side-tab');
          for (var j = 0; j < sTabs.length; j++) sTabs[j].classList.toggle('active', sTabs[j] === btn);
          ['port', 'device', 'passives'].forEach(function (k) {
            var pane = $('bb-side-pane-' + k);
            if (pane) pane.classList.toggle('hidden', k !== t);
          });
        });
      })(sTabs[i]);
    }

    // Boost / Buck buttons
    if ($('bb-mode-boost')) {
      $('bb-mode-boost').addEventListener('click', function () {
        state.params.mode = 'boost';
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('bb-mode-buck')) {
      $('bb-mode-buck').addEventListener('click', function () {
        state.params.mode = 'buck';
        syncInputsFromParams();
        recomputeAll();
      });
    }

    bindNumRng('bb-num-vl', 'bb-rng-vl', 'vL', 1);
    bindNumRng('bb-num-vh', 'bb-rng-vh', 'vH', 1);
    bindNumRng('bb-num-pout', 'bb-rng-pout', 'pOut', 1);
    bindNumRng('bb-num-l', 'bb-rng-l', 'L', 1e-6);
    bindNumRng('bb-num-td', 'bb-rng-td', 'td', 1e-9);
    bindNumRng('bb-num-fs', 'bb-rng-fs', 'fs', 1e3);
    bindNumRng('bb-num-irev', 'bb-rng-irev', 'tcmIrevMargin', 1);

    if ($('bb-num-pout')) {
      $('bb-num-pout').addEventListener('input', function () {
        if ($('bb-op-pout')) $('bb-op-pout').value = this.value;
      });
    }
    if ($('bb-rng-pout')) {
      $('bb-rng-pout').addEventListener('input', function () {
        if ($('bb-op-pout')) $('bb-op-pout').value = this.value;
      });
    }
    if ($('bb-num-fs-min')) {
      $('bb-num-fs-min').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (isFinite(v)) { state.params.fsMin = v * 1e3; recomputeAll(); }
      });
    }
    if ($('bb-num-fs-max')) {
      $('bb-num-fs-max').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (isFinite(v)) { state.params.fsMax = v * 1e3; recomputeAll(); }
      });
    }
    if ($('bb-chk-shed')) {
      $('bb-chk-shed').addEventListener('change', function () {
        state.params.optAllowPhaseShed = this.checked;
        recomputeAll();
      });
    }
    if ($('bb-chk-opt-tcm')) {
      $('bb-chk-opt-tcm').addEventListener('change', function () {
        state.params.optAllowTcm = this.checked;
        recomputeAll();
      });
    }

    // Phase group & Ctrl mode group
    var phBtns = document.querySelectorAll('#bb-phase-group [data-bb-ph]');
    for (i = 0; i < phBtns.length; i++) {
      (function (b) {
        b.addEventListener('click', function () {
          state.params.nPhases = parseInt(b.getAttribute('data-bb-ph'), 10);
          syncInputsFromParams();
          recomputeAll();
        });
      })(phBtns[i]);
    }
    var ctrlBtns = document.querySelectorAll('#bb-ctrl-group [data-bb-ctrl]');
    for (i = 0; i < ctrlBtns.length; i++) {
      (function (b) {
        b.addEventListener('click', function () {
          state.params.ctrlMode = b.getAttribute('data-bb-ctrl');
          syncInputsFromParams();
          recomputeAll();
        });
      })(ctrlBtns[i]);
    }

    // Quick Operating Bar
    if ($('bb-op-mode')) $('bb-op-mode').addEventListener('change', function () { state.params.mode = this.value; syncInputsFromParams(); recomputeAll(); });
    if ($('bb-op-ctrl')) $('bb-op-ctrl').addEventListener('change', function () { state.params.ctrlMode = this.value; syncInputsFromParams(); recomputeAll(); });
    if ($('bb-op-phases')) $('bb-op-phases').addEventListener('change', function () { state.params.nPhases = parseInt(this.value, 10); syncInputsFromParams(); recomputeAll(); });
    if ($('bb-op-dev')) $('bb-op-dev').addEventListener('change', function () { applyDeviceById(this.value); });
    if ($('bb-op-pout')) {
      $('bb-op-pout').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (isFinite(v) && v >= 50) {
          state.params.pOut = v;
          if ($('bb-num-pout')) $('bb-num-pout').value = v;
          if ($('bb-rng-pout')) $('bb-rng-pout').value = Math.min(Math.max(v, 100), 6000);
          recomputeAll();
        }
      });
    }

    // MOSFET device selection
    if ($('bb-chk-link-dev')) {
      $('bb-chk-link-dev').addEventListener('change', function () {
        state.params.linkDevices = this.checked;
        if (this.checked) {
          state.params.qlDevId = state.params.qhDevId;
          state.params.qlDev = BBPresets.cloneObj(state.params.qhDev);
          state.params.rthJhsL = state.params.rthJhsH;
        }
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('bb-sel-qh')) {
      $('bb-sel-qh').addEventListener('change', function () {
        var dev = BBPresets.getDevice(this.value);
        state.params.qhDevId = this.value;
        state.params.qhDev = BBPresets.cloneObj(dev);
        state.params.pkgPreset = dev.pkg || state.params.pkgPreset;
        state.params.rthJhsH = dev.rthJhs || 0.45;
        if (state.params.linkDevices) {
          state.params.qlDevId = this.value;
          state.params.qlDev = BBPresets.cloneObj(dev);
          state.params.rthJhsL = state.params.rthJhsH;
        }
        syncInputsFromParams();
        recomputeAll();
      });
    }
    if ($('bb-sel-ql')) {
      $('bb-sel-ql').addEventListener('change', function () {
        var dev = BBPresets.getDevice(this.value);
        state.params.qlDevId = this.value;
        state.params.qlDev = BBPresets.cloneObj(dev);
        state.params.rthJhsL = dev.rthJhs || 0.45;
        syncInputsFromParams();
        recomputeAll();
      });
    }

    // Device manual parameter inputs
    function bindDevField(id, target, key, scale) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        var v = parseFloat(el.value);
        if (!isFinite(v)) return;
        var val = v * (scale || 1);
        if (target === 'qh') {
          state.params.qhDev[key] = val;
          if (state.params.linkDevices) state.params.qlDev[key] = val;
        } else if (target === 'ql') {
          state.params.qlDev[key] = val;
        } else {
          state.params[target][key] = val;
        }
        recomputeAll();
      });
    }

    if ($('bb-num-npar-h')) $('bb-num-npar-h').addEventListener('input', function () { state.params.nParH = Math.max(1, parseInt(this.value, 10) || 1); recomputeAll(); });
    if ($('bb-num-npar-l')) $('bb-num-npar-l').addEventListener('input', function () { state.params.nParL = Math.max(1, parseInt(this.value, 10) || 1); recomputeAll(); });
    bindDevField('bb-num-qh-vds', 'qh', 'vdsMax', 1);
    bindDevField('bb-num-qh-rds', 'qh', 'rds25', 1e-3);
    bindDevField('bb-num-qh-coss', 'qh', 'coss', 1e-12);
    bindDevField('bb-num-qh-tr', 'qh', 'tr', 1e-9);
    bindDevField('bb-num-qh-tf', 'qh', 'tf', 1e-9);
    bindDevField('bb-num-qh-qrr', 'qh', 'qrr', 1e-9);
    bindDevField('bb-num-qh-qg', 'qh', 'qg', 1e-9);
    bindDevField('bb-num-qh-vf', 'qh', 'vf', 1);
    bindDevField('bb-num-qh-vgs', 'qh', 'vgs', 1);
    bindDevField('bb-num-ql-vds', 'ql', 'vdsMax', 1);
    bindDevField('bb-num-ql-rds', 'ql', 'rds25', 1e-3);
    bindDevField('bb-num-ql-coss', 'ql', 'coss', 1e-12);
    bindDevField('bb-num-ql-tr', 'ql', 'tr', 1e-9);
    bindDevField('bb-num-ql-tf', 'ql', 'tf', 1e-9);
    bindDevField('bb-num-ql-qrr', 'ql', 'qrr', 1e-9);
    bindDevField('bb-num-ql-qg', 'ql', 'qg', 1e-9);
    bindDevField('bb-num-ql-vf', 'ql', 'vf', 1);
    bindDevField('bb-num-ql-vgs', 'ql', 'vgs', 1);

    // Save / delete custom MOSFET & PDF dropzone
    if ($('bb-btn-save-qh')) {
      $('bb-btn-save-qh').addEventListener('click', function () {
        var res = {
          device: BBPresets.cloneObj(state.params.qhDev),
          fieldHits: { vdsMax: true, rds25: true, tr: true, tf: true, coss: true, qrr: true, qg: true, vf: true },
          engineUsed: '手动参数核对'
        };
        if (DABCyclo.DABApp && DABCyclo.DABApp.openMosImportModal) {
          DABCyclo.DABApp.openMosImportModal('bb', '自定义 Buck/Boost MOS', res, function (base) {
            var saved = BBPresets.saveCustomDevice(base);
            populateDeviceSelects();
            state.params.qhDevId = saved.id;
            state.params.qhDev = BBPresets.cloneObj(saved);
            state.params.pkgPreset = saved.pkg || 'Custom';
            if (state.params.linkDevices) {
              state.params.qlDevId = saved.id;
              state.params.qlDev = BBPresets.cloneObj(saved);
            }
            syncInputsFromParams();
            recomputeAll();
          });
        }
      });
    }
    if ($('bb-btn-del-qh')) {
      $('bb-btn-del-qh').addEventListener('click', function () {
        if (BBPresets.deleteCustomDevice(state.params.qhDevId)) {
          populateDeviceSelects();
          applyDeviceById('tolt_100_1m4');
        }
      });
    }
    if ($('bb-btn-save-ql')) {
      $('bb-btn-save-ql').addEventListener('click', function () {
        var res = {
          device: BBPresets.cloneObj(state.params.qlDev),
          fieldHits: { vdsMax: true, rds25: true, tr: true, tf: true, coss: true, qrr: true, qg: true, vf: true },
          engineUsed: '手动参数核对 (QL)'
        };
        if (DABCyclo.DABApp && DABCyclo.DABApp.openMosImportModal) {
          DABCyclo.DABApp.openMosImportModal('bb', '自定义下管 QL MOS', res, function (base) {
            var saved = BBPresets.saveCustomDevice(base);
            populateDeviceSelects();
            state.params.qlDevId = saved.id;
            state.params.qlDev = BBPresets.cloneObj(saved);
            state.params.rthJhsL = saved.rthJhs || 0.60;
            syncInputsFromParams();
            recomputeAll();
          });
        }
      });
    }
    if ($('bb-btn-del-ql')) {
      $('bb-btn-del-ql').addEventListener('click', function () {
        if (BBPresets.deleteCustomDevice(state.params.qlDevId)) {
          populateDeviceSelects();
          var fallback = BBPresets.getDevice('tolt_100_1m4');
          state.params.qlDevId = fallback.id;
          state.params.qlDev = BBPresets.cloneObj(fallback);
          state.params.rthJhsL = fallback.rthJhs || 0.45;
          syncInputsFromParams();
          recomputeAll();
        }
      });
    }
    if ($('bb-drop-mos') && $('bb-file-mos')) {
      var dropEl = $('bb-drop-mos');
      var fileEl = $('bb-file-mos');
      var handleFile = function (file) {
        if (!file || !Datasheets) return;
        if ($('bb-status-drop')) $('bb-status-drop').textContent = '正在解析规格书: ' + file.name + ' ...';
        Datasheets.parseFile(file).then(function (res) {
          if (DABCyclo.DABApp && DABCyclo.DABApp.openMosImportModal) {
            DABCyclo.DABApp.openMosImportModal('bb', file.name, res, function (base) {
              var saved = BBPresets.saveCustomDevice(base);
              populateDeviceSelects();
              state.params.qhDevId = saved.id;
              state.params.qhDev = BBPresets.cloneObj(saved);
              state.params.pkgPreset = saved.pkg || 'Custom';
              if (state.params.linkDevices) {
                state.params.qlDevId = saved.id;
                state.params.qlDev = BBPresets.cloneObj(saved);
              }
              syncInputsFromParams();
              recomputeAll();
              if ($('bb-status-drop')) $('bb-status-drop').textContent = '已导入器件库: ' + saved.name;
            });
          }
        });
      };
      dropEl.addEventListener('click', function () { fileEl.click(); });
      fileEl.addEventListener('change', function () { if (fileEl.files && fileEl.files[0]) handleFile(fileEl.files[0]); });
      dropEl.addEventListener('dragover', function (e) { e.preventDefault(); dropEl.classList.add('dragover'); });
      dropEl.addEventListener('dragleave', function () { dropEl.classList.remove('dragover'); });
      dropEl.addEventListener('drop', function (e) {
        e.preventDefault();
        dropEl.classList.remove('dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
      });
    }

    // Thermal & ZVS options
    if ($('bb-chk-nlzvs')) $('bb-chk-nlzvs').addEventListener('change', function () { state.params.useNonlinearZvs = this.checked; recomputeAll(); });
    if ($('bb-therm-manual')) $('bb-therm-manual').addEventListener('click', function () { state.params.thermalMode = 'manual'; syncInputsFromParams(); recomputeAll(); });
    if ($('bb-therm-coupled')) $('bb-therm-coupled').addEventListener('click', function () { state.params.thermalMode = 'coupled'; syncInputsFromParams(); recomputeAll(); });
    bindNumRng('bb-num-tj', 'bb-rng-tj', 'tj', 1);
    ['bb-num-tamb', 'bb-num-rth-hs', 'bb-num-rth-h', 'bb-num-rth-l', 'bb-num-rth-ind'].forEach(function (id, idx) {
      var keys = ['tAmb', 'rthHs', 'rthJhsH', 'rthJhsL', 'rthInd'];
      var el = $(id);
      if (el) el.addEventListener('input', function () { var v = parseFloat(this.value); if (isFinite(v)) { state.params[keys[idx]] = v; recomputeAll(); } });
    });

    // Shunt (unit resistance + parallel count synced between Tab 1 & Tab 3), electrolytic caps & busbars
    var updateShuntUnit = function (vMo) {
      if (!isFinite(vMo) || vMo <= 0) return;
      state.params.rShuntUnit = vMo * 1e-3;
      state.params.rShunt = state.params.rShuntUnit / Math.max(state.params.rShuntNpar || 1, 1);
      if ($('bb-num-shunt')) $('bb-num-shunt').value = vMo.toFixed(2);
      if ($('bb-num-shunt-p1')) $('bb-num-shunt-p1').value = vMo.toFixed(2);
      recomputeAll();
    };
    var updateShuntNpar = function (npVal) {
      var np = Math.max(1, Math.min(6, Math.round(npVal || 1)));
      state.params.rShuntNpar = np;
      state.params.rShunt = (state.params.rShuntUnit || 0.0003) / np;
      if ($('bb-num-shunt-npar')) $('bb-num-shunt-npar').value = np;
      if ($('bb-num-shunt-npar-p1')) $('bb-num-shunt-npar-p1').value = np;
      recomputeAll();
    };
    if ($('bb-num-shunt')) $('bb-num-shunt').addEventListener('input', function () { updateShuntUnit(parseFloat(this.value)); });
    if ($('bb-num-shunt-p1')) $('bb-num-shunt-p1').addEventListener('input', function () { updateShuntUnit(parseFloat(this.value)); });
    if ($('bb-num-shunt-npar')) $('bb-num-shunt-npar').addEventListener('input', function () { updateShuntNpar(parseInt(this.value, 10)); });
    if ($('bb-num-shunt-npar-p1')) $('bb-num-shunt-npar-p1').addEventListener('input', function () { updateShuntNpar(parseInt(this.value, 10)); });
    bindDevField('bb-num-cl-uf', 'cap', 'cLUnit', 1e-6);
    bindDevField('bb-num-cl-cnt', 'cap', 'cLCount', 1);
    bindDevField('bb-num-cl-esr', 'cap', 'esrLUnit', 1e-3);
    bindDevField('bb-num-cl-irip', 'cap', 'iRipLUnit', 1);
    bindDevField('bb-num-ch-uf', 'cap', 'cHUnit', 1e-6);
    bindDevField('bb-num-ch-cnt', 'cap', 'cHCount', 1);
    bindDevField('bb-num-ch-esr', 'cap', 'esrHUnit', 1e-3);
    bindDevField('bb-num-ch-irip', 'cap', 'iRipHUnit', 1);
    bindDevField('bb-num-rbus-l', 'cap', 'rBusL', 1e-3);
    bindDevField('bb-num-rbus-h', 'cap', 'rBusH', 1e-3);

    // Line resistances (LV+/-, HV+/- between ports and electrolytic capacitors)
    bindDevField('bb-num-rlv-pos', 'lineImp', 'rLvPos', 1e-3);
    bindDevField('bb-num-rlv-neg', 'lineImp', 'rLvNeg', 1e-3);
    bindDevField('bb-num-rhv-pos', 'lineImp', 'rHvPos', 1e-3);
    bindDevField('bb-num-rhv-neg', 'lineImp', 'rHvNeg', 1e-3);

    // 2-in-1 integrated/coupled inductor controls
    function setIndStruct(st) {
      state.params.mag.indStruct = st;
      sync2in1UI();
      recomputeAll();
    }
    ['bb-ind-struct-disc', 'bb-ind-struct-disc-p1'].forEach(function (id) {
      if ($(id)) $(id).addEventListener('click', function () { setIndStruct('discrete'); });
    });
    ['bb-ind-struct-2in1', 'bb-ind-struct-2in1-p1'].forEach(function (id) {
      if ($(id)) $(id).addEventListener('click', function () { setIndStruct('dual_2in1'); });
    });
    if ($('bb-sel-pair-mode')) {
      $('bb-sel-pair-mode').addEventListener('change', function () {
        state.params.mag.pairMode = this.value;
        if (this.value === 'anti_180') state.params.mag.pairPhaseDeg = 180;
        else if (this.value === 'adj_90') state.params.mag.pairPhaseDeg = 90;
        else if (this.value === 'tri_120') state.params.mag.pairPhaseDeg = 120;
        sync2in1UI();
        recomputeAll();
      });
    }
    if ($('bb-num-pair-phase')) {
      $('bb-num-pair-phase').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!isFinite(v)) return;
        state.params.mag.pairMode = 'custom';
        state.params.mag.pairPhaseDeg = ((v % 360) + 360) % 360;
        sync2in1UI();
        recomputeAll();
      });
    }
    if ($('bb-sel-coupled-type')) {
      $('bb-sel-coupled-type').addEventListener('change', function () {
        state.params.mag.coupledType = this.value;
        sync2in1UI();
        recomputeAll();
      });
    }
    if ($('bb-num-coupling-k')) {
      $('bb-num-coupling-k').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!isFinite(v)) return;
        state.params.mag.couplingK = Math.max(0, Math.min(0.85, v));
        sync2in1UI();
        recomputeAll();
      });
    }
    if ($('bb-num-shared-ae')) {
      $('bb-num-shared-ae').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!isFinite(v) || v < 0.3) return;
        state.params.mag.sharedAeRatio = Math.max(0.5, Math.min(3.0, v));
        recomputeAll();
      });
    }
    if ($('bb-num-shared-ve')) {
      $('bb-num-shared-ve').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!isFinite(v) || v < 0.05) return;
        state.params.mag.sharedVeRatio = Math.max(0.15, Math.min(0.60, v));
        recomputeAll();
      });
    }
    if ($('bb-num-l')) $('bb-num-l').addEventListener('input', function () { sync2in1UI(); });
    if ($('bb-rng-l')) $('bb-rng-l').addEventListener('input', function () { sync2in1UI(); });

    // Inductor core model selector & custom core save/delete
    if ($('bb-sel-core-model')) {
      $('bb-sel-core-model').addEventListener('change', function () {
        applyCoreModelById(this.value, true);
      });
    }
    if ($('bb-btn-save-core-model')) {
      $('bb-btn-save-core-model').addEventListener('click', function () {
        var m = state.params.mag;
        var baseCore = DABCyclo.MagCatalog ? DABCyclo.MagCatalog.getCoreById(m.coreId || 'pq4040') : {};
        var prefill = {
          _minimal: true,
          name: (m.coreModelName || baseCore.name || '电感磁芯') + ' 自建',
          shape: (baseCore.shape && baseCore.shape !== 'CUSTOM3D') ? baseCore.shape : 'OTHER',
          ae: Math.round(m.ae * 1e6),
          le: Number((m.le * 1e3).toFixed(1)),
          ve: Math.round(m.ve * 1e9),
          mlt: Math.round((m.mltMm || (m.lcu / Math.max(m.turns || 5, 1) * 1000)) || 84)
        };
        if (DABCyclo.MagApp && DABCyclo.MagApp.openCustomCoreModal) {
          DABCyclo.MagApp.openCustomCoreModal(prefill, function (saved) {
            populateCoreModelSelect();
            applyCoreModelById(saved.id, true);
            if (DABCyclo.showToast) DABCyclo.showToast('已保存自建磁芯型号：' + saved.name);
          });
        }
      });
    }
    if ($('bb-btn-del-core-model')) {
      $('bb-btn-del-core-model').addEventListener('click', function () {
        var cid = state.params.mag.coreId;
        if (DABCyclo.MagCatalog && DABCyclo.MagCatalog.deleteCustomCore(cid)) {
          populateCoreModelSelect();
          applyCoreModelById('pq4040', true);
          if (DABCyclo.MagApp && DABCyclo.MagApp.refreshCoreCatalog) DABCyclo.MagApp.refreshCoreCatalog();
          if (DABCyclo.DABApp && DABCyclo.DABApp.refreshCoreCatalog) DABCyclo.DABApp.refreshCoreCatalog();
          if (DABCyclo.showToast) DABCyclo.showToast('已删除自建磁芯型号');
        }
      });
    }

    // Copy inductor piecewise expression button
    if ($('bb-btn-copy-il-expr')) {
      $('bb-btn-copy-il-expr').addEventListener('click', function () {
        if (!BBLosses.getInductorExprPlainText) return;
        var txt = BBLosses.getInductorExprPlainText(state.sol);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () {
            if (DABCyclo.showToast) DABCyclo.showToast('已复制单周期电感电流分段表达式');
          });
        } else {
          if (DABCyclo.showToast) DABCyclo.showToast('浏览器不支持自动复制，请手动选择文本', true);
        }
      });
    }

    // Core cascading & magnetics
    if ($('bb-sel-core-cat')) {
      $('bb-sel-core-cat').addEventListener('change', function () {
        state.params.mag.coreCat = this.value;
        syncCoreDropdowns();
        applyCoreMaterialSelection(true);
      });
    }
    if ($('bb-sel-core-vendor')) {
      $('bb-sel-core-vendor').addEventListener('change', function () {
        state.params.mag.coreVendor = this.value;
        syncCoreDropdowns();
        applyCoreMaterialSelection(true);
      });
    }
    if ($('bb-sel-core-grade')) {
      $('bb-sel-core-grade').addEventListener('change', function () {
        state.params.mag.coreGrade = this.value;
        applyCoreMaterialSelection(true);
      });
    }
    if ($('bb-btn-add-core')) {
      $('bb-btn-add-core').addEventListener('click', function () {
        var m = state.params.mag;
        if (DABCyclo.DABApp && DABCyclo.DABApp.openCoreMaterialModal) {
          DABCyclo.DABApp.openCoreMaterialModal({
            cat: m.coreCat, vendor: m.coreVendor, k: m.k, alpha: m.alpha, beta: m.beta, bsat: m.bsat
          }, function (saved) {
            m.coreCat = saved.cat;
            m.coreVendor = saved.vendor;
            m.coreGrade = saved.grade;
            syncCoreDropdowns();
            applyCoreMaterialSelection(true);
          });
        }
      });
    }

    bindDevField('bb-num-ae', 'mag', 'ae', 1e-6);
    bindDevField('bb-num-ve', 'mag', 've', 1e-9);
    bindDevField('bb-num-le', 'mag', 'le', 1e-3);
    bindDevField('bb-num-turns', 'mag', 'turns', 1);
    bindDevField('bb-num-stein-k', 'mag', 'k', 1);
    bindDevField('bb-num-stein-a', 'mag', 'alpha', 1);
    bindDevField('bb-num-stein-b', 'mag', 'beta', 1);
    bindDevField('bb-num-bsat', 'mag', 'bsat', 1);
    if ($('bb-num-tcore')) {
      var onBbCoreT = function () {
        var v = parseFloat($('bb-num-tcore').value);
        if (!isFinite(v)) return;
        state.params.mag.tcore = Math.min(Math.max(v, -20), 200);
        recomputeAll();
      };
      $('bb-num-tcore').addEventListener('input', onBbCoreT);
      $('bb-num-tcore').addEventListener('change', onBbCoreT);
    }
    if ($('bb-sel-wire')) {
      $('bb-sel-wire').addEventListener('change', function () {
        state.params.mag.wireType = this.value;
        syncWireTypeUI();
        recomputeAll();
      });
    }
    bindDevField('bb-num-tcu', 'mag', 'tcu', 1);
    bindDevField('bb-num-lcu', 'mag', 'lcu', 1);

    function bindWireField(id, key, isInt, allowZero) {
      var el = $(id);
      if (!el) return;
      var onUpd = function () {
        var v = isInt ? parseInt(el.value, 10) : parseFloat(el.value);
        if (!isFinite(v) || (allowZero ? v < 0 : v <= 0)) return;
        state.params.mag[key] = v;
        applyWireParamsFromType(state.params.mag, true);
      };
      el.addEventListener('input', onUpd);
      el.addEventListener('change', onUpd);
    }
    bindWireField('bb-num-flat-h', 'flatThick', false);
    bindWireField('bb-num-flat-w', 'flatWidth', false);
    bindWireField('bb-num-flat-np', 'flatNpar', true);
    bindWireField('bb-num-flat-layers', 'flatLayers', false);
    bindWireField('bb-num-edge-t', 'edgeThick', false);
    bindWireField('bb-num-edge-w', 'edgeWidth', false);
    bindWireField('bb-num-edge-np', 'edgeNpar', true);
    bindWireField('bb-num-edge-layers', 'edgeLayers', false);
    bindWireField('bb-num-edge-eta', 'edgeEta', false);
    bindWireField('bb-num-edge-k2d', 'edgeFringe', false);
    bindWireField('bb-num-edge-lg', 'edgeLg', false, true);
    bindWireField('bb-num-edge-ng', 'edgeNg', true);
    bindWireField('bb-num-edge-dgap', 'edgeDgap', false);
    if ($('bb-chk-edge-auto-k2d')) {
      $('bb-chk-edge-auto-k2d').addEventListener('change', function () {
        state.params.mag.edgeAutoK2d = !!this.checked;
        syncWireTypeUI();
        recomputeAll();
      });
    }
    bindWireField('bb-num-litz-d', 'litzD', false);
    bindWireField('bb-num-litz-n', 'litzStrands', true);
    bindWireField('bb-num-litz-layers', 'litzLayers', false);
    bindWireField('bb-num-round-d', 'roundD', false);
    bindWireField('bb-num-round-np', 'roundNpar', true);
    bindWireField('bb-num-round-layers', 'roundLayers', false);
    bindWireField('bb-num-pcb-oz', 'pcbOz', false);
    bindWireField('bb-num-pcb-w', 'pcbWidth', false);
    bindWireField('bb-num-pcb-layers', 'pcbLayers', true);

    // Topo size, scrubber & play
    if ($('bb-rng-topo-height')) $('bb-rng-topo-height').addEventListener('input', function () { applyTopoHeight(parseFloat(this.value), true); });
    if ($('bb-btn-topo-reset')) $('bb-btn-topo-reset').addEventListener('click', function () { applyTopoHeight(440, true); });
    if ($('bb-btn-play-hf')) $('bb-btn-play-hf').addEventListener('click', togglePlayHf);
    if ($('bb-btn-hf-prev')) $('bb-btn-hf-prev').addEventListener('click', function () { state.tauCursor = (state.tauCursor - 0.02 + 2) % 2; renderAll(); });
    if ($('bb-btn-hf-next')) $('bb-btn-hf-next').addEventListener('click', function () { state.tauCursor = (state.tauCursor + 0.02) % 2; renderAll(); });
    if ($('bb-rng-tau')) {
      $('bb-rng-tau').addEventListener('input', function () {
        state.tauCursor = parseFloat(this.value) || 0;
        updateTauReadout();
        BBTopology.update(state.sol, state.params, state.tauCursor, false);
        renderWaveTab();
      });
    }

    // Wave tabs & checkboxes
    var wTabs = document.querySelectorAll('[data-bb-wave-tab]');
    for (i = 0; i < wTabs.length; i++) {
      (function (b) { b.addEventListener('click', function () { setWaveTab(b.getAttribute('data-bb-wave-tab')); }); })(wTabs[i]);
    }
    ['bb-chk-show-itot', 'bb-chk-show-vsense', 'bb-chk-show-dv', 'bb-chk-zero-axis'].forEach(function (id) {
      if ($(id)) $(id).addEventListener('change', renderWaveTab);
    });
    if ($('bb-sw-pill-bar')) {
      $('bb-sw-pill-bar').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-bb-sw]');
        if (!btn) return;
        state.selectedSwitch = btn.getAttribute('data-bb-sw');
        BBTopology.setSelectedSwitch(state.selectedSwitch);
        populateSwitchPills();
        renderWaveTab();
      });
    }

    // Interactive HF scope hover & drag cursor
    var hfCanvas = $('bb-canvas-hf-scope');
    var hfTip = $('bb-hf-tooltip');
    if (hfCanvas) {
      var draggingHf = false;
      var updateHfFromEvt = function (e) {
        var rect = hfCanvas.getBoundingClientRect();
        var pad = BBWaveforms.HF_PAD;
        var pw = Math.max(rect.width - pad.left - pad.right, 10);
        var rel = Math.max(0, Math.min(1, (e.clientX - rect.left - pad.left) / pw));
        var tau2 = rel * 2;
        state.hfHoverTau = tau2;
        if (draggingHf) {
          state.tauCursor = tau2;
          updateTauReadout();
          BBTopology.update(state.sol, state.params, state.tauCursor, false);
        }
        renderWaveTab();
        if (hfTip && state.sol) {
          var cyc = state.sol.cycle;
          var N = cyc.tau.length;
          var idx = Math.min(Math.floor(((tau2 % 1) + 1) % 1 * N), N - 1);
          var phList = [];
          for (var k = 0; k < cyc.nActive; k++) phList.push('iL' + (k + 1) + '=' + cyc.iPh[k][idx].toFixed(1) + 'A');
          var vL1Now = (cyc.vLPh && cyc.vLPh[0]) ? cyc.vLPh[0][idx] : (cyc.vL - cyc.vSwPh[0][idx]);
          hfTip.innerHTML = '<strong>τ = ' + tau2.toFixed(3) + ' Ts</strong><br>' +
            phList.join(' · ') + '<br>' +
            'iL_tot=' + cyc.iLTotArr[idx].toFixed(1) + 'A · vL1=' + (vL1Now >= 0 ? '+' : '') + vL1Now.toFixed(1) + 'V · vsense1=' + (cyc.vSensePh[0][idx] * 1e3).toFixed(1) + 'mV<br>' +
            'iCL=' + cyc.iClArr[idx].toFixed(1) + 'A · iCH=' + cyc.iChArr[idx].toFixed(1) + 'A';
          hfTip.classList.remove('hidden');
          hfTip.style.left = Math.min(rect.width - 260, Math.max(8, e.clientX - rect.left + 12)) + 'px';
          hfTip.style.top = Math.max(8, e.clientY - rect.top - 52) + 'px';
        }
      };
      hfCanvas.addEventListener('pointerdown', function (e) { draggingHf = true; updateHfFromEvt(e); });
      hfCanvas.addEventListener('pointermove', updateHfFromEvt);
      window.addEventListener('pointerup', function () { draggingHf = false; });
      hfCanvas.addEventListener('mouseleave', function () {
        state.hfHoverTau = null;
        if (hfTip) hfTip.classList.add('hidden');
        renderWaveTab();
      });
    }

    // Losses table expand & jump
    ['bb-loss-mos-body', 'bb-loss-mag-body', 'bb-loss-pass-body'].forEach(function (tbodyId) {
      var tb = $(tbodyId);
      if (!tb) return;
      tb.addEventListener('click', function (evt) {
        var inspectBtn = evt.target.closest('button[data-inspect-sw]');
        if (inspectBtn) {
          evt.stopPropagation();
          state.selectedSwitch = inspectBtn.getAttribute('data-inspect-sw');
          BBTopology.setSelectedSwitch(state.selectedSwitch);
          populateSwitchPills();
          setWaveTab('device');
          return;
        }
        var tr = evt.target.closest('tr[data-exp-key]');
        if (!tr) return;
        BBLosses.toggleRow(tr.getAttribute('data-exp-key'));
        BBLosses.renderTables(state.sol, state.params);
      });
    });

    if ($('bb-btn-toggle-exp')) {
      $('bb-btn-toggle-exp').addEventListener('click', function () {
        state.allExpOpen = !state.allExpOpen;
        BBLosses.setAllExpanded(state.allExpOpen);
        this.textContent = state.allExpOpen ? '收起全部计算过程' : '展开全部计算过程';
        BBLosses.renderTables(state.sol, state.params);
      });
    }

    // Strategy compare
    if ($('bb-btn-compare')) $('bb-btn-compare').addEventListener('click', runCompareStrategies);
    if ($('bb-compare-body')) {
      $('bb-compare-body').addEventListener('click', function (e) {
        var tr = e.target.closest('tr[data-bb-cmp]');
        if (!tr || !this._cmpRows) return;
        var row = this._cmpRows[parseInt(tr.getAttribute('data-bb-cmp'), 10)];
        if (!row) return;
        if (row.id === 'CCM') state.params.ctrlMode = 'CCM';
        else if (row.id === 'TCM') state.params.ctrlMode = 'TCM';
        else if (row.id === 'OPT_FULL') { state.params.ctrlMode = 'OPT_EFF'; state.params.optAllowPhaseShed = false; }
        else if (row.id === 'OPT_EFF') { state.params.ctrlMode = 'OPT_EFF'; state.params.optAllowPhaseShed = true; }
        else if (row.id === 'ALT_DEV' && row.altDevId) { applyDeviceById(row.altDevId); return; }
        syncInputsFromParams();
        recomputeAll();
      });
    }

    // Analysis tabs & buttons
    var aTabs = document.querySelectorAll('[data-bb-ana-tab]');
    for (i = 0; i < aTabs.length; i++) {
      (function (b) { b.addEventListener('click', function () { setAnaTab(b.getAttribute('data-bb-ana-tab')); }); })(aTabs[i]);
    }
    if ($('bb-btn-run-load')) $('bb-btn-run-load').addEventListener('click', runLoadCurves);
    if ($('bb-btn-run-sweep')) $('bb-btn-run-sweep').addEventListener('click', runSweep);
    if ($('bb-btn-run-matrix')) $('bb-btn-run-matrix').addEventListener('click', runMatrix);
    if ($('bb-sel-sweep-var')) {
      $('bb-sel-sweep-var').addEventListener('change', function () {
        var v = this.value;
        var defaults = { fs: [40, 220, 9], L: [1.5, 10, 8], nPhases: [2, 4, 3], nPar: [1, 4, 4], vL: [12, 36, 7] };
        var d = defaults[v] || [40, 220, 9];
        if ($('bb-num-sweep-min')) $('bb-num-sweep-min').value = d[0];
        if ($('bb-num-sweep-max')) $('bb-num-sweep-max').value = d[1];
        if ($('bb-num-sweep-steps')) $('bb-num-sweep-steps').value = d[2];
      });
    }
    if ($('bb-matrix-body')) {
      $('bb-matrix-body').addEventListener('click', function (e) {
        var btn = e.target.closest('[data-apply-matrix]');
        if (!btn || !state.matrixData) return;
        var row = state.matrixData[parseInt(btn.getAttribute('data-apply-matrix'), 10)];
        if (!row) return;
        state.params.nPhases = row.nPhases;
        applyDeviceById(row.devId);
      });
    }

    // Buck/Boost formula modal close
    if ($('bb-btn-close-modal')) {
      $('bb-btn-close-modal').addEventListener('click', function () {
        if ($('bb-formula-modal')) $('bb-formula-modal').classList.add('hidden');
      });
    }
    if ($('bb-formula-modal')) {
      $('bb-formula-modal').addEventListener('click', function (e) {
        if (e.target === $('bb-formula-modal')) $('bb-formula-modal').classList.add('hidden');
      });
    }
  }

  function bootstrap() {
    try {
      var savedH = parseFloat(global.localStorage.getItem('bb_topo_height_v2'));
      if (isFinite(savedH) && savedH >= 250 && savedH <= 650) state.topoHeight = Math.round(savedH);
    } catch (e) { /* ignore */ }

    state.params = BBPresets.createParams(state.activePresetId);
    populatePresets();
    populateDeviceSelects();
    BBTopology.init('bb-topology-container', function (sw) {
      state.selectedSwitch = sw;
      populateSwitchPills();
      setWaveTab('device');
    });
    applyTopoHeight(state.topoHeight, false);
    syncInputsFromParams();
    wireEvents();
    state.sol = BBPhysics.solveOperatingPoint(state.params);
    if (DABCyclo.CalcSheet && DABCyclo.CalcSheet.registerBBProvider) {
      DABCyclo.CalcSheet.registerBBProvider(function () {
        return { params: state.params, sol: state.sol };
      });
    }

    if (DABCyclo.activeBranch === 'buckboost') {
      switchBranch('buckboost');
    } else if (DABCyclo.activeBranch === 'magnetics') {
      switchBranch('magnetics');
    }
  }

  DABCyclo.BBApp = {
    switchBranch: switchBranch,
    getParams: function () {
      return BBPresets.cloneObj(state.params);
    },
    getLiveSnapshot: function () {
      return {
        params: BBPresets.cloneObj(state.params),
        sol: state.sol
      };
    },
    applyExternalParams: function (nextParams) {
      if (!nextParams) return;
      state.params = BBPresets.cloneObj(nextParams);
      state.loadData = null;
      state.sweepData = null;
      state.matrixData = null;
      populateDeviceSelects();
      syncInputsFromParams();
      recomputeAll();
    },
    redraw: function () {
      applyTopoHeight(state.topoHeight, false);
      renderAll();
      if (state.loadData && state.activeAnaTab === 'load') BBAnalysis.renderLoadEffChart($('bb-canvas-load-eff'), state.loadData, state.loadHoverIdx);
      if (state.sweepData && state.activeAnaTab === 'sweep') BBAnalysis.renderSweepChart($('bb-canvas-sweep'), state.sweepData, null);
    },
    exportJson: exportJson,
    importJson: importJson,
    refreshCoreCatalog: populateCoreModelSelect,
    togglePlayHf: togglePlayHf
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
