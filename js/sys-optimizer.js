(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var DABPresets = DABCyclo.Presets;
  var DABPhysics = DABCyclo.Physics;
  var BBPresets = DABCyclo.BBPresets;
  var BBPhysics = DABCyclo.BBPhysics;

  var clamp = DABPhysics.clamp;

  function cloneObj(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  var DEFAULT_SYS_PARAMS = {
    dir: 1,                  // +1: DC->AC (Boost + DAB Inv), -1: AC->DC (DAB Rect + Buck)
    vDcLow: 19.2,            // V low-voltage DC port
    vAcRms: 230,             // V AC port RMS voltage
    fg: 50,                  // Hz grid frequency
    phiDeg: 0,               // deg power factor angle
    pOut: 3680,              // W AC active power (linked with iAcRms)
    busDecouple: 'cap',      // 'cap' (2fg electrolytic buffer) | 'pulsating' (2fg pass-through)
    vBusRipplePct: 8.0,      // % allowable intermediate bus pk-pk ripple
    cBusUnitUf: 4700,        // uF per intermediate bus electrolytic capacitor (100V snap-in)
    esrBusUnitMo: 22,        // mOhm per intermediate bus electrolytic capacitor
    vBusMin: 36,             // V intermediate bus search lower bound
    vBusMax: 76,             // V intermediate bus search upper bound
    vBusSteps: 9,            // grid points in Pass 1
    stage1Phases: [2, 3, 4], // candidate interleaved phase counts
    stage1Ctrl: 'OPT_EFF',   // 'OPT_EFF' | 'CCM' | 'TCM'
    stage1FsMin: 25e3,       // Hz
    stage1FsMax: 180e3,      // Hz
    stage1PkgMode: 'auto',   // 'auto' (TOLT vs DFN5x6) | 'current'
    autoDesignL1: true,      // auto-size Stage-1 inductance & turns
    stage2ModMode: 'auto',   // 'auto' (SPS/EPS/TPS) | 'TPS' | 'EPS' | 'DPS' | 'SPS'
    stage2FsMin: 65e3,       // Hz
    stage2FsMax: 160e3,      // Hz
    stage2AllowVarFs: true,  // allow joint PFM + phase-shift in final DAB opt
    autoDesignDabMag: true,  // auto co-design turns ratio n, Lr/Cr, turns
    thermalMode: 'manual',   // 'manual' | 'coupled'
    tj: 85                   // °C fixed junction temp when thermalMode='manual'
  };

  var SYS_PRESETS = [
    {
      id: 'sys_3k68_inv',
      label: '3.68kW 19.2V→230V/16A 逆变寻优',
      desc: '默认单相 16A 并网逆变 (3680W) · 低压 19.2V 经 Boost+DAB 两级联寻优',
      overrides: { dir: 1, vDcLow: 19.2, vAcRms: 230, fg: 50, pOut: 3680, phiDeg: 0, busDecouple: 'cap', vBusMin: 36, vBusMax: 76 }
    },
    {
      id: 'sys_4k0_inv',
      label: '4.00kW 19.2V→230V/17.4A 满载寻优',
      desc: '4000W 满载逆变 · 19.2V 电池输入 · 寻优最佳母线电压与两级磁件/控制参数',
      overrides: { dir: 1, vDcLow: 19.2, vAcRms: 230, fg: 50, pOut: 4000, phiDeg: 0, busDecouple: 'cap', vBusMin: 36, vBusMax: 76 }
    },
    {
      id: 'sys_2k0_inv',
      label: '2.00kW 中载高效 (8.7A)',
      desc: '2000W 中载工况 · 展示自动切相、TCM 软开关与较低母线电压下的高效率点',
      overrides: { dir: 1, vDcLow: 19.2, vAcRms: 230, fg: 50, pOut: 2000, phiDeg: 0, busDecouple: 'cap', vBusMin: 32, vBusMax: 72 }
    },
    {
      id: 'sys_3k68_rect',
      label: '3.68kW 230V→19.2V 双向整流充电',
      desc: '反向能量流 AC→DC · DAB 周波整流至中间母线再由交错 Buck 降压给 19.2V 电池充电',
      overrides: { dir: -1, vDcLow: 19.2, vAcRms: 230, fg: 50, pOut: 3680, phiDeg: 0, busDecouple: 'cap', vBusMin: 36, vBusMax: 76 }
    }
  ];

  function createSysParams(presetId) {
    var preset = SYS_PRESETS[0];
    if (presetId) {
      for (var i = 0; i < SYS_PRESETS.length; i++) {
        if (SYS_PRESETS[i].id === presetId) {
          preset = SYS_PRESETS[i];
          break;
        }
      }
    }
    var p = cloneObj(DEFAULT_SYS_PARAMS);
    var ov = preset.overrides || {};
    for (var k in ov) {
      if (Object.prototype.hasOwnProperty.call(ov, k)) p[k] = ov[k];
    }
    return p;
  }

  function computeBusDecoupling(sysParams, vBus, pBus) {
    var fg = sysParams.fg || 50;
    var pAbs = Math.max(pBus, 10);
    var vB = Math.max(vBus, 15);
    if (sysParams.busDecouple === 'pulsating') {
      // Minimal HF film decoupling only (no bulky 2fg electrolytic bank)
      var iHfRms = (pAbs / vB) * 0.28;
      var esrFilm = 0.0025;
      return {
        mode: 'pulsating',
        i2fgRms: 0,
        cMinUf: 220,
        nCaps: 2,
        cActualUf: 220,
        esrEqOhm: esrFilm,
        dvBusV: vB * 0.015,
        lossW: iHfRms * iHfRms * esrFilm
      };
    }

    // 2fg power-pulsation electrolytic decoupling bank
    var dvAllow = Math.max(vB * ((sysParams.vBusRipplePct || 5.0) / 100), 0.5);
    var cMinF = pAbs / (2 * Math.PI * fg * vB * dvAllow);
    var cUnitF = Math.max((sysParams.cBusUnitUf || 1000) * 1e-6, 100e-6);
    var esrUnit = Math.max((sysParams.esrBusUnitMo || 25) * 1e-3, 1e-3);
    var i2fgRms = pAbs / (Math.SQRT2 * vB);
    var nByCap = Math.ceil(cMinF / cUnitF);
    var iRipPerCap = 3.2 * Math.sqrt(cUnitF / 1000e-6); // Arms rated 100Hz ripple scaling ~ sqrt(C)
    var nByRip = Math.ceil(i2fgRms / Math.max(iRipPerCap, 1.0));
    var nCaps = Math.max(nByCap, nByRip, 2);
    var cActualF = nCaps * cUnitF;
    var esrEq = esrUnit / nCaps;
    var dvActual = pAbs / (2 * Math.PI * fg * vB * cActualF);
    var lossW = i2fgRms * i2fgRms * esrEq;

    return {
      mode: 'cap',
      i2fgRms: i2fgRms,
      cMinUf: cMinF * 1e6,
      nCaps: nCaps,
      cActualUf: cActualF * 1e6,
      esrEqOhm: esrEq,
      dvBusV: dvActual,
      lossW: lossW
    };
  }

  function designStage1Params(baseBb, sysParams, vBus, pBus, nPh, pkgChoice) {
    var p = cloneObj(baseBb || BBPresets.createParams());
    p.mode = sysParams.dir >= 0 ? 'boost' : 'buck';
    p.vL = clamp(sysParams.vDcLow || 19.2, 8, vBus - 2);
    p.vH = vBus;
    p.pOut = Math.max(pBus, 50);
    p.nPhases = nPh;
    p.ctrlMode = sysParams.stage1Ctrl || 'OPT_EFF';
    p.fsMin = Math.max(sysParams.stage1FsMin || 25e3, 15e3);
    p.fsMax = Math.max(sysParams.stage1FsMax || 180e3, p.fsMin + 10e3);
    p.fs = clamp(p.fs || 80e3, p.fsMin, p.fsMax);
    p.thermalMode = sysParams.thermalMode === 'coupled' ? 'coupled' : 'manual';
    p.tj = sysParams.tj || 85;

    if (pkgChoice && pkgChoice !== 'current') {
      var dev = BBPresets.getDevice(pkgChoice);
      if (!dev) {
        var devIdFallback = pkgChoice === 'DFN5x6' ? 'dfn56_100_2m6' : 'tolt_100_1m4';
        dev = BBPresets.getDevice(devIdFallback);
      }
      if (dev) {
        p.pkgPreset = dev.pkg || pkgChoice;
        p.qhDevId = dev.id;
        p.qlDevId = dev.id;
        p.qhDev = cloneObj(dev);
        p.qlDev = cloneObj(dev);
        p.rthJhsH = dev.rthJhs || 0.60;
        p.rthJhsL = p.rthJhsH;
      }
    }

    if (sysParams.autoDesignL1 !== false) {
      var duty = p.vL / p.vH;
      var iPhDc = (p.pOut / p.vL) / Math.max(nPh, 1);
      var lCalc;
      if (p.ctrlMode === 'TCM') {
        var fTcmTarget = clamp(0.5 * (p.fsMin + p.fsMax), 45e3, 95e3);
        lCalc = (p.vL * (1 - duty)) / (fTcmTarget * 2 * (iPhDc + 4.0));
        lCalc = clamp(lCalc, 1.2e-6, 14e-6);
      } else {
        var fNom = clamp(0.45 * (p.fsMin + p.fsMax), 55e3, 110e3);
        var dITarget = Math.max(0.38 * iPhDc, 8.0);
        lCalc = (p.vL * (1 - duty)) / (fNom * dITarget);
        lCalc = clamp(lCalc, 1.5e-6, 22e-6);
      }
      // Round to 0.1 uH engineering increment
      p.L = Math.round(lCalc * 1e7) / 1e7;

      // Co-design turns to prevent core saturation at peak inductor current
      var mag = p.mag || cloneObj(BBPresets.DEFAULT_BB_MAGNETICS);
      var baseTurns = Math.max(mag.turns || 5, 1);
      var baseLcu = Math.max(mag.lcu || 0.42, 0.1);
      var iPkEst = iPhDc * (p.ctrlMode === 'TCM' ? 2.15 : 1.28);
      var bLim = 0.78 * Math.max(mag.bsat || 0.41, 0.2);
      var turnsNeeded = Math.max(3, Math.ceil((p.L * iPkEst) / (Math.max(mag.ae || 220e-6, 50e-6) * bLim)));
      turnsNeeded = clamp(turnsNeeded, 3, 24);
      mag.turns = turnsNeeded;
      mag.lcu = Number((baseLcu * (turnsNeeded / baseTurns)).toFixed(3));
      p.mag = mag;
    }

    return p;
  }

  function designStage2Params(baseDab, sysParams, vBus, gainFactor, fs2, fnRatio, modMode, fullPrecision) {
    var p = cloneObj(baseDab || DABPresets.createParams());
    p.dir = sysParams.dir >= 0 ? 1 : -1;
    p.vdc = vBus;
    p.vacRms = Math.max(sysParams.vAcRms || 230, 80);
    p.fg = sysParams.fg || 50;
    p.phiDeg = sysParams.phiDeg || 0;
    p.pOut = Math.max(sysParams.pOut || 3680, 100);
    p.useFrozenPoint = false;
    p.fs = fs2;
    p.fsMin = Math.max(sysParams.stage2FsMin || 65e3, 30e3);
    p.fsMax = Math.max(sysParams.stage2FsMax || 160e3, p.fsMin + 10e3);
    p.modMode = modMode;
    p.autoOptInner = true;
    p.allowVarFs = fullPrecision ? (sysParams.stage2AllowVarFs !== false) : false;
    p.optMode = fullPrecision
      ? (modMode === 'SPS' ? 'sps_track' : 'max_eff')
      : 'sps_track';
    p.ctrlMode = 'auto';
    p.thermalMode = sysParams.thermalMode === 'coupled' ? 'coupled' : 'manual';
    p.tj = sysParams.tj || 85;
    p.tjPri = p.tj;
    p.tjSec = p.tj;

    // Auto-select 100V primary MOSFET safely (keep existing if >= vBus * 1.25)
    if (p.priDev && p.priDev.vdsMax < vBus * 1.18) {
      var dev150 = DABPresets.getDevice('pri', 'lv_150_3m9');
      if (dev150) { p.priDevId = dev150.id; p.priDev = dev150; }
    }

    if (sysParams.autoDesignDabMag !== false) {
      var mag = p.mag || cloneObj(DABPresets.DEFAULT_MAGNETICS);
      var aeTr = Math.max(mag.aeTr || 350e-6, 80e-6);
      var bDesign = 0.58 * Math.max(mag.trBsat || 0.41, 0.25); // ~0.24T safe working flux
      var baseNp = Math.max(mag.np || 3, 1);
      var baseNs = Math.max(Math.round(baseNp / Math.max(p.n || (1 / 7), 0.05)), 4);

      var np = Math.max(2, Math.ceil(vBus / (4 * fs2 * aeTr * bDesign)));
      np = clamp(np, 2, 16);
      var vAcPk = Math.SQRT2 * p.vacRms;
      var kTarget = (gainFactor * vAcPk) / Math.max(vBus, 10);
      var ns = Math.max(np + 2, Math.round(np * kTarget));
      p.n = np / ns;

      mag.np = np;
      if (mag.trPri) {
        var baseLcuP = mag.trPri.lcu || 0.36;
        mag.trPri.lcu = Number((baseLcuP * (np / baseNp)).toFixed(3));
      }
      if (mag.trSec) {
        var baseLcuS = mag.trSec.lcu || 2.40;
        mag.trSec.lcu = Number((baseLcuS * (ns / baseNs)).toFixed(3));
      }

      // Secondary resonant tank sizing: target Pmax ~= 3.15 * Pout so 2*Pout peak has comfortable Dphi margin
      var vRef = vBus / p.n;
      var fn = clamp(fnRatio || 1.25, 1.12, 1.45);
      var factorX = 1 - 1 / (fn * fn);
      var pMaxTarget = 3.15 * p.pOut;
      var xNet = (8 / (Math.PI * Math.PI)) * (vRef * vAcPk) / Math.max(pMaxTarget, 500);
      var lrCalc = xNet / Math.max(2 * Math.PI * fs2 * factorX, 1);
      p.lr = clamp(Math.round(lrCalc * 1e7) / 1e7, 6e-6, 180e-6);
      var fr = fs2 / fn;
      p.cr = 1 / (Math.pow(2 * Math.PI * fr, 2) * p.lr);
      // Keep ~1mH HV magnetizing inductance referred to LV primary side
      p.lm = clamp(1e-3 * p.n * p.n, 6e-6, 400e-6);

      // Update Lr turns proportionally to sqrt(Lr)
      var baseNLr = Math.max(mag.nLr || 12, 4);
      var nLr = clamp(Math.round(12 * Math.sqrt(p.lr / 30e-6)), 5, 40);
      mag.nLr = nLr;
      if (mag.lrWind) {
        mag.lrWind.lcu = Number(((mag.lrWind.lcu || 1.10) * (nLr / baseNLr)).toFixed(3));
      }

      p.mag = mag;
      p._trNs = ns;
    } else {
      p._trNs = Math.max(1, Math.round((p.mag ? p.mag.np : 3) / Math.max(p.n, 0.05)));
    }

    // Enforce strictly inductive resonant operation (fs >= 1.06 * fr) so PFM never crosses fr into capacitive mode
    var frActual = 1 / (2 * Math.PI * Math.sqrt(Math.max(p.lr * p.cr, 1e-18)));
    p.fsMin = Math.max(p.fsMin, Math.ceil((frActual * 1.06) / 1000) * 1000);
    p.fs = Math.max(p.fs, p.fsMin);
    p.fsMax = Math.max(p.fsMax, p.fsMin + 20e3);

    return p;
  }

  function solveStage1WithDecoupling(bbParams, sysParams) {
    if (sysParams.busDecouple !== 'pulsating') {
      return {
        repSol: BBPhysics.solveOperatingPoint(bbParams),
        avgLoss: null
      };
    }
    // 2fg pulsating pass-through: evaluate 5 half-cycle angles weighted uniformly
    var angles = [18, 36, 54, 72, 90];
    var sumLoss = 0;
    var repSol = null;
    for (var i = 0; i < angles.length; i++) {
      var rad = angles[i] * Math.PI / 180;
      var pInst = Math.max(2 * bbParams.pOut * Math.sin(rad) * Math.sin(rad), 40);
      var pSlice = cloneObj(bbParams);
      pSlice.pOut = pInst;
      var s = BBPhysics.solveOperatingPoint(pSlice);
      sumLoss += s.losses.totalLoss;
      if (i === 3) repSol = s; // representative high-power angle
    }
    return {
      repSol: repSol,
      avgLoss: sumLoss / angles.length
    };
  }

  function evaluateCascadedPoint(sysParams, baseBb, baseDab, cand, highPrecision) {
    var vBus = cand.vBus;
    var dabParams = designStage2Params(
      baseDab, sysParams, vBus,
      cand.gainFactor || 0.88,
      cand.fs2 || 100e3,
      cand.fnRatio || 1.25,
      cand.modMode || 'TPS',
      highPrecision
    );

    var dabFast = null;
    var dabLine = null;
    var pLoss2, eta2, vcrPk, priZvsPct, secZvsPct, powerLimited;

    if (highPrecision) {
      dabLine = DABPhysics.solveLineCycle(dabParams);
      pLoss2 = dabLine.summary.avgLoss;
      eta2 = dabLine.summary.efficiency;
      vcrPk = dabLine.summary.vcrPk;
      priZvsPct = dabLine.summary.priZvsPct;
      secZvsPct = dabLine.summary.secZvsPct;
      powerLimited = dabLine.summary.anyPowerLimited;
    } else {
      dabFast = DABPhysics.solveLineCycleFast(dabParams, 8, 96);
      pLoss2 = dabFast.avgLoss;
      eta2 = dabFast.efficiency;
      vcrPk = dabFast.vcrPk;
      priZvsPct = dabFast.priZvsPct;
      secZvsPct = dabFast.secZvsPct;
      powerLimited = dabFast.avgPower < sysParams.pOut * 0.92;
    }

    var isInv = sysParams.dir >= 0;
    var pAc = sysParams.pOut;
    var pBusEst = isInv ? (pAc + pLoss2) : Math.max(pAc - pLoss2, 50);
    var busCap = computeBusDecoupling(sysParams, vBus, pBusEst);
    var pBusStage1 = isInv ? (pBusEst + busCap.lossW) : Math.max(pBusEst - busCap.lossW, 50);

    var bbParams = designStage1Params(baseBb, sysParams, vBus, pBusStage1, cand.nPh || 4, cand.pkg || 'current');
    var s1Pack = solveStage1WithDecoupling(bbParams, sysParams);
    var bbSol = s1Pack.repSol;
    var pLoss1 = s1Pack.avgLoss !== null ? s1Pack.avgLoss : bbSol.losses.totalLoss;
    var eta1 = isInv
      ? (100 * pBusStage1 / Math.max(pBusStage1 + pLoss1, 1))
      : (100 * Math.max(pBusStage1 - pLoss1, 1) / Math.max(pBusStage1, 1));

    var pLossTot = pLoss1 + busCap.lossW + pLoss2;
    var pDcPort = isInv ? (pAc + pLossTot) : Math.max(pAc - pLossTot, 10);
    var etaSys = isInv
      ? (100 * pAc / Math.max(pDcPort, 1))
      : (100 * pDcPort / Math.max(pAc, 1));

    // Engineering constraints check & penalty
    var vdsLim1 = Math.min(bbSol.cycle.effH.vdsMax, bbSol.cycle.effL.vdsMax);
    var vdsLim2 = dabParams.priDev ? dabParams.priDev.vdsMax : 100;
    var vdsMin = Math.min(vdsLim1, vdsLim2);
    var vCrRated = (dabParams.mag && dabParams.mag.vCrRated) || 630;
    var penalty = 0;
    var warnings = [];

    if (vBus > 0.82 * vdsMin) {
      penalty += 80 * (vBus - 0.82 * vdsMin);
      warnings.push('母线电压超耐压裕量');
    }
    if (bbSol.losses.corePh.satSevere) {
      penalty += 180;
      warnings.push('前级电感磁密饱和');
    } else if (bbSol.losses.corePh.satWarn) {
      penalty += 25;
      warnings.push('前级电感接近饱和');
    }
    if (vcrPk > 0.94 * vCrRated) {
      penalty += 120;
      warnings.push('谐振电容过压');
    }
    if (powerLimited) {
      penalty += 250;
      warnings.push('DAB 功率受限');
    }

    var cosPhi = Math.max(Math.abs(Math.cos((sysParams.phiDeg || 0) * Math.PI / 180)), 0.05);
    var iAcRms = pAc / (sysParams.vAcRms * cosPhi);
    var iDcAvg = (isInv ? 1 : -1) * (pDcPort / Math.max(sysParams.vDcLow, 1));

    // Detailed loss buckets for stacked chart & donut
    var s1Mos = bbSol.losses.mosTot;
    var s1Pass = Math.max(pLoss1 - s1Mos, 0);
    var s2PriMos, s2SecMos, s2MagFlt;
    if (highPrecision && dabLine) {
      s2PriMos = dabLine.avgLoss.priSum.total;
      s2SecMos = dabLine.avgLoss.secSum.total;
      s2MagFlt = dabLine.avgLoss.passives.total;
    } else if (dabFast) {
      s2PriMos = dabFast.priLoss;
      s2SecMos = dabFast.secLoss;
      s2MagFlt = Math.max(pLoss2 - s2PriMos - s2SecMos, 0);
    }

    return {
      vBus: vBus,
      dir: sysParams.dir,
      isInv: isInv,
      pAc: pAc,
      pBus: pBusStage1,
      pDc: pDcPort,
      iAcRms: iAcRms,
      iDcAvg: iDcAvg,
      pLoss1: pLoss1,
      pLossBus: busCap.lossW,
      pLoss2: pLoss2,
      pLossTot: pLossTot,
      eta1: eta1,
      eta2: eta2,
      etaSys: etaSys,
      score: pLossTot + penalty,
      penalty: penalty,
      warnings: warnings,
      busCap: busCap,
      cand: cloneObj(cand),
      bbParams: bbParams,
      bbSol: bbSol,
      dabParams: dabParams,
      dabFast: dabFast,
      dabLine: dabLine,
      vcrPk: vcrPk,
      priZvsPct: priZvsPct,
      secZvsPct: secZvsPct,
      powerLimited: powerLimited,
      buckets: {
        s1Mos: s1Mos,
        s1Pass: s1Pass,
        busCap: busCap.lossW,
        s2PriMos: s2PriMos,
        s2SecMos: s2SecMos,
        s2MagFlt: s2MagFlt
      }
    };
  }

  function runCascadeOptimization(sysParams, baseBb, baseDab, onProgress, onDone) {
    var vMin = clamp(Math.max(sysParams.vBusMin || 36, (sysParams.vDcLow || 19.2) + 8), 22, 85);
    var vMax = clamp(Math.max(sysParams.vBusMax || 76, vMin + 6), vMin + 4, 92);
    var steps = clamp(Math.round(sysParams.vBusSteps || 9), 5, 15);
    var vGrid = [];
    for (var i = 0; i < steps; i++) {
      vGrid.push(Math.round((vMin + (vMax - vMin) * (i / (steps - 1))) * 2) / 2);
    }

    var phases = (Array.isArray(sysParams.stage1Phases) && sysParams.stage1Phases.length)
      ? sysParams.stage1Phases.slice() : [2, 3, 4];
    var allBbDevs = BBPresets.getDevices();
    var allBbKeys = Object.keys(allBbDevs);
    function getQualifiedStage1Devs(vBusVal) {
      if (sysParams.stage1PkgMode !== 'auto') return ['current'];
      var reqV = Math.max(vBusVal * 1.22, 20);
      var qual = allBbKeys.filter(function (k) { return allBbDevs[k].vdsMax >= reqV; });
      if (!qual.length) qual = ['to247_150_3m9'];
      qual.sort(function (a, b) { return allBbDevs[a].rds25 - allBbDevs[b].rds25; });
      // Pick up to 2 best distinct voltage/package options (e.g. best low-Rds + best compact/higher-Vds)
      var picks = [qual[0]];
      for (var qi = 1; qi < qual.length && picks.length < 2; qi++) {
        if (allBbDevs[qual[qi]].pkg !== allBbDevs[picks[0]].pkg || allBbDevs[qual[qi]].vdsMax !== allBbDevs[picks[0]].vdsMax) {
          picks.push(qual[qi]);
        }
      }
      return picks;
    }
    var modModes = sysParams.stage2ModMode === 'auto' ? ['SPS', 'TPS'] : [sysParams.stage2ModMode];
    var fs2Min = Math.max(sysParams.stage2FsMin || 65e3, 40e3);
    var fs2Max = Math.max(sysParams.stage2FsMax || 160e3, fs2Min + 10e3);
    var fs2Span = fs2Max - fs2Min;
    var fs2Grid = [
      fs2Min,
      Math.round((fs2Min + 0.28 * fs2Span) / 1000) * 1000,
      Math.round((fs2Min + 0.62 * fs2Span) / 1000) * 1000,
      fs2Max
    ];
    var gainGrid = sysParams.autoDesignDabMag !== false ? [0.82, 0.92] : [0.88];

    var vbusCurve = [];
    var allBestPerVbus = [];
    var pool = [];
    var curIdx = 0;

    function evalOneVbus(vBus) {
      // 1) Find best Stage-2 DAB config at this vBus (fast half-cycle solver)
      var bestS2Score = Infinity;
      var bestS2Cand = null;
      var s2TopAlts = [];

      var pkgs = getQualifiedStage1Devs(vBus);
      for (var m = 0; m < modModes.length; m++) {
        for (var f = 0; f < fs2Grid.length; f++) {
          for (var g = 0; g < gainGrid.length; g++) {
            var c2 = {
              vBus: vBus,
              modMode: modModes[m],
              fs2: fs2Grid[f],
              gainFactor: gainGrid[g],
              fnRatio: 1.25,
              nPh: phases[phases.length - 1],
              pkg: pkgs[0]
            };
            var dParams = designStage2Params(baseDab, sysParams, vBus, c2.gainFactor, c2.fs2, c2.fnRatio, c2.modMode, false);
            var df = DABPhysics.solveLineCycleFast(dParams, 8, 96);
            var vCrLim = (dParams.mag && dParams.mag.vCrRated) || 630;
            var pen2 = 0;
            if (df.vcrPk > 0.94 * vCrLim) pen2 += 120;
            if (df.avgPower < sysParams.pOut * 0.92) pen2 += 240;
            var sc2 = df.avgLoss + pen2;
            if (sc2 < bestS2Score) {
              bestS2Score = sc2;
              bestS2Cand = { cand: c2, dabFast: df, dabParams: dParams, sc2: sc2 };
            }
            if (g === 0) s2TopAlts.push({ cand: c2, sc2: sc2 });
          }
        }
      }

      // 2) Sweep Stage-1 (phases × packages) coupled with best Stage-2 power at this vBus
      var bestCombined = null;
      for (var pi = 0; pi < phases.length; pi++) {
        for (var pk = 0; pk < pkgs.length; pk++) {
          var fullCand = {
            vBus: vBus,
            modMode: bestS2Cand.cand.modMode,
            fs2: bestS2Cand.cand.fs2,
            gainFactor: bestS2Cand.cand.gainFactor,
            fnRatio: bestS2Cand.cand.fnRatio,
            nPh: phases[pi],
            pkg: pkgs[pk]
          };
          var ev = evaluateCascadedPoint(sysParams, baseBb, baseDab, fullCand, false);
          if (!bestCombined || ev.score < bestCombined.score) {
            bestCombined = ev;
          }
          pool.push(ev);
        }
      }

      vbusCurve.push(bestCombined);
      allBestPerVbus.push(bestCombined);
    }

    function finalize() {
      // Pass 1.5: Re-evaluate all Vbus grid winners on consistent fast 6-angle max_eff basis
      // so TPS/SPS comparisons and Vbus ranking reflect true inner-phase optimization
      for (var i = 0; i < vbusCurve.length; i++) {
        var cAlign = cloneObj(vbusCurve[i].cand);
        var dpAlign = designStage2Params(baseDab, sysParams, cAlign.vBus, cAlign.gainFactor, cAlign.fs2, cAlign.fnRatio, cAlign.modMode, true);
        dpAlign.allowVarFs = false;
        var dfAlign = DABPhysics.solveLineCycleFast(dpAlign, 6, 72);
        var isInvA = sysParams.dir >= 0;
        var pLoss2A = dfAlign.avgLoss;
        var pBusA = isInvA ? (sysParams.pOut + pLoss2A) : Math.max(sysParams.pOut - pLoss2A, 50);
        var busCapA = computeBusDecoupling(sysParams, cAlign.vBus, pBusA);
        var pBusS1A = isInvA ? (pBusA + busCapA.lossW) : Math.max(pBusA - busCapA.lossW, 50);
        var bbPA = designStage1Params(baseBb, sysParams, cAlign.vBus, pBusS1A, cAlign.nPh || 4, cAlign.pkg || 'current');
        var s1A = solveStage1WithDecoupling(bbPA, sysParams);
        var pLoss1A = s1A.avgLoss !== null ? s1A.avgLoss : s1A.repSol.losses.totalLoss;
        var pLossTotA = pLoss1A + busCapA.lossW + pLoss2A;
        var pDcA = isInvA ? (sysParams.pOut + pLossTotA) : Math.max(sysParams.pOut - pLossTotA, 10);
        var vCrLimA = (dpAlign.mag && dpAlign.mag.vCrRated) || 630;
        var penA = vbusCurve[i].penalty || 0;
        if (dfAlign.vcrPk > 0.94 * vCrLimA && penA < 100) penA += 120;
        if (dfAlign.avgPower < sysParams.pOut * 0.92 && penA < 200) penA += 250;

        vbusCurve[i].pLoss1 = pLoss1A;
        vbusCurve[i].pLossBus = busCapA.lossW;
        vbusCurve[i].pLoss2 = pLoss2A;
        vbusCurve[i].pLossTot = pLossTotA;
        vbusCurve[i].pBus = pBusS1A;
        vbusCurve[i].pDc = pDcA;
        vbusCurve[i].eta1 = isInvA ? (100 * pBusS1A / Math.max(pBusS1A + pLoss1A, 1)) : (100 * Math.max(pBusS1A - pLoss1A, 1) / Math.max(pBusS1A, 1));
        vbusCurve[i].eta2 = dfAlign.efficiency;
        vbusCurve[i].etaSys = isInvA ? (100 * sysParams.pOut / Math.max(pDcA, 1)) : (100 * pDcA / Math.max(sysParams.pOut, 1));
        vbusCurve[i].score = pLossTotA + penA;
        vbusCurve[i].buckets = {
          s1Mos: s1A.repSol.losses.mosTot,
          s1Pass: Math.max(pLoss1A - s1A.repSol.losses.mosTot, 0),
          busCap: busCapA.lossW,
          s2PriMos: dfAlign.priLoss,
          s2SecMos: dfAlign.secLoss,
          s2MagFlt: Math.max(pLoss2A - dfAlign.priLoss - dfAlign.secLoss, 0)
        };
        vbusCurve[i].busCap = busCapA;
        vbusCurve[i].bbParams = bbPA;
        vbusCurve[i].bbSol = s1A.repSol;
        vbusCurve[i].dabParams = dpAlign;
        vbusCurve[i].dabFast = dfAlign;
      }

      // Pass 2: Pick best Vbus* from aligned max_eff curve and run full 36-angle verification
      var bestIdx = 0;
      for (i = 1; i < vbusCurve.length; i++) {
        if (vbusCurve[i].score < vbusCurve[bestIdx].score) bestIdx = i;
      }

      // Also check top-2 Vbus grid points at full 36-angle precision so the starred optimum is guaranteed global
      var sortedIdxs = vbusCurve.map(function (_, idx) { return idx; });
      sortedIdxs.sort(function (a, b) { return vbusCurve[a].score - vbusCurve[b].score; });
      var verifyCount = Math.min(2, sortedIdxs.length);

      if (onProgress) onProgress(0.90, '正在执行 36 点工频全周期高精度校验 (Vbus* = ' + vbusCurve[sortedIdxs[0]].vBus.toFixed(1) + ' V)...');

      var verified = {};
      var bestFull = null;
      var bestCurveIdx = sortedIdxs[0];
      for (var vi = 0; vi < verifyCount; vi++) {
        var idxV = sortedIdxs[vi];
        var evFull = evaluateCascadedPoint(sysParams, baseBb, baseDab, vbusCurve[idxV].cand, true);
        vbusCurve[idxV] = evFull;
        verified[idxV] = true;
        if (!bestFull || evFull.score < bestFull.score) {
          bestFull = evFull;
          bestCurveIdx = idxV;
        }
      }

      // Ensure bestCurveIdx strictly reflects the highest-efficiency / lowest-score point on vbusCurve
      for (var guard = 0; guard < vbusCurve.length; guard++) {
        var topId = bestCurveIdx;
        for (i = 0; i < vbusCurve.length; i++) {
          if (vbusCurve[i].score < vbusCurve[topId].score) topId = i;
        }
        if (topId === bestCurveIdx) break;
        if (!verified[topId]) {
          var evTop = evaluateCascadedPoint(sysParams, baseBb, baseDab, vbusCurve[topId].cand, true);
          vbusCurve[topId] = evTop;
          verified[topId] = true;
          if (evTop.score < bestFull.score) {
            bestFull = evTop;
            bestCurveIdx = topId;
          }
        } else {
          bestFull = vbusCurve[topId];
          bestCurveIdx = topId;
          break;
        }
      }

      // Build Top-5 diverse Pareto candidates (rank vbusCurve + pool consistently)
      var candPool = vbusCurve.concat(pool);
      candPool.sort(function (a, b) { return a.score - b.score; });
      var top5 = [bestFull];
      var seen = {};
      seen[bestFull.cand.nPh + '_' + bestFull.bbParams.pkgPreset + '_' + Math.round(bestFull.vBus / 4)] = true;
      for (i = 0; i < candPool.length && top5.length < 5; i++) {
        var item = candPool[i];
        var sig = item.cand.nPh + '_' + item.bbParams.pkgPreset + '_' + Math.round(item.vBus / 4);
        if (seen[sig]) continue;
        seen[sig] = true;
        top5.push(item);
      }

      var result = {
        sysParams: cloneObj(sysParams),
        best: bestFull,
        bestCurveIdx: bestCurveIdx,
        vbusCurve: vbusCurve,
        topCandidates: top5
      };

      if (onProgress) onProgress(1.0, '寻优完成 · 最优母线 Vbus* = ' + bestFull.vBus.toFixed(1) + ' V · 系统效率 ' + bestFull.etaSys.toFixed(2) + '%');
      if (onDone) onDone(result);
      return result;
    }

    // Synchronous path if no onDone callback (ideal for Node unit tests)
    if (typeof onDone !== 'function') {
      for (curIdx = 0; curIdx < vGrid.length; curIdx++) {
        evalOneVbus(vGrid[curIdx]);
      }
      return finalize();
    }

    // Chunked async execution to keep browser UI smooth
    function stepNext() {
      if (curIdx >= vGrid.length) {
        global.setTimeout(finalize, 10);
        return;
      }
      var vb = vGrid[curIdx];
      if (onProgress) {
        onProgress((curIdx + 0.3) / (vGrid.length + 1), '正在寻优中间母线 Vbus = ' + vb.toFixed(1) + ' V (' + (curIdx + 1) + '/' + vGrid.length + ')...');
      }
      evalOneVbus(vb);
      curIdx++;
      global.setTimeout(stepNext, 0);
    }
    global.setTimeout(stepNext, 0);
    return null;
  }

  function computeCascadedLoadCurve(bestResult, sysParams) {
    var pcts = [20, 35, 50, 75, 100];
    var ratedP = Math.max(sysParams.pOut || 3680, 200);
    var points = [];

    for (var i = 0; i < pcts.length; i++) {
      var pct = pcts[i];
      var pTest = ratedP * (pct / 100);
      var pSys = cloneObj(sysParams);
      pSys.pOut = pTest;
      pSys.autoDesignL1 = false;
      pSys.autoDesignDabMag = false;
      // Keep optimal hardware fixed, let controllers adapt (Stage-1 OPT_EFF phase-shed/TCM, Stage-2 DAB modulation)
      var cand = cloneObj(bestResult.cand);
      cand.pkg = 'current';
      var ev = evaluateCascadedPoint(pSys, bestResult.bbParams, bestResult.dabParams, cand, false);
      points.push({
        pct: pct,
        pOut: pTest,
        etaSys: ev.etaSys,
        eta1: ev.eta1,
        eta2: ev.eta2,
        pLoss1: ev.pLoss1,
        pLossBus: ev.pLossBus,
        pLoss2: ev.pLoss2,
        pLossTot: ev.pLossTot,
        nActive1: ev.bbSol.cycle.nActive,
        subMode1: ev.bbSol.subMode,
        fs1Khz: ev.bbSol.cycle.fs / 1e3
      });
    }

    return { ratedP: ratedP, points: points };
  }

  DABCyclo.SysOptimizer = {
    DEFAULT_SYS_PARAMS: DEFAULT_SYS_PARAMS,
    SYS_PRESETS: SYS_PRESETS,
    createSysParams: createSysParams,
    computeBusDecoupling: computeBusDecoupling,
    evaluateCascadedPoint: evaluateCascadedPoint,
    runCascadeOptimization: runCascadeOptimization,
    computeCascadedLoadCurve: computeCascadedLoadCurve
  };
})(window);
