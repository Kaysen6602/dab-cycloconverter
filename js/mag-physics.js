(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var MagCat = DABCyclo.MagCatalog;

  var MU0 = 4 * Math.PI * 1e-7;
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

  // Resolve active core geometry with optional manual calibration overrides
  function resolveCore(params) {
    var c = MagCat.getCoreById(params.coreId);
    if (params.coreOverride) {
      var ov = params.coreOverride;
      var numKeys = ['ae', 've', 'le', 'aw', 'mlt', 'bw', 'hw', 'centerDim', 'centerDepth', 'outerL', 'outerW', 'outerH', 'surfaceCm2', 'massG', 'unitCostCny'];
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
      harmonics: harmonics
    };
  }

  // Compute conductor cross-section, effective Dowell dimension, packing & layer layout
  function analyzeWindingGeom(core, turns, wireType, dimMm, widthMm, litzStrands, nPar, insulMm) {
    var N = Math.max(Math.round(turns || 1), 1);
    var par = Math.max(Math.round(nPar || 1), 1);
    var bw = Math.max(core.bw - 1.4, 3.0); // usable bobbin breadth (mm)
    var hw = Math.max(core.hw - 0.8, 2.5); // usable window height (mm)
    var acuMm2 = 1.0;
    var dEffMm = 0.5;
    var layers = 1;
    var turnsPerLayer = N;
    var condRadialMm = 1.0;
    var condAxialMm = 1.0;
    var fillHeightMm = 1.0;
    var wireLabel = '';
    var costPerKg = 92; // CNY/kg bare enameled copper
    var isLitz = wireType === 'litz';
    var litzN = Math.max(Math.round(litzStrands || 200), 10);

    if (wireType === 'round') {
      var d = clamp(dimMm || 1.2, 0.15, 6.0);
      var dIns = d * 1.08;
      acuMm2 = Math.PI * (d * d / 4) * par;
      dEffMm = d * 0.886; // equivalent square height sqrt(pi)/2 * d
      turnsPerLayer = Math.max(Math.floor(bw / (dIns * par)), 1);
      layers = Math.max(Math.ceil(N / turnsPerLayer), 1);
      condRadialMm = dIns;
      condAxialMm = dIns * par;
      fillHeightMm = layers * dIns + Math.max(layers - 1, 0) * (insulMm || 0.15);
      wireLabel = '圆漆包线 Ø' + d.toFixed(2) + 'mm × ' + par + '并';
      costPerKg = 88;
    } else if (wireType === 'litz') {
      var ds = clamp(dimMm || 0.10, 0.04, 0.30);
      acuMm2 = litzN * Math.PI * (ds * ds / 4) * par;
      var bundleArea = acuMm2 / 0.56; // Litz bundle copper packing ~0.56
      var dBundle = Math.sqrt((4 / Math.PI) * bundleArea) * 1.08;
      dEffMm = ds * 0.886;
      turnsPerLayer = Math.max(Math.floor(bw / dBundle), 1);
      layers = Math.max(Math.ceil(N / turnsPerLayer), 1);
      condRadialMm = dBundle;
      condAxialMm = dBundle;
      fillHeightMm = layers * dBundle + Math.max(layers - 1, 0) * (insulMm || 0.18);
      wireLabel = '利兹线 ' + litzN + '×Ø' + ds.toFixed(2) + 'mm' + (par > 1 ? ' ×' + par + '并' : '');
      costPerKg = ds <= 0.071 ? 185 : (ds <= 0.10 ? 155 : 132);
    } else if (wireType === 'flat') {
      var th = clamp(dimMm || 1.0, 0.15, 5.0);
      var wd = clamp(widthMm || 8.0, 1.0, bw);
      acuMm2 = th * wd * par;
      dEffMm = th;
      turnsPerLayer = Math.max(Math.floor(bw / (wd + 0.3)), 1);
      layers = Math.max(Math.ceil((N * par) / turnsPerLayer), 1);
      condRadialMm = th + 0.14;
      condAxialMm = wd;
      fillHeightMm = layers * (th + 0.14) + Math.max(layers - 1, 0) * (insulMm || 0.2);
      wireLabel = '扁铜线 ' + wd.toFixed(1) + '×' + th.toFixed(2) + 'mm' + (par > 1 ? ' ×' + par + '并' : '');
      costPerKg = 104;
    } else if (wireType === 'foil') {
      var tf = clamp(dimMm || 0.4, 0.05, 2.5);
      var wf = clamp(widthMm || (bw * 0.88), 2.0, bw);
      acuMm2 = tf * wf * par;
      dEffMm = tf;
      turnsPerLayer = 1;
      layers = N * par;
      condRadialMm = tf + (insulMm || 0.12);
      condAxialMm = wf;
      fillHeightMm = layers * (tf + (insulMm || 0.12));
      wireLabel = '铜箔 ' + wf.toFixed(1) + '×' + tf.toFixed(2) + 'mm' + (par > 1 ? ' ×' + par + '并' : '');
      costPerKg = 115;
    } else {
      // PCB planar winding (dimMm treated as copper thickness in mm, e.g. 0.07=2oz, 0.14=4oz)
      var tp = clamp(dimMm || 0.105, 0.035, 0.42);
      var wp = clamp(widthMm || (hw * 0.65), 1.5, hw * 0.92);
      acuMm2 = tp * wp * par;
      dEffMm = tp;
      turnsPerLayer = Math.max(Math.floor(hw / (wp + 0.4)), 1);
      layers = Math.max(Math.ceil(N / turnsPerLayer), 1) * par;
      condRadialMm = wp;
      condAxialMm = tp + 0.22;
      fillHeightMm = Math.min(turnsPerLayer * (wp + 0.4), hw);
      wireLabel = 'PCB平面绕组 ' + wp.toFixed(1) + '×' + tp.toFixed(3) + 'mm (' + Math.round(tp / 0.035) + 'oz)';
      costPerKg = 240;
    }

    var totalCuAreaMm2 = N * acuMm2;
    var lcuM = (N * core.mlt) / 1000;
    var cuMassKg = (totalCuAreaMm2 * 1e-6) * (core.mlt / 1000) * 8960;

    return {
      turns: N,
      nPar: par,
      wireType: wireType,
      wireLabel: wireLabel,
      acuMm2: acuMm2,
      dEffMm: dEffMm,
      isLitz: isLitz,
      litzStrands: litzN,
      turnsPerLayer: turnsPerLayer,
      layers: layers,
      condRadialMm: condRadialMm,
      condAxialMm: condAxialMm,
      fillHeightMm: fillHeightMm,
      totalCuAreaMm2: totalCuAreaMm2,
      lcuM: lcuM,
      cuMassKg: cuMassKg,
      costPerKg: costPerKg,
      porosity: clamp((wireType === 'foil' || wireType === 'flat') ? 0.92 : (isLitz ? 0.72 : 0.80), 0.4, 0.98)
    };
  }

  // Exact air-gap reluctance, distributed multi-segment fringing factor, and auto-gap solver
  function solveMagneticCircuit(params, core, wave) {
    var ae = core.ae * 1e-6;
    var le = core.le * 1e-3;
    var hw = core.hw * 1e-3;
    var bw = core.bw * 1e-3;
    var N = Math.max(Math.round(params.turnsPri || 1), 1);
    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var muR = Math.max(params.coreMuR || meta.muR || 2500, 10);
    var isDistPowder = meta.distributedGap || core.shape === 'TOROID';
    var nGaps = isDistPowder ? 1 : clamp(Math.round(params.nGaps || 1), 1, 8);
    var gapMult = (params.gapLocation === 'all' && !isDistPowder) ? 1.5 : 1.0;

    function fringingFactor(lgTotM) {
      if (lgTotM <= 1e-6 || isDistPowder) return 1.0;
      var lgSub = lgTotM / nGaps;
      var arg = Math.max((2 * bw) / Math.max(lgSub, 1e-5), 1.3);
      return 1 + (lgSub / Math.sqrt(ae)) * Math.log(arg);
    }

    function computeInductance(lgTotM, muEff) {
      var Rc = le / (MU0 * Math.max(muEff, 5) * ae);
      if (lgTotM <= 1e-7 || isDistPowder) {
        return { L: (N * N) / Rc, Rc: Rc, Rg: 0, Ff: 1.0 };
      }
      var Ff = fringingFactor(lgTotM);
      var lgPath = lgTotM * gapMult;
      var Rg = lgPath / (MU0 * ae * Ff);
      return { L: (N * N) / (Rc + Rg), Rc: Rc, Rg: Rg, Ff: Ff };
    }

    // Soft DC-bias roll-off for powder cores
    var muEff = muR;
    if (meta.distributedGap) {
      var hDc = (N * Math.abs(wave.iDc)) / Math.max(le, 0.01); // A/m
      var hOe = hDc / 79.577; // Oersted
      var roll = 1 / (1 + Math.pow(hOe / (muR <= 40 ? 115 : (muR <= 60 ? 85 : 55)), 1.9));
      muEff = Math.max(muR * roll, 8);
    }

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

    // Exact time-domain flux density waveform B(t)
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
    var bsat = Math.max(params.bsat || 0.41, 0.15);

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
      bsat: bsat,
      satRatio: bPk / bsat,
      satWarn: bPk > 0.85 * bsat,
      satSevere: bPk > 0.96 * bsat
    };
  }

  // 2D Window Magnetic Field H(r,z), Air-Gap Fringing Field & Eddy Loss Density Solver
  function solveWindowField2D(params, core, wave, magCkt, windPri, windSec, tCu) {
    var NR = 24, NZ = 24;
    var hwMm = core.hw;
    var bwMm = core.bw;
    var drMm = hwMm / NR;
    var dzMm = bwMm / NZ;
    var standoffMm = clamp(params.gapStandoffMm || 1.5, 0.3, hwMm * 0.45);
    var isTr = params.compType === 'transformer';
    var rho = rhoCu(tCu);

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

    // Effective AC gap magnetic field H_g,ac (A/m) across each air gap
    var hGapAc = hasDiscreteGap ? (magCkt.bAcPk / MU0) : 0;
    var hGapPk = hasDiscreteGap ? (magCkt.bPk / MU0) : 0;
    var lgSubMm = Math.max(magCkt.gapSubMm, 0.05);

    // Interleaving MMF profile along r ∈ [standoffMm, hwMm - 0.5]
    var wSpan = Math.max(hwMm - standoffMm - 0.5, 1.5);
    var priR0 = standoffMm;
    var priR1 = isTr ? (standoffMm + wSpan * 0.48) : Math.min(standoffMm + windPri.fillHeightMm, hwMm - 0.4);
    var secR0 = priR1 + 0.3;
    var secR1 = isTr ? Math.min(secR0 + wSpan * 0.48, hwMm - 0.4) : priR1;

    var mmfPeak = windPri.turns * wave.iPkPri / (bwMm * 1e-3); // A/m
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
    var leakageEnergy = 0;

    // Average radial turn circumference (m)
    var rLegMm = core.centerDim * 0.5;
    var dEffPriM = windPri.dEffMm * 1e-3;
    var dEffSecM = windSec ? windSec.dEffMm * 1e-3 : dEffPriM;
    var priCuFrac = clamp(windPri.totalCuAreaMm2 / Math.max((priR1 - priR0) * bwMm, 1), 0.15, 0.85);
    var secCuFrac = (isTr && windSec) ? clamp(windSec.totalCuAreaMm2 / Math.max((secR1 - secR0) * bwMm, 1), 0.15, 0.85) : 0;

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
          // Inductor: linear rise from inner to outer or vice versa inside winding
          if (rMm >= priR0 && rMm <= priR1) {
            hMmf = mmfPeak * (1 - clamp((rMm - priR0) / Math.max(priR1 - priR0, 0.5), 0, 1));
          } else if (rMm < priR0) {
            hMmf = mmfPeak;
          }
        } else {
          // Transformer sawtooth MMF divided by interleaving factor
          var saw = 1 - Math.abs(2 * ((u * interleaveDiv) % 1) - 1);
          hMmf = (mmfPeak / interleaveDiv) * saw;
        }

        // 2) 2D analytical fringing field superposed from each discrete air gap
        var hfR = 0, hfZ = 0;
        if (hasDiscreteGap) {
          for (g = 0; g < gapZs.length; g++) {
            var dz = zMm - gapZs[g];
            var dist = Math.hypot(rMm, dz) + 0.08 * lgSubMm;
            // Dipole/slot analytical decay: ~ (H_g / pi) * atan(lg / (2 * dist)) * exp(-dist / (2.4*lg))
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
        var hfMagAcRms = hasDiscreteGap ? hfMagPk * (magCkt.bAcPk / Math.max(magCkt.bPk, 1e-6)) / Math.SQRT2 : 0;
        var hTot = Math.hypot(hfR, hMmf + hfZ);
        rowH[ir] = hTot;
        rowHf[ir] = hfMagPk;
        if (hTot > maxH) maxH = hTot;

        // Cell region classification & local fringing eddy loss
        var inZ = zMm >= 0.7 && zMm <= bwMm - 0.7;
        var cType = 0;
        if (inZ && rMm >= priR0 && rMm <= priR1) cType = 1;
        else if (isTr && inZ && rMm >= secR0 && rMm <= secR1) cType = 2;
        rowT[ir] = cType;

        // Cell volume in m^3 (revolved around center post circumference)
        var circM = (core.mlt * 1e-3) * ((rLegMm + rMm) / Math.max(rLegMm + 0.5 * hwMm, 2));
        var dVolM3 = (drMm * 1e-3) * (dzMm * 1e-3) * circM;

        // Leakage energy accumulation for transformer Llk
        if (isTr && inZ && rMm >= priR0 && rMm <= secR1) {
          var hMmfNorm = hMmf / Math.max(wave.iPkPri, 1e-3);
          leakageEnergy += 0.5 * MU0 * hMmfNorm * hMmfNorm * dVolM3;
        }

        // Local transverse-field eddy-current loss density (W/m^3) from air-gap fringing field,
        // with high-frequency eddy reaction / skin self-shielding factor 1 / (1 + (d / 1.8*delta)^3)
        var pCellW = 0;
        if (cType === 1 && hfMagAcRms > 1) {
          var bF = MU0 * hfMagAcRms;
          var delta1 = Math.sqrt(rho / (Math.PI * wave.fs * MU0));
          var ratio1 = dEffPriM / Math.max(1.8 * delta1, 1e-6);
          var shield1 = 1 / (1 + ratio1 * ratio1 * ratio1);
          var pVol = (Math.PI * Math.PI / 24) * (dEffPriM * dEffPriM * shield1 / rho) * omegaEffSqNorm * bF * bF * priCuFrac;
          pCellW = pVol * dVolM3;
          pFringePri += pCellW;
          rowP[ir] = (pVol * 1e-6); // W/cm^3
        } else if (cType === 2 && hfMagAcRms > 1) {
          var bF2 = MU0 * hfMagAcRms;
          var delta2 = Math.sqrt(rho / (Math.PI * wave.fs * MU0));
          var ratio2 = dEffSecM / Math.max(1.8 * delta2, 1e-6);
          var shield2 = 1 / (1 + ratio2 * ratio2 * ratio2);
          var pVol2 = (Math.PI * Math.PI / 24) * (dEffSecM * dEffSecM * shield2 / rho) * omegaEffSqNorm * bF2 * bF2 * secCuFrac;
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

    return {
      NR: NR,
      NZ: NZ,
      gapZs: gapZs,
      priR0: priR0,
      priR1: priR1,
      secR0: secR0,
      secR1: secR1,
      Hmag: Hmag,
      Hfringe: Hfringe,
      pDens: pDens,
      cellType: cellType,
      maxH: maxH,
      maxPdens: maxPdens,
      pFringePri: pFringePri,
      pFringeSec: pFringeSec,
      pFringeTot: pFringePri + pFringeSec,
      hotspotR: hotspotR,
      hotspotZ: hotspotZ,
      lLeakPriH: isTr ? (2 * leakageEnergy) : 0
    };
  }

  // Compute harmonic-by-harmonic copper loss (DC + Dowell Skin/Proximity)
  function computeWindingLoss(wind, harmonics, isSec, tCu, interleaveDiv) {
    var rho = rhoCu(tCu);
    var rdc = rho * (wind.lcuM / Math.max(wind.acuMm2 * 1e-6, 1e-10));
    var iDc = isSec ? 0 : harmonics[0].iPriRms;
    var pDc = iDc * iDc * rdc;
    var mEff = Math.max(wind.layers / Math.max(interleaveDiv || 1, 1), 0.5);
    if (wind.isLitz) {
      // Litz wire suppresses bundle-level eddy currents; effective layer count scales weakly with sqrt(strands)
      mEff = Math.max(1, wind.layers * Math.sqrt(wind.litzStrands) * 0.24 / Math.max(interleaveDiv || 1, 1));
    }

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
      var xi = ((wind.dEffMm * 1e-3) / Math.max(delta, 1e-7)) * Math.sqrt(wind.porosity);
      var fr = dowellFactor(xi, mEff);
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
      jRms: Math.sqrt(iTotSq) / Math.max(wind.acuMm2, 1e-4),
      delta1Mm: Math.sqrt(rho / (Math.PI * Math.max(harmonics[1] ? harmonics[1].freqHz : 100e3, 1e3) * MU0)) * 1e3,
      harmBreakdown: harmBreakdown
    };
  }

  // Exact iGSE Core Loss + DC-Bias multiplier + Ferrite temperature bathtub curve (uses temp-derated bsatEff)
  function computeCoreLoss(params, core, wave, magCkt, tCore, bsatEffOverride) {
    var ve = core.ve * 1e-9; // m^3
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

    // Ferrite / core temperature factor (minimum around tOptC ~ 95°C, bounded to prevent numerical runaway)
    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var tEval = clamp(tCore || 85, 20, 220);
    var fTemp = clamp(1 + 0.00014 * Math.pow(tEval - meta.tOptC, 2), 1.0, 2.8);

    // DC bias core loss enhancement factor referenced to temperature-derated Bsat(T_core)
    var bsatUse = Math.max(bsatEffOverride || magCkt.bsat, 0.08);
    var dcRatio = Math.abs(magCkt.bDc) / bsatUse;
    var kDcBias = 1 + 0.72 * Math.pow(dcRatio, 1.85);

    var pBase = pvIgse * ve * fTemp;
    var pDcExtra = pBase * (kDcBias - 1);
    var pTotal = pBase + pDcExtra;

    return {
      pvIgseKwM3: (pvIgse * fTemp * kDcBias) / 1000,
      fTemp: fTemp,
      kDcBias: kDcBias,
      pBase: pBase,
      pDcExtra: pDcExtra,
      pTotal: pTotal
    };
  }

  // Coupled multi-node thermal model + 2D temperature field Tgrid[NZ][NR]
  function solveThermal(params, core, coreLoss, cuPri, cuSec, field2D) {
    var tAmb = typeof params.tAmb === 'number' ? params.tAmb : 45;
    var areaM2 = Math.max(core.surfaceCm2 * 1e-4, 0.0015);
    var hConv;
    if (params.coolingMode === 'natural') {
      hConv = 12.5; // W/(m^2*K) natural convection + radiation
    } else if (params.coolingMode === 'coldplate') {
      hConv = 18.0; // top air + bottom coldplate conduction path handled below
    } else {
      var vAir = clamp(params.airVelocity || 2.0, 0.2, 12.0);
      hConv = 11.0 + 13.5 * Math.pow(vAir, 0.78);
    }

    var rthConv = 1 / (hConv * areaM2);
    var rthExt = rthConv;
    if (params.coolingMode === 'coldplate') {
      var rthPad = Math.max(params.rthContact || 0.45, 0.10);
      // Planar cores have large flat bottom contact area -> even better coldplate coupling
      var planarBonus = core.shape === 'PLANAR' ? 0.65 : 1.0;
      rthExt = 1 / (1 / rthConv + 1 / (rthPad * planarBonus));
    }

    var pCore = coreLoss.pTotal;
    var pWindBase = cuPri.pTotal + (cuSec ? cuSec.pTotal : 0);
    var pFringe = field2D.pFringeTot;
    var pTot = pCore + pWindBase + pFringe;

    // Surface average rise
    var tSurf = tAmb + pTot * rthExt;

    // Internal thermal resistances from geometry
    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var rthCoreInt = (core.centerDim * 1e-3) / (4 * meta.kTherm * Math.max(core.ae * 1e-6, 5e-5));
    rthCoreInt = clamp(rthCoreInt, 0.25, 3.2);
    var rthWindInt = clamp(0.45 + 0.18 * (core.hw / 10), 0.35, 2.2);
    var rthGapSpot = clamp(1.35 + (params.nGaps === 1 ? 0.85 : 0.35), 0.8, 3.0);

    var tCoreOuter = tSurf + pCore * (rthCoreInt * 0.45);
    var tCoreCenter = tSurf + pCore * (rthCoreInt * 1.15) + pWindBase * 0.15;
    var tWindOuter = tSurf + pWindBase * (rthWindInt * 0.55);
    var tWindInner = tSurf + pWindBase * (rthWindInt * 1.05) + pFringe * rthGapSpot;
    var tSecAvg = cuSec ? (tSurf + cuSec.pTotal * rthWindInt * 0.9 + pCore * 0.25) : tWindOuter;

    var tHotspot = Math.max(tCoreCenter, tWindInner, tSecAvg);
    var hotspotName = '中心柱铁芯内部';
    if (tWindInner >= tCoreCenter && tWindInner >= tSecAvg) {
      hotspotName = pFringe > pWindBase * 0.12 ? '中心柱气隙邻近内层绕组 (边缘涡流热点)' : '内层绕组中段 (散热受限区)';
    } else if (tSecAvg > tCoreCenter) {
      hotspotName = '副边绕组中层';
    }

    // Build smooth 2D window + core boundary temperature map Tgrid[NZ][NR]
    var NR = field2D.NR, NZ = field2D.NZ;
    var Tgrid = [];
    var tMinGrid = Infinity, tMaxGrid = -Infinity;
    var baseCuAvgDens = pWindBase / Math.max(core.aw * core.mlt * 1e-3, 1); // W/cm^3 approx

    for (var iz = 0; iz < NZ; iz++) {
      var rowT = new Float64Array(NR);
      var zNorm = Math.abs((iz + 0.5) / NZ - 0.5) * 2; // 0 at axial center, 1 at top/bottom yoke
      for (var ir = 0; ir < NR; ir++) {
        var rNorm = (ir + 0.5) / NR; // 0 at center leg, 1 at outer leg
        var cType = field2D.cellType[iz][ir];
        var tBase = tCoreCenter * (1 - rNorm) + tCoreOuter * rNorm;
        var axialCool = 1 - 0.14 * zNorm * zNorm;
        var tVal;
        if (cType === 1) {
          var localSpot = field2D.maxPdens > 1e-4 ? (field2D.pDens[iz][ir] / Math.max(field2D.maxPdens, baseCuAvgDens)) : 0;
          tVal = tWindOuter + (tWindInner - tWindOuter) * (1 - rNorm * 0.65) * axialCool + localSpot * Math.min(pFringe * rthGapSpot * 0.85, 28);
        } else if (cType === 2) {
          tVal = tSecAvg * axialCool + (1 - rNorm) * 2.0;
        } else {
          tVal = tBase * axialCool - 2.5 * rNorm;
        }
        tVal = clamp(tVal, tAmb, tHotspot + 2);
        rowT[ir] = tVal;
        if (tVal < tMinGrid) tMinGrid = tVal;
        if (tVal > tMaxGrid) tMaxGrid = tVal;
      }
      Tgrid.push(rowT);
    }

    return {
      tAmb: tAmb,
      hConv: hConv,
      rthExt: rthExt,
      tSurf: tSurf,
      tCoreCenter: tCoreCenter,
      tCoreOuter: tCoreOuter,
      tWindInner: tWindInner,
      tWindOuter: tWindOuter,
      tSecAvg: tSecAvg,
      tCoreAvg: 0.5 * (tCoreCenter + tCoreOuter),
      tCuAvg: 0.5 * (tWindInner + tWindOuter),
      tHotspot: tHotspot,
      hotspotName: hotspotName,
      overTemp: tHotspot > (params.maxHotspotC || 115),
      Tgrid: Tgrid,
      tMinGrid: tMinGrid,
      tMaxGrid: Math.max(tMaxGrid, tHotspot)
    };
  }

  // Estimate realistic BOM cost (CNY) for cost-optimal vs efficiency-optimal trade-off
  function estimateBomCost(params, core, windPri, windSec, magCkt) {
    var meta = MagCat.getMaterialMeta(params.coreCat, params.coreGrade);
    var coreCost = core.unitCostCny * meta.costMult;
    var bobbinCost = core.shape === 'TOROID' ? 0.6 : (1.2 + 0.015 * core.massG);
    var cuPriCost = windPri.cuMassKg * windPri.costPerKg;
    var cuSecCost = windSec ? (windSec.cuMassKg * windSec.costPerKg) : 0;
    // Multi-segment distributed gap grinding adds modest precision-machining cost
    var gapGrindCost = (!magCkt.isDistPowder && magCkt.gapTotalMm > 0.02)
      ? (0.5 + 0.65 * Math.max(magCkt.nGaps - 1, 0) + (params.gapLocation === 'all' ? 0.6 : 0))
      : 0;
    var laborCost = 1.8 + (params.compType === 'transformer' ? 2.0 : 0) +
      (params.interleave === 'PSPSP' ? 1.8 : (params.interleave === 'PSP' ? 0.8 : 0)) +
      (windPri.wireType === 'litz' ? 1.0 : 0) +
      (windPri.wireType === 'pcb' ? 3.5 : 0);
    var totalCny = coreCost + bobbinCost + cuPriCost + cuSecCost + gapGrindCost + laborCost;

    return {
      coreCost: coreCost,
      bobbinCost: bobbinCost,
      copperCost: cuPriCost + cuSecCost,
      gapGrindCost: gapGrindCost,
      laborCost: laborCost,
      totalCny: totalCny,
      totalMassG: core.massG + (windPri.cuMassKg + (windSec ? windSec.cuMassKg : 0)) * 1000,
      volCm3: (core.outerL * core.outerW * core.outerH) / 1000
    };
  }

  // Full self-consistent electromagnetic + 2D field + thermal + Bsat(T_core) + cost solver
  function solveMagnetics(params, lightMode) {
    var core = resolveCore(params);
    var wave = buildExcitationWaveform(params, lightMode ? 64 : 128);
    var isTr = params.compType === 'transformer';

    var windPri = analyzeWindingGeom(
      core, params.turnsPri, params.wireTypePri, params.wireDimPri,
      params.wireWidthPri, params.litzStrandsPri, params.nParPri, params.insulMm
    );
    var windSec = isTr ? analyzeWindingGeom(
      core, params.turnsSec, params.wireTypeSec, params.wireDimSec,
      params.wireWidthSec, params.litzStrandsSec, params.nParSec, params.insulMm
    ) : null;

    var magCkt = solveMagneticCircuit(params, core, wave);
    var totalCuArea = windPri.totalCuAreaMm2 + (windSec ? windSec.totalCuAreaMm2 : 0);
    var ku = totalCuArea / Math.max(core.aw, 1);
    var envRadialMm = (params.gapStandoffMm || 1.5) + windPri.fillHeightMm + (windSec ? (windSec.fillHeightMm + 0.4) : 0);
    var envFillRatio = envRadialMm / Math.max(core.hw, 1);
    var fillWarn = ku > (params.maxFillFactor || 0.48) || envFillRatio > 0.96;

    // Electro-thermal + Bsat(T_core) fixed-point loop (converges in 4–5 iterations)
    var tCore = (params.tAmb || 45) + 35;
    var tCu = (params.tAmb || 45) + 40;
    var coreLoss, cuPri, cuSec, field2D, thermal, bsatInfo;
    var iters = lightMode ? 3 : 5;
    var interleaveDiv = isTr ? (params.interleave === 'PSPSP' ? 4 : (params.interleave === 'PSP' ? 2 : 1)) : 1;

    for (var it = 0; it < iters; it++) {
      bsatInfo = computeBsatAtTemp(params, tCore);
      coreLoss = computeCoreLoss(params, core, wave, magCkt, tCore, bsatInfo.bsatEff);
      cuPri = computeWindingLoss(windPri, wave.harmonics, false, tCu, interleaveDiv);
      cuSec = isTr ? computeWindingLoss(windSec, wave.harmonics, true, tCu, interleaveDiv) : null;
      field2D = solveWindowField2D(params, core, wave, magCkt, windPri, windSec, tCu);
      thermal = solveThermal(params, core, coreLoss, cuPri, cuSec, field2D);
      tCore = 0.55 * thermal.tCoreCenter + 0.45 * tCore;
      tCu = 0.55 * thermal.tCuAvg + 0.45 * tCu;
    }

    // Final conservative Bsat(T_core,center) saturation margin check
    bsatInfo = computeBsatAtTemp(params, thermal.tCoreCenter);
    magCkt.bsatRef = bsatInfo.bsatRef;
    magCkt.bsat = bsatInfo.bsatEff;
    magCkt.bsatInfo = bsatInfo;
    magCkt.satRatio = magCkt.bPk / Math.max(bsatInfo.bsatEff, 0.04);
    magCkt.satWarn = magCkt.bPk > 0.85 * bsatInfo.bsatEff;
    magCkt.satSevere = magCkt.bPk > 0.96 * bsatInfo.bsatEff;

    var pCuPriTot = cuPri.pTotal + field2D.pFringePri;
    var pCuSecTot = (cuSec ? cuSec.pTotal : 0) + field2D.pFringeSec;
    var pTot = coreLoss.pTotal + pCuPriTot + pCuSecTot;
    var cost = estimateBomCost(params, core, windPri, windSec, magCkt);

    // Reference throughput power (for component efficiency display)
    var pRefW = isTr
      ? Math.max(wave.vPkPri * 0.707 * wave.iRmsPri, 500)
      : Math.max((params.vPriExcit || 50) * Math.max(Math.abs(wave.iDc), wave.iRmsPri), 500);
    var compEffPct = clamp((1 - pTot / (pRefW + pTot)) * 100, 50, 99.99);

    var warnings = [];
    if (magCkt.satSevere) warnings.push('高温退磁/磁芯饱和 (Bpk=' + (magCkt.bPk * 1e3).toFixed(0) + 'mT ≥ Bsat(' + thermal.tCoreCenter.toFixed(0) + '°C)=' + (bsatInfo.bsatEff * 1e3).toFixed(0) + 'mT)');
    else if (magCkt.satWarn) warnings.push('磁密热裕量偏紧 (Bpk/Bsat(T)=' + (magCkt.satRatio * 100).toFixed(0) + '%)');
    if (fillWarn) warnings.push(envFillRatio > 0.96 ? ('绕组径向超窗 (' + envRadialMm.toFixed(1) + '/' + core.hw.toFixed(1) + 'mm)') : ('窗口填充率超限 (Ku=' + (ku * 100).toFixed(1) + '%)'));
    if (thermal.overTemp) warnings.push('热点温升超限 (Thot=' + thermal.tHotspot.toFixed(1) + '°C)');

    // Complete step-by-step engineering calculation log
    var calcSteps = lightMode ? null : [
      {
        title: '① 磁路磁阻、分段气隙与边缘磁通系数 (McLyman)',
        formula: 'Rc = le/(μ0·μr·Ae) ,  lg,sub = lg,tot / K ,  Ff = 1 + (lg,sub/√Ae)·ln(2·bw/lg,sub) ,  L = N² / (Rc + lg/(μ0·Ae·Ff))',
        values: [
          '磁芯 ' + core.name + ' (' + core.shape + '): Ae=' + core.ae + 'mm², Ve=' + core.ve + 'mm³, Le=' + core.le + 'mm, Aw=' + core.aw + 'mm²',
          '磁芯磁阻 Rc = ' + (magCkt.Rc / 1e6).toFixed(3) + ' MA/Wb (μeff=' + magCkt.muEff.toFixed(0) + ') · 气隙磁阻 Rg = ' + (magCkt.Rg / 1e6).toFixed(3) + ' MA/Wb',
          magCkt.isDistPowder
            ? '磁粉芯分布式微气隙 (无集中气隙边缘效应, Ff = 1.000)'
            : ('总气隙 lg = ' + magCkt.gapTotalMm.toFixed(2) + 'mm 分 ' + magCkt.nGaps + ' 段 (每段 ' + magCkt.gapSubMm.toFixed(2) + 'mm) → 边缘扩散系数 Ff = ' + magCkt.Ff.toFixed(3)),
          '核算有效感量 L = ' + (magCkt.L * 1e6).toFixed(2) + ' µH' + (isTr ? (' · 漏感 Llk ≈ ' + (field2D.lLeakPriH * 1e6).toFixed(2) + ' µH') : '')
        ]
      },
      {
        title: '② 时域磁密 B(t)、Bsat(Tcore) 温度降额与 iGSE 铁损',
        formula: 'Bsat(T) = Bsat,ref·[(Tc−T)/(Tc−Tref)]^γ ,  Pv = (1/T)·∫ ki·|dB/dt|^α·(ΔB)^(β−α) dt ,  Pcore = Ve·Pv·fT·kDC',
        values: [
          '激励频率 fs = ' + (wave.fs / 1e3).toFixed(1) + ' kHz · I_rms = ' + wave.iRmsPri.toFixed(2) + ' A · I_dc = ' + wave.iDc.toFixed(2) + ' A · ΔI = ' + wave.deltaIPri.toFixed(2) + ' A',
          '磁密摆幅 ΔB = ' + (magCkt.deltaB * 1e3).toFixed(1) + ' mT (Bac,pk = ' + (magCkt.bAcPk * 1e3).toFixed(1) + ' mT) · 直流偏置 Bdc = ' + (magCkt.bDc * 1e3).toFixed(1) + ' mT',
          '★ 温度修正饱和上限 (Tc=' + bsatInfo.tCurie + '°C): 25°C=' + (bsatInfo.bsat25 * 1e3).toFixed(0) + 'mT → 100°C=' + (bsatInfo.bsat100 * 1e3).toFixed(0) + 'mT → 当前芯温 ' + thermal.tCoreCenter.toFixed(1) + '°C 实效 Bsat(T) = ' + (bsatInfo.bsatEff * 1e3).toFixed(0) + ' mT',
          '峰值磁密 Bpk = ' + (magCkt.bPk * 1e3).toFixed(1) + ' mT / Bsat(T) ' + (bsatInfo.bsatEff * 1e3).toFixed(0) + ' mT (热态利用率 ' + (magCkt.satRatio * 100).toFixed(1) + '%)',
          '材料 ' + params.coreVendor + ' ' + params.coreGrade + ' (k=' + params.steinK + ', α=' + params.steinA + ', β=' + params.steinB + ') · fT=' + coreLoss.fTemp.toFixed(3) + ' · kDC=' + coreLoss.kDcBias.toFixed(3),
          '铁损体积密度 Pv = ' + coreLoss.pvIgseKwM3.toFixed(1) + ' kW/m³ → 基础铁损 ' + coreLoss.pBase.toFixed(2) + ' W + 直流偏置附加 ' + coreLoss.pDcExtra.toFixed(2) + ' W = ' + coreLoss.pTotal.toFixed(2) + ' W'
        ]
      },
      {
        title: '③ 谐波逐次 Dowell 趋肤/邻近效应与绕组铜损',
        formula: 'Rdc(T) = ρ(T)·N·MLT/Acu ,  δh = √(ρ/(π·h·fs·μ0)) ,  Pcu = Idc²·Rdc + Σ(Ih²·Rdc·FR,h)',
        values: [
          '原边/主绕组: ' + windPri.turns + 'T · ' + windPri.wireLabel + ' · Acu=' + windPri.acuMm2.toFixed(2) + 'mm² · 电流密度 J=' + cuPri.jRms.toFixed(2) + ' A/mm² · 窗口填充 Ku=' + (ku * 100).toFixed(1) + '%',
          '基频趋肤深度 δ1 = ' + cuPri.delta1Mm.toFixed(3) + ' mm (@ ' + tCu.toFixed(1) + '°C) · 热态 Rdc = ' + (cuPri.rdc * 1e3).toFixed(2) + ' mΩ · 综合交流系数 FR,eff = ' + cuPri.frEff.toFixed(2),
          '原边直流铜损 Pcu,DC = ' + cuPri.pDc.toFixed(2) + ' W · 谐波交流铜损 Pcu,AC = ' + cuPri.pAc.toFixed(2) + ' W',
          isTr && cuSec
            ? ('副边绕组 (' + params.interleave + ' 交错): ' + windSec.turns + 'T · ' + windSec.wireLabel + ' · J=' + cuSec.jRms.toFixed(2) + ' A/mm² · 铜损 = ' + cuSec.pTotal.toFixed(2) + ' W (FR=' + cuSec.frEff.toFixed(2) + ')')
            : '单绕组电感模式 (副边损耗 = 0 W)'
        ]
      },
      {
        title: '④ 2D 窗口气隙边缘磁场 H(r,z) 与横向涡流损耗',
        formula: 'Hfringe(r,z) = Σ (Hg/π)·atan(0.55·lg,sub/dist)·exp(−r/2.6lg,sub) ,  Pfringe = ∭ (π²·d²/24ρ)·(ω·μ0·Hfringe)² dV',
        values: [
          '气隙至内层铜线避让距离 d_standoff = ' + (params.gapStandoffMm || 1.5).toFixed(1) + ' mm · 窗口峰值磁场 |H|max = ' + (field2D.maxH / 1e3).toFixed(1) + ' kA/m',
          '气隙边缘横向涡流损耗 Pfringe = ' + field2D.pFringeTot.toFixed(2) + ' W (占比 ' + ((field2D.pFringeTot / Math.max(pTot, 1e-4)) * 100).toFixed(1) + '%)',
          magCkt.nGaps === 1 && !magCkt.isDistPowder && magCkt.gapTotalMm > 0.8
            ? '优化提示：当前为单段集中大气隙，改为 3~4 段分布气隙或增大避让距离可显著降低边缘涡流热点！'
            : '当前分布气隙/避让配置已有效抑制内层绕组边缘涡流集中。'
        ]
      },
      {
        title: '⑤ 耦合多节点热网络迭代与 BOM 成本核算',
        formula: 'Tsurf = Tamb + Ptot·Rth,ext ,  Thot = max(Tcore,center, Twind,inner + Pfringe·Rth,spot)',
        values: [
          '散热模式: ' + (params.coolingMode === 'natural' ? '自然对流' : (params.coolingMode === 'coldplate' ? '冷板导热垫底冷' : ('强制风冷 ' + params.airVelocity + ' m/s'))) +
            ' · 综合对流系数 h=' + thermal.hConv.toFixed(1) + ' W/m²K · 外部热阻 Rth,ext=' + thermal.rthExt.toFixed(2) + ' °C/W',
          '铁芯中心/外表面: ' + thermal.tCoreCenter.toFixed(1) + ' / ' + thermal.tCoreOuter.toFixed(1) + ' °C · 内/外层绕组: ' + thermal.tWindInner.toFixed(1) + ' / ' + thermal.tWindOuter.toFixed(1) + ' °C',
          '★ 最热点温度 Thot = ' + thermal.tHotspot.toFixed(1) + ' °C (温升 ΔT = ' + (thermal.tHotspot - thermal.tAmb).toFixed(1) + ' K) · 位置: ' + thermal.hotspotName,
          '预估单颗 BOM 成本: ¥' + cost.totalCny.toFixed(2) + ' (磁芯 ¥' + cost.coreCost.toFixed(1) + ' + 铜线 ¥' + cost.copperCost.toFixed(1) + ' + 骨架/磨气隙/人工 ¥' + (cost.bobbinCost + cost.gapGrindCost + cost.laborCost).toFixed(1) + ') · 总重 ' + cost.totalMassG.toFixed(0) + ' g'
        ]
      }
    ];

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
      thermal: thermal,
      cost: cost,
      ku: ku,
      envRadialMm: envRadialMm,
      envFillRatio: envFillRatio,
      fillWarn: fillWarn,
      pTot: pTot,
      pCuPriTot: pCuPriTot,
      pCuSecTot: pCuSecTot,
      compEffPct: compEffPct,
      warnings: warnings,
      calcSteps: calcSteps,
      buckets: {
        coreBase: coreLoss.pBase,
        coreDc: coreLoss.pDcExtra,
        priDc: cuPri.pDc,
        priAc: cuPri.pAc,
        fringe: field2D.pFringeTot,
        secCu: cuSec ? cuSec.pTotal : 0
      }
    };
  }

  // Multi-Objective Magnetics Optimizer: finds Efficiency-Optimal, Cost-Optimal & Balanced Pareto Designs
  function runMagneticsOptimization(baseParams) {
    var cores = MagCat.getAllCores ? MagCat.getAllCores() : MagCat.CORE_CATALOG;
    var isTr = baseParams.compType === 'transformer';
    var wave = buildExcitationWaveform(baseParams, 64);

    // Candidate materials (standard cost-effective ferrite, premium low-loss ferrite, and powder core for inductors)
    var matList = [
      { cat: 'ferrite', vendor: '东磁', grade: 'DMR44', k: 34.0, alpha: 1.38, beta: 2.62, bsat: 0.39 },
      { cat: 'ferrite', vendor: '东磁', grade: 'DMR95', k: 24.5, alpha: 1.42, beta: 2.68, bsat: 0.41 },
      { cat: 'ferrite', vendor: '东磁', grade: 'DMR96A', k: 19.8, alpha: 1.44, beta: 2.70, bsat: 0.42 }
    ];
    if (!isTr) {
      matList.push({ cat: 'powder', vendor: '铂科', grade: 'NPV-60', k: 68.0, alpha: 1.32, beta: 2.20, bsat: 1.05 });
    }

    var maxT = baseParams.maxHotspotC || 115;
    var maxKu = baseParams.maxFillFactor || 0.48;
    var ratioTr = isTr ? Math.max((baseParams.turnsSec || 16) / Math.max(baseParams.turnsPri || 4, 1), 0.25) : 1;
    var allCands = [];

    for (var ci = 0; ci < cores.length; ci++) {
      var core = cores[ci];
      var isToroid = core.shape === 'TOROID';
      var isPlanar = core.shape === 'PLANAR';

      for (var mi = 0; mi < matList.length; mi++) {
        var mat = matList[mi];
        if (isToroid && mat.cat !== 'powder') continue;
        if (!isToroid && mat.cat === 'powder') continue;

        var aeM2 = core.ae * 1e-6;
        var bWork = 0.72 * mat.bsat;
        var nMin;
        if (isTr) {
          var vSecHalf = Math.max(wave.vPkPri, 20) / (4 * wave.fs);
          nMin = Math.max(2, Math.ceil(vSecHalf / (aeM2 * 0.55 * mat.bsat)));
        } else if (mat.cat === 'powder') {
          // Powder core has fixed distributed permeability: solve turns directly to hit targetL under DC bias
          var muP = MagCat.getMaterialMeta(mat.cat, mat.grade).muR || 60;
          var leM = core.le * 1e-3;
          var nPow = Math.max(2, Math.round(Math.sqrt((Math.max(baseParams.targetL, 0.5e-6) * leM) / (MU0 * (muP * 0.78) * aeM2))));
          nMin = clamp(nPow, 2, 48);
        } else {
          nMin = Math.max(2, Math.ceil((Math.max(baseParams.targetL, 0.5e-6) * wave.iPkPri) / (aeM2 * bWork)));
        }
        var nList = mat.cat === 'powder' ? [nMin, Math.min(nMin + 2, 48)] : [nMin, Math.max(nMin + 1, Math.round(nMin * 1.25))];
        var wireList = isPlanar ? ['foil', 'flat'] : (wave.iAcRmsPri > 12 ? ['litz', 'flat'] : ['flat', 'round', 'litz']);
        var gapSegList = (mat.cat === 'powder' || isTr) ? [1] : [1, 4];

        for (var ni = 0; ni < nList.length; ni++) {
          var Np = clamp(nList[ni], 2, 40);
          var Ns = isTr ? Math.max(2, Math.round(Np * ratioTr)) : baseParams.turnsSec;

          for (var wi = 0; wi < wireList.length; wi++) {
            var wType = wireList[wi];
            // Auto-size wire cross-section for target ~40% window fill (shared P/S for transformer)
            var availAw = core.aw * (isTr ? 0.20 : 0.42);
            var targetAcu = clamp(availAw / Np, 0.8, 35);
            var wDim = 1.0, wWid = Math.min(core.bw * 0.84, 12), litzN = 300;
            if (wType === 'round') {
              wDim = clamp(Math.sqrt((4 / Math.PI) * targetAcu), 0.5, 2.8);
            } else if (wType === 'litz') {
              wDim = wave.fs >= 90e3 ? 0.08 : 0.10;
              litzN = clamp(Math.round(targetAcu / (Math.PI * wDim * wDim / 4)), 60, 1400);
            } else if (wType === 'flat') {
              wWid = clamp(core.bw * 0.82 / Math.max(Math.ceil(Np / 2), 1), 2.5, core.bw * 0.85);
              wDim = clamp(targetAcu / wWid, 0.35, 2.2);
            } else if (wType === 'foil') {
              wWid = clamp(core.bw * 0.86, 3.0, core.bw - 1.2);
              wDim = clamp(targetAcu / wWid, 0.15, 0.9);
            }

            for (var gi = 0; gi < gapSegList.length; gi++) {
              var pTest = JSON.parse(JSON.stringify(baseParams));
              pTest.coreId = core.id;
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
              pTest.wireDimPri = Number(wDim.toFixed(2));
              pTest.wireWidthPri = Number(wWid.toFixed(1));
              pTest.litzStrandsPri = litzN;
              pTest.nParPri = 1;
              pTest.autoGap = !isTr && mat.cat !== 'powder';
              pTest.nGaps = gapSegList[gi];
              pTest.gapStandoffMm = gapSegList[gi] >= 4 ? 1.8 : 1.5;

              if (isTr) {
                var secAcu = clamp((core.aw * 0.20) / Ns, 0.5, 20);
                pTest.wireTypeSec = 'litz';
                pTest.wireDimSec = 0.10;
                pTest.litzStrandsSec = clamp(Math.round(secAcu / (Math.PI * 0.01 / 4)), 60, 800);
                pTest.interleave = (wType === 'foil' || wType === 'litz') ? 'PSP' : 'PS';
              }

              var sol = solveMagnetics(pTest, true);
              var lOk = isTr || (Math.abs(sol.magCkt.L - baseParams.targetL) / Math.max(baseParams.targetL, 1e-7) <= 0.22);
              var feasible = lOk && !sol.magCkt.satWarn && sol.ku <= maxKu * 1.05 && sol.thermal.tHotspot <= maxT;
              allCands.push({
                params: pTest,
                sol: sol,
                feasible: feasible,
                pTot: sol.pTot,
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

    var pool = allCands.filter(function (c) { return c.feasible; });
    if (pool.length < 3) {
      // Relax softly if operating point is extreme, penalizing constraint violations
      allCands.sort(function (a, b) {
        var pa = a.pTot + (a.sol.magCkt.satWarn ? 40 : 0) + (a.tHot > maxT ? (a.tHot - maxT) * 2 : 0) + (a.sol.ku > maxKu ? 30 : 0);
        var pb = b.pTot + (b.sol.magCkt.satWarn ? 40 : 0) + (b.tHot > maxT ? (b.tHot - maxT) * 2 : 0) + (b.sol.ku > maxKu ? 30 : 0);
        return pa - pb;
      });
      pool = allCands.slice(0, Math.min(20, allCands.length));
    }

    // 1. Efficiency Optimal (minimum total loss)
    var byEff = pool.slice().sort(function (a, b) { return a.pTot - b.pTot; });
    var effOpt = byEff[0];

    // 2. Cost Optimal (minimum BOM cost among feasible designs)
    var byCost = pool.slice().sort(function (a, b) { return a.costCny - b.costCny; });
    var costOpt = byCost[0];

    // 3. Balanced Pareto Knee (normalized Loss + Cost + Volume)
    var minP = effOpt.pTot, maxP = Math.max(byEff[byEff.length - 1].pTot, minP + 0.5);
    var minC = costOpt.costCny, maxC = Math.max(byCost[byCost.length - 1].costCny, minC + 1);
    var minV = Infinity, maxV = 1;
    for (var i = 0; i < pool.length; i++) {
      if (pool[i].volCm3 < minV) minV = pool[i].volCm3;
      if (pool[i].volCm3 > maxV) maxV = pool[i].volCm3;
    }
    var balSorted = pool.slice().sort(function (a, b) {
      var sa = 0.50 * ((a.pTot - minP) / (maxP - minP)) + 0.35 * ((a.costCny - minC) / (maxC - minC)) + 0.15 * ((a.volCm3 - minV) / Math.max(maxV - minV, 1));
      var sb = 0.50 * ((b.pTot - minP) / (maxP - minP)) + 0.35 * ((b.costCny - minC) / (maxC - minC)) + 0.15 * ((b.volCm3 - minV) / Math.max(maxV - minV, 1));
      return sa - sb;
    });
    var balOpt = balSorted[0];

    // Extract non-dominated Pareto front (Cost vs Loss)
    var pareto = [];
    var costAsc = pool.slice().sort(function (a, b) { return a.costCny - b.costCny; });
    var bestLossSoFar = Infinity;
    for (i = 0; i < costAsc.length; i++) {
      if (costAsc[i].pTot < bestLossSoFar - 0.02) {
        bestLossSoFar = costAsc[i].pTot;
        pareto.push(costAsc[i]);
      }
    }

    // Build diverse Top-8 table (always lead with Eff-Opt, Cost-Opt, Balanced)
    var top8 = [];
    var seen = {};
    function pushUnique(item, tag) {
      if (!item) return;
      var sig = item.params.coreId + '_' + item.params.coreGrade + '_' + item.params.wireTypePri + '_' + item.params.nGaps + '_' + item.params.turnsPri;
      if (seen[sig]) {
        if (tag && seen[sig].tags.indexOf(tag) < 0) seen[sig].tags.push(tag);
        return;
      }
      var entry = { item: item, tags: tag ? [tag] : [] };
      seen[sig] = entry;
      top8.push(entry);
    }
    pushUnique(effOpt, '🏆 效率最优');
    pushUnique(costOpt, '💰 成本最优');
    pushUnique(balOpt, '⚖️ 综合最优');
    for (i = 0; i < pareto.length && top8.length < 8; i++) pushUnique(pareto[i], 'Pareto');
    for (i = 0; i < balSorted.length && top8.length < 8; i++) pushUnique(balSorted[i], '');

    // Upgrade top-8 recommended designs to full 128-point high precision so cards match applied 3D KPIs exactly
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
      effOpt: effOpt,
      costOpt: costOpt,
      balOpt: balOpt,
      pareto: pareto,
      pool: pool,
      top8: top8
    };
  }

  DABCyclo.MagPhysics = {
    resolveCore: resolveCore,
    computeBsatAtTemp: computeBsatAtTemp,
    buildExcitationWaveform: buildExcitationWaveform,
    solveMagnetics: solveMagnetics,
    runMagneticsOptimization: runMagneticsOptimization
  };
})(window);
