(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function thermalColorRgb(t) {
    var x = clamp(t, 0, 1);
    var stops = [
      [0.00, [28, 52, 130]],
      [0.22, [34, 130, 195]],
      [0.45, [48, 192, 132]],
      [0.66, [245, 198, 42]],
      [0.84, [246, 102, 34]],
      [1.00, [255, 236, 168]]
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
    return [255, 236, 168];
  }

  function fieldColorRgb(t) {
    var x = clamp(t, 0, 1);
    var stops = [
      [0.00, [24, 38, 92]],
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
      bgTop: isLight ? '#f1f5f9' : '#080f1d',
      bgBot: isLight ? '#e2e8f0' : '#0d1729',
      grid: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.10)',
      text: isLight ? '#334155' : '#94a3b8',
      textStrong: isLight ? '#0f172a' : '#f1f5f9',
      coreBase: isLight ? [72, 84, 102] : [76, 90, 112],
      bobbin: isLight ? [148, 163, 184] : [100, 116, 139],
      priCu: [226, 132, 56],
      secCu: [45, 190, 172],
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

  // Emit 3D box (crisp structural outlines on edges only)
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
        rgb: colorRgb,
        alpha: alpha === undefined ? 1 : alpha,
        stroke: edgeStroke || null,
        glossy: !!glossy
      });
    }
  }

  // Smooth cylinder/shell with ZERO vertical facet seams (only clean cutaway cross-section caps!)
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
      // No facet stroke on curved wall -> looks completely smooth and continuous!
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

    // Crisp illuminated cutaway cross-section end-caps
    if (!full && rInner > 0.001) {
      var ca0 = Math.cos(a0), sa0 = Math.sin(a0);
      var ca1 = Math.cos(a1), sa1 = Math.sin(a1);
      faces.push({
        pts: [
          [cx + rInner * ca0, y0, cz + rInner * sa0],
          [cx + rOuter * ca0, y0, cz + rOuter * sa0],
          [cx + rOuter * ca0, y1, cz + rOuter * sa0],
          [cx + rInner * ca0, y1, cz + rInner * sa0]
        ],
        rgb: colorRgb, alpha: Math.min(1, alpha + 0.1), stroke: 'rgba(255,255,255,0.42)', glossy: true
      });
      faces.push({
        pts: [
          [cx + rOuter * ca1, y0, cz + rOuter * sa1],
          [cx + rInner * ca1, y0, cz + rInner * sa1],
          [cx + rInner * ca1, y1, cz + rInner * sa1],
          [cx + rOuter * ca1, y1, cz + rOuter * sa1]
        ],
        rgb: colorRgb, alpha: Math.min(1, alpha + 0.1), stroke: 'rgba(255,255,255,0.42)', glossy: true
      });
    }
  }

  // Smooth rounded torus ring representing a single round/Litz wire turn (no blocky squares!)
  function addWireTurnTorusY(faces, yCenter, rMajor, rWire, segMaj, segMin, startAng, endAng, colorRgb, alpha) {
    var nM = Math.max(segMaj || 26, 12);
    var nP = Math.max(segMin || 6, 5);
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
        var r0 = rMajor + rWire * Math.cos(p0), yy0 = yCenter + rWire * Math.sin(p0);
        var r1 = rMajor + rWire * Math.cos(p1), yy1 = yCenter + rWire * Math.sin(p1);
        faces.push({
          pts: [
            [r0 * ct0, yy0, r0 * st0],
            [r0 * ct1, yy0, r0 * st1],
            [r1 * ct1, yy1, r1 * st1],
            [r1 * ct0, yy1, r1 * st0]
          ],
          rgb: colorRgb, alpha: alpha, stroke: null, glossy: true
        });
      }
    }

    // Crisp circular copper cross-section end caps on cutaway plane
    if (!full) {
      var capAngles = [a0, a1];
      for (var ci = 0; ci < 2; ci++) {
        var ang = capAngles[ci];
        var ca = Math.cos(ang), sa = Math.sin(ang);
        var capPts = [];
        for (var k = 0; k < nP; k++) {
          var ph = (Math.PI * 2 * k) / nP;
          var rc = rMajor + rWire * Math.cos(ph);
          capPts.push([rc * ca, yCenter + rWire * Math.sin(ph), rc * sa]);
        }
        faces.push({
          pts: capPts,
          rgb: [Math.min(255, colorRgb[0] + 28), Math.min(255, colorRgb[1] + 22), Math.min(255, colorRgb[2] + 15)],
          alpha: 1,
          stroke: 'rgba(255,255,255,0.55)',
          glossy: true
        });
      }
    }
  }

  // Smooth rounded-rectangle winding shell for EE / Planar rectangular center posts
  function addRoundedRectCoilY(faces, y0, y1, rxOut, rzOut, rxIn, rzIn, cutaway, colorRgb, alpha) {
    // 28-point superellipse contour so rectangular coils have realistic curved corners, no sharp jagged seams
    var n = 28;
    var a0 = cutaway > 0.05 ? (0.42 * Math.PI * cutaway) : 0;
    var a1 = cutaway > 0.05 ? (Math.PI * 2 - 0.52 * Math.PI * cutaway) : (Math.PI * 2);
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
      for (var ei = 0; ei < 2; ei++) {
        var oE = sePt(rxOut, rzOut, endAs[ei]);
        var iE = sePt(rxIn, rzIn, endAs[ei]);
        faces.push({
          pts: [[iE[0], y0, iE[1]], [oE[0], y0, oE[1]], [oE[0], y1, oE[1]], [iE[0], y1, iE[1]]],
          rgb: colorRgb, alpha: 1, stroke: 'rgba(255,255,255,0.45)', glossy: true
        });
      }
    }
  }

  // Emit smooth Toroid ring + sleek wrapped copper turns
  function addToroidMesh(faces, Rmaj, rTube, cutawayFrac, coreColorFn, cuColorFn, nTurnsVis, alphaCore) {
    var segMaj = 36;
    var segMin = 12;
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

    var turns = clamp(nTurnsVis || 14, 6, 22);
    var rWire = rTube * 1.17;
    var wAng = 0.055;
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

  // Build smooth, realistic 3D coil windings (NO blocky squares!)
  function addRealistic3DWindings(faces, core, sol, params, s, bw, hw, cRad, cDepth, cutaway, mode, windAlpha, T, tempNorm) {
    var isTr = params.compType === 'transformer';
    var th = sol.thermal;
    var f2d = sol.field2D;
    var wPri = sol.windPri;

    var rStand = clamp((params.gapStandoffMm || 1.5) * s, 0.035, hw * 0.36);
    var rIn = cRad + rStand;
    var rFill = Math.min(rIn + Math.max(wPri.fillHeightMm * s, hw * 0.25), cRad + hw * 0.92);
    var rOutMax = isTr ? (cRad + hw * 0.92) : rFill;
    var wStartAng = cutaway > 0.05 ? (0.42 * Math.PI * cutaway) : 0;
    var wEndAng = cutaway > 0.05 ? (Math.PI * 2 - 0.52 * Math.PI * cutaway) : (Math.PI * 2);
    var wy0 = -bw * 0.44;
    var wy1 = bw * 0.44;
    var wHeight = wy1 - wy0;

    // Subtle bobbin top/bottom flange collars for authentic industrial look
    addSmoothShellY(faces, 0, wy1, wy1 + 0.028, 0, rOutMax + 0.02, cRad + 0.015, 28, wStartAng, wEndAng, T.bobbin, 0.72, false);
    addSmoothShellY(faces, 0, wy0 - 0.028, wy0, 0, rOutMax + 0.02, cRad + 0.015, 28, wStartAng, wEndAng, T.bobbin, 0.72, false);

    function colorAt(rFrac, zFrac, isSecLayer) {
      if (mode === 'thermal') {
        var iz = clamp(Math.floor(zFrac * f2d.NZ), 0, f2d.NZ - 1);
        var ir = clamp(Math.floor(((f2d.priR0 + rFrac * (Math.max(f2d.secR1, f2d.priR1) - f2d.priR0)) / core.hw) * f2d.NR), 0, f2d.NR - 1);
        return thermalColorRgb(tempNorm(isSecLayer ? th.tSecAvg : th.Tgrid[iz][ir]));
      }
      if (mode === 'current') {
        var iz2 = clamp(Math.floor(zFrac * f2d.NZ), 0, f2d.NZ - 1);
        var ir2 = clamp(Math.floor(((f2d.priR0 + rFrac * (f2d.priR1 - f2d.priR0)) / core.hw) * f2d.NR), 0, f2d.NR - 1);
        var pR = f2d.maxPdens > 1e-4 ? (f2d.pDens[iz2][ir2] / f2d.maxPdens) : 0;
        return fieldColorRgb(clamp((isSecLayer ? 0.25 : 0.36) + 0.64 * pR, 0, 1));
      }
      return isSecLayer ? T.secCu : T.priCu;
    }

    var wType = params.wireTypePri;
    if (wType === 'pcb') {
      // Crisp stacked horizontal PCB planar layers (FR4 substrate + copper discs)
      var nPcb = clamp(wPri.layers, 2, 8);
      var pitchP = wHeight / nPcb;
      for (var pi = 0; pi < nPcb; pi++) {
        var py = wy0 + (pi + 0.5) * pitchP;
        var pCol = colorAt(0.4, (pi + 0.5) / nPcb, false);
        if (core.isRoundCenter) {
          addSmoothShellY(faces, 0, py - pitchP * 0.34, py + pitchP * 0.34, 0, rOutMax, rIn, 28, wStartAng, wEndAng, mode === 'cad' ? T.pcbSub : pCol, windAlpha, true);
          addSmoothShellY(faces, 0, py - pitchP * 0.14, py + pitchP * 0.14, 0, rOutMax + 0.015, rIn - 0.005, 28, wStartAng, wEndAng, pCol, windAlpha, true);
        } else {
          var rxO = cRad + hw * 0.90, rzO = cDepth + hw * 0.85;
          var rxI = cRad + rStand, rzI = cDepth + rStand;
          addRoundedRectCoilY(faces, py - pitchP * 0.30, py + pitchP * 0.30, rxO, rzO, rxI, rzI, cutaway, pCol, windAlpha);
        }
      }
      return;
    }

    if ((wType === 'round' || wType === 'litz') && core.isRoundCenter) {
      // Realistic wound tubular wire turns stacked cleanly along the bobbin!
      var nLayersVis = isTr ? 2 : clamp(wPri.layers, 1, 3);
      var turnsVis = clamp(Math.min(wPri.turnsPerLayer || wPri.turns, 9), 3, 9);
      var rWire = Math.min((wHeight / turnsVis) * 0.45, ((rOutMax - rIn) / Math.max(nLayersVis, 1)) * 0.48);
      rWire = clamp(rWire, 0.022, 0.095);

      for (var ly = 0; ly < nLayersVis; ly++) {
        var isSecL = isTr && ly === nLayersVis - 1;
        var rLay = rIn + rWire + ly * ((rOutMax - rIn - 2 * rWire) / Math.max(nLayersVis - 1, 1));
        if (nLayersVis === 1) rLay = 0.5 * (rIn + rOutMax);
        for (var ti = 0; ti < turnsVis; ti++) {
          var zFrac = (ti + 0.5) / turnsVis;
          var yTurn = wy0 + zFrac * wHeight;
          var cTurn = colorAt(ly / Math.max(nLayersVis, 1), zFrac, isSecL);
          addWireTurnTorusY(faces, yTurn, rLay, rWire, 26, 6, wStartAng, wEndAng, cTurn, windAlpha);
        }
      }
      return;
    }

    // Continuous smooth concentric copper shells (flat wire / foil / rectangular EE / Planar)
    var nRadLayers = isTr ? (params.interleave === 'PSP' ? 3 : (params.interleave === 'PSPSP' ? 4 : 2)) : clamp(wPri.layers, 1, 3);
    var drLay = (rOutMax - rIn) / nRadLayers;
    var gapIns = Math.min(drLay * 0.14, 0.016);

    for (var rl = 0; rl < nRadLayers; rl++) {
      var isSecLayer = false;
      if (isTr) {
        if (params.interleave === 'PS') isSecLayer = (rl >= 1);
        else if (params.interleave === 'PSP') isSecLayer = (rl === 1);
        else isSecLayer = (rl % 2 === 1);
      }
      var r0 = rIn + rl * drLay;
      var r1 = rIn + (rl + 1) * drLay - gapIns;
      var colLay = colorAt((rl + 0.5) / nRadLayers, 0.5, isSecLayer);

      if (core.isRoundCenter) {
        // Single continuous smooth cylinder per concentric layer (no horizontal brick gaps!)
        addSmoothShellY(faces, 0, wy0, wy1, 0, r1, r0, 32, wStartAng, wEndAng, colLay, windAlpha, true);
      } else {
        var dr0 = r0 - cRad, dr1 = r1 - cRad;
        addRoundedRectCoilY(faces, wy0, wy1, cRad + dr1, cDepth + dr1, cRad + dr0, cDepth + dr0, cutaway, colLay, windAlpha);
      }
    }
  }

  // Main 3D Magnetic Core + Smooth Winding + Imported Mesh + Field/Current/Thermal Renderer
  function render3DView(canvas, sol, params, viewState) {
    var setup = setupCanvas(canvas, 380);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();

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

    // Reference floor grid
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

    var coreAlpha = mode === 'flux' ? 0.46 : (mode === 'current' ? 0.40 : 0.95);
    var windAlpha = mode === 'flux' ? 0.58 : 0.96;
    var faces = [];

    if (useMesh) {
      // Render real imported STL/OBJ triangle mesh with cutaway clipping + physical coloring!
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
      // Overlay smooth windings around the imported core's calibrated center window!
      if (core.shape !== 'TOROID') {
        addRealistic3DWindings(faces, core, sol, params, s, bw, hw, cRad, cDepth, cutaway, mode, windAlpha, T, tempNorm);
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
        Math.min(Math.max(params.turnsPri * 2, 8), 20),
        coreAlpha
      );
    } else {
      // Parametric E-family: PQ / EE / ETD / RM / PLANAR
      var cutD = D * (1 - 0.48 * cutaway);
      var zShift = -0.24 * D * cutaway;

      addBox(faces, 0, bw * 0.5 + yokeH * 0.5, zShift, L, yokeH, cutD, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.10)', false);
      addBox(faces, 0, -bw * 0.5 - yokeH * 0.5, zShift, L, yokeH, cutD, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.10)', false);

      var xOut = L * 0.5 - outLegW * 0.5;
      var legDepth = core.shape === 'PQ' ? cutD * 0.82 : (core.shape === 'RM' ? cutD * 0.72 : cutD);
      addBox(faces, -xOut, 0, zShift, outLegW, bw, legDepth, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.08)', false);
      addBox(faces, xOut, 0, zShift, outLegW, bw, legDepth, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.08)', false);
      if (core.shape === 'RM' && cutaway < 0.6) {
        addBox(faces, 0, 0, -D * 0.46, L * 0.62, bw, outLegW * 0.75, coreOuterCol, coreAlpha * 0.9, 'rgba(255,255,255,0.08)', false);
      }

      // Smooth center post divided into (nGaps + 1) pillars separated by visible air-gap spacers
      var hasGap = !mag.isDistPowder && mag.gapTotalMm > 0.02;
      var nGaps = hasGap ? mag.nGaps : 0;
      var visGapH = hasGap ? clamp(mag.gapSubMm * s * 1.45, 0.026, bw * 0.14 / Math.max(nGaps, 1)) : 0;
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

      // Smooth, realistic windings (wire rings / concentric copper foil / PCB slabs)
      addRealistic3DWindings(faces, core, sol, params, s, bw, hw, cRad, cDepth, cutaway, mode, windAlpha, T, tempNorm);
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
      ctx.fillStyle = pf.fill;
      ctx.fill();
      if (pf.stroke) {
        ctx.strokeStyle = pf.stroke;
        ctx.lineWidth = 0.85;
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
          ctx.strokeStyle = mode === 'flux' ? '#38bdf8' : 'rgba(56,189,248,0.42)';
          ctx.lineWidth = mode === 'flux' ? 2.2 : 1.2;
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

    // --- 3D Helical Current Flow Particles ---
    if (mode === 'current' && core.shape !== 'TOROID') {
      var rCurP = cRad + hw * 0.38;
      var nHelix = 5;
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

    // --- HUD Top-Left Info Overlay ---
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
    ctx.fillText(
      core.outerL.toFixed(1) + '×' + core.outerW.toFixed(1) + '×' + core.outerH.toFixed(1) + 'mm · ' + gapSummary +
      ' · Bsat(' + th.tCoreCenter.toFixed(0) + '°C)=' + (mag.bsat * 1e3).toFixed(0) + 'mT',
      12, 28
    );

    ctx.fillStyle = T.text;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText('拖拽旋转 3D · 滚轮缩放 · 剖切滑块查看内部绕组与分段气隙', 12, H - 8);
  }

  // Upgraded 2D Core Window Cross-Section with Crisp Conductor Turns, Layer Boundaries & Window Utilization Gauge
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
    var mode = mapMode || 'H';

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bgBot;
    ctx.fillRect(0, 0, W, H);

    var pad = { left: 46, right: 62, top: 56, bottom: 52 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    var legW = Math.max(pw * 0.14, 24);
    var outW = Math.max(pw * 0.11, 18);
    var yokeH = Math.max(ph * 0.10, 16);
    var winX = pad.left + legW;
    var winW = Math.max(pw - legW - outW, 70);
    var winY = pad.top + yokeH;
    var winH = Math.max(ph - 2 * yokeH, 70);

    // 1. Core frame (top/bottom yoke, center post, outer leg)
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

    // 2. Render semi-transparent 2D physical field heatmap across the window
    var NR = f2d.NR, NZ = f2d.NZ;
    var cw = winW / NR, ch = winH / NZ;
    var tSpan = Math.max(th.tHotspot - th.tAmb, 5);

    for (var iz = 0; iz < NZ; iz++) {
      var yCell = winY + winH - (iz + 1) * ch;
      for (var ir = 0; ir < NR; ir++) {
        var xCell = winX + ir * cw;
        var norm;
        if (mode === 'T') {
          norm = (th.Tgrid[iz][ir] - th.tAmb) / tSpan;
          ctx.fillStyle = rgbStr(thermalColorRgb(norm), 1, 0.72);
        } else if (mode === 'P') {
          norm = f2d.maxPdens > 1e-5 ? Math.pow(f2d.pDens[iz][ir] / f2d.maxPdens, 0.55) : 0;
          ctx.fillStyle = f2d.cellType[iz][ir] === 0
            ? (T.isLight ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.72)')
            : rgbStr(thermalColorRgb(norm), 1, 0.78);
        } else {
          norm = Math.pow(f2d.Hmag[iz][ir] / Math.max(f2d.maxH, 1), 0.58);
          ctx.fillStyle = rgbStr(fieldColorRgb(norm), 1, 0.68);
        }
        ctx.fillRect(xCell, yCell, cw + 0.6, ch + 0.6);
      }
    }

    // 3. Draw Bobbin flange & inner tube + diagonal hatched air-gap standoff clearance zone
    var standPx = clamp(((params.gapStandoffMm || 1.5) / core.hw) * winW, 6, winW * 0.45);
    var bobThick = Math.max(winH * 0.035, 5);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.fillRect(winX, winY, winW, bobThick); // top bobbin wall
    ctx.fillRect(winX, winY + winH - bobThick, winW, bobThick); // bottom bobbin wall
    ctx.fillRect(winX, winY, Math.min(standPx * 0.35, 4), winH); // bobbin center tube

    // Diagonal hatch inside standoff gap clearance zone
    ctx.save();
    ctx.beginPath();
    ctx.rect(winX, winY + bobThick, standPx, winH - 2 * bobThick);
    ctx.clip();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.32)';
    ctx.lineWidth = 1;
    for (var sh = -winH; sh < winH + standPx; sh += 8) {
      ctx.beginPath();
      ctx.moveTo(winX, winY + sh);
      ctx.lineTo(winX + standPx, winY + sh + standPx);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Draw EVERY INDIVIDUAL CONDUCTOR TURN & LAYER TO TRUE MILLIMETER SCALE!
    var usableY = winY + bobThick + 2;
    var usableH = Math.max(winH - 2 * bobThick - 4, 24);
    var pxPerMmX = winW / Math.max(core.hw, 1);
    var pxPerMmY = usableH / Math.max(core.bw - 1.4, 2);

    function drawWindingBlock(wind, rStartMm, strokeHex, fillRgba, tag) {
      var nLayers = Math.max(wind.layers, 1);
      var tpl = Math.max(wind.turnsPerLayer || Math.ceil(wind.turns / nLayers), 1);
      var layerStepMm = wind.fillHeightMm / nLayers;
      var envW = Math.min(wind.fillHeightMm * pxPerMmX, winW - (rStartMm * pxPerMmX) + 12);
      var x0 = winX + rStartMm * pxPerMmX;

      // Outer crisp bounding envelope of this winding
      ctx.save();
      ctx.beginPath();
      ctx.rect(winX, usableY - 1, winW + 8, usableH + 2);
      ctx.clip();

      ctx.fillStyle = fillRgba;
      ctx.fillRect(x0, usableY, Math.max(envW, 4), usableH);

      var drawnTurns = 0;
      var maxVisLayers = Math.min(nLayers, 14);
      var maxVisTpl = Math.min(tpl, 18);
      for (var ly = 0; ly < maxVisLayers; ly++) {
        var rLayMm = rStartMm + (ly + 0.5) * (wind.fillHeightMm / maxVisLayers);
        var cxL = winX + rLayMm * pxPerMmX;
        var cellW = Math.max((layerStepMm * 0.80) * pxPerMmX, 2.5);
        var cellH = Math.max((usableH / maxVisTpl) * 0.84, 3);

        for (var ti = 0; ti < maxVisTpl; ti++) {
          if (drawnTurns >= wind.turns * wind.nPar && maxVisLayers === nLayers && maxVisTpl === tpl) break;
          drawnTurns++;
          var cyT = usableY + ((ti + 0.5) / maxVisTpl) * usableH;

          if (wind.wireType === 'round' || wind.wireType === 'litz') {
            var rad = Math.max(Math.min(cellW, cellH) * 0.46, 2.2);
            ctx.fillStyle = fillRgba;
            ctx.beginPath();
            ctx.arc(cxL, cyT, rad, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = strokeHex;
            ctx.lineWidth = 1.45;
            ctx.stroke();
            if (wind.wireType === 'litz' && rad >= 4.5) {
              // Subtle multi-strand dots inside Litz bundle
              ctx.fillStyle = strokeHex;
              for (var sd = 0; sd < 5; sd++) {
                var angS = (Math.PI * 2 * sd) / 5;
                ctx.beginPath();
                ctx.arc(cxL + Math.cos(angS) * rad * 0.45, cyT + Math.sin(angS) * rad * 0.45, 0.9, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          } else {
            // Flat / Foil / PCB crisp rectangular conductor bar
            var rx = cxL - cellW * 0.5;
            var ry = cyT - cellH * 0.5;
            ctx.fillStyle = fillRgba;
            ctx.fillRect(rx, ry, cellW, cellH);
            ctx.strokeStyle = strokeHex;
            ctx.lineWidth = 1.35;
            ctx.strokeRect(rx, ry, cellW, cellH);
          }
        }
      }

      // Razor-sharp winding group border
      ctx.strokeStyle = strokeHex;
      ctx.lineWidth = 2.0;
      ctx.strokeRect(x0, usableY, Math.max(envW, 4), usableH);

      // Floating tag ("原边 P" or "副边 S")
      if (tag && envW >= 18) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(x0 + 3, usableY + 3, Math.min(envW - 6, 46), 15);
        ctx.fillStyle = strokeHex;
        ctx.font = '700 10px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(tag, x0 + 6, usableY + 10.5);
      }
      ctx.restore();
      return rStartMm + wind.fillHeightMm;
    }

    var rCursor = params.gapStandoffMm || 1.5;
    if (!isTr) {
      rCursor = drawWindingBlock(wPri, rCursor, '#fb923c', 'rgba(251, 146, 60, 0.24)', '绕组 N=' + wPri.turns);
    } else if (params.interleave === 'PSP' && wSec) {
      var halfPri = JSON.parse(JSON.stringify(wPri));
      halfPri.fillHeightMm = wPri.fillHeightMm * 0.5;
      halfPri.layers = Math.max(1, Math.ceil(wPri.layers * 0.5));
      rCursor = drawWindingBlock(halfPri, rCursor, '#fb923c', 'rgba(251, 146, 60, 0.24)', 'P1');
      rCursor += 0.25;
      rCursor = drawWindingBlock(wSec, rCursor, '#2dd4bf', 'rgba(45, 212, 191, 0.24)', 'S');
      rCursor += 0.25;
      rCursor = drawWindingBlock(halfPri, rCursor, '#fb923c', 'rgba(251, 146, 60, 0.24)', 'P2');
    } else {
      rCursor = drawWindingBlock(wPri, rCursor, '#fb923c', 'rgba(251, 146, 60, 0.24)', '原边 P');
      if (wSec) {
        rCursor += 0.3;
        rCursor = drawWindingBlock(wSec, rCursor, '#2dd4bf', 'rgba(45, 212, 191, 0.24)', '副边 S');
      }
    }

    // Highlight remaining empty window margin (or red overflow warning if winding > hw!)
    var usedPx = Math.min(rCursor * pxPerMmX, winW);
    var remainMm = core.hw - rCursor;
    if (remainMm > 0.3) {
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(winX + usedPx + 2, winY + winH * 0.5);
      ctx.lineTo(winX + winW - 2, winY + winH * 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      if (winW - usedPx > 34) {
        ctx.fillStyle = '#34d399';
        ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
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

    // Outer crisp window frame outline
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(winX, winY, winW, winH);

    // 5. Hotspot crosshair
    var hx = winX + ((f2d.hotspotR + 0.5) / NR) * winW;
    var hy = winY + winH - ((f2d.hotspotZ + 0.5) / NZ) * winH;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
    ctx.moveTo(hx - 9, hy); ctx.lineTo(hx + 9, hy);
    ctx.moveTo(hx, hy - 9); ctx.lineTo(hx, hy + 9);
    ctx.stroke();

    // 6. Crisp Header & Dedicated Visual Window Utilization Bar!
    ctx.fillStyle = T.textStrong;
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    var titleTxt = mode === 'H'
      ? '2D 窗口绕组排布 & |H(r,z)| 磁场剖面'
      : (mode === 'T' ? '2D 窗口绕组排布 & 内部温度场 T(r,z)' : '2D 窗口绕组排布 & 气隙涡流热源');
    ctx.fillText(titleTxt, 12, 8);

    // Visual Window Fill Bar directly under title
    var barX = 12, barY = 26, barW = W - 24, barH = 16;
    var kuPct = sol.ku * 100;
    var envPct = Math.min((rCursor / Math.max(core.hw, 1)) * 100, 130);
    ctx.fillStyle = T.isLight ? '#cbd5e1' : '#1e293b';
    ctx.fillRect(barX, barY, barW, barH);
    // Envelope fill bar (translucent)
    ctx.fillStyle = remainMm < 0 ? 'rgba(239, 68, 68, 0.45)' : 'rgba(56, 189, 248, 0.30)';
    ctx.fillRect(barX, barY, Math.min(envPct / 100, 1) * barW, barH);
    // Pure copper Ku bar (solid)
    ctx.fillStyle = sol.fillWarn ? '#ef4444' : (kuPct > 40 ? '#f59e0b' : '#10b981');
    ctx.fillRect(barX, barY, Math.min(kuPct / 100, 1) * barW, barH);
    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.strokeRect(barX, barY, barW, barH);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(
      '铜填充 Ku=' + kuPct.toFixed(1) + '% (' + (wPri.totalCuAreaMm2 + (wSec ? wSec.totalCuAreaMm2 : 0)).toFixed(1) + '/' + core.aw.toFixed(0) + 'mm²) · 径向占窗 ' + envPct.toFixed(0) + '%',
      barX + 6, barY + barH * 0.5
    );

    // Core labels
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('中柱', pad.left + legW * 0.5, winY + 13);
    ctx.fillText('外柱', winX + winW + outW * 0.5, winY + 13);

    // Millimeter ruler ticks along bottom radial axis (0 .. hw mm)
    ctx.fillStyle = T.text;
    ctx.font = '9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (var rt = 0; rt <= 4; rt++) {
      var rxTick = winX + (winW * rt) / 4;
      ctx.fillText(((core.hw * rt) / 4).toFixed(1), rxTick, winY + winH + yokeH + 4);
    }
    ctx.textAlign = 'left';
    ctx.fillText('r (mm) · 避让=' + (params.gapStandoffMm || 1.5).toFixed(1) + 'mm · 窗高 bw=' + core.bw.toFixed(1) + 'mm · ⊕ 热点', pad.left, H - 15);

    // Right colorbar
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

  DABCyclo.Mag3D = {
    render3DView: render3DView,
    renderWindowCrossSection: renderWindowCrossSection
  };
})(window);
