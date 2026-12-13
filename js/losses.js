(function (global) {
  'use strict';

  var DABCyclo = global.DABCyclo = global.DABCyclo || {};

  function setupChartCanvas(canvas) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(rect.width, 280);
    var h = Math.max(rect.height, 210);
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

  function getTheme() {
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    return {
      text: isLight ? '#334155' : '#94a3b8',
      textStrong: isLight ? '#0f172a' : '#f1f5f9',
      track: isLight ? '#e2e8f0' : '#1e293b'
    };
  }

  function statusBadgeHtml(status) {
    if (status === 'ZVS') return '<span class="badge badge-zvs">ZVS 软开通</span>';
    if (status === 'PARTIAL_ZVS') return '<span class="badge badge-pzvs">准 ZVS</span>';
    if (status === 'LINE_ON') return '<span class="badge badge-line">工频常通</span>';
    if (status === 'OFF_IDLE') return '<span class="badge badge-off">常断</span>';
    return '<span class="badge badge-hard">硬开通</span>';
  }

  function renderDonutChart(canvas, lossData) {
    var setup = setupChartCanvas(canvas);
    if (!setup || !lossData) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();

    ctx.clearRect(0, 0, W, H);

    var segments = [
      { label: '原边全桥 MOS (4管)', value: lossData.priSum.total, color: '#0ea5e9' },
      { label: '副边周波 MOS (8管)', value: lossData.secSum.total, color: '#10b981' },
      { label: '高频变压器 Tr', value: lossData.passives.trTotal, color: '#f59e0b' },
      { label: '副边谐振槽 Lr / Cr', value: lossData.passives.resTotal, color: '#a855f7' },
      { label: '滤波与电容 Lf/Cf/Cdc', value: lossData.passives.filterTotal, color: '#64748b' }
    ];

    var total = Math.max(lossData.totalLoss, 1e-4);
    var cx = Math.min(W * 0.30, 118);
    var cy = H * 0.5;
    var rOuter = Math.min(cx - 12, H * 0.42, 86);
    var rInner = rOuter * 0.62;

    var angle = -Math.PI / 2;
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      var slice = (seg.value / total) * Math.PI * 2;
      if (slice > 0.002) {
        ctx.beginPath();
        ctx.arc(cx, cy, rOuter, angle, angle + slice);
        ctx.arc(cx, cy, rInner, angle + slice, angle, true);
        ctx.closePath();
        ctx.fillStyle = seg.color;
        ctx.fill();
        angle += slice;
      }
    }

    // Center KPI readout
    ctx.fillStyle = T.textStrong;
    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lossData.efficiency.toFixed(2) + '%', cx, cy - 8);

    ctx.fillStyle = T.text;
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('总损 ' + lossData.totalLoss.toFixed(1) + ' W', cx, cy + 12);

    // Legend on right
    var lx = cx + rOuter + 24;
    var lyStart = cy - ((segments.length - 1) * 28) / 2;
    for (i = 0; i < segments.length; i++) {
      var s = segments[i];
      var ly = lyStart + i * 28;
      var pct = (s.value / total) * 100;
      ctx.fillStyle = s.color;
      ctx.fillRect(lx, ly - 5, 10, 10);

      ctx.fillStyle = T.textStrong;
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.label, lx + 16, ly);

      ctx.fillStyle = T.text;
      ctx.font = '11.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(s.value.toFixed(2) + ' W (' + pct.toFixed(1) + '%)', W - 10, ly);
    }
  }

  function renderMechanismChart(canvas, lossData) {
    var setup = setupChartCanvas(canvas);
    if (!setup || !lossData) return;
    var ctx = setup.ctx, W = setup.w, H = setup.h;
    var T = getTheme();

    ctx.clearRect(0, 0, W, H);

    var m = lossData.mechanisms;
    var items = [
      { label: 'MOS 沟道导通损耗', value: m.mosCond, color: '#10b981' },
      { label: 'MOS 开通 (Overlap+Coss+Qrr)', value: m.mosOn, color: '#f43f5e' },
      { label: 'MOS 关断损耗 (容性缓冲)', value: m.mosOff, color: '#38bdf8' },
      { label: '死区体二极管导通损耗', value: m.mosDiode, color: '#f97316' },
      { label: '磁芯铁损 (Steinmetz)', value: m.coreLoss, color: '#f59e0b' },
      { label: '绕组铜损 (Tr+Lr+Lf)', value: m.copperLoss, color: '#a855f7' },
      { label: '驱动与电容 ESR (含Cr)', value: m.gateAndEsr, color: '#64748b' }
    ];

    var total = Math.max(lossData.totalLoss, 1e-4);
    var maxItem = 1e-4;
    for (var i = 0; i < items.length; i++) {
      if (items[i].value > maxItem) maxItem = items[i].value;
    }

    var labelW = 180;
    var valW = 104;
    var barMaxW = Math.max(W - labelW - valW - 14, 60);
    var rowH = (H - 16) / items.length;

    for (i = 0; i < items.length; i++) {
      var it = items[i];
      var y = 10 + i * rowH;
      var barH = Math.min(rowH - 10, 14);
      var barY = y + (rowH - barH) / 2;

      ctx.fillStyle = T.textStrong;
      ctx.font = '11.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label, 8, barY + barH / 2);

      // Background track
      ctx.fillStyle = T.track;
      ctx.fillRect(labelW, barY, barMaxW, barH);

      // Value bar
      var bw = (it.value / maxItem) * barMaxW;
      ctx.fillStyle = it.color;
      ctx.fillRect(labelW, barY, Math.max(bw, it.value > 0.005 ? 2 : 0), barH);

      // Value text
      var pct = (it.value / total) * 100;
      ctx.fillStyle = T.text;
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(it.value.toFixed(2) + 'W (' + pct.toFixed(1) + '%)', W - 8, barY + barH / 2);
    }
  }

  function renderTables(lossData, cycle, params) {
    var tbody = document.getElementById('loss-table-body');
    var zvsBody = document.getElementById('zvs-table-body');
    if (!lossData) return;

    var total = Math.max(lossData.totalLoss, 1e-4);
    var names = DABCyclo.Physics.ALL_SWITCH_NAMES;

    if (tbody) {
      var rows = '';
      for (var i = 0; i < names.length; i++) {
        var nm = names[i];
        var d = lossData.devices[nm];
        var pct = (d.total / total) * 100;
        var grpTag = d.isPri ? '原边' : '副边';
        rows += '<tr data-sw="' + nm + '">' +
          '<td><strong>' + nm + '</strong> <span class="muted-tag">' + grpTag + '</span></td>' +
          '<td>' + d.cond.toFixed(2) + '</td>' +
          '<td>' + d.on.toFixed(2) + '</td>' +
          '<td>' + d.off.toFixed(2) + '</td>' +
          '<td>' + d.diode.toFixed(2) + '</td>' +
          '<td>' + d.gate.toFixed(3) + '</td>' +
          '<td class="num-bold">' + d.total.toFixed(2) + '</td>' +
          '<td>' + pct.toFixed(1) + '%</td>' +
          '<td>' + statusBadgeHtml(d.status) + '</td>' +
          '</tr>';
      }

      var p = lossData.passives;
      rows += '<tr class="passive-row">' +
        '<td><strong>Tr 高频变压器</strong></td>' +
        '<td>' + p.trCopper.toFixed(2) + ' (铜)</td>' +
        '<td>—</td><td>—</td><td>—</td>' +
        '<td>' + p.trCore.toFixed(2) + ' (铁)</td>' +
        '<td class="num-bold">' + p.trTotal.toFixed(2) + '</td>' +
        '<td>' + ((p.trTotal / total) * 100).toFixed(1) + '%</td>' +
        '<td><span class="badge badge-mag">磁件</span></td>' +
        '</tr>';

      rows += '<tr class="passive-row">' +
        '<td><strong>Lr / Cr 副边谐振槽</strong></td>' +
        '<td>' + p.lrCopper.toFixed(2) + ' (Lr铜)</td>' +
        '<td>—</td><td>—</td><td>—</td>' +
        '<td>' + p.lrCore.toFixed(2) + '铁+' + p.crEsr.toFixed(2) + 'Cr</td>' +
        '<td class="num-bold">' + p.resTotal.toFixed(2) + '</td>' +
        '<td>' + ((p.resTotal / total) * 100).toFixed(1) + '%</td>' +
        '<td><span class="badge badge-mag">谐振槽</span></td>' +
        '</tr>';

      rows += '<tr class="passive-row">' +
        '<td><strong>Lf / Cf / Cdc 滤波</strong></td>' +
        '<td>' + p.lfCopper.toFixed(2) + ' (Lf)</td>' +
        '<td>—</td><td>—</td><td>—</td>' +
        '<td>' + (p.cfEsr + p.cdcEsr).toFixed(2) + ' (ESR)</td>' +
        '<td class="num-bold">' + p.filterTotal.toFixed(2) + '</td>' +
        '<td>' + ((p.filterTotal / total) * 100).toFixed(1) + '%</td>' +
        '<td><span class="badge badge-mag">滤波</span></td>' +
        '</tr>';

      rows += '<tr class="total-row">' +
        '<td><strong>总计 (η = ' + lossData.efficiency.toFixed(2) + '%)</strong></td>' +
        '<td>' + lossData.mechanisms.mosCond.toFixed(2) + '</td>' +
        '<td>' + lossData.mechanisms.mosOn.toFixed(2) + '</td>' +
        '<td>' + lossData.mechanisms.mosOff.toFixed(2) + '</td>' +
        '<td>' + lossData.mechanisms.mosDiode.toFixed(2) + '</td>' +
        '<td>' + (lossData.mechanisms.coreLoss + lossData.mechanisms.copperLoss + lossData.mechanisms.gateAndEsr).toFixed(2) + '</td>' +
        '<td class="num-bold">' + lossData.totalLoss.toFixed(2) + ' W</td>' +
        '<td>100.0%</td>' +
        '<td>—</td>' +
        '</tr>';

      tbody.innerHTML = rows;
    }

    if (zvsBody && cycle) {
      var zRows = '';
      for (i = 0; i < names.length; i++) {
        var sw = names[i];
        var z = cycle.zvsInfo[sw];
        zRows += '<tr>' +
          '<td><strong>' + sw + '</strong></td>' +
          '<td>' + z.vSw.toFixed(1) + ' V</td>' +
          '<td>' + z.iRms.toFixed(2) + ' A</td>' +
          '<td>' + z.iPk.toFixed(2) + ' A</td>' +
          '<td>' + (z.status === 'LINE_ON' ? '—' : z.iOn.toFixed(2) + ' A') + '</td>' +
          '<td>' + (z.status === 'LINE_ON' ? '—' : z.iOff.toFixed(2) + ' A') + '</td>' +
          '<td>' + z.iZvsMin.toFixed(2) + ' A</td>' +
          '<td>' + statusBadgeHtml(z.status) + '</td>' +
          '</tr>';
      }
      zvsBody.innerHTML = zRows;
    }
  }

  DABCyclo.Losses = {
    renderDonutChart: renderDonutChart,
    renderMechanismChart: renderMechanismChart,
    renderTables: renderTables
  };
})(window);
