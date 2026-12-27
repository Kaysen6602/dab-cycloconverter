(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var MagCat = DABCyclo.MagCatalog;

  var MU0 = 4 * Math.PI * 1e-7;
  var EPS0 = 8.8541878128e-12;
  var TWO_PI = 2 * Math.PI;
  var RHO_CU_20 = 1.724e-8;
  var ALPHA_CU = 0.00393;

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function rhoCu(tC) {
    var tClamped = clamp(tC || 85, -40, 260);
    return RHO_CU_20 * (1 + ALPHA_CU * (tClamped - 20));
  }

  function getInsulProfile(params) {
    var stdMap = MagCat.INSUL_STANDARDS || {};
    var key = (params.compType === 'transformer') ? (params.insulStd || 'reinforced_margin') : (params.insulStd || 'functional');
    var base = stdMap[key] || stdMap.functional || { id: 'functional', label: '功能绝缘', marginMm: 0, psTapeMm: 0.18, tiwExtraDiaMm: 0, hipotKv: 0.5, costAddCny: 0 };
    return {
      id: base.id,
      label: base.label,
      marginMm: base.marginMm || 0,
      psTapeMm: base.psTapeMm || 0.18,
      tiwExtraDiaMm: base.tiwExtraDiaMm || 0,
      hipotKv: base.hipotKv || 0.5,
      costAddCny: base.costAddCny || 0
    };
  }

  // Exact single-turn perimeter (mm) at radial distance rMm from center post face
  function turnPerimeterAtRadius(core, rMm) {
    var r = Math.max(rMm || 0, 0);
    if (core.shape === 'TOROID') {
      return core.mlt * (1 + 0.08 * clamp(r / Math.max(core.hw * 0.35, 1), 0, 2.5));
    }
    var nStack = core.nStack || 1;
    var singleD = core.singleCenterDepth || core.centerDepth;
    if (core.isRoundCenter) {
      if (nStack <= 1) {
        return TWO_PI * (core.centerDim * 0.5 + r);
      }
      // Stacked round-post cores form a racetrack perimeter
      return Math.PI * (core.centerDim + 2 * r) + 2 * (nStack - 1) * singleD;
    }
    return 2 * (core.centerDim + core.centerDepth) + TWO_PI * r;
  }

  // Resolve active core geometry with optional manual calibration overrides + core stacking (nStack = 1..3)
  function resolveCore(params) {
    var c = MagCat.getCoreById(params.coreId);
    if (params.coreOverride) {
      var ov = params.coreOverride;
      var numKeys = ['ae', 'amin', 've', 'le', 'aw', 'mlt', 'bw', 'hw', 'centerDim', 'centerDepth', 'outerL', 'outerW', 'outerH', 'surfaceCm2', 'massG', 'unitCostCny'];
      for (var i = 0; i < numKeys.length; i++) {
        var k = numKeys[i];
        if (typeof ov[k] === 'number' && isFinite(ov[k]) && ov[k] > 0) c[k] = ov[k];
      }
      if (ov.name) c.name = ov.name;
      if (ov.shape) {
        c.shape = ov.shape;
        c.isRoundCenter = (ov.shape === 'PQ' || ov.shape === 'ETD' || ov.shape === 'RM');
      }
    }
    if (!c.amin || c.amin <= 0 || c.amin > c.ae) {
      c.amin = Number(((c.shape === 'PQ' || c.shape === 'RM') ? (c.ae * 0.85) : (c.ae * 0.96)).toFixed(1));
    }
    c.singleCenterDepth = c.centerDepth;
    var nStack = clamp(Math.round(params.nStack || 1), 1, 3);
    c.nStack = nStack;
    if (nStack > 1) {
      var origName = c.name;
      c.name = nStack + '×' + origName;
      c.ae = Number((c.ae * nStack).toFixed(1));
      c.amin = Number((c.amin * nStack).toFixed(1));
      c.ve = Math.round(c.ve * nStack);
      c.centerDepth = Number((c.centerDepth * nStack).toFixed(1));
      c.outerW = Number((c.outerW * nStack).toFixed(1));
      c.massG = Math.round(c.massG * nStack);
      c.unitCostCny = Number((c.unitCostCny * nStack).toFixed(1));
      // Shared mating side faces do not convect freely
      c.surfaceCm2 = Number((c.surfaceCm2 * (1 + 0.58 * (nStack - 1))).toFixed(1));
      c.mlt = Number((c.mlt + 2 * (nStack - 1) * c.singleCenterDepth).toFixed(1));
    }
    return c;
  }

  // Temperature-dependent saturation flux density Bsat(T_core) anchored to Curie temperature Tc
  // Ferrite ref is 100°C (e.g. DMR95 410mT@100°C -> ~502mT@25°C, ~380mT@120°C, ~346mT@140°C)
  // Powder / nanocrystalline ref is 25°C with higher Curie point
  function computeBsatAtTemp(params, tCoreC) {
    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var bRef = Math.max(params.bsat || 0.41, 0.12);
    var tRef = meta.tBsatRef || 100;
    var tc = Math.max(params.tCurie || meta.tCurie || 220, tRef + 40);
    var exp = meta.bsatExp || 0.42;

    function evalAt(tVal) {
      var tC = clamp(tVal, -40, tc - 2);
      var ratio = Math.max(tc - tC, 1) / Math.max(tc - tRef, 10);
      return clamp(bRef * Math.pow(ratio, exp), 0.04, bRef * 1.45);
    }

    var tCur = isFinite(tCoreC) ? tCoreC : 100;
    return {
      bsatRef: bRef,
      tRef: tRef,
      tCurie: tc,
      tCore: tCur,
      bsatEff: evalAt(tCur),
      bsat25: evalAt(25),
      bsat100: evalAt(100),
      bsat120: evalAt(120)
    };
  }

  // Gamma function approximation (Lanczos) for exact iGSE constant k_i
  function gammaFn(z) {
    var p = [
      676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012,
      9.9843695780195716e-6, 1.5056327351493116e-7
    ];
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gammaFn(1 - z));
    z -= 1;
    var x = 0.99999999999980993;
    for (var i = 0; i < p.length; i++) x += p[i] / (z + i + 1);
    var t = z + p.length - 0.5;
    return Math.sqrt(TWO_PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
  }

  // Exact iGSE k_i from Steinmetz (k in kW/m^3 with f in kHz, B in T)
  // Convert to SI: P_v (W/m^3) = k_si * f^alpha * B_pk^beta where k_si = k * 1000 / 1000^alpha
  function computeIgseKi(kKwM3, alpha, beta) {
    var kSi = kKwM3 * 1000 / Math.pow(1000, alpha);
    var denom = Math.pow(TWO_PI, alpha - 1) *
      (2 * Math.sqrt(Math.PI) * gammaFn((alpha + 1) / 2) / gammaFn(alpha / 2 + 1)) *
      Math.pow(2, beta - alpha);
    return kSi / Math.max(denom, 1e-12);
  }

  // Dowell AC resistance factor for a winding layer thickness / strand diameter
  function dowellFactor(xi, mEff) {
    if (xi < 1e-4) return 1.0;
    var x = clamp(xi, 1e-4, 30);
    var m = Math.max(mEff, 0.5);
    var s2 = Math.sinh(2 * x), c2 = Math.cosh(2 * x);
    var sn2 = Math.sin(2 * x), cs2 = Math.cos(2 * x);
    var sx = Math.sinh(x), cx = Math.cosh(x);
    var snx = Math.sin(x), csx = Math.cos(x);
    var term1 = (s2 + sn2) / Math.max(c2 - cs2, 1e-12);
    var term2 = (sx - snx) / Math.max(cx + csx, 1e-12);
    var fr = x * (term1 + (2 * (m * m - 1) / 3) * term2);
    return Math.max(1.0, isFinite(fr) ? fr : 1.0);
  }

  // Build N-point periodic excitation waveform + DFT harmonics
  function buildExcitationWaveform(params, N) {
    N = N || 128;
    var fs = Math.max(params.fs || 100e3, 5e3);
    var tau = new Float64Array(N);
    var iPri = new Float64Array(N);
    var iSec = new Float64Array(N);
    var vPri = new Float64Array(N);
    var srcLabel = params.waveSourceLabel || '参数化波形';

    var imp = params.importedWave;
    if (imp && Array.isArray(imp.iPri) && imp.iPri.length >= 16) {
      var M = imp.iPri.length;
      fs = Math.max(imp.fs || fs, 5e3);
      srcLabel = imp.label || srcLabel;
      for (var i = 0; i < N; i++) {
        tau[i] = i / N;
        var pos = (i / N) * M;
        var i0 = Math.floor(pos) % M;
        var i1 = (i0 + 1) % M;
        var frac = pos - Math.floor(pos);
        iPri[i] = imp.iPri[i0] * (1 - frac) + imp.iPri[i1] * frac;
        if (imp.iSec && imp.iSec.length === M) {
          iSec[i] = imp.iSec[i0] * (1 - frac) + imp.iSec[i1] * frac;
        }
        if (imp.vPri && imp.vPri.length === M) {
          vPri[i] = imp.vPri[i0] * (1 - frac) + imp.vPri[i1] * frac;
        }
      }
    } else if (params.compType === 'transformer') {
      var d = clamp(params.duty || 0.5, 0.15, 0.5);
      var iPkP = (params.iRmsPri || 50) * Math.SQRT2;
      var iPkS = (params.iRmsSec || 16) * Math.SQRT2;
      var vAmp = Math.max(params.vPriExcit || 50, 5);
      for (i = 0; i < N; i++) {
        var t = i / N;
        tau[i] = t;
        // Quasi-square primary voltage & resonant-like current
        var ph = t < 0.5 ? (t / 0.5) : ((t - 0.5) / 0.5);
        var sgn = t < 0.5 ? 1 : -1;
        var activeHalf = clamp(d * 2, 0.25, 1.0);
        var margin = 0.5 * (1 - activeHalf);
        vPri[i] = (ph >= margin && ph <= 1 - margin) ? (sgn * vAmp) : 0;
        iPri[i] = iPkP * (Math.sin(TWO_PI * t - 0.22) + 0.12 * Math.sin(3 * TWO_PI * t));
        iSec[i] = iPkS * (Math.sin(TWO_PI * t - 0.22) + 0.10 * Math.sin(3 * TWO_PI * t));
      }
    } else if (params.waveSource === 'custom_sin') {
      var iDcS = params.iDc || 0;
      var iAmp = (params.deltaI > 0) ? (0.5 * params.deltaI) : ((params.iRmsPri || 20) * Math.SQRT2);
      var Lref = Math.max(params.targetL || 35e-6, 0.2e-6);
      for (i = 0; i < N; i++) {
        t = i / N;
        tau[i] = t;
        iPri[i] = iDcS + iAmp * Math.sin(TWO_PI * t);
        vPri[i] = Lref * iAmp * TWO_PI * fs * Math.cos(TWO_PI * t);
      }
    } else {
      // Parametric PWM triangular inductor waveform (CCM or TCM)
      var D = clamp(params.duty || 0.384, 0.05, 0.95);
      var iDc = params.iDc || 0;
      var dI = Math.max(params.deltaI || 20, 0.5);
      var iMin = iDc - 0.5 * dI;
      var iMax = iDc + 0.5 * dI;
      var Lval = Math.max(params.targetL || 4.7e-6, 0.2e-6);
      var Ts = 1 / fs;
      for (i = 0; i < N; i++) {
        t = i / N;
        tau[i] = t;
        if (t < D) {
          iPri[i] = iMin + (dI / D) * t;
          vPri[i] = Lval * (dI / (D * Ts));
        } else {
          iPri[i] = iMax - (dI / (1 - D)) * (t - D);
          vPri[i] = -Lval * (dI / ((1 - D) * Ts));
        }
      }
    }

    // Time-domain stats
    var sumP = 0, sumSqP = 0, sumSqS = 0;
    var minP = Infinity, maxP = -Infinity, maxVP = 0;
    for (i = 0; i < N; i++) {
      var ip = iPri[i];
      var isec = iSec[i];
      sumP += ip;
      sumSqP += ip * ip;
      sumSqS += isec * isec;
      if (ip < minP) minP = ip;
      if (ip > maxP) maxP = ip;
      if (Math.abs(vPri[i]) > maxVP) maxVP = Math.abs(vPri[i]);
    }
    var meanP = sumP / N;
    var rmsP = Math.sqrt(sumSqP / N);
    var rmsS = Math.sqrt(sumSqS / N);
    var acRmsP = Math.sqrt(Math.max(sumSqP / N - meanP * meanP, 0));

    // Exact DFT up to 16th harmonic (RMS magnitude for h >= 1, DC for h = 0)
    var maxH = 16;
    var harmonics = [];
    harmonics.push({ h: 0, freqHz: 0, iPriRms: Math.abs(meanP), iSecRms: 0 });
    for (var h = 1; h <= maxH; h++) {
      var reP = 0, imP = 0, reS = 0, imS = 0;
      for (i = 0; i < N; i++) {
        var ang = TWO_PI * h * i / N;
        var ca = Math.cos(ang), sa = Math.sin(ang);
        reP += iPri[i] * ca;
        imP -= iPri[i] * sa;
        reS += iSec[i] * ca;
        imS -= iSec[i] * sa;
      }
      var ampP = (2 / N) * Math.hypot(reP, imP);
      var ampS = (2 / N) * Math.hypot(reS, imS);
      harmonics.push({
        h: h,
        freqHz: h * fs,
        iPriRms: ampP / Math.SQRT2,
        iSecRms: ampS / Math.SQRT2
      });
    }

    return {
      N: N,
      fs: fs,
      Ts: 1 / fs,
      label: srcLabel,
      tau: tau,
      iPri: iPri,
      iSec: iSec,
      vPri: vPri,
      iDc: meanP,
      iRmsPri: rmsP,
      iAcRmsPri: acRmsP,
      iRmsSec: rmsS,
      iMinPri: minP,
      iMaxPri: maxP,
      iPkPri: Math.max(Math.abs(minP), Math.abs(maxP)),
      deltaIPri: maxP - minP,
      vPkPri: maxVP,
      harmonics: harmonics,
      lineCycleEnv: (imp && imp.lineCycleEnv) ? imp.lineCycleEnv : null
    };
  }

  // Compute conductor cross-section, exact layer-by-layer MLT(r), Edgewise / Litz / TIW geometry
  function analyzeWindingGeom(core, turns, wireType, dimMm, widthMm, litzStrands, nPar, insulMm, rStartMm, bwUsableOverride, tiwExtraDiaMm) {
    var N = Math.max(Math.round(turns || 1), 1);
    var par = Math.max(Math.round(nPar || 1), 1);
    var bw = Math.max(typeof bwUsableOverride === 'number' ? bwUsableOverride : (core.bw - 1.4), 3.0);
    var hw = Math.max(core.hw - 0.8, 2.5);
    var rStart = Math.max(typeof rStartMm === 'number' ? rStartMm : 1.5, 0.3);
    var tiwAdd = Math.max(tiwExtraDiaMm || 0, 0);
    var acuMm2 = 1.0;
    var dEffMm = 0.5;
    var dEffForBrMm = 0.5;
    var dEffForBzMm = 0.5;
    var layers = 1;
    var turnsPerLayer = N;
    var condRadialMm = 1.0;
    var condAxialMm = 1.0;
    var fillHeightMm = 1.0;
    var wireLabel = '';
    var costPerKg = 92;
    var isLitz = wireType === 'litz';
    var litzN = Math.max(Math.round(litzStrands || 200), 10);
    var packLitz = 0.54;
    var dBundleMm = 1.0;
    var insulLay = insulMm || 0.18;

    if (wireType === 'round') {
      var d = clamp(dimMm || 1.2, 0.15, 6.0);
      var dIns = d * 1.08 + tiwAdd;
      acuMm2 = Math.PI * (d * d / 4) * par;
      dEffMm = d * 0.886;
      dEffForBrMm = dEffMm;
      dEffForBzMm = dEffMm;
      turnsPerLayer = Math.max(Math.floor(bw / (dIns * par)), 1);
      layers = Math.max(Math.ceil(N / turnsPerLayer), 1);
      condRadialMm = dIns;
      condAxialMm = dIns * par;
      fillHeightMm = layers * dIns + Math.max(layers - 1, 0) * (insulMm || 0.15);
      wireLabel = (tiwAdd > 0 ? '三层绝缘圆线 TIW ' : '圆漆包线 ') + 'Ø' + d.toFixed(2) + 'mm' + (par > 1 ? ' ×' + par + '并' : '');
      costPerKg = tiwAdd > 0 ? 158 : 88;
    } else if (wireType === 'litz') {
      var ds = clamp(dimMm || 0.10, 0.04, 0.30);
      acuMm2 = litzN * Math.PI * (ds * ds / 4) * par;
      // Realistic multi-level twisted Litz bundle copper packing decreases with strand count
      packLitz = clamp(0.60 - 0.038 * Math.log10(Math.max(litzN / 40, 1)), 0.44, 0.58);
      var bundleArea = acuMm2 / packLitz;
      dBundleMm = Math.sqrt((4 / Math.PI) * bundleArea) * 1.06 + tiwAdd;
      dEffMm = ds * 0.886;
      dEffForBrMm = dEffMm;
      dEffForBzMm = dEffMm;
      turnsPerLayer = Math.max(Math.floor(bw / dBundleMm), 1);
      layers = Math.max(Math.ceil(N / turnsPerLayer), 1);
      condRadialMm = dBundleMm;
      condAxialMm = dBundleMm;
      fillHeightMm = layers * dBundleMm + Math.max(layers - 1, 0) * (insulMm || 0.18);
      wireLabel = (tiwAdd > 0 ? 'TIW 利兹线 ' : '利兹线 ') + litzN + '×Ø' + ds.toFixed(ds < 0.08 ? 3 : 2) + 'mm' + (par > 1 ? ' ×' + par + '并' : '');
      costPerKg = (ds <= 0.075 ? 188 : (ds <= 0.10 ? 156 : 132)) + (tiwAdd > 0 ? 42 : 0);
    } else if (wireType === 'edgewise') {
      // Edgewise helical flat wire: wide face lies RADIALLY (1 layer), thin edge stacks AXIALLY!
      var thE = clamp(dimMm || 1.5, 0.20, 4.0);
      var wdE = clamp(widthMm || 5.0, 1.5, Math.max(hw - 0.5, 2.0));
      acuMm2 = thE * wdE * par;
      dEffMm = thE;
      dEffForBrMm = thE;  // Radial Br pierces axial face -> thin edge thE
      dEffForBzMm = wdE;  // Axial Bz pierces radial wide face -> wide strip wdE!
      turnsPerLayer = Math.max(Math.floor(bw / ((thE + 0.16) * par)), 1);
      layers = Math.max(Math.ceil(N / turnsPerLayer), 1);
      condRadialMm = wdE + 0.14;
      condAxialMm = (thE + 0.16) * par;
      fillHeightMm = layers * condRadialMm + Math.max(layers - 1, 0) * (insulMm || 0.22);
      wireLabel = '扁铜立绕 ' + wdE.toFixed(1) + '×' + thE.toFixed(2) + 'mm' + (par > 1 ? ' ×' + par + '并' : '');
      costPerKg = 114;
    } else if (wireType === 'flat') {
      var th = clamp(dimMm || 1.0, 0.15, 5.0);
      var wd = clamp(widthMm || 8.0, 1.0, bw);
      acuMm2 = th * wd * par;
      dEffMm = th;
      dEffForBrMm = wd;   // Radial Br pierces axial face -> wide side wd!
      dEffForBzMm = th;   // Axial Bz pierces thin radial thickness th
      turnsPerLayer = Math.max(Math.floor(bw / (wd + 0.3)), 1);
      layers = Math.max(Math.ceil((N * par) / turnsPerLayer), 1);
      condRadialMm = th + 0.14;
      condAxialMm = wd;
      fillHeightMm = layers * (th + 0.14) + Math.max(layers - 1, 0) * (insulMm || 0.2);
      wireLabel = '扁铜平绕 ' + wd.toFixed(1) + '×' + th.toFixed(2) + 'mm' + (par > 1 ? ' ×' + par + '并' : '');
      costPerKg = 104;
    } else if (wireType === 'foil') {
      var tf = clamp(dimMm || 0.4, 0.05, 2.5);
      var wf = clamp(widthMm || (bw * 0.88), 2.0, bw);
      acuMm2 = tf * wf * par;
      dEffMm = tf;
      dEffForBrMm = Math.min(wf, bw * 0.42); // Radial Br causes strong foil-edge eddy currents
      dEffForBzMm = tf;
      turnsPerLayer = 1;
      layers = N * par;
      condRadialMm = tf + (insulMm || 0.12);
      condAxialMm = wf;
      fillHeightMm = layers * (tf + (insulMm || 0.12));
      wireLabel = '铜箔 ' + wf.toFixed(1) + '×' + tf.toFixed(2) + 'mm' + (par > 1 ? ' ×' + par + '并' : '');
      costPerKg = 115;
    } else {
      // PCB planar winding (dimMm = copper thickness in mm, e.g. 0.07=2oz, 0.14=4oz)
      var tp = clamp(dimMm || 0.105, 0.035, 0.42);
      var wp = clamp(widthMm || (hw * 0.65), 1.5, hw * 0.92);
      acuMm2 = tp * wp * par;
      dEffMm = tp;
      dEffForBrMm = tp;
      dEffForBzMm = wp;
      turnsPerLayer = Math.max(Math.floor(hw / (wp + 0.4)), 1);
      layers = Math.max(Math.ceil(N / turnsPerLayer), 1) * par;
      condRadialMm = wp;
      condAxialMm = tp + 0.22;
      fillHeightMm = Math.min(turnsPerLayer * (wp + 0.4), hw);
      wireLabel = 'PCB平面绕组 ' + wp.toFixed(1) + '×' + tp.toFixed(3) + 'mm (' + Math.round(tp / 0.035) + 'oz)';
      costPerKg = 240;
    }

    // Exact layer-by-layer turn length integration MLT(r) (accounts for standoff & radial build!)
    var totalLenMm = 0;
    var remTurns = N;
    var radPitch = fillHeightMm / Math.max(layers, 1);
    var layerRadiiMm = [];
    if (wireType === 'pcb') {
      var tracks = Math.max(turnsPerLayer, 1);
      var rStepP = fillHeightMm / tracks;
      for (var ti = 0; ti < N; ti++) {
        var rP = rStart + ((ti % tracks) + 0.5) * rStepP;
        totalLenMm += turnPerimeterAtRadius(core, rP);
      }
      layerRadiiMm.push(rStart + fillHeightMm * 0.5);
    } else {
      for (var ly = 0; ly < layers && remTurns > 0; ly++) {
        var cntLay = (wireType === 'foil') ? 1 : Math.min(turnsPerLayer, remTurns);
        var rLay = rStart + (ly + 0.5) * radPitch;
        layerRadiiMm.push(rLay);
        totalLenMm += cntLay * turnPerimeterAtRadius(core, rLay);
        remTurns -= cntLay;
      }
      if (remTurns > 0) {
        var rLast = rStart + (layers - 0.5) * radPitch;
        totalLenMm += remTurns * turnPerimeterAtRadius(core, rLast);
      }
    }

    var actualMltMm = totalLenMm / N;
    var totalCuAreaMm2 = N * acuMm2;
    var lcuM = totalLenMm / 1000;
    var cuMassKg = (acuMm2 * 1e-6) * lcuM * 8960;
    var axPorosity = wireType === 'edgewise'
      ? clamp((Math.min(N, turnsPerLayer) * (dimMm || 1.5) * par) / Math.max(bw, 1), 0.35, 0.96)
      : clamp((wireType === 'foil' || wireType === 'flat') ? 0.92 : (isLitz ? 0.72 : 0.80), 0.4, 0.98);

    return {
      turns: N,
      nPar: par,
      wireType: wireType,
      wireLabel: wireLabel,
      acuMm2: acuMm2,
      dEffMm: dEffMm,
      dEffForBrMm: dEffForBrMm,
      dEffForBzMm: dEffForBzMm,
      isLitz: isLitz,
      litzStrands: litzN,
      packLitz: packLitz,
      dBundleMm: dBundleMm,
      turnsPerLayer: turnsPerLayer,
      layers: layers,
      condRadialMm: condRadialMm,
      condAxialMm: condAxialMm,
      fillHeightMm: fillHeightMm,
      rStartMm: rStart,
      rEndMm: rStart + fillHeightMm,
      bwUsableMm: bw,
      actualMltMm: actualMltMm,
      layerRadiiMm: layerRadiiMm,
      insulLayMm: insulLay,
      totalCuAreaMm2: totalCuAreaMm2,
      lcuM: lcuM,
      cuMassKg: cuMassKg,
      costPerKg: costPerKg,
      porosity: axPorosity
    };
  }

  // Exact air-gap reluctance, distributed multi-segment fringing factor, Amin saturation & L(I_DC) roll-off curve
  function solveMagneticCircuit(params, core, wave, bsatTempOverride) {
    var ae = core.ae * 1e-6;
    var amin = (core.amin || core.ae) * 1e-6;
    var le = core.le * 1e-3;
    var bw = core.bw * 1e-3;
    var N = Math.max(Math.round(params.turnsPri || 1), 1);
    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var muR = Math.max(params.coreMuR || meta.muR || 2500, 10);
    var isDistPowder = meta.distributedGap || core.shape === 'TOROID';
    var nGaps = isDistPowder ? 1 : clamp(Math.round(params.nGaps || 1), 1, 8);
    var gapMult = (params.gapLocation === 'all' && !isDistPowder) ? 1.5 : 1.0;
    var h50Oe = muR <= 40 ? 115 : (muR <= 60 ? 85 : (muR <= 90 ? 64 : 50));

    function fringingFactor(lgTotM) {
      if (lgTotM <= 1e-6 || isDistPowder) return 1.0;
      var lgSub = lgTotM / nGaps;
      var arg = Math.max((2 * bw) / Math.max(lgSub, 1e-5), 1.3);
      return 1 + (lgSub / Math.sqrt(ae)) * Math.log(arg);
    }

    function computeInductance(lgTotM, muEff) {
      var Rc = le / (MU0 * Math.max(muEff, 2) * ae);
      if (lgTotM <= 1e-7 || isDistPowder) {
        return { L: (N * N) / Rc, Rc: Rc, Rg: 0, Ff: 1.0 };
      }
      var Ff = fringingFactor(lgTotM);
      var lgPath = lgTotM * gapMult;
      var Rg = lgPath / (MU0 * ae * Ff);
      return { L: (N * N) / (Rc + Rg), Rc: Rc, Rg: Rg, Ff: Ff };
    }

    // Soft DC-bias roll-off for powder cores
    function powderMuAtCurrent(iAbs) {
      var hDc = (N * Math.abs(iAbs)) / Math.max(le, 0.01); // A/m
      var hOe = hDc / 79.577; // Oersted
      var roll = 1 / (1 + Math.pow(hOe / h50Oe, 1.9));
      return Math.max(muR * roll, 4);
    }

    var muEff = isDistPowder ? powderMuAtCurrent(wave.iDc) : muR;

    var lgTotM = Math.max((params.gapTotalMm || 0) * 1e-3, 0);
    if (params.compType === 'inductor' && params.autoGap && !isDistPowder) {
      var targetL = Math.max(params.targetL || 4.7e-6, 0.1e-6);
      var Rc0 = le / (MU0 * muEff * ae);
      var RtotReq = (N * N) / targetL;
      var RgReq = Math.max(RtotReq - Rc0, 0);
      lgTotM = (RgReq * MU0 * ae) / gapMult;
      for (var it = 0; it < 10; it++) {
        var FfIt = fringingFactor(lgTotM);
        lgTotM = clamp((RgReq * MU0 * ae * FfIt) / gapMult, 0, bw * 0.55);
      }
    }

    var mc = computeInductance(lgTotM, muEff);
    var Leff = mc.L;
    var lgSubMm = (lgTotM * 1e3) / nGaps;

    // Exact time-domain flux density waveform B(t) (effective average core B_e(t))
    var Npts = wave.N;
    var B = new Float64Array(Npts);
    var bMin = Infinity, bMax = -Infinity, bSum = 0;
    if (params.compType === 'transformer') {
      var dt = wave.Ts / Npts;
      var acc = 0;
      for (var i = 0; i < Npts; i++) {
        B[i] = acc;
        acc += (wave.vPri[i] * dt) / (N * ae);
      }
      var meanB = 0;
      for (i = 0; i < Npts; i++) meanB += B[i];
      meanB /= Npts;
      for (i = 0; i < Npts; i++) {
        B[i] -= meanB;
        if (B[i] < bMin) bMin = B[i];
        if (B[i] > bMax) bMax = B[i];
        bSum += B[i];
      }
    } else {
      for (i = 0; i < Npts; i++) {
        B[i] = (Leff * wave.iPri[i]) / (N * ae);
        if (B[i] < bMin) bMin = B[i];
        if (B[i] > bMax) bMax = B[i];
        bSum += B[i];
      }
    }

    var bDc = bSum / Npts;
    var deltaB = bMax - bMin;
    var bAcPk = 0.5 * deltaB;
    var bPk = Math.max(Math.abs(bMin), Math.abs(bMax));
    var aminFactor = ae / Math.max(amin, 1e-8);
    var bPkMin = bPk * aminFactor; // Worst-case local saturation flux density at Amin neck!
    var ovlFac = clamp(params.overloadFactor || 1.30, 1.0, 2.5);
    var bPkOvl = bPkMin * ovlFac;
    var bsat = Math.max(bsatTempOverride || params.bsat || 0.41, 0.08);

    // Helper to build strictly monotonic, exact nonlinear L(I) & Bmin(I) DC-bias / saturation curve
    function buildBiasCurve(bsatHot) {
      var bSatUse = Math.max(bsatHot || bsat, 0.08);
      var isTrMode = params.compType === 'transformer';
      // For transformers, only magnetizing current Im = N*Ae*Bpk / Lm magnetizes the core (load current cancels!)
      var iRatedMagPk = isTrMode ? Math.max((N * ae * bPk) / Math.max(Leff, 1e-8), 0.5) : Math.max(wave.iPkPri, 2);
      var iOvlPk = iRatedMagPk * ovlFac;
      var mc0 = computeInductance(lgTotM, muR);
      var l0 = Math.max(mc0.L, 1e-9);
      var RgConst = mc0.Rg;
      var bKnee = 0.94 * bSatUse;
      var iKneeEst = isDistPowder ? (iOvlPk * 1.45) : Math.min((bSatUse * amin * (mc0.Rc + RgConst)) / Math.max(N, 1), iOvlPk * 3.8);
      var iMaxAxis = Math.max(iOvlPk * 1.38, iKneeEst * 1.25, isTrMode ? 5 : 10);
      var M = 44;
      var iArr = [], lArr = [], lRatioArr = [], bMinArr = [];

      function evalPoint(iVal) {
        if (iVal <= 1e-6) return { L: l0, bMin: 0 };
        if (isDistPowder) {
          var muP = powderMuAtCurrent(iVal);
          var mcP = computeInductance(lgTotM, muP);
          var bMinP = (mcP.L * iVal) / (N * amin);
          return { L: mcP.L, bMin: bMinP };
        }
        // Strictly monotonic 22-step bisection solving Phi(Bmin) * [Rc(Bmin) + Rg] = N * I
        // Guarantees 0 oscillation even for tiny transformer air gaps!
        var niTarget = N * iVal;
        var lo = 0;
        var hi = Math.max(bSatUse * 1.6, (l0 * iVal) / (N * amin) + 0.05);
        for (var bit = 0; bit < 22; bit++) {
          var mid = 0.5 * (lo + hi);
          var ratioB = mid / Math.max(bKnee, 0.04);
          var muLocal = 1 + (muR - 1) / (1 + Math.pow(ratioB, 10));
          var RcMid = le / (MU0 * muLocal * ae);
          var fluxMid = mid * amin; // Conservative saturation bottleneck flux
          var niMid = fluxMid * (RcMid + RgConst);
          if (niMid < niTarget) lo = mid; else hi = mid;
        }
        var bSol = 0.5 * (lo + hi);
        var lSol = clamp((N * amin * bSol) / iVal, l0 * 0.02, l0);
        return { L: lSol, bMin: bSol };
      }

      var iSat80 = iMaxAxis;
      var found80 = false;
      for (var p = 0; p < M; p++) {
        var iVal = (iMaxAxis * p) / (M - 1);
        var pt = evalPoint(iVal);
        var lRat = pt.L / l0;
        iArr.push(iVal);
        lArr.push(pt.L * 1e6); // µH
        lRatioArr.push(lRat * 100); // %
        bMinArr.push(pt.bMin * 1e3); // mT
        if (!found80 && lRat <= 0.80) {
          iSat80 = iVal;
          found80 = true;
        }
      }

      var ptRated = evalPoint(iRatedMagPk);
      var ptOvl = evalPoint(iOvlPk);
      return {
        isTransformer: isTrMode,
        iArr: iArr,
        lArr: lArr,
        lRatioArr: lRatioArr,
        bMinArr: bMinArr,
        l0Uh: l0 * 1e6,
        iRatedPk: iRatedMagPk,
        iOvlPk: iOvlPk,
        iSat80: iSat80,
        lRetRatedPct: (ptRated.L / l0) * 100,
        lRetOvlPct: (ptOvl.L / l0) * 100,
        bMinRatedMt: ptRated.bMin * 1e3,
        bMinOvlMt: ptOvl.bMin * 1e3,
        bsatHotMt: bSatUse * 1e3
      };
    }

    return {
      L: Leff,
      Rc: mc.Rc,
      Rg: mc.Rg,
      Ff: mc.Ff,
      muEff: muEff,
      isDistPowder: isDistPowder,
      gapTotalMm: lgTotM * 1e3,
      gapSubMm: lgSubMm,
      nGaps: nGaps,
      gapLocation: params.gapLocation || 'center',
      B: B,
      bDc: bDc,
      bMin: bMin,
      bMax: bMax,
      deltaB: deltaB,
      bAcPk: bAcPk,
      bPk: bPk,
      aminFactor: aminFactor,
      bPkMin: bPkMin,
      overloadFactor: ovlFac,
      bPkOvl: bPkOvl,
      bsat: bsat,
      satRatio: bPkMin / bsat,
      satRatioOvl: bPkOvl / bsat,
      satWarn: bPkMin > 0.85 * bsat,
      satSevere: bPkMin > 0.96 * bsat,
      ovlSatWarn: bPkOvl > 0.98 * bsat,
      buildBiasCurve: buildBiasCurve
    };
  }

  // 2D Window Magnetic Field H(r,z), Anisotropic Air-Gap Fringing Eddy Loss & Parasitics Solver
  function solveWindowField2D(params, core, wave, magCkt, windPri, windSec, tCu, insulProf) {
    var NR = 24, NZ = 24;
    var hwMm = core.hw;
    var bwMm = core.bw;
    var drMm = hwMm / NR;
    var dzMm = bwMm / NZ;
    var standoffMm = clamp(params.gapStandoffMm || 1.5, 0.3, hwMm * 0.45);
    var isTr = params.compType === 'transformer';
    var rho = rhoCu(tCu);
    var ins = insulProf || getInsulProfile(params);
    var marginMm = ins.marginMm || 0;
    var dPsMm = isTr ? (ins.psTapeMm + (params.faradayShield ? 0.22 : 0)) : 0;

    // Gap axial centers along center leg (mm, in [0, bwMm])
    var gapZs = [];
    var hasDiscreteGap = !magCkt.isDistPowder && magCkt.gapTotalMm > 0.02;
    if (hasDiscreteGap) {
      var K = magCkt.nGaps;
      if (K === 1) {
        gapZs.push(bwMm * 0.5);
      } else {
        for (var g = 0; g < K; g++) {
          gapZs.push(bwMm * (g + 0.5) / K);
        }
      }
    }

    var hGapPk = hasDiscreteGap ? (magCkt.bPk / MU0) : 0;
    var lgSubMm = Math.max(magCkt.gapSubMm, 0.05);

    var priR0 = windPri.rStartMm || standoffMm;
    var priR1 = Math.min(windPri.rEndMm || (priR0 + windPri.fillHeightMm), hwMm - 0.3);
    var secR0 = (isTr && windSec) ? (windSec.rStartMm || (priR1 + dPsMm)) : priR1;
    var secR1 = (isTr && windSec) ? Math.min(windSec.rEndMm || (secR0 + windSec.fillHeightMm), hwMm - 0.3) : priR1;

    var bEffM = Math.max((windPri.bwUsableMm || (bwMm - 1.4)) * 1e-3, 0.003);
    var mmfPeak = windPri.turns * wave.iPkPri / bEffM; // A/m
    var interleaveDiv = isTr ? (params.interleave === 'PSPSP' ? 4 : (params.interleave === 'PSP' ? 2 : 1)) : 1;

    // Precompute frequency-weighted AC harmonic sum sum_h (2*pi*f_h)^2 * (i_h / i_ac)^2
    var omegaSqEff = 0;
    var iAcTotSq = 0;
    for (var hi = 1; hi < wave.harmonics.length; hi++) {
      var hk = wave.harmonics[hi];
      iAcTotSq += hk.iPriRms * hk.iPriRms;
      var wh = TWO_PI * hk.freqHz;
      omegaSqEff += wh * wh * hk.iPriRms * hk.iPriRms;
    }
    var omegaEffSqNorm = iAcTotSq > 1e-8 ? (omegaSqEff / iAcTotSq) : Math.pow(TWO_PI * wave.fs, 2);

    var Hmag = [];
    var Hfringe = [];
    var pDens = []; // local loss density W/cm^3
    var cellType = []; // 0=air, 1=pri copper, 2=sec copper

    var maxH = 1;
    var maxPdens = 1e-4;
    var pFringePri = 0;
    var pFringeSec = 0;
    var hotspotR = 0, hotspotZ = Math.floor(NZ / 2);

    // Anisotropic eddy dimensions (Faraday's law):
    // Br (radial) drives eddy loops across axial face dEffForBr; Bz (axial) across radial thickness dEffForBz!
    var dBrPriM = (windPri.dEffForBrMm || windPri.dEffMm) * 1e-3;
    var dBzPriM = (windPri.dEffForBzMm || windPri.dEffMm) * 1e-3;
    var dBrSecM = windSec ? ((windSec.dEffForBrMm || windSec.dEffMm) * 1e-3) : dBrPriM;
    var dBzSecM = windSec ? ((windSec.dEffForBzMm || windSec.dEffMm) * 1e-3) : dBzPriM;
    var delta1 = Math.sqrt(rho / (Math.PI * wave.fs * MU0));

    function eddyCoeff(dM) {
      var rat = dM / Math.max(1.8 * delta1, 1e-6);
      var shield = 1 / (1 + rat * rat * rat);
      return (Math.PI * Math.PI / 24) * (dM * dM * shield / rho);
    }
    var kBrPri = eddyCoeff(dBrPriM), kBzPri = eddyCoeff(dBzPriM);
    var kBrSec = eddyCoeff(dBrSecM), kBzSec = eddyCoeff(dBzSecM);

    var priCuFrac = clamp(windPri.totalCuAreaMm2 / Math.max((priR1 - priR0) * (windPri.bwUsableMm || bwMm), 1), 0.15, 0.88);
    var secCuFrac = (isTr && windSec) ? clamp(windSec.totalCuAreaMm2 / Math.max((secR1 - secR0) * (windSec.bwUsableMm || bwMm), 1), 0.15, 0.88) : 0;
    var zMarginBot = 0.7 + marginMm;
    var zMarginTop = bwMm - 0.7 - marginMm;

    for (var iz = 0; iz < NZ; iz++) {
      var zMm = (iz + 0.5) * dzMm;
      var rowH = new Float64Array(NR);
      var rowHf = new Float64Array(NR);
      var rowP = new Float64Array(NR);
      var rowT = new Uint8Array(NR);

      for (var ir = 0; ir < NR; ir++) {
        var rMm = (ir + 0.5) * drMm;
        // 1) 1D MMF field (triangular across winding; canceled by interleaving for transformers)
        var u = clamp((rMm - priR0) / Math.max(secR1 - priR0, 0.5), 0, 1);
        var hMmf = 0;
        if (!isTr) {
          if (rMm >= priR0 && rMm <= priR1) {
            hMmf = mmfPeak * (1 - clamp((rMm - priR0) / Math.max(priR1 - priR0, 0.5), 0, 1));
          } else if (rMm < priR0) {
            hMmf = mmfPeak;
          }
        } else {
          var saw = 1 - Math.abs(2 * ((u * interleaveDiv) % 1) - 1);
          hMmf = (mmfPeak / interleaveDiv) * saw;
        }

        // 2) 2D analytical fringing field superposed from each discrete air gap
        var hfR = 0, hfZ = 0;
        if (hasDiscreteGap) {
          for (g = 0; g < gapZs.length; g++) {
            var dz = zMm - gapZs[g];
            var dist = Math.hypot(rMm, dz) + 0.08 * lgSubMm;
            var decay = (1 / Math.PI) * Math.atan((0.55 * lgSubMm) / dist) * Math.exp(-rMm / Math.max(2.6 * lgSubMm, 0.6));
            var angG = Math.atan2(dz, rMm + 0.05);
            hfR += hGapPk * decay * Math.cos(angG);
            hfZ += hGapPk * decay * Math.sin(angG);
          }
          if (params.gapLocation === 'all') {
            var rOut = Math.max(hwMm - rMm, 0.05);
            for (g = 0; g < gapZs.length; g++) {
              var dzO = zMm - gapZs[g];
              var distO = Math.hypot(rOut, dzO) + 0.08 * lgSubMm;
              var decayO = (0.5 / Math.PI) * Math.atan((0.5 * lgSubMm) / distO) * Math.exp(-rOut / Math.max(2.4 * lgSubMm, 0.6));
              hfR -= hGapPk * decayO;
            }
          }
        }

        var hfMagPk = Math.hypot(hfR, hfZ);
        var acScale = hasDiscreteGap ? ((magCkt.bAcPk / Math.max(magCkt.bPk, 1e-6)) / Math.SQRT2) : 0;
        var bFrAc = MU0 * Math.abs(hfR) * acScale;
        var bFzAc = MU0 * Math.abs(hfZ) * acScale;
        var hTot = Math.hypot(hfR, hMmf + hfZ);
        rowH[ir] = hTot;
        rowHf[ir] = hfMagPk;
        if (hTot > maxH) maxH = hTot;

        // Cell region classification (respects safety margin tape zones!)
        var inZ = zMm >= zMarginBot && zMm <= zMarginTop;
        var cType = 0;
        if (inZ && rMm >= priR0 && rMm <= priR1) cType = 1;
        else if (isTr && inZ && rMm >= secR0 && rMm <= secR1) cType = 2;
        rowT[ir] = cType;

        // Exact revolved cell volume using true layer perimeter turnPerimeterAtRadius
        var circM = turnPerimeterAtRadius(core, rMm) * 1e-3;
        var dVolM3 = (drMm * 1e-3) * (dzMm * 1e-3) * circM;

        // Anisotropic transverse-field eddy loss density from Br & Bz
        var pCellW = 0;
        if (cType === 1 && (bFrAc > 1e-7 || bFzAc > 1e-7)) {
          var pVol = (kBrPri * bFrAc * bFrAc + kBzPri * bFzAc * bFzAc) * omegaEffSqNorm * priCuFrac;
          pCellW = pVol * dVolM3;
          pFringePri += pCellW;
          rowP[ir] = (pVol * 1e-6); // W/cm^3
        } else if (cType === 2 && (bFrAc > 1e-7 || bFzAc > 1e-7)) {
          var pVol2 = (kBrSec * bFrAc * bFrAc + kBzSec * bFzAc * bFzAc) * omegaEffSqNorm * secCuFrac;
          pCellW = pVol2 * dVolM3;
          pFringeSec += pCellW;
          rowP[ir] = (pVol2 * 1e-6);
        }

        if (rowP[ir] > maxPdens) {
          maxPdens = rowP[ir];
          hotspotR = ir;
          hotspotZ = iz;
        }
      }
      Hmag.push(rowH);
      Hfringe.push(rowHf);
      pDens.push(rowP);
      cellType.push(rowT);
    }

    // Accurate Dowell Interleaved Analytical Leakage Inductance Llk (includes P-S insulation dPsMm!)
    var lLeakPriH = 0;
    if (isTr && windSec) {
      var mltAvgM = 0.5 * (windPri.actualMltMm + windSec.actualMltMm) * 1e-3;
      var hpM = windPri.fillHeightMm * 1e-3;
      var hsM = windSec.fillHeightMm * 1e-3;
      var dPsM = dPsMm * 1e-3;
      lLeakPriH = MU0 * (windPri.turns * windPri.turns * mltAvgM) / (interleaveDiv * interleaveDiv * bEffM) *
        ((hpM + hsM) / 3 + interleaveDiv * dPsM);
    }

    // Distributed Winding Capacitance Cw, Common-Mode Cps (with optional Faraday shield) & SRF
    var epsR = (windPri.wireType === 'pcb') ? 4.2 : 3.4;
    function calcSelfCapPf(w) {
      if (!w) return 0;
      var m = Math.max(w.layers, 1);
      var mltM = (w.actualMltMm || core.mlt) * 1e-3;
      var bM = Math.max((w.bwUsableMm || (bwMm - 1.4)) * 1e-3, 0.003);
      var dLayM = Math.max((w.insulLayMm || 0.18) * 1e-3, 0.06e-3);
      var shapeK = (w.wireType === 'round' || w.wireType === 'litz') ? 0.68 : 1.0;
      if (m === 1) {
        // Single-layer turn-to-turn capacitance (e.g. Edgewise or single-layer Litz -> ultra-low Cw!)
        var hContactM = Math.max((w.condRadialMm || 1.0) * 1e-3, 0.2e-3);
        var dTtM = Math.max(0.14e-3, dLayM * 0.65);
        var cTt = EPS0 * epsR * (hContactM * mltM / dTtM) * shapeK;
        return (cTt / Math.max(w.turns - 1, 1)) * 1e12;
      }
      var cLayer = EPS0 * epsR * (bM * mltM / dLayM) * shapeK;
      // Massarini/Snelling energy-equivalent linear-wound multilayer reduction: (4/3)*(m-1)/m^2 * C0
      return (4 / 3) * ((m - 1) / (m * m)) * cLayer * 1e12;
    }

    var cSelfPriPf = calcSelfCapPf(windPri);
    var cSelfSecPf = isTr && windSec ? calcSelfCapPf(windSec) : 0;
    var nRatio = (isTr && windSec) ? (windSec.turns / Math.max(windPri.turns, 1)) : 1;
    var cSelfEqPf = cSelfPriPf + (isTr ? (cSelfSecPf * nRatio * nRatio * 0.35) : 0);

    var cPsRawPf = 0, cPsEffPf = 0, pShieldW = 0;
    if (isTr && windSec) {
      var mltIfM = turnPerimeterAtRadius(core, 0.5 * (priR1 + secR0)) * 1e-3;
      var dPsCapM = Math.max(ins.psTapeMm * 1e-3, 0.10e-3);
      cPsRawPf = interleaveDiv * EPS0 * 3.4 * (bEffM * mltIfM / dPsCapM) * 1e12;
      if (params.faradayShield) {
        // Thin 0.05mm copper Faraday shield shunts ~88% of P-S displacement current to primary DC return
        cPsEffPf = cPsRawPf * 0.12;
        var tShield = 0.05e-3;
        var rShield = rho * (mltIfM / (tShield * bEffM));
        var hIfRms = (windPri.turns * wave.iRmsPri) / (interleaveDiv * bEffM);
        var bIf = MU0 * hIfRms;
        var pVolSh = (Math.PI * Math.PI / 24) * (tShield * tShield / rho) * omegaEffSqNorm * bIf * bIf;
        pShieldW = clamp(pVolSh * (tShield * bEffM * mltIfM) * interleaveDiv, 0.02, 4.0);
        void rShield;
      } else {
        cPsEffPf = cPsRawPf;
      }
    }

    var lForSrf = isTr ? Math.max(magCkt.L, 10e-6) : Math.max(magCkt.L, 0.1e-6);
    var srfHz = 1 / (TWO_PI * Math.sqrt(lForSrf * Math.max(cSelfEqPf * 1e-12, 0.5e-12)));
    var srfMhz = srfHz / 1e6;
    var iCmPeakA = (cPsEffPf * 1e-12) * 20e9; // Benchmark dv/dt = 20 V/ns common-mode current

    return {
      NR: NR,
      NZ: NZ,
      gapZs: gapZs,
      priR0: priR0,
      priR1: priR1,
      secR0: secR0,
      secR1: secR1,
      marginMm: marginMm,
      dPsMm: dPsMm,
      Hmag: Hmag,
      Hfringe: Hfringe,
      pDens: pDens,
      cellType: cellType,
      maxH: maxH,
      maxPdens: maxPdens,
      pFringePri: pFringePri,
      pFringeSec: pFringeSec,
      pFringeTot: pFringePri + pFringeSec + pShieldW,
      pShieldW: pShieldW,
      hotspotR: hotspotR,
      hotspotZ: hotspotZ,
      lLeakPriH: lLeakPriH,
      parasitics: {
        cSelfPriPf: cSelfPriPf,
        cSelfSecPf: cSelfSecPf,
        cSelfEqPf: cSelfEqPf,
        cPsRawPf: cPsRawPf,
        cPsEffPf: cPsEffPf,
        faradayShield: !!(isTr && params.faradayShield),
        srfMhz: srfMhz,
        srfRatio: srfHz / Math.max(wave.fs, 1e3),
        srfWarn: srfHz < 5.0 * wave.fs,
        iCmPeakA: iCmPeakA,
        lLeakUh: lLeakPriH * 1e6,
        lLeakSecUh: lLeakPriH * 1e6 * nRatio * nRatio,
        insulStd: ins
      }
    };
  }

  // Compute harmonic-by-harmonic copper loss (DC + Dowell / Sullivan Litz + Parallel Circulating Loss)
  function computeWindingLoss(wind, harmonics, isSec, tCu, interleaveDiv, transposedPar) {
    var rho = rhoCu(tCu);
    var rdc = rho * (wind.lcuM / Math.max(wind.acuMm2 * 1e-6, 1e-10));
    var iDc = isSec ? 0 : harmonics[0].iPriRms;
    var pDc = iDc * iDc * rdc;
    var mBase = Math.max(wind.layers / Math.max(interleaveDiv || 1, 1), 0.5);

    // Non-transposed multi-layer parallel strands experience circulating-current AC loss penalty
    var circWarn = (!wind.isLitz && wind.nPar > 1 && wind.layers > 1 && !transposedPar);
    var kCirc = circWarn ? (1 + 0.16 * (wind.nPar - 1) * Math.min(wind.layers - 1, 3)) : 1.0;

    var pAc = 0;
    var harmBreakdown = [{ h: 0, freqKhz: 0, iRms: iDc, fr: 1.0, lossW: pDc }];
    for (var hi = 1; hi < harmonics.length; hi++) {
      var hk = harmonics[hi];
      var ih = isSec ? hk.iSecRms : hk.iPriRms;
      if (ih < 1e-5) {
        harmBreakdown.push({ h: hk.h, freqKhz: hk.freqHz / 1e3, iRms: 0, fr: 1.0, lossW: 0 });
        continue;
      }
      var delta = Math.sqrt(rho / (Math.PI * hk.freqHz * MU0));
      var fr;
      if (wind.isLitz) {
        // Upgraded Sullivan / Ferreira Litz formula: strand skin + internal bundle + external layer proximity
        var dsM = (wind.dEffMm / 0.886) * 1e-3;
        var xiS = dsM / Math.max(delta, 1e-7);
        var fSkin = dowellFactor(xiS * 0.5, 1.0);
        var shieldL = 1 / (1 + Math.pow(xiS / 1.85, 3));
        var etaB = clamp((wind.turnsPerLayer * wind.dBundleMm) / Math.max(wind.bwUsableMm || 15, 2), 0.35, 0.95);
        var mLitz = Math.max(mBase, 1.0);
        // Bundle self-proximity (1/2) + layer proximity ((4*m^2 - 1)/3 * eta^2) scaled by packing
        var proxFactor = (Math.PI * Math.PI / 24) * wind.litzStrands * wind.packLitz *
          Math.pow(xiS, 4) * shieldL * (0.28 + ((4 * mLitz * mLitz - 1) / 3) * etaB * etaB * 0.22);
        fr = Math.max(1.0, fSkin + proxFactor);
      } else {
        var xi = ((wind.dEffMm * 1e-3) / Math.max(delta, 1e-7)) * Math.sqrt(wind.porosity);
        fr = dowellFactor(xi, mBase) * kCirc;
      }
      var lh = ih * ih * rdc * fr;
      pAc += lh;
      harmBreakdown.push({ h: hk.h, freqKhz: hk.freqHz / 1e3, iRms: ih, fr: fr, lossW: lh });
    }

    var iTotSq = iDc * iDc;
    for (hi = 1; hi < harmonics.length; hi++) {
      var ih2 = isSec ? harmonics[hi].iSecRms : harmonics[hi].iPriRms;
      iTotSq += ih2 * ih2;
    }
    var pNaive = iTotSq * rdc;
    var frEff = pNaive > 1e-6 ? ((pDc + pAc) / pNaive) : 1.0;

    return {
      rdc: rdc,
      pDc: pDc,
      pAc: pAc,
      pTotal: pDc + pAc,
      frEff: frEff,
      kCirc: kCirc,
      circWarn: circWarn,
      jRms: Math.sqrt(iTotSq) / Math.max(wind.acuMm2, 1e-4),
      delta1Mm: Math.sqrt(rho / (Math.PI * Math.max(harmonics[1] ? harmonics[1].freqHz : 100e3, 1e3) * MU0)) * 1e3,
      harmBreakdown: harmBreakdown
    };
  }

  // Exact iGSE Core Loss + DC-Bias + Ferrite Temp Curve + Discrete Gap End-Face Core Loss (Pgap,core)
  function computeCoreLoss(params, core, wave, magCkt, tCore, bsatEffOverride) {
    var ve = core.ve * 1e-9; // m^3
    var ae = core.ae * 1e-6; // m^2
    var k = Math.max(params.steinK || 24.5, 0.5);
    var a = clamp(params.steinA || 1.42, 0.5, 3.0);
    var b = clamp(params.steinB || 2.68, 1.0, 3.8);
    var ki = computeIgseKi(k, a, b);
    var dB = Math.max(magCkt.deltaB, 1e-6);

    var N = wave.N;
    var dt = wave.Ts / N;
    var integ = 0;
    for (var i = 0; i < N; i++) {
      var iNext = (i + 1) % N;
      var dBdt = Math.abs((magCkt.B[iNext] - magCkt.B[i]) / dt);
      integ += Math.pow(dBdt, a) * dt;
    }
    var pvIgse = ki * Math.pow(dB, b - a) * (integ / wave.Ts); // W/m^3

    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var tEval = clamp(tCore || 85, 20, 220);
    var fTemp = clamp(1 + 0.00014 * Math.pow(tEval - meta.tOptC, 2), 1.0, 2.8);

    var bsatUse = Math.max(bsatEffOverride || magCkt.bsat, 0.08);
    var dcRatio = Math.abs(magCkt.bDc) / bsatUse;
    var kDcBias = 1 + 0.72 * Math.pow(dcRatio, 1.85);

    var pBase = pvIgse * ve * fTemp;
    var pDcExtra = pBase * (kDcBias - 1);

    // Gap end-face localized flux-bending & grinding micro-stress core loss (prevents infinite gap splitting)
    var pGapCore = 0;
    if (!magCkt.isDistPowder && magCkt.gapTotalMm > 0.02) {
      var nFaces = 2 * magCkt.nGaps * (params.gapLocation === 'all' ? 1.45 : 1.0);
      var vZone = nFaces * (0.65e-3) * ae; // ~0.65mm flux-bending + ground surface layer per pole face
      var geomBoost = 0.45 + 0.25 * clamp((magCkt.gapSubMm * 1e-3) / Math.sqrt(ae), 0, 1.0);
      pGapCore = pvIgse * fTemp * vZone * geomBoost * 1.35;
    }

    var pTotal = pBase + pDcExtra + pGapCore;

    return {
      pvIgseKwM3: (pvIgse * fTemp * kDcBias) / 1000,
      fTemp: fTemp,
      kDcBias: kDcBias,
      pBase: pBase,
      pDcExtra: pDcExtra,
      pGapCore: pGapCore,
      pTotal: pTotal
    };
  }

  // ==================== Shared-Leg Magnetic Integration Physics Solver ====================
  // Models 2-unit (Main + Lr OR T1 + T2) and 3-unit (T2 — Shared A — T1 — Shared B — Lr) shared-leg integrated cores:
  //   - Exact time-domain flux superposition per leg Φ_leg(t) -> B_leg(t)
  //   - Worst-case phase-envelope peak B_env (critical when phase shift φ varies across load/line angle)
  //   - Non-overlapping volume conservation (Ve_ind + Ve_sh === Ve_total) & exact iGSE core loss per leg
  function solveIntegratedCore(params, core, wave, magCkt, coreLoss, bsatInfo, tCoreC, lcScale) {
    var ig = params && params.integrated;
    if (!ig || !ig.enabled) return null;

    var topo = ig.topo || 'tr_lr'; // 'tr_lr' | 'tr1_tr2' | 'tr1_tr2_lr'
    var is3Unit = topo === 'tr1_tr2_lr';
    var isDualTr = topo === 'tr1_tr2';
    var N = wave.N;
    var Ts = wave.Ts;
    var dt = Ts / N;

    var ae1 = Math.max(core.ae, 5) * 1e-6;         // m^2
    var ve1Full = Math.max(core.ve, 100) * 1e-9;   // m^3
    var k1 = Math.max(params.steinK || 24.5, 0.5);
    var a1 = clamp(params.steinA || 1.42, 0.5, 3.0);
    var b1 = clamp(params.steinB || 2.68, 1.0, 3.8);
    var fTemp1 = coreLoss.fTemp || 1.0;
    var bsat1 = Math.max((bsatInfo && bsatInfo.bsatEff) || magCkt.bsat || 0.41, 0.08);

    // Auxiliary unit parameters (Lr in tr_lr / tr1_tr2_lr, or T2 in tr1_tr2)
    var aeAux = Math.max(ig.auxAeMm2 || core.ae, 5) * 1e-6;
    var veAuxFull = Math.max(ig.auxVeMm3 || core.ve, 100) * 1e-9;
    var kAux = Math.max(ig.auxSteinK || k1, 0.5);
    var aAux = clamp(ig.auxSteinA || a1, 0.5, 3.0);
    var bAux = clamp(ig.auxSteinB || b1, 1.0, 3.8);
    var bsatAuxRaw = Math.max(ig.auxBsat || params.bsat || 0.41, 0.08);
    var bsatAux = bsatAuxRaw * (bsat1 / Math.max(params.bsat || 0.41, 0.08));

    // Main unit instantaneous flux waveform Φ1(t) [Wb]
    var phi1 = new Float64Array(N);
    var phi1Pk = 0;
    for (var j = 0; j < N; j++) {
      phi1[j] = magCkt.B[j] * ae1;
      var ap1 = Math.abs(phi1[j]);
      if (ap1 > phi1Pk) phi1Pk = ap1;
    }

    // Auxiliary & T2 flux waveforms [Wb]
    var phi2 = new Float64Array(N); // T2 flux (used in tr1_tr2 and tr1_tr2_lr)
    var phiLr = new Float64Array(N); // Lr flux (used in tr_lr and tr1_tr2_lr)
    var phi2Pk = 0, phiLrPk = 0;

    function resampleArr(src, outArr) {
      var M = src.length;
      var pk = 0;
      for (var i = 0; i < N; i++) {
        var pos = (i / N) * M;
        var i0 = Math.floor(pos) % M;
        var i1 = (i0 + 1) % M;
        var fr = pos - Math.floor(pos);
        var val = src[i0] * (1 - fr) + src[i1] * fr;
        outArr[i] = val;
        if (Math.abs(val) > pk) pk = Math.abs(val);
      }
      return pk;
    }

    var impFlux = ig.importedAuxFlux;
    if (impFlux && Array.isArray(impFlux.phiTr2) && impFlux.phiTr2.length >= 16) {
      phi2Pk = resampleArr(impFlux.phiTr2, phi2);
    } else {
      for (j = 0; j < N; j++) { phi2[j] = phi1[j]; }
      phi2Pk = phi1Pk;
    }

    if (impFlux && Array.isArray(impFlux.phiAux) && impFlux.phiAux.length >= 16) {
      phiLrPk = resampleArr(impFlux.phiAux, phiLr);
    } else {
      var lAuxH = Math.max(ig.auxIndUh || 30, 0.1) * 1e-6;
      var nAux = Math.max(Math.round(ig.auxTurns || 12), 1);
      var iRmsA = Math.max(ig.auxIRms || 0, 0);
      var iDcA = ig.auxIDc || 0;
      var phaseRad = ((ig.auxPhaseDeg || 0) * Math.PI) / 180;
      for (j = 0; j < N; j++) {
        var iInst = iDcA + iRmsA * Math.SQRT2 * Math.sin(TWO_PI * (j / N) - phaseRad);
        var fl = (lAuxH * iInst) / nAux;
        phiLr[j] = fl;
        if (Math.abs(fl) > phiLrPk) phiLrPk = Math.abs(fl);
      }
    }

    // Shared-leg geometry & flux split ratios
    var aeShA = Math.max(ig.shAAeMm2 || (core.ae * 0.55), 5) * 1e-6;
    var veShAReq = Math.max(ig.shAVeMm3 || (core.ve * 0.35), 100) * 1e-9;
    var polA = ig.shAPol === 'additive' ? 1 : -1;
    var kA1 = clamp(typeof ig.kA1 === 'number' ? ig.kA1 : 0.50, 0, 1);
    var kA2 = clamp(typeof ig.kA2 === 'number' ? ig.kA2 : 0.50, 0, 1);
    var kALr = is3Unit ? clamp(typeof ig.kALr === 'number' ? ig.kALr : 0.20, 0, 1) : 0;

    var aeShB = Math.max(ig.shBAeMm2 || (core.ae * 0.55), 5) * 1e-6;
    var veShBReq = is3Unit ? (Math.max(ig.shBVeMm3 || (core.ve * 0.35), 100) * 1e-9) : 0;
    var polB = ig.shBPol === 'additive' ? 1 : -1;
    var kB1 = is3Unit ? clamp(typeof ig.kB1 === 'number' ? ig.kB1 : 0.50, 0, 1) : 0;
    var kBLr = is3Unit ? clamp(typeof ig.kBLr === 'number' ? ig.kBLr : 0.75, 0, 1) : 0;
    var lrHasOuter = !!ig.lrHasOuterLeg;

    // Non-overlapping volume allocation (strict Ve conservation!)
    var ve1Ind, ve2Ind = 0, veLrInd = 0, veShA = 0, veShB = 0, veSeparateTot = 0;
    if (is3Unit) {
      var ve2Full = ve1Full;
      var shA1 = Math.min(0.5 * veShAReq, 0.85 * ve1Full);
      var shA2 = Math.min(0.5 * veShAReq, 0.85 * ve2Full);
      veShA = shA1 + shA2;
      var ve1AfterA = Math.max(ve1Full - shA1, 0);
      ve2Ind = Math.max(ve2Full - shA2, 0);
      var shB1 = Math.min(0.5 * veShBReq, 0.85 * ve1AfterA);
      var shBLr = Math.min(0.5 * veShBReq, 0.85 * veAuxFull);
      veShB = shB1 + shBLr;
      ve1Ind = Math.max(ve1AfterA - shB1, 0);
      veLrInd = Math.max(veAuxFull - shBLr, 0);
      veSeparateTot = ve1Full + ve2Full + veAuxFull;
    } else if (isDualTr) {
      var ve2F = veAuxFull;
      var sh1 = Math.min(0.5 * veShAReq, 0.85 * ve1Full);
      var sh2 = Math.min(0.5 * veShAReq, 0.85 * ve2F);
      veShA = sh1 + sh2;
      ve1Ind = Math.max(ve1Full - sh1, 0);
      ve2Ind = Math.max(ve2F - sh2, 0);
      veSeparateTot = ve1Full + ve2F;
    } else {
      // tr_lr: Main + Aux (Lr) sharing Leg A
      var shM = Math.min(0.5 * veShAReq, 0.85 * ve1Full);
      var shL = Math.min(0.5 * veShAReq, 0.85 * veAuxFull);
      veShA = shM + shL;
      ve1Ind = Math.max(ve1Full - shM, 0);
      veLrInd = Math.max(veAuxFull - shL, 0);
      veSeparateTot = ve1Full + veAuxFull;
    }
    var veIntegratedTot = ve1Ind + ve2Ind + veLrInd + veShA + veShB;
    var volErrPct = (Math.abs(veIntegratedTot - veSeparateTot) / Math.max(veSeparateTot, 1e-12)) * 100;

    // Exact iGSE evaluator for any leg flux waveform Φ(t)
    var gammaCore = (lcScale && lcScale.active) ? lcScale.gammaCore : 1.0;
    function evalFluxIgse(phiArr, aeM2, veM3, kS, aS, bS, fT, bsatT) {
      var bWaveMt = new Float64Array(N);
      var bMin = Infinity, bMax = -Infinity, bSum = 0;
      for (var i = 0; i < N; i++) {
        var bT = phiArr[i] / Math.max(aeM2, 1e-8);
        bWaveMt[i] = bT * 1e3;
        if (bT < bMin) bMin = bT;
        if (bT > bMax) bMax = bT;
        bSum += bT;
      }
      var deltaB = Math.max(bMax - bMin, 0);
      var bPk = Math.max(Math.abs(bMin), Math.abs(bMax));
      var bDc = bSum / N;
      var pCore = 0;
      if (deltaB > 1e-7 && veM3 > 1e-12) {
        var ki = computeIgseKi(kS, aS, bS);
        var integ = 0;
        for (i = 0; i < N; i++) {
          var iNext = (i + 1) % N;
          var dBdt = Math.abs(((phiArr[iNext] - phiArr[i]) / Math.max(aeM2, 1e-8)) / dt);
          integ += Math.pow(dBdt, aS) * dt;
        }
        var pv = ki * Math.pow(deltaB, bS - aS) * (integ / Ts);
        var kBias = 1 + 0.72 * Math.pow(Math.abs(bDc) / Math.max(bsatT, 0.08), 1.85);
        pCore = pv * veM3 * fT * kBias * gammaCore;
      }
      return {
        bWaveMt: bWaveMt,
        bMaxMt: bPk * 1e3,
        deltaBMt: deltaB * 1e3,
        pCoreW: pCore
      };
    }

    function makeLegEntry(id, name, formula, phiArr, aeM2, veM3, envPhiPk, bsatLim, kS, aS, bS, fT, isShared) {
      var r = evalFluxIgse(phiArr, aeM2, veM3, kS, aS, bS, fT, bsatLim);
      var bEnvMt = Math.max(r.bMaxMt, (envPhiPk / Math.max(aeM2, 1e-8)) * 1e3);
      var bsatMt = bsatLim * 1e3;
      var utilPct = (r.bMaxMt / Math.max(bsatMt, 1)) * 100;
      var envUtilPct = (bEnvMt / Math.max(bsatMt, 1)) * 100;
      var st = (utilPct >= 100 || envUtilPct >= 102) ? 'SAT' : ((utilPct >= 85 || envUtilPct >= 88) ? 'WARN' : 'OK');
      return {
        id: id,
        name: name,
        formula: formula,
        aeMm2: Number((aeM2 * 1e6).toFixed(1)),
        veMm3: Math.round(veM3 * 1e9),
        bWaveMt: r.bWaveMt,
        bMaxMt: r.bMaxMt,
        bEnvMt: bEnvMt,
        deltaBMt: r.deltaBMt,
        bsatMt: bsatMt,
        utilPct: utilPct,
        envUtilPct: envUtilPct,
        status: st,
        pCoreW: r.pCoreW,
        isShared: !!isShared
      };
    }

    var legs = [];
    var splitWarnings = [];

    // Independent center legs
    var legMain = makeLegEntry('main_center', is3Unit ? 'T1 主变中柱' : (isDualTr ? 'T1 变压器中柱' : '主磁件中柱 (Main)'), 'Φ1', phi1, ae1, ve1Ind, phi1Pk, bsat1, k1, a1, b1, fTemp1, false);
    legs.push(legMain);

    var pSepMain = evalFluxIgse(phi1, ae1, ve1Full, k1, a1, b1, fTemp1, bsat1).pCoreW;
    var pSepAux = 0;
    var cancelAPct = 0, cancelBPct = 0;

    if (is3Unit) {
      if (kA1 + kB1 > 1.001) splitWarnings.push('T1 分流系数之和 (kA1+kB1=' + (kA1 + kB1).toFixed(2) + ') > 1.00，请核对双边柱磁通分配');
      if (kALr + kBLr > 1.001) splitWarnings.push('Lr 分流系数之和 (kALr+kBLr=' + (kALr + kBLr).toFixed(2) + ') > 1.00，请核对 Lr 回流比例');

      var legT2 = makeLegEntry('tr2_center', 'T2 副变中柱', 'Φ2', phi2, ae1, ve2Ind, phi2Pk, bsat1, k1, a1, b1, fTemp1, false);
      var legLr = makeLegEntry('lr_center', 'Lr 电感中柱', 'ΦLr', phiLr, aeAux, veLrInd, phiLrPk, bsatAux, kAux, aAux, bAux, fTemp1, false);
      legs.push(legT2, legLr);
      pSepAux = evalFluxIgse(phi2, ae1, ve1Full, k1, a1, b1, fTemp1, bsat1).pCoreW +
        evalFluxIgse(phiLr, aeAux, veAuxFull, kAux, aAux, bAux, fTemp1, bsatAux).pCoreW;

      // Shared Leg A: kA1*Φ1 ± kA2*Φ2 ± kALr*ΦLr
      var phiShA = new Float64Array(N);
      var phi12Pk = 0;
      for (j = 0; j < N; j++) {
        var p12 = kA1 * phi1[j] + polA * kA2 * phi2[j];
        if (Math.abs(p12) > phi12Pk) phi12Pk = Math.abs(p12);
        phiShA[j] = p12 + polB * kALr * phiLr[j];
      }
      var envShA = phi12Pk + kALr * phiLrPk;
      var shAForm = kA1.toFixed(2) + 'Φ1 ' + (polA > 0 ? '+' : '−') + ' ' + kA2.toFixed(2) + 'Φ2' + (kALr > 0 ? (' ' + (polB > 0 ? '+' : '−') + ' ' + kALr.toFixed(2) + 'ΦLr') : '');
      var legShA = makeLegEntry('shared_a', '共用边柱 A (T1/T2)', shAForm, phiShA, aeShA, veShA, envShA, bsat1, k1, a1, b1, fTemp1, true);
      var sumCompA = kA1 * phi1Pk + kA2 * phi2Pk + kALr * phiLrPk;
      cancelAPct = sumCompA > 1e-12 ? clamp((1 - (legShA.bMaxMt * 1e-3 * aeShA) / sumCompA) * 100, 0, 100) : 0;

      // Shared Leg B: kB1*Φ1 ± kBLr*ΦLr
      var phiShB = new Float64Array(N);
      for (j = 0; j < N; j++) {
        phiShB[j] = kB1 * phi1[j] + polB * kBLr * phiLr[j];
      }
      var envShB = kB1 * phi1Pk + kBLr * phiLrPk;
      var shBForm = kB1.toFixed(2) + 'Φ1 ' + (polB > 0 ? '+' : '−') + ' ' + kBLr.toFixed(2) + 'ΦLr';
      var legShB = makeLegEntry('shared_b', '共用边柱 B (T1/Lr)', shBForm, phiShB, aeShB, veShB, envShB, Math.min(bsat1, bsatAux), k1, a1, b1, fTemp1, true);
      var sumCompB = kB1 * phi1Pk + kBLr * phiLrPk;
      cancelBPct = sumCompB > 1e-12 ? clamp((1 - (legShB.bMaxMt * 1e-3 * aeShB) / sumCompB) * 100, 0, 100) : 0;

      legs.push(legShA, legShB);

      // Outer leg(s): T2 outer leg (+ optional Lr outer leg)
      var kT2Out = Math.max(1 - kA2, 0);
      var kLrRem = Math.max(1 - kBLr - kALr, 0);
      var phiT2Out = new Float64Array(N);
      var kLrInT2Out = lrHasOuter ? 0 : kLrRem;
      for (j = 0; j < N; j++) {
        phiT2Out[j] = kT2Out * phi2[j] + polB * kLrInT2Out * phiLr[j];
      }
      var envT2Out = kT2Out * phi2Pk + kLrInT2Out * phiLrPk;
      var aeOuterT2 = Math.max(0.5 * ae1, 1e-6);
      legs.push(makeLegEntry('t2_outer', 'T2 远端外边柱', kT2Out.toFixed(2) + 'Φ2' + (kLrInT2Out > 0.005 ? (' ± ' + kLrInT2Out.toFixed(2) + 'ΦLr') : ''), phiT2Out, aeOuterT2, 0, envT2Out, bsat1, k1, a1, b1, fTemp1, false));
      if (lrHasOuter && kLrRem > 0.005) {
        var phiLrOut = new Float64Array(N);
        for (j = 0; j < N; j++) phiLrOut[j] = kLrRem * phiLr[j];
        legs.push(makeLegEntry('lr_outer', 'Lr 远端外边柱', kLrRem.toFixed(2) + 'ΦLr', phiLrOut, Math.max(0.5 * aeAux, 1e-6), 0, kLrRem * phiLrPk, bsatAux, kAux, aAux, bAux, fTemp1, false));
      }
    } else if (isDualTr) {
      var legT2s = makeLegEntry('tr2_center', 'T2 变压器中柱', 'Φ2', phi2, aeAux, ve2Ind, phi2Pk, bsatAux, kAux, aAux, bAux, fTemp1, false);
      legs.push(legT2s);
      pSepAux = evalFluxIgse(phi2, aeAux, veAuxFull, kAux, aAux, bAux, fTemp1, bsatAux).pCoreW;

      var phiShTr = new Float64Array(N);
      for (j = 0; j < N; j++) phiShTr[j] = kA1 * phi1[j] + polA * kA2 * phi2[j];
      var envShTr = Math.abs(kA1 * phi1Pk + polA * kA2 * phi2Pk);
      var legShTr = makeLegEntry('shared_a', '共用边柱 (T1/T2)', kA1.toFixed(2) + 'Φ1 ' + (polA > 0 ? '+' : '−') + ' ' + kA2.toFixed(2) + 'Φ2', phiShTr, aeShA, veShA, envShTr, Math.min(bsat1, bsatAux), k1, a1, b1, fTemp1, true);
      var sumC2 = kA1 * phi1Pk + kA2 * phi2Pk;
      cancelAPct = sumC2 > 1e-12 ? clamp((1 - (legShTr.bMaxMt * 1e-3 * aeShA) / sumC2) * 100, 0, 100) : 0;
      legs.push(legShTr);

      var kOut1 = Math.max(1 - kA1, 0);
      var phiOut1 = new Float64Array(N);
      for (j = 0; j < N; j++) phiOut1[j] = kOut1 * phi1[j];
      legs.push(makeLegEntry('main_outer', 'T1 远端外边柱', kOut1.toFixed(2) + 'Φ1', phiOut1, Math.max(0.5 * ae1, 1e-6), 0, kOut1 * phi1Pk, bsat1, k1, a1, b1, fTemp1, false));
    } else {
      // 2-unit: Main + Lr sharing Leg A
      var legAux = makeLegEntry('lr_center', (ig.auxLabel || '辅助电感 Lr') + ' 中柱', 'Φ2 (Lr)', phiLr, aeAux, veLrInd, phiLrPk, bsatAux, kAux, aAux, bAux, fTemp1, false);
      legs.push(legAux);
      pSepAux = evalFluxIgse(phiLr, aeAux, veAuxFull, kAux, aAux, bAux, fTemp1, bsatAux).pCoreW;

      var phiShM = new Float64Array(N);
      for (j = 0; j < N; j++) phiShM[j] = kA1 * phi1[j] + polA * kA2 * phiLr[j];
      var envShM = kA1 * phi1Pk + kA2 * phiLrPk;
      var legShM = makeLegEntry('shared_a', '共用边柱 (Main/Lr)', kA1.toFixed(2) + 'Φ1 ' + (polA > 0 ? '+' : '−') + ' ' + kA2.toFixed(2) + 'Φ2', phiShM, aeShA, veShA, envShM, Math.min(bsat1, bsatAux), k1, a1, b1, fTemp1, true);
      var sumCM = kA1 * phi1Pk + kA2 * phiLrPk;
      cancelAPct = sumCM > 1e-12 ? clamp((1 - (legShM.bMaxMt * 1e-3 * aeShA) / sumCM) * 100, 0, 100) : 0;
      legs.push(legShM);

      var kMOut = Math.max(1 - kA1, 0);
      var phiMOut = new Float64Array(N);
      for (j = 0; j < N; j++) phiMOut[j] = kMOut * phi1[j];
      legs.push(makeLegEntry('main_outer', '主磁件远端外柱', kMOut.toFixed(2) + 'Φ1', phiMOut, Math.max(0.5 * ae1, 1e-6), 0, kMOut * phi1Pk, bsat1, k1, a1, b1, fTemp1, false));
    }

    var pCoreSeparate = pSepMain + pSepAux;
    var pCoreIntegrated = 0;
    var worstLeg = legs[0];
    var satCount = 0, warnCount = 0;
    for (var li = 0; li < legs.length; li++) {
      pCoreIntegrated += legs[li].pCoreW;
      if (legs[li].utilPct > worstLeg.utilPct) worstLeg = legs[li];
      if (legs[li].status === 'SAT') satCount++;
      else if (legs[li].status === 'WARN') warnCount++;
    }
    var pCoreSavingW = pCoreSeparate - pCoreIntegrated;
    var savingPct = pCoreSeparate > 1e-6 ? ((pCoreSavingW / pCoreSeparate) * 100) : 0;

    return {
      enabled: true,
      topo: topo,
      topoLabel: is3Unit ? '三单元 PQ 磁集成 (T2—柱A—T1—柱B—Lr)' : (isDualTr ? '双变压器磁集成 (T1—共用柱—T2)' : '主磁件 + 电感 Lr 共用边柱磁集成'),
      polA: ig.shAPol || 'subtractive',
      polB: ig.shBPol || 'subtractive',
      lrHasOuterLeg: lrHasOuter,
      legs: legs,
      worstLeg: worstLeg,
      satCount: satCount,
      warnCount: warnCount,
      cancelAPct: cancelAPct,
      cancelBPct: cancelBPct,
      veSeparateMm3: Math.round(veSeparateTot * 1e9),
      veIntegratedMm3: Math.round(veIntegratedTot * 1e9),
      veSharedMm3: Math.round((veShA + veShB) * 1e9),
      volErrPct: volErrPct,
      pCoreSeparateW: pCoreSeparate,
      pCoreIntegratedW: pCoreIntegrated,
      pCoreSavingW: pCoreSavingW,
      savingPct: savingPct,
      splitWarnings: splitWarnings,
      hasImportedFlux: !!(impFlux && Array.isArray(impFlux.phiAux))
    };
  }

  // True 2D Axisymmetric Cylindrical Steady-State Heat Conduction FDM Solver + Potting + Insulation Class & Runaway Margin
  function solveThermal(params, core, coreLoss, cuPri, cuSec, field2D, windPri, windSec, lightMode) {
    var tAmb = typeof params.tAmb === 'number' ? params.tAmb : 45;
    var areaM2 = Math.max(core.surfaceCm2 * 1e-4, 0.0015);
    var potMap = MagCat.POTTING_MODES || {};
    var pot = potMap[params.pottingMode || 'air'] || potMap.air || { id: 'air', label: '开放空气', kFill: 0.035, kWindRadMult: 1.0, kWindAxMult: 1.0, costAddCny: 0 };
    var clsMap = MagCat.INSUL_CLASSES || {};
    var insCls = clsMap[params.insulClass || 'F'] || clsMap.F || { id: 'F', label: 'Class F (155°C)', limitC: 155, designMaxC: 135 };

    var hConv;
    if (params.coolingMode === 'natural') {
      hConv = 12.5;
    } else if (params.coolingMode === 'coldplate') {
      hConv = 14.0; // Top & sides natural/mild air; bottom thermal pad dominates below
    } else {
      var vAir = clamp(params.airVelocity || 2.0, 0.2, 12.0);
      hConv = 11.0 + 13.5 * Math.pow(vAir, 0.78);
    }

    var rthConv = 1 / (hConv * areaM2);
    var rthExt = rthConv;
    var gBotPad = 0;
    if (params.coolingMode === 'coldplate') {
      var rthPad = Math.max(params.rthContact || 0.45, 0.10);
      var planarBonus = core.shape === 'PLANAR' ? 0.65 : 1.0;
      gBotPad = 1 / (rthPad * planarBonus);
      rthExt = 1 / (1 / rthConv + gBotPad);
    }

    var pCore = Math.max(coreLoss.pTotal || 0, 0);
    var pGapCore = Math.max(coreLoss.pGapCore || 0, 0);
    var pCuP = Math.max(cuPri.pTotal || 0, 0);
    var pCuS = cuSec ? Math.max(cuSec.pTotal || 0, 0) : 0;
    var pWindBase = pCuP + pCuS;
    var pFringe = Math.max(field2D.pFringeTot || 0, 0);
    var pTot = pCore + pWindBase + pFringe;
    var tSurf = tAmb + pTot * rthExt;

    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var kCore = meta.kTherm || 4.5;
    var NR = field2D.NR || 24;
    var NZ = field2D.NZ || 24;

    var tCoreOuter, tCoreCenter, tWindOuter, tWindInner, tSecAvg, tTopYoke, tBotYoke;
    var tHotspot, hotspotName, Tgrid, tMinGrid, tMaxGrid;
    var fdmHotR = field2D.hotspotR || 0;
    var fdmHotZ = field2D.hotspotZ || Math.floor(NZ / 2);

    if (lightMode) {
      // Fast potting-calibrated analytical shortcut for optimizer inner sweep
      var potFactor = 1 / Math.sqrt(Math.max(pot.kWindRadMult, 1.0));
      var rthCoreInt = clamp((core.centerDim * 1e-3) / (4 * kCore * Math.max(core.ae * 1e-6, 5e-5)), 0.25, 3.0);
      var rthWindInt = clamp((0.45 + 0.18 * (core.hw / 10)) * potFactor, 0.16, 2.2);
      var rthGapSpot = clamp((1.35 + (params.nGaps === 1 ? 0.85 : 0.35)) * potFactor, 0.30, 3.0);
      tCoreOuter = tSurf + pCore * (rthCoreInt * 0.42);
      tCoreCenter = tSurf + pCore * (rthCoreInt * 1.10) + pWindBase * (0.14 * potFactor);
      tWindOuter = tSurf + pWindBase * (rthWindInt * 0.52);
      tWindInner = tSurf + pWindBase * (rthWindInt * 1.02) + pFringe * rthGapSpot;
      tSecAvg = cuSec ? (tSurf + pCuS * rthWindInt * 0.88 + pCore * 0.22) : tWindOuter;
      tTopYoke = tCoreOuter;
      tBotYoke = params.coolingMode === 'coldplate' ? (tAmb + (tSurf - tAmb) * 0.45) : tCoreOuter;
      tHotspot = Math.max(tCoreCenter, tWindInner, tSecAvg);
      hotspotName = (tWindInner >= tCoreCenter && tWindInner >= tSecAvg)
        ? (pFringe > pWindBase * 0.12 ? '气隙邻近内层绕组 (边缘涡流热点)' : '内层绕组中段')
        : (tSecAvg > tCoreCenter ? '副边绕组中层' : '中心柱铁芯内部');
      Tgrid = null;
      tMinGrid = tAmb;
      tMaxGrid = tHotspot;
    } else {
      // ==================== TRUE 2D AXISYMMETRIC CYLINDRICAL FINITE-VOLUME FDM SOLVER ====================
      // Grid: rows iz = 0 (bot yoke), 1..NZ (window & legs), NZ+1 (top yoke); cols ir = 0 (center leg), 1..NR (window), NR+1 (outer leg)
      var R = NR + 2;
      var Z = NZ + 2;
      var hwM = Math.max(core.hw * 1e-3, 0.002);
      var bwM = Math.max(core.bw * 1e-3, 0.003);
      var drWin = hwM / NR;
      var dzWin = bwM / NZ;
      var rLegM = Math.max(core.centerDim * 0.5e-3, 0.002);
      var yokeM = Math.max(((core.outerH - core.bw) * 0.5) * 1e-3, 0.0025);
      var drOut = Math.max(((core.outerL - core.centerDim - 2 * core.hw) * 0.5) * 1e-3, 0.0025);

      var drArr = new Float64Array(R);
      var rMidArr = new Float64Array(R);
      var circArr = new Float64Array(R);
      drArr[0] = rLegM;
      rMidArr[0] = rLegM * 0.5;
      circArr[0] = TWO_PI * rMidArr[0];
      for (var c = 1; c <= NR; c++) {
        drArr[c] = drWin;
        var rMmC = ((c - 0.5) / NR) * core.hw;
        rMidArr[c] = rLegM + (c - 0.5) * drWin;
        circArr[c] = turnPerimeterAtRadius(core, rMmC) * 1e-3;
      }
      drArr[R - 1] = drOut;
      rMidArr[R - 1] = rLegM + hwM + drOut * 0.5;
      circArr[R - 1] = turnPerimeterAtRadius(core, core.hw + drOut * 500) * 1e-3;

      var dzArr = new Float64Array(Z);
      dzArr[0] = yokeM;
      for (var rz = 1; rz <= NZ; rz++) dzArr[rz] = dzWin;
      dzArr[Z - 1] = yokeM;

      // Directional anisotropic winding conductivities (Edgewise: copper runs radially -> high Kr, lower Kz!)
      var wTypeP = windPri ? windPri.wireType : (params.wireTypePri || 'flat');
      var wTypeS = windSec ? windSec.wireType : (params.wireTypeSec || 'litz');
      function windK(wT) {
        if (wT === 'edgewise') {
          return { kr: clamp(14.0 * Math.sqrt(pot.kWindAxMult), 8, 35), kz: clamp(0.45 * pot.kWindRadMult, 0.35, 5.5) };
        }
        if (wT === 'foil') {
          return { kr: clamp(0.42 * pot.kWindRadMult, 0.32, 4.8), kz: clamp(22.0 * pot.kWindAxMult, 16, 55) };
        }
        if (wT === 'flat' || wT === 'pcb') {
          return { kr: clamp(0.48 * pot.kWindRadMult, 0.38, 5.2), kz: clamp(10.0 * pot.kWindAxMult, 8, 28) };
        }
        // round / litz
        return { kr: clamp(0.28 * pot.kWindRadMult, 0.22, 3.8), kz: clamp(3.2 * pot.kWindAxMult, 2.2, 12) };
      }
      var kPri = windK(wTypeP);
      var kSec = windK(wTypeS);

      // Identify discrete air-gap row indices along center leg
      var gapRowMask = new Uint8Array(Z);
      if (field2D.gapZs && field2D.gapZs.length > 0) {
        for (var g = 0; g < field2D.gapZs.length; g++) {
          var gRow = clamp(1 + Math.floor((field2D.gapZs[g] / Math.max(core.bw, 1)) * NZ), 1, NZ);
          gapRowMask[gRow] = 1;
        }
      }

      var Ntot = Z * R;
      var krCell = new Float64Array(Ntot);
      var kzCell = new Float64Array(Ntot);
      var Qcell = new Float64Array(Ntot);
      var Gext = new Float64Array(Ntot);
      var T = new Float64Array(Ntot);

      var volCoreTot = 0, volPriTot = 0, volSecTot = 0;
      var fringeRawPri = 0, fringeRawSec = 0;
      var gapCoreCells = 0;

      // Pass 1: assign material conductivities and sum volumes for exact heat-generation normalization
      for (var iz = 0; iz < Z; iz++) {
        for (var ir = 0; ir < R; ir++) {
          var idx = iz * R + ir;
          T[idx] = tSurf;
          var dV = drArr[ir] * dzArr[iz] * circArr[ir];
          var isCoreCell = (iz === 0 || iz === Z - 1 || ir === 0 || ir === R - 1);
          if (isCoreCell) {
            krCell[idx] = kCore;
            // Air-gap spacer across center post reduces axial conduction locally
            kzCell[idx] = (ir === 0 && gapRowMask[iz]) ? Math.max(pot.kFill * 1.4, 0.25) : kCore;
            volCoreTot += dV;
            if (ir === 0 && gapRowMask[iz]) gapCoreCells++;
          } else {
            var cType = field2D.cellType[iz - 1][ir - 1];
            if (cType === 1) {
              krCell[idx] = kPri.kr;
              kzCell[idx] = kPri.kz;
              volPriTot += dV;
              fringeRawPri += (field2D.pDens[iz - 1][ir - 1] || 0) * dV;
            } else if (cType === 2) {
              krCell[idx] = kSec.kr;
              kzCell[idx] = kSec.kz;
              volSecTot += dV;
              fringeRawSec += (field2D.pDens[iz - 1][ir - 1] || 0) * dV;
            } else {
              // Bobbin wall / standoff / window air or potting fill
              var kWinEmpty = ir === 1 ? Math.max(0.22, pot.kFill) : Math.max(pot.kFill, 0.045);
              krCell[idx] = kWinEmpty;
              kzCell[idx] = kWinEmpty;
            }
          }
        }
      }

      // Pass 2: assign EXACT cell heat sources Q[idx] (Watts, summing strictly to pTot) and boundary conductances Gext[idx] (W/K, summing strictly to 1/rthExt)
      var pCoreBody = Math.max(pCore - pGapCore, 0);
      var pFringePriShare = (field2D.pFringeTot > 1e-6) ? (pFringe * ((field2D.pFringePri || 0) + (field2D.pShieldW || 0)) / field2D.pFringeTot) : pFringe;
      var pFringeSecShare = Math.max(pFringe - pFringePriShare, 0);

      var wTop = 0, wBot = 0, wSide = 0;
      for (ir = 0; ir < R; ir++) {
        wTop += drArr[ir] * circArr[ir];
        wBot += drArr[ir] * circArr[ir];
      }
      for (iz = 0; iz < Z; iz++) {
        wSide += dzArr[iz] * circArr[R - 1];
      }
      var gTotTarget = 1 / Math.max(rthExt, 1e-4);
      var gConvTot = 1 / Math.max(rthConv, 1e-4);
      var sumSurfaceW = Math.max(wTop + wBot + wSide, 1e-6);

      for (iz = 0; iz < Z; iz++) {
        for (ir = 0; ir < R; ir++) {
          idx = iz * R + ir;
          dV = drArr[ir] * dzArr[iz] * circArr[ir];
          isCoreCell = (iz === 0 || iz === Z - 1 || ir === 0 || ir === R - 1);
          if (isCoreCell) {
            // Center leg carries slightly higher B (Ae/Amin) -> proportional local core loss density
            var legWeight = (ir === 0 && iz >= 1 && iz <= NZ) ? 1.25 : 1.0;
            Qcell[idx] = pCoreBody * (dV / Math.max(volCoreTot, 1e-9)) * legWeight;
            if (ir === 0 && gapRowMask[iz] && gapCoreCells > 0) {
              Qcell[idx] += pGapCore / gapCoreCells;
            }
          } else {
            cType = field2D.cellType[iz - 1][ir - 1];
            if (cType === 1) {
              Qcell[idx] = pCuP * (dV / Math.max(volPriTot, 1e-9));
              if (fringeRawPri > 1e-12) {
                Qcell[idx] += pFringePriShare * ((field2D.pDens[iz - 1][ir - 1] * dV) / fringeRawPri);
              } else if (volPriTot > 1e-9) {
                Qcell[idx] += pFringePriShare * (dV / volPriTot);
              }
            } else if (cType === 2) {
              Qcell[idx] = pCuS * (dV / Math.max(volSecTot, 1e-9));
              if (fringeRawSec > 1e-12) {
                Qcell[idx] += pFringeSecShare * ((field2D.pDens[iz - 1][ir - 1] * dV) / fringeRawSec);
              } else if (volSecTot > 1e-9) {
                Qcell[idx] += pFringeSecShare * (dV / volSecTot);
              }
            }
          }

          // External boundary conductances (Robin BC): coldplate concentrates conduction on bottom yoke iz = 0!
          var gExtCell = 0;
          if (iz === 0) {
            var aBot = drArr[ir] * circArr[ir];
            gExtCell += (params.coolingMode === 'coldplate')
              ? (gBotPad * (aBot / Math.max(wBot, 1e-6)))
              : (gConvTot * (aBot / sumSurfaceW));
          }
          if (iz === Z - 1) {
            var aTop = drArr[ir] * circArr[ir];
            gExtCell += gConvTot * (aTop / sumSurfaceW);
          }
          if (ir === R - 1) {
            var aSide = dzArr[iz] * circArr[R - 1];
            gExtCell += gConvTot * (aSide / sumSurfaceW);
          }
          // Open front/back window face convection on outer winding turns (for non-potted open air/forced air)
          if (params.coolingMode !== 'coldplate' && !isCoreCell && ir >= R - 4) {
            gExtCell += gConvTot * (0.08 / (NZ * 3));
          }
          Gext[idx] = gExtCell;
        }
      }

      // Normalize Qcell & Gext strictly so sum(Q) == pTot and sum(Gext) == 1/rthExt (exact global energy balance!)
      var sumQ = 0, sumG = 0;
      for (idx = 0; idx < Ntot; idx++) { sumQ += Qcell[idx]; sumG += Gext[idx]; }
      if (sumQ > 1e-8) {
        var qFix = pTot / sumQ;
        for (idx = 0; idx < Ntot; idx++) Qcell[idx] *= qFix;
      }
      if (sumG > 1e-8) {
        var gFix = gTotTarget / sumG;
        for (idx = 0; idx < Ntot; idx++) Gext[idx] *= gFix;
      }

      // Precompute radial & axial harmonic interface conductances
      var Gr = new Float64Array(Ntot); // between (iz, ir) and (iz, ir+1)
      var Gz = new Float64Array(Ntot); // between (iz, ir) and (iz+1, ir)
      for (iz = 0; iz < Z; iz++) {
        for (ir = 0; ir < R; ir++) {
          idx = iz * R + ir;
          if (ir < R - 1) {
            var idxR = idx + 1;
            var circIf = 0.5 * (circArr[ir] + circArr[ir + 1]);
            var aIfR = dzArr[iz] * circIf;
            var kHarmR = (2 * krCell[idx] * krCell[idxR]) / Math.max(krCell[idx] * drArr[ir + 1] + krCell[idxR] * drArr[ir], 1e-9);
            Gr[idx] = kHarmR * aIfR;
          }
          if (iz < Z - 1) {
            var idxZ = idx + R;
            var aIfZ = drArr[ir] * circArr[ir];
            var kHarmZ = (2 * kzCell[idx] * kzCell[idxZ]) / Math.max(kzCell[idx] * dzArr[iz + 1] + kzCell[idxZ] * dzArr[iz], 1e-9);
            Gz[idx] = kHarmZ * aIfZ;
          }
        }
      }

      // Solve finite-volume linear system via 60 iterations of Gauss-Seidel SOR (omega = 1.52, <1.5ms!)
      var omega = 1.52;
      for (var iter = 0; iter < 60; iter++) {
        for (iz = 0; iz < Z; iz++) {
          for (ir = 0; ir < R; ir++) {
            idx = iz * R + ir;
            var denom = Gext[idx];
            var rhs = Qcell[idx] + Gext[idx] * tAmb;
            if (ir > 0) { var gL = Gr[idx - 1]; denom += gL; rhs += gL * T[idx - 1]; }
            if (ir < R - 1) { var gR = Gr[idx]; denom += gR; rhs += gR * T[idx + 1]; }
            if (iz > 0) { var gD = Gz[idx - R]; denom += gD; rhs += gD * T[idx - R]; }
            if (iz < Z - 1) { var gU = Gz[idx]; denom += gU; rhs += gU * T[idx + R]; }
            var tNew = rhs / Math.max(denom, 1e-9);
            T[idx] = T[idx] + omega * (tNew - T[idx]);
          }
        }
      }

      // Extract 2D window temperature map Tgrid[NZ][NR] & physical node summaries
      Tgrid = [];
      tMinGrid = Infinity;
      tMaxGrid = -Infinity;
      var sumCC = 0, nCC = 0, sumCO = 0, nCO = 0, sumTop = 0, sumBot = 0;
      var sumWI = 0, nWI = 0, sumWO = 0, nWO = 0, sumSec = 0, nSec = 0;
      var maxPriT = tAmb, maxSecT = tAmb, maxCoreT = tAmb;

      for (ir = 0; ir < R; ir++) {
        sumBot += T[ir];
        sumTop += T[(Z - 1) * R + ir];
      }
      tBotYoke = sumBot / R;
      tTopYoke = sumTop / R;

      for (iz = 1; iz <= NZ; iz++) {
        var rowT = new Float64Array(NR);
        var tcVal = T[iz * R + 0];
        var toVal = T[iz * R + (R - 1)];
        sumCC += tcVal; nCC++;
        sumCO += toVal; nCO++;
        if (tcVal > maxCoreT) maxCoreT = tcVal;

        for (ir = 1; ir <= NR; ir++) {
          var tVal = clamp(T[iz * R + ir], tAmb, 450);
          rowT[ir - 1] = tVal;
          if (tVal < tMinGrid) tMinGrid = tVal;
          if (tVal > tMaxGrid) {
            tMaxGrid = tVal;
            fdmHotR = ir - 1;
            fdmHotZ = iz - 1;
          }
          var ct = field2D.cellType[iz - 1][ir - 1];
          if (ct === 1) {
            if (tVal > maxPriT) maxPriT = tVal;
            if (ir <= Math.max(2, Math.floor(NR * 0.45))) { sumWI += tVal; nWI++; }
            else { sumWO += tVal; nWO++; }
          } else if (ct === 2) {
            if (tVal > maxSecT) maxSecT = tVal;
            sumSec += tVal; nSec++;
          }
        }
        Tgrid.push(rowT);
      }

      tCoreCenter = maxCoreT;
      tCoreOuter = 0.5 * (sumCO / Math.max(nCO, 1) + 0.5 * (tTopYoke + tBotYoke));
      tWindInner = nWI > 0 ? Math.max(maxPriT, sumWI / nWI) : maxPriT;
      tWindOuter = nWO > 0 ? (sumWO / nWO) : (nWI > 0 ? (sumWI / nWI) : tSurf);
      tSecAvg = nSec > 0 ? Math.max(maxSecT * 0.65 + (sumSec / nSec) * 0.35, sumSec / nSec) : tWindOuter;

      tHotspot = Math.max(tCoreCenter, maxPriT, maxSecT, tMaxGrid);
      if (maxPriT >= tCoreCenter && maxPriT >= maxSecT) {
        hotspotName = (pFringe > pWindBase * 0.12 && fdmHotR < NR * 0.45)
          ? '气隙邻近内层绕组 (2D FDM 边缘涡流热点)'
          : (params.coolingMode === 'coldplate' ? '内层绕组上部 (远离底冷板区)' : '内层绕组中段 (2D FDM 热点)');
      } else if (maxSecT > tCoreCenter) {
        hotspotName = '副边绕组内部 (2D FDM 热点)';
      } else {
        hotspotName = params.coolingMode === 'coldplate' ? '中心柱铁芯中上部 (2D FDM)' : '中心柱铁芯内部 (2D FDM)';
      }
    }

    // Ferrite / Magnetics Thermal Runaway Stability Check (feedback loop gain G = Rth * dP/dT)
    var tCoreEval = clamp(tCoreCenter, 20, 220);
    var fT = clamp(1 + 0.00014 * Math.pow(tCoreEval - meta.tOptC, 2), 1.0, 2.8);
    var dPcoreDt = pCore * (0.00028 * (tCoreEval - meta.tOptC)) / fT; // Negative (self-stabilizing) below tOptC, positive above!
    var tCuEval = 0.5 * (tWindInner + tWindOuter);
    var dPcuDt = (pWindBase * 0.72) * (ALPHA_CU / (1 + ALPHA_CU * (tCuEval - 20)));
    var rthTotEff = (tHotspot - tAmb) / Math.max(pTot, 0.2);
    var runawayGain = rthTotEff * (Math.max(dPcoreDt, 0) + dPcuDt);
    var tcLim = params.tCurie || meta.tCurie || 220;
    var runawayStatus = 'safe';
    var runawayLabel = '热稳定安全 (正反馈增益 ' + runawayGain.toFixed(2) + ')';
    if (runawayGain >= 0.65 || tCoreCenter >= tcLim - 45) {
      runawayStatus = 'danger';
      runawayLabel = '⚠ 热失控高风险 (G=' + runawayGain.toFixed(2) + ', 芯温逼近居里点/强正反馈)';
    } else if (runawayGain >= 0.30 || (params.coreCat === 'ferrite' && tCoreCenter > meta.tOptC + 15)) {
      runawayStatus = 'caution';
      runawayLabel = '铁氧体正反馈预警 (芯温 ' + tCoreCenter.toFixed(0) + '°C > 谷底 ' + meta.tOptC + '°C, G=' + runawayGain.toFixed(2) + ')';
    }

    var classMarginC = insCls.limitC - tHotspot;
    var classWarn = tHotspot > insCls.designMaxC;

    return {
      tAmb: tAmb,
      hConv: hConv,
      rthExt: rthExt,
      tSurf: tSurf,
      tCoreCenter: tCoreCenter,
      tCoreOuter: tCoreOuter,
      tTopYoke: tTopYoke,
      tBotYoke: tBotYoke,
      tWindInner: tWindInner,
      tWindOuter: tWindOuter,
      tSecAvg: tSecAvg,
      tCoreAvg: 0.5 * (tCoreCenter + tCoreOuter),
      tCuAvg: 0.5 * (tWindInner + tWindOuter),
      tHotspot: tHotspot,
      hotspotName: hotspotName,
      hotspotR: fdmHotR,
      hotspotZ: fdmHotZ,
      fdmSolved: !lightMode,
      potting: pot,
      insulClass: {
        id: insCls.id,
        label: insCls.label,
        limitC: insCls.limitC,
        designMaxC: insCls.designMaxC,
        marginC: classMarginC,
        warn: classWarn
      },
      runaway: {
        gain: runawayGain,
        dPcoreDt: dPcoreDt,
        dPcuDt: dPcuDt,
        tOptC: meta.tOptC,
        status: runawayStatus,
        label: runawayLabel
      },
      overTemp: tHotspot > (params.maxHotspotC || insCls.designMaxC),
      Tgrid: Tgrid,
      tMinGrid: tMinGrid,
      tMaxGrid: Math.max(tMaxGrid, tHotspot)
    };
  }

  // Estimate realistic BOM cost (CNY) for cost-optimal vs efficiency-optimal trade-off
  function estimateBomCost(params, core, windPri, windSec, magCkt, insulProf) {
    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var ins = insulProf || getInsulProfile(params);
    var potMap = MagCat.POTTING_MODES || {};
    var pot = potMap[params.pottingMode || 'air'] || { costAddCny: 0 };
    var coreCost = core.unitCostCny * meta.costMult;
    var bobbinCost = core.shape === 'TOROID' ? 0.6 : (1.2 + 0.015 * core.massG);
    var cuPriCost = windPri.cuMassKg * windPri.costPerKg;
    var cuSecCost = windSec ? (windSec.cuMassKg * windSec.costPerKg) : 0;
    var gapGrindCost = (!magCkt.isDistPowder && magCkt.gapTotalMm > 0.02)
      ? (0.5 + 0.65 * Math.max(magCkt.nGaps - 1, 0) + (params.gapLocation === 'all' ? 0.6 : 0))
      : 0;
    var insulCost = ins.costAddCny + ((params.compType === 'transformer' && params.faradayShield) ? 1.4 : 0) + (pot.costAddCny || 0);
    var laborCost = 1.8 + (params.compType === 'transformer' ? 2.0 : 0) +
      (params.interleave === 'PSPSP' ? 1.8 : (params.interleave === 'PSP' ? 0.8 : 0)) +
      (windPri.wireType === 'litz' ? 1.0 : 0) +
      (windPri.wireType === 'edgewise' ? 1.5 : 0) +
      (windPri.wireType === 'pcb' ? 3.5 : 0) +
      insulCost;
    var totalCny = coreCost + bobbinCost + cuPriCost + cuSecCost + gapGrindCost + laborCost;

    return {
      coreCost: coreCost,
      bobbinCost: bobbinCost,
      copperCost: cuPriCost + cuSecCost,
      gapGrindCost: gapGrindCost,
      insulCost: insulCost,
      laborCost: laborCost,
      totalCny: totalCny,
      totalMassG: core.massG + (windPri.cuMassKg + (windSec ? windSec.cuMassKg : 0)) * 1000,
      volCm3: (core.outerL * core.outerW * core.outerH) / 1000
    };
  }

  // Compute 50 Hz full line-cycle average loss scaling factors for DAB cycloconverter imports
  function computeLineCycleScaling(params, wave) {
    var env = wave.lineCycleEnv;
    if (!env || params.useLineCycleAvg === false) {
      return { active: false, gammaCore: 1.0, gammaCuPri: 1.0, gammaCuSec: 1.0, label: null };
    }
    var a = clamp(params.steinA || 1.42, 0.5, 3.0);
    var b = clamp(params.steinB || 2.68, 1.0, 3.8);
    var isTr = params.compType === 'transformer';

    var gammaCuPri = (env.ipRmsLine > 0 && wave.iRmsPri > 1e-4)
      ? clamp((env.ipRmsLine * env.ipRmsLine) / (wave.iRmsPri * wave.iRmsPri), 0.12, 2.5)
      : 0.52;
    var gammaCuSec = (env.irRmsLine > 0 && wave.iRmsSec > 1e-4)
      ? clamp((env.irRmsLine * env.irRmsLine) / (wave.iRmsSec * wave.iRmsSec), 0.12, 2.5)
      : gammaCuPri;

    var gammaCore = 0.55;
    if (Array.isArray(env.samples) && env.samples.length >= 4) {
      var fsRef = Math.max(env.fsPeak || wave.fs, 10e3);
      var irRef = Math.max(env.irRmsPeak || wave.iRmsPri, 0.5);
      var d1Ref = clamp(env.d1Peak || 0, 0, 0.85);
      var sumRatio = 0;
      for (var i = 0; i < env.samples.length; i++) {
        var s = env.samples[i];
        var bd = clamp(typeof s.burstDuty === 'number' ? s.burstDuty : 1.0, 0.02, 1.0);
        var fsK = Math.max(s.fs || fsRef, 10e3);
        var fScale = Math.pow(fsK / fsRef, a - b);
        var bScale;
        if (isTr) {
          var vSecRatio = Math.max(1 - clamp(s.d1 || 0, 0, 0.92), 0.08) / Math.max(1 - d1Ref, 0.08);
          bScale = Math.pow(vSecRatio * (fsRef / fsK), b);
        } else {
          var irRatio = Math.abs(s.irRms || 0) / irRef;
          bScale = Math.pow(irRatio, b);
        }
        sumRatio += bd * fScale * bScale;
      }
      gammaCore = clamp(sumRatio / env.samples.length, 0.12, 1.20);
    }

    return {
      active: true,
      gammaCore: gammaCore,
      gammaCuPri: gammaCuPri,
      gammaCuSec: gammaCuSec,
      ipRmsLine: env.ipRmsLine || (wave.iRmsPri * Math.sqrt(gammaCuPri)),
      irRmsLine: env.irRmsLine || (wave.iRmsSec * Math.sqrt(gammaCuSec)),
      label: env.summaryLabel || '50Hz 全工频周期平均热损'
    };
  }

  // Full self-consistent electromagnetic + 2D field + parasitics + thermal + Bsat(T_core) + Amin/overload + cost solver
  function solveMagnetics(params, lightMode) {
    var core = resolveCore(params);
    var wave = buildExcitationWaveform(params, lightMode ? 64 : 128);
    var isTr = params.compType === 'transformer';
    var insulProf = getInsulProfile(params);
    var bwUsable = Math.max(core.bw - 1.4 - 2 * insulProf.marginMm, 3.0);
    var standoffMm = clamp(params.gapStandoffMm || 1.5, 0.3, core.hw * 0.45);
    var interleaveDiv = isTr ? (params.interleave === 'PSPSP' ? 4 : (params.interleave === 'PSP' ? 2 : 1)) : 1;
    var dPsMm = isTr ? (insulProf.psTapeMm + (params.faradayShield ? 0.22 : 0)) : 0;

    // Exact radial start positions for layer-by-layer MLT(r)
    var windPri = analyzeWindingGeom(
      core, params.turnsPri, params.wireTypePri, params.wireDimPri,
      params.wireWidthPri, params.litzStrandsPri, params.nParPri, params.insulMm,
      standoffMm, bwUsable, 0
    );
    var secRStart = isTr ? (standoffMm + windPri.fillHeightMm + dPsMm) : standoffMm;
    var windSec = isTr ? analyzeWindingGeom(
      core, params.turnsSec, params.wireTypeSec, params.wireDimSec,
      params.wireWidthSec, params.litzStrandsSec, params.nParSec, params.insulMm,
      secRStart, bwUsable, insulProf.tiwExtraDiaMm
    ) : null;

    // For PSP / PSPSP interleaving, refine average radial center of split primary & secondary for exact MLT(r)
    if (isTr && windSec && interleaveDiv >= 2) {
      var totBuild = windPri.fillHeightMm + windSec.fillHeightMm + interleaveDiv * dPsMm;
      var midBuild = standoffMm + 0.5 * totBuild;
      windPri = analyzeWindingGeom(
        core, params.turnsPri, params.wireTypePri, params.wireDimPri,
        params.wireWidthPri, params.litzStrandsPri, params.nParPri, params.insulMm,
        Math.max(standoffMm, midBuild - 0.5 * windPri.fillHeightMm), bwUsable, 0
      );
      windSec = analyzeWindingGeom(
        core, params.turnsSec, params.wireTypeSec, params.wireDimSec,
        params.wireWidthSec, params.litzStrandsSec, params.nParSec, params.insulMm,
        Math.max(standoffMm + 0.5 * windPri.fillHeightMm + dPsMm, midBuild - 0.5 * windSec.fillHeightMm), bwUsable, insulProf.tiwExtraDiaMm
      );
    }

    var magCkt = solveMagneticCircuit(params, core, wave);
    var totalCuArea = windPri.totalCuAreaMm2 + (windSec ? windSec.totalCuAreaMm2 : 0);
    var ku = totalCuArea / Math.max(core.aw, 1);
    var envRadialMm = standoffMm + windPri.fillHeightMm + (windSec ? (windSec.fillHeightMm + interleaveDiv * dPsMm) : 0);
    var envFillRatio = envRadialMm / Math.max(core.hw, 1);
    var fillWarn = ku > (params.maxFillFactor || 0.48) || envFillRatio > 0.96;

    var lcScale = computeLineCycleScaling(params, wave);

    // Electro-thermal + Bsat(T_core) fixed-point loop (converges in 4–5 iterations)
    var tCore = (params.tAmb || 45) + 35;
    var tCu = (params.tAmb || 45) + 40;
    var coreLoss, cuPri, cuSec, field2D, thermal, bsatInfo;
    var iters = lightMode ? 3 : 5;

    for (var it = 0; it < iters; it++) {
      bsatInfo = computeBsatAtTemp(params, tCore);
      coreLoss = computeCoreLoss(params, core, wave, magCkt, tCore, bsatInfo.bsatEff);
      cuPri = computeWindingLoss(windPri, wave.harmonics, false, tCu, interleaveDiv, params.transposedPar);
      cuSec = isTr ? computeWindingLoss(windSec, wave.harmonics, true, tCu, interleaveDiv, params.transposedPar) : null;
      field2D = solveWindowField2D(params, core, wave, magCkt, windPri, windSec, tCu, insulProf);

      // Feed 50Hz line-cycle averaged losses into 2D FDM thermal solver when DAB full-cycle mode is active
      var thermCore = lcScale.active ? { pTotal: coreLoss.pTotal * lcScale.gammaCore, pGapCore: coreLoss.pGapCore * lcScale.gammaCore } : coreLoss;
      var thermCuP = lcScale.active ? { pTotal: cuPri.pTotal * lcScale.gammaCuPri } : cuPri;
      var thermCuS = cuSec ? (lcScale.active ? { pTotal: cuSec.pTotal * lcScale.gammaCuSec } : cuSec) : null;
      var thermF2d = lcScale.active ? {
        NR: field2D.NR, NZ: field2D.NZ, gapZs: field2D.gapZs, cellType: field2D.cellType, pDens: field2D.pDens, maxPdens: field2D.maxPdens,
        pFringePri: field2D.pFringePri * lcScale.gammaCuPri, pFringeSec: field2D.pFringeSec * lcScale.gammaCuSec, pShieldW: field2D.pShieldW * lcScale.gammaCuPri,
        pFringeTot: field2D.pFringePri * lcScale.gammaCuPri + field2D.pFringeSec * lcScale.gammaCuSec + field2D.pShieldW * lcScale.gammaCuPri
      } : field2D;

      // Run fast shortcut on intermediate iterations and TRUE 26x26 2D cylindrical FDM on final convergence pass!
      var useFastTherm = lightMode || (it < iters - 2);
      thermal = solveThermal(params, core, thermCore, thermCuP, thermCuS, thermF2d, windPri, windSec, useFastTherm);
      tCore = 0.55 * thermal.tCoreCenter + 0.45 * tCore;
      tCu = 0.55 * thermal.tCuAvg + 0.45 * tCu;
    }

    // Final conservative Bsat(T_core,center) saturation margin check using Amin bottleneck + Overload check!
    bsatInfo = computeBsatAtTemp(params, thermal.tCoreCenter);
    magCkt.bsatRef = bsatInfo.bsatRef;
    magCkt.bsat = bsatInfo.bsatEff;
    magCkt.bsatInfo = bsatInfo;
    magCkt.satRatio = magCkt.bPkMin / Math.max(bsatInfo.bsatEff, 0.04);
    magCkt.satRatioAe = magCkt.bPk / Math.max(bsatInfo.bsatEff, 0.04);
    magCkt.satRatioOvl = magCkt.bPkOvl / Math.max(bsatInfo.bsatEff, 0.04);
    magCkt.satWarn = magCkt.bPkMin > 0.85 * bsatInfo.bsatEff;
    magCkt.satSevere = magCkt.bPkMin > 0.96 * bsatInfo.bsatEff;
    magCkt.ovlSatWarn = magCkt.bPkOvl > 0.98 * bsatInfo.bsatEff;
    magCkt.biasCurve = lightMode ? null : magCkt.buildBiasCurve(bsatInfo.bsatEff);

    // Peak-cycle & thermal-effective (line-cycle averaged if DAB) loss breakdown
    var pCoreEff = coreLoss.pTotal * lcScale.gammaCore;
    var pCuPriBaseEff = cuPri.pTotal * lcScale.gammaCuPri;
    var pCuSecBaseEff = cuSec ? (cuSec.pTotal * lcScale.gammaCuSec) : 0;
    var pFringePriEff = field2D.pFringePri * lcScale.gammaCuPri;
    var pFringeSecEff = field2D.pFringeSec * lcScale.gammaCuSec;
    var pShieldEff = field2D.pShieldW * lcScale.gammaCuPri;
    var pFringeTotEff = pFringePriEff + pFringeSecEff + pShieldEff;

    var pCuPriTot = pCuPriBaseEff + pFringePriEff + pShieldEff;
    var pCuSecTot = pCuSecBaseEff + pFringeSecEff;
    var pTot = pCoreEff + pCuPriTot + pCuSecTot;
    var pTotPeak = coreLoss.pTotal + cuPri.pTotal + (cuSec ? cuSec.pTotal : 0) + field2D.pFringeTot;
    var cost = estimateBomCost(params, core, windPri, windSec, magCkt, insulProf);
    var integrated = lightMode ? null : solveIntegratedCore(params, core, wave, magCkt, coreLoss, bsatInfo, thermal.tCoreCenter, lcScale);

    // Reference throughput power (for component efficiency display)
    var pRefW = isTr
      ? Math.max(wave.vPkPri * 0.707 * (lcScale.active ? lcScale.ipRmsLine : wave.iRmsPri), 500)
      : Math.max((params.vPriExcit || 50) * Math.max(Math.abs(wave.iDc), lcScale.active ? lcScale.ipRmsLine : wave.iRmsPri), 500);
    var compEffPct = clamp((1 - pTot / (pRefW + pTot)) * 100, 50, 99.99);

    var para = field2D.parasitics;
    var warnings = [];
    if (magCkt.satSevere) {
      warnings.push('Amin 局部磁芯饱和 (Bpk,min=' + (magCkt.bPkMin * 1e3).toFixed(0) + 'mT ≥ Bsat(' + thermal.tCoreCenter.toFixed(0) + '°C)=' + (bsatInfo.bsatEff * 1e3).toFixed(0) + 'mT)');
    } else if (magCkt.satWarn) {
      warnings.push('Amin 磁密热裕量偏紧 (Bpk,min/Bsat(T)=' + (magCkt.satRatio * 100).toFixed(0) + '%)');
    } else if (magCkt.ovlSatWarn) {
      warnings.push(magCkt.overloadFactor.toFixed(1) + '× 过流保护点将触发饱和 (Bovl=' + (magCkt.bPkOvl * 1e3).toFixed(0) + 'mT > ' + (bsatInfo.bsatEff * 1e3).toFixed(0) + 'mT)');
    }
    if (fillWarn) warnings.push(envFillRatio > 0.96 ? ('绕组径向超窗 (' + envRadialMm.toFixed(1) + '/' + core.hw.toFixed(1) + 'mm)') : ('窗口填充率超限 (Ku=' + (ku * 100).toFixed(1) + '%)'));
    if (thermal.overTemp) warnings.push('热点温升超限 (Thot=' + thermal.tHotspot.toFixed(1) + '°C)');
    if (thermal.insulClass && thermal.insulClass.warn) warnings.push('超出 ' + thermal.insulClass.id + ' 级绝缘推荐上限 (' + thermal.tHotspot.toFixed(0) + '/' + thermal.insulClass.designMaxC + '°C)');
    if (thermal.runaway && thermal.runaway.status === 'danger') warnings.push(thermal.runaway.label);
    if (para.srfWarn) warnings.push('自谐振频率偏低 (SRF=' + para.srfMhz.toFixed(2) + 'MHz < 5·fs)');
    if (cuPri.circWarn || (cuSec && cuSec.circWarn)) warnings.push('多层并绕未换位 (存在层间环流附加铜损 +' + Math.round(((cuPri.kCirc - 1) * 100)) + '%)');
    if (magCkt.biasCurve && magCkt.isDistPowder && magCkt.biasCurve.lRetRatedPct < 68) {
      warnings.push('磁粉芯直流偏置感量跌落偏大 (额定保留 ' + magCkt.biasCurve.lRetRatedPct.toFixed(0) + '% < 70%)');
    }
    if (integrated) {
      if (integrated.splitWarnings && integrated.splitWarnings.length) {
        warnings.push(integrated.splitWarnings[0]);
      }
      if (integrated.satCount > 0) {
        warnings.push('磁集成磁柱饱和: ' + integrated.worstLeg.name + ' Bmax=' + integrated.worstLeg.bMaxMt.toFixed(0) + 'mT (' + integrated.worstLeg.utilPct.toFixed(0) + '% Bsat)');
      } else if (integrated.warnCount > 0) {
        warnings.push('磁集成磁柱裕量偏紧: ' + integrated.worstLeg.name + ' ' + integrated.worstLeg.utilPct.toFixed(0) + '% Bsat');
      }
    }

    // Complete 6-Step Engineering Calculation Log
    var calcSteps = lightMode ? null : [
      {
        title: '① 磁路磁阻、分段气隙、并芯与 Amin/过流饱和校核',
        formula: 'Rc = le/(μ0·μr·Ae) ,  Ff = 1 + (lg,sub/√Ae)·ln(2·bw/lg,sub) ,  Bpk,min = Bpk·(Ae/Amin) ,  Bovl = kovl·Bpk,min',
        values: [
          '磁芯 ' + core.name + ' (' + core.shape + (core.nStack > 1 ? (' · ' + core.nStack + '副并芯') : '') + '): Ae=' + core.ae + 'mm² · Amin=' + core.amin + 'mm² (Ae/Amin=' + magCkt.aminFactor.toFixed(2) + ') · Ve=' + core.ve + 'mm³ · Aw=' + core.aw + 'mm²',
          '磁芯磁阻 Rc = ' + (magCkt.Rc / 1e6).toFixed(3) + ' MA/Wb (μeff=' + magCkt.muEff.toFixed(0) + ') · 气隙磁阻 Rg = ' + (magCkt.Rg / 1e6).toFixed(3) + ' MA/Wb',
          magCkt.isDistPowder
            ? ('磁粉芯分布式微气隙 (Ff = 1.000) · 额定感量保留率 ' + (magCkt.biasCurve ? magCkt.biasCurve.lRetRatedPct.toFixed(1) : '--') + '% · ' + magCkt.overloadFactor.toFixed(1) + '×过流保留 ' + (magCkt.biasCurve ? magCkt.biasCurve.lRetOvlPct.toFixed(1) : '--') + '%')
            : ('总气隙 lg = ' + magCkt.gapTotalMm.toFixed(2) + 'mm 分 ' + magCkt.nGaps + ' 段 (每段 ' + magCkt.gapSubMm.toFixed(2) + 'mm) → 边缘扩散系数 Ff = ' + magCkt.Ff.toFixed(3)),
          '核算有效感量 L = ' + (magCkt.L * 1e6).toFixed(2) + ' µH · 20%跌落饱和拐点电流 Isat(80%) ≈ ' + (magCkt.biasCurve ? magCkt.biasCurve.iSat80.toFixed(1) : '--') + ' A'
        ]
      },
      {
        title: '② 时域磁密 B(t)、热态 Bsat(Tcore)、iGSE 铁损与气隙端面铁损',
        formula: 'Bsat(T) = Bsat,ref·[(Tc−T)/(Tc−Tref)]^γ ,  Pcore = Pbase(iGSE) + Pdc,bias + Pgap,core' + (lcScale.active ? '  (×γ_50Hz)' : ''),
        values: [
          '激励频率 fs = ' + (wave.fs / 1e3).toFixed(1) + ' kHz · I_rms = ' + wave.iRmsPri.toFixed(2) + ' A · I_dc = ' + wave.iDc.toFixed(2) + ' A · ΔI = ' + wave.deltaIPri.toFixed(2) + ' A' + (lcScale.active ? (' · ★ 50Hz工频等效 Irms=' + lcScale.ipRmsLine.toFixed(1) + 'A (热损折算 γcore=' + lcScale.gammaCore.toFixed(2) + ', γcu=' + lcScale.gammaCuPri.toFixed(2) + ')') : ''),
          '★ 热态饱和上限 (Tc=' + bsatInfo.tCurie + '°C): 25°C=' + (bsatInfo.bsat25 * 1e3).toFixed(0) + 'mT → 100°C=' + (bsatInfo.bsat100 * 1e3).toFixed(0) + 'mT → 当前芯温 ' + thermal.tCoreCenter.toFixed(1) + '°C 实效 Bsat(T) = ' + (bsatInfo.bsatEff * 1e3).toFixed(0) + ' mT',
          '有效均值 Bpk(Ae) = ' + (magCkt.bPk * 1e3).toFixed(1) + ' mT · ★ 局部最窄截面 Bpk(Amin) = ' + (magCkt.bPkMin * 1e3).toFixed(1) + ' mT (' + (magCkt.satRatio * 100).toFixed(1) + '%) · ' + magCkt.overloadFactor.toFixed(1) + '×过流 Bpk,ovl = ' + (magCkt.bPkOvl * 1e3).toFixed(1) + ' mT',
          '铁损明细: iGSE 基础 ' + (coreLoss.pBase * lcScale.gammaCore).toFixed(2) + ' W + DC偏置 ' + (coreLoss.pDcExtra * lcScale.gammaCore).toFixed(2) + ' W + 气隙端面加工/弯折铁损 ' + (coreLoss.pGapCore * lcScale.gammaCore).toFixed(2) + ' W = ' + pCoreEff.toFixed(2) + ' W'
        ]
      },
      {
        title: '③ 逐层真实匝长 MLT(r)、Sullivan 利兹/Dowell 谐波铜损与并绕环流',
        formula: 'Lturn(rk) = 2π(rc + rk) ,  Rdc(T) = ρ(T)·ΣLturn/Acu ,  Pcu = Idc²·Rdc + Σ(Ih²·Rdc·FR,h·kcirc)',
        values: [
          '原边/主绕组: ' + windPri.turns + 'T · ' + windPri.wireLabel + ' · 实际逐层均值 MLT=' + windPri.actualMltMm.toFixed(1) + 'mm (标称 ' + core.mlt + 'mm · 总线长 ' + windPri.lcuM.toFixed(2) + 'm)',
          '截面 Acu=' + windPri.acuMm2.toFixed(2) + 'mm² · J=' + cuPri.jRms.toFixed(2) + ' A/mm² · δ1=' + cuPri.delta1Mm.toFixed(3) + 'mm · 热态 Rdc=' + (cuPri.rdc * 1e3).toFixed(2) + 'mΩ · FR,eff=' + cuPri.frEff.toFixed(2) + (cuPri.circWarn ? (' · ⚠ 未换位环流倍率 ×' + cuPri.kCirc.toFixed(2)) : ''),
          '原边铜损: DC=' + (cuPri.pDc * lcScale.gammaCuPri).toFixed(2) + ' W + AC=' + (cuPri.pAc * lcScale.gammaCuPri).toFixed(2) + ' W = ' + pCuPriBaseEff.toFixed(2) + ' W' + (windPri.isLitz ? (' (Sullivan 股内+束内+层间模型, 束填充系数 ' + (windPri.packLitz * 100).toFixed(0) + '%)') : ''),
          isTr && cuSec
            ? ('副边绕组 (' + params.interleave + '): ' + windSec.turns + 'T · ' + windSec.wireLabel + ' · 实际 MLT=' + windSec.actualMltMm.toFixed(1) + 'mm · J=' + cuSec.jRms.toFixed(2) + ' A/mm² · 铜损=' + pCuSecBaseEff.toFixed(2) + ' W (FR=' + cuSec.frEff.toFixed(2) + ')')
            : ('单绕组电感模式 · 可用幅宽 bw_eff=' + windPri.bwUsableMm.toFixed(1) + 'mm · 纯铜填充 Ku=' + (ku * 100).toFixed(1) + '%')
        ]
      },
      {
        title: '④ 各向异性 2D 气隙边缘磁场 H(r,z) 与横向涡流损耗',
        formula: 'Pfringe = ∭ [(π²/24ρ)·(dr²·Sr·Br² + dz²·Sz·Bz²)·ω²] dV  (区分扁线平绕/立绕/铜箔/利兹方向性)',
        values: [
          '气隙至内层铜线避让 d_standoff = ' + standoffMm.toFixed(1) + ' mm (拉大避让可降边缘涡流，但同步增大 MLT 与 Rdc！) · |H|max = ' + (field2D.maxH / 1e3).toFixed(1) + ' kA/m',
          '有效涡流特征尺寸: 径向 Br 响应 d_Br=' + windPri.dEffForBrMm.toFixed(2) + 'mm · 轴向 Bz 响应 d_Bz=' + windPri.dEffForBzMm.toFixed(2) + 'mm',
          '气隙边缘涡流损 = ' + (pFringePriEff + pFringeSecEff).toFixed(2) + ' W' + (pShieldEff > 0.005 ? (' + 法拉第屏蔽箔涡流 ' + pShieldEff.toFixed(2) + ' W') : '') + ' (总占 ' + ((pFringeTotEff / Math.max(pTot, 1e-4)) * 100).toFixed(1) + '%)'
        ]
      },
      {
        title: '⑤ 高频寄生参数 (Cw / 共模 Cps / 自谐振 SRF)、安规绝缘与精确漏感 Llk',
        formula: 'Llk = μ0·Np²·MLT/(Nif²·beff)·[(hp+hs)/3 + Nif·dps] ,  Cps = Nif·ε0εr·Aif/dps ,  SRF = 1/(2π√(L·Cw))',
        values: [
          '安规标准: ' + insulProf.label + ' · 两侧挡墙=' + insulProf.marginMm.toFixed(1) + 'mm · 可用绕宽 bw_eff=' + bwUsable.toFixed(1) + 'mm · 耐压等级 ' + insulProf.hipotKv.toFixed(1) + ' kVrms',
          '等效层间自电容 Cw = ' + para.cSelfEqPf.toFixed(1) + ' pF (原边 ' + para.cSelfPriPf.toFixed(1) + ' pF' + (isTr ? (' · 副边 ' + para.cSelfSecPf.toFixed(1) + ' pF') : '') + ') → 自谐振频率 SRF = ' + para.srfMhz.toFixed(2) + ' MHz (' + para.srfRatio.toFixed(1) + '× fs)',
          isTr
            ? ('原副边精确漏感 Llk = ' + para.lLeakUh.toFixed(2) + ' µH (含绝缘层 dps=' + field2D.dPsMm.toFixed(2) + 'mm, 交错面 Nif=' + interleaveDiv + ') · 共模电容 Cps = ' + para.cPsEffPf.toFixed(1) + ' pF' + (para.faradayShield ? (' [法拉第屏蔽已启用, 原始 ' + para.cPsRawPf.toFixed(0) + 'pF → 衰减 88%]') : ' [未加屏蔽]') + ' · 20V/ns 共模尖峰 Icm ≈ ' + para.iCmPeakA.toFixed(2) + ' A')
            : '单绕组电感无原副边共模电容 (可切至「高频隔离变压器」查看交错度对 Llk 与 Cps 的权衡)'
        ]
      },
      {
        title: '⑥ 2D 轴对称稳态热传导 FDM 场解、绝缘等级、热失控裕度与 BOM 成本',
        formula: '−∇·(k(r,z)∇T) = q\'\'\'(r,z)  [26×26 柱坐标有限体积 SOR] ,  G_runaway = Rth·(∂Pcore/∂T + ∂Pcu/∂T)',
        values: [
          '散热/灌封: ' + (params.coolingMode === 'natural' ? '自然对流' : (params.coolingMode === 'coldplate' ? '冷板底冷 (非对称底面导热)' : ('强制风冷 ' + params.airVelocity + ' m/s'))) +
            ' · ' + thermal.potting.label + ' · Rth,ext=' + thermal.rthExt.toFixed(2) + ' °C/W',
          '2D FDM 节点温度: 中心柱 ' + thermal.tCoreCenter.toFixed(1) + '°C · 顶/底磁轭 ' + thermal.tTopYoke.toFixed(1) + '/' + thermal.tBotYoke.toFixed(1) + '°C · 内/外绕组 ' + thermal.tWindInner.toFixed(1) + '/' + thermal.tWindOuter.toFixed(1) + '°C',
          '★ 最热点 Thot = ' + thermal.tHotspot.toFixed(1) + '°C (ΔT=+' + (thermal.tHotspot - thermal.tAmb).toFixed(1) + 'K · ' + thermal.hotspotName + ') · ' + thermal.insulClass.id + '级耐温裕量 ' + (thermal.insulClass.marginC >= 0 ? '+' : '') + thermal.insulClass.marginC.toFixed(0) + '°C · ' + thermal.runaway.label,
          '预估单颗 BOM 成本: ¥' + cost.totalCny.toFixed(2) + ' (磁芯 ¥' + cost.coreCost.toFixed(1) + ' + 铜线 ¥' + cost.copperCost.toFixed(1) + ' + 骨架/气隙/安规/灌封/人工 ¥' + (cost.bobbinCost + cost.gapGrindCost + cost.laborCost).toFixed(1) + ') · 总重 ' + cost.totalMassG.toFixed(0) + ' g'
        ]
      }
    ];

    if (calcSteps && integrated) {
      calcSteps.push({
        title: '⑦ 磁集成共用边柱磁通叠加、逐柱 Bmax 核对与铁损抵消',
        formula: 'Φ_sh(t) = k1·Φ1(t) ± k2·Φ2(t) [± kLr·ΦLr(t)] ,  B_sh(t) = Φ_sh(t)/Ae,sh ,  Ve,ind + Ve,sh = Ve,tot',
        values: [
          '集成构型: ' + integrated.topoLabel + ' · 总磁芯体积守恒校验 ' + integrated.veIntegratedMm3 + ' / ' + integrated.veSeparateMm3 + ' mm³ (误差 ' + integrated.volErrPct.toFixed(2) + '%)',
          '共用柱磁通抵消: 柱A 抵消 ' + integrated.cancelAPct.toFixed(1) + '%' + (integrated.topo === 'tr1_tr2_lr' ? (' · 柱B 抵消 ' + integrated.cancelBPct.toFixed(1) + '%') : '') + ' · 集成总铁损 ' + integrated.pCoreIntegratedW.toFixed(2) + ' W vs 分立 ' + integrated.pCoreSeparateW.toFixed(2) + ' W (净节省 ' + (integrated.pCoreSavingW >= 0 ? '+' : '') + integrated.pCoreSavingW.toFixed(2) + ' W / ' + integrated.savingPct.toFixed(1) + '%)',
          '最严苛磁柱: ' + integrated.worstLeg.name + ' — Bmax=' + integrated.worstLeg.bMaxMt.toFixed(1) + ' mT (包络 Benv=' + integrated.worstLeg.bEnvMt.toFixed(1) + ' mT / Bsat=' + integrated.worstLeg.bsatMt.toFixed(0) + ' mT, 利用率 ' + integrated.worstLeg.utilPct.toFixed(1) + '%)'
        ]
      });
    }

    return {
      core: core,
      wave: wave,
      magCkt: magCkt,
      windPri: windPri,
      windSec: windSec,
      coreLoss: coreLoss,
      cuPri: cuPri,
      cuSec: cuSec,
      field2D: field2D,
      parasitics: para,
      insulProf: insulProf,
      integrated: integrated,
      lineCycleSummary: {
        active: lcScale.active,
        gammaCore: lcScale.gammaCore,
        gammaCuPri: lcScale.gammaCuPri,
        gammaCuSec: lcScale.gammaCuSec,
        ipRmsLine: lcScale.ipRmsLine || wave.iRmsPri,
        irRmsLine: lcScale.irRmsLine || wave.iRmsSec,
        pTotPeak: pTotPeak,
        pTotAvg: pTot,
        label: lcScale.label
      },
      thermal: thermal,
      cost: cost,
      ku: ku,
      envRadialMm: envRadialMm,
      envFillRatio: envFillRatio,
      fillWarn: fillWarn,
      pTot: pTot,
      pTotPeak: pTotPeak,
      pCoreEff: pCoreEff,
      pCuPriTot: pCuPriTot,
      pCuSecTot: pCuSecTot,
      pFringeTotEff: pFringeTotEff,
      compEffPct: compEffPct,
      warnings: warnings,
      calcSteps: calcSteps,
      buckets: {
        coreBase: coreLoss.pBase * lcScale.gammaCore,
        coreDc: coreLoss.pDcExtra * lcScale.gammaCore,
        gapCore: coreLoss.pGapCore * lcScale.gammaCore,
        priDc: cuPri.pDc * lcScale.gammaCuPri,
        priAc: cuPri.pAc * lcScale.gammaCuPri,
        fringe: pFringeTotEff,
        secCu: pCuSecBaseEff
      }
    };
  }

  // ==================== P3.1 Parameter Sensitivity Diagnostic Sweeps ====================
  function runSensitivitySweeps(baseParams) {
    var isTr = baseParams.compType === 'transformer';
    var baseCore = resolveCore(baseParams);
    var meta = MagCat.getMaterialMeta(baseParams.coreCat, baseParams.coreGrade);
    var isDistPowder = meta.distributedGap || baseCore.shape === 'TOROID';

    // 1) Turns Sweep: Core Loss vs Copper Loss balance curve around current Np
    var np0 = Math.max(Math.round(baseParams.turnsPri || 6), 2);
    var ratioTr = isTr ? (Math.max(baseParams.turnsSec || 16, 1) / np0) : 1;
    var nStart = Math.max(2, np0 - 3);
    var nEnd = Math.min(isTr ? 32 : 48, nStart + 7);
    var turnsPts = [];
    var bestTurns = { n: np0, pTot: Infinity };

    for (var n = nStart; n <= nEnd; n++) {
      var pN = JSON.parse(JSON.stringify(baseParams));
      pN.turnsPri = n;
      if (isTr) pN.turnsSec = Math.max(2, Math.round(n * ratioTr));
      if (!isTr && !isDistPowder) pN.autoGap = true;
      var sN = solveMagnetics(pN, true);
      var pt = {
        n: n,
        isCurrent: n === np0,
        pCore: sN.pCoreEff,
        pCu: sN.pCuPriTot + sN.pCuSecTot,
        pTot: sN.pTot,
        bPkMinMt: sN.magCkt.bPkMin * 1e3,
        bsatMt: sN.magCkt.bsat * 1e3,
        tHot: sN.thermal.tHotspot,
        ku: sN.ku * 100,
        feasible: !sN.magCkt.satWarn && sN.envFillRatio <= 1.02
      };
      turnsPts.push(pt);
      if (pt.feasible && pt.pTot < bestTurns.pTot) {
        bestTurns = { n: n, pTot: pt.pTot };
      }
    }

    // 2) Secondary Diagnostic Sweep:
    //    - Gapped Inductor: Standoff distance trade-off (Fringing Eddy vs MLT DC Copper) for K=1 vs Multi-segment
    //    - Transformer: Interleaving (PS/PSP/PSPSP) × Faraday Shield comparison (Llk, Cps, Ptot)
    //    - Powder Core: Permeability muR sweep (26/40/60/90/125)
    var secondSweep;
    if (isTr) {
      var combos = [
        { intv: 'PS', sh: false, label: 'P-S' },
        { intv: 'PS', sh: true, label: 'P-S+屏蔽' },
        { intv: 'PSP', sh: false, label: 'P-S-P' },
        { intv: 'PSP', sh: true, label: 'P-S-P+屏蔽' },
        { intv: 'PSPSP', sh: false, label: 'P-S-P-S-P' },
        { intv: 'PSPSP', sh: true, label: '深度交错+屏蔽' }
      ];
      var trPts = [];
      for (var ci = 0; ci < combos.length; ci++) {
        var cb = combos[ci];
        var pT = JSON.parse(JSON.stringify(baseParams));
        pT.interleave = cb.intv;
        pT.faradayShield = cb.sh;
        var sT = solveMagnetics(pT, true);
        trPts.push({
          label: cb.label,
          isCurrent: (cb.intv === (baseParams.interleave || 'PSP') && cb.sh === !!baseParams.faradayShield),
          pTot: sT.pTot,
          lLeakUh: sT.parasitics.lLeakUh,
          lLeakSecUh: sT.parasitics.lLeakSecUh,
          cPsPf: sT.parasitics.cPsEffPf,
          frEff: sT.cuPri.frEff
        });
      }
      secondSweep = { kind: 'transformer_interleave', points: trPts };
    } else if (isDistPowder) {
      var muList = [26, 40, 60, 90, 125];
      var powPts = [];
      for (var mi = 0; mi < muList.length; mi++) {
        var muVal = muList[mi];
        var pP = JSON.parse(JSON.stringify(baseParams));
        pP.coreMuR = muVal;
        pP.coreGrade = 'NPV-' + muVal;
        var sP = solveMagnetics(pP, true);
        var bcP = sP.magCkt.buildBiasCurve(sP.magCkt.bsat);
        powPts.push({
          muR: muVal,
          isCurrent: Math.abs(muVal - (baseParams.coreMuR || 60)) <= 6,
          pTot: sP.pTot,
          pCore: sP.pCoreEff,
          pCu: sP.pCuPriTot,
          lUh: sP.magCkt.L * 1e6,
          lRetPct: bcP.lRetRatedPct
        });
      }
      secondSweep = { kind: 'powder_mu', points: powPts };
    } else {
      var stList = [0.6, 0.9, 1.2, 1.5, 1.8, 2.2, 2.6, 3.0, 3.5];
      var kMulti = Math.max(baseParams.nGaps || 3, 3);
      var gapPts = [];
      var bestSt = { mm: baseParams.gapStandoffMm || 1.6, pTot: Infinity };
      for (var si = 0; si < stList.length; si++) {
        var st = stList[si];
        var p1 = JSON.parse(JSON.stringify(baseParams));
        p1.gapStandoffMm = st; p1.nGaps = 1;
        var s1 = solveMagnetics(p1, true);
        var pM = JSON.parse(JSON.stringify(baseParams));
        pM.gapStandoffMm = st; pM.nGaps = kMulti;
        var sM = solveMagnetics(pM, true);
        gapPts.push({
          standoffMm: st,
          pTot1: s1.pTot,
          pFringe1: s1.pFringeTotEff,
          pTotM: sM.pTot,
          pFringeM: sM.pFringeTotEff,
          pDcM: sM.buckets.priDc,
          mltMm: sM.windPri.actualMltMm
        });
        if (sM.envFillRatio <= 1.0 && sM.pTot < bestSt.pTot) {
          bestSt = { mm: st, pTot: sM.pTot };
        }
      }
      secondSweep = {
        kind: 'gap_standoff',
        kMulti: kMulti,
        curStandoff: baseParams.gapStandoffMm || 1.6,
        optStandoff: bestSt.mm,
        points: gapPts
      };
    }

    return {
      turnsSweep: { points: turnsPts, curN: np0, optN: bestTurns.n },
      secondSweep: secondSweep
    };
  }

  // Multi-Objective Magnetics Optimizer: Standard-Gauge + PQ/EE Powder + Nanocrystalline + 2x Stack + Weighted Efficiency + Vol-Opt
  function runMagneticsOptimization(baseParams) {
    var cores = MagCat.getAllCores ? MagCat.getAllCores() : MagCat.CORE_CATALOG;
    var isTr = baseParams.compType === 'transformer';
    var wave = buildExcitationWaveform(baseParams, 64);
    var insulProf = getInsulProfile(baseParams);
    var useWeighted = baseParams.optGoal === 'weighted';

    var matList = [
      { cat: 'ferrite', vendor: '东磁', grade: 'DMR44', k: 34.0, alpha: 1.38, beta: 2.62, bsat: 0.39 },
      { cat: 'ferrite', vendor: '东磁', grade: 'DMR95', k: 24.5, alpha: 1.42, beta: 2.68, bsat: 0.41 },
      { cat: 'ferrite', vendor: '东磁', grade: 'DMR96A', k: 19.8, alpha: 1.44, beta: 2.70, bsat: 0.42 },
      { cat: 'nanocrystalline', vendor: '安泰', grade: 'FT-3M', k: 9.2, alpha: 1.52, beta: 2.12, bsat: 1.23 }
    ];
    if (!isTr) {
      matList.push({ cat: 'powder', vendor: '铂科', grade: 'NPV-60', k: 68.0, alpha: 1.32, beta: 2.20, bsat: 1.05 });
    }

    var maxT = baseParams.maxHotspotC || 115;
    var maxKu = baseParams.maxFillFactor || 0.48;
    var ratioTr = isTr ? Math.max((baseParams.turnsSec || 16) / Math.max(baseParams.turnsPri || 4, 1), 0.25) : 1;
    var highPower = wave.iRmsPri > 55 || (isTr && wave.vPkPri * wave.iRmsPri > 3000);
    var allCands = [];

    for (var ci = 0; ci < cores.length; ci++) {
      var core = cores[ci];
      var isToroid = core.shape === 'TOROID';
      var isPlanar = core.shape === 'PLANAR';
      var isPqEe = core.shape === 'PQ' || core.shape === 'EE' || core.shape === 'ETD';
      var bwEff = Math.max(core.bw - 1.4 - 2 * insulProf.marginMm, 3.0);
      var stackOpts = (highPower && (core.id === 'pq4040' || core.id === 'pq5050' || core.id === 'ee5521' || core.id === 'etd49')) ? [1, 2] : [1];

      for (var si = 0; si < stackOpts.length; si++) {
        var nStk = stackOpts[si];
        var aeM2 = (core.ae * nStk) * 1e-6;
        var aminM2 = ((core.amin || core.ae * 0.90) * nStk) * 1e-6;

        for (var mi = 0; mi < matList.length; mi++) {
          var mat = matList[mi];
          // Powder cores available on Toroids AND PQ/EE industrial metal-powder cores; Nanocrystalline on Toroid/PQ/EE/ETD
          if (isToroid && mat.cat === 'ferrite') continue;
          if (!isToroid && !isPqEe && mat.cat === 'powder') continue;
          if (nStk > 1 && mat.cat !== 'ferrite') continue;
          if (mat.cat === 'nanocrystalline' && !isTr && wave.iDc > 10) continue; // Nanocrystalline best for AC transformer/Lr

          var bWork = 0.72 * mat.bsat;
          var nMin;
          if (isTr) {
            var vSecHalf = Math.max(wave.vPkPri, 20) / (4 * wave.fs);
            nMin = Math.max(2, Math.ceil(vSecHalf / (aminM2 * 0.55 * mat.bsat)));
          } else if (mat.cat === 'powder') {
            var muP = MagCat.getMaterialMeta(mat.cat, mat.grade).muR || 60;
            var leM = core.le * 1e-3;
            var nPow = Math.max(2, Math.round(Math.sqrt((Math.max(baseParams.targetL, 0.5e-6) * leM) / (MU0 * (muP * 0.78) * aeM2))));
            nMin = clamp(nPow, 2, 48);
          } else {
            nMin = Math.max(2, Math.ceil((Math.max(baseParams.targetL, 0.5e-6) * wave.iPkPri) / (aminM2 * bWork)));
          }
          var nList = mat.cat === 'powder' ? [nMin, Math.min(nMin + 2, 48)] : [nMin, Math.max(nMin + 1, Math.round(nMin * 1.25))];
          var wireList = isPlanar ? ['foil', 'flat'] : (isTr ? ['foil', 'litz'] : (wave.iAcRmsPri > 12 ? ['litz', 'edgewise', 'flat'] : ['edgewise', 'flat', 'litz']));
          var gapSegList = (mat.cat === 'powder' || isTr) ? [1] : [1, 3, 4];

          for (var ni = 0; ni < nList.length; ni++) {
            var Np = clamp(nList[ni], 2, 40);
            var Ns = isTr ? Math.max(2, Math.round(Np * ratioTr)) : baseParams.turnsSec;

            for (var wi = 0; wi < wireList.length; wi++) {
              var wType = wireList[wi];
              var availAw = core.aw * (isTr ? 0.19 : 0.40);
              var targetAcu = clamp(availAw / Np, 0.8, 30);
              var snapped = MagCat.snapToStandardWire
                ? MagCat.snapToStandardWire(wType, targetAcu, bwEff, core.hw, wave.fs, Np)
                : { dim: 1.0, wid: 8.0, strands: 300 };

              for (var gi = 0; gi < gapSegList.length; gi++) {
                var pTest = JSON.parse(JSON.stringify(baseParams));
                pTest.coreId = core.id;
                pTest.nStack = nStk;
                pTest.coreOverride = null;
                pTest.useImportedMesh = false;
                pTest.coreCat = mat.cat;
                pTest.coreVendor = mat.vendor;
                pTest.coreGrade = mat.grade;
                pTest.steinK = mat.k;
                pTest.steinA = mat.alpha;
                pTest.steinB = mat.beta;
                pTest.bsat = mat.bsat;
                pTest.coreMuR = MagCat.getMaterialMeta(mat.cat, mat.grade).muR;
                pTest.turnsPri = Np;
                pTest.turnsSec = Ns;
                pTest.wireTypePri = wType;
                pTest.wireDimPri = snapped.dim;
                pTest.wireWidthPri = snapped.wid;
                pTest.litzStrandsPri = snapped.strands;
                pTest.nParPri = 1;
                pTest.autoGap = !isTr && mat.cat !== 'powder';
                pTest.nGaps = gapSegList[gi];
                pTest.gapStandoffMm = gapSegList[gi] >= 3 ? 1.6 : 1.5;

                if (isTr) {
                  var secAcu = clamp((core.aw * 0.19) / Ns, 0.5, 18);
                  var snapS = MagCat.snapToStandardWire
                    ? MagCat.snapToStandardWire('litz', secAcu, bwEff, core.hw, wave.fs, Ns)
                    : { dim: 0.10, strands: 300 };
                  pTest.wireTypeSec = 'litz';
                  pTest.wireDimSec = snapS.dim;
                  pTest.litzStrandsSec = snapS.strands;
                  pTest.interleave = (wType === 'foil' || wType === 'litz') ? 'PSP' : 'PS';
                }

                var sol = solveMagnetics(pTest, true);
                var lOk = isTr || (Math.abs(sol.magCkt.L - baseParams.targetL) / Math.max(baseParams.targetL, 1e-7) <= 0.24);
                var feasible = lOk && !sol.magCkt.satWarn && sol.envFillRatio <= 0.98 && sol.ku <= maxKu * 1.05 && sol.thermal.tHotspot <= maxT;
                // CEC/EU Weighted Loss: 25% load (w=0.20) + 50% load (w=0.40) + 100% load (w=0.40)
                // Core loss stays ~constant across load (PWM constant V-sec), while DC copper scales as load^2
                var pCoreW = sol.pCoreEff;
                var pCuDcW = sol.buckets.priDc;
                var pCuAcW = Math.max(sol.pTot - pCoreW - pCuDcW, 0);
                var pLoad25 = pCoreW * 0.95 + pCuDcW * 0.0625 + pCuAcW * 0.65;
                var pLoad50 = pCoreW * 0.98 + pCuDcW * 0.25 + pCuAcW * 0.80;
                var pWeighted = 0.20 * pLoad25 + 0.40 * pLoad50 + 0.40 * sol.pTot;

                allCands.push({
                  params: pTest,
                  sol: sol,
                  feasible: feasible,
                  pTot: sol.pTot,
                  pWeighted: pWeighted,
                  pMetric: useWeighted ? pWeighted : sol.pTot,
                  costCny: sol.cost.totalCny,
                  volCm3: sol.cost.volCm3,
                  tHot: sol.thermal.tHotspot,
                  effPct: sol.compEffPct
                });
              }
            }
          }
        }
      }
    }

    var pool = allCands.filter(function (c) { return c.feasible; });
    if (pool.length < 3) {
      allCands.sort(function (a, b) {
        var pa = a.pMetric + (a.sol.magCkt.satWarn ? 40 : 0) + (a.tHot > maxT ? (a.tHot - maxT) * 2 : 0) + (a.sol.ku > maxKu ? 30 : 0);
        var pb = b.pMetric + (b.sol.magCkt.satWarn ? 40 : 0) + (b.tHot > maxT ? (b.tHot - maxT) * 2 : 0) + (b.sol.ku > maxKu ? 30 : 0);
        return pa - pb;
      });
      pool = allCands.slice(0, Math.min(20, allCands.length));
    }

    // 1. Efficiency Optimal (minimum full-load or CEC-weighted loss)
    var byEff = pool.slice().sort(function (a, b) { return a.pMetric - b.pMetric; });
    var effOpt = byEff[0];

    // 2. Cost Optimal
    var byCost = pool.slice().sort(function (a, b) { return a.costCny - b.costCny; });
    var costOpt = byCost[0];

    // 3. Highest Power Density (Minimum Volume)
    var byVol = pool.slice().sort(function (a, b) { return (a.volCm3 - b.volCm3) || (a.pMetric - b.pMetric); });
    var volOpt = byVol[0];

    // 4. Balanced Pareto Knee (normalized Loss + Cost + Volume)
    var minP = effOpt.pMetric, maxP = Math.max(byEff[byEff.length - 1].pMetric, minP + 0.5);
    var minC = costOpt.costCny, maxC = Math.max(byCost[byCost.length - 1].costCny, minC + 1);
    var minV = volOpt.volCm3, maxV = Math.max(byVol[byVol.length - 1].volCm3, minV + 1);
    var balSorted = pool.slice().sort(function (a, b) {
      var sa = 0.50 * ((a.pMetric - minP) / (maxP - minP)) + 0.35 * ((a.costCny - minC) / (maxC - minC)) + 0.15 * ((a.volCm3 - minV) / (maxV - minV));
      var sb = 0.50 * ((b.pMetric - minP) / (maxP - minP)) + 0.35 * ((b.costCny - minC) / (maxC - minC)) + 0.15 * ((b.volCm3 - minV) / (maxV - minV));
      return sa - sb;
    });
    var balOpt = balSorted[0];

    // Extract non-dominated Pareto front (Cost vs Loss)
    var pareto = [];
    var costAsc = pool.slice().sort(function (a, b) { return a.costCny - b.costCny; });
    var bestLossSoFar = Infinity;
    for (var i = 0; i < costAsc.length; i++) {
      if (costAsc[i].pTot < bestLossSoFar - 0.02) {
        bestLossSoFar = costAsc[i].pTot;
        pareto.push(costAsc[i]);
      }
    }

    // Build diverse Top-8 table
    var top8 = [];
    var seen = {};
    function pushUnique(item, tag) {
      if (!item) return;
      var sig = item.params.coreId + '_' + (item.params.nStack || 1) + '_' + item.params.coreGrade + '_' + item.params.wireTypePri + '_' + item.params.nGaps + '_' + item.params.turnsPri;
      if (seen[sig]) {
        if (tag && seen[sig].tags.indexOf(tag) < 0) seen[sig].tags.push(tag);
        return;
      }
      var entry = { item: item, tags: tag ? [tag] : [] };
      seen[sig] = entry;
      top8.push(entry);
    }
    pushUnique(effOpt, useWeighted ? '🏆 加权效率最优' : '🏆 效率最优');
    pushUnique(costOpt, '💰 成本最优');
    pushUnique(balOpt, '⚖️ 综合最优');
    pushUnique(volOpt, '📦 最小体积');
    for (i = 0; i < pareto.length && top8.length < 8; i++) pushUnique(pareto[i], 'Pareto');
    for (i = 0; i < balSorted.length && top8.length < 8; i++) pushUnique(balSorted[i], '');

    // Upgrade top-8 recommended designs to full 128-point + 2D FDM high precision
    for (i = 0; i < top8.length; i++) {
      var ti = top8[i].item;
      var fullS = solveMagnetics(ti.params, false);
      ti.sol = fullS;
      ti.pTot = fullS.pTot;
      ti.costCny = fullS.cost.totalCny;
      ti.tHot = fullS.thermal.tHotspot;
      ti.effPct = fullS.compEffPct;
    }

    return {
      totalEvaluated: allCands.length,
      feasibleCount: pool.length,
      optGoal: baseParams.optGoal || 'balanced',
      effOpt: effOpt,
      costOpt: costOpt,
      balOpt: balOpt,
      volOpt: volOpt,
      pareto: pareto,
      pool: pool,
      top8: top8
    };
  }

  DABCyclo.MagPhysics = {
    resolveCore: resolveCore,
    computeBsatAtTemp: computeBsatAtTemp,
    buildExcitationWaveform: buildExcitationWaveform,
    solveIntegratedCore: solveIntegratedCore,
    solveMagnetics: solveMagnetics,
    runSensitivitySweeps: runSensitivitySweeps,
    runMagneticsOptimization: runMagneticsOptimization
  };
})(window);
