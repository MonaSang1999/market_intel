/* Market board (standalone page only). Reads data/board.json (iFinD snapshot)
   and data/latest.json (public feeds). US / China macro indicators are rendered
   by app.js inside the corresponding country cards on the main page, so they
   are deliberately not repeated here.
   No value is estimated: missing fields render as an en dash. */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function bi(en, zh) {
    return '<span class="lang-en">' + esc(en) + '</span><span class="lang-zh">' + esc(zh) + '</span>';
  }
  function num(v, dp) {
    if (v == null || v === '' || isNaN(Number(v))) return '—';
    return Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }
  function chg(v) {
    if (v == null || v === '' || isNaN(Number(v))) return '<span class="flat">—</span>';
    var n = Number(v), c = n > 0 ? 'up' : (n < 0 ? 'down' : 'flat');
    return '<span class="' + c + '">' + (n > 0 ? '+' : '') + num(n, 2) + '%</span>';
  }
  function meta(asof, en, zh) {
    return '<div class="bd-meta">' + (asof ? '<span class="bd-asof">' + esc(asof) + '</span>' : '') +
      (en || zh ? '<span>' + bi(en || '', zh || '') + '</span>' : '') + '</div>';
  }
  function section(titleEn, titleZh, metaHtml, inner, idAttr) {
    return '<section class="bd-sec"' + (idAttr ? ' id="' + idAttr + '"' : '') + '>' +
      '<div class="bd-sec-head"><h3>' + bi(titleEn, titleZh) + '</h3>' + metaHtml + '</div>' +
      inner + '</section>';
  }
  /* 5D / 20D returns, keyed by instrument code, loaded from data/returns.json */
  var RETURNS = {};
  function retHead() {
    return '<th class="bd-num">' + bi('5D %', '5日涨跌') + '</th>' +
      '<th class="bd-num">' + bi('20D %', '20日涨跌') + '</th>';
  }
  function retCells(code, row) {
    var r = ((RETURNS && RETURNS.data || {})[code]) || {};
    var r5 = row && row.chg5d != null ? row.chg5d : r.chg5d;
    var r20 = row && row.chg20d != null ? row.chg20d : r.chg20d;
    return '<td class="bd-num">' + chg(r5) + '</td>' +
      '<td class="bd-num">' + chg(r20) + '</td>';
  }
  function quoteGroup(g, withTurnover) {
    var head = '<tr><th>' + bi('Instrument', '标的') + '</th><th>' + bi('Code', '代码') + '</th>' +
      '<th class="bd-num">' + bi('Last', '最新') + '</th><th class="bd-num">' + bi('Change', '涨跌幅') + '</th>' +
      (withTurnover ? '<th class="bd-num">' + bi('Turnover (CNY 100m)', '成交额（亿元）') + '</th>' : '') +
      retHead() + '</tr>';
    var body = (g.rows || []).map(function (r) {
      return '<tr><td>' + bi(r.en, r.zh) + '</td><td class="bd-code">' + esc(r.code) + '</td>' +
        '<td class="bd-num">' + num(r.value, 2) + '</td><td class="bd-num">' + chg(r.chg) + '</td>' +
        (withTurnover ? '<td class="bd-num">' + (r.turnover == null ? '—' : num(r.turnover, 0)) + '</td>' : '') +
        retCells(r.code, r) + '</tr>';
    }).join('');
    return '<div class="bd-group"><div class="bd-group-title">' + bi(g.en, g.zh) + '</div>' +
      '<table class="bd-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
  }
  function metricGroup(titleEn, titleZh, rows) {
    var body = (rows || []).filter(Boolean).map(function (r) {
      var unit = r.unit || '';
      return '<tr><td>' + bi(r.en, r.zh) + '</td>' +
        '<td class="bd-num">' + num(r.value, r.dp == null ? 2 : r.dp) +
        (unit ? '<span class="bd-unit">' + esc(unit) + '</span>' : '') + '</td>' +
        '<td class="bd-asof">' + esc(r.asof || '') + '</td>' +
        '<td class="bd-src">' + bi(r.source_en || '', r.source_zh || '') + '</td></tr>';
    }).join('');
    return '<div class="bd-group"><div class="bd-group-title">' + bi(titleEn, titleZh) + '</div>' +
      '<table class="bd-table"><thead><tr><th>' + bi('Indicator', '指标') + '</th>' +
      '<th class="bd-num">' + bi('Value', '数值') + '</th><th>' + bi('As of', '时点') + '</th>' +
      '<th>' + bi('Source', '来源') + '</th></tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  var curveSeq = 0;
  /* Chart colours are driven by CSS classes (see the board theme in style.css),
     so the same renderer works on both light and dark navy themes. */
  function curveSvg(points) {
    var W = 420, H = 158, L = 38, R = 12, T = 16, B = 30;
    if (!points || points.length < 2) return '';
    var gid = 'bd-cv-grad-' + (++curveSeq);
    var vals = points.map(function (p) { return Number(p.value); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = Math.max((hi - lo) * 0.18, 0.08);
    lo -= pad; hi += pad;
    var x = function (i) { return L + (W - L - R) * i / (points.length - 1); };
    var y = function (v) { return T + (H - T - B) * (1 - (v - lo) / (hi - lo)); };
    var grid = '', ticks = [hi - pad * 0.45, (hi + lo) / 2, lo + pad * 0.45];
    ticks.forEach(function (t) {
      var yy = y(t);
      grid += '<line class="bd-cv-grid" x1="' + L + '" y1="' + yy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + yy.toFixed(1) +
        '"/><text class="bd-cv-axis" x="' + (L - 6) + '" y="' + (yy + 3).toFixed(1) +
        '" text-anchor="end" font-size="9">' + t.toFixed(2) + '</text>';
    });
    var line = points.map(function (p, i) {
      return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.value).toFixed(1);
    }).join(' ');
    var area = line + ' L' + x(points.length - 1).toFixed(1) + ',' + (H - B) +
      ' L' + x(0).toFixed(1) + ',' + (H - B) + ' Z';
    var dots = points.map(function (p, i) {
      var cx = x(i).toFixed(1), cy = y(p.value).toFixed(1);
      var tip = esc(p.tenor) + ' · ' + num(p.value, 2) + '%';
      return '<circle class="bd-cv-dot" data-tip="' + tip + '" cx="' + cx + '" cy="' + cy + '" r="3.4"><title>' + tip + '</title></circle>' +
        '<circle class="bd-hit" data-tip="' + tip + '" cx="' + cx + '" cy="' + cy + '" r="9" fill="transparent"><title>' + tip + '</title></circle>';
    }).join('');
    var labels = points.map(function (p, i) {
      return '<text class="bd-cv-label" x="' + x(i).toFixed(1) + '" y="' + (H - 10) +
        '" text-anchor="middle" font-size="9">' + esc(p.tenor) + '</text>';
    }).join('');
    return '<svg class="bd-curve" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Yield curve">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop class="bd-cv-stop1" offset="0%"/><stop class="bd-cv-stop2" offset="100%"/>' +
      '</linearGradient></defs>' +
      grid + '<path class="bd-cv-area" d="' + area + '" fill="url(#' + gid + ')"/>' +
      '<path class="bd-cv-line" d="' + line + '" stroke-linecap="round" stroke-linejoin="round"/>' +
      dots + labels + '</svg>';
  }
  function curveCard(titleEn, titleZh, points, asof, srcEn, srcZh) {
    var labels = (points || []).map(function (p) {
      return esc(p.tenor) + ' ' + num(p.value, 2) + '%';
    }).join(' · ');
    return '<div class="bd-group"><div class="bd-group-title">' + bi(titleEn, titleZh) + '</div>' +
      curveSvg(points) + '<div class="bd-curve-meta">' + esc(asof || '') + ' · ' + bi(srcEn, srcZh) + '</div>' +
      '<div class="bd-curve-vals">' + labels + '</div></div>';
  }
  function spreadRow(points, a, b, en, zh) {
    var va = null, vb = null;
    (points || []).forEach(function (p) { if (p.tenor === a) va = p.value; if (p.tenor === b) vb = p.value; });
    if (va == null || vb == null) return null;
    return { en: en, zh: zh, value: (vb - va) * 100, dp: 0, unit: 'bp', asof: 'calculated', source_en: 'Derived from curve', source_zh: '由曲线计算' };
  }
  function fxRows(latest) {
    var labels = {
      CNY: ['USD / CNY', '美元兑人民币'], EUR: ['EUR / USD', '欧元兑美元'],
      JPY: ['USD / JPY', '美元兑日元'], GBP: ['GBP / USD', '英镑兑美元'],
      AUD: ['AUD / USD', '澳元兑美元']
    };
    return (latest.fx || []).map(function (x) {
      var l = labels[x.id] || [x.id, x.id];
      return { en: l[0], zh: l[1], value: x.value, dp: 4, unit: '', asof: 'latest', source_en: 'Frankfurter / ECB', source_zh: 'Frankfurter / ECB' };
    });
  }
  function assetRows(latest) {
    var out = [];
    (latest.assets || []).forEach(function (x) {
      if (x.id !== 'GC00Y' && x.id !== 'CL00Y' && x.id !== 'UDI') return;
      var l = x.id === 'GC00Y' ? ['COMEX Gold', 'COMEX黄金'] :
        (x.id === 'CL00Y' ? ['WTI Crude', 'WTI原油'] : ['US Dollar Index', '美元指数']);
      out.push({ en: l[0], zh: l[1], value: x.price, dp: 2, unit: '', asof: x.asof || 'latest',
        source_en: 'Eastmoney', source_zh: '东方财富' });
    });
    return out;
  }
  function excludedNote() {
    return '<div class="bd-note">' + bi(
      'Excluded because reliable data could not be retrieved: Russell 2000, STOXX 600, MSCI EM / Asia ex-Japan, style indices, valuation and earnings estimates, market breadth, fund flows and volatility; TIPS, 5Y breakeven, 5Y5Y forward inflation, Fed Funds / SOFR / OIS, IG / HY OAS and European credit spreads; CNH-CNY basis and EM currencies; natural gas, crack spreads, silver, aluminium, nickel, lithium and agricultural products; policy bank bonds, repo volumes, credit spreads and LGFV bonds; margin financing and Stock Connect flows; policy records, balance-of-payments detail, fiscal deficit and Treasury issuance.',
      '以下因无法稳定获取而排除：罗素2000、STOXX 600、MSCI 新兴市场/亚洲除日本、风格指数、估值与盈利预期、市场广度、资金流与波动率；TIPS、5年期盈亏平衡通胀、5Y5Y 远期通胀、联邦基金/SOFR/OIS 期货、IG/HY OAS 与欧洲信用利差；CNH-CNY 价差与新兴市场货币；天然气、裂解价差、白银、铝、镍、锂及农产品；政策性金融债、回购成交量、信用利差与城投债；两融与沪深港通资金；政策结构化记录、国际收支明细、财政赤字与国债发行。') + '</div>';
  }

  /* ===== Detailed monitors (moved from the main page) ===== */
  function sign(v, dp, suffix) {
    if (v == null || isNaN(v)) return '—';
    var n = Number(v);
    return (n > 0 ? '+' : '') + num(n, dp) + (suffix || '');
  }
  function cls(v) { return v > 0 ? 'up' : (v < 0 ? 'down' : 'flat'); }

  // Dark-theme multi-series line chart. Series colors are passed in; grid/axis
  // colors are tuned for the navy board background.
  function dLineChart(series, opts) {
    opts = opts || {};
    var W = opts.width || 560, H = opts.height || 210;
    var L = 46, R = 12, T = 14, B = 34;
    var iw = W - L - R, ih = H - T - B;
    var all = [];
    series.forEach(function (s) { (s.points || []).forEach(function (p) { if (isFinite(p.y)) all.push(p.y); }); });
    if (!all.length) return '<div class="bd-note">' + bi('No data available.', '暂无数据。') + '</div>';
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    var pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.05 || 0.1;
    lo -= pad; hi += pad;
    var span = hi - lo || 1;
    var nPts = Math.max.apply(null, series.map(function (s) { return (s.points || []).length; })) || 1;
    function px(i) { return L + (nPts === 1 ? iw / 2 : (i / (nPts - 1)) * iw); }
    function py(v) { return T + ih - ((v - lo) / span) * ih; }
    var grid = '';
    for (var g = 0; g <= 4; g++) {
      var gv = lo + span * g / 4, gy = py(gv);
      grid += '<line x1="' + L + '" y1="' + gy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(1) +
        '" stroke="rgba(148,190,220,.16)" stroke-width="1"/>' +
        '<text x="' + (L - 6) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" class="bd-cv-axis">' + gv.toFixed(opts.dp == null ? 2 : opts.dp) + '</text>';
    }
    var paths = '', dots = '';
    series.forEach(function (s) {
      var seg = (s.points || []).filter(function (p) { return isFinite(p.y); });
      if (!seg.length) return;
      var coords = seg.map(function (p, i) { return px(i).toFixed(1) + ',' + py(p.y).toFixed(1); }).join(' ');
      paths += '<polyline fill="none" stroke="' + (s.color || '#5ee0d0') + '" stroke-width="' + (s.width || 2) +
        '" stroke-linejoin="round" stroke-linecap="round" points="' + coords + '"><title>' + esc(s.name || '') + '</title></polyline>';
      // Every data point gets a visible dot plus a larger transparent hit area
      // so hovering reliably reveals the exact value via <title>.
      dots += seg.map(function (p, i) {
        var cx = px(i).toFixed(1), cy = py(p.y).toFixed(1);
        var tip = (s.name || '') + ' · ' + (p.label || '') + ' · ' +
          num(p.y, opts.dp == null ? 2 : opts.dp) + (opts.unit || '');
        return '<circle data-tip="' + esc(tip) + '" cx="' + cx + '" cy="' + cy + '" r="2.8" fill="' + (s.color || '#5ee0d0') +
          '" stroke="#0b1b2b" stroke-width="0.7"><title>' + esc(tip) + '</title></circle>' +
          '<circle class="bd-hit" data-tip="' + esc(tip) + '" cx="' + cx + '" cy="' + cy + '" r="9" fill="transparent"><title>' + esc(tip) + '</title></circle>';
      }).join('');
    });
    var xlabels = (opts.xLabels || []).map(function (lab, i) {
      return '<text x="' + px(i).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" class="bd-cv-axis">' + esc(lab) + '</text>';
    }).join('');
    var legend = series.filter(function (s) { return s.name; }).map(function (s) {
      return '<span style="display:inline-flex;align-items:center;gap:5px;font-size:10px;color:#9fbdD2"><i style="width:11px;height:3px;border-radius:2px;background:' + (s.color || '#5ee0d0') + ';display:inline-block"></i>' + esc(s.name) + '</span>';
    }).join('');
    return '<div style="background:rgba(7,20,34,.42);border:1px solid rgba(146,186,214,.12);border-radius:10px;padding:6px 4px">' +
      '<svg class="bd-curve" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto;display:block">' +
      grid + paths + dots + xlabels + '</svg>' +
      (legend ? '<div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:6px;padding:0 6px">' + legend + '</div>' : '') + '</div>';
  }

  function capText(v, us) {
    if (v == null || !isFinite(v)) return '—';
    var unit = us ? 'USD' : 'CNY';
    if (v >= 1e12) return num(v / 1e12, 2) + '万亿 ' + unit;
    if (v >= 1e8) return num(v / 1e8, 0) + '亿 ' + unit;
    return num(v / 1e4, 0) + '万 ' + unit;
  }
  function moverGroup(titleEn, titleZh, rows, us) {
    var head = '<tr><th>' + bi('#', '#') + '</th><th>' + bi('Name', '名称') + '</th>' +
      '<th class="bd-num">' + bi('Price', '价格') + '</th><th class="bd-num">' + bi('Chg %', '涨跌幅') + '</th>' +
      '<th class="bd-num">' + bi('Mkt cap', '市值') + '</th>' + retHead() + '</tr>';
    var body = (!rows || !rows.length)
      ? '<tr><td colspan="7">' + bi('No data.', '暂无数据。') + '</td></tr>'
      : rows.map(function (r, i) {
          return '<tr><td class="bd-code">' + (i + 1) + '</td>' +
            '<td><b>' + bi(r.name_en || r.name, r.name_zh || r.name) + '</b><br><span class="bd-code">' + esc(r.code) + '</span></td>' +
            '<td class="bd-num">' + num(r.price, 2) + '</td>' +
            '<td class="bd-num"><span class="' + cls(r.change_pct) + '">' + sign(r.change_pct, 2, '%') + '</span></td>' +
            '<td class="bd-num">' + capText(r.mktcap, us) + '</td>' +
            retCells(r.code, r) + '</tr>';
        }).join('');
    return '<div class="bd-group"><div class="bd-group-title">' + bi(titleEn, titleZh) + '</div>' +
      '<table class="bd-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
  }
  function curve3Card(snap, titleEn, titleZh, srcEn, srcZh) {
    var pts = (snap && snap.points) || [];
    pts = pts.filter(function (p) { return p.tenor && (p.today || p.week || p.month); });
    var tenors = pts.map(function (p) { return p.tenor; });
    var series = [
      { name: 'Today / 今日', color: '#5ee0d0', width: 2.6, points: pts.map(function (p) { return { y: p.today && p.today.value, label: p.tenor }; }) },
      { name: '1 week ago / 上周', color: '#8fc8f0', width: 2, points: pts.map(function (p) { return { y: p.week && p.week.value, label: p.tenor }; }) },
      { name: '1 month ago / 上月', color: '#e8b56a', width: 2, points: pts.map(function (p) { return { y: p.month && p.month.value, label: p.tenor }; }) }
    ];
    return '<div class="bd-group"><div class="bd-group-title">' + bi(titleEn, titleZh) + '</div>' +
      dLineChart(series, { xLabels: tenors, dp: 2, unit: '%' }) +
      '<div class="bd-src" style="margin-top:6px;font-size:10px">' + bi(srcEn, srcZh) + '</div></div>';
  }
  function oasCard(o, color) {
    if (!o) return '';
    function cell(labelEn, labelZh, snap) {
      var v = snap ? snap.value : null, d = snap ? snap.date : '';
      return '<div style="background:rgba(94,224,208,.06);border:1px solid var(--dk-line);border-radius:8px;padding:7px 9px">' +
        '<div style="font-size:9px;color:#8fadc4;font-weight:700">' + bi(labelEn, labelZh) + '</div>' +
        '<div style="font-size:15px;font-weight:800;color:#f2f9ff;font-variant-numeric:tabular-nums">' + (v == null ? '—' : num(v, 2) + '%') + '</div>' +
        '<div style="font-size:9px;color:#7f9fb7">' + esc(d || '') + '</div></div>';
    }
    var hist = (o.history || []).map(function (h) { return { y: h.v, label: h.d }; });
    return '<div class="bd-group"><div class="bd-group-title">' + bi(o.name_en, o.name_zh) + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:8px">' +
      cell('Today', '今日', o.today) + cell('1 week ago', '一周前', o.week) + cell('1 month ago', '一月前', o.month) + '</div>' +
      dLineChart([{ name: o.name_en, color: color || '#8fc8f0', points: hist }], { width: 560, height: 150, dp: 2, unit: '%' }) +
      '<div class="bd-src" style="margin-top:6px;font-size:10px">' + bi('Option-adjusted spread · FRED', '期权调整利差 · FRED') + '</div></div>';
  }
  function cbRateCard(cb) {
    if (!cb || !cb.series) return '';
    var series = (cb.series || []).filter(function (s) { return s.points && s.points.length; });
    if (!series.length) return '';
    var W = 760, H = 270, L = 50, R = 16, T = 16, B = 42;
    var iw = W - L - R, ih = H - T - B;
    function monthIndex(d) {
      var p = String(d).split('-');
      return parseInt(p[0], 10) * 12 + (parseInt(p[1], 10) - 1);
    }
    var allVals = [], allDates = [];
    series.forEach(function (s) {
      s.points.forEach(function (p) {
        allDates.push(p.d);
        if (isFinite(p.v)) allVals.push(p.v);
      });
    });
    if (!allVals.length) return '';
    var minM = Math.min.apply(null, allDates.map(monthIndex));
    var maxM = Math.max.apply(null, allDates.map(monthIndex));
    var spanM = (maxM - minM) || 1;
    var lo = Math.min.apply(null, allVals), hi = Math.max.apply(null, allVals);
    var pad = (hi - lo) * 0.12 || 0.1;
    lo -= pad; hi += pad;
    var span = (hi - lo) || 1;
    function px(d) { return L + ((monthIndex(d) - minM) / spanM) * iw; }
    function py(v) { return T + ih - ((v - lo) / span) * ih; }

    var grid = '';
    for (var g = 0; g <= 4; g++) {
      var gv = lo + span * g / 4, gy = py(gv);
      grid += '<line x1="' + L + '" y1="' + gy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(1) + '" stroke="rgba(148,190,220,.16)" stroke-width="1"/>' +
        '<text x="' + (L - 6) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" class="bd-cv-axis">' + gv.toFixed(2) + '</text>';
    }
    var ticks = 8;
    for (var t = 0; t < ticks; t++) {
      var m = minM + Math.round(spanM * t / (ticks - 1));
      var yr = Math.floor(m / 12), mo = m % 12 + 1;
      var x = L + ((m - minM) / spanM) * iw;
      var label = String(yr).slice(2) + '/' + (mo < 10 ? '0' + mo : mo);
      grid += '<line x1="' + x.toFixed(1) + '" y1="' + (T + ih) + '" x2="' + x.toFixed(1) + '" y2="' + (T + ih + 4) + '" stroke="rgba(148,190,220,.3)"/>' +
        '<text x="' + x.toFixed(1) + '" y="' + (T + ih + 18) + '" text-anchor="middle" class="bd-cv-axis">' + label + '</text>';
    }
    var paths = '', dots = '';
    series.forEach(function (s) {
      var pts = s.points.slice().sort(function (a, b) { return monthIndex(a.d) - monthIndex(b.d); })
        .filter(function (p) { return isFinite(p.v); });
      if (!pts.length) return;
      var coords = pts.map(function (p) { return px(p.d).toFixed(1) + ',' + py(p.v).toFixed(1); }).join(' ');
      paths += '<polyline fill="none" stroke="' + s.color + '" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round" points="' + coords + '"><title>' + esc(s.name_en) + '</title></polyline>';
      dots += pts.map(function (p) {
        var cx = px(p.d).toFixed(1), cy = py(p.v).toFixed(1);
        var tip = esc(s.name_en) + ' · ' + esc(String(p.d).slice(0, 7)) + ' · ' + num(p.v, 2) + '%';
        return '<circle data-tip="' + esc(tip) + '" cx="' + cx + '" cy="' + cy + '" r="2.6" fill="' + s.color +
          '" stroke="#0b1b2b" stroke-width="0.7"><title>' + tip + '</title></circle>' +
          '<circle class="bd-hit" data-tip="' + esc(tip) + '" cx="' + cx + '" cy="' + cy + '" r="8" fill="transparent"><title>' + tip + '</title></circle>';
      }).join('');
    });
    var legend = series.map(function (s) {
      return '<span style="display:inline-flex;align-items:center;gap:5px;font-size:10px;color:#9fbdd2">' +
        '<i style="width:11px;height:3px;border-radius:2px;background:' + s.color + ';display:inline-block"></i>' + esc(s.name_en) + '</span>';
    }).join('');
    var latest = (cb.series || []).filter(function (s) { return s.latest; }).map(function (s) {
      return '<span style="display:inline-flex;align-items:center;gap:4px;font-size:10px;color:#a9c4d8;margin-right:12px">' +
        '<i style="width:9px;height:9px;border-radius:2px;background:' + s.color + ';display:inline-block"></i>' +
        esc(s.name_en) + ' <b style="color:#f2f9ff">' + num(s.latest.v, 2) + '%</b></span>';
    }).join('');
    return '<div class="bd-group" style="grid-column:span 2"><div class="bd-group-title">' + bi('Central bank policy rates', '各国央行政策利率') + '</div>' +
      '<div style="font-size:10px;color:#8fadc4;margin-bottom:8px">' + bi('3-month interbank rate proxy for policy stance, monthly (last 2 years). Declines show easing, rises show tightening.', '三个月银行间利率（政策取向代理指标），月度（近两年）。下行代表降息、上行代表加息。') + '</div>' +
      '<div style="display:flex;flex-wrap:wrap;margin-bottom:8px">' + latest + '</div>' +
      '<div style="background:rgba(7,20,34,.42);border:1px solid rgba(146,186,214,.12);border-radius:10px;padding:6px 4px">' +
      '<svg class="bd-curve" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto;display:block">' + grid + paths + dots + '</svg>' +
      '<div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:6px;padding:0 6px">' + legend + '</div></div>' +
      '<div class="bd-src" style="margin-top:6px;font-size:10px">' + bi(esc(cb.source || ''), esc(cb.source_zh || '')) + '</div></div>';
  }
  function moversSection(ex) {
    if (!ex || !ex.movers) return '';
    var m = ex.movers;
    return section('Stock movers & market-cap leaders', '个股涨跌榜与市值龙头',
      meta(m.asof || '', 'Eastmoney · daily snapshot', '东方财富 · 每日快照'),
      '<div class="bd-note">' + bi(
        'Gainers/losers ranked by daily change; leaders ranked by market capitalisation. Small-cap / penny stocks may top the gainers list.',
        '涨跌幅榜按当日涨跌排序，市值榜按总市值排序。涨幅榜前列可能为小盘股或仙股。') + '</div>' +
      '<div class="bd-groups">' +
      moverGroup('China · Top 10 gainers', '中国 · 涨幅前十', m.cn_gainers, false) +
      moverGroup('China · Top 5 losers', '中国 · 跌幅前五', m.cn_losers, false) +
      moverGroup('China · Top 10 by market cap', '中国 · 市值前十', m.cn_largecap, false) +
      '</div>' +
      '<div class="bd-groups bd-movers-pair">' +
      moverGroup('United States · Top 10 gainers', '美国 · 涨幅前十', m.us_gainers, true) +
      moverGroup('United States · Top 10 by market cap', '美国 · 市值前十', m.us_largecap, true) +
      '</div>', 'bd-movers');
  }
  function sectorMarketBlock(m, titleEn, titleZh) {
    if (!m || !(m.groups || []).length) return '';
    var groups = (m.groups || []).map(function (g) {
      var copy = Object.assign({}, g);
      copy.rows = (g.rows || []).slice().sort(function (a, b) {
        var av = a.chg == null ? -Infinity : Number(a.chg);
        var bv = b.chg == null ? -Infinity : Number(b.chg);
        return bv - av;
      });
      return copy;
    });
    return '<div class="bd-sector-market">' +
      '<div class="bd-sector-head"><h4>' + bi(titleEn, titleZh) + '</h4>' +
      meta(m.asof || '', m.source_en, m.source_zh) + '</div>' +
      (m.note_en || m.note_zh ? '<div class="bd-note">' + bi(m.note_en || '', m.note_zh || '') + '</div>' : '') +
      '<div class="bd-sector-stack">' + groups.map(function (g) { return quoteGroup(g, true); }).join('') + '</div>' +
      '</div>';
  }
  function sectorsSection(s) {
    if (!s) return '';
    return section('Industry performance', '行业涨跌幅',
      meta('', 'Daily close · sorted by change', '每日收盘 · 按涨跌幅排序'),
      '<div class="bd-note">' + bi(
        'China uses all 31 Shenwan Level-1 industries plus a separate technology split. The US uses liquid sector and technology ETF proxies because official GICS index turnover is not publicly available. Parent and supplementary categories overlap; do not sum them.',
        '中国展示申万一级全部31个行业，并单列科技细分。美国因 GICS 官方行业指数成交额无公开免费来源，采用流动性较高的行业与科技 ETF 代理。上级行业与补充分类重叠，不可加总。') + '</div>' +
      sectorMarketBlock(s.china, 'China · industries', '中国 · 行业') +
      sectorMarketBlock(s.us, 'United States · industries', '美国 · 行业'), 'bd-sectors');
  }
  function renderBoard(d, latest, extra, returns, sectors, root) {
    RETURNS = returns || {};
    var html = '';
    html += '<div class="bd-note">' + bi(d.note_en, d.note_zh) + '</div>';

    var ge = d.global_equities || {};
    html += section('Global equities', '全球股票', meta(ge.asof, ge.source_en, ge.source_zh),
      '<div class="bd-groups">' + (ge.groups || []).map(function (g) { return quoteGroup(g, false); }).join('') + '</div>', 'bd-global-eq');

    var ce = d.china_equities || {};
    html += section('China equities', '中国股票', meta(ce.asof, ce.source_en, ce.source_zh),
      '<div class="bd-groups">' + (ce.groups || []).map(function (g) { return quoteGroup(g, true); }).join('') + '</div>', 'bd-china-eq');

    html += moversSection(extra);
    html += sectorsSection(sectors);

    var usCurve = (latest.yield_curves && latest.yield_curves.USA) || {};
    var cnLive = (latest.yield_curves && latest.yield_curves.CHN && latest.yield_curves.CHN.coverage === 'full') ? latest.yield_curves.CHN : null;
    var cnCurve = cnLive ? { points: cnLive.points, asof: cnLive.date, source_en: cnLive.source, source_zh: cnLive.source_zh } : (d.cn_yield_curve || {});
    var rateRows = [
      spreadRow(usCurve.points, '2Y', '10Y', 'US 2s10s', '美国 2s10s 利差'),
      spreadRow(usCurve.points, '5Y', '30Y', 'US 5s30s', '美国 5s30s 利差'),
      spreadRow(cnCurve.points, '2Y', '10Y', 'China 10Y-2Y', '中国 10Y-2Y 利差'),
      spreadRow(cnCurve.points, '5Y', '30Y', 'China 30Y-5Y', '中国 30Y-5Y 利差'),
      { en: 'US 10Y breakeven inflation', zh: '美国10年期盈亏平衡通胀', value: d.us_breakeven_10y && d.us_breakeven_10y.value,
        unit: '%', asof: d.us_breakeven_10y && d.us_breakeven_10y.asof,
        source_en: 'St. Louis Fed', source_zh: '圣路易斯联储' }
    ].filter(Boolean);
    var det = extra || {};
    var rateInner =
      '<div class="bd-groups">' +
      curve3Card(det.us_curve_3t, 'US Treasury curve · today / week / month', '美国国债收益率曲线 · 今日 / 上周 / 上月',
        'FRED H.15 · three snapshots', 'FRED H.15 · 三个时点') +
      curve3Card(det.cn_curve_3t, 'China CGB curve · today / week / month', '中国国债收益率曲线 · 今日 / 上周 / 上月',
        'iFinD / ChinaBond · three snapshots', 'iFinD / 中债 · 三个时点') +
      '</div><div class="bd-groups">' + metricGroup('Spreads & inflation expectations', '利差与通胀预期', rateRows) +
      metricGroup('China money market & policy rates', '中国货币市场与政策利率', d.cn_money && d.cn_money.rows) + '</div>' +
      '<div class="bd-groups">' +
      '<div class="bd-oas-trio">' +
      oasCard(det.oas && det.oas.ig, '#8fc8f0') +
      oasCard(det.oas && det.oas.hy, '#e8b56a') +
      oasCard(det.oas && det.oas.ccc, '#f08a8a') +
      '</div>' +
      cbRateCard(det.central_banks) +
      '</div>';
    html += section('Fixed income & rates', '固定收益与利率',
      meta('', 'FRED / iFinD / ChinaBond', 'FRED / iFinD / 中债'), rateInner, 'bd-rates');

    var fx = fxRows(latest);
    var dxy = assetRows(latest).filter(function (r) { return r.en === 'US Dollar Index'; });
    html += section('FX & global liquidity', '外汇与全球流动性',
      meta('', 'Frankfurter / ECB / Eastmoney', 'Frankfurter / ECB / 东方财富'),
      '<div class="bd-groups">' + metricGroup('US dollar index', '美元指数', dxy) +
      metricGroup('Major pairs', '主要货币对', fx) + '</div>', 'bd-fx');

    var commodities = assetRows(latest).filter(function (r) { return r.en !== 'US Dollar Index'; });
    (d.commodity_cn && d.commodity_cn.rows || []).forEach(function (r) {
      commodities.push({ en: r.en, zh: r.zh, value: r.value, dp: 0,
        unit: r.unit_zh ? r.unit_zh : r.unit, asof: d.commodity_cn.asof,
        source_en: d.commodity_cn.source_en, source_zh: d.commodity_cn.source_zh });
    });
    html += section('Commodities', '大宗商品',
      meta('', 'Eastmoney / iFinD', '东方财富 / iFinD'),
      '<div class="bd-groups">' + metricGroup('Prices', '价格', commodities) + '</div>', 'bd-commodities');

    html += '<div class="bd-note">' + bi(
      'US and China macro indicators (growth, inflation, employment, money & rates, fiscal) are no longer repeated here. They are shown in the Regional Monitor on the main page, inside the United States and China cards respectively.',
      '美国与中国的宏观指标（增长、通胀、就业、货币与利率、财政）不再在看板重复展示，已移至主页「区域监测」中各自的美国板块与中国板块内。') + '</div>';

    html += excludedNote();

    root.innerHTML = html;
    initChartTips(root);
  }

  /* Custom hover tooltip for chart data points. Native SVG <title> tooltips
     are unreliable (long delay / not shown in many browsers), so we render a
     floating HTML label that follows the cursor using each dot's data-tip. */
  function initChartTips(root) {
    if (document.getElementById('bdTip')) return;
    var tip = document.createElement('div');
    tip.id = 'bdTip';
    tip.className = 'bd-tip';
    tip.style.display = 'none';
    document.body.appendChild(tip);
    root.addEventListener('mousemove', function (e) {
      var t = e.target;
      var tipText = t && t.getAttribute ? t.getAttribute('data-tip') : null;
      if (!tipText) { tip.style.display = 'none'; return; }
      tip.textContent = tipText.replace(/&amp;/g, '&').replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      tip.style.display = 'block';
      var px = e.clientX + 14, py = e.clientY + 14;
      var w = tip.offsetWidth, h = tip.offsetHeight;
      if (px + w > window.innerWidth - 8) px = e.clientX - w - 12;
      if (py + h > window.innerHeight - 8) py = e.clientY - h - 12;
      tip.style.left = px + 'px';
      tip.style.top = py + 'px';
    });
    root.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
  }

  function fetchJSON(path, embeddedKey) {
    return fetch(path, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' HTTP ' + r.status);
      return r.json();
    }).catch(function () {
      var emb = window.__MI_EMBEDDED__ || {};
      return embeddedKey ? (emb[embeddedKey] || null) : null;
    });
  }
  function start() {
    var boardRoot = document.getElementById('boardRoot');
    if (!boardRoot) return;
    Promise.all([
      fetchJSON('data/board.json', 'board'),
      fetchJSON('data/latest.json', 'latest'),
      fetchJSON('data/extra.json', 'extra'),
      fetchJSON('data/returns.json', 'returns'),
      fetchJSON('data/sectors.json', 'sectors')
    ]).then(function (res) {
      if (!res[0]) {
        boardRoot.innerHTML = '<div class="bd-error">Unable to load market data.</div>';
        return;
      }
      renderBoard(res[0], res[1] || {}, res[2], res[3] || {}, res[4], boardRoot);
    }).catch(function (e) {
      boardRoot.innerHTML = '<div class="bd-error">' + esc(e.message) + '</div>';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
