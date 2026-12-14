(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  var PART_BLACKLIST = /^(?:TO247|TO220|TO263|TO252|D2PAK|DPAK|SOIC8|DFN5|PG\d+|PDF|ISO9001|ISO\d*|AEC|AECQ101|AECQ100|ROHS|REACH|UL94|REV\d*|FIG\d*|TABLE\d*|PAGE\d*|VDS|VGS|VBR|RDS|IDSS|IGSS|CISS|COSS|CRSS|QRR|QGS|QGD|VSD|UTF8|ASCII|CMAP|PDF1|JEDEC|IEEE|IPC|MIL|DIN|IEC|EN\d+|GB\d+|SJ\d+|MOSFET|COOLSIC|COOLMOS|OPTIMOS|STRONGIRFET|DATASHEET|INFINEON|WOLFSPEED|CREE|ONSEMI|STMICROELECTRONICS|VISHAY|ROHM|TOSHIBA|PANASONIC|LITTELFUSE|IXYS|INNOSCIENCE|NCEPOWER|CRMICRO|SILAN|BASICS?|REVISION\d*|PACKAGE|PINOUT|FEATURE|FEATURES|APPLICATIONS?|DESCRIPTION|MAXIMUM|RATINGS?|ELECTRICAL|CHARACTERISTICS?)$/;

  var KNOWN_PART_RE = /\b((?:IM[ZWBG][A-Z0-9]{4,11}|IP[TWBDGSL][A-Z0-9]{4,11}|IAU[A-Z0-9]{4,10}|BSC[0-9]{3,4}[A-Z0-9]{1,6}|BSZ[0-9]{3,4}[A-Z0-9]{1,6}|IRF[A-Z0-9]{3,8}|C[23]M[0-9]{6,8}[A-Z0-9]{0,4}|E3M[0-9]{6,8}[A-Z0-9]{0,4}|SCT[0-9]{3,4}[A-Z0-9]{1,6}|SCH[0-9]{3,4}[A-Z0-9]{1,6}|NV[BH][A-Z0-9]{4,10}|NT[BH][A-Z0-9]{4,10}|FCH[0-9]{3,4}[A-Z0-9]{1,6}|FCP[0-9]{3,4}[A-Z0-9]{1,6}|ST[WHP][A-Z0-9]{4,10}|GS6[0-9]{4}[A-Z0-9]{0,4}|IG[TW][0-9]{3,4}[A-Z0-9]{1,6}|EPC[0-9]{4}[A-Z0-9]{0,3}|INN[0-9]{3}[A-Z0-9]{2,6}|NCE[0-9]{2,4}[A-Z0-9]{1,6}|CRG[0-9]{3,5}[A-Z0-9]{0,4}|CRST[0-9]{3,5}[A-Z0-9]{0,4}|SV[FS][0-9]{3,5}[A-Z0-9]{0,4}|TK[0-9]{2,4}[A-Z0-9]{2,6}|TPH[0-9]{3,5}[A-Z0-9]{0,5}|SQ[A-Z0-9]{4,8}|SiR[A-Z0-9]{3,8}|UF3C[0-9]{5,7}[A-Z0-9]{0,4}|UJ4C[0-9]{5,7}[A-Z0-9]{0,4}|G[23]R[0-9]{2,4}[A-Z0-9]{2,6}|B[12]M[0-9]{3,5}[A-Z0-9]{1,5}|IV1[A-Z0-9]{4,9}|OSG[0-9]{2,4}[A-Z0-9]{2,6}|SGT[0-9]{3,5}[A-Z0-9]{0,4}|HYG[0-9]{3,5}[A-Z0-9]{0,4}|CSD[0-9]{5}[A-Z0-9]{0,5}|AON[0-9]{4,5}[A-Z0-9]{0,3}|AOT[0-9]{4,5}[A-Z0-9]{0,3}))\b/i;

  function normalizeStr(s) {
    return String(s || '')
      .replace(/[\u00b5\u03bc\uf06d]/g, 'u')
      .replace(/[\u03a9\u2126]/g, 'ohm')
      .replace(/[−–—]/g, '-');
  }

  function stripConditions(str) {
    return str
      .replace(/\b(?:V[_\s]*GS|V[_\s]*DS|V[_\s]*DD|V[_\s]*R|V[_\s]*CC|I[_\s]*D|I[_\s]*F|I[_\s]*S|T[_\s]*[JC]|f|freq|R[_\s]*G(?:ext)?|L[_\s]*\w*|di\/dt|dv\/dt)\s*[=:@]\s*[+-]?[0-9]+(?:\.[0-9]+)?(?:\s*(?:\.\.|to|~|-)\s*[+-]?[0-9]+(?:\.[0-9]+)?)?\s*(?:k|M|m|u|n|p)?\s*(?:V|A|Hz|ohm|C|°C|A\/us|V\/ns)?/gi, ' ')
      .replace(/\b[A-Za-z_]{1,8}\s*=\s*[+-]?[0-9]+(?:\.[0-9]+)?\s*(?:V|A|Hz|kHz|MHz|ohm|mohm|C|°C)?/gi, ' ')
      .replace(/@?\s*(?:25|100|125|150|175)\s*°?\s*C\b/gi, ' ')
      .replace(/\bTj\s*=\s*-?[0-9]+\s*°?C?/gi, ' ');
  }

  function guessPartName(fileName, lines, largeFontItems) {
    // 1. Page-1 largest font items matching semiconductor part code (best source in real datasheets)
    if (largeFontItems && largeFontItems.length) {
      var sortedLarge = largeFontItems.slice().sort(function (a, b) { return b.fontSize - a.fontSize; });
      for (var i = 0; i < sortedLarge.length; i++) {
        var txt = sortedLarge[i].str.trim();
        var km = KNOWN_PART_RE.exec(txt);
        if (km && !PART_BLACKLIST.test(km[1].toUpperCase())) return km[1];
      }
      var genLargeRe = /\b([A-Z]{2,5}[0-9]{2,5}[A-Z0-9\-]{1,10})\b/g;
      for (i = 0; i < sortedLarge.length; i++) {
        var m;
        while ((m = genLargeRe.exec(sortedLarge[i].str)) !== null) {
          var up = m[1].toUpperCase();
          if (!PART_BLACKLIST.test(up) && !/^REV|^FIG|^TAB|^PG\d/.test(up)) return m[1];
        }
      }
    }

    // 2. Clean filename match against known part prefixes
    var cleanFile = fileName ? fileName.replace(/\.[^.]+$/, '') : '';
    if (cleanFile) {
      var fnHit = KNOWN_PART_RE.exec(cleanFile.replace(/[_\s]+/g, ' '));
      if (fnHit && !PART_BLACKLIST.test(fnHit[1].toUpperCase())) return fnHit[1];
    }

    // 3. First 60 lines known semiconductor part match
    var headTxt = lines.slice(0, 60).join('\n');
    var knownHit = KNOWN_PART_RE.exec(headTxt);
    if (knownHit && !PART_BLACKLIST.test(knownHit[1].toUpperCase())) return knownHit[1];

    // 4. General alphanumeric part match in header skipping blacklist
    var genRe = /\b([A-Z]{2,5}[0-9]{2,5}[A-Z0-9\-]{1,10})\b/g;
    var gm;
    while ((gm = genRe.exec(headTxt)) !== null) {
      var cand = gm[1].toUpperCase();
      if (!PART_BLACKLIST.test(cand) && !/^REV|^FIG|^TAB/.test(cand)) return gm[1];
    }

    if (cleanFile) {
      var stem = cleanFile.replace(/[-_](?:datasheet|ds|rev[\d.]*|en|cn|v\d+.*)$/i, '').replace(/[_]+/g, '-').trim();
      if (stem && stem.length <= 36) return stem;
    }
    return 'CustomMOS-' + String(Date.now()).slice(-4);
  }

  // Group PDF.js text items by visual Y coordinate, preserving X & fontSize
  function buildVisualLinesFromPdfItems(items, pageNum, largeFontOut) {
    var rows = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.str || !it.str.trim()) continue;
      var tr = it.transform || [10, 0, 0, 10, 0, 0];
      var x = tr[4];
      var y = tr[5];
      var fontSize = Math.max(Math.abs(tr[0]), Math.abs(tr[3]), it.height || 10);
      var str = normalizeStr(it.str);

      if (pageNum === 1 && fontSize >= 12.5 && str.trim().length >= 3) {
        largeFontOut.push({ str: str, fontSize: fontSize, y: y });
      }

      var targetRow = null;
      for (var r = rows.length - 1; r >= 0; r--) {
        if (Math.abs(rows[r].y - y) <= 2.8) {
          targetRow = rows[r];
          break;
        }
      }
      if (!targetRow) {
        targetRow = { y: y, items: [] };
        rows.push(targetRow);
      }
      targetRow.items.push({ str: str, x: x, y: y, w: it.width || 0, fontSize: fontSize });
    }

    rows.sort(function (a, b) { return b.y - a.y; });
    for (i = 0; i < rows.length; i++) {
      rows[i].items.sort(function (a, b) { return a.x - b.x; });
      rows[i].text = rows[i].items.map(function (t) { return t.str; }).join(' ').replace(/\s+/g, ' ').trim();
    }
    return rows;
  }

  var PARAM_SPECS = [
    {
      key: 'vdsMax',
      labelRe: /(?:V[_\s]*(?:\(BR\))?\s*DSS?\b|Drain[\-\s]*Source\s*(?:Breakdown\s*)?Voltage|漏源(?:击穿|耐)?电压)/i,
      excludeRe: null,
      unitRe: /^(V|kV)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(k?V)\b/i,
      min: 20, max: 2500,
      scale: function (v, u) { return u === 'kv' ? v * 1000 : v; }
    },
    {
      key: 'rds25',
      labelRe: /(?:R[_\s]*DS\s*\(on\)|Static\s*Drain[\-\s]*Source|On[\-\s]*State\s*Resistance|导通电阻)/i,
      excludeRe: /Tj\s*=\s*(?:125|150|175)/i,
      unitRe: /^(mohm|ohm|mW)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(mohm|ohm|mW)\b/i,
      min: 0.0002, max: 5.0,
      scale: function (v, u) { return (u === 'mohm' || u === 'mw') ? v * 1e-3 : (v > 1.8 ? v * 1e-3 : v); },
      preferRe: /25\s*°?\s*C|typ/i
    },
    {
      key: 'tr',
      labelRe: /(?:\bt[_\s]*r\b|Rise\s*Time|上升时间)/i,
      excludeRe: /\b(?:t[_\s]*rr|t[_\s]*d\(?on\)?|t[_\s]*d\(?off\)?|reverse\s*recovery|delay)\b/i,
      unitRe: /^(ns|us)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(ns|us)\b/i,
      min: 0.5e-9, max: 800e-9,
      scale: function (v, u) { return u === 'us' ? v * 1e-6 : v * 1e-9; }
    },
    {
      key: 'tf',
      labelRe: /(?:\bt[_\s]*f\b|Fall\s*Time|下降时间)/i,
      excludeRe: /\b(?:t[_\s]*rr|t[_\s]*d\(?on\)?|t[_\s]*d\(?off\)?|delay)\b/i,
      unitRe: /^(ns|us)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(ns|us)\b/i,
      min: 0.5e-9, max: 800e-9,
      scale: function (v, u) { return u === 'us' ? v * 1e-6 : v * 1e-9; }
    },
    {
      key: 'coss',
      labelRe: /(?:\bC[_\s]*oss\b|Output\s*Capacitance|输出电容)/i,
      excludeRe: /\b(?:C[_\s]*(?:iss|rss)|E[_\s]*oss)\b/i,
      unitRe: /^(pF|nF)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(pF|nF)\b/i,
      min: 5e-12, max: 50e-9,
      scale: function (v, u) { return u === 'nf' ? v * 1e-9 : v * 1e-12; }
    },
    {
      key: 'qrr',
      labelRe: /(?:\bQ[_\s]*rr\b|Reverse\s*Recovery\s*Charge|反向恢复电荷)/i,
      excludeRe: null,
      unitRe: /^(nC|uC)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(nC|uC)\b/i,
      min: 0, max: 5e-6,
      scale: function (v, u) { return u === 'uc' ? v * 1e-6 : v * 1e-9; }
    },
    {
      key: 'qg',
      labelRe: /(?:\bQ[_\s]*g(?:\(tot\))?\b|Total\s*Gate\s*Charge|栅极总?电荷)/i,
      excludeRe: /\bQ[_\s]*(?:gs|gd|rr|oss)\b/i,
      unitRe: /^(nC|uC)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(nC|uC)\b/i,
      min: 0.5e-9, max: 1000e-9,
      scale: function (v, u) { return u === 'uc' ? v * 1e-6 : v * 1e-9; }
    },
    {
      key: 'vf',
      labelRe: /(?:\bV[_\s]*SD\b|\bV[_\s]*F\b|Diode\s*Forward\s*Voltage|体二极管正向压降)/i,
      excludeRe: null,
      unitRe: /^(V)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(V)\b/i,
      min: 0.3, max: 8.0,
      scale: function (v) { return v; }
    },
    {
      key: 'vgs',
      labelRe: /\bV[_\s]*GS(?:\(op\)|nom)?\b|栅源(?:驱动|工作)电压/i,
      excludeRe: /\bV[_\s]*GS\(th\)|threshold/i,
      unitRe: /^(V)$/i,
      inlineRe: /([0-9]+(?:\.[0-9]+)?)\s*(V)\b/i,
      min: 4.5, max: 25,
      scale: function (v) { return v; }
    }
  ];

  // Parse visual rows using detected Min / Typ / Max / Unit X column coordinates
  function extractParamsFromCoordinateRows(allRows) {
    var colHdr = null;
    var results = {};

    for (var r = 0; r < allRows.length; r++) {
      var row = allRows[r];
      var rowTxt = row.text;

      // Detect table column header row with Typ (or 典型) and Min / Max
      var xMin = null, xTyp = null, xMax = null, xUnit = null;
      for (var k = 0; k < row.items.length; k++) {
        var tok = row.items[k].str.trim();
        if (/^(?:Min\.?|最小值?)$/i.test(tok)) xMin = row.items[k].x;
        else if (/^(?:Typ\.?|典型值?)$/i.test(tok)) xTyp = row.items[k].x;
        else if (/^(?:Max\.?|最大值?)$/i.test(tok)) xMax = row.items[k].x;
        else if (/^(?:Unit|Units|单位)$/i.test(tok)) xUnit = row.items[k].x;
      }
      if (xTyp !== null && (xMin !== null || xMax !== null)) {
        colHdr = { xMin: xMin, xTyp: xTyp, xMax: xMax, xUnit: xUnit };
        continue;
      }

      if (!colHdr) continue;
      var valueStartX = (colHdr.xMin !== null ? colHdr.xMin : colHdr.xTyp) - 24;

      for (var s = 0; s < PARAM_SPECS.length; s++) {
        var spec = PARAM_SPECS[s];
        if (!spec.labelRe.test(rowTxt)) continue;
        if (spec.excludeRe && spec.excludeRe.test(stripConditions(rowTxt))) continue;
        if (results[spec.key] && !(spec.preferRe && spec.preferRe.test(rowTxt))) continue;

        // Grab RDS(on) VGS test condition as bonus Vgs hint
        if (spec.key === 'rds25' && !results.vgs) {
          var vgsCondM = /\bV[_\s]*GS\s*[=:]\s*([0-9]+(?:\.[0-9]+)?)\s*V\b/i.exec(rowTxt);
          if (vgsCondM) {
            var vc = parseFloat(vgsCondM[1]);
            if (vc >= 4.5 && vc <= 25) results.vgs = vc;
          }
        }

        // Collect unit from unit column or trailing items right of typ column
        var unitFound = '';
        for (k = row.items.length - 1; k >= 0; k--) {
          var it = row.items[k];
          if (it.x >= valueStartX) {
            var ut = it.str.trim();
            if (spec.unitRe.test(ut)) {
              unitFound = ut.toLowerCase();
              break;
            }
          }
        }
        if (!unitFound) {
          // Check combined row right half for unit glued to value
          var rightTxt = row.items.filter(function (it) { return it.x >= valueStartX; }).map(function (it) { return it.str; }).join(' ');
          var im = spec.inlineRe.exec(rightTxt);
          if (im) unitFound = im[2].toLowerCase();
        }
        if (!unitFound) continue;

        // Collect numeric candidates right of valueStartX and pick closest to colHdr.xTyp (then Min/Max)
        var numCands = [];
        for (k = 0; k < row.items.length; k++) {
          var nit = row.items[k];
          if (nit.x < valueStartX) continue;
          if (colHdr.xUnit !== null && nit.x >= colHdr.xUnit - 8) continue;
          var nm = /^([0-9]+(?:\.[0-9]+)?)(?:\s*[a-zA-Z]+)?$/.exec(nit.str.trim());
          if (!nm) continue;
          var scVal = spec.scale(parseFloat(nm[1]), unitFound);
          if (!isFinite(scVal) || scVal < spec.min || scVal > spec.max) continue;
          numCands.push({
            val: scVal,
            distTyp: Math.abs(nit.x - colHdr.xTyp),
            distMin: colHdr.xMin !== null ? Math.abs(nit.x - colHdr.xMin) : 999,
            distMax: colHdr.xMax !== null ? Math.abs(nit.x - colHdr.xMax) : 999
          });
        }
        if (!numCands.length) continue;

        // Pick closest to xTyp within +/- 38 pt; otherwise best Min/Max
        numCands.sort(function (a, b) { return a.distTyp - b.distTyp; });
        if (numCands[0].distTyp <= 42) {
          results[spec.key] = numCands[0].val;
        } else {
          numCands.sort(function (a, b) { return Math.min(a.distMin, a.distMax) - Math.min(b.distMin, b.distMax); });
          results[spec.key] = numCands[0].val;
        }
      }
    }
    return results;
  }

  function extractColumnTypBeforeUnit(cleanedSegment, unitRe, minV, maxV, unitScaleFn) {
    var um = unitRe.exec(cleanedSegment);
    if (!um) return null;
    var unit = um[1].toLowerCase();
    var before = cleanedSegment.slice(0, um.index);
    var toks = before.match(/(?:^|\s)(?:[0-9]+(?:\.[0-9]+)?|[−\-—])(?=\s|$)/g);
    if (!toks || !toks.length) {
      var gm = /([0-9]+(?:\.[0-9]+)?)\s*$/.exec(before);
      if (!gm) return null;
      var sv = unitScaleFn ? unitScaleFn(parseFloat(gm[1]), unit) : parseFloat(gm[1]);
      return (isFinite(sv) && sv >= minV && sv <= maxV) ? sv : null;
    }

    var tailCols = toks.slice(-3).map(function (t) {
      var s = t.trim();
      if (/^[−\-—]$/.test(s)) return null;
      var v = parseFloat(s);
      var sc = unitScaleFn ? unitScaleFn(v, unit) : v;
      return (isFinite(sc) && sc >= minV && sc <= maxV) ? sc : null;
    });

    if (tailCols.length === 3) {
      return tailCols[1] !== null ? tailCols[1] : (tailCols[0] !== null ? tailCols[0] : tailCols[2]);
    }
    if (tailCols.length === 2) {
      return tailCols[0] !== null ? tailCols[0] : tailCols[1];
    }
    return tailCols[0];
  }

  function searchLinesForParam(lines, spec) {
    var unitSrc = spec.inlineRe.source;
    var mUnitGroup = /\(([^)]+)\)\s*\\b/.exec(unitSrc);
    var unitRe = mUnitGroup ? new RegExp('\\b(' + mUnitGroup[1] + ')\\b', 'i') : spec.inlineRe;

    var bestFallback = null;
    for (var i = 0; i < lines.length; i++) {
      var windows = [lines[i]];
      if (i + 1 < lines.length) windows.push(lines[i] + ' ' + lines[i + 1]);
      for (var w = 0; w < windows.length; w++) {
        var line = windows[w];
        var matchPos = spec.labelRe.exec(line);
        if (!matchPos) continue;
        if (spec.excludeRe && spec.excludeRe.test(stripConditions(line))) continue;
        var cleanedAfter = stripConditions(line.slice(matchPos.index + matchPos[0].length));

        var val = extractColumnTypBeforeUnit(cleanedAfter, unitRe, spec.min, spec.max, spec.scale);
        if (val === null) {
          var m = spec.inlineRe.exec(cleanedAfter);
          if (m && m[1]) {
            var sc = spec.scale(parseFloat(m[1]), (m[2] || '').toLowerCase());
            if (isFinite(sc) && sc >= spec.min && sc <= spec.max) val = sc;
          }
        }
        if (val === null) continue;
        if (spec.preferRe && spec.preferRe.test(line)) return val;
        if (bestFallback === null) bestFallback = val;
        break;
      }
    }
    return bestFallback;
  }

  function buildFinalResult(partName, fileName, lines, coordHits, engineUsed, pageCount) {
    var ctxHint = partName + ' ' + lines.slice(0, 80).join(' ');
    var devType = 'Si MOSFET';
    if (/SiC\s*MOSFET|Silicon\s*Carbide|CoolSiC|碳化硅|C[23]M|IM[ZW]|SCT|UF3C|UJ4C|E3M|NVH|G[23]R|B[12]M/i.test(ctxHint)) {
      devType = 'SiC MOSFET';
    } else if (/GaN|HEMT|E-mode\s*GaN|CoolGaN|氮化镓|GS665|IGT|IGW|TPH|EPC|INN/i.test(ctxHint)) {
      devType = 'GaN HEMT';
    } else if (/CoolMOS|SJ[\s-]*MOSFET|Superjunction|超结/i.test(ctxHint)) {
      devType = 'Si SJ-MOSFET';
    }

    var hits = {};
    var vals = {};
    for (var s = 0; s < PARAM_SPECS.length; s++) {
      var spec = PARAM_SPECS[s];
      if (coordHits && typeof coordHits[spec.key] === 'number' && isFinite(coordHits[spec.key])) {
        vals[spec.key] = coordHits[spec.key];
        hits[spec.key] = true;
      } else {
        var lineVal = searchLinesForParam(lines, spec);
        if (lineVal !== null && isFinite(lineVal)) {
          vals[spec.key] = lineVal;
          hits[spec.key] = true;
        }
      }
    }

    // Grab Vgs from RDS(on) test condition line if Vgs line didn't match
    if (!hits.vgs) {
      for (var li = 0; li < lines.length; li++) {
        if (/R[_\s]*DS\s*\(on\)|导通电阻/i.test(lines[li])) {
          var vgm = /\bV[_\s]*GS\s*[=:]\s*([0-9]+(?:\.[0-9]+)?)\s*V\b/i.exec(lines[li]);
          if (vgm) {
            var vv = parseFloat(vgm[1]);
            if (vv >= 4.5 && vv <= 25) {
              vals.vgs = vv;
              hits.vgs = true;
              break;
            }
          }
        }
      }
    }

    if (!hits.vdsMax) {
      var vHeader = /\b(40|60|80|100|120|150|200|250|400|500|600|650|700|750|900|1000|1200|1700)\s*V\b/.exec(ctxHint);
      if (vHeader) {
        vals.vdsMax = parseFloat(vHeader[1]);
        hits.vdsMax = true;
      }
    }

    var vdsMax = hits.vdsMax ? vals.vdsMax : (devType === 'SiC MOSFET' ? 650 : 100);
    var rds25 = hits.rds25 ? vals.rds25 : (devType === 'SiC MOSFET' ? 0.025 : 0.005);
    var tr = hits.tr ? vals.tr : (devType === 'GaN HEMT' ? 6e-9 : 15e-9);
    var tf = hits.tf ? vals.tf : tr * 0.85;
    var coss = hits.coss ? vals.coss : (vdsMax <= 200 ? 1200e-12 : 160e-12);
    var qrr = hits.qrr ? vals.qrr : (devType === 'GaN HEMT' ? 0 : 90e-9);
    var qg = hits.qg ? vals.qg : (devType === 'GaN HEMT' ? 8e-9 : 68e-9);
    var vf = hits.vf ? vals.vf : (devType === 'SiC MOSFET' ? 3.2 : (devType === 'GaN HEMT' ? 2.4 : 0.9));
    var vgs = hits.vgs ? vals.vgs : (devType === 'SiC MOSFET' ? 18 : (devType === 'GaN HEMT' ? 6 : 10));

    var extracted = [];
    var warnings = [];
    if (hits.vdsMax) extracted.push('Vds=' + vdsMax + 'V'); else warnings.push('Vds');
    if (hits.rds25) extracted.push('Rds=' + (rds25 * 1e3).toFixed(1) + 'mΩ'); else warnings.push('Rds(on)');
    if (hits.tr) extracted.push('tr=' + (tr * 1e9).toFixed(0) + 'ns'); else warnings.push('tr');
    if (hits.tf) extracted.push('tf=' + (tf * 1e9).toFixed(0) + 'ns'); else warnings.push('tf');
    if (hits.coss) extracted.push('Coss=' + (coss * 1e12).toFixed(0) + 'pF'); else warnings.push('Coss');
    if (hits.qrr) extracted.push('Qrr=' + (qrr * 1e9).toFixed(0) + 'nC'); else warnings.push('Qrr');
    if (hits.qg) extracted.push('Qg=' + (qg * 1e9).toFixed(1) + 'nC'); else warnings.push('Qg');
    if (hits.vf) extracted.push('Vf=' + vf.toFixed(2) + 'V'); else warnings.push('Vf');

    var idSlug = partName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    var devId = 'custom_' + (idSlug || 'mos') + '_' + String(Date.now()).slice(-4);
    var rdsMohm = rds25 * 1e3;
    var label = partName + ' ' + Math.round(vdsMax) + 'V/' + (rdsMohm < 10 ? rdsMohm.toFixed(1) : rdsMohm.toFixed(0)) + 'mΩ (' + devType + ')';

    return {
      partName: partName,
      device: {
        id: devId,
        name: label,
        type: devType,
        vdsMax: vdsMax,
        rds25: rds25,
        alphaT: devType === 'GaN HEMT' ? 0.0065 : (devType === 'Si SJ-MOSFET' ? 0.0072 : 0.0055),
        tr: tr,
        tf: tf,
        coss: coss,
        vf: vf,
        rd: Math.max(rds25, 0.002),
        qrr: qrr,
        qg: qg,
        vgs: vgs
      },
      extracted: extracted,
      warnings: warnings,
      fieldHits: hits,
      rawPreview: lines.slice(0, 75).join('\n').slice(0, 2400),
      engineUsed: engineUsed || '表格规则解析',
      pageCount: pageCount || 1
    };
  }

  function parseText(rawText, fileName) {
    var trimmed = String(rawText || '').trim();
    if (trimmed.charAt(0) === '{') {
      try {
        var obj = JSON.parse(trimmed);
        if (obj && (obj.rds25 || obj.vdsMax || obj.params)) {
          var src = obj.rds25 ? obj : (obj.params && obj.params.priDev ? obj.params.priDev : obj);
          if (src && src.rds25) {
            return {
              partName: src.name || '导入器件',
              device: {
                id: 'custom_' + Date.now(),
                name: src.name || (fileName ? fileName.replace(/\.[^.]+$/, '') : '导入器件'),
                type: src.type || 'Custom MOSFET',
                vdsMax: Number(src.vdsMax) || 650,
                rds25: Number(src.rds25),
                alphaT: Number(src.alphaT) || 0.0055,
                tr: Number(src.tr) || 15e-9,
                tf: Number(src.tf) || 12e-9,
                coss: Number(src.coss) || 150e-12,
                vf: Number(src.vf) || 2.5,
                rd: Number(src.rd) || Number(src.rds25),
                qrr: Number(src.qrr) >= 0 ? Number(src.qrr) : 80e-9,
                qg: Number(src.qg) || 60e-9,
                vgs: Number(src.vgs) || 15
              },
              extracted: ['JSON 参数完整导入'],
              warnings: [],
              fieldHits: { vdsMax: true, rds25: true, tr: true, tf: true, coss: true, qrr: true, qg: true, vf: true, vgs: true },
              rawPreview: trimmed.slice(0, 2000),
              engineUsed: 'JSON 导入',
              pageCount: 1
            };
          }
        }
      } catch (e) { /* fall through */ }
    }

    var norm = normalizeStr(String(rawText || '').replace(/\r\n?/g, '\n')).replace(/\t+/g, ' ');
    var lines = norm.split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    var partName = guessPartName(fileName, lines, null);
    return buildFinalResult(partName, fileName, lines, null, '文本表格解析', 1);
  }

  function parsePdfWithPdfJs(bytes, fileName) {
    var pdfjsLib = global.pdfjsLib;
    if (!pdfjsLib || typeof pdfjsLib.getDocument !== 'function') {
      return Promise.reject(new Error('PDF.js 未加载'));
    }

    var isHttp = global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:');
    if (isHttp && pdfjsLib.GlobalWorkerOptions) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdf.worker.min.js';
    }

    var docTask = pdfjsLib.getDocument({
      data: bytes,
      disableWorker: !isHttp,
      useSystemFonts: true,
      verbosity: 0
    });

    return docTask.promise.then(function (pdf) {
      var maxPages = Math.min(pdf.numPages || 1, 10);
      var allRows = [];
      var largeFontItems = [];

      var pChain = Promise.resolve();
      for (var p = 1; p <= maxPages; p++) {
        (function (pageNum) {
          pChain = pChain.then(function () {
            return pdf.getPage(pageNum).then(function (page) {
              return page.getTextContent();
            }).then(function (tc) {
              var rows = buildVisualLinesFromPdfItems(tc.items || [], pageNum, largeFontItems);
              for (var r = 0; r < rows.length; r++) allRows.push(rows[r]);
            });
          });
        })(p);
      }

      return pChain.then(function () {
        var lines = allRows.map(function (r) { return r.text; }).filter(Boolean);
        var partName = guessPartName(fileName, lines, largeFontItems);
        var coordHits = extractParamsFromCoordinateRows(allRows);
        return buildFinalResult(partName, fileName, lines, coordHits, 'PDF.js 坐标表格解析 (' + maxPages + '页)', pdf.numPages);
      });
    });
  }

  function parseFile(file) {
    if (!file) return Promise.reject(new Error('未选择文件'));
    var name = file.name || '';
    var lower = name.toLowerCase();
    if (lower.endsWith('.pdf')) {
      return file.arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf);
        if (global.pdfjsLib) {
          return parsePdfWithPdfJs(bytes, name);
        }
        throw new Error('PDF.js 库未加载，请刷新页面后重试');
      });
    }
    return file.text().then(function (txt) {
      return parseText(txt, name);
    });
  }

  DABCyclo.DatasheetParser = {
    parseFile: parseFile,
    parseText: parseText
  };
})(window);
