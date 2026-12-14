(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  var DEVICES = {
    lv_100_1m2: {
      id: 'lv_100_1m2',
      name: 'IPT015N10N5×2 100V/1.2mΩ (低压并联)',
      type: 'LV Si MOSFET ×2',
      vdsMax: 100,
      rds25: 0.0012,
      alphaT: 0.0055,
      tr: 15e-9,
      tf: 14e-9,
      coss: 1800e-12,
      vf: 0.85,
      rd: 0.003,
      qrr: 80e-9,
      qg: 120e-9,
      vgs: 10
    },
    sic_650_25: {
      id: 'sic_650_25',
      name: 'C3M0025065D 650V/25mΩ SiC',
      type: 'SiC MOSFET',
      vdsMax: 650,
      rds25: 0.025,
      alphaT: 0.0055,
      tr: 13e-9,
      tf: 11e-9,
      coss: 185e-12,
      vf: 3.1,
      rd: 0.025,
      qrr: 95e-9,
      qg: 76e-9,
      vgs: 18
    },
    sic_650_45: {
      id: 'sic_650_45',
      name: 'C3M0045065D 650V/45mΩ SiC',
      type: 'SiC MOSFET',
      vdsMax: 650,
      rds25: 0.045,
      alphaT: 0.0055,
      tr: 14e-9,
      tf: 12e-9,
      coss: 115e-12,
      vf: 3.2,
      rd: 0.035,
      qrr: 75e-9,
      qg: 52e-9,
      vgs: 18
    },
    sic_1200_32: {
      id: 'sic_1200_32',
      name: 'C3M0032120D 1200V/32mΩ SiC',
      type: 'SiC MOSFET',
      vdsMax: 1200,
      rds25: 0.032,
      alphaT: 0.0050,
      tr: 18e-9,
      tf: 15e-9,
      coss: 130e-12,
      vf: 3.6,
      rd: 0.030,
      qrr: 120e-9,
      qg: 85e-9,
      vgs: 18
    },
    gan_650_50: {
      id: 'gan_650_50',
      name: 'GS66508B 650V/50mΩ GaN',
      type: 'GaN HEMT',
      vdsMax: 650,
      rds25: 0.050,
      alphaT: 0.0065,
      tr: 6e-9,
      tf: 5e-9,
      coss: 65e-12,
      vf: 2.4,
      rd: 0.050,
      qrr: 0,
      qg: 6.5e-9,
      vgs: 6
    },
    si_600_40: {
      id: 'si_600_40',
      name: 'IPW60R040C7 600V/40mΩ CoolMOS',
      type: 'Si SJ-MOSFET',
      vdsMax: 600,
      rds25: 0.040,
      alphaT: 0.0075,
      tr: 26e-9,
      tf: 22e-9,
      coss: 220e-12,
      vf: 0.95,
      rd: 0.025,
      qrr: 680e-9,
      qg: 110e-9,
      vgs: 12
    }
  };

  var CUSTOM_DEV_STORAGE_KEY = 'dab_custom_mosfets_v1';
  var BUILTIN_DEVICE_IDS = Object.keys(DEVICES);

  function loadCustomDevices() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(CUSTOM_DEV_STORAGE_KEY);
      if (!raw) return;
      var list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (var i = 0; i < list.length; i++) {
          var d = list[i];
          if (d && d.id && typeof d.rds25 === 'number') {
            DEVICES[d.id] = d;
          }
        }
      }
    } catch (e) { /* ignore storage errors */ }
  }

  function persistCustomDevices() {
    try {
      if (!global.localStorage) return;
      var out = [];
      var keys = Object.keys(DEVICES);
      for (var i = 0; i < keys.length; i++) {
        if (BUILTIN_DEVICE_IDS.indexOf(keys[i]) < 0) {
          out.push(DEVICES[keys[i]]);
        }
      }
      global.localStorage.setItem(CUSTOM_DEV_STORAGE_KEY, JSON.stringify(out));
    } catch (e) { /* ignore storage errors */ }
  }

  function saveCustomDevice(dev) {
    if (!dev || !dev.id) return null;
    var copy = cloneObj(dev);
    DEVICES[copy.id] = copy;
    persistCustomDevices();
    return copy;
  }

  function deleteCustomDevice(id) {
    if (!id || BUILTIN_DEVICE_IDS.indexOf(id) >= 0) return false;
    if (!DEVICES[id]) return false;
    delete DEVICES[id];
    persistCustomDevices();
    return true;
  }

  function isCustomDevice(id) {
    return !!id && BUILTIN_DEVICE_IDS.indexOf(id) < 0 && !!DEVICES[id];
  }

  loadCustomDevices();

  var DEFAULT_MAGNETICS = {
    // Transformer Tr (MnZn PC95 Ferrite)
    np: 3,            // primary turns
    aeTr: 3.5e-4,     // m^2 core area (350 mm^2)
    veTr: 4.2e-5,     // m^3 core volume (42000 mm^3)
    leTr: 0.120,      // m magnetic path length (120 mm)
    steinK: 25.8,     // kW/m^3 at f_kHz^alpha * B_T^beta
    steinAlpha: 1.42,
    steinBeta: 2.65,
    // Tr Primary Winding
    trpWireType: 'flat', // flat | litz | round | pcb
    trpScu: 14.0,     // mm^2 copper cross-section
    trpLcu: 0.36,     // m total copper length
    trpTcu: 95,       // degC copper temperature
    trpDim: 0.25,     // mm foil thickness (flat/pcb) or strand dia (litz)
    trpLayers: 2,     // Dowell effective layers
    rTrp: 0.0008,     // fallback / computed Ohm
    // Tr Secondary Winding
    trsWireType: 'litz',
    trsScu: 2.5,      // mm^2
    trsLcu: 2.40,     // m
    trsTcu: 95,       // degC
    trsDim: 0.10,     // mm strand dia
    trsLayers: 3,
    rTrs: 0.018,
    // Secondary Resonant Inductor Lr & Resonant Capacitor Cr
    nLr: 12,          // turns
    aeLr: 2.2e-4,     // m^2
    veLr: 2.4e-5,     // m^3
    leLr: 0.109,      // m
    lrSteinK: 25.8,
    lrSteinAlpha: 1.42,
    lrSteinBeta: 2.65,
    lrWireType: 'litz',
    lrScu: 3.0,       // mm^2
    lrLcu: 1.10,      // m
    lrTcu: 90,        // degC
    lrDim: 0.10,      // mm
    lrLayers: 2,
    rLr: 0.020,
    esrCr: 0.012,     // Ohm film capacitor ESR
    // DC Bus Capacitor
    cdc: 680e-6,      // F
    esrCdc: 0.001,    // Ohm
    // Output Shunt Capacitor Cac & 2-Stage Output LC Filter
    cac: 4.7e-6,      // F
    esrCac: 0.015,    // Ohm
    lf1: 220e-6,      // H Stage-1 inductor
    esrLf1: 0.018,    // Ohm
    cf1: 2.2e-6,      // F Stage-1 capacitor
    esrCf1: 0.012,    // Ohm
    lf2: 100e-6,      // H Stage-2 inductor
    esrLf2: 0.012,    // Ohm
    cf2: 1.0e-6,      // F Stage-2 capacitor
    esrCf2: 0.010     // Ohm
  };

  var DEFAULT_BASE_PARAMS = {
    dir: 1,                  // +1: DC->AC (Lm on primary), -1: AC->DC (Lm on secondary)
    vdc: 40,                 // V
    vacRms: 230,             // V
    fg: 50,                  // Hz
    pOut: 3680,              // W
    useFrozenPoint: true,    // freeze instantaneous AC point by default
    vacInst: 230 * Math.SQRT2, // V instantaneous AC voltage
    pInst: 3680,             // W instantaneous load power magnitude
    opPointPreset: 'pos_rated', // pos_rated | neg_rated | light_load | custom
    phiDeg: 0,               // deg power factor angle
    fs: 100e3,               // Hz
    n: 1 / 7,                // Np / Ns = 1 : 7
    lr: 30e-6,               // H (secondary-side resonant inductor)
    cr: 1 / (Math.pow(2 * Math.PI * 80e3, 2) * 30e-6), // 131.93 nF -> fr = 80.0 kHz
    lm: 1e-3 / 49,           // 20.41 uH (HV 1mH referred to LV primary side)
    td: 150e-9,              // s
    modMode: 'SPS',          // SPS | EPS | DPS | TPS
    optMode: 'sps_track',    // manual | sps_track | max_eff | min_rms | max_zvs
    allowVarFs: false,       // joint variable switching frequency optimization
    fsMin: 82e3,             // Hz
    fsMax: 300e3,            // Hz
    ctrlMode: 'auto',        // kept synced with optMode ('manual' vs auto)
    autoOptInner: true,
    dPhi: 0.25,
    d1: 0,
    d2: 0,
    commMode: 'adaptive',    // adaptive | four_step
    thetaDeg: 90,
    tj: 85,
    priDevId: 'lv_100_1m2',
    secDevId: 'sic_650_25',
    priDev: null,
    secDev: null,
    mag: null
  };

  var OPERATING_PRESETS = [
    {
      id: 'lv_40v_3k68',
      label: '3.68 kW 40V↔230V (1:7 谐振)',
      desc: '3.68 kW · 40V↔230V · Lr=30µH, fr=80kHz · 1:7 · 高压1mH折算原边20.4µH',
      overrides: {
        dir: 1, vdc: 40, vacRms: 230, fg: 50, pOut: 3680,
        useFrozenPoint: true, vacInst: 230 * Math.SQRT2, pInst: 3680, opPointPreset: 'pos_rated',
        phiDeg: 0,
        fs: 100e3, fsMin: 82e3, fsMax: 300e3, n: 1 / 7,
        lr: 30e-6, cr: 1 / (Math.pow(2 * Math.PI * 80e3, 2) * 30e-6),
        lm: 1e-3 / 49, td: 150e-9,
        modMode: 'SPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0, d2: 0, commMode: 'adaptive', thetaDeg: 90, tj: 85,
        priDevId: 'lv_100_1m2', secDevId: 'sic_650_25',
        magOverrides: { rTrp: 0.0008, rTrs: 0.018, np: 3, esrCdc: 0.001 }
      }
    }
  ];

  function cloneObj(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createParams(presetId) {
    var preset = OPERATING_PRESETS[0];
    if (presetId) {
      for (var i = 0; i < OPERATING_PRESETS.length; i++) {
        if (OPERATING_PRESETS[i].id === presetId) {
          preset = OPERATING_PRESETS[i];
          break;
        }
      }
    }
    var p = cloneObj(DEFAULT_BASE_PARAMS);
    var ov = preset.overrides;
    for (var k in ov) {
      if (Object.prototype.hasOwnProperty.call(ov, k)) {
        p[k] = ov[k];
      }
    }
    p.priDev = cloneObj(DEVICES[p.priDevId] || DEVICES.sic_650_45);
    p.secDev = cloneObj(DEVICES[p.secDevId] || DEVICES.sic_650_45);
    p.mag = cloneObj(DEFAULT_MAGNETICS);
    if (ov.magOverrides) {
      for (var mk in ov.magOverrides) {
        if (Object.prototype.hasOwnProperty.call(ov.magOverrides, mk)) {
          p.mag[mk] = ov.magOverrides[mk];
        }
      }
    }
    delete p.magOverrides;
    return p;
  }

  DABCyclo.Presets = {
    DEVICES: DEVICES,
    BUILTIN_DEVICE_IDS: BUILTIN_DEVICE_IDS,
    DEFAULT_MAGNETICS: DEFAULT_MAGNETICS,
    OPERATING_PRESETS: OPERATING_PRESETS,
    cloneObj: cloneObj,
    createParams: createParams,
    saveCustomDevice: saveCustomDevice,
    deleteCustomDevice: deleteCustomDevice,
    isCustomDevice: isCustomDevice
  };
})(window);
