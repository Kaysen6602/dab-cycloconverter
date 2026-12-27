(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function thermalColorRgb(t) {
    var x = clamp(t, 0, 1);
    var stops = [
      [0.00, [24, 52, 134]],
      [0.24, [32, 132, 198]],
      [0.48, [46, 192, 130]],
      [0.70, [245, 198, 42]],
      [0.86, [244, 96, 36]],
      [1.00, [255, 238, 172]]
    ];
    for (var i = 0; i < stops.length - 1; i++) {
      if (x <= stops[i + 1][0]) {
        var u = (x - stops[i][0]) / Math.max(stops[i + 1][0] - stops[i][0], 1e-6);
        var a = stops[i][1], b = stops[i + 1][1];
        return [
          Math.round(a[0] + (b[0] - a[0]) * u),
          Math.round(a[1] + (b[1] - a[1]) * u),
          Math.round(a[2] + (b[2] - a[2]) * u)
        ];
      }
    }
    return [255, 238, 172];
  }

  function fieldColorRgb(t) {
    var x = clamp(t, 0, 1);
    var stops = [
      [0.00, [20, 36, 88]],
      [0.25, [14, 132, 210]],
      [0.52, [16, 198, 152]],
      [0.78, [248, 196, 36]],
      [1.00, [244, 58, 94]]
    ];
    for (var i = 0; i < stops.length - 1; i++) {
      if (x <= stops[i + 1][0]) {
        var u = (x - stops[i][0]) / Math.max(stops[i + 1][0] - stops[i][0], 1e-6);
        var a = stops[i][1], b = stops[i + 1][1];
        return [
          Math.round(a[0] + (b[0] - a[0]) * u),
          Math.round(a[1] + (b[1] - a[1]) * u),
          Math.round(a[2] + (b[2] - a[2]) * u)
        ];
      }
    }
    return [244, 58, 94];
  }

  function rgbStr(rgb, shade, alpha, specAdd) {
    var s = shade !== undefined ? shade : 1;
    var sp = specAdd || 0;
    var r = clamp(Math.round(rgb[0] * s + sp), 0, 255);
    var g = clamp(Math.round(rgb[1] * s + sp), 0, 255);
    var b = clamp(Math.round(rgb[2] * s + sp), 0, 255);
    if (alpha !== undefined && alpha < 0.995) {
      return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha.toFixed(3) + ')';
    }
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function getTheme() {
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      isLight: isLight,
      bgTop: isLight ? '#f2efe6' : '#080f1d',
      bgBot: isLight ? '#e5e2d7' : '#0d1729',
      grid: isLight ? 'rgba(45, 52, 46, 0.09)' : 'rgba(148, 163, 184, 0.10)',
      text: isLight ? '#525c55' : '#94a3b8',
      textStrong: isLight ? '#262c28' : '#f1f5f9',
      coreBase: isLight ? [70, 82, 100] : [74, 88, 110],
      bobbin: isLight ? [148, 163, 184] : [96, 112, 134],
      priCu: [228, 132, 54],
      secCu: [45, 190, 172],
      kapton: [215, 165, 38],
      pcbSub: [24, 118, 76],
      gapSpacer: [56, 189, 248]
    };
  }

  function setupCanvas(canvas, minH) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 320);
    var h = Math.max(rect.height, minH || 360);
    var dpr = window.devicePixelRatio || 1;
    var tw = Math.round(w * dpr);
    var th = Math.round(h * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  function makeCamera(yaw, pitch, zoom, W, H, scalePx) {
    var cy = Math.cos(yaw), sy = Math.sin(yaw);
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    var dist = 5.4 / clamp(zoom || 1.0, 0.45, 2.4);
    var fov = Math.min(W, H) * 0.92 * (scalePx || 1.0);
    var cx = W * 0.47;
    var cy2 = H * 0.52;

    function transform(p) {
      var x1 = p[0] * cy - p[2] * sy;
      var z1 = p[0] * sy + p[2] * cy;
      var y2 = p[1] * cp - z1 * sp;
      var z2 = p[1] * sp + z1 * cp;
      return [x1, y2, z2];
    }

    function project(p) {
      var v = transform(p);
      var denom = Math.max(dist - v[2], 0.35);
      var k = fov / denom;
      return { x: cx + v[0] * k, y: cy2 - v[1] * k, z: v[2], k: k };
    }

    return { transform: transform, project: project };
  }

  // ==================== Shared Exact Winding Turn Layout (1:1 for 3D & 2D) ====================
  // Computes exact physical position (in mm) of EVERY individual turn in the core window (respects safety marginMm!)
  function computeTurnLayout(core, wind, rStartMm, isSec, marginMm) {
    var mMm = Math.max(marginMm || 0, 0);
    var bwUsable = Math.max(core.bw - 1.6 - 2 * mMm, 3.0);
    var z0Mm = (core.bw - bwUsable) * 0.5;
    var totalTurns = Math.max(Math.round(wind.turns * (wind.wireType === 'flat' || wind.wireType === 'foil' ? wind.nPar : 1)), 1);
    var nLayers = Math.max(Math.round(wind.layers || 1), 1);
    var tpl = Math.max(Math.round(wind.turnsPerLayer || Math.ceil(totalTurns / nLayers)), 1);
    if (nLayers * tpl < totalTurns) nLayers = Math.ceil(totalTurns / tpl);

    var radStep = wind.fillHeightMm / nLayers;
    var axStep = bwUsable / tpl;
    var turns = [];

    if (wind.wireType === 'foil') {
      // Foil: N concentric thin vertical sheets spanning full usable axial width
      var foilAx = Math.min(wind.condAxialMm || bwUsable * 0.92, bwUsable);
      for (var fi = 0; fi < totalTurns; fi++) {
        var rF = rStartMm + (fi + 0.5) * (wind.fillHeightMm / totalTurns);
        turns.push({
          idx: fi, layer: fi, posInLayer: 0,
          rMm: rF, zMm: core.bw * 0.5,
          radThickMm: Math.max((wind.fillHeightMm / totalTurns) * 0.72, 0.12),
          axHeightMm: foilAx,
          wireType: 'foil',
          isSec: !!isSec
        });
      }
      return { turns: turns, nLayers: totalTurns, tpl: 1, rStartMm: rStartMm, rEndMm: rStartMm + wind.fillHeightMm };
    }

    if (wind.wireType === 'pcb') {
      // PCB planar: stacked horizontally along Z (vertical axis), multiple concentric tracks along R
      var nBoards = Math.max(nLayers, 1);
      var tracksPerBoard = Math.max(Math.ceil(totalTurns / nBoards), 1);
      var zStepP = bwUsable / nBoards;
      var rStepP = wind.fillHeightMm / tracksPerBoard;
      var cntP = 0;
      for (var bi = 0; bi < nBoards; bi++) {
        for (var trk = 0; trk < tracksPerBoard && cntP < totalTurns; trk++) {
          turns.push({
            idx: cntP++, layer: bi, posInLayer: trk,
            rMm: rStartMm + (trk + 0.5) * rStepP,
            zMm: z0Mm + (bi + 0.5) * zStepP,
            radThickMm: Math.max(rStepP * 0.80, 0.35),
            axHeightMm: Math.min(Math.max(wind.dEffMm * 2.2, 0.25), zStepP * 0.52),
            wireType: 'pcb',
            isSec: !!isSec
          });
        }
      }
      return { turns: turns, nLayers: nBoards, tpl: tracksPerBoard, rStartMm: rStartMm, rEndMm: rStartMm + wind.fillHeightMm };
    }

    // Round, Litz, and Flat wire: exact turn-by-turn placement layer by layer
    var cnt = 0;
    for (var ly = 0; ly < nLayers; ly++) {
      var turnsInThisLayer = Math.min(tpl, totalTurns - cnt);
      var rLay = rStartMm + (ly + 0.5) * radStep;
      // Pack actual turns centered vertically inside window (or aligned cleanly from bottom to top)
      var actualSpanZ = turnsInThisLayer * Math.min(axStep, (wind.condAxialMm || axStep) * 1.12);
      var zStart = (core.bw - actualSpanZ) * 0.5;
      var localStepZ = actualSpanZ / Math.max(turnsInThisLayer, 1);

      for (var ti = 0; ti < turnsInThisLayer; ti++) {
        var zPos = zStart + (ti + 0.5) * localStepZ;
        var radT = Math.min(wind.condRadialMm || radStep * 0.86, radStep * 0.88);
        var axH = Math.min(wind.condAxialMm || localStepZ * 0.88, localStepZ * 0.90);
        if (wind.wireType === 'round' || wind.wireType === 'litz') {
          var diam = Math.min(radT, axH);
          radT = diam;
          axH = diam;
        }
        turns.push({
          idx: cnt++, layer: ly, posInLayer: ti,
          rMm: rLay, zMm: zPos,
          radThickMm: Math.max(radT, 0.22),
          axHeightMm: Math.max(axH, 0.22),
          wireType: wind.wireType,
          isSec: !!isSec
        });
      }
    }
    return { turns: turns, nLayers: nLayers, tpl: tpl, rStartMm: rStartMm, rEndMm: rStartMm + wind.fillHeightMm };
  }

  // ==================== 3D Primitive Builders ====================
  function addBox(faces, cx, cy, cz, sx, sy, sz, colorRgb, alpha, edgeStroke, glossy) {
    var hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    var v = [
      [cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz],
      [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz],
      [cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz],
      [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz]
    ];
    var quads = [
      [0, 3, 2, 1], [4, 5, 6, 7],
      [0, 1, 5, 4], [2, 3, 7, 6],
      [0, 4, 7, 3], [1, 2, 6, 5]
    ];
    for (var i = 0; i < quads.length; i++) {
      var q = quads[i];
      faces.push({
        pts: [v[q[0]], v[q[1]], v[q[2]], v[q[3]]],
        rgb: colorRgb, alpha: alpha === undefined ? 1 : alpha,
        stroke: edgeStroke || null, glossy: !!glossy
      });
    }
  }

  // Extrude any 2D XZ polygon vertically along [y0, y1] (used for authentic PQ / RM sculpted top & bottom plates!)
  function addExtrudedPolyY(faces, polyXZ, y0, y1, colorRgb, alpha, edgeStroke) {
    var n = polyXZ.length;
    if (n < 3) return;
    // Compute centroid for fan triangulation of top & bottom caps (works cleanly for star-convex PQ/RM plates!)
    var cx = 0, cz = 0;
    for (var i = 0; i < n; i++) { cx += polyXZ[i][0]; cz += polyXZ[i][1]; }
    cx /= n; cz /= n;

    for (i = 0; i < n; i++) {
      var p0 = polyXZ[i];
      var p1 = polyXZ[(i + 1) % n];
      // Side wall quad
      faces.push({
        pts: [[p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]]],
        rgb: colorRgb, alpha: alpha, stroke: null, glossy: false
      });
      // Top cap triangle
      faces.push({
        pts: [[cx, y1, cz], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]]],
        rgb: colorRgb, alpha: alpha, stroke: null, glossy: false
      });
      // Bottom cap triangle
      faces.push({
        pts: [[cx, y0, cz], [p1[0], y0, p1[1]], [p0[0], y0, p0[1]]],
        rgb: colorRgb, alpha: alpha, stroke: null, glossy: false
      });
    }
    // Draw crisp outer perimeter wire outline on top & bottom cap rims for CAD sharpness
    if (edgeStroke) {
      var topRim = [], botRim = [];
      for (i = 0; i < n; i++) {
        topRim.push([polyXZ[i][0], y1, polyXZ[i][1]]);
        botRim.push([polyXZ[i][0], y0, polyXZ[i][1]]);
      }
      faces.push({ pts: topRim, rgb: colorRgb, alpha: 0, stroke: edgeStroke, isRimOnly: true });
      faces.push({ pts: botRim, rgb: colorRgb, alpha: 0, stroke: edgeStroke, isRimOnly: true });
    }
  }

  // Exact Non-Self-Intersecting Industrial PQ Core Top/Bottom Base Plate (IEC 62317-13):
  // Broad beveled shoulders over the left/right curved outer legs + deep sculpted front (+Z) & back (-Z)
  // trapezoidal/curved recesses down to the center-post waist so coils & bobbin naturally peek out!
  function addPQPlateY(faces, y0, y1, L, D, cRad, rWin, cutaway, colorRgb, alpha, edgeStroke) {
    var hx = L * 0.5;
    var hz = D * 0.5;
    // IEC 62317-13 PQ proportions (e.g. PQ40/40: A=40.5, C=28.0, G=28.0 => G/A ≈ 0.69, waist ≈ 0.60*C)
    var gHalf = Math.min(hx * 0.69, Math.max(rWin * 0.78, cRad * 1.48));
    var waistX = Math.min(gHalf * 0.52, Math.max(cRad * 0.88, hx * 0.24));
    var zWaist = clamp(Math.max(cRad * 1.08, hz * 0.56), hz * 0.50, hz * 0.72);
    var chamX = hx * 0.085;
    var chamZ = hz * 0.14;

    // Single-valued symmetric half-depth zHalf(x) for x in [0, hx] (exact, smooth, zero self-intersection!)
    function pqHalfZ(ax) {
      if (ax <= waistX) {
        // Gentle curved waist right over the round center post
        var u0 = ax / Math.max(waistX, 0.01);
        return zWaist + (hz - zWaist) * 0.06 * u0 * u0;
      }
      if (ax <= gHalf) {
        // Iconic sloped PQ cutaway cheek from center waist out to the outer leg shoulder
        var u1 = (ax - waistX) / Math.max(gHalf - waistX, 0.01);
        // Smooth S-blend bevel (matches molded ferrite fillet transitions)
        var blend = u1 * u1 * (3 - 2 * u1);
        return zWaist + (hz - zWaist) * (0.06 + 0.94 * blend);
      }
      if (ax <= hx - chamX) {
        return hz;
      }
      // Crisp outer corner chamfer
      var u2 = (ax - (hx - chamX)) / Math.max(chamX, 0.01);
      return hz - chamZ * u2;
    }

    // Sample X stations symmetrically from -hx to +hx (dense across the sculpted cheeks!)
    var posXs = [0, waistX * 0.5, waistX];
    for (var si = 1; si <= 5; si++) {
      posXs.push(waistX + (gHalf - waistX) * (si / 5));
    }
    posXs.push(gHalf + (hx - chamX - gHalf) * 0.5);
    posXs.push(hx - chamX);
    posXs.push(hx);

    var xs = [];
    for (var k = posXs.length - 1; k >= 1; k--) xs.push(-posXs[k]);
    for (k = 0; k < posXs.length; k++) xs.push(posXs[k]);

    // On PQ cores, the front coil window is ALREADY wide open! Keep the sculpted PQ top/bottom plates
    // 100% intact for cutaway <= 0.55 (so the user always sees the authentic PQ cap while inspecting the
    // exposed center post & air gaps); only slice back the front of the PQ plate for deep cutaway > 0.55.
    var plateCut = cutaway > 0.55 ? ((cutaway - 0.55) / 0.45) : 0;
    var zCut = plateCut > 0.01 ? (hz * (1 - 1.18 * plateCut)) : (hz + 10);

    var zFronts = [], zBacks = [];
    for (k = 0; k < xs.length; k++) {
      var zh = pqHalfZ(Math.abs(xs[k]));
      var zf = Math.min(zh, zCut);
      var zb = -zh;
      if (zf < zb + 0.01) zf = zb + 0.01;
      zFronts.push(zf);
      zBacks.push(zb);
    }

    // Extrude exact convex quad strips along X (100% watertight, NEVER fills over concave notches!)
    for (k = 0; k < xs.length - 1; k++) {
      var x0 = xs[k], x1 = xs[k + 1];
      var zf0 = zFronts[k], zf1 = zFronts[k + 1];
      var zb0 = zBacks[k], zb1 = zBacks[k + 1];
      // Top cap quad
      faces.push({ pts: [[x0, y1, zb0], [x1, y1, zb1], [x1, y1, zf1], [x0, y1, zf0]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: false });
      // Bottom cap quad
      faces.push({ pts: [[x0, y0, zf0], [x1, y0, zf1], [x1, y0, zb1], [x0, y0, zb0]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: false });
      // Front side wall quad
      faces.push({ pts: [[x0, y0, zf0], [x1, y0, zf1], [x1, y1, zf1], [x0, y1, zf0]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: false });
      // Back side wall quad
      faces.push({ pts: [[x1, y0, zb1], [x0, y0, zb0], [x0, y1, zb0], [x1, y1, zb1]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: false });
    }
    // Left & right end cap walls
    var last = xs.length - 1;
    faces.push({ pts: [[xs[0], y0, zBacks[0]], [xs[0], y0, zFronts[0]], [xs[0], y1, zFronts[0]], [xs[0], y1, zBacks[0]]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: false });
    faces.push({ pts: [[xs[last], y0, zFronts[last]], [xs[last], y0, zBacks[last]], [xs[last], y1, zBacks[last]], [xs[last], y1, zFronts[last]]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: false });

    // Crisp CAD perimeter rims as per-segment edges (properly Z-sorted, zero bleed-through!)
    if (edgeStroke) {
      function pushRimLoop(yVal) {
        var loop = [];
        for (var r = 0; r < xs.length; r++) loop.push([xs[r], yVal, zFronts[r]]);
        for (r = xs.length - 1; r >= 0; r--) loop.push([xs[r], yVal, zBacks[r]]);
        for (r = 0; r < loop.length; r++) {
          var pA = loop[r], pB = loop[(r + 1) % loop.length];
          faces.push({ pts: [pA, pB], rgb: colorRgb, alpha: 0, stroke: edgeStroke, isRimOnly: true });
        }
      }
      pushRimLoop(y1);
      pushRimLoop(y0);
    }
  }

  // Authentic PQ Curved Side Shielding Walls (crescent outer legs hugging the round winding on left & right,
  // with crisp center mating line y=0 where upper and lower PQ core halves join!)
  function addPQSideWallY(faces, sideSign, y0, y1, L, D, rWin, cutaway, colorRgb, alpha) {
    var hx = L * 0.5;
    var hz = D * 0.5;
    var plateCut = cutaway > 0.55 ? ((cutaway - 0.55) / 0.45) : 0;
    var zCut = plateCut > 0.01 ? (hz * (1 - 1.18 * plateCut)) : (hz + 10);
    var segs = 12;
    var chamX = hx * 0.085;
    var chamZ = hz * 0.14;
    // Inner circular arc hugs the round winding up to z ≈ hz * 0.86 (leaving the front & back window wide open!)
    var maxAng = Math.min(0.84, Math.asin(clamp((hz * 0.88) / Math.max(rWin, 0.2), 0.35, 0.92)));
    var poly = [];
    for (var i = 0; i <= segs; i++) {
      var a = -maxAng + (2 * maxAng * i) / segs;
      var ix = sideSign * rWin * Math.cos(a);
      var iz = rWin * Math.sin(a);
      poly.push([ix, iz]);
    }
    // Outer PQ flank contour matching the top/bottom plate shoulders
    var zShoulder = Math.min(hz, rWin * Math.sin(maxAng) + 0.06);
    poly.push([sideSign * (hx - chamX), zShoulder]);
    poly.push([sideSign * hx, zShoulder - chamZ]);
    poly.push([sideSign * hx, -(zShoulder - chamZ)]);
    poly.push([sideSign * (hx - chamX), -zShoulder]);

    if (sideSign < 0) poly.reverse();

    if (plateCut > 0.01) {
      var cl = [];
      for (i = 0; i < poly.length; i++) {
        var A = poly[i], B = poly[(i + 1) % poly.length];
        var inA = A[1] <= zCut, inB = B[1] <= zCut;
        if (inA) cl.push(A);
        if (inA !== inB) {
          var t = (zCut - A[1]) / (B[1] - A[1]);
          cl.push([A[0] + (B[0] - A[0]) * t, zCut]);
        }
      }
      poly = cl;
    }
    if (poly.length >= 3) {
      // Split cleanly into lower half [y0, -0.005] and upper half [+0.005, y1] to show the authentic PQ mating seam!
      var yMid = 0.5 * (y0 + y1);
      addExtrudedPolyY(faces, poly, y0, yMid - 0.004, colorRgb, alpha, 'rgba(255,255,255,0.12)');
      addExtrudedPolyY(faces, poly, yMid + 0.004, y1, colorRgb, alpha, 'rgba(255,255,255,0.12)');
    }
  }

  // Authentic RM Octagonal/Beveled Core Plate
  function buildRMPlatePoly(L, D, cutaway) {
    var hx = L * 0.5, hz = D * 0.5;
    var cut = L * 0.24;
    var poly = [
      [-hx + cut, -hz], [hx - cut, -hz], [hx, -hz + cut], [hx, hz - cut],
      [hx - cut, hz], [-hx + cut, hz], [-hx, hz - cut], [-hx, -hz + cut]
    ];
    if (cutaway <= 0.05) return poly;
    var zCut = hz * (1 - 1.25 * cutaway);
    var cl = [];
    for (var i = 0; i < poly.length; i++) {
      var A = poly[i], B = poly[(i + 1) % poly.length];
      var inA = A[1] <= zCut, inB = B[1] <= zCut;
      if (inA) cl.push(A);
      if (inA !== inB) {
        var t = (zCut - A[1]) / (B[1] - A[1]);
        cl.push([A[0] + (B[0] - A[0]) * t, zCut]);
      }
    }
    return cl.length >= 3 ? cl : poly;
  }

  function addSmoothShellY(faces, cx, y0, y1, cz, rOuter, rInner, segs, startAng, endAng, colorRgb, alpha, glossy) {
    var n = Math.max(segs || 32, 12);
    var a0 = startAng || 0;
    var a1 = endAng !== undefined ? endAng : (Math.PI * 2);
    var full = Math.abs(a1 - a0) >= Math.PI * 1.99;

    for (var i = 0; i < n; i++) {
      var t0 = a0 + (a1 - a0) * (i / n);
      var t1 = a0 + (a1 - a0) * ((i + 1) / n);
      var c0 = Math.cos(t0), s0 = Math.sin(t0);
      var c1 = Math.cos(t1), s1 = Math.sin(t1);

      var ob0 = [cx + rOuter * c0, y0, cz + rOuter * s0];
      var ob1 = [cx + rOuter * c1, y0, cz + rOuter * s1];
      var ot1 = [cx + rOuter * c1, y1, cz + rOuter * s1];
      var ot0 = [cx + rOuter * c0, y1, cz + rOuter * s0];
      faces.push({ pts: [ob0, ob1, ot1, ot0], rgb: colorRgb, alpha: alpha, stroke: null, glossy: !!glossy });

      if (rInner > 0.001) {
        var ib0 = [cx + rInner * c0, y0, cz + rInner * s0];
        var ib1 = [cx + rInner * c1, y0, cz + rInner * s1];
        var it1 = [cx + rInner * c1, y1, cz + rInner * s1];
        var it0 = [cx + rInner * c0, y1, cz + rInner * s0];
        faces.push({ pts: [ib1, ib0, it0, it1], rgb: colorRgb, alpha: alpha, stroke: null, glossy: !!glossy });
        faces.push({ pts: [ot0, ot1, it1, it0], rgb: colorRgb, alpha: alpha, stroke: null, glossy: !!glossy });
        faces.push({ pts: [ib0, ib1, ob1, ob0], rgb: colorRgb, alpha: alpha, stroke: null, glossy: !!glossy });
      } else {
        faces.push({ pts: [[cx, y1, cz], ot0, ot1], rgb: colorRgb, alpha: alpha, stroke: null, glossy: !!glossy });
        faces.push({ pts: [[cx, y0, cz], ob1, ob0], rgb: colorRgb, alpha: alpha, stroke: null, glossy: !!glossy });
      }
    }

    if (!full && rInner > 0.001) {
      var ca0 = Math.cos(a0), sa0 = Math.sin(a0);
      var ca1 = Math.cos(a1), sa1 = Math.sin(a1);
      var capRgb = [Math.min(255, colorRgb[0] + 24), Math.min(255, colorRgb[1] + 18), Math.min(255, colorRgb[2] + 12)];
      faces.push({
        pts: [
          [cx + rInner * ca0, y0, cz + rInner * sa0],
          [cx + rOuter * ca0, y0, cz + rOuter * sa0],
          [cx + rOuter * ca0, y1, cz + rOuter * sa0],
          [cx + rInner * ca0, y1, cz + rInner * sa0]
        ],
        rgb: capRgb, alpha: 1, stroke: 'rgba(255,255,255,0.48)', glossy: true
      });
      faces.push({
        pts: [
          [cx + rOuter * ca1, y0, cz + rOuter * sa1],
          [cx + rInner * ca1, y0, cz + rInner * sa1],
          [cx + rInner * ca1, y1, cz + rInner * sa1],
          [cx + rOuter * ca1, y1, cz + rOuter * sa1]
        ],
        rgb: capRgb, alpha: 1, stroke: 'rgba(255,255,255,0.48)', glossy: true
      });
    }
  }

  // Smooth tubular round/Litz wire turn (round cross-section + directional ridge shading so every turn pops in 3D!)
  function addWireTurnTorusY(faces, yCenter, rMajor, rRad, rAx, segMaj, segMin, startAng, endAng, colorRgb, alpha) {
    var nM = Math.max(segMaj || 24, 12);
    var nP = Math.max(segMin || 10, 8);
    var a0 = startAng || 0;
    var a1 = endAng !== undefined ? endAng : (Math.PI * 2);
    var full = Math.abs(a1 - a0) >= Math.PI * 1.99;

    for (var i = 0; i < nM; i++) {
      var t0 = a0 + (a1 - a0) * (i / nM);
      var t1 = a0 + (a1 - a0) * ((i + 1) / nM);
      var ct0 = Math.cos(t0), st0 = Math.sin(t0);
      var ct1 = Math.cos(t1), st1 = Math.sin(t1);
      for (var j = 0; j < nP; j++) {
        var p0 = (Math.PI * 2 * j) / nP;
        var p1 = (Math.PI * 2 * (j + 1)) / nP;
        var pMid = 0.5 * (p0 + p1);
        // Subtle crevice darkening on underside & bright ridge on top/outer curve of each wire turn
        var tubeTint = clamp(0.80 + 0.24 * Math.sin(pMid) + 0.12 * Math.cos(pMid), 0.58, 1.14);
        var segRgb = [
          clamp(Math.round(colorRgb[0] * tubeTint), 0, 255),
          clamp(Math.round(colorRgb[1] * tubeTint), 0, 255),
          clamp(Math.round(colorRgb[2] * tubeTint), 0, 255)
        ];
        var r0 = rMajor + rRad * Math.cos(p0), yy0 = yCenter + rAx * Math.sin(p0);
        var r1 = rMajor + rRad * Math.cos(p1), yy1 = yCenter + rAx * Math.sin(p1);
        faces.push({
          pts: [
            [r0 * ct0, yy0, r0 * st0],
            [r0 * ct1, yy0, r0 * st1],
            [r1 * ct1, yy1, r1 * st1],
            [r1 * ct0, yy1, r1 * st0]
          ],
          rgb: segRgb, alpha: alpha, stroke: null, glossy: true
        });
      }
    }

    if (!full) {
      var capAngles = [a0, a1];
      for (var ci = 0; ci < 2; ci++) {
        var ang = capAngles[ci];
        var ca = Math.cos(ang), sa = Math.sin(ang);
        var capPts = [];
        for (var k = 0; k < nP; k++) {
          var ph = (Math.PI * 2 * k) / nP;
          var rc = rMajor + rRad * Math.cos(ph);
          capPts.push([rc * ca, yCenter + rAx * Math.sin(ph), rc * sa]);
        }
        faces.push({
          pts: capPts,
          rgb: [Math.min(255, colorRgb[0] + 34), Math.min(255, colorRgb[1] + 24), Math.min(255, colorRgb[2] + 16)],
          alpha: 1, stroke: 'rgba(255,255,255,0.68)', glossy: true
        });
      }
    }
  }

  // Individual Beveled Flat Enameled Copper Wire Turn (rounded/chamfered top & bottom edges, never a flat merged wall!)
  function addBeveledFlatTurnY(faces, yCenter, rMajor, rHalf, yHalf, segMaj, startAng, endAng, colorRgb, alpha) {
    var nM = Math.max(segMaj || 24, 14);
    var a0 = startAng || 0;
    var a1 = endAng !== undefined ? endAng : (Math.PI * 2);
    var full = Math.abs(a1 - a0) >= Math.PI * 1.99;
    var bevR = Math.min(rHalf * 0.34, yHalf * 0.32);
    var bevY = Math.min(yHalf * 0.24, rHalf * 0.42);
    // 8-point chamfered-rectangle cross-section (dr, dy) around (rMajor, yCenter)
    var prof = [
      [ rHalf,         -yHalf + bevY],
      [ rHalf,          yHalf - bevY],
      [ rHalf - bevR,   yHalf       ],
      [-rHalf + bevR,   yHalf       ],
      [-rHalf,          yHalf - bevY],
      [-rHalf,         -yHalf + bevY],
      [-rHalf + bevR,  -yHalf       ],
      [ rHalf - bevR,  -yHalf       ]
    ];
    var tints = [1.02, 1.15, 1.10, 0.92, 0.78, 0.62, 0.56, 0.76];
    var nP = prof.length;

    for (var i = 0; i < nM; i++) {
      var t0 = a0 + (a1 - a0) * (i / nM);
      var t1 = a0 + (a1 - a0) * ((i + 1) / nM);
      var ct0 = Math.cos(t0), st0 = Math.sin(t0);
      var ct1 = Math.cos(t1), st1 = Math.sin(t1);
      for (var j = 0; j < nP; j++) {
        var p0 = prof[j];
        var p1 = prof[(j + 1) % nP];
        var ti = tints[j];
        var segRgb = [
          clamp(Math.round(colorRgb[0] * ti), 0, 255),
          clamp(Math.round(colorRgb[1] * ti), 0, 255),
          clamp(Math.round(colorRgb[2] * ti), 0, 255)
        ];
        var r0 = rMajor + p0[0], yy0 = yCenter + p0[1];
        var r1 = rMajor + p1[0], yy1 = yCenter + p1[1];
        faces.push({
          pts: [
            [r0 * ct0, yy0, r0 * st0],
            [r0 * ct1, yy0, r0 * st1],
            [r1 * ct1, yy1, r1 * st1],
            [r1 * ct0, yy1, r1 * st0]
          ],
          rgb: segRgb, alpha: alpha, stroke: null, glossy: true
        });
      }
    }

    if (!full) {
      var capAngles = [a0, a1];
      for (var ci = 0; ci < 2; ci++) {
        var ang = capAngles[ci];
        var ca = Math.cos(ang), sa = Math.sin(ang);
        var capPts = [];
        for (var k = 0; k < nP; k++) {
          var rc = rMajor + prof[k][0];
          capPts.push([rc * ca, yCenter + prof[k][1], rc * sa]);
        }
        faces.push({
          pts: capPts,
          rgb: [Math.min(255, colorRgb[0] + 32), Math.min(255, colorRgb[1] + 22), Math.min(255, colorRgb[2] + 14)],
          alpha: 1, stroke: 'rgba(255,255,255,0.65)', glossy: true
        });
      }
    }
  }

  // Individual rectangular-bevel turn around rectangular center post (EE / Planar)
  function addRoundedRectTurnY(faces, y0, y1, rxOut, rzOut, rxIn, rzIn, cutaway, colorRgb, alpha) {
    var n = 24;
    var openHalf = cutaway > 0.04 ? (0.58 * Math.PI * cutaway) : 0;
    var a0 = openHalf > 0 ? (Math.PI * 0.5 + openHalf) : 0;
    var a1 = openHalf > 0 ? (Math.PI * 2.5 - openHalf) : (Math.PI * 2);
    var full = Math.abs(a1 - a0) >= Math.PI * 1.99;

    function sePt(rx, rz, ang) {
      var c = Math.cos(ang), s = Math.sin(ang);
      var sc = Math.sign(c) * Math.pow(Math.abs(c), 0.55);
      var ss = Math.sign(s) * Math.pow(Math.abs(s), 0.55);
      return [rx * sc, rz * ss];
    }

    for (var i = 0; i < n; i++) {
      var t0 = a0 + (a1 - a0) * (i / n);
      var t1 = a0 + (a1 - a0) * ((i + 1) / n);
      var o0 = sePt(rxOut, rzOut, t0), o1 = sePt(rxOut, rzOut, t1);
      var i0 = sePt(rxIn, rzIn, t0), i1 = sePt(rxIn, rzIn, t1);
      faces.push({ pts: [[o0[0], y0, o0[1]], [o1[0], y0, o1[1]], [o1[0], y1, o1[1]], [o0[0], y1, o0[1]]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: true });
      faces.push({ pts: [[i1[0], y0, i1[1]], [i0[0], y0, i0[1]], [i0[0], y1, i0[1]], [i1[0], y1, i1[1]]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: true });
      faces.push({ pts: [[o0[0], y1, o0[1]], [o1[0], y1, o1[1]], [i1[0], y1, i1[1]], [i0[0], y1, i0[1]]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: true });
      faces.push({ pts: [[i0[0], y0, i0[1]], [i1[0], y0, i1[1]], [o1[0], y0, o1[1]], [o0[0], y0, o0[1]]], rgb: colorRgb, alpha: alpha, stroke: null, glossy: true });
    }
    if (!full) {
      var endAs = [a0, a1];
      var capRgb = [Math.min(255, colorRgb[0] + 24), Math.min(255, colorRgb[1] + 18), Math.min(255, colorRgb[2] + 12)];
      for (var ei = 0; ei < 2; ei++) {
        var oE = sePt(rxOut, rzOut, endAs[ei]);
        var iE = sePt(rxIn, rzIn, endAs[ei]);
        faces.push({
          pts: [[iE[0], y0, iE[1]], [oE[0], y0, oE[1]], [oE[0], y1, oE[1]], [iE[0], y1, iE[1]]],
          rgb: capRgb, alpha: 1, stroke: 'rgba(255,255,255,0.55)', glossy: true
        });
      }
    }
  }

  // Smooth Toroid ring + exact radial turns
  function addToroidMesh(faces, Rmaj, rTube, cutawayFrac, coreColorFn, cuColorFn, nTurnsActual, alphaCore) {
    var segMaj = 36, segMin = 12;
    var maxAng = Math.PI * 2 * (1 - 0.40 * cutawayFrac);
    for (var i = 0; i < segMaj; i++) {
      var a0 = (maxAng * i) / segMaj;
      var a1 = (maxAng * (i + 1)) / segMaj;
      var col = coreColorFn(i / segMaj);
      for (var j = 0; j < segMin; j++) {
        var b0 = (Math.PI * 2 * j) / segMin;
        var b1 = (Math.PI * 2 * (j + 1)) / segMin;
        function pt(a, b) {
          var r = Rmaj + rTube * Math.cos(b);
          return [r * Math.cos(a), rTube * Math.sin(b), r * Math.sin(a)];
        }
        faces.push({ pts: [pt(a0, b0), pt(a1, b0), pt(a1, b1), pt(a0, b1)], rgb: col, alpha: alphaCore, stroke: null, glossy: false });
      }
    }
    var turns = clamp(nTurnsActual || 6, 2, 28);
    var rWire = rTube * 1.18;
    var wAng = clamp((Math.PI * 1.1) / Math.max(turns, 6), 0.04, 0.14);
    for (var ti = 0; ti < turns; ti++) {
      var ang = (maxAng * (ti + 0.5)) / turns;
      var cuCol = cuColorFn(ti / turns);
      var ca = Math.cos(ang - wAng * 0.5), sa = Math.sin(ang - wAng * 0.5);
      var ca2 = Math.cos(ang + wAng * 0.5), sa2 = Math.sin(ang + wAng * 0.5);
      for (var sj = 0; sj < 12; sj++) {
        var phi0 = (Math.PI * 2 * sj) / 12;
        var phi1 = (Math.PI * 2 * (sj + 1)) / 12;
        function wpt(c, s, ph) {
          var r = Rmaj + rWire * Math.cos(ph);
          return [r * c, rWire * Math.sin(ph), r * s];
        }
        faces.push({ pts: [wpt(ca, sa, phi0), wpt(ca2, sa2, phi0), wpt(ca2, sa2, phi1), wpt(ca, sa, phi1)], rgb: cuCol, alpha: 0.96, stroke: null, glossy: true });
      }
    }
  }

  // ==================== Exact-Turn 3D Coil Builder (1:1 with actual N & wire shape!) ====================
  function addExact3DWindings(faces, core, sol, params, s, bw, hw, cRad, cDepth, cutaway, mode, windAlpha, T, tempNorm) {
    var isTr = params.compType === 'transformer';
    var th = sol.thermal;
    var f2d = sol.field2D;
    var wPri = sol.windPri;
    var wSec = sol.windSec;

    // Center coil cutaway right at the FRONT (+Z, angle = +PI/2) facing the viewer!
    // That directly exposes both wire cross-section faces, the center post, and all air-gap spacers!
    var openHalf = cutaway > 0.04 ? (0.58 * Math.PI * cutaway) : 0;
    var wStartAng = openHalf > 0 ? (Math.PI * 0.5 + openHalf) : 0;
    var wEndAng = openHalf > 0 ? (Math.PI * 2.5 - openHalf) : (Math.PI * 2);
    var wy0 = -bw * 0.46;
    var wy1 = bw * 0.46;

    // Collect exact turns for primary + secondary (matching 2D window layout millimeter-for-millimeter!)
    var rStart = params.gapStandoffMm || 1.5;
    var marginMm = (f2d && f2d.marginMm) ? f2d.marginMm : 0;
    var dPsMm = (f2d && f2d.dPsMm) ? Math.max(f2d.dPsMm, 0.25) : 0.30;
    var allTurns = [];
    if (!isTr) {
      allTurns = computeTurnLayout(core, wPri, rStart, false, marginMm).turns;
    } else if (params.interleave === 'PSP' && wSec) {
      var halfPri = JSON.parse(JSON.stringify(wPri));
      halfPri.turns = Math.max(1, Math.ceil(wPri.turns * 0.5));
      halfPri.fillHeightMm = wPri.fillHeightMm * 0.5;
      halfPri.layers = Math.max(1, Math.ceil(wPri.layers * 0.5));
      var lP1 = computeTurnLayout(core, halfPri, rStart, false, marginMm);
      var lS = computeTurnLayout(core, wSec, lP1.rEndMm + dPsMm, true, marginMm);
      var halfPri2 = JSON.parse(JSON.stringify(halfPri));
      halfPri2.turns = Math.max(1, wPri.turns - halfPri.turns);
      var lP2 = computeTurnLayout(core, halfPri2, lS.rEndMm + dPsMm, false, marginMm);
      allTurns = lP1.turns.concat(lS.turns, lP2.turns);
    } else {
      var layP = computeTurnLayout(core, wPri, rStart, false, marginMm);
      allTurns = layP.turns;
      if (wSec) {
        allTurns = allTurns.concat(computeTurnLayout(core, wSec, layP.rEndMm + dPsMm, true, marginMm).turns);
      }
    }

    // Bobbin top & bottom thin flange collars (matching actual winding radius)
    var maxRMm = rStart + wPri.fillHeightMm + (wSec ? wSec.fillHeightMm + 0.4 : 0);
    var rBobOut = cRad + Math.min(maxRMm, core.hw * 0.96) * s;
    addSmoothShellY(faces, 0, wy1, wy1 + 0.022, 0, rBobOut + 0.016, cRad + 0.01, 28, wStartAng, wEndAng, T.bobbin, 0.72, false);
    addSmoothShellY(faces, 0, wy0 - 0.022, wy0, 0, rBobOut + 0.016, cRad + 0.01, 28, wStartAng, wEndAng, T.bobbin, 0.72, false);

    function turnColor(tk) {
      var rFrac = clamp(tk.rMm / Math.max(core.hw, 1), 0, 1);
      var zFrac = clamp(tk.zMm / Math.max(core.bw, 1), 0, 1);
      if (mode === 'thermal') {
        var iz = clamp(Math.floor(zFrac * f2d.NZ), 0, f2d.NZ - 1);
        var ir = clamp(Math.floor(rFrac * f2d.NR), 0, f2d.NR - 1);
        return thermalColorRgb(tempNorm(tk.isSec ? th.tSecAvg : th.Tgrid[iz][ir]));
      }
      if (mode === 'current') {
        var iz2 = clamp(Math.floor(zFrac * f2d.NZ), 0, f2d.NZ - 1);
        var ir2 = clamp(Math.floor(rFrac * f2d.NR), 0, f2d.NR - 1);
        var pR = f2d.maxPdens > 1e-4 ? (f2d.pDens[iz2][ir2] / f2d.maxPdens) : 0;
        return fieldColorRgb(clamp((tk.isSec ? 0.25 : 0.36) + 0.64 * pR, 0, 1));
      }
      return tk.isSec ? T.secCu : T.priCu;
    }

    // Cap mesh budget gracefully if a transformer has > 34 turns (e.g. 60-turn secondary), while keeping exact 1:1 count for N <= 34!
    var maxRenderTurns = 34;
    var step = allTurns.length > maxRenderTurns ? (allTurns.length / maxRenderTurns) : 1;
    var segMaj = allTurns.length > 16 ? 18 : 24;

    for (var ti = 0; ti < allTurns.length; ti += step) {
      var tk = allTurns[Math.floor(ti)];
      var rCenter = cRad + Math.min(tk.rMm, core.hw * 0.94) * s;
      var yCenter = (tk.zMm / Math.max(core.bw, 1) - 0.5) * bw;
      var rHalf = Math.max((tk.radThickMm * 0.46) * s, 0.012);
      var yHalf = Math.max((tk.axHeightMm * 0.45) * s, 0.014);
      var col = turnColor(tk);

      if (tk.wireType === 'round' || tk.wireType === 'litz') {
        if (core.isRoundCenter) {
          addWireTurnTorusY(faces, yCenter, rCenter, rHalf, yHalf, segMaj, 10, wStartAng, wEndAng, col, windAlpha);
        } else {
          var dr = Math.min(tk.rMm, core.hw * 0.94) * s;
          addRoundedRectTurnY(faces, yCenter - yHalf, yCenter + yHalf, cRad + dr + rHalf, cDepth + dr + rHalf, Math.max(cRad + dr - rHalf, cRad + 0.01), Math.max(cDepth + dr - rHalf, cDepth + 0.01), cutaway, col, windAlpha);
        }
      } else if (tk.wireType === 'foil') {
        // Individual concentric foil wrap + visible thin amber Kapton insulation overhang on top/bottom!
        var rInF = Math.max(rCenter - rHalf, cRad + 0.012);
        var rOutF = rCenter + rHalf;
        var y0F = yCenter - yHalf;
        var y1F = yCenter + yHalf;
        if (core.isRoundCenter) {
          addSmoothShellY(faces, 0, y0F, y1F, 0, rOutF, rInF, segMaj, wStartAng, wEndAng, col, windAlpha, true);
          // Subtle Kapton film rim protruding slightly past copper foil
          addSmoothShellY(faces, 0, y1F, y1F + 0.014, 0, rOutF + 0.005, rOutF - 0.002, segMaj, wStartAng, wEndAng, T.kapton, 0.72, false);
        } else {
          var drF = Math.min(tk.rMm, core.hw * 0.94) * s;
          addRoundedRectTurnY(faces, y0F, y1F, cRad + drF + rHalf, cDepth + drF + rHalf, Math.max(cRad + drF - rHalf, cRad + 0.01), Math.max(cDepth + drF - rHalf, cDepth + 0.01), cutaway, col, windAlpha);
        }
      } else if (tk.wireType === 'pcb') {
        // PCB copper track ring + green FR4 slab
        var rInP = Math.max(rCenter - rHalf, cRad + 0.012);
        var rOutP = rCenter + rHalf;
        if (core.isRoundCenter) {
          addSmoothShellY(faces, 0, yCenter - yHalf * 1.4, yCenter + yHalf * 1.4, 0, rOutP + 0.008, rInP - 0.004, segMaj, wStartAng, wEndAng, mode === 'cad' ? T.pcbSub : col, windAlpha * 0.85, false);
          addSmoothShellY(faces, 0, yCenter - yHalf * 0.7, yCenter + yHalf * 0.7, 0, rOutP, rInP, segMaj, wStartAng, wEndAng, col, windAlpha, true);
        } else {
          var drP = Math.min(tk.rMm, core.hw * 0.94) * s;
          addRoundedRectTurnY(faces, yCenter - yHalf, yCenter + yHalf, cRad + drP + rHalf, cDepth + drP + rHalf, Math.max(cRad + drP - rHalf, cRad + 0.01), Math.max(cDepth + drP - rHalf, cDepth + 0.01), cutaway, col, windAlpha);
        }
      } else {
        // Flat rectangular enameled copper wire: EVERY SINGLE TURN rendered as its own beveled ring
        // with rounded top/bottom chamfers and crisp turn-to-turn groove (never a merged flat plane!)
        var yGap = Math.max(yHalf * 0.14, 0.018);
        var yHalfFlat = Math.max(yHalf - yGap, 0.014);
        var rHalfFlat = Math.max(rHalf * 0.88, 0.012);
        if (core.isRoundCenter) {
          addBeveledFlatTurnY(faces, yCenter, rCenter, rHalfFlat, yHalfFlat, segMaj, wStartAng, wEndAng, col, windAlpha);
        } else {
          var drFl = Math.min(tk.rMm, core.hw * 0.94) * s;
          addRoundedRectTurnY(faces, yCenter - yHalfFlat, yCenter + yHalfFlat, cRad + drFl + rHalfFlat, cDepth + drFl + rHalfFlat, Math.max(cRad + drFl - rHalfFlat, cRad + 0.01), Math.max(cDepth + drFl - rHalfFlat, cDepth + 0.01), cutaway, col, windAlpha);
        }
      }
    }
  }

  // ==================== 3D Shared-Leg Magnetic Integration Multi-Unit Core Renderer ====================
  function renderIntegrated3DView(ctx, W, H, T, sol, params, viewState) {
    var ig = sol.integrated;
    var core = sol.core;
    var th = sol.thermal;
    var is3 = ig.topo === 'tr1_tr2_lr';
    var isDualTr = ig.topo === 'tr1_tr2';
    var mode = (viewState && viewState.mode) || 'thermal';
    var cutaway = clamp(viewState && typeof viewState.cutaway === 'number' ? viewState.cutaway : 0.45, 0, 1);
    var yaw = (viewState && typeof viewState.yaw === 'number') ? viewState.yaw : 0.48;
    var pitch = (viewState && typeof viewState.pitch === 'number') ? viewState.pitch : 0.34;
    var zoom = (viewState && viewState.zoom) || 1.02;
    var animT = (viewState && viewState.animT) || 0;

    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, T.bgTop);
    bg.addColorStop(1, T.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    var cam = makeCamera(yaw, pitch, zoom * (is3 ? 0.88 : 0.96), W, H, 1.0);
    var totL = is3 ? 2.55 : 2.05;
    var Ht = 1.05;
    var D = 0.78;
    var bw = 0.66;
    var yokeH = (Ht - bw) * 0.5;
    var cutD = D * (1 - 0.44 * cutaway);
    var zShift = -0.22 * D * cutaway;

    // Floor grid
    var yFloor = -Ht * 0.5 - 0.14;
    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var gi = -3; gi <= 3; gi++) {
      var p1 = cam.project([gi * 0.5, yFloor, -1.2]);
      var p2 = cam.project([gi * 0.5, yFloor, 1.2]);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      var p3 = cam.project([-1.5, yFloor, gi * 0.4]);
      var p4 = cam.project([1.5, yFloor, gi * 0.4]);
      ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.stroke();
    }

    function legById(id) {
      for (var i = 0; i < ig.legs.length; i++) if (ig.legs[i].id === id) return ig.legs[i];
      return ig.legs[0];
    }
    function legColor(lg, isShared) {
      var u = clamp((lg ? lg.utilPct : 35) / 100, 0.06, 1.0);
      if (mode === 'flux') return fieldColorRgb(u);
      if (mode === 'thermal') return thermalColorRgb(clamp(0.25 + 0.72 * u, 0.15, 1.0));
      if (isShared) return lg && lg.status === 'SAT' ? [239, 68, 68] : [139, 92, 246];
      return T.coreBase;
    }

    var coreAlpha = mode === 'flux' ? 0.54 : (mode === 'current' ? 0.46 : 0.96);
    var windAlpha = mode === 'flux' ? 0.62 : 0.95;
    var faces = [];

    // Unified monolithic top & bottom yokes
    var yokeCol = mode === 'flux' ? fieldColorRgb(clamp((ig.worstLeg.utilPct || 40) / 140, 0.12, 0.85))
      : (mode === 'thermal' ? thermalColorRgb(0.42) : T.coreBase);
    addBox(faces, 0, bw * 0.5 + yokeH * 0.5, zShift, totL, yokeH, cutD, yokeCol, coreAlpha, 'rgba(255,255,255,0.16)', false);
    addBox(faces, 0, -bw * 0.5 - yokeH * 0.5, zShift, totL, yokeH, cutD, yokeCol, coreAlpha, 'rgba(255,255,255,0.16)', false);

    function addPostWithCoil(xPos, rad, coilCol, hasGap, lgInfo) {
      var pCol = legColor(lgInfo, false);
      if (hasGap) {
        var gH = 0.08;
        var segH = (bw - gH) * 0.5;
        if (core.isRoundCenter) {
          addSmoothShellY(faces, xPos, -bw * 0.5, -gH * 0.5, 0, rad, 0, 20, 0, Math.PI * 2, pCol, coreAlpha, false);
          addSmoothShellY(faces, xPos, gH * 0.5, bw * 0.5, 0, rad, 0, 20, 0, Math.PI * 2, pCol, coreAlpha, false);
          addSmoothShellY(faces, xPos, -gH * 0.5, gH * 0.5, 0, rad * 0.95, 0, 18, 0, Math.PI * 2, mode === 'flux' ? [250, 204, 21] : T.gapSpacer, 0.9, true);
        } else {
          addBox(faces, xPos, -0.5 * (gH * 0.5 + bw * 0.5), 0, rad * 2, segH, D * 0.72, pCol, coreAlpha, null, false);
          addBox(faces, xPos, 0.5 * (gH * 0.5 + bw * 0.5), 0, rad * 2, segH, D * 0.72, pCol, coreAlpha, null, false);
          addBox(faces, xPos, 0, 0, rad * 1.9, gH, D * 0.68, mode === 'flux' ? [250, 204, 21] : T.gapSpacer, 0.9, null, true);
        }
      } else {
        if (core.isRoundCenter) {
          addSmoothShellY(faces, xPos, -bw * 0.5, bw * 0.5, 0, rad, 0, 20, 0, Math.PI * 2, pCol, coreAlpha, false);
        } else {
          addBox(faces, xPos, 0, 0, rad * 2, bw, D * 0.72, pCol, coreAlpha, null, false);
        }
      }
      // Copper coil cutaway sleeve around post
      var openH = cutaway > 0.04 ? (0.55 * Math.PI * cutaway) : 0;
      var a0 = openH > 0 ? (Math.PI * 0.5 + openH) : 0;
      var a1 = openH > 0 ? (Math.PI * 2.5 - openH) : Math.PI * 2;
      var rIn = rad + 0.025;
      var rOut = rad + 0.135;
      var nBands = 4;
      var bandStep = (bw * 0.80) / nBands;
      for (var bi = 0; bi < nBands; bi++) {
        var yb0 = -bw * 0.40 + bi * bandStep + 0.01;
        var yb1 = yb0 + bandStep - 0.02;
        addSmoothShellY(faces, xPos, yb0, yb1, 0, rOut, rIn, 18, a0, a1, coilCol, windAlpha, true);
      }
    }

    var callouts = [];
    var fluxLoops = [];
    var yLoop = bw * 0.5 + yokeH * 0.5;

    if (is3) {
      // 3-unit monolithic PQ/EE: T2_out | T2 | SharedA | T1 | SharedB | Lr | (optional Lr_out)
      var xT2Out = -totL * 0.5 + 0.07;
      var xT2 = -0.78;
      var xShA = -0.36;
      var xT1 = 0.05;
      var xShB = 0.47;
      var xLr = 0.88;
      var xLrOut = totL * 0.5 - 0.07;

      var lgT2Out = legById('t2_outer'), lgT2 = legById('tr2_center'), lgShA = legById('shared_a');
      var lgT1 = legById('main_center'), lgShB = legById('shared_b'), lgLr = legById('lr_center');
      var lgLrOut = ig.lrHasOuterLeg ? legById('lr_outer') : null;

      addBox(faces, xT2Out, 0, zShift, 0.12, bw, cutD, legColor(lgT2Out, false), coreAlpha, 'rgba(255,255,255,0.12)', false);
      addPostWithCoil(xT2, 0.135, T.priCu, false, lgT2);
      addBox(faces, xShA, 0, zShift, 0.15, bw, cutD, legColor(lgShA, true), coreAlpha, 'rgba(192,132,252,0.75)', false);
      addPostWithCoil(xT1, 0.135, T.priCu, false, lgT1);
      addBox(faces, xShB, 0, zShift, 0.15, bw, cutD, legColor(lgShB, true), coreAlpha, 'rgba(244,114,182,0.75)', false);
      addPostWithCoil(xLr, 0.135, T.secCu, true, lgLr);
      if (ig.lrHasOuterLeg) {
        addBox(faces, xLrOut, 0, zShift, 0.12, bw, cutD, legColor(lgLrOut, false), coreAlpha, 'rgba(255,255,255,0.12)', false);
      }

      callouts.push(
        { p: [xT2, Ht * 0.5 + 0.12, 0], txt: 'T2 ' + lgT2.bMaxMt.toFixed(0) + 'mT', col: '#38bdf8' },
        { p: [xShA, Ht * 0.5 + 0.25, 0], txt: '共用A ' + lgShA.utilPct.toFixed(0) + '%', col: lgShA.status === 'SAT' ? '#ef4444' : '#c084fc' },
        { p: [xT1, Ht * 0.5 + 0.12, 0], txt: 'T1 ' + lgT1.bMaxMt.toFixed(0) + 'mT', col: '#38bdf8' },
        { p: [xShB, Ht * 0.5 + 0.25, 0], txt: '共用B ' + lgShB.utilPct.toFixed(0) + '%', col: lgShB.status === 'SAT' ? '#ef4444' : '#fb7185' },
        { p: [xLr, Ht * 0.5 + 0.12, 0], txt: 'Lr(气隙) ' + lgLr.bMaxMt.toFixed(0) + 'mT', col: '#2dd4bf' }
      );
      fluxLoops.push(
        { x0: xT2, x1: xShA, dir: 1, col: '#38bdf8' },
        { x0: xT1, x1: xShA, dir: ig.polA === 'additive' ? -1 : 1, col: '#fbbf24' },
        { x0: xT1, x1: xShB, dir: 1, col: '#fbbf24' },
        { x0: xLr, x1: xShB, dir: ig.polB === 'additive' ? -1 : 1, col: '#2dd4bf' }
      );
    } else {
      // 2-unit monolithic core: LeftOut | Main | SharedA | Aux | RightOut
      var xLOut = -totL * 0.5 + 0.08;
      var xMain = -0.48;
      var xSh = 0.0;
      var xAux = 0.48;
      var xROut = totL * 0.5 - 0.08;

      var lgM = legById('main_center');
      var lgSh = legById('shared_a');
      var lgAx = isDualTr ? legById('tr2_center') : legById('lr_center');
      var lgMO = legById('main_outer');

      addBox(faces, xLOut, 0, zShift, 0.13, bw, cutD, legColor(lgMO, false), coreAlpha, 'rgba(255,255,255,0.12)', false);
      addPostWithCoil(xMain, 0.155, T.priCu, !sol.magCkt.isDistPowder && sol.magCkt.gapTotalMm > 0.05, lgM);
      addBox(faces, xSh, 0, zShift, 0.17, bw, cutD, legColor(lgSh, true), coreAlpha, 'rgba(192,132,252,0.82)', false);
      addPostWithCoil(xAux, 0.155, isDualTr ? T.priCu : T.secCu, !isDualTr, lgAx);
      addBox(faces, xROut, 0, zShift, 0.13, bw, cutD, legColor(lgMO, false), coreAlpha, 'rgba(255,255,255,0.12)', false);

      callouts.push(
        { p: [xMain, Ht * 0.5 + 0.14, 0], txt: (isDualTr ? 'T1 ' : '主磁件 ') + lgM.bMaxMt.toFixed(0) + 'mT', col: '#38bdf8' },
        { p: [xSh, Ht * 0.5 + 0.27, 0], txt: '共用边柱 ' + lgSh.bMaxMt.toFixed(0) + 'mT (' + lgSh.utilPct.toFixed(0) + '%)', col: lgSh.status === 'SAT' ? '#ef4444' : '#c084fc' },
        { p: [xAux, Ht * 0.5 + 0.14, 0], txt: (isDualTr ? 'T2 ' : 'Lr(气隙) ') + lgAx.bMaxMt.toFixed(0) + 'mT', col: '#2dd4bf' }
      );
      fluxLoops.push(
        { x0: xMain, x1: xSh, dir: 1, col: '#fbbf24' },
        { x0: xAux, x1: xSh, dir: ig.polA === 'additive' ? -1 : 1, col: '#2dd4bf' }
      );
    }

    // Painter's algorithm Z-sort + Lambert/Phong
    var lightDir = [0.46, 0.72, 0.52];
    var lLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]);
    lightDir = [lightDir[0] / lLen, lightDir[1] / lLen, lightDir[2] / lLen];
    var projFaces = [];
    for (var fi = 0; fi < faces.length; fi++) {
      var f = faces[fi], pts3 = f.pts, tPts = [], pPts = [], zSum = 0;
      for (var pi = 0; pi < pts3.length; pi++) {
        var tv = cam.transform(pts3[pi]);
        tPts.push(tv); zSum += tv[2]; pPts.push(cam.project(pts3[pi]));
      }
      var e1 = [tPts[1][0] - tPts[0][0], tPts[1][1] - tPts[0][1], tPts[1][2] - tPts[0][2]];
      var e2 = [tPts[2][0] - tPts[0][0], tPts[2][1] - tPts[0][1], tPts[2][2] - tPts[0][2]];
      var nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
      var nLen = Math.hypot(nx, ny, nz) || 1;
      var shade = 0.48 + 0.50 * Math.abs((nx * lightDir[0] + ny * lightDir[1] + nz * lightDir[2]) / nLen);
      projFaces.push({ pPts: pPts, zAvg: zSum / pts3.length, fill: rgbStr(f.rgb, shade, f.alpha, f.glossy ? 16 : 0), stroke: f.stroke });
    }
    projFaces.sort(function (a, b) { return a.zAvg - b.zAvg; });
    for (fi = 0; fi < projFaces.length; fi++) {
      var pf = projFaces[fi];
      ctx.beginPath();
      ctx.moveTo(pf.pPts[0].x, pf.pPts[0].y);
      for (var k = 1; k < pf.pPts.length; k++) ctx.lineTo(pf.pPts[k].x, pf.pPts[k].y);
      ctx.closePath();
      if (pf.fill) { ctx.fillStyle = pf.fill; ctx.fill(); }
      if (pf.stroke) { ctx.strokeStyle = pf.stroke; ctx.lineWidth = 0.9; ctx.stroke(); }
    }

    // Animated flux cancellation / addition loops
    for (var fli = 0; fli < fluxLoops.length; fli++) {
      var fl = fluxLoops[fli];
      var ptsL = [
        [fl.x0, -yLoop, 0.05], [fl.x0, yLoop, 0.05],
        [fl.x1, yLoop, 0.05], [fl.x1, -yLoop, 0.05], [fl.x0, -yLoop, 0.05]
      ];
      ctx.strokeStyle = fl.col;
      ctx.lineWidth = mode === 'flux' ? 2.2 : 1.25;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (var li2 = 0; li2 < ptsL.length; li2++) {
        var pl = cam.project(ptsL[li2]);
        if (li2 === 0) ctx.moveTo(pl.x, pl.y); else ctx.lineTo(pl.x, pl.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (var mp = 0; mp < 4; mp++) {
        var uL = fl.dir > 0 ? ((mp / 4 + animT * 0.50) % 1) : (1 - ((mp / 4 + animT * 0.50) % 1));
        var sF = uL * 4, sI = Math.floor(sF) % 4, fL = sF - Math.floor(sF);
        var A = ptsL[sI], B = ptsL[sI + 1];
        var qp = cam.project([A[0] + (B[0] - A[0]) * fL, A[1] + (B[1] - A[1]) * fL, 0.05]);
        ctx.fillStyle = fl.col;
        ctx.beginPath(); ctx.arc(qp.x, qp.y, 3.3, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Floating leg callout tags
    ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (var ci = 0; ci < callouts.length; ci++) {
      var cItem = callouts[ci];
      var cp = cam.project(cItem.p);
      var tw = ctx.measureText(cItem.txt).width + 10;
      ctx.fillStyle = T.isLight ? 'rgba(255,255,255,0.90)' : 'rgba(15,23,42,0.88)';
      ctx.fillRect(cp.x - tw * 0.5, cp.y - 9, tw, 18);
      ctx.strokeStyle = cItem.col;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(cp.x - tw * 0.5, cp.y - 9, tw, 18);
      ctx.fillStyle = cItem.col;
      ctx.fillText(cItem.txt, cp.x, cp.y + 0.5);
    }

    // HUD Header
    ctx.fillStyle = T.textStrong;
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('🔗 3D 磁集成共用边柱模型 · ' + ig.topoLabel, 12, 10);
    ctx.fillStyle = T.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText(
      '柱A抵消 ' + ig.cancelAPct.toFixed(1) + '%' + (is3 ? (' · 柱B抵消 ' + ig.cancelBPct.toFixed(1) + '%') : '') +
      ' · 铁损净省 ' + (ig.pCoreSavingW >= 0 ? '+' : '') + ig.pCoreSavingW.toFixed(2) + 'W (' + ig.savingPct.toFixed(1) + '%) · 最严苛柱 ' + ig.worstLeg.name + ' ' + ig.worstLeg.utilPct.toFixed(0) + '%',
      12, 28
    );
    ctx.fillStyle = T.text;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText('紫色/粉色边框为共用边柱 · 虚线粒子实时展示共用柱内反相抵消 / 同相叠加磁通流向 · 拖拽旋转 3D', 12, H - 8);
  }

  // ==================== Main 3D Renderer ====================
  function render3DView(canvas, sol, params, viewState) {
    var setup = setupCanvas(canvas, 380);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();

    var importedMesh = (viewState && viewState.importedMesh) || null;
    var useMesh = !!(params.useImportedMesh && importedMesh && importedMesh.hasMesh);
    if (sol.integrated && sol.integrated.enabled && !useMesh) {
      renderIntegrated3DView(ctx, W, H, T, sol, params, viewState);
      return;
    }

    var core = sol.core;
    var mag = sol.magCkt;
    var th = sol.thermal;
    var f2d = sol.field2D;
    var isTr = params.compType === 'transformer';

    var mode = (viewState && viewState.mode) || 'thermal';
    var cutaway = clamp(viewState && typeof viewState.cutaway === 'number' ? viewState.cutaway : 0.45, 0, 1);
    var yaw = (viewState && typeof viewState.yaw === 'number') ? viewState.yaw : 0.58;
    var pitch = (viewState && typeof viewState.pitch === 'number') ? viewState.pitch : 0.36;
    var zoom = (viewState && viewState.zoom) || 1.05;
    var animT = (viewState && viewState.animT) || 0;
    var importedMesh = (viewState && viewState.importedMesh) || null;
    var useMesh = !!(params.useImportedMesh && importedMesh && importedMesh.hasMesh);

    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, T.bgTop);
    bg.addColorStop(1, T.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    var maxDim = Math.max(core.outerL, core.outerW, core.outerH, 20);
    var s = 2.0 / maxDim;
    var L = core.outerL * s;
    var D = core.outerW * s;
    var Ht = core.outerH * s;
    var bw = core.bw * s;
    var hw = core.hw * s;
    var cRad = (core.centerDim * 0.5) * s;
    var cDepth = (core.centerDepth * 0.5) * s;
    var yokeH = Math.max((Ht - bw) * 0.5, 0.14);
    var outLegW = Math.max((L - 2 * cRad - 2 * hw) * 0.5, 0.12);

    var cam = makeCamera(yaw, pitch, zoom, W, H, 1.0);

    // Subtle floor grid
    var yFloor = -Ht * 0.5 - 0.12;
    ctx.strokeStyle = T.grid;
    ctx.lineWidth = 1;
    for (var gi = -3; gi <= 3; gi++) {
      var p1 = cam.project([gi * 0.45, yFloor, -1.35]);
      var p2 = cam.project([gi * 0.45, yFloor, 1.35]);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      var p3 = cam.project([-1.35, yFloor, gi * 0.45]);
      var p4 = cam.project([1.35, yFloor, gi * 0.45]);
      ctx.beginPath(); ctx.moveTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.stroke();
    }

    var tSpan = Math.max(th.tHotspot - th.tAmb, 5);
    function tempNorm(tVal) {
      return clamp((tVal - th.tAmb) / tSpan, 0, 1);
    }

    var bRatio = clamp(mag.satRatio, 0.08, 1.0);
    var coreCenterCol = mode === 'thermal'
      ? thermalColorRgb(tempNorm(th.tCoreCenter))
      : (mode === 'flux' ? fieldColorRgb(bRatio) : T.coreBase);
    var coreOuterCol = mode === 'thermal'
      ? thermalColorRgb(tempNorm(th.tCoreOuter))
      : (mode === 'flux' ? fieldColorRgb(bRatio * 0.72) : T.coreBase);

    var coreAlpha = mode === 'flux' ? 0.46 : (mode === 'current' ? 0.40 : 0.96);
    var windAlpha = mode === 'flux' ? 0.60 : 0.96;
    var faces = [];

    if (useMesh) {
      var tris = importedMesh.renderTris;
      var zCutLimit = (1 - cutaway * 1.15) * (importedMesh.normDims.D * 0.55);
      for (var ti = 0; ti < tris.length; ti++) {
        var tr = tris[ti];
        var czTri = (tr[0][2] + tr[1][2] + tr[2][2]) / 3;
        if (cutaway > 0.04 && czTri > zCutLimit) continue;
        var rxTri = Math.hypot((tr[0][0] + tr[1][0] + tr[2][0]) / 3, czTri);
        var radFrac = clamp(rxTri / Math.max(L * 0.5, 0.5), 0, 1);
        var colTri = mode === 'thermal'
          ? thermalColorRgb(tempNorm(th.tCoreCenter * (1 - radFrac * 0.6) + th.tCoreOuter * (radFrac * 0.6)))
          : (mode === 'flux' ? fieldColorRgb(bRatio * (1 - radFrac * 0.35)) : T.coreBase);
        faces.push({ pts: tr, rgb: colTri, alpha: coreAlpha, stroke: null, glossy: false });
      }
      if (core.shape !== 'TOROID') {
        addExact3DWindings(faces, core, sol, params, s, bw, hw, cRad, cDepth, cutaway, mode, windAlpha, T, tempNorm);
      }
    } else if (core.shape === 'TOROID') {
      var Rmaj = (core.outerL * 0.36) * s;
      var rTube = (core.centerDim * 0.48) * s;
      addToroidMesh(
        faces, Rmaj, rTube, cutaway,
        function () { return coreCenterCol; },
        function (u) {
          if (mode === 'thermal') return thermalColorRgb(tempNorm(th.tWindInner - 4 * Math.sin(u * Math.PI)));
          if (mode === 'current') return fieldColorRgb(clamp(sol.cuPri.jRms / 8.5, 0.25, 1.0));
          return T.priCu;
        },
        params.turnsPri,
        coreAlpha
      );
    } else {
      // --- Authentic Shape-Specific Core Geometry ---
      if (core.shape === 'PQ') {
        // REAL PQ Core (IEC 62317-13): Sculpted recessed top/bottom base plates + curved side shielding walls!
        var rWinPQ = Math.min(cRad + hw * 0.98, L * 0.455);
        addPQPlateY(faces, bw * 0.5, bw * 0.5 + yokeH, L, D, cRad, rWinPQ, cutaway, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.22)');
        addPQPlateY(faces, -bw * 0.5 - yokeH, -bw * 0.5, L, D, cRad, rWinPQ, cutaway, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.22)');
        addPQSideWallY(faces, -1, -bw * 0.5, bw * 0.5, L, D, rWinPQ, cutaway, coreOuterCol, coreAlpha);
        addPQSideWallY(faces, 1, -bw * 0.5, bw * 0.5, L, D, rWinPQ, cutaway, coreOuterCol, coreAlpha);
      } else if (core.shape === 'RM') {
        var rmPoly = buildRMPlatePoly(L, D, cutaway);
        addExtrudedPolyY(faces, rmPoly, bw * 0.5, bw * 0.5 + yokeH, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.15)');
        addExtrudedPolyY(faces, rmPoly, -bw * 0.5 - yokeH, -bw * 0.5, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.15)');
        var rWinRM = Math.min(cRad + hw * 0.98, L * 0.43);
        addPQSideWallY(faces, -1, -bw * 0.5, bw * 0.5, L, D * 0.92, rWinRM, cutaway, coreOuterCol, coreAlpha);
        addPQSideWallY(faces, 1, -bw * 0.5, bw * 0.5, L, D * 0.92, rWinRM, cutaway, coreOuterCol, coreAlpha);
      } else {
        // EE / ETD / PLANAR E-core
        var cutD = D * (1 - 0.48 * cutaway);
        var zShift = -0.24 * D * cutaway;
        addBox(faces, 0, bw * 0.5 + yokeH * 0.5, zShift, L, yokeH, cutD, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.12)', false);
        addBox(faces, 0, -bw * 0.5 - yokeH * 0.5, zShift, L, yokeH, cutD, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.12)', false);
        var xOut = L * 0.5 - outLegW * 0.5;
        addBox(faces, -xOut, 0, zShift, outLegW, bw, cutD, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.10)', false);
        addBox(faces, xOut, 0, zShift, outLegW, bw, cutD, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.10)', false);
      }

      // Center post sliced into (nGaps + 1) pillars separated by visible air-gap spacers
      var hasGap = !mag.isDistPowder && mag.gapTotalMm > 0.02;
      var nGaps = hasGap ? mag.nGaps : 0;
      var visGapH = hasGap ? clamp(mag.gapSubMm * s * 1.45, 0.024, bw * 0.14 / Math.max(nGaps, 1)) : 0;
      var totalVisGap = visGapH * nGaps;
      var segCount = nGaps + 1;
      var segH = (bw - totalVisGap) / segCount;

      var yCur = -bw * 0.5;
      for (var sg = 0; sg < segCount; sg++) {
        var yNext = yCur + segH;
        if (core.isRoundCenter) {
          addSmoothShellY(faces, 0, yCur, yNext, 0, cRad, 0, 28, 0, Math.PI * 2, coreCenterCol, Math.min(1, coreAlpha + 0.06), false);
        } else {
          addBox(faces, 0, 0.5 * (yCur + yNext), 0, cRad * 2, segH, Math.min(cDepth * 2, D * 0.96), coreCenterCol, Math.min(1, coreAlpha + 0.06), 'rgba(255,255,255,0.08)', false);
        }
        yCur = yNext;
        if (sg < nGaps) {
          var gapCol = mode === 'flux' ? [250, 204, 21] : T.gapSpacer;
          if (core.isRoundCenter) {
            addSmoothShellY(faces, 0, yCur, yCur + visGapH, 0, cRad * 0.96, 0, 24, 0, Math.PI * 2, gapCol, 0.88, true);
          } else {
            addBox(faces, 0, yCur + visGapH * 0.5, 0, cRad * 1.92, visGapH, Math.min(cDepth * 1.9, D * 0.92), gapCol, 0.88, null, true);
          }
          yCur += visGapH;
        }
      }

      // Exact turn-by-turn 3D coils (matching N & real wire cross-section!)
      addExact3DWindings(faces, core, sol, params, s, bw, hw, cRad, cDepth, cutaway, mode, windAlpha, T, tempNorm);
    }

    // Painter's algorithm Z-sort + Lambert + metallic Phong specular lighting
    var lightDir = [0.46, 0.72, 0.52];
    var lLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]);
    lightDir = [lightDir[0] / lLen, lightDir[1] / lLen, lightDir[2] / lLen];
    var halfVec = [0.28, 0.45, 0.85];
    var hLen = Math.hypot(halfVec[0], halfVec[1], halfVec[2]);
    halfVec = [halfVec[0] / hLen, halfVec[1] / hLen, halfVec[2] / hLen];

    var projectedFaces = [];
    for (var fi = 0; fi < faces.length; fi++) {
      var f = faces[fi];
      var pts3 = f.pts;
      var tPts = [];
      var pPts = [];
      var zSum = 0;
      for (var pi = 0; pi < pts3.length; pi++) {
        var tv = cam.transform(pts3[pi]);
        tPts.push(tv);
        zSum += tv[2];
        pPts.push(cam.project(pts3[pi]));
      }
      if (f.isRimOnly) {
        projectedFaces.push({ pPts: pPts, zAvg: zSum / pts3.length + 0.02, fill: null, stroke: f.stroke });
        continue;
      }
      var e1 = [tPts[1][0] - tPts[0][0], tPts[1][1] - tPts[0][1], tPts[1][2] - tPts[0][2]];
      var e2 = [tPts[2][0] - tPts[0][0], tPts[2][1] - tPts[0][1], tPts[2][2] - tPts[0][2]];
      var nx = e1[1] * e2[2] - e1[2] * e2[1];
      var ny = e1[2] * e2[0] - e1[0] * e2[2];
      var nz = e1[0] * e2[1] - e1[1] * e2[0];
      var nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen; ny /= nLen; nz /= nLen;
      var ndotl = Math.abs(nx * lightDir[0] + ny * lightDir[1] + nz * lightDir[2]);
      var ndoth = Math.abs(nx * halfVec[0] + ny * halfVec[1] + nz * halfVec[2]);
      var shade = 0.48 + 0.50 * ndotl;
      var specAdd = f.glossy ? Math.pow(ndoth, 10) * 48 : 0;

      projectedFaces.push({
        pPts: pPts,
        zAvg: zSum / pts3.length,
        fill: rgbStr(f.rgb, shade, f.alpha, specAdd),
        stroke: f.stroke
      });
    }

    projectedFaces.sort(function (a, b) { return a.zAvg - b.zAvg; });

    for (fi = 0; fi < projectedFaces.length; fi++) {
      var pf = projectedFaces[fi];
      ctx.beginPath();
      ctx.moveTo(pf.pPts[0].x, pf.pPts[0].y);
      for (var k = 1; k < pf.pPts.length; k++) ctx.lineTo(pf.pPts[k].x, pf.pPts[k].y);
      ctx.closePath();
      if (pf.fill) {
        ctx.fillStyle = pf.fill;
        ctx.fill();
      }
      if (pf.stroke) {
        ctx.strokeStyle = pf.stroke;
        ctx.lineWidth = pf.fill ? 0.85 : 1.05;
        ctx.stroke();
      }
    }

    // --- 3D Magnetic Flux Loops & Air-Gap Fringing Bulges ---
    if (mode === 'flux' || mode === 'cad') {
      if (core.shape === 'TOROID' && !useMesh) {
        var Rt = (core.outerL * 0.36) * s;
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        for (var ti2 = 0; ti2 <= 48; ti2++) {
          var aT = (Math.PI * 2 * ti2) / 48;
          var ptT = cam.project([Rt * Math.cos(aT), 0, Rt * Math.sin(aT)]);
          if (ti2 === 0) ctx.moveTo(ptT.x, ptT.y); else ctx.lineTo(ptT.x, ptT.y);
        }
        ctx.stroke();
        for (var fb = 0; fb < 8; fb++) {
          var aB = ((fb / 8) + animT * 0.45) * Math.PI * 2;
          var ptB = cam.project([Rt * Math.cos(aB), 0, Rt * Math.sin(aB)]);
          ctx.fillStyle = '#fde047';
          ctx.beginPath(); ctx.arc(ptB.x, ptB.y, 3.6, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        var xLoop = (L * 0.5 - outLegW * 0.5);
        var yLoop = bw * 0.5 + yokeH * 0.5;
        var loopSides = [-1, 1];
        for (var ls = 0; ls < loopSides.length; ls++) {
          var dirX = loopSides[ls];
          var loopPts = [
            [dirX * cRad * 0.35, -yLoop, 0.04],
            [dirX * cRad * 0.35, yLoop, 0.04],
            [dirX * xLoop, yLoop, 0.04],
            [dirX * xLoop, -yLoop, 0.04],
            [dirX * cRad * 0.35, -yLoop, 0.04]
          ];
          ctx.strokeStyle = mode === 'flux' ? '#38bdf8' : 'rgba(56,189,248,0.38)';
          ctx.lineWidth = mode === 'flux' ? 2.2 : 1.1;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          for (var lp = 0; lp < loopPts.length; lp++) {
            var pp = cam.project(loopPts[lp]);
            if (lp === 0) ctx.moveTo(pp.x, pp.y); else ctx.lineTo(pp.x, pp.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          if (mode === 'flux') {
            for (var mp = 0; mp < 4; mp++) {
              var uLoop = (mp / 4 + animT * 0.55) % 1;
              var segF = uLoop * 4;
              var segI = Math.floor(segF);
              var fLoc = segF - segI;
              var A = loopPts[segI], B = loopPts[segI + 1];
              var curP = [A[0] + (B[0] - A[0]) * fLoc, A[1] + (B[1] - A[1]) * fLoc, A[2] + (B[2] - A[2]) * fLoc];
              var qP = cam.project(curP);
              ctx.fillStyle = '#fde047';
              ctx.beginPath(); ctx.arc(qP.x, qP.y, 3.4, 0, Math.PI * 2); ctx.fill();
            }
          }
        }

        if (!mag.isDistPowder && mag.gapTotalMm > 0.02 && mode === 'flux') {
          var gapZs = f2d.gapZs;
          var bulgeR = clamp(mag.gapSubMm * s * 1.9, 0.06, hw * 0.85);
          for (var gIdx = 0; gIdx < gapZs.length; gIdx++) {
            var gy = (gapZs[gIdx] / core.bw - 0.5) * bw;
            var gapHalf = clamp(mag.gapSubMm * s * 0.9, 0.025, 0.14);
            var azAngles = [0, Math.PI, Math.PI * 0.35, -Math.PI * 0.35];
            for (var ai = 0; ai < azAngles.length; ai++) {
              var az = azAngles[ai];
              var ca = Math.cos(az), sa = Math.sin(az);
              ctx.strokeStyle = 'rgba(244, 63, 94, 0.88)';
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              for (var st = 0; st <= 12; st++) {
                var uA = st / 12;
                var yA = gy - gapHalf + 2 * gapHalf * uA;
                var rA = cRad + bulgeR * Math.sin(uA * Math.PI);
                var pr = cam.project([rA * ca, yA, rA * sa]);
                if (st === 0) ctx.moveTo(pr.x, pr.y); else ctx.lineTo(pr.x, pr.y);
              }
              ctx.stroke();
            }
          }
        }
      }
    }

    // --- 3D Helical Current Particles ---
    if (mode === 'current' && core.shape !== 'TOROID') {
      var rCurP = cRad + hw * 0.38;
      var nHelix = Math.min(Math.max(params.turnsPri, 3), 10);
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (var hi = 0; hi <= 90; hi++) {
        var uH = hi / 90;
        var angH = uH * nHelix * Math.PI * 2;
        var yH = -bw * 0.42 + uH * bw * 0.84;
        var ph = cam.project([rCurP * Math.cos(angH), yH, rCurP * Math.sin(angH)]);
        if (hi === 0) ctx.moveTo(ph.x, ph.y); else ctx.lineTo(ph.x, ph.y);
      }
      ctx.stroke();
      for (var cp = 0; cp < 14; cp++) {
        var uC = (cp / 14 + animT * 0.38) % 1;
        var aC = uC * nHelix * Math.PI * 2;
        var yC = -bw * 0.42 + uC * bw * 0.84;
        var pc = cam.project([rCurP * Math.cos(aC), yC, rCurP * Math.sin(aC)]);
        ctx.fillStyle = '#fde047';
        ctx.beginPath(); ctx.arc(pc.x, pc.y, 3.6, 0, Math.PI * 2); ctx.fill();
      }
      if (isTr) {
        var rCurS = cRad + hw * 0.76;
        for (var cs = 0; cs < 12; cs++) {
          var uS = (1 - ((cs / 12 + animT * 0.38) % 1));
          var aS = uS * nHelix * Math.PI * 2;
          var yS = -bw * 0.42 + uS * bw * 0.84;
          var ps = cam.project([rCurS * Math.cos(aS), yS, rCurS * Math.sin(aS)]);
          ctx.fillStyle = '#2dd4bf';
          ctx.beginPath(); ctx.arc(ps.x, ps.y, 3.4, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // --- Thermal Hotspot 3D Pin ---
    if (mode === 'thermal') {
      var hotPt3;
      if (core.shape === 'TOROID' && !useMesh) {
        var Rhot = (core.outerL * 0.36) * s;
        hotPt3 = [Rhot * 0.7, (core.centerDim * 0.5) * s, Rhot * 0.7];
      } else {
        var hotZNorm = (f2d.hotspotZ + 0.5) / f2d.NZ - 0.5;
        var isWindHot = th.tWindInner >= th.tCoreCenter;
        var hotR = isWindHot ? (cRad + Math.max((params.gapStandoffMm || 1.5) * s, 0.05) + 0.06) : 0;
        hotPt3 = [hotR, hotZNorm * bw * 0.9, 0.04];
      }
      var hp = cam.project(hotPt3);
      var pulse = 6 + 3 * Math.sin(animT * Math.PI * 4);
      ctx.strokeStyle = 'rgba(255, 240, 160, 0.88)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(hp.x, hp.y, pulse, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath(); ctx.arc(hp.x, hp.y, 4.5, 0, Math.PI * 2); ctx.fill();

      var lx = clamp(hp.x + 36, 12, W - 210);
      var ly = clamp(hp.y - 36, 44, H - 50);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(hp.x, hp.y); ctx.lineTo(lx, ly + 10); ctx.stroke();
      ctx.fillStyle = T.isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15,23,42,0.88)';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.2;
      ctx.fillRect(lx, ly - 10, 198, 36);
      ctx.strokeRect(lx, ly - 10, 198, 36);
      ctx.fillStyle = '#f59e0b';
      ctx.font = '700 11.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText('🔥 热点 Thot = ' + th.tHotspot.toFixed(1) + ' °C', lx + 7, ly - 6);
      ctx.fillStyle = T.textStrong;
      ctx.font = '10.5px system-ui, -apple-system, sans-serif';
      var shortLoc = th.hotspotName.length > 18 ? th.hotspotName.slice(0, 18) + '…' : th.hotspotName;
      ctx.fillText(shortLoc, lx + 7, ly + 10);
    }

    // --- Vertical Colorbar ---
    if (mode === 'thermal' || mode === 'flux' || mode === 'current') {
      var cbW = 14, cbH = Math.min(H - 90, 210);
      var cbX = W - 56, cbY = (H - cbH) * 0.5 + 6;
      for (var yi = 0; yi < cbH; yi++) {
        var frac = 1 - yi / cbH;
        var colBar = mode === 'thermal' ? thermalColorRgb(frac) : fieldColorRgb(frac);
        ctx.fillStyle = rgbStr(colBar, 1, 1);
        ctx.fillRect(cbX, cbY + yi, cbW, 1.5);
      }
      ctx.strokeStyle = T.text;
      ctx.lineWidth = 1;
      ctx.strokeRect(cbX, cbY, cbW, cbH);
      ctx.fillStyle = T.textStrong;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      var unitTitle = mode === 'thermal' ? '温度 °C' : (mode === 'flux' ? '磁密 mT' : 'J A/mm²');
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(unitTitle, cbX + cbW * 0.5, cbY - 12);
      ctx.textAlign = 'left';
      var vTop = mode === 'thermal' ? th.tHotspot.toFixed(0) : (mode === 'flux' ? (mag.bPk * 1e3).toFixed(0) : (sol.cuPri.jRms * 1.4).toFixed(1));
      var vMid = mode === 'thermal' ? ((th.tHotspot + th.tAmb) * 0.5).toFixed(0) : (mode === 'flux' ? (mag.bPk * 500).toFixed(0) : (sol.cuPri.jRms * 0.7).toFixed(1));
      var vBot = mode === 'thermal' ? th.tAmb.toFixed(0) : '0';
      ctx.fillText(vTop, cbX + cbW + 5, cbY + 3);
      ctx.fillText(vMid, cbX + cbW + 5, cbY + cbH * 0.5);
      ctx.fillText(vBot, cbX + cbW + 5, cbY + cbH - 3);
    }

    // --- HUD Top-Left Info ---
    ctx.fillStyle = T.textStrong;
    ctx.font = '700 12.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    var meshBadge = useMesh ? (' [' + importedMesh.format + ' · ' + importedMesh.renderTriCount + '面]') : (' (' + (core.shapeLabel || core.shape) + ')');
    ctx.fillText(core.name + meshBadge + ' · ' + params.coreVendor + ' ' + params.coreGrade, 12, 10);
    ctx.fillStyle = T.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    var gapSummary = mag.isDistPowder
      ? '磁粉芯分布微气隙'
      : ('气隙 lg=' + mag.gapTotalMm.toFixed(2) + 'mm (' + mag.nGaps + '段×' + mag.gapSubMm.toFixed(2) + 'mm)');
    var turnStr = params.compType === 'transformer' ? (params.turnsPri + 'T:' + params.turnsSec + 'T') : (params.turnsPri + 'T (' + sol.windPri.layers + '层)');
    ctx.fillText(
      turnStr + ' · ' + gapSummary + ' · Bsat(' + th.tCoreCenter.toFixed(0) + '°C)=' + (mag.bsat * 1e3).toFixed(0) + 'mT',
      12, 28
    );

    ctx.fillStyle = T.text;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText('拖拽旋转 3D · 滚轮缩放 · 3D 匝数与右侧 2D 绕组剖面 1:1 对应', 12, H - 8);
  }

  // ==================== Smooth Bilinear 2D Field Heatmap Helper (ZERO Pixelated Grid Squares!) ====================
  var _heatCanvas = null;
  function drawSmoothHeatmap(ctx, grid, NR, NZ, x0, y0, w, h, colorFn, alpha, maskGrid) {
    if (!_heatCanvas) _heatCanvas = document.createElement('canvas');
    var rw = Math.max(Math.round(w), 40);
    var rh = Math.max(Math.round(h), 40);
    if (_heatCanvas.width !== rw || _heatCanvas.height !== rh) {
      _heatCanvas.width = rw;
      _heatCanvas.height = rh;
    }
    var hctx = _heatCanvas.getContext('2d');
    var img = hctx.createImageData(rw, rh);
    var data = img.data;
    var aByte = Math.round(clamp(alpha, 0, 1) * 255);

    for (var py = 0; py < rh; py++) {
      // py=0 is top -> iz = NZ-1; py=rh-1 is bottom -> iz = 0
      var fz = (1 - (py + 0.5) / rh) * (NZ - 1);
      var iz0 = clamp(Math.floor(fz), 0, NZ - 1);
      var iz1 = Math.min(iz0 + 1, NZ - 1);
      var tz = fz - iz0;

      for (var px = 0; px < rw; px++) {
        var fr = ((px + 0.5) / rw) * (NR - 1);
        var ir0 = clamp(Math.floor(fr), 0, NR - 1);
        var ir1 = Math.min(ir0 + 1, NR - 1);
        var tr = fr - ir0;

        var idx = (py * rw + px) * 4;
        if (maskGrid && maskGrid[Math.round(fz)][Math.round(fr)] === 0) {
          data[idx + 3] = 0;
          continue;
        }
        var v00 = grid[iz0][ir0], v10 = grid[iz0][ir1];
        var v01 = grid[iz1][ir0], v11 = grid[iz1][ir1];
        var v = (v00 * (1 - tr) + v10 * tr) * (1 - tz) + (v01 * (1 - tr) + v11 * tr) * tz;
        var rgb = colorFn(v);
        data[idx] = rgb[0];
        data[idx + 1] = rgb[1];
        data[idx + 2] = rgb[2];
        data[idx + 3] = aByte;
      }
    }
    hctx.putImageData(img, 0, 0);
    ctx.drawImage(_heatCanvas, x0, y0, w, h);
  }

  // ==================== Crystal-Clear 2D Core Window Cross-Section (Smooth Field + Exact Turns + Clear Callouts) ====================
  function renderWindowCrossSection(canvas, sol, params, mapMode) {
    var setup = setupCanvas(canvas, 380);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var core = sol.core;
    var mag = sol.magCkt;
    var f2d = sol.field2D;
    var th = sol.thermal;
    var wPri = sol.windPri;
    var wSec = sol.windSec;
    var isTr = params.compType === 'transformer';
    var mode = mapMode || 'CAD'; // 'CAD' | 'H' | 'T' | 'P'

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bgBot;
    ctx.fillRect(0, 0, W, H);

    var showBar = (mode === 'H' || mode === 'T' || mode === 'P');
    var pad = { left: 46, right: showBar ? 62 : 20, top: 56, bottom: 52 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    var legW = Math.max(pw * 0.14, 26);
    var outW = Math.max(pw * 0.11, 20);
    var yokeH = Math.max(ph * 0.10, 16);
    var winX = pad.left + legW;
    var winW = Math.max(pw - legW - outW, 70);
    var winY = pad.top + yokeH;
    var winH = Math.max(ph - 2 * yokeH, 70);

    // 1. Core frame
    var coreFill = mode === 'T'
      ? rgbStr(thermalColorRgb(clamp((th.tCoreOuter - th.tAmb) / Math.max(th.tHotspot - th.tAmb, 5), 0, 1)), 0.9, 1)
      : (T.isLight ? '#64748b' : '#334155');
    var centerFill = mode === 'T'
      ? rgbStr(thermalColorRgb(clamp((th.tCoreCenter - th.tAmb) / Math.max(th.tHotspot - th.tAmb, 5), 0, 1)), 0.95, 1)
      : (T.isLight ? '#475569' : '#3f4f68');

    ctx.fillStyle = coreFill;
    ctx.fillRect(pad.left, pad.top, pw, yokeH);
    ctx.fillRect(pad.left, winY + winH, pw, yokeH);
    ctx.fillRect(winX + winW, winY, outW, winH);
    ctx.fillStyle = centerFill;
    ctx.fillRect(pad.left, winY, legW, winH);

    // Clean window air background
    ctx.fillStyle = T.isLight ? '#f8fafc' : '#091120';
    ctx.fillRect(winX, winY, winW, winH);

    // Discrete air gaps cut into center leg
    var hasGap = !mag.isDistPowder && mag.gapTotalMm > 0.02;
    if (hasGap) {
      var gapPix = clamp((mag.gapSubMm / core.bw) * winH * 1.4, 5, 16);
      for (var g = 0; g < f2d.gapZs.length; g++) {
        var gy = winY + winH - (f2d.gapZs[g] / core.bw) * winH;
        ctx.fillStyle = mode === 'H' ? '#facc15' : '#38bdf8';
        ctx.fillRect(pad.left, gy - gapPix * 0.5, legW, gapPix);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.strokeRect(pad.left, gy - gapPix * 0.5, legW, gapPix);
      }
    }

    // 2. Smooth Continuous Bilinear Heatmap (NO blocky pixelated squares!)
    var NR = f2d.NR, NZ = f2d.NZ;
    var tSpan = Math.max(th.tHotspot - th.tAmb, 5);
    if (mode === 'H') {
      drawSmoothHeatmap(ctx, f2d.Hmag, NR, NZ, winX, winY, winW, winH, function (v) {
        return fieldColorRgb(Math.pow(clamp(v / Math.max(f2d.maxH, 1), 0, 1), 0.58));
      }, 0.65, null);
    } else if (mode === 'T') {
      drawSmoothHeatmap(ctx, th.Tgrid, NR, NZ, winX, winY, winW, winH, function (v) {
        return thermalColorRgb(clamp((v - th.tAmb) / tSpan, 0, 1));
      }, 0.72, null);
    } else if (mode === 'P') {
      drawSmoothHeatmap(ctx, f2d.pDens, NR, NZ, winX, winY, winW, winH, function (v) {
        return thermalColorRgb(f2d.maxPdens > 1e-5 ? Math.pow(clamp(v / f2d.maxPdens, 0, 1), 0.52) : 0);
      }, 0.82, f2d.cellType);
    }

    // Draw smooth fringing flux arcs radiating from each air gap (makes gap-standoff purpose 100% obvious!)
    if (hasGap && (mode === 'H' || mode === 'CAD')) {
      var pxPerMmX0 = winW / Math.max(core.hw, 1);
      var fringeR = clamp(mag.gapSubMm * 1.9 * pxPerMmX0, 8, winW * 0.42);
      ctx.strokeStyle = mode === 'H' ? 'rgba(255, 255, 255, 0.72)' : 'rgba(250, 204, 21, 0.65)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      for (g = 0; g < f2d.gapZs.length; g++) {
        var gyArc = winY + winH - (f2d.gapZs[g] / core.bw) * winH;
        for (var ring = 1; ring <= 2; ring++) {
          var rr = fringeR * (ring * 0.55);
          ctx.beginPath();
          ctx.arc(winX, gyArc, rr, -Math.PI * 0.46, Math.PI * 0.46);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }

    // 3. Bobbin Walls & Explicitly Labeled Center-Leg Gap Standoff Zone
    var standMm = params.gapStandoffMm || 1.5;
    var pxPerMmX = winW / Math.max(core.hw, 1);
    var standPx = clamp(standMm * pxPerMmX, 8, winW * 0.45);
    var bobThick = Math.max(winH * 0.032, 4.5);
    var bobTubeW = Math.min(standPx * 0.38, 6);

    ctx.fillStyle = T.isLight ? 'rgba(100,116,139,0.55)' : 'rgba(148,163,184,0.38)';
    ctx.fillRect(winX, winY, winW, bobThick); // top bobbin flange
    ctx.fillRect(winX, winY + winH - bobThick, winW, bobThick); // bottom bobbin flange
    ctx.fillRect(winX, winY, bobTubeW, winH); // bobbin center tube

    // Subtle shaded standoff zone + crisp label explaining why this space exists!
    ctx.fillStyle = 'rgba(250, 204, 21, 0.09)';
    ctx.fillRect(winX + bobTubeW, winY + bobThick, Math.max(standPx - bobTubeW, 2), winH - 2 * bobThick);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(winX + standPx, winY + bobThick);
    ctx.lineTo(winX + standPx, winY + winH - bobThick);
    ctx.stroke();
    ctx.setLineDash([]);

    if (standPx >= 18) {
      ctx.save();
      ctx.translate(winX + standPx * 0.54, winY + winH * 0.5);
      ctx.rotate(-Math.PI / 2);
      var lblGap = '骨架 + 气隙避让 ' + standMm.toFixed(1) + 'mm';
      ctx.font = '700 9.5px system-ui, -apple-system, sans-serif';
      var twGap = ctx.measureText(lblGap).width + 10;
      ctx.fillStyle = T.isLight ? 'rgba(255,255,255,0.86)' : 'rgba(9,17,32,0.82)';
      ctx.fillRect(-twGap * 0.5, -7.5, twGap, 15);
      ctx.strokeStyle = 'rgba(251,191,36,0.55)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(-twGap * 0.5, -7.5, twGap, 15);
      ctx.fillStyle = T.isLight ? '#b45309' : '#fbbf24';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(lblGap, 0, 0.5);
      ctx.restore();
    }

    // 4. Safety Margin Tape Blocks + EVERY INDIVIDUAL TURN 1:1 Using Shared Exact Turn Layout!
    var pxPerMmY = winH / Math.max(core.bw, 2);
    var marginMm2 = (f2d && f2d.marginMm) ? f2d.marginMm : 0;
    var marginPx = marginMm2 * pxPerMmY;
    var dPsMm2 = (f2d && f2d.dPsMm) ? Math.max(f2d.dPsMm, 0.25) : 0.30;
    var hasShield = !!(isTr && params.faradayShield);

    if (marginPx > 2) {
      var mZoneX = winX + standPx;
      var mZoneW = Math.max(winW - standPx, 10);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
      ctx.fillRect(mZoneX, winY + bobThick, mZoneW, marginPx);
      ctx.fillRect(mZoneX, winY + winH - bobThick - marginPx, mZoneW, marginPx);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
      ctx.lineWidth = 1;
      ctx.strokeRect(mZoneX, winY + bobThick, mZoneW, marginPx);
      ctx.strokeRect(mZoneX, winY + winH - bobThick - marginPx, mZoneW, marginPx);
      if (marginPx >= 11) {
        ctx.fillStyle = T.isLight ? '#b45309' : '#fcd34d';
        ctx.font = '700 9px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('安规挡墙 ' + marginMm2.toFixed(1) + 'mm', mZoneX + mZoneW * 0.5, winY + bobThick + marginPx * 0.5);
        ctx.fillText('安规挡墙 ' + marginMm2.toFixed(1) + 'mm', mZoneX + mZoneW * 0.5, winY + winH - bobThick - marginPx * 0.5);
      }
    }

    var usableY = winY + bobThick + marginPx + 1;
    var usableH = Math.max(winH - 2 * bobThick - 2 * marginPx - 2, 20);

    function drawPsInsulBand(r0Mm, r1Mm) {
      var bx0 = winX + r0Mm * pxPerMmX;
      var bwBand = Math.max((r1Mm - r0Mm) * pxPerMmX, 2.5);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.28)';
      ctx.fillRect(bx0, usableY, bwBand, usableH);
      if (hasShield) {
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx0 + bwBand * 0.5, usableY);
        ctx.lineTo(bx0 + bwBand * 0.5, usableY + usableH);
        ctx.stroke();
      }
    }

    function drawExactTurns2D(layout, strokeHex, fillHex, labelTxt) {
      var x0 = winX + layout.rStartMm * pxPerMmX;
      var envW = Math.max((layout.rEndMm - layout.rStartMm) * pxPerMmX, 4);

      ctx.save();
      ctx.beginPath();
      ctx.rect(winX, usableY - 1, winW + 10, usableH + 2);
      ctx.clip();

      // Subtle winding zone background tint
      ctx.fillStyle = fillHex;
      ctx.fillRect(x0, usableY, envW, usableH);

      var turns = layout.turns;
      for (var i = 0; i < turns.length; i++) {
        var tk = turns[i];
        var cx = winX + tk.rMm * pxPerMmX;
        var cy = winY + winH - tk.zMm * pxPerMmY;
        var rw = Math.max(tk.radThickMm * pxPerMmX, 2.2);
        var rh = Math.max(tk.axHeightMm * pxPerMmY, 2.4);

        if (tk.wireType === 'round' || tk.wireType === 'litz') {
          var rad = Math.max(Math.min(rw, rh) * 0.48, 2.2);
          ctx.fillStyle = mode === 'CAD' ? 'rgba(228, 132, 54, 0.78)' : fillHex;
          if (tk.isSec && mode === 'CAD') ctx.fillStyle = 'rgba(45, 190, 172, 0.78)';
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = strokeHex;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          if (tk.wireType === 'litz' && rad >= 4.2) {
            ctx.fillStyle = '#fff7ed';
            for (var sd = 0; sd < 5; sd++) {
              var aS = (Math.PI * 2 * sd) / 5;
              ctx.beginPath();
              ctx.arc(cx + Math.cos(aS) * rad * 0.44, cy + Math.sin(aS) * rad * 0.44, 0.95, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else {
          // Flat / Foil / PCB crisp rectangular conductor bar
          ctx.fillStyle = mode === 'CAD' ? (tk.isSec ? 'rgba(45, 190, 172, 0.78)' : 'rgba(228, 132, 54, 0.78)') : fillHex;
          ctx.fillRect(cx - rw * 0.47, cy - rh * 0.47, rw * 0.94, rh * 0.94);
          ctx.strokeStyle = strokeHex;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(cx - rw * 0.47, cy - rh * 0.47, rw * 0.94, rh * 0.94);
        }
      }

      // Crisp bounding frame around the winding group
      ctx.strokeStyle = strokeHex;
      ctx.lineWidth = 2.0;
      ctx.strokeRect(x0, usableY, envW, usableH);

      if (labelTxt && envW >= 22) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.fillRect(x0 + 3, usableY + 3, Math.min(envW - 6, 78), 15);
        ctx.fillStyle = strokeHex;
        ctx.font = '700 9.5px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(labelTxt, x0 + 6, usableY + 10.5);
      }
      ctx.restore();
      return layout.rEndMm;
    }

    var rCursor = standMm;
    if (!isTr) {
      var laySingle = computeTurnLayout(core, wPri, rCursor, false, marginMm2);
      rCursor = drawExactTurns2D(laySingle, '#fb923c', 'rgba(251, 146, 60, 0.22)', wPri.turns + 'T (' + laySingle.nLayers + '层)');
    } else if (params.interleave === 'PSP' && wSec) {
      var halfPri = JSON.parse(JSON.stringify(wPri));
      halfPri.turns = Math.max(1, Math.ceil(wPri.turns * 0.5));
      halfPri.fillHeightMm = wPri.fillHeightMm * 0.5;
      halfPri.layers = Math.max(1, Math.ceil(wPri.layers * 0.5));
      var lP1 = computeTurnLayout(core, halfPri, rCursor, false, marginMm2);
      rCursor = drawExactTurns2D(lP1, '#fb923c', 'rgba(251, 146, 60, 0.22)', 'P1');
      drawPsInsulBand(rCursor, rCursor + dPsMm2);
      rCursor += dPsMm2;
      var lS = computeTurnLayout(core, wSec, rCursor, true, marginMm2);
      rCursor = drawExactTurns2D(lS, '#2dd4bf', 'rgba(45, 212, 191, 0.22)', 'S ' + wSec.turns + 'T');
      drawPsInsulBand(rCursor, rCursor + dPsMm2);
      rCursor += dPsMm2;
      var halfPri2 = JSON.parse(JSON.stringify(halfPri));
      halfPri2.turns = Math.max(1, wPri.turns - halfPri.turns);
      var lP2 = computeTurnLayout(core, halfPri2, rCursor, false, marginMm2);
      rCursor = drawExactTurns2D(lP2, '#fb923c', 'rgba(251, 146, 60, 0.22)', 'P2');
    } else {
      var lP = computeTurnLayout(core, wPri, rCursor, false, marginMm2);
      rCursor = drawExactTurns2D(lP, '#fb923c', 'rgba(251, 146, 60, 0.22)', '原边 ' + wPri.turns + 'T');
      if (wSec) {
        drawPsInsulBand(rCursor, rCursor + dPsMm2);
        var lS2 = computeTurnLayout(core, wSec, rCursor + dPsMm2, true, marginMm2);
        rCursor = drawExactTurns2D(lS2, '#2dd4bf', 'rgba(45, 212, 191, 0.22)', '副边 ' + wSec.turns + 'T');
      }
    }

    // Remaining empty radial clearance arrow or overflow warning
    var usedPx = Math.min(rCursor * pxPerMmX, winW);
    var remainMm = core.hw - rCursor;
    if (remainMm > 0.3) {
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(winX + usedPx + 2, winY + winH * 0.5);
      ctx.lineTo(winX + winW - 2, winY + winH * 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      if (winW - usedPx > 32) {
        ctx.fillStyle = '#34d399';
        ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText('余 ' + remainMm.toFixed(1) + 'mm', winX + usedPx + (winW - usedPx) * 0.5, winY + winH * 0.5 - 3);
      }
    } else {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(winX, winY, winW, winH);
      ctx.fillStyle = '#f87171';
      ctx.font = '700 10.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right'; ctx.textBaseline = 'top';
      ctx.fillText('⚠ 绕组径向超窗!', winX + winW - 4, usableY + 4);
    }

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(winX, winY, winW, winH);

    // Hotspot crosshair (uses TRUE 2D FDM hotspot in T mode, eddy hotspot in H/P modes)
    if (mode !== 'CAD') {
      var hrIdx = (mode === 'T' && typeof th.hotspotR === 'number') ? th.hotspotR : f2d.hotspotR;
      var hzIdx = (mode === 'T' && typeof th.hotspotZ === 'number') ? th.hotspotZ : f2d.hotspotZ;
      var hx = winX + ((hrIdx + 0.5) / NR) * winW;
      var hy = winY + winH - ((hzIdx + 0.5) / NZ) * winH;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
      ctx.moveTo(hx - 9, hy); ctx.lineTo(hx + 9, hy);
      ctx.moveTo(hx, hy - 9); ctx.lineTo(hx, hy + 9);
      ctx.stroke();
    }

    // Bottom coldplate indicator bar in T mode when coldplate cooling is active
    if (mode === 'T' && params.coolingMode === 'coldplate') {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.fillRect(pad.left, winY + winH + 14, legW * 2 + winW, 5);
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 9.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText('❄ 底部冷板导热垫散热面 (' + th.tAmb + '°C) → 底冷顶热非对称梯度', pad.left + (legW * 2 + winW) * 0.5, winY + winH + 20);
    }

    // 5. Title & Visual Window Utilization Bar
    ctx.fillStyle = T.textStrong;
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    var titleTxt = mode === 'CAD'
      ? '2D 窗口绕组结构与窗口利用率剖面 (1:1 实际匝数)'
      : (mode === 'H' ? '2D 窗口磁场 |H(r,z)| 平滑云图与气隙边缘漏磁'
        : (mode === 'T' ? '2D 轴对称稳态热传导 FDM 温度云图 T(r,z)' : '2D 铜导体内部气隙涡流热源密度'));
    ctx.fillText(titleTxt, 12, 8);

    var barX = 12, barY = 26, barW = W - 24, barH = 16;
    var kuPct = sol.ku * 100;
    var envPct = Math.min((rCursor / Math.max(core.hw, 1)) * 100, 130);
    ctx.fillStyle = T.isLight ? '#cbd5e1' : '#1e293b';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = remainMm < 0 ? 'rgba(239, 68, 68, 0.45)' : 'rgba(56, 189, 248, 0.30)';
    ctx.fillRect(barX, barY, Math.min(envPct / 100, 1) * barW, barH);
    ctx.fillStyle = sol.fillWarn ? '#ef4444' : (kuPct > 40 ? '#f59e0b' : '#10b981');
    ctx.fillRect(barX, barY, Math.min(kuPct / 100, 1) * barW, barH);
    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.strokeRect(barX, barY, barW, barH);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(
      '纯铜填充 Ku=' + kuPct.toFixed(1) + '% (' + (wPri.totalCuAreaMm2 + (wSec ? wSec.totalCuAreaMm2 : 0)).toFixed(1) + '/' + core.aw.toFixed(0) + 'mm²) · 径向占窗 ' + envPct.toFixed(0) + '%',
      barX + 6, barY + barH * 0.5
    );

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('中柱', pad.left + legW * 0.5, winY + 13);
    ctx.fillText('外柱', winX + winW + outW * 0.5, winY + 13);

    // Millimeter ruler along bottom radial axis
    ctx.fillStyle = T.text;
    ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (var rt = 0; rt <= 4; rt++) {
      var rxTick = winX + (winW * rt) / 4;
      ctx.fillText(((core.hw * rt) / 4).toFixed(1), rxTick, winY + winH + yokeH + 4);
    }
    ctx.textAlign = 'left';
    ctx.fillText('径向 r (mm) · 窗高 bw=' + core.bw.toFixed(1) + 'mm · 窗宽 hw=' + core.hw.toFixed(1) + 'mm', pad.left, H - 15);

    if (showBar) {
      var cbX = W - 48, cbY = winY, cbW = 12, cbH = winH;
      for (var yi = 0; yi < cbH; yi++) {
        var fr = 1 - yi / cbH;
        var cc = mode === 'H' ? fieldColorRgb(fr) : thermalColorRgb(fr);
        ctx.fillStyle = rgbStr(cc, 1, 1);
        ctx.fillRect(cbX, cbY + yi, cbW, 1.5);
      }
      ctx.strokeStyle = T.text;
      ctx.strokeRect(cbX, cbY, cbW, cbH);
      ctx.fillStyle = T.textStrong;
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      var topStr = mode === 'T' ? th.tHotspot.toFixed(0) + '°C' : (mode === 'H' ? (f2d.maxH / 1e3).toFixed(1) + 'k' : f2d.maxPdens.toFixed(1));
      var botStr = mode === 'T' ? th.tAmb.toFixed(0) + '°C' : '0';
      ctx.fillText(topStr, cbX + cbW + 4, cbY + 5);
      ctx.fillText(botStr, cbX + cbW + 4, cbY + cbH - 4);
      ctx.textAlign = 'center';
      ctx.fillText(mode === 'T' ? '°C' : (mode === 'H' ? 'A/m' : 'W/cm³'), cbX + cbW * 0.5, cbY - 10);
    }
  }

  DABCyclo.Mag3D = {
    computeTurnLayout: computeTurnLayout,
    render3DView: render3DView,
    renderWindowCrossSection: renderWindowCrossSection
  };
})(window);
