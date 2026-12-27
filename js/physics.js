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

  function getEffectiveDevice(dev, nPar) {
    var np = Math.max(Math.round(nPar || 1), 1);
    var d = dev || {};
    var typeStr = String(d.type || '');
    var isGan = typeStr.indexOf('GaN') >= 0;
    var vdsMax = Math.max(d.vdsMax || 100, 12);
    var vCossRef = (typeof d.vCossRef === 'number' && d.vCossRef > 1)
      ? d.vCossRef
      : (vdsMax <= 200 ? 0.5 * vdsMax : (vdsMax >= 1000 ? 800 : 400));
    var cossGamma = (typeof d.cossGamma === 'number') ? d.cossGamma : (isGan ? 0.25 : 0.42);
    return {
      raw: d,
      nPar: np,
      vdsMax: vdsMax,
      rds25_1: d.rds25 || 0.01,
      rds25Eff: (d.rds25 || 0.01) / np,
      alphaT: d.alphaT || 0.0055,
      tr: d.tr || 15e-9,
      tf: d.tf || 14e-9,
      coss_1: d.coss || 200e-12,
      cossEff: (d.coss || 200e-12) * np,
      cossGamma: cossGamma,
      vCossRef: vCossRef,
      vf: d.vf || 1.0,
      rd_1: d.rd || 0.01,
      rdEff: (d.rd || 0.01) / np,
      qrr_1: d.qrr || 0,
      qrrEff: (d.qrr || 0) * np,
      qg_1: d.qg || 50e-9,
      qgEff: (d.qg || 50e-9) * np,
      vgs: d.vgs || 10
    };
  }

  function buildNonlinearCossModel(dev, nPar, vBus) {
    var eff = getEffectiveDevice(dev, nPar);
    var np = eff.nPar;
    var cRef = Math.max(eff.coss_1, 1e-12);
    var vRef = Math.max(eff.vCossRef, 5);
    var gamma = clamp(eff.cossGamma, 0.05, 0.75);
    var v0 = Math.max(0.05 * vRef, 2.0);
    var baseK = cRef * Math.pow(vRef + v0, gamma);
    var oneMinusG = 1 - gamma;
    var twoMinusG = 2 - gamma;

    function coss1(v) {
      var vv = Math.max(v, 0);
      return baseK * Math.pow(vv + v0, -gamma);
    }

    function qOss1(v) {
      var vv = Math.max(v, 0);
      if (vv <= 1e-6) return 0;
      return (baseK / oneMinusG) * (Math.pow(vv + v0, oneMinusG) - Math.pow(v0, oneMinusG));
    }

    function eOss1(v) {
      var vv = Math.max(v, 0);
      if (vv <= 1e-6) return 0;
      var termA = (Math.pow(vv + v0, twoMinusG) - Math.pow(v0, twoMinusG)) / twoMinusG;
      var termB = v0 * (Math.pow(vv + v0, oneMinusG) - Math.pow(v0, oneMinusG)) / oneMinusG;
      return baseK * Math.max(termA - termB, 0);
    }

    var vb = Math.max(Math.abs(vBus || 0), 1);
    var q1Bus = qOss1(vb);
    var e1Bus = eOss1(vb);
    var cossTr = q1Bus / vb;
    var cossEr = (2 * e1Bus) / (vb * vb);

    return {
      nPar: np,
      vBus: vb,
      coss1: coss1,
      qOss1: qOss1,
      eOss1: eOss1,
      cLeg: function (vx, bus) {
        var b = Math.max(Math.abs(bus || vb), 1);
        var v1 = clamp(vx, 0, b);
        var v2 = clamp(b - vx, 0, b);
        return np * (coss1(v1) + coss1(v2));
      },
      cossTr: cossTr,
      cossEr: cossEr,
      qLegReq: 2 * np * q1Bus,
      eLegReq: 2 * np * e1Bus
    };
  }

  function classifyTpsMode(d1, d2, dPhi, modMode) {
    if (modMode === 'SPS' || (d1 < 0.015 && d2 < 0.015)) {
      return { code: 'SPS', label: 'SPS 基准移相 (双全桥满脉宽)' };
    }
    if (modMode === 'EPS' || d2 < 0.015) {
      return { code: 'EPS', label: 'EPS 原边降宽 (原边内移相降回流)' };
    }
    if (modMode === 'DPS' || Math.abs(d1 - d2) < 0.025) {
      return { code: 'DPS', label: 'DPS 双侧对称移相 (D1≈D2)' };
    }
    var adp = Math.abs(dPhi || 0);
    if (adp < 0.18 && (d1 + d2) < 0.55) {
      return { code: 'TPS-I', label: 'TPS-Mode I (常规重叠传能区)' };
    }
    if (d1 > 0.35 || d2 > 0.35) {
      return { code: 'TPS-II', label: 'TPS-Mode II (嵌套窄脉宽降压区)' };
    }
    return { code: 'TPS-III', label: 'TPS-Mode III (大移相拓展调功区)' };
  }

  function getTankConstants(params, fsOverride) {
    var fsUsed = Math.max(fsOverride || params.fs || 100e3, 10e3);
    var lr = Math.max(params.lr || 40e-6, 0.5e-6);
    var cr = Math.max(params.cr || 100e-9, 1e-9);
    var n = Math.max(params.n || 1, 0.1);
    var mag = params.mag || {};
    var priEff = getEffectiveDevice(params.priDev, params.priNpar);
    var secEff = getEffectiveDevice(params.secDev, params.secNpar);
    var isIpos = params.trConfig === 'ipos';
    var rTrp1 = mag.rTrp || 0.022;
    var rTrp2 = mag.rTrp2 || rTrp1;
    var rTrpEq = isIpos ? (rTrp1 * rTrp2) / Math.max(rTrp1 + rTrp2, 1e-6) : rTrp1;
    var rTrsEq = isIpos ? ((mag.rTrs || 0.015) + (mag.rTrs2 || 0.010)) : (mag.rTrs || 0.015);
    var rMosRef = (2 * priEff.rds25Eff + (mag.rBusPri || 0.0005)) / (n * n) + 4 * secEff.rds25Eff;
    var rEq = (mag.rLr || 0.02) + (mag.esrCr || 0.012) + rTrsEq + rTrpEq / (n * n) + rMosRef * 0.5;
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

  function applyZeroCrossStrategy(params, mod) {
    mod.burstDuty = 1.0;
    mod.zcActive = 'none';
    mod.pPulse = mod.pTarget;

    var mode = params.zeroCrossMode || 'none';
    var isManual = params.optMode === 'manual' || params.ctrlMode === 'manual';
    if (mode === 'none' || isManual) return mod;

    var vThresh = Math.max(params.zcVacThresh || 45, 5);
    if (mod.vacAbs >= vThresh || Math.abs(mod.pTarget) < 1e-3) return mod;

    if (mode === 'pfm_tps') {
      var kZc = clamp(1 - mod.vacAbs / vThresh, 0, 1);
      var fsBase = Math.max(params.fs || 100e3, 15e3);
      var fsHi = Math.max(params.fsMax || 300e3, fsBase);
      var fsZc = clamp(fsBase + kZc * (fsHi - fsBase) * 0.75, fsBase, fsHi);
      var d1Zc = params.modMode === 'SPS' ? 0 : clamp(Math.max(mod.d1 || 0, 0.35 + 0.45 * kZc), 0, 0.82);
      var d2Zc = 0;
      var solZ = solveOuterDPhi(params, mod.vacSafe, mod.pTarget, d1Zc, d2Zc, fsZc);
      mod.d1 = d1Zc;
      mod.d2 = d2Zc;
      mod.dPhi = solZ.dPhi;
      mod.fsUsed = fsZc;
      mod.powerLimited = solZ.powerLimited;
      mod.zcActive = 'pfm_tps';
      return mod;
    }

    if (mode === 'burst') {
      var pMin = Math.max(params.burstMinPower || 350, 50);
      var pAbs = Math.abs(mod.pTarget);
      if (pAbs < pMin) {
        var duty = clamp(pAbs / pMin, 0.05, 1.0);
        var pPulse = (mod.pTarget >= 0 ? 1 : -1) * pMin;
        var fsB = mod.fsUsed || params.fs;
        var d1B = params.modMode === 'SPS' ? 0 : clamp(Math.max(mod.d1 || 0, 1 - mod.M), 0, 0.78);
        var d2B = 0;
        var solB = solveOuterDPhi(params, mod.vacSafe, pPulse, d1B, d2B, fsB);
        mod.d1 = d1B;
        mod.d2 = d2B;
        mod.dPhi = solB.dPhi;
        mod.fsUsed = fsB;
        mod.powerLimited = solB.powerLimited;
        mod.burstDuty = duty;
        mod.pPulse = pPulse;
        mod.zcActive = 'burst';
      }
    }
    return mod;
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
    return applyZeroCrossStrategy(params, base);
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
      base.burstDuty = typeof overrideMod.burstDuty === 'number' ? overrideMod.burstDuty : 1.0;
      base.zcActive = overrideMod.zcActive || 'none';
      base.pPulse = typeof overrideMod.pPulse === 'number' ? overrideMod.pPulse : base.pTarget;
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
    var useNlDt = params.useNonlinearDeadtime !== false;
    var priCossModel = buildNonlinearCossModel(params.priDev, params.priNpar, vdc);
    var secCossModel = buildNonlinearCossModel(params.secDev, params.secNpar, Math.max(vacAbs, 1));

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
    var itrpArr = new Float64Array(N);  // Transformer total primary winding current
    var itrsArr = new Float64Array(N);  // Transformer secondary winding current
    var itrp1Arr = new Float64Array(N); // T1 primary winding current (IPOS parallel share)
    var itrp2Arr = new Float64Array(N); // T2 primary winding current (IPOS parallel share)
    var itrs1Arr = new Float64Array(N); // T1 secondary winding current
    var itrs2Arr = new Float64Array(N); // T2 secondary winding current
    var idcArr = new Float64Array(N);
    var icycArr = new Float64Array(N);
    var isIpos = params.trConfig === 'ipos';
    var magCfg = params.mag || {};
    var w1 = isIpos ? clamp(typeof magCfg.tr1RatioShare === 'number' ? magCfg.tr1RatioShare : 0.5, 0.2, 0.8) : 1.0;
    var w2 = isIpos ? (1 - w1) : 0.0;

    var segs = new Array(N);
    for (j = 0; j < N; j++) segs[j] = { dt: dt, u: 0 };

    // 4 periodic steady-state passes: Pass 0 uses ideal midpoint clamping; Pass 1-3 refine nonlinear Coss(V) dead-time trajectory
    var vSecLoBound = Math.min(0, vac) - vfS;
    var vSecHiBound = Math.max(0, vac) + vfS;
    var priCossConst = 2 * priCossModel.nPar * Math.max(params.priDev.coss || 1800e-12, 1e-12);
    var secCossConst = 2 * secCossModel.nPar * Math.max(params.secDev.coss || 185e-12, 1e-12);

    function stepDeadtimeVoltage(vStart, iLeg, dtStep, vLo, vHi, cossMod, busV, cConst) {
      var v = clamp(vStart, vLo, vHi);
      var sub = 4;
      var h = dtStep / sub;
      for (var s = 0; s < sub; s++) {
        var cEq = useNlDt ? cossMod.cLeg(v, busV) : cConst;
        v += (iLeg / Math.max(cEq, 1e-12)) * h;
        if (v < vLo) { v = vLo; break; }
        if (v > vHi) { v = vHi; break; }
      }
      return v;
    }

    for (var pass = 0; pass < 4; pass++) {
      var vaRun = (pass > 0 && isFinite(vaArr[N - 1])) ? vaArr[N - 1] : 0.5 * vdc;
      var vbRun = (pass > 0 && isFinite(vbArr[N - 1])) ? vbArr[N - 1] : 0.5 * vdc;
      var vcRun = (pass > 0 && isFinite(vcArr[N - 1])) ? vcArr[N - 1] : 0.5 * vac;
      var vdRun = (pass > 0 && isFinite(vdArr[N - 1])) ? vdArr[N - 1] : 0.5 * vac;

      for (j = 0; j < N; j++) {
        var ipGuess = pass === 0 ? 0 : ipArr[j];
        var irGuess = pass === 0 ? 0 : irArr[j];

        var va, vb, vc, vd;
        if (g.S1[j] && !g.S2[j]) {
          va = vdc;
        } else if (g.S2[j] && !g.S1[j]) {
          va = 0;
        } else if (pass === 0) {
          va = 0.5 * vdc;
        } else {
          // Leg A midpoint current leaving node A is -ip
          va = stepDeadtimeVoltage(vaRun, -ipGuess, dt, -vfP, vdc + vfP, priCossModel, vdc, priCossConst);
        }
        vaRun = va;

        if (g.S3[j] && !g.S4[j]) {
          vb = vdc;
        } else if (g.S4[j] && !g.S3[j]) {
          vb = 0;
        } else if (pass === 0) {
          vb = 0.5 * vdc;
        } else {
          // Leg B midpoint current leaving node B is +ip
          vb = stepDeadtimeVoltage(vbRun, ipGuess, dt, -vfP, vdc + vfP, priCossModel, vdc, priCossConst);
        }
        vbRun = vb;

        if (gQ1Base[j] && !gQ2Base[j]) {
          vc = vac;
        } else if (gQ2Base[j] && !gQ1Base[j]) {
          vc = 0;
        } else if (pass === 0) {
          vc = 0.5 * vac;
        } else {
          // Leg C current leaving node C: +ir when active
          vc = stepDeadtimeVoltage(vcRun, irGuess, dt, vSecLoBound, vSecHiBound, secCossModel, Math.max(vacAbs, 1), secCossConst);
        }
        vcRun = vc;

        if (gQ3Base[j] && !gQ4Base[j]) {
          vd = vac;
        } else if (gQ4Base[j] && !gQ3Base[j]) {
          vd = 0;
        } else if (pass === 0) {
          vd = 0.5 * vac;
        } else {
          // Leg D current leaving node D: -ir
          vd = stepDeadtimeVoltage(vdRun, -irGuess, dt, vSecLoBound, vSecHiBound, secCossModel, Math.max(vacAbs, 1), secCossConst);
        }
        vdRun = vd;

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
        itrp1Arr[j] = itrpArr[j] * w1;
        itrp2Arr[j] = itrpArr[j] * w2;
        itrs1Arr[j] = itrsArr[j];
        itrs2Arr[j] = isIpos ? itrsArr[j] : 0;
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

    // Switching edge & dual-criterion (charge + energy + residual Vds) ZVS detection
    var zvsInfo = {};
    var iZvsMinPri = (priCossModel.qLegReq) / Math.max(params.td, 1e-9);
    var iZvsMinSec = (secCossModel.qLegReq) / Math.max(params.td, 1e-9);

    function getComplementaryGate(swName, idx) {
      if (swName === 'S1') return g.S2[idx];
      if (swName === 'S2') return g.S1[idx];
      if (swName === 'S3') return g.S4[idx];
      if (swName === 'S4') return g.S3[idx];
      var legIdx = swName.charAt(1);
      var ab = swName.charAt(2);
      if (legIdx === '1') return g['Q2' + ab][idx];
      if (legIdx === '2') return g['Q1' + ab][idx];
      if (legIdx === '3') return g['Q4' + ab][idx];
      return g['Q3' + ab][idx];
    }

    function getLegCurrentForSwitch(swName, idx) {
      if (swName === 'S1') return -ipArr[idx];
      if (swName === 'S2') return ipArr[idx];
      if (swName === 'S3') return ipArr[idx];
      if (swName === 'S4') return -ipArr[idx];
      var legIdx = swName.charAt(1);
      if (legIdx === '1') return signVac >= 0 ? irArr[idx] : -irArr[idx];
      if (legIdx === '2') return signVac >= 0 ? -irArr[idx] : irArr[idx];
      if (legIdx === '3') return signVac >= 0 ? -irArr[idx] : irArr[idx];
      return signVac >= 0 ? irArr[idx] : -irArr[idx];
    }

    for (sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      var name = ALL_SWITCH_NAMES[sIdx];
      var isPri = name.charAt(0) === 'S';
      var gArr = dev[name].gate;
      var iArr = dev[name].iDrain;
      var vdsArr = dev[name].vds;
      var cMod = isPri ? priCossModel : secCossModel;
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
      var vdsAtOn = 0, qReq = cMod.qLegReq, qDel = 0, eReq = cMod.eLegReq, eInd = 0, rebound = false;
      if (alwaysOn) {
        zvsStatus = 'LINE_ON';
      } else if (alwaysOff) {
        zvsStatus = 'OFF_IDLE';
      } else {
        if (onIdx >= 0) {
          var prevOn = (onIdx === 0) ? N - 1 : onIdx - 1;
          var iBeforeOn = iArr[prevOn];
          var iLegPrev = getLegCurrentForSwitch(name, prevOn);
          var iRef = Math.abs(iBeforeOn) > 0.01 ? iBeforeOn : -iLegPrev;
          if (Math.abs(iRef) < 0.01) iRef = iArr[onIdx];

          // Backtrack dead-time window preceding turn-on
          var maxDtSamples = Math.max(Math.ceil(deltaD * N) + 4, 4);
          var dtLen = 0;
          var dtIdx = prevOn;
          var minVdsDt = vSw;
          while (dtLen < maxDtSamples && gArr[dtIdx] === 0 && getComplementaryGate(name, dtIdx) === 0) {
            var vDt = clamp(vdsArr[dtIdx], 0, vSw);
            if (vDt < minVdsDt) minVdsDt = vDt;
            qDel += (-getLegCurrentForSwitch(name, dtIdx)) * dt;
            dtIdx = (dtIdx === 0) ? N - 1 : dtIdx - 1;
            dtLen++;
          }
          if (dtLen === 0) qDel = -iRef * params.td;
          var iStartDt = -getLegCurrentForSwitch(name, dtIdx);
          var lEqSide = isPri ? (params.lr * n * n) : params.lr;
          eInd = iStartDt > 0 ? (0.5 * lEqSide * iStartDt * iStartDt) : 0;

          vdsAtOn = clamp(vdsArr[prevOn], 0, vSw);
          if (useNlDt && vSw > 1) {
            rebound = (vdsAtOn - minVdsDt) > 0.08 * vSw;
            if (vdsAtOn <= 0.03 * vSw) {
              zvsStatus = 'ZVS';
              zvsPartialFrac = 1;
            } else if (vdsAtOn < 0.92 * vSw) {
              zvsStatus = 'PARTIAL_ZVS';
              zvsPartialFrac = clamp(1 - vdsAtOn / vSw, 0, 1);
            } else {
              zvsStatus = 'HARD';
              zvsPartialFrac = 0;
            }
          } else {
            if (iRef < -0.05) {
              if (Math.abs(iRef) >= iZvsMin) {
                zvsStatus = 'ZVS';
                zvsPartialFrac = 1;
                vdsAtOn = 0;
              } else {
                zvsStatus = 'PARTIAL_ZVS';
                zvsPartialFrac = clamp(Math.abs(iRef) / Math.max(iZvsMin, 0.05), 0, 1);
                vdsAtOn = (1 - zvsPartialFrac) * vSw;
              }
            } else {
              zvsStatus = 'HARD';
              zvsPartialFrac = 0;
              vdsAtOn = vSw;
            }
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
        nPar: cMod.nPar,
        status: zvsStatus,
        iOn: iOn,
        iOff: iOff,
        iRms: Math.sqrt(sumSq / N),
        iPk: iPk,
        iZvsMin: iZvsMin,
        vSw: vSw,
        vdsAtOn: vdsAtOn,
        qReq: qReq,
        qDel: qDel,
        eReq: eReq,
        eInd: eInd,
        cossTr: cMod.cossTr,
        cossEr: cMod.cossEr,
        rebound: rebound,
        zvsPartialFrac: zvsPartialFrac,
        onTau: onIdx >= 0 ? onIdx / N : null,
        offTau: offIdx >= 0 ? offIdx / N : null
      };
    }

    // Aggregate metrics + backflow power + TPS mode + vCr stress
    var sumIpSq = 0, sumIrSq = 0, sumItrpSq = 0, sumItrsSq = 0;
    var sumIdc = 0, sumIdcSq = 0, sumIcyc = 0, sumIcycSq = 0, sumP = 0;
    var sumPPriRef = 0, sumPSecRef = 0;
    var pSign = mod.pTarget >= 0 ? 1 : -1;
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
      if (pSign * vabArr[j] * ipv < 0) sumPPriRef += Math.abs(vabArr[j] * ipv);
      if (pSign * vcdArr[j] * irv < 0) sumPSecRef += Math.abs(vcdArr[j] * irv);
      if (Math.abs(ipv) > ipPk) ipPk = Math.abs(ipv);
      if (Math.abs(irv) > irPk) irPk = Math.abs(irv);
      if (Math.abs(vcrArr[j]) > vcrPk) vcrPk = Math.abs(vcrArr[j]);
    }
    var burstDuty = (typeof mod.burstDuty === 'number') ? clamp(mod.burstDuty, 0.05, 1.0) : 1.0;
    var pPulseAvg = sumP / N;
    var pAvgCyc = pPulseAvg * burstDuty;
    var pDenom = Math.max(Math.abs(pAvgCyc), 10);
    var pPriRef = (sumPPriRef / N) * burstDuty;
    var pSecRef = (sumPSecRef / N) * burstDuty;
    var backflowPriPct = (pPriRef / pDenom) * 100;
    var backflowSecPct = (pSecRef / pDenom) * 100;
    var tpsMode = classifyTpsMode(mod.d1, mod.d2, mod.dPhi, params.modMode);
    var vCrRated = Math.max((params.mag && params.mag.vCrRated) || 630, 50);
    var vcrUtilPct = (vcrPk / vCrRated) * 100;
    var vcrWarn = vcrPk > 0.85 * vCrRated;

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
      isIpos: isIpos,
      tr1RatioShare: w1,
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
      itrp1: itrp1Arr,
      itrp2: itrp2Arr,
      itrs1: itrs1Arr,
      itrs2: itrs2Arr,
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
        pAvgCycle: pAvgCyc,
        pPulseCycle: pPulseAvg,
        burstDuty: burstDuty,
        pPriRef: pPriRef,
        pSecRef: pSecRef,
        backflowPriPct: backflowPriPct,
        backflowSecPct: backflowSecPct,
        tpsMode: tpsMode,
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
        vCrRated: vCrRated,
        vcrUtilPct: vcrUtilPct,
        vcrWarn: vcrWarn,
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

  // 2D magnetic-charge sheet air-gap fringing factor k2D for edge-wound flat copper wire
  function calcEdgeFringingK2D(cfg) {
    cfg = cfg || {};
    var t = Math.max(cfg.tMm || 0.5, 0.05);
    var w = Math.max(cfg.wMm || 6.0, 0.5);
    var m = Math.max(cfg.layers || 1, 0.5);
    var eta = clamp((typeof cfg.eta === 'number' && isFinite(cfg.eta)) ? cfg.eta : 0.80, 0.2, 1.0);
    var lg = Math.max((typeof cfg.lgMm === 'number' && isFinite(cfg.lgMm)) ? cfg.lgMm : 0, 0);
    var ng = Math.max(Math.round(cfg.nGaps || 1), 1);
    var dGap = Math.max((typeof cfg.dGapMm === 'number' && isFinite(cfg.dGapMm)) ? cfg.dGapMm : 2.0, 0.2);
    var leMm = Math.max((typeof cfg.leMm === 'number' && isFinite(cfg.leMm)) ? cfg.leMm : 105, 20);
    var tcu = (typeof cfg.tcu === 'number' && isFinite(cfg.tcu)) ? cfg.tcu : 95;
    var rho = cfg.rho || (1.724e-8 * (1 + 0.00393 * (tcu - 20)));
    var f1 = Math.max(cfg.f1 || 100e3, 100);
    var deltaMm = Math.sqrt(rho / (Math.PI * f1 * 4 * Math.PI * 1e-7)) * 1000;
    var hw = clamp(leMm * 0.24, 10, 45);
    var isInterleaved = cfg.edgeMode === 'interleaved';
    var kEnd = isInterleaved ? 0.04 : (0.05 * Math.min(w / 10, 1.5));
    if (lg <= 1e-4) {
      return { k2d: 1 + kEnd, gr: 0, gz: 0, hwMm: hw, deltaMm: deltaMm, kEnd: kEnd, erEz: 0 };
    }
    var muR = (cfg.coreCat === 'powder') ? 60 : 2000;
    var scale = hw / (leMm / muR + lg);
    var a = 0.5 * (lg / ng);
    var radBuild = Math.max(m * w, 0.5);
    var NR = 12, NZ = 24;
    var sumHrSq = 0, sumHzDevSq = 0;
    for (var ir = 0; ir < NR; ir++) {
      var r = dGap + ((ir + 0.5) / NR) * radBuild;
      var hzRow = new Float64Array(NZ);
      var hzMean = 0;
      for (var iz = 0; iz < NZ; iz++) {
        var z = ((iz + 0.5) / NZ) * hw;
        var hr = 0, hz = 0;
        for (var g = 0; g < ng; g++) {
          var zg = hw * ((g + 0.5) / ng);
          var dz = z - zg;
          hr += (1 / (2 * Math.PI)) * Math.log((r * r + (dz + a) * (dz + a)) / Math.max(r * r + (dz - a) * (dz - a), 1e-12));
          hz += (1 / Math.PI) * (Math.atan((dz + a) / r) - Math.atan((dz - a) / r));
        }
        hr *= scale;
        hz *= scale;
        sumHrSq += hr * hr;
        hzRow[iz] = hz;
        hzMean += hz;
      }
      hzMean /= NZ;
      for (var iz2 = 0; iz2 < NZ; iz2++) {
        var dev = hzRow[iz2] - hzMean;
        sumHzDevSq += dev * dev;
      }
    }
    var gr = sumHrSq / (NR * NZ);
    var gz = sumHzDevSq / (NR * NZ);
    function eddyW(dMm) {
      var rat = dMm / Math.max(1.5 * deltaMm, 1e-4);
      return (dMm * dMm) / Math.sqrt(1 + rat * rat);
    }
    var ez = isInterleaved ? eddyW(t * Math.sqrt(eta)) : eddyW(w * Math.sqrt(eta));
    var er = isInterleaved ? eddyW(w) : eddyW(t);
    var erEz = er / Math.max(ez, 1e-9);
    var k2d = clamp(1 + kEnd + 3.0 * (gz + gr * erEz), 1.0, 4.5);
    return { k2d: k2d, gr: gr, gz: gz, hwMm: hw, deltaMm: deltaMm, kEnd: kEnd, erEz: erEz };
  }

  // Dowell AC winding factor & harmonic DFT copper loss
  function calcDowellFR(h, f1, wireType, dimMm, scuMm2, layers, rho, useDimForRound, edgeEta, edgeFringe) {
    var fh = Math.max(h * f1, 1);
    var mu0 = 4 * Math.PI * 1e-7;
    var delta = Math.sqrt(rho / (Math.PI * fh * mu0));
    var dEff;
    var m = Math.max(layers || 1, 0.5);
    var nStrands = 1;
    var dBaseMm = Math.max(dimMm || 0.4, 0.02);
    var eta = 1.0;
    var k2d = 1.0;
    if (wireType === 'round') {
      var dRound = (useDimForRound && dimMm > 0)
        ? Math.max(dimMm, 0.05) * 1e-3
        : Math.sqrt(4 * Math.max(scuMm2, 0.05) / Math.PI) * 1e-3;
      dBaseMm = dRound * 1000;
      dEff = 0.8342 * dRound;
    } else if (wireType === 'litz') {
      var dStrandMm = clamp(dimMm || 0.10, 0.02, 0.8);
      dBaseMm = dStrandMm;
      dEff = 0.8342 * dStrandMm * 1e-3;
      nStrands = Math.max(1, Math.max(scuMm2, 0.05) / (Math.PI * Math.pow(dStrandMm * 0.5, 2)));
      m = Math.max(layers || 1, 1) * (1 + 0.12 * Math.log10(nStrands));
    } else if (wireType === 'edge') {
      // Porous Dowell model for edge-wound flat copper wire (supports multi-strand parallel & radial layers) + 2D radial fringing factor
      eta = clamp((typeof edgeEta === 'number' && isFinite(edgeEta)) ? edgeEta : 0.80, 0.2, 1.0);
      k2d = Math.max((typeof edgeFringe === 'number' && isFinite(edgeFringe)) ? edgeFringe : 1.0, 1.0);
      dBaseMm = Math.max(dimMm || 6.0, 0.05);
      dEff = dBaseMm * Math.sqrt(eta) * 1e-3;
      m = Math.max(layers || 1, 0.5);
    } else {
      // flat copper or PCB trace
      dEff = dBaseMm * 1e-3;
    }

    var x = dEff / Math.max(delta, 1e-9);
    var fr, M_real, D_real, usedTaylor = false;
    if (x < 0.05) {
      usedTaylor = true;
      M_real = 1 / Math.max(x, 1e-6);
      D_real = x / 3;
      fr = 1 + ((5 * m * m - 1) / 45) * Math.pow(x, 4);
    } else if (x > 20) {
      // Exact high-frequency asymptote avoids sinh/cosh overflow while keeping wide edge-wound wires monotonic
      M_real = 1;
      D_real = 1;
      fr = x * (1 + (2 * (m * m - 1) / 3));
    } else {
      var sh2 = Math.sinh(2 * x);
      var ch2 = Math.cosh(2 * x);
      var sn2 = Math.sin(2 * x);
      var cs2 = Math.cos(2 * x);
      M_real = (sh2 + sn2) / Math.max(ch2 - cs2, 1e-12);
      D_real = (Math.sinh(x) - Math.sin(x)) / Math.max(Math.cosh(x) + Math.cos(x), 1e-12);
      fr = x * (M_real + (2 * (m * m - 1) / 3) * D_real);
    }
    var fr1d = Math.max(fr, 1);
    if (wireType === 'edge') {
      fr = 1 + k2d * Math.max(fr1d - 1, 0);
    }
    return {
      fr: Math.max(fr, 1),
      fr1d: fr1d,
      edgeEta: eta,
      edgeFringe: k2d,
      deltaMm: delta * 1000,
      dEffMm: dEff * 1000,
      dBaseMm: dBaseMm,
      mEff: m,
      nStrands: nStrands,
      x: x,
      mReal: M_real,
      dReal: D_real,
      usedTaylor: usedTaylor
    };
  }

  function computeWindingCopper(waveformArr, cfg, fs, maxH) {
    var N = waveformArr.length;
    var H = maxH || 15;
    var tcu = (typeof cfg.tcu === 'number') ? cfg.tcu : 95;
    var scu = Math.max(cfg.scu || 2.0, 0.05);
    var lcu = Math.max(cfg.lcu || 0.5, 0.01);
    var rho = 1.724e-8 * (1 + 0.00393 * (tcu - 20));
    var rdc = rho * lcu / (scu * 1e-6);

    var sum = 0, sumSq = 0;
    for (var j = 0; j < N; j++) {
      var v = waveformArr[j];
      sum += v;
      sumSq += v * v;
    }
    var i0 = sum / N;
    var iRms = Math.sqrt(sumSq / N);
    var pDcOnly = i0 * i0 * rdc;
    var pCu = pDcOnly;
    var capturedSq = i0 * i0;

    var harmList = [];
    var allHarmonics = [];
    var useDimRound = !!cfg.useDimForRound;
    var edgeEta = cfg.edgeEta;
    var edgeFringe = cfg.edgeFringe;
    var fr1Info = calcDowellFR(1, fs, cfg.wireType, cfg.dim, scu, cfg.layers, rho, useDimRound, edgeEta, edgeFringe);

    for (var h = 1; h <= H; h++) {
      var re = 0, im = 0;
      var wStep = (2 * Math.PI * h) / N;
      for (j = 0; j < N; j++) {
        var ang = wStep * j;
        re += waveformArr[j] * Math.cos(ang);
        im += waveformArr[j] * Math.sin(ang);
      }
      re *= (2 / N);
      im *= (2 / N);
      var ihRmsSq = 0.5 * (re * re + im * im);
      capturedSq += ihRmsSq;
      var df = calcDowellFR(h, fs, cfg.wireType, cfg.dim, scu, cfg.layers, rho, useDimRound, edgeEta, edgeFringe);
      var racH = rdc * df.fr;
      var pHarm = ihRmsSq * racH;
      pCu += pHarm;
      var hItem = {
        h: h,
        fh: h * fs,
        ihRms: Math.sqrt(ihRmsSq),
        deltaMm: df.deltaMm,
        x: df.x,
        mReal: df.mReal,
        dReal: df.dReal,
        fr: df.fr,
        rac: racH,
        loss: pHarm
      };
      allHarmonics.push(hItem);
      if (h === 1 || h === 3 || h === 5 || h === 7) {
        harmList.push({ h: h, ihRms: hItem.ihRms, fr: df.fr, loss: pHarm });
      }
    }

    // Add residual high-frequency tail above H harmonics if any
    var remSq = Math.max(sumSq / N - capturedSq, 0);
    var tailFr = 1, tailLoss = 0;
    if (remSq > 1e-6) {
      var tailDf = calcDowellFR(H + 1, fs, cfg.wireType, cfg.dim, scu, cfg.layers, rho, useDimRound, edgeEta, edgeFringe);
      tailFr = tailDf.fr;
      tailLoss = remSq * rdc * tailFr;
      pCu += tailLoss;
    }

    var pDc = iRms * iRms * rdc;
    var pAcOnly = Math.max(pCu - pDcOnly, 0);
    var iAcRms = Math.sqrt(Math.max(iRms * iRms - i0 * i0, 0));
    var frEff = pDc > 1e-12 ? (pCu / pDc) : fr1Info.fr;
    var racEff = rdc * frEff;

    return {
      wireType: cfg.wireType || 'round',
      fs: fs,
      maxH: H,
      scu: scu,
      lcu: lcu,
      tcu: tcu,
      dim: cfg.dim || 0.1,
      layers: cfg.layers || 1,
      edgeMode: cfg.edgeMode || 'concentric',
      edgeGroups: cfg.edgeGroups || 1,
      edgeGroupTurns: cfg.edgeGroupTurns || 1,
      edgeSym: cfg.edgeSym || 'sym',
      edgeNpar: cfg.edgeNpar || 1,
      edgeEta: fr1Info.edgeEta,
      edgeFringe: fr1Info.edgeFringe,
      fr1d1: fr1Info.fr1d,
      dBaseMm: fr1Info.dBaseMm,
      dEffMm: fr1Info.dEffMm,
      mEff: fr1Info.mEff,
      nStrands: fr1Info.nStrands,
      rho: rho,
      rdc: rdc,
      i0: i0,
      iRms: iRms,
      iAcRms: iAcRms,
      delta1Mm: fr1Info.deltaMm,
      x1: fr1Info.x,
      mReal1: fr1Info.mReal,
      dReal1: fr1Info.dReal,
      usedTaylor1: fr1Info.usedTaylor,
      fr1: fr1Info.fr,
      frEff: frEff,
      racEff: racEff,
      pDc: pDc,
      pDcOnly: pDcOnly,
      pAcOnly: pAcOnly,
      tailIrms: Math.sqrt(remSq),
      tailFr: tailFr,
      tailLoss: tailLoss,
      pCu: pCu,
      harmonics: harmList,
      allHarmonics: allHarmonics
    };
  }

  // Material-aware magnetic core temperature effects: core-loss multiplier fT(Tcore) and Curie-anchored Bsat(Tcore)
  function calcCoreTempEffects(coreCat, coreGrade, bsatRef, tCoreC) {
    var cat = coreCat || 'ferrite';
    var g = String(coreGrade || '').toUpperCase();
    var tCore = clamp(isFinite(tCoreC) ? tCoreC : 90, -20, 200);
    var bRef = Math.max(bsatRef || 0.41, 0.05);
    var tOpt = 90, tRef = 100, exp = 0.42, tCurie = 220, fTemp = 1.0;
    if (cat === 'ferrite') {
      tCurie = (g.indexOf('96') >= 0 || g.indexOf('51') >= 0 || g.indexOf('200') >= 0 || g.indexOf('97') >= 0)
        ? 230
        : ((g.indexOf('40') >= 0 || g.indexOf('44') >= 0) ? 215 : 220);
      fTemp = clamp(1 + 0.00014 * Math.pow(tCore - tOpt, 2), 0.90, 2.20);
    } else if (cat === 'powder') {
      tRef = 25; exp = 0.30; tCurie = 500;
      fTemp = clamp(1 + 0.0006 * (tCore - tOpt), 0.92, 1.12);
    } else {
      tRef = 25; exp = 0.32; tCurie = 570;
      fTemp = clamp(1 + 0.0004 * (tCore - tOpt), 0.95, 1.10);
    }
    var ratio = Math.max(tCurie - clamp(tCore, -40, tCurie - 2), 1) / Math.max(tCurie - tRef, 10);
    var bsatEff = clamp(bRef * Math.pow(ratio, exp), 0.04, bRef * 1.45);
    return { tCore: tCore, fTemp: fTemp, bsatRef: bRef, bsatEff: bsatEff, tCurie: tCurie, tOpt: tOpt };
  }

  // Exact iGSE core loss from switching-cycle flux density waveform
  function computeIgseCoreLoss(dBdtArr, deltaB, ae, ve, le, turns, kStein, alpha, beta, fs, bsat, matLabel) {
    var bsatUsed = Math.max(bsat || 0.40, 0.1);
    if (!isFinite(deltaB) || deltaB <= 1e-7 || ve <= 1e-12) {
      return {
        ae: ae,
        ve: Math.max(ve, 0),
        le: le,
        turns: turns,
        steinK: kStein,
        steinAlpha: alpha,
        steinBeta: beta,
        bsat: bsatUsed,
        matLabel: matLabel || '',
        ki: 0,
        deltaB: 0,
        bPk: 0,
        pvWm3: 0,
        pCore: 0,
        pGse: 0,
        satWarn: false
      };
    }
    var N = dBdtArr.length;
    // 64-point quadrature for I_alpha = (1/2pi) * integral |cos(theta)|^alpha dtheta
    var I_alpha = 0;
    var Q = 64;
    for (var q = 0; q < Q; q++) {
      var th = ((q + 0.5) / Q) * 2 * Math.PI;
      I_alpha += Math.pow(Math.max(Math.abs(Math.cos(th)), 1e-6), alpha);
    }
    I_alpha /= Q;

    var denom = Math.pow(1000 * 2 * Math.PI, alpha) * Math.pow(2, beta - alpha) * I_alpha;
    var ki = (1000 * kStein) / Math.max(denom, 1e-12);
    var dB = Math.max(deltaB, 1e-6);
    var dBPow = Math.pow(dB, beta - alpha);
    var sumRate = 0;
    for (var j = 0; j < N; j++) {
      sumRate += ki * Math.pow(Math.max(Math.abs(dBdtArr[j]), 1e-6), alpha) * dBPow;
    }
    var pvWm3 = sumRate / N;
    var pCore = ve * pvWm3;

    var bPk = 0.5 * deltaB;
    var fKhz = fs / 1000;
    var pGse = ve * 1000 * kStein * Math.pow(fKhz, alpha) * Math.pow(Math.max(bPk, 1e-5), beta);

    return {
      ae: ae,
      ve: ve,
      le: le,
      turns: turns,
      steinK: kStein,
      steinAlpha: alpha,
      steinBeta: beta,
      bsat: bsatUsed,
      matLabel: matLabel || '',
      ki: ki,
      deltaB: deltaB,
      bPk: bPk,
      pvWm3: pvWm3,
      pCore: pCore,
      pGse: pGse,
      satWarn: bPk > 0.85 * bsatUsed
    };
  }

  // Complex AC impedance ladder for Cac + 2-Stage Output LC Filter (Lf1-Cf1-Lf2-Cf2)
  function evalFilterLadderAtFreq(mag, freqHz) {
    var w = 2 * Math.PI * Math.max(freqHz, 1);
    var cAdd = function (a, b) { return [a[0] + b[0], a[1] + b[1]]; };
    var cMul = function (a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; };
    var cDiv = function (a, b) {
      var d = Math.max(b[0] * b[0] + b[1] * b[1], 1e-24);
      return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
    };
    var cPar = function (a, b) { return cDiv(cMul(a, b), cAdd(a, b)); };

    var cac = Math.max(mag.cac || 4.7e-6, 1e-9);
    var esrCac = Math.max(mag.esrCac || 0.015, 0);
    var lf1 = Math.max(mag.lf1 || 220e-6, 1e-9);
    var esrLf1 = Math.max(mag.esrLf1 || 0.018, 0);
    var cf1 = Math.max(mag.cf1 || 2.2e-6, 1e-9);
    var esrCf1 = Math.max(mag.esrCf1 || 0.012, 0);
    var lf2 = Math.max(mag.lf2 || 100e-6, 1e-9);
    var esrLf2 = Math.max(mag.esrLf2 || 0.012, 0);
    var cf2 = Math.max(mag.cf2 || 1.0e-6, 1e-9);
    var esrCf2 = Math.max(mag.esrCf2 || 0.010, 0);
    var lGrid = Math.max(typeof mag.lGrid === 'number' ? mag.lGrid : 20e-6, 1e-9);
    var rGrid = Math.max(typeof mag.rGrid === 'number' ? mag.rGrid : 0.05, 1e-4);

    var zGrid = [rGrid, w * lGrid];
    var zCf2 = [esrCf2, -1 / (w * cf2)];
    var zP2 = cPar(zCf2, zGrid);
    var zB2 = [esrLf2 + zP2[0], w * lf2 + zP2[1]];
    var zCf1 = [esrCf1, -1 / (w * cf1)];
    var zP1 = cPar(zCf1, zB2);
    var zB1 = [esrLf1 + zP1[0], w * lf1 + zP1[1]];
    var zCac = [esrCac, -1 / (w * cac)];
    var zIn = cPar(zCac, zB1);

    var rHf1 = cDiv(zCac, cAdd(zCac, zB1));       // I_Lf1 / I_cyc
    var rCac = cDiv(zB1, cAdd(zCac, zB1));        // I_Cac / I_cyc
    var rHf2 = cMul(rHf1, cDiv(zCf1, cAdd(zCf1, zB2))); // I_Lf2 / I_cyc
    var rCf1 = cMul(rHf1, cDiv(zB2, cAdd(zCf1, zB2)));  // I_Cf1 / I_cyc
    var rGridRatio = cMul(rHf2, cDiv(zCf2, cAdd(zCf2, zGrid))); // I_grid / I_cyc
    var rCf2 = cMul(rHf2, cDiv(zGrid, cAdd(zCf2, zGrid)));      // I_Cf2 / I_cyc

    return {
      cac: cac, esrCac: esrCac, lf1: lf1, esrLf1: esrLf1, cf1: cf1, esrCf1: esrCf1,
      lf2: lf2, esrLf2: esrLf2, cf2: cf2, esrCf2: esrCf2, lGrid: lGrid, rGrid: rGrid,
      zIn: zIn,
      hGrid: rGridRatio,
      kHf1: Math.hypot(rHf1[0], rHf1[1]),
      kCac: Math.hypot(rCac[0], rCac[1]),
      kHf2: Math.hypot(rHf2[0], rHf2[1]),
      kCf1: Math.hypot(rCf1[0], rCf1[1]),
      kCf2: Math.hypot(rCf2[0], rCf2[1]),
      kGrid: Math.hypot(rGridRatio[0], rGridRatio[1])
    };
  }

  function computeCapacitorAndFilterLosses(cycle, params) {
    var mag = params.mag;
    var fs = cycle.fsUsed || params.fs;
    var fg = params.fg || 50;
    var wg = 2 * Math.PI * fg;
    var fRes = evalFilterLadderAtFreq(mag, 2 * fs);

    var iRip0 = Math.sqrt(Math.max(cycle.metrics.icycRms * cycle.metrics.icycRms - cycle.metrics.icycAvg * cycle.metrics.icycAvg, 0));
    var vacAbs = Math.abs(cycle.mod.vac);
    var iacAbs = Math.abs(cycle.mod.iacInst);

    var iCacLf = wg * fRes.cac * vacAbs;
    var iCacHf = iRip0 * fRes.kCac;
    var iCacRms = Math.hypot(iCacLf, iCacHf);
    var cacEsrLoss = iCacRms * iCacRms * fRes.esrCac;

    var iLf1Hf = iRip0 * fRes.kHf1;
    var iLf1Rms = Math.hypot(iacAbs, iLf1Hf);
    var lf1Loss = iLf1Rms * iLf1Rms * fRes.esrLf1;

    var iCf1Lf = wg * fRes.cf1 * vacAbs;
    var iCf1Hf = iRip0 * fRes.kCf1;
    var iCf1Rms = Math.hypot(iCf1Lf, iCf1Hf);
    var cf1Loss = iCf1Rms * iCf1Rms * fRes.esrCf1;

    var iLf2Hf = iRip0 * fRes.kHf2;
    var iLf2Rms = Math.hypot(iacAbs, iLf2Hf);
    var lf2Loss = iLf2Rms * iLf2Rms * fRes.esrLf2;

    var iCf2Lf = wg * fRes.cf2 * vacAbs;
    var iCf2Hf = iRip0 * fRes.kCf2;
    var iCf2Rms = Math.hypot(iCf2Lf, iCf2Hf);
    var cf2Loss = iCf2Rms * iCf2Rms * fRes.esrCf2;

    var icdcRms = Math.sqrt(Math.max(cycle.metrics.idcRms * cycle.metrics.idcRms - cycle.metrics.idcAvg * cycle.metrics.idcAvg, 0));
    var esrCdc = Math.max(mag.esrCdc || 0.001, 0);
    var cdcEsrLoss = icdcRms * icdcRms * esrCdc;

    var irRms = cycle.metrics.irRms;
    var esrCr = Math.max(mag.esrCr || 0.012, 0);
    var crEsrLoss = irRms * irRms * esrCr;

    var rBusPri = Math.max(typeof mag.rBusPri === 'number' ? mag.rBusPri : 0.0005, 0);
    var busPriLoss = cycle.metrics.ipRms * cycle.metrics.ipRms * rBusPri;

    return {
      kHf1: fRes.kHf1,
      kHf2: fRes.kHf2,
      kGrid: fRes.kGrid,
      iRip0: iRip0,
      fRip: 2 * fs,
      cdc: { val: mag.cdc || 680e-6, esr: esrCdc, iRms: icdcRms, loss: cdcEsrLoss },
      cr: { val: params.cr, esr: esrCr, iRms: irRms, loss: crEsrLoss },
      cac: { val: fRes.cac, esr: fRes.esrCac, iLf: iCacLf, iHf: iCacHf, iRms: iCacRms, attFrac: fRes.kCac, loss: cacEsrLoss },
      busPri: { rBus: rBusPri, iRms: cycle.metrics.ipRms, loss: busPriLoss },
      lf1: { val: fRes.lf1, esr: fRes.esrLf1, iLf: iacAbs, iHf: iLf1Hf, iRms: iLf1Rms, attFrac: fRes.kHf1, loss: lf1Loss },
      cf1: { val: fRes.cf1, esr: fRes.esrCf1, iLf: iCf1Lf, iHf: iCf1Hf, iRms: iCf1Rms, attFrac: fRes.kCf1, loss: cf1Loss },
      lf2: { val: fRes.lf2, esr: fRes.esrLf2, iLf: iacAbs, iHf: iLf2Hf, iRms: iLf2Rms, attFrac: fRes.kHf2, loss: lf2Loss },
      cf2: { val: fRes.cf2, esr: fRes.esrCf2, iLf: iCf2Lf, iHf: iCf2Hf, iRms: iCf2Rms, attFrac: fRes.kCf2, loss: cf2Loss }
    };
  }

  function computeCycleLosses(cycle, params, fastMode) {
    var N = cycle.N;
    var fs = cycle.fsUsed || params.fs;
    var isCoupled = params.thermalMode === 'coupled';
    var tjPri = (isCoupled && typeof params.tjPri === 'number') ? params.tjPri : params.tj;
    var tjSec = (isCoupled && typeof params.tjSec === 'number') ? params.tjSec : params.tj;
    var priEff = getEffectiveDevice(params.priDev, params.priNpar);
    var secEff = getEffectiveDevice(params.secDev, params.secNpar);
    var mag = params.mag;

    var rds1Pri = priEff.rds25_1 * (1 + priEff.alphaT * (tjPri - 25));
    var rdsPri = rds1Pri / priEff.nPar;
    var rds1Sec = secEff.rds25_1 * (1 + secEff.alphaT * (tjSec - 25));
    var rdsSec = rds1Sec / secEff.nPar;

    var priCossMod = buildNonlinearCossModel(params.priDev, params.priNpar, params.vdc);
    var secCossMod = buildNonlinearCossModel(params.secDev, params.secNpar, Math.max(cycle.mod.vacAbs, 1));

    var devices = {};
    var priSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };
    var secSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };

    for (var sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      var nm = ALL_SWITCH_NAMES[sIdx];
      var isPri = nm.charAt(0) === 'S';
      var dEff = isPri ? priEff : secEff;
      var cMod = isPri ? priCossMod : secCossMod;
      var rds = isPri ? rdsPri : rdsSec;
      var rds1Tj = isPri ? rds1Pri : rds1Sec;
      var tjSide = isPri ? tjPri : tjSec;
      var dData = cycle.dev[nm];
      var zvs = cycle.zvsInfo[nm];

      var pCond = 0, pDiode = 0, sumIchSq = 0, sumIdi = 0, sumIdiSq = 0;
      for (var j = 0; j < N; j++) {
        var ich = dData.iCh[j];
        var idi = dData.iDiode[j];
        if (ich !== 0) {
          var ichSq = ich * ich;
          sumIchSq += ichSq;
          pCond += ichSq * rds;
        }
        if (idi > 0) {
          sumIdi += idi;
          sumIdiSq += idi * idi;
          pDiode += dEff.vf * idi + dEff.rdEff * idi * idi;
        }
      }
      pCond /= N;
      pDiode /= N;

      var pOn = 0;
      var vSw = zvs.vSw;
      var eOssSw = 2 * dEff.nPar * cMod.eOss1(vSw);
      if (zvs.status === 'HARD') {
        pOn = (0.5 * vSw * Math.abs(zvs.iOn) * dEff.tr + eOssSw + vSw * dEff.qrrEff) * fs;
      } else if (zvs.status === 'PARTIAL_ZVS') {
        var vRem = typeof zvs.vdsAtOn === 'number' ? zvs.vdsAtOn : ((1 - zvs.zvsPartialFrac) * vSw);
        var eRem = 2 * dEff.nPar * cMod.eOss1(vRem);
        var overlapPart = zvs.iOn > 0 ? (0.5 * vRem * zvs.iOn * dEff.tr) : 0;
        pOn = (eRem + overlapPart) * fs;
      }

      var pOff = 0, eSnub = 0, eLinear = 0;
      if (zvs.status !== 'LINE_ON' && zvs.status !== 'OFF_IDLE' && Math.abs(zvs.iOff) > 0.05) {
        var iOffAbs = Math.abs(zvs.iOff);
        var cOffEq = 2 * dEff.nPar * (params.useNonlinearDeadtime !== false ? cMod.cossEr : dEff.coss_1);
        eSnub = (iOffAbs * dEff.tf) * (iOffAbs * dEff.tf) / (24 * Math.max(cOffEq, 1e-12));
        eLinear = 0.5 * vSw * iOffAbs * dEff.tf;
        pOff = Math.min(eSnub, eLinear) * fs;
      }

      var pGate = 0, fSwUsed = 0;
      if (zvs.status !== 'LINE_ON' && zvs.status !== 'OFF_IDLE') {
        fSwUsed = fs;
        pGate = dEff.qgEff * dEff.vgs * fs;
      } else if (zvs.status === 'LINE_ON') {
        fSwUsed = params.fg;
        pGate = dEff.qgEff * dEff.vgs * params.fg;
      }

      var tot = pCond + pOn + pOff + pDiode + pGate;
      devices[nm] = {
        name: nm, isPri: isPri, nPar: dEff.nPar,
        cond: pCond, on: pOn, off: pOff, diode: pDiode, gate: pGate, total: tot,
        singleDieLoss: tot / dEff.nPar,
        status: zvs.status,
        detail: {
          nPar: dEff.nPar,
          rds25: dEff.rds25_1, rds25Eff: dEff.rds25Eff, rds1Tj: rds1Tj, rdsTj: rds, tj: tjSide, alphaT: dEff.alphaT,
          iChRms: Math.sqrt(sumIchSq / N),
          iDieRms: Math.sqrt(sumIchSq / N) / dEff.nPar,
          iDiodeAvg: sumIdi / N,
          iDiodeRms: Math.sqrt(sumIdiSq / N),
          vSw: vSw, vdsAtOn: zvs.vdsAtOn || 0,
          iOn: zvs.iOn, iOff: zvs.iOff,
          iZvsMin: zvs.iZvsMin, zvsPartialFrac: zvs.zvsPartialFrac || 0,
          qReq: zvs.qReq || 0, qDel: zvs.qDel || 0, eReq: zvs.eReq || 0, eInd: zvs.eInd || 0,
          rebound: !!zvs.rebound,
          tr: dEff.tr, tf: dEff.tf, coss: dEff.cossEff, coss1: dEff.coss_1,
          cossTr: cMod.cossTr, cossEr: cMod.cossEr,
          vf: dEff.vf, rd: dEff.rdEff, qrr: dEff.qrrEff, qg: dEff.qgEff, vgs: dEff.vgs,
          fSwUsed: fSwUsed, eSnub: eSnub, eLinear: eLinear, isLineAvg: false
        }
      };

      var acc = isPri ? priSum : secSum;
      acc.cond += pCond; acc.on += pOn; acc.off += pOff; acc.diode += pDiode; acc.gate += pGate; acc.total += tot;
    }

    var dftH = fastMode ? 5 : 15;
    var tTrTemp = (isCoupled && typeof params.tTr === 'number') ? params.tTr : (mag.trpTcu || 95);
    var tLrTemp = (isCoupled && typeof params.tLr === 'number') ? params.tLr : (mag.lrTcu || 90);
    var isIpos = !!cycle.isIpos || params.trConfig === 'ipos';
    var useTrShared = isIpos && !!mag.trSharedCore;
    var useLrTrShared = !!mag.lrTrSharedCore;

    // Helper for concise copper specification label
    function buildWireSpec(m, prefix, k2dOverride) {
      var wt = m[prefix + 'WireType'] || 'flat';
      if (wt === 'flat') {
        var h = m[prefix + 'FlatThick'];
        var w = m[prefix + 'FlatWidth'];
        var np = m[prefix + 'FlatNpar'];
        return (isFinite(h) && isFinite(w) && isFinite(np))
          ? (h.toFixed(2) + '×' + w.toFixed(1) + 'mm ×' + Math.round(np) + '并')
          : '';
      }
      if (wt === 'edge') {
        var et = m[prefix + 'EdgeThick'];
        var ew = m[prefix + 'EdgeWidth'];
        var npE = Math.max(Math.round(isFinite(m[prefix + 'EdgeNpar']) ? m[prefix + 'EdgeNpar'] : 1), 1);
        var emode = m[prefix + 'EdgeMode'] || 'concentric';
        var layE = m[prefix + 'EdgeLayers'];
        var layEff = isFinite(m[prefix + 'Layers']) ? m[prefix + 'Layers'] : (isFinite(layE) ? layE : 1);
        var etaE = m[prefix + 'EdgeEta'];
        var k2dE = (typeof k2dOverride === 'number' && isFinite(k2dOverride)) ? k2dOverride : m[prefix + 'EdgeFringe'];
        var autoE = m[prefix + 'EdgeAutoK2d'] !== false;
        var lgE = m[prefix + 'EdgeLg'];
        var ngE = Math.max(Math.round(m[prefix + 'EdgeNg'] || 1), 1);
        var gapTag = (autoE && isFinite(lgE) && lgE > 0.01) ? (' · lg=' + lgE.toFixed(1) + 'mm/' + ngE + '段') : '';
        if (emode === 'interleaved') {
          var groups = Math.max(Math.round(m[prefix + 'EdgeGroups'] || 1), 1);
          var sym = (m[prefix + 'EdgeSym'] === 'asym') ? 'asym' : 'sym';
          return (isFinite(et) && isFinite(ew))
            ? (et.toFixed(2) + '×' + ew.toFixed(1) + 'mm · ' + groups + '组×' + npE + '并(共' + (groups * npE) + '股) · ' + (sym === 'asym' ? '非对称交错' : '对称交错') + ' m=' + layEff.toFixed(2) + ' · ηr=' + (isFinite(etaE) ? etaE : 0.80).toFixed(2) + ' · k2D=' + (isFinite(k2dE) ? k2dE : 1.00).toFixed(2) + gapTag)
            : '';
        }
        return (isFinite(et) && isFinite(ew))
          ? (et.toFixed(2) + '×' + ew.toFixed(1) + 'mm ×' + npE + '并 · m=' + (isFinite(layE) ? layE : 1) + ' · η=' + (isFinite(etaE) ? etaE : 0.80).toFixed(2) + ' · k2D=' + (isFinite(k2dE) ? k2dE : 1.00).toFixed(2) + gapTag)
          : '';
      }
      if (wt === 'litz') {
        var ds = m[prefix + 'LitzD'];
        var ns = m[prefix + 'LitzStrands'];
        return (isFinite(ds) && isFinite(ns))
          ? ('Ø' + ds.toFixed(2) + 'mm ×' + Math.round(ns) + '股')
          : '';
      }
      if (wt === 'round') {
        var dr = m[prefix + 'RoundD'];
        var nr = m[prefix + 'RoundNpar'];
        return (isFinite(dr) && isFinite(nr))
          ? ('Ø' + dr.toFixed(2) + 'mm ×' + Math.round(nr) + '并')
          : '';
      }
      if (wt === 'pcb') {
        var oz = m[prefix + 'PcbOz'];
        var wp = m[prefix + 'PcbWidth'];
        var nlp = m[prefix + 'PcbLayers'];
        return (isFinite(oz) && isFinite(wp) && isFinite(nlp))
          ? (oz + 'oz ×' + wp.toFixed(1) + 'mm ×' + Math.round(nlp) + '层')
          : '';
      }
      return '';
    }

    function resolveEdgeFringe(m, prefix, corePrefix, tcu, fsHz) {
      var defK = (prefix === 'lr') ? 1.35 : 1.00;
      var defLg = (prefix === 'lr') ? 1.2 : 0.0;
      var auto = m[prefix + 'EdgeAutoK2d'] !== false;
      var lgMm = (typeof m[prefix + 'EdgeLg'] === 'number' && isFinite(m[prefix + 'EdgeLg'])) ? m[prefix + 'EdgeLg'] : defLg;
      var nGaps = Math.max(Math.round(m[prefix + 'EdgeNg'] || 1), 1);
      var dGapMm = (typeof m[prefix + 'EdgeDgap'] === 'number' && isFinite(m[prefix + 'EdgeDgap'])) ? m[prefix + 'EdgeDgap'] : 2.0;
      var k2d = (typeof m[prefix + 'EdgeFringe'] === 'number' && isFinite(m[prefix + 'EdgeFringe'])) ? m[prefix + 'EdgeFringe'] : defK;
      if (auto && (m[prefix + 'WireType'] === 'edge')) {
        var leM = corePrefix === 'tr' ? (m.leTr || 0.120) : (corePrefix === 'tr2' ? (m.leTr2 || 0.120) : (m.leLr || 0.109));
        var res = calcEdgeFringingK2D({
          tMm: m[prefix + 'EdgeThick'] || 0.50,
          wMm: m[prefix + 'EdgeWidth'] || 6.0,
          layers: m[prefix + 'Layers'] || m[prefix + 'EdgeLayers'] || 1,
          edgeMode: m[prefix + 'EdgeMode'] || 'concentric',
          eta: (typeof m[prefix + 'EdgeEta'] === 'number') ? m[prefix + 'EdgeEta'] : 0.80,
          lgMm: lgMm,
          nGaps: nGaps,
          dGapMm: dGapMm,
          leMm: leM * 1e3,
          coreCat: m[corePrefix + 'CoreCat'] || (corePrefix === 'lr' ? 'powder' : 'ferrite'),
          f1: fsHz,
          tcu: tcu
        });
        k2d = res.k2d;
      }
      return { k2d: k2d, auto: auto, lgMm: lgMm, nGaps: nGaps, dGapMm: dGapMm };
    }

    // 1. Transformer T1 (or single Tr) winding copper & flux-rate waveform
    var itrp1Wave = (isIpos && cycle.itrp1) ? cycle.itrp1 : cycle.itrp;
    var itrs1Wave = (isIpos && cycle.itrs1) ? cycle.itrs1 : cycle.itrs;
    var trpTcuVal = isCoupled ? tTrTemp : (mag.trpTcu || 95);
    var trpFr = resolveEdgeFringe(mag, 'trp', 'tr', trpTcuVal, fs);
    var trpCu = computeWindingCopper(itrp1Wave, {
      wireType: mag.trpWireType || 'flat',
      scu: mag.trpScu || 14.0,
      lcu: mag.trpLcu || 0.36,
      tcu: trpTcuVal,
      dim: mag.trpDim || 0.25,
      layers: mag.trpLayers || 2,
      edgeMode: mag.trpEdgeMode || 'concentric',
      edgeGroups: mag.trpEdgeGroups || 4,
      edgeGroupTurns: mag.trpEdgeGroupTurns || 2,
      edgeSym: mag.trpEdgeSym || 'sym',
      edgeNpar: mag.trpEdgeNpar || 1,
      edgeEta: (typeof mag.trpEdgeEta === 'number') ? mag.trpEdgeEta : 0.80,
      edgeFringe: trpFr.k2d,
      useDimForRound: true
    }, fs, dftH);
    trpCu.edgeAutoK2d = trpFr.auto; trpCu.edgeLg = trpFr.lgMm; trpCu.edgeNg = trpFr.nGaps; trpCu.edgeDgap = trpFr.dGapMm;
    trpCu.wireSpec = buildWireSpec(mag, 'trp', trpFr.k2d);

    var trsTcuVal = isCoupled ? tTrTemp : (mag.trsTcu || 95);
    var trsFr = resolveEdgeFringe(mag, 'trs', 'tr', trsTcuVal, fs);
    var trsCu = computeWindingCopper(itrs1Wave, {
      wireType: mag.trsWireType || 'litz',
      scu: mag.trsScu || 2.5,
      lcu: mag.trsLcu || 2.40,
      tcu: trsTcuVal,
      dim: mag.trsDim || 0.10,
      layers: mag.trsLayers || 3,
      edgeMode: mag.trsEdgeMode || 'concentric',
      edgeGroups: mag.trsEdgeGroups || 1,
      edgeGroupTurns: mag.trsEdgeGroupTurns || 3,
      edgeSym: mag.trsEdgeSym || 'sym',
      edgeNpar: mag.trsEdgeNpar || 1,
      edgeEta: (typeof mag.trsEdgeEta === 'number') ? mag.trsEdgeEta : 0.80,
      edgeFringe: trsFr.k2d,
      useDimForRound: true
    }, fs, dftH);
    trsCu.edgeAutoK2d = trsFr.auto; trsCu.edgeLg = trsFr.lgMm; trsCu.edgeNg = trsFr.nGaps; trsCu.edgeDgap = trsFr.dGapMm;
    trsCu.wireSpec = buildWireSpec(mag, 'trs', trsFr.k2d);

    // Optional T2 winding copper in IPOS mode
    var tr2pCu = null, tr2sCu = null;
    if (isIpos) {
      var itrp2Wave = cycle.itrp2 || cycle.itrp;
      var itrs2Wave = cycle.itrs2 || cycle.itrs;
      var tr2pTcuVal = isCoupled ? tTrTemp : (mag.tr2pTcu || 95);
      var tr2pFr = resolveEdgeFringe(mag, 'tr2p', 'tr2', tr2pTcuVal, fs);
      tr2pCu = computeWindingCopper(itrp2Wave, {
        wireType: mag.tr2pWireType || 'flat',
        scu: mag.tr2pScu || 14.0,
        lcu: mag.tr2pLcu || 0.36,
        tcu: tr2pTcuVal,
        dim: mag.tr2pDim || 0.25,
        layers: mag.tr2pLayers || 2,
        edgeMode: mag.tr2pEdgeMode || 'concentric',
        edgeGroups: mag.tr2pEdgeGroups || 4,
        edgeGroupTurns: mag.tr2pEdgeGroupTurns || 2,
        edgeSym: mag.tr2pEdgeSym || 'sym',
        edgeNpar: mag.tr2pEdgeNpar || 1,
        edgeEta: (typeof mag.tr2pEdgeEta === 'number') ? mag.tr2pEdgeEta : 0.80,
        edgeFringe: tr2pFr.k2d,
        useDimForRound: true
      }, fs, dftH);
      tr2pCu.edgeAutoK2d = tr2pFr.auto; tr2pCu.edgeLg = tr2pFr.lgMm; tr2pCu.edgeNg = tr2pFr.nGaps; tr2pCu.edgeDgap = tr2pFr.dGapMm;
      tr2pCu.wireSpec = buildWireSpec(mag, 'tr2p', tr2pFr.k2d);
      var tr2sTcuVal = isCoupled ? tTrTemp : (mag.tr2sTcu || 95);
      var tr2sFr = resolveEdgeFringe(mag, 'tr2s', 'tr2', tr2sTcuVal, fs);
      tr2sCu = computeWindingCopper(itrs2Wave, {
        wireType: mag.tr2sWireType || 'litz',
        scu: mag.tr2sScu || 2.5,
        lcu: mag.tr2sLcu || 1.25,
        tcu: tr2sTcuVal,
        dim: mag.tr2sDim || 0.10,
        layers: mag.tr2sLayers || 2,
        edgeMode: mag.tr2sEdgeMode || 'concentric',
        edgeGroups: mag.tr2sEdgeGroups || 1,
        edgeGroupTurns: mag.tr2sEdgeGroupTurns || 3,
        edgeSym: mag.tr2sEdgeSym || 'sym',
        edgeNpar: mag.tr2sEdgeNpar || 1,
        edgeEta: (typeof mag.tr2sEdgeEta === 'number') ? mag.tr2sEdgeEta : 0.80,
        edgeFringe: tr2sFr.k2d,
        useDimForRound: true
      }, fs, dftH);
      tr2sCu.edgeAutoK2d = tr2sFr.auto; tr2sCu.edgeLg = tr2sFr.lgMm; tr2sCu.edgeNg = tr2sFr.nGaps; tr2sCu.edgeDgap = tr2sFr.dGapMm;
      tr2sCu.wireSpec = buildWireSpec(mag, 'tr2s', tr2sFr.k2d);
    }

    // Core geometry & non-overlapping volume allocation (independent legs vs shared legs)
    var npTr = Math.max(mag.np || 3, 1);
    var aeTr = Math.max(mag.aeTr || 3.5e-4, 1e-8);
    var veTr1Full = Math.max(mag.veTr || 4.2e-5, 1e-9);
    var leTr = Math.max(mag.leTr || 0.120, 1e-4);

    var npTr2 = Math.max(mag.np2 || 3, 1);
    var aeTr2 = Math.max(mag.aeTr2 || 3.5e-4, 1e-8);
    var veTr2Full = Math.max(mag.veTr2 || 4.2e-5, 1e-9);
    var leTr2 = Math.max(mag.leTr2 || 0.120, 1e-4);

    var nLr = Math.max(mag.nLr || 12, 1);
    var aeLr = Math.max(mag.aeLr || 2.2e-4, 1e-8);
    var veLrFull = Math.max(mag.veLr || 2.4e-5, 1e-9);
    var leLr = Math.max(mag.leLr || 0.109, 1e-4);

    var veTrShReq = useTrShared ? Math.max(mag.trShareVe || 1.6e-5, 1e-9) : 0;
    var veLrTrShReq = useLrTrShared ? Math.max(mag.lrTrShareVe || 1.4e-5, 1e-9) : 0;

    var veTrSh1 = useTrShared ? Math.min(0.5 * veTrShReq, 0.85 * veTr1Full) : 0;
    var veTrSh2 = useTrShared ? Math.min(0.5 * veTrShReq, 0.85 * veTr2Full) : 0;
    var veTrSh = veTrSh1 + veTrSh2;
    var ve1After = Math.max(veTr1Full - veTrSh1, 0);
    var ve2Ind = isIpos ? Math.max(veTr2Full - veTrSh2, 0) : 0;

    var veLrShA = useLrTrShared ? Math.min(0.5 * veLrTrShReq, 0.85 * ve1After) : 0;
    var veLrShB = useLrTrShared ? Math.min(0.5 * veLrTrShReq, 0.85 * veLrFull) : 0;
    var veLrTrSh = veLrShA + veLrShB;
    var ve1Ind = Math.max(ve1After - veLrShA, 0);
    var veLrInd = Math.max(veLrFull - veLrShB, 0);

    var vabAvg = 0;
    for (j = 0; j < N; j++) vabAvg += cycle.vab[j];
    vabAvg /= N;
    var dPhi1 = new Float64Array(N);
    var dPhi2 = new Float64Array(N);
    var dBdtTr = new Float64Array(N);
    var dBdtTr2 = new Float64Array(N);
    var phi1 = 0, phi1Min = 0, phi1Max = 0;
    var phi1Arr = new Float64Array(N);
    var phi2Arr = new Float64Array(N);
    var phi1 = 0, phi1Sum = 0;
    var phi2 = 0, phi2Sum = 0;
    for (j = 0; j < N; j++) {
      var vNet = cycle.vab[j] - vabAvg;
      var dp1 = vNet / npTr;
      var dp2 = vNet / npTr2;
      dPhi1[j] = dp1;
      dPhi2[j] = dp2;
      dBdtTr[j] = dp1 / aeTr;
      dBdtTr2[j] = dp2 / aeTr2;
      phi1 += dp1 * cycle.dt;
      phi2 += dp2 * cycle.dt;
      phi1Arr[j] = phi1;
      phi2Arr[j] = phi2;
      phi1Sum += phi1;
      phi2Sum += phi2;
    }
    var phi1Mean = phi1Sum / N;
    var phi2Mean = phi2Sum / N;
    var phi1Min = 0, phi1Max = 0, phi1Pk = 0;
    var phi2Min = 0, phi2Max = 0, phi2Pk = 0;
    for (j = 0; j < N; j++) {
      var p1z = phi1Arr[j] - phi1Mean;
      var p2z = phi2Arr[j] - phi2Mean;
      phi1Arr[j] = p1z;
      phi2Arr[j] = p2z;
      if (j === 0 || p1z < phi1Min) phi1Min = p1z;
      if (j === 0 || p1z > phi1Max) phi1Max = p1z;
      if (j === 0 || p2z < phi2Min) phi2Min = p2z;
      if (j === 0 || p2z > phi2Max) phi2Max = p2z;
      var ap1 = Math.abs(p1z), ap2 = Math.abs(p2z);
      if (ap1 > phi1Pk) phi1Pk = ap1;
      if (ap2 > phi2Pk) phi2Pk = ap2;
    }
    var dPhi1PkPk = Math.max(phi1Max - phi1Min, 0);
    var dPhi2PkPk = Math.max(phi2Max - phi2Min, 0);
    var deltaBTr = Math.max(dPhi1PkPk / aeTr, 1e-6);
    var trMatLabel = ((mag.trCoreVendor || '东磁') + ' ' + (mag.trCoreGrade || 'DMR95')).trim();
    var tCoreTr = isCoupled ? tTrTemp : ((typeof mag.trTcore === 'number' && isFinite(mag.trTcore)) ? mag.trTcore : 90);
    var trTempEff = calcCoreTempEffects(mag.trCoreCat || 'ferrite', mag.trCoreGrade || 'DMR95', mag.trBsat || 0.41, tCoreTr);
    var trCoreInfo = computeIgseCoreLoss(dBdtTr, deltaBTr, aeTr, ve1Ind, leTr, npTr, mag.steinK || 24.5, mag.steinAlpha || 1.42, mag.steinBeta || 2.68, fs, trTempEff.bsatEff, trMatLabel);
    var fTrT = trTempEff.fTemp;
    trCoreInfo.pCore *= fTrT;
    trCoreInfo.pGse *= fTrT;
    trCoreInfo.tCore = trTempEff.tCore;
    trCoreInfo.fTemp = fTrT;
    trCoreInfo.bsatRef = trTempEff.bsatRef;
    trCoreInfo.bsatEff = trTempEff.bsatEff;
    trCoreInfo.coreModelName = mag.trCoreModelName || '';
    trCoreInfo.veFull = veTr1Full;
    trCoreInfo.veInd = ve1Ind;
    trCoreInfo.phiPk = phi1Pk;
    trCoreInfo.bPk = phi1Pk / aeTr;
    trCoreInfo.satWarn = trCoreInfo.bPk > 0.85 * trTempEff.bsatEff;

    var tr2CoreInfo = null;
    var tr2TempEff = null;
    var tCoreTr2 = tCoreTr;
    if (isIpos) {
      var deltaBTr2 = Math.max(dPhi2PkPk / aeTr2, 1e-6);
      var tr2MatLabel = ((mag.tr2CoreVendor || '东磁') + ' ' + (mag.tr2CoreGrade || 'DMR95')).trim();
      tCoreTr2 = isCoupled ? tTrTemp : ((typeof mag.tr2Tcore === 'number' && isFinite(mag.tr2Tcore)) ? mag.tr2Tcore : 90);
      tr2TempEff = calcCoreTempEffects(mag.tr2CoreCat || 'ferrite', mag.tr2CoreGrade || 'DMR95', mag.tr2Bsat || 0.41, tCoreTr2);
      tr2CoreInfo = computeIgseCoreLoss(dBdtTr2, deltaBTr2, aeTr2, ve2Ind, leTr2, npTr2, mag.steinK2 || 24.5, mag.steinAlpha2 || 1.42, mag.steinBeta2 || 2.68, fs, tr2TempEff.bsatEff, tr2MatLabel);
      tr2CoreInfo.pCore *= tr2TempEff.fTemp;
      tr2CoreInfo.pGse *= tr2TempEff.fTemp;
      tr2CoreInfo.tCore = tr2TempEff.tCore;
      tr2CoreInfo.fTemp = tr2TempEff.fTemp;
      tr2CoreInfo.bsatRef = tr2TempEff.bsatRef;
      tr2CoreInfo.bsatEff = tr2TempEff.bsatEff;
      tr2CoreInfo.coreModelName = mag.tr2CoreModelName || '';
      tr2CoreInfo.veFull = veTr2Full;
      tr2CoreInfo.veInd = ve2Ind;
      tr2CoreInfo.phiPk = phi2Pk;
      tr2CoreInfo.bPk = phi2Pk / aeTr2;
      tr2CoreInfo.satWarn = tr2CoreInfo.bPk > 0.85 * tr2TempEff.bsatEff;
    }

    // 2. Resonant Inductor Lr winding copper & iGSE core loss from ir(t) (computed before shared cores so dPhiLr/phiLrArr are available)
    var lrTcuVal = isCoupled ? tLrTemp : (mag.lrTcu || 90);
    var lrFr = resolveEdgeFringe(mag, 'lr', 'lr', lrTcuVal, fs);
    var lrCu = computeWindingCopper(cycle.ir, {
      wireType: mag.lrWireType || 'litz',
      scu: mag.lrScu || 3.0,
      lcu: mag.lrLcu || 1.10,
      tcu: lrTcuVal,
      dim: mag.lrDim || 0.10,
      layers: mag.lrLayers || 2,
      edgeMode: mag.lrEdgeMode || 'concentric',
      edgeGroups: mag.lrEdgeGroups || 1,
      edgeGroupTurns: mag.lrEdgeGroupTurns || 2,
      edgeSym: mag.lrEdgeSym || 'sym',
      edgeNpar: mag.lrEdgeNpar || 1,
      edgeEta: (typeof mag.lrEdgeEta === 'number') ? mag.lrEdgeEta : 0.80,
      edgeFringe: lrFr.k2d,
      useDimForRound: true
    }, fs, dftH);
    lrCu.edgeAutoK2d = lrFr.auto; lrCu.edgeLg = lrFr.lgMm; lrCu.edgeNg = lrFr.nGaps; lrCu.edgeDgap = lrFr.dGapMm;
    lrCu.wireSpec = buildWireSpec(mag, 'lr', lrFr.k2d);

    var irMin = 1e9, irMax = -1e9, phiLrPk = 0;
    var phiLrArr = new Float64Array(N);
    var dPhiLr = new Float64Array(N);
    var dBdtLr = new Float64Array(N);
    var twoDt = 2 * cycle.dt;
    for (j = 0; j < N; j++) {
      var irVal = cycle.ir[j];
      if (irVal < irMin) irMin = irVal;
      if (irVal > irMax) irMax = irVal;
      var pLrInst = (params.lr * irVal) / nLr;
      phiLrArr[j] = pLrInst;
      var apLr = Math.abs(pLrInst);
      if (apLr > phiLrPk) phiLrPk = apLr;
      var irNext = cycle.ir[(j + 1) % N];
      var irPrev = cycle.ir[(j - 1 + N) % N];
      var diDt = (irNext - irPrev) / twoDt;
      var dpLr = (params.lr * diDt) / nLr;
      dPhiLr[j] = dpLr;
      dBdtLr[j] = dpLr / aeLr;
    }
    var dPhiLrPkPk = Math.max((params.lr * (irMax - irMin)) / nLr, 0);
    var deltaBLr = Math.max(dPhiLrPkPk / aeLr, 1e-6);
    var lrMatLabel = ((mag.lrCoreVendor || '铂科') + ' ' + (mag.lrCoreGrade || 'NPV')).trim();
    var tCoreLr = isCoupled ? tLrTemp : ((typeof mag.lrTcore === 'number' && isFinite(mag.lrTcore)) ? mag.lrTcore : 90);
    var lrTempEff = calcCoreTempEffects(mag.lrCoreCat || 'powder', mag.lrCoreGrade || 'NPV', mag.lrBsat || 1.25, tCoreLr);
    var lrCoreInfo = computeIgseCoreLoss(dBdtLr, deltaBLr, aeLr, veLrInd, leLr, nLr, mag.lrSteinK || 64.0, mag.lrSteinAlpha || 1.42, mag.lrSteinBeta || 2.15, fs, lrTempEff.bsatEff, lrMatLabel);
    lrCoreInfo.pCore *= lrTempEff.fTemp;
    lrCoreInfo.pGse *= lrTempEff.fTemp;
    lrCoreInfo.tCore = lrTempEff.tCore;
    lrCoreInfo.fTemp = lrTempEff.fTemp;
    lrCoreInfo.bsatRef = lrTempEff.bsatRef;
    lrCoreInfo.bsatEff = lrTempEff.bsatEff;
    lrCoreInfo.coreModelName = mag.lrCoreModelName || '';
    lrCoreInfo.veFull = veLrFull;
    lrCoreInfo.veInd = veLrInd;
    lrCoreInfo.phiPk = phiLrPk;
    lrCoreInfo.bPk = phiLrPk / aeLr;
    lrCoreInfo.satWarn = lrCoreInfo.bPk > 0.85 * lrTempEff.bsatEff;

    // Shared-core magnetic flux split ratios (clamped 0..1)
    var kA1 = clamp(typeof mag.trShareK1 === 'number' && isFinite(mag.trShareK1) ? mag.trShareK1 : 0.50, 0, 1);
    var kA2 = clamp(typeof mag.trShareK2 === 'number' && isFinite(mag.trShareK2) ? mag.trShareK2 : 0.50, 0, 1);
    var kALr = (useTrShared && useLrTrShared) ? clamp(typeof mag.trShareKLr === 'number' && isFinite(mag.trShareKLr) ? mag.trShareKLr : 0.20, 0, 1) : 0;
    var kB1 = clamp(typeof mag.lrTrShareK1 === 'number' && isFinite(mag.lrTrShareK1) ? mag.lrTrShareK1 : 0.50, 0, 1);
    var kBLr = clamp(typeof mag.lrTrShareKLr === 'number' && isFinite(mag.lrTrShareKLr) ? mag.lrTrShareKLr : 0.75, 0, 1);
    var lrHasOuterLeg = !!mag.lrHasOuterLeg;
    var polTrStr = mag.trSharePol === 'additive' ? 'additive' : 'subtractive';
    var polTr = polTrStr === 'additive' ? 1 : -1;
    var polLrStr = mag.lrTrSharePol === 'additive' ? 'additive' : 'subtractive';
    var polLr = polLrStr === 'additive' ? 1 : -1;

    // Shared Core ①: T1 + T2 (and optional Lr cross-flux) superposition on shared leg A
    var trSharedCoreInfo = null;
    if (useTrShared) {
      var aeTrSh = Math.max(mag.trShareAe || 1.75e-4, 1e-8);
      var dBdtShTr = new Float64Array(N);
      var phiShAMin = 0, phiShAMax = 0, phiShAPk = 0, phi12Pk = 0;
      for (j = 0; j < N; j++) {
        var dPhiShA = kA1 * dPhi1[j] + polTr * kA2 * dPhi2[j] + polLr * kALr * dPhiLr[j];
        var p12Inst = kA1 * phi1Arr[j] + polTr * kA2 * phi2Arr[j];
        var phiShA = p12Inst + polLr * kALr * phiLrArr[j];
        dBdtShTr[j] = dPhiShA / aeTrSh;
        if (j === 0 || phiShA < phiShAMin) phiShAMin = phiShA;
        if (j === 0 || phiShA > phiShAMax) phiShAMax = phiShA;
        var aShA = Math.abs(phiShA);
        if (aShA > phiShAPk) phiShAPk = aShA;
        var a12 = Math.abs(p12Inst);
        if (a12 > phi12Pk) phi12Pk = a12;
      }
      var deltaBShTr = Math.max(phiShAMax - phiShAMin, 0) / aeTrSh;
      var bMaxShTr = phiShAPk / aeTrSh;
      var phiShAEnv = phi12Pk + kALr * phiLrPk;
      var bEnvShTr = (kALr > 0) ? (phiShAEnv / aeTrSh) : bMaxShTr;
      var bsatShTr = tr2TempEff ? Math.min(trTempEff.bsatEff, tr2TempEff.bsatEff) : trTempEff.bsatEff;
      trSharedCoreInfo = computeIgseCoreLoss(dBdtShTr, deltaBShTr, aeTrSh, veTrSh, leTr, npTr, mag.steinK || 24.5, mag.steinAlpha || 1.42, mag.steinBeta || 2.68, fs, bsatShTr, trMatLabel + ' (共用)');
      trSharedCoreInfo.pCore *= fTrT;
      trSharedCoreInfo.pGse *= fTrT;
      trSharedCoreInfo.tCore = trTempEff.tCore;
      trSharedCoreInfo.fTemp = fTrT;
      trSharedCoreInfo.bsatRef = trTempEff.bsatRef;
      trSharedCoreInfo.bsatEff = bsatShTr;
      trSharedCoreInfo.bPk = bMaxShTr;
      trSharedCoreInfo.bEnv = bEnvShTr;
      trSharedCoreInfo.satWarn = bMaxShTr > 0.85 * bsatShTr;
      trSharedCoreInfo.pol = polTrStr;
      trSharedCoreInfo.polLr = polLrStr;
      trSharedCoreInfo.k1 = kA1;
      trSharedCoreInfo.k2 = kA2;
      trSharedCoreInfo.kLr = kALr;
      trSharedCoreInfo.phi1Pk = kA1 * phi1Pk;
      trSharedCoreInfo.phi2Pk = kA2 * phi2Pk;
      trSharedCoreInfo.phiLrPk = kALr * phiLrPk;
      trSharedCoreInfo.phiShPk = phiShAPk;
      trSharedCoreInfo.cancelPct = (1 - phiShAPk / Math.max(kA1 * phi1Pk + kA2 * phi2Pk + kALr * phiLrPk, 1e-12)) * 100;
      trSharedCoreInfo.veFromA = veTrSh1;
      trSharedCoreInfo.veFromB = veTrSh2;
      trSharedCoreInfo.veReq = veTrShReq;
    }

    // Shared Core ②: Lr + Tr(T1) flux superposition on shared leg B
    var lrTrSharedCoreInfo = null;
    if (useLrTrShared) {
      var aeLrTrSh = Math.max(mag.lrTrShareAe || 2.0e-4, 1e-8);
      var dBdtShLr = new Float64Array(N);
      var phiShBMin = 0, phiShBMax = 0, phiShBPk = 0;
      for (j = 0; j < N; j++) {
        var dPhiShB = kB1 * dPhi1[j] + polLr * kBLr * dPhiLr[j];
        var phiShB = kB1 * phi1Arr[j] + polLr * kBLr * phiLrArr[j];
        dBdtShLr[j] = dPhiShB / aeLrTrSh;
        if (j === 0 || phiShB < phiShBMin) phiShBMin = phiShB;
        if (j === 0 || phiShB > phiShBMax) phiShBMax = phiShB;
        var aShB = Math.abs(phiShB);
        if (aShB > phiShBPk) phiShBPk = aShB;
      }
      var deltaBShLr = Math.max(phiShBMax - phiShBMin, 0) / aeLrTrSh;
      var bMaxShLr = phiShBPk / aeLrTrSh;
      var phiShBEnv = kB1 * phi1Pk + kBLr * phiLrPk;
      var bEnvShLr = phiShBEnv / aeLrTrSh;
      var bsatShLr = Math.min(trTempEff.bsatEff, lrTempEff.bsatEff);
      lrTrSharedCoreInfo = computeIgseCoreLoss(dBdtShLr, deltaBShLr, aeLrTrSh, veLrTrSh, leTr, npTr, mag.steinK || 24.5, mag.steinAlpha || 1.42, mag.steinBeta || 2.68, fs, bsatShLr, trMatLabel + ' (集成)');
      lrTrSharedCoreInfo.pCore *= fTrT;
      lrTrSharedCoreInfo.pGse *= fTrT;
      lrTrSharedCoreInfo.tCore = trTempEff.tCore;
      lrTrSharedCoreInfo.fTemp = fTrT;
      lrTrSharedCoreInfo.bsatRef = trTempEff.bsatRef;
      lrTrSharedCoreInfo.bsatEff = bsatShLr;
      lrTrSharedCoreInfo.bPk = bMaxShLr;
      lrTrSharedCoreInfo.bEnv = bEnvShLr;
      lrTrSharedCoreInfo.satWarn = bMaxShLr > 0.85 * bsatShLr;
      lrTrSharedCoreInfo.pol = polLrStr;
      lrTrSharedCoreInfo.k1 = kB1;
      lrTrSharedCoreInfo.k2 = kBLr;
      lrTrSharedCoreInfo.kLr = kBLr;
      lrTrSharedCoreInfo.phi1Pk = kB1 * phi1Pk;
      lrTrSharedCoreInfo.phi2Pk = kBLr * phiLrPk;
      lrTrSharedCoreInfo.phiShPk = phiShBPk;
      lrTrSharedCoreInfo.cancelPct = (1 - phiShBPk / Math.max(kB1 * phi1Pk + kBLr * phiLrPk, 1e-12)) * 100;
      lrTrSharedCoreInfo.veFromA = veLrShA;
      lrTrSharedCoreInfo.veFromB = veLrShB;
      lrTrSharedCoreInfo.veReq = veLrTrShReq;
    }

    // Per-leg Bmax saturation verification (center legs, shared legs, and outer return legs)
    var curTheta = (cycle.mod && typeof cycle.mod.thetaDeg === 'number') ? cycle.mod.thetaDeg : 90;
    function makeLegCheck(id, name, group, formula, aeM2, phiPkWb, bMaxT, bEnvT, bsatEffT, tCoreC) {
      var bsSafe = Math.max(bsatEffT, 0.01);
      var utilPct = (bMaxT / bsSafe) * 100;
      var envUtilPct = (bEnvT / bsSafe) * 100;
      var marginMt = (bsatEffT - bMaxT) * 1000;
      var status = utilPct >= 100 ? 'SAT' : ((utilPct >= 80 || envUtilPct >= 95) ? 'WARN' : 'OK');
      return {
        id: id,
        name: name,
        group: group,
        formula: formula,
        aeMm2: aeM2 * 1e6,
        phiPkUwb: phiPkWb * 1e6,
        bMax: bMaxT,
        bEnv: bEnvT,
        bsatEff: bsatEffT,
        tCore: tCoreC,
        utilPct: utilPct,
        envUtilPct: envUtilPct,
        marginMt: marginMt,
        worstTheta: curTheta,
        worstEnvTheta: curTheta,
        status: status
      };
    }
    function calcComboFluxPk(c1, c2, cLr) {
      var pk = 0;
      for (var jj = 0; jj < N; jj++) {
        var f = Math.abs(c1 * phi1Arr[jj] + c2 * phi2Arr[jj] + cLr * phiLrArr[jj]);
        if (f > pk) pk = f;
      }
      var env = Math.abs(c1) * phi1Pk + Math.abs(c2) * phi2Pk + Math.abs(cLr) * phiLrPk;
      return { pk: pk, env: env };
    }

    var magLegs = [];
    magLegs.push(makeLegCheck('tr1_center', isIpos ? 'T1 中柱' : 'Tr 中柱', 'center', '1.00·Φ1 (vab伏秒)', aeTr, phi1Pk, phi1Pk / aeTr, phi1Pk / aeTr, trTempEff.bsatEff, tCoreTr));
    if (isIpos) {
      magLegs.push(makeLegCheck('tr2_center', 'T2 中柱', 'center', '1.00·Φ2 (vab伏秒)', aeTr2, phi2Pk, phi2Pk / aeTr2, phi2Pk / aeTr2, tr2TempEff.bsatEff, tCoreTr2));
    }
    magLegs.push(makeLegCheck('lr_center', 'Lr 中柱', 'center', '1.00·ΦLr (Lr·ir/NLr)', aeLr, phiLrPk, phiLrPk / aeLr, phiLrPk / aeLr, lrTempEff.bsatEff, tCoreLr));

    if (useTrShared && trSharedCoreInfo) {
      var fA = kA1.toFixed(2) + '·Φ1 ' + (polTr > 0 ? '+ ' : '− ') + kA2.toFixed(2) + '·Φ2' + (kALr > 0.001 ? (' ' + (polLr > 0 ? '+ ' : '− ') + kALr.toFixed(2) + '·ΦLr') : '');
      magLegs.push(makeLegCheck('shared_t1_t2', '共用边柱 A (T1/T2)', 'shared', fA, trSharedCoreInfo.ae, trSharedCoreInfo.phiShPk, trSharedCoreInfo.bPk, trSharedCoreInfo.bEnv, trSharedCoreInfo.bsatEff, trSharedCoreInfo.tCore));
    }
    if (useLrTrShared && lrTrSharedCoreInfo) {
      var fB = kB1.toFixed(2) + '·Φ1 ' + (polLr > 0 ? '+ ' : '− ') + kBLr.toFixed(2) + '·ΦLr';
      magLegs.push(makeLegCheck('shared_t1_lr', isIpos ? '共用边柱 B (T1/Lr)' : '共用边柱 (Tr/Lr)', 'shared', fB, lrTrSharedCoreInfo.ae, lrTrSharedCoreInfo.phiShPk, lrTrSharedCoreInfo.bPk, lrTrSharedCoreInfo.bEnv, lrTrSharedCoreInfo.bsatEff, lrTrSharedCoreInfo.tCore));
    }

    // Outer return legs from exact flux conservation
    var kRemLr = useLrTrShared ? Math.max(1 - kBLr - (useTrShared ? kALr : 0), 0) : 0;
    if (isIpos && useTrShared) {
      var kOut2 = Math.max(1 - kA2, 0);
      var kOut2Lr = (useLrTrShared && !lrHasOuterLeg) ? kRemLr : 0;
      if (kOut2 > 0.01 || kOut2Lr > 0.01) {
        var o2 = calcComboFluxPk(0, kOut2, kOut2Lr > 0 ? polLr * kOut2Lr : 0);
        var o2Ae = 0.5 * aeTr2;
        var o2Form = kOut2.toFixed(2) + '·Φ2' + (kOut2Lr > 0.005 ? (' ' + (polLr > 0 ? '+ ' : '− ') + kOut2Lr.toFixed(2) + '·ΦLr') : '');
        magLegs.push(makeLegCheck('tr2_outer', 'T2 独立外边柱', 'outer', o2Form, o2Ae, o2.pk, o2.pk / o2Ae, o2.env / o2Ae, tr2TempEff.bsatEff, tCoreTr2));
      }
      var kOut1 = Math.max(1 - kA1 - (useLrTrShared ? kB1 : 0), 0);
      if (kOut1 > 0.01) {
        var o1 = calcComboFluxPk(kOut1, 0, 0);
        var o1Ae = 0.5 * aeTr;
        magLegs.push(makeLegCheck('tr1_outer', 'T1 独立外边柱', 'outer', kOut1.toFixed(2) + '·Φ1', o1Ae, o1.pk, o1.pk / o1Ae, o1.env / o1Ae, trTempEff.bsatEff, tCoreTr));
      }
    } else if (!useTrShared && useLrTrShared) {
      var kOut1s = Math.max(1 - kB1, 0);
      var kOut1Lr = !lrHasOuterLeg ? kRemLr : 0;
      if (kOut1s > 0.01 || kOut1Lr > 0.01) {
        var o1s = calcComboFluxPk(kOut1s, 0, kOut1Lr > 0 ? polLr * kOut1Lr : 0);
        var o1sAe = 0.5 * aeTr;
        var o1sForm = kOut1s.toFixed(2) + '·Φ1' + (kOut1Lr > 0.005 ? (' ' + (polLr > 0 ? '+ ' : '− ') + kOut1Lr.toFixed(2) + '·ΦLr') : '');
        magLegs.push(makeLegCheck('tr1_outer', isIpos ? 'T1 独立外边柱' : 'Tr 独立外边柱', 'outer', o1sForm, o1sAe, o1s.pk, o1s.pk / o1sAe, o1s.env / o1sAe, trTempEff.bsatEff, tCoreTr));
      }
    }
    if (useLrTrShared && lrHasOuterLeg && kRemLr > 0.01) {
      var oLr = calcComboFluxPk(0, 0, kRemLr);
      var oLrAe = 0.5 * aeLr;
      magLegs.push(makeLegCheck('lr_outer', 'Lr 独立右外边柱', 'outer', kRemLr.toFixed(2) + '·ΦLr', oLrAe, oLr.pk, oLr.pk / oLrAe, oLr.env / oLrAe, lrTempEff.bsatEff, tCoreLr));
    }

    var fluxWarnings = [];
    if (useTrShared && useLrTrShared && (kA1 + kB1 > 1.005)) {
      fluxWarnings.push('T1 分流系数之和 (kA1+kB1=' + (kA1 + kB1).toFixed(2) + ') 超过 1.00，请核对双边柱磁通分配');
    }
    if (useLrTrShared && (kBLr + (useTrShared ? kALr : 0) > 1.005)) {
      fluxWarnings.push('Lr 分流系数之和 (' + (kBLr + (useTrShared ? kALr : 0)).toFixed(2) + ') 超过 1.00，请核对 Lr 磁通回流比例');
    }

    function buildMagSatSummary(legs, warns) {
      var worst = legs[0] || null;
      var maxEnv = 0;
      var anySat = false, anyWarn = false;
      for (var li = 0; li < legs.length; li++) {
        var lg = legs[li];
        if (!worst || lg.utilPct > worst.utilPct) worst = lg;
        if (lg.envUtilPct > maxEnv) maxEnv = lg.envUtilPct;
        if (lg.status === 'SAT') anySat = true;
        else if (lg.status === 'WARN') anyWarn = true;
      }
      return {
        worstLeg: worst,
        worstUtilPct: worst ? worst.utilPct : 0,
        worstEnvUtilPct: maxEnv,
        anySat: anySat,
        anyWarn: anyWarn,
        warnings: warns || []
      };
    }
    var magSatSummary = buildMagSatSummary(magLegs, fluxWarnings);

    // 3. Capacitors (Cdc, Cr, Cac), 40V Bus Stray Resistance (Rbus) & 2-Stage Output LC Filter (Lf1, Cf1, Lf2, Cf2)
    var cfData = computeCapacitorAndFilterLosses(cycle, params);

    var burstDuty = (cycle.mod && typeof cycle.mod.burstDuty === 'number') ? clamp(cycle.mod.burstDuty, 0.05, 1.0) : 1.0;
    if (burstDuty < 0.999) {
      priSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };
      secSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };
      for (sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
        var bNm = ALL_SWITCH_NAMES[sIdx];
        var dv = devices[bNm];
        dv.cond *= burstDuty;
        dv.on *= burstDuty;
        dv.off *= burstDuty;
        dv.diode *= burstDuty;
        if (dv.status !== 'LINE_ON') dv.gate *= burstDuty;
        dv.total = dv.cond + dv.on + dv.off + dv.diode + dv.gate;
        dv.singleDieLoss = dv.total / (dv.nPar || 1);
        var bAcc = dv.isPri ? priSum : secSum;
        bAcc.cond += dv.cond; bAcc.on += dv.on; bAcc.off += dv.off; bAcc.diode += dv.diode; bAcc.gate += dv.gate; bAcc.total += dv.total;
      }
      trpCu.pCu *= burstDuty;
      trsCu.pCu *= burstDuty;
      trCoreInfo.pCore *= burstDuty;
      if (tr2pCu) tr2pCu.pCu *= burstDuty;
      if (tr2sCu) tr2sCu.pCu *= burstDuty;
      if (tr2CoreInfo) tr2CoreInfo.pCore *= burstDuty;
      if (trSharedCoreInfo) trSharedCoreInfo.pCore *= burstDuty;
      if (lrTrSharedCoreInfo) lrTrSharedCoreInfo.pCore *= burstDuty;
      lrCu.pCu *= burstDuty;
      lrCoreInfo.pCore *= burstDuty;
      cfData.cdc.loss *= burstDuty;
      cfData.cr.loss *= burstDuty;
      cfData.cac.loss *= burstDuty;
      cfData.busPri.loss *= burstDuty;
      cfData.lf1.loss *= burstDuty;
      cfData.cf1.loss *= burstDuty;
      cfData.lf2.loss *= burstDuty;
      cfData.cf2.loss *= burstDuty;
    }

    var tr1CopperPri = trpCu.pCu;
    var tr1CopperSec = trsCu.pCu;
    var tr1Copper = tr1CopperPri + tr1CopperSec;
    var tr1Core = trCoreInfo.pCore;
    var tr2CopperPri = tr2pCu ? tr2pCu.pCu : 0;
    var tr2CopperSec = tr2sCu ? tr2sCu.pCu : 0;
    var tr2Copper = tr2CopperPri + tr2CopperSec;
    var tr2Core = tr2CoreInfo ? tr2CoreInfo.pCore : 0;
    var trSharedCore = trSharedCoreInfo ? trSharedCoreInfo.pCore : 0;
    var lrTrSharedCore = lrTrSharedCoreInfo ? lrTrSharedCoreInfo.pCore : 0;

    var trCopperPri = tr1CopperPri + tr2CopperPri;
    var trCopperSec = tr1CopperSec + tr2CopperSec;
    var trCopper = tr1Copper + tr2Copper;
    var trCore = tr1Core + tr2Core + trSharedCore + lrTrSharedCore;
    var trTotal = trCopper + trCore;
    var lrCopper = lrCu.pCu;
    var lrCore = lrCoreInfo.pCore;
    var lrTotal = lrCopper + lrCore;
    var magTotal = trTotal + lrTotal;

    var busPriLoss = cfData.busPri.loss;
    var capTotal = cfData.cdc.loss + cfData.cr.loss + cfData.cac.loss;
    var filterTotal = cfData.lf1.loss + cfData.cf1.loss + cfData.lf2.loss + cfData.cf2.loss;
    var totalPassives = magTotal + capTotal + busPriLoss + filterTotal;
    var totalLoss = priSum.total + secSum.total + totalPassives;
    var pAbs = Math.abs(cycle.metrics.pAvgCycle);
    var eta = pAbs > 1 ? clamp(pAbs / (pAbs + totalLoss) * 100, 0, 99.99) : 0;

    return {
      devices: devices,
      priSum: priSum,
      secSum: secSum,
      isIpos: isIpos,
      trSharedActive: useTrShared,
      lrTrSharedActive: useLrTrShared,
      passives: {
        tr1CopperPri: tr1CopperPri,
        tr1CopperSec: tr1CopperSec,
        tr1Copper: tr1Copper,
        tr1Core: tr1Core,
        tr2CopperPri: tr2CopperPri,
        tr2CopperSec: tr2CopperSec,
        tr2Copper: tr2Copper,
        tr2Core: tr2Core,
        trSharedCore: trSharedCore,
        lrTrSharedCore: lrTrSharedCore,
        trCopperPri: trCopperPri,
        trCopperSec: trCopperSec,
        trCopper: trCopper,
        trCore: trCore,
        trTotal: trTotal,
        lrCopper: lrCopper,
        lrCore: lrCore,
        lrTotal: lrTotal,
        magTotal: magTotal,
        cdcEsr: cfData.cdc.loss,
        crEsr: cfData.cr.loss,
        cacEsr: cfData.cac.loss,
        busPriLoss: busPriLoss,
        capTotal: capTotal,
        lf1Loss: cfData.lf1.loss,
        cf1Loss: cfData.cf1.loss,
        lf2Loss: cfData.lf2.loss,
        cf2Loss: cfData.cf2.loss,
        filterTotal: filterTotal,
        total: totalPassives
      },
      mechanisms: {
        mosCond: priSum.cond + secSum.cond,
        mosOn: priSum.on + secSum.on,
        mosOff: priSum.off + secSum.off,
        mosDiode: priSum.diode + secSum.diode,
        coreLoss: trCore + lrCore,
        copperLoss: trCopper + lrCopper,
        busLoss: busPriLoss,
        capEsr: capTotal,
        filterLoss: filterTotal,
        gateLoss: priSum.gate + secSum.gate
      },
      magDetails: {
        isIpos: isIpos,
        trSharedActive: useTrShared,
        lrTrSharedActive: useLrTrShared,
        trCore: trCoreInfo,
        trPriCu: trpCu,
        trSecCu: trsCu,
        tr2Core: tr2CoreInfo,
        tr2PriCu: tr2pCu,
        tr2SecCu: tr2sCu,
        trSharedCore: trSharedCoreInfo,
        lrCore: lrCoreInfo,
        lrCu: lrCu,
        lrTrSharedCore: lrTrSharedCoreInfo,
        magLegs: magLegs,
        magSatSummary: magSatSummary
      },
      capDetails: {
        cdc: cfData.cdc,
        cr: cfData.cr,
        cac: cfData.cac,
        busPri: cfData.busPri
      },
      filterDetails: {
        kHf1: cfData.kHf1,
        kHf2: cfData.kHf2,
        kGrid: cfData.kGrid,
        iRip0: cfData.iRip0,
        fRip: cfData.fRip,
        lf1: cfData.lf1,
        cf1: cfData.cf1,
        lf2: cfData.lf2,
        cf2: cfData.cf2
      },
      totalLoss: totalLoss,
      efficiency: eta,
      bPkTr: trCoreInfo.bPk,
      bPkLr: lrCoreInfo.bPk
    };
  }

  // Multi-objective optimizer at a given grid angle thetaDeg (supports smoothTrajectory continuity & zero-crossing hybrid mode)
  function optimizeAtAngle(params, thetaDeg, prevMod, fastGrid) {
    var base = getAngleBase(params, thetaDeg);
    var fsCur = params.fs;
    if (base.vacAbs < 0.5 || Math.abs(base.pTarget) < 1e-3) {
      base.d1 = 0; base.d2 = 0; base.dPhi = 0; base.fsUsed = fsCur; base.powerLimited = false;
      return applyZeroCrossStrategy(params, base);
    }

    var tcBase = getTankConstants(params, fsCur);
    var allowVarFs = !!params.allowVarFs;
    var fsLo = Math.max(Math.min(params.fsMin || fsCur * 0.8, params.fsMax || fsCur * 1.4), 15e3);
    var fsHi = Math.max(Math.max(params.fsMin || fsCur * 0.8, params.fsMax || fsCur * 1.4), fsLo + 1e3);

    var fsCands = [fsCur];
    if (allowVarFs) {
      fsCands = fastGrid ? [fsLo, 0.5 * (fsLo + fsHi), fsHi] : [
        fsLo,
        fsLo + 0.33 * (fsHi - fsLo),
        fsLo + 0.67 * (fsHi - fsLo),
        fsHi
      ];
      var fResCand = clamp(1.08 * tcBase.fr, fsLo, fsHi);
      fsCands.push(fResCand);
    }
    if (prevMod && typeof prevMod.fsUsed === 'number' && allowVarFs) {
      fsCands.push(clamp(prevMod.fsUsed, fsLo, fsHi));
    }

    // Build inner-shift candidate pairs constrained by modMode
    var dPairs = [];
    var M = base.M;
    if (params.modMode === 'SPS') {
      dPairs.push([0, 0]);
    } else if (params.modMode === 'EPS') {
      var epsList = fastGrid ? [0, 0.22, 0.45, 0.68, M < 1 ? clamp(1 - M, 0, 0.80) : 0] : [0, 0.12, 0.24, 0.36, 0.50, 0.68, M < 1 ? clamp(1 - M, 0, 0.80) : 0];
      for (var ei = 0; ei < epsList.length; ei++) dPairs.push([epsList[ei], 0]);
    } else if (params.modMode === 'DPS') {
      var dpsList = fastGrid ? [0, 0.14, 0.28, 0.42, clamp(0.5 * (1 - Math.min(M, 1 / Math.max(M, 0.05))), 0, 0.45)] : [0, 0.08, 0.16, 0.25, 0.35, 0.45, clamp(0.5 * (1 - Math.min(M, 1 / Math.max(M, 0.05))), 0, 0.45)];
      for (var di = 0; di < dpsList.length; di++) dPairs.push([dpsList[di], dpsList[di]]);
    } else {
      var d1Grid = fastGrid ? [0, 0.24, 0.50] : [0, 0.16, 0.32, 0.48, 0.66];
      var d2Grid = fastGrid ? [0, 0.20, 0.42] : [0, 0.16, 0.32, 0.48];
      for (var i1 = 0; i1 < d1Grid.length; i1++) {
        for (var i2 = 0; i2 < d2Grid.length; i2++) {
          dPairs.push([d1Grid[i1], d2Grid[i2]]);
        }
      }
      dPairs.push([M < 1 ? clamp(1 - M, 0, 0.80) : 0, M > 1 ? clamp(1 - 1 / M, 0, 0.80) : 0]);
    }
    if (prevMod && typeof prevMod.d1 === 'number') {
      dPairs.push([prevMod.d1, prevMod.d2 || 0]);
    }

    var optMode = params.optMode;
    var pAbsTarget = Math.abs(base.pTarget);
    var useSmooth = !!params.smoothTrajectory && !!prevMod;
    var wSmooth = Math.max(params.smoothWeight || 1.0, 0.05);

    function evalCandidate(d1, d2, fsCand) {
      d1 = clamp(d1, 0, 0.84);
      d2 = clamp(d2, 0, 0.84);
      if (params.modMode === 'SPS') { d1 = 0; d2 = 0; }
      else if (params.modMode === 'EPS') { d2 = 0; }
      else if (params.modMode === 'DPS') { d2 = d1; }
      if (allowVarFs) fsCand = clamp(fsCand, fsLo, fsHi);
      else fsCand = fsCur;

      var sol = solveOuterDPhi(params, base.vacSafe, base.pTarget, d1, d2, fsCand);
      var cyc = solveSwitchingCycle(params, thetaDeg, fastGrid ? 48 : 72, {
        d1: d1, d2: d2, dPhi: sol.dPhi, fsUsed: fsCand, powerLimited: sol.powerLimited
      });
      var loss = computeCycleLosses(cyc, params, true);

      var pErr = Math.max(pAbsTarget - Math.abs(cyc.metrics.pAvgCycle), 0);
      var powerPenalty = sol.powerLimited ? (2000 + pErr * 5) : (pErr > pAbsTarget * 0.15 ? pErr * 0.5 : 0);

      var smoothPen = 0;
      if (useSmooth) {
        var dJump = Math.hypot(d1 - (prevMod.d1 || 0), d2 - (prevMod.d2 || 0));
        var fJump = allowVarFs ? Math.abs(fsCand - (prevMod.fsUsed || fsCur)) / Math.max(fsHi - fsLo, 1e3) : 0;
        smoothPen = wSmooth * (180 * dJump * dJump + 140 * fJump * fJump);
      }

      var score = 0;
      if (optMode === 'max_eff') {
        score = loss.totalLoss + powerPenalty + smoothPen;
      } else if (optMode === 'min_rms') {
        var rmsMetric = Math.sqrt(cyc.metrics.irRms * cyc.metrics.irRms + Math.pow(params.n * cyc.metrics.ipRms, 2));
        score = rmsMetric * 100 + loss.totalLoss * 0.05 + powerPenalty + smoothPen * 1.2;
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
        score = -zvsScore + loss.totalLoss * 0.3 + powerPenalty + smoothPen * 2.5;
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
    var stepsD = fastGrid ? [0.05] : [0.06, 0.02];
    var stepsF = allowVarFs ? (fastGrid ? [0.06 * (fsHi - fsLo)] : [0.08 * (fsHi - fsLo), 0.03 * (fsHi - fsLo)]) : [0, 0];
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
    return applyZeroCrossStrategy(params, base);
  }

  function buildHalfCycleMods(params, halfSteps, fastGrid) {
    var steps = halfSteps || 18;
    var mods = new Array(steps);
    var isOpt = params.optMode === 'max_eff' || params.optMode === 'min_rms' || params.optMode === 'max_zvs';
    var prevMod = null;

    for (var i = 0; i < steps; i++) {
      var theta = (180 / steps) * (i + 0.5);
      var m = isOpt ? optimizeAtAngle(params, theta, params.smoothTrajectory ? prevMod : null, fastGrid) : computeModulationAtAngle(params, theta);
      mods[i] = {
        theta: theta,
        vac: m.vac,
        vacAbs: m.vacAbs,
        vacSafe: m.vacSafe,
        pTarget: m.pTarget,
        d1: m.d1,
        d2: m.d2,
        dPhi: m.dPhi,
        fsUsed: m.fsUsed,
        powerLimited: m.powerLimited,
        burstDuty: m.burstDuty,
        pPulse: m.pPulse,
        zcActive: m.zcActive
      };
      prevMod = mods[i];
    }

    // 3-point weighted smoothing pass for continuous non-burst segments when smoothTrajectory is enabled
    if (isOpt && params.smoothTrajectory && steps >= 5) {
      var d1Sm = new Array(steps);
      var d2Sm = new Array(steps);
      var fsSm = new Array(steps);
      for (i = 0; i < steps; i++) {
        if (i === 0 || i === steps - 1 || mods[i].zcActive === 'burst' || mods[i - 1].zcActive === 'burst' || mods[i + 1].zcActive === 'burst') {
          d1Sm[i] = mods[i].d1;
          d2Sm[i] = mods[i].d2;
          fsSm[i] = mods[i].fsUsed;
        } else {
          d1Sm[i] = 0.22 * mods[i - 1].d1 + 0.56 * mods[i].d1 + 0.22 * mods[i + 1].d1;
          d2Sm[i] = 0.22 * mods[i - 1].d2 + 0.56 * mods[i].d2 + 0.22 * mods[i + 1].d2;
          fsSm[i] = 0.22 * mods[i - 1].fsUsed + 0.56 * mods[i].fsUsed + 0.22 * mods[i + 1].fsUsed;
        }
      }
      for (i = 0; i < steps; i++) {
        if (mods[i].zcActive === 'burst') continue;
        mods[i].d1 = d1Sm[i];
        mods[i].d2 = d2Sm[i];
        mods[i].fsUsed = fsSm[i];
        if (mods[i].vacAbs >= 0.5 && Math.abs(mods[i].pTarget) >= 1e-3) {
          var solRe = solveOuterDPhi(params, mods[i].vacSafe, mods[i].pTarget, mods[i].d1, mods[i].d2, mods[i].fsUsed);
          mods[i].dPhi = solRe.dPhi;
          mods[i].powerLimited = solRe.powerLimited;
        }
      }
    }
    return mods;
  }

  function solveLineCycle(params) {
    var numSteps = 36;
    var fastN = 200;
    var SAMPLE_IDX = [0, 3, 6, 8, 11, 14, 18, 21, 24, 26, 29, 32];
    var SAMPLE_MAP = {};
    for (var si = 0; si < SAMPLE_IDX.length; si++) SAMPLE_MAP[SAMPLE_IDX[si]] = true;

    var angles = new Float64Array(numSteps);
    var vacArr = new Float64Array(numSteps);
    var iacArr = new Float64Array(numSteps);
    var pTargetArr = new Float64Array(numSteps);
    var pActualArr = new Float64Array(numSteps);
    var dPhiArr = new Float64Array(numSteps);
    var d1Arr = new Float64Array(numSteps);
    var d2Arr = new Float64Array(numSteps);
    var fsArr = new Float64Array(numSteps);
    var burstDutyArr = new Float64Array(numSteps);
    var pLossArr = new Float64Array(numSteps);
    var zvsPriArr = new Float64Array(numSteps);
    var zvsSecArr = new Float64Array(numSteps);
    var irRmsArr = new Float64Array(numSteps);

    var avgDevices = {};
    var devAcc = {};
    for (var sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      var nm = ALL_SWITCH_NAMES[sIdx];
      avgDevices[nm] = {
        name: nm, isPri: nm.charAt(0) === 'S',
        nPar: nm.charAt(0) === 'S' ? Math.max(Math.round(params.priNpar || 1), 1) : Math.max(Math.round(params.secNpar || 1), 1),
        cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0,
        zvsFrac: 0, hardFrac: 0, lineOnFrac: 0
      };
      devAcc[nm] = {
        iChRmsSq: 0, iRmsSq: 0, iPkMax: 0, vSwMax: 0,
        iDiodeAvg: 0, iDiodeRmsSq: 0,
        zvsCnt: 0, pZvsCnt: 0, hardCnt: 0, lineOnCnt: 0, offIdleCnt: 0, hfCnt: 0, reboundCnt: 0,
        iOnSum: 0, iOffSum: 0, vdsOnSum: 0, vdsOnMax: 0,
        qDelSum: 0, qReqSum: 0, eIndSum: 0, eReqSum: 0, fSwSum: 0,
        eSnubSum: 0, eLinearSum: 0,
        samples: []
      };
    }

    var avgPriSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };
    var avgSecSum = { cond: 0, on: 0, off: 0, diode: 0, gate: 0, total: 0 };
    var avgPassives = {
      tr1CopperPri: 0, tr1CopperSec: 0, tr1Copper: 0, tr1Core: 0,
      tr2CopperPri: 0, tr2CopperSec: 0, tr2Copper: 0, tr2Core: 0,
      trSharedCore: 0, lrTrSharedCore: 0,
      trCopperPri: 0, trCopperSec: 0, trCopper: 0, trCore: 0, trTotal: 0,
      lrCopper: 0, lrCore: 0, lrTotal: 0, magTotal: 0,
      cdcEsr: 0, crEsr: 0, cacEsr: 0, busPriLoss: 0, capTotal: 0,
      lf1Loss: 0, cf1Loss: 0, lf2Loss: 0, cf2Loss: 0, filterTotal: 0, total: 0
    };
    var avgMechs = {
      mosCond: 0, mosOn: 0, mosOff: 0, mosDiode: 0,
      coreLoss: 0, copperLoss: 0, busLoss: 0, capEsr: 0, filterLoss: 0, gateLoss: 0
    };

    // Accumulators for full line-cycle magnetics / capacitor / filter details
    function makeCuAcc() {
      return {
        iRmsSq: 0, iRmsMax: 0, pCu: 0, pDc: 0, i0Sq: 0,
        hMap: { 1: { sq: 0, loss: 0, frSum: 0 }, 3: { sq: 0, loss: 0, frSum: 0 }, 5: { sq: 0, loss: 0, frSum: 0 }, 7: { sq: 0, loss: 0, frSum: 0 } },
        samples: []
      };
    }
    function makeCoreAcc() {
      return {
        deltaB: 0, deltaBMax: 0, bPkMax: 0, bEnvMax: 0, pCore: 0, pGse: 0, kiSum: 0, kiCnt: 0,
        phi1PkMax: 0, phi2PkMax: 0, phiShPkMax: 0, cancelPctSum: 0, cancelCnt: 0,
        samples: []
      };
    }
    function makeCfAcc() {
      return { iRmsSq: 0, iLfSq: 0, iHfSq: 0, loss: 0, samples: [] };
    }

    var cuAccs = { trPriCu: makeCuAcc(), trSecCu: makeCuAcc(), tr2PriCu: makeCuAcc(), tr2SecCu: makeCuAcc(), lrCu: makeCuAcc() };
    var coreAccs = { trCore: makeCoreAcc(), tr2Core: makeCoreAcc(), lrCore: makeCoreAcc(), trSharedCore: makeCoreAcc(), lrTrSharedCore: makeCoreAcc() };
    var capAccs = { cdc: makeCfAcc(), cr: makeCfAcc(), cac: makeCfAcc(), busPri: makeCfAcc() };
    var fltAccs = { lf1: makeCfAcc(), cf1: makeCfAcc(), lf2: makeCfAcc(), cf2: makeCfAcc() };
    var iRip0SqSum = 0;

    function accCu(acc, cu, bd, theta, vac, takeSample) {
      if (!cu) return;
      acc.iRmsSq += cu.iRms * cu.iRms * bd;
      if (cu.iRms > acc.iRmsMax) acc.iRmsMax = cu.iRms;
      acc.pCu += cu.pCu;
      acc.pDc += cu.pDc * bd;
      acc.i0Sq += (cu.i0 || 0) * (cu.i0 || 0) * bd;
      if (cu.harmonics) {
        for (var hi = 0; hi < cu.harmonics.length; hi++) {
          var hm = cu.harmonics[hi];
          if (acc.hMap[hm.h]) {
            acc.hMap[hm.h].sq += hm.ihRms * hm.ihRms * bd;
            acc.hMap[hm.h].loss += hm.loss * bd;
            acc.hMap[hm.h].frSum += hm.fr;
          }
        }
      }
      if (takeSample) {
        acc.samples.push({ theta: theta, vac: vac, iRms: cu.iRms, frEff: cu.frEff, pDc: cu.pDc * bd, pCu: cu.pCu });
      }
    }

    function accCore(acc, info, bd, theta, vac, takeSample) {
      if (!info) return;
      acc.deltaB += info.deltaB;
      if (info.deltaB > acc.deltaBMax) acc.deltaBMax = info.deltaB;
      if (info.bPk > acc.bPkMax) acc.bPkMax = info.bPk;
      if (typeof info.bEnv === 'number' && info.bEnv > acc.bEnvMax) acc.bEnvMax = info.bEnv;
      acc.pCore += info.pCore;
      acc.pGse += info.pGse * bd;
      if (info.ki > 0) { acc.kiSum += info.ki; acc.kiCnt++; }
      if (typeof info.phi1Pk === 'number' && info.phi1Pk > acc.phi1PkMax) acc.phi1PkMax = info.phi1Pk;
      if (typeof info.phi2Pk === 'number' && info.phi2Pk > acc.phi2PkMax) acc.phi2PkMax = info.phi2Pk;
      if (typeof info.phiShPk === 'number' && info.phiShPk > acc.phiShPkMax) acc.phiShPkMax = info.phiShPk;
      if (typeof info.cancelPct === 'number' && isFinite(info.cancelPct)) { acc.cancelPctSum += info.cancelPct; acc.cancelCnt++; }
      if (takeSample) {
        acc.samples.push({ theta: theta, vac: vac, deltaB: info.deltaB, bPk: info.bPk, pCore: info.pCore });
      }
    }

    function accCf(acc, item, bd, theta, vac, takeSample) {
      if (!item) return;
      acc.iRmsSq += item.iRms * item.iRms * bd;
      acc.iLfSq += (item.iLf || 0) * (item.iLf || 0) * bd;
      acc.iHfSq += (item.iHf || 0) * (item.iHf || 0) * bd;
      acc.loss += item.loss;
      if (takeSample) {
        acc.samples.push({ theta: theta, vac: vac, iLf: item.iLf || 0, iHf: item.iHf || 0, iRms: item.iRms, loss: item.loss });
      }
    }

    var legMaxMap = {};
    var legOrder = [];
    var fluxWarnSet = {};
    function accMagLegs(mdObj, theta) {
      if (!mdObj || !mdObj.magLegs) return;
      for (var li = 0; li < mdObj.magLegs.length; li++) {
        var lg = mdObj.magLegs[li];
        if (!legMaxMap[lg.id]) {
          legOrder.push(lg.id);
          legMaxMap[lg.id] = JSON.parse(JSON.stringify(lg));
        } else {
          var cur = legMaxMap[lg.id];
          if (lg.bMax > cur.bMax) {
            cur.bMax = lg.bMax;
            cur.phiPkUwb = lg.phiPkUwb;
            cur.worstTheta = theta;
          }
          if (lg.bEnv > cur.bEnv) {
            cur.bEnv = lg.bEnv;
            cur.worstEnvTheta = theta;
          }
        }
      }
      if (mdObj.magSatSummary && mdObj.magSatSummary.warnings) {
        for (var wi = 0; wi < mdObj.magSatSummary.warnings.length; wi++) {
          fluxWarnSet[mdObj.magSatSummary.warnings[wi]] = true;
        }
      }
    }

    var sumP = 0, sumLoss = 0, sumIpSq = 0, sumIrSq = 0, sumIdc = 0;
    var sumZvsPri = 0, sumZvsSec = 0, sumBackflowPri = 0, sumBackflowSec = 0;
    var maxIpPk = 0, maxIrPk = 0, maxVcrPk = 0;
    var anyPowerLimited = false;
    var repLoss = null;
    var burstAnglesCount = 0;
    var zcActiveAnglesCount = 0;

    var halfMods = buildHalfCycleMods(params, 18, false);

    for (var i = 0; i < numSteps; i++) {
      var theta = 5 + i * 10;
      var takeSample = !!SAMPLE_MAP[i];
      var modRef = halfMods[i < 18 ? i : (i - 18)];
      var cyc = solveSwitchingCycle(params, theta, fastN, modRef);
      var loss = computeCycleLosses(cyc, params, true);
      if (i === 8) repLoss = computeCycleLosses(cyc, params, false);

      var bd = (cyc.mod && typeof cyc.mod.burstDuty === 'number') ? clamp(cyc.mod.burstDuty, 0.05, 1.0) : 1.0;

      angles[i] = theta;
      vacArr[i] = cyc.mod.vac;
      iacArr[i] = cyc.mod.iacInst;
      pTargetArr[i] = cyc.mod.pTarget;
      pActualArr[i] = cyc.metrics.pAvgCycle;
      dPhiArr[i] = cyc.mod.dPhi;
      d1Arr[i] = cyc.mod.d1;
      d2Arr[i] = cyc.mod.d2;
      fsArr[i] = cyc.fsUsed;
      burstDutyArr[i] = bd;
      pLossArr[i] = loss.totalLoss;
      zvsPriArr[i] = cyc.metrics.priZvsRatio * 100;
      zvsSecArr[i] = cyc.metrics.secZvsRatio * 100;
      irRmsArr[i] = cyc.metrics.irRms;

      if (cyc.mod.zcActive === 'burst') burstAnglesCount++;
      if (cyc.mod.zcActive && cyc.mod.zcActive !== 'none') zcActiveAnglesCount++;
      if (cyc.mod.powerLimited) anyPowerLimited = true;
      sumP += Math.abs(cyc.metrics.pAvgCycle);
      sumLoss += loss.totalLoss;
      sumIpSq += cyc.metrics.ipRms * cyc.metrics.ipRms;
      sumIrSq += cyc.metrics.irRms * cyc.metrics.irRms;
      sumIdc += cyc.metrics.idcAvg;
      sumZvsPri += cyc.metrics.priZvsRatio;
      sumZvsSec += cyc.metrics.secZvsRatio;
      sumBackflowPri += cyc.metrics.pPriRef || 0;
      sumBackflowSec += cyc.metrics.pSecRef || 0;
      if (cyc.metrics.ipPk > maxIpPk) maxIpPk = cyc.metrics.ipPk;
      if (cyc.metrics.irPk > maxIrPk) maxIrPk = cyc.metrics.irPk;
      if (cyc.metrics.vcrPk > maxVcrPk) maxVcrPk = cyc.metrics.vcrPk;

      for (sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
        nm = ALL_SWITCH_NAMES[sIdx];
        var dL = loss.devices[nm], aD = avgDevices[nm], da = devAcc[nm];
        var det = dL.detail || {};
        var z = cyc.zvsInfo[nm];

        aD.cond += dL.cond; aD.on += dL.on; aD.off += dL.off; aD.diode += dL.diode; aD.gate += dL.gate; aD.total += dL.total;
        da.iChRmsSq += (det.iChRms || 0) * (det.iChRms || 0) * bd;
        da.iRmsSq += (z.iRms || 0) * (z.iRms || 0) * bd;
        if ((z.iPk || 0) > da.iPkMax) da.iPkMax = z.iPk || 0;
        if ((z.vSw || 0) > da.vSwMax) da.vSwMax = z.vSw || 0;
        da.iDiodeAvg += (det.iDiodeAvg || 0) * bd;
        da.iDiodeRmsSq += (det.iDiodeRms || 0) * (det.iDiodeRms || 0) * bd;
        da.fSwSum += (det.fSwUsed || 0) * (dL.status === 'LINE_ON' ? 1 : bd);

        if (dL.status === 'ZVS') { aD.zvsFrac += 1; da.zvsCnt++; }
        else if (dL.status === 'PARTIAL_ZVS') { aD.hardFrac += 1; da.pZvsCnt++; }
        else if (dL.status === 'HARD') { aD.hardFrac += 1; da.hardCnt++; }
        else if (dL.status === 'LINE_ON') { aD.lineOnFrac += 1; da.lineOnCnt++; }
        else if (dL.status === 'OFF_IDLE') { da.offIdleCnt++; }

        if (dL.status !== 'LINE_ON' && dL.status !== 'OFF_IDLE') {
          da.hfCnt++;
          da.iOnSum += (z.iOn || 0);
          da.iOffSum += (z.iOff || 0);
          da.vdsOnSum += (z.vdsAtOn || 0);
          if ((z.vdsAtOn || 0) > da.vdsOnMax) da.vdsOnMax = z.vdsAtOn || 0;
          da.qDelSum += (z.qDel || 0);
          da.qReqSum += (z.qReq || 0);
          da.eIndSum += (z.eInd || 0);
          da.eReqSum += (z.eReq || 0);
          da.eSnubSum += (det.eSnub || 0);
          da.eLinearSum += (det.eLinear || 0);
          if (z.rebound) da.reboundCnt++;
        }

        if (takeSample) {
          da.samples.push({
            theta: theta, vac: cyc.mod.vac, vSw: z.vSw || 0,
            iRms: z.iRms || 0, iOn: z.iOn || 0, iOff: z.iOff || 0,
            status: dL.status, cond: dL.cond, on: dL.on, off: dL.off,
            diode: dL.diode, gate: dL.gate, total: dL.total
          });
        }
      }

      if (loss.magDetails) {
        accCu(cuAccs.trPriCu, loss.magDetails.trPriCu, bd, theta, cyc.mod.vac, takeSample);
        accCu(cuAccs.trSecCu, loss.magDetails.trSecCu, bd, theta, cyc.mod.vac, takeSample);
        accCu(cuAccs.tr2PriCu, loss.magDetails.tr2PriCu, bd, theta, cyc.mod.vac, takeSample);
        accCu(cuAccs.tr2SecCu, loss.magDetails.tr2SecCu, bd, theta, cyc.mod.vac, takeSample);
        accCu(cuAccs.lrCu, loss.magDetails.lrCu, bd, theta, cyc.mod.vac, takeSample);

        accCore(coreAccs.trCore, loss.magDetails.trCore, bd, theta, cyc.mod.vac, takeSample);
        accCore(coreAccs.tr2Core, loss.magDetails.tr2Core, bd, theta, cyc.mod.vac, takeSample);
        accCore(coreAccs.lrCore, loss.magDetails.lrCore, bd, theta, cyc.mod.vac, takeSample);
        accCore(coreAccs.trSharedCore, loss.magDetails.trSharedCore, bd, theta, cyc.mod.vac, takeSample);
        accCore(coreAccs.lrTrSharedCore, loss.magDetails.lrTrSharedCore, bd, theta, cyc.mod.vac, takeSample);
        accMagLegs(loss.magDetails, theta);
      }

      if (loss.capDetails) {
        accCf(capAccs.cdc, loss.capDetails.cdc, bd, theta, cyc.mod.vac, takeSample);
        accCf(capAccs.cr, loss.capDetails.cr, bd, theta, cyc.mod.vac, takeSample);
        accCf(capAccs.cac, loss.capDetails.cac, bd, theta, cyc.mod.vac, takeSample);
        accCf(capAccs.busPri, loss.capDetails.busPri, bd, theta, cyc.mod.vac, takeSample);
      }

      if (loss.filterDetails) {
        iRip0SqSum += (loss.filterDetails.iRip0 || 0) * (loss.filterDetails.iRip0 || 0) * bd;
        accCf(fltAccs.lf1, loss.filterDetails.lf1, bd, theta, cyc.mod.vac, takeSample);
        accCf(fltAccs.cf1, loss.filterDetails.cf1, bd, theta, cyc.mod.vac, takeSample);
        accCf(fltAccs.lf2, loss.filterDetails.lf2, bd, theta, cyc.mod.vac, takeSample);
        accCf(fltAccs.cf2, loss.filterDetails.cf2, bd, theta, cyc.mod.vac, takeSample);
      }

      var k;
      for (k in avgPriSum) avgPriSum[k] += loss.priSum[k];
      for (k in avgSecSum) avgSecSum[k] += loss.secSum[k];
      for (k in avgPassives) avgPassives[k] += loss.passives[k];
      for (k in avgMechs) avgMechs[k] += loss.mechanisms[k];
    }

    var maxDeltaD1 = 0, maxDeltaD2 = 0, maxDeltaFsKhz = 0;
    for (i = 1; i < 18; i++) {
      var dd1 = Math.abs(d1Arr[i] - d1Arr[i - 1]);
      var dd2 = Math.abs(d2Arr[i] - d2Arr[i - 1]);
      var dfs = Math.abs(fsArr[i] - fsArr[i - 1]) / 1000;
      if (dd1 > maxDeltaD1) maxDeltaD1 = dd1;
      if (dd2 > maxDeltaD2) maxDeltaD2 = dd2;
      if (dfs > maxDeltaFsKhz) maxDeltaFsKhz = dfs;
    }

    var inv = 1 / numSteps;
    var zvsSummary = {};
    for (sIdx = 0; sIdx < ALL_SWITCH_NAMES.length; sIdx++) {
      nm = ALL_SWITCH_NAMES[sIdx];
      var devA = avgDevices[nm];
      var daF = devAcc[nm];
      devA.cond *= inv; devA.on *= inv; devA.off *= inv; devA.diode *= inv; devA.gate *= inv; devA.total *= inv;
      devA.zvsFrac *= inv; devA.hardFrac *= inv; devA.lineOnFrac *= inv;
      devA.singleDieLoss = devA.total / (devA.nPar || 1);

      var zvsPct = daF.zvsCnt * inv * 100;
      var pZvsPct = daF.pZvsCnt * inv * 100;
      var hardPct = daF.hardCnt * inv * 100;
      var lineOnPct = daF.lineOnCnt * inv * 100;
      var offIdlePct = daF.offIdleCnt * inv * 100;
      devA.status = lineOnPct > 80 ? 'LINE_ON'
        : (offIdlePct > 80 ? 'OFF_IDLE'
          : ((daF.hfCnt > 0 ? daF.zvsCnt / daF.hfCnt : 1) >= 0.7 ? 'ZVS'
            : ((daF.hfCnt > 0 ? (daF.zvsCnt + daF.pZvsCnt) / daF.hfCnt : 1) >= 0.35 ? 'PARTIAL_ZVS' : 'HARD')));

      var iChRmsLine = Math.sqrt(daF.iChRmsSq * inv);
      var iRmsLine = Math.sqrt(daF.iRmsSq * inv);
      var iDiodeAvgLine = daF.iDiodeAvg * inv;
      var iDiodeRmsLine = Math.sqrt(daF.iDiodeRmsSq * inv);
      var hfDen = Math.max(daF.hfCnt, 1);
      var iOnAvg = daF.hfCnt > 0 ? daF.iOnSum / hfDen : 0;
      var iOffAvg = daF.hfCnt > 0 ? daF.iOffSum / hfDen : 0;
      var vdsOnAvg = daF.hfCnt > 0 ? daF.vdsOnSum / hfDen : 0;
      var qDelAvg = daF.hfCnt > 0 ? daF.qDelSum / hfDen : 0;
      var qReqAvg = daF.hfCnt > 0 ? daF.qReqSum / hfDen : 0;
      var eIndAvg = daF.hfCnt > 0 ? daF.eIndSum / hfDen : 0;
      var eReqAvg = daF.hfCnt > 0 ? daF.eReqSum / hfDen : 0;
      var eSnubAvg = daF.hfCnt > 0 ? daF.eSnubSum / hfDen : 0;
      var eLinearAvg = daF.hfCnt > 0 ? daF.eLinearSum / hfDen : 0;
      var fSwAvg = daF.fSwSum * inv;

      var baseDet = (repLoss && repLoss.devices[nm] && repLoss.devices[nm].detail)
        ? JSON.parse(JSON.stringify(repLoss.devices[nm].detail))
        : {};
      baseDet.isLineAvg = true;
      baseDet.numSteps = numSteps;
      baseDet.nPar = devA.nPar;
      baseDet.iChRms = iChRmsLine;
      baseDet.iDieRms = iChRmsLine / (devA.nPar || 1);
      baseDet.iRmsLine = iRmsLine;
      baseDet.iPkMax = daF.iPkMax;
      baseDet.vSw = daF.vSwMax;
      baseDet.vSwMax = daF.vSwMax;
      baseDet.iDiodeAvg = iDiodeAvgLine;
      baseDet.iDiodeRms = iDiodeRmsLine;
      baseDet.iOn = iOnAvg;
      baseDet.iOnAvg = iOnAvg;
      baseDet.iOff = iOffAvg;
      baseDet.iOffAvg = iOffAvg;
      baseDet.vdsAtOn = vdsOnAvg;
      baseDet.vdsAtOnAvg = vdsOnAvg;
      baseDet.vdsAtOnMax = daF.vdsOnMax;
      baseDet.qDel = qDelAvg;
      baseDet.qDelAvg = qDelAvg;
      baseDet.qReq = qReqAvg;
      baseDet.qReqAvg = qReqAvg;
      baseDet.eInd = eIndAvg;
      baseDet.eIndAvg = eIndAvg;
      baseDet.eReq = eReqAvg;
      baseDet.eReqAvg = eReqAvg;
      baseDet.eSnub = eSnubAvg;
      baseDet.eLinear = eLinearAvg;
      baseDet.fSwUsed = fSwAvg;
      baseDet.zvsPct = zvsPct;
      baseDet.pZvsPct = pZvsPct;
      baseDet.hardPct = hardPct;
      baseDet.lineOnPct = lineOnPct;
      baseDet.offIdlePct = offIdlePct;
      baseDet.hfCount = daF.hfCnt;
      baseDet.reboundCount = daF.reboundCnt;
      baseDet.rebound = daF.reboundCnt > 0;
      baseDet.angleSamples = daF.samples;
      devA.detail = baseDet;

      zvsSummary[nm] = {
        name: nm,
        isPri: devA.isPri,
        nPar: devA.nPar,
        status: devA.status,
        vSwMax: daF.vSwMax,
        iRms: iRmsLine,
        iPk: daF.iPkMax,
        iOnAvg: iOnAvg,
        iOffAvg: iOffAvg,
        vdsAtOnAvg: vdsOnAvg,
        vdsAtOnMax: daF.vdsOnMax,
        qDelAvg: qDelAvg,
        qReqAvg: qReqAvg,
        eIndAvg: eIndAvg,
        eReqAvg: eReqAvg,
        zvsPct: zvsPct,
        pZvsPct: pZvsPct,
        hardPct: hardPct,
        lineOnPct: lineOnPct,
        offIdlePct: offIdlePct,
        hfCount: daF.hfCnt,
        reboundCount: daF.reboundCnt,
        rebound: daF.reboundCnt > 0
      };
    }

    function finalizeCu(repCu, acc) {
      if (!repCu) return null;
      var out = JSON.parse(JSON.stringify(repCu));
      var iRmsLine = Math.sqrt(acc.iRmsSq * inv);
      var pCuLine = acc.pCu * inv;
      var pDcLine = iRmsLine * iRmsLine * out.rdc;
      var frEffLine = pDcLine > 1e-12 ? (pCuLine / pDcLine) : out.frEff;
      out.isLineAvg = true;
      out.numSteps = numSteps;
      out.iRms = iRmsLine;
      out.iRmsMax = acc.iRmsMax;
      out.i0 = Math.sqrt(acc.i0Sq * inv);
      out.pDc = pDcLine;
      out.pCu = pCuLine;
      out.frEff = frEffLine;
      out.racEff = out.rdc * frEffLine;
      out.harmonics = [1, 3, 5, 7].map(function (h) {
        var hObj = acc.hMap[h];
        return {
          h: h,
          ihRms: Math.sqrt(hObj.sq * inv),
          fr: hObj.frSum * inv,
          loss: hObj.loss * inv
        };
      });
      out.angleSamples = acc.samples;
      return out;
    }

    function finalizeCore(repCore, acc) {
      if (!repCore) return null;
      var out = JSON.parse(JSON.stringify(repCore));
      var dBAvg = acc.deltaB * inv;
      var bPkAvg = 0.5 * dBAvg;
      out.isLineAvg = true;
      out.numSteps = numSteps;
      out.deltaB = dBAvg;
      out.deltaBMax = acc.deltaBMax;
      out.bPk = bPkAvg;
      out.bPkMax = acc.bPkMax;
      if (typeof acc.bEnvMax === 'number' && acc.bEnvMax > 0) out.bEnvMax = acc.bEnvMax;
      out.satWarn = acc.bPkMax > 0.85 * (out.bsat || 0.40);
      out.ki = acc.kiCnt > 0 ? (acc.kiSum / acc.kiCnt) : 0;
      out.pCore = acc.pCore * inv;
      out.pGse = acc.pGse * inv;
      if (acc.cancelCnt > 0) {
        out.phi1PkMax = acc.phi1PkMax;
        out.phi2PkMax = acc.phi2PkMax;
        out.phiShPkMax = acc.phiShPkMax;
        out.cancelPct = acc.cancelPctSum / acc.cancelCnt;
      }
      out.angleSamples = acc.samples;
      return out;
    }

    function finalizeMagLegs() {
      var legs = [];
      var worst = null, maxEnv = 0, anySat = false, anyWarn = false;
      for (var li = 0; li < legOrder.length; li++) {
        var lg = legMaxMap[legOrder[li]];
        var bsSafe = Math.max(lg.bsatEff || 0.40, 0.01);
        lg.utilPct = (lg.bMax / bsSafe) * 100;
        lg.envUtilPct = (lg.bEnv / bsSafe) * 100;
        lg.marginMt = (lg.bsatEff - lg.bMax) * 1000;
        lg.status = lg.utilPct >= 100 ? 'SAT' : ((lg.utilPct >= 80 || lg.envUtilPct >= 95) ? 'WARN' : 'OK');
        if (!worst || lg.utilPct > worst.utilPct) worst = lg;
        if (lg.envUtilPct > maxEnv) maxEnv = lg.envUtilPct;
        if (lg.status === 'SAT') anySat = true;
        else if (lg.status === 'WARN') anyWarn = true;
        legs.push(lg);
      }
      return {
        legs: legs,
        summary: {
          worstLeg: worst,
          worstUtilPct: worst ? worst.utilPct : 0,
          worstEnvUtilPct: maxEnv,
          anySat: anySat,
          anyWarn: anyWarn,
          warnings: Object.keys(fluxWarnSet)
        }
      };
    }
    var finalMagSat = finalizeMagLegs();

    function finalizeCf(repItem, acc) {
      if (!repItem) return null;
      var out = JSON.parse(JSON.stringify(repItem));
      out.isLineAvg = true;
      out.numSteps = numSteps;
      out.iRms = Math.sqrt(acc.iRmsSq * inv);
      if (typeof out.iLf === 'number') out.iLf = Math.sqrt(acc.iLfSq * inv);
      if (typeof out.iHf === 'number') out.iHf = Math.sqrt(acc.iHfSq * inv);
      out.loss = acc.loss * inv;
      out.angleSamples = acc.samples;
      return out;
    }

    var avgMagDetails = repLoss && repLoss.magDetails ? {
      isIpos: repLoss.magDetails.isIpos,
      trSharedActive: repLoss.magDetails.trSharedActive,
      lrTrSharedActive: repLoss.magDetails.lrTrSharedActive,
      trCore: finalizeCore(repLoss.magDetails.trCore, coreAccs.trCore),
      trPriCu: finalizeCu(repLoss.magDetails.trPriCu, cuAccs.trPriCu),
      trSecCu: finalizeCu(repLoss.magDetails.trSecCu, cuAccs.trSecCu),
      tr2Core: finalizeCore(repLoss.magDetails.tr2Core, coreAccs.tr2Core),
      tr2PriCu: finalizeCu(repLoss.magDetails.tr2PriCu, cuAccs.tr2PriCu),
      tr2SecCu: finalizeCu(repLoss.magDetails.tr2SecCu, cuAccs.tr2SecCu),
      trSharedCore: finalizeCore(repLoss.magDetails.trSharedCore, coreAccs.trSharedCore),
      lrCore: finalizeCore(repLoss.magDetails.lrCore, coreAccs.lrCore),
      lrCu: finalizeCu(repLoss.magDetails.lrCu, cuAccs.lrCu),
      lrTrSharedCore: finalizeCore(repLoss.magDetails.lrTrSharedCore, coreAccs.lrTrSharedCore),
      magLegs: finalMagSat.legs,
      magSatSummary: finalMagSat.summary
    } : null;

    var avgCapDetails = repLoss && repLoss.capDetails ? {
      cdc: finalizeCf(repLoss.capDetails.cdc, capAccs.cdc),
      cr: finalizeCf(repLoss.capDetails.cr, capAccs.cr),
      cac: finalizeCf(repLoss.capDetails.cac, capAccs.cac),
      busPri: finalizeCf(repLoss.capDetails.busPri, capAccs.busPri)
    } : null;

    var avgFilterDetails = repLoss && repLoss.filterDetails ? {
      kHf1: repLoss.filterDetails.kHf1,
      kHf2: repLoss.filterDetails.kHf2,
      kGrid: repLoss.filterDetails.kGrid,
      iRip0: Math.sqrt(iRip0SqSum * inv),
      fRip: repLoss.filterDetails.fRip,
      lf1: finalizeCf(repLoss.filterDetails.lf1, fltAccs.lf1),
      cf1: finalizeCf(repLoss.filterDetails.cf1, fltAccs.cf1),
      lf2: finalizeCf(repLoss.filterDetails.lf2, fltAccs.lf2),
      cf2: finalizeCf(repLoss.filterDetails.cf2, fltAccs.cf2)
    } : null;

    for (k in avgPriSum) avgPriSum[k] *= inv;
    for (k in avgSecSum) avgSecSum[k] *= inv;
    for (k in avgPassives) avgPassives[k] *= inv;
    for (k in avgMechs) avgMechs[k] *= inv;

    var avgP = sumP * inv;
    var avgLoss = sumLoss * inv;
    var avgEta = avgP > 1 ? clamp(avgP / (avgP + avgLoss) * 100, 0, 99.99) : 0;
    var tc = getTankConstants(params, params.fs);
    var vCrRated = Math.max((params.mag && params.mag.vCrRated) || 630, 50);

    return {
      tank: tc,
      profile: {
        angles: angles, vac: vacArr, iac: iacArr, pTarget: pTargetArr, pActual: pActualArr,
        dPhi: dPhiArr, d1: d1Arr, d2: d2Arr, fsArr: fsArr, burstDutyArr: burstDutyArr, pLoss: pLossArr,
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
        vCrRated: vCrRated,
        vcrUtilPct: (maxVcrPk / vCrRated) * 100,
        vcrWarn: maxVcrPk > 0.85 * vCrRated,
        backflowPriPct: (sumBackflowPri * inv / Math.max(avgP, 10)) * 100,
        backflowSecPct: (sumBackflowSec * inv / Math.max(avgP, 10)) * 100,
        idcAvg: sumIdc * inv,
        priZvsPct: (sumZvsPri * inv) * 100,
        secZvsPct: (sumZvsSec * inv) * 100,
        maxDeltaD1: maxDeltaD1,
        maxDeltaD2: maxDeltaD2,
        maxDeltaFsKhz: maxDeltaFsKhz,
        burstAnglesCount: burstAnglesCount,
        zcActiveAnglesCount: zcActiveAnglesCount,
        anyPowerLimited: anyPowerLimited
      },
      zvsSummary: zvsSummary,
      avgLoss: {
        devices: avgDevices,
        priSum: avgPriSum,
        secSum: avgSecSum,
        isIpos: params.trConfig === 'ipos',
        trSharedActive: params.trConfig === 'ipos' && !!(params.mag && params.mag.trSharedCore),
        lrTrSharedActive: !!(params.mag && params.mag.lrTrSharedCore),
        passives: avgPassives,
        mechanisms: avgMechs,
        magDetails: avgMagDetails,
        capDetails: avgCapDetails,
        filterDetails: avgFilterDetails,
        zvsSummary: zvsSummary,
        totalLoss: avgLoss,
        efficiency: avgEta,
        isLineAvg: true,
        numSteps: numSteps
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

  // Fast half-cycle line solver for electro-thermal iteration, efficiency curves, and parameter sweeps
  function solveLineCycleFast(params, halfSteps, N) {
    var steps = halfSteps || 18;
    var nPts = N || 160;
    var sumP = 0, sumLoss = 0, sumIpSq = 0, sumIrSq = 0, sumZvsPri = 0, sumZvsSec = 0;
    var sumBackflowPri = 0, sumPriTotal = 0, sumSecTotal = 0, sumTrTotal = 0, sumLrTotal = 0, sumMagTotal = 0;
    var maxVcrPk = 0;
    var maxPriSwTotal = 0, maxSecSwTotal = 0;

    for (var i = 0; i < steps; i++) {
      var theta = (180 / steps) * (i + 0.5);
      var cyc = solveSwitchingCycle(params, theta, nPts);
      var loss = computeCycleLosses(cyc, params, true);

      sumP += Math.abs(cyc.metrics.pAvgCycle);
      sumLoss += loss.totalLoss;
      sumIpSq += cyc.metrics.ipRms * cyc.metrics.ipRms;
      sumIrSq += cyc.metrics.irRms * cyc.metrics.irRms;
      sumZvsPri += cyc.metrics.priZvsRatio;
      sumZvsSec += cyc.metrics.secZvsRatio;
      sumBackflowPri += cyc.metrics.pPriRef || 0;
      sumPriTotal += loss.priSum.total;
      sumSecTotal += loss.secSum.total;
      sumTrTotal += loss.passives.trTotal;
      sumLrTotal += loss.passives.lrTotal;
      sumMagTotal += loss.passives.magTotal;
      if (cyc.metrics.vcrPk > maxVcrPk) maxVcrPk = cyc.metrics.vcrPk;

      for (var k = 0; k < 4; k++) {
        var pSw = loss.devices[ALL_SWITCH_NAMES[k]].total;
        if (pSw > maxPriSwTotal) maxPriSwTotal = pSw;
      }
      for (k = 4; k < ALL_SWITCH_NAMES.length; k++) {
        var sSw = loss.devices[ALL_SWITCH_NAMES[k]].total;
        if (sSw > maxSecSwTotal) maxSecSwTotal = sSw;
      }
    }

    var inv = 1 / steps;
    var avgP = sumP * inv;
    var avgLoss = sumLoss * inv;
    var eta = avgP > 1 ? clamp(avgP / (avgP + avgLoss) * 100, 0, 99.99) : 0;
    return {
      avgPower: avgP,
      avgLoss: avgLoss,
      efficiency: eta,
      ipRms: Math.sqrt(sumIpSq * inv),
      irRms: Math.sqrt(sumIrSq * inv),
      vcrPk: maxVcrPk,
      priZvsPct: sumZvsPri * inv * 100,
      secZvsPct: sumZvsSec * inv * 100,
      backflowPct: (sumBackflowPri * inv / Math.max(avgP, 10)) * 100,
      priLoss: sumPriTotal * inv,
      secLoss: sumSecTotal * inv,
      trLoss: sumTrTotal * inv,
      lrLoss: sumLrTotal * inv,
      magLoss: sumMagTotal * inv,
      maxPriSwTotal: maxPriSwTotal,
      maxSecSwTotal: maxSecSwTotal
    };
  }

  // Self-consistent electro-thermal fixed-point solver (Tj_pri, Tj_sec, T_Tr, T_Lr)
  function solveElectroThermal(params, maxIterOverride) {
    var tAmb = typeof params.tAmb === 'number' ? params.tAmb : 40;
    var rthPriHs = Math.max(params.rthPriHs || 0.45, 0.05);
    var rthPriJhs = Math.max(params.rthPriJhs || 0.9, 0.05);
    var rthSecHs = Math.max(params.rthSecHs || 0.45, 0.05);
    var rthSecJhs = Math.max(params.rthSecJhs || 1.0, 0.05);
    var rthTr = Math.max(params.rthTr || 1.2, 0.1);
    var rthLr = Math.max(params.rthLr || 1.0, 0.1);
    var priNpar = Math.max(Math.round(params.priNpar || 1), 1);
    var secNpar = Math.max(Math.round(params.secNpar || 1), 1);

    var work = JSON.parse(JSON.stringify(params));
    work.thermalMode = 'coupled';
    work.useFrozenPoint = false;

    var tjPri = tAmb + 35;
    var tjSec = tAmb + 35;
    var tTr = tAmb + 35;
    var tLr = tAmb + 35;
    var tHsPri = tAmb + 15;
    var tHsSec = tAmb + 15;

    var maxIter = maxIterOverride || 8;
    var converged = false;
    var runaway = false;
    var iterUsed = 0;
    var lastFast = null;

    for (var it = 1; it <= maxIter; it++) {
      iterUsed = it;
      work.tjPri = tjPri;
      work.tjSec = tjSec;
      work.tTr = tTr;
      work.tLr = tLr;

      lastFast = solveLineCycleFast(work, 12, 120);
      tHsPri = tAmb + lastFast.priLoss * rthPriHs;
      var tjPriNew = tHsPri + (lastFast.maxPriSwTotal / priNpar) * rthPriJhs;
      tHsSec = tAmb + lastFast.secLoss * rthSecHs;
      var tjSecNew = tHsSec + (lastFast.maxSecSwTotal / secNpar) * rthSecJhs;
      var tTrNew = tAmb + lastFast.trLoss * rthTr;
      var tLrNew = tAmb + lastFast.lrLoss * rthLr;

      var damp = 0.7;
      var tjPriNext = tjPri + damp * (tjPriNew - tjPri);
      var tjSecNext = tjSec + damp * (tjSecNew - tjSec);
      var tTrNext = tTr + damp * (tTrNew - tTr);
      var tLrNext = tLr + damp * (tLrNew - tLr);

      var maxDiff = Math.max(
        Math.abs(tjPriNext - tjPri),
        Math.abs(tjSecNext - tjSec),
        Math.abs(tTrNext - tTr),
        Math.abs(tLrNext - tLr)
      );

      tjPri = clamp(tjPriNext, tAmb, 260);
      tjSec = clamp(tjSecNext, tAmb, 260);
      tTr = clamp(tTrNext, tAmb, 260);
      tLr = clamp(tLrNext, tAmb, 260);

      if (tjPri >= 245 || tjSec >= 245) {
        runaway = true;
        break;
      }
      if (maxDiff < 0.25) {
        converged = true;
        break;
      }
    }

    var warnings = [];
    if (runaway) warnings.push('出现热失控趋势 (>220°C)');
    if (tjPri > 150) warnings.push('原边 Tj,p 超限 (' + tjPri.toFixed(1) + '°C > 150°C)');
    if (tjSec > 150) warnings.push('副边 Tj,s 超限 (' + tjSec.toFixed(1) + '°C > 150°C)');
    if (tTr > 125) warnings.push('变压器 Tr 过温 (' + tTr.toFixed(1) + '°C > 125°C)');
    if (tLr > 125) warnings.push('谐振电感 Lr 过温 (' + tLr.toFixed(1) + '°C > 125°C)');

    return {
      mode: 'coupled',
      converged: converged,
      iterations: iterUsed,
      runaway: runaway,
      tAmb: tAmb,
      tHsPri: tHsPri,
      tjPri: tjPri,
      tHsSec: tHsSec,
      tjSec: tjSec,
      tTr: tTr,
      tLr: tLr,
      avgLoss: lastFast ? lastFast.avgLoss : 0,
      efficiency: lastFast ? lastFast.efficiency : 0,
      warnings: warnings
    };
  }

  function calcGridReactiveMetrics(params, pLoadW) {
    var mag = params.mag || {};
    var cTot = Math.max(mag.cac || 4.7e-6, 0) + Math.max(mag.cf1 || 2.2e-6, 0) + Math.max(mag.cf2 || 1.0e-6, 0);
    var wg = 2 * Math.PI * (params.fg || 50);
    var vacRms = Math.max(params.vacRms || 230, 1);
    var iCapRms = wg * cTot * vacRms;
    var qCapVar = vacRms * iCapRms;
    var pAbs = Math.max(Math.abs(pLoadW), 1);
    var sVa = Math.hypot(pAbs, qCapVar);
    var pfGrid = pAbs / Math.max(sVa, 1e-6);
    var phiCompDeg = -Math.atan2(qCapVar, pAbs) * (180 / Math.PI);
    return {
      cTot: cTot,
      iCapRms: iCapRms,
      qCapVar: qCapVar,
      pfGrid: pfGrid,
      phiCompDeg: phiCompDeg
    };
  }

  // Full load efficiency curve & European / CEC weighted efficiencies
  function computeLoadEfficiencyCurve(params) {
    var fracs = [0.05, 0.10, 0.20, 0.30, 0.50, 0.75, 1.00];
    var pBase = Math.max(params.pOut || 3680, 50);
    var points = [];
    var isOpt = params.optMode === 'max_eff' || params.optMode === 'min_rms' || params.optMode === 'max_zvs';
    var halfSteps = isOpt ? 9 : 18;
    var ptsPerCyc = isOpt ? 100 : 160;

    for (var i = 0; i < fracs.length; i++) {
      var frac = fracs[i];
      var pLoad = frac * pBase;
      var work = JSON.parse(JSON.stringify(params));
      work.useFrozenPoint = false;
      work.pOut = pLoad;
      work.pInst = pLoad;

      var therm = null;
      if (work.thermalMode === 'coupled') {
        therm = solveElectroThermal(work, 4);
        work.tjPri = therm.tjPri;
        work.tjSec = therm.tjSec;
        work.tTr = therm.tTr;
        work.tLr = therm.tLr;
      }

      var res = solveLineCycleFast(work, halfSteps, ptsPerCyc);
      var pfInfo = calcGridReactiveMetrics(work, pLoad);
      var otherLoss = Math.max(res.avgLoss - res.priLoss - res.secLoss - res.magLoss, 0);

      points.push({
        frac: frac,
        pctLabel: (frac * 100).toFixed(0) + '%',
        pLoad: pLoad,
        efficiency: res.efficiency,
        totalLoss: res.avgLoss,
        priLoss: res.priLoss,
        secLoss: res.secLoss,
        magLoss: res.magLoss,
        otherLoss: otherLoss,
        priZvsPct: res.priZvsPct,
        secZvsPct: res.secZvsPct,
        vcrPk: res.vcrPk,
        ipRms: res.ipRms,
        irRms: res.irRms,
        pfGrid: pfInfo.pfGrid,
        tjPri: therm ? therm.tjPri : work.tj,
        tjSec: therm ? therm.tjSec : work.tj
      });
    }

    var e5 = points[0].efficiency;
    var e10 = points[1].efficiency;
    var e20 = points[2].efficiency;
    var e30 = points[3].efficiency;
    var e50 = points[4].efficiency;
    var e75 = points[5].efficiency;
    var e100 = points[6].efficiency;

    var etaEU = 0.03 * e5 + 0.06 * e10 + 0.13 * e20 + 0.10 * e30 + 0.48 * e50 + 0.20 * e100;
    var etaCEC = 0.04 * e10 + 0.05 * e20 + 0.12 * e30 + 0.21 * e50 + 0.53 * e75 + 0.05 * e100;
    var etaMax = 0;
    for (i = 0; i < points.length; i++) {
      if (points[i].efficiency > etaMax) etaMax = points[i].efficiency;
    }

    return {
      pRated: pBase,
      etaEU: etaEU,
      etaCEC: etaCEC,
      etaMax: etaMax,
      etaFull: e100,
      points: points
    };
  }

  // Multi-parameter Pareto design sweep
  function runParameterSweep(params, cfg) {
    cfg = cfg || {};
    var paramType = cfg.param || 'n_inv';
    var steps = clamp(Math.round(cfg.steps || 9), 3, 19);
    var vCrRated = Math.max((params.mag && params.mag.vCrRated) || 630, 50);

    var values = [];
    if (paramType === 'priNpar') {
      var pLo = clamp(Math.round(cfg.min || 1), 1, 6);
      var pHi = clamp(Math.round(cfg.max || 6), pLo, 8);
      for (var k = pLo; k <= pHi; k++) values.push(k);
    } else {
      var minV = Number(cfg.min);
      var maxV = Number(cfg.max);
      if (!isFinite(minV) || !isFinite(maxV) || maxV <= minV) {
        if (paramType === 'n_inv') { minV = 5.5; maxV = 9.0; }
        else if (paramType === 'lr') { minV = 15; maxV = 60; }
        else if (paramType === 'fr') { minV = 55; maxV = 120; }
        else { minV = 70; maxV = 180; }
      }
      for (k = 0; k < steps; k++) {
        values.push(minV + (maxV - minV) * (k / Math.max(steps - 1, 1)));
      }
    }

    var lmSecBase = (params.lm || 20.41e-6) / Math.max(params.n * params.n, 1e-4);
    var frBase = 1 / (2 * Math.PI * Math.sqrt(Math.max(params.lr * params.cr, 1e-18)));
    var points = [];
    var bestIndex = -1;
    var bestEffFeasible = -1;

    for (var i = 0; i < values.length; i++) {
      var xv = values[i];
      var work = JSON.parse(JSON.stringify(params));
      work.useFrozenPoint = false;

      var xLabel = '';
      if (paramType === 'n_inv') {
        work.n = 1 / Math.max(xv, 0.5);
        work.lm = lmSecBase * work.n * work.n;
        xLabel = '1:' + xv.toFixed(2);
      } else if (paramType === 'lr') {
        work.lr = Math.max(xv, 1) * 1e-6;
        if (cfg.keepFr !== false) {
          work.cr = 1 / (Math.pow(2 * Math.PI * frBase, 2) * work.lr);
        }
        xLabel = xv.toFixed(1) + ' µH';
      } else if (paramType === 'fr') {
        var fHz = Math.max(xv, 10) * 1e3;
        work.cr = 1 / (Math.pow(2 * Math.PI * fHz, 2) * work.lr);
        xLabel = xv.toFixed(0) + ' kHz';
      } else if (paramType === 'fs') {
        work.fs = Math.max(xv, 15) * 1e3;
        xLabel = xv.toFixed(0) + ' kHz';
      } else if (paramType === 'priNpar') {
        work.priNpar = xv;
        xLabel = xv + ' 并';
      }

      if (work.thermalMode === 'coupled') {
        var th = solveElectroThermal(work, 4);
        work.tjPri = th.tjPri;
        work.tjSec = th.tjSec;
        work.tTr = th.tTr;
        work.tLr = th.tLr;
      }

      var isOpt = work.optMode === 'max_eff' || work.optMode === 'min_rms' || work.optMode === 'max_zvs';
      var res = solveLineCycleFast(work, isOpt ? 9 : 12, isOpt ? 100 : 140);
      var vcrWarn = res.vcrPk > 0.85 * vCrRated;
      var pt = {
        xVal: xv,
        label: xLabel,
        efficiency: res.efficiency,
        totalLoss: res.avgLoss,
        vcrPk: res.vcrPk,
        vcrWarn: vcrWarn,
        irRms: res.irRms,
        ipRms: res.ipRms,
        priZvsPct: res.priZvsPct,
        secZvsPct: res.secZvsPct,
        backflowPct: res.backflowPct
      };
      points.push(pt);
      if (!vcrWarn && pt.efficiency > bestEffFeasible) {
        bestEffFeasible = pt.efficiency;
        bestIndex = i;
      }
    }
    if (bestIndex === -1 && points.length > 0) {
      bestIndex = 0;
      for (i = 1; i < points.length; i++) {
        if (points[i].efficiency > points[bestIndex].efficiency) bestIndex = i;
      }
    }

    return {
      param: paramType,
      keepFr: cfg.keepFr !== false,
      vCrRated: vCrRated,
      bestIndex: bestIndex,
      points: points
    };
  }

  // Two-stage output filter Bode plot, grid reactive power PF, and grid current FFT/THD
  function computeFilterBodeAndGridQuality(cycle, lineResult, params) {
    var mag = params.mag || {};
    var fs = (cycle && cycle.fsUsed) || params.fs || 100e3;
    var fg = params.fg || 50;

    // 1. Bode sweep: 100 Hz to 1 MHz (120 log-spaced points)
    var numPts = 120;
    var fMin = 100;
    var fMax = 1e6;
    var logMin = Math.log(fMin);
    var logSpan = Math.log(fMax) - logMin;

    var freqs = new Float64Array(numPts);
    var magDb = new Float64Array(numPts);
    var phaseDeg = new Float64Array(numPts);
    var zInOhm = new Float64Array(numPts);

    var prevPh = 0;
    for (var i = 0; i < numPts; i++) {
      var f = Math.exp(logMin + (i / (numPts - 1)) * logSpan);
      var ev = evalFilterLadderAtFreq(mag, f);
      freqs[i] = f;
      var gain = Math.max(ev.kGrid, 1e-8);
      magDb[i] = 20 * Math.log(gain) / Math.LN10;
      zInOhm[i] = Math.hypot(ev.zIn[0], ev.zIn[1]);

      var rawPh = Math.atan2(ev.hGrid[1], ev.hGrid[0]) * (180 / Math.PI);
      if (i > 0) {
        while (rawPh - prevPh > 180) rawPh -= 360;
        while (rawPh - prevPh < -180) rawPh += 360;
      }
      phaseDeg[i] = rawPh;
      prevPh = rawPh;
    }

    var peaks = [];
    for (i = 1; i < numPts - 1; i++) {
      if (magDb[i] > magDb[i - 1] && magDb[i] > magDb[i + 1] && magDb[i] > 2.5) {
        peaks.push({ freqHz: freqs[i], magDb: magDb[i] });
      }
    }

    var evFs = evalFilterLadderAtFreq(mag, fs);
    var ev2Fs = evalFilterLadderAtFreq(mag, 2 * fs);
    var attAtFsDb = 20 * Math.log(Math.max(evFs.kGrid, 1e-8)) / Math.LN10;
    var attAt2fsDb = 20 * Math.log(Math.max(ev2Fs.kGrid, 1e-8)) / Math.LN10;

    // 2. Grid capacitive reactive power & real PF
    var pfInfo = calcGridReactiveMetrics(params, params.pOut);

    // 3. Low-frequency harmonics from 36-angle line-cycle power profile + HF switching harmonics from icyc(t)
    var lfHarmonics = [];
    var iLfHarmSq = 0;
    var iFundRms = Math.max(params.pOut / Math.max(params.vacRms, 1), 0.1);
    if (lineResult && lineResult.profile && lineResult.profile.pActual) {
      var angs = lineResult.profile.angles;
      var pAct = lineResult.profile.pActual;
      var vacLine = lineResult.profile.vac;
      var M36 = angs.length;
      var iWave = new Float64Array(M36);
      for (i = 0; i < M36; i++) {
        var vAbs = Math.abs(vacLine[i]);
        iWave[i] = vAbs > 2.0 ? (pAct[i] / vacLine[i]) : 0;
      }
      var re1 = 0, im1 = 0;
      for (i = 0; i < M36; i++) {
        var th1 = angs[i] * Math.PI / 180;
        re1 += iWave[i] * Math.cos(th1);
        im1 += iWave[i] * Math.sin(th1);
      }
      re1 *= 2 / M36; im1 *= 2 / M36;
      var fundCalc = Math.hypot(re1, im1) / Math.SQRT2;
      if (fundCalc > 0.2) iFundRms = fundCalc;

      var lfOrders = [3, 5, 7, 9];
      for (var li = 0; li < lfOrders.length; li++) {
        var ho = lfOrders[li];
        var reh = 0, imh = 0;
        for (i = 0; i < M36; i++) {
          var thh = ho * angs[i] * Math.PI / 180;
          reh += iWave[i] * Math.cos(thh);
          imh += iWave[i] * Math.sin(thh);
        }
        reh *= 2 / M36; imh *= 2 / M36;
        var ihRms = Math.hypot(reh, imh) / Math.SQRT2;
        iLfHarmSq += ihRms * ihRms;
        lfHarmonics.push({
          order: ho,
          freqHz: ho * fg,
          label: ho + 'th (' + (ho * fg) + 'Hz)',
          iRms: ihRms,
          pctFund: (ihRms / iFundRms) * 100
        });
      }
    }

    var hfHarmonics = [];
    var iHfGridSq = 0;
    var iHfRawSq = 0;
    if (cycle && cycle.icyc) {
      var icyc = cycle.icyc;
      var N = icyc.length;
      var hfOrders = [1, 2, 3, 4, 6];
      for (var hi = 0; hi < hfOrders.length; hi++) {
        var h = hfOrders[hi];
        var re = 0, im = 0;
        var step = (2 * Math.PI * h) / N;
        for (i = 0; i < N; i++) {
          re += icyc[i] * Math.cos(step * i);
          im += icyc[i] * Math.sin(step * i);
        }
        re *= 2 / N; im *= 2 / N;
        var iRawRms = Math.hypot(re, im) / Math.SQRT2;
        var fHarm = h * fs;
        var evH = evalFilterLadderAtFreq(mag, fHarm);
        var iFiltRms = iRawRms * evH.kGrid;
        iHfRawSq += iRawRms * iRawRms;
        iHfGridSq += iFiltRms * iFiltRms;
        hfHarmonics.push({
          order: h,
          freqHz: fHarm,
          label: (h === 1 ? 'fs' : h + 'fs') + ' (' + (fHarm / 1000).toFixed(0) + 'k)',
          iRawRms: iRawRms,
          iGridRms: iFiltRms,
          attDb: 20 * Math.log(Math.max(evH.kGrid, 1e-8)) / Math.LN10
        });
      }
    }

    var lfThdPct = (Math.sqrt(iLfHarmSq) / iFundRms) * 100;
    var hfGridThdPct = (Math.sqrt(iHfGridSq) / iFundRms) * 100;
    var totalThdPct = (Math.hypot(Math.sqrt(iLfHarmSq), Math.sqrt(iHfGridSq)) / iFundRms) * 100;

    var diagnostics = [];
    for (i = 0; i < peaks.length; i++) {
      var pk = peaks[i];
      if (pk.magDb > 18) {
        diagnostics.push('第 ' + (i + 1) + ' 级谐振峰 (' + (pk.freqHz / 1000).toFixed(1) + ' kHz) 尖峰达 +' + pk.magDb.toFixed(1) + ' dB，建议适当增大电容串联阻尼 ESR 或加 RC 阻尼支路。');
      } else {
        diagnostics.push('LC 谐振峰 @ ' + (pk.freqHz / 1000).toFixed(1) + ' kHz，峰值 +' + pk.magDb.toFixed(1) + ' dB（阻尼可控）。');
      }
    }
    if (attAt2fsDb > -40) {
      diagnostics.push('2fs (' + (2 * fs / 1000).toFixed(0) + ' kHz) 衰减为 ' + attAt2fsDb.toFixed(1) + ' dB（弱于 -40 dB），可适当加大 Lf1/Lf2 或 Cf1。');
    } else {
      diagnostics.push('2fs (' + (2 * fs / 1000).toFixed(0) + ' kHz) 衰减 ' + attAt2fsDb.toFixed(1) + ' dB，高频纹波抑制充裕。');
    }
    if (pfInfo.pfGrid < 0.99) {
      diagnostics.push('输出总电容 ' + (pfInfo.cTot * 1e6).toFixed(1) + ' µF 引入容性无功 ' + pfInfo.qCapVar.toFixed(0) + ' var，当前电网 PF=' + pfInfo.pfGrid.toFixed(4) + '（可设 φg ≈ ' + pfInfo.phiCompDeg.toFixed(1) + '° 进行前馈补偿）。');
    }

    return {
      bode: {
        freqs: freqs,
        magDb: magDb,
        phaseDeg: phaseDeg,
        zInOhm: zInOhm,
        peaks: peaks,
        attAtFsDb: attAtFsDb,
        attAt2fsDb: attAt2fsDb
      },
      grid: {
        cTot: pfInfo.cTot,
        iCapRms: pfInfo.iCapRms,
        qCapVar: pfInfo.qCapVar,
        pfGrid: pfInfo.pfGrid,
        phiCompDeg: pfInfo.phiCompDeg,
        iFundRms: iFundRms,
        iHfRawRms: Math.sqrt(iHfRawSq),
        iHfGridRms: Math.sqrt(iHfGridSq),
        lfThdPct: lfThdPct,
        hfGridThdPct: hfGridThdPct,
        totalThdPct: totalThdPct,
        lfHarmonics: lfHarmonics,
        hfHarmonics: hfHarmonics
      },
      diagnostics: diagnostics
    };
  }

  // (P, theta_g) 2D Efficiency, ZVS Zone, vCr Stress, and Backflow Map
  function computeOperatingMap2D(params, cfg) {
    cfg = cfg || {};
    var pRows = clamp(Math.round(cfg.pRows || 10), 4, 14);
    var thetaCols = clamp(Math.round(cfg.thetaCols || 18), 6, 36);
    var pRated = Math.max(params.pOut || 3680, 50);
    var vCrRated = Math.max((params.mag && params.mag.vCrRated) || 630, 50);

    var pAxis = [];
    var loadPctAxis = [];
    for (var r = 0; r < pRows; r++) {
      var frac = 0.10 + 0.90 * (r / Math.max(pRows - 1, 1));
      loadPctAxis.push(frac * 100);
      pAxis.push(frac * pRated);
    }

    var thetaAxis = [];
    for (var c = 0; c < thetaCols; c++) {
      thetaAxis.push((180 / thetaCols) * (c + 0.5));
    }

    var isOpt = params.optMode === 'max_eff' || params.optMode === 'min_rms' || params.optMode === 'max_zvs';
    var nSample = isOpt ? 64 : 96;
    var cells = [];
    var fullZvsCount = 0, priZvsCount = 0, secZvsCount = 0, vcrWarnCount = 0, burstCount = 0;
    var sumEff = 0, maxEff = 0, minEff = 100, maxVcr = 0, maxBackflow = 0;

    for (r = 0; r < pRows; r++) {
      var rowArr = [];
      var work = JSON.parse(JSON.stringify(params));
      work.useFrozenPoint = false;
      work.pOut = pAxis[r];
      work.pInst = pAxis[r];

      var halfMods = buildHalfCycleMods(work, thetaCols, true);
      for (c = 0; c < thetaCols; c++) {
        var th = thetaAxis[c];
        var cyc = solveSwitchingCycle(work, th, nSample, halfMods[c]);
        var loss = computeCycleLosses(cyc, work, true);
        var priZ = cyc.metrics.priZvsRatio * 100;
        var secZ = cyc.metrics.secZvsRatio * 100;
        var zone = (priZ >= 75 && secZ >= 75) ? 3 : (priZ >= 75 ? 2 : (secZ >= 75 ? 1 : 0));
        var vcrPk = cyc.metrics.vcrPk;
        var vcrW = vcrPk > 0.85 * vCrRated;
        var bfPct = cyc.metrics.backflowPriPct;
        var eta = loss.efficiency;

        if (zone === 3) fullZvsCount++;
        if (priZ >= 75) priZvsCount++;
        if (secZ >= 75) secZvsCount++;
        if (vcrW) vcrWarnCount++;
        if (cyc.mod.zcActive === 'burst') burstCount++;

        sumEff += eta;
        if (eta > maxEff) maxEff = eta;
        if (eta < minEff) minEff = eta;
        if (vcrPk > maxVcr) maxVcr = vcrPk;
        if (bfPct > maxBackflow) maxBackflow = bfPct;

        rowArr.push({
          row: r,
          col: c,
          pLoad: pAxis[r],
          loadPct: loadPctAxis[r],
          thetaDeg: th,
          vac: cyc.mod.vac,
          efficiency: eta,
          totalLoss: loss.totalLoss,
          priZvsPct: priZ,
          secZvsPct: secZ,
          zvsZone: zone,
          vcrPk: vcrPk,
          vcrWarn: vcrW,
          backflowPriPct: bfPct,
          d1: cyc.mod.d1,
          d2: cyc.mod.d2,
          dPhi: cyc.mod.dPhi,
          fsKhz: cyc.fsUsed / 1000,
          burstDuty: typeof cyc.mod.burstDuty === 'number' ? cyc.mod.burstDuty : 1.0,
          zcActive: cyc.mod.zcActive || 'none'
        });
      }
      cells.push(rowArr);
    }

    var totalCells = pRows * thetaCols;
    return {
      pRows: pRows,
      thetaCols: thetaCols,
      pAxis: pAxis,
      loadPctAxis: loadPctAxis,
      thetaAxis: thetaAxis,
      vCrRated: vCrRated,
      cells: cells,
      summary: {
        totalCells: totalCells,
        fullZvsAreaPct: (fullZvsCount / totalCells) * 100,
        priZvsAreaPct: (priZvsCount / totalCells) * 100,
        secZvsAreaPct: (secZvsCount / totalCells) * 100,
        avgMapEff: sumEff / totalCells,
        maxMapEff: maxEff,
        minMapEff: minEff,
        maxVcrPk: maxVcr,
        maxBackflowPct: maxBackflow,
        vcrOverLimitCells: vcrWarnCount,
        burstCells: burstCount
      }
    };
  }

  // Generate 2D DSP/MCU Control Lookup Table (.h C99 header with bilinear lookup + .csv)
  function generateDspLut(params, cfg) {
    cfg = cfg || {};
    var pLevels = clamp(Math.round(cfg.pLevels || 6), 3, 12);
    var thetaSteps = clamp(Math.round(cfg.thetaSteps || 36), 12, 91);
    var rawName = String(cfg.tableName || 'DAB_CYCLO').replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
    if (!rawName || /^[0-9]/.test(rawName)) rawName = 'DAB_' + rawName;

    var pRated = Math.max(params.pOut || 3680, 50);
    var pAxis = [];
    var loadPctAxis = [];
    for (var r = 0; r < pLevels; r++) {
      var frac = 0.10 + 0.90 * (r / Math.max(pLevels - 1, 1));
      loadPctAxis.push(frac * 100);
      pAxis.push(frac * pRated);
    }

    var thetaAxis = [];
    for (var c = 0; c < thetaSteps; c++) {
      thetaAxis.push((180 * c) / Math.max(thetaSteps - 1, 1));
    }

    var anchorSteps = 18;
    var anchorRows = [];
    for (r = 0; r < pLevels; r++) {
      var work = JSON.parse(JSON.stringify(params));
      work.useFrozenPoint = false;
      work.pOut = pAxis[r];
      work.pInst = pAxis[r];

      var halfMods = buildHalfCycleMods(work, anchorSteps, true);
      var anchorPts = [];
      for (var k = 0; k < anchorSteps; k++) {
        var cycA = solveSwitchingCycle(work, halfMods[k].theta, 72, halfMods[k]);
        var lossA = computeCycleLosses(cycA, work, true);
        anchorPts.push({
          theta: halfMods[k].theta,
          d1: cycA.mod.d1,
          d2: cycA.mod.d2,
          dPhi: cycA.mod.dPhi,
          fsKhz: cycA.fsUsed / 1000,
          burstDuty: typeof cycA.mod.burstDuty === 'number' ? cycA.mod.burstDuty : 1.0,
          zcActive: cycA.mod.zcActive || 'none',
          eta: lossA.efficiency,
          priZvs: cycA.metrics.priZvsRatio * 100,
          secZvs: cycA.metrics.secZvsRatio * 100
        });
      }
      anchorRows.push(anchorPts);
    }

    function interpAnchorRow(rowPts, thDeg) {
      if (thDeg <= rowPts[0].theta) {
        var f0 = rowPts[0];
        var edgeScale = thDeg < 1.0 ? thDeg / Math.max(f0.theta, 1) : 1.0;
        return {
          d1: f0.d1, d2: f0.d2, dPhi: f0.dPhi * edgeScale, fsKhz: f0.fsKhz,
          burstDuty: thDeg < 0.5 && f0.zcActive === 'burst' ? 0.05 : f0.burstDuty,
          zcActive: f0.zcActive, eta: f0.eta, priZvs: f0.priZvs, secZvs: f0.secZvs
        };
      }
      var last = rowPts[rowPts.length - 1];
      if (thDeg >= last.theta) {
        var tailScale = thDeg > 179.0 ? (180 - thDeg) / Math.max(180 - last.theta, 1) : 1.0;
        return {
          d1: last.d1, d2: last.d2, dPhi: last.dPhi * tailScale, fsKhz: last.fsKhz,
          burstDuty: thDeg > 179.5 && last.zcActive === 'burst' ? 0.05 : last.burstDuty,
          zcActive: last.zcActive, eta: last.eta, priZvs: last.priZvs, secZvs: last.secZvs
        };
      }
      for (var m = 0; m < rowPts.length - 1; m++) {
        var a = rowPts[m], b = rowPts[m + 1];
        if (thDeg >= a.theta && thDeg <= b.theta) {
          var t = (thDeg - a.theta) / Math.max(b.theta - a.theta, 1e-6);
          return {
            d1: a.d1 + t * (b.d1 - a.d1),
            d2: a.d2 + t * (b.d2 - a.d2),
            dPhi: a.dPhi + t * (b.dPhi - a.dPhi),
            fsKhz: a.fsKhz + t * (b.fsKhz - a.fsKhz),
            burstDuty: a.burstDuty + t * (b.burstDuty - a.burstDuty),
            zcActive: t < 0.5 ? a.zcActive : b.zcActive,
            eta: a.eta + t * (b.eta - a.eta),
            priZvs: a.priZvs + t * (b.priZvs - a.priZvs),
            secZvs: a.secZvs + t * (b.secZvs - a.secZvs)
          };
        }
      }
      return rowPts[0];
    }

    var table = [];
    var maxDeltaD1 = 0, maxDeltaD2 = 0, maxDeltaFsKhz = 0, burstEntryCount = 0;
    var csvLines = ['P_W,Load_Pct,Theta_deg,Vac_V,D1_pu,D2_pu,Dphi_pu,fs_kHz,Burst_Duty,ZC_Mode,Eta_pct,PriZVS_pct,SecZVS_pct'];

    for (r = 0; r < pLevels; r++) {
      var rowEntries = [];
      for (c = 0; c < thetaSteps; c++) {
        var th = thetaAxis[c];
        var vac = Math.SQRT2 * params.vacRms * Math.sin(th * Math.PI / 180);
        var pt = interpAnchorRow(anchorRows[r], th);
        rowEntries.push(pt);
        if (pt.zcActive === 'burst' || pt.burstDuty < 0.995) burstEntryCount++;
        if (c > 0) {
          var prevPt = rowEntries[c - 1];
          maxDeltaD1 = Math.max(maxDeltaD1, Math.abs(pt.d1 - prevPt.d1));
          maxDeltaD2 = Math.max(maxDeltaD2, Math.abs(pt.d2 - prevPt.d2));
          maxDeltaFsKhz = Math.max(maxDeltaFsKhz, Math.abs(pt.fsKhz - prevPt.fsKhz));
        }
        csvLines.push([
          pAxis[r].toFixed(1),
          loadPctAxis[r].toFixed(1),
          th.toFixed(2),
          vac.toFixed(2),
          pt.d1.toFixed(5),
          pt.d2.toFixed(5),
          pt.dPhi.toFixed(5),
          pt.fsKhz.toFixed(2),
          pt.burstDuty.toFixed(4),
          pt.zcActive,
          pt.eta.toFixed(2),
          pt.priZvs.toFixed(1),
          pt.secZvs.toFixed(1)
        ].join(','));
      }
      table.push(rowEntries);
    }

    var lowerName = rawName.toLowerCase();
    var cLines = [
      '/*',
      ' * Auto-generated by Secondary-Resonant DAB Cycloconverter Workbench',
      ' * Topology: Vdc=' + params.vdc + 'V <-> Vac=' + params.vacRms + 'Vrms (' + (params.dir >= 0 ? 'DC->AC' : 'AC->DC') + '), Prated=' + pRated + 'W, n=1:' + (1 / params.n).toFixed(2),
      ' * Tank: Lr=' + (params.lr * 1e6).toFixed(1) + 'uH, Cr=' + (params.cr * 1e9).toFixed(1) + 'nF, Mode=' + params.modMode + ' / ' + params.optMode + ', Smooth=' + (params.smoothTrajectory ? 'ON' : 'OFF') + ', ZC=' + (params.zeroCrossMode || 'none'),
      ' */',
      '#ifndef ' + rawName + '_LUT_H',
      '#define ' + rawName + '_LUT_H',
      '',
      '#include <stdint.h>',
      '',
      '#define ' + rawName + '_P_LEVELS     (' + pLevels + 'u)',
      '#define ' + rawName + '_THETA_STEPS  (' + thetaSteps + 'u)',
      '',
      'typedef struct {',
      '  float d1_pu;',
      '  float d2_pu;',
      '  float dphi_pu;',
      '  float fs_khz;',
      '  float burst_duty;',
      '} ' + rawName + '_Point_t;',
      '',
      'static const float ' + rawName + '_P_AXIS[' + rawName + '_P_LEVELS] = {',
      '  ' + pAxis.map(function (v) { return v.toFixed(1) + 'f'; }).join(', '),
      '};',
      '',
      'static const float ' + rawName + '_THETA_AXIS[' + rawName + '_THETA_STEPS] = {',
      '  ' + thetaAxis.map(function (v) { return v.toFixed(2) + 'f'; }).join(', '),
      '};',
      '',
      'static const ' + rawName + '_Point_t ' + rawName + '_LUT[' + rawName + '_P_LEVELS][' + rawName + '_THETA_STEPS] = {'
    ];

    for (r = 0; r < pLevels; r++) {
      cLines.push('  { /* P = ' + pAxis[r].toFixed(0) + ' W (' + loadPctAxis[r].toFixed(0) + '%) */');
      for (c = 0; c < thetaSteps; c++) {
        var e = table[r][c];
        var comma = (c < thetaSteps - 1) ? ',' : '';
        cLines.push('    {' + e.d1.toFixed(5) + 'f, ' + e.d2.toFixed(5) + 'f, ' + e.dPhi.toFixed(5) + 'f, ' + e.fsKhz.toFixed(2) + 'f, ' + e.burstDuty.toFixed(4) + 'f}' + comma);
      }
      cLines.push('  }' + (r < pLevels - 1 ? ',' : ''));
    }
    cLines.push('};', '');
    cLines.push(
      '/* Bilinear lookup on half-cycle theta_deg in [0, 180] (wrap 180..360 to 0..180 before calling) */',
      'static inline ' + rawName + '_Point_t ' + lowerName + '_lut_lookup(float p_watt, float theta_deg) {',
      '  if (p_watt < 0.0f) p_watt = -p_watt;',
      '  while (theta_deg < 0.0f) theta_deg += 180.0f;',
      '  while (theta_deg > 180.0f) theta_deg -= 180.0f;',
      '  uint32_t r0 = 0u, r1 = 0u;',
      '  float tp = 0.0f;',
      '  if (p_watt <= ' + rawName + '_P_AXIS[0]) {',
      '    r0 = 0u; r1 = 0u;',
      '  } else if (p_watt >= ' + rawName + '_P_AXIS[' + rawName + '_P_LEVELS - 1u]) {',
      '    r0 = ' + rawName + '_P_LEVELS - 1u; r1 = r0;',
      '  } else {',
      '    for (uint32_t i = 0u; i < ' + rawName + '_P_LEVELS - 1u; i++) {',
      '      if (p_watt >= ' + rawName + '_P_AXIS[i] && p_watt <= ' + rawName + '_P_AXIS[i + 1u]) {',
      '        r0 = i; r1 = i + 1u;',
      '        tp = (p_watt - ' + rawName + '_P_AXIS[i]) / (' + rawName + '_P_AXIS[i + 1u] - ' + rawName + '_P_AXIS[i]);',
      '        break;',
      '      }',
      '    }',
      '  }',
      '  float th_step = 180.0f / (float)(' + rawName + '_THETA_STEPS - 1u);',
      '  float fc = theta_deg / th_step;',
      '  uint32_t c0 = (uint32_t)fc;',
      '  if (c0 >= ' + rawName + '_THETA_STEPS - 1u) c0 = ' + rawName + '_THETA_STEPS - 2u;',
      '  uint32_t c1 = c0 + 1u;',
      '  float tt = fc - (float)c0;',
      '  if (tt < 0.0f) tt = 0.0f; else if (tt > 1.0f) tt = 1.0f;',
      '  const ' + rawName + '_Point_t p00 = ' + rawName + '_LUT[r0][c0];',
      '  const ' + rawName + '_Point_t p01 = ' + rawName + '_LUT[r0][c1];',
      '  const ' + rawName + '_Point_t p10 = ' + rawName + '_LUT[r1][c0];',
      '  const ' + rawName + '_Point_t p11 = ' + rawName + '_LUT[r1][c1];',
      '  ' + rawName + '_Point_t out;',
      '  float w00 = (1.0f - tp) * (1.0f - tt), w01 = (1.0f - tp) * tt, w10 = tp * (1.0f - tt), w11 = tp * tt;',
      '  out.d1_pu      = w00 * p00.d1_pu + w01 * p01.d1_pu + w10 * p10.d1_pu + w11 * p11.d1_pu;',
      '  out.d2_pu      = w00 * p00.d2_pu + w01 * p01.d2_pu + w10 * p10.d2_pu + w11 * p11.d2_pu;',
      '  out.dphi_pu    = w00 * p00.dphi_pu + w01 * p01.dphi_pu + w10 * p10.dphi_pu + w11 * p11.dphi_pu;',
      '  out.fs_khz     = w00 * p00.fs_khz + w01 * p01.fs_khz + w10 * p10.fs_khz + w11 * p11.fs_khz;',
      '  out.burst_duty = w00 * p00.burst_duty + w01 * p01.burst_duty + w10 * p10.burst_duty + w11 * p11.burst_duty;',
      '  return out;',
      '}',
      '',
      '#endif /* ' + rawName + '_LUT_H */',
      ''
    );

    var totalEntries = pLevels * thetaSteps;
    return {
      tableName: rawName,
      pLevels: pLevels,
      thetaSteps: thetaSteps,
      totalEntries: totalEntries,
      flashBytes: totalEntries * 20,
      maxDeltaD1: maxDeltaD1,
      maxDeltaD2: maxDeltaD2,
      maxDeltaFsKhz: maxDeltaFsKhz,
      burstEntryCount: burstEntryCount,
      pAxis: pAxis,
      thetaAxis: thetaAxis,
      table: table,
      cHeader: cLines.join('\n'),
      csvText: csvLines.join('\n')
    };
  }

  // Generate PLECS Closed-Loop Controller C-Script + Event-Driven 12-MOSFET PWM C-Script + Wiring Guide
  function generatePlecsClosedLoop(params, cfg) {
    cfg = cfg || {};
    var ctrlMode = cfg.ctrlMode === 'rect_vdc_pr' ? 'rect_vdc_pr' : 'inv_pr';
    var fCtrlKhz = clamp(parseFloat(cfg.fCtrlKhz) || 50, 10, 200);
    var tsCtrl = 1 / (fCtrlKhz * 1e3);
    var kpI = typeof cfg.kpI === 'number' ? cfg.kpI : 0.006;
    var krI = typeof cfg.krI === 'number' ? cfg.krI : 0.80;
    var wcI = typeof cfg.wcI === 'number' ? cfg.wcI : 6.2832;
    var kpV = typeof cfg.kpV === 'number' ? cfg.kpV : 40.0;
    var kiV = typeof cfg.kiV === 'number' ? cfg.kiV : 1200.0;
    var enableCapComp = cfg.enableCapComp !== false;
    var softStartMs = Math.max(parseFloat(cfg.softStartMs) || 20, 1);
    var pLevels = clamp(Math.round(cfg.pLevels || 6), 3, 12);
    var thetaSteps = clamp(Math.round(cfg.thetaSteps || 37), 12, 91);

    var lut = generateDspLut(params, { pLevels: pLevels, thetaSteps: thetaSteps, tableName: 'PLECS_DAB' });
    var mag = params.mag || {};
    var cTot = Math.max(mag.cac || 4.7e-6, 0) + Math.max(mag.cf1 || 2.2e-6, 0) + Math.max(mag.cf2 || 1.0e-6, 0);
    var fg = params.fg || 50;
    var wg = 2 * Math.PI * fg;
    var vdcNom = Math.max(params.vdc || 40, 8);
    var vacRms = Math.max(params.vacRms || 230, 10);
    var pRated = Math.max(params.pOut || 3680, 50);
    var iProtMax = Math.max((pRated / vacRms) * Math.SQRT2 * 1.8, 30);
    var vDcProtMax = Math.max(vdcNom * 1.6, 80);
    var tdSec = Math.max(params.td || 150e-9, 10e-9);
    var fsNom = Math.max(params.fs || 100e3, 15e3);
    var isRect = ctrlMode === 'rect_vdc_pr';
    var isAdaptive = params.commMode !== 'four_step';

    // Embed 2D LUT table rows (C89-safe double literals)
    var lutRowsLines = [];
    for (var r = 0; r < lut.pLevels; r++) {
      var rowEntries = [];
      for (var c = 0; c < lut.thetaSteps; c++) {
        var e = lut.table[r][c];
        rowEntries.push('{' + e.d1.toFixed(5) + ', ' + e.d2.toFixed(5) + ', ' + e.dPhi.toFixed(5) + ', ' + e.fsKhz.toFixed(2) + ', ' + e.burstDuty.toFixed(4) + '}');
      }
      lutRowsLines.push('  { ' + rowEntries.join(', ') + ' }' + (r < lut.pLevels - 1 ? ',' : ''));
    }

    var ctrlDecl = [
      '#include <math.h>',
      '',
      '/* === PLECS C-Script #1: DAB_ClosedLoop_Ctrl (Auto-generated) === */',
      '/* Setup -> Inputs: 6 | Outputs: 8 | DiscStates: 16 | Sample time: ' + tsCtrl.toExponential(4) + ' | Direct feedthrough: No */',
      '#define CTRL_MODE_RECT   ' + (isRect ? 1 : 0) + '  /* 0: DC->AC PR Grid Current, 1: AC->DC Vdc-PI + PR Current */',
      '#define CTRL_DIR_SIGN    ' + (isRect ? '-1.0' : '1.0'),
      '#define VDC_NOM          ' + vdcNom.toFixed(3),
      '#define VAC_RMS          ' + vacRms.toFixed(3),
      '#define P_RATED_W        ' + pRated.toFixed(2),
      '#define FG_HZ            ' + fg.toFixed(2),
      '#define WG_RAD           ' + wg.toFixed(6),
      '#define C_FILT_TOT       ' + cTot.toExponential(6),
      '#define ENABLE_CAP_COMP  ' + (enableCapComp ? 1 : 0),
      '#define FS_NOM_HZ        ' + fsNom.toFixed(1),
      '#define TS_CTRL          ' + tsCtrl.toExponential(6),
      '#define SOFT_START_S     ' + (softStartMs * 1e-3).toFixed(5),
      '#define KP_I             ' + kpI.toFixed(6),
      '#define KR_I             ' + krI.toFixed(6),
      '#define WC_I             ' + wcI.toFixed(4),
      '#define KP_V             ' + kpV.toFixed(4),
      '#define KI_V             ' + kiV.toFixed(4),
      '#define I_PROT_MAX       ' + iProtMax.toFixed(2),
      '#define V_DC_PROT_MAX    ' + vDcProtMax.toFixed(2),
      '#define LUT_P_LEVELS     ' + lut.pLevels,
      '#define LUT_THETA_STEPS  ' + lut.thetaSteps,
      '',
      '/* DiscState layout:',
      ' * 0: pr_z1, 1: pr_z2 (Tustin quasi-PR states)',
      ' * 2: vdc_int (outer Vdc loop integrator)',
      ' * 3: burst_acc (Sigma-Delta accumulator)',
      ' * 4: fault_latch, 5: prev_vsign',
      ' * 8..15: latched OutputSignal(0, 0..7)',
      ' */',
      '',
      'typedef struct {',
      '  double d1;',
      '  double d2;',
      '  double dphi;',
      '  double fs_khz;',
      '  double burst_duty;',
      '} PlecsLutPt;',
      '',
      'static const double LUT_P_AXIS[LUT_P_LEVELS] = {',
      '  ' + lut.pAxis.map(function (v) { return v.toFixed(2); }).join(', '),
      '};',
      '',
      'static const PlecsLutPt LUT_DATA[LUT_P_LEVELS][LUT_THETA_STEPS] = {',
      lutRowsLines.join('\n'),
      '};',
      '',
      'static double clamp_d(double v, double lo, double hi) {',
      '  return v < lo ? lo : (v > hi ? hi : v);',
      '}',
      '',
      'static PlecsLutPt plecs_lut_lookup(double p_watt, double theta_deg) {',
      '  int r0 = 0, r1 = 0, i, c0, c1;',
      '  double tp = 0.0, th_step, fc, tt;',
      '  double w00, w01, w10, w11;',
      '  PlecsLutPt p00, p01, p10, p11, out;',
      '  if (p_watt < 0.0) p_watt = -p_watt;',
      '  while (theta_deg < 0.0) theta_deg += 180.0;',
      '  while (theta_deg > 180.0) theta_deg -= 180.0;',
      '  if (p_watt <= LUT_P_AXIS[0]) {',
      '    r0 = 0; r1 = 0;',
      '  } else if (p_watt >= LUT_P_AXIS[LUT_P_LEVELS - 1]) {',
      '    r0 = LUT_P_LEVELS - 1; r1 = r0;',
      '  } else {',
      '    for (i = 0; i < LUT_P_LEVELS - 1; i++) {',
      '      if (p_watt >= LUT_P_AXIS[i] && p_watt <= LUT_P_AXIS[i + 1]) {',
      '        r0 = i; r1 = i + 1;',
      '        tp = (p_watt - LUT_P_AXIS[i]) / (LUT_P_AXIS[i + 1] - LUT_P_AXIS[i]);',
      '        break;',
      '      }',
      '    }',
      '  }',
      '  th_step = 180.0 / (double)(LUT_THETA_STEPS - 1);',
      '  fc = theta_deg / th_step;',
      '  c0 = (int)fc;',
      '  if (c0 >= LUT_THETA_STEPS - 1) c0 = LUT_THETA_STEPS - 2;',
      '  if (c0 < 0) c0 = 0;',
      '  c1 = c0 + 1;',
      '  tt = clamp_d(fc - (double)c0, 0.0, 1.0);',
      '  p00 = LUT_DATA[r0][c0]; p01 = LUT_DATA[r0][c1];',
      '  p10 = LUT_DATA[r1][c0]; p11 = LUT_DATA[r1][c1];',
      '  w00 = (1.0 - tp) * (1.0 - tt); w01 = (1.0 - tp) * tt;',
      '  w10 = tp * (1.0 - tt);         w11 = tp * tt;',
      '  out.d1         = w00 * p00.d1 + w01 * p01.d1 + w10 * p10.d1 + w11 * p11.d1;',
      '  out.d2         = w00 * p00.d2 + w01 * p01.d2 + w10 * p10.d2 + w11 * p11.d2;',
      '  out.dphi       = w00 * p00.dphi + w01 * p01.dphi + w10 * p10.dphi + w11 * p11.dphi;',
      '  out.fs_khz     = w00 * p00.fs_khz + w01 * p01.fs_khz + w10 * p10.fs_khz + w11 * p11.fs_khz;',
      '  out.burst_duty = w00 * p00.burst_duty + w01 * p01.burst_duty + w10 * p10.burst_duty + w11 * p11.burst_duty;',
      '  return out;',
      '}'
    ].join('\n');

    var ctrlStart = [
      'int k;',
      'for (k = 0; k < 16; k++) DiscState(k) = 0.0;',
      'DiscState(5)  = 1.0;        /* prev_vsign */',
      'DiscState(11) = FS_NOM_HZ;  /* initial fs_Hz */',
      'DiscState(12) = 1.0;        /* initial burst_en */',
      'DiscState(13) = 1.0;        /* initial vac_sign */'
    ].join('\n');

    var ctrlOutput = [
      '/* Zero-algebraic-loop latched outputs */',
      'OutputSignal(0, 0) = DiscState(8);   /* D1_pu */',
      'OutputSignal(0, 1) = DiscState(9);   /* D2_pu */',
      'OutputSignal(0, 2) = DiscState(10);  /* Dphi_pu */',
      'OutputSignal(0, 3) = DiscState(11);  /* fs_Hz */',
      'OutputSignal(0, 4) = DiscState(12);  /* burst_en */',
      'OutputSignal(0, 5) = DiscState(13);  /* vac_sign */',
      'OutputSignal(0, 6) = DiscState(14);  /* iac_ref */',
      'OutputSignal(0, 7) = DiscState(15);  /* i_err */'
    ].join('\n');

    var ctrlUpdate = [
      'double vdc     = InputSignal(0, 0);',
      'double vac     = InputSignal(0, 1);',
      'double iac     = InputSignal(0, 2);',
      'double th_rad  = InputSignal(0, 3);',
      'double p_ref   = InputSignal(0, 4);',
      'double vdc_ref = InputSignal(0, 5);',
      'double ramp, p_cmd, v_err, vdc_int, th_deg, th_half, vac_sign;',
      'double iac_ref, i_err, d_c0, d_b0, d_b2, d_a1, d_a2, w_res, u_res, u_pr;',
      'double dphi_fb, dphi_out, burst_acc, burst_en;',
      'PlecsLutPt ff;',
      '',
      '/* 1. Over-voltage / over-current protection latch */',
      'if (fabs(iac) > I_PROT_MAX || vdc > V_DC_PROT_MAX) {',
      '  DiscState(4) = 1.0;',
      '}',
      'if (DiscState(4) > 0.5) {',
      '  DiscState(10) = 0.0; DiscState(12) = 0.0; DiscState(14) = 0.0; DiscState(15) = 0.0;',
      '  return;',
      '}',
      '',
      '/* 2. Soft-start ramp & grid angle wrap [0, 360) -> half-cycle [0, 180] */',
      'ramp = clamp_d(CurrentTime / SOFT_START_S, 0.0, 1.0);',
      'th_deg = fmod(th_rad * (180.0 / 3.141592653589793), 360.0);',
      'if (th_deg < 0.0) th_deg += 360.0;',
      'th_half = (th_deg <= 180.0) ? th_deg : (th_deg - 180.0);',
      'vac_sign = (vac >= 0.0) ? 1.0 : -1.0;',
      'DiscState(5) = vac_sign;',
      '',
      '/* 3. Outer Voltage PI (Rectifier) or Active Power Reference (Inverter) */',
      '#if CTRL_MODE_RECT == 1',
      'v_err = (vdc_ref > 1.0 ? vdc_ref : VDC_NOM) - vdc;',
      'vdc_int = clamp_d(DiscState(2) + KI_V * TS_CTRL * v_err, -1.35 * P_RATED_W, 1.35 * P_RATED_W);',
      'DiscState(2) = vdc_int;',
      'p_cmd = -clamp_d((KP_V * v_err + vdc_int) * ramp, 0.0, 1.35 * P_RATED_W); /* Negative power for AC->DC */',
      '#else',
      'p_cmd = ((fabs(p_ref) > 1.0) ? p_ref : P_RATED_W) * ramp * CTRL_DIR_SIGN;',
      '#endif',
      '',
      '/* 4. Sinusoidal Grid Current Reference + Filter Capacitive Reactive Compensation */',
      'iac_ref = (1.41421356237 * p_cmd / VAC_RMS) * sin(th_rad);',
      '#if ENABLE_CAP_COMP == 1',
      'iac_ref += -WG_RAD * C_FILT_TOT * 1.41421356237 * VAC_RMS * cos(th_rad);',
      '#endif',
      'i_err = iac_ref - iac;',
      '',
      '/* 5. Tustin Discretized Quasi-PR Current Controller (w0 = 2*pi*fg) */',
      'd_c0 = (4.0 / (TS_CTRL * TS_CTRL)) + (4.0 * WC_I / TS_CTRL) + (WG_RAD * WG_RAD);',
      'd_b0 = (4.0 * KR_I * WC_I / TS_CTRL) / d_c0;',
      'd_b2 = -d_b0;',
      'd_a1 = (2.0 * (WG_RAD * WG_RAD) - (8.0 / (TS_CTRL * TS_CTRL))) / d_c0;',
      'd_a2 = ((4.0 / (TS_CTRL * TS_CTRL)) - (4.0 * WC_I / TS_CTRL) + (WG_RAD * WG_RAD)) / d_c0;',
      'w_res = i_err - d_a1 * DiscState(0) - d_a2 * DiscState(1);',
      'u_res = clamp_d(d_b0 * w_res + d_b2 * DiscState(1), -0.18, 0.18);',
      'DiscState(1) = DiscState(0);',
      'DiscState(0) = w_res;',
      'u_pr = clamp_d(KP_I * i_err + u_res, -0.22, 0.22);',
      '',
      '/* Polarity demodulation across AC half-cycles ensures negative feedback in both +/- vac */',
      'dphi_fb = vac_sign * u_pr;',
      '',
      '/* 6. 2D Feedforward LUT Lookup + Closed-Loop Dphi Synthesis + Sigma-Delta Burst */',
      'ff = plecs_lut_lookup(fabs(p_cmd), th_half);',
      'dphi_out = clamp_d(ff.dphi + dphi_fb, -0.48, 0.48);',
      'burst_acc = DiscState(3) + clamp_d(ff.burst_duty, 0.0, 1.0);',
      'if (burst_acc >= 1.0) {',
      '  burst_acc -= 1.0;',
      '  burst_en = 1.0;',
      '} else {',
      '  burst_en = 0.0;',
      '}',
      'DiscState(3) = burst_acc;',
      '',
      '/* 7. Latch outputs */',
      'DiscState(8)  = ff.d1;',
      'DiscState(9)  = ff.d2;',
      'DiscState(10) = dphi_out;',
      'DiscState(11) = ff.fs_khz * 1000.0;',
      'DiscState(12) = burst_en;',
      'DiscState(13) = vac_sign;',
      'DiscState(14) = iac_ref;',
      'DiscState(15) = i_err;'
    ].join('\n');

    var pwmDecl = [
      '#include <math.h>',
      '',
      '/* === PLECS C-Script #2: DAB_12MOS_PWM_Gen (Discrete-Variable Exact Dead-Time) === */',
      '/* Setup -> Inputs: 6 | Outputs: 12 | DiscStates: 8 | Sample time: -2 | Direct feedthrough: Yes */',
      '#define TD_DEAD_SEC   ' + tdSec.toExponential(6),
      '#define COMM_ADAPTIVE ' + (isAdaptive ? 1 : 0) + '  /* 1: Polarity-Adaptive Sync, 0: Fixed HF Leg Pairs */',
      '',
      '/* DiscState layout:',
      ' * 0: t_cyc0, 1: Ts_cur, 2: d1_lat, 3: d2_lat, 4: dphi_lat, 5: burst_lat, 6: vsign_lat, 7: init_flag',
      ' */',
      '',
      'static double wrap01_d(double x) {',
      '  double r = fmod(x, 1.0);',
      '  return r < 0.0 ? r + 1.0 : r;',
      '}',
      '',
      'static int in_interval_d(double tau, double start, double width) {',
      '  double s, e;',
      '  if (width <= 0.0) return 0;',
      '  if (width >= 1.0) return 1;',
      '  s = wrap01_d(start);',
      '  e = s + width;',
      '  if (e <= 1.0) return (tau >= s && tau < e) ? 1 : 0;',
      '  return (tau >= s || tau < (e - 1.0)) ? 1 : 0;',
      '}',
      '',
      'static void compute_starts(double d1, double d2, double dphi, double vsign, double delta_d, double starts[8]) {',
      '  double sA = 0.0;',
      '  double sB = wrap01_d(0.5 + 0.5 * d1);',
      '  double tauC1 = 0.25 * (1.0 + d1);',
      '  double tauC2 = tauC1 + 0.5 * dphi;',
      '  double sVc = wrap01_d(tauC2 - 0.25 * (1.0 + d2));',
      '  double sVdLow = wrap01_d(tauC2 - 0.25 * (1.0 - d2));',
      '  double sVdHigh = wrap01_d(sVdLow + 0.5);',
      '  double sQ1 = (vsign >= 0.0) ? sVc : wrap01_d(sVc + 0.5);',
      '  double sQ2 = wrap01_d(sQ1 + 0.5);',
      '  double sQ3 = (vsign >= 0.0) ? sVdHigh : sVdLow;',
      '  double sQ4 = wrap01_d(sQ3 + 0.5);',
      '  starts[0] = wrap01_d(sA + delta_d);        /* S1 */',
      '  starts[1] = wrap01_d(sA + 0.5 + delta_d);  /* S2 */',
      '  starts[2] = wrap01_d(sB + delta_d);        /* S3 */',
      '  starts[3] = wrap01_d(sB + 0.5 + delta_d);  /* S4 */',
      '  starts[4] = wrap01_d(sQ1 + delta_d);       /* Q1 */',
      '  starts[5] = wrap01_d(sQ2 + delta_d);       /* Q2 */',
      '  starts[6] = wrap01_d(sQ3 + delta_d);       /* Q3 */',
      '  starts[7] = wrap01_d(sQ4 + delta_d);       /* Q4 */',
      '}'
    ].join('\n');

    var pwmStart = [
      'DiscState(0) = 0.0;',
      'DiscState(1) = ' + (1 / fsNom).toExponential(6) + ';',
      'DiscState(2) = 0.0;',
      'DiscState(3) = 0.0;',
      'DiscState(4) = 0.0;',
      'DiscState(5) = 1.0;',
      'DiscState(6) = 1.0;',
      'DiscState(7) = 0.0;',
      'NextSampleHit = 0.0;'
    ].join('\n');

    var pwmOutput = [
      'double t0 = DiscState(0);',
      'double Ts = (DiscState(1) > 1e-7) ? DiscState(1) : ' + (1 / fsNom).toExponential(6) + ';',
      'double d1 = DiscState(2), d2 = DiscState(3), dphi = DiscState(4);',
      'double burst = DiscState(5), vsign = DiscState(6);',
      'double delta_d, width, tau;',
      'double starts[8];',
      'int g_s[4], g_q[4];',
      'int k;',
      '',
      'if (DiscState(7) < 0.5) {',
      '  d1 = InputSignal(0, 0); d2 = InputSignal(0, 1); dphi = InputSignal(0, 2);',
      '  Ts = 1.0 / ((InputSignal(0, 3) > 1e4) ? InputSignal(0, 3) : 100000.0);',
      '  burst = InputSignal(0, 4); vsign = (InputSignal(0, 5) >= 0.0) ? 1.0 : -1.0;',
      '}',
      'if (burst < 0.5) {',
      '  for (k = 0; k < 12; k++) OutputSignal(0, k) = 0.0;',
      '  return;',
      '}',
      'delta_d = TD_DEAD_SEC / Ts;',
      'if (delta_d < 0.001) delta_d = 0.001;',
      'if (delta_d > 0.14)  delta_d = 0.14;',
      'width = 0.5 - delta_d;',
      'tau = wrap01_d((CurrentTime - t0) / Ts + 1e-9);',
      'compute_starts(d1, d2, dphi, vsign, delta_d, starts);',
      'for (k = 0; k < 4; k++) {',
      '  g_s[k] = in_interval_d(tau, starts[k], width);',
      '  g_q[k] = in_interval_d(tau, starts[k + 4], width);',
      '}',
      '',
      '/* Primary 4-switch full bridge */',
      'OutputSignal(0, 0) = (double)g_s[0]; /* S1 */',
      'OutputSignal(0, 1) = (double)g_s[1]; /* S2 */',
      'OutputSignal(0, 2) = (double)g_s[2]; /* S3 */',
      'OutputSignal(0, 3) = (double)g_s[3]; /* S4 */',
      '',
      '/* Secondary 8-switch cycloconverter bridge (Q1a, Q1b .. Q4a, Q4b) */',
      '#if COMM_ADAPTIVE == 1',
      'if (vsign >= 0.0) {',
      '  OutputSignal(0, 4)  = (double)g_q[0]; OutputSignal(0, 5)  = 1.0;',
      '  OutputSignal(0, 6)  = (double)g_q[1]; OutputSignal(0, 7)  = 1.0;',
      '  OutputSignal(0, 8)  = (double)g_q[2]; OutputSignal(0, 9)  = 1.0;',
      '  OutputSignal(0, 10) = (double)g_q[3]; OutputSignal(0, 11) = 1.0;',
      '} else {',
      '  OutputSignal(0, 4)  = 1.0; OutputSignal(0, 5)  = (double)g_q[0];',
      '  OutputSignal(0, 6)  = 1.0; OutputSignal(0, 7)  = (double)g_q[1];',
      '  OutputSignal(0, 8)  = 1.0; OutputSignal(0, 9)  = (double)g_q[2];',
      '  OutputSignal(0, 10) = 1.0; OutputSignal(0, 11) = (double)g_q[3];',
      '}',
      '#else',
      'OutputSignal(0, 4)  = (double)g_q[0]; OutputSignal(0, 5)  = (double)g_q[0];',
      'OutputSignal(0, 6)  = (double)g_q[1]; OutputSignal(0, 7)  = (double)g_q[1];',
      'OutputSignal(0, 8)  = (double)g_q[2]; OutputSignal(0, 9)  = (double)g_q[2];',
      'OutputSignal(0, 10) = (double)g_q[3]; OutputSignal(0, 11) = (double)g_q[3];',
      '#endif'
    ].join('\n');

    var pwmUpdate = [
      'double t_now = CurrentTime;',
      'double t0 = DiscState(0);',
      'double Ts = (DiscState(1) > 1e-7) ? DiscState(1) : ' + (1 / fsNom).toExponential(6) + ';',
      'double d1, d2, dphi, fs_hz, burst, vsign;',
      'double delta_d, width, min_next, cand_t, s_on, s_off;',
      'double starts[8];',
      'int k;',
      '',
      '/* Latch new modulation command at startup or at every switching period boundary */',
      'if (DiscState(7) < 0.5 || t_now >= t0 + Ts - 1e-11) {',
      '  t0 = t_now;',
      '  fs_hz = InputSignal(0, 3);',
      '  if (fs_hz < 10000.0) fs_hz = 10000.0;',
      '  if (fs_hz > 500000.0) fs_hz = 500000.0;',
      '  Ts = 1.0 / fs_hz;',
      '  d1 = InputSignal(0, 0); d2 = InputSignal(0, 1); dphi = InputSignal(0, 2);',
      '  burst = InputSignal(0, 4); vsign = (InputSignal(0, 5) >= 0.0) ? 1.0 : -1.0;',
      '  DiscState(0) = t0;   DiscState(1) = Ts;',
      '  DiscState(2) = d1;   DiscState(3) = d2;',
      '  DiscState(4) = dphi; DiscState(5) = burst;',
      '  DiscState(6) = vsign; DiscState(7) = 1.0;',
      '} else {',
      '  d1 = DiscState(2); d2 = DiscState(3); dphi = DiscState(4);',
      '  vsign = DiscState(6);',
      '}',
      '',
      'delta_d = TD_DEAD_SEC / Ts;',
      'if (delta_d < 0.001) delta_d = 0.001;',
      'if (delta_d > 0.14)  delta_d = 0.14;',
      'width = 0.5 - delta_d;',
      'compute_starts(d1, d2, dphi, vsign, delta_d, starts);',
      '',
      '/* Schedule NextSampleHit to the exact earliest switching edge inside [t0, t0 + Ts] */',
      'min_next = t0 + Ts;',
      'for (k = 0; k < 8; k++) {',
      '  s_on = wrap01_d(starts[k]);',
      '  s_off = wrap01_d(s_on + width);',
      '  cand_t = t0 + s_on * Ts;',
      '  if (cand_t > t_now + 1e-11 && cand_t < min_next) min_next = cand_t;',
      '  cand_t = t0 + s_off * Ts;',
      '  if (cand_t > t_now + 1e-11 && cand_t < min_next) min_next = cand_t;',
      '}',
      'NextSampleHit = min_next;'
    ].join('\n');

    var ctrlFullFile = [
      '/* PLECS C-Script #1 Full Reference: DAB_ClosedLoop_Ctrl */',
      '/* Copy each section below into the corresponding tab of PLECS C-Script block */',
      '',
      '/* --- [1. Code declarations] --- */',
      ctrlDecl,
      '',
      '/* --- [2. Start function code] --- */',
      'void start_func() {',
      ctrlStart,
      '}',
      '',
      '/* --- [3. Output function code] --- */',
      'void output_func() {',
      ctrlOutput,
      '}',
      '',
      '/* --- [4. Update function code] --- */',
      'void update_func() {',
      ctrlUpdate,
      '}'
    ].join('\n');

    var pwmFullFile = [
      '/* PLECS C-Script #2 Full Reference: DAB_12MOS_PWM_Gen */',
      '/* Copy each section below into the corresponding tab of PLECS C-Script block */',
      '',
      '/* --- [1. Code declarations] --- */',
      pwmDecl,
      '',
      '/* --- [2. Start function code] --- */',
      'void start_func() {',
      pwmStart,
      '}',
      '',
      '/* --- [3. Output function code] --- */',
      'void output_func() {',
      pwmOutput,
      '}',
      '',
      '/* --- [4. Update function code] --- */',
      'void update_func() {',
      pwmUpdate,
      '}'
    ].join('\n');

    var lmSecMh = (Math.max(params.lm || 20.41e-6, 1e-6) / Math.max(params.n * params.n, 1e-4)) * 1e3;
    var guideMd = [
      '# PLECS 闭环仿真搭建与 C-Script 接线指南',
      '',
      '## 1. 主电路拓扑参数（与当前工作台一致）',
      '- 端口工况：`Vdc = ' + vdcNom + ' V` <-> `Vac = ' + vacRms + ' Vrms / ' + fg + ' Hz`，额定功率 `P = ' + pRated + ' W`，模式：`' + (isRect ? 'AC → DC 整流稳压' : 'DC → AC 逆变并网') + '`',
      '- 变压器：`变比 n = Np/Ns = ' + params.n.toFixed(4) + ' (1:' + (1 / params.n).toFixed(2) + ')`，原边励磁电感 `Lm,p = ' + (params.lm * 1e6).toFixed(2) + ' uH`（高压副边折算 `' + lmSecMh.toFixed(2) + ' mH`）',
      '- 副边串联谐振槽：`Lr = ' + (params.lr * 1e6).toFixed(1) + ' uH`，`Cr = ' + (params.cr * 1e9).toFixed(1) + ' nF`',
      '- 输出电容与两级 LC 滤波：`Cac = ' + ((mag.cac || 4.7e-6) * 1e6).toFixed(2) + ' uF`，`Lf1/Cf1 = ' + ((mag.lf1 || 220e-6) * 1e6).toFixed(0) + ' uH / ' + ((mag.cf1 || 2.2e-6) * 1e6).toFixed(2) + ' uF`，`Lf2/Cf2 = ' + ((mag.lf2 || 100e-6) * 1e6).toFixed(0) + ' uH / ' + ((mag.cf2 || 1.0e-6) * 1e6).toFixed(2) + ' uF`',
      '- 总滤波电容前馈补偿：`C_tot = ' + (cTot * 1e6).toFixed(2) + ' uF`（已内置前馈减除 50Hz 容性无功电流）',
      '',
      '## 2. 模块 1：DAB_ClosedLoop_Ctrl（闭环控制器）配置',
      '- **Setup 页参数**：`Number of inputs = 6`，`Number of outputs = 8`，`Number of discrete states = 16`，`Sample time = ' + tsCtrl.toExponential(4) + '` (' + fCtrlKhz + ' kHz)，`Direct feedthrough = No`',
      '- **输入端口连接 (`u(0..5)` → 用 Mux(6) 接入)**：',
      '  - `Input(0)`: 直流母线电压采样 `Vdc` (V)',
      '  - `Input(1)`: 交流网侧瞬时电压采样 `vac` (V)',
      '  - `Input(2)`: 网侧输出电流采样 `iac` (A，正方向从变换器流向电网/负载)',
      '  - `Input(3)`: 电网 PLL 输出相位 `theta` (rad，范围 `0..2π`，对应 `sin(theta)` 与 `vac` 同相)',
      '  - `Input(4)`: 有功功率给定 `P_ref` (W，如接 `' + pRated + '`，逆变模式生效)',
      '  - `Input(5)`: 直流母线电压给定 `Vdc_ref` (V，如接 `' + vdcNom + '`，整流模式生效)',
      '- **输出端口 (`y(0..7)` → Demux(8))**：`0:D1`, `1:D2`, `2:Dphi`, `3:fs_Hz`, `4:burst_en`, `5:vac_sign`, `6:iac_ref` (示波器观察), `7:i_err` (电流误差观察)',
      '',
      '## 3. 模块 2：DAB_12MOS_PWM_Gen（事件驱动 12 管 PWM）配置',
      '- **Setup 页参数**：`Number of inputs = 6`，`Number of outputs = 12`，`Number of discrete states = 8`，`Sample time = -2`（**Discrete-Variable 变步长事件**），`Direct feedthrough = Yes`',
      '- **输入端口**：直接把模块 1 的前 6 路输出 `y(0..5)` 用 Mux(6) 连入模块 2',
      '- **12 路驱动输出 (`y(0..11)` → Demux(12))**：`0..3` 分别接原边 `S1, S2, S3, S4`；`4..11` 分别接副边周波桥 `Q1a, Q1b, Q2a, Q2b, Q3a, Q3b, Q4a, Q4b`（共源极背靠背串联，注意每个器件源极朝向串联中点）',
      '',
      '## 4. PLECS 仿真器与闭环调试建议',
      '- **Solver 设置**：推荐 `DOPRI`（非刚性）或 `RADAU`（刚性变步长），`Relative tolerance = 1e-4`，无需把固定步长调成 1 ns —— `NextSampleHit` 会在每个精确死区时刻自动插入仿真步点。',
      '- **闭环极性**：控制器已通过 `dphi_fb = vac_sign * u_pr` 对负半周自动反相解调，切勿在外部再乘 `sign(vac)`。'
    ].join('\n');

    return {
      ctrlMode: ctrlMode,
      fCtrlKhz: fCtrlKhz,
      tsCtrl: tsCtrl,
      cTotUf: cTot * 1e6,
      lutDims: lut.pLevels + '×' + lut.thetaSteps,
      ctrlBlock: {
        name: 'DAB_ClosedLoop_Ctrl',
        setup: { inputs: 6, outputs: 8, discStates: 16, sampleTime: tsCtrl.toExponential(4) + ' (' + fCtrlKhz + ' kHz)', directFeedthrough: 'No' },
        declarations: ctrlDecl,
        start: ctrlStart,
        output: ctrlOutput,
        update: ctrlUpdate,
        fullFile: ctrlFullFile
      },
      pwmBlock: {
        name: 'DAB_12MOS_PWM_Gen',
        setup: { inputs: 6, outputs: 12, discStates: 8, sampleTime: '-2 (Discrete-Variable)', directFeedthrough: 'Yes' },
        declarations: pwmDecl,
        start: pwmStart,
        output: pwmOutput,
        update: pwmUpdate,
        fullFile: pwmFullFile
      },
      guideMd: guideMd
    };
  }

  // On-demand Mathcad Calculation Sheet audit, 2x2 RLC matrix, modal segments & instantaneous leg flux waveforms
  function buildCalcSheetAudit(cycle, instLoss, lineResult, params) {
    if (!cycle || !instLoss || !params) return null;
    var N = cycle.N;
    var dt = cycle.dt;
    var Ts = cycle.Ts;
    var fs = cycle.fsUsed || params.fs;
    var n = Math.max(params.n || 1, 0.05);
    var tc = cycle.tank || getTankConstants(params, fs);
    var mag = params.mag || {};
    var isIpos = !!cycle.isIpos || params.trConfig === 'ipos';

    // 1. Exact 2x2 periodic steady-state RLC matrix (I - Phi) * x0 = b on actual switching-cycle excitation u(t)
    var segs = new Array(N);
    for (var j = 0; j < N; j++) {
      segs[j] = { dt: dt, u: cycle.vab[j] / n - cycle.vcd[j] };
    }
    function runPassM(i0, v0, useU) {
      var ii = i0, vv = v0;
      for (var k = 0; k < N; k++) {
        var r = stepRLC(ii, vv, useU ? segs[k].u : 0, segs[k].dt, tc);
        ii = r[0]; vv = r[1];
      }
      return [ii, vv];
    }
    var bVec = runPassM(0, 0, true);
    var col1 = runPassM(1, 0, false);
    var col2 = runPassM(0, 1, false);
    var a11 = 1 - col1[0], a12 = -col2[0];
    var a21 = -col1[1], a22 = 1 - col2[1];
    var det = a11 * a22 - a12 * a21;
    var xEnd = runPassM(cycle.ir[0], cycle.vcr[0], true);
    var closeErrIr = Math.abs(xEnd[0] - cycle.ir[0]);
    var closeErrVcr = Math.abs(xEnd[1] - cycle.vcr[0]);

    var rlcMatrix = {
      phi11: col1[0], phi12: col2[0],
      phi21: col1[1], phi22: col2[1],
      a11: a11, a12: a12, a21: a21, a22: a22,
      b0: bVec[0], b1: bVec[1], det: det,
      ir0: cycle.ir[0], vcr0: cycle.vcr[0],
      irEnd: xEnd[0], vcrEnd: xEnd[1],
      closeErrIr: closeErrIr, closeErrVcr: closeErrVcr
    };

    // 2. Piecewise modal segment breakdown (start/end time, voltages, currents, slopes)
    var segments = [];
    var modes = cycle.modes || [];
    for (var mi = 0; mi < modes.length; mi++) {
      var md = modes[mi];
      var j0 = clamp(Math.floor(md.startTau * N), 0, N - 1);
      var j1 = clamp(Math.round(md.endTau * N) - 1, 0, N - 1);
      var jNext = (j1 + 1) % N;
      var jMid = clamp(Math.floor(md.midTau * N), 0, N - 1);
      var vabM = cycle.vab[jMid];
      var vcdM = cycle.vcd[jMid];
      var uM = vabM / n - vcdM;
      segments.push({
        id: md.id,
        desc: md.desc,
        isDeadTime: !!md.isDeadTime,
        startTau: md.startTau,
        endTau: md.endTau,
        t0Us: md.startTau * Ts * 1e6,
        t1Us: md.endTau * Ts * 1e6,
        dtUs: md.durationFrac * Ts * 1e6,
        vab: vabM,
        vcd: vcdM,
        u: uM,
        ir0: cycle.ir[j0],
        ir1: cycle.ir[jNext],
        vcr0: cycle.vcr[j0],
        vcr1: cycle.vcr[jNext],
        ip0: cycle.ip[j0],
        ip1: cycle.ip[jNext],
        imp0: cycle.imp[j0],
        imp1: cycle.imp[jNext],
        diLmDt: vabM / Math.max(cycle.lmPri || params.lm || 600e-6, 1e-6),
        activeDevices: md.activeDevices || []
      });
    }

    // 3. Instantaneous per-leg flux density waveforms B(t) (mT) matching computeCycleLosses exactly
    var npTr = Math.max(mag.np || 3, 1);
    var aeTr = Math.max(mag.aeTr || 3.5e-4, 1e-8);
    var npTr2 = Math.max(mag.np2 || 3, 1);
    var aeTr2 = Math.max(mag.aeTr2 || 3.5e-4, 1e-8);
    var nLr = Math.max(mag.nLr || 12, 1);
    var aeLr = Math.max(mag.aeLr || 2.2e-4, 1e-8);
    var useTrShared = isIpos && !!mag.trSharedCore;
    var useLrTrShared = !!mag.lrTrSharedCore;

    var vabAvg = 0;
    for (j = 0; j < N; j++) vabAvg += cycle.vab[j];
    vabAvg /= N;
    var phi1Arr = new Float64Array(N);
    var phi2Arr = new Float64Array(N);
    var phiLrArr = new Float64Array(N);
    var p1 = 0, p2 = 0, s1 = 0, s2 = 0;
    for (j = 0; j < N; j++) {
      var vNet = cycle.vab[j] - vabAvg;
      p1 += (vNet / npTr) * dt;
      p2 += (vNet / npTr2) * dt;
      phi1Arr[j] = p1; phi2Arr[j] = p2;
      s1 += p1; s2 += p2;
      phiLrArr[j] = (params.lr * cycle.ir[j]) / nLr;
    }
    var m1 = s1 / N, m2 = s2 / N;
    for (j = 0; j < N; j++) { phi1Arr[j] -= m1; phi2Arr[j] -= m2; }

    var kA1 = clamp(typeof mag.trShareK1 === 'number' ? mag.trShareK1 : 0.50, 0, 1);
    var kA2 = clamp(typeof mag.trShareK2 === 'number' ? mag.trShareK2 : 0.50, 0, 1);
    var kALr = (useTrShared && useLrTrShared) ? clamp(typeof mag.trShareKLr === 'number' ? mag.trShareKLr : 0.20, 0, 1) : 0;
    var kB1 = clamp(typeof mag.lrTrShareK1 === 'number' ? mag.lrTrShareK1 : 0.50, 0, 1);
    var kBLr = clamp(typeof mag.lrTrShareKLr === 'number' ? mag.lrTrShareKLr : 0.75, 0, 1);
    var polTr = mag.trSharePol === 'additive' ? 1 : -1;
    var polLr = mag.lrTrSharePol === 'additive' ? 1 : -1;
    var aeTrSh = Math.max(mag.trShareAe || 1.75e-4, 1e-8);
    var aeLrTrSh = Math.max(mag.lrTrShareAe || 2.0e-4, 1e-8);

    var fluxWaves = {
      tr1Mt: new Float64Array(N),
      tr2Mt: isIpos ? new Float64Array(N) : null,
      lrMt: new Float64Array(N),
      shAMt: useTrShared ? new Float64Array(N) : null,
      shBMt: useLrTrShared ? new Float64Array(N) : null
    };
    for (j = 0; j < N; j++) {
      fluxWaves.tr1Mt[j] = (phi1Arr[j] / aeTr) * 1000;
      if (fluxWaves.tr2Mt) fluxWaves.tr2Mt[j] = (phi2Arr[j] / aeTr2) * 1000;
      fluxWaves.lrMt[j] = (phiLrArr[j] / aeLr) * 1000;
      if (fluxWaves.shAMt) fluxWaves.shAMt[j] = ((kA1 * phi1Arr[j] + polTr * kA2 * phi2Arr[j] + polLr * kALr * phiLrArr[j]) / aeTrSh) * 1000;
      if (fluxWaves.shBMt) fluxWaves.shBMt[j] = ((kB1 * phi1Arr[j] + polLr * kBLr * phiLrArr[j]) / aeLrTrSh) * 1000;
    }

    // 4. Eight Independent Physical Conservation & Sanity Audit Checks
    var checks = [];

    // Check 1: Periodic steady-state closure
    var irPkRef = Math.max(cycle.metrics.irPk || 1, 1);
    var vcrPkRef = Math.max(cycle.metrics.vcrPk || 1, 1);
    var c1Ok = (closeErrIr <= Math.max(0.005 * irPkRef, 0.05)) && (closeErrVcr <= Math.max(0.005 * vcrPkRef, 0.5));
    checks.push({
      id: 'periodic_closure',
      chapter: 3,
      title: '1. RLC 周期稳态闭合',
      formula: '|ir(Ts)−ir(0)|, |vCr(Ts)−vCr(0)| → 0',
      detail: 'Δir=' + closeErrIr.toExponential(2) + ' A, ΔvCr=' + closeErrVcr.toExponential(2) + ' V (det=' + det.toFixed(4) + ')',
      status: c1Ok ? 'PASS' : 'FAIL'
    });

    // Check 2: Kirchhoff Current Law (KCL)
    var errPriKcl = 0, errLegAKcl = 0, errLegCKcl = 0, errIposKcl = 0;
    var bI = cycle.branchI || {};
    for (j = 0; j < N; j++) {
      var eP = Math.abs(cycle.ip[j] - (cycle.ir[j] / n + cycle.imp[j]));
      if (eP > errPriKcl) errPriKcl = eP;
      if (bI.S1 && bI.S2) {
        var eA = Math.abs((bI.S1[j] - bI.S2[j]) - cycle.ip[j]);
        if (eA > errLegAKcl) errLegAKcl = eA;
      }
      if (bI.Q1 && bI.Q2) {
        var eC = Math.abs((bI.Q2[j] - bI.Q1[j]) - cycle.ir[j]);
        if (eC > errLegCKcl) errLegCKcl = eC;
      }
      if (isIpos && cycle.itrp1 && cycle.itrp2) {
        var eI = Math.abs((cycle.itrp1[j] + cycle.itrp2[j]) - cycle.itrp[j]);
        if (eI > errIposKcl) errIposKcl = eI;
      }
    }
    var maxKclErr = Math.max(errPriKcl, errLegAKcl, errLegCKcl, errIposKcl);
    checks.push({
      id: 'kcl',
      chapter: 3,
      title: '2. 基尔霍夫电流守恒 (KCL)',
      formula: 'ip=ir/n+imp, iS1−iS2=ip, iQ2−iQ1=ir',
      detail: '最大逐点残差 = ' + maxKclErr.toExponential(2) + ' A' + (isIpos ? ' (含 IPOS 原边并流)' : ''),
      status: maxKclErr < 1e-6 ? 'PASS' : (maxKclErr < 1e-2 ? 'WARN' : 'FAIL')
    });

    // Check 3: Resonant Tank Power Conservation
    var sumPTx = 0, sumPOut = 0, sumPDamp = 0, sumPPriPort = 0;
    for (j = 0; j < N; j++) {
      sumPTx += (cycle.vab[j] / n) * cycle.ir[j];
      sumPOut += cycle.vcd[j] * cycle.ir[j];
      sumPDamp += tc.rDamp * cycle.ir[j] * cycle.ir[j];
      sumPPriPort += cycle.vab[j] * cycle.ip[j];
    }
    var pTx = sumPTx / N, pOutC = sumPOut / N, pDampC = sumPDamp / N, pPriPort = sumPPriPort / N;
    var pBalErr = Math.abs(pTx - (pOutC + pDampC));
    var pBalPct = (pBalErr / Math.max(Math.abs(pTx), 20)) * 100;
    var pMagErr = Math.abs(pPriPort - pTx);
    checks.push({
      id: 'power_balance',
      chapter: 3,
      title: '3. 端口功率与槽内能量守恒',
      formula: '⟨(vab/n)·ir⟩ = ⟨vcd·ir⟩ + ⟨Rdamp·ir²⟩',
      detail: 'Ptx=' + pTx.toFixed(1) + 'W vs Pout+Pdamp=' + (pOutC + pDampC).toFixed(1) + 'W (偏差 ' + pBalPct.toFixed(2) + '%, 励磁净功 ' + pMagErr.toFixed(2) + 'W)',
      status: pBalPct < 2.0 ? 'PASS' : (pBalPct < 5.0 ? 'WARN' : 'FAIL')
    });

    // Check 4: Volt-second & zero-DC balance
    var irAvg = 0, impAvg = 0;
    for (j = 0; j < N; j++) { irAvg += cycle.ir[j]; impAvg += cycle.imp[j]; }
    irAvg /= N; impAvg /= N;
    var vabDcPct = (Math.abs(vabAvg) / Math.max(params.vdc, 1)) * 100;
    var irDcPct = (Math.abs(irAvg) / irPkRef) * 100;
    checks.push({
      id: 'volt_second',
      chapter: 5,
      title: '4. 伏秒平衡与零直流偏置',
      formula: '⟨vab⟩ ≈ 0, ⟨ir⟩ ≈ 0, ⟨imp⟩ ≈ 0',
      detail: 'v̄ab=' + vabAvg.toFixed(3) + 'V (' + vabDcPct.toFixed(2) + '%), īr=' + irAvg.toFixed(3) + 'A (' + irDcPct.toFixed(2) + '%), īmp=' + impAvg.toExponential(1) + 'A',
      status: (vabDcPct < 1.5 && irDcPct < 1.5) ? 'PASS' : 'WARN'
    });

    // Check 5: Parseval harmonic energy conservation across all windings
    var instMd = instLoss.magDetails || {};
    var parsevalMaxPct = 0, parsevalWorst = '—';
    var cuList = [
      { nm: 'Tr原边', cu: instMd.trPriCu },
      { nm: 'Tr副边', cu: instMd.trSecCu },
      { nm: 'T2原边', cu: instMd.tr2PriCu },
      { nm: 'T2副边', cu: instMd.tr2SecCu },
      { nm: 'Lr绕组', cu: instMd.lrCu }
    ];
    for (var ci = 0; ci < cuList.length; ci++) {
      var cu = cuList[ci].cu;
      if (!cu || !cu.allHarmonics) continue;
      var eFreq = (cu.i0 || 0) * (cu.i0 || 0) + (cu.tailIrms || 0) * (cu.tailIrms || 0);
      for (var hi = 0; hi < cu.allHarmonics.length; hi++) {
        eFreq += cu.allHarmonics[hi].ihRms * cu.allHarmonics[hi].ihRms;
      }
      var eTime = cu.iRms * cu.iRms;
      var pctP = eTime > 1e-6 ? (Math.abs(eFreq - eTime) / eTime) * 100 : 0;
      if (pctP > parsevalMaxPct) { parsevalMaxPct = pctP; parsevalWorst = cuList[ci].nm; }
    }
    checks.push({
      id: 'parseval',
      chapter: 6,
      title: '5. 帕塞瓦尔谐波能量守恒',
      formula: 'I0² + ∑Ih,rms² + Itail² = Irms²',
      detail: '全部绕组最大频域/时域误差 = ' + parsevalMaxPct.toFixed(3) + '% (' + parsevalWorst + ')',
      status: parsevalMaxPct < 0.5 ? 'PASS' : (parsevalMaxPct < 2.0 ? 'WARN' : 'FAIL')
    });

    // Check 6: Core volume conservation & dimensional sanity Ve / (Ae * Le)
    var veSumInd = (instMd.trCore ? instMd.trCore.ve : 0) + (instMd.tr2Core ? instMd.tr2Core.ve : 0) + (instMd.lrCore ? instMd.lrCore.ve : 0);
    var veSumSh = (instMd.trSharedCore ? instMd.trSharedCore.ve : 0) + (instMd.lrTrSharedCore ? instMd.lrTrSharedCore.ve : 0);
    var veSumFull = (instMd.trCore ? instMd.trCore.veFull : 0) + (instMd.tr2Core ? instMd.tr2Core.veFull : 0) + (instMd.lrCore ? instMd.lrCore.veFull : 0);
    var veConsErrPct = veSumFull > 1e-12 ? (Math.abs((veSumInd + veSumSh) - veSumFull) / veSumFull) * 100 : 0;
    var rhoTr = (mag.veTr || 4.2e-5) / Math.max((mag.aeTr || 3.5e-4) * (mag.leTr || 0.12), 1e-12);
    var rhoLr = (mag.veLr || 2.4e-5) / Math.max((mag.aeLr || 2.2e-4) * (mag.leLr || 0.109), 1e-12);
    var rhoTr2 = isIpos ? ((mag.veTr2 || 4.2e-5) / Math.max((mag.aeTr2 || 3.5e-4) * (mag.leTr2 || 0.12), 1e-12)) : 1.0;
    var rhoMin = Math.min(rhoTr, rhoLr, rhoTr2);
    var rhoMax = Math.max(rhoTr, rhoLr, rhoTr2);
    var dimBad = rhoMin < 0.35 || rhoMax > 2.8;
    var dimWarn = !dimBad && (rhoMin < 0.65 || rhoMax > 1.5);
    checks.push({
      id: 'core_geometry',
      chapter: 1,
      title: '6. 磁芯体积守恒与量纲自检',
      formula: '∑Ve,腿=∑Ve,总 且 Ve/(Ae·Le) ∈ [0.65, 1.50]',
      detail: '体积守恒偏差 ' + veConsErrPct.toFixed(3) + '% · Ve/(Ae·Le): Tr=' + rhoTr.toFixed(2) + (isIpos ? ', T2=' + rhoTr2.toFixed(2) : '') + ', Lr=' + rhoLr.toFixed(2) + (dimBad ? ' ⚠ 疑似单位错位!' : ''),
      status: (veConsErrPct > 0.5 || dimBad) ? 'FAIL' : (dimWarn ? 'WARN' : 'PASS')
    });

    // Check 7: Loss ledger closure (Instantaneous + 36-angle full line cycle)
    function ledgerErr(ld) {
      if (!ld) return 0;
      var mosDevSum = 0;
      for (var si = 0; si < ALL_SWITCH_NAMES.length; si++) {
        mosDevSum += (ld.devices[ALL_SWITCH_NAMES[si]] ? ld.devices[ALL_SWITCH_NAMES[si]].total : 0);
      }
      var p = ld.passives;
      var magSum = (p.tr1Core || 0) + (p.tr2Core || 0) + (p.trSharedCore || 0) + (p.lrTrSharedCore || 0) + (p.lrCore || 0) + (p.tr1Copper || 0) + (p.tr2Copper || 0) + (p.lrCopper || 0);
      var totRec = mosDevSum + magSum + p.capTotal + (p.busPriLoss || 0) + p.filterTotal;
      return Math.abs(totRec - ld.totalLoss);
    }
    var errInstLed = ledgerErr(instLoss);
    var errLineLed = lineResult && lineResult.avgLoss ? ledgerErr(lineResult.avgLoss) : 0;
    var maxLedErr = Math.max(errInstLed, errLineLed);
    checks.push({
      id: 'loss_ledger',
      chapter: 8,
      title: '7. 整机损耗总账闭合校验',
      formula: '∑(12管) + ∑(铁+铜) + ∑(电容+母排) + ∑(滤波) = Ptot',
      detail: '单周期残差 ' + errInstLed.toExponential(2) + ' W · 全工频36相角残差 ' + errLineLed.toExponential(2) + ' W',
      status: maxLedErr < 0.02 ? 'PASS' : 'FAIL'
    });

    // Check 8: Physical safety & stress limits
    var lineMd = (lineResult && lineResult.avgLoss && lineResult.avgLoss.magDetails) ? lineResult.avgLoss.magDetails : instMd;
    var satSum = lineMd.magSatSummary || { anySat: false, anyWarn: false, warnings: [], worstUtilPct: 0 };
    var vcrUtil = lineResult && lineResult.summary ? lineResult.summary.vcrUtilPct : (cycle.metrics.vcrUtilPct || 0);
    var tjMax = Math.max(params.tjPri || params.tj || 100, params.tjSec || params.tj || 100);
    var hasNan = !isFinite(instLoss.totalLoss) || (lineResult && !isFinite(lineResult.summary.avgLoss));
    var limIssues = [];
    if (hasNan) limIssues.push('存在 NaN/Inf 异常值');
    if (satSum.anySat) limIssues.push('磁柱饱和超限 (' + satSum.worstUtilPct.toFixed(0) + '%)');
    else if (satSum.anyWarn) limIssues.push('磁柱裕量偏紧 (' + satSum.worstUtilPct.toFixed(0) + '%)');
    if (satSum.warnings && satSum.warnings.length) limIssues.push('分流系数之和>1');
    if (vcrUtil > 100) limIssues.push('vCr峰值超耐压 (' + vcrUtil.toFixed(0) + '%)');
    else if (vcrUtil > 85) limIssues.push('vCr接近耐压 (' + vcrUtil.toFixed(0) + '%)');
    if (tjMax > 150) limIssues.push('MOS结温超150°C (' + tjMax.toFixed(0) + '°C)');
    var c8Fail = hasNan || satSum.anySat || vcrUtil > 100 || tjMax > 150;
    var c8Warn = !c8Fail && limIssues.length > 0;
    checks.push({
      id: 'safety_limits',
      chapter: 5,
      title: '8. 安全边界与物理越界扫描',
      formula: '无 NaN · Bmax < Bsat(T) · vCr < Vrated · Tj ≤ 150°C',
      detail: limIssues.length ? limIssues.join('；') : ('全部在安全区 (Bmax峰值 ' + (satSum.worstUtilPct || 0).toFixed(1) + '%, vCr ' + vcrUtil.toFixed(1) + '%, Tj ' + tjMax.toFixed(0) + '°C)'),
      status: c8Fail ? 'FAIL' : (c8Warn ? 'WARN' : 'PASS')
    });

    var passCnt = 0, warnCnt = 0, failCnt = 0;
    for (var ki = 0; ki < checks.length; ki++) {
      if (checks[ki].status === 'PASS') passCnt++;
      else if (checks[ki].status === 'WARN') warnCnt++;
      else failCnt++;
    }

    return {
      rlcMatrix: rlcMatrix,
      segments: segments,
      fluxWaves: fluxWaves,
      checks: checks,
      summary: { total: checks.length, pass: passCnt, warn: warnCnt, fail: failCnt }
    };
  }

  DABCyclo.Physics = {
    STATE_CODES: STATE_CODES,
    ALL_SWITCH_NAMES: ALL_SWITCH_NAMES,
    clamp: clamp,
    getLegStarts: getLegStarts,
    stepRLC: stepRLC,
    solvePeriodicRLC: solvePeriodicRLC,
    evalFilterLadderAtFreq: evalFilterLadderAtFreq,
    buildCalcSheetAudit: buildCalcSheetAudit,
    getEffectiveDevice: getEffectiveDevice,
    buildNonlinearCossModel: buildNonlinearCossModel,
    classifyTpsMode: classifyTpsMode,
    getTankConstants: getTankConstants,
    computeIdealPower: computeIdealPower,
    computeModulationAtAngle: computeModulationAtAngle,
    optimizeAtAngle: optimizeAtAngle,
    solveSwitchingCycle: solveSwitchingCycle,
    calcEdgeFringingK2D: calcEdgeFringingK2D,
    calcDowellFR: calcDowellFR,
    computeWindingCopper: computeWindingCopper,
    calcCoreTempEffects: calcCoreTempEffects,
    computeIgseCoreLoss: computeIgseCoreLoss,
    computeCycleLosses: computeCycleLosses,
    solveLineCycle: solveLineCycle,
    solveLineCycleFast: solveLineCycleFast,
    solveElectroThermal: solveElectroThermal,
    computeLoadEfficiencyCurve: computeLoadEfficiencyCurve,
    runParameterSweep: runParameterSweep,
    computeFilterBodeAndGridQuality: computeFilterBodeAndGridQuality,
    computeOperatingMap2D: computeOperatingMap2D,
    generateDspLut: generateDspLut,
    generatePlecsClosedLoop: generatePlecsClosedLoop,
    compareOptimizationModes: compareOptimizationModes
  };
})(window);
