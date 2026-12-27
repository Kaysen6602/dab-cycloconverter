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
  var selectedSwitch = null;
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

  function createFlowBranch(parent, id, x1, y1, x2, y2, arrowX, arrowY, lblX, lblY, lblAnchor, hideLine) {
    if (!hideLine) {
      el('line', {
        x1: x1, y1: y1, x2: x2, y2: y2,
        'class': 'flow-wire',
        'id': 'flow-' + id
      }, parent);
    }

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
      x: cx - 25,
      y: cy - halfH - 1,
      width: 50,
      height: halfH * 2 + 2,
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
    var halfUnit = (yMid - yTop) * 0.5 - 1;
    var cyA = 0.5 * (yTop + yMid);
    var cyB = 0.5 * (yMid + yBot);

    el('rect', {
      x: cx - 28, y: yTop + 1, width: 56, height: (yBot - yTop) - 2, rx: 8,
      'class': 'bidir-cell-box'
    }, parent);

    drawSingleMosfet(parent, baseName + 'a', cx, cyA, halfUnit, +1, labelSide);
    drawSingleMosfet(parent, baseName + 'b', cx, cyB, halfUnit, -1, labelSide);
    el('circle', { cx: cx, cy: yMid, r: 2.4, 'class': 'wire-node' }, parent);

    var qx = labelSide === 'left' ? cx - 34 : cx + 34;
    var qAnchor = labelSide === 'left' ? 'end' : 'start';
    txt(baseName, { x: qx, y: yMid - 8, 'text-anchor': qAnchor, 'class': 'topo-q-title' }, parent);
  }

  function init(containerId, onSelectSwitch) {
    var container = document.getElementById(containerId);
    if (!container) return;
    onSelectSwitchCb = onSelectSwitch;
    container.innerHTML = '';

    var svg = el('svg', {
      viewBox: '0 0 1440 474',
      'class': 'topology-svg',
      'id': 'dab-cyclo-svg'
    }, container);
    svgEl = svg;

    // Zone frames
    el('rect', { x: 12, y: 12, width: 326, height: 448, rx: 10, 'class': 'topo-zone' }, svg);
    txt('DC 端口与原边全桥 (S1–S4)', { x: 24, y: 31, 'class': 'topo-zone-title' }, svg);

    el('rect', { x: 346, y: 12, width: 334, height: 448, rx: 10, 'class': 'topo-zone' }, svg);
    txt('高频隔离与副边谐振槽 (Tr · Lm · Lr · Cr)', { x: 358, y: 31, 'class': 'topo-zone-title' }, svg);

    el('rect', { x: 688, y: 12, width: 356, height: 448, rx: 10, 'class': 'topo-zone' }, svg);
    txt('副边全桥周波矩阵 (4×双向开关 / 8 MOS)', { x: 700, y: 31, 'class': 'topo-zone-title' }, svg);

    el('rect', { x: 1052, y: 12, width: 376, height: 448, rx: 10, 'class': 'topo-zone' }, svg);
    txt('输出电容 Cac + 两级 LC 滤波与 AC 源载', { x: 1064, y: 31, 'class': 'topo-zone-title' }, svg);

    // --- 1. DC Source, Cdc & Primary Full-Bridge ---
    // DC Bus rails: Top y=54, Bottom y=414 (x=54..294)
    el('line', { x1: 54, y1: 54, x2: 294, y2: 54, 'class': 'wire-bus' }, svg);
    el('line', { x1: 54, y1: 414, x2: 294, y2: 414, 'class': 'wire-bus' }, svg);

    // DC Source at x=54, cy=234
    el('line', { x1: 54, y1: 54, x2: 54, y2: 204, 'class': 'wire-base' }, svg);
    el('line', { x1: 54, y1: 264, x2: 54, y2: 414, 'class': 'wire-base' }, svg);
    el('circle', { cx: 54, cy: 234, r: 28, 'class': 'source-circle' }, svg);
    txt('+', { x: 54, y: 219, 'text-anchor': 'middle', 'class': 'topo-sym-sign' }, svg);
    txt('−', { x: 54, y: 256, 'text-anchor': 'middle', 'class': 'topo-sym-sign' }, svg);
    txt('Vdc', { x: 54, y: 238, 'text-anchor': 'middle', 'class': 'topo-source-lbl' }, svg);
    txt('400 V', { x: 54, y: 280, 'text-anchor': 'middle', 'class': 'topo-probe-val', 'id': 'probe-vdc' }, svg);

    // Cdc at x=116
    el('line', { x1: 116, y1: 54, x2: 116, y2: 224, 'class': 'wire-base' }, svg);
    el('line', { x1: 116, y1: 244, x2: 116, y2: 414, 'class': 'wire-base' }, svg);
    el('line', { x1: 103, y1: 224, x2: 129, y2: 224, 'class': 'comp-cap' }, svg);
    el('line', { x1: 103, y1: 244, x2: 129, y2: 244, 'class': 'comp-cap' }, svg);
    txt('Cdc', { x: 100, y: 237, 'text-anchor': 'end', 'class': 'topo-comp-lbl' }, svg);

    // Leg A (x=184): S1 centered y=126 (92..160), S2 centered y=342 (308..376)
    el('line', { x1: 184, y1: 54, x2: 184, y2: 92, 'class': 'wire-base' }, svg);
    el('line', { x1: 184, y1: 160, x2: 184, y2: 308, 'class': 'wire-base' }, svg);
    el('line', { x1: 184, y1: 376, x2: 184, y2: 414, 'class': 'wire-base' }, svg);
    drawSingleMosfet(svg, 'S1', 184, 126, 34, +1, 'left');
    drawSingleMosfet(svg, 'S2', 184, 342, 34, +1, 'left');

    // Leg B (x=294): S3 centered y=126 (92..160), S4 centered y=342 (308..376)
    el('line', { x1: 294, y1: 54, x2: 294, y2: 92, 'class': 'wire-base' }, svg);
    el('line', { x1: 294, y1: 160, x2: 294, y2: 308, 'class': 'wire-base' }, svg);
    el('line', { x1: 294, y1: 376, x2: 294, y2: 414, 'class': 'wire-base' }, svg);
    drawSingleMosfet(svg, 'S3', 294, 126, 34, +1, 'right');
    drawSingleMosfet(svg, 'S4', 294, 342, 34, +1, 'right');

    // Nodes a(184,200) & b(294,268) in clear open corridor
    el('circle', { cx: 184, cy: 200, r: 3.5, 'class': 'wire-node' }, svg);
    txt('a', { x: 173, y: 196, 'text-anchor': 'end', 'class': 'topo-node-lbl' }, svg);
    el('circle', { cx: 294, cy: 268, r: 3.5, 'class': 'wire-node' }, svg);
    txt('b', { x: 305, y: 281, 'text-anchor': 'start', 'class': 'topo-node-lbl' }, svg);

    // --- 2. Primary Tank Leads, Lm,p, Transformer Tr, Lm,s, Lr & Cr ---
    // Top lead a(184,200) -> (424,200) with wire-jump over Leg B vertical wire at x=294
    el('line', { x1: 184, y1: 200, x2: 288, y2: 200, 'class': 'wire-base' }, svg);
    el('path', { d: 'M 288 200 A 6 6 0 0 1 300 200', 'class': 'wire-jump' }, svg);
    el('line', { x1: 300, y1: 200, x2: 424, y2: 200, 'class': 'wire-base' }, svg);
    // Bot lead b(294,268) -> (424,268)
    el('line', { x1: 294, y1: 268, x2: 424, y2: 268, 'class': 'wire-base' }, svg);

    // Primary-Side Magnetizing Inductance Lm,p (x=378, y=200..268) - visible in DC->AC
    var gLmPri = el('g', { 'id': 'branch-lm-pri' }, svg);
    el('circle', { cx: 378, cy: 200, r: 3, 'class': 'wire-node' }, gLmPri);
    el('circle', { cx: 378, cy: 268, r: 3, 'class': 'wire-node' }, gLmPri);
    el('line', { x1: 378, y1: 200, x2: 378, y2: 213, 'class': 'wire-base' }, gLmPri);
    el('path', {
      d: 'M 378 213 Q 366 219 378 225 Q 366 231 378 237 Q 366 243 378 249 Q 366 255 378 261',
      'class': 'comp-mag'
    }, gLmPri);
    el('line', { x1: 378, y1: 261, x2: 378, y2: 268, 'class': 'wire-base' }, gLmPri);
    txt('Lm,p', { x: 363, y: 230, 'text-anchor': 'end', 'class': 'topo-mag-lbl' }, gLmPri);
    txt('600µH', { x: 363, y: 243, 'text-anchor': 'end', 'class': 'topo-probe-sm', 'id': 'probe-lmp' }, gLmPri);
    createFlowBranch(gLmPri, 'lm-pri', 378, 202, 378, 266, 378, 234, 391, 238, 'start');

    // --- 2b. Single High-Frequency Transformer Tr (default) ---
    var gTrSingle = el('g', { 'id': 'topo-tr-single' }, svg);
    el('path', {
      d: 'M 424 200 L 424 206 Q 438 213.5 424 221 Q 438 228.5 424 236 Q 438 243.5 424 251 Q 438 258.5 424 266 L 424 268',
      'class': 'comp-winding'
    }, gTrSingle);
    el('line', { x1: 442, y1: 196, x2: 442, y2: 272, 'class': 'comp-core' }, gTrSingle);
    el('line', { x1: 448, y1: 196, x2: 448, y2: 272, 'class': 'comp-core' }, gTrSingle);
    el('path', {
      d: 'M 466 200 L 466 206 Q 452 213.5 466 221 Q 452 228.5 466 236 Q 452 243.5 466 251 Q 452 258.5 466 266 L 466 268',
      'class': 'comp-winding'
    }, gTrSingle);
    el('circle', { cx: 416, cy: 208, r: 3.1, 'class': 'tr-dot' }, gTrSingle);
    el('circle', { cx: 474, cy: 208, r: 3.1, 'class': 'tr-dot' }, gTrSingle);
    txt('Tr (n:1)', { x: 445, y: 184, 'text-anchor': 'middle', 'class': 'topo-comp-lbl', 'id': 'probe-n-ratio' }, gTrSingle);

    // Optional Single Tr + Lr Shared Core Bridge
    var gShTrLrSingle = el('g', { 'id': 'shared-core-tr-lr-single', 'class': 'hidden' }, gTrSingle);
    el('path', {
      d: 'M 445 194 L 445 156 L 568 156 L 568 182',
      'class': 'shared-core-bridge'
    }, gShTrLrSingle);
    el('rect', { x: 435, y: 192, width: 20, height: 84, rx: 4, 'class': 'shared-core-frame' }, gShTrLrSingle);
    el('rect', { x: 540, y: 180, width: 56, height: 24, rx: 4, 'class': 'shared-core-frame' }, gShTrLrSingle);
    txt('Tr+Lr 共用磁芯', { x: 506, y: 150, 'text-anchor': 'middle', 'class': 'shared-core-lbl', 'id': 'lbl-sh-tr-lr-single' }, gShTrLrSingle);

    // Secondary AC lines: top (466,200) -> Lr(542..594) -> Cr(614..626) -> c(764,200)
    el('line', { x1: 466, y1: 200, x2: 542, y2: 200, 'class': 'wire-base' }, gTrSingle);

    // --- 2c. IPOS Dual-Transformer (Primary Parallel / Secondary Series: T1 + T2) ---
    var gTrIpos = el('g', { 'id': 'topo-tr-ipos', 'class': 'hidden' }, svg);
    // Optional Shared Core ①: T1 & T2 magnetic integration frame
    var gShT1T2 = el('g', { 'id': 'shared-core-t1-t2', 'class': 'hidden' }, gTrIpos);
    el('rect', { x: 437, y: 98, width: 20, height: 194, rx: 5, 'class': 'shared-core-frame' }, gShT1T2);
    el('line', { x1: 447, y1: 166, x2: 447, y2: 222, 'class': 'shared-core-bridge' }, gShT1T2);
    txt('T1/T2 共用', { x: 447, y: 196, 'text-anchor': 'middle', 'class': 'shared-core-lbl', 'id': 'lbl-sh-t1-t2' }, gShT1T2);

    // Optional Shared Core ②: T1(Tr) & Lr magnetic integration bridge
    var gShIposLr = el('g', { 'id': 'shared-core-ipos-lr', 'class': 'hidden' }, gTrIpos);
    el('path', {
      d: 'M 447 100 L 447 72 L 568 72 L 568 182',
      'class': 'shared-core-bridge'
    }, gShIposLr);
    el('rect', { x: 540, y: 180, width: 56, height: 24, rx: 4, 'class': 'shared-core-frame' }, gShIposLr);
    txt('Tr+Lr 共用磁芯', { x: 512, y: 66, 'text-anchor': 'middle', 'class': 'shared-core-lbl', 'id': 'lbl-sh-ipos-lr' }, gShIposLr);

    // Primary parallel split from node a(378,200) and node b(378,268)
    el('circle', { cx: 392, cy: 200, r: 2.8, 'class': 'wire-node' }, gTrIpos);
    el('line', { x1: 378, y1: 200, x2: 392, y2: 200, 'class': 'wire-base' }, gTrIpos);
    el('line', { x1: 392, y1: 200, x2: 392, y2: 108, 'class': 'wire-base' }, gTrIpos);
    el('line', { x1: 392, y1: 108, x2: 426, y2: 108, 'class': 'wire-base' }, gTrIpos);
    el('line', { x1: 392, y1: 200, x2: 392, y2: 226, 'class': 'wire-base' }, gTrIpos);
    el('line', { x1: 392, y1: 226, x2: 426, y2: 226, 'class': 'wire-base' }, gTrIpos);

    el('circle', { cx: 408, cy: 268, r: 2.8, 'class': 'wire-node' }, gTrIpos);
    el('line', { x1: 378, y1: 268, x2: 408, y2: 268, 'class': 'wire-base' }, gTrIpos);
    el('line', { x1: 408, y1: 268, x2: 408, y2: 282, 'class': 'wire-base' }, gTrIpos);
    el('line', { x1: 408, y1: 282, x2: 426, y2: 282, 'class': 'wire-base' }, gTrIpos);
    // T1_p- goes up from (408,268) jumping over T2_p+ wire at y=226
    el('line', { x1: 408, y1: 268, x2: 408, y2: 232, 'class': 'wire-base' }, gTrIpos);
    el('path', { d: 'M 408 232 A 6 6 0 0 1 408 220', 'class': 'wire-jump' }, gTrIpos);
    el('line', { x1: 408, y1: 220, x2: 408, y2: 162, 'class': 'wire-base' }, gTrIpos);
    el('line', { x1: 408, y1: 162, x2: 426, y2: 162, 'class': 'wire-base' }, gTrIpos);

    // T1 Transformer (top: y=108..162)
    el('path', {
      d: 'M 426 108 L 426 112 Q 438 118 426 124 Q 438 130 426 136 Q 438 142 426 148 Q 438 154 426 160 L 426 162',
      'class': 'comp-winding'
    }, gTrIpos);
    el('line', { x1: 444, y1: 104, x2: 444, y2: 166, 'class': 'comp-core' }, gTrIpos);
    el('line', { x1: 450, y1: 104, x2: 450, y2: 166, 'class': 'comp-core' }, gTrIpos);
    el('path', {
      d: 'M 468 108 L 468 112 Q 456 118 468 124 Q 456 130 468 136 Q 456 142 468 148 Q 456 154 468 160 L 468 162',
      'class': 'comp-winding'
    }, gTrIpos);
    el('circle', { cx: 419, cy: 115, r: 2.6, 'class': 'tr-dot' }, gTrIpos);
    el('circle', { cx: 475, cy: 115, r: 2.6, 'class': 'tr-dot' }, gTrIpos);
    txt('T1 (1:3.5)', { x: 447, y: 94, 'text-anchor': 'middle', 'class': 'topo-comp-lbl', 'id': 'probe-t1-ratio' }, gTrIpos);

    // T2 Transformer (bottom: y=226..282)
    el('path', {
      d: 'M 426 226 L 426 231 Q 438 237 426 243 Q 438 249 426 255 Q 438 261 426 267 Q 438 273 426 279 L 426 282',
      'class': 'comp-winding'
    }, gTrIpos);
    el('line', { x1: 444, y1: 222, x2: 444, y2: 286, 'class': 'comp-core' }, gTrIpos);
    el('line', { x1: 450, y1: 222, x2: 450, y2: 286, 'class': 'comp-core' }, gTrIpos);
    el('path', {
      d: 'M 468 226 L 468 231 Q 456 237 468 243 Q 456 249 468 255 Q 456 261 468 267 Q 456 273 468 279 L 468 282',
      'class': 'comp-winding'
    }, gTrIpos);
    el('circle', { cx: 419, cy: 233, r: 2.6, 'class': 'tr-dot' }, gTrIpos);
    el('circle', { cx: 475, cy: 233, r: 2.6, 'class': 'tr-dot' }, gTrIpos);
    txt('T2 (1:3.5)', { x: 447, y: 214, 'text-anchor': 'middle', 'class': 'topo-comp-lbl', 'id': 'probe-t2-ratio' }, gTrIpos);

    // Secondary series link: T1_s-(468,162) -> T2_s+(468,226)
    el('path', { d: 'M 468 162 L 478 162 L 478 226 L 468 226', 'class': 'wire-base' }, gTrIpos);
    // Secondary output leads to Lm,s / Lr / return
    el('path', { d: 'M 468 108 L 490 108 L 490 200 L 542 200', 'class': 'wire-base' }, gTrIpos);
    el('path', { d: 'M 468 282 L 490 282 L 490 268 L 504 268', 'class': 'wire-base' }, gTrIpos);
    txt('原边并联 / 副边串联', { x: 447, y: 302, 'text-anchor': 'middle', 'class': 'topo-probe-sm' }, gTrIpos);

    // IPOS flow branches
    createFlowBranch(gTrIpos, 'tr1-pri', 392, 108, 426, 108, 408, 108, 406, 98, 'middle');
    createFlowBranch(gTrIpos, 'tr2-pri', 392, 226, 426, 226, 408, 226, 404, 217, 'end');
    createFlowBranch(gTrIpos, 'tr1-pri-coil', 426, 110, 426, 160, 415, 135, null, null, null, true);
    createFlowBranch(gTrIpos, 'tr2-pri-coil', 426, 228, 426, 280, 415, 254, null, null, null, true);
    createFlowBranch(gTrIpos, 'tr1-sec-coil', 468, 160, 468, 110, 480, 135, null, null, null, true);
    createFlowBranch(gTrIpos, 'tr2-sec-coil', 468, 280, 468, 228, 480, 254, null, null, null, true);
    createFlowBranch(gTrIpos, 'tr-ipos-series', 478, 224, 478, 164, 478, 194, 492, 191, 'start');
    // Secondary-Side Magnetizing Inductance Lm,s (x=504, y=200..268) - visible in AC->DC
    var gLmSec = el('g', { 'id': 'branch-lm-sec', 'class': 'hidden' }, svg);
    el('circle', { cx: 504, cy: 200, r: 3, 'class': 'wire-node' }, gLmSec);
    el('circle', { cx: 504, cy: 268, r: 3, 'class': 'wire-node' }, gLmSec);
    el('line', { x1: 504, y1: 200, x2: 504, y2: 213, 'class': 'wire-base' }, gLmSec);
    el('path', {
      d: 'M 504 213 Q 492 219 504 225 Q 492 231 504 237 Q 492 243 504 249 Q 492 255 504 261',
      'class': 'comp-mag'
    }, gLmSec);
    el('line', { x1: 504, y1: 261, x2: 504, y2: 268, 'class': 'wire-base' }, gLmSec);
    txt('Lm,s', { x: 516, y: 230, 'text-anchor': 'start', 'class': 'topo-mag-lbl' }, gLmSec);
    txt('384µH', { x: 516, y: 243, 'text-anchor': 'start', 'class': 'topo-probe-sm', 'id': 'probe-lms' }, gLmSec);
    createFlowBranch(gLmSec, 'lm-sec', 504, 202, 504, 266, 504, 234, 491, 238, 'end');

    // Resonant Inductor Lr (542..594)
    el('path', {
      d: 'M 542 200 Q 548.5 184 555 200 Q 561.5 184 568 200 Q 574.5 184 581 200 Q 587.5 184 594 200',
      'class': 'comp-inductor'
    }, svg);
    txt('Lr (副边)', { x: 568, y: 175, 'text-anchor': 'middle', 'class': 'topo-comp-lbl' }, svg);
    el('line', { x1: 594, y1: 200, x2: 614, y2: 200, 'class': 'wire-base' }, svg);

    // Resonant Capacitor Cr (614..626)
    el('line', { x1: 614, y1: 187, x2: 614, y2: 213, 'class': 'comp-cap' }, svg);
    el('line', { x1: 626, y1: 187, x2: 626, y2: 213, 'class': 'comp-cap' }, svg);
    txt('Cr (副边)', { x: 620, y: 175, 'text-anchor': 'middle', 'class': 'topo-comp-lbl' }, svg);
    txt('vCr: 0 V', { x: 620, y: 228, 'text-anchor': 'middle', 'class': 'topo-probe-sm', 'id': 'probe-vcr' }, svg);
    el('line', { x1: 626, y1: 200, x2: 764, y2: 200, 'class': 'wire-base' }, svg);

    // Secondary lower return d(942,268) -> (466,268) with wire-jump over Leg C vertical wire at x=764
    el('line', { x1: 466, y1: 268, x2: 758, y2: 268, 'class': 'wire-base' }, svg);
    el('path', { d: 'M 758 268 A 6 6 0 0 1 770 268', 'class': 'wire-jump' }, svg);
    el('line', { x1: 770, y1: 268, x2: 942, y2: 268, 'class': 'wire-base' }, svg);

    // Tank Probe Box
    el('rect', { x: 356, y: 316, width: 314, height: 126, rx: 8, 'class': 'probe-box' }, svg);
    txt('vab: +400 V', { x: 368, y: 336, 'class': 'topo-probe-val', 'id': 'probe-vab' }, svg);
    txt('ip: +12.4 A', { x: 520, y: 336, 'class': 'topo-probe-val', 'id': 'probe-ip' }, svg);
    txt('vcd: +311 V', { x: 368, y: 356, 'class': 'topo-probe-val', 'id': 'probe-vcd' }, svg);
    txt('ir: +15.5 A', { x: 520, y: 356, 'class': 'topo-probe-val', 'id': 'probe-ir' }, svg);
    txt('im: +0.5 A', { x: 368, y: 376, 'class': 'topo-probe-sm', 'id': 'probe-im' }, svg);
    txt('fr = 79.6 kHz (Fn=1.26)', { x: 368, y: 396, 'class': 'topo-probe-sm', 'id': 'probe-fr' }, svg);
    txt('Lm 模式: DC→AC (原边励磁 Lm,p)', { x: 368, y: 416, 'class': 'topo-probe-sm', 'id': 'probe-lm-mode' }, svg);

    // --- 3. Secondary Cycloconverter Bridge: Leg C (x=764) & Leg D (x=942) ---
    el('line', { x1: 764, y1: 54, x2: 1364, y2: 54, 'class': 'wire-bus' }, svg);
    el('line', { x1: 764, y1: 414, x2: 1364, y2: 414, 'class': 'wire-bus' }, svg);

    // Leg C: Q1 (64..186), Q2 (282..404) -> corridor 186..282 completely open
    el('line', { x1: 764, y1: 54, x2: 764, y2: 64, 'class': 'wire-base' }, svg);
    el('line', { x1: 764, y1: 186, x2: 764, y2: 282, 'class': 'wire-base' }, svg);
    el('line', { x1: 764, y1: 404, x2: 764, y2: 414, 'class': 'wire-base' }, svg);
    drawBidirectionalSwitch(svg, 'Q1', 764, 64, 186, 'left');
    drawBidirectionalSwitch(svg, 'Q2', 764, 282, 404, 'left');

    // Leg D: Q3 (64..186), Q4 (282..404)
    el('line', { x1: 942, y1: 54, x2: 942, y2: 64, 'class': 'wire-base' }, svg);
    el('line', { x1: 942, y1: 186, x2: 942, y2: 282, 'class': 'wire-base' }, svg);
    el('line', { x1: 942, y1: 404, x2: 942, y2: 414, 'class': 'wire-base' }, svg);
    drawBidirectionalSwitch(svg, 'Q3', 942, 64, 186, 'right');
    drawBidirectionalSwitch(svg, 'Q4', 942, 282, 404, 'right');

    el('circle', { cx: 764, cy: 200, r: 3.5, 'class': 'wire-node' }, svg);
    txt('c', { x: 752, y: 196, 'text-anchor': 'end', 'class': 'topo-node-lbl' }, svg);
    el('circle', { cx: 942, cy: 268, r: 3.5, 'class': 'wire-node' }, svg);
    txt('d', { x: 954, y: 272, 'text-anchor': 'start', 'class': 'topo-node-lbl' }, svg);

    // Polarity Banner
    el('rect', { x: 760, y: 426, width: 212, height: 22, rx: 11, 'class': 'polarity-pill', 'id': 'topo-polarity-pill' }, svg);
    txt('正半周 vac≥0 (Qa高频 / Qb常通)', { x: 866, y: 441, 'text-anchor': 'middle', 'class': 'polarity-text', 'id': 'topo-polarity-text' }, svg);

    // --- 4. Output Shunt Cac + 2-Stage LC Filter (Lf1-Cf1, Lf2-Cf2) & AC Grid ---
    // Cac shunt at x=1082
    el('line', { x1: 1082, y1: 54, x2: 1082, y2: 224, 'class': 'wire-base' }, svg);
    el('line', { x1: 1082, y1: 244, x2: 1082, y2: 414, 'class': 'wire-base' }, svg);
    el('line', { x1: 1070, y1: 224, x2: 1094, y2: 224, 'class': 'comp-cap' }, svg);
    el('line', { x1: 1070, y1: 244, x2: 1094, y2: 244, 'class': 'comp-cap' }, svg);
    txt('Cac', { x: 1064, y: 237, 'text-anchor': 'end', 'class': 'topo-comp-lbl' }, svg);

    // Stage 1: Lf1 (x=1100..1146) + Cf1 (x=1172)
    el('path', {
      d: 'M 1100 54 Q 1106 38 1112 54 Q 1118 38 1124 54 Q 1130 38 1136 54 Q 1142 38 1148 54',
      'class': 'comp-inductor'
    }, svg);
    txt('Lf1', { x: 1124, y: 36, 'text-anchor': 'middle', 'class': 'topo-comp-lbl' }, svg);
    el('line', { x1: 1172, y1: 54, x2: 1172, y2: 224, 'class': 'wire-base' }, svg);
    el('line', { x1: 1172, y1: 244, x2: 1172, y2: 414, 'class': 'wire-base' }, svg);
    el('line', { x1: 1160, y1: 224, x2: 1184, y2: 224, 'class': 'comp-cap' }, svg);
    el('line', { x1: 1160, y1: 244, x2: 1184, y2: 244, 'class': 'comp-cap' }, svg);
    txt('Cf1', { x: 1154, y: 237, 'text-anchor': 'end', 'class': 'topo-comp-lbl' }, svg);

    // Stage 2: Lf2 (x=1196..1244) + Cf2 (x=1268)
    el('path', {
      d: 'M 1196 54 Q 1202 38 1208 54 Q 1214 38 1220 54 Q 1226 38 1232 54 Q 1238 38 1244 54',
      'class': 'comp-inductor'
    }, svg);
    txt('Lf2', { x: 1220, y: 36, 'text-anchor': 'middle', 'class': 'topo-comp-lbl' }, svg);
    el('line', { x1: 1268, y1: 54, x2: 1268, y2: 224, 'class': 'wire-base' }, svg);
    el('line', { x1: 1268, y1: 244, x2: 1268, y2: 414, 'class': 'wire-base' }, svg);
    el('line', { x1: 1256, y1: 224, x2: 1280, y2: 224, 'class': 'comp-cap' }, svg);
    el('line', { x1: 1256, y1: 244, x2: 1280, y2: 244, 'class': 'comp-cap' }, svg);
    txt('Cf2', { x: 1250, y: 237, 'text-anchor': 'end', 'class': 'topo-comp-lbl' }, svg);

    // AC Source / Load at x=1364
    el('line', { x1: 1364, y1: 54, x2: 1364, y2: 204, 'class': 'wire-base' }, svg);
    el('line', { x1: 1364, y1: 264, x2: 1364, y2: 414, 'class': 'wire-base' }, svg);
    el('circle', { cx: 1364, cy: 234, r: 28, 'class': 'source-circle' }, svg);
    el('path', { d: 'M 1348 234 Q 1356 220 1364 234 Q 1372 248 1380 234', 'class': 'ac-sine-icon' }, svg);
    txt('vac(θg)', { x: 1364, y: 194, 'text-anchor': 'middle', 'class': 'topo-source-lbl' }, svg);
    txt('+311 V', { x: 1364, y: 282, 'text-anchor': 'middle', 'class': 'topo-probe-val', 'id': 'probe-vac' }, svg);
    txt('+21.2 A', { x: 1364, y: 300, 'text-anchor': 'middle', 'class': 'topo-probe-val', 'id': 'probe-iac' }, svg);
    txt('θg = 90°', { x: 1364, y: 318, 'text-anchor': 'middle', 'class': 'topo-probe-sm', 'id': 'probe-theta' }, svg);

    // --- 5. Full KCL-Consistent Closed-Loop Current Paths & Directional Arrows ---
    // Primary DC rails & sources
    createFlowBranch(svg, 'dc-src', 54, 54, 116, 54, 85, 54, 85, 44, 'middle');
    createFlowBranch(svg, 'dc-src-up', 54, 202, 54, 54, 54, 128, 66, 132, 'start');
    createFlowBranch(svg, 'dc-src-bot', 116, 414, 54, 414, 85, 414, null, null);
    createFlowBranch(svg, 'cdc', 116, 222, 116, 56, 116, 128, 124, 132, 'start');
    createFlowBranch(svg, 'cdc-bot', 116, 412, 116, 246, 116, 336, null, null);
    createFlowBranch(svg, 'dc-top-left', 116, 54, 184, 54, 150, 54, 150, 44, 'middle');
    createFlowBranch(svg, 'dc-top-right', 184, 54, 294, 54, 239, 54, 239, 44, 'middle');
    createFlowBranch(svg, 'dc-bot-right', 294, 414, 184, 414, 239, 414, 239, 430, 'middle');
    createFlowBranch(svg, 'dc-bot-left', 184, 414, 116, 414, 150, 414, 150, 430, 'middle');

    // Primary switches (arrows placed cleanly on vertical stubs away from MOSFET boxes)
    createFlowBranch(svg, 'S1', 184, 56, 184, 198, 184, 74, 170, 77, 'end');
    createFlowBranch(svg, 'S2', 184, 202, 184, 412, 184, 396, 170, 400, 'end');
    createFlowBranch(svg, 'S3', 294, 56, 294, 266, 294, 74, 308, 77, 'start');
    createFlowBranch(svg, 'S4', 294, 270, 294, 412, 294, 396, 308, 400, 'start');

    // Primary AC leads -> Lm,p -> Tr primary (single)
    createFlowBranch(svg, 'pri-top', 186, 200, 378, 200, 340, 200, 340, 188, 'middle');
    createFlowBranch(svg, 'pri-bot', 378, 268, 296, 268, 340, 268, null, null);
    createFlowBranch(gTrSingle, 'tr-pri', 378, 200, 424, 200, 400, 200, 400, 188, 'middle');
    createFlowBranch(gTrSingle, 'tr-pri-bot', 424, 268, 378, 268, 400, 268, null, null);
    createFlowBranch(gTrSingle, 'tr-pri-coil', 424, 202, 424, 266, 412, 234, null, null, null, true);

    // Secondary Tr -> Lm,s -> Lr & Cr -> Leg C/D
    createFlowBranch(gTrSingle, 'tr-sec-coil', 466, 266, 466, 202, 478, 234, null, null, null, true);
    createFlowBranch(gTrSingle, 'tr-sec', 466, 200, 504, 200, 485, 200, 485, 188, 'middle');
    createFlowBranch(gTrSingle, 'tr-sec-bot', 504, 268, 466, 268, 485, 268, null, null);
    createFlowBranch(svg, 'res-top', 506, 200, 762, 200, 690, 200, 690, 188, 'middle');
    createFlowBranch(svg, 'res-bot', 940, 268, 506, 268, 690, 268, 690, 284, 'middle');

    // Secondary switches (arrows placed in open corridor stubs near y=190 / y=276)
    createFlowBranch(svg, 'Q1', 764, 56, 764, 198, 764, 192, 748, 194, 'end');
    createFlowBranch(svg, 'Q2', 764, 202, 764, 412, 764, 275, 748, 278, 'end');
    createFlowBranch(svg, 'Q3', 942, 56, 942, 266, 942, 192, 956, 194, 'start');
    createFlowBranch(svg, 'Q4', 942, 270, 942, 412, 942, 275, 956, 278, 'start');

    // Secondary AC rails, Cac, 2-Stage LC Filter & AC grid
    createFlowBranch(svg, 'ac-top-left', 764, 54, 942, 54, 853, 54, 853, 44, 'middle');
    createFlowBranch(svg, 'ac-top-right', 942, 54, 1082, 54, 1012, 54, 1012, 44, 'middle');
    createFlowBranch(svg, 'ac-bot-right', 1082, 414, 942, 414, 1012, 414, 1012, 430, 'middle');
    createFlowBranch(svg, 'ac-bot-left', 942, 414, 764, 414, 853, 414, null, null);
    createFlowBranch(svg, 'cac', 1082, 56, 1082, 222, 1082, 134, 1072, 138, 'end');
    createFlowBranch(svg, 'cac-bot', 1082, 246, 1082, 412, 1082, 336, null, null);
    createFlowBranch(svg, 'lf1', 1084, 54, 1172, 54, 1124, 70, 1124, 84, 'middle');
    createFlowBranch(svg, 'lf1-ret', 1172, 414, 1084, 414, 1124, 414, null, null);
    createFlowBranch(svg, 'cf1', 1172, 56, 1172, 222, 1172, 134, 1162, 138, 'end');
    createFlowBranch(svg, 'cf1-bot', 1172, 246, 1172, 412, 1172, 336, null, null);
    createFlowBranch(svg, 'lf2', 1174, 54, 1268, 54, 1220, 70, 1220, 84, 'middle');
    createFlowBranch(svg, 'lf2-ret', 1268, 414, 1174, 414, 1220, 414, null, null);
    createFlowBranch(svg, 'cf2', 1268, 56, 1268, 222, 1268, 134, 1258, 138, 'end');
    createFlowBranch(svg, 'cf2-bot', 1268, 246, 1268, 412, 1268, 336, null, null);
    createFlowBranch(svg, 'ac-grid', 1270, 54, 1364, 54, 1317, 54, 1317, 44, 'middle');
    createFlowBranch(svg, 'ac-grid-down', 1364, 56, 1364, 204, 1364, 128, 1376, 132, 'start');
    createFlowBranch(svg, 'ac-grid-ret', 1364, 414, 1270, 414, 1317, 414, null, null);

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
    var zSum = losses && losses.zvsSummary ? losses.zvsSummary[sw] : null;
    var z = cycle.zvsInfo[sw];
    var l = losses ? losses.devices[sw] : null;
    var st = d.state[idx];
    var stMeta = STATE_COLORS[st] || STATE_COLORS[0];

    var zvsText = zSum
      ? (zSum.lineOnPct > 80 ? ('工频常通 ' + zSum.lineOnPct.toFixed(0) + '%')
        : (zSum.status === 'ZVS' ? ('ZVS ' + zSum.zvsPct.toFixed(0) + '%')
          : ('硬开 ' + zSum.hardPct.toFixed(0) + '% (ZVS ' + zSum.zvsPct.toFixed(0) + '%)')))
      : (z.status === 'ZVS' ? 'ZVS 软开通'
        : (z.status === 'PARTIAL_ZVS' ? '准 ZVS'
          : (z.status === 'LINE_ON' ? '工频常通'
            : (z.status === 'OFF_IDLE' ? '常断' : '硬开通'))));
    var iRmsDisp = zSum ? zSum.iRms : z.iRms;
    var iPkDisp = zSum ? zSum.iPk : z.iPk;

    tip.innerHTML =
      '<div class="tip-title">' + sw + ' · <span style="color:' + stMeta.color + '">' + stMeta.label + '</span></div>' +
      '<div class="tip-row"><span>当前时刻 g / Vds / Id:</span><strong>' + d.gate[idx] + ' / ' + d.vds[idx].toFixed(1) + 'V / ' + d.iDrain[idx].toFixed(1) + 'A</strong></div>' +
      '<div class="tip-row"><span>全周期 ZVS 特性:</span><strong>' + zvsText + '</strong></div>' +
      '<div class="tip-row"><span>全周期 Irms / Ipk:</span><strong>' + iRmsDisp.toFixed(2) + ' / ' + iPkDisp.toFixed(1) + ' A</strong></div>' +
      (l ? '<div class="tip-row"><span>单管全周期总损耗:</span><strong>' + l.total.toFixed(2) + ' W</strong></div>' : '') +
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
    selectedSwitch = sw || null;
    if (!svgEl) return;
    var boxes = svgEl.querySelectorAll('.mos-hitbox');
    for (var i = 0; i < boxes.length; i++) boxes[i].classList.remove('selected');
    if (selectedSwitch) {
      var target = document.getElementById('mos-box-' + selectedSwitch);
      if (target) target.classList.add('selected');
    }
  }

  // axis:
  // 'H'  : line x1 < x2, positive current -> RIGHT (0 deg)
  // 'HL' : line x1 > x2, positive current -> LEFT  (180 deg)
  // 'V'  : line y1 < y2, positive current -> DOWN  (90 deg)
  // 'VU' : line y1 > y2, positive current -> UP    (-90 deg)
  // colorMode: 'power' | 'mag' | 'diode' | 'cap'
  // opts: { isCapShunt: boolean, rmsFallback: number }
  function updateBranch(id, current, refScale, axis, colorMode, opts) {
    var line = document.getElementById('flow-' + id);
    var arrow = document.getElementById('arrow-' + id);
    var lbl = document.getElementById('lbl-' + id);
    var mag = Math.abs(current);
    var isCapShunt = !!(opts && opts.isCapShunt);
    var minThresh = isCapShunt ? 0.0005 : 0.08;
    var active = mag >= minThresh;
    var showRmsFallback = isCapShunt && !active && opts && opts.rmsFallback >= 0.0005;

    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    var color = isLight
      ? (colorMode === 'diode' ? '#c2571a'
        : (colorMode === 'mag' ? '#1d6f8a'
          : (colorMode === 'cap' ? '#6b4fa1' : '#1f7a55')))
      : (colorMode === 'diode' ? '#f97316'
        : (colorMode === 'mag' ? '#38bdf8'
          : (colorMode === 'cap' ? '#a78bfa' : '#10b981')));

    if (line) {
      if (!active && !showRmsFallback) {
        line.style.opacity = '0.07';
        line.style.strokeWidth = '1.6';
        line.style.stroke = isLight ? '#6b746d' : '#475569';
      } else if (showRmsFallback) {
        line.style.opacity = '0.32';
        line.style.strokeWidth = '1.8';
        line.style.stroke = color;
        line.style.strokeDashoffset = '0';
      } else {
        var ratio = Math.min(mag / Math.max(refScale, isCapShunt ? 0.1 : 1), 1.4);
        line.style.opacity = (0.48 + 0.52 * Math.min(ratio, 1)).toFixed(2);
        line.style.strokeWidth = (2.0 + 1.9 * Math.min(ratio, 1)).toFixed(2);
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
        else if (axis === 'HL') deg = current >= 0 ? 180 : 0;
        else if (axis === 'V') deg = current >= 0 ? 90 : -90;
        else if (axis === 'VU') deg = current >= 0 ? -90 : 90;
        arrow.setAttribute('transform', 'translate(' + ax + ',' + ay + ') rotate(' + deg + ')');
        arrow.style.fill = color;
      }
    }

    if (lbl) {
      if (active) {
        if (isCapShunt && mag < 1.0) {
          lbl.textContent = (mag * 1000).toFixed(mag < 0.1 ? 1 : 0) + ' mA';
        } else {
          lbl.textContent = mag.toFixed(1) + ' A';
        }
        lbl.style.fill = color;
      } else if (showRmsFallback) {
        var rv = opts.rmsFallback;
        lbl.textContent = '~' + (rv < 1.0 ? ((rv * 1000).toFixed(0) + 'mA') : (rv.toFixed(2) + 'A'));
        lbl.style.fill = color;
      } else {
        lbl.textContent = '';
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
        var isL = document.documentElement.getAttribute('data-theme') === 'light';
        var zSt = cycle.zvsInfo[nm].status;
        if (st === SC.BODY_DIODE) {
          subEl.textContent = 'Diode';
          subEl.setAttribute('fill', isL ? '#c2571a' : '#f97316');
        } else if (zSt === 'LINE_ON') {
          subEl.textContent = '常通';
          subEl.setAttribute('fill', isL ? '#1f7a55' : '#34d399');
        } else if (st === SC.FWD_ON || st === SC.REV_SYNC) {
          subEl.textContent = cycle.dev[nm].iDrain[sampleIdx].toFixed(1) + 'A';
          subEl.setAttribute('fill', st === SC.FWD_ON ? (isL ? '#1f7a55' : '#10b981') : (isL ? '#187b88' : '#22d3ee'));
        } else {
          subEl.textContent = zSt === 'HARD' ? 'HARD' : (zSt === 'ZVS' ? 'ZVS' : '');
          subEl.setAttribute('fill', zSt === 'HARD' ? (isL ? '#b83b4e' : '#f43f5e') : (isL ? '#6b746d' : '#64748b'));
        }
      }
    }

    var isDcToAc = params.dir >= 0;
    var isIpos = !!cycle.isIpos || params.trConfig === 'ipos';
    var mag = params.mag || {};
    var useTrSh = isIpos && !!mag.trSharedCore;
    var useLrTrSh = !!mag.lrTrSharedCore;

    var gLmPri = document.getElementById('branch-lm-pri');
    var gLmSec = document.getElementById('branch-lm-sec');
    if (gLmPri) gLmPri.classList.toggle('hidden', !isDcToAc);
    if (gLmSec) gLmSec.classList.toggle('hidden', isDcToAc);

    var gTrSingle = document.getElementById('topo-tr-single');
    var gTrIpos = document.getElementById('topo-tr-ipos');
    if (gTrSingle) gTrSingle.classList.toggle('hidden', isIpos);
    if (gTrIpos) gTrIpos.classList.toggle('hidden', !isIpos);

    var gShTrLrSingle = document.getElementById('shared-core-tr-lr-single');
    var gShT1T2 = document.getElementById('shared-core-t1-t2');
    var gShIposLr = document.getElementById('shared-core-ipos-lr');
    if (gShTrLrSingle) gShTrLrSingle.classList.toggle('hidden', isIpos || !useLrTrSh);
    if (gShT1T2) gShT1T2.classList.toggle('hidden', !isIpos || !useTrSh);
    if (gShIposLr) gShIposLr.classList.toggle('hidden', !isIpos || !useLrTrSh);

    var setProbe = function (id, text) {
      var node = document.getElementById(id);
      if (node) node.textContent = text;
    };
    var fmtInd = function (henries) {
      var uH = henries * 1e6;
      if (uH >= 999.5) return (uH / 1000).toFixed(2) + 'mH';
      return uH < 100 ? uH.toFixed(1) + 'µH' : uH.toFixed(0) + 'µH';
    };
    var trStr = params.n < 0.99 ? ('1:' + (1 / params.n).toFixed(2)) : (params.n.toFixed(2) + ':1');
    var w1 = typeof cycle.tr1RatioShare === 'number' ? cycle.tr1RatioShare : (typeof mag.tr1RatioShare === 'number' ? mag.tr1RatioShare : 0.5);
    var totalNsNp = 1 / Math.max(params.n, 0.05);
    setProbe('probe-vdc', params.vdc.toFixed(0) + ' V');
    setProbe('probe-n-ratio', 'Tr (' + trStr + ')');
    setProbe('probe-t1-ratio', 'T1 (1:' + (totalNsNp * w1).toFixed(2) + ')');
    setProbe('probe-t2-ratio', 'T2 (1:' + (totalNsNp * (1 - w1)).toFixed(2) + ')');
    setProbe('lbl-sh-t1-t2', mag.trSharePol === 'additive' ? 'T1/T2 叠磁' : 'T1/T2 消磁');
    setProbe('lbl-sh-tr-lr-single', mag.lrTrSharePol === 'additive' ? 'Tr+Lr 叠磁共用' : 'Tr+Lr 消磁共用');
    setProbe('lbl-sh-ipos-lr', mag.lrTrSharePol === 'additive' ? 'T1+Lr 叠磁共用' : 'T1+Lr 消磁共用');
    setProbe('probe-lmp', fmtInd(cycle.lmPri));
    setProbe('probe-lms', fmtInd(cycle.lmSec));
    setProbe('probe-vcr', 'vCr: ' + (cycle.vcr[sampleIdx] >= 0 ? '+' : '') + cycle.vcr[sampleIdx].toFixed(0) + ' V');
    setProbe('probe-vab', 'vab: ' + (cycle.vab[sampleIdx] >= 0 ? '+' : '') + cycle.vab[sampleIdx].toFixed(0) + ' V');
    setProbe('probe-ip', 'ip: ' + (cycle.ip[sampleIdx] >= 0 ? '+' : '') + cycle.ip[sampleIdx].toFixed(1) + ' A');
    setProbe('probe-vcd', 'vcd: ' + (cycle.vcd[sampleIdx] >= 0 ? '+' : '') + cycle.vcd[sampleIdx].toFixed(0) + ' V');
    setProbe('probe-ir', 'ir: ' + (cycle.ir[sampleIdx] >= 0 ? '+' : '') + cycle.ir[sampleIdx].toFixed(1) + ' A');

    var imVal = isDcToAc ? cycle.imp[sampleIdx] : cycle.ims[sampleIdx];
    setProbe('probe-im', (isDcToAc ? 'im,p: ' : 'im,s: ') + (imVal >= 0 ? '+' : '') + imVal.toFixed(2) + ' A');
    setProbe('probe-fr', 'fs=' + ((cycle.fsUsed || params.fs) / 1000).toFixed(1) + 'k / fr=' + (cycle.tank.fr / 1000).toFixed(1) + 'k (Fn=' + cycle.tank.fn.toFixed(2) + ')');
    setProbe('probe-lm-mode', isDcToAc
      ? ('Lm在原边: Lm,p=' + fmtInd(cycle.lmPri))
      : ('Lm在副边: Lm,s=' + fmtInd(cycle.lmSec)));

    setProbe('probe-vac', (cycle.mod.vac >= 0 ? '+' : '') + cycle.mod.vac.toFixed(1) + ' V');
    setProbe('probe-iac', (cycle.mod.iacInst >= 0 ? '+' : '') + cycle.mod.iacInst.toFixed(1) + ' A');
    setProbe('probe-theta', cycle.mod.isFrozen ? '定格瞬时点' : ('θg = ' + (Math.abs(params.thetaDeg - Math.round(params.thetaDeg)) > 1e-3 ? params.thetaDeg.toFixed(1) : Math.round(params.thetaDeg)) + '°'));

    var polPill = document.getElementById('topo-polarity-pill');
    var polTxt = document.getElementById('topo-polarity-text');
    if (polPill && polTxt) {
      var pos = cycle.mod.signVac >= 0;
      polTxt.textContent = params.commMode === 'adaptive'
        ? (pos ? '正半周 vac≥0 (Qa高频 / Qb常通)' : '负半周 vac<0 (Qb高频 / Qa常通)')
        : (pos ? '正半周 vac≥0 (四步换流)' : '负半周 vac<0 (四步换流)');
      polPill.setAttribute('class', 'polarity-pill ' + (pos ? 'pol-pos' : 'pol-neg'));
    }

    // --- KCL-Exact Closed-Loop Current Animations ---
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
    var iRipCur = icycCur - iacCur;
    var fd = losses && losses.filterDetails;
    var k1 = fd && typeof fd.kHf1 === 'number' ? fd.kHf1 : 0.08;
    var k2 = fd && typeof fd.kHf2 === 'number' ? fd.kHf2 : 0.008;
    var wg = 2 * Math.PI * (params.fg || 50);
    var vPeak = Math.SQRT2 * (params.vacRms || 230);
    var thetaRad = (cycle.mod.thetaDeg || 0) * Math.PI / 180;
    var cosTheta = Math.cos(thetaRad);
    var cacVal = mag.cac || 4.7e-6;
    var cf1Val = mag.cf1 || 2.2e-6;
    var cf2Val = mag.cf2 || 1.0e-6;
    var iCacLfInst = wg * cacVal * vPeak * cosTheta;
    var iCf1LfInst = wg * cf1Val * vPeak * cosTheta;
    var iCf2LfInst = wg * cf2Val * vPeak * cosTheta;
    var iCacLfRms = wg * cacVal * (params.vacRms || 230);
    var iCf1LfRms = wg * cf1Val * (params.vacRms || 230);
    var iCf2LfRms = wg * cf2Val * (params.vacRms || 230);

    var icacCur = iCacLfInst + iRipCur * (1 - k1);
    var icf1Cur = iCf1LfInst + iRipCur * (k1 - k2);
    var icf2Cur = iCf2LfInst + iRipCur * k2;
    var iLf2Cur = iacCur + icf2Cur;
    var iLf1Cur = iLf2Cur + icf1Cur;
    var icycRailCur = iLf1Cur + icacCur;

    var iS1 = cycle.branchI.S1[sampleIdx];
    var iS2 = cycle.branchI.S2[sampleIdx];
    var iS3 = cycle.branchI.S3[sampleIdx];
    var iS4 = cycle.branchI.S4[sampleIdx];
    var iQ1 = cycle.branchI.Q1[sampleIdx];
    var iQ2 = cycle.branchI.Q2[sampleIdx];
    var iQ3 = cycle.branchI.Q3[sampleIdx];
    var iQ4 = cycle.branchI.Q4[sampleIdx];

    updateBranch('dc-src', idcAvg, ipScale, 'H', 'power');
    updateBranch('dc-src-up', idcAvg, ipScale, 'VU', 'power');
    updateBranch('dc-src-bot', idcAvg, ipScale, 'HL', 'power');
    updateBranch('cdc', icdcCur, ipScale, 'VU', 'power');
    updateBranch('cdc-bot', icdcCur, ipScale, 'VU', 'power');
    updateBranch('dc-top-left', idcCur, ipScale, 'H', 'power');
    updateBranch('dc-top-right', iS3, ipScale, 'H', 'power');
    updateBranch('dc-bot-right', iS4, ipScale, 'HL', 'power');
    updateBranch('dc-bot-left', idcCur, ipScale, 'HL', 'power');

    updateBranch('S1', iS1, ipScale, 'V', cycle.dev.S1.state[sampleIdx] === SC.BODY_DIODE ? 'diode' : 'power');
    updateBranch('S2', iS2, ipScale, 'V', cycle.dev.S2.state[sampleIdx] === SC.BODY_DIODE ? 'diode' : 'power');
    updateBranch('S3', iS3, ipScale, 'V', cycle.dev.S3.state[sampleIdx] === SC.BODY_DIODE ? 'diode' : 'power');
    updateBranch('S4', iS4, ipScale, 'V', cycle.dev.S4.state[sampleIdx] === SC.BODY_DIODE ? 'diode' : 'power');

    updateBranch('pri-top', ipCur, ipScale, 'H', 'power');
    updateBranch('pri-bot', ipCur, ipScale, 'HL', 'power');

    if (isDcToAc) {
      updateBranch('lm-pri', impCur, Math.max(ipScale * 0.3, 1), 'V', 'mag');
      updateBranch('lm-sec', 0, 1, 'V', 'mag');
    } else {
      updateBranch('lm-pri', 0, 1, 'V', 'mag');
      updateBranch('lm-sec', imsCur, Math.max(irScale * 0.3, 1), 'V', 'mag');
    }

    if (isIpos) {
      var itrp1Cur = cycle.itrp1 ? cycle.itrp1[sampleIdx] : (itrpCur * w1);
      var itrp2Cur = cycle.itrp2 ? cycle.itrp2[sampleIdx] : (itrpCur * (1 - w1));
      updateBranch('tr1-pri', itrp1Cur, Math.max(ipScale * w1, 2), 'H', 'power');
      updateBranch('tr2-pri', itrp2Cur, Math.max(ipScale * (1 - w1), 2), 'H', 'power');
      updateBranch('tr1-pri-coil', itrp1Cur, Math.max(ipScale * w1, 2), 'V', 'power');
      updateBranch('tr2-pri-coil', itrp2Cur, Math.max(ipScale * (1 - w1), 2), 'V', 'power');
      updateBranch('tr1-sec-coil', itrsCur, irScale, 'VU', 'power');
      updateBranch('tr2-sec-coil', itrsCur, irScale, 'VU', 'power');
      updateBranch('tr-ipos-series', itrsCur, irScale, 'VU', 'power');
    } else {
      updateBranch('tr-pri', itrpCur, ipScale, 'H', 'power');
      updateBranch('tr-pri-bot', itrpCur, ipScale, 'HL', 'power');
      updateBranch('tr-pri-coil', itrpCur, ipScale, 'V', 'power');
      updateBranch('tr-sec-coil', itrsCur, irScale, 'VU', 'power');
      updateBranch('tr-sec', itrsCur, irScale, 'H', 'power');
      updateBranch('tr-sec-bot', itrsCur, irScale, 'HL', 'power');
    }
    updateBranch('res-top', irCur, irScale, 'H', 'power');
    updateBranch('res-bot', irCur, irScale, 'HL', 'power');

    var q1Diode = cycle.dev.Q1a.state[sampleIdx] === SC.BODY_DIODE || cycle.dev.Q1b.state[sampleIdx] === SC.BODY_DIODE;
    var q2Diode = cycle.dev.Q2a.state[sampleIdx] === SC.BODY_DIODE || cycle.dev.Q2b.state[sampleIdx] === SC.BODY_DIODE;
    var q3Diode = cycle.dev.Q3a.state[sampleIdx] === SC.BODY_DIODE || cycle.dev.Q3b.state[sampleIdx] === SC.BODY_DIODE;
    var q4Diode = cycle.dev.Q4a.state[sampleIdx] === SC.BODY_DIODE || cycle.dev.Q4b.state[sampleIdx] === SC.BODY_DIODE;

    updateBranch('Q1', iQ1, irScale, 'V', q1Diode ? 'diode' : 'power');
    updateBranch('Q2', iQ2, irScale, 'V', q2Diode ? 'diode' : 'power');
    updateBranch('Q3', iQ3, irScale, 'V', q3Diode ? 'diode' : 'power');
    updateBranch('Q4', iQ4, irScale, 'V', q4Diode ? 'diode' : 'power');

    updateBranch('ac-top-left', -iQ1, irScale, 'H', 'power');
    updateBranch('ac-top-right', icycRailCur, irScale, 'H', 'power');
    updateBranch('ac-bot-right', icycRailCur, irScale, 'HL', 'power');
    updateBranch('ac-bot-left', -iQ2, irScale, 'HL', 'power');
    var capScaleRef = Math.max(irScale * 0.25, 0.35);
    updateBranch('cac', icacCur, capScaleRef, 'V', 'cap', { isCapShunt: true, rmsFallback: iCacLfRms });
    updateBranch('cac-bot', icacCur, capScaleRef, 'V', 'cap', { isCapShunt: true, rmsFallback: iCacLfRms });
    updateBranch('lf1', iLf1Cur, irScale, 'H', 'power');
    updateBranch('lf1-ret', iLf1Cur, irScale, 'HL', 'power');
    updateBranch('cf1', icf1Cur, Math.max(iCf1LfRms * 2, 0.2), 'V', 'cap', { isCapShunt: true, rmsFallback: iCf1LfRms });
    updateBranch('cf1-bot', icf1Cur, Math.max(iCf1LfRms * 2, 0.2), 'V', 'cap', { isCapShunt: true, rmsFallback: iCf1LfRms });
    updateBranch('lf2', iLf2Cur, irScale, 'H', 'power');
    updateBranch('lf2-ret', iLf2Cur, irScale, 'HL', 'power');
    updateBranch('cf2', icf2Cur, Math.max(iCf2LfRms * 2, 0.1), 'V', 'cap', { isCapShunt: true, rmsFallback: iCf2LfRms });
    updateBranch('cf2-bot', icf2Cur, Math.max(iCf2LfRms * 2, 0.1), 'V', 'cap', { isCapShunt: true, rmsFallback: iCf2LfRms });
    updateBranch('ac-grid', iacCur, irScale, 'H', 'power');
    updateBranch('ac-grid-down', iacCur, irScale, 'V', 'power');
    updateBranch('ac-grid-ret', iacCur, irScale, 'HL', 'power');

    updatePathTrace(cycle, sampleIdx, params, {
      icac: icacCur, icf1: icf1Cur, icf2: icf2Cur,
      iCacRms: iCacLfRms, iCf1Rms: iCf1LfRms, iCf2Rms: iCf2LfRms
    });
  }

  function updatePathTrace(cycle, idx, params, capInfo) {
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
    function fmtCapI(v, rmsFb) {
      var av = Math.abs(v);
      if (av < 0.0005 && rmsFb >= 0.0005) return '~' + (rmsFb < 1 ? (rmsFb * 1000).toFixed(0) + 'mA' : rmsFb.toFixed(2) + 'A');
      return av < 1 ? (v * 1000).toFixed(0) + 'mA' : v.toFixed(2) + 'A';
    }

    var priActive = fmtActive(['S1', 'S2', 'S3', 'S4']);
    var secActive = fmtActive(['Q1a', 'Q1b', 'Q2a', 'Q2b', 'Q3a', 'Q3b', 'Q4a', 'Q4b']);
    var isDcToAc = params.dir >= 0;
    var isIpos = !!cycle.isIpos || params.trConfig === 'ipos';
    var trTag;
    if (isIpos) {
      var ip1 = cycle.itrp1 ? cycle.itrp1[idx] : cycle.itrp[idx] * 0.5;
      var ip2 = cycle.itrp2 ? cycle.itrp2[idx] : cycle.itrp[idx] * 0.5;
      trTag = 'IPOS(原并副串) T1=' + ip1.toFixed(1) + 'A / T2=' + ip2.toFixed(1) + 'A';
      if (params.mag && params.mag.trSharedCore) trTag += ' [T1/T2共磁芯]';
    } else {
      trTag = '单Tr ' + cycle.itrp[idx].toFixed(1) + 'A';
    }
    if (params.mag && params.mag.lrTrSharedCore) trTag += ' [Tr+Lr磁集成]';
    var lmTag = isDcToAc
      ? 'Lm,p分流 im,p=' + cycle.imp[idx].toFixed(2) + 'A → ' + trTag
      : 'Tr副边 ' + cycle.itrs[idx].toFixed(1) + 'A (' + trTag + ') → Lm,s分流 im,s=' + cycle.ims[idx].toFixed(2) + 'A';
    var capStr = capInfo
      ? ('Cac(' + fmtCapI(capInfo.icac, capInfo.iCacRms) + ') / Cf1(' + fmtCapI(capInfo.icf1, capInfo.iCf1Rms) + ') / Cf2(' + fmtCapI(capInfo.icf2, capInfo.iCf2Rms) + ')')
      : ('Cac(' + (cycle.icyc[idx] - cycle.mod.iacInst).toFixed(1) + 'A) / Lf1-Cf1-Lf2-Cf2');

    box.innerHTML =
      '<div class="trace-line"><span class="trace-badge">原边实时回路</span> Vdc/Cdc (' + cycle.idc[idx].toFixed(1) + 'A) ⇄ ' +
      priActive + ' ⇄ 原边槽路 ip=' + cycle.ip[idx].toFixed(1) + 'A ⇄ ' + lmTag + '</div>' +
      '<div class="trace-line"><span class="trace-badge sec">副边谐振回路</span> Lr-Cr谐振电流 ir=' + cycle.ir[idx].toFixed(1) + 'A (vCr=' +
      cycle.vcr[idx].toFixed(0) + 'V) ⇄ ' + secActive + ' ⇄ ' + capStr + ' → AC源载 iac=' + cycle.mod.iacInst.toFixed(1) + 'A</div>';
  }

  DABCyclo.Topology = {
    init: init,
    update: update,
    setSelectedSwitch: setSelectedSwitch
  };
})(window);
