(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function normalizeText(raw) {
    return String(raw || '')
      .replace(/\r/g, '\n')
      .replace(/[\u00b5\u03bc]/g, 'u')
      .replace(/[\u03a9\u2126]/g, 'ohm')
      .replace(/\s+/g, ' ');
  }

  function unescapePdfLiteral(s) {
    return s
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\([()\\])/g, '$1')
      .replace(/\\([0-7]{1,3})/g, function (_, oct) {
        return String.fromCharCode(parseInt(oct, 8));
      });
  }

  function extractPdfTextFromRaw(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);

    var chunks = [];
    // Extract text inside Tj / TJ PDF operators from uncompressed/decompressed content
    function collectFromContent(txt) {
      var tjRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
      var m;
      while ((m = tjRe.exec(txt)) !== null) {
        chunks.push(unescapePdfLiteral(m[1]));
      }
      var tjArrRe = /\[([^\]]+)\]\s*TJ/g;
      while ((m = tjArrRe.exec(txt)) !== null) {
        var inner = m[1];
        var litRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
        var lm;
        var part = '';
        while ((lm = litRe.exec(inner)) !== null) {
          part += unescapePdfLiteral(lm[1]);
        }
        if (part) chunks.push(part);
      }
    }

    collectFromContent(bin);

    // Find FlateDecode or general binary streams and decompress with DecompressionStream
    var streamTasks = [];
    if (typeof DecompressionStream !== 'undefined') {
      var pos = 0;
      while (true) {
        var sIdx = bin.indexOf('stream', pos);
        if (sIdx < 0) break;
        var dictSlice = bin.slice(Math.max(0, sIdx - 280), sIdx);
        var dataStart = sIdx + 6;
        if (bin[dataStart] === '\r' && bin[dataStart + 1] === '\n') dataStart += 2;
        else if (bin[dataStart] === '\n' || bin[dataStart] === '\r') dataStart += 1;
        var eIdx = bin.indexOf('endstream', dataStart);
        if (eIdx < 0) break;
        pos = eIdx + 9;
        if (/FlateDecode/i.test(dictSlice) && eIdx > dataStart && (eIdx - dataStart) < 1200000) {
          var sub = bytes.slice(dataStart, eIdx);
          streamTasks.push(
            (function (buf) {
              function tryFmt(fmt) {
                var ds = new DecompressionStream(fmt);
                var w = ds.writable.getWriter();
                w.write(buf);
                w.close();
                return new Response(ds.readable).text();
              }
              return tryFmt('deflate').catch(function () {
                return tryFmt('deflate-raw');
              }).then(function (txt) {
                collectFromContent(txt);
              }).catch(function () { /* skip non-text stream */ });
            })(sub)
          );
        }
      }
    }

    return Promise.all(streamTasks).then(function () {
      var joined = chunks.join(' ');
      if (joined.length < 80) {
        // Fallback: printable ASCII sequences in raw binary
        var printable = bin.match(/[A-Za-z0-9_.,:;+\-*/()=%<>\s]{6,}/g);
        if (printable) joined += ' ' + printable.join(' ');
      }
      return joined;
    });
  }

  function matchNumber(text, patterns, minV, maxV) {
    for (var i = 0; i < patterns.length; i++) {
      var m = patterns[i].exec(text);
      if (m && m[1]) {
        var val = parseFloat(m[1].replace(/,/g, ''));
        if (isFinite(val) && (minV === undefined || val >= minV) && (maxV === undefined || val <= maxV)) {
          var unit = (m[2] || '').toLowerCase();
          return { val: val, unit: unit, raw: m[0] };
        }
      }
    }
    return null;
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
              warnings: []
            };
          }
        }
      } catch (e) { /* fall through to text regex parser */ }
    }

    var text = normalizeText(rawText);
    var extracted = [];
    var warnings = [];

    // Part number guess
    var baseTitle = fileName ? fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() : '';
    var partMatch = /\b([A-Z]{2,5}[0-9]{2,5}[A-Z0-9\-]{1,10})\b/.exec(text);
    var partName = partMatch ? partMatch[1] : (baseTitle || ('CustomMOS-' + String(Date.now()).slice(-4)));

    // Type detection
    var devType = 'Si MOSFET';
    if (/SiC\s*MOSFET|Silicon\s*Carbide|C3M|IMZ|SCT|UF3C|E3M|NVHL|G3R/i.test(text + ' ' + baseTitle)) {
      devType = 'SiC MOSFET';
    } else if (/GaN|HEMT|E-mode\s*GaN|GS665|GAN|IGT|TP65|EPC/i.test(text + ' ' + baseTitle)) {
      devType = 'GaN HEMT';
    } else if (/CoolMOS|SJ[\s-]*MOSFET|Superjunction/i.test(text + ' ' + baseTitle)) {
      devType = 'Si SJ-MOSFET';
    }

    // Vds_max (V)
    var vdsRes = matchNumber(text, [
      /V[_\s]*(?:DS|DSS|BR\(?DSS\)?)[^0-9]{0,28}([0-9]{2,4}(?:\.[0-9]+)?)\s*(V)\b/i,
      /Drain[\-\s]*Source\s*(?:Breakdown\s*)?Voltage[^0-9]{0,25}([0-9]{2,4})\s*(V)\b/i,
      /\b(40|60|80|100|120|150|200|250|400|500|600|650|750|900|1000|1200|1700)\s*V\b/
    ], 20, 2500);
    var vdsMax = vdsRes ? vdsRes.val : (devType === 'SiC MOSFET' ? 650 : 100);
    if (vdsRes) extracted.push('Vds=' + vdsMax + 'V'); else warnings.push('Vds');

    // Rds(on) @25C -> Ohm
    var rdsRes = matchNumber(text, [
      /R[_\s]*DS\(on\)[^0-9]{0,40}(?:typ\.?|typical)?[^0-9]{0,16}([0-9]+(?:\.[0-9]+)?)\s*(mohm|ohm)\b/i,
      /On[\-\s]*State\s*Resistance[^0-9]{0,35}([0-9]+(?:\.[0-9]+)?)\s*(mohm|ohm)\b/i,
      /([0-9]+(?:\.[0-9]+)?)\s*(mohm)\b/i
    ], 0.05, 5000);
    var rds25;
    if (rdsRes) {
      rds25 = rdsRes.unit === 'mohm' ? rdsRes.val * 1e-3 : (rdsRes.val > 1.5 ? rdsRes.val * 1e-3 : rdsRes.val);
      extracted.push('Rds=' + (rds25 * 1e3).toFixed(1) + 'mΩ');
    } else {
      rds25 = devType === 'SiC MOSFET' ? 0.025 : 0.005;
      warnings.push('Rds(on)');
    }

    // Rise / Fall times tr, tf (ns -> s)
    var trRes = matchNumber(text, [
      /\bt[_\s]*r\b[^0-9]{0,25}(?:rise\s*time)?[^0-9]{0,20}([0-9]+(?:\.[0-9]+)?)\s*(ns|us)\b/i,
      /Rise\s*Time[^0-9]{0,25}([0-9]+(?:\.[0-9]+)?)\s*(ns|us)\b/i
    ], 0.5, 500);
    var tr = trRes ? trRes.val * (trRes.unit === 'us' ? 1e-6 : 1e-9) : (devType === 'GaN HEMT' ? 6e-9 : 14e-9);
    if (trRes) extracted.push('tr=' + (tr * 1e9).toFixed(0) + 'ns'); else warnings.push('tr');

    var tfRes = matchNumber(text, [
      /\bt[_\s]*f\b[^0-9]{0,25}(?:fall\s*time)?[^0-9]{0,20}([0-9]+(?:\.[0-9]+)?)\s*(ns|us)\b/i,
      /Fall\s*Time[^0-9]{0,25}([0-9]+(?:\.[0-9]+)?)\s*(ns|us)\b/i
    ], 0.5, 500);
    var tf = tfRes ? tfRes.val * (tfRes.unit === 'us' ? 1e-6 : 1e-9) : tr * 0.85;
    if (tfRes) extracted.push('tf=' + (tf * 1e9).toFixed(0) + 'ns'); else warnings.push('tf');

    // Coss (pF or nF -> F)
    var cossRes = matchNumber(text, [
      /C[_\s]*oss\b[^0-9]{0,35}([0-9]+(?:\.[0-9]+)?)\s*(pF|nF)\b/i,
      /Output\s*Capacitance[^0-9]{0,30}([0-9]+(?:\.[0-9]+)?)\s*(pF|nF)\b/i
    ], 1, 50000);
    var coss = cossRes ? cossRes.val * (cossRes.unit === 'nf' ? 1e-9 : 1e-12) : (vdsMax <= 200 ? 1200e-12 : 160e-12);
    if (cossRes) extracted.push('Coss=' + (coss * 1e12).toFixed(0) + 'pF'); else warnings.push('Coss');

    // Qrr (nC or uC -> C)
    var qrrRes = matchNumber(text, [
      /Q[_\s]*rr\b[^0-9]{0,35}([0-9]+(?:\.[0-9]+)?)\s*(nC|uC)\b/i,
      /Reverse\s*Recovery\s*Charge[^0-9]{0,30}([0-9]+(?:\.[0-9]+)?)\s*(nC|uC)\b/i
    ], 0, 5000);
    var qrr = qrrRes ? qrrRes.val * (qrrRes.unit === 'uc' ? 1e-6 : 1e-9) : (devType === 'GaN HEMT' ? 0 : 90e-9);
    if (qrrRes) extracted.push('Qrr=' + (qrr * 1e9).toFixed(0) + 'nC'); else warnings.push('Qrr');

    // Qg (nC -> C)
    var qgRes = matchNumber(text, [
      /Q[_\s]*g(?:\(tot\))?\b[^0-9]{0,35}([0-9]+(?:\.[0-9]+)?)\s*(nC)\b/i,
      /Total\s*Gate\s*Charge[^0-9]{0,30}([0-9]+(?:\.[0-9]+)?)\s*(nC)\b/i
    ], 0.5, 1000);
    var qg = qgRes ? qgRes.val * 1e-9 : (devType === 'GaN HEMT' ? 8e-9 : 68e-9);
    if (qgRes) extracted.push('Qg=' + (qg * 1e9).toFixed(1) + 'nC'); else warnings.push('Qg');

    // Body diode forward voltage Vf / Vsd (V)
    var vfRes = matchNumber(text, [
      /V[_\s]*(?:SD|F)\b[^0-9]{0,35}([0-9]+(?:\.[0-9]+)?)\s*(V)\b/i,
      /Diode\s*Forward\s*Voltage[^0-9]{0,30}([0-9]+(?:\.[0-9]+)?)\s*(V)\b/i
    ], 0.3, 8.0);
    var vf = vfRes ? vfRes.val : (devType === 'SiC MOSFET' ? 3.2 : (devType === 'GaN HEMT' ? 2.4 : 0.9));
    if (vfRes) extracted.push('Vf=' + vf.toFixed(2) + 'V'); else warnings.push('Vf');

    // Gate drive voltage Vgs (V)
    var vgsRes = matchNumber(text, [
      /V[_\s]*GS(?:\(op\))?[^0-9]{0,25}([0-9]+(?:\.[0-9]+)?)\s*(V)\b/i
    ], 4.5, 25);
    var vgs = vgsRes ? vgsRes.val : (devType === 'SiC MOSFET' ? 18 : (devType === 'GaN HEMT' ? 6 : 10));

    var idSlug = partName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    var devId = 'custom_' + (idSlug || 'mos') + '_' + String(Date.now()).slice(-4);
    var label = partName + ' ' + Math.round(vdsMax) + 'V/' + ((rds25 * 1e3) < 10 ? (rds25 * 1e3).toFixed(1) : (rds25 * 1e3).toFixed(0)) + 'mΩ (' + devType + ')';

    return {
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
      warnings: warnings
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
