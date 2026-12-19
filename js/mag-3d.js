(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // Scientific Inferno/Ironbow thermal colormap (t in [0, 1]) -> [r, g, b]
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

  // Magnetic field |H| / |B| colormap (deep indigo -> cyan -> emerald -> yellow -> magenta-red)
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

  function rgbStr(rgb, shade, alpha) {
    var s = shade !== undefined ? shade : 1;
    var r = clamp(Math.round(rgb[0] * s), 0, 255);
    var g = clamp(Math.round(rgb[1] * s), 0, 255);
    var b = clamp(Math.round(rgb[2] * s), 0, 255);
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
      coreBase: isLight ? [74, 86, 104] : [78, 92, 114],
      priCu: [224, 134, 58],
      secCu: [52, 184, 168],
      gapSpacer: [56, 189, 248]
    };
  }

  function setupCanvas(canvas, minH) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 320);
    var h = Math.max(rect.height, minH || 340);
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

  // 3D math & camera projection
  function makeCamera(yaw, pitch, zoom, W, H, scalePx) {
    var cy = Math.cos(yaw), sy = Math.sin(yaw);
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    var dist = 5.4 / clamp(zoom || 1.0, 0.45, 2.4);
    var fov = Math.min(W, H) * 0.92 * (scalePx || 1.0);
    var cx = W * 0.47;
    var cy2 = H * 0.52;

    function transform(p) {
      // p = [x, y, z] where y is vertical up (axial)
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

  // Emit 3D box faces into faceList
  function addBox(faces, cx, cy, cz, sx, sy, sz, colorRgb, alpha, strokeCol) {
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
        stroke: strokeCol || null
      });
    }
  }

  // Emit 3D cylinder (or partial arc for cutaway!) along Y axis
  function addCylinderY(faces, cx, y0, y1, cz, rOuter, rInner, segs, startAng, endAng, colorRgb, alpha, strokeCol) {
    var n = Math.max(segs || 18, 6);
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
      faces.push({ pts: [ob0, ob1, ot1, ot0], rgb: colorRgb, alpha: alpha, stroke: strokeCol });

      if (rInner > 0.001) {
        var ib0 = [cx + rInner * c0, y0, cz + rInner * s0];
        var ib1 = [cx + rInner * c1, y0, cz + rInner * s1];
        var it1 = [cx + rInner * c1, y1, cz + rInner * s1];
        var it0 = [cx + rInner * c0, y1, cz + rInner * s0];
        // Inner wall, top cap, bottom cap
        faces.push({ pts: [ib1, ib0, it0, it1], rgb: colorRgb, alpha: alpha, stroke: null });
        faces.push({ pts: [ot0, ot1, it1, it0], rgb: colorRgb, alpha: alpha, stroke: null });
        faces.push({ pts: [ib0, ib1, ob1, ob0], rgb: colorRgb, alpha: alpha, stroke: null });
      } else {
        // Solid cylinder caps
        faces.push({ pts: [[cx, y1, cz], ot0, ot1], rgb: colorRgb, alpha: alpha, stroke: null });
        faces.push({ pts: [[cx, y0, cz], ob1, ob0], rgb: colorRgb, alpha: alpha, stroke: null });
      }
    }

    // Cutaway end-caps if sliced open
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
        rgb: colorRgb, alpha: Math.min(1, alpha + 0.12), stroke: 'rgba(255,255,255,0.28)'
      });
      faces.push({
        pts: [
          [cx + rOuter * ca1, y0, cz + rOuter * sa1],
          [cx + rInner * ca1, y0, cz + rInner * sa1],
          [cx + rInner * ca1, y1, cz + rInner * sa1],
          [cx + rOuter * ca1, y1, cz + rOuter * sa1]
        ],
        rgb: colorRgb, alpha: Math.min(1, alpha + 0.12), stroke: 'rgba(255,255,255,0.28)'
      });
    }
  }

  // Emit 3D Toroid ring + wrapped radial windings
  function addToroidMesh(faces, Rmaj, rTube, cutawayFrac, coreColorFn, cuColorFn, nTurnsVis, alphaCore) {
    var segMaj = 28;
    var segMin = 10;
    var maxAng = Math.PI * 2 * (1 - 0.42 * cutawayFrac);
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
        faces.push({
          pts: [pt(a0, b0), pt(a1, b0), pt(a1, b1), pt(a0, b1)],
          rgb: col, alpha: alphaCore, stroke: null
        });
      }
    }

    // Radial copper turns wrapped around torus
    var turns = clamp(nTurnsVis || 12, 6, 22);
    var rWire = rTube * 1.18;
    var wThick = 0.045;
    for (var ti = 0; ti < turns; ti++) {
      var ang = (maxAng * (ti + 0.5)) / turns;
      var cuCol = cuColorFn(ti / turns);
      var ca = Math.cos(ang), sa = Math.sin(ang);
      var ca2 = Math.cos(ang + wThick), sa2 = Math.sin(ang + wThick);
      for (var sj = 0; sj < 8; sj++) {
        var phi0 = (Math.PI * 2 * sj) / 8;
        var phi1 = (Math.PI * 2 * (sj + 1)) / 8;
        function wpt(c, s, ph) {
          var r = Rmaj + rWire * Math.cos(ph);
          return [r * c, rWire * Math.sin(ph), r * s];
        }
        faces.push({
          pts: [wpt(ca, sa, phi0), wpt(ca2, sa2, phi0), wpt(ca2, sa2, phi1), wpt(ca, sa, phi1)],
          rgb: cuCol, alpha: 0.94, stroke: 'rgba(0,0,0,0.22)'
        });
      }
    }
  }

  // Main 3D Magnetic Core + Winding + Field/Current/Thermal Renderer
  function render3DView(canvas, sol, params, viewState) {
    var setup = setupCanvas(canvas, 370);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();

    var core = sol.core;
    var mag = sol.magCkt;
    var th = sol.thermal;
    var f2d = sol.field2D;
    var isTr = params.compType === 'transformer';

    var mode = (viewState && viewState.mode) || 'thermal'; // 'thermal' | 'flux' | 'current' | 'cad'
    var cutaway = clamp(viewState && typeof viewState.cutaway === 'number' ? viewState.cutaway : 0.45, 0, 1);
    var yaw = (viewState && typeof viewState.yaw === 'number') ? viewState.yaw : 0.58;
    var pitch = (viewState && typeof viewState.pitch === 'number') ? viewState.pitch : 0.36;
    var zoom = (viewState && viewState.zoom) || 1.05;
    var animT = (viewState && viewState.animT) || 0;

    // Background gradient
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, T.bgTop);
    bg.addColorStop(1, T.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Normalized dimensions (largest outer dimension = 2.0 units)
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

    // Subtle 3D reference floor grid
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

    // Color mapping helpers based on active overlay mode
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
    var windInnerCol = mode === 'thermal'
      ? thermalColorRgb(tempNorm(th.tWindInner))
      : (mode === 'current' ? fieldColorRgb(clamp(sol.cuPri.jRms / 8.5, 0.25, 1.0)) : T.priCu);
    var windOuterCol = mode === 'thermal'
      ? thermalColorRgb(tempNorm(th.tWindOuter))
      : (mode === 'current' ? fieldColorRgb(clamp(sol.cuPri.jRms / 11.0, 0.18, 0.85)) : T.priCu);
    var windSecCol = mode === 'thermal'
      ? thermalColorRgb(tempNorm(th.tSecAvg))
      : (mode === 'current' ? fieldColorRgb(clamp((sol.cuSec ? sol.cuSec.jRms : 4) / 8.5, 0.22, 0.95)) : T.secCu);

    var coreAlpha = mode === 'flux' ? 0.48 : (mode === 'current' ? 0.42 : 0.95);
    var windAlpha = mode === 'flux' ? 0.56 : 0.94;
    var faces = [];

    if (core.shape === 'TOROID') {
      var Rmaj = (core.outerL * 0.36) * s;
      var rTube = (core.centerDim * 0.48) * s;
      addToroidMesh(
        faces, Rmaj, rTube, cutaway,
        function () { return coreCenterCol; },
        function (u) { return mode === 'thermal' ? thermalColorRgb(tempNorm(th.tWindInner - 4 * Math.sin(u * Math.PI))) : windInnerCol; },
        Math.min(Math.max(params.turnsPri * 2, 8), 20),
        coreAlpha
      );
    } else {
      // --- E-family: PQ / EE / ETD / RM / PLANAR ---
      // Cutaway slices front (+z) of top/bottom yoke and front winding arc
      var cutD = D * (1 - 0.48 * cutaway);
      var zShift = -0.24 * D * cutaway;

      // Top & bottom yokes
      addBox(faces, 0, bw * 0.5 + yokeH * 0.5, zShift, L, yokeH, cutD, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.10)');
      addBox(faces, 0, -bw * 0.5 - yokeH * 0.5, zShift, L, yokeH, cutD, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.10)');

      // Left & right outer legs (with optional outer-leg gaps if gapLocation === 'all')
      var xOut = L * 0.5 - outLegW * 0.5;
      var legDepth = core.shape === 'PQ' ? cutD * 0.82 : (core.shape === 'RM' ? cutD * 0.72 : cutD);
      addBox(faces, -xOut, 0, zShift, outLegW, bw, legDepth, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.08)');
      addBox(faces, xOut, 0, zShift, outLegW, bw, legDepth, coreOuterCol, coreAlpha, 'rgba(255,255,255,0.08)');
      if (core.shape === 'RM' && cutaway < 0.6) {
        // RM rear shielding back-wall
        addBox(faces, 0, 0, -D * 0.46, L * 0.62, bw, outLegW * 0.75, coreOuterCol, coreAlpha * 0.9, 'rgba(255,255,255,0.08)');
      }

      // Center post sliced into (nGaps + 1) physical ferrite pillars separated by visible air-gap spacers!
      var hasGap = !mag.isDistPowder && mag.gapTotalMm > 0.02;
      var nGaps = hasGap ? mag.nGaps : 0;
      var visGapH = hasGap ? clamp(mag.gapSubMm * s * 1.45, 0.028, bw * 0.14 / Math.max(nGaps, 1)) : 0;
      var totalVisGap = visGapH * nGaps;
      var segCount = nGaps + 1;
      var segH = (bw - totalVisGap) / segCount;

      var yCur = -bw * 0.5;
      for (var sg = 0; sg < segCount; sg++) {
        var yNext = yCur + segH;
        if (core.isRoundCenter) {
          addCylinderY(faces, 0, yCur, yNext, 0, cRad, 0, 16, 0, Math.PI * 2, coreCenterCol, Math.min(1, coreAlpha + 0.06), 'rgba(255,255,255,0.08)');
        } else {
          addBox(faces, 0, 0.5 * (yCur + yNext), 0, cRad * 2, segH, Math.min(cDepth * 2, D * 0.96), coreCenterCol, Math.min(1, coreAlpha + 0.06), 'rgba(255,255,255,0.08)');
        }
        yCur = yNext;
        if (sg < nGaps) {
          // Glowing air-gap ceramic spacer disk
          var gapCol = mode === 'flux' ? [250, 204, 21] : T.gapSpacer;
          if (core.isRoundCenter) {
            addCylinderY(faces, 0, yCur, yCur + visGapH, 0, cRad * 0.96, 0, 14, 0, Math.PI * 2, gapCol, 0.85, null);
          } else {
            addBox(faces, 0, yCur + visGapH * 0.5, 0, cRad * 1.92, visGapH, Math.min(cDepth * 1.9, D * 0.92), gapCol, 0.85, null);
          }
          yCur += visGapH;
        }
      }

      // 3D Windings around center post (sliced open when cutaway > 0 to reveal inner layers & gap!)
      var rInnerStart = cRad + clamp((params.gapStandoffMm || 1.5) * s, 0.04, hw * 0.35);
      var rMaxWind = cRad + hw * 0.92;
      var rSpan = Math.max(rMaxWind - rInnerStart, 0.08);
      var wStartAng = cutaway > 0.05 ? (0.42 * Math.PI * cutaway) : 0;
      var wEndAng = cutaway > 0.05 ? (Math.PI * 2 - 0.52 * Math.PI * cutaway) : (Math.PI * 2);
      var wy0 = -bw * 0.45;
      var wy1 = bw * 0.45;

      // Subdivide winding into axial bands so thermal/eddy hotspots near the air gap glow vividly in 3D!
      var nBands = 6;
      var bandH = (wy1 - wy0) / nBands;
      var rMid = isTr ? (rInnerStart + rSpan * 0.48) : (rInnerStart + rSpan * 0.50);

      for (var bi = 0; bi < nBands; bi++) {
        var by0 = wy0 + bi * bandH + 0.008;
        var by1 = wy0 + (bi + 1) * bandH - 0.008;
        var izSample = clamp(Math.floor(((bi + 0.5) / nBands) * f2d.NZ), 0, f2d.NZ - 1);
        var irIn = clamp(Math.floor(((f2d.priR0 + 0.25 * (f2d.priR1 - f2d.priR0)) / core.hw) * f2d.NR), 0, f2d.NR - 1);
        var irOut = clamp(Math.floor(((f2d.priR0 + 0.78 * (f2d.priR1 - f2d.priR0)) / core.hw) * f2d.NR), 0, f2d.NR - 1);

        var colIn = windInnerCol;
        var colOut = isTr ? windSecCol : windOuterCol;
        if (mode === 'thermal') {
          colIn = thermalColorRgb(tempNorm(th.Tgrid[izSample][irIn]));
          colOut = thermalColorRgb(tempNorm(isTr ? th.tSecAvg : th.Tgrid[izSample][irOut]));
        } else if (mode === 'current') {
          var pRatio = f2d.maxPdens > 1e-4 ? (f2d.pDens[izSample][irIn] / f2d.maxPdens) : 0;
          colIn = fieldColorRgb(clamp(0.32 + 0.68 * pRatio, 0, 1));
        }

        if (core.shape === 'PLANAR') {
          // Flat rectangular-ish winding wrap for Planar E
          var pR1 = rInnerStart + rSpan * 0.48;
          addCylinderY(faces, 0, by0, by1, 0, pR1, rInnerStart, 12, wStartAng, wEndAng, colIn, windAlpha, 'rgba(0,0,0,0.18)');
          if (rMaxWind > pR1 + 0.03) {
            addCylinderY(faces, 0, by0, by1, 0, rMaxWind, pR1 + 0.015, 12, wStartAng, wEndAng, colOut, windAlpha, 'rgba(0,0,0,0.18)');
          }
        } else {
          addCylinderY(faces, 0, by0, by1, 0, rMid, rInnerStart, 18, wStartAng, wEndAng, colIn, windAlpha, 'rgba(0,0,0,0.16)');
          if (rMaxWind > rMid + 0.025) {
            addCylinderY(faces, 0, by0, by1, 0, rMaxWind, rMid + 0.018, 18, wStartAng, wEndAng, colOut, windAlpha, 'rgba(0,0,0,0.16)');
          }
        }
      }
    }

    // Painter's algorithm Z-sort + flat Lambert shading
    var lightDir = [0.46, 0.72, 0.52];
    var lLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]);
    lightDir = [lightDir[0] / lLen, lightDir[1] / lLen, lightDir[2] / lLen];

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
      // Face normal in view space for Lambert lighting
      var e1 = [tPts[1][0] - tPts[0][0], tPts[1][1] - tPts[0][1], tPts[1][2] - tPts[0][2]];
      var e2 = [tPts[2][0] - tPts[0][0], tPts[2][1] - tPts[0][1], tPts[2][2] - tPts[0][2]];
      var nx = e1[1] * e2[2] - e1[2] * e2[1];
      var ny = e1[2] * e2[0] - e1[0] * e2[2];
      var nz = e1[0] * e2[1] - e1[1] * e2[0];
      var nLen = Math.hypot(nx, ny, nz) || 1;
      var ndotl = Math.abs((nx * lightDir[0] + ny * lightDir[1] + nz * lightDir[2]) / nLen);
      var shade = 0.52 + 0.52 * ndotl;

      projectedFaces.push({
        pPts: pPts,
        zAvg: zSum / pts3.length,
        fill: rgbStr(f.rgb, shade, f.alpha),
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
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }

    // --- 3D Physical Overlays: Magnetic Flux Loops + Gap Fringing Arcs ---
    if (mode === 'flux' || mode === 'cad') {
      if (core.shape === 'TOROID') {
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
        // Moving flux beads inside toroid
        for (var fb = 0; fb < 8; fb++) {
          var aB = ((fb / 8) + animT * 0.45) * Math.PI * 2;
          var ptB = cam.project([Rt * Math.cos(aB), 0, Rt * Math.sin(aB)]);
          ctx.fillStyle = '#fde047';
          ctx.beginPath(); ctx.arc(ptB.x, ptB.y, 3.6, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        // Closed 3D flux loops through center post -> top yoke -> left/right outer legs -> bottom yoke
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
          ctx.strokeStyle = mode === 'flux' ? '#38bdf8' : 'rgba(56,189,248,0.45)';
          ctx.lineWidth = mode === 'flux' ? 2.2 : 1.3;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          for (var lp = 0; lp < loopPts.length; lp++) {
            var pp = cam.project(loopPts[lp]);
            if (lp === 0) ctx.moveTo(pp.x, pp.y); else ctx.lineTo(pp.x, pp.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          // Animated flux particles traveling along the magnetic circuit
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

        // Vivid 3D Air-Gap Fringing Flux Bulges around EVERY gap segment!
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

    // --- 3D Current Flow Overlay: Animated Helical Current Particles ---
    if (mode === 'current' && core.shape !== 'TOROID') {
      var rCurP = cRad + hw * 0.36;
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

      // Animated bright current carriers along primary helix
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

    // --- Thermal Hotspot 3D Callout Pin ---
    if (mode === 'thermal') {
      var hotPt3;
      if (core.shape === 'TOROID') {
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

      // Leader line + floating hotspot label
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
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('🔥 热点 Thot = ' + th.tHotspot.toFixed(1) + ' °C', lx + 7, ly - 6);
      ctx.fillStyle = T.textStrong;
      ctx.font = '10.5px system-ui, -apple-system, sans-serif';
      var shortLoc = th.hotspotName.length > 18 ? th.hotspotName.slice(0, 18) + '…' : th.hotspotName;
      ctx.fillText(shortLoc, lx + 7, ly + 10);
    }

    // --- Vertical Colorbar (Right edge) ---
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
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      var unitTitle = mode === 'thermal' ? '温度 °C' : (mode === 'flux' ? '磁密 mT' : 'J A/mm²');
      ctx.textAlign = 'center';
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
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(core.name + ' (' + core.shapeLabel + ') · ' + params.coreVendor + ' ' + params.coreGrade, 12, 10);
    ctx.fillStyle = T.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    var gapSummary = mag.isDistPowder
      ? '磁粉芯分布微气隙'
      : ('气隙 lg=' + mag.gapTotalMm.toFixed(2) + 'mm (' + mag.nGaps + '段×' + mag.gapSubMm.toFixed(2) + 'mm)');
    ctx.fillText(
      core.outerL.toFixed(1) + '×' + core.outerW.toFixed(1) + '×' + core.outerH.toFixed(1) + 'mm · ' + gapSummary +
      ' · Ptot=' + sol.pTot.toFixed(2) + 'W',
      12, 28
    );

    ctx.fillStyle = T.text;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText('鼠标左键拖拽旋转 3D 模型 · 滚轮缩放 · 拖动“剖切视图”查看内部气隙与热点', 12, H - 8);
  }

  // Synchronized 2D Core Window Cross-Section Heatmap (|H| / Temperature T / Eddy Loss Density)
  function renderWindowCrossSection(canvas, sol, params, mapMode) {
    var setup = setupCanvas(canvas, 370);
    if (!setup || !sol) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();
    var core = sol.core;
    var mag = sol.magCkt;
    var f2d = sol.field2D;
    var th = sol.thermal;
    var mode = mapMode || 'H'; // 'H' | 'T' | 'P'

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = T.bgBot;
    ctx.fillRect(0, 0, W, H);

    var pad = { left: 48, right: 64, top: 44, bottom: 38 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    // Draw center leg (left) + window (middle) + outer leg (right) + top/bottom yoke
    var legW = Math.max(pw * 0.16, 26);
    var outW = Math.max(pw * 0.12, 20);
    var yokeH = Math.max(ph * 0.12, 18);
    var winX = pad.left + legW;
    var winW = Math.max(pw - legW - outW, 60);
    var winY = pad.top + yokeH;
    var winH = Math.max(ph - 2 * yokeH, 60);

    // 1. Core frame (top yoke, bottom yoke, outer leg, center leg segments with gaps)
    var coreFill = mode === 'T'
      ? rgbStr(thermalColorRgb(clamp((th.tCoreOuter - th.tAmb) / Math.max(th.tHotspot - th.tAmb, 5), 0, 1)), 0.9, 1)
      : (T.isLight ? '#64748b' : '#334155');
    var centerFill = mode === 'T'
      ? rgbStr(thermalColorRgb(clamp((th.tCoreCenter - th.tAmb) / Math.max(th.tHotspot - th.tAmb, 5), 0, 1)), 0.95, 1)
      : (T.isLight ? '#475569' : '#3f4f68');

    ctx.fillStyle = coreFill;
    ctx.fillRect(pad.left, pad.top, pw, yokeH); // top yoke
    ctx.fillRect(pad.left, winY + winH, pw, yokeH); // bottom yoke
    ctx.fillRect(winX + winW, winY, outW, winH); // outer leg
    ctx.fillStyle = centerFill;
    ctx.fillRect(pad.left, winY, legW, winH); // center leg

    // Draw discrete air gaps cut into center leg
    var hasGap = !mag.isDistPowder && mag.gapTotalMm > 0.02;
    if (hasGap) {
      var gapPix = clamp((mag.gapSubMm / core.bw) * winH * 1.4, 4, 16);
      for (var g = 0; g < f2d.gapZs.length; g++) {
        var gy = winY + winH - (f2d.gapZs[g] / core.bw) * winH;
        ctx.fillStyle = mode === 'H' ? '#facc15' : '#38bdf8';
        ctx.fillRect(pad.left, gy - gapPix * 0.5, legW, gapPix);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.strokeRect(pad.left, gy - gapPix * 0.5, legW, gapPix);
      }
    }

    // 2. Render 2D finite-grid heatmap across window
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
          ctx.fillStyle = rgbStr(thermalColorRgb(norm), 1, 0.94);
        } else if (mode === 'P') {
          norm = f2d.maxPdens > 1e-5 ? Math.pow(f2d.pDens[iz][ir] / f2d.maxPdens, 0.55) : 0;
          ctx.fillStyle = f2d.cellType[iz][ir] === 0
            ? (T.isLight ? 'rgba(226,232,240,0.65)' : 'rgba(15,23,42,0.85)')
            : rgbStr(thermalColorRgb(norm), 1, 0.95);
        } else {
          norm = Math.pow(f2d.Hmag[iz][ir] / Math.max(f2d.maxH, 1), 0.58);
          ctx.fillStyle = rgbStr(fieldColorRgb(norm), 1, 0.92);
        }
        ctx.fillRect(xCell, yCell, cw + 0.6, ch + 0.6);
      }
    }

    // 3. Draw winding region outlines & conductor turns markers
    var pxPri0 = winX + (f2d.priR0 / core.hw) * winW;
    var pxPri1 = winX + (f2d.priR1 / core.hw) * winW;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(pxPri0, winY + 4, Math.max(pxPri1 - pxPri0, 4), winH - 8);

    if (params.compType === 'transformer' && f2d.secR1 > f2d.secR0) {
      var pxSec0 = winX + (f2d.secR0 / core.hw) * winW;
      var pxSec1 = winX + (f2d.secR1 / core.hw) * winW;
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(pxSec0, winY + 4, Math.max(pxSec1 - pxSec0, 4), winH - 8);
      ctx.setLineDash([]);
    }

    // 4. Standoff clearance callout arrow
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(winX, winY + winH + 14);
    ctx.lineTo(pxPri0, winY + winH + 14);
    ctx.stroke();

    // 5. Hotspot crosshair
    var hx = winX + ((f2d.hotspotR + 0.5) / NR) * winW;
    var hy = winY + winH - ((f2d.hotspotZ + 0.5) / NZ) * winH;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
    ctx.moveTo(hx - 9, hy); ctx.lineTo(hx + 9, hy);
    ctx.moveTo(hx, hy - 9); ctx.lineTo(hx, hy + 9);
    ctx.stroke();

    // Labels
    ctx.fillStyle = T.textStrong;
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    var titleTxt = mode === 'H'
      ? '2D 窗口磁场 |H(r,z)| 与气隙边缘扩散截面'
      : (mode === 'T' ? '2D 磁芯与绕组内部温度场 T(r,z) 剖面' : '2D 气隙边缘涡流热源密度 p_fringe(r,z)');
    ctx.fillText(titleTxt, 12, 10);

    ctx.fillStyle = T.text;
    ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('窗高 bw=' + core.bw + 'mm · 窗宽 hw=' + core.hw + 'mm · 避让=' + (params.gapStandoffMm || 1.5).toFixed(1) + 'mm', 12, 26);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('中心柱', pad.left + legW * 0.5, winY + 14);
    ctx.fillText('外柱', winX + winW + outW * 0.5, winY + 14);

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
    ctx.textAlign = 'left';
    var topStr = mode === 'T' ? th.tHotspot.toFixed(0) + '°C' : (mode === 'H' ? (f2d.maxH / 1e3).toFixed(1) + 'k' : f2d.maxPdens.toFixed(1));
    var botStr = mode === 'T' ? th.tAmb.toFixed(0) + '°C' : '0';
    ctx.fillText(topStr, cbX + cbW + 4, cbY + 5);
    ctx.fillText(botStr, cbX + cbW + 4, cbY + cbH - 4);
    ctx.textAlign = 'center';
    ctx.fillText(mode === 'T' ? '°C' : (mode === 'H' ? 'A/m' : 'W/cm³'), cbX + cbW * 0.5, cbY - 10);

    // Bottom axis note
    ctx.fillStyle = T.text;
    ctx.font = '10.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('避让 d=' + (params.gapStandoffMm || 1.5).toFixed(1) + 'mm · 实线框: 原边绕组' + (params.compType === 'transformer' ? ' · 虚线框: 副边' : '') + ' · ⊕ 峰值热点', pad.left, H - 11);
  }

  DABCyclo.Mag3D = {
    render3DView: render3DView,
    renderWindowCrossSection: renderWindowCrossSection
  };
})(window);
