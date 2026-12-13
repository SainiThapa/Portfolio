/* GameNet — shared online lobby for the arcade (PeerJS, host-authoritative).
   Same flow as Snakes & Ladders: name + colour → create room / join by code or #play=CODE link →
   ready-up → host starts → in-game chat & emoji reactions. Devices connect peer-to-peer.

   var net = GameNet.create({
     key: 'ttt', title: 'Tic-Tac-Toe', min: 2, max: 2,
     lobby: el, body: el, chatSlot: el,       // where the lobby, the game board and the in-game chat go
     floatHost: function () { return el; },    // where emoji reactions float up during the game
     emojis: [...],
     onMode(mode), onStart(players), onData(fromId, d) [host], onState(d) [guests], onGone(id), onEnd(reason)
   });
   net.send(d)      — this player's action: host gets it in onData (also for the host's own actions)
   net.broadcast(d) — host → every guest (onState); the host applies its own state itself
*/
(function () {
  'use strict';
  var store = window.siteStore || function () { return null; };
  var toast = window.siteToast || function () {};
  var COLORS = ['#e0245e', '#2f80ed', '#f2a93b', '#2fb380'];
  var ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var HB_MS = 3000, HB_TIMEOUT = 20000;

  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function cleanName(n) { return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 16); }
  function genCode() { var c = ''; for (var i = 0; i < 5; i++) c += ALPH[Math.floor(Math.random() * ALPH.length)]; return c; }
  function loadPeerJs() {
    if (window.Peer) return Promise.resolve();
    if (loadPeerJs.p) return loadPeerJs.p;
    loadPeerJs.p = new Promise(function (res, rej) {
      var sc = document.createElement('script');
      sc.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
      sc.onload = res; sc.onerror = function () { loadPeerJs.p = null; rej(new Error('Could not load the multiplayer library.')); };
      document.head.appendChild(sc);
    });
    return loadPeerJs.p;
  }

  function create(o) {
    var MIN = o.min || 2, MAX = o.max || 4, PREFIX = 'stm-' + o.key + '-';
    var lobbyEl = o.lobby, noop = function () {};
    var cb = { onMode: o.onMode || noop, onStart: o.onStart || noop, onData: o.onData || noop, onState: o.onState || noop, onGone: o.onGone || noop, onEnd: o.onEnd || noop };
    var net = { peer: null, host: null, conns: {}, code: '', isHost: false, me: '', lobby: [], phase: 'idle', status: '', joinCode: '', seen: {}, seenHost: 0, mode: 'solo', alive: true };
    var profile = { name: store('net-name') || store('sl-online-name') || '', color: +(store('net-color') || store('sl-online-color') || 0) % COLORS.length };
    var lastSend = 0;

    /* ---- chat panel (moves between lobby and game) ---- */
    var chatEl = document.createElement('div');
    chatEl.className = 'sl-chat hidden';
    chatEl.innerHTML = '<div class="sl-emojis">' + (o.emojis || ['😂', '🔥', '😱', '👏', '😎', '🤯', '🙏', '💪']).map(function (e) { return '<button type="button" data-e="' + e + '" aria-label="Send ' + e + '">' + e + '</button>'; }).join('') + '</div>' +
      '<div class="sl-msgs" aria-live="polite"></div><form class="sl-chat-form" autocomplete="off"><input maxlength="200" placeholder="Say something…" aria-label="Chat message"><button class="btn btn-primary btn-sm" type="submit">Send</button></form>';
    var msgsEl = chatEl.querySelector('.sl-msgs'), chatIn = chatEl.querySelector('input');
    chatEl.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault(); var t = chatIn.value.trim().slice(0, 200); if (!t) return;
      if (Date.now() - lastSend < 500) return; lastSend = Date.now();
      raw({ t: 'chat', text: t }); chatIn.value = '';
    });
    chatEl.querySelector('.sl-emojis').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || Date.now() - lastSend < 500) return; lastSend = Date.now();
      raw({ t: 'emoji', e: b.dataset.e });
    });
    function addChat(m) {
      var line = document.createElement('div'); line.className = 'sl-line' + (m.sys ? ' sys' : '');
      line.innerHTML = m.sys ? esc(m.text) : '<b style="color:' + COLORS[m.color] + '">' + esc(m.name) + '</b> ' + esc(m.text);
      msgsEl.appendChild(line);
      while (msgsEl.children.length > 60) msgsEl.removeChild(msgsEl.firstChild);
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }
    function floatEmoji(e) {
      var host = net.phase === 'game' && o.floatHost ? o.floatHost() : (lobbyEl.querySelector('.sl-lobby-card') || lobbyEl);
      if (!host) return;
      var f = document.createElement('span'); f.className = 'sl-float'; f.textContent = e;
      f.style.left = (10 + Math.random() * 75) + '%';
      host.appendChild(f); setTimeout(function () { f.remove(); }, 2200);
    }

    /* ---- views ---- */
    function setMode(mode) {
      net.mode = mode;
      var inGame = mode === 'online' && net.phase === 'game';
      lobbyEl.classList.toggle('hidden', mode !== 'online' || inGame);
      if (o.body) o.body.classList.toggle('hidden', mode === 'online' && !inGame);
      chatEl.classList.toggle('hidden', !(mode === 'online' && net.phase !== 'idle'));
      if (mode === 'online') {
        (inGame && o.chatSlot ? o.chatSlot : lobbyEl).appendChild(chatEl);
        if (!inGame) renderLobby();
      }
      cb.onMode(mode);
    }
    function joinLink(code) { return location.origin + location.pathname + '#play=' + code; }
    function swatches(taken) {
      return '<div class="sl-swatches" role="radiogroup" aria-label="Your colour">' + COLORS.map(function (c, i) {
        var isTaken = taken && taken.indexOf(i) >= 0 && i !== profile.color;
        return '<button type="button" role="radio" aria-checked="' + (i === profile.color) + '" data-c="' + i + '" class="sw' + (i === profile.color ? ' on' : '') + (isTaken ? ' taken' : '') + '" style="background:' + c + '"' + (isTaken ? ' disabled' : '') + ' aria-label="Colour ' + (i + 1) + '"></button>';
      }).join('') + '</div>';
    }
    function status(t) { net.status = t; var s = lobbyEl.querySelector('.sl-status'); if (s) s.textContent = t; }
    function needName() {
      var inp = lobbyEl.querySelector('.net-name');
      profile.name = cleanName(inp && inp.value);
      if (!profile.name) { status('Please enter your name first.'); if (inp) inp.focus(); return false; }
      store('net-name', profile.name); return true;
    }
    function renderLobby() {
      if (net.mode !== 'online') return;
      if (net.phase === 'idle' || net.phase === 'connecting') {
        var busy = net.phase === 'connecting' ? ' disabled' : '';
        lobbyEl.innerHTML =
          '<div class="sl-lobby-card">' +
          '<h4>Play ' + esc(o.title) + ' with friends</h4><p class="sl-sub">' + esc(o.blurb || 'Create a room and share the code or link. Everyone joins from their own phone or computer.') + '</p>' +
          '<div class="field"><label>Your name</label><input class="net-name" maxlength="16" placeholder="e.g. Saini" value="' + esc(profile.name) + '" aria-label="Your name"></div>' +
          '<div class="field"><label>Your colour</label>' + swatches() + '</div>' +
          '<div class="sl-lobby-actions"><button class="btn btn-primary net-create"' + busy + '>➕ Create room</button></div>' +
          '<div class="sl-or"><span>or join a room</span></div>' +
          '<form class="sl-join"><input class="net-code" maxlength="5" placeholder="CODE" aria-label="Room code" value="' + esc(net.joinCode) + '" autocapitalize="characters" spellcheck="false"><button class="btn btn-ghost" type="submit"' + busy + '>Join</button></form>' +
          '<p class="sl-status">' + esc(net.status) + '</p></div>';
        var nameIn = lobbyEl.querySelector('.net-name');
        nameIn.addEventListener('input', function () { profile.name = cleanName(nameIn.value); store('net-name', profile.name); });
        lobbyEl.querySelector('.sl-swatches').addEventListener('click', function (e) { var b = e.target.closest('.sw'); if (!b) return; profile.color = +b.dataset.c; store('net-color', String(profile.color)); renderLobby(); });
        lobbyEl.querySelector('.net-create').addEventListener('click', function () { if (needName()) hostCreate(); });
        var codeIn = lobbyEl.querySelector('.net-code');
        codeIn.addEventListener('input', function () { codeIn.value = codeIn.value.toUpperCase(); });
        lobbyEl.querySelector('.sl-join').addEventListener('submit', function (e) {
          e.preventDefault(); var code = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
          net.joinCode = code;
          if (code.length !== 5) return status('Enter the 5-character room code.');
          if (needName()) guestJoin(code);
        });
        return;
      }
      var meRow = net.lobby.filter(function (p) { return p.id === net.me; })[0] || {};
      var taken = net.lobby.map(function (p) { return p.color; });
      var allReady = net.lobby.length >= MIN && net.lobby.every(function (p) { return p.ready || p.host; });
      lobbyEl.innerHTML =
        '<div class="sl-lobby-card">' +
        '<div class="sl-room"><div><small>Room code</small><div class="sl-code">' + net.code.split('').map(function (c) { return '<span>' + c + '</span>'; }).join('') + '</div></div>' +
        '<div class="game-row"><button class="btn btn-ghost btn-sm net-copy">🔗 Copy link</button>' + (navigator.share ? '<button class="btn btn-ghost btn-sm net-share">📤 Share</button>' : '') + '</div></div>' +
        '<ul class="sl-roster">' + net.lobby.map(function (p) {
          return '<li><span class="token" style="background:' + COLORS[p.color] + '"></span><span class="nm">' + esc(p.name) + (p.id === net.me ? ' <small>(you)</small>' : '') + '</span>' +
            (p.host ? '<span class="tag host">👑 Host</span>' : p.ready ? '<span class="tag ok">✓ Ready</span>' : '<span class="tag">Not ready</span>') + '</li>';
        }).join('') + Array(Math.max(0, MAX - net.lobby.length) + 1).join('<li class="empty"><span class="token"></span><span class="nm">Waiting for player…</span></li>') + '</ul>' +
        (o.hostOptions && net.isHost ? '<div class="field net-opts"></div>' : '') +
        '<div class="field"><label>Your colour</label>' + swatches(taken) + '</div>' +
        '<div class="sl-lobby-actions">' +
        (net.isHost
          ? '<button class="btn btn-primary net-start"' + (allReady ? '' : ' disabled') + '>▶ Start game</button>'
          : '<button class="btn ' + (meRow.ready ? 'btn-ghost' : 'btn-primary') + ' net-ready">' + (meRow.ready ? 'Not ready' : '✓ I’m ready') + '</button>') +
        '<button class="btn btn-ghost net-leave">Leave</button></div>' +
        '<p class="sl-status">' + esc(net.isHost ? (net.lobby.length < MIN ? 'Share the code — you need at least one more player.' : allReady ? 'Everyone is ready. Start when you like!' : 'Waiting for everyone to be ready…') : (meRow.ready ? 'Waiting for the host to start…' : 'Tap “I’m ready” when you’re set.')) + '</p></div>';
      lobbyEl.appendChild(chatEl); chatEl.classList.remove('hidden');
      if (o.hostOptions && net.isHost) o.hostOptions(lobbyEl.querySelector('.net-opts'));
      lobbyEl.querySelector('.net-copy').addEventListener('click', function () {
        var link = joinLink(net.code);
        if (navigator.clipboard) navigator.clipboard.writeText(link).then(function () { toast('Invite link copied'); }, function () { toast(link); }); else toast(link);
      });
      var sh = lobbyEl.querySelector('.net-share');
      if (sh) sh.addEventListener('click', function () { navigator.share({ title: o.title, text: 'Join my ' + o.title + ' room ' + net.code, url: joinLink(net.code) }).catch(function () {}); });
      lobbyEl.querySelector('.sl-swatches').addEventListener('click', function (e) {
        var b = e.target.closest('.sw'); if (!b || b.disabled) return; profile.color = +b.dataset.c; store('net-color', String(profile.color));
        raw({ t: 'profile', name: profile.name, color: profile.color });
      });
      var st = lobbyEl.querySelector('.net-start'); if (st) st.addEventListener('click', hostStart);
      var rd = lobbyEl.querySelector('.net-ready'); if (rd) rd.addEventListener('click', function () { raw({ t: 'ready', v: !meRow.ready }); });
      lobbyEl.querySelector('.net-leave').addEventListener('click', function () { leave(); setMode('online'); });
    }

    /* ---- transport ---- */
    function raw(m) { // this device's player → host
      if (net.isHost) hostHandle(net.me, m);
      else if (net.host && net.host.open) net.host.send(m);
    }
    function broadcastRaw(m) { Object.keys(net.conns).forEach(function (id) { var c = net.conns[id]; if (c.open) c.send(m); }); }
    function newPeer(id) {
      return loadPeerJs().then(function () {
        return new Promise(function (res, rej) {
          var pr = id ? new window.Peer(id, { debug: 0 }) : new window.Peer({ debug: 0 });
          var done = false;
          pr.on('open', function () { done = true; res(pr); });
          pr.on('error', function (err) { if (!done) { done = true; pr.destroy(); rej(err); } else onPeerError(err); });
          setTimeout(function () { if (!done) { done = true; pr.destroy(); rej(new Error('timeout')); } }, 15000);
        });
      });
    }
    function onPeerError(err) {
      if (err && err.type === 'peer-unavailable' && !net.isHost) { leave(); net.status = 'Room not found. Check the code and try again.'; renderLobby(); }
      else if (err && err.type === 'network') status('Network problem — trying to reconnect…');
    }
    function lobbyMsg() { return { t: 'lobby', code: net.code, players: net.lobby, phase: net.phase }; }
    function find(id) { return net.lobby.filter(function (q) { return q.id === id; })[0]; }

    /* host */
    function hostCreate(attempt) {
      attempt = attempt || 0;
      net.phase = 'connecting'; net.status = 'Creating room…'; renderLobby();
      var code = genCode();
      newPeer(PREFIX + code).then(function (pr) {
        if (!net.alive) return pr.destroy();
        net.peer = pr; net.code = code; net.isHost = true; net.me = pr.id; net.phase = 'lobby'; net.status = '';
        net.lobby = [{ id: pr.id, name: profile.name, color: profile.color, ready: true, host: true }];
        pr.on('connection', hostAccept);
        pr.on('disconnected', function () { if (!pr.destroyed) pr.reconnect(); });
        msgsEl.innerHTML = ''; addChat({ sys: true, text: 'Room ' + code + ' created. Share the code or link with your friends.' });
        setMode('online');
      }).catch(function (err) {
        if (err && err.type === 'unavailable-id' && attempt < 3) return hostCreate(attempt + 1);
        net.phase = 'idle'; net.status = 'Couldn’t create a room (' + (err && (err.type || err.message) || 'error') + '). Check your connection and try again.'; renderLobby();
      });
    }
    function hostAccept(conn) {
      conn.on('open', function () {
        if (conn._stmReady) return; conn._stmReady = true;
        net.conns[conn.peer] = conn; net.seen[conn.peer] = Date.now();
        conn.on('data', function (m) { net.seen[conn.peer] = Date.now(); if (m && m.t === 'bye') return hostDrop(conn.peer); hostHandle(conn.peer, m); });
        conn.on('close', function () { hostDrop(conn.peer); });
        conn.on('error', function () { hostDrop(conn.peer); });
      });
    }
    function hostDrop(id) {
      if (!net.conns[id]) return;
      var dc = net.conns[id]; delete net.conns[id]; delete net.seen[id];
      try { dc.close(); } catch (e) {}
      var p = find(id); if (!p) return;
      net.lobby = net.lobby.filter(function (q) { return q.id !== id; });
      broadcastRaw(lobbyMsg());
      if (net.phase === 'game') { broadcastRaw({ t: 'gone', id: id }); cb.onGone(id); }
      else renderLobby();
      var sys = { t: 'chat', sys: true, text: p.name + ' left the room.' }; broadcastRaw(sys); addChat(sys);
    }
    function freeColor(want, id) {
      var used = net.lobby.filter(function (p) { return p.id !== id; }).map(function (p) { return p.color; });
      if (used.indexOf(want) < 0) return want;
      for (var i = 0; i < COLORS.length; i++) if (used.indexOf(i) < 0) return i;
      return want;
    }
    function hostHandle(from, m) {
      if (!m || typeof m !== 'object') return;
      var p = find(from);
      if (m.t === 'hello') {
        var conn = net.conns[from];
        if (p || !conn) { if (conn) conn.send(lobbyMsg()); return; }
        if (net.phase === 'game') { conn.send({ t: 'reject', reason: 'That game has already started — ask the host to go back to the lobby.' }); return setTimeout(function () { conn.close(); }, 300); }
        if (net.lobby.length >= MAX) { conn.send({ t: 'reject', reason: 'That room is full (' + MAX + ' players max).' }); return setTimeout(function () { conn.close(); }, 300); }
        var name = cleanName(m.name) || 'Player';
        net.lobby.push({ id: from, name: name, color: freeColor(+m.color || 0, from), ready: false, host: false });
        broadcastRaw(lobbyMsg()); renderLobby();
        var j = { t: 'chat', sys: true, text: name + ' joined.' }; broadcastRaw(j); addChat(j);
        return;
      }
      if (!p) return;
      if (m.t === 'profile' && net.phase === 'lobby') { p.name = cleanName(m.name) || p.name; p.color = freeColor(+m.color || 0, from); broadcastRaw(lobbyMsg()); renderLobby(); }
      else if (m.t === 'ready' && net.phase === 'lobby') { p.ready = !!m.v; broadcastRaw(lobbyMsg()); renderLobby(); }
      else if (m.t === 'chat') { var c = { t: 'chat', name: p.name, color: p.color, text: String(m.text || '').slice(0, 200) }; if (!c.text.trim()) return; broadcastRaw(c); addChat(c); }
      else if (m.t === 'emoji') { var e = String(m.e || '').slice(0, 4); broadcastRaw({ t: 'emoji', name: p.name, color: p.color, e: e }); floatEmoji(e); addChat({ name: p.name, color: p.color, text: e }); }
      else if (m.t === 'g' && net.phase === 'game') cb.onData(from, m.d);
    }
    function roster() { return net.lobby.map(function (q) { return { id: q.id, name: q.name, color: q.color, colorHex: COLORS[q.color] }; }); }
    function hostStart() {
      if (!net.isHost) return;
      if (net.lobby.length < MIN) { toast('Need at least ' + MIN + ' players'); return; }
      var list = roster(), extra = o.startData ? o.startData() : null;
      net.phase = 'game';
      broadcastRaw({ t: 'start', players: list, x: extra });
      begin(list, extra);
    }
    function begin(list, extra) {
      net.phase = 'game';
      setMode('online');
      addChat({ sys: true, text: 'Game started — good luck!' });
      cb.onStart(list, extra);
    }
    function toLobby() { // host: end the round and return everyone to the lobby (lets new players join)
      if (!net.isHost || net.phase !== 'game') return;
      net.phase = 'lobby';
      net.lobby.forEach(function (p) { if (!p.host) p.ready = false; });
      broadcastRaw(lobbyMsg()); setMode('online');
    }

    /* guest */
    function guestJoin(code) {
      net.phase = 'connecting'; net.status = 'Connecting to room ' + code + '…'; renderLobby();
      newPeer().then(function (pr) {
        if (!net.alive) return pr.destroy();
        net.peer = pr; net.me = pr.id; net.isHost = false; net.code = code;
        pr.on('error', onPeerError);
        pr.on('disconnected', function () { if (!pr.destroyed) pr.reconnect(); });
        var conn = pr.connect(PREFIX + code, { reliable: true });
        net.host = conn;
        var opened = false;
        conn.on('open', function () {
          if (opened) return;
          opened = true; net.phase = 'lobby'; net.status = ''; msgsEl.innerHTML = ''; net.seenHost = Date.now();
          conn.send({ t: 'hello', name: profile.name, color: profile.color });
        });
        conn.on('data', function (m) { net.seenHost = Date.now(); if (m && m.t === 'closed') return guestLost(true); guestHandle(m); });
        conn.on('close', function () { guestLost(opened); });
        setTimeout(function () { if (!opened && net.host === conn) { leave(); net.status = 'Couldn’t reach room ' + code + '. Check the code — or the network may be blocking direct connections.'; renderLobby(); } }, 12000);
      }).catch(function (err) {
        net.phase = 'idle'; net.status = 'Couldn’t connect (' + (err && (err.type || err.message) || 'error') + ').'; renderLobby();
      });
    }
    function guestLost(opened) {
      if (net.phase === 'idle') return;
      var was = net.phase; leave(true);
      net.status = opened ? 'The host left, so the room was closed.' : 'Couldn’t reach that room.';
      if (was === 'game') { toast('The host left the game'); cb.onEnd('host-left'); }
      setMode('online');
    }
    function guestHandle(m) {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'lobby') {
        net.lobby = m.players; net.code = m.code;
        if (m.phase === 'lobby' && net.phase === 'game') { net.phase = 'lobby'; setMode('online'); }
        else if (net.phase !== 'game') { net.phase = 'lobby'; renderLobby(); }
      }
      else if (m.t === 'reject') { var r = m.reason; leave(); net.status = r; renderLobby(); }
      else if (m.t === 'chat') addChat(m);
      else if (m.t === 'emoji') { floatEmoji(m.e); addChat({ name: m.name, color: m.color, text: m.e }); }
      else if (m.t === 'start') begin(m.players, m.x);
      else if (m.t === 's') cb.onState(m.d);
      else if (m.t === 'gone') cb.onGone(m.id);
    }

    // Heartbeat: notice players (or the host) who vanished without saying goodbye
    var hbTimer = setInterval(function () {
      if (net.phase === 'idle' || net.phase === 'connecting') return;
      var now = Date.now();
      if (net.isHost) {
        broadcastRaw({ t: 'ping' });
        Object.keys(net.conns).forEach(function (id) { if (now - (net.seen[id] || now) > HB_TIMEOUT) hostDrop(id); });
      } else if (net.host && net.host.open) {
        net.host.send({ t: 'ping' });
        if (net.seenHost && now - net.seenHost > HB_TIMEOUT) guestLost(true);
      }
    }, HB_MS);
    function onPageHide() {
      if (net.phase === 'idle') return;
      if (net.isHost) broadcastRaw({ t: 'closed' }); else if (net.host && net.host.open) net.host.send({ t: 'bye' });
    }
    window.addEventListener('pagehide', onPageHide);

    function leave(silent) {
      if (net.phase !== 'idle') { if (net.isHost) broadcastRaw({ t: 'closed' }); else if (net.host && net.host.open) { try { net.host.send({ t: 'bye' }); } catch (e) {} } }
      var h = net.host, cs = net.conns, pr = net.peer;
      setTimeout(function () { // give the goodbye a moment to go out
        try { if (h) h.close(); } catch (e) {}
        Object.keys(cs).forEach(function (id) { try { cs[id].close(); } catch (e) {} });
        try { if (pr) pr.destroy(); } catch (e) {}
      }, 200);
      net.seen = {}; net.seenHost = 0;
      net.peer = null; net.host = null; net.conns = {}; net.isHost = false; net.lobby = []; net.phase = 'idle'; net.code = '';
      if (!silent) net.status = '';
    }

    // Invite links: #play=CODE opens the online lobby with the code filled in
    function checkInvite() {
      var inv = /^#play=([A-Za-z0-9]{5})$/.exec(location.hash);
      if (!inv || net.phase !== 'idle') return false;
      net.joinCode = inv[1].toUpperCase();
      net.status = 'You’ve been invited to room ' + net.joinCode + '. Enter your name and tap Join.';
      setMode('online');
      var n = lobbyEl.querySelector('.net-name'); if (n) n.focus({ preventScroll: true });
      return true;
    }
    window.addEventListener('hashchange', checkInvite);

    return {
      setMode: setMode,
      checkInvite: checkInvite,
      send: function (d) { if (net.isHost) { if (net.phase === 'game') cb.onData(net.me, d); } else if (net.host && net.host.open) net.host.send({ t: 'g', d: d }); },
      broadcast: function (d) { if (net.isHost) broadcastRaw({ t: 's', d: d }); },
      sendTo: function (id, d) { var c = net.conns[id]; if (c && c.open) c.send({ t: 's', d: d }); },
      start: hostStart,
      toLobby: toLobby,
      leave: function () { leave(); setMode('online'); },
      sys: function (text) { addChat({ sys: true, text: text }); },
      isHost: function () { return net.isHost; },
      me: function () { return net.me; },
      phase: function () { return net.phase; },
      mode: function () { return net.mode; },
      inGame: function () { return net.mode === 'online' && net.phase === 'game'; },
      roster: roster,
      colors: COLORS,
      destroy: function () {
        net.alive = false; leave(true); clearInterval(hbTimer);
        window.removeEventListener('pagehide', onPageHide); window.removeEventListener('hashchange', checkInvite);
      }
    };
  }

  window.GameNet = { create: create, colors: COLORS, esc: esc };
})();
