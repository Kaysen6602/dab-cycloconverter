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
    // Body diode points up (GND->SW for QL, SW->VH for QH)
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
    el('line', { x1: x, y1: yTop, x2: x, y2: cy - 8, 'class': 'wire-base' }, parent);
    el('line', { x1: x, y1: cy + 8, x2: x, y2: yBot, 'class': 'wire-base' }, parent);
    el('circle', { cx: x, cy: yTop, r: 2.8, 'class': 'bb-node-dot' }, parent);
    el('circle', { cx: x, cy: yBot, r: 2.8, 'class': 'bb-node-dot' }, parent);
    // Polarized electrolytic plates
    el('rect', { x: x - 13, y: cy - 8, width: 26, height: 4.5, rx: 1, fill: '#38bdf8' }, parent);
    el('path', {
      d: 'M ' + (x - 13) + ' ' + (cy + 8) + ' Q ' + x + ' ' + (cy + 2) + ' ' + (x + 13) + ' ' + (cy + 8),
      fill: 'none', stroke: '#94a3b8', 'stroke-width': 2.5
    }, parent);
    txt('+', { x: x - 19, y: cy - 3, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'fill:#38bdf8;font-weight:700;font-size:12px;' }, parent);
    txt(labelMain, { x: x, y: cy - 26, 'text-anchor': 'middle', 'class': 'bb-topo-label', 'id': 'bb-cap-lbl-' + prefix }, parent);
    txt('', { x: x, y: cy + 25, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', 'id': 'bb-cap-sub-' + prefix }, parent);

    el('line', { x1: x, y1: yTop + 14, x2: x, y2: cy - 14, 'class': 'flow-wire', 'id': 'bb-flow-' + prefix }, parent);
    el('polygon', {
      points: '-4.5,-3.5 5.5,0 -4.5,3.5',
      'class': 'flow-arrow hidden',
      'id': 'bb-arrow-' + prefix,
      'data-ax': x,
      'data-ay': yTop + 26
    }, parent);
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

  function buildSchematic(nPhases) {
    if (!svgEl) return;
    lastNPhases = nPhases;
    while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);

    var H = 440;
    svgEl.setAttribute('viewBox', '0 0 1120 ' + H);

    var yVH = 52;
    var yGND = H - 34;

    // Background zone cards
    el('rect', { x: 14, y: 14, width: 186, height: H - 28, rx: 10, 'class': 'topo-zone' }, svgEl);
    txt('低压端口 VL & 电解电容 CL', { x: 107, y: 31, 'text-anchor': 'middle', 'class': 'topo-zone-title' }, svgEl);

    el('rect', { x: 212, y: 14, width: 310, height: H - 28, rx: 10, 'class': 'topo-zone' }, svgEl);
    txt('0.3mΩ 电感电流采样 + 交错储能电感 Lk', { x: 367, y: 31, 'text-anchor': 'middle', 'class': 'topo-zone-title' }, svgEl);

    el('rect', { x: 534, y: 14, width: 368, height: H - 28, rx: 10, 'class': 'topo-zone' }, svgEl);
    txt('双向同步半桥阵列 (100V TOLT / DFN5×6)', { x: 718, y: 31, 'text-anchor': 'middle', 'class': 'topo-zone-title' }, svgEl);

    el('rect', { x: 914, y: 14, width: 192, height: H - 28, rx: 10, 'class': 'topo-zone' }, svgEl);
    txt('高压电解电容 CH & 端口 VH', { x: 1010, y: 31, 'text-anchor': 'middle', 'class': 'topo-zone-title' }, svgEl);

    // VL port box
    el('rect', { x: 24, y: 158, width: 88, height: 108, rx: 8, 'class': 'bb-port-box' }, svgEl);
    txt('VL = 19.2V', { x: 68, y: 192, 'text-anchor': 'middle', 'class': 'bb-topo-port-v', 'id': 'bb-lbl-vl' }, svgEl);
    txt('低压输入端', { x: 68, y: 210, 'text-anchor': 'middle', 'class': 'bb-topo-sub', 'id': 'bb-lbl-vl-role' }, svgEl);
    txt('IL = +208A', { x: 68, y: 230, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', style: 'fill:var(--emerald);', 'id': 'bb-lbl-il-dc' }, svgEl);
    txt('', { x: 68, y: 248, 'text-anchor': 'middle', 'class': 'bb-topo-sub', 'id': 'bb-lbl-pout-l' }, svgEl);

    // VL distribution rail & GND rail
    var yLaneTop = nPhases === 2 ? 175 : (nPhases === 3 ? 155 : 142);
    var yLaneBot = nPhases === 2 ? 275 : (nPhases === 3 ? 295 : 314);
    var laneYs = [];
    for (var ph = 0; ph < nPhases; ph++) {
      laneYs.push(nPhases === 1 ? 225 : (yLaneTop + (yLaneBot - yLaneTop) * (ph / (nPhases - 1))));
    }
    var yVLBus = 0.5 * (laneYs[0] + laneYs[nPhases - 1]);

    // Connect VL port to VL bus (x=208) and GND
    el('line', { x1: 112, y1: yVLBus - 20, x2: 208, y2: yVLBus - 20, 'class': 'wire-base' }, svgEl);
    el('line', { x1: 68, y1: 266, x2: 68, y2: yGND, 'class': 'wire-base' }, svgEl);
    el('line', { x1: 68, y1: yGND, x2: 1045, y2: yGND, 'class': 'wire-base' }, svgEl);
    el('line', { x1: 208, y1: laneYs[0], x2: 208, y2: laneYs[nPhases - 1], 'class': 'wire-base' }, svgEl);

    // Low-side Electrolytic Capacitor CL
    drawElectrolyticCap(svgEl, 'cl', 156, yVLBus - 20, yGND, 'CL');

    // VH port box & CH electrolytic cap on right
    el('rect', { x: 1004, y: 158, width: 92, height: 108, rx: 8, 'class': 'bb-port-box' }, svgEl);
    txt('VH = 50.0V', { x: 1050, y: 192, 'text-anchor': 'middle', 'class': 'bb-topo-port-v', 'id': 'bb-lbl-vh' }, svgEl);
    txt('高压输出端', { x: 1050, y: 210, 'text-anchor': 'middle', 'class': 'bb-topo-sub', 'id': 'bb-lbl-vh-role' }, svgEl);
    txt('IH = +80.0A', { x: 1050, y: 230, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', style: 'fill:var(--emerald);', 'id': 'bb-lbl-ih-dc' }, svgEl);
    txt('P = 4000W', { x: 1050, y: 248, 'text-anchor': 'middle', 'class': 'bb-topo-sub', 'id': 'bb-lbl-pout-r' }, svgEl);

    // VH top busbar (x=545..1050)
    var xStartH = 575;
    var xEndH = 865;
    var bridgeXs = [];
    for (ph = 0; ph < nPhases; ph++) {
      bridgeXs.push(nPhases === 2 ? (635 + ph * 165) : (nPhases === 3 ? (595 + ph * 120) : (575 + ph * 96)));
    }
    el('line', { x1: bridgeXs[0], y1: yVH, x2: 1050, y2: yVH, 'class': 'wire-base' }, svgEl);
    el('line', { x1: 1050, y1: yVH, x2: 1050, y2: 158, 'class': 'wire-base' }, svgEl);
    el('line', { x1: 1050, y1: 266, x2: 1050, y2: yGND, 'class': 'wire-base' }, svgEl);
    txt('VH Bus (+)', { x: 865, y: yVH - 7, 'text-anchor': 'end', 'class': 'bb-topo-sub' }, svgEl);
    txt('GND (-)', { x: 520, y: yGND + 15, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, svgEl);

    drawElectrolyticCap(svgEl, 'ch', 954, yVH, yGND, 'CH');

    // Total VL flow arrow
    el('line', { x1: 114, y1: yVLBus - 20, x2: 204, y2: yVLBus - 20, 'class': 'flow-wire', 'id': 'bb-flow-vl-bus' }, svgEl);
    el('polygon', { points: '-5,-4 6,0 -5,4', 'class': 'flow-arrow hidden', 'id': 'bb-arrow-vl-bus', 'data-ax': 134, 'data-ay': yVLBus - 20 }, svgEl);
    el('line', { x1: 880, y1: yVH, x2: 1044, y2: yVH, 'class': 'flow-wire', 'id': 'bb-flow-vh-bus' }, svgEl);
    el('polygon', { points: '-5,-4 6,0 -5,4', 'class': 'flow-arrow hidden', 'id': 'bb-arrow-vh-bus', 'data-ax': 998, 'data-ay': yVH }, svgEl);

    // Render each phase lane: VL bus -> Shunt(0.3mR) -> Inductor Lk -> SW_k -> HalfBridge(QHk / QLk)
    for (ph = 0; ph < nPhases; ph++) {
      var y = laneYs[ph];
      var xb = bridgeXs[ph];
      var pNum = ph + 1;
      var laneG = el('g', { 'id': 'bb-phase-lane-' + ph }, svgEl);

      el('circle', { cx: 208, cy: y, r: 2.8, 'class': 'bb-node-dot' }, laneG);

      // Phase badge
      txt('Ph' + pNum, { x: 222, y: y - 14, 'text-anchor': 'start', 'class': 'bb-topo-sub', style: 'fill:' + PHASE_COLORS[ph] + ';font-weight:700;', 'id': 'bb-ph-badge-' + ph }, laneG);

      // 0.3 mOhm Shunt Resistor on VL side of Lk (x=250..302)
      el('line', { x1: 208, y1: y, x2: 252, y2: y, 'class': 'wire-base' }, laneG);
      el('rect', { x: 252, y: y - 7, width: 48, height: 14, rx: 3, fill: 'rgba(245,158,11,0.16)', stroke: '#f59e0b', 'stroke-width': 1.4 }, laneG);
      txt('0.3mΩ', { x: 276, y: y + 3.5, 'text-anchor': 'middle', style: 'font-size:9.5px;font-weight:700;fill:#f59e0b;' }, laneG);
      // Differential CSA probe taps
      el('path', { d: 'M 256 ' + (y + 7) + ' L 256 ' + (y + 15) + ' L 296 ' + (y + 15) + ' L 296 ' + (y + 7), fill: 'none', stroke: '#f59e0b', 'stroke-width': 1, 'stroke-dasharray': '2,2' }, laneG);
      txt('', { x: 276, y: y + 25, 'text-anchor': 'middle', 'class': 'bb-topo-sub', style: 'font-size:9.5px;fill:#fbbf24;', 'id': 'bb-shunt-lbl-' + ph }, laneG);

      // Wire from shunt to inductor
      el('line', { x1: 300, y1: y, x2: 334, y2: y, 'class': 'wire-base' }, laneG);

      // Inductor Lk (x=334..426)
      drawInductorCoil(laneG, 334, 426, y);
      txt('L' + pNum, { x: 380, y: y - 19, 'text-anchor': 'middle', 'class': 'bb-topo-sub' }, laneG);

      // Wire from Lk to bridge SW_k
      el('line', { x1: 426, y1: y, x2: xb, y2: y, 'class': 'wire-base' }, laneG);
      el('circle', { cx: xb, cy: y, r: 3.2, 'class': 'bb-node-dot', style: 'fill:' + PHASE_COLORS[ph] }, laneG);

      // Flow highlight & arrow along phase lane
      el('line', { x1: 212, y1: y, x2: xb - 4, y2: y, 'class': 'flow-wire', 'id': 'bb-flow-ph-' + ph }, laneG);
      el('polygon', { points: '-5,-4 6,0 -5,4', 'class': 'flow-arrow hidden', 'id': 'bb-arrow-ph-' + ph, 'data-ax': 478, 'data-ay': y }, laneG);
      txt('', { x: 478, y: y - 10, 'text-anchor': 'middle', 'class': 'flow-mag-lbl', style: 'fill:var(--text-main);', 'id': 'bb-lbl-iph-' + ph }, laneG);

      // Half-bridge column at xb: QH above (cy=90), QL below (cy=366)
      var yQhTop = yVH;
      var yQhCy = 90;
      var yQlCy = H - 72;
      var halfH = 25;

      el('circle', { cx: xb, cy: yVH, r: 2.8, 'class': 'bb-node-dot' }, laneG);
      el('circle', { cx: xb, cy: yGND, r: 2.8, 'class': 'bb-node-dot' }, laneG);
      el('line', { x1: xb, y1: yVH, x2: xb, y2: yQhCy - halfH, 'class': 'wire-base' }, laneG);
      el('line', { x1: xb, y1: yQhCy + halfH, x2: xb, y2: yQlCy - halfH, 'class': 'wire-base' }, laneG);
      el('line', { x1: xb, y1: yQlCy + halfH, x2: xb, y2: yGND, 'class': 'wire-base' }, laneG);

      // Vertical flow overlay on QH and QL legs
      el('line', { x1: xb, y1: yVH + 4, x2: xb, y2: y - 4, 'class': 'flow-wire', 'id': 'bb-flow-qh-' + ph }, laneG);
      el('line', { x1: xb, y1: y + 4, x2: xb, y2: yGND - 4, 'class': 'flow-wire', 'id': 'bb-flow-ql-' + ph }, laneG);

      drawSingleMosfet(laneG, 'QH' + pNum, xb, yQhCy, halfH, 1, 'right');
      drawSingleMosfet(laneG, 'QL' + pNum, xb, yQlCy, halfH, 1, 'right');
    }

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

  function setFlow(id, current, threshold) {
    if (!svgEl) return;
    var wire = svgEl.querySelector('#bb-flow-' + id);
    var arrow = svgEl.querySelector('#bb-arrow-' + id);
    var active = Math.abs(current) > (threshold || 0.3);
    if (wire) {
      wire.classList.toggle('active', active);
      wire.classList.toggle('reverse', current < -(threshold || 0.3));
    }
    if (arrow) {
      if (!active) {
        arrow.classList.add('hidden');
      } else {
        arrow.classList.remove('hidden');
        var ax = parseFloat(arrow.getAttribute('data-ax'));
        var ay = parseFloat(arrow.getAttribute('data-ay'));
        var rot = 0;
        if (id === 'cl' || id === 'ch') {
          rot = current >= 0 ? -90 : 90;
        } else {
          rot = current >= 0 ? 0 : 180;
        }
        arrow.setAttribute('transform', 'translate(' + ax + ',' + ay + ') rotate(' + rot + ')');
      }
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
      dashOffset = (dashOffset - 1.4) % 24;
      var actives = svgEl.querySelectorAll('.flow-wire.active');
      for (var i = 0; i < actives.length; i++) {
        actives[i].style.strokeDashoffset = actives[i].classList.contains('reverse') ? -dashOffset : dashOffset;
      }
    }

    var N = cyc.tau.length;
    var tWrap = ((tauCursor % 1) + 1) % 1;
    var idx = Math.min(Math.floor(tWrap * N), N - 1);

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
    if (clSub) { clSub.textContent = 'iCL=' + cyc.iClArr[idx].toFixed(1) + 'A'; clSub.style.fill = 'var(--emerald)'; }
    if (chSub) { chSub.textContent = 'iCH=' + cyc.iChArr[idx].toFixed(1) + 'A'; chSub.style.fill = 'var(--emerald)'; }

    setFlow('cl', cyc.iClArr[idx], 0.4);
    setFlow('ch', cyc.iChArr[idx], 0.4);
    setFlow('vl-bus', cyc.iLTotDc, 0.5);
    setFlow('vh-bus', cyc.iHTotDc, 0.5);

    var activeTraces = [];
    for (var ph = 0; ph < nPh; ph++) {
      var isShed = ph >= cyc.nActive;
      var laneEl = svgEl.querySelector('#bb-phase-lane-' + ph);
      if (laneEl) laneEl.style.opacity = isShed ? '0.32' : '1';

      var badge = svgEl.querySelector('#bb-ph-badge-' + ph);
      if (badge) {
        if (isShed) badge.textContent = 'Ph' + (ph + 1) + ' (切相休眠)';
        else badge.textContent = 'Ph' + (ph + 1) + ' (' + ((360 * ph / cyc.nActive).toFixed(0)) + '°)';
      }

      var iCur = cyc.iPh[ph][idx];
      var vMv = cyc.vSensePh[ph][idx] * 1e3;
      var cH = cyc.stateHPh[ph][idx];
      var cL = cyc.stateLPh[ph][idx];

      var lblI = svgEl.querySelector('#bb-lbl-iph-' + ph);
      var lblS = svgEl.querySelector('#bb-shunt-lbl-' + ph);
      if (lblI) lblI.textContent = isShed ? '0.0 A' : ((iCur >= 0 ? '+' : '') + iCur.toFixed(1) + ' A');
      if (lblS) lblS.textContent = isShed ? '0.0 mV' : ('Vs=' + vMv.toFixed(1) + 'mV');

      setFlow('ph-' + ph, isShed ? 0 : iCur, 0.3);

      var wQh = svgEl.querySelector('#bb-flow-qh-' + ph);
      var wQl = svgEl.querySelector('#bb-flow-ql-' + ph);
      if (wQh) {
        var qhAct = !isShed && cH !== 0;
        wQh.classList.toggle('active', qhAct);
        wQh.classList.toggle('reverse', cyc.iQHPh[ph][idx] < 0);
      }
      if (wQl) {
        var qlAct = !isShed && cL !== 0;
        wQl.classList.toggle('active', qlAct);
        wQl.classList.toggle('reverse', cyc.iQLPh[ph][idx] < 0);
      }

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

    var traceBox = document.getElementById('bb-path-trace');
    if (traceBox) {
      traceBox.innerHTML = '<strong>瞬时电流路径 (τ=' + tWrap.toFixed(3) + ' Ts)</strong>: ' +
        activeTraces.join(' &nbsp;|&nbsp; ') +
        ' &nbsp;·&nbsp; <span class="mono">iCL=' + cyc.iClArr[idx].toFixed(1) + 'A, iCH=' + cyc.iChArr[idx].toFixed(1) + 'A</span>';
    }

    var strip = document.getElementById('bb-mode-strip');
    if (strip) {
      var modeTag = sol.ctrlMode === 'OPT_EFF'
        ? ('最优效率 (' + sol.subMode + ' · ' + cyc.nActive + '/' + cyc.nPhasesTotal + '相)')
        : (sol.ctrlMode + ' · ' + cyc.nActive + '相交错');
      var zvsBadgeH = cyc.zvs.qh.zvs ? '<span class="badge badge-zvs">QH ZVS</span>' : (cyc.zvs.qh.partial ? '<span class="badge badge-pzvs">QH 准ZVS</span>' : '<span class="badge badge-hard">QH 硬开通</span>');
      var zvsBadgeL = cyc.zvs.ql.zvs ? '<span class="badge badge-zvs">QL ZVS</span>' : (cyc.zvs.ql.partial ? '<span class="badge badge-pzvs">QL 准ZVS</span>' : '<span class="badge badge-hard">QL 硬开通</span>');
      strip.innerHTML =
        '<span class="mode-chip"><strong>工作模式</strong>: ' + (cyc.isBoost ? 'Boost 升压 (VL→VH)' : 'Buck 降压 (VH→VL)') + ' · ' + modeTag + '</span>' +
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
