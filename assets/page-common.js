/* Shared page wiring: cross-page links + language switch for standalone pages. */
(function () {
  'use strict';
  var standalone = !!(document.body && document.body.hasAttribute('data-standalone'));

  function currentParam(name) {
    try { return new URL(location.href).searchParams.get(name); } catch (e) { return null; }
  }

  // Carry the share code and language across pages of the same published app.
  function wireSiteLinks() {
    var share = currentParam('sharecode');
    var lang = currentParam('lang');
    document.querySelectorAll('a[data-site-link]').forEach(function (a) {
      try {
        var u = new URL(a.getAttribute('href'), location.href);
        if (share && !u.searchParams.has('sharecode')) u.searchParams.set('sharecode', share);
        if (lang && !u.searchParams.has('lang')) u.searchParams.set('lang', lang);
        a.setAttribute('href', u.pathname + u.search + u.hash);
      } catch (e) {}
    });
  }

  function applyLang(l) {
    document.body.className = 'lang-' + l;
    document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
    var en = document.getElementById('btnEn'), zh = document.getElementById('btnZh');
    if (en) en.classList.toggle('active', l === 'en');
    if (zh) zh.classList.toggle('active', l === 'zh');
    try { localStorage.setItem('mi-lang', l); } catch (e) {}
    try {
      var u = new URL(location.href);
      u.searchParams.set('lang', l);
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (e) {}
    try { document.dispatchEvent(new CustomEvent('mi:langchange', { detail: l })); } catch (e) {}
  }

  function initStandalone() {
    var saved = 'en';
    try { saved = localStorage.getItem('mi-lang') || 'en'; } catch (e) {}
    var urlLang = currentParam('lang');
    var l = (urlLang === 'zh' || urlLang === 'en') ? urlLang : saved;
    applyLang(l);
    var stamp = document.getElementById('stamp');
    if (stamp) {
      try {
        stamp.textContent = new Date().toLocaleDateString(l === 'zh' ? 'zh-CN' : 'en-US',
          { year: 'numeric', month: 'short', day: 'numeric' });
      } catch (e) {}
    }
    document.addEventListener('DOMContentLoaded', function () {
      var en = document.getElementById('btnEn'), zh = document.getElementById('btnZh');
      if (en) en.addEventListener('click', function () { applyLang('en'); });
      if (zh) zh.addEventListener('click', function () { applyLang('zh'); });
    });
  }

  if (standalone) initStandalone();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireSiteLinks);
  } else {
    wireSiteLinks();
  }
})();
