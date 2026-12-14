(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  var STATE_CODES = {
    OFF_BLOCK: 0,
    FWD_ON: 1,
    REV_SYNC: 2,
    BODY_DIODE: 3,
    ON_ZERO: 4
  };

  var ALL_SWITCH_NAMES = [
    'S1', 'S2', 'S3', 'S4',
    'Q1a', 'Q1b', 'Q2a', 'Q2b',
    'Q3a', 'Q3b', 'Q4a', 'Q4b'
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function wrap01(x) {
    var r = x % 1;
    return r < 0 ? r + 1 : r;
  }

  function inInterval(tau, start, width) {
    if (width <= 0) return false;
    if (width >= 1) return true;
    var s = wrap01(start);
    var e = s + width;
    if (e <= 1) {
      return tau >= s && tau < e;
    }
    return tau >= s || tau < (e - 1);
  }

  function getLegStarts(d1, d2, dPhi) {
    var sA = 0;
    var sB_S3 = wrap01(0.5 + 0.5 * d1);
    var tauC1 = 0.25 * (1 + d1);
    var tauC2 = tauC1 + 0.5 * dPhi;
    var sVc = wrap01(tauC2 - 0.25 * (1 + d2));
    var sVdLow = wrap01(tauC2 - 0.25 * (1 - d2));
    var sVdHigh = wrap01(sVdLow + 0.5);
    return {
      sA: sA,
      sB_S3: sB_S3,
      sVc: sVc,
      sVdLow: sVdLow,
      sVdHigh: sVdHigh,
      tauC1: tauC1,
      tauC2: wrap01(tauC2)
    };
  }

  function getTankConstants(params, fsOverride) {
    var fsUsed = Math.max(fsOverride || params.fs || 100e3, 10e3);
    var lr = Math.max(params.lr || 40e-6, 0.5e-6);
    var cr = Math.max(params.cr || 100e-9, 1e-9);
    var n = Math.max(params.n || 1, 0.1);
    var mag = params.mag || {};
    var rEq = (mag.rLr || 0.02) + (mag.esrCr || 0.012) + (mag.rTrs || 0.015) + (mag.rTrp || 0.022) / (n * n);
    var rDamp = Math.max(rEq, 0.04); // guarantee invertible (I - Phi) even right at fr
    var w0 = 1 / Math.sqrt(lr * cr);
    var fr = w0 / (2 * Math.PI);
    var zr = Math.sqrt(lr / cr);
    var fn = fsUsed / fr;
    var alpha = rDamp / (2 * lr);
    var disc = w0 * w0 - alpha * alpha;
    var underdamped = disc > 1;
    var wd = underdamped ? Math.sqrt(disc) : Math.sqrt(Math.max(alpha * alpha - w0 * w0, 1));
    return {
      fsUsed: fsUsed,
      lr: lr,
      cr: cr,
      rDamp: rDamp,
      w0: w0,
      fr: fr,
      zr: zr,
      fn: fn,
      alpha: alpha,
      wd: wd,
      underdamped: underdamped
    };
  }

  // Exact analytical step for 2nd-order series RLC driven by constant u = vab/n - vcd
  function stepRLC(i0, v0, u, dt, tc) {
    if (dt <= 0) return [i0, v0];
    var dv0 = v0 - u;
    var e = Math.exp(-tc.alpha * dt);
    if (tc.underdamped) {
      var c = Math.cos(tc.wd * dt);
      var s = Math.sin(tc.wd * dt);
      var i1 = e * (i0 * (c - (tc.alpha / tc.wd) * s) - (dv0 / (tc.wd * tc.lr)) * s);
      var v1 = u + e * (dv0 * (c + (tc.alpha / tc.wd) * s) + (i0 / (tc.wd * tc.cr)) * s);
      return [i1, v1];
    } else {
      // Overdamped fallback
      var ch = Math.cosh(tc.wd * dt);
      var sh = Math.sinh(tc.wd * dt);
      var iO = e * (i0 * (ch - (tc.alpha / tc.wd) * sh) - (dv0 / (tc.wd * tc.lr)) * sh);
      var vO = u + e * (dv0 * (ch + (tc.alpha / tc.wd) * sh) + (i0 / (tc.wd * tc.cr)) * sh);
      return [iO, vO];
    }
  }

  // Solve periodic steady-state (ir(0), vcr(0)) for piecewise constant segments [{dt, u}]
  function solvePeriodicRLC(segments, tc) {
    function runPass(iInit, vInit, useU) {
      var ii = iInit, vv = vInit;
      for (var k = 0; k < segments.length; k++) {
        var res = stepRLC(ii, vv, useU ? segments[k].u : 0, segments[k].dt, tc);
        ii = res[0];
        vv = res[1];
      }
      return [ii, vv];
    }

    var b = runPass(0, 0, true);
    var col1 = runPass(1, 0, false);
    var col2 = runPass(0, 1, false);

    var a11 = 1 - col1[0];
    var a12 = -col2[0];
    var a21 = -col1[1];
    var a22 = 1 - col2[1];
    var det = a11 * a22 - a12 * a21;
    if (Math.abs(det) < 1e-12) {
      return [0, 0];
    }
    var iStar = (a22 * b[0] - a12 * b[1]) / det;
    var vStar = (-a21 * b[0] + a11 * b[1]) / det;
    return [iStar, vStar];
  }

  // Exact analytical ideal resonant DAB power via sorted breakpoints
  function computeIdealPower(params, vacAbs, d1, d2, dPhi, fsOverride) {
    if (vacAbs < 0.05 || params.vdc < 1) return 0;
    var tc = getTankConstants(params, fsOverride);
    var fsUsed = tc.fsUsed;
    var st = getLegStarts(d1, d2, dPhi);
    var bps = [0, 1];
    function addBp(x) {
      var w = wrap01(x);
      bps.push(w);
      bps.push(wrap01(w + 0.5));
    }
    addBp(st.sA);
    addBp(st.sB_S3);
    addBp(st.sVc);
    addBp(st.sVdHigh);
    bps.sort(function (a, b) { return a - b; });

    var pts = [bps[0]];
    for (var i = 1; i < bps.length; i++) {
      if (bps[i] - pts[pts.length - 1] > 1e-11) pts.push(bps[i]);
    }
    if (pts[pts.length - 1] < 1 - 1e-11) pts.push(1);

    var Ts = 1 / fsUsed;
    var segs = [];
    for (var k = 0; k < pts.length - 1; k++) {
      var mid = 0.5 * (pts[k] + pts[k + 1]);
      var dt = (pts[k + 1] - pts[k]) * Ts;
      var va = inInterval(mid, st.sA, 0.5) ? 1 : 0;
      var vb = inInterval(mid, st.sB_S3, 0.5) ? 1 : 0;
      var vc = inInterval(mid, st.sVc, 0.5) ? 1 : 0;
      var vd = inInterval(mid, st.sVdHigh, 0.5) ? 1 : 0;
      var vab = (va - vb) * params.vdc;
      var vcd = (vc - vd) * vacAbs;
      segs.push({ dt: dt, u: vab / params.n - vcd, vcd: vcd });
    }

    var x0 = solvePeriodicRLC(segs, tc);
    var ii = x0[0], vv = x0[1];
    var energy = 0;
    for (k = 0; k < segs.length; k++) {
      var next = stepRLC(ii, vv, segs[k].u, segs[k].dt, tc);
      energy += segs[k].vcd * tc.cr * (next[1] - vv);
      ii = next[0];
      vv = next[1];
    }
    return energy * fsUsed;
  }

  function solveOuterDPhi(params, vacSafe, pTarget, d1, d2, fsUsed) {
    if (vacSafe <= 0.5 && Math.abs(pTarget) < 1e-3) {
      return { dPhi: 0, powerLimited: false, achievedP: 0 };
    }
    if (Math.abs(pTarget) < 1e-3) {
      return { dPhi: 0, powerLimited: false, achievedP: 0 };
    }
    var gridN = 16;
    var gridD = [];
    var gridP = [];
    var bestExtD = 0, bestExtP = 0;
    for (var gi = 0; gi <= gridN; gi++) {
      var dg = -0.5 + gi / gridN;
      var pg = computeIdealPower(params, vacSafe, d1, d2, dg, fsUsed);
      gridD.push(dg);
      gridP.push(pg);
      if (pTarget >= 0 && pg > bestExtP) { bestExtP = pg; bestExtD = dg; }
      if (pTarget < 0 && pg < bestExtP) { bestExtP = pg; bestExtD = dg; }
    }

    var foundBracket = false;
    var bLo = 0, bHi = 0, bMidDist = 99;
    for (gi = 0; gi < gridN; gi++) {
      var pA = gridP[gi] - pTarget;
      var pB = gridP[gi + 1] - pTarget;
      if ((pA <= 0 && pB >= 0) || (pA >= 0 && pB <= 0)) {
        var midDist = Math.abs(0.5 * (gridD[gi] + gridD[gi + 1]));
        if (!foundBracket || midDist < bMidDist) {
          foundBracket = true;
          bLo = gridD[gi];
          bHi = gridD[gi + 1];
          bMidDist = midDist;
        }
      }
    }

    if (foundBracket) {
      var fLo = computeIdealPower(params, vacSafe, d1, d2, bLo, fsUsed) - pTarget;
      var lo = bLo, hi = bHi;
      for (var it = 0; it < 20; it++) {
        var mid = 0.5 * (lo + hi);
        var fMid = computeIdealPower(params, vacSafe, d1, d2, mid, fsUsed) - pTarget;
        if ((fLo <= 0 && fMid <= 0) || (fLo >= 0 && fMid >= 0)) {
          lo = mid; fLo = fMid;
        } else {
          hi = mid;
        }
      }
      return { dPhi: 0.5 * (lo + hi), powerLimited: false, achievedP: pTarget };
    }
    return {
      dPhi: bestExtD,
      powerLimited: Math.abs(pTarget) > Math.abs(bestExtP) * 1.01,
      achievedP: bestExtP
    };
  }

  function getAngleBase(params, thetaDeg) {
    if (thetaDeg === null || thetaDeg === undefined) {
      var vacF = (typeof params.vacInst === 'number') ? params.vacInst : (Math.SQRT2 * params.vacRms);
      var vacAbsF = Math.abs(vacF);
      var vacSafeF = Math.max(vacAbsF, 0.5);
      var signVacF = vacF >= 0 ? 1 : -1;
      var pMagF = (typeof params.pInst === 'number') ? Math.max(0, params.pInst) : params.pOut;
      var pTargetF = params.dir * pMagF;
      var iacInstF = vacAbsF > 0.2 ? (pTargetF / vacF) : 0;
      var MF = (params.n * vacSafeF) / Math.max(params.vdc, 1);
      var ratioSin = clamp(vacF / Math.max(Math.SQRT2 * params.vacRms, 1), -1, 1);
      var eqTheta = Math.asin(ratioSin) * 180 / Math.PI;
      if (eqTheta < 0) eqTheta += 360;
      return {
        thetaDeg: eqTheta,
        isFrozen: true,
        vac: vacF,
        vacAbs: vacAbsF,
        vacSafe: vacSafeF,
        signVac: signVacF,
        pTarget: pTargetF,
        iacInst: iacInstF,
        M: MF
      };
    }

    var rad = thetaDeg * Math.PI / 180;
    var vac = Math.SQRT2 * params.vacRms * Math.sin(rad);
    var vacAbs = Math.abs(vac);
    var vacSafe = Math.max(vacAbs, 0.5);
    var signVac = vac >= 0 ? 1 : -1;

    var phiRad = (params.phiDeg || 0) * Math.PI / 180;
    var cosPhi = Math.cos(phiRad);
    if (Math.abs(cosPhi) < 0.05) cosPhi = 0.05;

    var pTarget = params.dir * params.pOut * (cosPhi - Math.cos(2 * rad - phiRad)) / cosPhi;
    var iacInst = vacAbs > 0.2 ? (pTarget / vac) : 0;
    var M = (params.n * vacSafe) / Math.max(params.vdc, 1);

    return {
      thetaDeg: thetaDeg,
      isFrozen: false,
      vac: vac,
      vacAbs: vacAbs,
      vacSafe: vacSafe,
      signVac: signVac,
      pTarget: pTarget,
      iacInst: iacInst,
      M: M
    };
  }

  function computeModulationAtAngle(params, thetaDeg) {
    var base = getAngleBase(params, thetaDeg);
    var d1 = 0, d2 = 0;
    var dPhi = params.dPhi || 0;
    var fsUsed = params.fs;
    var powerLimited = false;
    var isManual = params.optMode === 'manual' || params.ctrlMode === 'manual';

    if (!isManual) {
      if (params.modMode === 'SPS') {
        d1 = 0; d2 = 0;
      } else if (params.modMode === 'EPS') {
        d1 = params.autoOptInner ? (base.M < 1 ? clamp(1 - base.M, 0, 0.85) : 0) : clamp(params.d1 || 0, 0, 0.85);
        d2 = 0;
      } else if (params.modMode === 'DPS') {
        var dOpt = params.autoOptInner ? clamp(0.5 * (1 - Math.min(base.M, 1 / Math.max(base.M, 0.05))), 0, 0.45) : clamp(params.d1 || 0, 0, 0.85);
        d1 = dOpt; d2 = dOpt;
      } else if (params.modMode === 'TPS') {
        d1 = params.autoOptInner ? (base.M < 1 ? clamp(1 - base.M, 0, 0.85) : 0) : clamp(params.d1 || 0, 0, 0.85);
        d2 = params.autoOptInner ? (base.M > 1 ? clamp(1 - 1 / base.M, 0, 0.85) : 0) : clamp(params.d2 || 0, 0, 0.85);
      }

      if (base.vacAbs < 0.5 || Math.abs(base.pTarget) < 1e-3) {
        dPhi = 0;
      } else {
        var sol = solveOuterDPhi(params, base.vacSafe, base.pTarget, d1, d2, fsUsed);
        dPhi = sol.dPhi;
        powerLimited = sol.powerLimited;
      }
    } else {
      if (params.modMode === 'SPS') { d1 = 0; d2 = 0; }
      else if (params.modMode === 'EPS') { d1 = clamp(params.d1 || 0, 0, 0.9); d2 = 0; }
      else if (params.modMode === 'DPS') { d1 = clamp(params.d1 || 0, 0, 0.9); d2 = d1; }
      else { d1 = clamp(params.d1 || 0, 0, 0.9); d2 = clamp(params.d2 || 0, 0, 0.9); }
      dPhi = clamp(params.dPhi || 0, -0.5, 0.5);
    }

    base.d1 = d1;
    base.d2 = d2;
    base.dPhi = dPhi;
    base.fsUsed = fsUsed;
    base.powerLimited = powerLimited;
    return base;
  }

  function classifyMos(gateOn, iDrain) {
    if (gateOn) {
      if (Math.abs(iDrain) < 0.05) return { state: STATE_CODES.ON_ZERO, iCh: 0, iDiode: 0 };
      if (iDrain > 0) return { state: STATE_CODES.FWD_ON, iCh: iDrain, iDiode: 0 };
      return { state: STATE_CODES.REV_SYNC, iCh: iDrain, iDiode: 0 };
    }
    if (iDrain < -0.05) return { state: STATE_CODES.BODY_DIODE, iCh: 0, iDiode: -iDrain };
    return { state: STATE_CODES.OFF_BLOCK, iCh: 0, iDiode: 0 };
  }

  // Solve full HF switching cycle with secondary Lr-Cr resonant tank and direction-dependent Lm
  function solveSwitchingCycle(params, thetaDeg, N, overrideMod) {
    N = N || 800;
    var mod;
    if (overrideMod) {
      var base = getAngleBase(params, thetaDeg);
      base.d1 = overrideMod.d1;
      base.d2 = overrideMod.d2;
      base.dPhi = overrideMod.dPhi;
      base.fsUsed = overrideMod.fsUsed || params.fs;
      base.powerLimited = !!overrideMod.powerLimited;
      mod = base;
    } else if (params.optMode === 'max_eff' || params.optMode === 'min_rms' || params.optMode === 'max_zvs') {
      mod = optimizeAtAngle(params, thetaDeg);
    } else {
      mod = computeModulationAtAngle(params, thetaDeg);
    }

    var fsUsed = mod.fsUsed || params.fs;
    var tc = getTankConstants(params, fsUsed);
    var st = getLegStarts(mod.d1, mod.d2, mod.dPhi);

    var Ts = 1 / fsUsed;
    var dt = Ts / N;
    var deltaD = clamp(params.td * fsUsed, 0.001, 0.14);
    var vdc = params.vdc;
    var vac = mod.vac;
    var vacAbs = mod.vacAbs;
    var signVac = mod.signVac;
    var n = params.n;
    var lmPri = Math.max(params.lm || 600e-6, 1e-5);
    var lmSec = lmPri / (n * n);
    var vfP = params.priDev.vf;
    var vfS = params.secDev.vf;
    var isAdaptive = params.commMode === 'adaptive';

    var sQ1 = signVac >= 0 ? st.sVc : wrap01(st.sVc + 0.5);
    var sQ2 = wrap01(sQ1 + 0.5);
    var sQ3 = signVac >= 0 ? st.sVdHigh : st.sVdLow;
    var sQ4 = wrap01(sQ3 + 0.5);

    var widthActive = Math.max(0.5 - deltaD, 0.02);
    var g = {};
    for (var sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      g[ALL_SWITCH_NAMES[sIdx]] = new Uint8Array(N);
    }

    var gQ1Base = new Uint8Array(N);
    var gQ2Base = new Uint8Array(N);
    var gQ3Base = new Uint8Array(N);
    var gQ4Base = new Uint8Array(N);

    var sS1Start = wrap01(st.sA + deltaD);
    var sS2Start = wrap01(st.sA + 0.5 + deltaD);
    var sS3Start = wrap01(st.sB_S3 + deltaD);
    var sS4Start = wrap01(st.sB_S3 + 0.5 + deltaD);

    var sQ1Start = wrap01(sQ1 + deltaD);
    var sQ2Start = wrap01(sQ2 + deltaD);
    var sQ3Start = wrap01(sQ3 + deltaD);
    var sQ4Start = wrap01(sQ4 + deltaD);

    var tauArr = new Float64Array(N);
    for (var j = 0; j < N; j++) {
      var tau = (j + 0.5) / N;
      tauArr[j] = tau;
      g.S1[j] = inInterval(tau, sS1Start, widthActive) ? 1 : 0;
      g.S2[j] = inInterval(tau, sS2Start, widthActive) ? 1 : 0;
      g.S3[j] = inInterval(tau, sS3Start, widthActive) ? 1 : 0;
      g.S4[j] = inInterval(tau, sS4Start, widthActive) ? 1 : 0;

      gQ1Base[j] = inInterval(tau, sQ1Start, widthActive) ? 1 : 0;
      gQ2Base[j] = inInterval(tau, sQ2Start, widthActive) ? 1 : 0;
      gQ3Base[j] = inInterval(tau, sQ3Start, widthActive) ? 1 : 0;
      gQ4Base[j] = inInterval(tau, sQ4Start, widthActive) ? 1 : 0;
    }

    var vaArr = new Float64Array(N);
    var vbArr = new Float64Array(N);
    var vcArr = new Float64Array(N);
    var vdArr = new Float64Array(N);
    var vabArr = new Float64Array(N);
    var vcdArr = new Float64Array(N);
    var vcrArr = new Float64Array(N);
    var irArr = new Float64Array(N);   // Secondary resonant current
    var ipArr = new Float64Array(N);   // Primary bridge current = ir/n + imp
    var impArr = new Float64Array(N);  // Primary-referred magnetizing current
    var imsArr = new Float64Array(N);  // Secondary-referred magnetizing current = n * imp
    var itrpArr = new Float64Array(N); // Transformer primary winding current
    var itrsArr = new Float64Array(N); // Transformer secondary winding current
    var idcArr = new Float64Array(N);
    var icycArr = new Float64Array(N);

    var segs = new Array(N);
    for (j = 0; j < N; j++) segs[j] = { dt: dt, u: 0 };

    // 3 periodic steady-state passes: Pass 0 uses ideal midpoint clamping; Pass 1-2 refine dead-time clamping
    for (var pass = 0; pass < 3; pass++) {
      for (j = 0; j < N; j++) {
        var ipGuess = pass === 0 ? 0 : ipArr[j];
        var irGuess = pass === 0 ? 0 : irArr[j];

        var va, vb, vc, vd;
        if (g.S1[j] && !g.S2[j]) va = vdc;
        else if (g.S2[j] && !g.S1[j]) va = 0;
        else va = pass === 0 ? 0.5 * vdc : ((ipGuess >= 0) ? -vfP : (vdc + vfP));

        if (g.S3[j] && !g.S4[j]) vb = vdc;
        else if (g.S4[j] && !g.S3[j]) vb = 0;
        else vb = pass === 0 ? 0.5 * vdc : ((ipGuess >= 0) ? (vdc + vfP) : -vfP);

        if (gQ1Base[j] && !gQ2Base[j]) vc = vac;
        else if (gQ2Base[j] && !gQ1Base[j]) vc = 0;
        else vc = pass === 0 ? 0.5 * vac : (signVac >= 0 ? ((irGuess >= 0) ? (vac + vfS) : -vfS) : ((irGuess >= 0) ? vfS : (vac - vfS)));

        if (gQ3Base[j] && !gQ4Base[j]) vd = vac;
        else if (gQ4Base[j] && !gQ3Base[j]) vd = 0;
        else vd = pass === 0 ? 0.5 * vac : (signVac >= 0 ? ((irGuess >= 0) ? -vfS : (vac + vfS)) : ((irGuess >= 0) ? (vac - vfS) : vfS));

        vaArr[j] = va;
        vbArr[j] = vb;
        vcArr[j] = vc;
        vdArr[j] = vd;
        vabArr[j] = va - vb;
        vcdArr[j] = vc - vd;
        segs[j].u = vabArr[j] / n - vcdArr[j];
      }

      // Exact periodic RLC steady state for (ir, vCr)
      var x0 = solvePeriodicRLC(segs, tc);
      var irCur = x0[0];
      var vcrCur = x0[1];

      // Integrate zero-mean magnetizing current over period
      var impCur = 0;
      var sumImp = 0;
      for (j = 0; j < N; j++) {
        irArr[j] = irCur;
        vcrArr[j] = vcrCur;
        impArr[j] = impCur;
        sumImp += impCur;

        var nxt = stepRLC(irCur, vcrCur, segs[j].u, dt, tc);
        irCur = nxt[0];
        vcrCur = nxt[1];
        impCur += (vabArr[j] / lmPri) * dt;
      }
      var meanImp = sumImp / N;
      for (j = 0; j < N; j++) {
        impArr[j] -= meanImp;
        imsArr[j] = n * impArr[j];
        ipArr[j] = irArr[j] / n + impArr[j];
        if (params.dir >= 0) {
          // DC -> AC: Lm on primary side
          itrpArr[j] = irArr[j] / n;
          itrsArr[j] = irArr[j];
        } else {
          // AC -> DC: Lm on secondary side
          itrpArr[j] = ipArr[j];
          itrsArr[j] = irArr[j] + imsArr[j];
        }
      }
    }

    // Build secondary 8-MOSFET gates (Q1a..Q4b)
    for (j = 0; j < N; j++) {
      if (isAdaptive) {
        if (signVac >= 0) {
          g.Q1a[j] = gQ1Base[j]; g.Q1b[j] = 1;
          g.Q2a[j] = gQ2Base[j]; g.Q2b[j] = 1;
          g.Q3a[j] = gQ3Base[j]; g.Q3b[j] = 1;
          g.Q4a[j] = gQ4Base[j]; g.Q4b[j] = 1;
        } else {
          g.Q1a[j] = 1; g.Q1b[j] = gQ1Base[j];
          g.Q2a[j] = 1; g.Q2b[j] = gQ2Base[j];
          g.Q3a[j] = 1; g.Q3b[j] = gQ3Base[j];
          g.Q4a[j] = 1; g.Q4b[j] = gQ4Base[j];
        }
      } else {
        var iRj = irArr[j];
        var legCDt = !gQ1Base[j] && !gQ2Base[j];
        var legDDt = !gQ3Base[j] && !gQ4Base[j];
        if (signVac >= 0) {
          g.Q1a[j] = gQ1Base[j];
          g.Q2a[j] = gQ2Base[j];
          g.Q1b[j] = gQ1Base[j] || (legCDt && iRj >= 0) ? 1 : 0;
          g.Q2b[j] = gQ2Base[j] || (legCDt && iRj < 0) ? 1 : 0;
          g.Q3a[j] = gQ3Base[j];
          g.Q4a[j] = gQ4Base[j];
          g.Q3b[j] = gQ3Base[j] || (legDDt && iRj < 0) ? 1 : 0;
          g.Q4b[j] = gQ4Base[j] || (legDDt && iRj >= 0) ? 1 : 0;
        } else {
          g.Q1b[j] = gQ1Base[j];
          g.Q2b[j] = gQ2Base[j];
          g.Q1a[j] = gQ1Base[j] || (legCDt && iRj >= 0) ? 1 : 0;
          g.Q2a[j] = gQ2Base[j] || (legCDt && iRj < 0) ? 1 : 0;
          g.Q3b[j] = gQ3Base[j];
          g.Q4b[j] = gQ4Base[j];
          g.Q3a[j] = gQ3Base[j] || (legDDt && iRj < 0) ? 1 : 0;
          g.Q4a[j] = gQ4Base[j] || (legDDt && iRj >= 0) ? 1 : 0;
        }
      }
    }

    var dev = {};
    for (sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      var nm = ALL_SWITCH_NAMES[sIdx];
      dev[nm] = {
        gate: g[nm],
        state: new Uint8Array(N),
        iDrain: new Float64Array(N),
        iCh: new Float64Array(N),
        iDiode: new Float64Array(N),
        vds: new Float64Array(N)
      };
    }

    var iS1Arr = new Float64Array(N);
    var iS2Arr = new Float64Array(N);
    var iS3Arr = new Float64Array(N);
    var iS4Arr = new Float64Array(N);
    var iQ1Arr = new Float64Array(N);
    var iQ2Arr = new Float64Array(N);
    var iQ3Arr = new Float64Array(N);
    var iQ4Arr = new Float64Array(N);

    for (j = 0; j < N; j++) {
      var ipj = ipArr[j];
      var irj = irArr[j];

      var legAConductS1 = g.S1[j] ? true : (!g.S2[j] && ipj < 0);
      var iS1 = legAConductS1 ? ipj : 0;
      var iS2 = legAConductS1 ? 0 : -ipj;

      var legBConductS3 = g.S3[j] ? true : (!g.S4[j] && ipj >= 0);
      var iS3 = legBConductS3 ? -ipj : 0;
      var iS4 = legBConductS3 ? 0 : ipj;

      iS1Arr[j] = iS1; iS2Arr[j] = iS2; iS3Arr[j] = iS3; iS4Arr[j] = iS4;
      idcArr[j] = iS1 + iS3;

      var cHigh;
      if (gQ1Base[j] && !gQ2Base[j]) cHigh = true;
      else if (gQ2Base[j] && !gQ1Base[j]) cHigh = false;
      else cHigh = signVac >= 0 ? (irj >= 0) : (irj < 0);
      var iQ1 = cHigh ? -irj : 0;
      var iQ2 = cHigh ? 0 : irj;

      var dHigh;
      if (gQ3Base[j] && !gQ4Base[j]) dHigh = true;
      else if (gQ4Base[j] && !gQ3Base[j]) dHigh = false;
      else dHigh = signVac >= 0 ? (irj < 0) : (irj >= 0);
      var iQ3 = dHigh ? irj : 0;
      var iQ4 = dHigh ? 0 : -irj;

      iQ1Arr[j] = iQ1; iQ2Arr[j] = iQ2; iQ3Arr[j] = iQ3; iQ4Arr[j] = iQ4;
      icycArr[j] = -(iQ1 + iQ3);

      var c1 = classifyMos(g.S1[j], iS1);
      var c2 = classifyMos(g.S2[j], iS2);
      var c3 = classifyMos(g.S3[j], iS3);
      var c4 = classifyMos(g.S4[j], iS4);

      dev.S1.state[j] = c1.state; dev.S1.iDrain[j] = iS1; dev.S1.iCh[j] = c1.iCh; dev.S1.iDiode[j] = c1.iDiode;
      dev.S1.vds[j] = vdc - vaArr[j];

      dev.S2.state[j] = c2.state; dev.S2.iDrain[j] = iS2; dev.S2.iCh[j] = c2.iCh; dev.S2.iDiode[j] = c2.iDiode;
      dev.S2.vds[j] = vaArr[j];

      dev.S3.state[j] = c3.state; dev.S3.iDrain[j] = iS3; dev.S3.iCh[j] = c3.iCh; dev.S3.iDiode[j] = c3.iDiode;
      dev.S3.vds[j] = vdc - vbArr[j];

      dev.S4.state[j] = c4.state; dev.S4.iDrain[j] = iS4; dev.S4.iCh[j] = c4.iCh; dev.S4.iDiode[j] = c4.iDiode;
      dev.S4.vds[j] = vbArr[j];

      var pairs = [
        ['Q1a', 'Q1b', iQ1, vac - vcArr[j]],
        ['Q2a', 'Q2b', iQ2, vcArr[j]],
        ['Q3a', 'Q3b', iQ3, vac - vdArr[j]],
        ['Q4a', 'Q4b', iQ4, vdArr[j]]
      ];
      for (var pIdx = 0; pIdx < pairs.length; pIdx++) {
        var na = pairs[pIdx][0], nb = pairs[pIdx][1];
        var iQk = pairs[pIdx][2], vAcross = pairs[pIdx][3];
        var ca = classifyMos(g[na][j], iQk);
        var cb = classifyMos(g[nb][j], -iQk);
        dev[na].state[j] = ca.state; dev[na].iDrain[j] = iQk; dev[na].iCh[j] = ca.iCh; dev[na].iDiode[j] = ca.iDiode;
        dev[na].vds[j] = vAcross > 0 ? vAcross : 0;
        dev[nb].state[j] = cb.state; dev[nb].iDrain[j] = -iQk; dev[nb].iCh[j] = cb.iCh; dev[nb].iDiode[j] = cb.iDiode;
        dev[nb].vds[j] = vAcross < 0 ? -vAcross : 0;
      }
    }

    // Switching edge & ZVS detection
    var zvsInfo = {};
    var iZvsMinPri = (2 * params.priDev.coss * vdc) / Math.max(params.td, 1e-9);
    var iZvsMinSec = (2 * params.secDev.coss * vacAbs) / Math.max(params.td, 1e-9);

    for (sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      var name = ALL_SWITCH_NAMES[sIdx];
      var isPri = name.charAt(0) === 'S';
      var gArr = dev[name].gate;
      var iArr = dev[name].iDrain;
      var vSw = isPri ? vdc : vacAbs;
      var iZvsMin = isPri ? iZvsMinPri : iZvsMinSec;

      var onIdx = -1, offIdx = -1, alwaysOn = true, alwaysOff = true;
      for (j = 0; j < N; j++) {
        if (gArr[j] === 0) alwaysOn = false;
        if (gArr[j] === 1) alwaysOff = false;
        var prev = (j === 0) ? N - 1 : j - 1;
        if (gArr[prev] === 0 && gArr[j] === 1 && onIdx === -1) onIdx = j;
        if (gArr[prev] === 1 && gArr[j] === 0 && offIdx === -1) offIdx = j;
      }

      var zvsStatus = 'LINE_ON', iOn = 0, iOff = 0, zvsPartialFrac = 0;
      if (alwaysOn) {
        zvsStatus = 'LINE_ON';
      } else if (alwaysOff) {
        zvsStatus = 'OFF_IDLE';
      } else {
        if (onIdx >= 0) {
          var prevOn = (onIdx === 0) ? N - 1 : onIdx - 1;
          var iBeforeOn = iArr[prevOn];
          var iRef = Math.abs(iBeforeOn) > 0.01 ? iBeforeOn : iArr[onIdx];
          if (iRef < -0.05) {
            if (Math.abs(iRef) >= iZvsMin) {
              zvsStatus = 'ZVS';
              zvsPartialFrac = 1;
            } else {
              zvsStatus = 'PARTIAL_ZVS';
              zvsPartialFrac = clamp(Math.abs(iRef) / Math.max(iZvsMin, 0.05), 0, 1);
            }
          } else {
            zvsStatus = 'HARD';
          }
          iOn = iRef;
        }
        if (offIdx >= 0) {
          var prevOff = (offIdx === 0) ? N - 1 : offIdx - 1;
          iOff = iArr[prevOff];
        }
      }

      var sumSq = 0, iPk = 0;
      for (j = 0; j < N; j++) {
        sumSq += iArr[j] * iArr[j];
        if (Math.abs(iArr[j]) > iPk) iPk = Math.abs(iArr[j]);
      }

      zvsInfo[name] = {
        name: name,
        isPri: isPri,
        status: zvsStatus,
        iOn: iOn,
        iOff: iOff,
        iRms: Math.sqrt(sumSq / N),
        iPk: iPk,
        iZvsMin: iZvsMin,
        vSw: vSw,
        zvsPartialFrac: zvsPartialFrac,
        onTau: onIdx >= 0 ? onIdx / N : null,
        offTau: offIdx >= 0 ? offIdx / N : null
      };
    }

    // Aggregate metrics
    var sumIpSq = 0, sumIrSq = 0, sumItrpSq = 0, sumItrsSq = 0;
    var sumIdc = 0, sumIdcSq = 0, sumIcyc = 0, sumIcycSq = 0, sumP = 0;
    var ipPk = 0, irPk = 0, vcrPk = 0;
    for (j = 0; j < N; j++) {
      var ipv = ipArr[j], irv = irArr[j], idcv = idcArr[j], icycv = icycArr[j];
      sumIpSq += ipv * ipv;
      sumIrSq += irv * irv;
      sumItrpSq += itrpArr[j] * itrpArr[j];
      sumItrsSq += itrsArr[j] * itrsArr[j];
      sumIdc += idcv;
      sumIdcSq += idcv * idcv;
      sumIcyc += icycv;
      sumIcycSq += icycv * icycv;
      sumP += vcdArr[j] * irv;
      if (Math.abs(ipv) > ipPk) ipPk = Math.abs(ipv);
      if (Math.abs(irv) > irPk) irPk = Math.abs(irv);
      if (Math.abs(vcrArr[j]) > vcrPk) vcrPk = Math.abs(vcrArr[j]);
    }

    var modes = buildOperatingModes(N, g, gQ1Base, gQ2Base, gQ3Base, gQ4Base, dev, ipArr, irArr, vabArr, vcdArr);

    var priZvsCount = 0, secZvsCount = 0, secHfCount = 0;
    ['S1', 'S2', 'S3', 'S4'].forEach(function (nm) {
      if (zvsInfo[nm].status === 'ZVS') priZvsCount++;
    });
    ['Q1a', 'Q1b', 'Q2a', 'Q2b', 'Q3a', 'Q3b', 'Q4a', 'Q4b'].forEach(function (nm) {
      var stSw = zvsInfo[nm].status;
      if (stSw !== 'LINE_ON' && stSw !== 'OFF_IDLE') {
        secHfCount++;
        if (stSw === 'ZVS') secZvsCount++;
      }
    });

    return {
      N: N,
      Ts: Ts,
      dt: dt,
      fsUsed: fsUsed,
      tank: tc,
      lmPri: lmPri,
      lmSec: lmSec,
      mod: mod,
      tau: tauArr,
      va: vaArr,
      vb: vbArr,
      vc: vcArr,
      vd: vdArr,
      vab: vabArr,
      vcd: vcdArr,
      vcr: vcrArr,
      ip: ipArr,
      ir: irArr,
      imp: impArr,
      ims: imsArr,
      itrp: itrpArr,
      itrs: itrsArr,
      // Aliases for compatibility
      il: ipArr,
      is: irArr,
      idc: idcArr,
      icyc: icycArr,
      branchI: {
        S1: iS1Arr, S2: iS2Arr, S3: iS3Arr, S4: iS4Arr,
        Q1: iQ1Arr, Q2: iQ2Arr, Q3: iQ3Arr, Q4: iQ4Arr
      },
      dev: dev,
      zvsInfo: zvsInfo,
      modes: modes,
      metrics: {
        pAvgCycle: sumP / N,
        ipRms: Math.sqrt(sumIpSq / N),
        ipPk: ipPk,
        irRms: Math.sqrt(sumIrSq / N),
        irPk: irPk,
        itrpRms: Math.sqrt(sumItrpSq / N),
        itrsRms: Math.sqrt(sumItrsSq / N),
        ilRms: Math.sqrt(sumIpSq / N),
        ilPk: ipPk,
        isRms: Math.sqrt(sumIrSq / N),
        isPk: irPk,
        vcrPk: vcrPk,
        idcAvg: sumIdc / N,
        idcRms: Math.sqrt(sumIdcSq / N),
        icycAvg: sumIcyc / N,
        icycRms: Math.sqrt(sumIcycSq / N),
        priZvsRatio: priZvsCount / 4,
        secZvsRatio: secHfCount > 0 ? secZvsCount / secHfCount : 1
      }
    };
  }

  function buildOperatingModes(N, g, gQ1, gQ2, gQ3, gQ4, dev, ipArr, irArr, vabArr, vcdArr) {
    function signatureAt(j) {
      var pSig = (g.S1[j] ? '1' : '0') + (g.S2[j] ? '1' : '0') + (g.S3[j] ? '1' : '0') + (g.S4[j] ? '1' : '0');
      var sSig = (gQ1[j] ? '1' : '0') + (gQ2[j] ? '1' : '0') + (gQ3[j] ? '1' : '0') + (gQ4[j] ? '1' : '0');
      return pSig + '|' + sSig;
    }

    var raw = [];
    var curSig = signatureAt(0);
    var startJ = 0;
    for (var j = 1; j < N; j++) {
      var sig = signatureAt(j);
      if (sig !== curSig) {
        raw.push({ sig: curSig, startJ: startJ, endJ: j - 1 });
        curSig = sig;
        startJ = j;
      }
    }
    raw.push({ sig: curSig, startJ: startJ, endJ: N - 1 });
    if (raw.length > 1 && raw[0].sig === raw[raw.length - 1].sig) {
      raw[0].startJ = raw[raw.length - 1].startJ;
      raw.pop();
    }

    var modes = [];
    for (var k = 0; k < raw.length; k++) {
      var seg = raw[k];
      var midJ = seg.startJ <= seg.endJ ? Math.floor((seg.startJ + seg.endJ) / 2) : seg.startJ;
      var len = seg.startJ <= seg.endJ ? (seg.endJ - seg.startJ + 1) : (N - seg.startJ + seg.endJ + 1);
      if (len < 2) continue;

      var priDt = (!g.S1[midJ] && !g.S2[midJ]) || (!g.S3[midJ] && !g.S4[midJ]);
      var secDt = (!gQ1[midJ] && !gQ2[midJ]) || (!gQ3[midJ] && !gQ4[midJ]);
      var isDeadTime = priDt || secDt;

      var activeList = [];
      for (var sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
        var nm = ALL_SWITCH_NAMES[sIdx];
        var st = dev[nm].state[midJ];
        if (st === STATE_CODES.FWD_ON || st === STATE_CODES.REV_SYNC) activeList.push(nm);
        else if (st === STATE_CODES.BODY_DIODE) activeList.push('D_' + nm);
      }

      var vabM = vabArr[midJ], vcdM = vcdArr[midJ], irM = irArr[midJ];
      var desc = '';
      if (priDt && secDt) desc = '原副边同步死区换流';
      else if (priDt) desc = '原边死区体二极管续流';
      else if (secDt) desc = '副边周波死区换流';
      else if (Math.abs(vabM) < 5 && Math.abs(vcdM) < 5) desc = '双侧零电平谐振续流';
      else if (Math.abs(vabM) < 5 || Math.abs(vcdM) < 5) desc = '单侧零电平谐振模态';
      else if ((vabM > 0 && vcdM > 0 && irM > 0) || (vabM < 0 && vcdM < 0 && irM < 0)) desc = '谐振正向能量传输';
      else if ((vabM > 0 && vcdM < 0) || (vabM < 0 && vcdM > 0)) desc = '谐振储能与反向回流';
      else desc = '谐振换相与无功环流';

      modes.push({
        id: 'M' + (modes.length + 1),
        startTau: seg.startJ / N,
        endTau: (seg.endJ + 1) / N,
        midTau: midJ / N,
        durationFrac: len / N,
        isDeadTime: isDeadTime,
        priDt: priDt,
        secDt: secDt,
        desc: desc,
        activeDevices: activeList
      });
    }
    return modes;
  }

  function computeCycleLosses(cycle, params) {
    var N = cycle.N;
    var fs = cycle.fsUsed || params.fs;
    var tj = params.tj;
    var priDev = params.priDev;
    var secDev = params.secDev;
    var mag = params.mag;

    var rdsPri = priDev.rds25 * (1 + priDev.alphaT * (tj - 25));
    var rdsSec = secDev.rds25 * (1 + secDev.alphaT * (tj - 25));

    var devices = {};
    var priSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };
    var secSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };

    for (var sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      var nm = ALL_SWITCH_NAMES[sIdx];
      var isPri = nm.charAt(0) === 'S';
      var dSpec = isPri ? priDev : secDev;
      var rds = isPri ? rdsPri : rdsSec;
      var dData = cycle.dev[nm];
      var zvs = cycle.zvsInfo[nm];

      var pCond = 0, pDiode = 0;
      for (var j = 0; j < N; j++) {
        var ich = dData.iCh[j];
        var idi = dData.iDiode[j];
        if (ich !== 0) pCond += ich * ich * rds;
        if (idi > 0) pDiode += dSpec.vf * idi + dSpec.rd * idi * idi;
      }
      pCond /= N;
      pDiode /= N;

      var pOn = 0;
      var vSw = zvs.vSw;
      if (zvs.status === 'HARD') {
        pOn = (0.5 * vSw * Math.abs(zvs.iOn) * dSpec.tr + dSpec.coss * vSw * vSw + vSw * dSpec.qrr) * fs;
      } else if (zvs.status === 'PARTIAL_ZVS') {
        var rem = 1 - zvs.zvsPartialFrac;
        pOn = (rem * rem * dSpec.coss * vSw * vSw) * fs;
      }

      var pOff = 0;
      if (zvs.status !== 'LINE_ON' && zvs.status !== 'OFF_IDLE' && Math.abs(zvs.iOff) > 0.05) {
        var iOffAbs = Math.abs(zvs.iOff);
        var eSnub = (iOffAbs * dSpec.tf) * (iOffAbs * dSpec.tf) / (24 * Math.max(2 * dSpec.coss, 1e-12));
        var eLinear = 0.5 * vSw * iOffAbs * dSpec.tf;
        pOff = Math.min(eSnub, eLinear) * fs;
      }

      var pGate = 0;
      if (zvs.status !== 'LINE_ON' && zvs.status !== 'OFF_IDLE') pGate = dSpec.qg * dSpec.vgs * fs;
      else if (zvs.status === 'LINE_ON') pGate = dSpec.qg * dSpec.vgs * params.fg;

      var tot = pCond + pOn + pOff + pDiode + pGate;
      devices[nm] = {
        name: nm, isPri: isPri,
        cond: pCond, on: pOn, off: pOff, diode: pDiode, gate: pGate, total: tot,
        status: zvs.status
      };

      var acc = isPri ? priSum : secSum;
      acc.cond += pCond; acc.on += pOn; acc.off += pOff; acc.diode += pDiode; acc.gate += pGate; acc.total += tot;
    }

    // Transformer Tr losses using true primary/secondary winding currents
    var itrpRms = cycle.metrics.itrpRms;
    var itrsRms = cycle.metrics.itrsRms;
    var trCopper = itrpRms * itrpRms * mag.rTrp + itrsRms * itrsRms * mag.rTrs;

    var voltSecPos = 0;
    for (j = 0; j < N; j++) {
      voltSecPos += Math.abs(cycle.vab[j]) * cycle.dt;
    }
    var bPkTr = voltSecPos / (4 * Math.max(mag.np * mag.aeTr, 1e-9));
    var fKhz = fs / 1000;
    var pvTr = mag.steinK * Math.pow(fKhz, mag.steinAlpha) * Math.pow(Math.max(bPkTr, 1e-5), mag.steinBeta);
    var trCore = pvTr * 1000 * mag.veTr;

    // Secondary Resonant Tank Lr + Cr losses
    var irRms = cycle.metrics.irRms;
    var lrCopper = irRms * irRms * mag.rLr;
    var irMin = 1e9, irMax = -1e9;
    for (j = 0; j < N; j++) {
      if (cycle.ir[j] < irMin) irMin = cycle.ir[j];
      if (cycle.ir[j] > irMax) irMax = cycle.ir[j];
    }
    var bPkLr = params.lr * (irMax - irMin) / (2 * Math.max(mag.nLr * mag.aeLr, 1e-9));
    var pvLr = mag.steinK * Math.pow(fKhz, mag.steinAlpha) * Math.pow(Math.max(bPkLr, 1e-5), mag.steinBeta);
    var lrCore = pvLr * 1000 * mag.veLr;
    var crEsr = irRms * irRms * mag.esrCr;

    // Filter Lf & Capacitor ESR
    var iacInst = cycle.mod.iacInst;
    var lfCopper = iacInst * iacInst * mag.rLf;
    var icfRmsSq = Math.max(cycle.metrics.icycRms * cycle.metrics.icycRms - cycle.metrics.icycAvg * cycle.metrics.icycAvg, 0);
    var cfEsr = icfRmsSq * mag.esrCf;
    var icdcRmsSq = Math.max(cycle.metrics.idcRms * cycle.metrics.idcRms - cycle.metrics.idcAvg * cycle.metrics.idcAvg, 0);
    var cdcEsr = icdcRmsSq * mag.esrCdc;

    var resTotal = lrCopper + lrCore + crEsr;
    var totalPassives = trCopper + trCore + resTotal + lfCopper + cfEsr + cdcEsr;
    var totalLoss = priSum.total + secSum.total + totalPassives;
    var pAbs = Math.abs(cycle.metrics.pAvgCycle);
    var eta = pAbs > 1 ? clamp(pAbs / (pAbs + totalLoss) * 100, 0, 99.99) : 0;

    return {
      devices: devices,
      priSum: priSum,
      secSum: secSum,
      passives: {
        trCopper: trCopper,
        trCore: trCore,
        trTotal: trCopper + trCore,
        lrCopper: lrCopper,
        lrCore: lrCore,
        crEsr: crEsr,
        resTotal: resTotal,
        lfCopper: lfCopper,
        cfEsr: cfEsr,
        cdcEsr: cdcEsr,
        filterTotal: lfCopper + cfEsr + cdcEsr,
        total: totalPassives
      },
      mechanisms: {
        mosCond: priSum.cond + secSum.cond,
        mosOn: priSum.on + secSum.on,
        mosOff: priSum.off + secSum.off,
        mosDiode: priSum.diode + secSum.diode,
        coreLoss: trCore + lrCore,
        copperLoss: trCopper + lrCopper + lfCopper,
        gateAndEsr: priSum.gate + secSum.gate + crEsr + cfEsr + cdcEsr
      },
      totalLoss: totalLoss,
      efficiency: eta,
      bPkTr: bPkTr,
      bPkLr: bPkLr
    };
  }

  // Multi-objective optimizer at a given grid angle thetaDeg
  function optimizeAtAngle(params, thetaDeg) {
    var base = getAngleBase(params, thetaDeg);
    var fsCur = params.fs;
    if (base.vacAbs < 0.5 || Math.abs(base.pTarget) < 1e-3) {
      base.d1 = 0; base.d2 = 0; base.dPhi = 0; base.fsUsed = fsCur; base.powerLimited = false;
      return base;
    }

    var tcBase = getTankConstants(params, fsCur);
    var allowVarFs = !!params.allowVarFs;
    var fsLo = Math.max(Math.min(params.fsMin || fsCur * 0.8, params.fsMax || fsCur * 1.4), 15e3);
    var fsHi = Math.max(Math.max(params.fsMin || fsCur * 0.8, params.fsMax || fsCur * 1.4), fsLo + 1e3);

    var fsCands = [fsCur];
    if (allowVarFs) {
      fsCands = [
        fsLo,
        fsLo + 0.33 * (fsHi - fsLo),
        fsLo + 0.67 * (fsHi - fsLo),
        fsHi
      ];
      var fResCand = clamp(1.08 * tcBase.fr, fsLo, fsHi);
      fsCands.push(fResCand);
    }

    // Build inner-shift candidate pairs constrained by modMode
    var dPairs = [];
    var M = base.M;
    if (params.modMode === 'SPS') {
      dPairs.push([0, 0]);
    } else if (params.modMode === 'EPS') {
      var epsList = [0, 0.12, 0.24, 0.36, 0.50, 0.68, M < 1 ? clamp(1 - M, 0, 0.80) : 0];
      for (var ei = 0; ei < epsList.length; ei++) dPairs.push([epsList[ei], 0]);
    } else if (params.modMode === 'DPS') {
      var dpsList = [0, 0.08, 0.16, 0.25, 0.35, 0.45, clamp(0.5 * (1 - Math.min(M, 1 / Math.max(M, 0.05))), 0, 0.45)];
      for (var di = 0; di < dpsList.length; di++) dPairs.push([dpsList[di], dpsList[di]]);
    } else {
      var d1Grid = [0, 0.16, 0.32, 0.48, 0.66];
      var d2Grid = [0, 0.16, 0.32, 0.48];
      for (var i1 = 0; i1 < d1Grid.length; i1++) {
        for (var i2 = 0; i2 < d2Grid.length; i2++) {
          dPairs.push([d1Grid[i1], d2Grid[i2]]);
        }
      }
      dPairs.push([M < 1 ? clamp(1 - M, 0, 0.80) : 0, M > 1 ? clamp(1 - 1 / M, 0, 0.80) : 0]);
    }

    var optMode = params.optMode;
    var pAbsTarget = Math.abs(base.pTarget);

    function evalCandidate(d1, d2, fsCand) {
      d1 = clamp(d1, 0, 0.84);
      d2 = clamp(d2, 0, 0.84);
      if (params.modMode === 'SPS') { d1 = 0; d2 = 0; }
      else if (params.modMode === 'EPS') { d2 = 0; }
      else if (params.modMode === 'DPS') { d2 = d1; }
      if (allowVarFs) fsCand = clamp(fsCand, fsLo, fsHi);
      else fsCand = fsCur;

      var sol = solveOuterDPhi(params, base.vacSafe, base.pTarget, d1, d2, fsCand);
      var cyc = solveSwitchingCycle(params, thetaDeg, 72, {
        d1: d1, d2: d2, dPhi: sol.dPhi, fsUsed: fsCand, powerLimited: sol.powerLimited
      });
      var loss = computeCycleLosses(cyc, params);

      var pErr = Math.max(pAbsTarget - Math.abs(cyc.metrics.pAvgCycle), 0);
      var powerPenalty = sol.powerLimited ? (2000 + pErr * 5) : (pErr > pAbsTarget * 0.15 ? pErr * 0.5 : 0);

      var score = 0;
      if (optMode === 'max_eff') {
        score = loss.totalLoss + powerPenalty;
      } else if (optMode === 'min_rms') {
        var rmsMetric = Math.sqrt(cyc.metrics.irRms * cyc.metrics.irRms + Math.pow(params.n * cyc.metrics.ipRms, 2));
        score = rmsMetric * 100 + loss.totalLoss * 0.05 + powerPenalty;
      } else {
        // max_zvs: maximize full ZVS count (pri + sec active switches), then partial ZVS, then margin, tie-break by low loss
        var zvsScore = 0;
        for (var si = 0; si < ALL_SWITCH_NAMES.length; si++) {
          var z = cyc.zvsInfo[ALL_SWITCH_NAMES[si]];
          if (z.status === 'LINE_ON' || z.status === 'OFF_IDLE') continue;
          if (z.status === 'ZVS') {
            var margin = clamp(Math.abs(z.iOn) / Math.max(z.iZvsMin, 0.1), 1, 2.5);
            zvsScore += 1000 + margin * 20;
          } else if (z.status === 'PARTIAL_ZVS') {
            zvsScore += 400 * z.zvsPartialFrac;
          }
        }
        score = -zvsScore + loss.totalLoss * 0.3 + powerPenalty;
      }

      return {
        d1: d1, d2: d2, dPhi: sol.dPhi, fsUsed: fsCand,
        powerLimited: sol.powerLimited, score: score
      };
    }

    var best = null;
    for (var fi = 0; fi < fsCands.length; fi++) {
      for (var pi = 0; pi < dPairs.length; pi++) {
        var cand = evalCandidate(dPairs[pi][0], dPairs[pi][1], fsCands[fi]);
        if (!best || cand.score < best.score) best = cand;
      }
    }

    // 2-stage local coordinate refinement
    var stepsD = [0.06, 0.02];
    var stepsF = allowVarFs ? [0.08 * (fsHi - fsLo), 0.03 * (fsHi - fsLo)] : [0, 0];
    for (var stg = 0; stg < stepsD.length; stg++) {
      var sd = stepsD[stg];
      var sf = stepsF[stg];
      var trials = [];
      if (params.modMode === 'EPS') {
        trials.push([best.d1 - sd, 0, best.fsUsed], [best.d1 + sd, 0, best.fsUsed]);
      } else if (params.modMode === 'DPS') {
        trials.push([best.d1 - sd, best.d1 - sd, best.fsUsed], [best.d1 + sd, best.d1 + sd, best.fsUsed]);
      } else if (params.modMode === 'TPS') {
        trials.push(
          [best.d1 - sd, best.d2, best.fsUsed], [best.d1 + sd, best.d2, best.fsUsed],
          [best.d1, best.d2 - sd, best.fsUsed], [best.d1, best.d2 + sd, best.fsUsed]
        );
      }
      if (allowVarFs && sf > 100) {
        trials.push([best.d1, best.d2, best.fsUsed - sf], [best.d1, best.d2, best.fsUsed + sf]);
      }
      for (var ti = 0; ti < trials.length; ti++) {
        var cRef = evalCandidate(trials[ti][0], trials[ti][1], trials[ti][2]);
        if (cRef.score < best.score) best = cRef;
      }
    }

    base.d1 = best.d1;
    base.d2 = best.d2;
    base.dPhi = best.dPhi;
    base.fsUsed = best.fsUsed;
    base.powerLimited = best.powerLimited;
    return base;
  }

  function solveLineCycle(params) {
    var numSteps = 36;
    var fastN = 200;
    var angles = new Float64Array(numSteps);
    var vacArr = new Float64Array(numSteps);
    var iacArr = new Float64Array(numSteps);
    var pTargetArr = new Float64Array(numSteps);
    var pActualArr = new Float64Array(numSteps);
    var dPhiArr = new Float64Array(numSteps);
    var d1Arr = new Float64Array(numSteps);
    var d2Arr = new Float64Array(numSteps);
    var fsArr = new Float64Array(numSteps);
    var pLossArr = new Float64Array(numSteps);
    var zvsPriArr = new Float64Array(numSteps);
    var zvsSecArr = new Float64Array(numSteps);
    var irRmsArr = new Float64Array(numSteps);

    var avgDevices = {};
    for (var sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      var nm = ALL_SWITCH_NAMES[sIdx];
      avgDevices[nm] = {
        name: nm, isPri: nm.charAt(0) === 'S',
        cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0,
        zvsFrac: 0, hardFrac: 0, lineOnFrac: 0
      };
    }

    var avgPriSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };
    var avgSecSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };
    var avgPassives = {
      trCopper: 0, trCore: 0, trTotal: 0,
      lrCopper: 0, lrCore: 0, crEsr: 0, resTotal: 0,
      lfCopper: 0, cfEsr: 0, cdcEsr: 0, filterTotal: 0, total: 0
    };
    var avgMechs = {
      mosCond: 0, mosOn: 0, mosOff: 0, mosDiode: 0,
      coreLoss: 0, copperLoss: 0, gateAndEsr: 0
    };

    var sumP = 0, sumLoss = 0, sumIpSq = 0, sumIrSq = 0, sumIdc = 0;
    var sumZvsPri = 0, sumZvsSec = 0;
    var maxIpPk = 0, maxIrPk = 0, maxVcrPk = 0;
    var anyPowerLimited = false;

    var isOpt = params.optMode === 'max_eff' || params.optMode === 'min_rms' || params.optMode === 'max_zvs';
    var halfMods = new Array(18);

    for (var i = 0; i < numSteps; i++) {
      var theta = 5 + i * 10;
      var cyc;
      if (isOpt) {
        if (i < 18) {
          var optM = optimizeAtAngle(params, theta);
          halfMods[i] = { d1: optM.d1, d2: optM.d2, dPhi: optM.dPhi, fsUsed: optM.fsUsed, powerLimited: optM.powerLimited };
          cyc = solveSwitchingCycle(params, theta, fastN, halfMods[i]);
        } else {
          // Exploit half-cycle symmetry (theta + 180 deg)
          cyc = solveSwitchingCycle(params, theta, fastN, halfMods[i - 18]);
        }
      } else {
        cyc = solveSwitchingCycle(params, theta, fastN);
      }
      var loss = computeCycleLosses(cyc, params);

      angles[i] = theta;
      vacArr[i] = cyc.mod.vac;
      iacArr[i] = cyc.mod.iacInst;
      pTargetArr[i] = cyc.mod.pTarget;
      pActualArr[i] = cyc.metrics.pAvgCycle;
      dPhiArr[i] = cyc.mod.dPhi;
      d1Arr[i] = cyc.mod.d1;
      d2Arr[i] = cyc.mod.d2;
      fsArr[i] = cyc.fsUsed;
      pLossArr[i] = loss.totalLoss;
      zvsPriArr[i] = cyc.metrics.priZvsRatio * 100;
      zvsSecArr[i] = cyc.metrics.secZvsRatio * 100;
      irRmsArr[i] = cyc.metrics.irRms;

      if (cyc.mod.powerLimited) anyPowerLimited = true;
      sumP += Math.abs(cyc.metrics.pAvgCycle);
      sumLoss += loss.totalLoss;
      sumIpSq += cyc.metrics.ipRms * cyc.metrics.ipRms;
      sumIrSq += cyc.metrics.irRms * cyc.metrics.irRms;
      sumIdc += cyc.metrics.idcAvg;
      sumZvsPri += cyc.metrics.priZvsRatio;
      sumZvsSec += cyc.metrics.secZvsRatio;
      if (cyc.metrics.ipPk > maxIpPk) maxIpPk = cyc.metrics.ipPk;
      if (cyc.metrics.irPk > maxIrPk) maxIrPk = cyc.metrics.irPk;
      if (cyc.metrics.vcrPk > maxVcrPk) maxVcrPk = cyc.metrics.vcrPk;

      for (sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
        nm = ALL_SWITCH_NAMES[sIdx];
        var dL = loss.devices[nm], aD = avgDevices[nm];
        aD.cond += dL.cond; aD.on += dL.on; aD.off += dL.off; aD.diode += dL.diode; aD.gate += dL.gate; aD.total += dL.total;
        if (dL.status === 'ZVS') aD.zvsFrac += 1;
        else if (dL.status === 'HARD' || dL.status === 'PARTIAL_ZVS') aD.hardFrac += 1;
        else if (dL.status === 'LINE_ON') aD.lineOnFrac += 1;
      }

      var k;
      for (k in avgPriSum) avgPriSum[k] += loss.priSum[k];
      for (k in avgSecSum) avgSecSum[k] += loss.secSum[k];
      for (k in avgPassives) avgPassives[k] += loss.passives[k];
      for (k in avgMechs) avgMechs[k] += loss.mechanisms[k];
    }

    var inv = 1 / numSteps;
    for (sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      nm = ALL_SWITCH_NAMES[sIdx];
      var devA = avgDevices[nm];
      devA.cond *= inv; devA.on *= inv; devA.off *= inv; devA.diode *= inv; devA.gate *= inv; devA.total *= inv;
      devA.zvsFrac *= inv; devA.hardFrac *= inv; devA.lineOnFrac *= inv;
      devA.status = devA.lineOnFrac > 0.8 ? 'LINE_ON' : (devA.zvsFrac >= 0.7 ? 'ZVS' : (devA.zvsFrac >= 0.3 ? 'PARTIAL_ZVS' : 'HARD'));
    }
    for (k in avgPriSum) avgPriSum[k] *= inv;
    for (k in avgSecSum) avgSecSum[k] *= inv;
    for (k in avgPassives) avgPassives[k] *= inv;
    for (k in avgMechs) avgMechs[k] *= inv;

    var avgP = sumP * inv;
    var avgLoss = sumLoss * inv;
    var avgEta = avgP > 1 ? clamp(avgP / (avgP + avgLoss) * 100, 0, 99.99) : 0;
    var tc = getTankConstants(params, params.fs);

    return {
      tank: tc,
      profile: {
        angles: angles, vac: vacArr, iac: iacArr, pTarget: pTargetArr, pActual: pActualArr,
        dPhi: dPhiArr, d1: d1Arr, d2: d2Arr, fsArr: fsArr, pLoss: pLossArr,
        zvsPri: zvsPriArr, zvsSec: zvsSecArr, irRms: irRmsArr
      },
      summary: {
        avgPower: avgP,
        avgLoss: avgLoss,
        efficiency: avgEta,
        ipRms: Math.sqrt(sumIpSq * inv),
        irRms: Math.sqrt(sumIrSq * inv),
        ilRms: Math.sqrt(sumIpSq * inv),
        ilPk: maxIpPk,
        ipPk: maxIpPk,
        irPk: maxIrPk,
        vcrPk: maxVcrPk,
        idcAvg: sumIdc * inv,
        priZvsPct: (sumZvsPri * inv) * 100,
        secZvsPct: (sumZvsSec * inv) * 100,
        anyPowerLimited: anyPowerLimited
      },
      avgLoss: {
        devices: avgDevices,
        priSum: avgPriSum,
        secSum: avgSecSum,
        passives: avgPassives,
        mechanisms: avgMechs,
        totalLoss: avgLoss,
        efficiency: avgEta
      }
    };
  }

  function compareOptimizationModes(params) {
    var specs = [
      { optMode: 'sps_track', modMode: 'SPS', label: 'SPS 单移相功率追踪 (基准)' },
      { optMode: 'max_eff', modMode: 'TPS', label: '效率最高优化 (TPS' + (params.allowVarFs ? '+变频' : '') + ')' },
      { optMode: 'min_rms', modMode: 'TPS', label: '最小电流有效值优化 (TPS' + (params.allowVarFs ? '+变频' : '') + ')' },
      { optMode: 'max_zvs', modMode: 'TPS', label: '原副边最大可能 ZVS (TPS' + (params.allowVarFs ? '+变频' : '') + ')' }
    ];
    var results = [];
    for (var i = 0; i < specs.length; i++) {
      var clone = JSON.parse(JSON.stringify(params));
      clone.optMode = specs[i].optMode;
      clone.modMode = specs[i].modMode;
      clone.ctrlMode = 'auto';
      var lr = solveLineCycle(clone);
      var cyc = solveSwitchingCycle(clone, clone.useFrozenPoint ? null : clone.thetaDeg, 200);
      results.push({
        optMode: specs[i].optMode,
        modMode: specs[i].modMode,
        label: specs[i].label,
        efficiency: lr.summary.efficiency,
        avgLoss: lr.summary.avgLoss,
        irRms: lr.summary.irRms,
        ipRms: lr.summary.ipRms,
        priZvsPct: lr.summary.priZvsPct,
        secZvsPct: lr.summary.secZvsPct,
        snap: {
          dPhi: cyc.mod.dPhi,
          d1: cyc.mod.d1,
          d2: cyc.mod.d2,
          fsKhz: cyc.fsUsed / 1000
        }
      });
    }
    return results;
  }

  DABCyclo.Physics = {
    STATE_CODES: STATE_CODES,
    ALL_SWITCH_NAMES: ALL_SWITCH_NAMES,
    clamp: clamp,
    getTankConstants: getTankConstants,
    computeIdealPower: computeIdealPower,
    computeModulationAtAngle: computeModulationAtAngle,
    optimizeAtAngle: optimizeAtAngle,
    solveSwitchingCycle: solveSwitchingCycle,
    computeCycleLosses: computeCycleLosses,
    solveLineCycle: solveLineCycle,
    compareOptimizationModes: compareOptimizationModes
  };
})(window);
