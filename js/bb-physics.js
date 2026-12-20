(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var DABPhys = DABCyclo.Physics;

  var STATE_CODES = DABPhys.STATE_CODES; // OFF_BLOCK:0, FWD_ON:1, REV_SYNC:2, BODY_DIODE:3, ON_ZERO:4
  var clamp = DABPhys.clamp;

  function wrap01(x) {
    var r = x % 1;
    return r < 0 ? r + 1 : r;
  }

  function getThermalTemps(params) {
    if (params.thermalMode === 'coupled') {
      return {
        tjH: clamp(params.tjH || 85, 20, 185),
        tjL: clamp(params.tjL || 85, 20, 185),
        tInd: clamp(params.tInd || (params.mag ? params.mag.tcu : 90) || 90, 20, 185)
      };
    }
    var tj = clamp(params.tj || 85, 20, 175);
    return {
      tjH: tj,
      tjL: tj,
      tInd: (params.mag && typeof params.mag.tcu === 'number') ? params.mag.tcu : tj
    };
  }

  function integrateDeadTimeTransition(directionUp, vL, vH, L, td, iStart, cLegFn, useNonlinear, cLegLin) {
    // directionUp = true:  vSW transitions 0 -> vH (QL off -> QH on), driven by +iStart (iL > 0)
    // directionUp = false: vSW transitions vH -> 0 (QH off -> QL on), driven by +iStart (-iL > 0)
    var steps = 24;
    var dt = td / steps;
    var v = directionUp ? 0 : vH;
    // Maintain signed inductor current iCur in physical direction (VL -> SW)
    var iCur = directionUp ? iStart : -iStart;
    var clampedAt = null;
    var clampTime = 0;
    var vTrace = [v];

    for (var s = 0; s < steps; s++) {
      var tElapsed = s * dt;
      if (clampedAt !== null) {
        vTrace.push(clampedAt);
        continue;
      }
      var cEff = useNonlinear ? Math.max(cLegFn(v, vH), 1e-12) : Math.max(cLegLin, 1e-12);
      var iCap = directionUp ? iCur : -iCur;
      if (iCap <= 0 && s === 0) {
        // Immediate body diode clamping of the outgoing switch
        clampedAt = directionUp ? 0 : vH;
        clampTime = td;
        v = clampedAt;
        vTrace.push(v);
        continue;
      }
      var dvdt = iCur / cEff;
      var didt = (vL - v) / L;
      var vNext = v + dvdt * dt + 0.5 * (didt / cEff) * dt * dt;
      var iNext = iCur + didt * dt;

      if (directionUp) {
        if (vNext >= vH) {
          var frac = (vH - v) / Math.max(vNext - v, 1e-9);
          clampTime = td - (tElapsed + clamp(frac, 0, 1) * dt);
          v = vH;
          clampedAt = vH;
        } else if (vNext <= 0 && iNext <= 0) {
          v = 0;
          clampedAt = 0;
          clampTime = 0;
        } else {
          v = clamp(vNext, 0, vH);
        }
      } else {
        if (vNext <= 0) {
          var fracDn = (v - 0) / Math.max(v - vNext, 1e-9);
          clampTime = td - (tElapsed + clamp(fracDn, 0, 1) * dt);
          v = 0;
          clampedAt = 0;
        } else if (vNext >= vH && iNext >= 0) {
          v = vH;
          clampedAt = vH;
          clampTime = 0;
        } else {
          v = clamp(vNext, 0, vH);
        }
      }
      iCur = iNext;
      vTrace.push(v);
    }

    var vEnd = v;
    var vRem = directionUp ? Math.max(vH - vEnd, 0) : Math.max(vEnd, 0);
    var zvsAchieved = (directionUp && clampedAt === vH) || (!directionUp && clampedAt === 0) || (vRem <= 0.03 * vH);
    var status = zvsAchieved ? 'ZVS' : (vRem < 0.70 * vH ? 'PARTIAL_ZVS' : 'HARD');

    // Complementary diode conducted only if outgoing switch diode clamped (iStart <= 0 or reversed back)
    var compDiodeCond = (iStart <= 0) || (directionUp && clampedAt === 0) || (!directionUp && clampedAt === vH);
    var tDiodeIncoming = ((directionUp && clampedAt === vH) || (!directionUp && clampedAt === 0)) ? Math.max(clampTime, 0) : 0;
    var tDiodeOutgoing = (iStart <= 0) ? td : 0;

    return {
      vEnd: vEnd,
      vRem: vRem,
      status: status,
      zvs: status === 'ZVS',
      partial: status === 'PARTIAL_ZVS',
      compDiodeCond: compDiodeCond,
      tDiodeIncoming: tDiodeIncoming,
      tDiodeOutgoing: tDiodeOutgoing,
      iEnd: iCur,
      vTrace: vTrace
    };
  }

  function evaluateHalfBridgeZvs(params, effH, effL, iMax, iMin) {
    var vL = params.vL;
    var vH = params.vH;
    var L = Math.max(params.L, 1e-7);
    var td = Math.max(params.td, 5e-9);
    var useNL = params.useNonlinearZvs !== false;

    var nlH = DABPhys.buildNonlinearCossModel(effH.raw, effH.nPar, vH);
    var nlL = DABPhys.buildNonlinearCossModel(effL.raw, effL.nPar, vH);

    // Combined leg Coss(v) = nParH * Coss_H(vH - v) + nParL * Coss_L(v)
    function cLegFn(vSw) {
      var vx = clamp(vSw, 0, vH);
      return effH.nPar * nlH.coss1(vH - vx) + effL.nPar * nlL.coss1(vx);
    }

    var qReqTotal = effH.nPar * nlH.qOss1(vH) + effL.nPar * nlL.qOss1(vH);
    var eReqTotal = effH.nPar * nlH.eOss1(vH) + effL.nPar * nlL.eOss1(vH);
    var cLegTr = qReqTotal / Math.max(vH, 1);
    var cLegLin = effH.cossEff + effL.cossEff;
    var cUsed = useNL ? cLegTr : cLegLin;
    var zr = Math.sqrt(L / Math.max(cUsed, 1e-12));

    // Transition A: QL turns OFF at iMax -> vSW rises 0 -> vH -> QH turns ON (needs iMax > 0)
    var transA = integrateDeadTimeTransition(true, vL, vH, L, td, iMax, cLegFn, useNL, cLegLin);
    // Transition B: QH turns OFF at iMin -> vSW falls vH -> 0 -> QL turns ON (needs -iMin > 0)
    var transB = integrateDeadTimeTransition(false, vL, vH, L, td, -iMin, cLegFn, useNL, cLegLin);

    var eIndH = 0.5 * L * Math.max(iMax, 0) * Math.max(iMax, 0);
    var eIndL = 0.5 * L * Math.max(-iMin, 0) * Math.max(-iMin, 0);

    // Analytical minimum reverse currents for full ZVS
    // Boost (QL needs ZVS at iMin < 0): requires -iMin >= sqrt(max(0, vH*(2*vL - vH))) / Zr and td slew
    var iResMinL = (vH < 2 * vL) ? Math.sqrt(Math.max(0, vH * (2 * vL - vH))) / Math.max(zr, 1e-4) : 0;
    var iTdMinL = qReqTotal / Math.max(0.85 * td, 1e-9);
    var iRevMinL = Math.max(iResMinL, iTdMinL * 0.55);

    // Buck (QH needs ZVS at iMax > 0): requires iMax >= sqrt(max(0, vH*(vH - 2*vL))) / Zr and td slew
    var iResMinH = (vH > 2 * vL) ? Math.sqrt(Math.max(0, vH * (vH - 2 * vL))) / Math.max(zr, 1e-4) : 0;
    var iTdMinH = qReqTotal / Math.max(0.85 * td, 1e-9);
    var iRevMinH = Math.max(iResMinH, iTdMinH * 0.55);

    return {
      nlH: nlH,
      nlL: nlL,
      qReqTotal: qReqTotal,
      eReqTotal: eReqTotal,
      cLegTr: cLegTr,
      zr: zr,
      iRevMinL: iRevMinL,
      iRevMinH: iRevMinH,
      qh: {
        iTurnOnDrv: iMax,
        vRem: transA.vRem,
        status: transA.status,
        zvs: transA.zvs,
        partial: transA.partial,
        eInd: eIndH,
        eReq: eReqTotal,
        compDiodeCond: transA.compDiodeCond,
        tDiodeIncoming: transA.tDiodeIncoming,
        tDiodeOutgoing: transB.tDiodeOutgoing,
        vTrace: transA.vTrace
      },
      ql: {
        iTurnOnDrv: -iMin,
        vRem: transB.vRem,
        status: transB.status,
        zvs: transB.zvs,
        partial: transB.partial,
        eInd: eIndL,
        eReq: eReqTotal,
        compDiodeCond: transB.compDiodeCond,
        tDiodeIncoming: transB.tDiodeIncoming,
        tDiodeOutgoing: transA.tDiodeOutgoing,
        vTrace: transB.vTrace
      }
    };
  }

  function computeTcmFrequency(params, nActive, iRevExtra) {
    var vL = Math.max(params.vL, 1);
    var vH = Math.max(params.vH, vL + 0.5);
    var L = Math.max(params.L, 1e-7);
    var effH = DABPhys.getEffectiveDevice(params.qhDev, params.nParH);
    var effL = DABPhys.getEffectiveDevice(params.qlDev, params.nParL);
    var dummyZvs = evaluateHalfBridgeZvs(params, effH, effL, 10, -10);

    var iLPhAbs = (params.pOut / vL) / Math.max(nActive, 1);
    var iMinReq = (params.mode === 'boost') ? dummyZvs.iRevMinL : dummyZvs.iRevMinH;
    var iMargin = (typeof iRevExtra === 'number') ? iRevExtra : (params.tcmIrevMargin || 3.0);
    var iRev = Math.max(iMinReq + iMargin, 1.0);
    var deltaINeeded = 2 * (iLPhAbs + iRev);
    var duty = vL / vH;
    var fsIdeal = (vL * (1 - duty)) / (L * Math.max(deltaINeeded, 0.2));
    var fsMin = Math.max(params.fsMin || 20e3, 10e3);
    var fsMax = Math.max(params.fsMax || 250e3, fsMin + 5e3);
    var clamped = null;
    var fsUsed = fsIdeal;
    if (fsIdeal < fsMin) {
      fsUsed = fsMin;
      clamped = 'low';
    } else if (fsIdeal > fsMax) {
      fsUsed = fsMax;
      clamped = 'high';
    }
    return {
      fsIdeal: fsIdeal,
      fsUsed: fsUsed,
      clamped: clamped,
      iRevTarget: iRev,
      iMinReq: iMinReq
    };
  }

  function solveSwitchingCycle(params, override) {
    var ov = override || {};
    var vL = Math.max(params.vL, 1);
    var vH = Math.max(params.vH, vL + 0.5);
    var voltageWarn = params.vH <= params.vL + 0.5;
    var pOut = Math.max(params.pOut, 1);
    var isBoost = params.mode !== 'buck';
    var dirSign = isBoost ? 1 : -1;

    var nPhasesTotal = clamp(Math.round(params.nPhases || 4), 2, 4);
    var nActive = clamp(Math.round(ov.nActive || nPhasesTotal), 1, nPhasesTotal);
    var fs = clamp(ov.fs || params.fs || 100e3, 10e3, 500e3);
    var Ts = 1 / fs;
    var L = Math.max(params.L, 1e-7);
    var td = clamp(params.td, 5e-9, 0.08 * Ts);
    var deltaD = td * fs;

    var dutyH = clamp(vL / vH, 0.05, 0.95);
    var dutyL = 1 - dutyH;

    var iLTotDc = dirSign * (pOut / vL);
    var iHTotDc = dirSign * (pOut / vH);
    var iLPhDc = iLTotDc / nActive;

    var deltaILPh = (vL * (1 - dutyH)) / (L * fs);
    var iMax = iLPhDc + 0.5 * deltaILPh;
    var iMin = iLPhDc - 0.5 * deltaILPh;

    var temps = getThermalTemps(params);
    var effH = DABPhys.getEffectiveDevice(params.qhDev, params.nParH);
    var effL = DABPhys.getEffectiveDevice(params.qlDev, params.nParL);
    var zvs = evaluateHalfBridgeZvs(params, effH, effL, iMax, iMin);

    var N = 360;
    var rShuntUnit = Math.max(params.rShuntUnit || params.rShunt || 0.0003, 1e-6);
    var rShuntNpar = clamp(Math.round(params.rShuntNpar || 1), 1, 6);
    var rShunt = rShuntUnit / rShuntNpar;

    var tauArr = new Array(N);
    var iPh = [];
    var vSwPh = [];
    var vLPh = [];
    var vSensePh = [];
    var gsHPh = [];
    var gsLPh = [];
    var stateHPh = [];
    var stateLPh = [];
    var iQHPh = [];
    var iQLPh = [];
    var iDhPh = [];
    var iDlPh = [];
    var iUpPh = [];
    var iDnPh = [];

    for (var ph = 0; ph < nPhasesTotal; ph++) {
      iPh.push(new Float64Array(N));
      vSwPh.push(new Float64Array(N));
      vLPh.push(new Float64Array(N));
      vSensePh.push(new Float64Array(N));
      gsHPh.push(new Uint8Array(N));
      gsLPh.push(new Uint8Array(N));
      stateHPh.push(new Uint8Array(N));
      stateLPh.push(new Uint8Array(N));
      iQHPh.push(new Float64Array(N));
      iQLPh.push(new Float64Array(N));
      iDhPh.push(new Float64Array(N));
      iDlPh.push(new Float64Array(N));
      iUpPh.push(new Float64Array(N));
      iDnPh.push(new Float64Array(N));
    }

    var iLTotArr = new Float64Array(N);
    var iHTotArr = new Float64Array(N);
    var iClArr = new Float64Array(N);
    var iChArr = new Float64Array(N);
    var vRippleLArr = new Float64Array(N);
    var vRippleHArr = new Float64Array(N);
    var dBdtInd = new Float64Array(N);

    var mag = params.mag || {};
    var ae = Math.max(mag.ae || 220e-6, 1e-6);
    var turns = Math.max(mag.turns || 5, 1);

    // Phase-1 RMS accumulators
    var sumSqIL = 0, sumSqQhCh = 0, sumSqQlCh = 0;
    var sumQhDiode = 0, sumQhDiodeSq = 0;
    var sumQlDiode = 0, sumQlDiodeSq = 0;

    var dtSample = Ts / N;
    var vTraceA = zvs.qh.vTrace;
    var vTraceB = zvs.ql.vTrace;

    function interpTrace(tr, frac) {
      var idxF = clamp(frac, 0, 1) * (tr.length - 1);
      var i0 = Math.floor(idxF);
      var i1 = Math.min(i0 + 1, tr.length - 1);
      var a = idxF - i0;
      return tr[i0] * (1 - a) + tr[i1] * a;
    }

    for (var j = 0; j < N; j++) {
      var tau = j / N;
      tauArr[j] = tau;
      var totL = 0;
      var totH = 0;

      for (ph = 0; ph < nPhasesTotal; ph++) {
        if (ph >= nActive) {
          // Shed phase: idle OFF
          iPh[ph][j] = 0;
          vSwPh[ph][j] = vL;
          vLPh[ph][j] = 0;
          vSensePh[ph][j] = 0;
          gsHPh[ph][j] = 0;
          gsLPh[ph][j] = 0;
          stateHPh[ph][j] = STATE_CODES.OFF_BLOCK;
          stateLPh[ph][j] = STATE_CODES.OFF_BLOCK;
          continue;
        }

        var phi = ph / nActive;
        var tLoc = wrap01(tau - phi);
        var dtFrac = Math.min(deltaD, 0.35 * Math.min(dutyH, dutyL));

        var iCur, vInd;
        var onH = false, onL = false, inDtA = false, inDtB = false;
        var fracA = 0, fracB = 0;

        if (isBoost) {
          // Boost: turn ON QL first [0, dutyL), then QH [dutyL, 1)
          if (tLoc < dutyL) {
            iCur = iMin + deltaILPh * (tLoc / dutyL);
            vInd = vL;
            if (tLoc < dutyL - dtFrac) {
              onL = true;
            } else {
              inDtA = true;
              fracA = (tLoc - (dutyL - dtFrac)) / Math.max(dtFrac, 1e-9);
            }
          } else {
            iCur = iMax - deltaILPh * ((tLoc - dutyL) / dutyH);
            vInd = vL - vH;
            if (tLoc < 1.0 - dtFrac) {
              onH = true;
            } else {
              inDtB = true;
              fracB = (tLoc - (1.0 - dtFrac)) / Math.max(dtFrac, 1e-9);
            }
          }
        } else {
          // Buck: turn ON QH first [0, dutyH), then QL [dutyH, 1)
          if (tLoc < dutyH) {
            iCur = iMax - deltaILPh * (tLoc / dutyH);
            vInd = vL - vH;
            if (tLoc < dutyH - dtFrac) {
              onH = true;
            } else {
              inDtB = true;
              fracB = (tLoc - (dutyH - dtFrac)) / Math.max(dtFrac, 1e-9);
            }
          } else {
            iCur = iMin + deltaILPh * ((tLoc - dutyH) / dutyL);
            vInd = vL;
            if (tLoc < 1.0 - dtFrac) {
              onL = true;
            } else {
              inDtA = true;
              fracA = (tLoc - (1.0 - dtFrac)) / Math.max(dtFrac, 1e-9);
            }
          }
        }

        var vSw;
        var cH = STATE_CODES.OFF_BLOCK;
        var cL = STATE_CODES.OFF_BLOCK;
        var iQh = 0, iQl = 0, iDh = 0, iDl = 0;
        var iUp = 0, iDn = 0;

        if (onH) {
          vSw = vH;
          iQh = -iCur;
          iUp = iCur;
          cH = Math.abs(iCur) < 0.25 ? STATE_CODES.ON_ZERO : (iQh >= 0 ? STATE_CODES.FWD_ON : STATE_CODES.REV_SYNC);
        } else if (onL) {
          vSw = 0;
          iQl = iCur;
          iDn = iCur;
          cL = Math.abs(iCur) < 0.25 ? STATE_CODES.ON_ZERO : (iQl >= 0 ? STATE_CODES.FWD_ON : STATE_CODES.REV_SYNC);
        } else if (inDtA) {
          vSw = interpTrace(vTraceA, fracA);
          if (iCur > 0.05 && vSw >= vH - 0.5) {
            cH = STATE_CODES.BODY_DIODE;
            iDh = iCur;
            iUp = iCur;
          } else if (iCur <= -0.05 && vSw <= 0.5) {
            cL = STATE_CODES.BODY_DIODE;
            iDl = -iCur;
            iDn = iCur;
          }
        } else if (inDtB) {
          vSw = interpTrace(vTraceB, fracB);
          if (iCur < -0.05 && vSw <= 0.5) {
            cL = STATE_CODES.BODY_DIODE;
            iDl = -iCur;
            iDn = iCur;
          } else if (iCur >= 0.05 && vSw >= vH - 0.5) {
            cH = STATE_CODES.BODY_DIODE;
            iDh = iCur;
            iUp = iCur;
          }
        } else {
          vSw = 0;
        }

        iPh[ph][j] = iCur;
        vSwPh[ph][j] = vSw;
        vLPh[ph][j] = vL - vSw;
        vSensePh[ph][j] = iCur * rShunt;
        gsHPh[ph][j] = onH ? 1 : 0;
        gsLPh[ph][j] = onL ? 1 : 0;
        stateHPh[ph][j] = cH;
        stateLPh[ph][j] = cL;
        iQHPh[ph][j] = iQh;
        iQLPh[ph][j] = iQl;
        iDhPh[ph][j] = iDh;
        iDlPh[ph][j] = iDl;
        iUpPh[ph][j] = iUp;
        iDnPh[ph][j] = iDn;

        totL += iCur;
        totH += -iUp;

        if (ph === 0) {
          dBdtInd[j] = vInd / (turns * ae);
          sumSqIL += iCur * iCur;
          sumSqQhCh += iQh * iQh;
          sumSqQlCh += iQl * iQl;
          sumQhDiode += iDh;
          sumQhDiodeSq += iDh * iDh;
          sumQlDiode += iDl;
          sumQlDiodeSq += iDl * iDl;
        }
      }

      iLTotArr[j] = totL;
      iHTotArr[j] = totH;
      iClArr[j] = totL - iLTotDc;
      iChArr[j] = totH - (-iHTotDc); // DC drawn from VH is -iHTotDc (Buck: +pOut/vH, Boost: -pOut/vH)
    }

    // Exact ripple metrics & capacitor voltage ripple integration
    var iLTotMin = Infinity, iLTotMax = -Infinity;
    var sumSqCl = 0, sumSqCh = 0, sumSqLTot = 0, sumSqHTot = 0;
    for (j = 0; j < N; j++) {
      if (iLTotArr[j] < iLTotMin) iLTotMin = iLTotArr[j];
      if (iLTotArr[j] > iLTotMax) iLTotMax = iLTotArr[j];
      sumSqCl += iClArr[j] * iClArr[j];
      sumSqCh += iChArr[j] * iChArr[j];
      sumSqLTot += iLTotArr[j] * iLTotArr[j];
      sumSqHTot += iHTotArr[j] * iHTotArr[j];
    }

    var deltaILTot = iLTotMax - iLTotMin;
    var kCancel = deltaILPh > 1e-6 ? (deltaILTot / deltaILPh) : 0;
    var iClRms = Math.sqrt(sumSqCl / N);
    var iChRms = Math.sqrt(sumSqCh / N);
    var iLTotRms = Math.sqrt(sumSqLTot / N);
    var iHTotRms = Math.sqrt(sumSqHTot / N);

    var cap = params.cap || {};
    var cLTot = Math.max((cap.cLUnit || 1000e-6) * (cap.cLCount || 6), 10e-6);
    var esrLTot = Math.max((cap.esrLUnit || 0.024) / Math.max(cap.cLCount || 6, 1), 1e-5);
    var cHTot = Math.max((cap.cHUnit || 680e-6) * (cap.cHCount || 6), 10e-6);
    var esrHTot = Math.max((cap.esrHUnit || 0.028) / Math.max(cap.cHCount || 6, 1), 1e-5);

    // Integrate capacitor charge + ESR voltage ripple (zero-mean)
    var qL = 0, qH = 0, meanQL = 0, meanQH = 0;
    var vLInt = new Float64Array(N);
    var vHInt = new Float64Array(N);
    for (j = 0; j < N; j++) {
      qL += iClArr[j] * dtSample;
      qH += iChArr[j] * dtSample;
      vLInt[j] = qL / cLTot;
      vHInt[j] = qH / cHTot;
      meanQL += vLInt[j];
      meanQH += vHInt[j];
    }
    meanQL /= N;
    meanQH /= N;
    var vLMin = Infinity, vLMax = -Infinity, vHMin = Infinity, vHMax = -Infinity;
    for (j = 0; j < N; j++) {
      // Polarity: positive iCl leaves CL toward inductors -> voltage drops if iCl > 0
      var vrl = -(vLInt[j] - meanQL) - iClArr[j] * esrLTot;
      var vrh = -(vHInt[j] - meanQH) - iChArr[j] * esrHTot;
      vRippleLArr[j] = vrl;
      vRippleHArr[j] = vrh;
      if (vrl < vLMin) vLMin = vrl;
      if (vrl > vLMax) vLMax = vrl;
      if (vrh < vHMin) vHMin = vrh;
      if (vrh > vHMax) vHMax = vrh;
    }

    var deltaVLpp = vLMax - vLMin;
    var deltaVHpp = vHMax - vHMin;

    var iLPhRms = Math.sqrt(sumSqIL / N);
    var iQhChRms = Math.sqrt(sumSqQhCh / N);
    var iQlChRms = Math.sqrt(sumSqQlCh / N);

    // Core flux density (DC bias + AC swing)
    var deltaB = (vL * (1 - dutyH)) / (turns * ae * fs);
    var bDc = (L * Math.abs(iLPhDc)) / (turns * ae);
    var bPkTot = (L * Math.max(Math.abs(iMax), Math.abs(iMin))) / (turns * ae);

    return {
      mode: isBoost ? 'boost' : 'buck',
      isBoost: isBoost,
      dirSign: dirSign,
      vL: vL,
      vH: vH,
      voltageWarn: voltageWarn,
      pOut: pOut,
      fs: fs,
      Ts: Ts,
      L: L,
      td: td,
      rShuntUnit: rShuntUnit,
      rShuntNpar: rShuntNpar,
      rShunt: rShunt,
      nPhasesTotal: nPhasesTotal,
      nActive: nActive,
      dutyH: dutyH,
      dutyL: dutyL,
      iLTotDc: iLTotDc,
      iHTotDc: iHTotDc,
      iLPhDc: iLPhDc,
      iLPhRms: iLPhRms,
      iQhChRms: iQhChRms,
      iQlChRms: iQlChRms,
      iLTotRms: iLTotRms,
      iHTotRms: iHTotRms,
      iMax: iMax,
      iMin: iMin,
      deltaILPh: deltaILPh,
      deltaILTot: deltaILTot,
      kCancel: kCancel,
      iClRms: iClRms,
      iChRms: iChRms,
      cLTot: cLTot,
      esrLTot: esrLTot,
      cHTot: cHTot,
      esrHTot: esrHTot,
      deltaVLpp: deltaVLpp,
      deltaVHpp: deltaVHpp,
      deltaB: deltaB,
      bDc: bDc,
      bPkTot: bPkTot,
      temps: temps,
      zvs: zvs,
      effH: effH,
      effL: effL,
      tau: tauArr,
      iPh: iPh,
      vSwPh: vSwPh,
      vLPh: vLPh,
      vSensePh: vSensePh,
      gsHPh: gsHPh,
      gsLPh: gsLPh,
      stateHPh: stateHPh,
      stateLPh: stateLPh,
      iQHPh: iQHPh,
      iQLPh: iQLPh,
      iDhPh: iDhPh,
      iDlPh: iDlPh,
      iUpPh: iUpPh,
      iDnPh: iDnPh,
      iLTotArr: iLTotArr,
      iHTotArr: iHTotArr,
      iClArr: iClArr,
      iChArr: iChArr,
      vRippleLArr: vRippleLArr,
      vRippleHArr: vRippleHArr,
      dBdtInd: dBdtInd
    };
  }

  function computeSingleSwitchLoss(effDev, tj, fs, vH, iChRms, iOnAbs, iOffAbs, zvsInfo, td) {
    var rdsTj = effDev.rds25Eff * (1 + effDev.alphaT * (tj - 25));
    var pCond = iChRms * iChRms * rdsTj;

    var vRem = zvsInfo.vRem;
    var pOverlapOn = 0.5 * vRem * iOnAbs * effDev.tr * fs;
    var nlSelf = DABPhys.buildNonlinearCossModel(effDev.raw, effDev.nPar, vH);
    var pCossOn = effDev.nPar * nlSelf.eOss1(vRem) * fs;

    var pQrr = 0;
    if (zvsInfo.compDiodeCond && vRem > 0.05 * vH && effDev.qrrEff > 0) {
      var qrrScale = clamp(Math.sqrt(Math.max(iOnAbs, 0.5) / 25), 0.35, 1.8);
      pQrr = effDev.qrrEff * qrrScale * vRem * fs;
    }
    var pOn = pOverlapOn + pCossOn + pQrr;

    // Snubbed turn-off: capacitor slows dv/dt so overlap reduced
    var pOff = 0.5 * vH * iOffAbs * effDev.tf * fs * 0.28;

    // Dead-time body diode conduction (incoming ZVS clamping + outgoing if hard)
    var tDiodeTot = zvsInfo.tDiodeIncoming + zvsInfo.tDiodeOutgoing;
    var iDiode = zvsInfo.tDiodeIncoming > 0 ? iOnAbs : (zvsInfo.tDiodeOutgoing > 0 ? iOffAbs : 0);
    var pDiode = (effDev.vf * iDiode + effDev.rdEff * iDiode * iDiode) * tDiodeTot * fs;

    var pGate = effDev.qgEff * effDev.vgs * fs;
    var total = pCond + pOn + pOff + pDiode + pGate;

    return {
      rdsTj: rdsTj,
      pCond: pCond,
      pOn: pOn,
      pOverlapOn: pOverlapOn,
      pCossOn: pCossOn,
      pQrr: pQrr,
      pOff: pOff,
      pDiode: pDiode,
      pGate: pGate,
      total: total,
      tDiodeTot: tDiodeTot,
      iOnAbs: iOnAbs,
      iOffAbs: iOffAbs,
      vRem: vRem,
      status: zvsInfo.status
    };
  }

  function computeLosses(cycle, params) {
    var fs = cycle.fs;
    var vH = cycle.vH;
    var nAct = cycle.nActive;
    var temps = cycle.temps;

    // For QH: turns ON at iMax, turns OFF at iMin
    var qhPh = computeSingleSwitchLoss(
      cycle.effH, temps.tjH, fs, vH,
      cycle.iQhChRms, Math.abs(cycle.iMax), Math.abs(cycle.iMin),
      cycle.zvs.qh, cycle.td
    );
    // For QL: turns ON at -iMin, turns OFF at iMax
    var qlPh = computeSingleSwitchLoss(
      cycle.effL, temps.tjL, fs, vH,
      cycle.iQlChRms, Math.abs(cycle.iMin), Math.abs(cycle.iMax),
      cycle.zvs.ql, cycle.td
    );

    // Inductor core + winding copper per phase
    var mag = params.mag || {};
    var ae = Math.max(mag.ae || 220e-6, 1e-6);
    var ve = Math.max(mag.ve || 24000e-9, 1e-8);
    var le = Math.max(mag.le || 109e-3, 1e-3);
    var turns = Math.max(mag.turns || 5, 1);
    var kStein = Math.max(mag.k || 24.5, 0.1);
    var alpha = Math.max(mag.alpha || 1.42, 0.2);
    var beta = Math.max(mag.beta || 2.68, 0.5);
    var bsat = Math.max(mag.bsat || 0.41, 0.05);
    var matLabel = (mag.coreVendor || '') + ' ' + (mag.coreGrade || '');

    var corePh = DABPhys.computeIgseCoreLoss(
      cycle.dBdtInd, cycle.deltaB, ae, ve, le, turns, kStein, alpha, beta, fs, bsat, matLabel
    );
    corePh.bPkTot = cycle.bPkTot;
    corePh.bDc = cycle.bDc;
    corePh.satWarn = cycle.bPkTot > 0.85 * bsat;
    corePh.satSevere = cycle.bPkTot > 0.96 * bsat;

    var copperPh = DABPhys.computeWindingCopper(cycle.iPh[0], {
      wireType: mag.wireType || 'flat',
      tcu: temps.tInd,
      scu: mag.scu || 12.0,
      lcu: mag.lcu || 0.42,
      dim: mag.dim || 0.50,
      layers: mag.layers || 1.5
    }, fs, 12);

    var indLossPh = corePh.pCore + copperPh.pCu;

    // 0.3 mOhm current-sense shunt resistor after each inductor
    var pShuntPh = cycle.iLPhRms * cycle.iLPhRms * cycle.rShunt;
    var pShuntPerRes = pShuntPh / Math.max(cycle.rShuntNpar || 1, 1);
    var pShuntTot = nAct * pShuntPh;
    var vSenseAvgMv = Math.abs(cycle.iLPhDc) * cycle.rShunt * 1e3;
    var vSensePkMv = Math.max(Math.abs(cycle.iMax), Math.abs(cycle.iMin)) * cycle.rShunt * 1e3;

    // Input & output electrolytic capacitors
    var cap = params.cap || {};
    var pCapL = cycle.iClRms * cycle.iClRms * cycle.esrLTot;
    var pCapH = cycle.iChRms * cycle.iChRms * cycle.esrHTot;
    var iClPerCap = cycle.iClRms / Math.max(cap.cLCount || 6, 1);
    var iChPerCap = cycle.iChRms / Math.max(cap.cHCount || 6, 1);
    var capLUtil = iClPerCap / Math.max(cap.iRipLUnit || 3.5, 0.1);
    var capHUtil = iChPerCap / Math.max(cap.iRipHUnit || 3.2, 0.1);

    // Busbars / PCB traces
    var rBusL = Math.max(cap.rBusL || 0.00015, 0);
    var rBusH = Math.max(cap.rBusH || 0.00030, 0);
    var pBusL = cycle.iLTotRms * cycle.iLTotRms * rBusL;
    var pBusH = cycle.iHTotRms * cycle.iHTotRms * rBusH;
    var pBusTot = pBusL + pBusH;

    var qhTot = qhPh.total * nAct;
    var qlTot = qlPh.total * nAct;
    var mosCondTot = (qhPh.pCond + qlPh.pCond) * nAct;
    var mosOnTot = (qhPh.pOn + qlPh.pOn) * nAct;
    var mosOffTot = (qhPh.pOff + qlPh.pOff) * nAct;
    var mosDiodeTot = (qhPh.pDiode + qlPh.pDiode) * nAct;
    var mosGateTot = (qhPh.pGate + qlPh.pGate) * nAct;
    var coreTot = corePh.pCore * nAct;
    var copperTot = copperPh.pCu * nAct;
    var indTot = coreTot + copperTot;
    var capTot = pCapL + pCapH;

    var totalLoss = qhTot + qlTot + indTot + pShuntTot + capTot + pBusTot;
    var pOut = cycle.pOut;
    var pIn = pOut + totalLoss;
    var efficiency = (pOut / Math.max(pIn, 1e-6)) * 100;

    return {
      qhPh: qhPh,
      qlPh: qlPh,
      qhTot: qhTot,
      qlTot: qlTot,
      mosTot: qhTot + qlTot,
      corePh: corePh,
      copperPh: copperPh,
      indLossPh: indLossPh,
      coreTot: coreTot,
      copperTot: copperTot,
      indTot: indTot,
      pShuntPh: pShuntPh,
      pShuntPerRes: pShuntPerRes,
      pShuntTot: pShuntTot,
      vSenseAvgMv: vSenseAvgMv,
      vSensePkMv: vSensePkMv,
      pCapL: pCapL,
      pCapH: pCapH,
      capTot: capTot,
      iClPerCap: iClPerCap,
      iChPerCap: iChPerCap,
      capLUtil: capLUtil,
      capHUtil: capHUtil,
      pBusL: pBusL,
      pBusH: pBusH,
      pBusTot: pBusTot,
      mechanisms: {
        mosCond: mosCondTot,
        mosOn: mosOnTot,
        mosOff: mosOffTot,
        mosDiode: mosDiodeTot,
        mosGate: mosGateTot,
        coreLoss: coreTot,
        copperLoss: copperTot,
        capEsr: capTot,
        shuntLoss: pShuntTot,
        busLoss: pBusTot
      },
      totalLoss: totalLoss,
      pIn: pIn,
      efficiency: efficiency
    };
  }

  function evaluateFixed(params, override) {
    var workParams = override ? Object.assign({}, params, override) : params;
    var ovCycle = {
      fs: (override && override.fs) || workParams.fs,
      nActive: (override && override.nActive) || workParams.nPhases
    };

    if (workParams.thermalMode !== 'coupled') {
      var cycle = solveSwitchingCycle(workParams, ovCycle);
      var losses = computeLosses(cycle, workParams);
      return { cycle: cycle, losses: losses };
    }

    // Coupled electro-thermal fixed point iteration
    var pTherm = Object.assign({}, workParams);
    pTherm.tjH = clamp(workParams.tjH || 85, 25, 175);
    pTherm.tjL = clamp(workParams.tjL || 85, 25, 175);
    pTherm.tInd = clamp(workParams.tInd || (workParams.mag ? workParams.mag.tcu : 90), 25, 185);

    var nParH = Math.max(workParams.nParH || 1, 1);
    var nParL = Math.max(workParams.nParL || 1, 1);
    var rthJhsH = Math.max((workParams.qhDev && workParams.qhDev.rthJhs) || workParams.rthJhsH || 0.45, 0.05);
    var rthJhsL = Math.max((workParams.qlDev && workParams.qlDev.rthJhs) || workParams.rthJhsL || 0.45, 0.05);
    var rthHs = Math.max(workParams.rthHs || 0.35, 0.05);
    var rthInd = Math.max(workParams.rthInd || 1.8, 0.1);
    var tAmb = (typeof workParams.tAmb === 'number') ? workParams.tAmb : 40;

    var cyc, los;
    for (var it = 0; it < 6; it++) {
      cyc = solveSwitchingCycle(pTherm, ovCycle);
      los = computeLosses(cyc, pTherm);
      var pMosAll = los.mosTot;
      var tHs = tAmb + pMosAll * rthHs;
      var pChipH = (los.qhPh.total - los.qhPh.pGate) / nParH;
      var pChipL = (los.qlPh.total - los.qlPh.pGate) / nParL;
      var nextTjH = clamp(tHs + pChipH * rthJhsH, tAmb, 195);
      var nextTjL = clamp(tHs + pChipL * rthJhsL, tAmb, 195);
      var nextTInd = clamp(tAmb + los.indLossPh * rthInd, tAmb, 195);

      var diff = Math.max(Math.abs(nextTjH - pTherm.tjH), Math.abs(nextTjL - pTherm.tjL), Math.abs(nextTInd - pTherm.tInd));
      pTherm.tjH = 0.7 * nextTjH + 0.3 * pTherm.tjH;
      pTherm.tjL = 0.7 * nextTjL + 0.3 * pTherm.tjL;
      pTherm.tInd = 0.7 * nextTInd + 0.3 * pTherm.tInd;
      if (diff < 0.08) break;
    }

    cyc = solveSwitchingCycle(pTherm, ovCycle);
    los = computeLosses(cyc, pTherm);
    los.thermal = {
      tAmb: tAmb,
      tHs: tAmb + los.mosTot * rthHs,
      tjH: pTherm.tjH,
      tjL: pTherm.tjL,
      tInd: pTherm.tInd,
      overTemp: pTherm.tjH > 150 || pTherm.tjL > 150 || pTherm.tInd > 150
    };
    return { cycle: cyc, losses: los };
  }

  function solveOperatingPoint(params, forceCtrlMode) {
    var ctrlMode = forceCtrlMode || params.ctrlMode || 'CCM';
    var nPhMax = clamp(Math.round(params.nPhases || 4), 2, 4);

    if (ctrlMode === 'CCM') {
      var resCcm = evaluateFixed(params, { fs: params.fs, nActive: nPhMax });
      return {
        ctrlMode: 'CCM',
        subMode: 'CCM',
        cycle: resCcm.cycle,
        losses: resCcm.losses,
        tcmInfo: null,
        optInfo: null
      };
    }

    if (ctrlMode === 'TCM') {
      var tcm = computeTcmFrequency(params, nPhMax);
      var resTcm = evaluateFixed(params, { fs: tcm.fsUsed, nActive: nPhMax });
      return {
        ctrlMode: 'TCM',
        subMode: 'TCM',
        cycle: resTcm.cycle,
        losses: resTcm.losses,
        tcmInfo: tcm,
        optInfo: null
      };
    }

    // OPT_EFF: Global search over active phase count (if phase-shedding enabled),
    // modulation (CCM sweep + TCM), and switching frequency within [fsMin, fsMax].
    var baselineCcm = evaluateFixed(params, { fs: params.fs, nActive: nPhMax });
    var fsMin = Math.max(params.fsMin || 20e3, 10e3);
    var fsMax = Math.max(params.fsMax || 250e3, fsMin + 5e3);
    var allowShed = params.optAllowPhaseShed !== false;
    var allowTcm = params.optAllowTcm !== false;

    var minPh = allowShed ? 1 : nPhMax;
    var bestScore = Infinity;
    var bestCand = null;
    var bestMeta = null;

    function scoreSolution(res) {
      var loss = res.losses.totalLoss;
      var pen = 0;
      if (res.losses.corePh.satSevere) pen += 250;
      else if (res.losses.corePh.satWarn) pen += 40;
      if (res.losses.thermal && res.losses.thermal.overTemp) pen += 180;
      return loss + pen;
    }

    for (var nAct = minPh; nAct <= nPhMax; nAct++) {
      // 1) Coarse log-spaced CCM sweep (18 points)
      var gridCount = 18;
      var bestGridFs = fsMin;
      var bestGridScore = Infinity;
      for (var g = 0; g < gridCount; g++) {
        var frac = g / (gridCount - 1);
        var fsCand = fsMin * Math.pow(fsMax / fsMin, frac);
        var rC = evaluateFixed(params, { fs: fsCand, nActive: nAct });
        var sc = scoreSolution(rC);
        if (sc < bestGridScore) {
          bestGridScore = sc;
          bestGridFs = fsCand;
        }
        if (sc < bestScore) {
          bestScore = sc;
          bestCand = rC;
          bestMeta = { subMode: 'CCM', nActive: nAct, fs: fsCand, tcmInfo: null };
        }
      }

      // 2) Local refinement around best CCM frequency
      var lo = Math.max(fsMin, bestGridFs * 0.78);
      var hi = Math.min(fsMax, bestGridFs * 1.25);
      for (var r = 0; r < 7; r++) {
        var fsRef = lo + (hi - lo) * (r / 6);
        var rRef = evaluateFixed(params, { fs: fsRef, nActive: nAct });
        var scRef = scoreSolution(rRef);
        if (scRef < bestScore) {
          bestScore = scRef;
          bestCand = rRef;
          bestMeta = { subMode: 'CCM', nActive: nAct, fs: fsRef, tcmInfo: null };
        }
      }

      // 3) TCM candidates (varying reverse margin)
      if (allowTcm) {
        var margins = [0.5, 2.0, 4.5];
        for (var mIdx = 0; mIdx < margins.length; mIdx++) {
          var tcmInf = computeTcmFrequency(params, nAct, margins[mIdx]);
          var rT = evaluateFixed(params, { fs: tcmInf.fsUsed, nActive: nAct });
          var scT = scoreSolution(rT);
          if (scT < bestScore) {
            bestScore = scT;
            bestCand = rT;
            bestMeta = { subMode: 'TCM', nActive: nAct, fs: tcmInf.fsUsed, tcmInfo: tcmInf };
          }
        }
      }
    }

    return {
      ctrlMode: 'OPT_EFF',
      subMode: bestMeta.subMode,
      cycle: bestCand.cycle,
      losses: bestCand.losses,
      tcmInfo: bestMeta.tcmInfo,
      optInfo: {
        chosenSubMode: bestMeta.subMode,
        chosenPhases: bestMeta.nActive,
        totalPhases: nPhMax,
        chosenFs: bestMeta.fs,
        baselineEff: baselineCcm.losses.efficiency,
        baselineLoss: baselineCcm.losses.totalLoss,
        lossSavedW: baselineCcm.losses.totalLoss - bestCand.losses.totalLoss,
        effGainPct: bestCand.losses.efficiency - baselineCcm.losses.efficiency
      }
    };
  }

  function compareStrategies(params) {
    var rows = [];

    // 1. CCM fixed frequency
    var s1 = solveOperatingPoint(params, 'CCM');
    rows.push({
      id: 'CCM',
      label: 'CCM 定频交错 (' + (params.fs / 1e3).toFixed(0) + ' kHz)',
      sol: s1
    });

    // 2. TCM variable frequency soft-switching
    var s2 = solveOperatingPoint(params, 'TCM');
    rows.push({
      id: 'TCM',
      label: 'TCM 变频软开关 (ZVS)',
      sol: s2
    });

    // 3. OPT_EFF full phases (no shedding)
    var pOptFull = Object.assign({}, params, { optAllowPhaseShed: false });
    var s3 = solveOperatingPoint(pOptFull, 'OPT_EFF');
    rows.push({
      id: 'OPT_FULL',
      label: '最优效率 (全 ' + params.nPhases + ' 相不切相)',
      sol: s3
    });

    // 4. OPT_EFF with phase shedding
    var pOptShed = Object.assign({}, params, { optAllowPhaseShed: true });
    var s4 = solveOperatingPoint(pOptShed, 'OPT_EFF');
    rows.push({
      id: 'OPT_EFF',
      label: '★ 最优效率 (变频 + 切相 + CCM/TCM)',
      sol: s4
    });

    // 5. Alternate stress-qualified MOSFET comparison (pick lowest-Rds qualified candidate different from current)
    var devices = DABCyclo.BBPresets.getDevices();
    var minVdsReq = Math.max(params.vH * 1.25, 20);
    var candKeys = Object.keys(devices).filter(function (k) {
      return k !== params.qhDevId && devices[k].vdsMax >= minVdsReq;
    });
    if (!candKeys.length) {
      candKeys = Object.keys(devices).filter(function (k) { return k !== params.qhDevId; });
    }
    candKeys.sort(function (a, b) { return devices[a].rds25 - devices[b].rds25; });
    var altId = candKeys[0] || params.qhDevId;
    var altDev = devices[altId] || params.qhDev;
    var pAlt = Object.assign({}, params, {
      pkgPreset: altDev.pkg || params.pkgPreset,
      qhDevId: altId,
      qlDevId: altId,
      qhDev: altDev,
      qlDev: altDev,
      rthJhsH: altDev.rthJhs || 0.60,
      rthJhsL: altDev.rthJhs || 0.60
    });
    var s5 = solveOperatingPoint(pAlt, params.ctrlMode);
    rows.push({
      id: 'ALT_DEV',
      altDevId: altId,
      label: '对比候选 MOS (' + altDev.vdsMax + 'V/' + (altDev.rds25 * 1e3).toFixed(2).replace(/0$/, '') + 'mΩ ' + (altDev.pkg || '') + ' · ' + params.ctrlMode + ')',
      sol: s5
    });

    return rows;
  }

  function computeLoadEfficiencyCurves(params) {
    var pcts = [5, 10, 20, 30, 50, 75, 100];
    var ratedP = Math.max(params.pOut, 200);
    var points = [];

    for (var i = 0; i < pcts.length; i++) {
      var pct = pcts[i];
      var pTest = ratedP * (pct / 100);
      var pClone = Object.assign({}, params, { pOut: pTest });
      var ccm = solveOperatingPoint(pClone, 'CCM');
      var tcm = solveOperatingPoint(pClone, 'TCM');
      var opt = solveOperatingPoint(pClone, 'OPT_EFF');
      points.push({
        pct: pct,
        pOut: pTest,
        ccm: ccm,
        tcm: tcm,
        opt: opt
      });
    }

    return {
      ratedP: ratedP,
      points: points
    };
  }

  function runParameterSweep(params, varKey, minVal, maxVal, steps) {
    var results = [];
    if (varKey === 'nPhases') {
      var phList = [2, 3, 4];
      for (var k = 0; k < phList.length; k++) {
        var pPh = Object.assign({}, params, { nPhases: phList[k] });
        var sPh = solveOperatingPoint(pPh);
        results.push({ xVal: phList[k], xLabel: phList[k] + ' 相', sol: sPh });
      }
      return { varKey: varKey, points: results };
    }

    var nPts = clamp(Math.round(steps || 9), 3, 17);
    for (var i = 0; i < nPts; i++) {
      var val = minVal + (maxVal - minVal) * (i / (nPts - 1));
      var pTest = Object.assign({}, params);
      var lbl = '';
      if (varKey === 'fs') {
        pTest.fs = val * 1e3;
        lbl = val.toFixed(0) + ' kHz';
      } else if (varKey === 'L') {
        pTest.L = val * 1e-6;
        lbl = val.toFixed(2) + ' µH';
      } else if (varKey === 'nPar') {
        var np = clamp(Math.round(val), 1, 4);
        pTest.nParH = np;
        pTest.nParL = np;
        val = np;
        lbl = np + ' 并';
      } else if (varKey === 'vL') {
        pTest.vL = clamp(val, 8, params.vH - 2);
        val = pTest.vL;
        lbl = val.toFixed(1) + ' V';
      }
      var sVal = solveOperatingPoint(pTest);
      results.push({ xVal: val, xLabel: lbl, sol: sVal });
    }
    return { varKey: varKey, points: results };
  }

  function computeSelectionMatrix(params) {
    var devices = DABCyclo.BBPresets.getDevices();
    var minVdsReq = Math.max(params.vH * 1.25, 20);
    var allKeys = Object.keys(devices);
    // Pick representative stress-qualified MOSFETs (up to 4 diverse voltage/package options + current if custom)
    var qualified = allKeys.filter(function (k) { return devices[k].vdsMax >= minVdsReq; });
    if (!qualified.length) qualified = allKeys.slice();
    qualified.sort(function (a, b) { return devices[a].rds25 - devices[b].rds25; });

    var picked = [];
    var seenGroup = {};
    if (params.qhDevId && devices[params.qhDevId] && devices[params.qhDevId].vdsMax >= minVdsReq) {
      picked.push(params.qhDevId);
      seenGroup[devices[params.qhDevId].vdsMax + '_' + (devices[params.qhDevId].pkg || '')] = true;
    }
    for (var qi = 0; qi < qualified.length && picked.length < 4; qi++) {
      var dk = qualified[qi];
      var dv = devices[dk];
      var grp = dv.vdsMax + '_' + (dv.pkg || '');
      if (seenGroup[grp]) continue;
      seenGroup[grp] = true;
      picked.push(dk);
    }

    var phases = [2, 3, 4];
    var rows = [];
    var bestEff = -1;
    var bestIdx = 0;

    for (var p = 0; p < phases.length; p++) {
      for (var k = 0; k < picked.length; k++) {
        var devId = picked[k];
        var dev = devices[devId] || params.qhDev;
        var pTest = Object.assign({}, params, {
          nPhases: phases[p],
          pkgPreset: dev.pkg || params.pkgPreset,
          qhDevId: devId,
          qlDevId: devId,
          qhDev: dev,
          qlDev: dev,
          rthJhsH: dev.rthJhs || 0.60,
          rthJhsL: dev.rthJhs || 0.60
        });
        var sol = solveOperatingPoint(pTest, params.ctrlMode);
        if (sol.losses.efficiency > bestEff) {
          bestEff = sol.losses.efficiency;
          bestIdx = rows.length;
        }
        rows.push({
          nPhases: phases[p],
          pkg: dev.pkg || '',
          devId: devId,
          pkgTitle: dev.name,
          sol: sol,
          isBest: false
        });
      }
    }
    if (rows[bestIdx]) rows[bestIdx].isBest = true;
    return rows;
  }

  // Analytical interleaved ripple cancellation curves K_cancel(D) and Cap RMS ratio for N=1..4
  function computeRippleCancellationCurves() {
    var pts = 97;
    var dArr = [];
    var curves = { 1: [], 2: [], 3: [], 4: [] };
    var capCurves = { 1: [], 2: [], 3: [], 4: [] };

    for (var i = 0; i < pts; i++) {
      var D = 0.02 + (0.96 * i) / (pts - 1);
      dArr.push(D);
      for (var N = 1; N <= 4; N++) {
        var m = Math.floor(N * D);
        var k = ((N * D - m) * (1 - (N * D - m))) / Math.max(N * D * (1 - D), 1e-6);
        curves[N].push(k);

        // Normalized high-side capacitor ripple RMS (normalized to single-phase DC inductor current I_dc_ph * N)
        var dPrime = D - m / N;
        var capTerm = Math.max((D - m / N) * ((m + 1) / N - D), 0);
        // Standard interleaved buck input / boost output RMS current ratio normalized to I_tot_L
        var rmsNorm = Math.sqrt(Math.max(N * dPrime * ((m + 1) / N - D), 0));
        // More accurately for I_CH,rms / I_L_tot:
        var frac = N * D - m;
        var r2 = Math.max(frac * (1 - frac) / (N * N), 0);
        var iChNorm = Math.sqrt(Math.max((D - m / N) * ((m + 1) / N - D) * (1 / 1), 0));
        // Keep exact formula: I_Cin,rms / I_o = sqrt( (D - m/N)*((m+1)/N - D) )
        capCurves[N].push(Math.max(r2 > 0 ? Math.sqrt((D - m / N) * ((m + 1) / N - D)) : 0, iChNorm));
      }
    }
    return { dArr: dArr, kCancel: curves, capRmsRatio: capCurves };
  }

  DABCyclo.BBPhysics = {
    STATE_CODES: STATE_CODES,
    evaluateHalfBridgeZvs: evaluateHalfBridgeZvs,
    computeTcmFrequency: computeTcmFrequency,
    solveSwitchingCycle: solveSwitchingCycle,
    computeLosses: computeLosses,
    solveOperatingPoint: solveOperatingPoint,
    compareStrategies: compareStrategies,
    computeLoadEfficiencyCurves: computeLoadEfficiencyCurves,
    runParameterSweep: runParameterSweep,
    computeSelectionMatrix: computeSelectionMatrix,
    computeRippleCancellationCurves: computeRippleCancellationCurves
  };
})(window);
