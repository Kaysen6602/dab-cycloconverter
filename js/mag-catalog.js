(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  // Standard industrial magnetic core catalog (PQ, EE, ETD, RM, Planar E, Toroid)
  // Dimensions in mm, Ae in mm^2, Ve in mm^3, Le in mm, Aw in mm^2, MLT in mm, surfaceCm2 in cm^2
  var CORE_CATALOG = [
    // --- PQ Series (round center post, excellent EMI shielding & high Ae*Aw) ---
    {
      id: 'pq3230', name: 'PQ32/30', shape: 'PQ', shapeLabel: 'PQ 罐形圆芯',
      ae: 161, amin: 142, ve: 11900, le: 74.6, aw: 122, mlt: 67,
      bw: 19.0, hw: 6.4, centerDim: 13.5, centerDepth: 13.5, isRoundCenter: true,
      outerL: 32.0, outerW: 22.0, outerH: 30.3, surfaceCm2: 46.5, massG: 55,
      unitCostCny: 6.8, maxPowerHint: '0.8–1.5 kW'
    },
    {
      id: 'pq3535', name: 'PQ35/35', shape: 'PQ', shapeLabel: 'PQ 罐形圆芯',
      ae: 196, amin: 163, ve: 17300, le: 87.9, aw: 162, mlt: 75,
      bw: 23.0, hw: 7.0, centerDim: 14.4, centerDepth: 14.4, isRoundCenter: true,
      outerL: 35.1, outerW: 26.0, outerH: 34.8, surfaceCm2: 61.0, massG: 73,
      unitCostCny: 8.5, maxPowerHint: '1.2–2.2 kW'
    },
    {
      id: 'pq4040', name: 'PQ40/40', shape: 'PQ', shapeLabel: 'PQ 罐形圆芯',
      ae: 201, amin: 160, ve: 20500, le: 102.0, aw: 245, mlt: 84,
      bw: 27.6, hw: 8.9, centerDim: 14.9, centerDepth: 14.9, isRoundCenter: true,
      outerL: 40.5, outerW: 28.0, outerH: 39.8, surfaceCm2: 78.0, massG: 95,
      unitCostCny: 11.2, maxPowerHint: '1.8–3.2 kW'
    },
    {
      id: 'pq5050', name: 'PQ50/50', shape: 'PQ', shapeLabel: 'PQ 罐形圆芯',
      ae: 328, amin: 280, ve: 37200, le: 113.0, aw: 352, mlt: 103,
      bw: 34.0, hw: 10.4, centerDim: 20.0, centerDepth: 20.0, isRoundCenter: true,
      outerL: 50.0, outerW: 32.0, outerH: 50.0, surfaceCm2: 114.0, massG: 195,
      unitCostCny: 18.5, maxPowerHint: '3.0–5.5 kW'
    },

    // --- EE & ETD Series ---
    {
      id: 'ee4215', name: 'EE42/21/15', shape: 'EE', shapeLabel: 'EE 矩形中柱',
      ae: 178, amin: 175, ve: 17300, le: 97.0, aw: 256, mlt: 86,
      bw: 28.0, hw: 9.1, centerDim: 12.2, centerDepth: 15.2, isRoundCenter: false,
      outerL: 42.0, outerW: 15.2, outerH: 42.0, surfaceCm2: 68.0, massG: 88,
      unitCostCny: 6.2, maxPowerHint: '1.0–2.0 kW'
    },
    {
      id: 'ee5521', name: 'EE55/28/21', shape: 'EE', shapeLabel: 'EE 矩形中柱',
      ae: 354, amin: 345, ve: 44000, le: 124.0, aw: 375, mlt: 116,
      bw: 35.5, hw: 10.6, centerDim: 17.2, centerDepth: 21.0, isRoundCenter: false,
      outerL: 55.0, outerW: 21.0, outerH: 55.0, surfaceCm2: 118.0, massG: 216,
      unitCostCny: 13.8, maxPowerHint: '2.5–5.0 kW'
    },
    {
      id: 'etd39', name: 'ETD39/20/13', shape: 'ETD', shapeLabel: 'ETD 圆形中柱',
      ae: 125, amin: 123, ve: 11500, le: 92.2, aw: 234, mlt: 74,
      bw: 26.8, hw: 8.7, centerDim: 12.8, centerDepth: 12.8, isRoundCenter: true,
      outerL: 39.1, outerW: 12.8, outerH: 39.6, surfaceCm2: 56.0, massG: 60,
      unitCostCny: 5.8, maxPowerHint: '0.8–1.5 kW'
    },
    {
      id: 'etd49', name: 'ETD49/25/16', shape: 'ETD', shapeLabel: 'ETD 圆形中柱',
      ae: 211, amin: 209, ve: 24000, le: 114.0, aw: 342, mlt: 94,
      bw: 33.4, hw: 10.2, centerDim: 16.7, centerDepth: 16.7, isRoundCenter: true,
      outerL: 48.7, outerW: 16.7, outerH: 49.4, surfaceCm2: 89.0, massG: 124,
      unitCostCny: 10.5, maxPowerHint: '1.8–3.5 kW'
    },
    {
      id: 'etd59', name: 'ETD59/31/22', shape: 'ETD', shapeLabel: 'ETD 圆形中柱',
      ae: 368, amin: 360, ve: 51500, le: 139.0, aw: 496, mlt: 118,
      bw: 42.0, hw: 11.8, centerDim: 22.1, centerDepth: 22.1, isRoundCenter: true,
      outerL: 59.8, outerW: 22.1, outerH: 62.0, surfaceCm2: 142.0, massG: 260,
      unitCostCny: 19.0, maxPowerHint: '3.5–6.5 kW'
    },

    // --- RM Compact Shielded Series ---
    {
      id: 'rm12', name: 'RM12/I', shape: 'RM', shapeLabel: 'RM 紧凑屏蔽芯',
      ae: 146, amin: 125, ve: 8340, le: 56.9, aw: 96, mlt: 61,
      bw: 16.2, hw: 5.9, centerDim: 12.8, centerDepth: 12.8, isRoundCenter: true,
      outerL: 29.8, outerW: 29.8, outerH: 24.6, surfaceCm2: 43.0, massG: 45,
      unitCostCny: 7.4, maxPowerHint: '0.6–1.2 kW'
    },
    {
      id: 'rm14', name: 'RM14/I', shape: 'RM', shapeLabel: 'RM 紧凑屏蔽芯',
      ae: 198, amin: 168, ve: 13900, le: 70.0, aw: 146, mlt: 71,
      bw: 20.2, hw: 7.2, centerDim: 15.0, centerDepth: 15.0, isRoundCenter: true,
      outerL: 34.8, outerW: 34.8, outerH: 30.2, surfaceCm2: 60.0, massG: 74,
      unitCostCny: 10.2, maxPowerHint: '1.2–2.2 kW'
    },

    // --- Planar E Series (Low profile, high thermal contact area, Foil / PCB) ---
    {
      id: 'planar_e32', name: 'Planar E32/6/20', shape: 'PLANAR', shapeLabel: '扁平 Planar E',
      ae: 130, amin: 125, ve: 5400, le: 41.7, aw: 68, mlt: 74,
      bw: 6.4, hw: 10.6, centerDim: 6.4, centerDepth: 20.3, isRoundCenter: false,
      outerL: 31.8, outerW: 20.3, outerH: 12.7, surfaceCm2: 42.0, massG: 30,
      unitCostCny: 8.8, maxPowerHint: '0.6–1.5 kW'
    },
    {
      id: 'planar_e43', name: 'Planar E43/10/28', shape: 'PLANAR', shapeLabel: '扁平 Planar E',
      ae: 229, amin: 220, ve: 13900, le: 61.1, aw: 136, mlt: 96,
      bw: 10.8, hw: 12.6, centerDim: 8.1, centerDepth: 27.9, isRoundCenter: false,
      outerL: 43.2, outerW: 27.9, outerH: 19.0, surfaceCm2: 76.0, massG: 72,
      unitCostCny: 14.5, maxPowerHint: '1.5–3.2 kW'
    },
    {
      id: 'planar_e64', name: 'Planar E64/10/50', shape: 'PLANAR', shapeLabel: '扁平 Planar E',
      ae: 519, amin: 500, ve: 40700, le: 79.9, aw: 220, mlt: 148,
      bw: 10.2, hw: 21.6, centerDim: 10.2, centerDepth: 50.8, isRoundCenter: false,
      outerL: 64.0, outerW: 50.8, outerH: 20.4, surfaceCm2: 148.0, massG: 210,
      unitCostCny: 28.0, maxPowerHint: '3.0–6.0 kW'
    },

    // --- Toroid Series (Distributed intrinsic air gap for powder cores / zero-gap nanocrystalline) ---
    {
      id: 'toroid_130', name: 'Toroid T130 (OD33×20×11)', shape: 'TOROID', shapeLabel: '环形磁芯 Toroid',
      ae: 72, amin: 72, ve: 5900, le: 82.0, aw: 260, mlt: 44,
      bw: 20.0, hw: 13.0, centerDim: 6.5, centerDepth: 11.1, isRoundCenter: false,
      outerL: 33.0, outerW: 33.0, outerH: 11.1, surfaceCm2: 34.0, massG: 42,
      unitCostCny: 7.5, maxPowerHint: '0.5–1.2 kW'
    },
    {
      id: 'toroid_184', name: 'Toroid T184 (OD47×24×18)', shape: 'TOROID', shapeLabel: '环形磁芯 Toroid',
      ae: 199, amin: 199, ve: 21300, le: 107.4, aw: 452, mlt: 68,
      bw: 24.0, hw: 18.8, centerDim: 11.4, centerDepth: 18.0, isRoundCenter: false,
      outerL: 46.7, outerW: 46.7, outerH: 18.0, surfaceCm2: 68.0, massG: 142,
      unitCostCny: 16.0, maxPowerHint: '1.2–3.0 kW'
    },
    {
      id: 'toroid_225', name: 'Toroid T225 (OD57×35×15)', shape: 'TOROID', shapeLabel: '环形磁芯 Toroid',
      ae: 165, amin: 165, ve: 23900, le: 145.0, aw: 960, mlt: 64,
      bw: 35.0, hw: 27.0, centerDim: 11.0, centerDepth: 15.2, isRoundCenter: false,
      outerL: 57.2, outerW: 57.2, outerH: 15.2, surfaceCm2: 88.0, massG: 165,
      unitCostCny: 21.5, maxPowerHint: '1.8–4.0 kW'
    }
  ];

  // Material auxiliary properties (permeability, thermal conductivity W/(m·K), cost multiplier, Curie temp & Bsat(T))
  var MATERIAL_META = {
    ferrite: { muR: 2600, kTherm: 4.5, costMult: 1.0, tOptC: 95, distributedGap: false, tCurie: 220, tBsatRef: 100, bsatExp: 0.42 },
    powder: { muR: 60, kTherm: 6.5, costMult: 2.3, tOptC: 80, distributedGap: true, tCurie: 460, tBsatRef: 25, bsatExp: 0.28 },
    nanocrystalline: { muR: 18000, kTherm: 9.0, costMult: 3.6, tOptC: 85, distributedGap: false, tCurie: 570, tBsatRef: 25, bsatExp: 0.24 }
  };

  var CUSTOM_CORE_STORAGE_KEY = 'mag_custom_cores_v1';
  var CUSTOM_CORES = [];

  function loadCustomCores() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(CUSTOM_CORE_STORAGE_KEY);
      if (!raw) return;
      var arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        CUSTOM_CORES = arr.filter(function (c) { return c && c.id && c.name && c.ae > 0; });
      }
    } catch (e) { /* ignore storage errors */ }
  }

  function persistCustomCores() {
    try {
      if (!global.localStorage) return;
      global.localStorage.setItem(CUSTOM_CORE_STORAGE_KEY, JSON.stringify(CUSTOM_CORES));
    } catch (e) { /* ignore storage errors */ }
  }

  function getAllCores() {
    return CORE_CATALOG.concat(CUSTOM_CORES);
  }

  function getCoreById(id) {
    var all = getAllCores();
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === id) return JSON.parse(JSON.stringify(all[i]));
    }
    return JSON.parse(JSON.stringify(CORE_CATALOG[1]));
  }

  function isCustomCore(id) {
    for (var i = 0; i < CUSTOM_CORES.length; i++) {
      if (CUSTOM_CORES[i].id === id) return true;
    }
    return false;
  }

  var SHAPE_LABELS = {
    PQ: 'PQ 罐形圆芯',
    EE: 'EE 矩形中柱',
    ETD: 'ETD 圆形中柱',
    RM: 'RM 紧凑屏蔽芯',
    PLANAR: '扁平 Planar E',
    TOROID: '环形磁芯 Toroid',
    CUSTOM3D: '外部 3D 导入磁芯',
    OTHER: '其他外形'
  };

  function optNum(v) {
    if (v === null || v === undefined || String(v).trim() === '') return NaN;
    return parseFloat(v);
  }

  function saveCustomCore(raw) {
    if (!raw) return null;
    var shape = raw.shape || 'OTHER';
    var ae = Math.max(optNum(raw.ae) || 180, 5);
    var aminDef = (shape === 'PQ' || shape === 'RM') ? ae * 0.85 : ae * 0.96;
    var aminVal = optNum(raw.amin);
    var amin = Math.max(isFinite(aminVal) && aminVal > 0 ? aminVal : aminDef, 4);
    if (amin > ae) amin = ae;
    var leVal = optNum(raw.le);
    var le = Math.max(isFinite(leVal) && leVal > 0 ? leVal : 85, 10);
    var veVal = optNum(raw.ve);
    var ve = Math.max(isFinite(veVal) && veVal > 0 ? veVal : (ae * le), 100);
    var bwVal = optNum(raw.bw);
    var hwVal = optNum(raw.hw);
    var bw = Math.max(isFinite(bwVal) && bwVal > 0 ? bwVal : (Math.sqrt(ae) * 1.4), 3);
    var hw = Math.max(isFinite(hwVal) && hwVal > 0 ? hwVal : (Math.sqrt(ae) * 0.55), 2);
    var awVal = optNum(raw.aw);
    var aw = Math.max(isFinite(awVal) && awVal > 0 ? awVal : (bw * hw), 10);
    var isRound = (shape === 'PQ' || shape === 'ETD' || shape === 'RM');
    var cDimVal = optNum(raw.centerDim);
    var cDepthVal = optNum(raw.centerDepth);
    var cDim = Math.max(isFinite(cDimVal) && cDimVal > 0 ? cDimVal : (isRound ? Math.sqrt((4 / Math.PI) * ae) : Math.sqrt(ae)), 3);
    var cDepth = Math.max(isFinite(cDepthVal) && cDepthVal > 0 ? cDepthVal : (isRound ? cDim : (ae / cDim)), 3);
    var olVal = optNum(raw.outerL);
    var owVal = optNum(raw.outerW);
    var ohVal = optNum(raw.outerH);
    var outerL = Math.max(isFinite(olVal) && olVal > 0 ? olVal : (cDim + 2 * hw + cDim), 10);
    var outerW = Math.max(isFinite(owVal) && owVal > 0 ? owVal : (cDepth + hw), 6);
    var outerH = Math.max(isFinite(ohVal) && ohVal > 0 ? ohVal : (bw + cDim * 0.8), 6);
    var mltVal = optNum(raw.mlt);
    var mlt = Math.max(isFinite(mltVal) && mltVal > 0 ? mltVal : (isRound ? Math.PI * (cDim + hw) : (2 * (cDim + cDepth) + Math.PI * hw)), 15);
    var surfVal = optNum(raw.surfaceCm2);
    var surfCm2 = Math.max(isFinite(surfVal) && surfVal > 0 ? surfVal : (2 * (outerL * outerW + outerL * outerH + outerW * outerH) / 100), 8);
    var massVal = optNum(raw.massG);
    var massG = Math.max(isFinite(massVal) && massVal > 0 ? massVal : (ve * 4.8e-3), 5);
    var costVal = optNum(raw.unitCostCny);
    var cost = Math.max(isFinite(costVal) && costVal > 0 ? costVal : (3.5 + massG * 0.085), 2);

    var id = raw.id && isCustomCore(raw.id) ? raw.id : ('cust_core_' + Date.now());
    var coreObj = {
      id: id,
      name: String(raw.name || '自定义磁芯').trim(),
      shape: shape,
      shapeLabel: SHAPE_LABELS[shape] || '自定义磁芯',
      ae: Number(ae.toFixed(1)),
      amin: Number(amin.toFixed(1)),
      ve: Math.round(ve),
      le: Number(le.toFixed(1)),
      aw: Number(aw.toFixed(1)),
      mlt: Number(mlt.toFixed(1)),
      bw: Number(bw.toFixed(1)),
      hw: Number(hw.toFixed(1)),
      centerDim: Number(cDim.toFixed(1)),
      centerDepth: Number(cDepth.toFixed(1)),
      isRoundCenter: isRound,
      outerL: Number(outerL.toFixed(1)),
      outerW: Number(outerW.toFixed(1)),
      outerH: Number(outerH.toFixed(1)),
      surfaceCm2: Number(surfCm2.toFixed(1)),
      massG: Math.round(massG),
      unitCostCny: Number(cost.toFixed(1)),
      isCustom: true
    };
    var replaced = false;
    for (var i = 0; i < CUSTOM_CORES.length; i++) {
      if (CUSTOM_CORES[i].id === id) { CUSTOM_CORES[i] = coreObj; replaced = true; break; }
    }
    if (!replaced) CUSTOM_CORES.push(coreObj);
    persistCustomCores();
    return JSON.parse(JSON.stringify(coreObj));
  }

  function deleteCustomCore(id) {
    var before = CUSTOM_CORES.length;
    CUSTOM_CORES = CUSTOM_CORES.filter(function (c) { return c.id !== id; });
    if (CUSTOM_CORES.length !== before) {
      persistCustomCores();
      return true;
    }
    return false;
  }

  loadCustomCores();

  function getMaterialMeta(cat, grade) {
    var base = MATERIAL_META[cat] || MATERIAL_META.ferrite;
    var out = {
      muR: base.muR,
      kTherm: base.kTherm,
      costMult: base.costMult,
      tOptC: base.tOptC,
      distributedGap: base.distributedGap,
      tCurie: base.tCurie,
      tBsatRef: base.tBsatRef,
      bsatExp: base.bsatExp
    };
    var g = String(grade || '').toUpperCase();
    if (cat === 'ferrite') {
      if (g.indexOf('96') >= 0 || g.indexOf('51') >= 0 || g.indexOf('200') >= 0 || g.indexOf('97') >= 0) {
        out.costMult = 1.28;
        out.tCurie = 230;
      } else if (g.indexOf('40') >= 0 || g.indexOf('44') >= 0) {
        out.costMult = 0.88;
        out.tCurie = 215;
      }
    } else if (cat === 'powder') {
      if (g.indexOf('26') >= 0) out.muR = 26;
      else if (g.indexOf('40') >= 0) out.muR = 40;
      else if (g.indexOf('60') >= 0) out.muR = 60;
      else if (g.indexOf('90') >= 0) out.muR = 90;
      else if (g.indexOf('125') >= 0) out.muR = 125;
      else out.muR = 60;
      if (g.indexOf('MPP') >= 0) out.costMult = 4.2;
      else if (g.indexOf('HF') >= 0 || g.indexOf('HIGH') >= 0) out.costMult = 3.1;
    }
    return out;
  }

  // Safety Insulation Standards (IEC 62368 / 62109) for Margin Tape & TIW
  var INSUL_STANDARDS = {
    functional: {
      id: 'functional',
      label: '功能绝缘 (普通电感 / 无挡墙)',
      marginMm: 0.0,
      psTapeMm: 0.18,
      tiwExtraDiaMm: 0.0,
      hipotKv: 0.5,
      costAddCny: 0.0
    },
    basic: {
      id: 'basic',
      label: '基本绝缘 (1.5mm 挡墙 · 1.5kVrms)',
      marginMm: 1.5,
      psTapeMm: 0.35,
      tiwExtraDiaMm: 0.0,
      hipotKv: 1.5,
      costAddCny: 1.2
    },
    reinforced_margin: {
      id: 'reinforced_margin',
      label: '加强绝缘 + 挡墙 (两侧各 3.2mm · 4kVrms)',
      marginMm: 3.2,
      psTapeMm: 0.55,
      tiwExtraDiaMm: 0.0,
      hipotKv: 4.0,
      costAddCny: 2.6
    },
    reinforced_tiw: {
      id: 'reinforced_tiw',
      label: '加强绝缘 + 三层绝缘线 TIW (免挡墙 · 4kVrms)',
      marginMm: 0.0,
      psTapeMm: 0.30,
      tiwExtraDiaMm: 0.24,
      hipotKv: 4.0,
      costAddCny: 4.5
    }
  };

  // Standard Industrial Procurable Wire Gauges (GB / AWG / Litz / Flat / Edgewise / Foil / PCB)
  var STANDARD_WIRES = {
    round: [
      { label: 'Ø0.50mm (AWG24 · 0.20mm²)', dim: 0.50 },
      { label: 'Ø0.64mm (AWG22 · 0.32mm²)', dim: 0.64 },
      { label: 'Ø0.80mm (AWG20 · 0.50mm²)', dim: 0.80 },
      { label: 'Ø1.00mm (AWG18 · 0.79mm²)', dim: 1.00 },
      { label: 'Ø1.25mm (AWG16 · 1.23mm²)', dim: 1.25 },
      { label: 'Ø1.40mm (AWG15 · 1.54mm²)', dim: 1.40 },
      { label: 'Ø1.60mm (AWG14 · 2.01mm²)', dim: 1.60 },
      { label: 'Ø1.80mm (AWG13 · 2.54mm²)', dim: 1.80 },
      { label: 'Ø2.00mm (AWG12 · 3.14mm²)', dim: 2.00 },
      { label: 'Ø2.50mm (AWG10 · 4.91mm²)', dim: 2.50 }
    ],
    litz: [
      { label: '100×Ø0.10mm (0.79mm²)', dim: 0.10, strands: 100 },
      { label: '200×Ø0.10mm (1.57mm²)', dim: 0.10, strands: 200 },
      { label: '300×Ø0.10mm (2.36mm²)', dim: 0.10, strands: 300 },
      { label: '400×Ø0.10mm (3.14mm²)', dim: 0.10, strands: 400 },
      { label: '600×Ø0.10mm (4.71mm²)', dim: 0.10, strands: 600 },
      { label: '900×Ø0.10mm (7.07mm²)', dim: 0.10, strands: 900 },
      { label: '1200×Ø0.10mm (9.42mm²)', dim: 0.10, strands: 1200 },
      { label: '600×Ø0.071mm (2.38mm² · 超高频)', dim: 0.071, strands: 600 },
      { label: '1000×Ø0.071mm (3.96mm² · 超高频)', dim: 0.071, strands: 1000 },
      { label: '500×Ø0.08mm (2.51mm²)', dim: 0.08, strands: 500 },
      { label: '800×Ø0.08mm (4.02mm²)', dim: 0.08, strands: 800 }
    ],
    flat: [
      { label: '扁线平绕 4.0×0.60mm (2.40mm²)', wid: 4.0, dim: 0.60 },
      { label: '扁线平绕 5.0×0.80mm (4.00mm²)', wid: 5.0, dim: 0.80 },
      { label: '扁线平绕 6.0×1.00mm (6.00mm²)', wid: 6.0, dim: 1.00 },
      { label: '扁线平绕 8.0×1.00mm (8.00mm²)', wid: 8.0, dim: 1.00 },
      { label: '扁线平绕 9.5×1.00mm (9.50mm²)', wid: 9.5, dim: 1.00 },
      { label: '扁线平绕 10.0×1.20mm (12.0mm²)', wid: 10.0, dim: 1.20 },
      { label: '扁线平绕 12.0×1.00mm (12.0mm²)', wid: 12.0, dim: 1.00 },
      { label: '扁线平绕 12.0×1.50mm (18.0mm²)', wid: 12.0, dim: 1.50 }
    ],
    edgewise: [
      { label: '扁线立绕 4.5×1.20mm (5.40mm²)', wid: 4.5, dim: 1.20 },
      { label: '扁线立绕 5.0×1.50mm (7.50mm²)', wid: 5.0, dim: 1.50 },
      { label: '扁线立绕 5.0×2.00mm (10.0mm²)', wid: 5.0, dim: 2.00 },
      { label: '扁线立绕 6.0×1.50mm (9.00mm²)', wid: 6.0, dim: 1.50 },
      { label: '扁线立绕 6.5×2.00mm (13.0mm²)', wid: 6.5, dim: 2.00 },
      { label: '扁线立绕 8.0×1.50mm (12.0mm²)', wid: 8.0, dim: 1.50 },
      { label: '扁线立绕 8.0×2.00mm (16.0mm²)', wid: 8.0, dim: 2.00 }
    ],
    foil: [
      { label: '铜箔 0.20mm 厚 (低邻近)', dim: 0.20 },
      { label: '铜箔 0.30mm 厚', dim: 0.30 },
      { label: '铜箔 0.40mm 厚', dim: 0.40 },
      { label: '铜箔 0.50mm 厚', dim: 0.50 },
      { label: '铜箔 0.60mm 厚', dim: 0.60 },
      { label: '铜箔 0.80mm 厚', dim: 0.80 }
    ],
    pcb: [
      { label: 'PCB 1oz (0.035mm)', dim: 0.035 },
      { label: 'PCB 2oz (0.070mm)', dim: 0.070 },
      { label: 'PCB 3oz (0.105mm)', dim: 0.105 },
      { label: 'PCB 4oz (0.140mm)', dim: 0.140 },
      { label: 'PCB 6oz (0.210mm)', dim: 0.210 }
    ]
  };

  function snapToStandardWire(wireType, targetAcu, bwUsable, hwUsable, fsHz, turns) {
    var stdRound = [0.50, 0.64, 0.80, 1.00, 1.12, 1.25, 1.40, 1.60, 1.80, 2.00, 2.24, 2.50];
    var stdStrands = [60, 100, 150, 200, 300, 400, 500, 600, 800, 900, 1000, 1200, 1500];
    var stdFlatTh = [0.40, 0.50, 0.60, 0.80, 1.00, 1.20, 1.50, 1.80, 2.00, 2.50];
    var stdFlatW = [3.0, 4.0, 4.5, 5.0, 6.0, 6.5, 7.0, 8.0, 9.5, 10.0, 12.0, 15.0, 18.0];
    var stdFoilTh = [0.15, 0.20, 0.25, 0.30, 0.40, 0.45, 0.50, 0.60, 0.80];

    function nearest(arr, val) {
      var best = arr[0], bd = Infinity;
      for (var i = 0; i < arr.length; i++) {
        var d = Math.abs(arr[i] - val);
        if (d < bd) { bd = d; best = arr[i]; }
      }
      return best;
    }

    if (wireType === 'round') {
      var dRaw = Math.sqrt((4 / Math.PI) * Math.max(targetAcu, 0.2));
      return { dim: nearest(stdRound, dRaw), wid: 4.0, strands: 200 };
    }
    if (wireType === 'litz') {
      var ds = fsHz >= 150e3 ? 0.071 : (fsHz >= 95e3 ? 0.08 : 0.10);
      var nRaw = targetAcu / (Math.PI * ds * ds / 4);
      return { dim: ds, wid: 4.0, strands: nearest(stdStrands, nRaw) };
    }
    if (wireType === 'edgewise') {
      var maxRad = Math.max(hwUsable - 1.8, 3.0);
      var wE = nearest(stdFlatW.filter(function (v) { return v <= maxRad; }).concat([Math.max(3.0, Number(maxRad.toFixed(1)))]), maxRad * 0.88);
      var maxTh = Math.max((bwUsable / Math.max(turns, 1)) - 0.22, 0.40);
      var thRaw = Math.min(targetAcu / Math.max(wE, 2.0), maxTh);
      return { dim: nearest(stdFlatTh, thRaw), wid: wE, strands: 200 };
    }
    if (wireType === 'foil') {
      var wF = Math.max(3.0, Number(Math.min(bwUsable * 0.90, bwUsable - 0.8).toFixed(1)));
      var tF = nearest(stdFoilTh, targetAcu / Math.max(wF, 2.0));
      return { dim: tF, wid: wF, strands: 200 };
    }
    // flat (flat-wise)
    var wFlRaw = Math.min(bwUsable * 0.86 / Math.max(Math.ceil(turns / 2), 1), bwUsable * 0.88);
    var wFl = nearest(stdFlatW, Math.max(3.0, wFlRaw));
    if (wFl > bwUsable - 0.5) wFl = Math.max(3.0, Number((bwUsable - 0.6).toFixed(1)));
    var tFl = nearest(stdFlatTh, targetAcu / Math.max(wFl, 2.0));
    return { dim: tFl, wid: wFl, strands: 200 };
  }

  // Encapsulation / Potting Thermal Modes (for 2D Axisymmetric FDM Heat Conduction Solver)
  var POTTING_MODES = {
    air: {
      id: 'air',
      label: '开放空气 (无灌封 · k=0.035 W/mK)',
      kFill: 0.035,
      kWindRadMult: 1.0,
      kWindAxMult: 1.0,
      costAddCny: 0.0
    },
    varnish: {
      id: 'varnish',
      label: '真空浸渍绝缘漆 (Varnish · k=0.25 W/mK)',
      kFill: 0.25,
      kWindRadMult: 2.3,
      kWindAxMult: 1.35,
      costAddCny: 1.2
    },
    potting_15: {
      id: 'potting_15',
      label: '导热灌封胶 (有机硅/环氧 · k=1.5 W/mK)',
      kFill: 1.50,
      kWindRadMult: 5.5,
      kWindAxMult: 1.85,
      costAddCny: 3.8
    },
    potting_30: {
      id: 'potting_30',
      label: '高导热灌封胶 (氧化铝填料 · k=3.0 W/mK)',
      kFill: 3.00,
      kWindRadMult: 8.2,
      kWindAxMult: 2.15,
      costAddCny: 6.5
    }
  };

  // Thermal Insulation Classes (IEC 60085)
  var INSUL_CLASSES = {
    B: { id: 'B', label: 'Class B (130°C 级 · 推荐上限 115°C)', limitC: 130, designMaxC: 115 },
    F: { id: 'F', label: 'Class F (155°C 级 · 推荐上限 135°C)', limitC: 155, designMaxC: 135 },
    H: { id: 'H', label: 'Class H (180°C 级 · 推荐上限 155°C)', limitC: 180, designMaxC: 155 }
  };

  var DEFAULT_MAG_INTEGRATED = {
    enabled: false,
    topo: 'tr_lr',           // 'tr_lr' (主磁件+Lr 共用边柱) | 'tr1_tr2' (T1+T2 共用边柱) | 'tr1_tr2_lr' (T2-柱A-T1-柱B-Lr 三单元阵列)
    auxLabel: '副边谐振电感 Lr',
    auxIndUh: 30.0,          // µH (辅助电感感量)
    auxTurns: 12,            // 辅助电感匝数 N_aux
    auxIRms: 20.0,           // A RMS (手动模式下的辅助电流)
    auxIDc: 0.0,             // A DC 偏置
    auxPhaseDeg: 58.0,       // ° 辅助磁通相对主磁通相移
    auxAeMm2: 201.0,         // mm² 辅助中柱截面积
    auxVeMm3: 20500,         // mm³ 辅助单芯完整体积
    auxLeMm: 102.0,          // mm 辅助磁路长
    auxBsat: 0.41,           // T (同体 PQ 铁氧体或单独磁材)
    auxSteinK: 24.5,
    auxSteinA: 1.42,
    auxSteinB: 2.68,
    importedAuxFlux: null,   // { phiAux:[], phiTr2:[], label:'' } from DAB sync
    // 共用边柱 A (2单元时为 Main-Aux，3单元时为 T1-T2)
    shAAeMm2: 165.0,
    shAVeMm3: 11000,
    shALeMm: 66.0,
    shAPol: 'subtractive',   // 'subtractive' | 'additive'
    kA1: 0.50,
    kA2: 0.50,
    kALr: 0.20,
    // 共用边柱 B (3单元模式下的 T1-Lr 共用边柱)
    shBAeMm2: 165.0,
    shBVeMm3: 11000,
    shBLeMm: 66.0,
    shBPol: 'subtractive',   // 'subtractive' | 'additive'
    kB1: 0.50,
    kBLr: 0.75,
    lrHasOuterLeg: false     // PQ 三单元无 Lr 远端外柱时，剩余 Lr 磁通回流至 T2 外柱
  };

  var DEFAULT_MAG_PARAMS = {
    compType: 'inductor',    // 'inductor' | 'transformer'
    waveSource: 'custom_tri', // 'bb_ind' | 'dab_tr' | 'dab_lr' | 'custom_tri' | 'custom_sin'
    waveSourceLabel: '内置三角波 (Buck/Boost CCM 典型)',
    // Excitation parameters (overridden when importing from topology)
    fs: 100e3,               // Hz
    duty: 0.384,             // D (for triangular/square excitation)
    iDc: 52.1,               // A DC bias current (inductor)
    deltaI: 25.2,            // A pk-pk ripple current (inductor)
    iRmsPri: 52.6,           // A RMS primary/inductor current
    iRmsSec: 16.0,           // A RMS secondary current (transformer)
    vPriExcit: 50.0,         // V excitation voltage (transformer vab amplitude or inductor VH)
    targetL: 4.7e-6,         // H target inductance (inductor) or Lm (transformer)
    overloadFactor: 1.30,    // Overcurrent/OCP saturation check multiplier (e.g. 1.3x Ipk)
    useLineCycleAvg: true,   // For DAB imports: average 50Hz line-cycle loss for thermal while checking 90° Bpk
    importedWave: null,      // { tau:[], iPri:[], iSec:[], vPri:[], fs, label, lineCycleEnv }

    // Core & Material
    coreId: 'pq3535',
    nStack: 1,               // 1 | 2 | 3 stacked cores (并芯)
    coreOverride: null,      // optional manual geometry calibration overrides { ae, amin, ve, le, aw, mlt, bw, hw, ... }
    useImportedMesh: false,  // render imported 3D STL/OBJ mesh in 3D viewport when present
    coreCat: 'ferrite',
    coreVendor: '东磁',
    coreGrade: 'DMR95',
    coreMuR: 2600,
    bsat: 0.41,
    tCurie: 220,
    steinK: 24.5,
    steinA: 1.42,
    steinB: 2.68,

    // Air Gap Configuration
    autoGap: true,           // auto-solve gap for targetL
    gapTotalMm: 1.85,        // mm total center-leg gap
    nGaps: 3,                // 1 (single) | 2 | 3 | 4 | 6 | 8 (distributed multi-segment gap)
    gapLocation: 'center',   // 'center' (center leg only) | 'all' (center + outer legs)
    gapStandoffMm: 1.6,      // mm clearance from gap edge to inner copper layer

    // Primary / Inductor Winding
    turnsPri: 6,
    wireTypePri: 'flat',     // 'round' | 'litz' | 'flat' | 'edgewise' | 'foil' | 'pcb'
    wireDimPri: 1.0,         // mm (round diam / flat thickness / edgewise thickness / foil thickness / litz strand diam)
    wireWidthPri: 9.5,       // mm (flat width / edgewise radial width / foil width / pcb trace width)
    litzStrandsPri: 400,     // strands if litz
    nParPri: 1,              // parallel windings / layers
    transposedPar: false,    // multi-layer parallel strands transposed (suppresses circulating current)
    insulMm: 0.22,           // mm interlayer insulation thickness

    // Secondary Winding & Safety Insulation (transformer mode)
    turnsSec: 24,
    wireTypeSec: 'litz',
    wireDimSec: 0.10,        // mm strand diam
    wireWidthSec: 4.0,
    litzStrandsSec: 200,
    nParSec: 1,
    interleave: 'PSP',       // 'PS' | 'PSP' | 'PSPSP'
    insulStd: 'functional',  // 'functional' | 'basic' | 'reinforced_margin' | 'reinforced_tiw'
    faradayShield: false,    // copper foil EMI shield between primary & secondary

    // Thermal & Cooling (2D Axisymmetric FDM + Potting + Insulation Class)
    coolingMode: 'forced',   // 'natural' | 'forced' | 'coldplate'
    pottingMode: 'air',      // 'air' | 'varnish' | 'potting_15' | 'potting_30'
    insulClass: 'F',         // 'B' (130C) | 'F' (155C) | 'H' (180C)
    airVelocity: 2.0,        // m/s (forced air)
    tAmb: 45,                // °C ambient / coldplate base temp
    rthContact: 0.45,        // °C/W thermal pad contact (coldplate mode)
    maxHotspotC: 115,        // °C optimization upper limit
    maxFillFactor: 0.48,     // optimization Ku limit
    optGoal: 'balanced',     // 'balanced' | 'weighted' (CEC/EU 25%/50%/100% load weighted)
    integrated: JSON.parse(JSON.stringify(DEFAULT_MAG_INTEGRATED))
  };

  var MAG_PRESETS = [
    {
      id: 'mag_bb_ccm',
      label: 'Buck/Boost 4kW CCM电感 (PQ35)',
      desc: '单相 4.7µH · 52A DC · ΔI=25A · 100kHz · PQ35/35 DMR95 · 3段分布气隙 + 扁铜线',
      overrides: {
        compType: 'inductor', waveSource: 'custom_tri', waveSourceLabel: 'Buck/Boost 4kW 4相 CCM 典型电流',
        fs: 100e3, duty: 0.384, iDc: 52.1, deltaI: 25.2, targetL: 4.7e-6,
        coreId: 'pq3535', coreCat: 'ferrite', coreVendor: '东磁', coreGrade: 'DMR95',
        autoGap: true, nGaps: 3, gapLocation: 'center', gapStandoffMm: 1.6,
        turnsPri: 6, wireTypePri: 'flat', wireDimPri: 1.0, wireWidthPri: 9.5, nParPri: 1,
        coolingMode: 'forced', airVelocity: 2.0, tAmb: 45
      }
    },
    {
      id: 'mag_bb_tcm',
      label: 'Buck/Boost TCM软开关电感 (PQ40)',
      desc: '单相 2.2µH · 52A DC · ΔI=115A 大纹波 · 85kHz · PQ40/40 DMR96A · 4段气隙 + 利兹线',
      overrides: {
        compType: 'inductor', waveSource: 'custom_tri', waveSourceLabel: 'Buck/Boost 4kW 4相 TCM 大纹波电流',
        fs: 85e3, duty: 0.384, iDc: 52.1, deltaI: 114.0, targetL: 2.2e-6,
        coreId: 'pq4040', coreCat: 'ferrite', coreVendor: '东磁', coreGrade: 'DMR96A',
        autoGap: true, nGaps: 4, gapLocation: 'center', gapStandoffMm: 2.2,
        turnsPri: 5, wireTypePri: 'litz', wireDimPri: 0.10, litzStrandsPri: 900, nParPri: 1,
        coolingMode: 'forced', airVelocity: 2.5, tAmb: 45
      }
    },
    {
      id: 'mag_dab_tr',
      label: 'DAB 3.68kW 主变压器 (PQ50 4:16)',
      desc: '双向隔离高频主变 · 4:16 匝比 · 70kHz · PQ50/50 DMR95 · P-S-P 三明治交错绕法',
      overrides: {
        compType: 'transformer', waveSource: 'custom_sin', waveSourceLabel: 'DAB 3.68kW 85° 峰值交流励磁',
        fs: 70e3, duty: 0.5, iDc: 0, deltaI: 0, iRmsPri: 72.0, iRmsSec: 18.0, vPriExcit: 70.0, targetL: 120e-6,
        coreId: 'pq5050', coreCat: 'ferrite', coreVendor: '东磁', coreGrade: 'DMR95',
        autoGap: false, gapTotalMm: 0.08, nGaps: 1, gapLocation: 'center', gapStandoffMm: 1.5,
        turnsPri: 4, wireTypePri: 'foil', wireDimPri: 0.45, wireWidthPri: 26.0, nParPri: 1,
        turnsSec: 16, wireTypeSec: 'litz', wireDimSec: 0.10, litzStrandsSec: 360, nParSec: 1,
        interleave: 'PSP', insulStd: 'reinforced_margin', faradayShield: false, coolingMode: 'forced', airVelocity: 2.0, tAmb: 45
      }
    },
    {
      id: 'mag_dab_lr',
      label: 'DAB 副边谐振电感 Lr (ETD59)',
      desc: '35µH 纯交流高频谐振电感 · 22A RMS · 100kHz · ETD59 DMR96A · 4段分布气隙 (Bac≈185mT)',
      overrides: {
        compType: 'inductor', waveSource: 'custom_sin', waveSourceLabel: 'DAB 副边高频谐振电流 ir(t)',
        fs: 100e3, duty: 0.5, iDc: 0, deltaI: 62.2, iRmsPri: 22.0, targetL: 35e-6,
        coreId: 'etd59', coreCat: 'ferrite', coreVendor: '东磁', coreGrade: 'DMR96A',
        autoGap: true, nGaps: 4, gapLocation: 'center', gapStandoffMm: 2.0,
        turnsPri: 16, wireTypePri: 'litz', wireDimPri: 0.10, litzStrandsPri: 480, nParPri: 1,
        coolingMode: 'forced', airVelocity: 2.5, tAmb: 45
      }
    },
    {
      id: 'mag_planar',
      label: '扁平 Planar E43 铜箔电感',
      desc: '低矮封装扁平磁芯 E43/10/28 · 铜箔绕组 + 底部冷板散热 · 4.7µH 50A',
      overrides: {
        compType: 'inductor', waveSource: 'custom_tri', waveSourceLabel: 'Buck/Boost 扁平化低矮电感工况',
        fs: 120e3, duty: 0.384, iDc: 52.1, deltaI: 21.0, targetL: 4.7e-6,
        coreId: 'planar_e43', coreCat: 'ferrite', coreVendor: '东磁', coreGrade: 'DMR96A',
        autoGap: true, nGaps: 2, gapLocation: 'center', gapStandoffMm: 1.4,
        turnsPri: 5, wireTypePri: 'foil', wireDimPri: 0.50, wireWidthPri: 9.0, nParPri: 2,
        coolingMode: 'coldplate', pottingMode: 'potting_15', airVelocity: 0.5, tAmb: 50, rthContact: 0.35
      }
    },
    {
      id: 'mag_toroid',
      label: '磁粉芯环形电感 (T184 NPV-60)',
      desc: '铂科 NPV-60 分布式微气隙磁粉芯 · 无集中气隙边缘涡流 · 抗直流偏置饱和',
      overrides: {
        compType: 'inductor', waveSource: 'custom_tri', waveSourceLabel: 'Buck/Boost 直流偏置磁粉芯工况',
        fs: 80e3, duty: 0.384, iDc: 52.1, deltaI: 31.0, targetL: 4.7e-6,
        coreId: 'toroid_184', coreCat: 'powder', coreVendor: '铂科', coreGrade: 'NPV-60',
        autoGap: false, gapTotalMm: 0.0, nGaps: 1, gapLocation: 'center', gapStandoffMm: 0.5,
        turnsPri: 6, wireTypePri: 'flat', wireDimPri: 1.2, wireWidthPri: 8.0, nParPri: 1,
        coolingMode: 'forced', airVelocity: 2.0, tAmb: 45
      }
    },
    {
      id: 'mag_dab_integ_pq',
      label: '★ DAB 三单元 PQ 磁集成 (T1+T2+Lr 共用边柱)',
      desc: 'T2—共用柱A—T1—共用柱B—Lr 一体化 PQ 磁集成：中柱电压锁磁通 + 共用边柱反相抵消 + 逐柱 Bmax/Benv 饱和校验',
      overrides: {
        compType: 'transformer', waveSource: 'custom_sin', waveSourceLabel: 'DAB 3.68kW IPOS 磁集成 (T1+T2+Lr 共用边柱)',
        fs: 100e3, duty: 0.5, iDc: 0, deltaI: 0, iRmsPri: 52.0, iRmsSec: 18.0, vPriExcit: 40.0, targetL: 40e-6,
        coreId: 'pq4040', coreCat: 'ferrite', coreVendor: '东磁', coreGrade: 'DMR95',
        autoGap: false, gapTotalMm: 0.04, nGaps: 1, gapLocation: 'center', gapStandoffMm: 1.4,
        turnsPri: 3, wireTypePri: 'edgewise', wireDimPri: 0.80, wireWidthPri: 6.5, nParPri: 2,
        turnsSec: 11, wireTypeSec: 'litz', wireDimSec: 0.10, litzStrandsSec: 260, nParSec: 1,
        interleave: 'PSP', insulStd: 'reinforced_margin', faradayShield: false, coolingMode: 'forced', airVelocity: 2.5, tAmb: 45,
        integrated: {
          enabled: true,
          topo: 'tr1_tr2_lr',
          auxLabel: '副边谐振电感 Lr (30µH)',
          auxIndUh: 30.0, auxTurns: 12, auxIRms: 19.5, auxIDc: 0.0, auxPhaseDeg: 62.0,
          auxAeMm2: 201.0, auxVeMm3: 20500, auxLeMm: 102.0,
          auxBsat: 0.41, auxSteinK: 24.5, auxSteinA: 1.42, auxSteinB: 2.68,
          importedAuxFlux: null,
          shAAeMm2: 165.0, shAVeMm3: 10500, shALeMm: 64.0, shAPol: 'subtractive',
          kA1: 0.50, kA2: 0.50, kALr: 0.20,
          shBAeMm2: 185.0, shBVeMm3: 11500, shBLeMm: 64.0, shBPol: 'subtractive',
          kB1: 0.50, kBLr: 0.75, lrHasOuterLeg: false
        }
      }
    }
  ];

  function createParams(presetId) {
    var preset = MAG_PRESETS[0];
    if (presetId) {
      for (var i = 0; i < MAG_PRESETS.length; i++) {
        if (MAG_PRESETS[i].id === presetId) {
          preset = MAG_PRESETS[i];
          break;
        }
      }
    }
    var p = JSON.parse(JSON.stringify(DEFAULT_MAG_PARAMS));
    var ov = preset.overrides || {};
    for (var k in ov) {
      if (Object.prototype.hasOwnProperty.call(ov, k)) {
        if (k === 'integrated' && ov[k] && typeof ov[k] === 'object') {
          p.integrated = Object.assign({}, p.integrated, JSON.parse(JSON.stringify(ov[k])));
        } else {
          p[k] = ov[k];
        }
      }
    }
    // Sync Steinmetz parameters from main Presets core material library if available
    if (DABCyclo.Presets && DABCyclo.Presets.findCoreMaterial) {
      var mat = DABCyclo.Presets.findCoreMaterial(p.coreCat, p.coreVendor, p.coreGrade);
      if (mat) {
        p.steinK = mat.k;
        p.steinA = mat.alpha;
        p.steinB = mat.beta;
        p.bsat = mat.bsat;
      }
    }
    var meta = getMaterialMeta(p.coreCat, p.coreGrade);
    p.coreMuR = meta.muR;
    p.tCurie = meta.tCurie;
    return p;
  }

  DABCyclo.MagCatalog = {
    CORE_CATALOG: CORE_CATALOG,
    MAG_PRESETS: MAG_PRESETS,
    DEFAULT_MAG_INTEGRATED: DEFAULT_MAG_INTEGRATED,
    DEFAULT_MAG_PARAMS: DEFAULT_MAG_PARAMS,
    INSUL_STANDARDS: INSUL_STANDARDS,
    POTTING_MODES: POTTING_MODES,
    INSUL_CLASSES: INSUL_CLASSES,
    STANDARD_WIRES: STANDARD_WIRES,
    snapToStandardWire: snapToStandardWire,
    getAllCores: getAllCores,
    getCoreById: getCoreById,
    isCustomCore: isCustomCore,
    saveCustomCore: saveCustomCore,
    deleteCustomCore: deleteCustomCore,
    getMaterialMeta: getMaterialMeta,
    createParams: createParams
  };
})(window);
