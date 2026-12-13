/* Vault UI — private photo & video library (albums + collections).
   Talks to the Netlify Function at /api/vault (see netlify/functions/vault.mjs). */
(function () {
  'use strict';
  var root = document.getElementById('vault');
  if (!root) return;
  var API = '/api/vault';
  var toast = window.siteToast || function () {};
  var lib = { albums: {}, collections: {}, media: {} };
  var view = { tab: 'all', id: '' }, selecting = false, selected = new Set(), uploads = [], lbIndex = -1, lbList = [];

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(s, c) { return (c || root).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || root).querySelectorAll(s)); }
  function size(b) { return b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : b < 1024 * 1024 * 1024 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB'; }
  function dur(s) { s = Math.round(s || 0); var m = Math.floor(s / 60); return m + ':' + ('0' + (s % 60)).slice(-2); }
  function date(t) { return t ? new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : ''; }
  function sorted(obj, key) { return Object.keys(obj).map(function (k) { return obj[k]; }).sort(function (a, b) { return (b[key || 'created'] || 0) - (a[key || 'created'] || 0); }); }

  /* ---------- API ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = { 'X-Vault': '1' };
    var bodyVal = opts.body;
    if (bodyVal && !(bodyVal instanceof Blob) && !(bodyVal instanceof ArrayBuffer)) { headers['Content-Type'] = 'application/json'; bodyVal = JSON.stringify(bodyVal); }
    else if (bodyVal) headers['Content-Type'] = 'application/octet-stream';
    return fetch(API + path, { method: opts.method || 'GET', headers: headers, body: bodyVal, credentials: 'same-origin' }).then(function (r) {
      var ct = r.headers.get('content-type') || '';
      return (ct.indexOf('json') >= 0 ? r.json() : r.text().then(function (t) { return { error: t && t.length < 200 ? t : '' }; })).then(function (j) {
        if (r.status === 401 && path !== '/login') { showLogin(); throw new Error('Signed out'); }
        if (!r.ok) throw new Error((j && j.error) || ('Request failed (' + r.status + ')'));
        return j;
      });
    });
  }
  function fail(e) { if (e && e.message !== 'Signed out') toast(e.message || 'Something went wrong'); }

  /* ---------- sign in ---------- */
  function showLogin(info) {
    document.getElementById('vSub').textContent = 'Photo & video library for authorised personnel only.';
    root.innerHTML = '<div class="card v-login">' +
      '<div class="v-lock">🔒</div><h2>Sign in</h2>' +
      (info && !info.configured ? '<p class="v-note">The vault isn’t set up yet. Add <code>VAULT_USER</code> and <code>VAULT_PASSWORD</code> as environment variables in Netlify and redeploy.</p>' : '<p class="v-muted">This area is private.</p>') +
      '<form id="vLogin" autocomplete="on"><div class="field"><label for="vUser">Username</label><input id="vUser" name="username" autocomplete="username" required maxlength="200"></div>' +
      '<div class="field"><label for="vPass">Password</label><input id="vPass" name="password" type="password" autocomplete="current-password" required maxlength="500"></div>' +
      '<button class="btn btn-primary" type="submit" style="width:100%;justify-content:center">Sign in</button><p class="form-status" id="vLoginMsg"></p></form></div>';
    $('#vLogin').addEventListener('submit', function (e) {
      e.preventDefault();
      var m = $('#vLoginMsg'), btn = $('#vLogin button'); m.className = 'form-status'; m.textContent = 'Checking…'; btn.disabled = true;
      api('/login', { method: 'POST', body: { user: $('#vUser').value, password: $('#vPass').value } })
        .then(function () { $('#vPass').value = ''; return load(); })
        .catch(function (err) { m.className = 'form-status bad'; m.textContent = err.message; btn.disabled = false; });
    });
    var u = $('#vUser'); if (u) u.focus();
  }

  function load() {
    return api('/library').then(function (j) { lib = j; readHash(); render(); });
  }

  /* ---------- routing: #all, #albums, #album/<id>, #collections, #collection/<id> ---------- */
  function readHash() {
    var m = /^#(all|albums|collections|album|collection)(?:\/([a-z0-9-]+))?$/.exec(location.hash);
    view = m ? { tab: m[1], id: m[2] || '' } : { tab: 'all', id: '' };
    if (view.tab === 'album' && !lib.albums[view.id]) view = { tab: 'albums', id: '' };
    if (view.tab === 'collection' && !lib.collections[view.id]) view = { tab: 'collections', id: '' };
  }
  function go(h) { if (location.hash === h) { readHash(); render(); } else location.hash = h; }
  window.addEventListener('hashchange', function () { if (lb) closeLightbox(); if (root.querySelector('.v-app')) { selecting = false; selected.clear(); readHash(); render(); } });

  /* ---------- main view ---------- */
  function mediaIn(albumId) { return sorted(lib.media).filter(function (m) { return !albumId || m.albums.indexOf(albumId) >= 0; }); }
  function thumbUrl(m) { return m.hasThumb ? API + '/media/' + m.id + '/thumb' : ''; }
  function albumCount(id) { var n = 0; for (var k in lib.media) if (lib.media[k].albums.indexOf(id) >= 0) n++; return n; }

  function render() {
    var nM = Object.keys(lib.media).length, nA = Object.keys(lib.albums).length, nC = Object.keys(lib.collections).length;
    document.getElementById('vSub').textContent = nM + ' item' + (nM === 1 ? '' : 's') + ' · ' + nA + ' album' + (nA === 1 ? '' : 's') + ' · ' + nC + ' collection' + (nC === 1 ? '' : 's');
    var tab = view.tab === 'album' ? 'albums' : view.tab === 'collection' ? 'collections' : view.tab;
    var html = '<div class="v-app"><div class="v-bar">' +
      '<div class="seg v-tabs">' + [['all', 'All media', nM], ['albums', 'Albums', nA], ['collections', 'Collections', nC]].map(function (t) {
        return '<button data-go="#' + t[0] + '"' + (tab === t[0] ? ' class="on"' : '') + '>' + t[1] + ' <small>' + t[2] + '</small></button>';
      }).join('') + '</div>' +
      '<div class="game-row">' +
      (tab !== 'collections' ? '<label class="btn btn-primary btn-sm v-upload-btn">⬆ Upload<input type="file" id="vFile" accept="image/*,video/*" multiple hidden></label>' : '') +
      (tab === 'albums' && !view.id ? '<button class="btn btn-ghost btn-sm" data-act="new-album">＋ New album</button>' : '') +
      (tab === 'collections' && !view.id ? '<button class="btn btn-ghost btn-sm" data-act="new-collection">＋ New collection</button>' : '') +
      ((view.tab === 'all' || view.tab === 'album') && (view.tab === 'all' ? nM : albumCount(view.id)) ? '<button class="btn btn-ghost btn-sm' + (selecting ? ' toggle-on' : '') + '" data-act="select">☑ Select</button>' : '') +
      '<button class="btn btn-ghost btn-sm" data-act="logout" title="Sign out">⎋ Sign out</button></div></div>' +
      '<div class="v-uploads" id="vUploads"></div>';

    if (view.tab === 'album') {
      var al = lib.albums[view.id], inCols = sorted(lib.collections).filter(function (c) { return c.albumIds.indexOf(al.id) >= 0; });
      html += '<div class="v-head"><a class="v-back" href="#albums">← Albums</a><div><h2>' + esc(al.name) + '</h2>' +
        (al.desc ? '<p class="v-muted">' + esc(al.desc) + '</p>' : '') +
        '<p class="v-tags">' + (inCols.length ? inCols.map(function (c) { return '<a class="chip" href="#collection/' + c.id + '">🗂 ' + esc(c.name) + '</a>'; }).join('') : '<span class="v-muted">Not in any collection</span>') + '</p></div>' +
        '<div class="game-row"><button class="btn btn-ghost btn-sm" data-act="edit-album">✎ Edit</button><button class="btn btn-ghost btn-sm v-danger" data-act="delete-album">🗑 Delete album</button></div></div>';
      html += mediaGrid(mediaIn(al.id), 'This album is empty. Upload photos or videos here, or add existing ones from “All media”.');
    } else if (view.tab === 'collection') {
      var col = lib.collections[view.id];
      html += '<div class="v-head"><a class="v-back" href="#collections">← Collections</a><div><h2>🗂 ' + esc(col.name) + '</h2>' + (col.desc ? '<p class="v-muted">' + esc(col.desc) + '</p>' : '') + '</div>' +
        '<div class="game-row"><button class="btn btn-ghost btn-sm" data-act="edit-collection">✎ Edit &amp; choose albums</button><button class="btn btn-ghost btn-sm v-danger" data-act="delete-collection">🗑 Delete</button></div></div>';
      html += albumGrid(col.albumIds.map(function (id) { return lib.albums[id]; }).filter(Boolean), 'No albums in this collection yet — use “Edit & choose albums”.');
    } else if (view.tab === 'albums') {
      html += albumGrid(sorted(lib.albums), 'No albums yet. Create one to start organising.');
    } else if (view.tab === 'collections') {
      var cols = sorted(lib.collections);
      html += cols.length ? '<div class="v-grid v-cards">' + cols.map(function (c) {
        var covers = c.albumIds.map(function (id) { var a = lib.albums[id]; return a && a.cover && lib.media[a.cover] ? thumbUrl(lib.media[a.cover]) : ''; }).filter(Boolean).slice(0, 4);
        return '<a class="v-card" href="#collection/' + c.id + '"><span class="v-mosaic n' + covers.length + '">' + (covers.length ? covers.map(function (u) { return '<img src="' + u + '" alt="" loading="lazy">'; }).join('') : '<span class="v-ph">🗂</span>') + '</span>' +
          '<strong>' + esc(c.name) + '</strong><small>' + c.albumIds.length + ' album' + (c.albumIds.length === 1 ? '' : 's') + '</small></a>';
      }).join('') + '</div>' : empty('No collections yet. A collection groups several albums — e.g. “2026”, “Family”, “Work events”.');
    } else {
      html += mediaGrid(mediaIn(''), 'Nothing here yet. Drag photos and videos onto this page, or tap Upload.');
    }
    html += '<div class="v-selbar' + (selecting && selected.size ? '' : ' hidden') + '" id="vSelbar"><span><b id="vSelN">' + selected.size + '</b> selected</span>' +
      '<button class="btn btn-ghost btn-sm" data-act="sel-add">＋ Add to album</button>' +
      (view.tab === 'album' ? '<button class="btn btn-ghost btn-sm" data-act="sel-remove">Remove from album</button>' : '') +
      '<button class="btn btn-ghost btn-sm v-danger" data-act="sel-delete">🗑 Delete</button><button class="btn btn-ghost btn-sm" data-act="sel-clear">✕</button></div>';
    html += '<div class="v-drop hidden" id="vDrop"><div>⬇ Drop photos &amp; videos to upload' + (view.tab === 'album' ? ' to “' + esc(lib.albums[view.id].name) + '”' : '') + '</div></div></div>';
    root.innerHTML = html;
    renderUploads();
  }
  function empty(t) { return '<div class="v-empty card"><span>📭</span><p>' + esc(t) + '</p></div>'; }
  function mediaGrid(list, emptyText) {
    lbList = list.map(function (m) { return m.id; });
    if (!list.length) return empty(emptyText);
    return '<div class="v-grid' + (selecting ? ' selecting' : '') + '">' + list.map(function (m, i) {
      return '<button class="v-tile' + (selected.has(m.id) ? ' sel' : '') + '" data-i="' + i + '" data-id="' + m.id + '" title="' + esc(m.title || m.name) + '">' +
        (m.hasThumb ? '<img src="' + thumbUrl(m) + '" alt="' + esc(m.title || m.name) + '" loading="lazy">' : '<span class="v-ph">' + (m.kind === 'video' ? '🎬' : '🖼') + '</span>') +
        (m.kind === 'video' ? '<span class="v-badge">▶' + (m.dur ? ' ' + dur(m.dur) : '') + '</span>' : '') +
        '<span class="v-check" aria-hidden="true">✓</span></button>';
    }).join('') + '</div>';
  }
  function albumGrid(list, emptyText) {
    if (!list.length) return empty(emptyText);
    return '<div class="v-grid v-cards">' + list.map(function (a) {
      var cov = a.cover && lib.media[a.cover] ? thumbUrl(lib.media[a.cover]) : '', n = albumCount(a.id);
      return '<a class="v-card" href="#album/' + a.id + '"><span class="v-cover">' + (cov ? '<img src="' + cov + '" alt="" loading="lazy">' : '<span class="v-ph">📁</span>') + '</span>' +
        '<strong>' + esc(a.name) + '</strong><small>' + n + ' item' + (n === 1 ? '' : 's') + '</small></a>';
    }).join('') + '</div>';
  }

  /* ---------- events ---------- */
  root.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
    var t = e.target.closest('.v-tile');
    if (t) {
      if (selecting) { var id = t.dataset.id; if (selected.has(id)) selected.delete(id); else selected.add(id); t.classList.toggle('sel'); updSel(); }
      else openLightbox(+t.dataset.i);
      return;
    }
    var b = e.target.closest('[data-act]'); if (!b) return;
    var act = b.dataset.act;
    if (act === 'logout') api('/logout', { method: 'POST' }).then(function () { lib = { albums: {}, collections: {}, media: {} }; showLogin({ configured: true }); }).catch(fail);
    else if (act === 'select') { selecting = !selecting; selected.clear(); render(); }
    else if (act === 'sel-clear') { selecting = false; selected.clear(); render(); }
    else if (act === 'new-album') editAlbum(null);
    else if (act === 'edit-album') editAlbum(lib.albums[view.id]);
    else if (act === 'delete-album') {
      var al = lib.albums[view.id];
      if (confirm('Delete the album “' + al.name + '”? The photos and videos stay in “All media”.')) api('/albums/' + al.id, { method: 'DELETE' }).then(function () { delete lib.albums[al.id]; return load(); }).then(function () { go('#albums'); toast('Album deleted'); }).catch(fail);
    }
    else if (act === 'new-collection') editCollection(null);
    else if (act === 'edit-collection') editCollection(lib.collections[view.id]);
    else if (act === 'delete-collection') {
      var c = lib.collections[view.id];
      if (confirm('Delete the collection “' + c.name + '”? Its albums are kept.')) api('/collections/' + c.id, { method: 'DELETE' }).then(load).then(function () { go('#collections'); toast('Collection deleted'); }).catch(fail);
    }
    else if (act === 'sel-add') pickAlbum(function (albumId) {
      var ids = Array.from(selected);
      seq(ids, function (id) { return api('/media/' + id, { method: 'PATCH', body: { addAlbum: albumId } }); }).then(load).then(function () { toast('Added ' + ids.length + ' to “' + lib.albums[albumId].name + '”'); }).catch(fail);
    });
    else if (act === 'sel-remove') {
      var ids2 = Array.from(selected), aid = view.id;
      seq(ids2, function (id) { return api('/media/' + id, { method: 'PATCH', body: { removeAlbum: aid } }); }).then(function () { selected.clear(); return load(); }).then(function () { toast('Removed from album'); }).catch(fail);
    }
    else if (act === 'sel-delete') {
      var ids3 = Array.from(selected);
      if (confirm('Permanently delete ' + ids3.length + ' item' + (ids3.length === 1 ? '' : 's') + '? This can’t be undone.'))
        seq(ids3, function (id) { return api('/media/' + id, { method: 'DELETE' }); }).then(function () { selected.clear(); selecting = false; return load(); }).then(function () { toast('Deleted'); }).catch(fail);
    }
  });
  root.addEventListener('change', function (e) { if (e.target.id === 'vFile') { queueFiles(e.target.files); e.target.value = ''; } });
  function updSel() { var bar = $('#vSelbar'); if (!bar) return; bar.classList.toggle('hidden', !selected.size); $('#vSelN').textContent = selected.size; }
  function seq(list, fn) { return list.reduce(function (p, x) { return p.then(function () { return fn(x); }); }, Promise.resolve()); }

  // drag & drop anywhere on the page
  var dragDepth = 0;
  document.addEventListener('dragenter', function (e) { if (!root.querySelector('.v-app') || !hasFiles(e)) return; dragDepth++; var d = $('#vDrop'); if (d) d.classList.remove('hidden'); });
  document.addEventListener('dragleave', function () { if (--dragDepth <= 0) { dragDepth = 0; var d = $('#vDrop'); if (d) d.classList.add('hidden'); } });
  document.addEventListener('dragover', function (e) { if (root.querySelector('.v-app') && hasFiles(e)) e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    if (!root.querySelector('.v-app') || !hasFiles(e)) return;
    e.preventDefault(); dragDepth = 0; var d = $('#vDrop'); if (d) d.classList.add('hidden');
    queueFiles(e.dataTransfer.files);
  });
  function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; }

  /* ---------- dialogs ---------- */
  function modal(title, inner, onOk, okLabel) {
    var wrap = document.createElement('div');
    wrap.className = 'v-modal';
    wrap.innerHTML = '<form class="card v-dialog" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><h3>' + esc(title) + '</h3>' + inner +
      '<div class="game-row v-dialog-actions"><button type="button" class="btn btn-ghost btn-sm" data-x>Cancel</button><button type="submit" class="btn btn-primary btn-sm">' + (okLabel || 'Save') + '</button></div></form>';
    document.body.appendChild(wrap);
    var form = wrap.querySelector('form'), close = function () { wrap.remove(); document.removeEventListener('keydown', onKey); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', function (e) { if (e.target === wrap || e.target.hasAttribute('data-x')) close(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault(); var btn = form.querySelector('[type=submit]'); btn.disabled = true;
      Promise.resolve(onOk(form)).then(close, function (err) { btn.disabled = false; fail(err); });
    });
    var first = form.querySelector('input,textarea,select'); if (first) first.focus();
    return form;
  }
  function checks(name, items, on) {
    if (!items.length) return '<p class="v-muted">None yet.</p>';
    return '<div class="v-checks">' + items.map(function (x) { return '<label><input type="checkbox" name="' + name + '" value="' + x.id + '"' + (on.indexOf(x.id) >= 0 ? ' checked' : '') + '> ' + esc(x.name) + '</label>'; }).join('') + '</div>';
  }
  function checked(form, name) { return $$('input[name="' + name + '"]:checked', form).map(function (i) { return i.value; }); }
  function editAlbum(al) {
    var cols = sorted(lib.collections), inCols = al ? cols.filter(function (c) { return c.albumIds.indexOf(al.id) >= 0; }).map(function (c) { return c.id; }) : (view.tab === 'collection' ? [view.id] : []);
    modal(al ? 'Edit album' : 'New album',
      '<div class="field"><label>Name</label><input name="name" maxlength="80" required value="' + esc(al ? al.name : '') + '"></div>' +
      '<div class="field"><label>Description <small>(optional)</small></label><textarea name="desc" maxlength="500" rows="2">' + esc(al ? al.desc : '') + '</textarea></div>' +
      '<div class="field"><label>Collections</label>' + checks('col', cols, inCols) + '</div>',
      function (f) {
        var data = { name: f.name.value, desc: f.desc.value, collections: checked(f, 'col') };
        return (al ? api('/albums/' + al.id, { method: 'PATCH', body: data }) : api('/albums', { method: 'POST', body: data }))
          .then(function (j) { return load().then(function () { if (!al) go('#album/' + j.album.id); toast(al ? 'Album saved' : 'Album created'); }); });
      }, al ? 'Save' : 'Create album');
  }
  function editCollection(c) {
    modal(c ? 'Edit collection' : 'New collection',
      '<div class="field"><label>Name</label><input name="name" maxlength="80" required value="' + esc(c ? c.name : '') + '"></div>' +
      '<div class="field"><label>Description <small>(optional)</small></label><textarea name="desc" maxlength="500" rows="2">' + esc(c ? c.desc : '') + '</textarea></div>' +
      '<div class="field"><label>Albums in this collection</label>' + checks('al', sorted(lib.albums), c ? c.albumIds : []) + '</div>',
      function (f) {
        var data = { name: f.name.value, desc: f.desc.value, albumIds: checked(f, 'al') };
        return (c ? api('/collections/' + c.id, { method: 'PATCH', body: data }) : api('/collections', { method: 'POST', body: data }))
          .then(function (j) { return load().then(function () { if (!c) go('#collection/' + j.collection.id); toast(c ? 'Collection saved' : 'Collection created'); }); });
      }, c ? 'Save' : 'Create collection');
  }
  function pickAlbum(cb) {
    var als = sorted(lib.albums);
    modal('Add to album',
      (als.length ? '<div class="field"><label>Album</label><select name="al">' + als.map(function (a) { return '<option value="' + a.id + '">' + esc(a.name) + '</option>'; }).join('') + '</select></div><p class="v-muted" style="margin:6px 0">or</p>' : '') +
      '<div class="field"><label>New album</label><input name="nw" maxlength="80" placeholder="Name for a new album"></div>',
      function (f) {
        var nw = f.nw.value.trim();
        if (nw) return api('/albums', { method: 'POST', body: { name: nw } }).then(function (j) { lib.albums[j.album.id] = j.album; cb(j.album.id); });
        if (f.al && f.al.value) cb(f.al.value); else throw new Error('Pick or name an album.');
      }, 'Add');
  }

  /* ---------- lightbox ---------- */
  var lb = null;
  function openLightbox(i) {
    lbIndex = i;
    if (!lb) {
      lb = document.createElement('div'); lb.className = 'v-lb'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true');
      lb.innerHTML = '<div class="v-lb-stage"><button class="v-lb-nav prev" aria-label="Previous">‹</button><div class="v-lb-media"></div><button class="v-lb-nav next" aria-label="Next">›</button></div>' +
        '<aside class="v-lb-info"></aside><button class="v-lb-close" aria-label="Close">✕</button>';
      document.body.appendChild(lb);
      lb.querySelector('.v-lb-close').addEventListener('click', closeLightbox);
      lb.querySelector('.prev').addEventListener('click', function () { step(-1); });
      lb.querySelector('.next').addEventListener('click', function () { step(1); });
      lb.addEventListener('click', function (e) { if (e.target === lb || e.target.classList.contains('v-lb-stage')) closeLightbox(); });
      document.addEventListener('keydown', lbKey);
      var sx = null;
      lb.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; }, { passive: true });
      lb.addEventListener('touchend', function (e) { if (sx == null) return; var dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 60 && !e.target.closest('video,aside')) step(dx < 0 ? 1 : -1); sx = null; });
    }
    showItem();
  }
  function lbKey(e) {
    if (!lb || e.target.closest('input,textarea,select')) return;
    if (e.key === 'Escape') closeLightbox(); else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
  }
  function step(d) { if (!lbList.length) return; lbIndex = (lbIndex + d + lbList.length) % lbList.length; showItem(); }
  function closeLightbox() { if (!lb) return; document.removeEventListener('keydown', lbKey); lb.remove(); lb = null; }
  function showItem() {
    var m = lib.media[lbList[lbIndex]]; if (!m) return closeLightbox();
    var box = lb.querySelector('.v-lb-media'), url = API + '/media/' + m.id;
    if (m.kind === 'video') box.innerHTML = '<video controls playsinline preload="metadata"' + (m.hasThumb ? ' poster="' + url + '/thumb"' : '') + ' src="' + url + '/file"></video>';
    else box.innerHTML = '<img alt="' + esc(m.title || m.name) + '" src="' + (m.hasDisp ? url + '/display' : m.size < 15e6 ? url + '/file' : url + '/thumb') + '">';
    var als = sorted(lib.albums);
    lb.querySelector('.v-lb-info').innerHTML =
      '<p class="v-muted">' + (lbIndex + 1) + ' / ' + lbList.length + '</p>' +
      '<div class="field"><label>Title</label><input id="lbTitle" maxlength="200" placeholder="' + esc(m.name) + '" value="' + esc(m.title) + '"></div>' +
      '<dl class="v-meta"><dt>File</dt><dd>' + esc(m.name) + '</dd><dt>Size</dt><dd>' + size(m.size) + '</dd>' + (m.w ? '<dt>Dimensions</dt><dd>' + m.w + ' × ' + m.h + '</dd>' : '') +
      (m.kind === 'video' && m.dur ? '<dt>Length</dt><dd>' + dur(m.dur) + '</dd>' : '') + (m.taken ? '<dt>Taken</dt><dd>' + date(m.taken) + '</dd>' : '') + '<dt>Uploaded</dt><dd>' + date(m.created) + '</dd></dl>' +
      '<div class="field"><label>Albums</label>' + (als.length ? '<div class="v-checks">' + als.map(function (a) { return '<label><input type="checkbox" data-al="' + a.id + '"' + (m.albums.indexOf(a.id) >= 0 ? ' checked' : '') + '> ' + esc(a.name) + '</label>'; }).join('') + '</div>' : '<p class="v-muted">No albums yet.</p>') + '</div>' +
      '<div class="v-lb-actions">' + (view.tab === 'album' && m.hasThumb ? '<button class="btn btn-ghost btn-sm" data-lb="cover">★ Use as album cover</button>' : '') +
      '<button class="btn btn-ghost btn-sm" data-lb="download">⬇ Download original</button><button class="btn btn-ghost btn-sm v-danger" data-lb="delete">🗑 Delete</button></div>';
    var info = lb.querySelector('.v-lb-info'), t = info.querySelector('#lbTitle');
    t.addEventListener('change', function () { api('/media/' + m.id, { method: 'PATCH', body: { title: t.value } }).then(function (j) { lib.media[m.id] = j.media; toast('Title saved'); }).catch(fail); });
    $$('[data-al]', info).forEach(function (cb) {
      cb.addEventListener('change', function () {
        var body = cb.checked ? { addAlbum: cb.dataset.al } : { removeAlbum: cb.dataset.al };
        api('/media/' + m.id, { method: 'PATCH', body: body }).then(function (j) { lib.media[m.id] = j.media; dirty = true; }).catch(fail);
      });
    });
    info.querySelector('[data-lb=download]').addEventListener('click', function (e) { download(m, e.target); });
    var cov = info.querySelector('[data-lb=cover]');
    if (cov) cov.addEventListener('click', function () { api('/albums/' + view.id, { method: 'PATCH', body: { cover: m.id } }).then(function (j) { lib.albums[view.id] = j.album; toast('Cover updated'); dirty = true; }).catch(fail); });
    info.querySelector('[data-lb=delete]').addEventListener('click', function () {
      if (!confirm('Permanently delete “' + (m.title || m.name) + '”? This can’t be undone.')) return;
      api('/media/' + m.id, { method: 'DELETE' }).then(function () {
        delete lib.media[m.id]; lbList.splice(lbIndex, 1); dirty = true; toast('Deleted');
        if (!lbList.length) closeLightbox(); else { lbIndex = lbIndex % lbList.length; showItem(); }
      }).catch(fail);
    });
  }
  var dirty = false;
  var _close = closeLightbox;
  closeLightbox = function () { _close(); if (dirty) { dirty = false; load().catch(fail); } };

  function download(m, btn) {
    // Fetch the original in parts (Range requests), then save it
    var parts = [], n = 0, label = btn.textContent;
    btn.disabled = true;
    function next() {
      if (n >= m.chunks) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type: m.type })); a.download = m.name;
        document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
        btn.disabled = false; btn.textContent = label; return;
      }
      var start = n * m.chunkSize, end = Math.min(m.size, start + m.chunkSize) - 1;
      btn.textContent = 'Downloading ' + Math.round(n / m.chunks * 100) + '%';
      return fetch(API + '/media/' + m.id + '/file', { headers: { Range: 'bytes=' + start + '-' + end }, credentials: 'same-origin' })
        .then(function (r) { if (r.status !== 206 && r.status !== 200) throw new Error('Download failed (' + r.status + ')'); return r.blob(); })
        .then(function (b) { parts.push(b); n++; return next(); });
    }
    Promise.resolve(next()).catch(function (e) { btn.disabled = false; btn.textContent = label; fail(e); });
  }

  /* ---------- uploads ---------- */
  var OK_TYPE = /^(image\/(jpeg|png|gif|webp|avif|heic|heif|bmp)|video\/(mp4|webm|quicktime|ogg|x-m4v|3gpp))$/;
  var EXT_TYPE = { heic: 'image/heic', heif: 'image/heif', mov: 'video/quicktime', m4v: 'video/x-m4v', mp4: 'video/mp4', webm: 'video/webm', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' };
  var running = false;
  function queueFiles(files) {
    var albumId = view.tab === 'album' ? view.id : '';
    Array.prototype.forEach.call(files, function (f) {
      var type = (f.type || EXT_TYPE[(f.name.split('.').pop() || '').toLowerCase()] || '').toLowerCase();
      if (!OK_TYPE.test(type)) return toast('Skipped “' + f.name + '” — only photos and videos');
      if (f.size > 1024 * 1024 * 1024) return toast('Skipped “' + f.name + '” — over 1 GB');
      uploads.push({ file: f, type: type, album: albumId, pct: 0, state: 'queued', msg: '' });
    });
    renderUploads(); pump();
  }
  function renderUploads() {
    var box = $('#vUploads'); if (!box) return;
    var active = uploads.filter(function (u) { return u.state !== 'done'; });
    if (!uploads.length) { box.innerHTML = ''; return; }
    var doneN = uploads.length - active.length;
    box.innerHTML = '<div class="card v-up"><div class="v-up-head"><b>Uploads</b><span class="v-muted">' + doneN + ' / ' + uploads.length + ' done</span>' +
      (active.length ? '' : '<button class="btn btn-ghost btn-sm" data-up="clear">Clear</button>') + '</div>' +
      uploads.slice(-8).map(function (u) {
        return '<div class="v-up-row ' + u.state + '"><span class="nm">' + esc(u.file.name) + '</span><span class="race-bar"><i style="width:' + u.pct + '%"></i></span><span class="race-info">' +
          (u.state === 'error' ? '⚠ ' + esc(u.msg) : u.state === 'done' ? '✓' : u.state === 'queued' ? 'waiting' : Math.round(u.pct) + '%') + '</span></div>';
      }).join('') + '</div>';
    var c = box.querySelector('[data-up=clear]'); if (c) c.addEventListener('click', function () { uploads = []; renderUploads(); });
  }
  window.addEventListener('beforeunload', function (e) { if (running) { e.preventDefault(); e.returnValue = ''; } });
  function pump() {
    if (running) return;
    var u = uploads.filter(function (x) { return x.state === 'queued'; })[0];
    if (!u) {
      if (uploads.length) load().catch(fail);
      clearTimeout(pump.t); pump.t = setTimeout(function () { if (!running && uploads.every(function (x) { return x.state === 'done'; })) { uploads = []; renderUploads(); } }, 6000);
      return;
    }
    running = true; u.state = 'working'; renderUploads();
    uploadOne(u).then(function () { u.state = 'done'; u.pct = 100; }, function (e) { u.state = 'error'; u.msg = e.message || 'failed'; })
      .then(function () { running = false; renderUploads(); pump(); });
  }
  function retry(fn, tries) { return fn().catch(function (e) { if (tries <= 1 || /only photos|1 GB|Upload not found/i.test(e.message)) throw e; return new Promise(function (r) { setTimeout(r, 1200); }).then(function () { return retry(fn, tries - 1); }); }); }
  function uploadOne(u) {
    var f = u.file, prev = {};
    return preview(f, u.type).catch(function () { return {}; }).then(function (p) {
      prev = p;
      return api('/media/init', { method: 'POST', body: { name: f.name, type: u.type, size: f.size, w: p.w, h: p.h, dur: p.dur, taken: f.lastModified, albums: u.album ? [u.album] : [] } });
    }).then(function (init) {
      var id = init.id, cs = init.chunkSize, total = init.chunks, done = 0, next = 0;
      function worker() {
        if (next >= total) return Promise.resolve();
        var n = next++;
        return retry(function () { return api('/media/' + id + '/chunk/' + n, { method: 'PUT', body: f.slice(n * cs, Math.min(f.size, (n + 1) * cs)) }); }, 4)
          .then(function () { done++; u.pct = 5 + done / total * 85; renderUploads(); return worker(); });
      }
      var extras = [];
      return Promise.all([worker(), worker(), worker()]).then(function () {
        if (prev.thumb) extras.push(retry(function () { return api('/media/' + id + '/thumb', { method: 'PUT', body: prev.thumb }); }, 3));
        if (prev.disp) extras.push(retry(function () { return api('/media/' + id + '/display', { method: 'PUT', body: prev.disp }); }, 3));
        return Promise.all(extras);
      }).then(function () { u.pct = 96; renderUploads(); return retry(function () { return api('/media/' + id + '/complete', { method: 'POST' }); }, 3); })
        .then(function (j) { lib.media[id] = j.media; });
    });
  }
  // Thumbnail (480px) + display copy (2048px, photos only), made in the browser
  function toJpeg(src, w, h, max, q) {
    var s = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return new Promise(function (res) { c.toBlob(function (b) { res(b); }, 'image/jpeg', q); });
  }
  function preview(f, type) {
    if (type.indexOf('image/') === 0) {
      var url = URL.createObjectURL(f), img = new Image();
      return new Promise(function (res, rej) { img.onload = res; img.onerror = rej; img.src = url; }).then(function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        return Promise.all([toJpeg(img, w, h, 480, 0.8), Math.max(w, h) > 2048 || f.size > 3e6 || !/jpeg|png|webp|gif/.test(type) ? toJpeg(img, w, h, 2048, 0.86) : null])
          .then(function (r) { URL.revokeObjectURL(url); return { w: w, h: h, thumb: r[0], disp: r[1] }; });
      }, function (e) { URL.revokeObjectURL(url); throw e; });
    }
    var vurl = URL.createObjectURL(f), v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'metadata';
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error('timeout')); }, 15000);
      v.onloadedmetadata = function () { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
      v.onseeked = function () { clearTimeout(t); res(); };
      v.onerror = function () { clearTimeout(t); rej(new Error('decode')); };
      v.src = vurl;
    }).then(function () {
      return toJpeg(v, v.videoWidth, v.videoHeight, 480, 0.8).then(function (th) { var o = { w: v.videoWidth, h: v.videoHeight, dur: isFinite(v.duration) ? v.duration : 0, thumb: th }; URL.revokeObjectURL(vurl); return o; });
    }, function (e) { URL.revokeObjectURL(vurl); throw e; });
  }

  /* ---------- start ---------- */
  api('/me').then(function (me) {
    if (me.authed) return load();
    showLogin(me);
  }).catch(function () {
    root.innerHTML = '<div class="card v-login"><div class="v-lock">⚠️</div><h2>Vault unavailable</h2><p class="v-muted">The vault service couldn’t be reached. It runs on Netlify Functions, so it only works on the deployed site (or with <code>netlify dev</code>).</p></div>';
  });
})();
