(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};
  var STATE_COLORS = {
    0: { cls: 'state-off', label: '关断阻断', color: '#475569' },
    1: { cls: 'state-fwd', label: '正向导通', color: '#10b981' },
    2: { cls: 'state-rev', label: '反向同步导通', color: '#06b6d4' },
    3: { cls: 'state-diode', label: '体二极管续流', color: '#f97316' },
    4: { cls: 'state-zero', label: '零流常通', color: '#15803d' }
  };

  var PHASE_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a855f7'];
  var svgEl = null;
  var onSelectSwitchCb = null;
  var selectedSwitch = null;
  var lastNPhases = 0;
  var dashOffset = 0;

  function el(tag, attrs, parent) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) {
          node.setAttribute(k, attrs[k]);
        }
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function txt(content, attrs, parent) {
    var t = el('text', attrs, parent);
    t.textContent = content;
    return t;
  }

  function createFlowSeg(parent, id, x1, y1, x2, y2, ax, ay) {
    el('line', {
      x1: x1, y1: y1, x2: x2, y2: y2,
      'class': 'bb-flow-wire',
      'id': 'bb-flow-' + id
    }, parent);
    if (ax !== null && ax !== undefined && ay !== null && ay !== undefined) {
      el('polygon', {
        points: '-6,-4.5 7,0 -6,4.5',
        'class': 'bb-flow-arrow hidden',
        'id': 'bb-arrow-' + id,
        'data-ax': ax,
        'data-ay': ay
      }, parent);
    }
  }

  // axis: 'H' (+ -> right), 'HL' (+ -> left), 'V' (+ -> down), 'VU' (+ -> up)
  function updateFlowSeg(id, current, refScale, axis, isDiode) {
    if (!svgEl) return;
    var wire = svgEl.querySelector('#bb-flow-' + id);
    var arrow = svgEl.querySelector('#bb-arrow-' + id);
    var mag = Math.abs(current);
    var active = mag >= 0.35;
    var color = isDiode ? '#f97316' : '#10b981';

    if (wire) {
      if (!active) {
        wire.style.opacity = '0';
      } else {
        var ratio = Math.min(mag / Math.max(refScale || 50, 5), 1.3);
        wire.style.opacity = (0.62 + 0.38 * Math.min(ratio, 1)).toFixed(2);
        wire.style.stroke = color;
        wire.style.strokeWidth = (2.2 + 1.5 * Math.min(ratio, 1)).toFixed(2);
        var dirSign = current >= 0 ? -1 : 1;
        wire.style.strokeDashoffset = (dirSign * dashOffset).toFixed(1);
      }
    }

    if (arrow) {
      if (!active) {
        arrow.classList.add('hidden');
      } else {
        arrow.classList.remove('hidden');
        arrow.classList.toggle('diode', !!isDiode);
        var ax = parseFloat(arrow.getAttribute('data-ax'));
        var ay = parseFloat(arrow.getAttribute('data-ay'));
        var deg = 0;
        if (axis === 'H') deg = current >= 0 ? 0 : 180;
        else if (axis === 'HL') deg = current >= 0 ? 180 : 0;
        else if (axis === 'V') deg = current >= 0 ? 90 : -90;
        else if (axis === 'VU') deg = current >= 0 ? -90 : 90;
        arrow.setAttribute('transform', 'translate(' + ax + ',' + ay + ') rotate(' + deg + ')');
      }
    }
  }

  function drawSingleMosfet(parent, name, cx, cy, halfH, dir, labelSide) {
    var g = el('g', {
      'class': 'mos-unit',
      'id': 'bb-mos-group-' + name,
      'data-sw': name,
      'style': 'cursor:pointer'
    }, parent);

    el('rect', {
      x: cx - 23,
      y: cy - halfH - 1,
      width: 46,
      height: halfH * 2 + 2,
      rx: 6,
      'class': 'mos-hitbox',
      'id': 'bb-mos-box-' + name
    }, g);

    el('line', { x1: cx, y1: cy - halfH, x2: cx, y2: cy - 10, 'class': 'wire-base' }, g);
    el('line', { x1: cx, y1: cy + 10, x2: cx, y2: cy + halfH, 'class': 'wire-base' }, g);

    var channelGroup = el('g', { 'id': 'bb-mos-ch-' + name, 'class': 'mos-channel state-off' }, g);
    el('line', { x1: cx - 13, y1: cy - 9, x2: cx - 13, y2: cy + 9, 'stroke-width': 2.2 }, channelGroup);
    el('line', { x1: cx - 18, y1: cy + (dir > 0 ? 6 : -6), x2: cx - 13, y2: cy + (dir > 0 ? 6 : -6), 'stroke-width': 1.8 }, channelGroup);
    el('line', { x1: cx - 8, y1: cy - 11, x2: cx - 8, y2: cy - 4, 'stroke-width': 2.3 }, channelGroup);
    el('line', { x1: cx - 8, y1: cy - 2.5, x2: cx - 8, y2: cy + 2.5, 'stroke-width': 2.3 }, channelGroup);
    el('line', { x1: cx - 8, y1: cy + 4, x2: cx - 8, y2: cy + 11, 'stroke-width': 2.3 }, channelGroup);
    el('line', { x1: cx - 8, y1: cy - 8, x2: cx, y2: cy - 8, 'stroke-width': 1.9 }, channelGroup);
    el('line', { x1: cx - 8, y1: cy, x2: cx, y2: cy, 'stroke-width': 1.5 }, channelGroup);
    el('line', { x1: cx - 8, y1: cy + 8, x2: cx, y2: cy + 8, 'stroke-width': 1.9 }, channelGroup);
    el('circle', { cx: cx, cy: cy - 10, r: 1.7 }, channelGroup);
    el('circle', { cx: cx, cy: cy + 10, r: 1.7 }, channelGroup);

    var dGroup = el('g', { 'id': 'bb-mos-diode-' + name, 'class': 'mos-diode state-off' }, g);
    var dx = cx + 11;
    el('line', { x1: cx, y1: cy - 12, x2: dx, y2: cy - 12, 'stroke-width': 1.2 }, dGroup);
    el('line', { x1: cx, y1: cy + 12, x2: dx, y2: cy + 12, 'stroke-width': 1.2 }, dGroup);
    el('line', { x1: dx, y1: cy - 12, x2: dx, y2: cy + 12, 'stroke-width': 1.2 }, dGroup);
    el('polygon', { points: (dx - 4.5) + ',' + (cy + 4) + ' ' + (dx + 4.5) + ',' + (cy + 4) + ' ' + dx + ',' + (cy - 4.5) }, dGroup);
    el('line', { x1: dx - 4.5, y1: cy - 4.5, x2: dx + 4.5, y2: cy - 4.5, 'stroke-width': 1.6 }, dGroup);

    var lx = labelSide === 'left' ? cx - 25 : cx + 22;
    var anchor = labelSide === 'left' ? 'end' : 'start';
    txt(name, { x: lx, y: cy + 1, 'text-anchor': anchor, 'class': 'topo-sw-label', 'id': 'bb-mos-lbl-' + name }, g);
    txt('', { x: lx, y: cy + 12, 'text-anchor': anchor, 'class': 'topo-sw-sub', 'id': 'bb-mos-sub-' + name }, g);
    return g;
  }

  function drawElectrolyticCap(parent, prefix, x, yTop, yBot, labelMain) {
    var cy = 0.5 * (yTop + yBot);
    el('line', { x1: x, y1: yTop, x2: x, y2: cy - 9, 'class': 'wire-base' }, parent);
    el('line', { x1: x, y1: cy + 9, x2: x, y2: yBot, 'class': 'wire-base' }, parent);
    el('circle', { cx: x, cy: yTop, r: 2.8, 'class': 'bb-node-dot' }, parent);
    el('circle', { cx: x, cy: yBot, r: 2.8, 'class': 'bb-node-dot' }, parent);

    // Flow lines + arrows on both positive and negative legs
    createFlowSeg(parent, prefix + '-pos', x, cy - 11, x, yTop + 2, x, 0.5 * (yTop + cy - 9));
    createFlowSeg(parent, prefix + '-neg', x, yBot - 2, x, cy + 11, x, 0.5 * (cy + 9 + yBot));

    // Polarized electrolytic plates
    el('rect', { x: x - 13, y: cy - 9, width: 26, height: 4.5, rx: 1, fill: '#38bdf8' }, parent);
    el('path', {
      d: 'M ' + (x - 13) + ' ' + (cy + 9) + ' Q ' + x + ' ' + (cy + 3) + ' ' + (x + 13) + ' ' + (cy + 9),
      fill: 'none', stroke: '#94a3b8', 'stroke-width': 2.5
    }, parent);
    txt('+', { x: x - 19, y: cy - 3, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'fill:#38bdf8;font-weight:700;font-size:12px;' }, parent);
    txt('-', { x: x - 19, y: cy + 13, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'fill:#94a3b8;font-weight:700;font-size:12px;' }, parent);
    txt(labelMain, { x: x, y: cy - 26, 'text-anchor': 'middle', 'class': 'bb-topo-label', 'id': 'bb-cap-lbl-' + prefix }, parent);
    txt('', { x: x, y: cy + 26, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', 'id': 'bb-cap-sub-' + prefix }, parent);
  }

  function drawInductorCoil(parent, x1, x2, y) {
    var w = x2 - x1;
    var r = w / 8;
    var d = 'M ' + x1 + ' ' + y +
      ' Q ' + (x1 + r) + ' ' + (y - 13) + ' ' + (x1 + 2 * r) + ' ' + y +
      ' Q ' + (x1 + 3 * r) + ' ' + (y - 13) + ' ' + (x1 + 4 * r) + ' ' + y +
      ' Q ' + (x1 + 5 * r) + ' ' + (y - 13) + ' ' + (x1 + 6 * r) + ' ' + y +
      ' Q ' + (x1 + 7 * r) + ' ' + (y - 13) + ' ' + x2 + ' ' + y;
    el('path', { d: d, 'class': 'bb-wire-coil' }, parent);
    el('line', { x1: x1 + 4, y1: y - 14, x2: x2 - 4, y2: y - 14, stroke: '#94a3b8', 'stroke-width': 1.2 }, parent);
  }

  function drawLineImpedance(parent, id, x1, x2, y, label, labelAbove) {
    var mid = 0.5 * (x1 + x2);
    var g = el('g', { 'class': 'bb-z-group', 'id': 'bb-z-grp-' + id }, parent);
    el('rect', {
      x: x1 - 4, y: y - 12, width: (x2 - x1) + 8, height: 24, rx: 5,
      'class': 'bb-z-box'
    }, g);
    // Pure series resistance symbol
    var rx1 = x1 + 10, rx2 = x2 - 10;
    el('line', { x1: x1, y1: y, x2: rx1, y2: y, 'class': 'wire-base' }, g);
    el('rect', { x: rx1, y: y - 6, width: rx2 - rx1, height: 12, rx: 2.5, fill: 'rgba(14,165,233,0.18)', stroke: '#38bdf8', 'stroke-width': 1.4 }, g);
    el('line', { x1: rx2, y1: y, x2: x2, y2: y, 'class': 'wire-base' }, g);

    var lblY = labelAbove ? (y - 23) : (y + 22);
    var valY = labelAbove ? (y - 14) : (y + 31);
    txt(label, { x: mid, y: lblY, 'text-anchor': 'middle', 'class': 'bb-z-title' }, g);
    txt('', { x: mid, y: valY, 'text-anchor': 'middle', 'class': 'bb-z-val', 'id': 'bb-z-lbl-' + id }, g);
  }

  function buildSchematic(nPhases) {
    if (!svgEl) return;
    lastNPhases = nPhases;
    while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);

    var H = 468;
    svgEl.setAttribute('viewBox', '0 0 1280 ' + H);

    var yVH = 54;
    var yGND = H - 44;

    // Background zone cards
    el('rect', { x: 12, y: 12, width: 272, height: H - 24, rx: 10, 'class': 'topo-zone' }, svgEl);
    txt('低压端口 VL · 线路阻抗 · 电容 CL', { x: 148, y: 29, 'text-anchor': 'middle', 'class': 'topo-zone-title' }, svgEl);

    el('rect', { x: 294, y: 12, width: 312, height: H - 24, rx: 10, 'class': 'topo-zone' }, svgEl);
    txt('电感电流采样 + 交错储能电感 Lk', { x: 450, y: 29, 'text-anchor': 'middle', 'class': 'topo-zone-title' }, svgEl);

    el('rect', { x: 616, y: 12, width: 356, height: H - 24, rx: 10, 'class': 'topo-zone' }, svgEl);
    txt('双向同步半桥阵列 (QH / QL MOSFET)', { x: 794, y: 29, 'text-anchor': 'middle', 'class': 'topo-zone-title' }, svgEl);

    el('rect', { x: 982, y: 12, width: 286, height: H - 24, rx: 10, 'class': 'topo-zone' }, svgEl);
    txt('电容 CH · 线路阻抗 · 高压端口 VH', { x: 1125, y: 29, 'text-anchor': 'middle', 'class': 'topo-zone-title' }, svgEl);

    // Phase vertical coordinates
    var yLaneTop = nPhases === 2 ? 176 : (nPhases === 3 ? 156 : 144);
    var yLaneBot = nPhases === 2 ? 286 : (nPhases === 3 ? 306 : 324);
    var laneYs = [];
    for (var ph = 0; ph < nPhases; ph++) {
      laneYs.push(yLaneTop + (yLaneBot - yLaneTop) * (ph / (nPhases - 1)));
    }
    var yVLBus = 0.5 * (laneYs[0] + laneYs[nPhases - 1]);

    // VL port box (x=20..102, center=61)
    el('rect', { x: 20, y: 168, width: 82, height: 108, rx: 8, 'class': 'bb-port-box' }, svgEl);
    txt('VL = 19.2V', { x: 61, y: 202, 'text-anchor': 'middle', 'class': 'bb-topo-port-v', 'id': 'bb-lbl-vl' }, svgEl);
    txt('低压输入端', { x: 61, y: 220, 'text-anchor': 'middle', 'class': 'bb-topo-sub', 'id': 'bb-lbl-vl-role' }, svgEl);
    txt('IL = +208A', { x: 61, y: 240, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', style: 'fill:var(--emerald);', 'id': 'bb-lbl-il-dc' }, svgEl);
    txt('', { x: 61, y: 258, 'text-anchor': 'middle', 'class': 'bb-topo-sub', 'id': 'bb-lbl-pout-l' }, svgEl);

    var xCL = 248;
    var xDist = 304;
    var xCH = 1020;
    var xVHPort = 1219;

    // VL positive & negative rails + distribution bus
    el('line', { x1: 102, y1: yVLBus, x2: xDist, y2: yVLBus, 'class': 'wire-base' }, svgEl);
    el('line', { x1: 61, y1: 276, x2: 61, y2: yGND, 'class': 'wire-base' }, svgEl);
    el('line', { x1: 61, y1: yGND, x2: xVHPort, y2: yGND, 'class': 'wire-base' }, svgEl);
    el('line', { x1: xDist, y1: laneYs[0], x2: xDist, y2: laneYs[nPhases - 1], 'class': 'wire-base' }, svgEl);

    // Line resistances on LV side (between VL port and CL)
    drawLineImpedance(svgEl, 'lv-pos', 124, 212, yVLBus, 'R_LV+', true);
    drawLineImpedance(svgEl, 'lv-neg', 124, 212, yGND, 'R_LV−', true);

    createFlowSeg(svgEl, 'vl-top', 102, yVLBus, xCL, yVLBus, 113, yVLBus);
    createFlowSeg(svgEl, 'vl-to-dist', xCL, yVLBus, xDist, yVLBus, 0.5 * (xCL + xDist), yVLBus);
    createFlowSeg(svgEl, 'vl-neg-vert', 61, yGND, 61, 276, 61, 342);
    createFlowSeg(svgEl, 'gnd-vl-cl', xCL, yGND, 61, yGND, 92, yGND);

    // VL vertical distribution bar segments split at yVLBus
    var upSegs = [];
    var dnSegs = [];
    for (ph = 0; ph < nPhases; ph++) {
      if (laneYs[ph] < yVLBus - 1) upSegs.push(ph);
      else if (laneYs[ph] > yVLBus + 1) dnSegs.push(ph);
    }
    var prevY = yVLBus;
    for (var u = upSegs.length - 1; u >= 0; u--) {
      var uy = laneYs[upSegs[u]];
      createFlowSeg(svgEl, 'vdist-u-' + u, xDist, prevY, xDist, uy, xDist, 0.5 * (prevY + uy));
      prevY = uy;
    }
    prevY = yVLBus;
    for (var d = 0; d < dnSegs.length; d++) {
      var dy = laneYs[dnSegs[d]];
      createFlowSeg(svgEl, 'vdist-d-' + d, xDist, prevY, xDist, dy, xDist, 0.5 * (prevY + dy));
      prevY = dy;
    }

    drawElectrolyticCap(svgEl, 'cl', xCL, yVLBus, yGND, 'CL');
    txt('', { x: xCL, y: yVLBus - 10, 'text-anchor': 'middle', 'class': 'bb-z-val', 'id': 'bb-lbl-vcl' }, svgEl);

    // VH port box & CH electrolytic cap on right
    el('rect', { x: 1178, y: 168, width: 82, height: 108, rx: 8, 'class': 'bb-port-box' }, svgEl);
    txt('VH = 50.0V', { x: xVHPort, y: 202, 'text-anchor': 'middle', 'class': 'bb-topo-port-v', 'id': 'bb-lbl-vh' }, svgEl);
    txt('高压输出端', { x: xVHPort, y: 220, 'text-anchor': 'middle', 'class': 'bb-topo-sub', 'id': 'bb-lbl-vh-role' }, svgEl);
    txt('IH = +80.0A', { x: xVHPort, y: 240, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', style: 'fill:var(--emerald);', 'id': 'bb-lbl-ih-dc' }, svgEl);
    txt('P = 4000W', { x: xVHPort, y: 258, 'text-anchor': 'middle', 'class': 'bb-topo-sub', 'id': 'bb-lbl-pout-r' }, svgEl);

    var bridgeXs = [];
    for (ph = 0; ph < nPhases; ph++) {
      bridgeXs.push(nPhases === 2 ? (712 + ph * 165) : (nPhases === 3 ? (672 + ph * 120) : (652 + ph * 96)));
    }
    el('line', { x1: bridgeXs[0], y1: yVH, x2: xVHPort, y2: yVH, 'class': 'wire-base' }, svgEl);
    el('line', { x1: xVHPort, y1: yVH, x2: xVHPort, y2: 168, 'class': 'wire-base' }, svgEl);
    el('line', { x1: xVHPort, y1: 276, x2: xVHPort, y2: yGND, 'class': 'wire-base' }, svgEl);
    txt('VH Bus (+)', { x: 960, y: yVH - 8, 'text-anchor': 'end', 'class': 'bb-topo-sub' }, svgEl);
    txt('GND (−)', { x: 640, y: yGND + 18, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svgEl);
    txt('', { x: 460, y: yGND + 18, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', style: 'fill:var(--emerald);', 'id': 'bb-lbl-ignd' }, svgEl);

    drawElectrolyticCap(svgEl, 'ch', xCH, yVH, yGND, 'CH');
    txt('', { x: xCH, y: yVH - 10, 'text-anchor': 'middle', 'class': 'bb-z-val', 'id': 'bb-lbl-vch' }, svgEl);

    // Line resistances on HV side (between CH and VH port)
    drawLineImpedance(svgEl, 'hv-pos', 1054, 1142, yVH, 'R_HV+', false);
    drawLineImpedance(svgEl, 'hv-neg', 1054, 1142, yGND, 'R_HV−', true);

    // Top VH bus segments + right port legs
    for (ph = 0; ph < nPhases; ph++) {
      var xNext = ph < nPhases - 1 ? bridgeXs[ph + 1] : xCH;
      createFlowSeg(svgEl, 'vh-seg-' + ph, bridgeXs[ph], yVH, xNext, yVH, 0.5 * (bridgeXs[ph] + xNext), yVH);
    }
    createFlowSeg(svgEl, 'vh-out-top', xCH, yVH, xVHPort, yVH, 1160, yVH);
    createFlowSeg(svgEl, 'vh-out-vert', xVHPort, yVH, xVHPort, 168, xVHPort, 112);
    createFlowSeg(svgEl, 'vh-neg-vert', xVHPort, 276, xVHPort, yGND, xVHPort, 344);
    createFlowSeg(svgEl, 'gnd-vh-ch', xVHPort, yGND, xCH, yGND, 1160, yGND);
    createFlowSeg(svgEl, 'gnd-ch-br', xCH, yGND, bridgeXs[nPhases - 1], yGND, 0.5 * (xCH + bridgeXs[nPhases - 1]), yGND);

    for (ph = nPhases - 1; ph >= 1; ph--) {
      createFlowSeg(svgEl, 'gnd-br-' + ph, bridgeXs[ph], yGND, bridgeXs[ph - 1], yGND, 0.5 * (bridgeXs[ph] + bridgeXs[ph - 1]), yGND);
    }
    createFlowSeg(svgEl, 'gnd-br0-cl', bridgeXs[0], yGND, xCL, yGND, 450, yGND);

    // Phase lanes: VL bus -> Shunt Rs -> Inductor Lk -> SW_k -> HalfBridge(QHk / QLk)
    for (ph = 0; ph < nPhases; ph++) {
      var y = laneYs[ph];
      var xb = bridgeXs[ph];
      var pNum = ph + 1;
      var laneG = el('g', { 'id': 'bb-phase-lane-' + ph }, svgEl);

      el('circle', { cx: xDist, cy: y, r: 2.8, 'class': 'bb-node-dot' }, laneG);

      // Phase badge
      txt('Ph' + pNum, { x: xDist + 5, y: y - 14, 'text-anchor': 'start', 'class': 'bb-topo-sub', style: 'fill:' + PHASE_COLORS[ph] + ';font-weight:700;', 'id': 'bb-ph-badge-' + ph }, laneG);

      // Shunt Resistor on VL side of Lk (x=368..414, center=391) with dynamic resistance label ABOVE
      el('line', { x1: xDist, y1: y, x2: 368, y2: y, 'class': 'wire-base' }, laneG);
      el('rect', { x: 368, y: y - 7, width: 46, height: 14, rx: 3, fill: 'rgba(245,158,11,0.16)', stroke: '#f59e0b', 'stroke-width': 1.4 }, laneG);
      txt('Rs' + pNum, { x: 391, y: y + 3.5, 'text-anchor': 'middle', style: 'font-size:9.5px;font-weight:700;fill:#f59e0b;' }, laneG);
      txt('0.30mΩ', { x: 391, y: y - 11, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'font-size:9.5px;fill:#fbbf24;font-weight:700;', 'id': 'bb-shunt-val-' + ph }, laneG);
      el('path', { d: 'M 372 ' + (y + 7) + ' L 372 ' + (y + 13) + ' L 410 ' + (y + 13) + ' L 410 ' + (y + 7), fill: 'none', stroke: '#f59e0b', 'stroke-width': 1, 'stroke-dasharray': '2,2' }, laneG);
      txt('', { x: 391, y: y + 23, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'font-size:9.5px;fill:#fbbf24;', 'id': 'bb-shunt-lbl-' + ph }, laneG);

      // Wire from shunt to inductor
      el('line', { x1: 414, y1: y, x2: 438, y2: y, 'class': 'wire-base' }, laneG);

      // Inductor Lk (x=438..524)
      drawInductorCoil(laneG, 438, 524, y);
      txt('L' + pNum, { x: 481, y: y - 18, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, laneG);

      // Wire from Lk to bridge SW_k
      el('line', { x1: 524, y1: y, x2: xb, y2: y, 'class': 'wire-base' }, laneG);
      el('circle', { cx: xb, cy: y, r: 3.2, 'class': 'bb-node-dot', style: 'fill:' + PHASE_COLORS[ph] }, laneG);

      createFlowSeg(laneG, 'ph-' + ph, xDist + 2, y, xb - 2, y, 566, y);
      txt('', { x: 566, y: y - 10, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', style: 'fill:var(--text-main);', 'id': 'bb-lbl-iph-' + ph }, laneG);

      // Half-bridge column at xb: QH above (cy=94), QL below (cy=384)
      var yQhCy = 94;
      var yQlCy = H - 82;
      var halfH = 25;

      el('circle', { cx: xb, cy: yVH, r: 2.8, 'class': 'bb-node-dot' }, laneG);
      el('circle', { cx: xb, cy: yGND, r: 2.8, 'class': 'bb-node-dot' }, laneG);
      el('line', { x1: xb, y1: yVH, x2: xb, y2: yQhCy - halfH, 'class': 'wire-base' }, laneG);
      el('line', { x1: xb, y1: yQhCy + halfH, x2: xb, y2: yQlCy - halfH, 'class': 'wire-base' }, laneG);
      el('line', { x1: xb, y1: yQlCy + halfH, x2: xb, y2: yGND, 'class': 'wire-base' }, laneG);

      // Upper & lower leg flow lines + arrows
      createFlowSeg(laneG, 'qh-' + ph, xb, y, xb, yVH, xb, yQhCy - halfH - 7);
      createFlowSeg(laneG, 'ql-' + ph, xb, y, xb, yGND, xb, yQlCy + halfH + 7);

      drawSingleMosfet(laneG, 'QH' + pNum, xb, yQhCy, halfH, 1, 'right');
      drawSingleMosfet(laneG, 'QL' + pNum, xb, yQlCy, halfH, 1, 'right');
    }

    // Overlay layer for 2-in-1 integrated/coupled inductor brackets & polarity dots
    el('g', { 'id': 'bb-coupled-overlay' }, svgEl);

    bindSwitchClicks();
  }

  function bindSwitchClicks() {
    if (!svgEl) return;
    var units = svgEl.querySelectorAll('.mos-unit');
    for (var i = 0; i < units.length; i++) {
      (function (u) {
        u.addEventListener('click', function () {
          var sw = u.getAttribute('data-sw');
          setSelectedSwitch(sw);
          if (onSelectSwitchCb) onSelectSwitchCb(sw);
        });
      })(units[i]);
    }
  }

  function setSelectedSwitch(sw) {
    selectedSwitch = sw;
    if (!svgEl) return;
    var boxes = svgEl.querySelectorAll('.mos-hitbox');
    for (var i = 0; i < boxes.length; i++) boxes[i].classList.remove('selected');
    if (sw) {
      var box = svgEl.querySelector('#bb-mos-box-' + sw);
      if (box) box.classList.add('selected');
    }
  }

  function setSwitchVisual(name, code, subText) {
    if (!svgEl) return;
    var ch = svgEl.querySelector('#bb-mos-ch-' + name);
    var di = svgEl.querySelector('#bb-mos-diode-' + name);
    var sub = svgEl.querySelector('#bb-mos-sub-' + name);
    var info = STATE_COLORS[code] || STATE_COLORS[0];

    if (ch) {
      ch.setAttribute('class', 'mos-channel ' + (code === 3 ? 'state-off' : info.cls));
    }
    if (di) {
      di.setAttribute('class', 'mos-diode ' + (code === 3 ? 'state-diode' : 'state-off'));
    }
    if (sub) {
      sub.textContent = subText || '';
    }
  }

  function init(containerId, onSelectSwitch) {
    var container = document.getElementById(containerId);
    if (!container) return;
    onSelectSwitchCb = onSelectSwitch;
    container.innerHTML = '<svg id="bb-topo-svg" class="topology-svg" preserveAspectRatio="xMidYMid meet"></svg>';
    svgEl = document.getElementById('bb-topo-svg');
    buildSchematic(4);
  }

  function update(sol, params, tauCursor, advanceAnim) {
    if (!svgEl || !sol || !sol.cycle) return;
    var cyc = sol.cycle;
    var nPh = cyc.nPhasesTotal;
    if (nPh !== lastNPhases) {
      buildSchematic(nPh);
      setSelectedSwitch(selectedSwitch);
    }

    if (advanceAnim) {
      dashOffset = (dashOffset - 1.6) % 24;
    }

    var N = cyc.tau.length;
    var tWrap = ((tauCursor % 1) + 1) % 1;
    var idx = Math.min(Math.floor(tWrap * N), N - 1);
    var refTot = Math.max(Math.abs(cyc.iLTotDc), 20);
    var refPh = Math.max(Math.abs(cyc.iLPhDc), 10);

    // Port & cap labels
    var elVl = svgEl.querySelector('#bb-lbl-vl');
    var elVlRole = svgEl.querySelector('#bb-lbl-vl-role');
    var elIlDc = svgEl.querySelector('#bb-lbl-il-dc');
    var elPoutL = svgEl.querySelector('#bb-lbl-pout-l');
    var elVh = svgEl.querySelector('#bb-lbl-vh');
    var elVhRole = svgEl.querySelector('#bb-lbl-vh-role');
    var elIhDc = svgEl.querySelector('#bb-lbl-ih-dc');
    var elPoutR = svgEl.querySelector('#bb-lbl-pout-r');

    if (elVl) elVl.textContent = 'VL = ' + cyc.vL.toFixed(1) + 'V';
    if (elVlRole) elVlRole.textContent = cyc.isBoost ? '低压输入端 (Boost)' : '低压输出端 (Buck)';
    if (elIlDc) elIlDc.textContent = 'IL = ' + (cyc.iLTotDc >= 0 ? '+' : '') + cyc.iLTotDc.toFixed(1) + 'A';
    if (elPoutL) elPoutL.textContent = 'D=' + (cyc.dutyH * 100).toFixed(1) + '%';

    if (elVh) elVh.textContent = 'VH = ' + cyc.vH.toFixed(1) + 'V';
    if (elVhRole) elVhRole.textContent = cyc.isBoost ? '高压输出端 (Boost)' : '高压输入端 (Buck)';
    if (elIhDc) elIhDc.textContent = 'IH = ' + (cyc.iHTotDc >= 0 ? '+' : '') + cyc.iHTotDc.toFixed(1) + 'A';
    if (elPoutR) elPoutR.textContent = 'P = ' + cyc.pOut.toFixed(0) + 'W';

    var cap = params.cap || {};
    var clLbl = svgEl.querySelector('#bb-cap-lbl-cl');
    var chLbl = svgEl.querySelector('#bb-cap-lbl-ch');
    var clSub = svgEl.querySelector('#bb-cap-sub-cl');
    var chSub = svgEl.querySelector('#bb-cap-sub-ch');
    if (clLbl) clLbl.textContent = 'CL ' + (cap.cLCount || 6) + '×' + ((cap.cLUnit || 1000e-6) * 1e6).toFixed(0) + 'µF';
    if (chLbl) chLbl.textContent = 'CH ' + (cap.cHCount || 6) + '×' + ((cap.cHUnit || 680e-6) * 1e6).toFixed(0) + 'µF';

    var iCL = cyc.iClArr[idx];
    var iCHOut = cyc.iChArr[idx];
    var iCHInto = -iCHOut; // + = flowing into CH+ from VH bus, and out of CH- to GND
    if (clSub) { clSub.textContent = 'iCL=' + iCL.toFixed(1) + 'A'; clSub.style.fill = 'var(--emerald)'; }
    if (chSub) { chSub.textContent = 'iCH=' + iCHOut.toFixed(1) + 'A'; chSub.style.fill = 'var(--emerald)'; }

    // Line resistance live labels & capacitor bus voltage labels
    var setZTxt = function (id, rOhm) {
      var node = svgEl.querySelector('#bb-z-lbl-' + id);
      if (node) node.textContent = (rOhm * 1e3).toFixed(2) + ' mΩ';
    };
    setZTxt('lv-pos', cyc.rLvPos || 0);
    setZTxt('lv-neg', cyc.rLvNeg || 0);
    setZTxt('hv-pos', cyc.rHvPos || 0);
    setZTxt('hv-neg', cyc.rHvNeg || 0);
    var vclNode = svgEl.querySelector('#bb-lbl-vcl');
    var vchNode = svgEl.querySelector('#bb-lbl-vch');
    if (vclNode) vclNode.textContent = 'VCL=' + (cyc.vCapL || cyc.vL).toFixed(2) + 'V';
    if (vchNode) vchNode.textContent = 'VCH=' + (cyc.vCapH || cyc.vH).toFixed(2) + 'V';

    // VL port & CL loop (using true port current through line impedances)
    var iLTot = cyc.iLTotArr[idx];
    var iPortLNow = (cyc.iPortLArr && cyc.iPortLArr[idx] !== undefined) ? cyc.iPortLArr[idx] : cyc.iLTotDc;
    var iPortHNow = (cyc.iPortHArr && cyc.iPortHArr[idx] !== undefined) ? cyc.iPortHArr[idx] : cyc.iHTotDc;
    updateFlowSeg('vl-top', iPortLNow, refTot, 'H', false);
    updateFlowSeg('vl-to-dist', iLTot, refTot, 'H', false);
    updateFlowSeg('vl-neg-vert', iPortLNow, refTot, 'VU', false);
    updateFlowSeg('gnd-vl-cl', iPortLNow, refTot, 'HL', false);
    updateFlowSeg('cl-pos', iCL, refPh, 'VU', false);
    updateFlowSeg('cl-neg', iCL, refPh, 'VU', false);

    // VL vertical distribution bar KCL segments
    var yLaneTop = nPh === 2 ? 176 : (nPh === 3 ? 156 : 144);
    var yLaneBot = nPh === 2 ? 286 : (nPh === 3 ? 306 : 324);
    var laneYs = [];
    for (var ph = 0; ph < nPh; ph++) {
      laneYs.push(yLaneTop + (yLaneBot - yLaneTop) * (ph / (nPh - 1)));
    }
    var yVLBus = 0.5 * (laneYs[0] + laneYs[nPh - 1]);
    var upSegs = [];
    var dnSegs = [];
    for (ph = 0; ph < nPh; ph++) {
      if (laneYs[ph] < yVLBus - 1) upSegs.push(ph);
      else if (laneYs[ph] > yVLBus + 1) dnSegs.push(ph);
    }
    var runUp = 0;
    for (var u = 0; u < upSegs.length; u++) {
      var phIdxU = upSegs[u];
      runUp += phIdxU < cyc.nActive ? cyc.iPh[phIdxU][idx] : 0;
      var segIdxU = upSegs.length - 1 - u;
      updateFlowSeg('vdist-u-' + segIdxU, runUp, refTot, 'VU', false);
    }
    var runDn = 0;
    for (var d = dnSegs.length - 1; d >= 0; d--) {
      var phIdxD = dnSegs[d];
      runDn += phIdxD < cyc.nActive ? cyc.iPh[phIdxD][idx] : 0;
      updateFlowSeg('vdist-d-' + d, runDn, refTot, 'V', false);
    }

    // Shunt display label text
    var rUnitMo = ((cyc.rShuntUnit || cyc.rShunt) * 1e3).toFixed(2);
    var shuntValText = cyc.rShuntNpar > 1 ? (rUnitMo + 'mΩ//' + cyc.rShuntNpar) : (rUnitMo + 'mΩ');

    var activeTraces = [];
    var sumUp = 0;
    var iUpList = [];
    var iDnList = [];

    // Render 2-in-1 coupled inductor visual brackets & polarity dots
    var coupLayer = svgEl.querySelector('#bb-coupled-overlay');
    if (coupLayer) {
      while (coupLayer.firstChild) coupLayer.removeChild(coupLayer.firstChild);
      if (cyc.is2in1 && cyc.pairs && cyc.pairs.length > 0) {
        var pairColors = ['#38bdf8', '#c084fc'];
        var polInv = cyc.couplingPolSign < 0;
        var mUh = (cyc.M * 1e6).toFixed(2);
        txt('二合一磁集成 · k=' + cyc.couplingK.toFixed(2) + ' (M=' + (cyc.M >= 0 ? '+' : '') + mUh + 'µH) · Δφ=' + Math.round(cyc.pairDeltaDeg) + '°', {
          x: 450, y: 46, 'text-anchor': 'middle',
          style: 'font-size:10px;font-weight:700;fill:#38bdf8;'
        }, coupLayer);

        for (var pi = 0; pi < cyc.pairs.length; pi++) {
          var pA = cyc.pairs[pi][0], pB = cyc.pairs[pi][1];
          var yA = laneYs[pA], yB = laneYs[pB];
          var col = pairColors[pi % pairColors.length];
          var yTopP = Math.min(yA, yB), yBotP = Math.max(yA, yB);
          // Draw dashed shared-core frame connecting the two inductor coils
          if (Math.abs(pB - pA) === 1) {
            el('rect', {
              x: 432, y: yTopP - 22, width: 98, height: (yBotP - yTopP) + 34, rx: 8,
              fill: 'none', stroke: col, 'stroke-width': 1.5, 'stroke-dasharray': '5,3', opacity: '0.88'
            }, coupLayer);
          } else {
            // Non-adjacent pair (e.g. L1+L3, L2+L4): route magnetic tie bars along opposite outer edges
            var xTie = pi === 0 ? 426 : 534;
            var xDir = pi === 0 ? 6 : -6;
            el('path', {
              d: 'M ' + (xTie + xDir) + ' ' + (yA - 4) + ' L ' + xTie + ' ' + (yA - 4) +
                 ' L ' + xTie + ' ' + (yB - 4) + ' L ' + (xTie + xDir) + ' ' + (yB - 4),
              fill: 'none', stroke: col, 'stroke-width': 1.8, 'stroke-dasharray': '4,2', opacity: '0.92'
            }, coupLayer);
          }
          // Polarity dots: same side for direct coupling (M>0), opposite sides for inverse coupling (M<0)
          el('circle', { cx: 438, cy: yA - 9, r: 3.1, fill: col }, coupLayer);
          el('circle', { cx: polInv ? 524 : 438, cy: yB - 9, r: 3.1, fill: col }, coupLayer);
        }
      }
    }

    for (ph = 0; ph < nPh; ph++) {
      var isShed = ph >= cyc.nActive;
      var laneEl = svgEl.querySelector('#bb-phase-lane-' + ph);
      if (laneEl) laneEl.style.opacity = isShed ? '0.32' : '1';

      var badge = svgEl.querySelector('#bb-ph-badge-' + ph);
      if (badge) {
        var phAng = (cyc.phaseDegs && typeof cyc.phaseDegs[ph] === 'number') ? Math.round(cyc.phaseDegs[ph]) : Math.round(360 * ph / cyc.nActive);
        if (isShed) badge.textContent = 'Ph' + (ph + 1) + ' (切相休眠)';
        else if (cyc.is2in1 && cyc.partnerOf && cyc.partnerOf[ph] >= 0) {
          badge.textContent = 'Ph' + (ph + 1) + ' (' + phAng + '°·耦Ph' + (cyc.partnerOf[ph] + 1) + ')';
        } else badge.textContent = 'Ph' + (ph + 1) + ' (' + phAng + '°)';
      }

      var iCur = isShed ? 0 : cyc.iPh[ph][idx];
      var iUp = isShed ? 0 : cyc.iUpPh[ph][idx];
      var iDn = isShed ? 0 : cyc.iDnPh[ph][idx];
      iUpList.push(iUp);
      iDnList.push(iDn);
      sumUp += iUp;

      var vMv = isShed ? 0 : cyc.vSensePh[ph][idx] * 1e3;
      var cH = cyc.stateHPh[ph][idx];
      var cL = cyc.stateLPh[ph][idx];

      var lblI = svgEl.querySelector('#bb-lbl-iph-' + ph);
      var lblS = svgEl.querySelector('#bb-shunt-lbl-' + ph);
      var lblSv = svgEl.querySelector('#bb-shunt-val-' + ph);
      if (lblI) lblI.textContent = isShed ? '0.0 A' : ((iCur >= 0 ? '+' : '') + iCur.toFixed(1) + ' A');
      if (lblS) lblS.textContent = isShed ? '0.0 mV' : ('Vs=' + vMv.toFixed(1) + 'mV');
      if (lblSv) lblSv.textContent = shuntValText;

      updateFlowSeg('ph-' + ph, iCur, refPh, 'H', false);
      updateFlowSeg('qh-' + ph, iUp, refPh, 'VU', cH === 3);
      updateFlowSeg('ql-' + ph, iDn, refPh, 'V', cL === 3);

      var subH = isShed ? '休眠' : (cH === 3 ? 'D+' + cyc.iDhPh[ph][idx].toFixed(0) + 'A' : (cH ? (cyc.iQHPh[ph][idx].toFixed(0) + 'A') : 'OFF'));
      var subL = isShed ? '休眠' : (cL === 3 ? 'D+' + cyc.iDlPh[ph][idx].toFixed(0) + 'A' : (cL ? (cyc.iQLPh[ph][idx].toFixed(0) + 'A') : 'OFF'));
      setSwitchVisual('QH' + (ph + 1), cH, subH);
      setSwitchVisual('QL' + (ph + 1), cL, subL);

      if (!isShed) {
        var stH = (STATE_COLORS[cH] || STATE_COLORS[0]).label;
        var stL = (STATE_COLORS[cL] || STATE_COLORS[0]).label;
        activeTraces.push('Ph' + (ph + 1) + ': iL=' + iCur.toFixed(1) + 'A (' + (cH ? ('QH ' + stH) : (cL ? ('QL ' + stL) : '死区')) + ')');
      }
    }

    // Top VH busbar KCL segments + CH + VH port + GND return KCL segments
    var cumUp = 0;
    for (ph = 0; ph < nPh; ph++) {
      cumUp += iUpList[ph];
      updateFlowSeg('vh-seg-' + ph, cumUp, refTot, 'H', false);
    }
    updateFlowSeg('vh-out-top', iPortHNow, refTot, 'H', false);
    updateFlowSeg('vh-out-vert', iPortHNow, refTot, 'V', false);
    updateFlowSeg('ch-pos', iCHInto, refPh, 'V', false);
    updateFlowSeg('ch-neg', iCHInto, refPh, 'V', false);

    updateFlowSeg('vh-neg-vert', iPortHNow, refTot, 'V', false);
    updateFlowSeg('gnd-vh-ch', iPortHNow, refTot, 'HL', false);
    updateFlowSeg('gnd-ch-br', sumUp, refTot, 'HL', false);

    var gndRun = sumUp;
    for (ph = nPh - 1; ph >= 1; ph--) {
      gndRun += iDnList[ph];
      updateFlowSeg('gnd-br-' + ph, gndRun, refTot, 'HL', false);
    }
    gndRun += iDnList[0];
    updateFlowSeg('gnd-br0-cl', gndRun, refTot, 'HL', false);

    var elGndLbl = svgEl.querySelector('#bb-lbl-ignd');
    if (elGndLbl) {
      elGndLbl.textContent = 'iGND_ret=' + gndRun.toFixed(1) + 'A';
    }

    var traceBox = document.getElementById('bb-path-trace');
    if (traceBox) {
      traceBox.innerHTML = '<strong>瞬时电流路径 (τ=' + tWrap.toFixed(3) + ' Ts)</strong>: ' +
        activeTraces.join(' &nbsp;|&nbsp; ') +
        ' &nbsp;·&nbsp; <span class="mono">iCL=' + iCL.toFixed(1) + 'A, iCH=' + iCHOut.toFixed(1) + 'A, iGND=' + gndRun.toFixed(1) + 'A</span>';
    }

    var strip = document.getElementById('bb-mode-strip');
    if (strip) {
      var modeTag = sol.ctrlMode === 'OPT_EFF'
        ? ('最优效率 (' + sol.subMode + ' · ' + cyc.nActive + '/' + cyc.nPhasesTotal + '相)')
        : (sol.ctrlMode + ' · ' + cyc.nActive + '相交错');
      var zvsBadgeH = cyc.zvs.qh.zvs ? '<span class="badge badge-zvs">QH ZVS</span>' : (cyc.zvs.qh.partial ? '<span class="badge badge-pzvs">QH 准ZVS</span>' : '<span class="badge badge-hard">QH 硬开通</span>');
      var zvsBadgeL = cyc.zvs.ql.zvs ? '<span class="badge badge-zvs">QL ZVS</span>' : (cyc.zvs.ql.partial ? '<span class="badge badge-pzvs">QL 准ZVS</span>' : '<span class="badge badge-hard">QL 硬开通</span>');
      var indTag = cyc.is2in1 ? (' · 二合一 k=' + cyc.couplingK.toFixed(2) + ' (Δφ=' + Math.round(cyc.pairDeltaDeg) + '°)') : '';
      strip.innerHTML =
        '<span class="mode-chip"><strong>工作模式</strong>: ' + (cyc.isBoost ? 'Boost 升压 (VL→VH)' : 'Buck 降压 (VH→VL)') + ' · ' + modeTag + indTag + '</span>' +
        '<span class="mode-chip"><strong>开关频率</strong>: ' + (cyc.fs / 1e3).toFixed(1) + ' kHz (D=' + (cyc.dutyH * 100).toFixed(1) + '%)</span>' +
        '<span class="mode-chip"><strong>单相峰谷</strong>: ' + cyc.iMin.toFixed(1) + ' ~ ' + cyc.iMax.toFixed(1) + ' A (ΔIL=' + cyc.deltaILPh.toFixed(1) + 'A)</span>' +
        '<span class="mode-chip"><strong>交错对消</strong>: K=' + cyc.kCancel.toFixed(3) + ' (总ΔI=' + cyc.deltaILTot.toFixed(1) + 'A)</span>' +
        '<span class="mode-chip">' + zvsBadgeH + ' ' + zvsBadgeL + '</span>';
    }
  }

  DABCyclo.BBTopology = {
    init: init,
    update: update,
    setSelectedSwitch: setSelectedSwitch
  };
})(window);
