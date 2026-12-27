(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // ==================== 1. Pure-JS AutoCAD ASCII DXF Parser ====================
  // Supports $INSUNITS, LINE, LWPOLYLINE, POLYLINE/VERTEX, CIRCLE, ARC
  function parseDXF(text) {
    var lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var pairs = [];
    for (var i = 0; i + 1 < lines.length; i += 2) {
      var code = parseInt(lines[i].trim(), 10);
      if (!isFinite(code)) continue;
      pairs.push([code, lines[i + 1].trim()]);
    }

    // Detect $INSUNITS from HEADER (1=inch, 4=mm, 5=cm, 6=m)
    var unitScale = 1.0;
    var unitLabel = 'mm';
    for (i = 0; i < pairs.length - 1; i++) {
      if (pairs[i][0] === 9 && pairs[i][1] === '$INSUNITS') {
        for (var j = i + 1; j < Math.min(i + 6, pairs.length); j++) {
          if (pairs[j][0] === 70) {
            var uCode = parseInt(pairs[j][1], 10);
            if (uCode === 1) { unitScale = 25.4; unitLabel = 'inch→mm'; }
            else if (uCode === 5) { unitScale = 10.0; unitLabel = 'cm→mm'; }
            else if (uCode === 6) { unitScale = 1000.0; unitLabel = 'm→mm'; }
            break;
          }
        }
        break;
      }
    }

    var segments = [];
    var circles = [];
    var inEntities = false;
    var idx = 0;

    function pushArcSegs(cx, cy, r, a0Deg, a1Deg) {
      var a0 = a0Deg * Math.PI / 180;
      var a1 = a1Deg * Math.PI / 180;
      while (a1 <= a0) a1 += Math.PI * 2;
      var steps = Math.max(8, Math.min(48, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 36)));
      var px = cx + r * Math.cos(a0), py = cy + r * Math.sin(a0);
      for (var k = 1; k <= steps; k++) {
        var ang = a0 + (a1 - a0) * (k / steps);
        var nx = cx + r * Math.cos(ang), ny = cy + r * Math.sin(ang);
        segments.push([px * unitScale, py * unitScale, nx * unitScale, ny * unitScale]);
        px = nx; py = ny;
      }
    }

    while (idx < pairs.length) {
      var c = pairs[idx][0], v = pairs[idx][1];
      if (c === 2 && v === 'ENTITIES') { inEntities = true; idx++; continue; }
      if (c === 0 && v === 'ENDSEC' && inEntities) { inEntities = false; idx++; continue; }
      if (!inEntities) { idx++; continue; }

      if (c === 0) {
        var entType = v;
        idx++;
        var entData = [];
        while (idx < pairs.length && pairs[idx][0] !== 0) {
          entData.push(pairs[idx]);
          idx++;
        }

        if (entType === 'LINE') {
          var x1 = 0, y1 = 0, x2 = 0, y2 = 0, has1 = false, has2 = false;
          for (var e = 0; e < entData.length; e++) {
            var ec = entData[e][0], ev = parseFloat(entData[e][1]);
            if (ec === 10) { x1 = ev; has1 = true; }
            else if (ec === 20) y1 = ev;
            else if (ec === 11) { x2 = ev; has2 = true; }
            else if (ec === 21) y2 = ev;
          }
          if (has1 && has2 && Math.hypot(x2 - x1, y2 - y1) > 1e-6) {
            segments.push([x1 * unitScale, y1 * unitScale, x2 * unitScale, y2 * unitScale]);
          }
        } else if (entType === 'LWPOLYLINE') {
          var pts = [];
          var closed = false;
          var curX = null;
          for (e = 0; e < entData.length; e++) {
            ec = entData[e][0]; ev = parseFloat(entData[e][1]);
            if (ec === 70) closed = (parseInt(entData[e][1], 10) & 1) === 1;
            else if (ec === 10) curX = ev;
            else if (ec === 20 && curX !== null) {
              pts.push([curX * unitScale, ev * unitScale]);
              curX = null;
            }
          }
          for (var p = 0; p + 1 < pts.length; p++) {
            segments.push([pts[p][0], pts[p][1], pts[p + 1][0], pts[p + 1][1]]);
          }
          if (closed && pts.length >= 3) {
            segments.push([pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1]]);
          }
        } else if (entType === 'POLYLINE') {
          var polyPts = [];
          var polyClosed = false;
          for (e = 0; e < entData.length; e++) {
            if (entData[e][0] === 70) polyClosed = (parseInt(entData[e][1], 10) & 1) === 1;
          }
          while (idx < pairs.length && !(pairs[idx][0] === 0 && pairs[idx][1] === 'SEQEND')) {
            if (pairs[idx][0] === 0 && pairs[idx][1] === 'VERTEX') {
              idx++;
              var vx = null, vy = null;
              while (idx < pairs.length && pairs[idx][0] !== 0) {
                if (pairs[idx][0] === 10) vx = parseFloat(pairs[idx][1]);
                else if (pairs[idx][0] === 20) vy = parseFloat(pairs[idx][1]);
                idx++;
              }
              if (vx !== null && vy !== null) polyPts.push([vx * unitScale, vy * unitScale]);
            } else {
              idx++;
            }
          }
          for (p = 0; p + 1 < polyPts.length; p++) {
            segments.push([polyPts[p][0], polyPts[p][1], polyPts[p + 1][0], polyPts[p + 1][1]]);
          }
          if (polyClosed && polyPts.length >= 3) {
            segments.push([polyPts[polyPts.length - 1][0], polyPts[polyPts.length - 1][1], polyPts[0][0], polyPts[0][1]]);
          }
        } else if (entType === 'CIRCLE') {
          var ccx = 0, ccy = 0, cr = 0;
          for (e = 0; e < entData.length; e++) {
            ec = entData[e][0]; ev = parseFloat(entData[e][1]);
            if (ec === 10) ccx = ev;
            else if (ec === 20) ccy = ev;
            else if (ec === 40) cr = ev;
          }
          if (cr > 1e-4) {
            circles.push({ cx: ccx * unitScale, cy: ccy * unitScale, r: cr * unitScale });
            pushArcSegs(ccx, ccy, cr, 0, 360);
          }
        } else if (entType === 'ARC') {
          var acx = 0, acy = 0, ar = 0, sa = 0, ea = 360;
          for (e = 0; e < entData.length; e++) {
            ec = entData[e][0]; ev = parseFloat(entData[e][1]);
            if (ec === 10) acx = ev;
            else if (ec === 20) acy = ev;
            else if (ec === 40) ar = ev;
            else if (ec === 50) sa = ev;
            else if (ec === 51) ea = ev;
          }
          if (ar > 1e-4) pushArcSegs(acx, acy, ar, sa, ea);
        }
        continue;
      }
      idx++;
    }

    if (!segments.length) throw new Error('未能从 DXF 文件的 ENTITIES 段解析到有效线段/多段线/圆');
    return { format: 'DXF (' + unitLabel + ')', segments: segments, circles: circles, unitScale: unitScale };
  }

  // ==================== 2. Pure-JS SVG Vector Drawing Parser ====================
  function parseSVG(text) {
    var src = String(text || '');
    var segments = [];
    var circles = [];

    function getAttr(tagStr, name) {
      var re = new RegExp('\\b' + name + '\\s*=\\s*["\']([^"\']+)["\']', 'i');
      var m = re.exec(tagStr);
      return m ? m[1] : null;
    }

    // Parse optional mm/viewBox scale
    var svgOpen = /<svg\b[^>]*>/i.exec(src);
    var scaleX = 1.0, scaleY = 1.0;
    if (svgOpen) {
      var vb = getAttr(svgOpen[0], 'viewBox');
      var wStr = getAttr(svgOpen[0], 'width');
      var hStr = getAttr(svgOpen[0], 'height');
      if (vb && wStr && wStr.indexOf('mm') >= 0) {
        var vbNums = vb.trim().split(/[\s,]+/).map(parseFloat);
        var wMm = parseFloat(wStr);
        var hMm = hStr && hStr.indexOf('mm') >= 0 ? parseFloat(hStr) : wMm;
        if (vbNums.length === 4 && vbNums[2] > 0 && wMm > 0) {
          scaleX = wMm / vbNums[2];
          scaleY = (vbNums[3] > 0 && hMm > 0) ? (hMm / vbNums[3]) : scaleX;
        }
      }
    }

    function addSeg(x1, y1, x2, y2) {
      if (Math.hypot(x2 - x1, y2 - y1) > 1e-6) {
        // Flip Y so up is +Y (matching DXF/engineering convention)
        segments.push([x1 * scaleX, -y1 * scaleY, x2 * scaleX, -y2 * scaleY]);
      }
    }

    // <rect>
    var reRect = /<rect\b[^>]*>/gi, m;
    while ((m = reRect.exec(src)) !== null) {
      var rx = parseFloat(getAttr(m[0], 'x') || '0');
      var ry = parseFloat(getAttr(m[0], 'y') || '0');
      var rw = parseFloat(getAttr(m[0], 'width') || '0');
      var rh = parseFloat(getAttr(m[0], 'height') || '0');
      if (rw > 0 && rh > 0) {
        addSeg(rx, ry, rx + rw, ry);
        addSeg(rx + rw, ry, rx + rw, ry + rh);
        addSeg(rx + rw, ry + rh, rx, ry + rh);
        addSeg(rx, ry + rh, rx, ry);
      }
    }

    // <line>
    var reLine = /<line\b[^>]*>/gi;
    while ((m = reLine.exec(src)) !== null) {
      addSeg(
        parseFloat(getAttr(m[0], 'x1') || '0'), parseFloat(getAttr(m[0], 'y1') || '0'),
        parseFloat(getAttr(m[0], 'x2') || '0'), parseFloat(getAttr(m[0], 'y2') || '0')
      );
    }

    // <polygon> & <polyline>
    var rePoly = /<(polygon|polyline)\b[^>]*>/gi;
    while ((m = rePoly.exec(src)) !== null) {
      var isClosed = m[1].toLowerCase() === 'polygon';
      var ptsStr = getAttr(m[0], 'points') || '';
      var nums = ptsStr.trim().split(/[\s,]+/).map(parseFloat).filter(isFinite);
      for (var i = 0; i + 3 < nums.length; i += 2) {
        addSeg(nums[i], nums[i + 1], nums[i + 2], nums[i + 3]);
      }
      if (isClosed && nums.length >= 6) {
        addSeg(nums[nums.length - 2], nums[nums.length - 1], nums[0], nums[1]);
      }
    }

    // <circle>
    var reCirc = /<circle\b[^>]*>/gi;
    while ((m = reCirc.exec(src)) !== null) {
      var cx = parseFloat(getAttr(m[0], 'cx') || '0');
      var cy = parseFloat(getAttr(m[0], 'cy') || '0');
      var cr = parseFloat(getAttr(m[0], 'r') || '0');
      if (cr > 0) {
        circles.push({ cx: cx * scaleX, cy: -cy * scaleY, r: cr * scaleX });
        var nSeg = 32;
        for (i = 0; i < nSeg; i++) {
          var a0 = (i / nSeg) * Math.PI * 2;
          var a1 = ((i + 1) / nSeg) * Math.PI * 2;
          addSeg(cx + cr * Math.cos(a0), cy + cr * Math.sin(a0), cx + cr * Math.cos(a1), cy + cr * Math.sin(a1));
        }
      }
    }

    // <path d="..."> (M, L, H, V, C, Q, Z)
    var rePath = /<path\b[^>]*>/gi;
    while ((m = rePath.exec(src)) !== null) {
      var dStr = getAttr(m[0], 'd') || '';
      var tokens = dStr.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
      if (!tokens) continue;
      var ti = 0, cmd = '', px = 0, py = 0, sx = 0, sy = 0;
      var nextNum = function () { return ti < tokens.length ? parseFloat(tokens[ti++]) : 0; };
      while (ti < tokens.length) {
        if (/^[a-zA-Z]$/.test(tokens[ti])) cmd = tokens[ti++];
        if (cmd === 'M' || cmd === 'm') {
          var nx = nextNum(), ny = nextNum();
          px = cmd === 'm' ? (px + nx) : nx;
          py = cmd === 'm' ? (py + ny) : ny;
          sx = px; sy = py;
          cmd = cmd === 'm' ? 'l' : 'L';
        } else if (cmd === 'L' || cmd === 'l') {
          nx = nextNum(); ny = nextNum();
          var tx = cmd === 'l' ? (px + nx) : nx;
          var ty = cmd === 'l' ? (py + ny) : ny;
          addSeg(px, py, tx, ty);
          px = tx; py = ty;
        } else if (cmd === 'H' || cmd === 'h') {
          nx = nextNum();
          tx = cmd === 'h' ? (px + nx) : nx;
          addSeg(px, py, tx, py);
          px = tx;
        } else if (cmd === 'V' || cmd === 'v') {
          ny = nextNum();
          ty = cmd === 'v' ? (py + ny) : ny;
          addSeg(px, py, px, ty);
          py = ty;
        } else if (cmd === 'C' || cmd === 'c') {
          var x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), x3 = nextNum(), y3 = nextNum();
          if (cmd === 'c') { x1 += px; y1 += py; x2 += px; y2 += py; x3 += px; y3 += py; }
          var lx = px, ly = py;
          for (var s = 1; s <= 8; s++) {
            var u = s / 8, mu = 1 - u;
            var bx = mu * mu * mu * px + 3 * mu * mu * u * x1 + 3 * mu * u * u * x2 + u * u * u * x3;
            var by = mu * mu * mu * py + 3 * mu * mu * u * y1 + 3 * mu * u * u * y2 + u * u * u * y3;
            addSeg(lx, ly, bx, by);
            lx = bx; ly = by;
          }
          px = x3; py = y3;
        } else if (cmd === 'Q' || cmd === 'q') {
          var qx1 = nextNum(), qy1 = nextNum(), qx2 = nextNum(), qy2 = nextNum();
          if (cmd === 'q') { qx1 += px; qy1 += py; qx2 += px; qy2 += py; }
          lx = px; ly = py;
          for (s = 1; s <= 6; s++) {
            u = s / 6; mu = 1 - u;
            bx = mu * mu * px + 2 * mu * u * qx1 + u * u * qx2;
            by = mu * mu * py + 2 * mu * u * qy1 + u * u * qy2;
            addSeg(lx, ly, bx, by);
            lx = bx; ly = by;
          }
          px = qx2; py = qy2;
        } else if (cmd === 'Z' || cmd === 'z') {
          addSeg(px, py, sx, sy);
          px = sx; py = sy;
          cmd = '';
        } else {
          ti++;
        }
      }
    }

    if (!segments.length) throw new Error('未能从 SVG 平面图中解析到有效图形轮廓');
    return { format: 'SVG (矢量平面图)', segments: segments, circles: circles, unitScale: scaleX };
  }

  // ==================== 3. 2D Vector Core Profile Auto-Analyzer ====================
  // Rasterizes 2D DXF/SVG segments via exact scanline fill and extracts outerL, outerH, bw, hw, legs & shared legs!
  function analyzeVectorDrawing(parsed, opts) {
    opts = opts || {};
    var segs = parsed.segments || [];
    var circles = parsed.circles || [];
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (s[0] < minX) minX = s[0]; if (s[0] > maxX) maxX = s[0];
      if (s[2] < minX) minX = s[2]; if (s[2] > maxX) maxX = s[2];
      if (s[1] < minY) minY = s[1]; if (s[1] > maxY) maxY = s[1];
      if (s[3] < minY) minY = s[3]; if (s[3] > maxY) maxY = s[3];
    }
    var rawW = Math.max(maxX - minX, 1e-3);
    var rawH = Math.max(maxY - minY, 1e-3);
    var scale = (opts.targetOuterL && opts.targetOuterL > 0) ? (opts.targetOuterL / rawW) : (opts.scaleOverride || 1.0);
    var outerL = rawW * scale;
    var outerH = rawH * scale;

    // Check concentric-circle Toroid 2D drawing first!
    if (circles.length >= 2) {
      var sortedC = circles.slice().sort(function (a, b) { return b.r - a.r; });
      var cOut = sortedC[0], cIn = sortedC[1];
      var centerDist = Math.hypot(cOut.cx - cIn.cx, cOut.cy - cIn.cy);
      if (centerDist < cOut.r * 0.15 && cIn.r > cOut.r * 0.25 && cIn.r < cOut.r * 0.90) {
        var od = 2 * cOut.r * scale;
        var id = 2 * cIn.r * scale;
        var hRing = opts.depthMm > 0 ? opts.depthMm : Math.max(od * 0.35, 8);
        var iecT = DABCyclo.MagMesh.computeIEC60205({ kind: 'TOROID', outerL: od, innerD: id, outerH: hRing });
        return {
          detectedKind: 'TOROID',
          outerL: Number(od.toFixed(1)),
          outerH: Number(hRing.toFixed(1)),
          depthMm: Number(hRing.toFixed(1)),
          innerD: Number(id.toFixed(1)),
          bw: iecT.bw,
          hw: iecT.hw,
          centerDim: iecT.centerDim,
          outerLegW: iecT.centerDim,
          yokeH: iecT.centerDim,
          isRoundCenter: false,
          legs: [{ role: '环形磁芯截面', widthMm: iecT.centerDim }],
          sharedLeg: null,
          iec: iecT,
          bounds: { minX: minX, maxX: maxX, minY: minY, maxY: maxY },
          method: parsed.format + ' 同心圆环形磁芯自动识别 + IEC 60205'
        };
      }
    }

    // Scanline rasterize closed 2D front-elevation contour onto 140 x 140 grid
    var G = 140;
    var mask = new Uint8Array(G * G);
    var cellW = rawW / G;
    var cellH = rawH / G;
    var xCross = [];
    var filledTotal = 0;

    for (var iy = 0; iy < G; iy++) {
      var yc = minY + (iy + 0.5) * cellH;
      xCross.length = 0;
      for (i = 0; i < segs.length; i++) {
        s = segs[i];
        var y0 = s[1], y1 = s[3];
        if ((y0 <= yc && y1 > yc) || (y1 <= yc && y0 > yc)) {
          var t = (yc - y0) / (y1 - y0);
          xCross.push(s[0] + t * (s[2] - s[0]));
        }
      }
      if (xCross.length < 2) continue;
      xCross.sort(function (a, b) { return a - b; });
      var rowOff = iy * G;
      for (var k = 0; k + 1 < xCross.length; k += 2) {
        var ix0 = clamp(Math.floor((xCross[k] - minX) / cellW), 0, G - 1);
        var ix1 = clamp(Math.floor((xCross[k + 1] - minX) / cellW), 0, G - 1);
        for (var ix = ix0; ix <= ix1; ix++) {
          if (!mask[rowOff + ix]) { mask[rowOff + ix] = 1; filledTotal++; }
        }
      }
    }

    // Analyze horizontal row runs (solid leg intervals per row)
    var rowRuns = [];
    var maxFillRow = 0;
    for (iy = 0; iy < G; iy++) {
      var runs = [];
      var inRun = false, rStart = 0, rowCount = 0;
      rowOff = iy * G;
      for (ix = 0; ix < G; ix++) {
        if (mask[rowOff + ix]) {
          rowCount++;
          if (!inRun) { inRun = true; rStart = ix; }
        } else if (inRun) {
          if (ix - rStart >= 2) runs.push([rStart, ix - 1]);
          inRun = false;
        }
      }
      if (inRun && G - rStart >= 2) runs.push([rStart, G - 1]);
      if (rowCount > maxFillRow) maxFillRow = rowCount;
      rowRuns.push({ runs: runs, count: rowCount });
    }

    // Find contiguous window band where row has >= 2 separate horizontal solid runs (legs!)
    var bestStart = -1, bestEnd = -1, curS = -1;
    for (iy = 0; iy < G; iy++) {
      var hasWin = rowRuns[iy].runs.length >= 2 && rowRuns[iy].count < Math.max(maxFillRow * 0.88, 4);
      if (hasWin) {
        if (curS < 0) curS = iy;
        if (iy - curS > bestEnd - bestStart) { bestStart = curS; bestEnd = iy; }
      } else {
        curS = -1;
      }
    }

    var depthMm = opts.depthMm > 0 ? opts.depthMm : Number(clamp(outerL * 0.55, 6, 80).toFixed(1));
    var isRound = !!opts.isRoundCenter;

    if (bestStart >= 0 && (bestEnd - bestStart) >= 6) {
      var bwMm = ((bestEnd - bestStart + 1) / G) * outerH;
      var yokeBot = (bestStart / G) * outerH;
      var yokeTop = ((G - 1 - bestEnd) / G) * outerH;
      var yokeH = Math.max(0.5 * (yokeBot + yokeTop), 1.0);

      // Pick representative window row with maximum leg count (avoids air-gap row!)
      var maxNLegs = 0;
      for (iy = bestStart; iy <= bestEnd; iy++) {
        if (rowRuns[iy].runs.length > maxNLegs) maxNLegs = rowRuns[iy].runs.length;
      }
      var midRow = Math.floor(0.5 * (bestStart + bestEnd));
      var repRuns = rowRuns[midRow].runs;
      if (repRuns.length < maxNLegs) {
        for (iy = bestStart; iy <= bestEnd; iy++) {
          if (rowRuns[iy].runs.length === maxNLegs) { repRuns = rowRuns[iy].runs; break; }
        }
      }

      // Average run start/end across all rows with maxNLegs
      var avgRuns = [];
      for (var ri = 0; ri < maxNLegs; ri++) {
        var s0 = 0, s1 = 0, cnt = 0;
        for (iy = bestStart; iy <= bestEnd; iy++) {
          if (rowRuns[iy].runs.length === maxNLegs) {
            s0 += rowRuns[iy].runs[ri][0];
            s1 += rowRuns[iy].runs[ri][1];
            cnt++;
          }
        }
        var x0Mm = (s0 / cnt / G) * outerL;
        var x1Mm = ((s1 / cnt + 1) / G) * outerL;
        avgRuns.push({
          idx: ri,
          x0Mm: Number(x0Mm.toFixed(1)),
          x1Mm: Number(x1Mm.toFixed(1)),
          widthMm: Number(Math.max(x1Mm - x0Mm, 1).toFixed(1)),
          role: ''
        });
      }

      var gaps = [];
      for (ri = 0; ri + 1 < avgRuns.length; ri++) {
        gaps.push(Math.max(avgRuns[ri + 1].x0Mm - avgRuns[ri].x1Mm, 1.0));
      }

      var kind = opts.kindOverride || (maxNLegs === 2 ? 'U_STYLE' : 'E_STYLE');
      var hwMm, cDimMm, outLegW, sharedLeg = null;

      if (maxNLegs === 2) {
        avgRuns[0].role = '左磁柱'; avgRuns[1].role = '右磁柱';
        hwMm = gaps[0];
        cDimMm = avgRuns[0].widthMm;
        outLegW = avgRuns[1].widthMm;
      } else if (maxNLegs === 3) {
        avgRuns[0].role = '左外边柱'; avgRuns[1].role = '中心柱'; avgRuns[2].role = '右外边柱';
        hwMm = 0.5 * (gaps[0] + gaps[1]);
        cDimMm = avgRuns[1].widthMm;
        outLegW = 0.5 * (avgRuns[0].widthMm + avgRuns[2].widthMm);
      } else {
        // 4+ legs: Integrated multi-unit core drawing!
        var shIdx = Math.floor(maxNLegs / 2);
        var mainIdx = maxNLegs >= 5 ? 1 : 1;
        for (ri = 0; ri < avgRuns.length; ri++) {
          if (ri === 0) avgRuns[ri].role = '左外边柱';
          else if (ri === avgRuns.length - 1) avgRuns[ri].role = '右外边柱';
          else if (ri === shIdx) avgRuns[ri].role = '共用边柱 (Shared)';
          else if (ri === mainIdx) avgRuns[ri].role = '主磁柱 (T1)';
          else avgRuns[ri].role = '辅助磁柱 (T2/Lr)';
        }
        hwMm = gaps.reduce(function (a, b) { return a + b; }, 0) / Math.max(gaps.length, 1);
        cDimMm = avgRuns[mainIdx].widthMm;
        outLegW = avgRuns[shIdx].widthMm;
        var shW = avgRuns[shIdx].widthMm;
        var shAe = Number((shW * depthMm).toFixed(1));
        var shLe = Number((bwMm + yokeH).toFixed(1));
        sharedLeg = {
          widthMm: shW,
          depthMm: depthMm,
          aeMm2: shAe,
          leMm: shLe,
          veMm3: Math.round(shAe * shLe),
          nLegsTotal: maxNLegs,
          suggestedTopo: maxNLegs >= 6 ? 'tr1_tr2_lr' : 'tr_lr'
        };
      }

      var iec = DABCyclo.MagMesh.computeIEC60205({
        kind: kind,
        shape: opts.shape || (outerH < 0.44 * outerL ? 'PLANAR' : (isRound ? 'PQ' : 'EE')),
        outerL: maxNLegs >= 4 ? (cDimMm + 2 * hwMm + 2 * avgRuns[0].widthMm) : outerL,
        outerH: outerH,
        outerW: depthMm,
        bw: bwMm,
        hw: hwMm,
        yokeH: yokeH,
        centerDim: cDimMm,
        centerDepth: isRound ? cDimMm : depthMm,
        outerLegW: outLegW,
        isRoundCenter: isRound
      });

      return {
        detectedKind: kind,
        outerL: Number(outerL.toFixed(1)),
        outerH: Number(outerH.toFixed(1)),
        depthMm: Number(depthMm.toFixed(1)),
        bw: Number(bwMm.toFixed(1)),
        hw: Number(hwMm.toFixed(1)),
        yokeH: Number(yokeH.toFixed(1)),
        centerDim: Number(cDimMm.toFixed(1)),
        outerLegW: Number(outLegW.toFixed(1)),
        isRoundCenter: isRound,
        legs: avgRuns,
        sharedLeg: sharedLeg,
        iec: iec,
        bounds: { minX: minX, maxX: maxX, minY: minY, maxY: maxY },
        winBandFrac: [bestStart / G, (bestEnd + 1) / G],
        method: parsed.format + ' 轮廓自动识别 (' + maxNLegs + '柱) + IEC 60205'
      };
    }

    // Fallback when DXF/SVG has open curves or mixed dimension lines
    var iecFb = DABCyclo.MagMesh.computeIEC60205({
      kind: opts.kindOverride || 'E_STYLE',
      outerL: outerL, outerH: outerH, outerW: depthMm,
      isRoundCenter: isRound
    });
    return {
      detectedKind: opts.kindOverride || 'E_STYLE',
      outerL: Number(outerL.toFixed(1)),
      outerH: Number(outerH.toFixed(1)),
      depthMm: Number(depthMm.toFixed(1)),
      bw: iecFb.bw,
      hw: iecFb.hw,
      yokeH: iecFb.yokeH,
      centerDim: iecFb.centerDim,
      outerLegW: iecFb.outerLegW,
      isRoundCenter: isRound,
      legs: [],
      sharedLeg: null,
      iec: iecFb,
      bounds: { minX: minX, maxX: maxX, minY: minY, maxY: maxY },
      method: parsed.format + ' 外包络识别（可用画布标尺框选精量窗口与磁柱）'
    };
  }

  // ==================== 4. Raster Image / PDF Blueprint Auto-Detector ====================
  // Detects dark mechanical core lines on white/light drawings (or bright lines on dark CAD screenshots)
  function autoDetectRasterCore(canvas) {
    var W = canvas.width, H = canvas.height;
    if (W < 20 || H < 20) return null;
    var ctx = canvas.getContext('2d');
    var imgData = ctx.getImageData(0, 0, W, H).data;

    // Sample average corner luminance to detect light-paper vs dark-CAD background
    var bgSum = 0, bgCnt = 0;
    for (var y = 0; y < H; y += Math.max(1, Math.floor(H / 16))) {
      for (var x = 0; x < W; x += Math.max(1, Math.floor(W / 16))) {
        if (x < W * 0.08 || x > W * 0.92 || y < H * 0.08 || y > H * 0.92) {
          var i0 = (y * W + x) * 4;
          bgSum += 0.299 * imgData[i0] + 0.587 * imgData[i0 + 1] + 0.114 * imgData[i0 + 2];
          bgCnt++;
        }
      }
    }
    var bgLum = bgCnt > 0 ? (bgSum / bgCnt) : 245;
    var darkOnLight = bgLum > 128;

    var colProj = new Float64Array(W);
    var rowProj = new Float64Array(H);
    var minX = W, maxX = 0, minY = H, maxY = 0;

    for (y = Math.floor(H * 0.04); y < Math.floor(H * 0.96); y++) {
      for (x = Math.floor(W * 0.04); x < Math.floor(W * 0.96); x++) {
        var idx = (y * W + x) * 4;
        var lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
        var isInk = darkOnLight ? (lum < bgLum - 42) : (lum > bgLum + 42);
        if (isInk) {
          colProj[x] += 1;
          rowProj[y] += 1;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX + 10 || maxY <= minY + 10) return null;

    var boxW = maxX - minX;
    var boxH = maxY - minY;
    // Propose clean initial boxes inside detected ink bounding box (user can drag/re-box immediately!)
    return {
      outerRect: { x: minX, y: minY, w: boxW, h: boxH },
      winRect: {
        x: Math.round(minX + boxW * 0.18),
        y: Math.round(minY + boxH * 0.18),
        w: Math.round(boxW * 0.22),
        h: Math.round(boxH * 0.64)
      },
      centerRect: {
        x: Math.round(minX + boxW * 0.38),
        y: Math.round(minY + boxH * 0.18),
        w: Math.round(boxW * 0.24),
        h: Math.round(boxH * 0.64)
      }
    };
  }

  // ==================== 5. Unified File Loader (DXF / SVG / PNG / JPG / PDF) ====================
  function loadBlueprintFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('未选择平面图文件')); return; }
      var name = file.name || 'drawing';
      var ext = name.toLowerCase().split('.').pop();

      if (ext === 'dxf' || ext === 'svg') {
        var r = new FileReader();
        r.onerror = function () { reject(new Error('读取矢量图纸失败')); };
        r.onload = function () {
          try {
            var txt = String(r.result || '');
            var parsed = ext === 'dxf' ? parseDXF(txt) : parseSVG(txt);
            var analysis = analyzeVectorDrawing(parsed, {});
            resolve({
              sourceKind: 'vector',
              fileName: name,
              format: parsed.format,
              parsed: parsed,
              analysis: analysis,
              imageCanvas: null
            });
          } catch (e) { reject(e); }
        };
        r.readAsText(file);
      } else if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || ext === 'bmp') {
        var rImg = new FileReader();
        rImg.onerror = function () { reject(new Error('读取图片失败')); };
        rImg.onload = function () {
          var img = new Image();
          img.onload = function () {
            var cv = document.createElement('canvas');
            var maxSide = 960;
            var sc = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
            cv.width = Math.max(100, Math.round(img.width * sc));
            cv.height = Math.max(100, Math.round(img.height * sc));
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            var det = autoDetectRasterCore(cv);
            resolve({
              sourceKind: 'raster',
              fileName: name,
              format: ext.toUpperCase() + ' 机械平面图',
              imageCanvas: cv,
              autoBoxes: det,
              analysis: null
            });
          };
          img.onerror = function () { reject(new Error('无法解码图片文件')); };
          img.src = rImg.result;
        };
        rImg.readAsDataURL(file);
      } else if (ext === 'pdf') {
        if (!global.pdfjsLib || !global.pdfjsLib.getDocument) {
          reject(new Error('当前环境未加载 PDF 渲染组件，请另存为 PNG/JPG 或 DXF/SVG 后导入'));
          return;
        }
        var rPdf = new FileReader();
        rPdf.onerror = function () { reject(new Error('读取 PDF 失败')); };
        rPdf.onload = function () {
          try {
            var task = global.pdfjsLib.getDocument({ data: new Uint8Array(rPdf.result) });
            task.promise.then(function (pdf) {
              return pdf.getPage(1);
            }).then(function (page) {
              var vp1 = page.getViewport({ scale: 1.0 });
              var scale = clamp(880 / Math.max(vp1.width, vp1.height, 100), 1.0, 2.2);
              var vp = page.getViewport({ scale: scale });
              var cv = document.createElement('canvas');
              cv.width = Math.round(vp.width);
              cv.height = Math.round(vp.height);
              var ctx = cv.getContext('2d');
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, cv.width, cv.height);
              return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
                var det = autoDetectRasterCore(cv);
                resolve({
                  sourceKind: 'raster',
                  fileName: name,
                  format: 'PDF 图纸 (第1页)',
                  imageCanvas: cv,
                  autoBoxes: det,
                  analysis: null
                });
              });
            }).catch(function (err) {
              reject(new Error('PDF 图纸解析失败: ' + (err && err.message ? err.message : String(err))));
            });
          } catch (e) { reject(e); }
        };
        rPdf.readAsArrayBuffer(file);
      } else {
        reject(new Error('不支持的平面图格式，请导入 .DXF / .SVG / .PNG / .JPG / .PDF'));
      }
    });
  }

  // ==================== 6. Interactive 2D Blueprint & 3D Slice Modal Controller ====================
  var modalState = {
    mode: 'blueprint',   // 'blueprint' | 'slice3d'
    source: null,        // loaded vector/raster blueprint OR 3D meshObj
    tool: 'scale',       // 'scale' | 'outer' | 'win' | 'center' | 'shared'
    mmPerPx: 0.10,       // calibrated scale for raster drawings
    scaleLine: null,     // { x0, y0, x1, y1, realMm }
    outerRect: null,     // { x, y, w, h } in canvas coords
    winRect: null,
    centerRect: null,
    sharedRect: null,
    imgTransform: { ox: 0, oy: 0, sc: 1 },
    dragging: false,
    dragStart: null,
    dragCur: null,
    geom: {
      name: '图纸识别磁芯',
      kind: 'E_STYLE',
      shape: 'PQ',
      isRoundCenter: true,
      outerL: 40.5,
      outerH: 39.8,
      depthMm: 28.0,
      bw: 27.6,
      hw: 8.9,
      centerDim: 14.9,
      outerLegW: 4.5,
      yokeH: 6.1,
      innerD: 24.0,
      shWidthMm: 0,
      shHeightMm: 0
    },
    lastIec: null,
    lastShared: null,
    callbacks: null,
    wired: false
  };

  function $(id) { return document.getElementById(id); }

  function computeModalIEC() {
    var g = modalState.geom;
    var iec;
    if (g.kind === 'TOROID') {
      iec = DABCyclo.MagMesh.computeIEC60205({
        kind: 'TOROID',
        outerL: g.outerL,
        innerD: g.innerD,
        outerH: g.depthMm
      });
    } else {
      iec = DABCyclo.MagMesh.computeIEC60205({
        kind: g.kind,
        shape: g.shape,
        outerL: g.outerL,
        outerH: g.outerH,
        outerW: g.depthMm,
        bw: g.bw,
        hw: g.hw,
        yokeH: g.yokeH,
        centerDim: g.centerDim,
        centerDepth: g.isRoundCenter ? g.centerDim : g.depthMm,
        outerLegW: g.outerLegW,
        isRoundCenter: g.isRoundCenter
      });
    }
    modalState.lastIec = iec;

    if (g.shWidthMm > 0.5) {
      var shDepth = g.depthMm;
      var shAe = Number((g.shWidthMm * shDepth).toFixed(1));
      var shLe = Number(((g.shHeightMm > 1 ? g.shHeightMm : g.bw) + g.yokeH).toFixed(1));
      modalState.lastShared = {
        widthMm: g.shWidthMm,
        depthMm: shDepth,
        aeMm2: shAe,
        leMm: shLe,
        veMm3: Math.round(shAe * shLe)
      };
    } else if (modalState.source && modalState.source.analysis && modalState.source.analysis.sharedLeg) {
      modalState.lastShared = modalState.source.analysis.sharedLeg;
    } else {
      modalState.lastShared = null;
    }
    renderModalResults();
  }

  function syncModalInputs() {
    var g = modalState.geom;
    var setV = function (id, val) { var el = $(id); if (el) el.value = val; };
    setV('cad2d-name', g.name);
    setV('cad2d-kind', g.kind);
    setV('cad2d-shape', g.shape);
    if ($('cad2d-round')) $('cad2d-round').checked = !!g.isRoundCenter;
    setV('cad2d-outerL', g.outerL);
    setV('cad2d-outerH', g.outerH);
    setV('cad2d-depth', g.depthMm);
    setV('cad2d-bw', g.bw);
    setV('cad2d-hw', g.hw);
    setV('cad2d-cdim', g.centerDim);
    setV('cad2d-olegw', g.outerLegW);
    setV('cad2d-yokeh', g.yokeH);
    setV('cad2d-innerd', g.innerD);
    setV('cad2d-shw', g.shWidthMm || '');
    setV('cad2d-shh', g.shHeightMm || '');
    if ($('cad2d-toroid-row')) $('cad2d-toroid-row').classList.toggle('hidden', g.kind !== 'TOROID');
    if ($('cad2d-ecore-rows')) $('cad2d-ecore-rows').classList.toggle('hidden', g.kind === 'TOROID');
  }

  function renderModalResults() {
    var iec = modalState.lastIec;
    var resEl = $('cad2d-iec-readout');
    if (!resEl || !iec) return;
    var sh = modalState.lastShared;
    var segHtml = (iec.segments || []).map(function (sg) {
      return '<tr><td>' + sg.name + '</td><td>' + sg.lMm + ' mm</td><td>' + sg.aMm2 + ' mm²</td></tr>';
    }).join('');
    resEl.innerHTML =
      '<div class="cad2d-kpi-grid">' +
        '<div><span>有效截面 Ae</span><strong>' + iec.ae + ' mm²</strong></div>' +
        '<div><span>最小截面 Amin</span><strong>' + iec.amin + ' mm²</strong></div>' +
        '<div><span>有效磁路 Le</span><strong>' + iec.le + ' mm</strong></div>' +
        '<div><span>有效体积 Ve</span><strong>' + iec.ve + ' mm³</strong></div>' +
        '<div><span>窗口面积 Aw</span><strong>' + iec.aw + ' mm²</strong></div>' +
        '<div><span>平均匝长 MLT</span><strong>' + iec.mlt + ' mm</strong></div>' +
      '</div>' +
      '<div class="cad2d-c12-line">IEC 60205 磁芯常数: C1 = ∑(lᵢ/Aᵢ) = <strong>' + iec.c1 + '</strong> mm⁻¹ · C2 = ∑(lᵢ/Aᵢ²) = <strong>' + iec.c2 + '</strong> mm⁻³</div>' +
      (sh ? ('<div class="cad2d-sh-banner">🔗 检测到共用边柱: Ae,sh = <strong>' + sh.aeMm2 + ' mm²</strong> · Le,sh = <strong>' + sh.leMm + ' mm</strong> · Ve,sh = <strong>' + sh.veMm3 + ' mm³</strong></div>') : '') +
      '<table class="data-table" style="font-size:11px; margin-top:6px;"><thead><tr><th>IEC 60205 分段</th><th>平均磁路 lᵢ</th><th>有效截面 Aᵢ</th></tr></thead><tbody>' + segHtml + '</tbody></table>';

    if ($('btn-cad2d-apply-shared')) {
      $('btn-cad2d-apply-shared').classList.toggle('hidden', !sh);
    }
  }

  function renderModalCanvas() {
    var cv = $('cad2d-canvas');
    if (!cv) return;
    var rect = cv.getBoundingClientRect();
    var W = Math.max(Math.round(rect.width), 420);
    var H = Math.max(Math.round(rect.height), 340);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    var ctx = cv.getContext('2d');
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    ctx.fillStyle = isLight ? '#f4f1e8' : '#0b1220';
    ctx.fillRect(0, 0, W, H);

    var src = modalState.source;
    if (modalState.mode === 'slice3d' && src && src.analysis && src.analysis.slicePreview) {
      // Draw 3D Mid-Window Cross-Section Slice with detected legs highlighted!
      var sp = src.analysis.slicePreview;
      var N = sp.gridN;
      var pad = 34;
      var availW = W - 2 * pad, availH = H - 2 * pad - 24;
      var sc = Math.min(availW / Math.max(sp.outerL, 1), availH / Math.max(sp.outerW, 1));
      var dw = sp.outerL * sc, dh = sp.outerW * sc;
      var ox = (W - dw) * 0.5, oy = pad + 18 + (availH - dh) * 0.5;

      ctx.strokeStyle = isLight ? 'rgba(45,52,46,0.22)' : 'rgba(148,163,184,0.25)';
      ctx.strokeRect(ox, oy, dw, dh);
      var cellW = dw / N, cellH = dh / N;
      ctx.fillStyle = isLight ? '#2d6b82' : '#38bdf8';
      for (var iz = 0; iz < N; iz++) {
        for (var ix = 0; ix < N; ix++) {
          if (sp.midMask[iz * N + ix]) {
            ctx.fillRect(ox + ix * cellW, oy + iz * cellH, cellW + 0.5, cellH + 0.5);
          }
        }
      }
      // Label each detected leg
      var legs = sp.legs || [];
      var legColors = ['#f59e0b', '#10b981', '#a855f7', '#38bdf8', '#f43f5e'];
      for (var li = 0; li < legs.length; li++) {
        var lg = legs[li];
        var lx0 = ox + ((lg.xMin - sp.minX) / Math.max(sp.outerL, 1)) * dw;
        var lx1 = ox + ((lg.xMax - sp.minX) / Math.max(sp.outerL, 1)) * dw;
        ctx.strokeStyle = legColors[li % legColors.length];
        ctx.lineWidth = 2;
        ctx.strokeRect(lx0, oy + 2, lx1 - lx0, dh - 4);
        ctx.fillStyle = isLight ? '#1f2937' : '#f8fafc';
        ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(lg.role + ' (' + lg.areaMm2 + 'mm²)', 0.5 * (lx0 + lx1), oy - 6 + (li % 2) * 13);
      }
      ctx.fillStyle = isLight ? '#262c28' : '#e2e8f0';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('3D 窗口中平面水平切片 (X-Z) · 外形 ' + sp.outerL.toFixed(1) + '×' + sp.outerW.toFixed(1) + '×' + sp.outerH.toFixed(1) + ' mm · 识别 ' + legs.length + ' 根磁柱', 12, 18);
      return;
    }

    if (src && src.sourceKind === 'vector' && src.parsed) {
      var segs = src.parsed.segments;
      var bd = src.analysis.bounds;
      var padV = 30;
      var spanX = Math.max(bd.maxX - bd.minX, 1e-3);
      var spanY = Math.max(bd.maxY - bd.minY, 1e-3);
      var scV = Math.min((W - 2 * padV) / spanX, (H - 2 * padV) / spanY);
      var oxV = (W - spanX * scV) * 0.5;
      var oyV = (H - spanY * scV) * 0.5;
      modalState.imgTransform = { ox: oxV, oy: oyV, sc: scV, minX: bd.minX, maxY: bd.maxY, isVec: true };

      ctx.strokeStyle = isLight ? '#1d6f8a' : '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (var i = 0; i < segs.length; i++) {
        var s = segs[i];
        var x0 = oxV + (s[0] - bd.minX) * scV;
        var y0 = oyV + (bd.maxY - s[1]) * scV;
        var x1 = oxV + (s[2] - bd.minX) * scV;
        var y1 = oyV + (bd.maxY - s[3]) * scV;
        ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      }
      ctx.stroke();

      // Highlight auto-detected legs in vector drawing
      if (src.analysis && src.analysis.legs && src.analysis.legs.length) {
        var vLegs = src.analysis.legs;
        var oL = Math.max(src.analysis.outerL, 1);
        var wb = src.analysis.winBandFrac || [0.2, 0.8];
        var wyTop = oyV + (1 - wb[1]) * spanY * scV;
        var wyBot = oyV + (1 - wb[0]) * spanY * scV;
        for (li = 0; li < vLegs.length; li++) {
          var vl = vLegs[li];
          var rx0 = oxV + (vl.x0Mm / oL) * spanX * scV;
          var rx1 = oxV + (vl.x1Mm / oL) * spanX * scV;
          ctx.fillStyle = vl.role.indexOf('共用') >= 0 ? 'rgba(168,85,247,0.28)' : 'rgba(16,185,129,0.22)';
          ctx.fillRect(rx0, wyTop, rx1 - rx0, wyBot - wyTop);
          ctx.strokeStyle = vl.role.indexOf('共用') >= 0 ? '#a855f7' : '#10b981';
          ctx.lineWidth = 1.3;
          ctx.strokeRect(rx0, wyTop, rx1 - rx0, wyBot - wyTop);
          ctx.fillStyle = isLight ? '#1f2937' : '#f1f5f9';
          ctx.font = '700 10px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(vl.role + ' ' + vl.widthMm + 'mm', 0.5 * (rx0 + rx1), wyTop - 5);
        }
      }
    } else if (src && src.sourceKind === 'raster' && src.imageCanvas) {
      var ic = src.imageCanvas;
      var padR = 14;
      var scR = Math.min((W - 2 * padR) / ic.width, (H - 2 * padR) / ic.height);
      var dwR = ic.width * scR, dhR = ic.height * scR;
      var oxR = (W - dwR) * 0.5, oyR = (H - dhR) * 0.5;
      modalState.imgTransform = { ox: oxR, oy: oyR, sc: scR, isVec: false };
      ctx.drawImage(ic, oxR, oyR, dwR, dhR);
    } else {
      // Parametric live blueprint preview when no file is uploaded yet!
      var g = modalState.geom;
      var padP = 44;
      var scP = Math.min((W - 2 * padP) / Math.max(g.outerL, 10), (H - 2 * padP) / Math.max(g.outerH, 10));
      var dwP = g.outerL * scP, dhP = g.outerH * scP;
      var oxP = (W - dwP) * 0.5, oyP = (H - dhP) * 0.5;
      ctx.fillStyle = isLight ? 'rgba(29,111,138,0.18)' : 'rgba(56,189,248,0.22)';
      ctx.strokeStyle = isLight ? '#1d6f8a' : '#38bdf8';
      ctx.lineWidth = 2;
      if (g.kind === 'TOROID') {
        var rOut = dwP * 0.5;
        var rIn = rOut * clamp(g.innerD / Math.max(g.outerL, 1), 0.15, 0.9);
        ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, rOut, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = isLight ? '#f4f1e8' : '#0b1220';
        ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, rIn, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillRect(oxP, oyP, dwP, dhP);
        ctx.strokeRect(oxP, oyP, dwP, dhP);
        // Cut windows
        var bwPx = g.bw * scP, hwPx = g.hw * scP, cPx = g.centerDim * scP;
        var wy0 = oyP + (dhP - bwPx) * 0.5;
        ctx.fillStyle = isLight ? '#f4f1e8' : '#0b1220';
        if (g.kind === 'U_STYLE') {
          var wxU = oxP + (dwP - hwPx) * 0.5;
          ctx.fillRect(wxU, wy0, hwPx, bwPx);
          ctx.strokeStyle = '#10b981'; ctx.strokeRect(wxU, wy0, hwPx, bwPx);
        } else {
          var cxP = W * 0.5;
          ctx.fillRect(cxP - cPx * 0.5 - hwPx, wy0, hwPx, bwPx);
          ctx.fillRect(cxP + cPx * 0.5, wy0, hwPx, bwPx);
          ctx.strokeStyle = '#10b981';
          ctx.strokeRect(cxP - cPx * 0.5 - hwPx, wy0, hwPx, bwPx);
          ctx.strokeRect(cxP + cPx * 0.5, wy0, hwPx, bwPx);
        }
      }
      ctx.fillStyle = isLight ? '#525c55' : '#94a3b8';
      ctx.font = '11.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('实时截面预览 · 可上方导入 DXF / SVG / PNG / JPG / PDF 平面图进行自动识别与标尺框选', W * 0.5, 20);
    }

    // Draw interactive caliper overlays (scale line + boxes)
    function drawBox(r, col, lbl) {
      if (!r || r.w < 2 || r.h < 2) return;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.fillStyle = col.replace('1)', '0.14)').replace('rgb(', 'rgba(');
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.fillStyle = col;
      ctx.font = '700 10.5px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(lbl, r.x + 3, Math.max(13, r.y - 4));
    }
    drawBox(modalState.outerRect, '#38bdf8', '外框 ' + modalState.geom.outerL + '×' + modalState.geom.outerH + 'mm');
    drawBox(modalState.winRect, '#10b981', '窗口 bw=' + modalState.geom.bw + ' × hw=' + modalState.geom.hw + 'mm');
    drawBox(modalState.centerRect, '#f59e0b', '中柱 ' + modalState.geom.centerDim + 'mm');
    drawBox(modalState.sharedRect, '#a855f7', '共用边柱 ' + (modalState.geom.shWidthMm || 0) + 'mm');

    if (modalState.scaleLine) {
      var sl = modalState.scaleLine;
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(sl.x0, sl.y0); ctx.lineTo(sl.x1, sl.y1); ctx.stroke();
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath(); ctx.arc(sl.x0, sl.y0, 4, 0, Math.PI * 2); ctx.arc(sl.x1, sl.y1, 4, 0, Math.PI * 2); ctx.fill();
      ctx.font = '700 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('标尺 = ' + sl.realMm + ' mm', 0.5 * (sl.x0 + sl.x1), 0.5 * (sl.y0 + sl.y1) - 8);
    }

    if (modalState.dragging && modalState.dragStart && modalState.dragCur) {
      var a = modalState.dragStart, b = modalState.dragCur;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      if (modalState.tool === 'scale') {
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      } else {
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      }
      ctx.setLineDash([]);
    }
  }

  function applyDrawnFeature(a, b) {
    var tool = modalState.tool;
    if (tool === 'scale') {
      var pxLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (pxLen < 8) return;
      var refMm = parseFloat($('cad2d-scale-mm') ? $('cad2d-scale-mm').value : '40') || 40;
      modalState.scaleLine = { x0: a.x, y0: a.y, x1: b.x, y1: b.y, realMm: refMm };
      modalState.mmPerPx = refMm / pxLen;
      if ($('cad2d-status')) $('cad2d-status').textContent = '✓ 标尺已标定: ' + pxLen.toFixed(0) + ' px = ' + refMm + ' mm (' + modalState.mmPerPx.toFixed(4) + ' mm/px)，请继续框选外框/窗口/中柱';
      recalcFromBoxes();
      return;
    }

    var box = {
      x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
      w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y)
    };
    if (box.w < 5 || box.h < 5) return;
    if (tool === 'outer') {
      modalState.outerRect = box;
      // If user hasn't drawn scale line yet, derive mmPerPx from current outerL input!
      if (!modalState.scaleLine && modalState.geom.outerL > 0) {
        modalState.mmPerPx = modalState.geom.outerL / box.w;
      }
    } else if (tool === 'win') {
      modalState.winRect = box;
    } else if (tool === 'center') {
      modalState.centerRect = box;
    } else if (tool === 'shared') {
      modalState.sharedRect = box;
    }
    recalcFromBoxes();
  }

  function recalcFromBoxes() {
    var k = modalState.mmPerPx;
    if (!isFinite(k) || k <= 0) return;
    var g = modalState.geom;
    if (modalState.outerRect) {
      g.outerL = Number((modalState.outerRect.w * k).toFixed(1));
      g.outerH = Number((modalState.outerRect.h * k).toFixed(1));
    }
    if (modalState.winRect) {
      g.hw = Number((modalState.winRect.w * k).toFixed(1));
      g.bw = Number((modalState.winRect.h * k).toFixed(1));
      if (g.outerH > g.bw) g.yokeH = Number((0.5 * (g.outerH - g.bw)).toFixed(1));
    }
    if (modalState.centerRect) {
      g.centerDim = Number((modalState.centerRect.w * k).toFixed(1));
    }
    if (modalState.sharedRect) {
      g.shWidthMm = Number((modalState.sharedRect.w * k).toFixed(1));
      g.shHeightMm = Number((modalState.sharedRect.h * k).toFixed(1));
    }
    if (g.outerL > g.centerDim + 2 * g.hw) {
      g.outerLegW = Number((0.5 * (g.outerL - g.centerDim - 2 * g.hw)).toFixed(1));
    }
    syncModalInputs();
    computeModalIEC();
    renderModalCanvas();
  }

  function wireModalOnce() {
    if (modalState.wired) return;
    modalState.wired = true;

    if ($('btn-cad2d-close')) {
      $('btn-cad2d-close').addEventListener('click', function () {
        if ($('mag-cad2d-modal')) $('mag-cad2d-modal').classList.add('hidden');
      });
    }
    if ($('mag-cad2d-modal')) {
      $('mag-cad2d-modal').addEventListener('click', function (e) {
        if (e.target === $('mag-cad2d-modal')) $('mag-cad2d-modal').classList.add('hidden');
      });
    }

    var toolBtns = document.querySelectorAll('[data-cad2d-tool]');
    for (var i = 0; i < toolBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          modalState.tool = btn.getAttribute('data-cad2d-tool');
          for (var j = 0; j < toolBtns.length; j++) toolBtns[j].classList.toggle('active', toolBtns[j] === btn);
        });
      })(toolBtns[i]);
    }

    if ($('cad2d-scale-mm')) {
      $('cad2d-scale-mm').addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (v > 0 && modalState.scaleLine) {
          modalState.scaleLine.realMm = v;
          var px = Math.hypot(modalState.scaleLine.x1 - modalState.scaleLine.x0, modalState.scaleLine.y1 - modalState.scaleLine.y0);
          if (px > 4) { modalState.mmPerPx = v / px; recalcFromBoxes(); }
        }
      });
    }

    // Direct numeric inputs update IEC 60205 immediately
    function bindG(id, prop, isNum) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        modalState.geom[prop] = isNum ? (parseFloat(this.value) || 0) : this.value;
        computeModalIEC();
        renderModalCanvas();
      });
    }
    bindG('cad2d-name', 'name', false);
    bindG('cad2d-outerL', 'outerL', true);
    bindG('cad2d-outerH', 'outerH', true);
    bindG('cad2d-depth', 'depthMm', true);
    bindG('cad2d-bw', 'bw', true);
    bindG('cad2d-hw', 'hw', true);
    bindG('cad2d-cdim', 'centerDim', true);
    bindG('cad2d-olegw', 'outerLegW', true);
    bindG('cad2d-yokeh', 'yokeH', true);
    bindG('cad2d-innerd', 'innerD', true);
    bindG('cad2d-shw', 'shWidthMm', true);
    bindG('cad2d-shh', 'shHeightMm', true);

    if ($('cad2d-kind')) {
      $('cad2d-kind').addEventListener('change', function () {
        modalState.geom.kind = this.value;
        syncModalInputs(); computeModalIEC(); renderModalCanvas();
      });
    }
    if ($('cad2d-shape')) {
      $('cad2d-shape').addEventListener('change', function () {
        modalState.geom.shape = this.value;
        modalState.geom.isRoundCenter = (this.value === 'PQ' || this.value === 'ETD' || this.value === 'RM');
        syncModalInputs(); computeModalIEC(); renderModalCanvas();
      });
    }
    if ($('cad2d-round')) {
      $('cad2d-round').addEventListener('change', function () {
        modalState.geom.isRoundCenter = this.checked;
        computeModalIEC(); renderModalCanvas();
      });
    }

    // File chooser inside modal for 2D drawings
    if ($('btn-cad2d-upload') && $('cad2d-file-inp')) {
      $('btn-cad2d-upload').addEventListener('click', function () { $('cad2d-file-inp').click(); });
      $('cad2d-file-inp').addEventListener('change', function () {
        if (!this.files || !this.files[0]) return;
        handleBlueprintFile(this.files[0]);
      });
    }

    // Canvas mouse drag for scale bar & region boxes
    var cv = $('cad2d-canvas');
    if (cv) {
      var getPt = function (e) {
        var r = cv.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };
      cv.addEventListener('pointerdown', function (e) {
        if (modalState.mode === 'slice3d') return;
        modalState.dragging = true;
        modalState.dragStart = getPt(e);
        modalState.dragCur = modalState.dragStart;
        if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId);
      });
      cv.addEventListener('pointermove', function (e) {
        if (!modalState.dragging) return;
        modalState.dragCur = getPt(e);
        renderModalCanvas();
      });
      var finishDrag = function () {
        if (!modalState.dragging) return;
        modalState.dragging = false;
        if (modalState.dragStart && modalState.dragCur) {
          applyDrawnFeature(modalState.dragStart, modalState.dragCur);
        }
        modalState.dragStart = null;
        modalState.dragCur = null;
        renderModalCanvas();
      };
      cv.addEventListener('pointerup', finishDrag);
      cv.addEventListener('pointercancel', finishDrag);
    }

    // Apply actions
    if ($('btn-cad2d-apply-core')) {
      $('btn-cad2d-apply-core').addEventListener('click', function () {
        if (!modalState.lastIec || !modalState.callbacks || !modalState.callbacks.onApplyCore) return;
        var coreOut = Object.assign({}, modalState.lastIec, { name: modalState.geom.name || '平面图识别磁芯' });
        modalState.callbacks.onApplyCore(coreOut, null);
        if ($('mag-cad2d-modal')) $('mag-cad2d-modal').classList.add('hidden');
      });
    }
    if ($('btn-cad2d-apply-shared')) {
      $('btn-cad2d-apply-shared').addEventListener('click', function () {
        if (!modalState.lastIec || !modalState.callbacks || !modalState.callbacks.onApplyCore) return;
        var coreOut = Object.assign({}, modalState.lastIec, { name: modalState.geom.name || '磁集成图纸磁芯' });
        modalState.callbacks.onApplyCore(coreOut, modalState.lastShared);
        if ($('mag-cad2d-modal')) $('mag-cad2d-modal').classList.add('hidden');
      });
    }
    if ($('btn-cad2d-save-lib')) {
      $('btn-cad2d-save-lib').addEventListener('click', function () {
        if (!modalState.lastIec || !modalState.callbacks || !modalState.callbacks.onSaveToLib) return;
        var coreOut = Object.assign({}, modalState.lastIec, { name: modalState.geom.name || '平面图自定义磁芯' });
        modalState.callbacks.onSaveToLib(coreOut);
        if ($('mag-cad2d-modal')) $('mag-cad2d-modal').classList.add('hidden');
      });
    }
  }

  function handleBlueprintFile(file) {
    if ($('cad2d-status')) $('cad2d-status').textContent = '正在解析 2D 平面图: ' + file.name + ' ...';
    loadBlueprintFile(file).then(function (loaded) {
      modalState.mode = 'blueprint';
      modalState.source = loaded;
      modalState.scaleLine = null;
      modalState.outerRect = null;
      modalState.winRect = null;
      modalState.centerRect = null;
      modalState.sharedRect = null;
      var baseName = String(loaded.fileName || 'Drawing').replace(/\.[^.]+$/, '');
      if (loaded.sourceKind === 'vector' && loaded.analysis) {
        var an = loaded.analysis;
        modalState.geom = {
          name: baseName + ' (2D识别)',
          kind: an.detectedKind || 'E_STYLE',
          shape: (an.iec && an.iec.shape) || 'EE',
          isRoundCenter: !!an.isRoundCenter,
          outerL: an.outerL,
          outerH: an.outerH,
          depthMm: an.depthMm,
          bw: an.bw,
          hw: an.hw,
          centerDim: an.centerDim,
          outerLegW: an.outerLegW,
          yokeH: an.yokeH || Number((0.5 * Math.max(an.outerH - an.bw, 2)).toFixed(1)),
          innerD: an.innerD || Number((an.outerL * 0.55).toFixed(1)),
          shWidthMm: an.sharedLeg ? an.sharedLeg.widthMm : 0,
          shHeightMm: an.sharedLeg ? an.bw : 0
        };
        if ($('cad2d-status')) $('cad2d-status').textContent = '✓ ' + an.method + ' · 请核对进深 D (mm) 后点击应用';
      } else {
        modalState.geom.name = baseName + ' (图纸量测)';
        if ($('cad2d-status')) $('cad2d-status').textContent = '✓ 已加载 ' + loaded.format + '：请先用「📏 标尺」在已知尺寸上拉一条线，再框选外框/窗口/中柱';
        if (loaded.autoBoxes) {
          // Wait one frame for canvas layout then map autoBoxes
          setTimeout(function () {
            renderModalCanvas();
            var tr = modalState.imgTransform;
            if (tr && !tr.isVec) {
              var mapR = function (b) { return { x: tr.ox + b.x * tr.sc, y: tr.oy + b.y * tr.sc, w: b.w * tr.sc, h: b.h * tr.sc }; };
              modalState.outerRect = mapR(loaded.autoBoxes.outerRect);
              modalState.winRect = mapR(loaded.autoBoxes.winRect);
              modalState.centerRect = mapR(loaded.autoBoxes.centerRect);
              modalState.mmPerPx = modalState.geom.outerL / Math.max(modalState.outerRect.w, 10);
              recalcFromBoxes();
            }
          }, 40);
        }
      }
      syncModalInputs();
      computeModalIEC();
      renderModalCanvas();
    }).catch(function (err) {
      if ($('cad2d-status')) $('cad2d-status').textContent = '⚠ ' + (err && err.message ? err.message : String(err));
    });
  }

  function openModal(opts) {
    opts = opts || {};
    wireModalOnce();
    modalState.callbacks = { onApplyCore: opts.onApplyCore, onSaveToLib: opts.onSaveToLib };
    if ($('mag-cad2d-modal')) $('mag-cad2d-modal').classList.remove('hidden');

    if (opts.mesh3D) {
      modalState.mode = 'slice3d';
      modalState.source = opts.mesh3D;
      var ec = opts.mesh3D.estimatedCore;
      var sh3 = opts.mesh3D.analysis && opts.mesh3D.analysis.sharedLeg;
      modalState.geom = {
        name: ec.name || '3D切片磁芯',
        kind: ec.kind || 'E_STYLE',
        shape: ec.shape || 'PQ',
        isRoundCenter: (ec.shape === 'PQ' || ec.shape === 'ETD' || ec.shape === 'RM'),
        outerL: ec.outerL, outerH: ec.outerH, depthMm: ec.outerW,
        bw: ec.bw, hw: ec.hw, centerDim: ec.centerDim,
        outerLegW: ec.outerLegW || Number((0.5 * Math.max(ec.outerL - ec.centerDim - 2 * ec.hw, 2)).toFixed(1)),
        yokeH: ec.yokeH || Number((0.5 * Math.max(ec.outerH - ec.bw, 2)).toFixed(1)),
        innerD: ec.bw || 20,
        shWidthMm: sh3 ? sh3.widthMm : 0,
        shHeightMm: sh3 ? ec.bw : 0
      };
      modalState.outerRect = modalState.winRect = modalState.centerRect = modalState.sharedRect = modalState.scaleLine = null;
      if ($('cad2d-tools-bar')) $('cad2d-tools-bar').classList.add('hidden');
      if ($('cad2d-status')) {
        $('cad2d-status').textContent = '✓ ' + (opts.mesh3D.analysis ? opts.mesh3D.analysis.method : '3D 模型参数提取') +
          (opts.mesh3D.analysis && opts.mesh3D.analysis.gapDetectedMm > 0 ? (' · 检测到中柱气隙 ≈ ' + opts.mesh3D.analysis.gapDetectedMm + ' mm') : '');
      }
      syncModalInputs();
      computeModalIEC();
      setTimeout(renderModalCanvas, 30);
    } else {
      modalState.mode = 'blueprint';
      if ($('cad2d-tools-bar')) $('cad2d-tools-bar').classList.remove('hidden');
      if (opts.file) {
        handleBlueprintFile(opts.file);
      } else {
        modalState.source = null;
        if (opts.currentCore) {
          var cc = opts.currentCore;
          modalState.geom = {
            name: (cc.name || '自定义磁芯') + ' (截面计算)',
            kind: cc.shape === 'TOROID' ? 'TOROID' : 'E_STYLE',
            shape: cc.shape || 'PQ',
            isRoundCenter: !!cc.isRoundCenter,
            outerL: cc.outerL, outerH: cc.outerH, depthMm: cc.outerW,
            bw: cc.bw, hw: cc.hw, centerDim: cc.centerDim,
            outerLegW: Number((0.5 * Math.max(cc.outerL - cc.centerDim - 2 * cc.hw, 2)).toFixed(1)),
            yokeH: Number((0.5 * Math.max(cc.outerH - cc.bw, 2)).toFixed(1)),
            innerD: cc.bw || 20,
            shWidthMm: 0, shHeightMm: 0
          };
        }
        if ($('cad2d-status')) $('cad2d-status').textContent = '请上传 DXF / SVG / PNG / JPG / PDF 磁芯平面图，或直接修改右侧几何尺寸实时计算 IEC 60205 参数';
        syncModalInputs();
        computeModalIEC();
        setTimeout(renderModalCanvas, 30);
      }
    }
  }

  DABCyclo.MagCAD2D = {
    parseDXF: parseDXF,
    parseSVG: parseSVG,
    analyzeVectorDrawing: analyzeVectorDrawing,
    loadBlueprintFile: loadBlueprintFile,
    openModal: openModal
  };
})(window);
