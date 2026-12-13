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

  var svgEl = null;
  var onSelectSwitchCb = null;
  var selectedSwitch = 'S1';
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

  // Create animated flow wire + explicit directional arrowhead + optional magnitude pill
  function createFlowBranch(parent, id, x1, y1, x2, y2, arrowX, arrowY, lblX, lblY, lblAnchor) {
    el('line', {
      x1: x1, y1: y1, x2: x2, y2: y2,
      'class': 'flow-wire',
      'id': 'flow-' + id
    }, parent);

    // Default triangle pointing RIGHT (+X) centered at (0,0)
    el('polygon', {
      points: '-5,-4 6,0 -5,4',
      'class': 'flow-arrow hidden',
      'id': 'arrow-' + id,
      'data-ax': arrowX,
      'data-ay': arrowY
    }, parent);

    if (lblX !== null && lblX !== undefined) {
      txt('', {
        x: lblX,
        y: lblY,
        'text-anchor': lblAnchor || 'middle',
        'class': 'flow-mag-lbl',
        'id': 'lbl-' + id
      }, parent);
    }
  }

  function drawSingleMosfet(parent, name, cx, cy, halfH, dir, labelSide) {
    var g = el('g', {
      'class': 'mos-unit',
      'id': 'mos-group-' + name,
      'data-sw': name,
      'style': 'cursor:pointer'
    }, parent);

    el('rect', {
      x: cx - 26,
      y: cy - halfH - 2,
      width: 52,
      height: halfH * 2 + 4,
      rx: 6,
      'class': 'mos-hitbox',
      'id': 'mos-box-' + name
    }, g);

    el('line', { x1: cx, y1: cy - halfH, x2: cx, y2: cy - 11, 'class': 'wire-base' }, g);
    el('line', { x1: cx, y1: cy + 11, x2: cx, y2: cy + halfH, 'class': 'wire-base' }, g);

    var channelGroup = el('g', { 'id': 'mos-ch-' + name, 'class': 'mos-channel state-off' }, g);
    el('line', { x1: cx - 14, y1: cy - 10, x2: cx - 14, y2: cy + 10, 'stroke-width': 2.2 }, channelGroup);
    el('line', { x1: cx - 20, y1: cy + (dir > 0 ? 7 : -7), x2: cx - 14, y2: cy + (dir > 0 ? 7 : -7), 'stroke-width': 1.8 }, channelGroup);
    el('line', { x1: cx - 9, y1: cy - 12, x2: cx - 9, y2: cy - 5, 'stroke-width': 2.4 }, channelGroup);
    el('line', { x1: cx - 9, y1: cy - 3, x2: cx - 9, y2: cy + 3, 'stroke-width': 2.4 }, channelGroup);
    el('line', { x1: cx - 9, y1: cy + 5, x2: cx - 9, y2: cy + 12, 'stroke-width': 2.4 }, channelGroup);
    el('line', { x1: cx - 9, y1: cy - 9, x2: cx, y2: cy - 9, 'stroke-width': 2 }, channelGroup);
    el('line', { x1: cx - 9, y1: cy, x2: cx, y2: cy, 'stroke-width': 1.6 }, channelGroup);
    el('line', { x1: cx - 9, y1: cy + 9, x2: cx, y2: cy + 9, 'stroke-width': 2 }, channelGroup);
    el('circle', { cx: cx, cy: cy - 11, r: 1.8 }, channelGroup);
    el('circle', { cx: cx, cy: cy + 11, r: 1.8 }, channelGroup);

    var dGroup = el('g', { 'id': 'mos-diode-' + name, 'class': 'mos-diode state-off' }, g);
    var dx = cx + 12;
    el('line', { x1: cx, y1: cy - 13, x2: dx, y2: cy - 13, 'stroke-width': 1.3 }, dGroup);
    el('line', { x1: cx, y1: cy + 13, x2: dx, y2: cy + 13, 'stroke-width': 1.3 }, dGroup);
    el('line', { x1: dx, y1: cy - 13, x2: dx, y2: cy + 13, 'stroke-width': 1.3 }, dGroup);

    if (dir > 0) {
      el('polygon', { points: (dx - 5) + ',' + (cy + 4) + ' ' + (dx + 5) + ',' + (cy + 4) + ' ' + dx + ',' + (cy - 5) }, dGroup);
      el('line', { x1: dx - 5, y1: cy - 5, x2: dx + 5, y2: cy - 5, 'stroke-width': 1.8 }, dGroup);
    } else {
      el('polygon', { points: (dx - 5) + ',' + (cy - 4) + ' ' + (dx + 5) + ',' + (cy - 4) + ' ' + dx + ',' + (cy + 5) }, dGroup);
      el('line', { x1: dx - 5, y1: cy + 5, x2: dx + 5, y2: cy + 5, 'stroke-width': 1.8 }, dGroup);
    }

    var lx = labelSide === 'left' ? cx - 26 : cx + 24;
    var anchor = labelSide === 'left' ? 'end' : 'start';
    txt(name, { x: lx, y: cy + 2, 'text-anchor': anchor, 'class': 'topo-sw-label', 'id': 'mos-lbl-' + name }, g);
    txt('', { x: lx, y: cy + 13, 'text-anchor': anchor, 'class': 'topo-sw-sub', 'id': 'mos-sub-' + name }, g);
    return g;
  }

  function drawBidirectionalSwitch(parent, baseName, cx, yTop, yBot, labelSide) {
    var yMid = 0.5 * (yTop + yBot);
    var halfUnit = (yMid - yTop) * 0.5 - 2;
    var cyA = 0.5 * (yTop + yMid);
    var cyB = 0.5 * (yMid + yBot);

    el('rect', {
      x: cx - 30, y: yTop + 2, width: 60, height: (yBot - yTop) - 4, rx: 8,
      'class': 'bidir-cell-box'
    }, parent);

    drawSingleMosfet(parent, baseName + 'a', cx, cyA, halfUnit, +1, labelSide);
    drawSingleMosfet(parent, baseName + 'b', cx, cyB, halfUnit, -1, labelSide);
    el('circle', { cx: cx, cy: yMid, r: 2.5, 'class': 'wire-node' }, parent);

    var qx = labelSide === 'left' ? cx - 35 : cx + 35;
    var qAnchor = labelSide === 'left' ? 'end' : 'start';
    txt(baseName, { x: qx, y: yMid - 10, 'text-anchor': qAnchor, 'class': 'topo-q-title' }, parent);
  }

  function init(containerId, onSelectSwitch) {
    var container = document.getElementById(containerId);
    if (!container) return;
    onSelectSwitchCb = onSelectSwitch;
    container.innerHTML = '';

    var svg = el('svg', {
      viewBox: '0 0 1240 468',
      'class': 'topology-svg',
      'id': 'dab-cyclo-svg'
    }, container);
    svgEl = svg;

    // Zone boxes
    el('rect', { x: 12, y: 14, width: 326, height: 438, rx: 10, 'class': 'topo-zone' }, svg);
    txt('DC 端口与原边全桥 (S1–S4)', { x: 24, y: 34, 'class': 'topo-zone-title' }, svg);

    el('rect', { x: 346, y: 14, width: 334, height: 438, rx: 10, 'class': 'topo-zone' }, svg);
    txt('高频隔离与副边谐振槽 (Tr · Lm · Lr · Cr)', { x: 358, y: 34, 'class': 'topo-zone-title' }, svg);

    el('rect', { x: 688, y: 14, width: 356, height: 438, rx: 10, 'class': 'topo-zone' }, svg);
    txt('副边全桥周波矩阵 (4×双向开关 / 8 MOS)', { x: 700, y: 34, 'class': 'topo-zone-title' }, svg);

    el('rect', { x: 1052, y: 14, width: 176, height: 438, rx: 10, 'class': 'topo-zone' }, svg);
    txt('AC 滤波与电网端口', { x: 1064, y: 34, 'class': 'topo-zone-title' }, svg);

    // --- 1. DC Source, Cdc & Primary Full-Bridge ---
    // DC Bus rails: Top y=74, Bottom y=376 (x=54..294)
    el('line', { x1: 54, y1: 74, x2: 294, y2: 74, 'class': 'wire-bus' }, svg);
    el('line', { x1: 54, y1: 376, x2: 294, y2: 376, 'class': 'wire-bus' }, svg);

    // DC Source x=54
    el('line', { x1: 54, y1: 74, x2: 54, y2: 192, 'class': 'wire-base' }, svg);
    el('line', { x1: 54, y1: 258, x2: 54, y2: 376, 'class': 'wire-base' }, svg);
    el('circle', { cx: 54, cy: 225, r: 28, 'class': 'source-circle' }, svg);
    txt('+', { x: 54, y: 210, 'text-anchor': 'middle', 'class': 'topo-sym-sign' }, svg);
    txt('−', { x: 54, y: 247, 'text-anchor': 'middle', 'class': 'topo-sym-sign' }, svg);
    txt('Vdc', { x: 54, y: 229, 'text-anchor': 'middle', 'class': 'topo-source-lbl' }, svg);
    txt('400 V', { x: 54, y: 271, 'text-anchor': 'middle', 'class': 'topo-probe-val', 'id': 'probe-vdc' }, svg);

    // Cdc x=116
    el('line', { x1: 116, y1: 74, x2: 116, y2: 215, 'class': 'wire-base' }, svg);
    el('line', { x1: 116, y1: 235, x2: 116, y2: 376, 'class': 'wire-base' }, svg);
    el('line', { x1: 103, y1: 215, x2: 129, y2: 215, 'class': 'comp-cap' }, svg);
    el('line', { x1: 103, y1: 235, x2: 129, y2: 235, 'class': 'comp-cap' }, svg);
    txt('Cdc', { x: 100, y: 228, 'text-anchor': 'end', 'class': 'topo-comp-lbl' }, svg);

    // Leg A (x=184) & Leg B (x=294)
    el('line', { x1: 184, y1: 74, x2: 184, y2: 105, 'class': 'wire-base' }, svg);
    el('line', { x1: 184, y1: 175, x2: 184, y2: 275, 'class': 'wire-base' }, svg);
    el('line', { x1: 184, y1: 345, x2: 184, y2: 376, 'class': 'wire-base' }, svg);
    drawSingleMosfet(svg, 'S1', 184, 140, 35, +1, 'left');
    drawSingleMosfet(svg, 'S2', 184, 310, 35, +1, 'left');

    el('line', { x1: 294, y1: 74, x2: 294, y2: 105, 'class': 'wire-base' }, svg);
    el('line', { x1: 294, y1: 175, x2: 294, y2: 275, 'class': 'wire-base' }, svg);
    el('line', { x1: 294, y1: 345, x2: 294, y2: 376, 'class': 'wire-base' }, svg);
    drawSingleMosfet(svg, 'S3', 294, 140, 35, +1, 'right');
    drawSingleMosfet(svg, 'S4', 294, 310, 35, +1, 'right');

    el('circle', { cx: 184, cy: 196, r: 3.5, 'class': 'wire-node' }, svg);
    txt('a', { x: 174, y: 192, 'text-anchor': 'end', 'class': 'topo-node-lbl' }, svg);
    el('circle', { cx: 294, cy: 266, r: 3.5, 'class': 'wire-node' }, svg);
    txt('b', { x: 304, y: 280, 'text-anchor': 'start', 'class': 'topo-node-lbl' }, svg);

    // --- 2. Primary AC Leads + Primary Lm + Transformer Tr + Secondary Lm + Lr & Cr ---
    // Top lead a(184,196) -> Tr pri top(424,196)
    el('line', { x1: 184, y1: 196, x2: 424, y2: 196, 'class': 'wire-base' }, svg);
    // Bot lead Tr pri bot(424,266) -> b(294,266)
    el('line', { x1: 294, y1: 266, x2: 424, y2: 266, 'class': 'wire-base' }, svg);

    // Primary-Side Magnetizing Inductance Lm,p (x=378, y=196..266) - shown in DC->AC
    var gLmPri = el('g', { 'id': 'branch-lm-pri' }, svg);
    el('circle', { cx: 378, cy: 196, r: 3, 'class': 'wire-node' }, gLmPri);
    el('circle', { cx: 378, cy: 266, r: 3, 'class': 'wire-node' }, gLmPri);
    el('line', { x1: 378, y1: 196, x2: 378, y2: 211, 'class': 'wire-base' }, gLmPri);
    el('path', {
      d: 'M 378 211 Q 366 217 378 223 Q 366 229 378 235 Q 366 241 378 247 Q 366 253 378 259',
      'class': 'comp-mag'
    }, gLmPri);
    el('line', { x1: 378, y1: 259, x2: 378, y2: 266, 'class': 'wire-base' }, gLmPri);
    txt('Lm,p', { x: 363, y: 228, 'text-anchor': 'end', 'class': 'topo-mag-lbl' }, gLmPri);
    txt('600µH', { x: 363, y: 241, 'text-anchor': 'end', 'class': 'topo-probe-sm', 'id': 'probe-lmp' }, gLmPri);
    createFlowBranch(gLmPri, 'lm-pri', 378, 198, 378, 264, 378, 232, 392, 235, 'start');

    // Transformer Tr (center x=446)
    el('line', { x1: 424, y1: 196, x2: 424, y2: 266, 'class': 'comp-winding' }, svg);
    el('line', { x1: 442, y1: 182, x2: 442, y2: 280, 'class': 'comp-core' }, svg);
    el('line', { x1: 449, y1: 182, x2: 449, y2: 280, 'class': 'comp-core' }, svg);
    el('circle', { cx: 417, cy: 204, r: 2.8, 'class': 'tr-dot' }, svg);
    el('circle', { cx: 474, cy: 204, r: 2.8, 'class': 'tr-dot' }, svg);
    el('line', { x1: 467, y1: 196, x2: 467, y2: 266, 'class': 'comp-winding' }, svg);
    txt('Tr (n:1)', { x: 446, y: 170, 'text-anchor': 'middle', 'class': 'topo-comp-lbl', 'id': 'probe-n-ratio' }, svg);

    // Secondary AC lines: top (467,196) -> Lr(542..594) -> Cr(614..626) -> c(764,196)
    el('line', { x1: 467, y1: 196, x2: 542, y2: 196, 'class': 'wire-base' }, svg);
    // Secondary-Side Magnetizing Inductance Lm,s (x=504, y=196..266) - shown in AC->DC
    var gLmSec = el('g', { 'id': 'branch-lm-sec', 'class': 'hidden' }, svg);
    el('circle', { cx: 504, cy: 196, r: 3, 'class': 'wire-node' }, gLmSec);
    el('circle', { cx: 504, cy: 266, r: 3, 'class': 'wire-node' }, gLmSec);
    el('line', { x1: 504, y1: 196, x2: 504, y2: 211, 'class': 'wire-base' }, gLmSec);
    el('path', {
      d: 'M 504 211 Q 492 217 504 223 Q 492 229 504 235 Q 492 241 504 247 Q 492 253 504 259',
      'class': 'comp-mag'
    }, gLmSec);
    el('line', { x1: 504, y1: 259, x2: 504, y2: 266, 'class': 'wire-base' }, gLmSec);
    txt('Lm,s', { x: 516, y: 228, 'text-anchor': 'start', 'class': 'topo-mag-lbl' }, gLmSec);
    txt('384µH', { x: 516, y: 241, 'text-anchor': 'start', 'class': 'topo-probe-sm', 'id': 'probe-lms' }, gLmSec);
    createFlowBranch(gLmSec, 'lm-sec', 504, 198, 504, 264, 504, 232, 490, 235, 'end');

    // Resonant Inductor Lr (542..594)
    el('path', {
      d: 'M 542 196 Q 548.5 180 555 196 Q 561.5 180 568 196 Q 574.5 180 581 196 Q 587.5 180 594 196',
      'class': 'comp-inductor'
    }, svg);
    txt('Lr (副边)', { x: 568, y: 173, 'text-anchor': 'middle', 'class': 'topo-comp-lbl' }, svg);
    el('line', { x1: 594, y1: 196, x2: 614, y2: 196, 'class': 'wire-base' }, svg);

    // Resonant Capacitor Cr (614..626)
    el('line', { x1: 614, y1: 183, x2: 614, y2: 209, 'class': 'comp-cap' }, svg);
    el('line', { x1: 626, y1: 183, x2: 626, y2: 209, 'class': 'comp-cap' }, svg);
    txt('Cr (副边)', { x: 620, y: 173, 'text-anchor': 'middle', 'class': 'topo-comp-lbl' }, svg);
    txt('vCr: 0 V', { x: 620, y: 224, 'text-anchor': 'middle', 'class': 'topo-probe-sm', 'id': 'probe-vcr' }, svg);
    el('line', { x1: 626, y1: 196, x2: 764, y2: 196, 'class': 'wire-base' }, svg);

    // Secondary lower return (942,266) -> (467,266)
    el('line', { x1: 467, y1: 266, x2: 942, y2: 266, 'class': 'wire-base' }, svg);

    // Tank Probe Box (y=316..420)
    el('rect', { x: 356, y: 314, width: 314, height: 124, rx: 8, 'class': 'probe-box' }, svg);
    txt('vab: +400 V', { x: 368, y: 334, 'class': 'topo-probe-val', 'id': 'probe-vab' }, svg);
    txt('ip: +12.4 A', { x: 520, y: 334, 'class': 'topo-probe-val', 'id': 'probe-ip' }, svg);
    txt('vcd: +311 V', { x: 368, y: 354, 'class': 'topo-probe-val', 'id': 'probe-vcd' }, svg);
    txt('ir: +15.5 A', { x: 520, y: 354, 'class': 'topo-probe-val', 'id': 'probe-ir' }, svg);
    txt('im: +0.5 A (原边侧)', { x: 368, y: 374, 'class': 'topo-probe-sm', 'id': 'probe-im' }, svg);
    txt('fr = 79.6 kHz (Fn=1.26)', { x: 368, y: 394, 'class': 'topo-probe-sm', 'id': 'probe-fr' }, svg);
    txt('Lm 模式: DC→AC (原边励磁 Lm,p)', { x: 368, y: 414, 'class': 'topo-probe-sm', 'id': 'probe-lm-mode' }, svg);

    // --- 3. Secondary Cycloconverter Bridge: Leg C (x=764) & Leg D (x=942) ---
    el('line', { x1: 764, y1: 64, x2: 1166, y2: 64, 'class': 'wire-bus' }, svg);
    el('line', { x1: 764, y1: 386, x2: 1166, y2: 386, 'class': 'wire-bus' }, svg);

    el('line', { x1: 764, y1: 64, x2: 764, y2: 76, 'class': 'wire-base' }, svg);
    el('line', { x1: 764, y1: 212, x2: 764, y2: 238, 'class': 'wire-base' }, svg);
    el('line', { x1: 764, y1: 374, x2: 764, y2: 386, 'class': 'wire-base' }, svg);
    drawBidirectionalSwitch(svg, 'Q1', 764, 76, 212, 'left');
    drawBidirectionalSwitch(svg, 'Q2', 764, 238, 374, 'left');

    el('line', { x1: 942, y1: 64, x2: 942, y2: 76, 'class': 'wire-base' }, svg);
    el('line', { x1: 942, y1: 212, x2: 942, y2: 238, 'class': 'wire-base' }, svg);
    el('line', { x1: 942, y1: 374, x2: 942, y2: 386, 'class': 'wire-base' }, svg);
    drawBidirectionalSwitch(svg, 'Q3', 942, 76, 212, 'right');
    drawBidirectionalSwitch(svg, 'Q4', 942, 238, 374, 'right');

    el('circle', { cx: 764, cy: 222, r: 3.5, 'class': 'wire-node' }, svg);
    txt('c', { x: 752, y: 226, 'text-anchor': 'end', 'class': 'topo-node-lbl' }, svg);
    el('circle', { cx: 942, cy: 266, r: 3.5, 'class': 'wire-node' }, svg);
    txt('d', { x: 954, y: 270, 'text-anchor': 'start', 'class': 'topo-node-lbl' }, svg);

    // Polarity Banner
    el('rect', { x: 760, y: 412, width: 212, height: 24, rx: 12, 'class': 'polarity-pill', 'id': 'topo-polarity-pill' }, svg);
    txt('正半周 vac≥0 (Qa高频 / Qb常通)', { x: 866, y: 428, 'text-anchor': 'middle', 'class': 'polarity-text', 'id': 'topo-polarity-text' }, svg);

    // --- 4. AC Filter (Cf, Lf) & AC Grid ---
    el('line', { x1: 1082, y1: 64, x2: 1082, y2: 215, 'class': 'wire-base' }, svg);
    el('line', { x1: 1082, y1: 235, x2: 1082, y2: 386, 'class': 'wire-base' }, svg);
    el('line', { x1: 1070, y1: 215, x2: 1094, y2: 215, 'class': 'comp-cap' }, svg);
    el('line', { x1: 1070, y1: 235, x2: 1094, y2: 235, 'class': 'comp-cap' }, svg);
    txt('Cf', { x: 1066, y: 228, 'text-anchor': 'end', 'class': 'topo-comp-lbl' }, svg);

    el('path', {
      d: 'M 1102 64 Q 1108 48 1114 64 Q 1120 48 1126 64 Q 1132 48 1138 64 Q 1144 48 1150 64',
      'class': 'comp-inductor'
    }, svg);
    txt('Lf', { x: 1126, y: 45, 'text-anchor': 'middle', 'class': 'topo-comp-lbl' }, svg);

    el('line', { x1: 1166, y1: 64, x2: 1166, y2: 192, 'class': 'wire-base' }, svg);
    el('line', { x1: 1166, y1: 258, x2: 1166, y2: 386, 'class': 'wire-base' }, svg);
    el('circle', { cx: 1166, cy: 225, r: 28, 'class': 'source-circle' }, svg);
    el('path', { d: 'M 1150 225 Q 1158 211 1166 225 Q 1174 239 1182 225', 'class': 'ac-sine-icon' }, svg);
    txt('vac(θg)', { x: 1166, y: 184, 'text-anchor': 'middle', 'class': 'topo-source-lbl' }, svg);
    txt('+311 V', { x: 1166, y: 274, 'text-anchor': 'middle', 'class': 'topo-probe-val', 'id': 'probe-vac' }, svg);
    txt('+21.2 A', { x: 1166, y: 292, 'text-anchor': 'middle', 'class': 'topo-probe-val', 'id': 'probe-iac' }, svg);
    txt('θg = 90°', { x: 1166, y: 311, 'text-anchor': 'middle', 'class': 'topo-probe-sm', 'id': 'probe-theta' }, svg);

    // --- 5. Full Closed-Loop Animated Current Paths & Directional Arrows ---
    // DC Source -> Cdc node (horizontal top + bottom return)
    createFlowBranch(svg, 'dc-src', 54, 74, 116, 74, 85, 74, 85, 62, 'middle');
    createFlowBranch(svg, 'dc-src-bot', 116, 376, 54, 376, 85, 376, null, null);
    // Cdc vertical branch (bottom -> top)
    createFlowBranch(svg, 'cdc', 116, 210, 116, 78, 116, 145, 125, 148, 'start');
    // Primary DC bus (Cdc -> Leg A/B)
    createFlowBranch(svg, 'dc-top', 116, 74, 294, 74, 152, 74, 152, 62, 'middle');
    createFlowBranch(svg, 'dc-bot', 294, 376, 116, 376, 152, 376, null, null);

    // Primary Bridge Switch Branches (S1..S4)
    createFlowBranch(svg, 'S1', 184, 76, 184, 194, 184, 92, 168, 95, 'end');
    createFlowBranch(svg, 'S2', 184, 198, 184, 374, 184, 360, 168, 364, 'end');
    createFlowBranch(svg, 'S3', 294, 76, 294, 264, 294, 92, 310, 95, 'start');
    createFlowBranch(svg, 'S4', 294, 268, 294, 374, 294, 360, 310, 364, 'start');

    // Primary AC Leads (a -> Lm,p node & b return)
    createFlowBranch(svg, 'pri-top', 186, 196, 376, 196, 336, 196, 336, 184, 'middle');
    createFlowBranch(svg, 'pri-bot', 376, 266, 296, 266, 336, 266, null, null);

    // Transformer Primary & Secondary Windings
    createFlowBranch(svg, 'tr-pri', 378, 196, 424, 196, 402, 196, 402, 184, 'middle');
    createFlowBranch(svg, 'tr-pri-bot', 424, 266, 378, 266, 402, 266, null, null);
    createFlowBranch(svg, 'tr-sec', 467, 196, 504, 196, 486, 196, 486, 184, 'middle');

    // Secondary Resonant Tank (top through Lr+Cr to c, bottom return from d)
    createFlowBranch(svg, 'res-top', 506, 196, 762, 196, 686, 196, 686, 184, 'middle');
    createFlowBranch(svg, 'res-bot', 940, 266, 467, 266, 686, 266, 686, 282, 'middle');

    // Secondary Bidirectional Switch Branches (Q1..Q4)
    createFlowBranch(svg, 'Q1', 764, 66, 764, 194, 764, 144, 748, 148, 'end');
    createFlowBranch(svg, 'Q2', 764, 238, 764, 384, 764, 306, 748, 310, 'end');
    createFlowBranch(svg, 'Q3', 942, 66, 942, 264, 942, 144, 958, 148, 'start');
    createFlowBranch(svg, 'Q4', 942, 268, 942, 384, 942, 306, 958, 310, 'start');

    // Secondary AC rails, Cf shunt, Lf/Grid loop
    createFlowBranch(svg, 'ac-top', 764, 64, 1082, 64, 1012, 64, 1012, 52, 'middle');
    createFlowBranch(svg, 'ac-bot', 1082, 386, 764, 386, 1012, 386, null, null);
    createFlowBranch(svg, 'cf', 1082, 66, 1082, 214, 1082, 140, 1072, 143, 'end');
    createFlowBranch(svg, 'ac-grid', 1084, 64, 1166, 64, 1126, 80, 1126, 94, 'middle');
    createFlowBranch(svg, 'ac-grid-ret', 1166, 386, 1084, 386, 1126, 386, null, null);

    // Wire click & hover listeners for all 12 MOSFETs
    var mosGroups = svg.querySelectorAll('.mos-unit');
    for (var i = 0; i < mosGroups.length; i++) {
      (function (grp) {
        var sw = grp.getAttribute('data-sw');
        grp.addEventListener('click', function () {
          setSelectedSwitch(sw);
          if (typeof onSelectSwitchCb === 'function') onSelectSwitchCb(sw);
        });
        grp.addEventListener('mouseenter', function (evt) { showTooltip(sw, evt); });
        grp.addEventListener('mousemove', function (evt) { moveTooltip(evt); });
        grp.addEventListener('mouseleave', hideTooltip);
      })(mosGroups[i]);
    }
    setSelectedSwitch(selectedSwitch);
  }

  var lastTooltipData = null;

  function showTooltip(sw, evt) {
    var tip = document.getElementById('topo-tooltip');
    if (!tip || !lastTooltipData) return;
    var cycle = lastTooltipData.cycle;
    var idx = lastTooltipData.sampleIdx;
    var losses = lastTooltipData.losses;
    var d = cycle.dev[sw];
    var z = cycle.zvsInfo[sw];
    var l = losses ? losses.devices[sw] : null;
    var st = d.state[idx];
    var stMeta = STATE_COLORS[st] || STATE_COLORS[0];

    var zvsText = z.status === 'ZVS' ? 'ZVS 软开通' :
      (z.status === 'PARTIAL_ZVS' ? '准 ZVS' :
        (z.status === 'LINE_ON' ? '工频常通' :
          (z.status === 'OFF_IDLE' ? '常断' : '硬开通')));

    tip.innerHTML =
      '<div class="tip-title">' + sw + ' · <span style="color:' + stMeta.color + '">' + stMeta.label + '</span></div>' +
      '<div class="tip-row"><span>瞬时门极 / 开关:</span><strong>g=' + d.gate[idx] + ' (' + zvsText + ')</strong></div>' +
      '<div class="tip-row"><span>瞬时电压 Vds:</span><strong>' + d.vds[idx].toFixed(1) + ' V</strong></div>' +
      '<div class="tip-row"><span>瞬时电流 Id:</span><strong>' + d.iDrain[idx].toFixed(2) + ' A</strong></div>' +
      '<div class="tip-row"><span>周期有效值 Irms:</span><strong>' + z.iRms.toFixed(2) + ' A</strong></div>' +
      (l ? '<div class="tip-row"><span>单管总损耗:</span><strong>' + l.total.toFixed(2) + ' W</strong></div>' : '') +
      '<div class="tip-hint">点击在“单管详析”中查看波形</div>';
    tip.classList.remove('hidden');
    moveTooltip(evt);
  }

  function moveTooltip(evt) {
    var tip = document.getElementById('topo-tooltip');
    if (!tip) return;
    var card = tip.parentElement;
    if (!card) return;
    var rect = card.getBoundingClientRect();
    var x = evt.clientX - rect.left + 14;
    var y = evt.clientY - rect.top + 14;
    if (x + 210 > rect.width) x = x - 220;
    if (y + 150 > rect.height) y = y - 160;
    tip.style.left = Math.max(8, x) + 'px';
    tip.style.top = Math.max(8, y) + 'px';
  }

  function hideTooltip() {
    var tip = document.getElementById('topo-tooltip');
    if (tip) tip.classList.add('hidden');
  }

  function setSelectedSwitch(sw) {
    selectedSwitch = sw;
    if (!svgEl) return;
    var boxes = svgEl.querySelectorAll('.mos-hitbox');
    for (var i = 0; i < boxes.length; i++) boxes[i].classList.remove('selected');
    var target = document.getElementById('mos-box-' + sw);
    if (target) target.classList.add('selected');
  }

  // Update a single wire branch: animated dashes, directional arrow, magnitude text, color
  function updateBranch(id, current, refScale, axis, isDiode) {
    var line = document.getElementById('flow-' + id);
    var arrow = document.getElementById('arrow-' + id);
    var lbl = document.getElementById('lbl-' + id);
    var mag = Math.abs(current);
    var active = mag >= 0.08;

    var color = isDiode ? '#f97316' : (current >= 0 ? '#10b981' : '#06b6d4');

    if (line) {
      if (!active) {
        line.style.opacity = '0.08';
        line.style.strokeWidth = '1.8';
        line.style.stroke = '#475569';
      } else {
        var ratio = Math.min(mag / Math.max(refScale, 1), 1.4);
        line.style.opacity = (0.45 + 0.55 * Math.min(ratio, 1)).toFixed(2);
        line.style.strokeWidth = (2.2 + 2.0 * Math.min(ratio, 1)).toFixed(2);
        line.style.stroke = color;
        var dirSign = current >= 0 ? -1 : 1;
        line.style.strokeDashoffset = (dirSign * dashOffset).toFixed(1);
      }
    }

    if (arrow) {
      if (!active) {
        arrow.classList.add('hidden');
      } else {
        arrow.classList.remove('hidden');
        var ax = parseFloat(arrow.getAttribute('data-ax'));
        var ay = parseFloat(arrow.getAttribute('data-ay'));
        var deg = 0;
        if (axis === 'H') deg = current >= 0 ? 0 : 180;
        else if (axis === 'V') deg = current >= 0 ? 90 : -90;
        else if (axis === 'VU') deg = current >= 0 ? -90 : 90; // positive = UP
        arrow.setAttribute('transform', 'translate(' + ax + ',' + ay + ') rotate(' + deg + ')');
        arrow.style.fill = color;
      }
    }

    if (lbl) {
      if (!active) {
        lbl.textContent = '';
      } else {
        lbl.textContent = mag.toFixed(1) + ' A';
        lbl.style.fill = color;
      }
    }
  }

  function update(cycle, sampleIdx, params, losses, animateTick) {
    if (!svgEl || !cycle) return;
    lastTooltipData = { cycle: cycle, sampleIdx: sampleIdx, losses: losses };
    if (animateTick) dashOffset = (dashOffset + 2.2) % 24;

    var names = DABCyclo.Physics.ALL_SWITCH_NAMES;
    var SC = DABCyclo.Physics.STATE_CODES;

    for (var i = 0; i < names.length; i++) {
      var nm = names[i];
      var st = cycle.dev[nm].state[sampleIdx];
      var chEl = document.getElementById('mos-ch-' + nm);
      var diEl = document.getElementById('mos-diode-' + nm);
      var subEl = document.getElementById('mos-sub-' + nm);

      if (chEl && diEl) {
        chEl.setAttribute('class', 'mos-channel ' + (st === SC.BODY_DIODE ? 'state-off' : STATE_COLORS[st].cls));
        diEl.setAttribute('class', 'mos-diode ' + (st === SC.BODY_DIODE ? 'state-diode' : 'state-off'));
      }
      if (subEl) {
        var zSt = cycle.zvsInfo[nm].status;
        if (st === SC.BODY_DIODE) {
          subEl.textContent = 'Diode';
          subEl.setAttribute('fill', '#f97316');
        } else if (zSt === 'LINE_ON') {
          subEl.textContent = '常通';
          subEl.setAttribute('fill', '#34d399');
        } else if (st === SC.FWD_ON || st === SC.REV_SYNC) {
          subEl.textContent = cycle.dev[nm].iDrain[sampleIdx].toFixed(1) + 'A';
          subEl.setAttribute('fill', st === SC.FWD_ON ? '#10b981' : '#22d3ee');
        } else {
          subEl.textContent = zSt === 'HARD' ? 'HARD' : (zSt === 'ZVS' ? 'ZVS' : '');
          subEl.setAttribute('fill', zSt === 'HARD' ? '#f43f5e' : '#64748b');
        }
      }
    }

    // Show/hide direction-dependent magnetizing inductance branch
    var isDcToAc = params.dir >= 0;
    var gLmPri = document.getElementById('branch-lm-pri');
    var gLmSec = document.getElementById('branch-lm-sec');
    if (gLmPri) gLmPri.classList.toggle('hidden', !isDcToAc);
    if (gLmSec) gLmSec.classList.toggle('hidden', isDcToAc);

    // Update probes
    var setProbe = function (id, text) {
      var node = document.getElementById(id);
      if (node) node.textContent = text;
    };
    setProbe('probe-vdc', params.vdc.toFixed(0) + ' V');
    setProbe('probe-n-ratio', 'Tr (' + params.n.toFixed(2) + ':1)');
    setProbe('probe-lmp', (cycle.lmPri * 1e6).toFixed(0) + 'µH');
    setProbe('probe-lms', (cycle.lmSec * 1e6).toFixed(0) + 'µH');
    setProbe('probe-vcr', 'vCr: ' + (cycle.vcr[sampleIdx] >= 0 ? '+' : '') + cycle.vcr[sampleIdx].toFixed(0) + ' V');
    setProbe('probe-vab', 'vab: ' + (cycle.vab[sampleIdx] >= 0 ? '+' : '') + cycle.vab[sampleIdx].toFixed(0) + ' V');
    setProbe('probe-ip', 'ip: ' + (cycle.ip[sampleIdx] >= 0 ? '+' : '') + cycle.ip[sampleIdx].toFixed(1) + ' A');
    setProbe('probe-vcd', 'vcd: ' + (cycle.vcd[sampleIdx] >= 0 ? '+' : '') + cycle.vcd[sampleIdx].toFixed(0) + ' V');
    setProbe('probe-ir', 'ir: ' + (cycle.ir[sampleIdx] >= 0 ? '+' : '') + cycle.ir[sampleIdx].toFixed(1) + ' A');

    var imVal = isDcToAc ? cycle.imp[sampleIdx] : cycle.ims[sampleIdx];
    setProbe('probe-im', (isDcToAc ? 'im,p: ' : 'im,s: ') + (imVal >= 0 ? '+' : '') + imVal.toFixed(2) + ' A');
    setProbe('probe-fr', 'fr=' + (cycle.tank.fr / 1000).toFixed(1) + 'kHz (Fn=' + cycle.tank.fn.toFixed(2) + ')');
    setProbe('probe-lm-mode', isDcToAc
      ? ('Lm在原边: Lm,p=' + (cycle.lmPri * 1e6).toFixed(0) + 'µH')
      : ('Lm在副边: Lm,s=' + (cycle.lmSec * 1e6).toFixed(0) + 'µH'));

    setProbe('probe-vac', (cycle.mod.vac >= 0 ? '+' : '') + cycle.mod.vac.toFixed(1) + ' V');
    setProbe('probe-iac', (cycle.mod.iacInst >= 0 ? '+' : '') + cycle.mod.iacInst.toFixed(1) + ' A');
    setProbe('probe-theta', 'θg = ' + params.thetaDeg.toFixed(0) + '°');

    // Polarity banner
    var polPill = document.getElementById('topo-polarity-pill');
    var polTxt = document.getElementById('topo-polarity-text');
    if (polPill && polTxt) {
      var pos = cycle.mod.signVac >= 0;
      polTxt.textContent = params.commMode === 'adaptive'
        ? (pos ? '正半周 vac≥0 (Qa高频 / Qb常通)' : '负半周 vac<0 (Qb高频 / Qa常通)')
        : (pos ? '正半周 vac≥0 (四步换流)' : '负半周 vac<0 (四步换流)');
      polPill.setAttribute('class', 'polarity-pill ' + (pos ? 'pol-pos' : 'pol-neg'));
    }

    // --- Full Closed-Loop Current Flow Animations & Magnitudes ---
    var ipScale = Math.max(cycle.metrics.ipPk, 5);
    var irScale = Math.max(cycle.metrics.irPk, 5);
    var ipCur = cycle.ip[sampleIdx];
    var irCur = cycle.ir[sampleIdx];
    var impCur = cycle.imp[sampleIdx];
    var imsCur = cycle.ims[sampleIdx];
    var itrpCur = cycle.itrp[sampleIdx];
    var itrsCur = cycle.itrs[sampleIdx];
    var idcCur = cycle.idc[sampleIdx];
    var idcAvg = cycle.metrics.idcAvg;
    var icdcCur = idcCur - idcAvg;
    var icycCur = cycle.icyc[sampleIdx];
    var iacCur = cycle.mod.iacInst;
    var icfCur = icycCur - iacCur;

    updateBranch('dc-src', idcAvg, ipScale, 'H', false);
    updateBranch('dc-src-bot', idcAvg, ipScale, 'H', false);
    updateBranch('cdc', icdcCur, ipScale, 'VU', false);
    updateBranch('dc-top', idcCur, ipScale, 'H', false);
    updateBranch('dc-bot', idcCur, ipScale, 'H', false);

    updateBranch('S1', cycle.branchI.S1[sampleIdx], ipScale, 'V', cycle.dev.S1.state[sampleIdx] === SC.BODY_DIODE);
    updateBranch('S2', cycle.branchI.S2[sampleIdx], ipScale, 'V', cycle.dev.S2.state[sampleIdx] === SC.BODY_DIODE);
    updateBranch('S3', cycle.branchI.S3[sampleIdx], ipScale, 'V', cycle.dev.S3.state[sampleIdx] === SC.BODY_DIODE);
    updateBranch('S4', cycle.branchI.S4[sampleIdx], ipScale, 'V', cycle.dev.S4.state[sampleIdx] === SC.BODY_DIODE);

    updateBranch('pri-top', ipCur, ipScale, 'H', false);
    updateBranch('pri-bot', ipCur, ipScale, 'H', false);

    if (isDcToAc) {
      updateBranch('lm-pri', impCur, Math.max(ipScale * 0.3, 1), 'V', false);
      updateBranch('lm-sec', 0, 1, 'V', false);
    } else {
      updateBranch('lm-pri', 0, 1, 'V', false);
      updateBranch('lm-sec', imsCur, Math.max(irScale * 0.3, 1), 'V', false);
    }

    updateBranch('tr-pri', itrpCur, ipScale, 'H', false);
    updateBranch('tr-pri-bot', itrpCur, ipScale, 'H', false);
    updateBranch('tr-sec', itrsCur, irScale, 'H', false);

    updateBranch('res-top', irCur, irScale, 'H', false);
    updateBranch('res-bot', irCur, irScale, 'H', false);

    var q1Diode = cycle.dev.Q1a.state[sampleIdx] === SC.BODY_DIODE || cycle.dev.Q1b.state[sampleIdx] === SC.BODY_DIODE;
    var q2Diode = cycle.dev.Q2a.state[sampleIdx] === SC.BODY_DIODE || cycle.dev.Q2b.state[sampleIdx] === SC.BODY_DIODE;
    var q3Diode = cycle.dev.Q3a.state[sampleIdx] === SC.BODY_DIODE || cycle.dev.Q3b.state[sampleIdx] === SC.BODY_DIODE;
    var q4Diode = cycle.dev.Q4a.state[sampleIdx] === SC.BODY_DIODE || cycle.dev.Q4b.state[sampleIdx] === SC.BODY_DIODE;

    updateBranch('Q1', cycle.branchI.Q1[sampleIdx], irScale, 'V', q1Diode);
    updateBranch('Q2', cycle.branchI.Q2[sampleIdx], irScale, 'V', q2Diode);
    updateBranch('Q3', cycle.branchI.Q3[sampleIdx], irScale, 'V', q3Diode);
    updateBranch('Q4', cycle.branchI.Q4[sampleIdx], irScale, 'V', q4Diode);

    updateBranch('ac-top', icycCur, irScale, 'H', false);
    updateBranch('ac-bot', icycCur, irScale, 'H', false);
    updateBranch('cf', icfCur, irScale, 'V', false);
    updateBranch('ac-grid', iacCur, irScale, 'H', false);
    updateBranch('ac-grid-ret', iacCur, irScale, 'H', false);

    // Update real-time text path trace bar
    updatePathTrace(cycle, sampleIdx, params);
  }

  function updatePathTrace(cycle, idx, params) {
    var box = document.getElementById('current-path-trace');
    if (!box) return;
    var SC = DABCyclo.Physics.STATE_CODES;

    function fmtActive(list) {
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var nm = list[i];
        var st = cycle.dev[nm].state[idx];
        var idv = cycle.dev[nm].iDrain[idx];
        if (Math.abs(idv) < 0.08) continue;
        if (st === SC.BODY_DIODE) out.push('<span class="trace-diode">D_' + nm + '(' + Math.abs(idv).toFixed(1) + 'A)</span>');
        else if (st === SC.FWD_ON || st === SC.REV_SYNC) out.push('<span class="trace-mos">' + nm + '(' + idv.toFixed(1) + 'A)</span>');
      }
      return out.length ? out.join(' → ') : '零电流/关断';
    }

    var priActive = fmtActive(['S1', 'S2', 'S3', 'S4']);
    var secActive = fmtActive(['Q1a', 'Q1b', 'Q2a', 'Q2b', 'Q3a', 'Q3b', 'Q4a', 'Q4b']);
    var isDcToAc = params.dir >= 0;
    var lmTag = isDcToAc
      ? 'Lm,p分流 im,p=' + cycle.imp[idx].toFixed(2) + 'A → Tr原边 ' + cycle.itrp[idx].toFixed(1) + 'A'
      : 'Tr副边 ' + cycle.itrs[idx].toFixed(1) + 'A → Lm,s分流 im,s=' + cycle.ims[idx].toFixed(2) + 'A';

    box.innerHTML =
      '<div class="trace-line"><span class="trace-badge">原边实时回路</span> Vdc/Cdc (' + cycle.idc[idx].toFixed(1) + 'A) ⇄ ' +
      priActive + ' ⇄ 原边槽路 ip=' + cycle.ip[idx].toFixed(1) + 'A ⇄ ' + lmTag + '</div>' +
      '<div class="trace-line"><span class="trace-badge sec">副边谐振回路</span> Lr-Cr谐振电流 ir=' + cycle.ir[idx].toFixed(1) + 'A (vCr=' +
      cycle.vcr[idx].toFixed(0) + 'V) ⇄ ' + secActive + ' ⇄ Cf(' + (cycle.icyc[idx] - cycle.mod.iacInst).toFixed(1) +
      'A) / Lf-电网 iac=' + cycle.mod.iacInst.toFixed(1) + 'A</div>';
  }

  DABCyclo.Topology = {
    init: init,
    update: update,
    setSelectedSwitch: setSelectedSwitch
  };
})(window);
