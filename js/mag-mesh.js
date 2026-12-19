(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // Parse Binary or ASCII STL into flat array of triangles [[x0,y0,z0],[x1,y1,z1],[x2,y2,z2]]
  function parseSTLBuffer(buffer) {
    var bytes = new Uint8Array(buffer);
    if (bytes.length < 84) throw new Error('STL 文件过短或格式无效');

    var dv = new DataView(buffer);
    var triCountBin = dv.getUint32(80, true);
    var expectedBinSize = 84 + triCountBin * 50;
    var isBinary = (expectedBinSize === bytes.length) && triCountBin > 0 && triCountBin < 2000000;

    // Also check if header starts with "solid" and contains "facet normal" when not exact binary size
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
        // skip normal (12 bytes), read 3 vertices (36 bytes), skip attr (2 bytes)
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

  // Parse Wavefront OBJ text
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

  // Parse STEP (.stp/.step) CARTESIAN_POINT cloud to extract exact outer bounding box
  function parseSTEPText(text) {
    var re = /CARTESIAN_POINT\s*\([^,]*,\s*\(\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*,\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*,\s*([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*\)\s*\)/g;
    var pts = [];
    var m;
    while ((m = re.exec(text)) !== null) {
      var x = parseFloat(m[1]), y = parseFloat(m[2]), z = parseFloat(m[3]);
      if (isFinite(x) && isFinite(y) && isFinite(z)) pts.push([x, y, z]);
    }
    if (pts.length < 4) throw new Error('未能从 STEP 文件中提取到足够三维坐标点（请导出 STL/OBJ 获得完整 3D 网格）');
    return { format: 'STEP (包络尺寸提取)', triangles: [], points: pts };
  }

  function mapAxis(p, upAxis) {
    // Target coordinate convention: Y = center leg / vertical height, X = width, Z = depth
    if (upAxis === 'Z') return [p[0], p[2], -p[1]];
    if (upAxis === 'X') return [p[1], p[0], p[2]];
    return [p[0], p[1], p[2]];
  }

  // Process raw triangles/points with unit scale (mm/cm/m/inch) & upAxis -> normalized render mesh + core params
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

        // Signed volume contribution & triangle surface area (mm^3 & mm^2)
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

    // Decimate smoothly to <= 1200 triangles for 60 FPS interactive Canvas 3D rendering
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

    // Estimate magnetic core physical parameters from extracted 3D geometry (all user-calibratable!)
    var outerL = Math.max(dx, dz);
    var outerW = Math.min(dx, dz);
    var outerH = dy;
    var bboxVolMm3 = dx * dy * dz;
    var absVol = Math.abs(signedVol);
    var estVe = (absVol > bboxVolMm3 * 0.12 && absVol <= bboxVolMm3 * 1.05) ? absVol : (bboxVolMm3 * 0.48);
    var estSurfCm2 = surfArea > 100 ? (surfArea / 100) : (2 * (outerL * outerW + outerL * outerH + outerW * outerH) / 100);

    var estShape = 'PQ';
    if (outerH < 0.44 * outerL) estShape = 'PLANAR';
    else if (Math.abs(dx - dz) < 0.12 * outerL && absVol < bboxVolMm3 * 0.42) estShape = 'TOROID';
    else if (outerW < 0.58 * outerL) estShape = 'EE';

    var estCenterDim = clamp(outerL * 0.36, 4, outerW * 0.92);
    var estCenterDepth = (estShape === 'PQ' || estShape === 'ETD' || estShape === 'RM') ? estCenterDim : clamp(outerW * 0.92, 4, outerW);
    var estAe = (estShape === 'PQ' || estShape === 'ETD' || estShape === 'RM')
      ? (Math.PI * estCenterDim * estCenterDim / 4)
      : (estCenterDim * estCenterDepth);
    var estLe = clamp(estVe / Math.max(estAe, 10), outerH * 1.6, (outerL + outerH) * 2.2);
    var estBw = clamp(outerH * 0.65, 4, outerH - 2);
    var estHw = clamp((outerL - estCenterDim * 1.8) * 0.5, 3, outerL * 0.38);
    var estAw = estBw * estHw;
    var estMlt = (estShape === 'PQ' || estShape === 'ETD')
      ? (Math.PI * (estCenterDim + estHw))
      : (2 * (estCenterDim + estCenterDepth) + Math.PI * estHw);
    var estMassG = estVe * 4.8e-3;
    var baseName = String(fileName || 'Imported3D').replace(/\.[^.]+$/, '');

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
      estimatedCore: {
        name: baseName + ' (3D导入)',
        shape: estShape,
        outerL: Number(outerL.toFixed(1)),
        outerW: Number(outerW.toFixed(1)),
        outerH: Number(outerH.toFixed(1)),
        ae: Number(estAe.toFixed(1)),
        ve: Math.round(estVe),
        le: Number(estLe.toFixed(1)),
        aw: Number(estAw.toFixed(1)),
        bw: Number(estBw.toFixed(1)),
        hw: Number(estHw.toFixed(1)),
        mlt: Number(estMlt.toFixed(1)),
        centerDim: Number(estCenterDim.toFixed(1)),
        centerDepth: Number(estCenterDepth.toFixed(1)),
        surfaceCm2: Number(estSurfCm2.toFixed(1)),
        massG: Math.round(estMassG),
        unitCostCny: Number((4.0 + estMassG * 0.085).toFixed(1))
      }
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
        reject(new Error('支持格式: .STL (二进制/ASCII)、.OBJ、.STEP/.STP'));
      }
    });
  }

  // Re-apply unit scale or up-axis to an already loaded mesh without re-reading file
  function reorientMesh(processed, unitScale, upAxis) {
    if (!processed || !processed.rawRef) return processed;
    return buildProcessedMesh(processed.rawRef, processed.fileName, unitScale, upAxis);
  }

  DABCyclo.MagMesh = {
    parseFile: parseFile,
    parseSTLBuffer: parseSTLBuffer,
    parseOBJText: parseOBJText,
    parseSTEPText: parseSTEPText,
    buildProcessedMesh: buildProcessedMesh,
    reorientMesh: reorientMesh
  };
})(window);
