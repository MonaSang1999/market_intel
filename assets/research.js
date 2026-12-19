/* Asset-class research (standalone page): no-sign-in, cloud-backed publishing and editing.
   Anyone holding the share link can publish, edit and delete notes — see the RLS
   policies on research_posts. Switching categories happens in place (no popups).
   Notes support rich text (body_html) and free-form sub-category tags. */
(function () {
  'use strict';

  // Public config for this app's cloud environment (safe to ship in front-end).
  var CFG = {
    endpoint: 'https://global-market-intelligence.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_SeBp0buLjstl65eNy6YbKG_c8X4vCfte4y6BpQ97hJ0zq7D4bJtzrZQ'
  };

  var TABLE = 'research_posts';
  var AUTHOR = 'Mona';
  var OWNER = 'public';
  var cloud = null;
  var activeCat = 'concept';
  var lang = 'en';
  var CATS = ['concept', 'cross_asset', 'industry', 'macro'];
  var TAG_PRESETS = {
    concept: ['宏观与大类资产', '固定收益', '股票', '外汇', '大宗商品', '利率', '信用', '量化与方法', '其他'],
    cross_asset: ['股债轮动', '跨资产比较', '风险平价', '相关性', '宏观对冲', '相对价值', '其他'],
    industry: ['科技 / AI', '半导体', '新能源', '金融', '医药', '消费', '地产', '其他'],
    macro: ['全球宏观', '美国经济', '中国经济', '货币政策', '财政政策', '通胀', '就业', '利率', '汇率', '其他']
  };
  var editingId = null;      // id of the note being edited; null = composing a new note
  var feedRows = [];         // last loaded rows, used to prefill the editor
  var pendingDelete = null;  // id awaiting an inline "confirm delete" click
  var pendingTimer = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function bi(en, zh) {
    return '<span class="lang-en">' + (en == null ? '' : en) + '</span>' +
           '<span class="lang-zh">' + (zh == null ? '' : zh) + '</span>';
  }
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return esc(iso);
    try {
      return d.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {
        year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch (e) { return esc(iso); }
  }
  function msg(textEn, textZh, isErr) {
    var el = $('composerMsg');
    if (!el) return;
    el.innerHTML = bi(esc(textEn), esc(textZh));
    el.className = 'composer-msg' + (isErr ? ' err' : '');
    el.style.display = 'block';
    if (!isErr) setTimeout(function () { el.style.display = 'none'; }, 4000);
  }
  function detectLang() {
    var b = document.body.className || '';
    lang = b.indexOf('lang-zh') >= 0 ? 'zh' : 'en';
  }
  function initCloud() {
    if (typeof WorkBuddyCloud === 'undefined' || !WorkBuddyCloud.createWorkBuddyCloud) return false;
    cloud = WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: CFG.endpoint,
      oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
      publishableKey: CFG.publishableKey
    });
    return !!cloud;
  }

  /* ---------- rich text: whitelist sanitiser (anyone with the link can write HTML) ---------- */
  var ALLOWED_TAGS = { B:1, STRONG:1, I:1, EM:1, U:1, S:1, BR:1, P:1, DIV:1,
                       SPAN:1, H3:1, UL:1, OL:1, LI:1, BLOCKQUOTE:1 };
  function safeStyle(s) {
    if (!s) return '';
    var out = [];
    String(s).split(';').forEach(function (decl) {
      var i = decl.indexOf(':');
      if (i < 0) return;
      var prop = decl.slice(0, i).trim().toLowerCase();
      var val = decl.slice(i + 1).trim();
      var SAFE = { 'color':1, 'background-color':1, 'font-weight':1,
                   'font-style':1, 'text-decoration':1 };
      if (SAFE[prop] && /^[#a-z0-9(),.\s-]+$/i.test(val)) {
        out.push(prop + ':' + val);
      }
    });
    return out.join(';');
  }
  function sanitizeHtml(dirty) {
    if (!dirty) return '';
    var parsed;
    try { parsed = new DOMParser().parseFromString('<div id="__r">' + dirty + '</div>', 'text/html'); }
    catch (e) { return esc(dirty); }
    var root = parsed.getElementById('__r');
    if (!root) return '';
    function clean(node) {
      Array.prototype.slice.call(node.childNodes || []).forEach(function (child) {
        if (child.nodeType === 3) return;                 // text node: keep as-is
        if (child.nodeType !== 1) { node.removeChild(child); return; }
        var tag = child.tagName.toUpperCase();
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' ||
            tag === 'OBJECT' || tag === 'EMBED' || tag === 'SVG') {
          node.removeChild(child);                         // drop dangerous tags with their content
          return;
        }
        if (!ALLOWED_TAGS[tag]) {                          // unwrap unknown tags, keep their text
          while (child.firstChild) node.insertBefore(child.firstChild, child);
          node.removeChild(child);
          return;
        }
        var st = safeStyle(child.getAttribute('style'));
        Array.prototype.slice.call(child.attributes || []).forEach(function (a) {
          child.removeAttribute(a.name);
        });
        if (st) child.setAttribute('style', st);
        clean(child);
      });
    }
    clean(root);
    return root.innerHTML;
  }
  function plainText(el) {
    if (!el) return '';
    return String(el.innerText != null ? el.innerText : el.textContent || '').replace(/\u00a0/g, ' ').trim();
  }
  var cssCommandsOn = false;
  function applyCmd(cmd, val) {
    var ed = $('postBody');
    if (!ed) return;
    ed.focus();
    try {
      // Make Chrome emit <span style="color/background-color"> instead of <font>,
      // so highlight and font-colour survive the whitelist sanitiser.
      if (!cssCommandsOn) { document.execCommand('styleWithCSS', false, true); cssCommandsOn = true; }
      document.execCommand(cmd, false, val || null);
    } catch (e) {}
    ed.focus();
  }

  /* ---------- sub-category tags ---------- */
  function parseTags(v) {
    if (!v) return [];
    var out = [];
    String(v).split(/[,，]/).forEach(function (t) {
      t = t.trim();
      if (t && out.indexOf(t) < 0) out.push(t);
    });
    return out;
  }
  function renderTagSuggest() {
    var box = $('tagSuggest');
    if (!box) return;
    var list = TAG_PRESETS[activeCat] || [];
    box.innerHTML = list.map(function (t) {
      return '<button type="button" class="tag-suggest-chip" data-tag="' + esc(t) + '">+ ' + esc(t) + '</button>';
    }).join('');
  }
  function addTagToInput(tag) {
    var inp = $('postTags');
    if (!inp) return;
    var cur = parseTags(inp.value);
    if (cur.indexOf(tag) < 0) cur.push(tag);
    inp.value = cur.join(', ');
  }

  /* ---------- composer state: new note vs. editing an existing one ---------- */
  function renderComposerMode() {
    var head = $('composerHead');
    var btn = $('publishBtn');
    var cancel = $('cancelEditBtn');
    var comp = $('composer');
    var editing = editingId != null;
    if (head) head.innerHTML = bi(editing ? 'Edit your note' : 'Publish a note',
                                  editing ? '编辑研究笔记' : '发表研究笔记');
    if (btn) btn.innerHTML = bi(editing ? 'Save changes' : 'Publish',
                                editing ? '保存更新' : '发表');
    if (cancel) cancel.style.display = editing ? '' : 'none';
    if (comp) comp.classList.toggle('editing', editing);
  }

  function clearComposer() {
    var t = $('postTitle'), b = $('postBody'), g = $('postTags');
    if (t) t.value = '';
    if (b) b.innerHTML = '';
    if (g) g.value = '';
  }

  function exitEdit(showMsg) {
    if (editingId == null) return;
    editingId = null;
    clearComposer();
    renderComposerMode();
    if (showMsg) msg('Edit cancelled.', '已取消编辑。');
  }

  function startEdit(id) {
    var row = null;
    (feedRows || []).forEach(function (r) {
      if (String(r.id) === String(id)) row = r;
    });
    if (!row) { msg('Note not found. Please refresh.', '未找到该笔记，请刷新页面。', true); return; }
    editingId = row.id;
    $('postTitle').value = row.title || '';
    $('postTags').value = row.tags || '';
    var ed = $('postBody');
    ed.innerHTML = row.body_html ? sanitizeHtml(row.body_html)
                                 : esc(row.body || '').replace(/\n/g, '<br>');
    renderComposerMode();
    try { $('composer').scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    try { $('postTitle').focus(); } catch (e) {}
  }

  /* ---------- rendering ---------- */
  function renderFeed(rows) {
    var feed = $('researchFeed');
    if (!feed) return;
    feedRows = rows || [];
    if (!feedRows.length) {
      feed.innerHTML = '<div class="feed-empty">' +
        bi('Nothing published here yet. Be the first to share your research.',
           '这里还没有研究笔记。来发表第一篇吧。') + '</div>';
      return;
    }
    feed.innerHTML = feedRows.map(function (r) {
      var body = r.body_html ? sanitizeHtml(r.body_html)
                             : esc(r.body || '').replace(/\n/g, '<br>');
      var tags = parseTags(r.tags);
      var tagsHtml = tags.length
        ? '<div class="post-tags">' + tags.map(function (t) {
            return '<span class="post-tag"># ' + esc(t) + '</span>';
          }).join('') + '</div>'
        : '';
      var edited = '';
      if (r.updated_at && new Date(r.updated_at).getTime() !== new Date(r.created_at).getTime()) {
        edited = '<span class="post-edited">' + bi('Edited ', '更新于 ') +
          esc(fmtDate(r.updated_at)) + '</span>';
      }
      var actions =
        '<button class="post-edit" data-edit="' + esc(r.id) + '" type="button">' +
          bi('Edit', '编辑') + '</button>' +
        '<button class="post-del" data-del="' + esc(r.id) + '" type="button">' +
          bi('Delete', '删除') + '</button>';
      return '<article class="post-card">' +
        '<div class="post-top"><span class="post-author">' + esc(r.owner_name || AUTHOR) + '</span>' +
        '<time class="post-time">' + esc(fmtDate(r.created_at)) + edited + '</time></div>' +
        '<h4 class="post-title">' + esc(r.title) + '</h4>' +
        tagsHtml +
        '<div class="post-body-wrap">' +
          '<div class="post-body">' + body + '</div>' +
          '<div class="post-body-fade"></div>' +
        '</div>' +
        '<button class="post-expand" type="button" aria-expanded="false">' +
          '<span class="chev">▾</span>' +
          '<span class="lbl-collapsed">' + bi('Expand', '展开全文') + '</span>' +
          '<span class="lbl-expanded">' + bi('Collapse', '收起') + '</span>' +
        '</button>' +
        '<div class="post-foot">' + actions + '</div>' +
      '</article>';
    }).join('');
    fitPostBoxes();
  }

  // Show the expand handle only on cards whose body actually overflows the
  // standard box height; keep every card the same collapsed height.
  function fitPostBoxes() {
    var feed = $('researchFeed');
    if (!feed) return;
    Array.prototype.forEach.call(feed.querySelectorAll('.post-card'), function (card) {
      var bodyEl = card.querySelector('.post-body');
      var btn = card.querySelector('.post-expand');
      if (!bodyEl || !btn) return;
      // bodyEl.scrollHeight is the full content height regardless of the
      // wrapper's max-height, so this is a reliable overflow test.
      var overflow = bodyEl.scrollHeight > 122;
      card.classList.toggle('is-collapsible', overflow);
      btn.style.display = overflow ? '' : 'none';
      card.classList.remove('expanded');
      btn.setAttribute('aria-expanded', 'false');
    });
  }

  // Every tab is a fully independent category. A sequence guard makes sure a
  // slow response from a previously selected tab can never overwrite the feed
  // of the tab currently on screen (classic async tab-switch race).
  var feedReqSeq = 0;
  async function loadFeed() {
    if (!cloud) return;
    var seq = ++feedReqSeq;
    var cat = activeCat;                       // capture the tab at request time
    // Clear immediately so the previous tab's notes never linger on screen
    // while this tab's data is in flight.
    var feedEl = $('researchFeed');
    if (feedEl) feedEl.innerHTML = '';
    feedRows = [];
    var out = await cloud.database.from(TABLE).select('*')
      .eq('category', cat).order('created_at', { ascending: false }).limit(100);
    if (seq !== feedReqSeq) return;            // a newer tab switch superseded this response
    if (out.error) {
      renderFeed([]);
      msg('Could not load notes: ' + (out.error.message || ''),
          '无法加载笔记：' + (out.error.message || ''), true);
      return;
    }
    renderFeed(out.data || []);
  }

  function notePayload(title, body, html, tags) {
    return {
      owner_id: OWNER,
      owner_name: AUTHOR,
      category: activeCat,
      title: title,
      body: body,          // plain text: searchable fallback + old-note compatibility
      body_html: html,     // sanitised rich text
      tags: tags           // comma-separated sub-categories
    };
  }

  async function publish() {
    if (!cloud) {
      msg('Cloud service unavailable. Please refresh.', '云服务不可用，请刷新页面。', true);
      return;
    }
    var title = ($('postTitle').value || '').trim();
    var ed = $('postBody');
    var text = plainText(ed);
    var html = sanitizeHtml(ed ? ed.innerHTML : '');
    var tags = parseTags(($('postTags').value || '')).join(', ');
    if (!title || !text) {
      msg('Please enter a title and content.', '请填写标题和内容。', true);
      return;
    }
    var isEdit = editingId != null;
    var btn = $('publishBtn');
    btn.disabled = true;
    var out, savedAsNew = false;
    if (isEdit) {
      // Keep the original publish time (created_at) and category; only content changes.
      out = await cloud.database.from(TABLE).update({
        title: title,
        body: text,
        body_html: html,
        tags: tags,
        updated_at: new Date().toISOString()
      }).eq('id', editingId).select();
    } else {
      out = await cloud.database.from(TABLE).insert(notePayload(title, text, html, tags)).select();
    }
    btn.disabled = false;
    if (out.error) {
      msg((isEdit ? 'Update failed: ' : 'Publish failed: ') + (out.error.message || ''),
          (isEdit ? '保存失败：' : '发表失败：') + (out.error.message || ''), true);
      return;
    }
    // Defensive fallback: if the UPDATE touched no row, save the edited text as a
    // brand-new note so an edit never silently disappears.
    if (isEdit && Array.isArray(out.data) && out.data.length === 0) {
      out = await cloud.database.from(TABLE).insert(notePayload(title, text, html, tags)).select();
      savedAsNew = true;
      if (out.error) {
        msg('Save failed: ' + (out.error.message || ''), '保存失败：' + (out.error.message || ''), true);
        return;
      }
    }
    editingId = null;
    clearComposer();
    renderComposerMode();
    resetPendingDelete();
    if (savedAsNew) msg('Saved as a new note.', '已另存为新笔记。');
    else msg(isEdit ? 'Changes saved.' : 'Published.', isEdit ? '已保存修改。' : '已发表。');
    loadFeed();
  }

  /* ---------- inline two-step delete (no browser popup) ---------- */
  function resetPendingDelete() {
    pendingDelete = null;
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    var feed = $('researchFeed');
    if (feed) feed.querySelectorAll('.post-del').forEach(function (b) {
      b.classList.remove('confirm-del');
      b.innerHTML = bi('Delete', '删除');
    });
  }

  function requestDelete(btn, id) {
    if (pendingDelete === id) {
      resetPendingDelete();
      removePost(id);
      return;
    }
    resetPendingDelete();
    pendingDelete = id;
    btn.classList.add('confirm-del');
    btn.innerHTML = bi('Confirm delete', '确认删除');
    pendingTimer = setTimeout(function () { resetPendingDelete(); }, 5000);
  }

  async function removePost(id) {
    if (!cloud || !id) return;
    var out = await cloud.database.from(TABLE).delete().eq('id', id).select();
    if (out && out.error) {
      msg('Delete failed: ' + (out.error.message || ''), '删除失败：' + (out.error.message || ''), true);
      return;
    }
    var affected = out && Array.isArray(out.data) ? out.data.length : 0;
    if (!affected) {
      msg('Nothing was deleted. Please refresh.', '未删除任何内容，请刷新页面。', true);
      return;
    }
    if (String(editingId) === String(id)) exitEdit(false);
    msg('Note deleted.', '已删除笔记。');
    loadFeed();
  }

  /* ---------- category tabs: in-place switching, never a new window ---------- */
  function syncUrlCat(cat) {
    try {
      var u = new URL(location.href);
      u.searchParams.set('cat', cat);
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (e) {}
  }

  function markTabs(cat) {
    document.querySelectorAll('.rtab, aside nav button[data-rtab]').forEach(function (t) {
      var on = t.getAttribute('data-rtab') === cat;
      t.classList.toggle('active', on);
      if (t.hasAttribute('role')) t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function setCat(cat) {
    if (CATS.indexOf(cat) < 0) cat = 'concept';
    if (editingId != null) exitEdit(false);
    resetPendingDelete();
    activeCat = cat;
    markTabs(cat);
    renderTagSuggest();
    syncUrlCat(cat);   // refresh keeps the same category, no page reload
    loadFeed();
  }

  function wireEvents() {
    document.querySelectorAll('.rtab, aside nav button[data-rtab]').forEach(function (t) {
      t.addEventListener('click', function (e) {
        e.preventDefault();
        setCat(t.getAttribute('data-rtab'));
      });
    });
    var p = $('publishBtn');
    if (p) p.addEventListener('click', publish);
    var c = $('cancelEditBtn');
    if (c) c.addEventListener('click', function () { exitEdit(true); });

    // Expand / collapse long note bodies (delegated, works for all cards/tabs).
    var feedEl = $('researchFeed');
    if (feedEl) feedEl.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.post-expand') : null;
      if (!btn) return;
      var card = btn.closest('.post-card');
      if (!card) return;
      var open = card.classList.toggle('expanded');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    // Formatting toolbar: keep the editor selection when a button is pressed.
    var tools = document.querySelector('.editor-tools');
    if (tools) {
      tools.addEventListener('mousedown', function (e) {
        if (e.target.closest('.ed-btn')) e.preventDefault();
      });
      tools.addEventListener('click', function (e) {
        var b = e.target.closest('.ed-btn');
        if (!b) return;
        var cmd = b.getAttribute('data-cmd');
        if (cmd === 'hilite') applyCmd('hiliteColor', b.getAttribute('data-color'));
        else if (cmd === 'forecolor') applyCmd('foreColor', b.getAttribute('data-color'));
        else if (cmd === 'formatblock') applyCmd('formatBlock', b.getAttribute('data-val'));
        else applyCmd(cmd);
      });
    }

    // Sub-category suggestion chips.
    var suggest = $('tagSuggest');
    if (suggest) suggest.addEventListener('click', function (e) {
      var b = e.target.closest('.tag-suggest-chip');
      if (b) addTagToInput(b.getAttribute('data-tag'));
    });

    var f = $('researchFeed');
    if (f) f.addEventListener('click', function (e) {
      var target = e.target;
      var ed = target && target.closest ? target.closest('.post-edit') : null;
      var dl = target && target.closest ? target.closest('.post-del') : null;
      if (ed) startEdit(ed.getAttribute('data-edit'));
      else if (dl) requestDelete(dl, dl.getAttribute('data-del'));
    });
  }

  /* ---------- boot ---------- */
  async function boot() {
    detectLang();
    wireEvents();
    renderComposerMode();
    renderTagSuggest();

    // Language toggle on this standalone page re-renders dates/labels live.
    document.addEventListener('mi:langchange', function () {
      detectLang();
      renderFeed(feedRows);
    });

    // Category can be preselected from the sidebar link (?cat=cross_asset etc.).
    var urlCat = null;
    try { urlCat = new URL(location.href).searchParams.get('cat'); } catch (e) {}
    if (CATS.indexOf(urlCat) >= 0) { activeCat = urlCat; markTabs(urlCat); }
    renderTagSuggest();

    if (!initCloud()) {
      renderFeed([]);
      msg('Cloud service is loading. Refresh if publishing is unavailable.',
          '云服务加载中。若无法发表请刷新页面。', true);
      return;
    }
    await loadFeed();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
