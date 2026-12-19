/* Market Intelligence dashboard - renders public data into the page. */
(function () {
  'use strict';

  var state = { data: null, board: null, brief: null, commentary: null, extra: null, lang: 'en' };
  var PANELS = ['equities', 'rates', 'fx', 'commodities', 'etf', 'alt'];

  function $(id) { return document.getElementById(id); }
  function bi(en, zh) {
    return '<span class="lang-en">' + (en == null ? '' : en) + '</span>' +
           '<span class="lang-zh">' + (zh == null ? '' : zh) + '</span>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v, dp) {
    if (v == null || isNaN(v)) return '—';
    return Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }
  function sign(v, dp, suffix) {
    if (v == null || isNaN(v)) return '—';
    var n = Number(v);
    return (n > 0 ? '+' : '') + num(n, dp) + (suffix || '');
  }
  function cls(v) { return v > 0 ? 'up' : (v < 0 ? 'down' : 'flat'); }

  /* ---------- sparkline ---------- */
  function spark(history, colorOverride) {
    if (!history || history.length < 2) return '';
    var vals = history.map(function (p) { return p.v; }).filter(function (v) { return isFinite(v); });
    if (vals.length < 2) return '';
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var span = hi - lo || 1;
    var w = 76, h = 28, pad = 2;
    var pts = vals.map(function (v, i) {
      var x = pad + (i / (vals.length - 1)) * (w - pad * 2);
      var y = h - pad - ((v - lo) / span) * (h - pad * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var color = colorOverride || (vals[vals.length - 1] >= vals[0] ? '#c0392b' : '#1e8449');
    return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
           '<polyline fill="none" stroke="' + color + '" stroke-width="1.5" stroke-linejoin="round" points="' + pts + '"/></svg>';
  }

  /* ---------- yield curve chart ---------- */
  function yieldCurveChart(curve) {
    if (!curve) return '';
    var pts = (curve.points || []).filter(function (p) { return p.value != null && isFinite(p.value); });
    var head = '<div class="yc-block"><div class="yc-head">' +
      '<span class="yc-title">' + bi(esc(curve.name_en || 'Yield Curve'), esc(curve.name_zh || '收益率曲线')) + '</span>' +
      (curve.date ? '<span class="yc-date">' + esc(curve.date) + '</span>' : '') + '</div>';
    if (!pts.length) {
      return head + '<div class="yc-empty">' +
        bi('No public keyless bond-yield data available for this economy.',
           '该经济体暂无可用的公开债券收益率数据。') + '</div></div>';
    }
    // One tenor point: render as a single marker, not a fake curve.
    if (pts.length < 2) {
      var p = pts[0];
      return head + '<div class="yc-single"><span class="yc-single-tenor">' + esc(p.tenor) +
        '</span><span class="yc-single-val">' + num(p.value, 2) + '%</span>' +
        '<span class="yc-tag">' + bi('Limited public data', '公开数据有限') + '</span></div>' +
        '<div class="yc-src">' + bi(esc(curve.source || ''), esc(curve.source_zh || '')) + '</div></div>';
    }
    // Full curve: SVG line chart with axes.
    var W = 300, H = 128, L = 34, R = 8, T = 10, B = 22;
    var vals = pts.map(function (p) { return p.value; });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = (hi - lo) * 0.15 || 0.15;
    lo = Math.max(0, lo - pad); hi = hi + pad;
    var span = hi - lo || 1;
    var iw = W - L - R, ih = H - T - B;
    var xy = pts.map(function (p, i) {
      return {
        x: L + (i / (pts.length - 1)) * iw,
        y: T + ih - ((p.value - lo) / span) * ih,
        p: p
      };
    });
    var line = xy.map(function (o) { return o.x.toFixed(1) + ',' + o.y.toFixed(1); }).join(' ');
    var area = 'M' + L + ',' + (T + ih) + ' L' + line.replace(/ /g, ' L') + ' L' + (L + iw) + ',' + (T + ih) + ' Z';
    // horizontal gridlines (3 levels)
    var grid = '';
    for (var g = 0; g <= 2; g++) {
      var gv = lo + (span * g / 2);
      var gy = T + ih - (g / 2) * ih;
      grid += '<line x1="' + L + '" y1="' + gy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(1) +
        '" stroke="#e4ecf2" stroke-width="1"/>' +
        '<text x="' + (L - 5) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" class="yc-axis">' + gv.toFixed(1) + '</text>';
    }
    var dots = xy.map(function (o) {
      return '<circle cx="' + o.x.toFixed(1) + '" cy="' + o.y.toFixed(1) + '" r="2.6" fill="#1f6f8b"><title>' +
        esc(o.p.tenor + '  ' + num(o.p.value, 2) + '%') + '</title></circle>';
    }).join('');
    var labels = xy.map(function (o) {
      return '<text x="' + o.x.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" class="yc-axis">' + esc(o.p.tenor) + '</text>';
    }).join('');
    var svg = '<svg class="yc-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">' +
      '<defs><linearGradient id="ycFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#2b8fb0" stop-opacity="0.22"/>' +
      '<stop offset="100%" stop-color="#2b8fb0" stop-opacity="0"/></linearGradient></defs>' +
      grid + '<path d="' + area + '" fill="url(#ycFill)"/>' +
      '<polyline fill="none" stroke="#1f6f8b" stroke-width="2" stroke-linejoin="round" points="' + line + '"/>' +
      dots + labels + '</svg>';
    // 2s10s spread if both tenors exist
    var byTenor = {};
    pts.forEach(function (p) { byTenor[p.tenor] = p.value; });
    var spread = '';
    if (byTenor['2Y'] != null && byTenor['10Y'] != null) {
      var s = (byTenor['10Y'] - byTenor['2Y']);
      spread = '<span class="yc-spread">' + bi('2s10s', '10年-2年利差') + ' ' +
        '<b class="' + cls(s) + '">' + sign(s * 100, 0, 'bp') + '</b></span>';
    }
    return head + svg + '<div class="yc-foot">' + spread +
      '<span class="yc-src">' + bi(esc(curve.source || ''), esc(curve.source_zh || '')) + '</span></div></div>';
  }

  /* ---------- card helpers ---------- */
  function marketCard(item, history, dp) {
    var chg = item.change_pct;
    var changeLine = item.change == null ? sign(chg, 2, '%') : sign(item.change, dp) + '  (' + sign(chg, 2, '%') + ')';
    return '<div class="mcard">' +
      '<div class="label">' + bi(esc(item.name_en), esc(item.name_zh)) + '</div>' +
      '<div class="val">' + num(item.price, dp == null ? 2 : dp) + '</div>' +
      '<div class="chg ' + cls(chg) + '">' + changeLine + '</div>' +
      '<div class="asof">' + esc(item.asof || '') + '</div>' +
      spark(history) + '</div>';
  }

  function dataCard(labelEn, labelZh, value, dp, suffix, metaEn, metaZh, history) {
    return '<div class="dcard">' +
      '<div class="k">' + bi(esc(labelEn), esc(labelZh)) + '</div>' +
      '<div class="v">' + num(value, dp) + '<span class="unit"> ' + esc(suffix || '') + '</span></div>' +
      (metaEn ? '<div class="meta">' + bi(esc(metaEn), esc(metaZh)) + '</div>' : '') +
      spark(history) + '</div>';
  }

  function fredMap() {
    var by = {};
    ((state.data || {}).fred || []).forEach(function (x) { by[x.id] = x; });
    return by;
  }

  /* ---------- LIVE 03 brief ---------- */
  function renderBrief() {
    var b = state.brief;
    if (!b) { $('briefContent').innerHTML = '<div class="card muted small">Brief unavailable.</div>'; return; }
    var items = (b.items || []).map(function (it) {
      return '<div class="bitem"><span class="num">' + bi(esc(it.tag || ''), esc(it.tag_zh || it.tag || '')) + '</span>' +
        '<h4>' + bi(esc(it.title && it.title.en), esc(it.title && it.title.zh)) + '</h4>' +
        '<p>' + bi(esc(it.body && it.body.en), esc(it.body && it.body.zh)) + '</p>' +
        '<div class="why">' + bi(esc(it.why && it.why.en), esc(it.why && it.why.zh)) + '</div></div>';
    }).join('');
    var watch = (b.watchlist || []).map(function (w) {
      return '<li>' + bi(esc(w.en), esc(w.zh)) + '</li>';
    }).join('');
    $('briefContent').innerHTML =
      '<div class="brief-head">' +
        '<div class="brief-main"><span class="num">' + esc(b.date || '') + ' · ' + bi('Daily Brief', '每日简报') + '</span>' +
          '<h3>' + bi(esc(b.headline && b.headline.en), esc(b.headline && b.headline.zh)) + '</h3>' +
          '<div class="small">' + bi(esc(b.summary && b.summary.en), esc(b.summary && b.summary.zh)) + '</div>' +
        '</div>' +
        '<div class="brief-side"><span class="num">' + bi('Watch list', '关注要点') + '</span>' +
          '<ul>' + (watch || '<li>—</li>') + '</ul></div>' +
      '</div>' +
      '<div class="brief-items">' + items + '</div>';
  }

  /* ---------- 1. Equity indices ---------- */
  function renderEquities() {
    var d = state.data;
    var histMap = { SPX: 'SP500', NDX: 'NASDAQCOM', DJIA: 'DJIA', N225: 'NIKKEI225' };
    var fh = fredMap();
    $('equityGrid').innerHTML = (d.indices || []).map(function (it) {
      return marketCard(it, (fh[histMap[it.id]] || {}).history || [], 2);
    }).join('');
  }

  /* ---------- 2. Rates & credit ---------- */
  function renderRates() {
    var by = fredMap();
    var want = ['DGS2', 'DGS10', 'T10Y2Y', 'DFEDTARU', 'VIXCLS', 'BAMLC0A0CM', 'BAMLH0A0HYM2', 'DTWEXBGS'];
    $('ratesGrid').innerHTML = want.filter(function (id) { return by[id]; }).map(function (id) {
      var x = by[id];
      var suffix = (id === 'VIXCLS' || id === 'DTWEXBGS') ? '' : '%';
      return dataCard(x.name_en, x.name_zh, x.value, 2, suffix, x.date || '', x.date || '', x.history);
    }).join('');
    $('ratesNote').innerHTML = '<div class="callout">' +
      bi('Curve = 10Y minus 2Y. Credit spreads are option-adjusted spreads (OAS) in percent.',
         '期限利差＝10年期减2年期。信用利差为期权调整利差（OAS），单位为百分比。') + '</div>';
  }

  /* ================= EXTRA DATASETS (movers, 3-time curves, OAS, CB rates) ================= */

  // Generic multi-series line chart. series: [{name,color,points:[{x,y}]}]
  // xLabels supplied for categorical x axis (tenors); otherwise uses point.d dates.
  function lineChart(series, opts) {
    opts = opts || {};
    var W = opts.width || 560, H = opts.height || 210;
    var L = 42, R = 12, T = 14, B = 34;
    var iw = W - L - R, ih = H - T - B;
    var all = [];
    series.forEach(function (s) { (s.points || []).forEach(function (p) { if (isFinite(p.y)) all.push(p.y); }); });
    if (!all.length) return '<div class="ex-empty">' + bi('No data available.', '暂无数据。') + '</div>';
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
        '" stroke="#e7eef3" stroke-width="1"/>' +
        '<text x="' + (L - 6) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" class="ex-axis">' + gv.toFixed(opts.dp == null ? 2 : opts.dp) + '</text>';
    }
    var paths = '', dots = '';
    series.forEach(function (s) {
      var seg = (s.points || []).filter(function (p) { return isFinite(p.y); });
      if (!seg.length) return;
      var coords = seg.map(function (p, i) { return px(i).toFixed(1) + ',' + py(p.y).toFixed(1); }).join(' ');
      paths += '<polyline fill="none" stroke="' + (s.color || '#1f6f8b') + '" stroke-width="' + (s.width || 2) +
        '" stroke-linejoin="round" stroke-linecap="round" points="' + coords + '"><title>' + esc(s.name) + '</title></polyline>';
      if (seg.length <= 14) {
        dots += seg.map(function (p, i) { return '<circle cx="' + px(i).toFixed(1) + '" cy="' + py(p.y).toFixed(1) +
          '" r="2.4" fill="' + (s.color || '#1f6f8b') + '"><title>' + esc(s.name + '  ' + (p.label || '') + '  ' + num(p.y, opts.dp == null ? 2 : opts.dp) + (opts.unit || '')) + '</title></circle>'; }).join('');
      }
    });
    var xlabels = '';
    (opts.xLabels || []).forEach(function (lab, i) {
      xlabels += '<text x="' + px(i).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" class="ex-axis">' + esc(lab) + '</text>';
    });
    var legend = '<div class="ex-legend">' + series.map(function (s) {
      return '<span class="ex-lg"><i style="background:' + (s.color || '#1f6f8b') + '"></i>' + esc(s.name) + '</span>';
    }).join('') + '</div>';
    var svg = '<svg class="ex-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">' + grid + paths + dots + xlabels + '</svg>';
    return svg + legend;
  }

  // Movers + market-cap tables (China & US), each with fundamentals.
  function renderMovers() {
    var root = $('moversRoot');
    if (!root) return;
    var ex = state.extra;
    if (!ex || !ex.movers) { root.innerHTML = ''; return; }
    var m = ex.movers;
    function capText(v, us) {
      if (v == null || !isFinite(v)) return '—';
      var unit = us ? 'USD' : 'CNY';
      if (v >= 1e12) return num(v / 1e12, 2) + '万亿 ' + unit;
      if (v >= 1e8) return num(v / 1e8, 0) + '亿 ' + unit;
      return num(v / 1e4, 0) + '万 ' + unit;
    }
    function table(rows, us) {
      if (!rows || !rows.length) return '<div class="ex-empty">' + bi('No data.', '暂无数据。') + '</div>';
      return '<table class="ex-table"><thead><tr>' +
        '<th>' + bi('#', '#') + '</th>' +
        '<th>' + bi('Name', '名称') + '</th>' +
        '<th>' + bi('Price', '价格') + '</th>' +
        '<th>' + bi('Chg %', '涨跌幅') + '</th>' +
        '<th>' + bi('Mkt cap', '市值') + '</th></tr></thead><tbody>' +
        rows.map(function (r, i) {
          return '<tr><td class="ex-rank">' + (i + 1) + '</td>' +
            '<td class="ex-nm"><b>' + bi(esc(r.name_en || r.name), esc(r.name_zh || r.name)) + '</b><small>' + esc(r.code) + '</small></td>' +
            '<td>' + num(r.price, 2) + '</td>' +
            '<td class="' + cls(r.change_pct) + '">' + sign(r.change_pct, 2, '%') + '</td>' +
            '<td>' + capText(r.mktcap, us) + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    function block(titleEn, titleZh, rows, us, note) {
      return '<div class="ex-card"><h4 class="ex-ct">' + bi(titleEn, titleZh) + '</h4>' +
        (note ? '<div class="ex-note">' + bi(note[0], note[1]) + '</div>' : '') + table(rows, us) + '</div>';
    }
    root.innerHTML =
      '<h3 class="ex-h3">' + bi('Stock movers & market-cap leaders', '个股涨跌榜与市值龙头') + '</h3>' +
      '<div class="ex-note global">' + bi(
        'Daily snapshot from Eastmoney. Gainers/losers ranked by daily change; leaders ranked by market capitalisation. ' + (m.asof || ''),
        '东方财富每日快照。涨跌幅榜按当日涨跌排序，市值榜按总市值排序。' + (m.asof || '')) + '</div>' +
      '<div class="ex-grid2">' +
        block('China · Top 10 gainers', '中国 · 涨幅前十', m.cn_gainers, false) +
        block('China · Top 5 losers', '中国 · 跌幅前五', m.cn_losers, false) +
        block('China · Top 10 by market cap', '中国 · 市值前十', m.cn_largecap, false) +
        block('United States · Top 10 gainers', '美国 · 涨幅前十', m.us_gainers, true) +
        '<div class="ex-card span2">' + block('United States · Top 5 losers', '美国 · 跌幅前五', m.us_losers, true) + '</div>' +
        '<div class="ex-card span2">' + block('United States · Top 10 by market cap', '美国 · 市值前十', m.us_largecap, true) + '</div>' +
      '</div>';
  }

  // Yield-curve three-time snapshot: 3 lines (today / week ago / month ago) by tenor.
  function curve3Block(snap, titleEn, titleZh, srcEn, srcZh) {
    var pts = (snap && snap.points) || [];
    pts = pts.filter(function (p) { return p.tenor && (p.today || p.week || p.month); });
    var tenors = pts.map(function (p) { return p.tenor; });
    var series = [
      { name: 'Today / 今日', color: '#c0392b', width: 2.4,
        points: pts.map(function (p) { return { y: p.today && p.today.value, label: p.tenor }; }) },
      { name: '1 week ago / 一周前', color: '#1f6f8b', width: 2,
        points: pts.map(function (p) { return { y: p.week && p.week.value, label: p.tenor }; }) },
      { name: '1 month ago / 一月前', color: '#7f8c8d', width: 2,
        points: pts.map(function (p) { return { y: p.month && p.month.value, label: p.tenor }; }) },
    ];
    var asof = pts.map(function (p) { return p.today && p.today.date; }).filter(Boolean).pop() || '';
    return '<div class="ex-card"><h4 class="ex-ct">' + bi(titleEn, titleZh) +
      (asof ? '<span class="ex-asof">' + esc(asof) + '</span>' : '') + '</h4>' +
      lineChart(series, { xLabels: tenors, dp: 2, unit: '%' }) +
      '<div class="ex-src">' + bi(srcEn, srcZh) + '</div></div>';
  }

  function oasCards(oas) {
    if (!oas) return '';
    var keys = ['ig', 'hy'];
    return '<div class="ex-oas">' + keys.filter(function (k) { return oas[k]; }).map(function (k) {
      var o = oas[k];
      function cell(labelEn, labelZh, snap) {
        var v = snap ? snap.value : null, d = snap ? snap.date : '';
        return '<div class="ex-3t-cell"><div class="k">' + bi(labelEn, labelZh) + '</div>' +
          '<div class="v">' + (v == null ? '—' : num(v, 2) + '%') + '</div>' +
          '<div class="d">' + esc(d || '') + '</div></div>';
      }
      return '<div class="ex-card ex-oas-card"><h4 class="ex-ct">' + bi(o.name_en, o.name_zh) + '</h4>' +
        '<div class="ex-3t">' +
        cell('Today', '今日', o.today) + cell('1 week ago', '一周前', o.week) + cell('1 month ago', '一月前', o.month) +
        '</div>' + lineChart([{ name: o.name_en, color: (k === 'ig' ? '#1f6f8b' : '#c0392b'),
          points: (o.history || []).map(function (h) { return { y: h.v, label: h.d }; }) }],
          { width: 560, height: 150, dp: 2, unit: '%' }) +
        '<div class="ex-note">' + bi('Option-adjusted spread · source FRED', '期权调整利差 · 来源 FRED') + '</div></div>';
    }).join('') + '</div>';
  }

  function cbRateChart(cb) {
    if (!cb || !cb.series) return '';
    var series = cb.series.filter(function (s) { return s.points && s.points.length; }).map(function (s) {
      return { name: s.name_en, color: s.color,
        points: s.points.map(function (p) { return { y: p.v, label: p.d }; }) };
    });
    var latestLabels = cb.series.filter(function (s) { return s.latest; }).map(function (s) {
      return '<div class="ex-cb-last"><i style="background:' + s.color + '"></i>' + esc(s.name_en) +
        ' <b>' + num(s.latest.v, 2) + '%</b> <small>' + esc(s.latest.d) + '</small></div>';
    }).join('');
    return '<div class="ex-card"><h4 class="ex-ct">' + bi('Central bank policy rates', '各国央行政策利率') + '</h4>' +
      '<div class="ex-note">' + bi('Monthly policy-rate proxy; declines show easing, rises show tightening.',
        '月度政策利率代理；下行代表降息、上行代表加息。') + '</div>' +
      '<div class="ex-cb-last-wrap">' + latestLabels + '</div>' +
      lineChart(series, { width: 720, height: 240, dp: 2, unit: '%' }) +
      '<div class="ex-note">' + bi(esc(cb.source || ''), esc(cb.source_zh || '')) + '</div></div>';
  }

  function threeTimeCurveBlock(snap, titleEn, titleZh, srcEn, srcZh) {
    if (!snap || !snap.points || !snap.points.length) return '';
    var pts = snap.points;
    var tenors = pts.map(function (p) { return p.tenor; });
    var series = [
      { name: 'Today / 今日', color: '#c0392b', width: 2.6,
        points: pts.map(function (p) { return { y: p.today && p.today.value, label: p.tenor }; }) },
      { name: '1 week ago / 上周', color: '#1f6f8b', width: 2,
        points: pts.map(function (p) { return { y: p.week && p.week.value, label: p.tenor }; }) },
      { name: '1 month ago / 上月', color: '#d68910', width: 2,
        points: pts.map(function (p) { return { y: p.month && p.month.value, label: p.tenor }; }) },
    ];
    return '<div class="ex-card"><h4 class="ex-ct">' + bi(titleEn, titleZh) + '</h4>' +
      lineChart(series, { xLabels: tenors, dp: 2, unit: '%' }) +
      '<div class="ex-note">' + bi(srcEn, srcZh) + '</div></div>';
  }

  function renderExtra() {
    var ex = state.extra;
    var rm = $('moversRoot'), rr = $('ratesExtraRoot');
    if (rm) renderMovers();
    if (!rr) return;
    if (!ex) { rr.innerHTML = ''; return; }
    var html = '<h3 class="ex-sec">' + bi('Fixed income · detailed monitors', '固定收益 · 细化监测') + '</h3>';
    html += '<div class="ex-grid2">' +
      threeTimeCurveBlock(ex.us_curve_3t, 'US Treasury curve · today vs week vs month',
        '美国国债收益率曲线 · 今日 / 上周 / 上月',
        'Source: FRED H.15 · three real snapshots', '来源：FRED H.15 · 三个真实时点') +
      threeTimeCurveBlock(ex.cn_curve_3t, 'China CGB curve · today vs week vs month',
        '中国国债收益率曲线 · 今日 / 上周 / 上月',
        'Source: iFinD / ChinaBond · three real snapshots', '来源：iFinD / 中债 · 三个真实时点') +
      '</div>';
    html += oasCards(ex.oas);
    html += cbRateChart(ex.central_banks);
    rr.innerHTML = html;
  }

  /* ---------- 3. Foreign exchange ---------- */
  function renderFX() {
    var d = state.data;
    var cx = {};
    (((state.commentary || {}).fx) || []).forEach(function (x) { cx[x.id] = x; });
    var rows = (d.fx || []).map(function (f) {
      var c = cx[f.id] || {};
      var d1 = f.change_pct_1d, d5 = f.change_pct_5d;
      var line = num(f.value, 4) + (d1 == null ? '' : ' <span class="' + cls(d1) + '">' + sign(d1, 2, '%') + '</span>');
      var sub = d5 == null ? '—' : sign(d5, 2, '%') + ' 5d';
      return '<div class="fx-row">' +
        '<div><div class="pair">' + bi(esc(c.pair_en || f.name_en), esc(c.pair_zh || f.name_zh)) + '</div>' + spark(f.history) + '</div>' +
        '<div class="mv">' + line + '<small class="' + cls(d5) + '">' + esc(sub) + '</small>' +
          '<div class="tiny muted">' + esc(f.date || '') + '</div></div>' +
        '<div class="why">' + bi(esc(c.why_en || ''), esc(c.why_zh || '')) + '</div>' +
      '</div>';
    });
    // Add offshore CNY quote from Eastmoney as a supplementary row.
    var cnh = (d.assets || []).filter(function (a) { return a.id === 'USDCNH'; })[0];
    if (cnh) {
      rows.push('<div class="fx-row">' +
        '<div><div class="pair">' + bi('USD / offshore CNY (Eastmoney)', '美元兑离岸人民币（东方财富）') + '</div></div>' +
        '<div class="mv">' + num(cnh.price, 4) + ' <span class="' + cls(cnh.change_pct) + '">' + sign(cnh.change_pct, 2, '%') + '</span>' +
          '<div class="tiny muted">' + esc(cnh.asof || '') + '</div></div>' +
        '<div class="why">' + bi('Offshore CNH trades alongside the onshore fix and reflects dollar demand and policy expectations.',
          '离岸人民币与在岸中间价并行交易，反映美元需求与政策预期。') + '</div></div>');
    }
    $('fxGrid').innerHTML = rows.join('');
  }

  /* ---------- 4. Commodities ---------- */
  function renderCommodities() {
    var d = state.data, by = fredMap();
    var com = (d.assets || []).filter(function (a) { return a.id === 'GC00Y' || a.id === 'CL00Y'; });
    var cards = com.map(function (a) {
      return dataCard(a.name_en, a.name_zh, a.price, 2, '', a.change_pct == null ? '' : sign(a.change_pct, 2, '%'),
        a.change_pct == null ? '' : sign(a.change_pct, 2, '%'), null);
    });
    [['DCOILBRENTEU', 'Brent Crude', '布伦特原油现货'], ['DCOILWTICO', 'WTI Crude (spot)', 'WTI原油现货']].forEach(function (s) {
      var x = by[s[0]];
      if (x) cards.push(dataCard(s[1], s[2], x.value, 2, '', x.date, x.date, x.history));
    });
    $('assetGrid').innerHTML = cards.join('');
    var ac = {};
    (((state.commentary || {}).assets) || []).forEach(function (x) { ac[x.id] = x; });
    $('assetWhy').innerHTML = com.filter(function (a) { return ac[a.id]; }).map(function (a) {
      return '<div class="asset-why"><b>' + bi(esc(a.name_en), esc(a.name_zh)) + '</b> — ' +
        bi(esc(ac[a.id].why_en), esc(ac[a.id].why_zh)) + '</div>';
    }).join('');
  }

  /* ---------- 5. Fund / ETF ---------- */
  function renderETF() {
    var d = state.data;
    var etfs = d.etfs || [];
    function group(pred, en, zh) {
      var list = etfs.filter(pred);
      if (!list.length) return '';
      return '<h3 style="margin-top:14px">' + bi(en, zh) + '</h3>' +
        '<div class="market-grid">' + list.map(function (x) { return marketCard(x, null, 3); }).join('') + '</div>';
    }
    $('etfGrid').innerHTML =
      group(function (x) { return /QQQ|TLT/.test(x.id); }, 'US-listed ETF', '美国上市 ETF') +
      group(function (x) { return !/QQQ|TLT/.test(x.id); }, 'China-listed ETF', '中国上市 ETF');
  }

  /* ---------- 6. Alternative assets ---------- */
  function renderAlternatives() {
    var d = state.data, by = fredMap();
    var cards = (d.crypto || []).map(function (c) {
      return '<div class="mcard"><div class="label">' + bi(esc(c.name_en), esc(c.name_zh)) + '</div>' +
        '<div class="val">' + num(c.price, 2) + '</div>' +
        '<div class="tiny muted">' + esc(c.asof || '') + '</div>' + spark(c.history) + '</div>';
    });
    var vix = by.VIXCLS;
    if (vix) cards.push(dataCard(vix.name_en, vix.name_zh, vix.value, 2, '', vix.date, vix.date, vix.history));
    var dxy = (d.assets || []).filter(function (a) { return a.id === 'UDI'; })[0];
    if (dxy) cards.push(dataCard(dxy.name_en, dxy.name_zh, dxy.price, 2, '', dxy.asof, dxy.asof, null));
    $('altGrid').innerHTML = cards.join('');
  }

  /* ---------- Per-country macro panels (US / China) ----------
     Values come from data/board.json (iFinD snapshot) plus the public FRED
     series in data/latest.json. Each indicator is grouped by theme and placed
     only inside its own country card - never in a mixed global table. */
  function pickRow(rows, en) {
    rows = rows || [];
    for (var i = 0; i < rows.length; i++) if (rows[i].en === en) return rows[i];
    return null;
  }
  function macroRowFromBoard(r) {
    if (!r) return null;
    return { en: r.en, zh: r.zh, value: r.value, dp: 2, unit: r.unit || '',
      asof: r.asof || '', srcEn: r.source_en || '', srcZh: r.source_zh || '', hist: null };
  }
  function macroGroupHtml(titleEn, titleZh, rows) {
    var valid = (rows || []).filter(function (r) {
      return r && r.value != null && isFinite(Number(r.value));
    });
    if (!valid.length) return '';
    return '<div class="cm-group"><div class="cm-group-title">' + bi(titleEn, titleZh) + '</div>' +
      '<div class="table-wrap"><table><thead><tr><th>' + bi('Indicator', '指标') + '</th><th>' +
      bi('Latest', '最新值') + '</th><th>' + bi('Period', '数据期') + '</th><th>' +
      bi('Source', '来源') + '</th><th>' + bi('Trend', '走势') + '</th></tr></thead><tbody>' +
      valid.map(function (r) {
        return '<tr><td>' + bi(esc(r.en), esc(r.zh)) + '</td><td><b>' + num(r.value, r.dp) +
          (r.unit ? '<span class="cm-unit">' + esc(r.unit) + '</span>' : '') + '</b></td>' +
          '<td>' + esc(r.asof || '—') + '</td><td>' + bi(esc(r.srcEn), esc(r.srcZh)) + '</td>' +
          '<td>' + (spark(r.hist) || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }
  function countryMacroPanel(code, d, b, fh) {
    if (!b) return '';
    var cm = (b.china_macro && b.china_macro.rows) || [];
    var um = (b.us_macro_ifind && b.us_macro_ifind.rows) || [];
    var mm = (b.cn_money && b.cn_money.rows) || [];
    var usaMonthly = {}, fred = {};
    (((d.country_monthly || {}).USA) || []).forEach(function (x) { usaMonthly[x.id] = x; });
    (d.fred || []).forEach(function (x) { fred[x.id] = x; });
    function fredRow(id, en, zh, dp, unitOverride) {
      var x = usaMonthly[id] || fred[id];
      if (!x) return null;
      return { en: en, zh: zh, value: x.value, dp: dp == null ? 2 : dp,
        unit: unitOverride == null ? (x.unit || '%') : unitOverride,
        asof: x.date || '', srcEn: 'FRED', srcZh: 'FRED',
        hist: (fh[id] || {}).history || null };
    }
    var groups = [];
    if (code === 'USA') {
      groups = [
        macroGroupHtml('Growth', '增长', [
          macroRowFromBoard(pickRow(um, 'ISM manufacturing PMI')),
          macroRowFromBoard(pickRow(um, 'Retail sales YoY (SA)'))
        ]),
        macroGroupHtml('Inflation', '通胀', [
          fredRow('CPI_YOY', 'US CPI YoY', '美国CPI同比'),
          fredRow('PCE_YOY', 'US PCE YoY', '美国PCE同比'),
          macroRowFromBoard(pickRow(um, 'Core CPI YoY'))
        ]),
        macroGroupHtml('Employment', '就业', [
          fredRow('UNRATE', 'US unemployment', '美国失业率'),
          fredRow('PAYEMS', 'US nonfarm payrolls (m/m)', '美国非农就业（月变化）', 1, 'k')
        ]),
        macroGroupHtml('Money & rates', '货币与利率', [
          fredRow('DGS10', 'US 10Y Treasury', '美国10年期国债'),
          { en: 'US 10Y breakeven inflation', zh: '美国10年期盈亏平衡通胀',
            value: b.us_breakeven_10y && b.us_breakeven_10y.value, dp: 2, unit: '%',
            asof: b.us_breakeven_10y && b.us_breakeven_10y.asof,
            srcEn: 'St. Louis Fed', srcZh: '圣路易斯联储', hist: null }
        ]),
        macroGroupHtml('Fiscal', '财政', [
          fredRow('GFDEGDQ188S', 'US debt / GDP', '美国政府债务/GDP')
        ])
      ];
    } else if (code === 'CHN') {
      var live = (d.yield_curves && d.yield_curves.CHN && d.yield_curves.CHN.coverage === 'full') ? d.yield_curves.CHN : null;
      var fallback = b.cn_yield_curve || {};
      var cnCurve = live ? { points: live.points, asof: live.date,
        srcEn: live.source, srcZh: live.source_zh } :
        { points: fallback.points, asof: fallback.asof,
          srcEn: fallback.source_en, srcZh: fallback.source_zh };
      var cn10y = null;
      (cnCurve.points || []).forEach(function (p) { if (p.tenor === '10Y') cn10y = p.value; });
      groups = [
        macroGroupHtml('Growth', '增长', [
          macroRowFromBoard(pickRow(cm, 'GDP YTD YoY')),
          macroRowFromBoard(pickRow(cm, 'Manufacturing PMI')),
          macroRowFromBoard(pickRow(cm, 'Retail sales YoY'))
        ]),
        macroGroupHtml('Inflation', '通胀', [
          macroRowFromBoard(pickRow(cm, 'CPI YoY')),
          macroRowFromBoard(pickRow(cm, 'PPI YoY'))
        ]),
        macroGroupHtml('Employment', '就业', [
          macroRowFromBoard(pickRow(cm, 'Surveyed unemployment'))
        ]),
        macroGroupHtml('Money & rates', '货币与利率', [
          macroRowFromBoard(pickRow(cm, 'M1 YoY')),
          macroRowFromBoard(pickRow(cm, 'M2 YoY')),
          macroRowFromBoard(pickRow(mm, 'DR007')),
          macroRowFromBoard(pickRow(mm, 'Shibor O/N')),
          macroRowFromBoard(pickRow(mm, 'LPR 1Y')),
          cn10y == null ? null : { en: 'China 10Y government bond', zh: '中国10年期国债',
            value: cn10y, dp: 2, unit: '%', asof: cnCurve.asof,
            srcEn: cnCurve.srcEn, srcZh: cnCurve.srcZh, hist: null }
        ])
      ];
    }
    var body = groups.filter(Boolean).join('');
    if (!body) return '';
    return '<div class="macro-detail cm-panel"><div class="macro-title">' +
      bi('Macro indicators · source and as-of date per row', '宏观指标 · 每行标注来源与时点') + '</div>' +
      body + '</div>';
  }

  /* ---------- LIVE 01 Regional monitor ---------- */
  function renderRegions() {
    var d = state.data;
    var idx = {}, imf = {}, wb = {}, ctry = {}, monthly = {}, fh = fredMap();
    var yc = d.yield_curves || {};
    (d.indices || []).forEach(function (x) { idx[x.id] = x; });
    (d.imf || []).forEach(function (x) { imf[x.code] = x; });
    (d.regions || []).forEach(function (x) { wb[x.code] = x; });
    (((state.commentary || {}).countries) || []).forEach(function (x) { ctry[x.code] = x; });
    Object.keys(d.country_monthly || {}).forEach(function (k) { monthly[k] = d.country_monthly[k]; });

    var codes = ['USA', 'CHN', 'EAQ', 'JPN'];
    var names = { USA: ['United States', '美国'], CHN: ['China', '中国'], EAQ: ['Euro area', '欧元区'], JPN: ['Japan', '日本'] };
    var wbCode = { USA: 'USA', CHN: 'CHN', EAQ: 'EMU', JPN: 'JPN' };
    var domCode = { USA: 'USA', CHN: 'CHN', EAQ: 'EMU', JPN: 'JPN' };
    var maps = { USA: ['SPX', 'NDX'], CHN: ['000001', '399001'], EAQ: ['GDAXI', 'FTSE'], JPN: ['N225'] };

    $('regionCards').innerHTML = codes.map(function (code) {
      var m = imf[code] ? imf[code].metrics : {};
      var w = wb[wbCode[code]] ? wb[wbCode[code]].metrics : [];
      var c = ctry[code] || {};
      function card(en, zh, value, year, source) {
        return '<div class="metric"><div class="k">' + bi(en, zh) + '</div><div class="v">' + value +
          '</div><div class="y">' + esc(year ? (source || 'IMF') + ' ' + year : '') + '</div></div>';
      }
      function imfVal(key, fallbackIdx) {
        var x = m[key];
        if (x && x.value != null) return { v: num(x.value, 1) + '%', y: x.year, s: 'IMF' };
        var wm = w[fallbackIdx];
        return wm && wm.latest ? { v: num(wm.latest.value, 2) + '%', y: wm.latest.year, s: 'World Bank' } : { v: '—', y: '', s: '' };
      }
      var debt = imfVal('debt_gdp', -1), infl = imfVal('inflation', 1),
          unem = imfVal('unemployment', 2), growth = imfVal('gdp_growth', 0);

      var snapshot = (maps[code] || []).map(function (id) {
        var x = idx[id];
        return x ? esc(x.name_en) + ' ' + num(x.price, 0) + ' <span class="' + cls(x.change_pct) + '">' + sign(x.change_pct, 2, '%') + '</span>' : '';
      }).filter(Boolean).join('<br>');

      // US and China get their own grouped macro panel. Euro area / Japan keep
      // the compact public-indicator table (no iFinD country panel for them).
      var macroTable;
      if (code === 'USA' || code === 'CHN') {
        macroTable = countryMacroPanel(code, d, state.board, fh);
      } else {
        var rows = monthly[code] || [];
        macroTable = rows.length ? '<div class="macro-detail"><div class="macro-title">' +
          bi('Latest published macro indicators', '最新发布的宏观指标') + '</div>' +
          '<div class="table-wrap"><table><thead><tr><th>' + bi('Indicator', '指标') + '</th><th>' +
          bi('Latest', '最新值') + '</th><th>' + bi('Period', '数据期') + '</th><th>' + bi('Trend', '走势') +
          '</th></tr></thead><tbody>' + rows.map(function (r) {
            var hist = (fh[r.id] || {}).history;
            var shown = r.shown != null ? r.shown : (r.value == null ? '—' : num(r.value, 2));
            return '<tr><td>' + bi(esc(r.name_en), esc(r.name_zh)) + '</td><td><b>' + esc(shown) + '</b></td>' +
              '<td>' + esc(r.date || '—') + '</td><td>' + (spark(hist) || '—') + '</td></tr>';
          }).join('') + '</tbody></table></div></div>' : '';
      }

      return '<section class="country-card" id="region-' + domCode[code] + '">' +
        '<h3>' + bi(names[code][0], names[code][1]) + '</h3>' +
        '<div class="headline">' + bi(esc(c.headline_en || ''), esc(c.headline_zh || '')) + '</div>' +
        '<div class="metric-grid">' +
          card('Debt / GDP', '政府债务/GDP', debt.v, debt.y, debt.s) +
          card('Inflation', '通胀', infl.v, infl.y, infl.s) +
          card('Unemployment', '失业率', unem.v, unem.y, unem.s) +
          card('GDP growth', 'GDP增速', growth.v, growth.y, growth.s) +
        '</div>' +
        yieldCurveChart(yc[code]) +
        macroTable +
        '<div class="market-line">' + snapshot + '</div>' +
        '<div class="country-note">' + bi(esc(c.why_en || ''), esc(c.why_zh || '')) + '</div>' +
      '</section>';
    }).join('');
  }

  /* ---------- Data sources & health ---------- */
  function renderSources() {
    var d = state.data;
    $('sourceLinksGrid').innerHTML = (d.sources || []).map(function (s) {
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + ' · ' + esc(s.en || '') + '</a>';
    }).join('');
    var st = d.status || { ok: [], failed: [] };
    $('sourceHealth').innerHTML = bi(
      'Updated ' + esc((d.generated_at || '').slice(0, 16).replace('T', ' ')) + ' CST · ' + st.ok.length + ' endpoints OK' +
        (st.failed.length ? ' · ' + st.failed.length + ' failed: ' + esc(st.failed.join(', ')) : ' · no failures'),
      '更新于 ' + esc((d.generated_at || '').slice(0, 16).replace('T', ' ')) + ' 北京时间 · ' + st.ok.length + ' 个接口正常' +
        (st.failed.length ? ' · ' + st.failed.length + ' 个失败：' + esc(st.failed.join(', ')) : ' · 无失败'));
    var g = d.generated_at || '';
    $('stamp').innerHTML = bi('Data: ' + esc(g.slice(0, 16).replace('T', ' ')) + ' CST · Daily 08:30',
      '数据：' + esc(g.slice(0, 16).replace('T', ' ')) + ' 北京时间 · 每日 08:30');
  }

  function renderAll() {
    if (!state.data) return;
    renderBrief(); renderEquities(); renderRates(); renderFX();
    renderCommodities(); renderETF(); renderAlternatives(); renderRegions(); renderSources();
  }

  /* ---------- interactions ---------- */
  function setLang(lang) {
    state.lang = lang;
    document.body.className = 'lang-' + lang;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    $('btnEn').classList.toggle('active', lang === 'en');
    $('btnZh').classList.toggle('active', lang === 'zh');
    try { localStorage.setItem('mi-lang', lang); } catch (e) {}
  }

  function showTab(tab) {
    if (PANELS.indexOf(tab) < 0) tab = 'equities';
    document.querySelectorAll('.tab').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    PANELS.forEach(function (n) { $('panel-' + n).hidden = (n !== tab); });
  }

  function load() {
    var bust = '?t=' + Date.now();
    var embedded = window.__MI_EMBEDDED__ || {};
    function getFile(name, url) {
      return fetch(url + bust).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).catch(function () { return embedded[name] || null; });
    }
    Promise.all([
      getFile('latest', 'data/latest.json'),
      getFile('board', 'data/board.json'),
      getFile('brief', 'data/brief.json'),
      getFile('commentary', 'data/commentary.json'),
      getFile('extra', 'data/extra.json')
    ]).then(function (res) {
      state.data = res[0]; state.board = res[1]; state.brief = res[2]; state.commentary = res[3]; state.extra = res[4];
      if (!state.data) {
        $('briefContent').innerHTML = '<div class="card muted small">Unable to load market data.</div>';
        return;
      }
      renderAll();
    }).catch(function (e) {
      $('briefContent').innerHTML = '<div class="card muted small">Unable to load market data.</div>';
      console.error(e);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var saved = 'en';
    try { saved = localStorage.getItem('mi-lang') || 'en'; } catch (e) {}
    var urlLang = new URLSearchParams(location.search).get('lang');
    setLang(urlLang === 'zh' || urlLang === 'en' ? urlLang : saved);
    $('btnEn').addEventListener('click', function () { setLang('en'); });
    $('btnZh').addEventListener('click', function () { setLang('zh'); });
    document.querySelectorAll('.tab').forEach(function (btn) {
      btn.addEventListener('click', function () { showTab(btn.dataset.tab); });
    });
    var urlTab = new URLSearchParams(location.search).get('tab');
    if (urlTab && PANELS.indexOf(urlTab) >= 0) {
      showTab(urlTab);
      setTimeout(function () {
        var target = $('dashboard');
        if (target) target.scrollIntoView({ block: 'start' });
      }, 300);
    }
    document.querySelectorAll('aside nav button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('aside nav button').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        if (btn.dataset.tab) showTab(btn.dataset.tab);
        var target = document.getElementById(btn.dataset.target);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    load();
  });
})();
