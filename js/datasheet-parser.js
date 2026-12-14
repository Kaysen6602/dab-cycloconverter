(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  // Non-part-number words that match [A-Z]+[0-9]+ in datasheets & PDF headers
  var PART_BLACKLIST = /^(?:TO247|TO220|TO263|TO252|D2PAK|DPAK|SOIC8|DFN5|PDF|ISO9001|ISO|AEC|AECQ101|AECQ100|ROHS|REACH|UL94|REV\d*|FIG\d*|TABLE\d*|PAGE\d*|VDS|VGS|VBR|RDS|IDSS|IGSS|CISS|COSS|CRSS|QRR|QGS|QGD|VSD|UTF8|ASCII|CMAP|PDF1|JEDEC|IEEE|IPC|MIL|DIN|IEC|EN\d+|GB\d+|SJ\d+|MOSFET|COOLSIC|COOLMOS|OPTIMOS|STRONGIRFET|DATASHEET|REV1|REV2|REV3)$/;

  var KNOWN_PART_RE = /\b((?:IM[ZWBG][A-Z0-9]{4,11}|IP[TWBDGSL][A-Z0-9]{4,11}|IAU[A-Z0-9]{4,10}|BSC[0-9]{3,4}[A-Z0-9]{1,6}|BSZ[0-9]{3,4}[A-Z0-9]{1,6}|IRF[A-Z0-9]{3,8}|C[23]M[0-9]{6,8}[A-Z0-9]{0,4}|E3M[0-9]{6,8}[A-Z0-9]{0,4}|SCT[0-9]{3,4}[A-Z0-9]{1,6}|SCH[0-9]{3,4}[A-Z0-9]{1,6}|NV[BH][A-Z0-9]{4,10}|NT[BH][A-Z0-9]{4,10}|FCH[0-9]{3,4}[A-Z0-9]{1,6}|FCP[0-9]{3,4}[A-Z0-9]{1,6}|ST[WHP][A-Z0-9]{4,10}|GS6[0-9]{4}[A-Z0-9]{0,4}|IG[TW][0-9]{3,4}[A-Z0-9]{1,6}|TK[0-9]{2,4}[A-Z0-9]{2,6}|TPH[0-9]{3,5}[A-Z0-9]{0,5}|SQ[A-Z0-9]{4,8}|SiR[A-Z0-9]{3,8}|UF3C[0-9]{5,7}[A-Z0-9]{0,4}|UJ4C[0-9]{5,7}[A-Z0-9]{0,4}|G[23]R[0-9]{2,4}[A-Z0-9]{2,6}|B[12]M[0-9]{3,5}[A-Z0-9]{1,5}|IV1[A-Z0-9]{4,9}|SGT[0-9]{3,5}[A-Z0-9]{0,4}|NCE[0-9]{2,4}[A-Z0-9]{1,5}|HYG[0-9]{3,5}[A-Z0-9]{0,4}|CRG[0-9]{3,5}[A-Z0-9]{0,4}|CSD[0-9]{5}[A-Z0-9]{0,5}|AON[0-9]{4,5}[A-Z0-9]{0,3}|AOT[0-9]{4,5}[A-Z0-9]{0,3}))\b/i;

  function unescapePdfLiteral(s) {
    return s
      .replace(/\\(\r\n|\r|\n)/g, '')
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\b/g, '\b')
      .replace(/\\f/g, '\f')
      .replace(/\\([()\\])/g, '$1')
      .replace(/\\([0-7]{1,3})/g, function (_, oct) {
        return String.fromCharCode(parseInt(oct, 8));
      });
  }

  function hexToCodeUnits(hexStr) {
    var clean = hexStr.replace(/\s+/g, '');
    if (clean.length % 2 === 1) clean += '0';
    var out = '';
    if (clean.length >= 4 && clean.length % 4 === 0 && clean.slice(0, 2) === 'FEFF') {
      for (var i = 4; i < clean.length; i += 4) {
        out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
      }
      return out;
    }
    for (i = 0; i < clean.length; i += 2) {
      var code = parseInt(clean.slice(i, i + 2), 16);
      if (code >= 32 && code <= 126) out += String.fromCharCode(code);
    }
    return out;
  }

  function parseCMapText(txt, cmap2, cmap4) {
    if (!/begincmap|beginbfchar|beginbfrange/i.test(txt)) return;
    var decodeHexStr = function (h) {
      var c = h.replace(/\s+/g, '');
      var res = '';
      for (var i = 0; i + 3 < c.length; i += 4) {
        res += String.fromCharCode(parseInt(c.slice(i, i + 4), 16));
      }
      if (!res && c.length === 2) res = String.fromCharCode(parseInt(c, 16));
      return res;
    };

    // beginbfchar ... endbfchar
    var bfCharBlocks = txt.match(/beginbfchar[\s\S]*?endbfchar/g) || [];
    for (var bi = 0; bi < bfCharBlocks.length; bi++) {
      var pairs = bfCharBlocks[bi].match(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g) || [];
      for (var pi = 0; pi < pairs.length; pi++) {
        var pm = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/.exec(pairs[pi]);
        if (!pm) continue;
        var src = pm[1].toUpperCase();
        var dst = decodeHexStr(pm[2]);
        if (src.length === 2) cmap2[src] = dst;
        else if (src.length === 4) cmap4[src] = dst;
      }
    }

    // beginbfrange ... endbfrange
    var bfRangeBlocks = txt.match(/beginbfrange[\s\S]*?endbfrange/g) || [];
    for (bi = 0; bi < bfRangeBlocks.length; bi++) {
      var lines = bfRangeBlocks[bi].split(/[\r\n]+/);
      for (var li = 0; li < lines.length; li++) {
        var rm = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/.exec(lines[li]);
        if (rm) {
          var sNum = parseInt(rm[1], 16);
          var eNum = parseInt(rm[2], 16);
          var dNum = parseInt(rm[3], 16);
          var wLen = rm[1].length;
          if (eNum - sNum <= 256) {
            for (var v = sNum; v <= eNum; v++) {
              var kHex = v.toString(16).toUpperCase();
              while (kHex.length < wLen) kHex = '0' + kHex;
              var ch = String.fromCharCode(dNum + (v - sNum));
              if (wLen === 2) cmap2[kHex] = ch;
              else if (wLen === 4) cmap4[kHex] = ch;
            }
          }
          continue;
        }
        var am = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]+)\]/.exec(lines[li]);
        if (am) {
          var aStart = parseInt(am[1], 16);
          var aEnd = parseInt(am[2], 16);
          var awLen = am[1].length;
          var targets = am[3].match(/<[0-9a-fA-F]+>/g) || [];
          for (var ti = 0; ti < targets.length && (aStart + ti) <= aEnd; ti++) {
            var tkHex = (aStart + ti).toString(16).toUpperCase();
            while (tkHex.length < awLen) tkHex = '0' + tkHex;
            var td = decodeHexStr(targets[ti].slice(1, -1));
            if (awLen === 2) cmap2[tkHex] = td;
            else if (awLen === 4) cmap4[tkHex] = td;
          }
        }
      }
    }
  }

  function decodePdfHex(hexStr, cmap2, cmap4) {
    var clean = hexStr.replace(/\s+/g, '').toUpperCase();
    if (!clean) return '';
    // Try 4-hex CID lookup first if any 4-char CMap keys match
    if (clean.length % 4 === 0 && Object.keys(cmap4).length > 0) {
      var out4 = '';
      var matched4 = 0;
      for (var i = 0; i < clean.length; i += 4) {
        var k4 = clean.slice(i, i + 4);
        if (cmap4[k4] !== undefined) {
          out4 += cmap4[k4];
          matched4++;
        } else {
          var code4 = parseInt(k4, 16);
          if (code4 >= 32 && code4 < 65530) out4 += String.fromCharCode(code4);
        }
      }
      if (matched4 > 0) return out4;
    }
    if (clean.length % 2 === 0 && Object.keys(cmap2).length > 0) {
      var out2 = '';
      var matched2 = 0;
      for (i = 0; i < clean.length; i += 2) {
        var k2 = clean.slice(i, i + 2);
        if (cmap2[k2] !== undefined) {
          out2 += cmap2[k2];
          matched2++;
        } else {
          var code2 = parseInt(k2, 16);
          if (code2 >= 32 && code2 <= 126) out2 += String.fromCharCode(code2);
        }
      }
      if (matched2 > 0) return out2;
    }
    return hexToCodeUnits(clean);
  }

  function extractTextFromPdfContent(txt, cmap2, cmap4) {
    var out = '';
    var len = txt.length;
    var i = 0;
    var lastY = null;

    function readLiteral(startIdx) {
      var s = '';
      var depth = 1;
      var k = startIdx + 1;
      while (k < len && depth > 0) {
        var ch = txt[k];
        if (ch === '\\') {
          s += txt.slice(k, k + 2);
          k += 2;
        } else if (ch === '(') {
          depth++;
          s += ch;
          k++;
        } else if (ch === ')') {
          depth--;
          if (depth > 0) s += ch;
          k++;
        } else {
          s += ch;
          k++;
        }
      }
      return { val: unescapePdfLiteral(s), next: k };
    }

    function readHex(startIdx) {
      var end = txt.indexOf('>', startIdx + 1);
      if (end < 0) return { val: '', next: startIdx + 1 };
      return { val: decodePdfHex(txt.slice(startIdx + 1, end), cmap2, cmap4), next: end + 1 };
    }

    while (i < len) {
      var c = txt[i];
      if (c === '(') {
        var lit = readLiteral(i);
        var rest = txt.slice(lit.next, lit.next + 12);
        if (/^\s*(?:Tj|'|")/.test(rest)) {
          out += lit.val + ' ';
        }
        i = lit.next;
      } else if (c === '<' && txt[i + 1] !== '<') {
        var hx = readHex(i);
        var hRest = txt.slice(hx.next, hx.next + 12);
        if (/^\s*(?:Tj|'|")/.test(hRest)) {
          out += hx.val + ' ';
        }
        i = hx.next;
      } else if (c === '[') {
        // Parse [...] TJ array
        var k = i + 1;
        var arrTxt = '';
        var closed = false;
        while (k < len) {
          var ac = txt[k];
          if (ac === '(') {
            var al = readLiteral(k);
            arrTxt += al.val;
            k = al.next;
          } else if (ac === '<' && txt[k + 1] !== '<') {
            var ah = readHex(k);
            arrTxt += ah.val;
            k = ah.next;
          } else if (ac === '-' || (ac >= '0' && ac <= '9')) {
            var numEnd = k + 1;
            while (numEnd < len && /[0-9.\-]/.test(txt[numEnd])) numEnd++;
            var kern = parseFloat(txt.slice(k, numEnd));
            if (isFinite(kern) && kern < -120) arrTxt += ' ';
            k = numEnd;
          } else if (ac === ']') {
            closed = true;
            k++;
            break;
          } else {
            k++;
          }
        }
        if (closed && /^\s*TJ/.test(txt.slice(k, k + 8))) {
          out += arrTxt + ' ';
          i = k;
        } else {
          i++;
        }
      } else if (c === 'T' && (txt[i + 1] === '*' || txt[i + 1] === 'd' || txt[i + 1] === 'D' || txt[i + 1] === 'm')) {
        var op = txt[i + 1];
        if (op === '*') {
          out += '\n';
        } else if (op === 'd' || op === 'D') {
          var back = txt.slice(Math.max(0, i - 36), i);
          var tm = /([\-0-9.]+)\s+([\-0-9.]+)\s*$/.exec(back);
          if (tm && Math.abs(parseFloat(tm[2])) > 1.5) out += '\n';
          else out += ' ';
        } else if (op === 'm') {
          var mBack = txt.slice(Math.max(0, i - 64), i);
          var mm = /([\-0-9.]+)\s+([\-0-9.]+)\s*$/.exec(mBack);
          if (mm) {
            var curY = parseFloat(mm[2]);
            if (lastY !== null && Math.abs(curY - lastY) > 1.5) out += '\n';
            else out += ' ';
            lastY = curY;
          }
        }
        i += 2;
      } else {
        i++;
      }
    }
    return out;
  }

  function extractPdfTextFromRaw(bytes) {
    var bin = '';
    var chunkSize = 32768;
    for (var i = 0; i < bytes.length; i += chunkSize) {
      var slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      bin += String.fromCharCode.apply(null, slice);
    }

    var textStreams = [];
    var decompPromises = [];
    var streamRe = /(?:^|[\r\n\s>])stream(?:\r\n|\n|\r)/g;
    var sm;

    while ((sm = streamRe.exec(bin)) !== null) {
      var headerEnd = sm.index;
      var dataStart = sm.index + sm[0].length;
      var endIdx = bin.indexOf('endstream', dataStart);
      if (endIdx < 0) break;
      var dataEnd = endIdx;
      // Strip PDF mandatory EOL immediately before endstream so inflate never chokes on trailing bytes
      while (dataEnd > dataStart && (bin[dataEnd - 1] === '\n' || bin[dataEnd - 1] === '\r')) {
        dataEnd--;
      }
      var dictSlice = bin.slice(Math.max(0, headerEnd - 700), headerEnd);
      streamRe.lastIndex = endIdx + 9;

      if (dataEnd <= dataStart || (dataEnd - dataStart) > 2000000) continue;
      if (/\/FlateDecode\b/i.test(dictSlice) && typeof DecompressionStream !== 'undefined') {
        var sub = bytes.slice(dataStart, dataEnd);
        decompPromises.push(
          (function (buf) {
            function tryFmt(fmt) {
              var ds = new DecompressionStream(fmt);
              var w = ds.writable.getWriter();
              w.write(buf);
              w.close();
              return new Response(ds.readable).arrayBuffer().then(function (ab) {
                var u8 = new Uint8Array(ab);
                if (typeof TextDecoder !== 'undefined') {
                  try { return new TextDecoder('utf-8', { fatal: false }).decode(u8); } catch (e) { /* fallback */ }
                }
                var s = '';
                for (var k = 0; k < u8.length; k += 32768) {
                  s += String.fromCharCode.apply(null, u8.subarray(k, Math.min(k + 32768, u8.length)));
                }
                return s;
              });
            }
            return tryFmt('deflate').catch(function () {
              return tryFmt('deflate-raw');
            }).then(function (txt) {
              if (txt) textStreams.push(txt);
            }).catch(function () { /* skip corrupt/image stream */ });
          })(sub)
        );
      } else if (!/\/DCTDecode|\/JPXDecode|\/JBIG2Decode|\/CCITTFaxDecode/i.test(dictSlice)) {
        textStreams.push(bin.slice(dataStart, dataEnd));
      }
    }

    return Promise.all(decompPromises).then(function () {
      var cmap2 = {};
      var cmap4 = {};
      for (var k = 0; k < textStreams.length; k++) {
        parseCMapText(textStreams[k], cmap2, cmap4);
      }

      var extractedChunks = [];
      for (k = 0; k < textStreams.length; k++) {
        var st = textStreams[k];
        if (/\b(?:Tj|TJ|Td|TD|Tm)\b/.test(st)) {
          var t = extractTextFromPdfContent(st, cmap2, cmap4);
          if (t && t.trim()) extractedChunks.push(t);
        }
      }

      if (!extractedChunks.length && /\b(?:Tj|TJ)\b/.test(bin)) {
        extractedChunks.push(extractTextFromPdfContent(bin, cmap2, cmap4));
      }

      var joined = extractedChunks.join('\n');
      if (joined.replace(/\s+/g, '').length < 60) {
        var printable = bin.match(/[A-Za-z0-9_.,:;+\-*\/()=%<>\s]{8,}/g);
        if (printable) joined += '\n' + printable.join('\n');
      }
      return joined;
    });
  }

  function normalizeForLines(raw) {
    return String(raw || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u00b5\u03bc\uf06d]/g, 'u')
      .replace(/[\u03a9\u2126]/g, 'ohm')
      .replace(/[−–—]/g, '-')
      .replace(/\t+/g, ' ');
  }

  function stripConditions(str) {
    // Remove test-condition key=value (including ranges like VGS=0..18V, TJ=-55..175C)
    return str
      .replace(/\b(?:V[_\s]*GS|V[_\s]*DS|V[_\s]*DD|V[_\s]*R|V[_\s]*CC|I[_\s]*D|I[_\s]*F|I[_\s]*S|T[_\s]*[JC]|f|freq|R[_\s]*G(?:ext)?|L[_\s]*\w*|di\/dt|dv\/dt)\s*[=:@]\s*[+-]?[0-9]+(?:\.[0-9]+)?(?:\s*(?:\.\.|to|~|-)\s*[+-]?[0-9]+(?:\.[0-9]+)?)?\s*(?:k|M|m|u|n|p)?\s*(?:V|A|Hz|ohm|C|°C|A\/us|V\/ns)?/gi, ' ')
      .replace(/\b[A-Za-z_]{1,8}\s*=\s*[+-]?[0-9]+(?:\.[0-9]+)?\s*(?:V|A|Hz|kHz|MHz|ohm|mohm|C|°C)?/gi, ' ')
      .replace(/@?\s*(?:25|100|125|150|175)\s*°?\s*C\b/gi, ' ')
      .replace(/\bTj\s*=\s*-?[0-9]+\s*°?C?/gi, ' ');
  }

  function extractColumnTypBeforeUnit(cleanedSegment, unitRe, minV, maxV, unitScaleFn) {
    var um = unitRe.exec(cleanedSegment);
    if (!um) return null;
    var unit = um[1].toLowerCase();
    var before = cleanedSegment.slice(0, um.index);
    // Tokenize trailing table columns (numbers or dash placeholders '-' / '—')
    var toks = before.match(/(?:^|\s)(?:[0-9]+(?:\.[0-9]+)?|[−\-—])(?=\s|$)/g);
    if (!toks || !toks.length) {
      // Fallback: number directly glued to unit without space (e.g. "27mohm")
      var gm = /([0-9]+(?:\.[0-9]+)?)\s*$/.exec(before);
      if (!gm) return null;
      var sv = unitScaleFn ? unitScaleFn(parseFloat(gm[1]), unit) : parseFloat(gm[1]);
      return (isFinite(sv) && sv >= minV && sv <= maxV) ? { scaled: sv, unit: unit } : null;
    }

    // Take up to the last 3 contiguous column tokens from the tail
    var tailCols = toks.slice(-3).map(function (t) {
      var s = t.trim();
      if (/^[−\-—]$/.test(s)) return null;
      var v = parseFloat(s);
      var sc = unitScaleFn ? unitScaleFn(v, unit) : v;
      return (isFinite(sc) && sc >= minV && sc <= maxV) ? sc : null;
    });

    // 3 columns [Min, Typ, Max]: middle slot [1] is Typ; fallback to first valid
    var chosen = null;
    if (tailCols.length === 3) {
      chosen = tailCols[1] !== null ? tailCols[1] : (tailCols[0] !== null ? tailCols[0] : tailCols[2]);
    } else if (tailCols.length === 2) {
      // 2 columns [Typ, Max] or [Min, Typ] -> prefer first non-null if second is larger or pick non-null
      chosen = tailCols[0] !== null ? tailCols[0] : tailCols[1];
    } else {
      chosen = tailCols[0];
    }
    return chosen !== null ? { scaled: chosen, unit: unit } : null;
  }

  function searchLinesForParam(lines, lineFilterRe, excludeRe, valueUnitRe, minV, maxV, unitScaleFn, preferRe) {
    var unitSrc = valueUnitRe.source;
    // Extract just the unit group from valueUnitRe or build unit-only regex
    var mUnitGroup = /\(([^)]+)\)\s*\\b/.exec(unitSrc);
    var unitRe = mUnitGroup ? new RegExp('\\b(' + mUnitGroup[1] + ')\\b', 'i') : valueUnitRe;

    var bestFallback = null;
    for (var i = 0; i < lines.length; i++) {
      var windows = [lines[i]];
      if (i + 1 < lines.length) windows.push(lines[i] + ' ' + lines[i + 1]);
      for (var w = 0; w < windows.length; w++) {
        var line = windows[w];
        var matchPos = lineFilterRe.exec(line);
        if (!matchPos) continue;
        var afterLabel = line.slice(matchPos.index + matchPos[0].length);
        var cleanedAfter = stripConditions(afterLabel);
        if (excludeRe && excludeRe.test(stripConditions(line))) continue;

        var picked = extractColumnTypBeforeUnit(cleanedAfter, unitRe, minV, maxV, unitScaleFn);
        if (!picked) {
          // Try inline value+unit match as secondary fallback
          var m = valueUnitRe.exec(cleanedAfter);
          if (m && m[1]) {
            var u = (m[2] || '').toLowerCase();
            var sc = unitScaleFn ? unitScaleFn(parseFloat(m[1]), u) : parseFloat(m[1]);
            if (isFinite(sc) && sc >= minV && sc <= maxV) picked = { scaled: sc, unit: u };
          }
        }
        if (!picked) continue;

        if (preferRe && preferRe.test(line)) return picked;
        if (!bestFallback) bestFallback = picked;
        break;
      }
    }
    return bestFallback;
  }

  function guessPartName(fileName, lines) {
    // 1. Filename match against known semiconductor prefixes first
    var cleanFile = fileName ? fileName.replace(/\.[^.]+$/, '') : '';
    if (cleanFile) {
      var fnHit = KNOWN_PART_RE.exec(cleanFile.replace(/[_\s]+/g, ' '));
      if (fnHit && !PART_BLACKLIST.test(fnHit[1].toUpperCase())) {
        return fnHit[1];
      }
    }

    // 2. Scan first 60 lines of extracted text for known semiconductor part codes
    var headTxt = lines.slice(0, 60).join('\n');
    var knownHit = KNOWN_PART_RE.exec(headTxt);
    if (knownHit && !PART_BLACKLIST.test(knownHit[1].toUpperCase())) {
      return knownHit[1];
    }

    // 3. Fallback general part pattern skipping blacklisted tokens (TO247, ISO9001, REV2, etc.)
    var genRe = /\b([A-Z]{2,5}[0-9]{2,5}[A-Z0-9\-]{1,10})\b/g;
    var gm;
    while ((gm = genRe.exec(headTxt)) !== null) {
      var cand = gm[1].toUpperCase();
      if (!PART_BLACKLIST.test(cand) && !/^REV|^FIG|^TAB/.test(cand)) {
        return gm[1];
      }
    }

    // 4. Clean filename stem fallback
    if (cleanFile) {
      var stem = cleanFile
        .replace(/[-_](?:datasheet|ds|rev[\d.]*|en|cn|v\d+.*)$/i, '')
        .replace(/[_]+/g, '-')
        .trim();
      if (stem && stem.length <= 36) return stem;
    }
    return 'CustomMOS-' + String(Date.now()).slice(-4);
  }

  function parseText(rawText, fileName) {
    // Support JSON MOSFET export directly
    var trimmed = String(rawText || '').trim();
    if (trimmed.charAt(0) === '{') {
      try {
        var obj = JSON.parse(trimmed);
        if (obj && (obj.rds25 || obj.vdsMax || obj.params)) {
          var src = obj.rds25 ? obj : (obj.params && obj.params.priDev ? obj.params.priDev : obj);
          if (src && src.rds25) {
            var jsonId = 'custom_' + Date.now();
            return {
              partName: src.name || '导入器件',
              device: {
                id: src.id && !/^lv_100|^sic_|^gan_|^si_/.test(src.id) ? src.id : jsonId,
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
              rawPreview: trimmed.slice(0, 2000)
            };
          }
        }
      } catch (e) { /* fall through to text parser */ }
    }

    var norm = normalizeForLines(rawText);
    var lines = norm.split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    var headJoin = lines.slice(0, 80).join(' ');
    var partName = guessPartName(fileName, lines);

    var ctxHint = partName + ' ' + headJoin;
    var devType = 'Si MOSFET';
    if (/SiC\s*MOSFET|Silicon\s*Carbide|CoolSiC|C[23]M|IM[ZW]|SCT|UF3C|UJ4C|E3M|NVH|G[23]R|B[12]M/i.test(ctxHint)) {
      devType = 'SiC MOSFET';
    } else if (/GaN|HEMT|E-mode\s*GaN|CoolGaN|GS665|IGT|IGW|TPH|EPC/i.test(ctxHint)) {
      devType = 'GaN HEMT';
    } else if (/CoolMOS|SJ[\s-]*MOSFET|Superjunction/i.test(ctxHint)) {
      devType = 'Si SJ-MOSFET';
    }

    var extracted = [];
    var warnings = [];
    var hits = {};

    // 1. Vds max (V)
    var vdsRes = searchLinesForParam(
      lines,
      /(?:V[_\s]*(?:\(BR\))?\s*DSS?\b|Drain[\-\s]*Source\s*(?:Breakdown\s*)?Voltage)/i,
      /V[_\s]*DS\s*[=<]/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(V)\b/,
      20, 2500
    );
    if (!vdsRes) {
      var vHeader = /\b(40|60|80|100|120|150|200|250|400|500|600|650|700|750|900|1000|1200|1700)\s*V\b/.exec(ctxHint);
      if (vHeader) vdsRes = { scaled: parseFloat(vHeader[1]) };
    }
    var vdsMax = vdsRes ? vdsRes.scaled : (devType === 'SiC MOSFET' ? 650 : 100);
    if (vdsRes) { hits.vdsMax = true; extracted.push('Vds=' + vdsMax + 'V'); } else warnings.push('Vds');

    // 2. Rds(on) @ 25°C (Ohm) — also recognize Adobe Symbol-font 'mW' on RDS(on) lines
    var rdsScale = function (val, unit) {
      if (unit === 'mohm' || unit === 'mw') return val * 1e-3;
      return val > 1.8 ? val * 1e-3 : val;
    };
    var rdsRes = searchLinesForParam(
      lines,
      /(?:R[_\s]*DS\s*\(on\)|Drain[\-\s]*Source\s*On[\-\s]*(?:State\s*)?Resistance|Static\s*Drain)/i,
      /Tj\s*=\s*(?:125|150|175)/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(mohm|ohm|mW)\b/i,
      0.0002, 5.0,
      rdsScale,
      /25\s*°?\s*C|typ/i
    );
    var rds25 = rdsRes ? rdsRes.scaled : (devType === 'SiC MOSFET' ? 0.025 : 0.005);
    if (rdsRes) { hits.rds25 = true; extracted.push('Rds=' + (rds25 * 1e3).toFixed(1) + 'mΩ'); } else warnings.push('Rds(on)');

    // 3. Rise / Fall times tr, tf (s)
    var tScale = function (val, unit) { return unit === 'us' ? val * 1e-6 : val * 1e-9; };
    var trRes = searchLinesForParam(
      lines,
      /(?:\bt[_\s]*r\b|Rise\s*Time)/i,
      /\bt[_\s]*rr\b|reverse\s*recovery/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(ns|us)\b/i,
      0.5e-9, 800e-9,
      tScale
    );
    var tr = trRes ? trRes.scaled : (devType === 'GaN HEMT' ? 6e-9 : 15e-9);
    if (trRes) { hits.tr = true; extracted.push('tr=' + (tr * 1e9).toFixed(0) + 'ns'); } else warnings.push('tr');

    var tfRes = searchLinesForParam(
      lines,
      /(?:\bt[_\s]*f\b|Fall\s*Time)/i,
      /t[_\s]*rr/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(ns|us)\b/i,
      0.5e-9, 800e-9,
      tScale
    );
    var tf = tfRes ? tfRes.scaled : tr * 0.85;
    if (tfRes) { hits.tf = true; extracted.push('tf=' + (tf * 1e9).toFixed(0) + 'ns'); } else warnings.push('tf');

    // 4. Coss (F)
    var cScale = function (val, unit) { return unit === 'nf' ? val * 1e-9 : val * 1e-12; };
    var cossRes = searchLinesForParam(
      lines,
      /(?:\bC[_\s]*oss\b|Output\s*Capacitance)/i,
      /\bC[_\s]*(?:iss|rss)\b|E[_\s]*oss/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(pF|nF)\b/i,
      5e-12, 50e-9,
      cScale
    );
    var coss = cossRes ? cossRes.scaled : (vdsMax <= 200 ? 1200e-12 : 160e-12);
    if (cossRes) { hits.coss = true; extracted.push('Coss=' + (coss * 1e12).toFixed(0) + 'pF'); } else warnings.push('Coss');

    // 5. Qrr (C)
    var qScale = function (val, unit) { return unit === 'uc' ? val * 1e-6 : val * 1e-9; };
    var qrrRes = searchLinesForParam(
      lines,
      /(?:\bQ[_\s]*rr\b|Reverse\s*Recovery\s*Charge)/i,
      null,
      /([0-9]+(?:\.[0-9]+)?)\s*(nC|uC)\b/i,
      0, 5e-6,
      qScale
    );
    var qrr = qrrRes ? qrrRes.scaled : (devType === 'GaN HEMT' ? 0 : 90e-9);
    if (qrrRes) { hits.qrr = true; extracted.push('Qrr=' + (qrr * 1e9).toFixed(0) + 'nC'); } else warnings.push('Qrr');

    // 6. Qg total (C)
    var qgRes = searchLinesForParam(
      lines,
      /(?:\bQ[_\s]*g(?:\(tot\))?\b|Total\s*Gate\s*Charge)/i,
      /\bQ[_\s]*(?:gs|gd|rr|oss)\b/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(nC)\b/i,
      0.5e-9, 1000e-9,
      qScale
    );
    var qg = qgRes ? qgRes.scaled : (devType === 'GaN HEMT' ? 8e-9 : 68e-9);
    if (qgRes) { hits.qg = true; extracted.push('Qg=' + (qg * 1e9).toFixed(1) + 'nC'); } else warnings.push('Qg');

    // 7. Vf / Vsd (V)
    var vfRes = searchLinesForParam(
      lines,
      /(?:\bV[_\s]*SD\b|\bV[_\s]*F\b|Diode\s*Forward\s*Voltage)/i,
      /\bV[_\s]*(?:GS|DS)\b/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(V)\b/i,
      0.3, 8.0
    );
    var vf = vfRes ? vfRes.scaled : (devType === 'SiC MOSFET' ? 3.2 : (devType === 'GaN HEMT' ? 2.4 : 0.9));
    if (vfRes) { hits.vf = true; extracted.push('Vf=' + vf.toFixed(2) + 'V'); } else warnings.push('Vf');

    // 8. Vgs drive voltage (V)
    var vgsRes = searchLinesForParam(
      lines,
      /\bV[_\s]*GS(?:\(op\)|nom)?\b/i,
      /\bV[_\s]*GS\(th\)/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(V)\b/i,
      4.5, 25
    );
    var vgs = vgsRes ? vgsRes.scaled : (devType === 'SiC MOSFET' ? 18 : (devType === 'GaN HEMT' ? 6 : 10));
    if (vgsRes) hits.vgs = true;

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
      rawPreview: lines.slice(0, 60).join('\n').slice(0, 2000)
    };
  }

  function parseFile(file) {
    if (!file) return Promise.reject(new Error('未选择文件'));
    var name = file.name || '';
    var lower = name.toLowerCase();
    if (lower.endsWith('.pdf')) {
      return file.arrayBuffer().then(function (buf) {
        return extractPdfTextFromRaw(new Uint8Array(buf));
      }).then(function (txt) {
        return parseText(txt, name);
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
