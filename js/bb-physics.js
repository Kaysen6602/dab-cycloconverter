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

  function integrateDeadTimeTransition(directionUp, vCapL, vCapH, L, td, iStart, cLegFn, useNonlinear, cLegLin, vfH, vfL) {
    // directionUp = true:  vSW transitions 0 -> vCapH (QL off -> QH on), driven by +iStart (iL > 0)
    // directionUp = false: vSW transitions vCapH -> 0 (QH off -> QL on), driven by +iStart (-iL > 0)
    // Physical body-diode clamping voltages:
    //   QH body diode ON: vSW = vCapH + VfH  => vL = vCapL - vCapH - VfH < 0  => diL/dt < 0
    //   QL body diode ON: vSW = -VfL         => vL = vCapL + VfL > 0          => diL/dt > 0
    var steps = 32;
    var dt = td / steps;
    var vClampHi = vCapH + Math.max(vfH || 0.85, 0.2);
    var vClampLo = -Math.max(vfL || 0.85, 0.2);
    var v = directionUp ? 0 : vCapH;
    // Maintain signed inductor current iCur in physical direction (VL -> SW)
    var iStartSigned = directionUp ? iStart : -iStart;
    var iCur = iStartSigned;
    var clampedAt = null;
    var tSlew = td;
    var clampTime = 0;
    var vTrace = [v];
    var iTrace = [iCur];

    for (var s = 0; s < steps; s++) {
      var tElapsed = s * dt;
      if (clampedAt !== null) {
        // CRITICAL: keep integrating inductor current using the clamped body-diode voltage!
        var didtClamp = (vCapL - clampedAt) / L;
        iCur = iCur + didtClamp * dt;
        v = clampedAt;
        vTrace.push(v);
        iTrace.push(iCur);
        continue;
      }

      var cEff = useNonlinear ? Math.max(cLegFn(v, vCapH), 1e-12) : Math.max(cLegLin, 1e-12);
      var iCap = directionUp ? iCur : -iCur;
      if (iCap <= 0 && s === 0) {
        // Immediate body diode clamping of the outgoing switch
        clampedAt = directionUp ? vClampLo : vClampHi;
        tSlew = 0;
        clampTime = td;
        v = clampedAt;
        iCur = iCur + ((vCapL - clampedAt) / L) * dt;
        vTrace.push(v);
        iTrace.push(iCur);
        continue;
      }

      var dvdt = iCur / cEff;
      var didt = (vCapL - v) / L;
      var vNext = v + dvdt * dt + 0.5 * (didt / cEff) * dt * dt;
      var iNext = iCur + didt * dt;

      if (directionUp) {
        if (vNext >= vClampHi) {
          var frac = (vClampHi - v) / Math.max(vNext - v, 1e-9);
          var fC = clamp(frac, 0, 1);
          tSlew = tElapsed + fC * dt;
          clampTime = td - tSlew;
          // Exact current integration over partial slew + partial clamp
          var iAtClamp = iCur + didt * (fC * dt);
          var iAfterClamp = iAtClamp + ((vCapL - vClampHi) / L) * ((1 - fC) * dt);
          v = vClampHi;
          clampedAt = vClampHi;
          iCur = iAfterClamp;
        } else if (vNext <= vClampLo && iNext <= 0) {
          var fracLo = (v - vClampLo) / Math.max(v - vNext, 1e-9);
          var fLo = clamp(fracLo, 0, 1);
          tSlew = tElapsed + fLo * dt;
          clampTime = 0;
          var iAtLo = iCur + didt * (fLo * dt);
          iCur = iAtLo + ((vCapL - vClampLo) / L) * ((1 - fLo) * dt);
          v = vClampLo;
          clampedAt = vClampLo;
        } else {
          v = clamp(vNext, vClampLo, vClampHi);
          iCur = iNext;
        }
      } else {
        if (vNext <= vClampLo) {
          var fracDn = (v - vClampLo) / Math.max(v - vNext, 1e-9);
          var fDn = clamp(fracDn, 0, 1);
          tSlew = tElapsed + fDn * dt;
          clampTime = td - tSlew;
          var iAtDn = iCur + didt * (fDn * dt);
          var iAfterDn = iAtDn + ((vCapL - vClampLo) / L) * ((1 - fDn) * dt);
          v = vClampLo;
          clampedAt = vClampLo;
          iCur = iAfterDn;
        } else if (vNext >= vClampHi && iNext >= 0) {
          var fracHi = (vClampHi - v) / Math.max(vNext - v, 1e-9);
          var fHi = clamp(fracHi, 0, 1);
          tSlew = tElapsed + fHi * dt;
          clampTime = 0;
          var iAtHi = iCur + didt * (fHi * dt);
          iCur = iAtHi + ((vCapL - vClampHi) / L) * ((1 - fHi) * dt);
          v = vClampHi;
          clampedAt = vClampHi;
        } else {
          v = clamp(vNext, vClampLo, vClampHi);
          iCur = iNext;
        }
      }

      vTrace.push(v);
      iTrace.push(iCur);
    }

    var vEnd = v;
    var vRem = 0;
    if (directionUp) {
      vRem = (clampedAt === vClampHi) ? 0 : Math.max(vCapH - clamp(vEnd, 0, vCapH), 0);
    } else {
      vRem = (clampedAt === vClampLo) ? 0 : Math.max(clamp(vEnd, 0, vCapH), 0);
    }
    var zvsAchieved = (directionUp && clampedAt === vClampHi) || (!directionUp && clampedAt === vClampLo) || (vRem <= 0.03 * vCapH);
    var status = zvsAchieved ? 'ZVS' : (vRem < 0.70 * vCapH ? 'PARTIAL_ZVS' : 'HARD');

    var compDiodeCond = (iStart <= 0) || (directionUp && clampedAt === vClampLo) || (!directionUp && clampedAt === vClampHi);
    var tDiodeIncoming = ((directionUp && clampedAt === vClampHi) || (!directionUp && clampedAt === vClampLo)) ? Math.max(clampTime, 0) : 0;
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
      tSlew: tSlew,
      clampedAt: clampedAt,
      vClampHi: vClampHi,
      vClampLo: vClampLo,
      iStartSigned: iStartSigned,
      iEnd: iCur,
      vTrace: vTrace,
      iTrace: iTrace
    };
  }

  function evaluateHalfBridgeZvs(params, effH, effL, iMax, iMin, vCapLArg, vCapHArg) {
    var vL = (typeof vCapLArg === 'number') ? vCapLArg : params.vL;
    var vH = (typeof vCapHArg === 'number') ? vCapHArg : params.vH;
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
    var transA = integrateDeadTimeTransition(true, vL, vH, L, td, iMax, cLegFn, useNL, cLegLin, effH.vf, effL.vf);
    // Transition B: QH turns OFF at iMin -> vSW falls vH -> 0 -> QL turns ON (needs -iMin > 0)
    var transB = integrateDeadTimeTransition(false, vL, vH, L, td, -iMin, cLegFn, useNL, cLegLin, effH.vf, effL.vf);

    var eIndH = 0.5 * L * Math.max(iMax, 0) * Math.max(iMax, 0);
    var eIndL = 0.5 * L * Math.max(-iMin, 0) * Math.max(-iMin, 0);

    // Analytical minimum reverse currents for full ZVS
    var iResMinL = (vH < 2 * vL) ? Math.sqrt(Math.max(0, vH * (2 * vL - vH))) / Math.max(zr, 1e-4) : 0;
    var iTdMinL = qReqTotal / Math.max(0.85 * td, 1e-9);
    var iRevMinL = Math.max(iResMinL, iTdMinL * 0.55);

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
        tSlew: transA.tSlew,
        clampedAt: transA.clampedAt,
        vClampHi: transA.vClampHi,
        vClampLo: transA.vClampLo,
        vTrace: transA.vTrace,
        iTrace: transA.iTrace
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
        tSlew: transB.tSlew,
        clampedAt: transB.clampedAt,
        vClampHi: transB.vClampHi,
        vClampLo: transB.vClampLo,
        vTrace: transB.vTrace,
        iTrace: transB.iTrace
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

  function fmtSignedNum(v, dec) {
    var s = Math.abs(v).toFixed(dec);
    return (v >= 0 ? '+ ' : '− ') + s;
  }

  function avgArr(arr) {
    if (!arr || !arr.length) return 0;
    var sum = 0;
    for (var i = 0; i < arr.length; i++) sum += arr[i];
    return sum / arr.length;
  }

  function buildPiecewiseSegments(isBoost, vCapL, vCapH, L, Ts, td, dGateH, dGateL, zvs, iLProto, N) {
    var segs = [];
    var L_uH = L * 1e6;
    var Ts_us = Ts * 1e6;
    var td_us = td * 1e6;
    var dtFrac = td / Ts;
    var tOnL_us = dGateL * Ts_us;
    var tOnH_us = dGateH * Ts_us;

    function sampleAtUs(tUs) {
      var frac = clamp(tUs / Ts_us, 0, 0.999999);
      var fIdx = frac * N;
      var i0 = Math.floor(fIdx) % N;
      var i1 = (i0 + 1) % N;
      var a = fIdx - Math.floor(fIdx);
      return iLProto[i0] * (1 - a) + iLProto[i1] * a;
    }

    function pushSeg(stage, tag, t0Us, t1Us, vLVal, isDt, noteText) {
      if (t1Us - t0Us < 1e-4) return;
      var i0 = sampleAtUs(t0Us);
      var i1 = sampleAtUs(t1Us);
      var slope = vLVal / L_uH; // A/us
      var slopeSign = slope >= 0 ? '+' : '−';
      var t0Str = t0Us.toFixed(3);
      var symSlope = Math.abs(vLVal - vCapL) < 0.05 ? 'VL / L'
        : (Math.abs(vLVal - (vCapL - vCapH)) < 0.05 ? '(VL − VH) / L'
          : (vLVal > 0 ? '(VL + Vf,L) / L' : '(VL − VH − Vf,H) / L'));
      var numEq = 'iL1(t) = ' + i0.toFixed(2) + ' ' + slopeSign + ' ' + Math.abs(slope).toFixed(3) + '·(t − ' + t0Str + 'µs)';
      var symEq = 'iL1(t) = iL1(' + t0Str + 'µs) + [' + symSlope + ']·(t − t0)';
      var buckMagEq = '';
      if (!isBoost) {
        var m0 = -i0;
        var mSlope = -slope;
        buckMagEq = '|iL1(t)| = ' + m0.toFixed(2) + ' ' + (mSlope >= 0 ? '+' : '−') + ' ' + Math.abs(mSlope).toFixed(3) + '·(t − ' + t0Str + 'µs)';
      }
      segs.push({
        stage: stage,
        tag: tag,
        tStartUs: t0Us,
        tEndUs: t1Us,
        durNs: (t1Us - t0Us) * 1e3,
        iStart: i0,
        iEnd: i1,
        vL: vLVal,
        slopeApUs: slope,
        symEq: symEq,
        numEq: numEq,
        buckMagEq: buckMagEq,
        isDeadTime: !!isDt,
        note: noteText || ''
      });
    }

    function pushDeadTime(labelPrefix, t0Us, t1Us, zi, isDtA) {
      var durUs = t1Us - t0Us;
      var tSlewUs = clamp(zi.tSlew * 1e6, 0, durUs);
      var tMidUs = t0Us + tSlewUs;
      var hiClamp = zi.vClampHi;
      var loClamp = zi.vClampLo;
      var clampedHi = zi.clampedAt !== null && Math.abs(zi.clampedAt - hiClamp) < 0.2;
      var clampedLo = zi.clampedAt !== null && Math.abs(zi.clampedAt - loClamp) < 0.2;

      if (tSlewUs <= 1e-4) {
        // Immediately clamped by outgoing switch body diode
        var vCl = clampedHi ? (vCapL - hiClamp) : (vCapL - loClamp);
        var dName = clampedHi ? 'QH1' : 'QL1';
        var dirTxt = vCl >= 0 ? '电流随正压升高' : '电流随负压下降';
        if (!isBoost && vCl > 0) dirTxt = 'vL1 已翻正，|iL1| 立即下降';
        if (isBoost && vCl < 0) dirTxt = 'vL1 已翻负，iL1 立即下降';
        pushSeg(
          labelPrefix,
          dName + ' 体二极管续流 (全死区)',
          t0Us, t1Us, vCl, true, dirTxt
        );
      } else {
        // Slew interval (L-Coss resonance)
        var i0s = sampleAtUs(t0Us);
        var iMs = sampleAtUs(tMidUs);
        var vMidAvg = avgArr(zi.vTrace.slice(0, Math.max(2, Math.round(zi.vTrace.length * (tSlewUs / Math.max(durUs, 1e-6))))));
        var vLSlew = vCapL - vMidAvg;
        var slSlew = (iMs - i0s) / Math.max(tSlewUs, 1e-5);
        segs.push({
          stage: labelPrefix + 'a',
          tag: '死区谐振换流 (L–Coss)',
          tStartUs: t0Us,
          tEndUs: tMidUs,
          durNs: tSlewUs * 1e3,
          iStart: i0s,
          iEnd: iMs,
          vL: vLSlew,
          slopeApUs: slSlew,
          symEq: 'vL1(t) = VL − vSW(t),  Cleg·dvSW/dt = iL1(t),  L·diL1/dt = vL1(t)',
          numEq: 'iL1(t) ≈ ' + i0s.toFixed(2) + ' ' + (slSlew >= 0 ? '+' : '−') + ' ' + Math.abs(slSlew).toFixed(3) + '·(t − ' + t0Us.toFixed(3) + 'µs)  (vSW 谐振跃变)',
          buckMagEq: !isBoost ? ('|iL1(t)| ≈ ' + (-i0s).toFixed(2) + ' ' + (-slSlew >= 0 ? '+' : '−') + ' ' + Math.abs(slSlew).toFixed(3) + '·(t − ' + t0Us.toFixed(3) + 'µs)') : '',
          isDeadTime: true,
          note: isDtA ? 'QL1 关断后结电容充电上升' : 'QH1 关断后结电容放电下降'
        });

        // Diode clamp interval after slew completes
        if (durUs - tSlewUs > 1e-4) {
          var vCl2 = clampedHi ? (vCapL - hiClamp) : (clampedLo ? (vCapL - loClamp) : (vCapL - zi.vTrace[zi.vTrace.length - 1]));
          var dName2 = clampedHi ? 'QH1' : (clampedLo ? 'QL1' : '未完全钳位');
          var note2 = clampedHi ? 'QH1 体二极管导通，vL1<0，iL1 立即下降' : 'QL1 体二极管导通，vL1>0，iL1 立即升高';
          if (!isBoost && clampedLo) note2 = 'QL1 体二极管导通，vL1 已翻正，输出 |iL1| 立即下降';
          if (!isBoost && clampedHi) note2 = 'QH1 体二极管导通，vL1<0，输出 |iL1| 继续上升';
          pushSeg(
            labelPrefix + 'b',
            dName2 + ' 体二极管钳位续流',
            tMidUs, t1Us, vCl2, true, note2
          );
        }
      }
    }

    if (isBoost) {
      var t1 = tOnL_us;
      var t2 = t1 + td_us;
      var t3 = Ts_us - td_us;
      pushSeg('①', 'QL1 主管导通 (Boost 励磁储能)', 0, t1, vCapL, false, 'vSW=0V，vL1=+VCL>0，iL1 线性上升');
      pushDeadTime('②', t1, t2, zvs.qh, true);
      pushSeg('③', 'QH1 同步导通 (Boost 释放能量)', t2, t3, vCapL - vCapH, false, 'vSW=VCH，vL1=VCL−VCH<0，iL1 线性下降');
      pushDeadTime('④', t3, Ts_us, zvs.ql, false);
    } else {
      var b1 = tOnH_us;
      var b2 = b1 + td_us;
      var b3 = Ts_us - td_us;
      pushSeg('①', 'QH1 主管导通 (Buck 励磁传能)', 0, b1, vCapL - vCapH, false, 'vSW=VCH，vL1=VCL−VCH<0，输出 |iL1| 线性升高');
      pushDeadTime('②', b1, b2, zvs.ql, false);
      pushSeg('③', 'QL1 同步导通 (Buck 续流释能)', b2, b3, vCapL, false, 'vSW=0V，vL1=+VCL>0，输出 |iL1| 线性下降');
      pushDeadTime('④', b3, Ts_us, zvs.qh, true);
    }

    return segs;
  }

  function wrap360(deg) {
    var d = deg % 360;
    return d < 0 ? d + 360 : d;
  }

  function resolvePhaseLayout(params, nPhasesTotal, nActive) {
    var mag = (params && params.mag) || {};
    var indStruct = (mag.indStruct === 'dual_2in1' && nPhasesTotal >= 2) ? 'dual_2in1' : 'discrete';
    var is2in1 = indStruct === 'dual_2in1';
    var coupledType = mag.coupledType || 'inverse_ee';
    if (coupledType !== 'inverse_ee' && coupledType !== 'inverse_ui' && coupledType !== 'direct_ee') {
      coupledType = 'inverse_ee';
    }
    var couplingPolSign = coupledType === 'direct_ee' ? 1 : -1;
    var couplingK = is2in1 ? clamp((typeof mag.couplingK === 'number' && isFinite(mag.couplingK)) ? mag.couplingK : 0.45, 0, 0.85) : 0;
    var L = Math.max((params && params.L) || 4.7e-6, 1e-7);
    var M = is2in1 ? (couplingPolSign * couplingK * L) : 0;
    var pairMode = mag.pairMode || (nPhasesTotal === 3 ? 'tri_120' : 'anti_180');
    var customDeg = wrap360((typeof mag.pairPhaseDeg === 'number' && isFinite(mag.pairPhaseDeg)) ? mag.pairPhaseDeg : 180);

    var phaseDegs = new Array(nPhasesTotal);
    var partnerOf = new Array(nPhasesTotal);
    for (var i = 0; i < nPhasesTotal; i++) {
      phaseDegs[i] = (360 * i) / Math.max(nActive, 1);
      partnerOf[i] = -1;
    }

    var allPairs = [];
    var pairDeltaDeg = (360 / Math.max(nActive, 1));

    if (is2in1) {
      if (nPhasesTotal === 2) {
        pairDeltaDeg = (pairMode === 'custom') ? customDeg : 180;
        phaseDegs = [0, pairDeltaDeg];
        allPairs = [[0, 1]];
      } else if (nPhasesTotal === 3) {
        pairDeltaDeg = (pairMode === 'custom') ? customDeg : 120;
        phaseDegs = [0, pairDeltaDeg, 240];
        allPairs = [[0, 1]];
      } else {
        // nPhasesTotal === 4
        if (pairMode === 'adj_90') {
          pairDeltaDeg = 90;
          phaseDegs = [0, 90, 180, 270];
          allPairs = [[0, 1], [2, 3]];
        } else if (pairMode === 'custom') {
          pairDeltaDeg = customDeg;
          phaseDegs = [0, customDeg, 180, wrap360(180 + customDeg)];
          allPairs = [[0, 1], [2, 3]];
        } else {
          // anti_180 (recommended): (Ph1+Ph3) & (Ph2+Ph4)
          pairDeltaDeg = 180;
          phaseDegs = [0, 90, 180, 270];
          allPairs = [[0, 2], [1, 3]];
        }
      }

      // If phase-shedding reduced nActive below nPhasesTotal, keep active pair angles clean
      if (nActive < nPhasesTotal) {
        for (i = 0; i < nActive; i++) phaseDegs[i] = (360 * i) / Math.max(nActive, 1);
        if (nActive === 2 && allPairs.length) {
          phaseDegs[0] = 0;
          phaseDegs[1] = (pairMode === 'custom') ? customDeg : 180;
          pairDeltaDeg = phaseDegs[1];
          allPairs = [[0, 1]];
        }
      }
    }

    var activePairs = [];
    for (i = 0; i < allPairs.length; i++) {
      var pA = allPairs[i][0], pB = allPairs[i][1];
      if (pA < nActive && pB < nActive) {
        activePairs.push([pA, pB]);
        partnerOf[pA] = pB;
        partnerOf[pB] = pA;
      }
    }
    var pairedCount = activePairs.length * 2;
    var nStandalone = Math.max(nActive - pairedCount, 0);

    var summaryParts = [];
    for (i = 0; i < activePairs.length; i++) {
      var a = activePairs[i][0], b = activePairs[i][1];
      summaryParts.push('磁芯' + (i + 1) + ': Ph' + (a + 1) + '(' + Math.round(phaseDegs[a]) + '°)+Ph' + (b + 1) + '(' + Math.round(phaseDegs[b]) + '°)');
    }
    if (nStandalone > 0) {
      for (i = 0; i < nActive; i++) {
        if (partnerOf[i] < 0) summaryParts.push('独立: Ph' + (i + 1) + '(' + Math.round(phaseDegs[i]) + '°)');
      }
    }

    return {
      indStruct: indStruct,
      is2in1: is2in1,
      coupledType: coupledType,
      couplingPolSign: couplingPolSign,
      couplingK: couplingK,
      M: M,
      pairMode: pairMode,
      pairDeltaDeg: pairDeltaDeg,
      phaseDegs: phaseDegs,
      pairs: activePairs,
      partnerOf: partnerOf,
      nPairs: activePairs.length,
      nStandalone: nStandalone,
      pairSummaryText: summaryParts.join(' | ')
    };
  }

  function buildCoupledPiecewiseSegments(isBoost, vCapL, vCapH, L, M, Ts, td, dGateH, dGateL, partnerShiftFrac, vLPh0, vLPhP, iLPh0, N) {
    var segs = [];
    var Ts_us = Ts * 1e6;
    var td_us = td * 1e6;
    var tOnL_us = dGateL * Ts_us;
    var tOnH_us = dGateH * Ts_us;
    var det = L * L - M * M;

    var baseMarks = isBoost
      ? [0, tOnL_us, tOnL_us + td_us, Ts_us - td_us, Ts_us]
      : [0, tOnH_us, tOnH_us + td_us, Ts_us - td_us, Ts_us];
    var shiftUs = wrap01(partnerShiftFrac) * Ts_us;
    var marks = baseMarks.slice();
    for (var i = 0; i < baseMarks.length; i++) {
      var mSh = (baseMarks[i] + shiftUs) % Ts_us;
      marks.push(mSh);
    }
    marks.sort(function (a, b) { return a - b; });
    var uniq = [marks[0]];
    for (i = 1; i < marks.length; i++) {
      if (marks[i] - uniq[uniq.length - 1] > 0.004) uniq.push(marks[i]);
    }
    if (Ts_us - uniq[uniq.length - 1] > 0.004) uniq.push(Ts_us);
    else uniq[uniq.length - 1] = Ts_us;

    function avgRange(arr, t0Us, t1Us) {
      var i0 = Math.max(0, Math.min(N - 1, Math.floor((t0Us / Ts_us) * N)));
      var i1 = Math.max(i0 + 1, Math.min(N, Math.ceil((t1Us / Ts_us) * N)));
      var sum = 0, cnt = 0;
      for (var k = i0; k < i1; k++) { sum += arr[k % N]; cnt++; }
      return cnt ? (sum / cnt) : arr[i0];
    }
    function sampleI(tUs) {
      var frac = clamp(tUs / Ts_us, 0, 0.999999);
      var fIdx = frac * N;
      var i0 = Math.floor(fIdx) % N;
      var i1 = (i0 + 1) % N;
      var a = fIdx - Math.floor(fIdx);
      return iLPh0[i0] * (1 - a) + iLPh0[i1] * a;
    }

    var roman = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
    for (i = 0; i < uniq.length - 1; i++) {
      var t0 = uniq[i], t1 = uniq[i + 1];
      var durNs = (t1 - t0) * 1e3;
      var vLa = avgRange(vLPh0, t0, t1);
      var vLb = avgRange(vLPhP, t0, t1);
      var slope = ((L * vLa - M * vLb) / Math.max(det, 1e-18)) * 1e-6; // A/us
      var i0 = sampleI(t0);
      var i1 = sampleI(t1);
      var isDt = durNs <= td_us * 1e3 + 6;
      var sgn = slope >= 0 ? '+' : '−';
      var stg = roman[i] || ('S' + (i + 1));
      var tag = isDt ? '耦合换流/死区区间' : ('耦合区间 (vLa=' + vLa.toFixed(1) + 'V, vLp=' + vLb.toFixed(1) + 'V)');
      segs.push({
        stage: stg,
        tag: tag,
        tStartUs: t0,
        tEndUs: t1,
        durNs: durNs,
        iStart: i0,
        iEnd: i1,
        vL: vLa,
        slopeApUs: slope,
        symEq: 'diL1/dt = (Ls·vL1 − M·vLp) / (Ls² − M²)',
        numEq: 'iL1(t) = ' + i0.toFixed(2) + ' ' + sgn + ' ' + Math.abs(slope).toFixed(3) + '·(t − ' + t0.toFixed(3) + 'µs)',
        buckMagEq: !isBoost ? ('|iL1(t)| = ' + (-i0).toFixed(2) + ' ' + (-slope >= 0 ? '+' : '−') + ' ' + Math.abs(slope).toFixed(3) + '·(t − ' + t0.toFixed(3) + 'µs)') : '',
        isDeadTime: isDt,
        note: '互感电压耦合作用 (vLp=' + (vLb >= 0 ? '+' : '') + vLb.toFixed(1) + 'V)'
      });
    }
    return segs;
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

    var layout = resolvePhaseLayout(params, nPhasesTotal, nActive);
    var is2in1 = layout.is2in1;
    var M = layout.M;
    var hasCoupling0 = is2in1 && layout.partnerOf[0] >= 0 && Math.abs(M) > 1e-12;
    var detLM = L * L - M * M;
    var zvsL = hasCoupling0 ? Math.max(L * (1 - layout.couplingK * layout.couplingK), 1e-7) : L;
    var zvsParams = hasCoupling0 ? Object.assign({}, params, { L: zvsL }) : params;
    var p0ShiftFrac = hasCoupling0 ? wrap01((layout.phaseDegs[layout.partnerOf[0]] - layout.phaseDegs[0]) / 360) : 0;

    // Terminal-to-capacitor line resistances (both positive & negative rails)
    var li = params.lineImp || {};
    var rLvPos = Math.max(li.rLvPos || 0, 0);
    var rLvNeg = Math.max(li.rLvNeg || 0, 0);
    var rHvPos = Math.max(li.rHvPos || 0, 0);
    var rHvNeg = Math.max(li.rHvNeg || 0, 0);

    var rLineL = rLvPos + rLvNeg;
    var rLineH = rHvPos + rHvNeg;

    var iLTotDc = dirSign * (pOut / vL);
    var iHTotDc = dirSign * (pOut / vH);
    var iLPhDc = iLTotDc / nActive;

    var vDropLineL = iLTotDc * rLineL;
    var vDropLineH = iHTotDc * rLineH;
    var vCapL = clamp(vL - vDropLineL, 1.0, vH * 0.96);
    var vCapH = Math.max(vH + vDropLineH, vCapL + 0.5);

    var dutyEff = clamp(vCapL / vCapH, 0.05, 0.95);
    var temps = getThermalTemps(params);
    var effH = DABPhys.getEffectiveDevice(params.qhDev, params.nParH);
    var effL = DABPhys.getEffectiveDevice(params.qlDev, params.nParL);

    var N = 720;
    var dtSample = Ts / N;
    var dtFrac = Math.min(deltaD, 0.14);

    function interpTrace(tr, frac) {
      var idxF = clamp(frac, 0, 1) * (tr.length - 1);
      var i0 = Math.floor(idxF);
      var i1 = Math.min(i0 + 1, tr.length - 1);
      var a = idxF - i0;
      return tr[i0] * (1 - a) + tr[i1] * a;
    }

    // 4-iteration self-consistent periodic volt-second balance including dead-time clamping
    var dGateH = clamp(dutyEff - (isBoost ? 1.5 : 0.2) * dtFrac, 0.015, 0.985 - 2 * dtFrac);
    var dGateL = 1 - 2 * dtFrac - dGateH;
    var deltaILApprox = (vCapL * (1 - dutyEff)) / (L * fs);
    var iOffL = iLPhDc + 0.5 * deltaILApprox;
    var iOffH = iLPhDc - 0.5 * deltaILApprox;

    var vSwProto = new Float64Array(N);
    var vLProto = new Float64Array(N);
    var iLProto = new Float64Array(N);
    var rawInt = new Float64Array(N);
    var zvs = null;

    function fillProtoVsw(dH, dL, zInfo) {
      var trA = zInfo.qh.vTrace;
      var trB = zInfo.ql.vTrace;
      for (var k = 0; k < N; k++) {
        var tLoc = (k + 0.5) / N;
        if (isBoost) {
          if (tLoc < dL) vSwProto[k] = 0;
          else if (tLoc < dL + dtFrac) vSwProto[k] = interpTrace(trA, (tLoc - dL) / Math.max(dtFrac, 1e-9));
          else if (tLoc < 1.0 - dtFrac) vSwProto[k] = vCapH;
          else vSwProto[k] = interpTrace(trB, (tLoc - (1.0 - dtFrac)) / Math.max(dtFrac, 1e-9));
        } else {
          if (tLoc < dH) vSwProto[k] = vCapH;
          else if (tLoc < dH + dtFrac) vSwProto[k] = interpTrace(trB, (tLoc - dH) / Math.max(dtFrac, 1e-9));
          else if (tLoc < 1.0 - dtFrac) vSwProto[k] = 0;
          else vSwProto[k] = interpTrace(trA, (tLoc - (1.0 - dtFrac)) / Math.max(dtFrac, 1e-9));
        }
      }
    }

    for (var it = 0; it < 4; it++) {
      dGateL = Math.max(0.01, 1 - 2 * dtFrac - dGateH);
      zvs = evaluateHalfBridgeZvs(zvsParams, effH, effL, iOffL, iOffH, vCapL, vCapH);
      var vSwDtA = avgArr(zvs.qh.vTrace);
      var vSwDtB = avgArr(zvs.ql.vTrace);
      var vSwMean = dGateH * vCapH + dtFrac * (vSwDtA + vSwDtB);
      var dErr = (vCapL - vSwMean) / Math.max(vCapH, 1);
      dGateH = clamp(dGateH + dErr, 0.015, 0.985 - 2 * dtFrac);
      dGateL = Math.max(0.01, 1 - 2 * dtFrac - dGateH);

      fillProtoVsw(dGateH, dGateL, zvs);
      var vMean = 0;
      for (var k = 0; k < N; k++) {
        vLProto[k] = vCapL - vSwProto[k];
        vMean += vLProto[k];
      }
      vMean /= N;
      rawInt[0] = 0;
      var rawMean = 0;
      for (k = 1; k < N; k++) {
        var vPrev = vLProto[k - 1] - vMean;
        var vCur = vLProto[k] - vMean;
        var didtPrev, didtCur;
        if (hasCoupling0) {
          var kpPrev = Math.round(wrap01((k - 1) / N - p0ShiftFrac) * N) % N;
          var kpCur = Math.round(wrap01(k / N - p0ShiftFrac) * N) % N;
          var vLbPrev = vLProto[kpPrev] - vMean;
          var vLbCur = vLProto[kpCur] - vMean;
          didtPrev = (L * vPrev - M * vLbPrev) / detLM;
          didtCur = (L * vCur - M * vLbCur) / detLM;
        } else {
          didtPrev = vPrev / L;
          didtCur = vCur / L;
        }
        rawInt[k] = rawInt[k - 1] + 0.5 * (didtPrev + didtCur) * dtSample;
        rawMean += rawInt[k];
      }
      rawMean /= N;
      for (k = 0; k < N; k++) {
        iLProto[k] = rawInt[k] - rawMean + iLPhDc;
      }

      var idxDtA = isBoost ? Math.min(Math.floor(dGateL * N), N - 1) : Math.min(Math.floor((1.0 - dtFrac) * N), N - 1);
      var idxDtB = isBoost ? Math.min(Math.floor((1.0 - dtFrac) * N), N - 1) : Math.min(Math.floor(dGateH * N), N - 1);
      iOffL = iLProto[idxDtA];
      iOffH = iLProto[idxDtB];
    }

    // Final exact periodic waveform using converged dGateH, dGateL & zvs
    zvs = evaluateHalfBridgeZvs(zvsParams, effH, effL, iOffL, iOffH, vCapL, vCapH);
    fillProtoVsw(dGateH, dGateL, zvs);
    var vLMeanFinal = 0;
    for (var jf = 0; jf < N; jf++) {
      vLProto[jf] = vCapL - vSwProto[jf];
      vLMeanFinal += vLProto[jf];
    }
    vLMeanFinal /= N;
    // Remove only tiny numerical residual so iL(Ts) === iL(0)
    rawInt[0] = 0;
    var meanRawF = 0;
    for (jf = 1; jf < N; jf++) {
      var vp = vLProto[jf - 1] - vLMeanFinal;
      var vc = vLProto[jf] - vLMeanFinal;
      var dpF, dcF;
      if (hasCoupling0) {
        var kpPF = Math.round(wrap01((jf - 1) / N - p0ShiftFrac) * N) % N;
        var kpCF = Math.round(wrap01(jf / N - p0ShiftFrac) * N) % N;
        dpF = (L * vp - M * (vLProto[kpPF] - vLMeanFinal)) / detLM;
        dcF = (L * vc - M * (vLProto[kpCF] - vLMeanFinal)) / detLM;
      } else {
        dpF = vp / L;
        dcF = vc / L;
      }
      rawInt[jf] = rawInt[jf - 1] + 0.5 * (dpF + dcF) * dtSample;
      meanRawF += rawInt[jf];
    }
    meanRawF /= N;
    var iMin = Infinity, iMax = -Infinity;
    for (jf = 0; jf < N; jf++) {
      var valI = rawInt[jf] - meanRawF + iLPhDc;
      iLProto[jf] = valI;
      if (valI < iMin) iMin = valI;
      if (valI > iMax) iMax = valI;
    }
    var deltaILPh = iMax - iMin;

    var idxStartA = isBoost ? Math.min(Math.floor(dGateL * N), N - 1) : Math.min(Math.floor((1.0 - dtFrac) * N), N - 1);
    var idxEndA = isBoost ? Math.min(Math.floor((dGateL + dtFrac) * N), N - 1) : (N - 1);
    var idxStartB = isBoost ? Math.min(Math.floor((1.0 - dtFrac) * N), N - 1) : Math.min(Math.floor(dGateH * N), N - 1);
    var idxEndB = isBoost ? (N - 1) : Math.min(Math.floor((dGateH + dtFrac) * N), N - 1);

    var iTurnOffL = iLProto[idxStartA];
    var iTurnOnH = iLProto[idxEndA];
    var iTurnOffH = iLProto[idxStartB];
    var iTurnOnL = iLProto[idxEndB];

    // Precompute phase-1 prototype gate flags & currents
    var protoGsH = new Uint8Array(N);
    var protoGsL = new Uint8Array(N);
    var protoStH = new Uint8Array(N);
    var protoStL = new Uint8Array(N);
    var protoIQH = new Float64Array(N);
    var protoIQL = new Float64Array(N);
    var protoIDh = new Float64Array(N);
    var protoIDl = new Float64Array(N);
    var protoIUp = new Float64Array(N);
    var protoIDn = new Float64Array(N);

    for (jf = 0; jf < N; jf++) {
      var tLocP = (jf + 0.5) / N;
      var onHP = false, onLP = false, inAP = false, inBP = false;
      if (isBoost) {
        if (tLocP < dGateL) onLP = true;
        else if (tLocP < dGateL + dtFrac) inAP = true;
        else if (tLocP < 1.0 - dtFrac) onHP = true;
        else inBP = true;
      } else {
        if (tLocP < dGateH) onHP = true;
        else if (tLocP < dGateH + dtFrac) inBP = true;
        else if (tLocP < 1.0 - dtFrac) onLP = true;
        else inAP = true;
      }

      var iCurP = iLProto[jf];
      var vSwP = vSwProto[jf];
      var cHP = STATE_CODES.OFF_BLOCK, cLP = STATE_CODES.OFF_BLOCK;
      var iQhP = 0, iQlP = 0, iDhP = 0, iDlP = 0, iUpP = 0, iDnP = 0;

      if (onHP) {
        iQhP = -iCurP;
        iUpP = iCurP;
        cHP = Math.abs(iCurP) < 0.25 ? STATE_CODES.ON_ZERO : (iQhP >= 0 ? STATE_CODES.FWD_ON : STATE_CODES.REV_SYNC);
      } else if (onLP) {
        iQlP = iCurP;
        iDnP = iCurP;
        cLP = Math.abs(iCurP) < 0.25 ? STATE_CODES.ON_ZERO : (iQlP >= 0 ? STATE_CODES.FWD_ON : STATE_CODES.REV_SYNC);
      } else if (inAP) {
        if (iCurP > 0.05 && vSwP >= vCapH - 0.1) {
          cHP = STATE_CODES.BODY_DIODE;
          iDhP = iCurP;
          iUpP = iCurP;
        } else if (iCurP <= -0.05 && vSwP <= 0.1) {
          cLP = STATE_CODES.BODY_DIODE;
          iDlP = -iCurP;
          iDnP = iCurP;
        }
      } else if (inBP) {
        if (iCurP < -0.05 && vSwP <= 0.1) {
          cLP = STATE_CODES.BODY_DIODE;
          iDlP = -iCurP;
          iDnP = iCurP;
        } else if (iCurP >= 0.05 && vSwP >= vCapH - 0.1) {
          cHP = STATE_CODES.BODY_DIODE;
          iDhP = iCurP;
          iUpP = iCurP;
        }
      }

      protoGsH[jf] = onHP ? 1 : 0;
      protoGsL[jf] = onLP ? 1 : 0;
      protoStH[jf] = cHP;
      protoStL[jf] = cLP;
      protoIQH[jf] = iQhP;
      protoIQL[jf] = iQlP;
      protoIDh[jf] = iDhP;
      protoIDl[jf] = iDlP;
      protoIUp[jf] = iUpP;
      protoIDn[jf] = iDnP;
    }

    var rShuntUnit = Math.max(params.rShuntUnit || params.rShunt || 0.0003, 1e-6);
    var rShuntNpar = clamp(Math.round(params.rShuntNpar || 1), 1, 6);
    var rShunt = rShuntUnit / rShuntNpar;

    var tauArr = new Array(N);
    var iPh = [], vSwPh = [], vLPh = [], vSensePh = [];
    var gsHPh = [], gsLPh = [], stateHPh = [], stateLPh = [];
    var iQHPh = [], iQLPh = [], iDhPh = [], iDlPh = [], iUpPh = [], iDnPh = [];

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
    var iPortLArr = new Float64Array(N);
    var iPortHArr = new Float64Array(N);
    var vRippleLArr = new Float64Array(N);
    var vRippleHArr = new Float64Array(N);
    var dBdtInd = new Float64Array(N);

    var mag = params.mag || {};
    var ae = Math.max(mag.ae || 201e-6, 1e-6);
    var turns = Math.max(mag.turns || 5, 1);

    var sumSqIL = 0, sumSqQhCh = 0, sumSqQlCh = 0;
    var sumQhDiode = 0, sumQhDiodeSq = 0;
    var sumQlDiode = 0, sumQlDiodeSq = 0;

    // Pass 1: fill phase-shifted voltages & gate flags using layout.phaseDegs
    for (var ph = 0; ph < nPhasesTotal; ph++) {
      if (ph >= nActive) {
        for (var jIdle = 0; jIdle < N; jIdle++) {
          vSwPh[ph][jIdle] = vCapL;
          vLPh[ph][jIdle] = 0;
        }
        continue;
      }
      var phi = wrap01(layout.phaseDegs[ph] / 360);
      for (var jV = 0; jV < N; jV++) {
        var idxV = (ph === 0 && phi < 1e-9) ? jV : (Math.round(wrap01(jV / N - phi) * N) % N);
        vSwPh[ph][jV] = vSwProto[idxV];
        vLPh[ph][jV] = vLProto[idxV];
        gsHPh[ph][jV] = protoGsH[idxV];
        gsLPh[ph][jV] = protoGsL[idxV];
      }
    }

    // Pass 2: exact per-phase inductor current (2x2 coupled integration when paired & |M| > 0)
    for (ph = 0; ph < nPhasesTotal; ph++) {
      if (ph >= nActive) continue;
      var partnerPh = layout.partnerOf[ph];
      if (is2in1 && partnerPh >= 0 && Math.abs(M) > 1e-12) {
        var vA = vLPh[ph];
        var vB = vLPh[partnerPh];
        var tmpI = new Float64Array(N);
        tmpI[0] = 0;
        var meanTmp = 0;
        for (var ji = 1; ji < N; ji++) {
          var vAp = vA[ji - 1] - vLMeanFinal, vAc = vA[ji] - vLMeanFinal;
          var vBp = vB[ji - 1] - vLMeanFinal, vBc = vB[ji] - vLMeanFinal;
          var di0 = (L * vAp - M * vBp) / detLM;
          var di1 = (L * vAc - M * vBc) / detLM;
          tmpI[ji] = tmpI[ji - 1] + 0.5 * (di0 + di1) * dtSample;
          meanTmp += tmpI[ji];
        }
        meanTmp /= N;
        for (ji = 0; ji < N; ji++) iPh[ph][ji] = tmpI[ji] - meanTmp + iLPhDc;
      } else {
        var phiI = wrap01(layout.phaseDegs[ph] / 360);
        for (ji = 0; ji < N; ji++) {
          var idxI = (ph === 0 && phiI < 1e-9) ? ji : (Math.round(wrap01(ji / N - phiI) * N) % N);
          iPh[ph][ji] = iLProto[idxI];
        }
      }
    }

    // Pass 3: derive device currents, states, totals & phase-0 RMS from exact iPh[ph]
    for (var j = 0; j < N; j++) {
      var tau = j / N;
      tauArr[j] = tau;
      var totL = 0, totH = 0;

      for (ph = 0; ph < nPhasesTotal; ph++) {
        if (ph >= nActive) {
          iPh[ph][j] = 0;
          vSensePh[ph][j] = 0;
          continue;
        }
        var iCur = iPh[ph][j];
        var vSw = vSwPh[ph][j];
        var vInd = vLPh[ph][j];
        var onH = gsHPh[ph][j] === 1;
        var onL = gsLPh[ph][j] === 1;
        var cH = STATE_CODES.OFF_BLOCK, cL = STATE_CODES.OFF_BLOCK;
        var iQh = 0, iQl = 0, iDh = 0, iDl = 0, iUp = 0, iDn = 0;

        if (onH) {
          iQh = -iCur;
          iUp = iCur;
          cH = Math.abs(iCur) < 0.25 ? STATE_CODES.ON_ZERO : (iQh >= 0 ? STATE_CODES.FWD_ON : STATE_CODES.REV_SYNC);
        } else if (onL) {
          iQl = iCur;
          iDn = iCur;
          cL = Math.abs(iCur) < 0.25 ? STATE_CODES.ON_ZERO : (iQl >= 0 ? STATE_CODES.FWD_ON : STATE_CODES.REV_SYNC);
        } else {
          // Dead time: identify conducting body diode from clamped node voltage
          if (iCur > 0.05 && vSw >= vCapH - 0.1) {
            cH = STATE_CODES.BODY_DIODE;
            iDh = iCur;
            iUp = iCur;
          } else if (iCur <= -0.05 && vSw <= 0.1) {
            cL = STATE_CODES.BODY_DIODE;
            iDl = -iCur;
            iDn = iCur;
          }
        }

        vSensePh[ph][j] = iCur * rShunt;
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
    }

    var cap = params.cap || {};
    var cLTot = Math.max((cap.cLUnit || 1000e-6) * (cap.cLCount || 6), 10e-6);
    var esrLTot = Math.max((cap.esrLUnit || 0.024) / Math.max(cap.cLCount || 6, 1), 1e-5);
    var cHTot = Math.max((cap.cHUnit || 680e-6) * (cap.cHCount || 6), 10e-6);
    var esrHTot = Math.max((cap.esrHUnit || 0.028) / Math.max(cap.cHCount || 6, 1), 1e-5);

    // Pure DC port boundary (electrolytic capacitors bypass switching ripple current)
    var iLTotMin = Infinity, iLTotMax = -Infinity;
    var sumSqCl = 0, sumSqCh = 0, sumSqLTot = 0, sumSqHTot = 0;

    for (j = 0; j < N; j++) {
      var iLAc = iLTotArr[j] - iLTotDc;
      var iHAc = iHTotArr[j] - (-iHTotDc);
      iClArr[j] = iLAc;
      iChArr[j] = iHAc;
      iPortLArr[j] = iLTotDc;
      iPortHArr[j] = iHTotDc;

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
    var iPortLRms = Math.abs(iLTotDc);
    var iPortHRms = Math.abs(iHTotDc);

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

    // Core flux density from actual inductor waveform (including 2-in-1 shared core)
    var sharedAeRatio = clamp((typeof mag.sharedAeRatio === 'number' && isFinite(mag.sharedAeRatio)) ? mag.sharedAeRatio : 1.60, 0.5, 3.0);
    var sharedVeRatio = clamp((typeof mag.sharedVeRatio === 'number' && isFinite(mag.sharedVeRatio)) ? mag.sharedVeRatio : 0.35, 0.15, 0.60);
    var aeSh = ae * sharedAeRatio;

    var deltaB = (L * deltaILPh) / (turns * ae);
    var bDc = (L * Math.abs(iLPhDc)) / (turns * ae);
    var bPkTot = (L * Math.max(Math.abs(iMax), Math.abs(iMin))) / (turns * ae);

    var deltaBLeg = deltaB, bDcLeg = bDc, bPkLeg = bPkTot;
    var deltaBSh = 0, bDcSh = 0, bPkSh = 0;
    var dBdtSh = null;

    if (is2in1 && layout.nPairs > 0) {
      var pair0A = layout.pairs[0][0], pair0B = layout.pairs[0][1];
      var iArrA = iPh[pair0A], iArrB = iPh[pair0B];
      var vArrA = vLPh[pair0A], vArrB = vLPh[pair0B];
      var bLegMin = Infinity, bLegMax = -Infinity, sumBLeg = 0;
      var bShMin = Infinity, bShMax = -Infinity, sumBSh = 0;
      dBdtSh = new Float64Array(N);
      for (j = 0; j < N; j++) {
        var phiA = (L * iArrA[j] + M * iArrB[j]) / turns;
        var phiB = (L * iArrB[j] + M * iArrA[j]) / turns;
        var bLegVal = phiA / ae;
        sumBLeg += bLegVal;
        if (bLegVal < bLegMin) bLegMin = bLegVal;
        if (bLegVal > bLegMax) bLegMax = bLegVal;

        var phiShVal, dBdtShVal;
        if (layout.coupledType === 'inverse_ui') {
          // Shared center core carries difference flux (DC cancels 100%!)
          var mAbs = Math.abs(M);
          phiShVal = (mAbs * (iArrA[j] - iArrB[j])) / turns;
          var jNext = (j + 1) % N;
          var dIdiff = ((iArrA[jNext] - iArrB[jNext]) - (iArrA[j] - iArrB[j])) / dtSample;
          dBdtShVal = (mAbs * dIdiff) / (turns * aeSh);
        } else if (layout.coupledType === 'direct_ee') {
          // Direct EE coupling: center leg carries difference flux (DC cancels!)
          phiShVal = phiA - phiB;
          dBdtShVal = (vArrA[j] - vArrB[j]) / (turns * aeSh);
        } else {
          // Inverse EE coupling: center leg carries sum flux (AC cancels at 180°, DC adds!)
          phiShVal = phiA + phiB;
          dBdtShVal = (vArrA[j] + vArrB[j]) / (turns * aeSh);
        }
        var bShVal = phiShVal / aeSh;
        dBdtSh[j] = dBdtShVal;
        sumBSh += bShVal;
        if (bShVal < bShMin) bShMin = bShVal;
        if (bShVal > bShMax) bShMax = bShVal;
      }
      bDcLeg = Math.abs(sumBLeg / N);
      deltaBLeg = bLegMax - bLegMin;
      bPkLeg = Math.max(Math.abs(bLegMax), Math.abs(bLegMin));
      bDcSh = Math.abs(sumBSh / N);
      deltaBSh = bShMax - bShMin;
      bPkSh = Math.max(Math.abs(bShMax), Math.abs(bShMin));
      // For main display, report winding leg AC/DC & worst-case peak across leg vs shared core
      deltaB = deltaBLeg;
      bDc = bDcLeg;
      bPkTot = Math.max(bPkLeg, bPkSh);
    }

    // Standalone piecewise expression segments over [0, Ts)
    var iL1Segments = hasCoupling0
      ? buildCoupledPiecewiseSegments(isBoost, vCapL, vCapH, L, M, Ts, td, dGateH, dGateL, p0ShiftFrac, vLPh[0], vLPh[layout.partnerOf[0]], iPh[0], N)
      : buildPiecewiseSegments(isBoost, vCapL, vCapH, L, Ts, td, dGateH, dGateL, zvs, iLProto, N);

    return {
      mode: isBoost ? 'boost' : 'buck',
      isBoost: isBoost,
      dirSign: dirSign,
      indStruct: layout.indStruct,
      is2in1: is2in1,
      coupledType: layout.coupledType,
      couplingK: layout.couplingK,
      couplingPolSign: layout.couplingPolSign,
      M: M,
      pairMode: layout.pairMode,
      pairDeltaDeg: layout.pairDeltaDeg,
      phaseDegs: layout.phaseDegs,
      pairs: layout.pairs,
      partnerOf: layout.partnerOf,
      nPairs: layout.nPairs,
      nStandalone: layout.nStandalone,
      pairSummaryText: layout.pairSummaryText,
      sharedAeRatio: sharedAeRatio,
      sharedVeRatio: sharedVeRatio,
      aeSh: aeSh,
      deltaBLeg: deltaBLeg,
      bDcLeg: bDcLeg,
      bPkLeg: bPkLeg,
      deltaBSh: deltaBSh,
      bDcSh: bDcSh,
      bPkSh: bPkSh,
      dBdtSh: dBdtSh,
      vL: vL,
      vH: vH,
      vCapL: vCapL,
      vCapH: vCapH,
      vDropLineL: vDropLineL,
      vDropLineH: vDropLineH,
      rLvPos: rLvPos,
      rLvNeg: rLvNeg,
      rHvPos: rHvPos,
      rHvNeg: rHvNeg,
      rLineL: rLineL,
      rLineH: rLineH,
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
      dutyH: dGateH,
      dutyL: dGateL,
      dutyEff: dutyEff,
      iLTotDc: iLTotDc,
      iHTotDc: iHTotDc,
      iLPhDc: iLPhDc,
      iLPhRms: iLPhRms,
      iQhChRms: iQhChRms,
      iQlChRms: iQlChRms,
      iLTotRms: iLTotRms,
      iHTotRms: iHTotRms,
      iPortLRms: iPortLRms,
      iPortHRms: iPortHRms,
      iTurnOffL: iTurnOffL,
      iTurnOnH: iTurnOnH,
      iTurnOffH: iTurnOffH,
      iTurnOnL: iTurnOnL,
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
      iPortLArr: iPortLArr,
      iPortHArr: iPortHArr,
      vRippleLArr: vRippleLArr,
      vRippleHArr: vRippleHArr,
      dBdtInd: dBdtInd,
      iL1Segments: iL1Segments
    };
  }

  function computeSingleSwitchLoss(effDev, tj, fs, vBus, iChRms, iOnAbs, iOffAbs, zvsInfo, td) {
    var rdsTj = effDev.rds25Eff * (1 + effDev.alphaT * (tj - 25));
    var pCond = iChRms * iChRms * rdsTj;

    var vRem = zvsInfo.vRem;
    var pOverlapOn = 0.5 * vRem * iOnAbs * effDev.tr * fs;
    var nlSelf = DABPhys.buildNonlinearCossModel(effDev.raw, effDev.nPar, vBus);
    var eOssVrem1 = nlSelf.eOss1(vRem);
    var pCossOn = effDev.nPar * eOssVrem1 * fs;

    var pQrr = 0;
    var qrrScale = 0;
    if (zvsInfo.compDiodeCond && vRem > 0.05 * vBus && effDev.qrrEff > 0) {
      qrrScale = clamp(Math.sqrt(Math.max(iOnAbs, 0.5) / 25), 0.35, 1.8);
      pQrr = effDev.qrrEff * qrrScale * vRem * fs;
    }
    var pOn = pOverlapOn + pCossOn + pQrr;

    // Snubbed turn-off: capacitor slows dv/dt so overlap reduced
    var pOff = 0.5 * vBus * iOffAbs * effDev.tf * fs * 0.28;

    // Dead-time body diode conduction (incoming ZVS clamping + outgoing if hard)
    var tDiodeIn = zvsInfo.tDiodeIncoming;
    var tDiodeOut = zvsInfo.tDiodeOutgoing;
    var tDiodeTot = tDiodeIn + tDiodeOut;
    var iDiode = tDiodeIn > 0 ? iOnAbs : (tDiodeOut > 0 ? iOffAbs : 0);
    var pDiode = (effDev.vf * iDiode + effDev.rdEff * iDiode * iDiode) * tDiodeTot * fs;

    var pGate = effDev.qgEff * effDev.vgs * fs;
    var total = pCond + pOn + pOff + pDiode + pGate;

    return {
      rdsTj: rdsTj,
      rds25_1: effDev.rds25_1,
      nPar: effDev.nPar,
      alphaT: effDev.alphaT,
      tj: tj,
      fs: fs,
      vBus: vBus,
      tr: effDev.tr,
      tf: effDev.tf,
      eOssVrem1: eOssVrem1,
      qrrEff: effDev.qrrEff,
      qrrScale: qrrScale,
      vf: effDev.vf,
      rdEff: effDev.rdEff,
      qgEff: effDev.qgEff,
      vgs: effDev.vgs,
      iChRms: iChRms,
      pCond: pCond,
      pOn: pOn,
      pOverlapOn: pOverlapOn,
      pCossOn: pCossOn,
      pQrr: pQrr,
      pOff: pOff,
      pDiode: pDiode,
      pGate: pGate,
      total: total,
      tDiodeIn: tDiodeIn,
      tDiodeOut: tDiodeOut,
      tDiodeTot: tDiodeTot,
      iDiode: iDiode,
      iOnAbs: iOnAbs,
      iOffAbs: iOffAbs,
      vRem: vRem,
      status: zvsInfo.status
    };
  }

  function computeLosses(cycle, params) {
    var fs = cycle.fs;
    var vBus = cycle.vCapH || cycle.vH;
    var nAct = cycle.nActive;
    var temps = cycle.temps;

    // For QH: turns ON after dead-time A (iTurnOnH), turns OFF at start of dead-time B (iTurnOffH)
    var qhPh = computeSingleSwitchLoss(
      cycle.effH, temps.tjH, fs, vBus,
      cycle.iQhChRms, Math.abs(cycle.iTurnOnH), Math.abs(cycle.iTurnOffH),
      cycle.zvs.qh, cycle.td
    );
    // For QL: turns ON after dead-time B (iTurnOnL), turns OFF at start of dead-time A (iTurnOffL)
    var qlPh = computeSingleSwitchLoss(
      cycle.effL, temps.tjL, fs, vBus,
      cycle.iQlChRms, Math.abs(cycle.iTurnOnL), Math.abs(cycle.iTurnOffL),
      cycle.zvs.ql, cycle.td
    );

    // Inductor core + winding copper per phase
    var mag = params.mag || {};
    var ae = Math.max(mag.ae || 201e-6, 1e-6);
    var ve = Math.max(mag.ve || 20500e-9, 1e-8);
    var le = Math.max(mag.le || 102e-3, 1e-3);
    var turns = Math.max(mag.turns || 5, 1);
    var kStein = Math.max(mag.k || 24.5, 0.1);
    var alpha = Math.max(mag.alpha || 1.42, 0.2);
    var beta = Math.max(mag.beta || 2.68, 0.5);
    var bsat = Math.max(mag.bsat || 0.41, 0.05);
    var matLabel = (mag.coreVendor || '') + ' ' + (mag.coreGrade || '');

    var tCoreInd = (params.thermalMode === 'coupled') ? temps.tInd : ((typeof mag.tcore === 'number' && isFinite(mag.tcore)) ? mag.tcore : 90);
    var coreTempEff = DABPhys.calcCoreTempEffects
      ? DABPhys.calcCoreTempEffects(mag.coreCat || 'ferrite', mag.coreGrade || '', bsat, tCoreInd)
      : { tCore: tCoreInd, fTemp: 1.0, bsatRef: bsat, bsatEff: bsat };

    var corePh = DABPhys.computeIgseCoreLoss(
      cycle.dBdtInd, cycle.deltaB, ae, ve, le, turns, kStein, alpha, beta, fs, coreTempEff.bsatEff, matLabel
    );
    corePh.pCore *= coreTempEff.fTemp;
    corePh.pGse *= coreTempEff.fTemp;
    corePh.tCore = coreTempEff.tCore;
    corePh.fTemp = coreTempEff.fTemp;
    corePh.bsatRef = coreTempEff.bsatRef;
    corePh.bsatEff = coreTempEff.bsatEff;
    corePh.bsat = coreTempEff.bsatEff;
    corePh.coreModelName = mag.coreModelName || '';
    corePh.bPkTot = cycle.bPkTot;
    corePh.bDc = cycle.bDc;
    corePh.satWarn = cycle.bPkTot > 0.85 * coreTempEff.bsatEff;
    corePh.satSevere = cycle.bPkTot > 0.96 * coreTempEff.bsatEff;

    // Dual-region iGSE core loss for 2-in-1 shared core
    var coreTotOverride = null;
    if (cycle.is2in1 && cycle.nPairs > 0 && cycle.dBdtSh) {
      var veLeg = ve * (1 - cycle.sharedVeRatio);
      var veSh = ve * cycle.sharedVeRatio;
      var legLossObj = DABPhys.computeIgseCoreLoss(
        cycle.dBdtInd, cycle.deltaBLeg, ae, veLeg, le, turns, kStein, alpha, beta, fs, coreTempEff.bsatEff, matLabel
      );
      var shLossObj = DABPhys.computeIgseCoreLoss(
        cycle.dBdtSh, cycle.deltaBSh, cycle.aeSh, veSh, le, turns, kStein, alpha, beta, fs, coreTempEff.bsatEff, matLabel
      );
      var pCoreLeg = legLossObj.pCore * coreTempEff.fTemp;
      var pCoreShared = shLossObj.pCore * coreTempEff.fTemp;
      var pCoreStandalone = corePh.pCore;
      coreTotOverride = cycle.nPairs * (2 * pCoreLeg + pCoreShared) + cycle.nStandalone * pCoreStandalone;
      corePh.is2in1 = true;
      corePh.nPairs = cycle.nPairs;
      corePh.nStandalone = cycle.nStandalone;
      corePh.pCoreLeg = pCoreLeg;
      corePh.pCoreShared = pCoreShared;
      corePh.pCoreStandalone = pCoreStandalone;
      corePh.veLeg = veLeg;
      corePh.veSh = veSh;
      corePh.aeSh = cycle.aeSh;
      corePh.bDcLeg = cycle.bDcLeg;
      corePh.deltaBLeg = cycle.deltaBLeg;
      corePh.bPkLeg = cycle.bPkLeg;
      corePh.bDcSh = cycle.bDcSh;
      corePh.deltaBSh = cycle.deltaBSh;
      corePh.bPkSh = cycle.bPkSh;
      corePh.coupledType = cycle.coupledType;
      corePh.couplingK = cycle.couplingK;
      corePh.M = cycle.M;
      corePh.pairDeltaDeg = cycle.pairDeltaDeg;
      corePh.pairSummaryText = cycle.pairSummaryText;
    } else {
      corePh.is2in1 = false;
    }

    var edgeAuto = mag.edgeAutoK2d !== false;
    var edgeLgVal = (typeof mag.edgeLg === 'number' && isFinite(mag.edgeLg)) ? mag.edgeLg : 1.2;
    var edgeNgVal = Math.max(Math.round(mag.edgeNg || 1), 1);
    var edgeDgapVal = (typeof mag.edgeDgap === 'number' && isFinite(mag.edgeDgap)) ? mag.edgeDgap : 1.8;
    var edgeK2d = (typeof mag.edgeFringe === 'number' && isFinite(mag.edgeFringe)) ? mag.edgeFringe : 1.35;
    if (edgeAuto && (mag.wireType === 'edge') && DABPhys.calcEdgeFringingK2D) {
      var k2dBb = DABPhys.calcEdgeFringingK2D({
        tMm: mag.edgeThick || 0.50,
        wMm: mag.edgeWidth || 12.0,
        layers: mag.edgeLayers || mag.layers || 1,
        eta: (typeof mag.edgeEta === 'number') ? mag.edgeEta : 0.80,
        lgMm: edgeLgVal,
        nGaps: edgeNgVal,
        dGapMm: edgeDgapVal,
        leMm: le * 1e3,
        coreCat: mag.coreCat || 'ferrite',
        f1: fs,
        tcu: temps.tInd
      });
      edgeK2d = k2dBb.k2d;
    }

    var copperPh = DABPhys.computeWindingCopper(cycle.iPh[0], {
      wireType: mag.wireType || 'flat',
      tcu: temps.tInd,
      scu: mag.scu || 12.0,
      lcu: mag.lcu || 0.42,
      dim: mag.dim || 0.50,
      layers: mag.layers || 1.5,
      edgeNpar: mag.edgeNpar || 1,
      edgeEta: (typeof mag.edgeEta === 'number') ? mag.edgeEta : 0.80,
      edgeFringe: edgeK2d,
      useDimForRound: true
    }, fs, 12);
    copperPh.edgeAutoK2d = edgeAuto;
    copperPh.edgeLg = edgeLgVal;
    copperPh.edgeNg = edgeNgVal;
    copperPh.edgeDgap = edgeDgapVal;

    var indLossPh = corePh.pCore + copperPh.pCu;

    // Current-sense shunt resistor after each inductor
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

    // Terminal-to-capacitor line impedance losses (positive + negative rails on LV & HV sides)
    var pLineLvPos = cycle.iPortLRms * cycle.iPortLRms * cycle.rLvPos;
    var pLineLvNeg = cycle.iPortLRms * cycle.iPortLRms * cycle.rLvNeg;
    var pLineL = pLineLvPos + pLineLvNeg;
    var pLineHvPos = cycle.iPortHRms * cycle.iPortHRms * cycle.rHvPos;
    var pLineHvNeg = cycle.iPortHRms * cycle.iPortHRms * cycle.rHvNeg;
    var pLineH = pLineHvPos + pLineHvNeg;
    var pLineTot = pLineL + pLineH;

    // Busbars / PCB traces (inside capacitor bank to bridge legs)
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
    var coreTot = (coreTotOverride !== null) ? coreTotOverride : (corePh.pCore * nAct);
    var copperTot = copperPh.pCu * nAct;
    var indTot = coreTot + copperTot;
    indLossPh = indTot / Math.max(nAct, 1);
    var capTot = pCapL + pCapH;

    var totalLoss = qhTot + qlTot + indTot + pShuntTot + capTot + pLineTot + pBusTot;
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
      pLineLvPos: pLineLvPos,
      pLineLvNeg: pLineLvNeg,
      pLineL: pLineL,
      pLineHvPos: pLineHvPos,
      pLineHvNeg: pLineHvNeg,
      pLineH: pLineH,
      pLineTot: pLineTot,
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
        lineImp: pLineTot,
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

  // On-demand Mathcad Calculation Sheet audit & instantaneous flux waveform for Bidirectional Interleaved Buck/Boost
  function buildCalcSheetAudit(sol, params) {
    if (!sol || !sol.cycle || !sol.losses || !params) return null;
    var cyc = sol.cycle;
    var los = sol.losses;
    var N = cyc.tau.length;
    var nAct = cyc.nActive;
    var mag = params.mag || {};
    var ae = Math.max(mag.ae || 201e-6, 1e-6);
    var ve = Math.max(mag.ve || 20500e-9, 1e-8);
    var le = Math.max(mag.le || 102e-3, 1e-3);
    var turns = Math.max(mag.turns || 5, 1);

    // 1. Instantaneous Phase-1 inductor flux density B(t) in mT
    var bWaveMt = new Float64Array(N);
    var sumVL = 0;
    for (var j = 0; j < N; j++) {
      bWaveMt[j] = ((cyc.L * cyc.iPh[0][j]) / (turns * ae)) * 1000;
      sumVL += cyc.vLPh[0][j];
    }
    var avgVL = sumVL / N;
    var closeErrI = Math.abs(cyc.iPh[0][N - 1] - cyc.iPh[0][0]);

    // 2. Eight Independent Physical Conservation & Sanity Audit Checks
    var checks = [];

    // Check 1: Inductor volt-second balance & periodic closure
    var vSecPct = (Math.abs(avgVL) / Math.max(cyc.vCapH, 1)) * 100;
    var closePct = (closeErrI / Math.max(cyc.deltaILPh, 0.5)) * 100;
    checks.push({
      id: 'bb_volt_sec',
      chapter: 3,
      title: '1. 电感伏秒平衡与周期闭合',
      formula: '⟨vL1⟩ ≈ 0 且 iL1(Ts) ≈ iL1(0)',
      detail: 'v̄L1=' + avgVL.toFixed(3) + ' V (' + vSecPct.toFixed(2) + '% VCH) · 周期首尾差=' + closeErrI.toFixed(3) + ' A (' + closePct.toFixed(2) + '% ΔIL)',
      status: (vSecPct < 1.5 && closePct < 3.0) ? 'PASS' : ((vSecPct < 4.0) ? 'WARN' : 'FAIL')
    });

    // Check 2: Interleaved multi-phase KCL current conservation
    var errSumPh = 0, errNodeL = 0, errNodeH = 0;
    for (j = 0; j < N; j++) {
      var sPh = 0;
      for (var ph = 0; ph < cyc.nPhasesTotal; ph++) sPh += cyc.iPh[ph][j];
      var eS = Math.abs(sPh - cyc.iLTotArr[j]);
      if (eS > errSumPh) errSumPh = eS;
      var eL = Math.abs(cyc.iLTotArr[j] - (cyc.iPortLArr[j] + cyc.iClArr[j]));
      if (eL > errNodeL) errNodeL = eL;
      var eH = Math.abs(cyc.iHTotArr[j] - (-cyc.iPortHArr[j] + cyc.iChArr[j]));
      if (eH > errNodeH) errNodeH = eH;
    }
    var maxKcl = Math.max(errSumPh, errNodeL, errNodeH);
    checks.push({
      id: 'bb_kcl',
      chapter: 3,
      title: '2. 多相交错 KCL 电流守恒',
      formula: '∑iLk = iL,tot = IL,dc + iCL , iH,tot = −IH,dc + iCH',
      detail: '最大逐点残差 = ' + maxKcl.toExponential(2) + ' A (相电流求和 / LV 电容节点 / HV 电容节点)',
      status: maxKcl < 1e-6 ? 'PASS' : (maxKcl < 1e-2 ? 'WARN' : 'FAIL')
    });

    // Check 3: DC port power balance & terminal-to-cap IR drop consistency
    var pLv = Math.abs(cyc.vL * cyc.iLTotDc);
    var pHv = Math.abs(cyc.vH * cyc.iHTotDc);
    var pErrPct = (Math.max(Math.abs(pLv - cyc.pOut), Math.abs(pHv - cyc.pOut)) / Math.max(cyc.pOut, 1)) * 100;
    var dropErrL = Math.abs((cyc.vL - cyc.vCapL) - cyc.vDropLineL);
    var dropErrH = Math.abs((cyc.vCapH - cyc.vH) - cyc.vDropLineH);
    checks.push({
      id: 'bb_dc_power',
      chapter: 2,
      title: '3. 直流端口功率与线阻压降闭合',
      formula: '|VL·IL,dc| = |VH·IH,dc| = Pout 且 VCL=VL−IL·RL',
      detail: 'PLV=' + pLv.toFixed(1) + 'W, PHV=' + pHv.toFixed(1) + 'W (偏差 ' + pErrPct.toFixed(3) + '%) · 线阻压降残差=' + Math.max(dropErrL, dropErrH).toExponential(1) + 'V',
      status: (pErrPct < 0.1 && Math.max(dropErrL, dropErrH) < 0.05) ? 'PASS' : 'WARN'
    });

    // Check 4: Analytical vs simulated ripple ΔIL & interleaved K_cancel
    var dEff = cyc.dutyEff;
    var dIlAna = (cyc.vCapL * (1 - dEff)) / Math.max(cyc.fs * cyc.L, 1e-12);
    var dIlErrPct = (Math.abs(cyc.deltaILPh - dIlAna) / Math.max(dIlAna, 0.1)) * 100;
    var mIdx = Math.floor(nAct * dEff);
    var kAna = ((nAct * dEff - mIdx) * (1 - (nAct * dEff - mIdx))) / Math.max(nAct * dEff * (1 - dEff), 1e-6);
    var kDiff = Math.abs(cyc.kCancel - kAna);
    checks.push({
      id: 'bb_ripple',
      chapter: 2,
      title: '4. 纹波解析式与交错抵消校验',
      formula: 'ΔIL,ph ≈ VCL(1−D)/(fs·L) · Kcancel(N,D)',
      detail: 'ΔIL 仿真 ' + cyc.deltaILPh.toFixed(2) + 'A vs 解析 ' + dIlAna.toFixed(2) + 'A (差 ' + dIlErrPct.toFixed(1) + '%，含死区) · K_cancel ' + cyc.kCancel.toFixed(3) + ' vs ' + kAna.toFixed(3),
      status: (dIlErrPct < 12 && kDiff < 0.12) ? 'PASS' : 'WARN'
    });

    // Check 5: Parseval harmonic energy conservation on inductor copper winding
    var cu = los.copperPh;
    var parsevalPct = 0;
    if (cu && cu.allHarmonics) {
      var eFreq = (cu.i0 || 0) * (cu.i0 || 0) + (cu.tailIrms || 0) * (cu.tailIrms || 0);
      for (var hi = 0; hi < cu.allHarmonics.length; hi++) {
        eFreq += cu.allHarmonics[hi].ihRms * cu.allHarmonics[hi].ihRms;
      }
      var eTime = cu.iRms * cu.iRms;
      parsevalPct = eTime > 1e-6 ? (Math.abs(eFreq - eTime) / eTime) * 100 : 0;
    }
    checks.push({
      id: 'bb_parseval',
      chapter: 6,
      title: '5. 帕塞瓦尔电感铜损谐波守恒',
      formula: 'I0² + ∑Ih,rms² + Itail² = IL,ph,rms²',
      detail: '频域/时域能量误差 = ' + parsevalPct.toFixed(3) + '% (I0=' + Math.abs(cu ? cu.i0 : 0).toFixed(2) + 'A, Irms=' + (cu ? cu.iRms : 0).toFixed(2) + 'A)',
      status: parsevalPct < 0.5 ? 'PASS' : (parsevalPct < 2.0 ? 'WARN' : 'FAIL')
    });

    // Check 6: Core geometry dimensional sanity Ve / (Ae * Le)
    var rhoV = ve / Math.max(ae * le, 1e-12);
    var dimBad = rhoV < 0.35 || rhoV > 2.8;
    var dimWarn = !dimBad && (rhoV < 0.65 || rhoV > 1.5);
    checks.push({
      id: 'bb_core_geo',
      chapter: 1,
      title: '6. 电感磁芯量纲防呆校验',
      formula: 'Ve / (Ae · Le) ∈ [0.65, 1.50]',
      detail: 'Ve=' + (ve * 1e9).toFixed(0) + 'mm³, Ae·Le=' + (ae * le * 1e9).toFixed(0) + 'mm³ ⇒ 比值 = ' + rhoV.toFixed(2) + (dimBad ? ' ⚠ 疑似单位错位!' : ''),
      status: dimBad ? 'FAIL' : (dimWarn ? 'WARN' : 'PASS')
    });

    // Check 7: Total loss ledger & efficiency closure
    var recLoss = los.qhTot + los.qlTot + los.coreTot + los.copperTot + los.pShuntTot + los.pCapL + los.pCapH + (los.pLineTot || 0) + los.pBusTot;
    var errLed = Math.abs(recLoss - los.totalLoss);
    var recEta = (cyc.pOut / Math.max(cyc.pOut + los.totalLoss, 1e-6)) * 100;
    var errEta = Math.abs(recEta - los.efficiency);
    checks.push({
      id: 'bb_ledger',
      chapter: 8,
      title: '7. 整机损耗总账与效率闭合',
      formula: '∑(各子项损耗) = Ploss,tot 且 η = Pout/(Pout+Ploss)',
      detail: '总账残差 = ' + errLed.toExponential(2) + ' W · 效率闭合残差 = ' + errEta.toExponential(2) + '%',
      status: (errLed < 0.02 && errEta < 0.01) ? 'PASS' : 'FAIL'
    });

    // Check 8: Physical stress & safety boundaries
    var vdsMin = Math.min(cyc.effH.vdsMax, cyc.effL.vdsMax);
    var vdsRatio = vdsMin / Math.max(cyc.vCapH, 1);
    var bsatEff = los.corePh.bsatEff || los.corePh.bsat || 0.41;
    var bUtilPct = (cyc.bPkTot / Math.max(bsatEff, 0.01)) * 100;
    var tjMax = Math.max(cyc.temps.tjH, cyc.temps.tjL, cyc.temps.tInd);
    var capMaxPct = Math.max(los.capLUtil, los.capHUtil) * 100;
    var hasNan = !isFinite(los.totalLoss) || !isFinite(cyc.deltaILPh);
    var issues = [];
    if (hasNan) issues.push('存在 NaN/Inf 异常');
    if (vdsRatio <= 1.0) issues.push('MOS 过压风险 (Vds=' + vdsMin + 'V ≤ VCH=' + cyc.vCapH.toFixed(1) + 'V)');
    else if (vdsRatio < 1.25) issues.push('MOS 耐压裕量偏紧 (' + vdsRatio.toFixed(2) + '×)');
    if (bUtilPct >= 100) issues.push('电感饱和超限 (' + bUtilPct.toFixed(0) + '%)');
    else if (bUtilPct >= 85) issues.push('电感接近饱和 (' + bUtilPct.toFixed(0) + '%)');
    if (capMaxPct > 100) issues.push('电解电容纹波电流超额 (' + capMaxPct.toFixed(0) + '%)');
    if (tjMax > 150) issues.push('结温/电感温度超 150°C (' + tjMax.toFixed(0) + '°C)');
    var c8Fail = hasNan || vdsRatio <= 1.0 || bUtilPct >= 100 || tjMax > 150;
    var c8Warn = !c8Fail && issues.length > 0;
    checks.push({
      id: 'bb_safety',
      chapter: 5,
      title: '8. 安全边界与器件应力扫描',
      formula: 'Vds>1.25VCH · Bpk<Bsat(T) · Icap≤100% · T≤150°C',
      detail: issues.length ? issues.join('；') : ('全部安全 (耐压 ' + vdsRatio.toFixed(2) + '×, Bpk ' + bUtilPct.toFixed(1) + '%, 电容 ' + capMaxPct.toFixed(0) + '%, Tmax ' + tjMax.toFixed(0) + '°C)'),
      status: c8Fail ? 'FAIL' : (c8Warn ? 'WARN' : 'PASS')
    });

    var passCnt = 0, warnCnt = 0, failCnt = 0;
    for (var k = 0; k < checks.length; k++) {
      if (checks[k].status === 'PASS') passCnt++;
      else if (checks[k].status === 'WARN') warnCnt++;
      else failCnt++;
    }

    return {
      bWaveMt: bWaveMt,
      avgVL: avgVL,
      closeErrI: closeErrI,
      dIlAna: dIlAna,
      kAna: kAna,
      rhoV: rhoV,
      checks: checks,
      summary: { total: checks.length, pass: passCnt, warn: warnCnt, fail: failCnt }
    };
  }

  DABCyclo.BBPhysics = {
    STATE_CODES: STATE_CODES,
    resolvePhaseLayout: resolvePhaseLayout,
    evaluateHalfBridgeZvs: evaluateHalfBridgeZvs,
    computeTcmFrequency: computeTcmFrequency,
    solveSwitchingCycle: solveSwitchingCycle,
    computeLosses: computeLosses,
    solveOperatingPoint: solveOperatingPoint,
    compareStrategies: compareStrategies,
    computeLoadEfficiencyCurves: computeLoadEfficiencyCurves,
    runParameterSweep: runParameterSweep,
    computeSelectionMatrix: computeSelectionMatrix,
    computeRippleCancellationCurves: computeRippleCancellationCurves,
    buildCalcSheetAudit: buildCalcSheetAudit
  };
})(window);
