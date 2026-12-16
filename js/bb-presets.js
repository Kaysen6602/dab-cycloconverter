(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  var BB_BUILTIN_DEVICES = {
    tolt_100_1m4: {
      id: 'tolt_100_1m4',
      name: 'IPTG014N10NM5 100V/1.4mΩ (TOLT 顶部散热)',
      pkg: 'TOLT',
      type: 'LV Si MOSFET (TOLT)',
      vdsMax: 100,
      rds25: 0.0014,
      alphaT: 0.0055,
      tr: 16e-9,
      tf: 13e-9,
      coss: 1550e-12,
      cossGamma: 0.42,
      vCossRef: 50,
      vf: 0.85,
      rd: 0.0028,
      qrr: 78e-9,
      qg: 118e-9,
      vgs: 10,
      rthJhs: 0.45
    },
    tolt_100_1m8: {
      id: 'tolt_100_1m8',
      name: 'IPTG018N10NM6 100V/1.8mΩ (TOLT OptiMOS 6)',
      pkg: 'TOLT',
      type: 'LV Si MOSFET (TOLT)',
      vdsMax: 100,
      rds25: 0.0018,
      alphaT: 0.0055,
      tr: 12e-9,
      tf: 10e-9,
      coss: 1250e-12,
      cossGamma: 0.42,
      vCossRef: 50,
      vf: 0.85,
      rd: 0.0032,
      qrr: 62e-9,
      qg: 92e-9,
      vgs: 10,
      rthJhs: 0.50
    },
    tolt_100_2m2: {
      id: 'tolt_100_2m2',
      name: 'IPTG022N10N5 100V/2.2mΩ (TOLT)',
      pkg: 'TOLT',
      type: 'LV Si MOSFET (TOLT)',
      vdsMax: 100,
      rds25: 0.0022,
      alphaT: 0.0055,
      tr: 14e-9,
      tf: 11e-9,
      coss: 1020e-12,
      cossGamma: 0.42,
      vCossRef: 50,
      vf: 0.88,
      rd: 0.0038,
      qrr: 58e-9,
      qg: 78e-9,
      vgs: 10,
      rthJhs: 0.55
    },
    dfn56_100_2m6: {
      id: 'dfn56_100_2m6',
      name: 'BSC026N10NS6 100V/2.6mΩ (DFN5×6 OptiMOS 6)',
      pkg: 'DFN5x6',
      type: 'LV Si MOSFET (DFN5×6)',
      vdsMax: 100,
      rds25: 0.0026,
      alphaT: 0.0055,
      tr: 10e-9,
      tf: 8.5e-9,
      coss: 820e-12,
      cossGamma: 0.42,
      vCossRef: 50,
      vf: 0.86,
      rd: 0.0040,
      qrr: 44e-9,
      qg: 54e-9,
      vgs: 10,
      rthJhs: 0.95
    },
    dfn56_100_3m0: {
      id: 'dfn56_100_3m0',
      name: 'BSC030N10NS5 100V/3.0mΩ (DFN5×6)',
      pkg: 'DFN5x6',
      type: 'LV Si MOSFET (DFN5×6)',
      vdsMax: 100,
      rds25: 0.0030,
      alphaT: 0.0055,
      tr: 11e-9,
      tf: 9e-9,
      coss: 760e-12,
      cossGamma: 0.42,
      vCossRef: 50,
      vf: 0.88,
      rd: 0.0045,
      qrr: 48e-9,
      qg: 58e-9,
      vgs: 10,
      rthJhs: 1.05
    },
    dfn56_100_3m9: {
      id: 'dfn56_100_3m9',
      name: 'BSC039N10NS5 100V/3.9mΩ (DFN5×6)',
      pkg: 'DFN5x6',
      type: 'LV Si MOSFET (DFN5×6)',
      vdsMax: 100,
      rds25: 0.0039,
      alphaT: 0.0055,
      tr: 10e-9,
      tf: 8e-9,
      coss: 610e-12,
      cossGamma: 0.42,
      vCossRef: 50,
      vf: 0.90,
      rd: 0.0052,
      qrr: 42e-9,
      qg: 46e-9,
      vgs: 10,
      rthJhs: 1.20
    }
  };

  var BB_MOS_STORAGE_KEY = 'bb_custom_mos_v1';
  var BB_CUSTOM_DEVICES = {};

  function cloneObj(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadCustomDevices() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(BB_MOS_STORAGE_KEY);
      if (!raw) return;
      var list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (var i = 0; i < list.length; i++) {
          var d = list[i];
          if (d && d.id && typeof d.rds25 === 'number') {
            BB_CUSTOM_DEVICES[d.id] = d;
          }
        }
      }
    } catch (e) { /* ignore storage errors */ }
  }

  function persistCustomDevices() {
    try {
      if (!global.localStorage) return;
      var out = [];
      var keys = Object.keys(BB_CUSTOM_DEVICES);
      for (var i = 0; i < keys.length; i++) out.push(BB_CUSTOM_DEVICES[keys[i]]);
      global.localStorage.setItem(BB_MOS_STORAGE_KEY, JSON.stringify(out));
    } catch (e) { /* ignore storage errors */ }
  }

  function getDevices() {
    var merged = {};
    var k;
    for (k in BB_BUILTIN_DEVICES) {
      if (Object.prototype.hasOwnProperty.call(BB_BUILTIN_DEVICES, k)) {
        merged[k] = BB_BUILTIN_DEVICES[k];
      }
    }
    for (k in BB_CUSTOM_DEVICES) {
      if (Object.prototype.hasOwnProperty.call(BB_CUSTOM_DEVICES, k)) {
        merged[k] = BB_CUSTOM_DEVICES[k];
      }
    }
    return merged;
  }

  function getDevice(id) {
    var map = getDevices();
    if (map[id]) return cloneObj(map[id]);
    var keys = Object.keys(map);
    return keys.length ? cloneObj(map[keys[0]]) : null;
  }

  function saveCustomDevice(dev) {
    if (!dev) return null;
    var copy = cloneObj(dev);
    if (!copy.id || BB_BUILTIN_DEVICES[copy.id]) {
      copy.id = 'bb_cust_' + Date.now();
    }
    if (!copy.pkg) {
      copy.pkg = (String(copy.name || '').toUpperCase().indexOf('DFN') >= 0) ? 'DFN5x6' : 'TOLT';
    }
    if (typeof copy.rthJhs !== 'number') {
      copy.rthJhs = copy.pkg === 'DFN5x6' ? 0.95 : 0.45;
    }
    if (typeof copy.alphaT !== 'number') copy.alphaT = 0.0055;
    if (typeof copy.cossGamma !== 'number') copy.cossGamma = 0.42;
    if (typeof copy.vCossRef !== 'number') copy.vCossRef = 50;
    BB_CUSTOM_DEVICES[copy.id] = copy;
    persistCustomDevices();
    return cloneObj(copy);
  }

  function deleteCustomDevice(id) {
    if (!id || BB_BUILTIN_DEVICES[id] || !BB_CUSTOM_DEVICES[id]) return false;
    delete BB_CUSTOM_DEVICES[id];
    persistCustomDevices();
    return true;
  }

  function isCustomDevice(id) {
    return !!id && !BB_BUILTIN_DEVICES[id] && !!BB_CUSTOM_DEVICES[id];
  }

  loadCustomDevices();

  var DEFAULT_BB_MAGNETICS = {
    coreCat: 'ferrite',
    coreVendor: '东磁',
    coreGrade: 'DMR95',
    k: 24.5,
    alpha: 1.42,
    beta: 2.68,
    bsat: 0.41,
    ae: 220e-6,     // m^2 (220 mm^2)
    ve: 24000e-9,   // m^3 (24000 mm^3)
    le: 109e-3,     // m   (109 mm)
    turns: 5,
    wireType: 'flat',
    tcu: 90,
    scu: 12.0,      // mm^2
    lcu: 0.42,      // m
    dim: 0.50,      // mm
    layers: 1.5
  };

  var DEFAULT_BB_CAPS = {
    cLUnit: 1000e-6,  // 1000 uF per electrolytic cap on 19.2V side
    cLCount: 6,
    esrLUnit: 0.024,  // 24 mOhm per cap -> 4.0 mOhm total
    iRipLUnit: 3.5,   // A rms rated ripple per cap
    cHUnit: 680e-6,   // 680 uF per electrolytic cap on 50V side
    cHCount: 6,
    esrHUnit: 0.028,  // 28 mOhm per cap -> 4.67 mOhm total
    iRipHUnit: 3.2,   // A rms rated ripple per cap
    rBusL: 0.00015,   // 0.15 mOhm low-side busbar/PCB stray resistance
    rBusH: 0.00030    // 0.30 mOhm high-side busbar/PCB stray resistance
  };

  var DEFAULT_BB_PARAMS = {
    mode: 'boost',          // 'boost' (VL -> VH) | 'buck' (VH -> VL)
    vL: 19.2,               // V low-voltage side (default input)
    vH: 50.0,               // V high-voltage side (default output)
    pOut: 4000,             // W
    nPhases: 4,             // 2 | 3 | 4
    ctrlMode: 'CCM',        // 'CCM' | 'TCM' | 'OPT_EFF'
    fs: 100e3,              // Hz (CCM switching frequency)
    fsMin: 20e3,            // Hz (TCM / OPT_EFF lower bound)
    fsMax: 250e3,           // Hz (TCM / OPT_EFF upper bound)
    tcmIrevMargin: 3.0,     // A extra ZVS reverse current margin
    optAllowPhaseShed: true,
    optAllowTcm: true,
    L: 4.7e-6,              // H per-phase inductance
    rShuntUnit: 0.0003,     // Ohm (0.3 mOhm per sense resistor)
    rShuntNpar: 1,          // parallel sense resistors per phase
    rShunt: 0.0003,         // Ohm effective shunt per phase (rShuntUnit / rShuntNpar)
    td: 60e-9,              // s dead time
    pkgPreset: 'TOLT',      // 'TOLT' | 'DFN5x6'
    linkDevices: true,      // QH and QL share same model by default
    qhDevId: 'tolt_100_1m4',
    qlDevId: 'tolt_100_1m4',
    nParH: 2,
    nParL: 2,
    useNonlinearZvs: true,
    thermalMode: 'manual',  // 'manual' | 'coupled'
    tj: 85,
    tAmb: 40,
    rthHs: 0.35,            // °C/W shared MOSFET heatsink thermal resistance
    rthJhsH: 0.45,          // °C/W per-chip junction-to-heatsink
    rthJhsL: 0.45,
    rthInd: 1.8,            // °C/W per-inductor ambient thermal resistance
    tjH: 85,
    tjL: 85,
    tInd: 85,
    qhDev: null,
    qlDev: null,
    mag: null,
    cap: null
  };

  var BB_OPERATING_PRESETS = [
    {
      id: 'bb_4kw_boost_4ph_tolt',
      label: '4kW 19.2→50V 4相 Boost (TOLT)',
      desc: '4000W · 19.2V→50V Boost · 4路交错 · 100V TOLT 1.4mΩ×2并 · 0.3mΩ采样 · CCM 100kHz',
      overrides: {
        mode: 'boost', vL: 19.2, vH: 50.0, pOut: 4000, nPhases: 4,
        ctrlMode: 'CCM', fs: 100e3, fsMin: 20e3, fsMax: 250e3, tcmIrevMargin: 3.0,
        optAllowPhaseShed: true, optAllowTcm: true,
        L: 4.7e-6, rShuntUnit: 0.0003, rShuntNpar: 1, rShunt: 0.0003, td: 60e-9,
        pkgPreset: 'TOLT', linkDevices: true,
        qhDevId: 'tolt_100_1m4', qlDevId: 'tolt_100_1m4', nParH: 2, nParL: 2,
        rthJhsH: 0.45, rthJhsL: 0.45
      }
    },
    {
      id: 'bb_4kw_buck_4ph_tolt',
      label: '4kW 50→19.2V 4相 Buck (反向)',
      desc: '4000W · 50V→19.2V Buck 反向回馈 · 4路交错 · 100V TOLT · CCM 100kHz',
      overrides: {
        mode: 'buck', vL: 19.2, vH: 50.0, pOut: 4000, nPhases: 4,
        ctrlMode: 'CCM', fs: 100e3, fsMin: 20e3, fsMax: 250e3, tcmIrevMargin: 3.0,
        optAllowPhaseShed: true, optAllowTcm: true,
        L: 4.7e-6, rShuntUnit: 0.0003, rShuntNpar: 1, rShunt: 0.0003, td: 60e-9,
        pkgPreset: 'TOLT', linkDevices: true,
        qhDevId: 'tolt_100_1m4', qlDevId: 'tolt_100_1m4', nParH: 2, nParL: 2,
        rthJhsH: 0.45, rthJhsL: 0.45
      }
    },
    {
      id: 'bb_4kw_tcm_4ph',
      label: '4kW 4相 TCM 软开关 (2.2µH)',
      desc: '4000W · 19.2V→50V · 4路交错 TCM 三角电流 ZVS 软开关 · L=2.2µH · 变频控制',
      overrides: {
        mode: 'boost', vL: 19.2, vH: 50.0, pOut: 4000, nPhases: 4,
        ctrlMode: 'TCM', fs: 85e3, fsMin: 25e3, fsMax: 250e3, tcmIrevMargin: 3.5,
        optAllowPhaseShed: true, optAllowTcm: true,
        L: 2.2e-6, rShuntUnit: 0.0003, rShuntNpar: 1, rShunt: 0.0003, td: 60e-9,
        pkgPreset: 'TOLT', linkDevices: true,
        qhDevId: 'tolt_100_1m4', qlDevId: 'tolt_100_1m4', nParH: 2, nParL: 2,
        rthJhsH: 0.45, rthJhsL: 0.45
      }
    },
    {
      id: 'bb_4kw_dfn56_opt',
      label: '4kW 4相 DFN5×6 + 最优效率',
      desc: '4000W · 19.2V→50V · 4路交错 · DFN5×6 2.6mΩ · 自动最优效率控制 (变频+CCM/TCM+切相)',
      overrides: {
        mode: 'boost', vL: 19.2, vH: 50.0, pOut: 4000, nPhases: 4,
        ctrlMode: 'OPT_EFF', fs: 100e3, fsMin: 25e3, fsMax: 220e3, tcmIrevMargin: 3.0,
        optAllowPhaseShed: true, optAllowTcm: true,
        L: 4.7e-6, rShuntUnit: 0.0003, rShuntNpar: 1, rShunt: 0.0003, td: 60e-9,
        pkgPreset: 'DFN5x6', linkDevices: true,
        qhDevId: 'dfn56_100_2m6', qlDevId: 'dfn56_100_2m6', nParH: 2, nParL: 2,
        rthJhsH: 0.95, rthJhsL: 0.95
      }
    }
  ];

  function createParams(presetId) {
    var preset = BB_OPERATING_PRESETS[0];
    if (presetId) {
      for (var i = 0; i < BB_OPERATING_PRESETS.length; i++) {
        if (BB_OPERATING_PRESETS[i].id === presetId) {
          preset = BB_OPERATING_PRESETS[i];
          break;
        }
      }
    }
    var p = cloneObj(DEFAULT_BB_PARAMS);
    var ov = preset.overrides || {};
    for (var k in ov) {
      if (Object.prototype.hasOwnProperty.call(ov, k)) {
        p[k] = ov[k];
      }
    }
    p.qhDev = getDevice(p.qhDevId);
    p.qlDev = getDevice(p.qlDevId);
    p.mag = cloneObj(DEFAULT_BB_MAGNETICS);
    p.cap = cloneObj(DEFAULT_BB_CAPS);
    return p;
  }

  DABCyclo.BBPresets = {
    BB_BUILTIN_DEVICES: BB_BUILTIN_DEVICES,
    DEFAULT_BB_MAGNETICS: DEFAULT_BB_MAGNETICS,
    DEFAULT_BB_CAPS: DEFAULT_BB_CAPS,
    DEFAULT_BB_PARAMS: DEFAULT_BB_PARAMS,
    BB_OPERATING_PRESETS: BB_OPERATING_PRESETS,
    cloneObj: cloneObj,
    createParams: createParams,
    getDevices: getDevices,
    getDevice: getDevice,
    saveCustomDevice: saveCustomDevice,
    deleteCustomDevice: deleteCustomDevice,
    isCustomDevice: isCustomDevice
  };
})(window);
