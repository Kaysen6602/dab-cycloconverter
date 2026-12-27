(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // ==================== Shared IEC 60205 Exact Core Constant Solver ====================
  // Computes exact C1 = sum(li / Ai), C2 = sum(li / Ai^2), le = C1^2/C2, Ae = C1/C2, Ve = C1^3/C2^2, Amin, Aw, MLT
  // Supports:
  //   - 'E_STYLE' (EE, PQ, ETD, RM, PLANAR: center leg Ac + 2 parallel outer legs 2*Ao + top/bot yokes 2*Ay)
  //   - 'U_STYLE' (UI, UU, C-core: 2 legs in series + top/bot yokes)
  //   - 'TOROID'  (Closed-form IEC 60205 integral for rectangular-section ring: OD, ID, H)
  function computeIEC60205(spec) {
    spec = spec || {};
    var kind = spec.kind || 'E_STYLE';

    if (kind === 'TOROID') {
      var OD = Math.max(spec.outerL || spec.od || 40, 4);
      var ID = clamp(spec.innerD || spec.id || OD * 0.55, 1, OD - 1.5);
      var H = Math.max(spec.outerH || spec.h || 15, 1);
      var lnRat = Math.log(OD / ID);
      // IEC 60205 exact toroid formulas (mm^-1, mm^-3)
      var C1t = (2 * Math.PI) / Math.max(H * lnRat, 1e-6);
      var C2t = (4 * Math.PI * (OD - ID)) / Math.max(H * H * OD * ID * lnRat * lnRat * lnRat, 1e-9);
      var leT = (C1t * C1t) / C2t;
      var aeT = C1t / C2t;
      var veT = leT * aeT;
      var radialW = 0.5 * (OD - ID);
      var awT = Math.PI * ID * ID * 0.25;
      var mltT = 2 * (H + radialW) + 4.5;
      var surfT = (Math.PI * (OD + ID) * H + 0.5 * Math.PI * (OD * OD - ID * ID)) / 100;
      var massT = veT * 4.8e-3;
      return {
        kind: 'TOROID',
        shape: 'TOROID',
        c1: Number(C1t.toFixed(4)),
        c2: Number(C2t.toExponential(3)),
        ae: Number(aeT.toFixed(1)),
        amin: Number((radialW * H).toFixed(1)),
        le: Number(leT.toFixed(1)),
        ve: Math.round(veT),
        aw: Number(awT.toFixed(1)),
        bw: Number(ID.toFixed(1)),
        hw: Number((ID * 0.5).toFixed(1)),
        mlt: Number(mltT.toFixed(1)),
        centerDim: Number(radialW.toFixed(1)),
        centerDepth: Number(H.toFixed(1)),
        outerL: Number(OD.toFixed(1)),
        outerW: Number(OD.toFixed(1)),
        outerH: Number(H.toFixed(1)),
        surfaceCm2: Number(surfT.toFixed(1)),
        massG: Math.round(massT),
        unitCostCny: Number((3.5 + massT * 0.085).toFixed(1)),
        segments: [
          { name: '环形连续磁路 (IEC 60205 闭式积分)', lMm: Number(leT.toFixed(1)), aMm2: Number(aeT.toFixed(1)) }
        ]
      };
    }

    var outerL = Math.max(spec.outerL || 40, 6);
    var outerH = Math.max(spec.outerH || 36, 4);
    var outerW = Math.max(spec.outerW || spec.depth || 20, 3);
    var bw = clamp(spec.bw || (outerH * 0.65), 2, outerH - 1.5);
    var hYoke = Math.max(spec.yokeH || (0.5 * (outerH - bw)), 1.0);
    var isRound = !!spec.isRoundCenter;
    var cDim = clamp(spec.centerDim || (outerL * 0.34), 2, outerL * 0.72);
    var cDepth = isRound ? cDim : clamp(spec.centerDepth || outerW, 2, outerW * 1.15);

    if (kind === 'U_STYLE') {
      // 2-leg U/UI/UU core: single flux loop passing through left leg, top yoke, right leg, bottom yoke
      var hwU = clamp(spec.hw || Math.max(outerL - 2 * cDim, 2), 1.5, outerL - 3);
      var wLeg2 = clamp(spec.outerLegW || cDim, 1.5, outerL * 0.6);
      var aLeg1 = spec.aCenterMm2 > 0 ? spec.aCenterMm2 : (isRound ? (Math.PI * cDim * cDim * 0.25) : (cDim * cDepth));
      var aLeg2 = spec.aOuterMm2 > 0 ? spec.aOuterMm2 : (wLeg2 * outerW);
      var aYokeU = spec.aYokeMm2 > 0 ? spec.aYokeMm2 : (hYoke * outerW);
      // Mean path lengths per IEC 60205 (including corner arc lengths pi/4 * r)
      var lLeg1 = bw + 0.5 * hYoke;
      var lLeg2 = bw + 0.5 * hYoke;
      var lYokeEach = hwU + 0.5 * (cDim + wLeg2);
      var segsU = [
        { name: '左磁柱 (Leg 1)', lMm: lLeg1, aMm2: aLeg1 },
        { name: '右磁柱 (Leg 2)', lMm: lLeg2, aMm2: aLeg2 },
        { name: '上/下磁轭 (×2)', lMm: 2 * lYokeEach, aMm2: aYokeU }
      ];
      var C1u = 0, C2u = 0, aMinU = Infinity;
      for (var ui = 0; ui < segsU.length; ui++) {
        var su = segsU[ui];
        var au = Math.max(su.aMm2, 1);
        C1u += su.lMm / au;
        C2u += su.lMm / (au * au);
        if (au < aMinU) aMinU = au;
      }
      var leU = (C1u * C1u) / Math.max(C2u, 1e-12);
      var aeU = C1u / Math.max(C2u, 1e-12);
      var veU = (spec.meshVolMm3 && spec.meshVolMm3 > 0) ? spec.meshVolMm3 : (leU * aeU);
      var awU = bw * hwU;
      var mltU = isRound ? (Math.PI * (cDim + hwU * 0.6)) : (2 * (cDim + cDepth) + Math.PI * hwU * 0.6);
      var surfU = spec.meshSurfCm2 > 1 ? spec.meshSurfCm2 : (2 * (outerL * outerW + outerL * outerH + outerW * outerH) / 100);
      var massU = veU * 4.8e-3;
      return {
        kind: 'U_STYLE',
        shape: spec.shape || 'EE',
        c1: Number(C1u.toFixed(4)),
        c2: Number(C2u.toExponential(3)),
        ae: Number(aeU.toFixed(1)),
        amin: Number(Math.min(aMinU, aeU).toFixed(1)),
        le: Number(leU.toFixed(1)),
        ve: Math.round(veU),
        aw: Number(awU.toFixed(1)),
        bw: Number(bw.toFixed(1)),
        hw: Number(hwU.toFixed(1)),
        mlt: Number(mltU.toFixed(1)),
        centerDim: Number(cDim.toFixed(1)),
        centerDepth: Number(cDepth.toFixed(1)),
        outerL: Number(outerL.toFixed(1)),
        outerW: Number(outerW.toFixed(1)),
        outerH: Number(outerH.toFixed(1)),
        yokeH: Number(hYoke.toFixed(1)),
        outerLegW: Number(wLeg2.toFixed(1)),
        surfaceCm2: Number(surfU.toFixed(1)),
        massG: Math.round(massU),
        unitCostCny: Number((3.8 + massU * 0.085).toFixed(1)),
        segments: segsU.map(function (s) { return { name: s.name, lMm: Number(s.lMm.toFixed(1)), aMm2: Number(s.aMm2.toFixed(1)) }; })
      };
    }

    // E_STYLE: Symmetric 3-leg core (PQ / EE / ETD / RM / PLANAR)
    // Flux splits equally into two parallel return paths (left + right).
    // In IEC 60205 for full core:
    //   Section 1 (Center Post):    l1 = bw,                       A1 = A_center
    //   Section 2 (Top+Bot Yokes):  l2 = 2 * (hw + 0.5*cDim + 0.5*wOut) [mean flux turn],  A2 = 2 * A_yoke_branch (2 parallel flux paths!)
    //   Section 3 (Outer Legs):     l3 = bw,                       A3 = A_outer_left + A_outer_right
    //   Section 4 (4 Corner Turns): folded into l_center (+hYoke*0.5) & l_outer (+hYoke*0.5) per IEC 60205 Fig. 2
    var hwE = clamp(spec.hw || Math.max((outerL - cDim * 2.0) * 0.5, 2.0), 1.5, outerL * 0.44);
    var wOut = clamp(spec.outerLegW || Math.max(0.5 * (outerL - cDim - 2 * hwE), 1.5), 1.2, outerL * 0.40);

    var aCenter = spec.aCenterMm2 > 0
      ? spec.aCenterMm2
      : (isRound ? (Math.PI * cDim * cDim * 0.25) : (cDim * cDepth));
    var aOuterTotal = spec.aOuterTotalMm2 > 0
      ? spec.aOuterTotalMm2
      : (spec.aOuterEachMm2 > 0 ? (2 * spec.aOuterEachMm2) : (2 * wOut * outerW));
    // For PQ/RM/ETD sculpted yokes, effective radial yoke area per branch is ~0.5*(depth_center + depth_outer)*hYoke
    var yokeDepthEff = isRound ? (0.5 * (cDim * 0.92 + outerW)) : outerW;
    var aYokeBranch = spec.aYokeBranchMm2 > 0 ? spec.aYokeBranchMm2 : (hYoke * yokeDepthEff);
    var aYokeTotal = 2 * aYokeBranch; // two parallel return halves

    // IEC 60205 effective mean path segments (center post + corner arcs + parallel yokes + parallel outer legs)
    var rCornerIn = 0.5 * Math.min(hYoke, cDim * 0.5);
    var rCornerOut = 0.5 * Math.min(hYoke, wOut);
    var lCenter = bw + 0.5 * Math.PI * rCornerIn;
    var lOuter = bw + 0.5 * Math.PI * rCornerOut;
    var lYokePair = 2 * (hwE + 0.25 * cDim + 0.5 * wOut);
    var aCornerIn = 0.5 * (aCenter + aYokeTotal);

    var segs = [
      { name: '中心柱 (Center Post)', lMm: bw, aMm2: aCenter },
      { name: '中心转角过渡 (×2)', lMm: Math.max(lCenter - bw, hYoke * 0.55), aMm2: aCornerIn },
      { name: '上/下磁轭双并联 (Top+Bot Yokes)', lMm: lYokePair, aMm2: aYokeTotal },
      { name: '左右外边柱并联 (Outer Legs ×2)', lMm: lOuter, aMm2: aOuterTotal }
    ];

    var C1 = 0, C2 = 0;
    for (var si = 0; si < segs.length; si++) {
      var sg = segs[si];
      var aSeg = Math.max(sg.aMm2, 1.0);
      C1 += sg.lMm / aSeg;
      C2 += sg.lMm / (aSeg * aSeg);
    }

    var le = (C1 * C1) / Math.max(C2, 1e-12);
    var ae = C1 / Math.max(C2, 1e-12);
    var veIEC = le * ae;
    // Physical mesh volume if trustworthy and close to IEC Ve, else IEC Ve
    var ve = (spec.meshVolMm3 && spec.meshVolMm3 > veIEC * 0.55 && spec.meshVolMm3 < veIEC * 1.55)
      ? spec.meshVolMm3
      : veIEC;
    var amin = Math.min(aCenter, aOuterTotal, aYokeTotal, ae);
    var aw = bw * hwE;
    var mlt = isRound
      ? (Math.PI * (cDim + hwE))
      : (2 * (cDim + cDepth) + Math.PI * hwE);
    var surfCm2 = spec.meshSurfCm2 > 1
      ? spec.meshSurfCm2
      : (2 * (outerL * outerW + outerL * outerH + outerW * outerH) / 100);
    var massG = ve * 4.8e-3;
    var shapeOut = spec.shape || (outerH < 0.44 * outerL ? 'PLANAR' : (isRound ? 'PQ' : 'EE'));

    return {
      kind: 'E_STYLE',
      shape: shapeOut,
      c1: Number(C1.toFixed(4)),
      c2: Number(C2.toExponential(3)),
      ae: Number(ae.toFixed(1)),
      amin: Number(amin.toFixed(1)),
      le: Number(le.toFixed(1)),
      ve: Math.round(ve),
      veIEC: Math.round(veIEC),
      aw: Number(aw.toFixed(1)),
      bw: Number(bw.toFixed(1)),
      hw: Number(hwE.toFixed(1)),
      mlt: Number(mlt.toFixed(1)),
      centerDim: Number(cDim.toFixed(1)),
      centerDepth: Number(cDepth.toFixed(1)),
      outerL: Number(outerL.toFixed(1)),
      outerW: Number(outerW.toFixed(1)),
      outerH: Number(outerH.toFixed(1)),
      yokeH: Number(hYoke.toFixed(1)),
      outerLegW: Number(wOut.toFixed(1)),
      aCenterMm2: Number(aCenter.toFixed(1)),
      aOuterTotalMm2: Number(aOuterTotal.toFixed(1)),
      aYokeTotalMm2: Number(aYokeTotal.toFixed(1)),
      surfaceCm2: Number(surfCm2.toFixed(1)),
      massG: Math.round(massG),
      unitCostCny: Number((4.0 + massG * 0.085).toFixed(1)),
      segments: segs.map(function (s) { return { name: s.name, lMm: Number(s.lMm.toFixed(1)), aMm2: Number(s.aMm2.toFixed(1)) }; })
    };
  }

  // ==================== STL / OBJ / STEP Parsers ====================

  function parseSTLBuffer(buffer) {
    var bytes = new Uint8Array(buffer);
    if (bytes.length < 84) throw new Error('STL 文件过短或格式无效');

    var dv = new DataView(buffer);
    var triCountBin = dv.getUint32(80, true);
    var expectedBinSize = 84 + triCountBin * 50;
    var isBinary = (expectedBinSize === bytes.length) && triCountBin > 0 && triCountBin < 2000000;

    if (!isBinary) {
      var headStr = '';
      for (var h = 0; h < Math.min(bytes.length, 256); h++) headStr += String.fromCharCode(bytes[h]);
      if (headStr.indexOf('facet') >= 0 && headStr.indexOf('vertex') >= 0) {
        var text = new TextDecoder('utf-8').decode(bytes);
        return parseSTLAscii(text);
      }
      if (triCountBin > 0 && expectedBinSize <= bytes.length + 16) isBinary = true;
    }

    if (isBinary) {
      var tris = [];
      var off = 84;
      for (var i = 0; i < triCountBin; i++) {
        var v0 = [dv.getFloat32(off + 12, true), dv.getFloat32(off + 16, true), dv.getFloat32(off + 20, true)];
        var v1 = [dv.getFloat32(off + 24, true), dv.getFloat32(off + 28, true), dv.getFloat32(off + 32, true)];
        var v2 = [dv.getFloat32(off + 36, true), dv.getFloat32(off + 40, true), dv.getFloat32(off + 44, true)];
        tris.push([v0, v1, v2]);
        off += 50;
      }
      return { format: 'STL (Binary)', triangles: tris };
    }

    var fallbackText = new TextDecoder('utf-8').decode(bytes);
    return parseSTLAscii(fallbackText);
  }

  function parseSTLAscii(text) {
    var tris = [];
    var re = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;
    var verts = [];
    var m;
    while ((m = re.exec(text)) !== null) {
      verts.push([parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])]);
      if (verts.length === 3) {
        tris.push([verts[0], verts[1], verts[2]]);
        verts = [];
      }
    }
    if (!tris.length) throw new Error('未能从 ASCII STL 中解析到三角形面片');
    return { format: 'STL (ASCII)', triangles: tris };
  }

  function parseOBJText(text) {
    var lines = text.split(/\r?\n/);
    var verts = [];
    var tris = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.charAt(0) === '#') continue;
      if (line.indexOf('v ') === 0) {
        var parts = line.split(/\s+/);
        if (parts.length >= 4) {
          verts.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
        }
      } else if (line.indexOf('f ') === 0) {
        var fParts = line.split(/\s+/).slice(1);
        var idxs = [];
        for (var j = 0; j < fParts.length; j++) {
          var rawIdx = parseInt(fParts[j].split('/')[0], 10);
          if (!isFinite(rawIdx)) continue;
          var idx = rawIdx > 0 ? (rawIdx - 1) : (verts.length + rawIdx);
          if (idx >= 0 && idx < verts.length) idxs.push(idx);
        }
        for (j = 1; j < idxs.length - 1; j++) {
          tris.push([verts[idxs[0]], verts[idxs[j]], verts[idxs[j + 1]]]);
        }
      }
    }
    if (!tris.length) throw new Error('未能从 OBJ 文件中解析到有效三角面片');
    return { format: 'OBJ', triangles: tris };
  }

  function parseSTEPText(text) {
    var re = /CARTESIAN_POINT\s*\([^,]*,\s*\(\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*,\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*,\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*\)\s*\)/g;
    var pts = [];
    var m;
    while ((m = re.exec(text)) !== null) {
      var x = parseFloat(m[1]), y = parseFloat(m[2]), z = parseFloat(m[3]);
      if (isFinite(x) && isFinite(y) && isFinite(z)) pts.push([x, y, z]);
    }
    if (pts.length < 4) throw new Error('未能从 STEP 文件中提取到足够三维坐标点（请导出 STL/OBJ 获得完整 3D 网格）');
    return { format: 'STEP (点云特征提取)', triangles: [], points: pts };
  }

  function mapAxis(p, upAxis) {
    // Target coordinate convention: Y = center leg / vertical height, X = longest horizontal span, Z = depth
    if (upAxis === 'Z') return [p[0], p[2], -p[1]];
    if (upAxis === 'X') return [p[1], p[0], p[2]];
    return [p[0], p[1], p[2]];
  }

  // ==================== True 3D Multi-Plane Mesh Slicer & Connected-Component Leg Detector ====================
  // Slices a triangle soup at plane y = yCut, rasterizes closed interior via exact scanline even-odd winding rule,
  // and extracts connected leg components (area, centroid, bounding box, circularity, internal holes).
  function sliceTrianglesAtY(tris, yCut, minX, maxX, minZ, maxZ, gridN) {
    var segs = [];
    var eps = 1e-7;
    for (var i = 0; i < tris.length; i++) {
      var t = tris[i];
      var p0 = t[0], p1 = t[1], p2 = t[2];
      var y0 = p0[1], y1 = p1[1], y2 = p2[1];
      var yMinT = Math.min(y0, y1, y2);
      var yMaxT = Math.max(y0, y1, y2);
      if (yCut < yMinT - eps || yCut > yMaxT + eps || (yMaxT - yMinT) < eps) continue;

      var hits = [];
      var pairs = [[p0, p1], [p1, p2], [p2, p0]];
      for (var e = 0; e < 3; e++) {
        var a = pairs[e][0], b = pairs[e][1];
        var da = a[1] - yCut, db = b[1] - yCut;
        if ((da <= 0 && db > 0) || (db <= 0 && da > 0)) {
          var u = (yCut - a[1]) / (b[1] - a[1]);
          hits.push([a[0] + u * (b[0] - a[0]), a[2] + u * (b[2] - a[2])]);
        }
      }
      if (hits.length >= 2) {
        segs.push([hits[0][0], hits[0][1], hits[1][0], hits[1][1]]);
      }
    }

    var mask = new Uint8Array(gridN * gridN);
    if (!segs.length) return { mask: mask, areaMm2: 0, components: [], hasHole: false };

    var spanX = Math.max(maxX - minX, 1e-4);
    var spanZ = Math.max(maxZ - minZ, 1e-4);
    var cellW = spanX / gridN;
    var cellH = spanZ / gridN;
    var cellArea = cellW * cellH;
    var solidCount = 0;

    // Exact scanline even-odd winding rasterizer along Z rows
    var xCross = [];
    for (var iz = 0; iz < gridN; iz++) {
      var zc = minZ + (iz + 0.5) * cellH;
      xCross.length = 0;
      for (var s = 0; s < segs.length; s++) {
        var sg = segs[s];
        var z0 = sg[1], z1 = sg[3];
        if ((z0 <= zc && z1 > zc) || (z1 <= zc && z0 > zc)) {
          var tFrac = (zc - z0) / (z1 - z0);
          xCross.push(sg[0] + tFrac * (sg[2] - sg[0]));
        }
      }
      if (xCross.length < 2) continue;
      xCross.sort(function (a, b) { return a - b; });
      var rowOff = iz * gridN;
      for (var k = 0; k + 1 < xCross.length; k += 2) {
        var ix0 = clamp(Math.floor((xCross[k] - minX) / cellW), 0, gridN - 1);
        var ix1 = clamp(Math.floor((xCross[k + 1] - minX) / cellW), 0, gridN - 1);
        for (var ix = ix0; ix <= ix1; ix++) {
          if (!mask[rowOff + ix]) {
            mask[rowOff + ix] = 1;
            solidCount++;
          }
        }
      }
    }

    // 4-connected component labeling for individual legs
    var visited = new Uint8Array(gridN * gridN);
    var queue = new Int32Array(gridN * gridN);
    var comps = [];
    var minCompPixels = Math.max(4, Math.floor(gridN * gridN * 0.002));

    for (var idx = 0; idx < gridN * gridN; idx++) {
      if (!mask[idx] || visited[idx]) continue;
      var qh = 0, qt = 0;
      queue[qt++] = idx;
      visited[idx] = 1;
      var cnt = 0, sumX = 0, sumZ = 0, perimEdges = 0;
      var cMinX = gridN, cMaxX = -1, cMinZ = gridN, cMaxZ = -1;

      while (qh < qt) {
        var cur = queue[qh++];
        var cx = cur % gridN;
        var cz = (cur - cx) / gridN;
        cnt++;
        sumX += cx;
        sumZ += cz;
        if (cx < cMinX) cMinX = cx;
        if (cx > cMaxX) cMaxX = cx;
        if (cz < cMinZ) cMinZ = cz;
        if (cz > cMaxZ) cMaxZ = cz;

        // 4 neighbors
        if (cx > 0 && mask[cur - 1]) { if (!visited[cur - 1]) { visited[cur - 1] = 1; queue[qt++] = cur - 1; } } else perimEdges++;
        if (cx < gridN - 1 && mask[cur + 1]) { if (!visited[cur + 1]) { visited[cur + 1] = 1; queue[qt++] = cur + 1; } } else perimEdges++;
        if (cz > 0 && mask[cur - gridN]) { if (!visited[cur - gridN]) { visited[cur - gridN] = 1; queue[qt++] = cur - gridN; } } else perimEdges++;
        if (cz < gridN - 1 && mask[cur + gridN]) { if (!visited[cur + gridN]) { visited[cur + gridN] = 1; queue[qt++] = cur + gridN; } } else perimEdges++;
      }

      if (cnt >= minCompPixels) {
        var area = cnt * cellArea;
        var wMm = (cMaxX - cMinX + 1) * cellW;
        var dMm = (cMaxZ - cMinZ + 1) * cellH;
        var fillRatio = area / Math.max(wMm * dMm, 1e-4);
        var perimMm = perimEdges * 0.5 * (cellW + cellH);
        var circularity = (4 * Math.PI * area) / Math.max(perimMm * perimMm, 1e-4);
        comps.push({
          pixels: cnt,
          areaMm2: area,
          xMin: minX + cMinX * cellW,
          xMax: minX + (cMaxX + 1) * cellW,
          zMin: minZ + cMinZ * cellH,
          zMax: minZ + (cMaxZ + 1) * cellH,
          cx: minX + (sumX / cnt + 0.5) * cellW,
          cz: minZ + (sumZ / cnt + 0.5) * cellH,
          widthMm: wMm,
          depthMm: dMm,
          fillRatio: fillRatio,
          circularity: circularity,
          isRound: (fillRatio >= 0.68 && fillRatio <= 0.86 && Math.abs(wMm - dMm) / Math.max(wMm, dMm) < 0.22)
        });
      }
    }

    comps.sort(function (a, b) { return a.cx - b.cx; });

    // Check for interior void (e.g., horizontal Toroid hole) by flood-filling background from border
    var bgVis = new Uint8Array(gridN * gridN);
    var bqh = 0, bqt = 0;
    for (var bx = 0; bx < gridN; bx++) {
      var topI = bx, botI = (gridN - 1) * gridN + bx;
      if (!mask[topI] && !bgVis[topI]) { bgVis[topI] = 1; queue[bqt++] = topI; }
      if (!mask[botI] && !bgVis[botI]) { bgVis[botI] = 1; queue[bqt++] = botI; }
    }
    for (var bz = 0; bz < gridN; bz++) {
      var lI = bz * gridN, rI = bz * gridN + (gridN - 1);
      if (!mask[lI] && !bgVis[lI]) { bgVis[lI] = 1; queue[bqt++] = lI; }
      if (!mask[rI] && !bgVis[rI]) { bgVis[rI] = 1; queue[bqt++] = rI; }
    }
    while (bqh < bqt) {
      var bc = queue[bqh++];
      var bcx = bc % gridN, bcz = (bc - bcx) / gridN;
      if (bcx > 0 && !mask[bc - 1] && !bgVis[bc - 1]) { bgVis[bc - 1] = 1; queue[bqt++] = bc - 1; }
      if (bcx < gridN - 1 && !mask[bc + 1] && !bgVis[bc + 1]) { bgVis[bc + 1] = 1; queue[bqt++] = bc + 1; }
      if (bcz > 0 && !mask[bc - gridN] && !bgVis[bc - gridN]) { bgVis[bc - gridN] = 1; queue[bqt++] = bc - gridN; }
      if (bcz < gridN - 1 && !mask[bc + gridN] && !bgVis[bc + gridN]) { bgVis[bc + gridN] = 1; queue[bqt++] = bc + gridN; }
    }
    var holePixels = 0, hMinX = gridN, hMaxX = -1, hMinZ = gridN, hMaxZ = -1;
    for (idx = 0; idx < gridN * gridN; idx++) {
      if (!mask[idx] && !bgVis[idx]) {
        holePixels++;
        var hx = idx % gridN, hz = (idx - hx) / gridN;
        if (hx < hMinX) hMinX = hx; if (hx > hMaxX) hMaxX = hx;
        if (hz < hMinZ) hMinZ = hz; if (hz > hMaxZ) hMaxZ = hz;
      }
    }
    var hasHole = holePixels >= Math.max(8, gridN * gridN * 0.02);
    var holeDiaMm = hasHole ? 0.5 * ((hMaxX - hMinX + 1) * cellW + (hMaxZ - hMinZ + 1) * cellH) : 0;

    return {
      mask: mask,
      gridN: gridN,
      areaMm2: solidCount * cellArea,
      components: comps,
      hasHole: hasHole,
      holeAreaMm2: holePixels * cellArea,
      holeDiaMm: holeDiaMm
    };
  }

  // Analyze full 3D mesh via multi-plane Y slicing to extract REAL Ae, Amin, Le, Ve, bw, hw, Aw, legs & shared-leg info
  function analyzeSlicedMesh(tris, bounds, absVolMm3, surfCm2) {
    var minX = bounds.minX, maxX = bounds.maxX;
    var minY = bounds.minY, maxY = bounds.maxY;
    var minZ = bounds.minZ, maxZ = bounds.maxZ;
    var dx = maxX - minX, dy = maxY - minY, dz = maxZ - minZ;

    // Ensure X is the wider horizontal span so leg sorting along X works regardless of 90-deg CAD rotation
    var swapXZ = dz > dx * 1.08;
    var workTris = tris;
    if (swapXZ) {
      workTris = new Array(tris.length);
      for (var i = 0; i < tris.length; i++) {
        var t = tris[i];
        workTris[i] = [
          [t[0][2], t[0][1], t[0][0]],
          [t[1][2], t[1][1], t[1][0]],
          [t[2][2], t[2][1], t[2][0]]
        ];
      }
      var tmpMin = minX; minX = minZ; minZ = tmpMin;
      var tmpMax = maxX; maxX = maxZ; maxZ = tmpMax;
      var tmpD = dx; dx = dz; dz = tmpD;
    }

    var nSlices = 32;
    var gridN = 80;
    var slices = [];
    var maxSliceArea = 0;
    for (var s = 0; s < nSlices; s++) {
      var u = (s + 0.5) / nSlices;
      var yVal = minY + u * dy;
      var sl = sliceTrianglesAtY(workTris, yVal, minX, maxX, minZ, maxZ, gridN);
      sl.u = u;
      sl.y = yVal;
      if (sl.areaMm2 > maxSliceArea) maxSliceArea = sl.areaMm2;
      slices.push(sl);
    }

    // 1) Detect Horizontal Toroid (single component with persistent central hole across >=70% of height)
    var holeSlices = slices.filter(function (sl) { return sl.hasHole && sl.components.length === 1; });
    if (holeSlices.length >= Math.floor(nSlices * 0.65) && Math.abs(dx - dz) / Math.max(dx, dz) < 0.16) {
      var midSlT = holeSlices[Math.floor(holeSlices.length / 2)];
      var odT = 0.5 * (dx + dz);
      var idT = clamp(midSlT.holeDiaMm, 2, odT - 2);
      var iecT = computeIEC60205({
        kind: 'TOROID',
        outerL: odT,
        innerD: idT,
        outerH: dy
      });
      return {
        method: '3D 实体分层切片 + IEC 60205 环形闭式积分',
        iec: iecT,
        detectedLegs: [{ role: '环形磁芯截面', areaMm2: iecT.ae, widthMm: iecT.centerDim, depthMm: iecT.centerDepth, cx: 0, isRound: false }],
        integratedDetected: false,
        sharedLeg: null,
        gapDetectedMm: 0,
        slicePreview: {
          gridN: gridN,
          midMask: Array.prototype.slice.call(midSlT.mask),
          outerL: dx, outerW: dz, outerH: dy,
          bw: iecT.bw, hw: iecT.hw,
          legs: []
        }
      };
    }

    // 2) Identify Window Band: contiguous slices with >= 2 legs (or area < 0.78 * maxSliceArea)
    var bestRunStart = -1, bestRunEnd = -1, curStart = -1;
    for (s = 0; s < nSlices; s++) {
      var inWin = (slices[s].components.length >= 2) || (maxSliceArea > 1 && slices[s].areaMm2 < 0.78 * maxSliceArea && slices[s].areaMm2 > 0.05 * maxSliceArea);
      if (inWin) {
        if (curStart < 0) curStart = s;
        if (s - curStart > bestRunEnd - bestRunStart) {
          bestRunStart = curStart;
          bestRunEnd = s;
        }
      } else {
        curStart = -1;
      }
    }

    if (bestRunStart < 0 || (bestRunEnd - bestRunStart) < 2) {
      // Fallback: no window detected (e.g. non-closed mesh or wrong up-axis) -> bbox IEC estimate
      return null;
    }

    var bwMm = ((bestRunEnd - bestRunStart + 1) / nSlices) * dy;
    var yokeBotMm = (bestRunStart / nSlices) * dy;
    var yokeTopMm = ((nSlices - 1 - bestRunEnd) / nSlices) * dy;
    var yokeAvgMm = Math.max(0.5 * (yokeBotMm + yokeTopMm), 1.0);

    // Choose representative mid-window slice with the maximum number of detected legs (avoids hitting a center-leg air gap!)
    var maxLegCount = 0;
    for (s = bestRunStart; s <= bestRunEnd; s++) {
      if (slices[s].components.length > maxLegCount) maxLegCount = slices[s].components.length;
    }
    var winMidIdx = Math.floor(0.5 * (bestRunStart + bestRunEnd));
    var repSlice = slices[winMidIdx];
    if (repSlice.components.length < maxLegCount) {
      var bestDist = Infinity;
      for (s = bestRunStart; s <= bestRunEnd; s++) {
        if (slices[s].components.length === maxLegCount) {
          var d = Math.abs(s - winMidIdx);
          if (d < bestDist) { bestDist = d; repSlice = slices[s]; }
        }
      }
    }

    // Detect air gap in center leg if some slices inside window have fewer legs than maxLegCount
    var gapSlices = 0;
    if (maxLegCount >= 3) {
      for (s = bestRunStart + 1; s <= bestRunEnd - 1; s++) {
        if (slices[s].components.length < maxLegCount) gapSlices++;
      }
    }
    var gapDetectedMm = (gapSlices > 0 && gapSlices < (bestRunEnd - bestRunStart) * 0.45)
      ? Number(((gapSlices / nSlices) * dy).toFixed(2))
      : 0;

    var legs = repSlice.components;
    var nLegs = legs.length;

    // Average leg cross-section across all full-leg window slices for noise reduction
    var legSummaries = legs.map(function (lg, idx) {
      var sumA = 0, sumW = 0, sumD = 0, cnt = 0;
      for (var k = bestRunStart; k <= bestRunEnd; k++) {
        if (slices[k].components.length === nLegs) {
          sumA += slices[k].components[idx].areaMm2;
          sumW += slices[k].components[idx].widthMm;
          sumD += slices[k].components[idx].depthMm;
          cnt++;
        }
      }
      var avgA = cnt > 0 ? (sumA / cnt) : lg.areaMm2;
      var avgW = cnt > 0 ? (sumW / cnt) : lg.widthMm;
      var avgD = cnt > 0 ? (sumD / cnt) : lg.depthMm;
      return {
        idx: idx,
        areaMm2: Number(avgA.toFixed(1)),
        widthMm: Number(avgW.toFixed(1)),
        depthMm: Number(avgD.toFixed(1)),
        xMin: lg.xMin,
        xMax: lg.xMax,
        cx: lg.cx,
        isRound: lg.isRound,
        role: ''
      };
    });

    // Compute window widths (gaps between consecutive legs along X)
    var winGaps = [];
    for (var gi = 0; gi < nLegs - 1; gi++) {
      winGaps.push(Math.max(legSummaries[gi + 1].xMin - legSummaries[gi].xMax, 0.5));
    }

    var iec, integratedDetected = false, sharedLeg = null;
    if (nLegs === 2) {
      // U / UI / UU 2-leg core
      legSummaries[0].role = '左磁柱 (Leg 1)';
      legSummaries[1].role = '右磁柱 (Leg 2)';
      var hw2 = winGaps[0] || Math.max(dx - legSummaries[0].widthMm - legSummaries[1].widthMm, 2);
      iec = computeIEC60205({
        kind: 'U_STYLE',
        shape: dy < 0.44 * dx ? 'PLANAR' : 'EE',
        outerL: dx, outerW: dz, outerH: dy,
        bw: bwMm, hw: hw2, yokeH: yokeAvgMm,
        centerDim: legSummaries[0].widthMm,
        centerDepth: legSummaries[0].depthMm,
        outerLegW: legSummaries[1].widthMm,
        isRoundCenter: legSummaries[0].isRound,
        aCenterMm2: legSummaries[0].areaMm2,
        aOuterMm2: legSummaries[1].areaMm2,
        meshVolMm3: absVolMm3,
        meshSurfCm2: surfCm2
      });
    } else if (nLegs === 3) {
      // Standard 3-leg EE / PQ / ETD / RM / PLANAR core
      legSummaries[0].role = '左外边柱';
      legSummaries[1].role = '中心柱 (Center)';
      legSummaries[2].role = '右外边柱';
      var hw3 = 0.5 * (winGaps[0] + winGaps[1]);
      var cLeg = legSummaries[1];
      var oLeft = legSummaries[0], oRight = legSummaries[2];
      var shape3 = dy < 0.44 * dx ? 'PLANAR' : (cLeg.isRound ? (dz > dx * 0.86 ? 'RM' : (dz < dx * 0.52 ? 'ETD' : 'PQ')) : 'EE');
      iec = computeIEC60205({
        kind: 'E_STYLE',
        shape: shape3,
        outerL: dx, outerW: dz, outerH: dy,
        bw: bwMm, hw: hw3, yokeH: yokeAvgMm,
        centerDim: cLeg.widthMm,
        centerDepth: cLeg.depthMm,
        outerLegW: 0.5 * (oLeft.widthMm + oRight.widthMm),
        isRoundCenter: cLeg.isRound,
        aCenterMm2: cLeg.areaMm2,
        aOuterTotalMm2: oLeft.areaMm2 + oRight.areaMm2,
        meshVolMm3: absVolMm3,
        meshSurfCm2: surfCm2
      });
    } else {
      // 4+ legs: Integrated Multi-Unit Magnetic Core (e.g., 2-unit or 3-unit shared-leg PQ/EE array!)
      integratedDetected = true;
      // Pick largest interior leg as main center post, and identify shared side leg between main and aux posts
      var sortedByArea = legSummaries.slice().sort(function (a, b) { return b.areaMm2 - a.areaMm2; });
      var mainLeg = sortedByArea[0];
      var auxLeg = sortedByArea[1] || legSummaries[legSummaries.length - 1];
      // Shared leg sits between mainLeg and auxLeg if >= 5 legs, or is the middle leg in a 4-leg 2-unit core
      var shLeg = legSummaries[Math.floor(nLegs / 2)];
      if (nLegs >= 5) {
        // In 5-leg (Out - Main - Shared - Aux - Out), index 2 is shared side leg
        shLeg = legSummaries[2];
        legSummaries[0].role = '左外边柱';
        legSummaries[1].role = '主磁柱 (T1)';
        legSummaries[2].role = '共用边柱 (Shared)';
        legSummaries[3].role = '辅助磁柱 (T2/Lr)';
        legSummaries[4].role = '右外边柱';
        mainLeg = legSummaries[1];
        auxLeg = legSummaries[3];
      } else {
        for (var li = 0; li < nLegs; li++) {
          if (li === 0) legSummaries[li].role = '左外边柱';
          else if (li === nLegs - 1) legSummaries[li].role = '右外边柱';
          else if (legSummaries[li] === shLeg) legSummaries[li].role = '共用边柱 (Shared)';
          else legSummaries[li].role = '集成磁柱 #' + li;
        }
      }
      var avgHw = winGaps.reduce(function (a, b) { return a + b; }, 0) / Math.max(winGaps.length, 1);
      var unitSpanL = mainLeg.widthMm + 2 * avgHw + 2 * (legSummaries[0].widthMm);
      var shLeMm = Number((bwMm + yokeAvgMm).toFixed(1));
      var shVeMm3 = Math.round(shLeg.areaMm2 * shLeMm);
      sharedLeg = {
        aeMm2: shLeg.areaMm2,
        leMm: shLeMm,
        veMm3: shVeMm3,
        widthMm: shLeg.widthMm,
        depthMm: shLeg.depthMm,
        auxAeMm2: auxLeg.areaMm2,
        nLegsTotal: nLegs,
        suggestedTopo: nLegs >= 6 ? 'tr1_tr2_lr' : 'tr_lr'
      };
      iec = computeIEC60205({
        kind: 'E_STYLE',
        shape: mainLeg.isRound ? 'PQ' : 'EE',
        outerL: Math.min(dx, unitSpanL),
        outerW: dz,
        outerH: dy,
        bw: bwMm, hw: avgHw, yokeH: yokeAvgMm,
        centerDim: mainLeg.widthMm,
        centerDepth: mainLeg.depthMm,
        outerLegW: shLeg.widthMm,
        isRoundCenter: mainLeg.isRound,
        aCenterMm2: mainLeg.areaMm2,
        aOuterTotalMm2: legSummaries[0].areaMm2 + shLeg.areaMm2,
        meshVolMm3: absVolMm3 * (unitSpanL / Math.max(dx, 1)),
        meshSurfCm2: surfCm2
      });
      // Keep full assembly outerL for display
      iec.assemblyOuterL = Number(dx.toFixed(1));
    }

    return {
      method: '3D 实体分层切片 (' + nSlices + '层) + IEC 60205 磁路积分',
      iec: iec,
      detectedLegs: legSummaries,
      integratedDetected: integratedDetected,
      sharedLeg: sharedLeg,
      gapDetectedMm: gapDetectedMm,
      slicePreview: {
        gridN: gridN,
        midMask: Array.prototype.slice.call(repSlice.mask),
        outerL: dx, outerW: dz, outerH: dy,
        bw: iec.bw, hw: iec.hw,
        minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ,
        legs: legSummaries
      }
    };
  }

  // Process raw triangles/points with unit scale (mm/cm/m/inch) & upAxis -> normalized render mesh + TRUE sliced IEC 60205 core params
  function buildProcessedMesh(raw, fileName, unitScale, upAxis) {
    var scale = Math.max(parseFloat(unitScale) || 1.0, 1e-4);
    var axis = upAxis || 'Y';
    var trisRaw = raw.triangles || [];
    var ptsRaw = raw.points || [];

    var minX = Infinity, minY = Infinity, minZ = Infinity;
    var maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    var signedVol = 0;
    var surfArea = 0;

    function accPt(p) {
      if (p[0] < minX) minX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[2] < minZ) minZ = p[2];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] > maxY) maxY = p[1];
      if (p[2] > maxZ) maxZ = p[2];
    }

    var transformed = [];
    if (trisRaw.length > 0) {
      for (var i = 0; i < trisRaw.length; i++) {
        var t = trisRaw[i];
        var a = mapAxis(t[0], axis), b = mapAxis(t[1], axis), c = mapAxis(t[2], axis);
        a = [a[0] * scale, a[1] * scale, a[2] * scale];
        b = [b[0] * scale, b[1] * scale, b[2] * scale];
        c = [c[0] * scale, c[1] * scale, c[2] * scale];
        accPt(a); accPt(b); accPt(c);
        transformed.push([a, b, c]);

        var bx = b[1] * c[2] - b[2] * c[1];
        var by = b[2] * c[0] - b[0] * c[2];
        var bz = b[0] * c[1] - b[1] * c[0];
        signedVol += (a[0] * bx + a[1] * by + a[2] * bz) / 6;

        var e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
        var e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
        surfArea += 0.5 * Math.hypot(
          e1y * e2z - e1z * e2y,
          e1z * e2x - e1x * e2z,
          e1x * e2y - e1y * e2x
        );
      }
    } else {
      for (i = 0; i < ptsRaw.length; i++) {
        var pt = mapAxis(ptsRaw[i], axis);
        accPt([pt[0] * scale, pt[1] * scale, pt[2] * scale]);
      }
    }

    var dx = Math.max(maxX - minX, 1);
    var dy = Math.max(maxY - minY, 1);
    var dz = Math.max(maxZ - minZ, 1);
    var cx = 0.5 * (minX + maxX);
    var cy = 0.5 * (minY + maxY);
    var cz = 0.5 * (minZ + maxZ);
    var maxSpan = Math.max(dx, dy, dz);
    var normScale = 2.0 / maxSpan;

    var maxRenderTris = 1200;
    var step = transformed.length > maxRenderTris ? (transformed.length / maxRenderTris) : 1;
    var renderTris = [];
    for (var ti = 0; ti < transformed.length; ti += step) {
      var tr = transformed[Math.floor(ti)];
      renderTris.push([
        [(tr[0][0] - cx) * normScale, (tr[0][1] - cy) * normScale, (tr[0][2] - cz) * normScale],
        [(tr[1][0] - cx) * normScale, (tr[1][1] - cy) * normScale, (tr[1][2] - cz) * normScale],
        [(tr[2][0] - cx) * normScale, (tr[2][1] - cy) * normScale, (tr[2][2] - cz) * normScale]
      ]);
    }

    var bboxVolMm3 = dx * dy * dz;
    var absVol = Math.abs(signedVol);
    var estSurfCm2 = surfArea > 100 ? (surfArea / 100) : (2 * (dx * dz + dx * dy + dz * dy) / 100);
    var baseName = String(fileName || 'Imported3D').replace(/\.[^.]+$/, '');

    // Run true multi-plane 3D slicing when triangle mesh is available
    var sliceAnalysis = null;
    if (transformed.length >= 12) {
      try {
        sliceAnalysis = analyzeSlicedMesh(
          transformed,
          { minX: minX, maxX: maxX, minY: minY, maxY: maxY, minZ: minZ, maxZ: maxZ },
          (absVol > bboxVolMm3 * 0.08 && absVol <= bboxVolMm3 * 1.05) ? absVol : 0,
          estSurfCm2
        );
      } catch (e) { sliceAnalysis = null; }
    }

    var estimatedCore;
    var analysisMeta;
    if (sliceAnalysis && sliceAnalysis.iec) {
      var r = sliceAnalysis.iec;
      estimatedCore = Object.assign({}, r, { name: baseName + ' (3D切片)' });
      analysisMeta = {
        exactSliced: true,
        method: sliceAnalysis.method,
        c1: r.c1,
        c2: r.c2,
        segments: r.segments,
        detectedLegs: sliceAnalysis.detectedLegs,
        integratedDetected: sliceAnalysis.integratedDetected,
        sharedLeg: sliceAnalysis.sharedLeg,
        gapDetectedMm: sliceAnalysis.gapDetectedMm,
        slicePreview: sliceAnalysis.slicePreview
      };
    } else {
      // Fallback for STEP point cloud or open non-watertight shells: IEC 60205 envelope estimation
      var outerL = Math.max(dx, dz);
      var outerW = Math.min(dx, dz);
      var outerH = dy;
      var estShape = outerH < 0.44 * outerL ? 'PLANAR' : (outerW < 0.58 * outerL ? 'EE' : 'PQ');
      var isR = (estShape === 'PQ' || estShape === 'ETD' || estShape === 'RM');
      var iecFb = computeIEC60205({
        kind: 'E_STYLE',
        shape: estShape,
        outerL: outerL, outerW: outerW, outerH: outerH,
        isRoundCenter: isR,
        meshVolMm3: (absVol > bboxVolMm3 * 0.12 && absVol <= bboxVolMm3 * 1.05) ? absVol : 0,
        meshSurfCm2: estSurfCm2
      });
      estimatedCore = Object.assign({}, iecFb, { name: baseName + ' (3D包络)' });
      analysisMeta = {
        exactSliced: false,
        method: '3D 包络尺寸 + IEC 60205 标准比例估算（建议导入闭合 STL/OBJ 获得精确分层切片）',
        c1: iecFb.c1,
        c2: iecFb.c2,
        segments: iecFb.segments,
        detectedLegs: [],
        integratedDetected: false,
        sharedLeg: null,
        gapDetectedMm: 0,
        slicePreview: null
      };
    }

    return {
      fileName: fileName,
      format: raw.format,
      rawTriCount: trisRaw.length,
      renderTriCount: renderTris.length,
      hasMesh: renderTris.length > 0,
      unitScale: scale,
      upAxis: axis,
      rawRef: raw,
      renderTris: renderTris,
      normDims: { L: dx * normScale, H: dy * normScale, D: dz * normScale },
      estimatedCore: estimatedCore,
      analysis: analysisMeta
    };
  }

  function parseFile(file, unitScale, upAxis) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('未选择文件')); return; }
      var name = file.name || 'model.stl';
      var ext = name.toLowerCase().split('.').pop();
      var reader = new FileReader();

      reader.onerror = function () { reject(new Error('读取文件失败')); };
      if (ext === 'stl') {
        reader.onload = function () {
          try {
            var raw = parseSTLBuffer(reader.result);
            resolve(buildProcessedMesh(raw, name, unitScale || 1.0, upAxis || 'Y'));
          } catch (e) { reject(e); }
        };
        reader.readAsArrayBuffer(file);
      } else if (ext === 'obj') {
        reader.onload = function () {
          try {
            var raw = parseOBJText(String(reader.result || ''));
            resolve(buildProcessedMesh(raw, name, unitScale || 1.0, upAxis || 'Y'));
          } catch (e) { reject(e); }
        };
        reader.readAsText(file);
      } else if (ext === 'step' || ext === 'stp') {
        reader.onload = function () {
          try {
            var raw = parseSTEPText(String(reader.result || ''));
            resolve(buildProcessedMesh(raw, name, unitScale || 1.0, upAxis || 'Y'));
          } catch (e) { reject(e); }
        };
        reader.readAsText(file);
      } else {
        reject(new Error('3D 模型支持 .STL / .OBJ / .STEP；2D 平面图请导入 .DXF / .SVG / .PNG / .JPG / .PDF'));
      }
    });
  }

  function reorientMesh(processed, unitScale, upAxis) {
    if (!processed || !processed.rawRef) return processed;
    return buildProcessedMesh(processed.rawRef, processed.fileName, unitScale, upAxis);
  }

  DABCyclo.MagMesh = {
    computeIEC60205: computeIEC60205,
    parseFile: parseFile,
    parseSTLBuffer: parseSTLBuffer,
    parseOBJText: parseOBJText,
    parseSTEPText: parseSTEPText,
    buildProcessedMesh: buildProcessedMesh,
    reorientMesh: reorientMesh
  };
})(window);
