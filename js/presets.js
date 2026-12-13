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

  var DEFAULT_MAGNETICS = {
    // Transformer Tr (MnZn PC95 Ferrite)
    rTrp: 0.022,      // Ohm primary winding
    rTrs: 0.015,      // Ohm secondary winding
    np: 18,           // primary turns
    aeTr: 3.5e-4,     // m^2 core area
    veTr: 4.2e-5,     // m^3 core volume
    steinK: 25.8,     // kW/m^3 at f_kHz^alpha * B_T^beta
    steinAlpha: 1.42,
    steinBeta: 2.65,
    // Secondary Resonant Inductor Lr & Resonant Capacitor Cr
    rLr: 0.020,       // Ohm winding resistance
    nLr: 12,          // turns
    aeLr: 2.2e-4,     // m^2
    veLr: 2.4e-5,     // m^3
    esrCr: 0.012,     // Ohm film capacitor ESR
    // Filters & DC Bus
    lf: 450e-6,       // H
    rLf: 0.025,       // Ohm
    cf: 4.7e-6,       // F
    esrCf: 0.015,     // Ohm
    cdc: 680e-6,      // F
    esrCdc: 0.020     // Ohm
  };

  var DEFAULT_BASE_PARAMS = {
    dir: 1,                  // +1: DC->AC (Lm on primary), -1: AC->DC (Lm on secondary)
    vdc: 40,                 // V
    vacRms: 230,             // V
    fg: 50,                  // Hz
    pOut: 3680,              // W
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
      label: '3.68 kW 40V→230V (1:7)',
      desc: 'DC→AC · 40V→230V · Lr=30µH, fr=80kHz · 1:7 · 原边Lm,p=20.4µH (折自高压1mH)',
      overrides: {
        dir: 1, vdc: 40, vacRms: 230, fg: 50, pOut: 3680, phiDeg: 0,
        fs: 100e3, fsMin: 82e3, fsMax: 300e3, n: 1 / 7,
        lr: 30e-6, cr: 1 / (Math.pow(2 * Math.PI * 80e3, 2) * 30e-6),
        lm: 1e-3 / 49, td: 150e-9,
        modMode: 'SPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0, d2: 0, commMode: 'adaptive', thetaDeg: 90, tj: 85,
        priDevId: 'lv_100_1m2', secDevId: 'sic_650_25',
        magOverrides: { rTrp: 0.0008, rTrs: 0.018, np: 3, esrCdc: 0.001 }
      }
    },
    {
      id: 'lv_40v_rect',
      label: '3.68 kW 整流 230V→40V',
      desc: 'AC→DC · 230V→40V · Lr=30µH, fr=80kHz · 副边高压侧显示Lm,s=1.00mH',
      overrides: {
        dir: -1, vdc: 40, vacRms: 230, fg: 50, pOut: 3680, phiDeg: 0,
        fs: 100e3, fsMin: 82e3, fsMax: 300e3, n: 1 / 7,
        lr: 30e-6, cr: 1 / (Math.pow(2 * Math.PI * 80e3, 2) * 30e-6),
        lm: 1e-3 / 49, td: 150e-9,
        modMode: 'SPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0, d2: 0, commMode: 'adaptive', thetaDeg: 90, tj: 85,
        priDevId: 'lv_100_1m2', secDevId: 'sic_650_25',
        magOverrides: { rTrp: 0.0008, rTrs: 0.018, np: 3, esrCdc: 0.001 }
      }
    },
    {
      id: 'obc_3k3',
      label: '3.3 kW 400V→220V OBC',
      desc: 'DC→AC · 400V→220V · fs=100kHz, fr=79.6kHz (Fn=1.26) · 原边Lm,p',
      overrides: {
        dir: 1, vdc: 400, vacRms: 220, fg: 50, pOut: 3300, phiDeg: 0,
        fs: 100e3, fsMin: 82e3, fsMax: 300e3, n: 1.25, lr: 40e-6, cr: 100e-9, lm: 600e-6, td: 200e-9,
        modMode: 'SPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0, d2: 0, commMode: 'adaptive', thetaDeg: 90, tj: 85,
        priDevId: 'sic_650_45', secDevId: 'sic_650_45'
      }
    },
    {
      id: 'proto_1k',
      label: '1 kW 实验样机 (EPS)',
      desc: 'DC→AC · 200V→110V · fs=50kHz, fr=42.1kHz (Fn=1.19) · EPS',
      overrides: {
        dir: 1, vdc: 200, vacRms: 110, fg: 50, pOut: 1000, phiDeg: 0,
        fs: 50e3, fsMin: 44e3, fsMax: 90e3, n: 1.25, lr: 65e-6, cr: 220e-9, lm: 800e-6, td: 250e-9,
        modMode: 'EPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0.2, d2: 0, commMode: 'adaptive', thetaDeg: 90, tj: 75,
        priDevId: 'sic_650_45', secDevId: 'sic_650_45'
      }
    },
    {
      id: 'grid_6k6',
      label: '6.6 kW 高功率并网',
      desc: 'DC→AC · 600V→230V · fs=80kHz, fr=66.5kHz (Fn=1.20) · 1200V SiC',
      overrides: {
        dir: 1, vdc: 600, vacRms: 230, fg: 50, pOut: 6600, phiDeg: 0,
        fs: 80e3, fsMin: 70e3, fsMax: 140e3, n: 1.80, lr: 26e-6, cr: 220e-9, lm: 900e-6, td: 200e-9,
        modMode: 'SPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0, d2: 0, commMode: 'adaptive', thetaDeg: 90, tj: 95,
        priDevId: 'sic_1200_32', secDevId: 'sic_650_45'
      }
    },
    {
      id: 'rect_3k3',
      label: '3.3 kW 整流充电 (AC→DC)',
      desc: 'AC→DC · 220V→400V · fs=100kHz, fr=79.6kHz · 副边显示Lm,s',
      overrides: {
        dir: -1, vdc: 400, vacRms: 220, fg: 50, pOut: 3300, phiDeg: 0,
        fs: 100e3, fsMin: 82e3, fsMax: 160e3, n: 1.25, lr: 40e-6, cr: 100e-9, lm: 600e-6, td: 200e-9,
        modMode: 'SPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0, d2: 0, commMode: 'adaptive', thetaDeg: 90, tj: 85,
        priDevId: 'sic_650_45', secDevId: 'sic_650_45'
      }
    },
    {
      id: 'light_hard',
      label: '轻载硬开关观察',
      desc: '450W 轻载 · θg=35° · 观察硬开通与体二极管续流路径',
      overrides: {
        dir: 1, vdc: 400, vacRms: 220, fg: 50, pOut: 450, phiDeg: 0,
        fs: 100e3, fsMin: 82e3, fsMax: 160e3, n: 1.25, lr: 40e-6, cr: 100e-9, lm: 600e-6, td: 200e-9,
        modMode: 'SPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0, d2: 0, commMode: 'adaptive', thetaDeg: 35, tj: 65,
        priDevId: 'sic_650_45', secDevId: 'sic_650_45'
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
    DEFAULT_MAGNETICS: DEFAULT_MAGNETICS,
    OPERATING_PRESETS: OPERATING_PRESETS,
    cloneObj: cloneObj,
    createParams: createParams
  };
})(window);
