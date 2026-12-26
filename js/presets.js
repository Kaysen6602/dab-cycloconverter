(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  var PRI_BUILTIN_DEVICES = {
    lv_100_1m2: {
      id: 'lv_100_1m2',
      name: 'IPT012N10N5 100V/1.2mΩ (OptiMOS 5)',
      type: 'LV Si MOSFET',
      vdsMax: 100,
      rds25: 0.0012,
      alphaT: 0.0055,
      tr: 15e-9,
      tf: 14e-9,
      coss: 1800e-12,
      cossGamma: 0.42,
      vCossRef: 50,
      vf: 0.85,
      rd: 0.003,
      qrr: 80e-9,
      qg: 120e-9,
      vgs: 10
    },
    lv_100_1m5: {
      id: 'lv_100_1m5',
      name: 'IPT015N10N5 100V/1.5mΩ (Infineon)',
      type: 'LV Si MOSFET',
      vdsMax: 100,
      rds25: 0.0015,
      alphaT: 0.0055,
      tr: 15e-9,
      tf: 14e-9,
      coss: 1800e-12,
      cossGamma: 0.42,
      vCossRef: 50,
      vf: 0.85,
      rd: 0.003,
      qrr: 80e-9,
      qg: 120e-9,
      vgs: 10
    },
    lv_80_1m0: {
      id: 'lv_80_1m0',
      name: 'IPT010N08NM5 80V/1.0mΩ (OptiMOS 5)',
      type: 'LV Si MOSFET',
      vdsMax: 80,
      rds25: 0.0010,
      alphaT: 0.0055,
      tr: 14e-9,
      tf: 12e-9,
      coss: 2100e-12,
      cossGamma: 0.42,
      vCossRef: 40,
      vf: 0.82,
      rd: 0.0025,
      qrr: 72e-9,
      qg: 135e-9,
      vgs: 10
    },
    lv_150_3m9: {
      id: 'lv_150_3m9',
      name: 'IPT039N15N5 150V/3.9mΩ (OptiMOS 5)',
      type: 'LV Si MOSFET',
      vdsMax: 150,
      rds25: 0.0039,
      alphaT: 0.0060,
      tr: 18e-9,
      tf: 15e-9,
      coss: 920e-12,
      cossGamma: 0.42,
      vCossRef: 75,
      vf: 0.90,
      rd: 0.005,
      qrr: 110e-9,
      qg: 85e-9,
      vgs: 10
    },
    lv_gan_100_1m8: {
      id: 'lv_gan_100_1m8',
      name: 'EPC2302 100V/1.8mΩ (eGaN FET)',
      type: 'GaN HEMT',
      vdsMax: 100,
      rds25: 0.0018,
      alphaT: 0.0065,
      tr: 4e-9,
      tf: 3.5e-9,
      coss: 760e-12,
      cossGamma: 0.25,
      vCossRef: 50,
      vf: 1.9,
      rd: 0.004,
      qrr: 0,
      qg: 23e-9,
      vgs: 5
    }
  };

  var SEC_BUILTIN_DEVICES = {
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
      cossGamma: 0.42,
      vCossRef: 400,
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
      cossGamma: 0.42,
      vCossRef: 400,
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
      cossGamma: 0.42,
      vCossRef: 800,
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
      cossGamma: 0.25,
      vCossRef: 400,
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
      cossGamma: 0.42,
      vCossRef: 400,
      vf: 0.95,
      rd: 0.025,
      qrr: 680e-9,
      qg: 110e-9,
      vgs: 12
    }
  };

  var PRI_STORAGE_KEY = 'dab_custom_mos_pri_v1';
  var SEC_STORAGE_KEY = 'dab_custom_mos_sec_v1';
  var PRI_CUSTOM_DEVICES = {};
  var SEC_CUSTOM_DEVICES = {};

  function getBuiltinMap(side) {
    return side === 'sec' ? SEC_BUILTIN_DEVICES : PRI_BUILTIN_DEVICES;
  }

  function getCustomMap(side) {
    return side === 'sec' ? SEC_CUSTOM_DEVICES : PRI_CUSTOM_DEVICES;
  }

  function getStorageKey(side) {
    return side === 'sec' ? SEC_STORAGE_KEY : PRI_STORAGE_KEY;
  }

  function loadSideCustomDevices(side) {
    var map = getCustomMap(side);
    try {
      var raw = global.localStorage && global.localStorage.getItem(getStorageKey(side));
      if (!raw) return;
      var list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (var i = 0; i < list.length; i++) {
          var d = list[i];
          if (d && d.id && typeof d.rds25 === 'number') {
            map[d.id] = d;
          }
        }
      }
    } catch (e) { /* ignore storage errors */ }
  }

  function persistSideCustomDevices(side) {
    var map = getCustomMap(side);
    try {
      if (!global.localStorage) return;
      var out = [];
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++) out.push(map[keys[i]]);
      global.localStorage.setItem(getStorageKey(side), JSON.stringify(out));
    } catch (e) { /* ignore storage errors */ }
  }

  function getDevices(side) {
    var builtins = getBuiltinMap(side);
    var customs = getCustomMap(side);
    var merged = {};
    var k;
    for (k in builtins) {
      if (Object.prototype.hasOwnProperty.call(builtins, k)) merged[k] = builtins[k];
    }
    for (k in customs) {
      if (Object.prototype.hasOwnProperty.call(customs, k)) merged[k] = customs[k];
    }
    return merged;
  }

  function getDevice(side, id) {
    var map = getDevices(side);
    if (map[id]) return cloneObj(map[id]);
    var keys = Object.keys(map);
    return keys.length ? cloneObj(map[keys[0]]) : null;
  }

  function saveCustomDevice(side, dev) {
    if (!dev || !dev.id) return null;
    var s = side === 'sec' ? 'sec' : 'pri';
    var copy = cloneObj(dev);
    getCustomMap(s)[copy.id] = copy;
    persistSideCustomDevices(s);
    return copy;
  }

  function deleteCustomDevice(side, id) {
    var s = side === 'sec' ? 'sec' : 'pri';
    var customs = getCustomMap(s);
    if (!id || getBuiltinMap(s)[id] || !customs[id]) return false;
    delete customs[id];
    persistSideCustomDevices(s);
    return true;
  }

  function isCustomDevice(side, id) {
    var s = side === 'sec' ? 'sec' : 'pri';
    return !!id && !getBuiltinMap(s)[id] && !!getCustomMap(s)[id];
  }

  loadSideCustomDevices('pri');
  loadSideCustomDevices('sec');

  var CORE_CAT_LABELS = {
    ferrite: '铁氧体 (Ferrite)',
    powder: '磁粉芯 (Powder Core)',
    nanocrystalline: '纳米晶 / 非晶'
  };

  var CORE_STORAGE_KEY = 'dab_custom_core_materials_v1';

  var BUILTIN_CORE_MATERIALS = [
    // 铁氧体 - 东磁 (DMEGC)
    { cat: 'ferrite', vendor: '东磁', grade: 'DMR95', k: 24.5, alpha: 1.42, beta: 2.68, bsat: 0.41, builtin: true },
    { cat: 'ferrite', vendor: '东磁', grade: 'DMR96A', k: 19.8, alpha: 1.44, beta: 2.70, bsat: 0.42, builtin: true },
    { cat: 'ferrite', vendor: '东磁', grade: 'DMR96B', k: 18.2, alpha: 1.46, beta: 2.72, bsat: 0.42, builtin: true },
    { cat: 'ferrite', vendor: '东磁', grade: 'DMR44', k: 34.0, alpha: 1.38, beta: 2.62, bsat: 0.39, builtin: true },
    { cat: 'ferrite', vendor: '东磁', grade: 'DMR47', k: 28.5, alpha: 1.40, beta: 2.65, bsat: 0.41, builtin: true },
    { cat: 'ferrite', vendor: '东磁', grade: 'DMR51W', k: 15.5, alpha: 1.55, beta: 2.75, bsat: 0.38, builtin: true },
    // 铁氧体 - TDK
    { cat: 'ferrite', vendor: 'TDK', grade: 'PC95', k: 25.8, alpha: 1.42, beta: 2.65, bsat: 0.41, builtin: true },
    { cat: 'ferrite', vendor: 'TDK', grade: 'PC96', k: 20.2, alpha: 1.45, beta: 2.70, bsat: 0.42, builtin: true },
    { cat: 'ferrite', vendor: 'TDK', grade: 'PC40', k: 42.0, alpha: 1.36, beta: 2.58, bsat: 0.39, builtin: true },
    { cat: 'ferrite', vendor: 'TDK', grade: 'PC200', k: 14.8, alpha: 1.62, beta: 2.80, bsat: 0.38, builtin: true },
    // 铁氧体 - 天通 (TDG)
    { cat: 'ferrite', vendor: '天通', grade: 'TP4W', k: 24.0, alpha: 1.43, beta: 2.66, bsat: 0.41, builtin: true },
    { cat: 'ferrite', vendor: '天通', grade: 'TP4H', k: 21.0, alpha: 1.45, beta: 2.68, bsat: 0.41, builtin: true },
    { cat: 'ferrite', vendor: '天通', grade: 'TP4A', k: 33.0, alpha: 1.39, beta: 2.60, bsat: 0.39, builtin: true },
    // 铁氧体 - 飞磁 (Ferroxcube)
    { cat: 'ferrite', vendor: '飞磁', grade: '3C95', k: 25.0, alpha: 1.43, beta: 2.66, bsat: 0.41, builtin: true },
    { cat: 'ferrite', vendor: '飞磁', grade: '3C97', k: 20.8, alpha: 1.45, beta: 2.70, bsat: 0.41, builtin: true },
    { cat: 'ferrite', vendor: '飞磁', grade: '3F36', k: 16.5, alpha: 1.54, beta: 2.75, bsat: 0.39, builtin: true },
    // 磁粉芯 - 铂科 (Poco)
    { cat: 'powder', vendor: '铂科', grade: 'NPC', k: 82.0, alpha: 1.38, beta: 2.12, bsat: 1.05, builtin: true },
    { cat: 'powder', vendor: '铂科', grade: 'NPH', k: 105.0, alpha: 1.36, beta: 2.08, bsat: 1.50, builtin: true },
    { cat: 'powder', vendor: '铂科', grade: 'NPV', k: 64.0, alpha: 1.42, beta: 2.15, bsat: 1.25, builtin: true },
    { cat: 'powder', vendor: '铂科', grade: 'NPS', k: 90.0, alpha: 1.37, beta: 2.10, bsat: 1.05, builtin: true },
    { cat: 'powder', vendor: '铂科', grade: 'NPF', k: 52.0, alpha: 1.45, beta: 2.18, bsat: 0.95, builtin: true },
    // 磁粉芯 - 美磁 (Magnetics)
    { cat: 'powder', vendor: '美磁', grade: 'Kool Mµ 60µ', k: 88.0, alpha: 1.40, beta: 2.12, bsat: 1.05, builtin: true },
    { cat: 'powder', vendor: '美磁', grade: 'High Flux 60µ', k: 118.0, alpha: 1.35, beta: 2.05, bsat: 1.50, builtin: true },
    { cat: 'powder', vendor: '美磁', grade: 'XFlux 60µ', k: 135.0, alpha: 1.34, beta: 2.04, bsat: 1.60, builtin: true },
    { cat: 'powder', vendor: '美磁', grade: 'MPP 60µ', k: 48.0, alpha: 1.46, beta: 2.20, bsat: 0.75, builtin: true },
    // 磁粉芯 - 东睦科达
    { cat: 'powder', vendor: '东睦科达', grade: 'KSF', k: 86.0, alpha: 1.39, beta: 2.12, bsat: 1.05, builtin: true },
    { cat: 'powder', vendor: '东睦科达', grade: 'KSH', k: 112.0, alpha: 1.36, beta: 2.06, bsat: 1.50, builtin: true },
    // 纳米晶 / 非晶
    { cat: 'nanocrystalline', vendor: '安泰科技', grade: '1K107 (纳米晶)', k: 12.5, alpha: 1.55, beta: 2.10, bsat: 1.20, builtin: true },
    { cat: 'nanocrystalline', vendor: '安泰科技', grade: '1K101 (铁基非晶)', k: 45.0, alpha: 1.48, beta: 2.05, bsat: 1.56, builtin: true }
  ];

  var CORE_MATERIALS = [];

  function loadCoreMaterials() {
    CORE_MATERIALS = cloneObj(BUILTIN_CORE_MATERIALS);
    try {
      var raw = global.localStorage && global.localStorage.getItem(CORE_STORAGE_KEY);
      if (!raw) return;
      var list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (var i = 0; i < list.length; i++) {
          var m = list[i];
          if (m && m.cat && m.vendor && m.grade) {
            m.builtin = false;
            upsertCoreItem(m);
          }
        }
      }
    } catch (e) { /* ignore storage errors */ }
  }

  function upsertCoreItem(entry) {
    for (var i = 0; i < CORE_MATERIALS.length; i++) {
      var c = CORE_MATERIALS[i];
      if (c.cat === entry.cat && c.vendor === entry.vendor && c.grade === entry.grade) {
        CORE_MATERIALS[i] = entry;
        return;
      }
    }
    CORE_MATERIALS.push(entry);
  }

  function persistCustomCoreMaterials() {
    try {
      if (!global.localStorage) return;
      var custom = [];
      for (var i = 0; i < CORE_MATERIALS.length; i++) {
        if (!CORE_MATERIALS[i].builtin) custom.push(CORE_MATERIALS[i]);
      }
      global.localStorage.setItem(CORE_STORAGE_KEY, JSON.stringify(custom));
    } catch (e) { /* ignore storage errors */ }
  }

  function getCoreCategories() {
    var seen = {};
    var out = [];
    for (var i = 0; i < CORE_MATERIALS.length; i++) {
      var cat = CORE_MATERIALS[i].cat;
      if (!seen[cat]) {
        seen[cat] = true;
        out.push({ id: cat, label: CORE_CAT_LABELS[cat] || cat });
      }
    }
    return out;
  }

  function getCoreVendors(cat) {
    var seen = {};
    var out = [];
    for (var i = 0; i < CORE_MATERIALS.length; i++) {
      var m = CORE_MATERIALS[i];
      if (m.cat === cat && !seen[m.vendor]) {
        seen[m.vendor] = true;
        out.push(m.vendor);
      }
    }
    return out;
  }

  function getCoreGrades(cat, vendor) {
    var out = [];
    for (var i = 0; i < CORE_MATERIALS.length; i++) {
      var m = CORE_MATERIALS[i];
      if (m.cat === cat && m.vendor === vendor) {
        out.push(cloneObj(m));
      }
    }
    return out;
  }

  function findCoreMaterial(cat, vendor, grade) {
    for (var i = 0; i < CORE_MATERIALS.length; i++) {
      var m = CORE_MATERIALS[i];
      if (m.cat === cat && m.vendor === vendor && m.grade === grade) {
        return cloneObj(m);
      }
    }
    return null;
  }

  function saveCustomCoreMaterial(entry) {
    if (!entry || !entry.cat || !entry.vendor || !entry.grade) return null;
    var item = {
      cat: String(entry.cat),
      vendor: String(entry.vendor).trim(),
      grade: String(entry.grade).trim(),
      k: Math.max(Number(entry.k) || 25, 0.1),
      alpha: Math.max(Number(entry.alpha) || 1.4, 0.2),
      beta: Math.max(Number(entry.beta) || 2.5, 0.5),
      bsat: Math.max(Number(entry.bsat) || 0.4, 0.05),
      builtin: false
    };
    upsertCoreItem(item);
    persistCustomCoreMaterials();
    return cloneObj(item);
  }

  function deleteCustomCoreMaterial(cat, vendor, grade) {
    for (var i = 0; i < CORE_MATERIALS.length; i++) {
      var m = CORE_MATERIALS[i];
      if (m.cat === cat && m.vendor === vendor && m.grade === grade && !m.builtin) {
        CORE_MATERIALS.splice(i, 1);
        persistCustomCoreMaterials();
        return true;
      }
    }
    return false;
  }

  loadCoreMaterials();

  var DEFAULT_MAGNETICS = {
    // Transformer Tr (Default: Ferrite 东磁 DMR95)
    trCoreId: 'ee5521',
    trCoreModelName: 'EE55/28/21',
    trMltMm: 116,
    trCoreCat: 'ferrite',
    trCoreVendor: '东磁',
    trCoreGrade: 'DMR95',
    trBsat: 0.41,
    trTcore: 90,      // degC core operating temperature
    np: 3,            // primary turns
    aeTr: 3.5e-4,     // m^2 core area (350 mm^2)
    veTr: 4.2e-5,     // m^3 core volume (42000 mm^3)
    leTr: 0.120,      // m magnetic path length (120 mm)
    steinK: 24.5,     // kW/m^3 at f_kHz^alpha * B_T^beta
    steinAlpha: 1.42,
    steinBeta: 2.68,
    // Tr Primary Winding
    trpWireType: 'flat', // flat | edge | litz | round | pcb
    trpScu: 14.0,     // mm^2 copper cross-section
    trpLcu: 0.36,     // m total copper length
    trpTcu: 95,       // degC copper temperature
    trpDim: 0.25,     // mm foil thickness (flat/pcb) or strand dia (litz/round)
    trpLayers: 2,     // Dowell effective layers
    trpFlatThick: 0.25, trpFlatWidth: 28.0, trpFlatNpar: 2, trpFlatLayers: 2,
    trpEdgeThick: 0.50, trpEdgeWidth: 14.0, trpEdgeNpar: 2, trpEdgeLayers: 1, trpEdgeEta: 0.80, trpEdgeFringe: 1.00, trpEdgeAutoK2d: true, trpEdgeLg: 0.0, trpEdgeNg: 1, trpEdgeDgap: 2.0, trpEdgeMode: 'concentric', trpEdgeGroups: 4, trpEdgeGroupTurns: 2, trpEdgeSym: 'sym',
    trpLitzD: 0.10, trpLitzStrands: 1800, trpLitzLayers: 2,
    trpRoundD: 1.50, trpRoundNpar: 8, trpRoundLayers: 2,
    trpPcbOz: 4, trpPcbWidth: 25.0, trpPcbLayers: 4,
    rTrp: 0.0008,     // fallback / computed Ohm
    // Tr Secondary Winding
    trsWireType: 'litz',
    trsScu: 2.5,      // mm^2
    trsLcu: 2.40,     // m
    trsTcu: 95,       // degC
    trsDim: 0.10,     // mm strand dia
    trsLayers: 3,
    trsFlatThick: 0.20, trsFlatWidth: 12.5, trsFlatNpar: 1, trsFlatLayers: 3,
    trsEdgeThick: 0.40, trsEdgeWidth: 6.25, trsEdgeNpar: 1, trsEdgeLayers: 1, trsEdgeEta: 0.80, trsEdgeFringe: 1.00, trsEdgeAutoK2d: true, trsEdgeLg: 0.0, trsEdgeNg: 1, trsEdgeDgap: 2.0, trsEdgeMode: 'concentric', trsEdgeGroups: 1, trsEdgeGroupTurns: 3, trsEdgeSym: 'sym',
    trsLitzD: 0.10, trsLitzStrands: 318, trsLitzLayers: 3,
    trsRoundD: 0.90, trsRoundNpar: 4, trsRoundLayers: 3,
    trsPcbOz: 2, trsPcbWidth: 9.0, trsPcbLayers: 4,
    rTrs: 0.018,
    // IPOS Dual-Transformer Config (T1+T2) & Shared Magnetic Cores
    tr1RatioShare: 0.50,     // T1 share of total turns ratio 1/n (0.2..0.8)
    tr2CoreId: 'ee5521',
    tr2CoreModelName: 'EE55/28/21',
    tr2MltMm: 116,
    tr2CoreCat: 'ferrite',
    tr2CoreVendor: '东磁',
    tr2CoreGrade: 'DMR95',
    tr2Bsat: 0.41,
    tr2Tcore: 90,
    np2: 3,
    aeTr2: 3.5e-4,           // m^2 (350 mm^2)
    veTr2: 4.2e-5,           // m^3 (42000 mm^3)
    leTr2: 0.120,            // m (120 mm)
    steinK2: 24.5,
    steinAlpha2: 1.42,
    steinBeta2: 2.68,
    tr2pWireType: 'flat',
    tr2pScu: 14.0,
    tr2pLcu: 0.36,
    tr2pTcu: 95,
    tr2pDim: 0.25,
    tr2pLayers: 2,
    tr2pFlatThick: 0.25, tr2pFlatWidth: 28.0, tr2pFlatNpar: 2, tr2pFlatLayers: 2,
    tr2pEdgeThick: 0.50, tr2pEdgeWidth: 14.0, tr2pEdgeNpar: 2, tr2pEdgeLayers: 1, tr2pEdgeEta: 0.80, tr2pEdgeFringe: 1.00, tr2pEdgeAutoK2d: true, tr2pEdgeLg: 0.0, tr2pEdgeNg: 1, tr2pEdgeDgap: 2.0, tr2pEdgeMode: 'concentric', tr2pEdgeGroups: 4, tr2pEdgeGroupTurns: 2, tr2pEdgeSym: 'sym',
    tr2pLitzD: 0.10, tr2pLitzStrands: 1800, tr2pLitzLayers: 2,
    tr2pRoundD: 1.50, tr2pRoundNpar: 8, tr2pRoundLayers: 2,
    tr2pPcbOz: 4, tr2pPcbWidth: 25.0, tr2pPcbLayers: 4,
    rTrp2: 0.0008,
    tr2sWireType: 'litz',
    tr2sScu: 2.5,
    tr2sLcu: 1.25,
    tr2sTcu: 95,
    tr2sDim: 0.10,
    tr2sLayers: 2,
    tr2sFlatThick: 0.20, tr2sFlatWidth: 12.5, tr2sFlatNpar: 1, tr2sFlatLayers: 2,
    tr2sEdgeThick: 0.40, tr2sEdgeWidth: 6.25, tr2sEdgeNpar: 1, tr2sEdgeLayers: 1, tr2sEdgeEta: 0.80, tr2sEdgeFringe: 1.00, tr2sEdgeAutoK2d: true, tr2sEdgeLg: 0.0, tr2sEdgeNg: 1, tr2sEdgeDgap: 2.0, tr2sEdgeMode: 'concentric', tr2sEdgeGroups: 1, tr2sEdgeGroupTurns: 3, tr2sEdgeSym: 'sym',
    tr2sLitzD: 0.10, tr2sLitzStrands: 318, tr2sLitzLayers: 2,
    tr2sRoundD: 0.90, tr2sRoundNpar: 4, tr2sRoundLayers: 2,
    tr2sPcbOz: 2, tr2sPcbWidth: 9.0, tr2sPcbLayers: 4,
    rTrs2: 0.010,
    // Shared Core ①: T1 & T2 magnetic integration (PQ side leg A defaults)
    trSharedCore: false,
    trSharePol: 'subtractive', // subtractive | additive
    trShareAe: 1.75e-4,        // m^2 (single PQ side leg = 0.5 * 350mm^2)
    trShareVe: 1.6e-5,         // m^3
    trShareK1: 0.50,           // T1 -> shared leg A flux split ratio
    trShareK2: 0.50,           // T2 -> shared leg A flux split ratio
    trShareKLr: 0.20,          // Lr -> shared leg A cross-flux ratio (when lrTrSharedCore also enabled)
    // Shared Core ②: Lr & Tr magnetic integration (PQ side leg B defaults)
    lrTrSharedCore: false,
    lrTrSharePol: 'subtractive', // subtractive | additive
    lrTrShareAe: 2.0e-4,         // m^2 (PQ shared side leg B)
    lrTrShareVe: 1.4e-5,         // m^3
    lrTrShareK1: 0.50,           // Tr/T1 -> shared leg B flux split ratio
    lrTrShareKLr: 0.75,          // Lr -> shared leg B flux split ratio
    lrHasOuterLeg: false,        // false = Lr has no far-right outer leg (remainder returns via left outer leg)
    // Secondary Resonant Inductor Lr (Default: Powder Core 铂科 NPV)
    lrCoreId: 'etd49',
    lrCoreModelName: 'ETD49/25/16',
    lrMltMm: 94,
    lrCoreCat: 'powder',
    lrCoreVendor: '铂科',
    lrCoreGrade: 'NPV',
    lrBsat: 1.25,
    lrTcore: 90,
    nLr: 12,          // turns
    aeLr: 2.2e-4,     // m^2
    veLr: 2.4e-5,     // m^3
    leLr: 0.109,      // m
    lrSteinK: 64.0,
    lrSteinAlpha: 1.42,
    lrSteinBeta: 2.15,
    lrWireType: 'litz',
    lrScu: 3.0,       // mm^2
    lrLcu: 1.10,      // m
    lrTcu: 90,        // degC
    lrDim: 0.10,      // mm
    lrLayers: 2,
    lrFlatThick: 0.30, lrFlatWidth: 10.0, lrFlatNpar: 1, lrFlatLayers: 2,
    lrEdgeThick: 0.50, lrEdgeWidth: 6.0, lrEdgeNpar: 1, lrEdgeLayers: 1, lrEdgeEta: 0.80, lrEdgeFringe: 1.35, lrEdgeAutoK2d: true, lrEdgeLg: 1.2, lrEdgeNg: 1, lrEdgeDgap: 2.0, lrEdgeMode: 'concentric', lrEdgeGroups: 1, lrEdgeGroupTurns: 2, lrEdgeSym: 'sym',
    lrLitzD: 0.10, lrLitzStrands: 382, lrLitzLayers: 2,
    lrRoundD: 1.00, lrRoundNpar: 4, lrRoundLayers: 2,
    lrPcbOz: 3, lrPcbWidth: 10.0, lrPcbLayers: 3,
    rLr: 0.020,
    esrCr: 0.012,     // Ohm film capacitor ESR
    vCrRated: 630,    // V resonant capacitor rated peak voltage
    rBusPri: 0.0005,  // Ohm 40V primary busbar / PCB stray loop resistance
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
    esrCf2: 0.010,    // Ohm
    lGrid: 20e-6,     // H equivalent grid inductance for Bode & FFT
    rGrid: 0.05       // Ohm equivalent grid resistance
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
    trConfig: 'single',      // single | ipos (Primary Parallel / Secondary Series)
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
    smoothTrajectory: false,
    smoothWeight: 1.0,
    zeroCrossMode: 'none',   // none | pfm_tps | burst
    zcVacThresh: 45,         // V instantaneous |vac| threshold for zero-cross hybrid mode
    burstMinPower: 350,      // W minimum pulse power during burst mode
    commMode: 'adaptive',    // adaptive | four_step
    thetaDeg: 90,
    tj: 85,
    priNpar: 2,
    secNpar: 1,
    useNonlinearDeadtime: true,
    thermalMode: 'manual',   // manual | coupled
    tAmb: 40,
    rthPriHs: 0.45,
    rthPriJhs: 0.9,
    rthSecHs: 0.45,
    rthSecJhs: 1.0,
    rthTr: 1.2,
    rthLr: 1.0,
    tjPri: 85,
    tjSec: 85,
    priDevId: 'lv_100_1m5',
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
        fs: 100e3, fsMin: 82e3, fsMax: 300e3, trConfig: 'single', n: 1 / 7,
        lr: 30e-6, cr: 1 / (Math.pow(2 * Math.PI * 80e3, 2) * 30e-6),
        lm: 1e-3 / 49, td: 150e-9,
        modMode: 'SPS', optMode: 'sps_track', allowVarFs: false, ctrlMode: 'auto', autoOptInner: true,
        d1: 0, d2: 0,
        smoothTrajectory: false, smoothWeight: 1.0, zeroCrossMode: 'none', zcVacThresh: 45, burstMinPower: 350,
        commMode: 'adaptive', thetaDeg: 90, tj: 85,
        priNpar: 2, secNpar: 1, useNonlinearDeadtime: true, thermalMode: 'manual',
        tAmb: 40, rthPriHs: 0.45, rthPriJhs: 0.9, rthSecHs: 0.45, rthSecJhs: 1.0, rthTr: 1.2, rthLr: 1.0,
        tjPri: 85, tjSec: 85,
        priDevId: 'lv_100_1m5', secDevId: 'sic_650_25',
        magOverrides: { rTrp: 0.0008, rTrs: 0.018, np: 3, esrCdc: 0.001, rBusPri: 0.0005, vCrRated: 630 }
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
    p.priDev = getDevice('pri', p.priDevId);
    p.secDev = getDevice('sec', p.secDevId);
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
    PRI_BUILTIN_DEVICES: PRI_BUILTIN_DEVICES,
    SEC_BUILTIN_DEVICES: SEC_BUILTIN_DEVICES,
    DEFAULT_MAGNETICS: DEFAULT_MAGNETICS,
    OPERATING_PRESETS: OPERATING_PRESETS,
    CORE_CAT_LABELS: CORE_CAT_LABELS,
    cloneObj: cloneObj,
    createParams: createParams,
    getDevices: getDevices,
    getDevice: getDevice,
    saveCustomDevice: saveCustomDevice,
    deleteCustomDevice: deleteCustomDevice,
    isCustomDevice: isCustomDevice,
    getCoreCategories: getCoreCategories,
    getCoreVendors: getCoreVendors,
    getCoreGrades: getCoreGrades,
    findCoreMaterial: findCoreMaterial,
    saveCustomCoreMaterial: saveCustomCoreMaterial,
    deleteCustomCoreMaterial: deleteCustomCoreMaterial
  };
})(window);
