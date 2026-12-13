/* Arcade: Sudoku, Snakes & Ladders, Word Ladder, Memory Match, Tic-Tac-Toe
   Vanilla JS, no dependencies. Each game page has a #gameStage[data-game]; online rooms use js/net.js. */
(function () {
  'use strict';
  var stage = document.getElementById('gameStage');
  if (!stage) return;

  var store = window.siteStore || function () { return null; };
  var toast = window.siteToast || function () {};
  function h(tag, attrs, html) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === 'class') el.className = attrs[k]; else el.setAttribute(k, attrs[k]); }
    if (html != null) el.innerHTML = html;
    return el;
  }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function fmt(sec) { var m = Math.floor(sec / 60), s = sec % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  function best(key, val, lowerIsBetter) {
    var cur = store('best-' + key); cur = cur == null ? null : +cur;
    if (val === undefined) return cur;
    if (cur == null || (lowerIsBetter ? val < cur : val > cur)) { store('best-' + key, String(val)); return true; }
    return false;
  }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function head(title, sub, controls) {
    return '<div class="game-head"><div><h3>' + title + '</h3><p>' + sub + '</p></div><div class="game-row">' + (controls || '') + '</div></div>';
  }
  function seg(id, opts, sel) {
    return '<div class="seg" id="' + id + '">' + opts.map(function (o) { return '<button data-v="' + o[0] + '"' + (o[0] === sel ? ' class="on"' : '') + '>' + o[1] + '</button>'; }).join('') + '</div>';
  }
  function bindSeg(el, cb) {
    Array.prototype.forEach.call(el.querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(el.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
        cb(b.dataset.v);
      });
    });
  }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------- Online play shell shared by Sudoku, Word Ladder, Memory, Tic-Tac-Toe ----------
     Markup: modeSeg() in the header, then onlineFrame(bodyHtml). */
  function modeSeg() { return seg('gMode', [['solo', 'Solo'], ['online', '🌐 Online']], 'solo'); }
  function onlineFrame(body) {
    return '<div class="sl-lobby hidden" data-lobby></div><div data-body>' + body +
      '<div class="net-panel hidden"><div class="net-top"><h4>Players</h4><div class="game-row net-actions"></div></div><div class="net-board"></div><div class="net-chat"></div></div></div>';
  }
  function setupOnline(el, cfg) {
    if (!window.GameNet) { var ms = el.querySelector('#gMode'); if (ms) ms.classList.add('hidden'); return null; }
    var panel = el.querySelector('.net-panel'), actions = panel.querySelector('.net-actions'), modeEl = el.querySelector('#gMode');
    var net = window.GameNet.create({
      key: cfg.key, title: cfg.title, min: cfg.min || 2, max: cfg.max || 4, blurb: cfg.blurb, emojis: cfg.emojis,
      lobby: el.querySelector('[data-lobby]'), body: el.querySelector('[data-body]'), chatSlot: panel.querySelector('.net-chat'),
      floatHost: function () { return el.querySelector(cfg.floatSel || '[data-body]'); },
      startData: cfg.startData,
      onMode: function (m) {
        el.classList.toggle('is-online', m === 'online');
        Array.prototype.forEach.call(modeEl.querySelectorAll('button'), function (b) { b.classList.toggle('on', b.dataset.v === m); });
        var p = el.querySelector('.game-head p'); if (p && cfg.rules) p.textContent = m === 'online' ? cfg.rules[1] : cfg.rules[0];
        panel.classList.toggle('hidden', !(net && net.inGame()));
        if (net && net.inGame()) renderActions();
      },
      onStart: function (list, x) { renderActions(); cfg.onStart(list, x); },
      onData: function (from, d) { cfg.onData(from, d); },
      onState: function (d) { cfg.onState(d); },
      onGone: function (id) { if (cfg.onGone) cfg.onGone(id); },
      onEnd: function () { if (cfg.onEnd) cfg.onEnd(); }
    });
    function renderActions() {
      actions.innerHTML = (net.isHost() ? '<button class="btn btn-primary btn-sm" data-a="again">🔁 ' + (cfg.againLabel || 'New round') + '</button><button class="btn btn-ghost btn-sm" data-a="lobby">Lobby</button>' : '') +
        '<button class="btn btn-ghost btn-sm" data-a="leave">Leave</button>';
    }
    actions.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'again') net.start();
      else if (b.dataset.a === 'lobby') net.toLobby();
      else if (b.dataset.a === 'leave' && window.confirm('Leave this online game?')) { net.leave(); }
    });
    Array.prototype.forEach.call(modeEl.querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.v === 'online') return net.setMode('online');
        if (net.phase() !== 'idle') { if (!window.confirm('Leave the online room?')) return net.setMode('online'); net.leave(); }
        net.setMode('solo'); if (cfg.onSolo) cfg.onSolo();
      });
    });
    net.board = panel.querySelector('.net-board');
    return net;
  }
  /* Race standings (Sudoku, Word Ladder): everyone plays the same puzzle; the host ranks finishers. */
  function makeRace(net, unit) {
    var R = { players: [], stand: {}, order: [], told: '' };
    R.begin = function (list) {
      R.players = list; R.stand = {}; R.order = []; R.told = '';
      list.forEach(function (p) { R.stand[p.id] = { pct: 0, info: '', done: false, left: false }; });
      R.render();
    };
    R.report = function (pct, info, done) { net.send({ prog: { pct: pct, info: info, done: !!done } }); };
    R.onData = function (from, d) {
      if (!d || !d.prog) return;
      var s = R.stand[from]; if (!s || s.done) return;
      s.pct = Math.max(0, Math.min(100, +d.prog.pct || 0)); s.info = String(d.prog.info || '').slice(0, 40);
      if (d.prog.done && s.pct >= 100) { s.done = true; R.order.push(from); }
      R.push();
    };
    R.push = function () { net.broadcast({ stand: R.stand, order: R.order }); R.render(); };
    R.onState = function (d) { if (d && d.stand) { R.stand = d.stand; R.order = d.order || []; R.render(); } };
    R.gone = function (id) { if (R.stand[id]) { R.stand[id].left = true; if (net.isHost()) R.push(); } };
    R.render = function () {
      var medals = ['🥇', '🥈', '🥉', '4️⃣'];
      net.board.innerHTML = R.players.map(function (p) {
        var s = R.stand[p.id] || { pct: 0 }, rank = R.order.indexOf(p.id);
        return '<div class="race-row' + (s.left ? ' gone' : '') + '"><span class="token" style="background:' + p.colorHex + '"></span>' +
          '<span class="nm">' + esc(p.name) + (p.id === net.me() ? ' <small>(you)</small>' : '') + '</span>' +
          '<span class="race-bar"><i style="width:' + s.pct + '%;background:' + p.colorHex + '"></i></span>' +
          '<span class="race-info">' + (s.left ? 'left' : rank >= 0 ? medals[rank] + ' ' + esc(s.info) : Math.round(s.pct) + '%' + (s.info ? ' · ' + esc(s.info) : '')) + '</span></div>';
      }).join('');
      var first = R.order[0];
      if (first && R.told !== first) {
        R.told = first;
        var w = R.players.filter(function (p) { return p.id === first; })[0];
        if (w) { net.sys('🏆 ' + w.name + ' finished first!'); if (first !== net.me()) toast('🏆 ' + w.name + ' finished first!'); }
      }
    };
    return R;
  }

  /* =====================================================================
     SUDOKU
     ===================================================================== */
  var PEERS = (function () {
    var p = [];
    for (var i = 0; i < 81; i++) {
      var r = Math.floor(i / 9), c = i % 9, br = r - r % 3, bc = c - c % 3, s = {};
      for (var k = 0; k < 9; k++) { s[r * 9 + k] = 1; s[k * 9 + c] = 1; }
      for (var a = 0; a < 3; a++) for (var b = 0; b < 3; b++) s[(br + a) * 9 + bc + b] = 1;
      delete s[i]; p.push(Object.keys(s).map(Number));
    }
    return p;
  })();
  function candMask(g, i) { var m = 0, ps = PEERS[i]; for (var k = 0; k < ps.length; k++) if (g[ps[k]]) m |= 1 << g[ps[k]]; return ~m & 0x3fe; }
  function bits(m) { var out = []; for (var d = 1; d <= 9; d++) if (m & (1 << d)) out.push(d); return out; }
  function pickCell(g) {
    var bi = -1, bm = 0, bc = 10;
    for (var i = 0; i < 81; i++) if (!g[i]) {
      var m = candMask(g, i), c = 0, x = m; while (x) { x &= x - 1; c++; }
      if (c < bc) { bc = c; bi = i; bm = m; if (c <= 1) break; }
    }
    return [bi, bm];
  }
  function countSolutions(g, limit) {
    var pc = pickCell(g), i = pc[0]; if (i < 0) return 1;
    var ds = bits(pc[1]), n = 0;
    for (var k = 0; k < ds.length; k++) { g[i] = ds[k]; n += countSolutions(g, limit - n); if (n >= limit) break; }
    g[i] = 0; return n;
  }
  function fill(g) {
    var pc = pickCell(g), i = pc[0]; if (i < 0) return true;
    var ds = shuffle(bits(pc[1]));
    for (var k = 0; k < ds.length; k++) { g[i] = ds[k]; if (fill(g)) return true; }
    g[i] = 0; return false;
  }
  function makeSudoku(clues) {
    var sol = new Array(81).fill(0); fill(sol);
    var puz = sol.slice(), order = shuffle(Array.from({ length: 81 }, function (_, i) { return i; })), left = 81;
    for (var k = 0; k < order.length && left > clues; k++) {
      var i = order[k], t = puz[i]; puz[i] = 0;
      if (countSolutions(puz.slice(), 2) !== 1) puz[i] = t; else left--;
    }
    return { sol: sol, puz: puz };
  }

  function sudoku(el) {
    var LEVELS = { easy: ['Easy', 40], medium: ['Medium', 32], hard: ['Hard', 27], expert: ['Expert', 23] };
    var level = store('sudoku-level') || 'easy'; if (!LEVELS[level]) level = 'easy';
    var S, sel = -1, notesMode = false, timer = null, secs = 0, mistakes = 0, done = false, hints = 0;
    var RULES = ['Fill each row, column and 3×3 box with 1–9. Keyboard: arrows, 1–9, ⌫, N for notes.', 'Race your friends on the same puzzle — first to fill the grid correctly wins. No hints online!'];
    var online = false, race = null;
    el.innerHTML = head('Sudoku', RULES[0], modeSeg() +
      '<span class="game-row solo-only">' + seg('sdLvl', Object.keys(LEVELS).map(function (k) { return [k, LEVELS[k][0]]; }), level) +
      '<button class="btn btn-ghost btn-sm" id="sdNew">New</button></span>') +
      onlineFrame('<div class="hud"><span class="pill">Time <b id="sdTime">0:00</b></span><span class="pill">Mistakes <b id="sdMis">0</b></span><span class="pill solo-only">Best <b id="sdBest">—</b></span>' +
      '<button class="btn btn-ghost btn-sm" id="sdNotes">✏️ Notes</button><button class="btn btn-ghost btn-sm solo-only" id="sdHint">💡 Hint</button><button class="btn btn-ghost btn-sm" id="sdErase">⌫ Erase</button></div>' +
      '<div class="game-center"><div class="sudoku" id="sdGrid" tabindex="0" aria-label="Sudoku grid"></div><div class="numpad" id="sdPad"></div><div class="game-msg" id="sdMsg"></div></div>');
    var grid = el.querySelector('#sdGrid'), pad = el.querySelector('#sdPad'), msg = el.querySelector('#sdMsg');
    var cells = [];
    for (var i = 0; i < 81; i++) {
      var c = h('div', { class: 'cell', 'data-i': i, role: 'button' });
      if (i % 9 === 2 || i % 9 === 5) c.classList.add('br');
      var r = Math.floor(i / 9); if (r === 2 || r === 5) c.classList.add('bb');
      grid.appendChild(c); cells.push(c);
    }
    for (var d = 1; d <= 9; d++) pad.appendChild(h('button', { 'data-d': d }, d + '<span class="left"></span>'));

    function load(g) {
      S = { sol: g.sol, given: g.puz.map(Boolean), val: g.puz.slice(), notes: Array.from({ length: 81 }, function () { return 0; }) };
      sel = S.val.indexOf(0); secs = 0; mistakes = 0; done = false; hints = 0; msg.textContent = ''; msg.className = 'game-msg';
      cells.forEach(function (c) { c.classList.remove('flash'); });
      clearInterval(timer); timer = setInterval(function () { if (!done && !document.hidden) { secs++; el.querySelector('#sdTime').textContent = fmt(secs); } }, 1000);
      el.querySelector('#sdTime').textContent = '0:00';
      var b = best('sudoku-' + level); el.querySelector('#sdBest').textContent = b == null ? '—' : fmt(b);
      render();
    }
    function newGame() {
      online = false;
      msg.textContent = 'Generating…'; msg.className = 'game-msg';
      setTimeout(function () { load(makeSudoku(LEVELS[level][1])); }, 20);
    }
    function progress() {
      var empty = 0, ok = 0;
      for (var i = 0; i < 81; i++) if (!S.given[i]) { empty++; if (S.val[i] === S.sol[i]) ok++; }
      return empty ? ok / empty * 100 : 100;
    }
    function report() { if (online && race) race.report(progress(), done ? fmt(secs) + (mistakes ? ' · ' + mistakes + '✗' : '') : mistakes + ' mistake' + (mistakes === 1 ? '' : 's'), done); }
    function render() {
      if (!S) return;
      var sv = sel >= 0 ? S.val[sel] : 0, counts = {};
      for (var i = 0; i < 81; i++) {
        var c = cells[i], v = S.val[i];
        if (v) counts[v] = (counts[v] || 0) + 1;
        c.className = c.className.replace(/\s(given|user|peer|same|sel|err)\b/g, '');
        if (S.given[i]) c.classList.add('given'); else if (v) c.classList.add('user');
        if (v && v !== S.sol[i]) c.classList.add('err');
        if (sel >= 0 && PEERS[sel].indexOf(i) >= 0) c.classList.add('peer');
        if (sv && v === sv) c.classList.add('same');
        if (i === sel) c.classList.add('sel');
        if (v) c.textContent = v;
        else if (S.notes[i]) c.innerHTML = '<div class="notes">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (d) { return '<span>' + (S.notes[i] & (1 << d) ? d : '') + '</span>'; }).join('') + '</div>';
        else c.textContent = '';
      }
      Array.prototype.forEach.call(pad.children, function (b) {
        var d = +b.dataset.d, left = 9 - (counts[d] || 0);
        b.querySelector('.left').textContent = left > 0 ? left : '';
        b.classList.toggle('used', left <= 0);
      });
      el.querySelector('#sdMis').textContent = mistakes;
    }
    function input(d) {
      if (done || sel < 0 || S.given[sel]) return;
      if (notesMode && d) { if (!S.val[sel]) S.notes[sel] ^= 1 << d; render(); return; }
      S.val[sel] = d; S.notes[sel] = 0;
      if (d && d !== S.sol[sel]) { mistakes++; grid.classList.remove('shake'); void grid.offsetWidth; grid.classList.add('shake'); }
      if (d && d === S.sol[sel]) PEERS[sel].forEach(function (p) { S.notes[p] &= ~(1 << d); });
      render(); checkWin(); report();
    }
    function checkWin() {
      for (var i = 0; i < 81; i++) if (S.val[i] !== S.sol[i]) return;
      done = true; clearInterval(timer);
      cells.forEach(function (c, i) { setTimeout(function () { c.classList.add('flash'); }, (Math.floor(i / 9) + i % 9) * 30); });
      if (online) { msg.className = 'game-msg win'; msg.textContent = '🎉 Solved in ' + fmt(secs) + ' with ' + mistakes + ' mistake' + (mistakes === 1 ? '' : 's') + '!'; return; }
      var rec = hints === 0 && best('sudoku-' + level, secs, true);
      msg.className = 'game-msg win';
      msg.textContent = '🎉 Solved in ' + fmt(secs) + ' with ' + mistakes + ' mistake' + (mistakes === 1 ? '' : 's') + (hints ? ' and ' + hints + ' hint' + (hints > 1 ? 's' : '') : '') + (rec ? ' — new best!' : '');
      if (rec) el.querySelector('#sdBest').textContent = fmt(secs);
    }
    grid.addEventListener('click', function (e) { var c = e.target.closest('.cell'); if (!c) return; sel = +c.dataset.i; grid.focus({ preventScroll: true }); render(); });
    pad.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) input(+b.dataset.d); });
    grid.addEventListener('keydown', function (e) {
      if (!S) return;
      var k = e.key;
      if (/^[1-9]$/.test(k)) { input(+k); e.preventDefault(); }
      else if (k === 'Backspace' || k === 'Delete' || k === '0') { input(0); e.preventDefault(); }
      else if (k === 'n' || k === 'N') { toggleNotes(); }
      else if (k.indexOf('Arrow') === 0) {
        e.preventDefault(); if (sel < 0) sel = 0;
        var r = Math.floor(sel / 9), c = sel % 9;
        if (k === 'ArrowUp') r = (r + 8) % 9; if (k === 'ArrowDown') r = (r + 1) % 9; if (k === 'ArrowLeft') c = (c + 8) % 9; if (k === 'ArrowRight') c = (c + 1) % 9;
        sel = r * 9 + c; render();
      }
    });
    function toggleNotes() { notesMode = !notesMode; el.querySelector('#sdNotes').classList.toggle('toggle-on', notesMode); }
    el.querySelector('#sdNotes').addEventListener('click', toggleNotes);
    el.querySelector('#sdErase').addEventListener('click', function () { input(0); });
    el.querySelector('#sdHint').addEventListener('click', function () {
      if (done || !S || online) return;
      var target = sel >= 0 && !S.given[sel] && S.val[sel] !== S.sol[sel] ? sel : -1;
      if (target < 0) { var opts = []; for (var i = 0; i < 81; i++) if (S.val[i] !== S.sol[i]) opts.push(i); if (!opts.length) return; target = opts[Math.floor(Math.random() * opts.length)]; }
      hints++; sel = target; S.val[target] = S.sol[target]; S.notes[target] = 0; render(); checkWin();
    });
    el.querySelector('#sdNew').addEventListener('click', newGame);
    bindSeg(el.querySelector('#sdLvl'), function (v) { level = v; store('sudoku-level', v); newGame(); });
    var net = setupOnline(el, {
      key: 'sdk', title: 'Sudoku', min: 2, max: 4, rules: RULES, againLabel: 'New puzzle', emojis: ['🔥', '😱', '🤯', '👏', '😎', '🐢', '⚡', '🙏'],
      blurb: 'Everyone gets the same puzzle at the same moment. First to solve it wins.',
      startData: function () { var g = makeSudoku(LEVELS[level][1]); return { puz: g.puz, sol: g.sol, level: level }; },
      onStart: function (list, x) { online = true; race.begin(list); load({ puz: x.puz, sol: x.sol }); msg.textContent = LEVELS[x.level] ? LEVELS[x.level][0] + ' puzzle — go!' : 'Go!'; },
      onData: function (from, d) { race.onData(from, d); },
      onState: function (d) { race.onState(d); },
      onGone: function (id) { race.gone(id); },
      onSolo: newGame
    });
    if (net) { race = makeRace(net); net.checkInvite(); }
    newGame();
    return function () { clearInterval(timer); if (net) net.destroy(); };
  }

  /* =====================================================================
     SNAKES & LADDERS
     ===================================================================== */
  function snakes(el) {
    var LADDERS = { 4: 25, 13: 46, 33: 49, 42: 63, 50: 69, 62: 81, 74: 91 };
    var SNAKES = { 27: 5, 40: 3, 43: 18, 54: 31, 66: 45, 76: 58, 87: 24, 89: 53, 93: 68, 95: 75, 99: 41 };
    var TOKEN_COLORS = ['#e0245e', '#2f80ed', '#f2a93b', '#2fb380'];
    var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
    var MAX = 4, MIN = 2;
    var cfg;
    try { cfg = JSON.parse(store('sl-players')); } catch (e) { cfg = null; }
    if (!Array.isArray(cfg) || cfg.length < MIN || cfg.length > MAX) cfg = [{ name: 'You', cpu: false }, { name: 'Computer', cpu: true }];
    var players, turn, sixes = 0, busy, over, alive = true, cpuTimer = null, confettiStop = null;
    var online = null; // { me: peerId, isHost: bool } while an online game is running

    el.innerHTML = head('Snakes &amp; Ladders', 'Up to 4 players — click a name to rename, 👤/🤖 to switch human or computer. Land on someone to send them home! Exact roll for 100; a 6 rolls again, but three 6s in a row sends you home.',
      seg('slView', [['local', 'This device'], ['online', '🌐 Online']], 'local') + '<button class="btn btn-ghost btn-sm" id="slNew">Restart</button>') +
      '<div class="sl-lobby hidden" id="slLobby"></div>' +
      '<div class="sl-wrap" id="slWrap"><div class="sl-board"><canvas id="slCv"></canvas></div><div class="sl-side">' +
      '<div class="dice" id="slDice" role="img" aria-label="Dice">' + '<i></i>'.repeat(9) + '</div>' +
      '<button class="btn btn-primary" id="slRoll" style="justify-content:center">🎲 Roll dice</button>' +
      '<div id="slPlayers" style="display:grid;gap:8px"></div>' +
      '<button class="btn btn-ghost btn-sm" id="slAdd" style="justify-content:center">+ Add player</button>' +
      '<div class="game-msg" id="slMsg" style="margin-top:0"></div><div class="sl-log" id="slLog"></div></div></div>' +
      '<div class="sl-chat hidden" id="slChat"><div class="sl-emojis" id="slEmojis">' + ['😂', '🔥', '🐍', '🪜', '😱', '👏', '😎', '🙏'].map(function (e) { return '<button type="button" data-e="' + e + '" aria-label="Send ' + e + '">' + e + '</button>'; }).join('') + '</div>' +
      '<div class="sl-msgs" id="slMsgs" aria-live="polite"></div><form class="sl-chat-form" id="slChatForm" autocomplete="off"><input id="slChatIn" maxlength="200" placeholder="Say something…" aria-label="Chat message"><button class="btn btn-primary btn-sm" type="submit">Send</button></form></div>' +
      '<div class="sl-win hidden" id="slWin" role="dialog" aria-modal="true" aria-labelledby="slWinTitle"><canvas id="slConfetti"></canvas>' +
      '<div class="sl-win-card"><div class="sl-trophy">🏆</div><h3 id="slWinTitle"></h3><p id="slWinSub"></p>' +
      '<div class="game-row" style="justify-content:center"><button class="btn btn-primary" id="slAgain">🔁 Play again</button><button class="btn btn-ghost" id="slClose">View board</button></div></div></div>';
    var cv = el.querySelector('#slCv'), ctx = cv.getContext('2d'), dice = el.querySelector('#slDice'), rollBtn = el.querySelector('#slRoll');
    var msg = el.querySelector('#slMsg'), log = el.querySelector('#slLog'), list = el.querySelector('#slPlayers'), addBtn = el.querySelector('#slAdd');
    var winEl = el.querySelector('#slWin'), W = 0;

    function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function save() { store('sl-players', JSON.stringify(cfg)); }
    function cellXY(n) {
      if (n < 1) return { x: -0.3, y: 9.5 };
      var r = Math.floor((n - 1) / 10), c = (n - 1) % 10; if (r % 2) c = 9 - c;
      return { x: c + 0.5, y: 9 - r + 0.5 };
    }
    function started() { return players && players.some(function (p) { return p.pos > 0; }) && !over; }

    function reset() {
      hideWin();
      players = cfg.map(function (c, i) { return { name: c.name, cpu: c.cpu, color: TOKEN_COLORS[i], pos: 0, x: .2 + i * .2, y: 9.82 }; });
      turn = 0; sixes = 0; busy = false; over = false; log.innerHTML = ''; msg.textContent = ''; msg.className = 'game-msg';
      clearTimeout(cpuTimer); showDice(1); buildRows(); size();
      maybeCpu();
    }
    function buildRows() {
      el.querySelector('#slNew').classList.toggle('hidden', !!online);
      if (online) {
        list.innerHTML = players.map(function (p, i) {
          return '<div class="player-row' + (p.gone ? ' gone' : '') + '" data-i="' + i + '"><span class="token" style="background:' + p.color + '"></span>' +
            '<span class="pname-ro">' + esc(p.name) + (p.id === online.me ? ' <small>(you)</small>' : '') + (p.gone ? ' <small>left</small>' : '') + '</span>' +
            '<b class="ppos" style="font-family:var(--mono)">—</b></div>';
        }).join('');
        addBtn.classList.add('hidden'); updateRows(); return;
      }
      list.innerHTML = players.map(function (p, i) {
        return '<div class="player-row" data-i="' + i + '"><span class="token" style="background:' + p.color + '"></span>' +
          '<input class="pname" maxlength="16" aria-label="Player ' + (i + 1) + ' name" value="' + esc(p.name) + '">' +
          '<b class="ppos" style="font-family:var(--mono)">—</b>' +
          '<button class="ptype" title="Switch human / computer" aria-label="Switch ' + esc(p.name) + ' between human and computer">' + (p.cpu ? '🤖' : '👤') + '</button>' +
          (players.length > MIN ? '<button class="pdel" title="Remove player" aria-label="Remove ' + esc(p.name) + '">✕</button>' : '') + '</div>';
      }).join('');
      addBtn.classList.toggle('hidden', players.length >= MAX);
      updateRows();
    }
    function updateRows() {
      Array.prototype.forEach.call(list.children, function (row, i) {
        var p = players[i];
        row.classList.toggle('turn', i === turn && !over);
        row.querySelector('.ppos').textContent = p.pos || '—';
      });
      if (online) {
        var mine = players[turn].id === online.me;
        rollBtn.disabled = busy || over || !mine || rollPending;
        rollBtn.innerHTML = over ? '🏁 Game over' : mine ? '🎲 Your turn — Roll!' : '⏳ ' + esc(players[turn].name) + '’s turn';
      } else {
        rollBtn.disabled = busy || over || players[turn].cpu;
        rollBtn.innerHTML = over ? '🏁 Game over' : players[turn].cpu ? '🤖 ' + esc(players[turn].name) + ' is rolling…' : '🎲 Roll — ' + esc(players[turn].name);
      }
      rollBtn.style.opacity = rollBtn.disabled ? .5 : 1;
    }
    function confirmRestart() { return !started() || window.confirm('This restarts the current game. Continue?'); }

    list.addEventListener('input', function (e) {
      if (!e.target.classList.contains('pname')) return;
      var i = +e.target.closest('.player-row').dataset.i, v = e.target.value.trim() || ('Player ' + (i + 1));
      players[i].name = v; cfg[i].name = v; save(); updateRows();
    });
    list.addEventListener('blur', function (e) { if (e.target.classList && e.target.classList.contains('pname') && !e.target.value.trim()) e.target.value = players[+e.target.closest('.player-row').dataset.i].name; }, true);
    list.addEventListener('keydown', function (e) { if (e.target.classList.contains('pname') && e.key === 'Enter') e.target.blur(); });
    list.addEventListener('click', function (e) {
      var row = e.target.closest('.player-row'); if (!row) return; var i = +row.dataset.i;
      if (e.target.closest('.ptype')) {
        cfg[i].cpu = !cfg[i].cpu; players[i].cpu = cfg[i].cpu; save();
        e.target.closest('.ptype').textContent = cfg[i].cpu ? '🤖' : '👤';
        var auto = cfg[i].cpu ? /^(you|player \d)$/i.test(cfg[i].name) : /^computer( \d)?$/i.test(cfg[i].name);
        if (auto) { cfg[i].name = players[i].name = cfg[i].cpu ? 'Computer' + (players.filter(function (q) { return q.cpu; }).length > 1 ? ' ' + (i + 1) : '') : 'Player ' + (i + 1); row.querySelector('.pname').value = cfg[i].name; save(); }
        updateRows(); maybeCpu();
      } else if (e.target.closest('.pdel')) {
        if (!confirmRestart()) return;
        cfg.splice(i, 1); save(); reset();
      }
    });
    addBtn.addEventListener('click', function () {
      if (cfg.length >= MAX || !confirmRestart()) return;
      cfg.push({ name: 'Player ' + (cfg.length + 1), cpu: false }); save(); reset();
      var inputs = list.querySelectorAll('.pname'); var last = inputs[inputs.length - 1]; last.focus(); last.select();
    });

    function addLog(t) { log.insertAdjacentHTML('afterbegin', '<div>' + t + '</div>'); }
    function showDice(n) { Array.prototype.forEach.call(dice.children, function (p, i) { p.classList.toggle('on', PIPS[n].indexOf(i) >= 0); }); dice.setAttribute('aria-label', 'Dice shows ' + n); }
    var bg = null, snakeMeta = [], DPR = 1, reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function size() {
      DPR = Math.min(window.devicePixelRatio || 1, 2); W = cv.parentNode.clientWidth;
      cv.width = W * DPR; cv.height = W * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); bg = null; draw();
    }
    function onTheme() { bg = null; draw(); }
    var OFFS = { 1: [[0, 0]], 2: [[-.14, 0], [.14, 0]], 3: [[-.14, -.12], [.14, -.12], [0, .13]], 4: [[-.14, -.13], [.14, -.13], [-.14, .13], [.14, .13]] };

    // Toxic palettes: body, dark bands/outline, bright spots, glow
    var VENOM = [
      { body: '#5be31f', dark: '#103d05', spot: '#d8ff3a', glow: '#8cff00' },
      { body: '#a43dff', dark: '#2a0650', spot: '#ff5cf0', glow: '#c04dff' },
      { body: '#ffcf0a', dark: '#1a1406', spot: '#ff4a1a', glow: '#ffd60a' },
      { body: '#ff3d3d', dark: '#3a0508', spot: '#ffb000', glow: '#ff2a4f' },
      { body: '#12e0b0', dark: '#03352c', spot: '#c6ff4a', glow: '#00ffc8' },
      { body: '#ff6a1a', dark: '#2e0f02', spot: '#ffe14a', glow: '#ff7a1a' }
    ];

    function snakePath(x1, y1, x2, y2, s, seed) {
      var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy), nx = -dy / len, ny = dx / len;
      var waves = Math.max(1.2, len / (s * 1.7)), amp = s * .32 * (seed % 2 ? 1 : -1), N = Math.max(30, Math.round(len / (s * .12))), pts = [];
      for (var i = 0; i <= N; i++) {
        var t = i / N, env = Math.pow(Math.sin(Math.PI * Math.min(t, .97)), .7), o = amp * Math.sin(t * Math.PI * waves) * env;
        pts.push({ x: x1 + dx * t + nx * o, y: y1 + dy * t + ny * o, t: t });
      }
      for (var j = 0; j <= N; j++) {
        var a = pts[Math.max(0, j - 1)], b = pts[Math.min(N, j + 1)], tx = b.x - a.x, ty = b.y - a.y, tl = Math.sqrt(tx * tx + ty * ty) || 1;
        pts[j].nx = -ty / tl; pts[j].ny = tx / tl;
        var t2 = pts[j].t; pts[j].w = s * (.04 + .16 * Math.pow(1 - t2, .85) + .04 * Math.sin(Math.PI * t2));
      }
      return pts;
    }
    function bodyOutline(g, pts) {
      g.beginPath();
      pts.forEach(function (p, i) { var x = p.x + p.nx * p.w / 2, y = p.y + p.ny * p.w / 2; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      var last = pts[pts.length - 1], prev = pts[pts.length - 2];
      g.lineTo(last.x + (last.x - prev.x) * 1.5, last.y + (last.y - prev.y) * 1.5); // pointed tail
      for (var i = pts.length - 1; i >= 0; i--) { var p = pts[i]; g.lineTo(p.x - p.nx * p.w / 2, p.y - p.ny * p.w / 2); }
      g.closePath();
    }
    function drawSnake(g, x1, y1, x2, y2, s, idx) {
      var c = VENOM[idx % VENOM.length], pts = snakePath(x1, y1, x2, y2, s, idx);
      // body with toxic glow
      g.save(); g.shadowColor = c.glow; g.shadowBlur = s * .35; bodyOutline(g, pts); g.fillStyle = c.body; g.fill(); g.restore();
      g.save(); bodyOutline(g, pts); g.clip();
      // dark cross bands
      g.strokeStyle = c.dark; g.globalAlpha = .75;
      for (var i = 3; i < pts.length - 2; i += 4) { var p = pts[i]; g.lineWidth = p.w * .38; g.beginPath(); g.moveTo(p.x + p.nx * p.w, p.y + p.ny * p.w); g.lineTo(p.x - p.nx * p.w, p.y - p.ny * p.w); g.stroke(); }
      // bright venom spots between bands
      g.globalAlpha = 1; g.fillStyle = c.spot;
      for (var k = 5; k < pts.length - 3; k += 4) { var q = pts[k]; g.beginPath(); g.arc(q.x, q.y, q.w * .17, 0, 6.283); g.fill(); }
      // glossy spine highlight
      g.globalAlpha = .35; g.strokeStyle = '#fff'; g.lineWidth = s * .025; g.lineCap = 'round'; g.beginPath();
      pts.forEach(function (p, i) { var x = p.x + p.nx * p.w * .22, y = p.y + p.ny * p.w * .22; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
      g.restore();
      g.lineWidth = Math.max(1, s * .018); g.strokeStyle = c.dark; bodyOutline(g, pts); g.stroke();

      // viper head pointing away from the body
      var h0 = pts[0], h1 = pts[2], ang = Math.atan2(h0.y - h1.y, h0.x - h1.x);
      var L = s * .56, hw = s * .26, nw = s * .1;
      g.save(); g.translate(h0.x - Math.cos(ang) * L * .15, h0.y - Math.sin(ang) * L * .15); g.rotate(ang);
      function headPath() {
        g.beginPath(); g.moveTo(-L * .12, -nw);
        g.bezierCurveTo(L * .1, -nw, L * .2, -hw * 1.05, L * .45, -hw);
        g.bezierCurveTo(L * .75, -hw * .9, L * .95, -hw * .5, L * 1.02, -hw * .12);
        g.quadraticCurveTo(L * 1.07, 0, L * 1.02, hw * .12);
        g.bezierCurveTo(L * .95, hw * .5, L * .75, hw * .9, L * .45, hw);
        g.bezierCurveTo(L * .2, hw * 1.05, L * .1, nw, -L * .12, nw); g.closePath();
      }
      g.save(); g.shadowColor = c.glow; g.shadowBlur = s * .3; headPath();
      var grad = g.createLinearGradient(0, -hw, 0, hw); grad.addColorStop(0, c.body); grad.addColorStop(.5, c.spot); grad.addColorStop(1, c.body);
      g.fillStyle = grad; g.fill(); g.restore();
      // dark V marking & skull-ish crown
      g.save(); headPath(); g.clip(); g.fillStyle = c.dark; g.globalAlpha = .85;
      g.beginPath(); g.moveTo(-L * .1, -nw * .9); g.lineTo(L * .62, 0); g.lineTo(-L * .1, nw * .9); g.lineTo(L * .05, 0); g.closePath(); g.fill();
      g.restore();
      g.lineWidth = Math.max(1, s * .018); g.strokeStyle = c.dark; headPath(); g.stroke();
      // angry brows
      g.strokeStyle = c.dark; g.lineWidth = s * .03; g.lineCap = 'round';
      [-1, 1].forEach(function (side) {
        g.beginPath(); g.moveTo(L * .34, side * hw * .92); g.lineTo(L * .72, side * hw * .42); g.stroke();
        // glowing slit eyes
        g.save(); g.shadowColor = '#f6ff00'; g.shadowBlur = s * .15; g.fillStyle = '#f6ff00';
        g.beginPath(); g.ellipse(L * .55, side * hw * .55, hw * .27, hw * .2, side * -.35, 0, 6.283); g.fill(); g.restore();
        g.fillStyle = '#000'; g.beginPath(); g.ellipse(L * .56, side * hw * .55, hw * .22, hw * .05, side * -.35, 0, 6.283); g.fill();
        g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(L * .5, side * hw * .5, hw * .05, 0, 6.283); g.fill();
        // nostrils
        g.fillStyle = c.dark; g.beginPath(); g.arc(L * .92, side * hw * .2, s * .015, 0, 6.283); g.fill();
      });
      g.restore();
      var tipX = h0.x - Math.cos(ang) * L * .15 + Math.cos(ang) * L * 1.05, tipY = h0.y - Math.sin(ang) * L * .15 + Math.sin(ang) * L * 1.05;
      return { x: tipX, y: tipY, ang: ang, glow: c.glow, idx: idx };
    }
    function buildBg() {
      bg = document.createElement('canvas'); bg.width = W * DPR; bg.height = W * DPR;
      var g = bg.getContext('2d'); g.setTransform(DPR, 0, 0, DPR, 0, 0);
      var s = W / 10, a = cssVar('--bg-soft'), b = cssVar('--bg-elev'), t = cssVar('--text-faint'), acc = cssVar('--accent');
      for (var n = 1; n <= 100; n++) {
        var p = cellXY(n), x = (p.x - .5) * s, y = (p.y - .5) * s;
        g.fillStyle = ((Math.floor(p.x) + Math.floor(p.y)) % 2) ? a : b; g.fillRect(x, y, s, s);
        g.fillStyle = n === 100 ? acc : t; g.font = (n === 100 ? '700 ' : '500 ') + Math.round(s * .22) + 'px Inter, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
        g.fillText(n === 100 ? '🏁 100' : n, x + s * .08, y + s * .07);
      }
      Object.keys(LADDERS).forEach(function (k) {
        var p1 = cellXY(+k), p2 = cellXY(LADDERS[k]), x1 = p1.x * s, y1 = p1.y * s, x2 = p2.x * s, y2 = p2.y * s;
        var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy), nx = -dy / len * s * .16, ny = dx / len * s * .16;
        g.lineCap = 'round'; g.strokeStyle = '#b07a2a'; g.lineWidth = s * .07;
        g.beginPath(); g.moveTo(x1 + nx, y1 + ny); g.lineTo(x2 + nx, y2 + ny); g.moveTo(x1 - nx, y1 - ny); g.lineTo(x2 - nx, y2 - ny); g.stroke();
        g.lineWidth = s * .05; g.strokeStyle = '#d9a24a';
        var rungs = Math.max(2, Math.round(len / (s * .38)));
        for (var i = 1; i < rungs; i++) { var f = i / rungs, cx = x1 + dx * f, cy = y1 + dy * f; g.beginPath(); g.moveTo(cx + nx, cy + ny); g.lineTo(cx - nx, cy - ny); g.stroke(); }
      });
      snakeMeta = Object.keys(SNAKES).map(function (k, idx) {
        var p1 = cellXY(+k), p2 = cellXY(SNAKES[k]);
        return drawSnake(g, p1.x * s, p1.y * s, p2.x * s, p2.y * s, s, idx);
      });
    }
    // Flicking forked tongues + dripping venom (drawn every frame on top of the cached board)
    function drawTongues(now) {
      var s = W / 10;
      snakeMeta.forEach(function (m) {
        var cyc = 2.6, u = ((now / 1000 + m.idx * .53) % cyc), f = reduceMotion ? .6 : (u < .55 ? Math.sin(Math.PI * u / .55) : 0);
        if (f > .02) {
          var len = s * .38 * f, wig = reduceMotion ? 0 : Math.sin(now / 28 + m.idx) * s * .025 * f;
          ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.ang);
          ctx.strokeStyle = '#ff1744'; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1.2, s * .028);
          ctx.shadowColor = '#ff1744'; ctx.shadowBlur = s * .08;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * .4, wig, len * .72, -wig * .5);
          ctx.lineTo(len, -s * .07 * f + wig * .3); ctx.moveTo(len * .72, -wig * .5); ctx.lineTo(len, s * .07 * f + wig * .3); ctx.stroke();
          ctx.restore();
        }
        if (!reduceMotion) {
          var dc = 3.4, du = ((now / 1000 + m.idx * 1.17) % dc) / dc;
          if (du < .6) {
            var k = du / .6, gx = m.x - Math.cos(m.ang) * s * .08, gy = m.y - Math.sin(m.ang) * s * .08 + k * k * s * .45, r = s * (.025 + .02 * Math.min(1, k * 3));
            ctx.save(); ctx.globalAlpha = 1 - k; ctx.fillStyle = m.glow; ctx.shadowColor = m.glow; ctx.shadowBlur = s * .15;
            ctx.beginPath(); ctx.moveTo(gx, gy - r * 2); ctx.quadraticCurveTo(gx + r, gy - r * .3, gx, gy + r); ctx.quadraticCurveTo(gx - r, gy - r * .3, gx, gy - r * 2); ctx.fill();
            ctx.restore();
          }
        }
      });
    }
    function draw() {
      if (!W) return;
      var s = W / 10;
      if (!bg) buildBg();
      ctx.clearRect(0, 0, W, W);
      ctx.drawImage(bg, 0, 0, W, W);
      drawTongues(performance.now());
      // tokens: spread players sharing a square
      var groups = {};
      players.forEach(function (p, i) { if (p.pos > 0 && !p.homing) (groups[p.pos] = groups[p.pos] || []).push(i); });
      players.forEach(function (p, i) {
        var x, y, r = s * .2;
        if (p.homing) { x = p.x * s; y = p.y * s; r = s * (.1 + .08 * Math.min(1, p.homing)); ctx.globalAlpha = 1; }
        else if (p.pos === 0) { x = (.2 + i * .2) * s; y = 9.82 * s; r = s * .1; ctx.globalAlpha = .7; }
        else {
          var g = groups[p.pos], k = g.indexOf(i), o = OFFS[g.length][k];
          if (g.length > 1) r = s * .15;
          x = (p.x + o[0]) * s; y = (p.y + o[1]) * s; ctx.globalAlpha = 1;
        }
        ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
        ctx.shadowColor = 'transparent'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        if (i === turn && !over && p.pos > 0) { ctx.strokeStyle = p.color; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 6.283); ctx.stroke(); }
        ctx.globalAlpha = 1;
      });
    }
    function tween(p, to, ms, hop) {
      var fx = p.x, fy = p.y, t = typeof to === 'number' ? cellXY(to) : to, start = performance.now();
      if (hop == null) hop = ms < 300 ? .25 : 0;
      // Background tabs pause animation frames; jump straight to the end so online games never stall
      if (document.hidden) { p.x = t.x; p.y = t.y; return Promise.resolve(); }
      return new Promise(function (resolve) {
        var finished = false, res = function () { if (!finished) { finished = true; resolve(); } };
        setTimeout(function () { if (!finished) { p.x = t.x; p.y = t.y; draw(); res(); } }, ms + 250);
        (function step(now) {
          if (finished) return;
          if (!alive) return res();
          var k = Math.min((now - start) / ms, 1), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          p.x = fx + (t.x - fx) * e; p.y = fy + (t.y - fy) * e - Math.sin(k * Math.PI) * hop;
          draw();
          if (k < 1 && !document.hidden) requestAnimationFrame(step); else { p.x = t.x; p.y = t.y; draw(); res(); }
        })(start);
      });
    }
    // Walk a token backwards square by square, then hop into its home slot
    async function sendHome(p) {
      var i = players.indexOf(p), from = p.pos;
      if (from <= 0) return;
      p.homing = 1;
      var dt = Math.max(40, Math.min(110, 1500 / from));
      for (var c = from - 1; c >= 1; c--) {
        p.homing = c / from;
        await tween(p, c, dt, .18);
        if (!alive) return;
      }
      p.homing = 0.01;
      await tween(p, { x: .2 + i * .2, y: 9.82 }, 320, .6);
      p.homing = 0; p.pos = 0; draw();
    }
    function maybeCpu() { clearTimeout(cpuTimer); if (online) return; if (!over && !busy && players[turn].cpu) cpuTimer = setTimeout(roll, 750); }

    /* ---- win overlay + confetti ---- */
    function showWin(p) {
      el.querySelector('#slWinTitle').textContent = p.name + ' reached the finish line!!';
      el.querySelector('#slWinSub').textContent = online ? (p.id === online.me ? 'That’s you — winner! 🎉' : 'First to square 100. Rematch?') : p.cpu ? 'The computer got to 100 first. Rematch?' : 'First to square 100 — winner! 🎉';
      var again = el.querySelector('#slAgain');
      again.disabled = !!online && !online.isHost;
      again.textContent = online && !online.isHost ? '⏳ Waiting for host…' : '🔁 Play again';
      winEl.classList.remove('hidden');
      confettiStop = confetti(el.querySelector('#slConfetti'), p.color);
      setTimeout(function () {
        var card = el.querySelector('.sl-win-card'), r = card.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.querySelector('#slAgain').focus({ preventScroll: true });
      }, 50);
    }
    function hideWin() { winEl.classList.add('hidden'); if (confettiStop) { confettiStop(); confettiStop = null; } }
    function confetti(c, main) {
      var cx = c.getContext('2d'), dpr = Math.min(window.devicePixelRatio || 1, 2), w = c.clientWidth, hgt = c.clientHeight, run = true, parts = [];
      c.width = w * dpr; c.height = hgt * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var cols = [main, '#e0245e', '#6d4aff', '#f2a93b', '#2fb380', '#2f80ed', '#ffd400'];
      function burst(n, fromX) {
        for (var i = 0; i < n; i++) parts.push({
          x: fromX == null ? Math.random() * w : fromX, y: fromX == null ? -20 - Math.random() * hgt * .5 : hgt * .9,
          vx: fromX == null ? (Math.random() - .5) * 2 : (fromX < w / 2 ? 1 : -1) * (2 + Math.random() * 6), vy: fromX == null ? 1 + Math.random() * 3 : -(7 + Math.random() * 7),
          w: 5 + Math.random() * 6, h: 8 + Math.random() * 8, rot: Math.random() * 6.28, vr: (Math.random() - .5) * .3,
          col: cols[Math.floor(Math.random() * cols.length)], round: Math.random() < .25
        });
      }
      burst(90, 0); burst(90, w); burst(120);
      var refill = setInterval(function () { if (parts.length < 260) burst(25); }, 700);
      (function frame() {
        if (!run) return;
        cx.clearRect(0, 0, w, hgt);
        for (var i = parts.length - 1; i >= 0; i--) {
          var q = parts[i]; q.vy += .12; q.vx *= .99; q.x += q.vx; q.y += Math.min(q.vy, 5); q.rot += q.vr;
          if (q.y > hgt + 20) { parts.splice(i, 1); continue; }
          cx.save(); cx.translate(q.x, q.y); cx.rotate(q.rot); cx.fillStyle = q.col;
          if (q.round) { cx.beginPath(); cx.arc(0, 0, q.w / 2, 0, 6.283); cx.fill(); } else cx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h * Math.abs(Math.cos(q.rot * 2)) + 2);
          cx.restore();
        }
        requestAnimationFrame(frame);
      })();
      return function () { run = false; clearInterval(refill); cx.clearRect(0, 0, w, hgt); };
    }
    el.querySelector('#slAgain').addEventListener('click', function () { if (online) { if (online.isHost) hostStart(); } else reset(); });
    el.querySelector('#slClose').addEventListener('click', hideWin);
    winEl.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideWin(); });

    function nextTurn() {
      var k = players.length, guard = 0;
      do { turn = (turn + 1) % k; } while (players[turn].gone && ++guard < k);
    }
    function roll() { if (busy || over || online) return; doRoll(1 + Math.floor(Math.random() * 6)); }
    // Plays out one roll of value n. Deterministic given the state, so every device stays in sync.
    async function doRoll(n) {
      if (over) return;
      rollPending = false; busy = true; updateRows();
      var p = players[turn];
      dice.classList.remove('roll'); void dice.offsetWidth; dice.classList.add('roll');
      for (var i = 0; i < 6 && !document.hidden; i++) { showDice(1 + Math.floor(Math.random() * 6)); await new Promise(function (r) { setTimeout(r, 70); }); }
      showDice(n);
      if (!alive) return;
      sixes = n === 6 ? sixes + 1 : 0;
      // Three 6s in a row: no move, back to home, turn passes
      if (sixes === 3) {
        sixes = 0;
        addLog('🎲🎲🎲 ' + esc(p.name) + ' rolled three 6s in a row — back to home!');
        msg.className = 'game-msg lose'; msg.textContent = '😬 Three 6s! ' + p.name + ' goes back home.';
        await sendHome(p);
        if (!alive) return;
        nextTurn();
        busy = false; updateRows(); draw(); maybeCpu();
        return;
      }
      if (p.pos + n > 100) { addLog(esc(p.name) + ' rolled ' + n + ' — needs exactly ' + (100 - p.pos)); }
      else {
        for (var s = 1; s <= n; s++) { p.pos++; await tween(p, p.pos, 170); if (!alive) return; }
        addLog(esc(p.name) + ' rolled ' + n + ' → ' + p.pos);
        if (LADDERS[p.pos]) { var up = LADDERS[p.pos]; addLog('🪜 Ladder! ' + p.pos + ' → ' + up); p.pos = up; await tween(p, up, 650); }
        else if (SNAKES[p.pos]) { var dn = SNAKES[p.pos]; addLog('🐍 Snake! ' + p.pos + ' → ' + dn); p.pos = dn; await tween(p, dn, 750); }
        if (!alive) return;
        // Capture: everyone else on the landing square goes back home
        if (p.pos !== 100) {
          var hit = players.filter(function (o) { return o !== p && o.pos === p.pos; });
          if (hit.length) {
            var names = hit.map(function (o) { return o.name; }).join(' & ');
            addLog('💥 ' + esc(p.name) + ' knocked ' + esc(names) + ' back home from ' + p.pos + '!');
            msg.className = 'game-msg win'; msg.textContent = '💥 ' + names + ' sent back home!';
            await Promise.all(hit.map(sendHome));
            if (!alive) return;
          }
        }
        if (p.pos === 100) {
          over = true; busy = false; updateRows(); draw();
          msg.className = 'game-msg win'; msg.textContent = '🏆 ' + p.name + ' reached the finish line!!';
          addLog('🏆 ' + esc(p.name) + ' reached the finish line!!');
          showWin(p);
          return;
        }
      }
      if (n !== 6) nextTurn();
      else addLog(esc(p.name) + ' rolled a 6 — roll again!' + (sixes === 2 ? ' (careful: a third 6 sends you home)' : ''));
      busy = false; updateRows(); draw();
      maybeCpu();
    }
    rollBtn.addEventListener('click', function () { if (online) netRoll(); else roll(); });
    el.querySelector('#slNew').addEventListener('click', function () { if (confirmRestart()) reset(); });
    /* ---------------- Online multiplayer (PeerJS, host-authoritative) ---------------- */
    var lobbyEl = el.querySelector('#slLobby'), wrapEl = el.querySelector('#slWrap'), chatEl = el.querySelector('#slChat');
    var msgsEl = el.querySelector('#slMsgs'), chatIn = el.querySelector('#slChatIn');
    var PREFIX = 'stm-snl-', ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var net = { peer: null, host: null, conns: {}, code: '', isHost: false, me: '', lobby: [], phase: 'idle', status: '', joinCode: '', seen: {}, seenHost: 0 };
    var HB_MS = 3000, HB_TIMEOUT = 20000, hbTimer = null;
    var rollPending = false, queue = Promise.resolve(), lastSend = 0;
    var profile = { name: store('sl-online-name') || '', color: +(store('sl-online-color') || 0) % TOKEN_COLORS.length };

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
    function genCode() { var c = ''; for (var i = 0; i < 5; i++) c += ALPH[Math.floor(Math.random() * ALPH.length)]; return c; }
    function joinLink(code) { return location.origin + location.pathname + '#play=' + code; }
    function enqueue(fn) { queue = queue.then(fn).catch(function (e) { console.error(e); }); }
    function cleanName(n) { return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 16); }

    function setView(v) {
      Array.prototype.forEach.call(el.querySelectorAll('#slView button'), function (b) { b.classList.toggle('on', b.dataset.v === v); });
      var showLobby = v === 'online' && net.phase !== 'game';
      el.querySelector('#slNew').classList.toggle('hidden', v === 'online');
      el.querySelector('.game-head p').textContent = v === 'online' ? 'Create a room, share the code, and play from different phones or computers. Land on someone to send them home! A 6 rolls again; three 6s in a row sends you home.' : 'Up to 4 players — click a name to rename, 👤/🤖 to switch human or computer. Land on someone to send them home! Exact roll for 100; a 6 rolls again, but three 6s in a row sends you home.';
      lobbyEl.classList.toggle('hidden', !showLobby);
      wrapEl.classList.toggle('hidden', showLobby);
      chatEl.classList.toggle('hidden', !(v === 'online' && net.phase !== 'idle'));
      if (v === 'online') {
        (net.phase === 'game' ? el.querySelector('.sl-side') : lobbyEl).appendChild(chatEl);
        if (net.phase !== 'game') renderLobby();
      }
      if (!showLobby) size();
    }
    Array.prototype.forEach.call(el.querySelectorAll('#slView button'), function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.v === 'local') {
          if (net.phase !== 'idle' && !window.confirm('Leave the online room?')) return;
          netLeave(); online = null; reset(); setView('local');
        } else setView('online');
      });
    });

    /* ---- lobby UI ---- */
    function swatches(taken) {
      return '<div class="sl-swatches" role="radiogroup" aria-label="Token colour">' + TOKEN_COLORS.map(function (c, i) {
        var isTaken = taken && taken.indexOf(i) >= 0 && i !== profile.color;
        return '<button type="button" role="radio" aria-checked="' + (i === profile.color) + '" data-c="' + i + '" class="sw' + (i === profile.color ? ' on' : '') + (isTaken ? ' taken' : '') + '" style="background:' + c + '"' + (isTaken ? ' disabled' : '') + ' aria-label="Colour ' + (i + 1) + '"></button>';
      }).join('') + '</div>';
    }
    function renderLobby() {
      if (net.phase === 'idle' || net.phase === 'connecting') {
        lobbyEl.innerHTML =
          '<div class="sl-lobby-card">' +
          '<h4>Play with friends on their own devices</h4><p class="sl-sub">Create a room and share the code or link. Everyone joins from their own phone or computer.</p>' +
          '<div class="field"><label for="slOnName">Your name</label><input id="slOnName" maxlength="16" placeholder="e.g. Saini" value="' + esc(profile.name) + '"></div>' +
          '<div class="field"><label>Your colour</label>' + swatches() + '</div>' +
          '<div class="sl-lobby-actions"><button class="btn btn-primary" id="slCreate"' + (net.phase === 'connecting' ? ' disabled' : '') + '>➕ Create room</button></div>' +
          '<div class="sl-or"><span>or join a room</span></div>' +
          '<form class="sl-join" id="slJoinForm"><input id="slCode" maxlength="5" placeholder="CODE" aria-label="Room code" value="' + esc(net.joinCode) + '" autocapitalize="characters" spellcheck="false"><button class="btn btn-ghost" type="submit"' + (net.phase === 'connecting' ? ' disabled' : '') + '>Join</button></form>' +
          '<p class="sl-status" id="slStatus">' + esc(net.status) + '</p></div>';
        var nameIn = lobbyEl.querySelector('#slOnName');
        nameIn.addEventListener('input', function () { profile.name = cleanName(nameIn.value); store('sl-online-name', profile.name); });
        lobbyEl.querySelector('.sl-swatches').addEventListener('click', function (e) { var b = e.target.closest('.sw'); if (!b) return; profile.color = +b.dataset.c; store('sl-online-color', String(profile.color)); renderLobby(); });
        lobbyEl.querySelector('#slCreate').addEventListener('click', function () { if (needName()) hostCreate(); });
        lobbyEl.querySelector('#slJoinForm').addEventListener('submit', function (e) {
          e.preventDefault(); var code = lobbyEl.querySelector('#slCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
          net.joinCode = code;
          if (code.length !== 5) return status('Enter the 5-character room code.');
          if (needName()) guestJoin(code);
        });
        var codeIn = lobbyEl.querySelector('#slCode');
        codeIn.addEventListener('input', function () { codeIn.value = codeIn.value.toUpperCase(); });
        return;
      }
      // in a room
      var meRow = net.lobby.filter(function (p) { return p.id === net.me; })[0] || {};
      var taken = net.lobby.map(function (p) { return p.color; });
      var allReady = net.lobby.length >= MIN && net.lobby.every(function (p) { return p.ready || p.host; });
      lobbyEl.innerHTML =
        '<div class="sl-lobby-card">' +
        '<div class="sl-room"><div><small>Room code</small><div class="sl-code">' + net.code.split('').map(function (c) { return '<span>' + c + '</span>'; }).join('') + '</div></div>' +
        '<div class="game-row"><button class="btn btn-ghost btn-sm" id="slCopy">🔗 Copy link</button>' + (navigator.share ? '<button class="btn btn-ghost btn-sm" id="slShare">📤 Share</button>' : '') + '</div></div>' +
        '<ul class="sl-roster">' + net.lobby.map(function (p) {
          return '<li><span class="token" style="background:' + TOKEN_COLORS[p.color] + '"></span><span class="nm">' + esc(p.name) + (p.id === net.me ? ' <small>(you)</small>' : '') + '</span>' +
            (p.host ? '<span class="tag host">👑 Host</span>' : p.ready ? '<span class="tag ok">✓ Ready</span>' : '<span class="tag">Not ready</span>') + '</li>';
        }).join('') + Array(Math.max(0, MAX - net.lobby.length) + 1).join('<li class="empty"><span class="token"></span><span class="nm">Waiting for player…</span></li>') + '</ul>' +
        '<div class="field"><label>Your colour</label>' + swatches(taken) + '</div>' +
        '<div class="sl-lobby-actions">' +
        (net.isHost
          ? '<button class="btn btn-primary" id="slStart"' + (allReady ? '' : ' disabled') + '>▶ Start game</button>'
          : '<button class="btn ' + (meRow.ready ? 'btn-ghost' : 'btn-primary') + '" id="slReady">' + (meRow.ready ? 'Not ready' : '✓ I’m ready') + '</button>') +
        '<button class="btn btn-ghost" id="slLeave">Leave</button></div>' +
        '<p class="sl-status">' + esc(net.isHost ? (net.lobby.length < MIN ? 'Share the code — you need at least one more player.' : allReady ? 'Everyone is ready. Start when you like!' : 'Waiting for everyone to be ready…') : (meRow.ready ? 'Waiting for the host to start…' : 'Tap “I’m ready” when you’re set.')) + '</p></div>';
      lobbyEl.appendChild(chatEl); chatEl.classList.remove('hidden');
      lobbyEl.querySelector('#slCopy').addEventListener('click', function () {
        var link = joinLink(net.code);
        if (navigator.clipboard) navigator.clipboard.writeText(link).then(function () { toast('Invite link copied'); }, function () { toast(link); }); else toast(link);
      });
      var sh = lobbyEl.querySelector('#slShare');
      if (sh) sh.addEventListener('click', function () { navigator.share({ title: 'Snakes & Ladders', text: 'Join my Snakes & Ladders room ' + net.code, url: joinLink(net.code) }).catch(function () {}); });
      lobbyEl.querySelector('.sl-swatches').addEventListener('click', function (e) {
        var b = e.target.closest('.sw'); if (!b || b.disabled) return; profile.color = +b.dataset.c; store('sl-online-color', String(profile.color));
        send({ t: 'profile', name: profile.name, color: profile.color });
      });
      var st = lobbyEl.querySelector('#slStart'); if (st) st.addEventListener('click', hostStart);
      var rd = lobbyEl.querySelector('#slReady'); if (rd) rd.addEventListener('click', function () { send({ t: 'ready', v: !meRow.ready }); });
      lobbyEl.querySelector('#slLeave').addEventListener('click', function () { netLeave(); setView('online'); });
    }
    function needName() {
      var inp = lobbyEl.querySelector('#slOnName');
      profile.name = cleanName(inp && inp.value);
      if (!profile.name) { status('Please enter your name first.'); if (inp) inp.focus(); return false; }
      store('sl-online-name', profile.name); return true;
    }
    function status(t) { net.status = t; var s = lobbyEl.querySelector('#slStatus'); if (s) s.textContent = t; }

    /* ---- chat & emojis ---- */
    function addChat(m) {
      var line = document.createElement('div'); line.className = 'sl-line' + (m.sys ? ' sys' : '');
      line.innerHTML = m.sys ? esc(m.text) : '<b style="color:' + TOKEN_COLORS[m.color] + '">' + esc(m.name) + '</b> ' + esc(m.text);
      msgsEl.appendChild(line);
      while (msgsEl.children.length > 60) msgsEl.removeChild(msgsEl.firstChild);
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }
    function floatEmoji(e) {
      var host = net.phase === 'game' ? el.querySelector('.sl-board') : lobbyEl.querySelector('.sl-lobby-card') || lobbyEl;
      var f = document.createElement('span'); f.className = 'sl-float'; f.textContent = e;
      f.style.left = (10 + Math.random() * 75) + '%';
      host.appendChild(f); setTimeout(function () { f.remove(); }, 2200);
    }
    el.querySelector('#slChatForm').addEventListener('submit', function (e) {
      e.preventDefault(); var t = chatIn.value.trim().slice(0, 200); if (!t) return;
      if (Date.now() - lastSend < 500) return; lastSend = Date.now();
      send({ t: 'chat', text: t }); chatIn.value = '';
    });
    el.querySelector('#slEmojis').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || Date.now() - lastSend < 500) return; lastSend = Date.now();
      send({ t: 'emoji', e: b.dataset.e });
    });

    /* ---- transport ---- */
    function send(m) { // from this device's player to the host (host handles its own messages directly)
      if (net.isHost) hostHandle(net.me, m);
      else if (net.host && net.host.open) net.host.send(m);
    }
    function broadcast(m) { Object.keys(net.conns).forEach(function (id) { var c = net.conns[id]; if (c.open) c.send(m); }); }
    function newPeer(id) {
      return loadPeerJs().then(function () {
        return new Promise(function (res, rej) {
          var pr = id ? new window.Peer(id, { debug: 0 }) : new window.Peer({ debug: 0 });
          var done = false;
          pr.on('open', function (pid) { done = true; res(pr); });
          pr.on('error', function (err) { if (!done) { done = true; pr.destroy(); rej(err); } else onPeerError(err); });
          setTimeout(function () { if (!done) { done = true; pr.destroy(); rej(new Error('timeout')); } }, 15000);
        });
      });
    }
    function onPeerError(err) {
      if (err && err.type === 'peer-unavailable' && !net.isHost) { status('Room not found. Check the code and try again.'); netLeave(); net.status = 'Room not found. Check the code and try again.'; renderLobby(); }
      else if (err && err.type === 'network') status('Network problem — trying to reconnect…');
    }
    function lobbyMsg() { return { t: 'lobby', code: net.code, players: net.lobby }; }

    // ----- host -----
    function hostCreate(attempt) {
      attempt = attempt || 0;
      net.phase = 'connecting'; net.status = 'Creating room…'; renderLobby();
      var code = genCode();
      newPeer(PREFIX + code).then(function (pr) {
        net.peer = pr; net.code = code; net.isHost = true; net.me = pr.id; net.phase = 'lobby'; net.status = '';
        net.lobby = [{ id: pr.id, name: profile.name, color: profile.color, ready: true, host: true }];
        pr.on('connection', hostAccept);
        pr.on('disconnected', function () { if (!pr.destroyed) pr.reconnect(); });
        msgsEl.innerHTML = ''; addChat({ sys: true, text: 'Room ' + code + ' created. Share the code or link with your friends.' });
        renderLobby();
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
      var p = net.lobby.filter(function (q) { return q.id === id; })[0];
      if (!p) return;
      if (net.phase === 'game' && players) {
        broadcast({ t: 'gone', id: id }); applyGone(id);
      } else {
        net.lobby = net.lobby.filter(function (q) { return q.id !== id; });
        broadcast(lobbyMsg()); renderLobby();
      }
      var sys = { t: 'chat', sys: true, text: p.name + ' left the room.' }; broadcast(sys); addChat(sys);
    }
    function freeColor(want, id) {
      var used = net.lobby.filter(function (p) { return p.id !== id; }).map(function (p) { return p.color; });
      if (used.indexOf(want) < 0) return want;
      for (var i = 0; i < TOKEN_COLORS.length; i++) if (used.indexOf(i) < 0) return i;
      return want;
    }
    function hostHandle(from, m) {
      if (!m || typeof m !== 'object') return;
      var p = net.lobby.filter(function (q) { return q.id === from; })[0];
      if (m.t === 'hello') {
        var conn = net.conns[from];
        if (p || !conn) { if (conn) conn.send(lobbyMsg()); return; }
        if (net.phase === 'game') { conn.send({ t: 'reject', reason: 'That game has already started.' }); return setTimeout(function () { conn.close(); }, 300); }
        if (net.lobby.length >= MAX) { conn.send({ t: 'reject', reason: 'That room is full (4 players max).' }); return setTimeout(function () { conn.close(); }, 300); }
        var name = cleanName(m.name) || 'Player';
        net.lobby.push({ id: from, name: name, color: freeColor(+m.color || 0, from), ready: false, host: false });
        broadcast(lobbyMsg()); renderLobby();
        var j = { t: 'chat', sys: true, text: name + ' joined.' }; broadcast(j); addChat(j);
        return;
      }
      if (!p) return;
      if (m.t === 'profile' && net.phase === 'lobby') { p.name = cleanName(m.name) || p.name; p.color = freeColor(+m.color || 0, from); broadcast(lobbyMsg()); renderLobby(); }
      else if (m.t === 'ready' && net.phase === 'lobby') { p.ready = !!m.v; broadcast(lobbyMsg()); renderLobby(); }
      else if (m.t === 'chat') { var c = { t: 'chat', name: p.name, color: p.color, text: String(m.text || '').slice(0, 200) }; if (!c.text.trim()) return; broadcast(c); addChat(c); }
      else if (m.t === 'emoji') { var e = String(m.e || '').slice(0, 4); var em = { t: 'emoji', name: p.name, color: p.color, e: e }; broadcast(em); floatEmoji(e); addChat({ name: p.name, color: p.color, text: e }); }
      else if (m.t === 'req-roll') {
        if (net.phase !== 'game' || over || busy || rollPending || players[turn].id !== from) return;
        var n = 1 + Math.floor(Math.random() * 6);
        rollPending = true; updateRows();
        broadcast({ t: 'roll', n: n });
        enqueue(function () { return doRoll(n).then(function () { rollPending = false; broadcast({ t: 'sync', st: snapshot() }); updateRows(); }); });
      }
    }
    function hostStart() {
      if (!net.isHost) return;
      var list = (net.phase === 'game' && players ? players.filter(function (q) { return !q.gone; }).map(function (q) { return { id: q.id, name: q.name, color: TOKEN_COLORS.indexOf(q.color) }; })
        : net.lobby.map(function (q) { return { id: q.id, name: q.name, color: q.color }; }));
      if (list.length < MIN) { toast('Need at least 2 players'); return; }
      broadcast({ t: 'start', players: list });
      startOnline(list);
    }

    // ----- guest -----
    function guestJoin(code) {
      net.phase = 'connecting'; net.status = 'Connecting to room ' + code + '…'; renderLobby();
      newPeer().then(function (pr) {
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
        setTimeout(function () { if (!opened && net.host === conn) { netLeave(); net.status = 'Couldn’t reach room ' + code + '. Check the code — or the network may be blocking direct connections.'; renderLobby(); } }, 12000);
      }).catch(function (err) {
        net.phase = 'idle'; net.status = 'Couldn’t connect (' + (err && (err.type || err.message) || 'error') + ').'; renderLobby();
      });
    }
    function guestLost(opened) {
      if (net.phase === 'idle') return;
      var was = net.phase; netLeave(true); online = null;
      net.status = opened ? 'The host left, so the room was closed.' : 'Couldn’t reach that room.';
      if (was === 'game') { hideWin(); reset(); toast('The host left the game'); }
      setView('online');
    }
    // Heartbeat: notice players (or the host) who vanished without saying goodbye
    hbTimer = setInterval(function () {
      if (net.phase === 'idle' || net.phase === 'connecting') return;
      var now = Date.now();
      if (net.isHost) {
        broadcast({ t: 'ping' });
        Object.keys(net.conns).forEach(function (id) { if (now - (net.seen[id] || now) > HB_TIMEOUT) hostDrop(id); });
      } else if (net.host && net.host.open) {
        net.host.send({ t: 'ping' });
        if (net.seenHost && now - net.seenHost > HB_TIMEOUT) guestLost(true);
      }
    }, HB_MS);
    var onPageHide = function () {
      if (net.phase === 'idle') return;
      if (net.isHost) broadcast({ t: 'closed' }); else if (net.host && net.host.open) net.host.send({ t: 'bye' });
    };
    window.addEventListener('pagehide', onPageHide);
    function guestHandle(m) {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'lobby') { net.lobby = m.players; net.code = m.code; if (net.phase !== 'game') { net.phase = 'lobby'; renderLobby(); } }
      else if (m.t === 'reject') { var r = m.reason; netLeave(); net.status = r; renderLobby(); }
      else if (m.t === 'chat') addChat(m);
      else if (m.t === 'emoji') { floatEmoji(m.e); addChat({ name: m.name, color: m.color, text: m.e }); }
      else if (m.t === 'start') startOnline(m.players);
      else if (m.t === 'roll') enqueue(function () { return doRoll(m.n); });
      else if (m.t === 'sync') enqueue(function () { applyState(m.st); });
      else if (m.t === 'gone') applyGone(m.id);
    }
    function netRoll() {
      if (!online || busy || over || rollPending || players[turn].id !== online.me) return;
      if (!online.isHost) { rollPending = true; updateRows(); setTimeout(function () { rollPending = false; updateRows(); }, 4000); }
      send({ t: 'req-roll' });
    }

    /* ---- shared game state ---- */
    function startOnline(list) {
      hideWin(); clearTimeout(cpuTimer); queue = Promise.resolve(); rollPending = false;
      online = { me: net.me, isHost: net.isHost };
      net.phase = 'game';
      players = list.map(function (q, i) { return { id: q.id, name: q.name, color: TOKEN_COLORS[q.color] || TOKEN_COLORS[i], pos: 0, x: .2 + i * .2, y: 9.82, cpu: false, gone: false }; });
      turn = 0; sixes = 0; busy = false; over = false; log.innerHTML = ''; msg.textContent = ''; msg.className = 'game-msg';
      showDice(1); setView('online'); buildRows(); size();
      addChat({ sys: true, text: 'Game started — ' + players[0].name + ' rolls first. Good luck!' });
      if (players[0].id === net.me) toast('You go first — roll the dice!');
    }
    function snapshot() { return { turn: turn, sixes: sixes, over: over, pos: players.map(function (p) { return p.pos; }), gone: players.map(function (p) { return !!p.gone; }) }; }
    function applyState(st) {
      if (!players || !st) return;
      turn = st.turn; sixes = st.sixes; over = st.over;
      st.pos.forEach(function (v, i) {
        var p = players[i]; if (!p) return;
        p.gone = !!st.gone[i];
        if (p.pos !== v || p.homing) { p.pos = v; p.homing = 0; var c = v > 0 ? cellXY(v) : { x: .2 + i * .2, y: 9.82 }; p.x = c.x; p.y = c.y; }
      });
      buildRows(); draw();
    }
    function applyGone(id) {
      if (!players) return;
      var idx = -1; players.forEach(function (p, i) { if (p.id === id) idx = i; });
      if (idx < 0 || players[idx].gone) return;
      players[idx].gone = true;
      addLog('👋 ' + esc(players[idx].name) + ' left the game');
      var left = players.filter(function (p) { return !p.gone; });
      if (left.length === 1 && !over) {
        over = true; buildRows(); draw();
        msg.className = 'game-msg win'; msg.textContent = '🏆 ' + left[0].name + ' reached the finish line!! (everyone else left)';
        showWin(left[0]); el.querySelector('#slWinSub').textContent = 'Everyone else left the game.'; return;
      }
      if (turn === idx && !busy) { nextTurn(); sixes = 0; }
      buildRows(); draw();
      if (net.isHost) broadcast({ t: 'sync', st: snapshot() });
    }
    function netLeave(silent) {
      if (net.phase !== 'idle') { if (net.isHost) broadcast({ t: 'closed' }); else if (net.host && net.host.open) { try { net.host.send({ t: 'bye' }); } catch (e) {} } }
      net.phase = 'idle';
      var h = net.host, cs = net.conns, pr = net.peer;
      setTimeout(function () { // give the goodbye message a moment to go out
        try { if (h) h.close(); } catch (e) {}
        Object.keys(cs).forEach(function (id) { try { cs[id].close(); } catch (e) {} });
        try { if (pr) pr.destroy(); } catch (e) {}
      }, 200);
      net.seen = {}; net.seenHost = 0;
      net.peer = null; net.host = null; net.conns = {}; net.isHost = false; net.lobby = []; net.phase = 'idle'; net.code = '';
      if (!silent) net.status = '';
      rollPending = false;
      if (online) { online = null; }
    }

    // Invite links: #play=CODE opens the online lobby with the code filled in
    var inv = /^#play=([A-Za-z0-9]{5})$/.exec(location.hash);
    if (inv) { net.joinCode = inv[1].toUpperCase(); net.status = 'You’ve been invited to room ' + net.joinCode + '. Enter your name and tap Join.'; setTimeout(function () { setView('online'); var n = lobbyEl.querySelector('#slOnName'); if (n) n.focus({ preventScroll: true }); }, 0); }

    var onResize = function () { size(); };
    window.addEventListener('resize', onResize);
    document.addEventListener('themechange', onTheme);
    reset();
    // idle animation loop (tongues, venom) while the board is on screen
    var visible = true, lastFrame = 0, ioB = 'IntersectionObserver' in window ? new IntersectionObserver(function (en) { visible = en[0].isIntersecting; }) : null;
    if (ioB) ioB.observe(cv);
    (function idle(ts) { if (!alive) return; if (visible && !document.hidden && !reduceMotion && ts - lastFrame > 33) { lastFrame = ts; draw(); } requestAnimationFrame(idle); })(0);
    return function () { alive = false; clearTimeout(cpuTimer); hideWin(); netLeave(true); clearInterval(hbTimer); window.removeEventListener('pagehide', onPageHide); window.removeEventListener('resize', onResize); document.removeEventListener('themechange', onTheme); if (ioB) ioB.disconnect(); };
  }

  /* =====================================================================
     WORD LADDER
     ===================================================================== */
  var COMMON = {
    3: 'cat bat hat mat rat sat pat fat vat cot dot hot lot not pot rot got jot cut hut nut but gut rut bit fit hit kit lit pit sit wit bet get jet let met net pet set wet bed red fed led wed bad had lad mad pad sad bag rag tag wag nag big dig fig pig wig bog dog fog hog log jog bug dug hug jug mug rug tug pan can fan man ran tan van ban pen hen ten den men pin bin fin tin win sin bun fun gun run sun cap map nap tap lap rap gap cop hop mop pop top tip dip hip lip rip sip zip cup pup box fox six mix fix wax tax car bar far jar tar war ear eat oat arm art ant bud mud cub rub tub hub dim him rim ham jam ram dam bee see tee pie tie die lie toe row bow cow how now sow tow low mow sew dew few new jaw law paw raw saw day bay hay lay may pay ray say way boy toy joy key'.split(' '),
    4: 'cold cord card ward word wore more mare care core cone bone bond band hand hard harm warm worm form fork cork work lord load road read bead head heal heat beat bear dear deer beer peer pear fear year near neat seat sent bent best bust must mist most post past fast cast case cave gave game came come home hole pole pale male mile mine line lime time tame take make lake like bike bite kite site fire fare hare here hire wire wise rise rose nose note vote tone lone lane land sand sang sing ring rang bang bank bend lend tend tent rent rest test nest vest west wear tear team tell bell ball bald bold gold golf wolf fold hold mold mole tale tall wall wild mild mind kind find fine wine wind wand want went melt felt feet meet meat sell well fell fill mill milk silk sink link pink pint mint hint hunt hurt cart dart part park bark dark mark mask task tusk dusk desk dish fish wish wash cash dash lash last list lift loft soft sort port pore pure cure sure coat boat goat moan loan lean bean mean meal deal seal sail mail mall hall halt salt slot shot shop ship slip slap snap soap soup sour four pour poor door book look cook cool pool pull bull dull doll dome done gone tune dune dine dime rain gain pain paid laid lair hair pair fair fail tail coil boil foil fool food good hood wood wool'.split(' '),
    5: 'stone store stare share shore shone spare spore score scare scale stale stall still spill spell smell shell swell sweet sheet shoot short start stark spark plant plane place plate slate state skate stake shake shape shame flame blame blade glade grade trade tread bread break cream dream dread crane crate grate grape chart charm chase lease least feast beast boast coast toast roast roost boost light might night sight right fight tight black block clock click slick stick stock stack slack shack shock track trick truck brick bride pride prime crime price prize grime gripe tripe trite write white while whale shale bloat float flout floor flood blood brood broad bread tread trend treat great greet green'.split(' ')
  };
  var DICT = null, DICT_LOADING = null;
  function loadDict() {
    if (DICT) return Promise.resolve(DICT);
    if (DICT_LOADING) return DICT_LOADING;
    DICT_LOADING = fetch('/assets/data/words.json').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
      DICT = {}; [3, 4, 5].forEach(function (n) { var s = new Set(j[n] || []); COMMON[n].forEach(function (w) { s.add(w); }); DICT[n] = s; }); return DICT;
    }).catch(function () {
      DICT = {}; [3, 4, 5].forEach(function (n) { DICT[n] = new Set(COMMON[n]); }); return DICT;
    });
    return DICT_LOADING;
  }
  function oneOff(a, b) { if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) if (a[i] !== b[i] && ++d > 1) return false; return d === 1; }
  function neighbours(w, set) {
    var out = [], abc = 'abcdefghijklmnopqrstuvwxyz';
    for (var i = 0; i < w.length; i++) for (var k = 0; k < 26; k++) { var c = abc[k]; if (c === w[i]) continue; var n = w.slice(0, i) + c + w.slice(i + 1); if (set.has(n)) out.push(n); }
    return out;
  }
  function bfs(from, set, to) {
    var prev = {}, dist = {}, q = [from]; dist[from] = 0;
    while (q.length) {
      var w = q.shift(); if (w === to) break;
      neighbours(w, set).forEach(function (n) { if (!(n in dist)) { dist[n] = dist[w] + 1; prev[n] = w; q.push(n); } });
    }
    return { dist: dist, prev: prev };
  }
  function pathTo(r, to) { if (!(to in r.dist)) return null; var p = [to]; while (r.prev[p[0]]) p.unshift(r.prev[p[0]]); return p; }

  function ladder(el) {
    var LEVELS = { 3: ['Easy · 3 letters', 3, 4], 4: ['Medium · 4 letters', 4, 6], 5: ['Hard · 5 letters', 4, 7] };
    var level = store('wl-level') || '4'; if (!LEVELS[level]) level = '4';
    var start, goal, chain, par, secs = 0, timer = null, done = false;
    var RULES = ['Change one letter at a time to turn the start word into the goal. Every step must be a real word.', 'Race your friends on the same ladder — first to reach the goal word wins. No hints online!'];
    var online = false, race = null;
    el.innerHTML = head('Word Ladder', RULES[0], modeSeg() +
      '<span class="game-row solo-only">' + seg('wlLvl', [['3', 'Easy'], ['4', 'Medium'], ['5', 'Hard']], level) + '<button class="btn btn-ghost btn-sm" id="wlNew">New puzzle</button></span>') +
      onlineFrame('<div class="hud"><span class="pill">Steps <b id="wlSteps">0</b></span><span class="pill">Par <b id="wlPar">—</b></span><span class="pill">Time <b id="wlTime">0:00</b></span><span class="pill solo-only">Solved <b id="wlSolved">0</b></span></div>' +
      '<div class="wl-target"><div class="wl-word" id="wlStart"></div><span style="color:var(--text-faint)">→</span><div class="wl-word goal" id="wlGoal"></div></div>' +
      '<div class="wl-chain" id="wlChain"></div>' +
      '<form class="wl-form" id="wlForm" autocomplete="off"><input id="wlIn" maxlength="5" aria-label="Next word" spellcheck="false"><button class="btn btn-primary btn-sm" type="submit">Add</button><button class="btn btn-ghost btn-sm" type="button" id="wlUndo">↶ Undo</button><button class="btn btn-ghost btn-sm solo-only" type="button" id="wlHint">💡 Hint</button><button class="btn btn-ghost btn-sm solo-only" type="button" id="wlGive">Show answer</button></form>' +
      '<div class="game-msg" id="wlMsg"></div>');
    var inp = el.querySelector('#wlIn'), msg = el.querySelector('#wlMsg'), chainEl = el.querySelector('#wlChain');
    function tiles(w, cls, prevW) {
      return w.split('').map(function (c, i) {
        var k = 'tile'; if (prevW && prevW[i] !== c) k += ' changed'; if (goal && goal[i] === c && cls !== 'goal') k += ' match';
        return '<span class="' + k + '">' + c + '</span>';
      }).join('');
    }
    function say(t, cls) { msg.className = 'game-msg' + (cls ? ' ' + cls : ''); msg.textContent = t; }
    function render() {
      el.querySelector('#wlStart').innerHTML = tiles(start, 'start');
      el.querySelector('#wlGoal').innerHTML = tiles(goal, 'goal');
      chainEl.innerHTML = chain.slice(1).map(function (w, i) { return '<span class="wl-arrow">↓</span><div class="wl-word">' + tiles(w, '', chain[i]) + '</div>'; }).join('');
      el.querySelector('#wlSteps').textContent = chain.length - 1;
      el.querySelector('#wlSolved').textContent = store('wl-solved') || 0;
    }
    function generate(lv) {
        var n = +lv, L = LEVELS[lv], common = new Set(COMMON[n].filter(function (w) { return DICT[n].has(w); }));
        var words = Array.from(common), tries = 0, found = null;
        while (!found && tries++ < 60) {
          var s = words[Math.floor(Math.random() * words.length)], r = bfs(s, common);
          var cands = Object.keys(r.dist).filter(function (w) { return r.dist[w] >= L[1] && r.dist[w] <= L[2]; });
          if (!cands.length) cands = Object.keys(r.dist).filter(function (w) { return r.dist[w] >= 3; });
          if (cands.length) { var g = cands[Math.floor(Math.random() * cands.length)]; found = [s, g]; }
        }
        if (!found) found = n === 3 ? ['cat', 'dog'] : n === 4 ? ['cold', 'warm'] : ['stone', 'shale'];
        var full = pathTo(bfs(found[0], DICT[n], found[1]), found[1]);
        return { start: found[0], goal: found[1], par: full ? full.length - 1 : '—' };
    }
    function load(pz) {
        var n = pz.start.length;
        start = pz.start; goal = pz.goal; par = pz.par; chain = [start]; done = false;
        el.querySelector('#wlPar').textContent = par;
        inp.maxLength = n; inp.value = ''; inp.placeholder = '?'.repeat(n);
        secs = 0; el.querySelector('#wlTime').textContent = '0:00';
        clearInterval(timer); timer = setInterval(function () { if (!done && !document.hidden) { secs++; el.querySelector('#wlTime').textContent = fmt(secs); } }, 1000);
        say(''); render();
    }
    function newPuzzle() {
      online = false;
      say('Loading dictionary…');
      loadDict().then(function () { if (!online) load(generate(level)); });
    }
    function add(w) {
      if (done) return;
      w = (w || '').trim().toLowerCase();
      var last = chain[chain.length - 1];
      var bad = function (t) { say(t, 'lose'); inp.classList.remove('shake'); void inp.offsetWidth; inp.classList.add('shake'); };
      if (w.length !== start.length) return bad('Use exactly ' + start.length + ' letters.');
      if (!/^[a-z]+$/.test(w)) return bad('Letters only, please.');
      if (!oneOff(last, w)) return bad('Change exactly one letter from “' + last.toUpperCase() + '”.');
      if (chain.indexOf(w) >= 0) return bad('Already used that word.');
      if (!DICT[start.length].has(w)) return bad('“' + w.toUpperCase() + '” isn’t in the dictionary.');
      chain.push(w); inp.value = ''; say(''); render();
      if (online && race) {
        var d0 = chain.length - 1, toGo = pathTo(bfs(w, DICT[start.length], goal), goal), left = toGo ? toGo.length - 1 : par;
        if (w === goal) { done = true; clearInterval(timer); say('🎉 You reached ' + goal.toUpperCase() + ' in ' + d0 + ' steps · ' + fmt(secs), 'win'); }
        race.report(w === goal ? 100 : Math.min(95, 100 * (1 - left / Math.max(par, left + d0, 1))), w === goal ? fmt(secs) + ' · ' + d0 + ' steps' : d0 + ' step' + (d0 === 1 ? '' : 's'), w === goal);
        return;
      }
      if (w === goal) {
        done = true; clearInterval(timer);
        var steps = chain.length - 1; store('wl-solved', String(+(store('wl-solved') || 0) + 1));
        var rec = best('wl-' + level, steps, true);
        say('🎉 Solved in ' + steps + ' steps (par ' + par + ') · ' + fmt(secs) + (steps <= par ? ' — perfect!' : '') + (rec ? ' New best!' : ''), 'win');
        render();
      }
    }
    el.querySelector('#wlForm').addEventListener('submit', function (e) { e.preventDefault(); add(inp.value); });
    el.querySelector('#wlUndo').addEventListener('click', function () { if (!done && chain.length > 1) { chain.pop(); say(''); render(); } });
    el.querySelector('#wlHint').addEventListener('click', function () {
      if (done || online) return;
      var n = start.length, last = chain[chain.length - 1], used = new Set(chain);
      var set = new Set(Array.from(DICT[n]).filter(function (w) { return !used.has(w) || w === last; }));
      var p = pathTo(bfs(last, set, goal), goal);
      if (!p) return say('No path from here — try Undo.', 'lose');
      say('💡 Try “' + p[1].toUpperCase() + '” (' + (p.length - 1) + ' step' + (p.length > 2 ? 's' : '') + ' to go)');
    });
    el.querySelector('#wlGive').addEventListener('click', function () {
      if (online) return;
      var p = pathTo(bfs(start, DICT[start.length], goal), goal);
      if (p) say('One shortest path: ' + p.map(function (w) { return w.toUpperCase(); }).join(' → '));
    });
    el.querySelector('#wlNew').addEventListener('click', newPuzzle);
    bindSeg(el.querySelector('#wlLvl'), function (v) { level = v; store('wl-level', v); newPuzzle(); });
    var net = setupOnline(el, {
      key: 'wl', title: 'Word Ladder', min: 2, max: 4, rules: RULES, againLabel: 'New puzzle', emojis: ['🔥', '🤔', '🤯', '👏', '😎', '📚', '⚡', '🙏'],
      blurb: 'Everyone gets the same start and goal words. First to climb the ladder wins.',
      startData: function () { return DICT ? generate(level) : { start: 'cold', goal: 'warm', par: 4 }; },
      onStart: function (list, x) { online = true; race.begin(list); loadDict().then(function () { load(x); say('Go! Reach ' + x.goal.toUpperCase() + ' first.'); inp.focus({ preventScroll: true }); }); },
      onData: function (from, d) { race.onData(from, d); },
      onState: function (d) { race.onState(d); },
      onGone: function (id) { race.gone(id); },
      onSolo: newPuzzle
    });
    if (net) { race = makeRace(net); net.checkInvite(); }
    newPuzzle();
    return function () { clearInterval(timer); if (net) net.destroy(); };
  }

  /* =====================================================================
     MEMORY MATCH
     ===================================================================== */
  function memory(el) {
    var ICONS = [['🐍', 'Python'], ['🌐', 'HTML'], ['🎨', 'CSS'], ['⚡', 'JavaScript'], ['🐘', 'Postgres'], ['🐙', 'Git'], ['📋', 'Jira'], ['🗂️', 'Trello'], ['🤖', 'AI'], ['🖌️', 'Canva'], ['📢', 'Ads'], ['💾', 'SQLite'], ['🧩', 'Django'], ['🟢', 'Node'], ['📱', 'Xamarin'], ['♟️', 'Chess'], ['🏏', 'Cricket'], ['🚀', 'Launch']];
    var LEVELS = { easy: ['Easy', 4, 3], medium: ['Medium', 4, 4], hard: ['Hard', 6, 6] };
    var level = store('mem-level') || 'medium'; if (!LEVELS[level]) level = 'medium';
    var RULES = ['Flip two cards at a time and find every pair of tools from my stack.', 'Take turns flipping two cards. Find a pair and you go again — whoever collects the most pairs wins.'];
    var first, lock, moves, found, total, secs, timer = null, started;
    var online = false, P = null, deck = null, flipTimer = null, net = null;
    el.innerHTML = head('Memory Match', RULES[0], modeSeg() +
      '<span class="game-row solo-only">' + seg('memLvl', Object.keys(LEVELS).map(function (k) { return [k, LEVELS[k][0]]; }), level) + '<button class="btn btn-ghost btn-sm" id="memNew">Shuffle</button></span>') +
      onlineFrame('<div class="hud solo-only"><span class="pill">Moves <b id="memMoves">0</b></span><span class="pill">Pairs <b id="memPairs">0</b></span><span class="pill">Time <b id="memTime">0:00</b></span><span class="pill">Best <b id="memBest">—</b></span></div>' +
      '<div class="mem-grid" id="memGrid"></div><div class="game-msg" id="memMsg"></div>');
    var grid = el.querySelector('#memGrid'), msg = el.querySelector('#memMsg');
    function cardHtml(i, face) {
      return '<button class="mem-card" data-i="' + i + '"' + (face ? ' data-k="' + face[1] + '"' : '') + ' aria-label="Hidden card"><span class="face front">?</span><span class="face back">' + (face ? face[0] + '<small>' + face[1] + '</small>' : '') + '</span></button>';
    }
    function layout(cols) { grid.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)'; grid.style.maxWidth = (cols * 92) + 'px'; }
    function upd() {
      el.querySelector('#memMoves').textContent = moves; el.querySelector('#memPairs').textContent = found + '/' + total;
      var b = best('mem-' + level); el.querySelector('#memBest').textContent = b == null ? '—' : b + ' moves';
    }
    function newGame() {
      online = false; P = null; clearTimeout(flipTimer);
      var L = LEVELS[level], cols = L[1], rows = L[2]; total = cols * rows / 2;
      var picks = shuffle(ICONS.slice()).slice(0, total), d = shuffle(picks.concat(picks));
      layout(cols);
      grid.innerHTML = d.map(function (c, i) { return cardHtml(i, c); }).join('');
      first = null; lock = false; moves = 0; found = 0; secs = 0; started = false; msg.textContent = ''; msg.className = 'game-msg';
      clearInterval(timer); el.querySelector('#memTime').textContent = '0:00'; upd();
    }
    grid.addEventListener('click', function (e) {
      var c = e.target.closest('.mem-card'); if (!c) return;
      if (online) { if (P && !P.over && !P.lock && P.players[P.turn] && P.players[P.turn].id === net.me() && P.faces[+c.dataset.i] == null) net.send({ flip: +c.dataset.i }); return; }
      if (lock || c === first || c.classList.contains('matched')) return;
      if (!started) { started = true; timer = setInterval(function () { if (!document.hidden) { secs++; el.querySelector('#memTime').textContent = fmt(secs); } }, 1000); }
      c.classList.add('flip'); c.setAttribute('aria-label', c.dataset.k);
      if (!first) { first = c; return; }
      moves++;
      if (first.dataset.k === c.dataset.k) {
        first.classList.add('matched'); c.classList.add('matched'); first = null; found++;
        if (found === total) {
          clearInterval(timer);
          var rec = best('mem-' + level, moves, true);
          msg.className = 'game-msg win'; msg.textContent = '🎉 All pairs found in ' + moves + ' moves · ' + fmt(secs) + (rec ? ' — new best!' : '');
        }
      } else {
        lock = true; var a = first; first = null;
        setTimeout(function () { a.classList.remove('flip'); c.classList.remove('flip'); a.setAttribute('aria-label', 'Hidden card'); c.setAttribute('aria-label', 'Hidden card'); lock = false; }, 750);
      }
      upd();
    });
    el.querySelector('#memNew').addEventListener('click', newGame);
    bindSeg(el.querySelector('#memLvl'), function (v) { level = v; store('mem-level', v); newGame(); });

    /* ---- online: turn-based, the host holds the shuffled deck and only reveals flipped cards ---- */
    function alive(i) { return P.players[i] && !P.gone[i]; }
    function nextTurn() { for (var k = 1; k <= P.players.length; k++) { var j = (P.turn + k) % P.players.length; if (alive(j)) { P.turn = j; return; } } }
    function push() { net.broadcast({ mem: P }); renderOnline(); }
    function finish() {
      P.over = true;
      var top = Math.max.apply(null, P.scores.filter(function (s, i) { return alive(i); }));
      P.winners = P.players.map(function (p, i) { return i; }).filter(function (i) { return alive(i) && P.scores[i] === top; });
    }
    function renderOnline() {
      if (!P) return;
      if (grid.dataset.round !== String(P.round)) {
        grid.dataset.round = P.round; layout(P.cols);
        var h2 = ''; for (var i = 0; i < P.n; i++) h2 += cardHtml(i, null); grid.innerHTML = h2;
      }
      Array.prototype.forEach.call(grid.children, function (c, i) {
        var f = P.faces[i], own = P.owner[i];
        if (f != null && !c.dataset.k) { c.dataset.k = ICONS[f][1]; c.querySelector('.back').innerHTML = ICONS[f][0] + '<small>' + ICONS[f][1] + '</small>'; }
        if (f == null && c.dataset.k && !c.classList.contains('flip')) { delete c.dataset.k; c.querySelector('.back').innerHTML = ''; }
        c.classList.toggle('flip', f != null);
        c.classList.toggle('matched', own >= 0);
        c.style.setProperty('--own', own >= 0 ? P.players[own].colorHex : '');
        c.setAttribute('aria-label', f != null ? ICONS[f][1] : 'Hidden card');
        if (f == null && c.dataset.k) setTimeout(function () { if (P && P.faces[i] == null) { delete c.dataset.k; c.querySelector('.back').innerHTML = ''; } }, 450);
      });
      var myTurn = !P.over && P.players[P.turn] && P.players[P.turn].id === net.me();
      grid.classList.toggle('my-turn', myTurn);
      net.board.innerHTML = P.players.map(function (p, i) {
        return '<div class="race-row' + (P.gone[i] ? ' gone' : '') + (i === P.turn && !P.over ? ' turn' : '') + '"><span class="token" style="background:' + p.colorHex + '"></span>' +
          '<span class="nm">' + esc(p.name) + (p.id === net.me() ? ' <small>(you)</small>' : '') + '</span><span class="race-info">' + (P.gone[i] ? 'left' : (P.over && P.winners.indexOf(i) >= 0 ? '🏆 ' : '') + P.scores[i] + ' pair' + (P.scores[i] === 1 ? '' : 's')) + '</span></div>';
      }).join('');
      if (P.over) {
        var names = P.winners.map(function (i) { return P.players[i].name; });
        var meWon = P.winners.some(function (i) { return P.players[i].id === net.me(); });
        msg.className = 'game-msg ' + (meWon ? 'win' : 'lose');
        msg.textContent = names.length > 1 ? '🤝 Tie between ' + names.join(' & ') + '!' : '🏆 ' + names[0] + ' wins with ' + P.scores[P.winners[0]] + ' pairs!';
      } else {
        msg.className = 'game-msg' + (myTurn ? ' win' : '');
        msg.textContent = myTurn ? '👉 Your turn — flip two cards' : (P.players[P.turn] ? P.players[P.turn].name + '’s turn…' : '');
      }
    }
    net = setupOnline(el, {
      key: 'mem', title: 'Memory Match', min: 2, max: 4, rules: RULES, againLabel: 'New game', floatSel: '#memGrid',
      emojis: ['🧠', '🔥', '😱', '👏', '😎', '🤯', '🙈', '🙏'],
      blurb: 'Take turns on one shared board — match a pair to go again. Most pairs wins.',
      startData: function () { return { level: level }; },
      onStart: function (list, x) {
        online = true; clearInterval(timer); clearTimeout(flipTimer); msg.textContent = 'Dealing…';
        if (!net.isHost()) return;
        var L = LEVELS[x.level] || LEVELS.medium, n = L[1] * L[2];
        var picks = shuffle(ICONS.map(function (c, i) { return i; })).slice(0, n / 2);
        deck = shuffle(picks.concat(picks));
        P = { round: (P ? P.round : 0) + 1, n: n, cols: L[1], faces: deck.map(function () { return null; }), owner: deck.map(function () { return -1; }), open: [], turn: 0, lock: false, over: false, winners: [],
          players: list, scores: list.map(function () { return 0; }), gone: list.map(function () { return false; }) };
        push();
      },
      onData: function (from, d) {
        if (!P || d == null || d.flip == null) return;
        var idx = -1; P.players.forEach(function (p, i) { if (p.id === from) idx = i; });
        var i = +d.flip;
        if (P.over || P.lock || idx !== P.turn || !(i >= 0 && i < P.n) || P.owner[i] >= 0 || P.open.indexOf(i) >= 0 || P.open.length >= 2) return;
        P.faces[i] = deck[i]; P.open.push(i);
        if (P.open.length === 2) {
          var a = P.open[0], b = P.open[1];
          if (deck[a] === deck[b]) {
            P.owner[a] = P.owner[b] = idx; P.scores[idx]++; P.open = [];
            if (P.owner.every(function (o) { return o >= 0; })) finish();
          } else {
            P.lock = true;
            flipTimer = setTimeout(function () { if (!P) return; P.faces[a] = P.faces[b] = null; P.open = []; P.lock = false; nextTurn(); push(); }, 1000);
          }
        }
        push();
      },
      onState: function (d) { if (d && d.mem) { P = d.mem; renderOnline(); } },
      onGone: function (id) {
        if (!net.isHost() || !P) return;
        P.players.forEach(function (p, i) { if (p.id === id) P.gone[i] = true; });
        var left = P.players.filter(function (p, i) { return alive(i); });
        if (!P.over && left.length < 2) finish();
        else if (!alive(P.turn)) { P.open.forEach(function (i) { P.faces[i] = null; }); P.open = []; P.lock = false; nextTurn(); }
        push();
      },
      onSolo: newGame
    });
    if (net) net.checkInvite();
    newGame();
    return function () { clearInterval(timer); clearTimeout(flipTimer); if (net) net.destroy(); };
  }

  /* =====================================================================
     TIC-TAC-TOE
     ===================================================================== */
  function ttt(el) {
    var LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    var diff = store('ttt-diff') || 'hard', mode = 'cpu', b, turn, over, aiTimer = null, starter = 'X';
    var score = { X: 0, O: 0, D: 0 };
    var RULES = ['You are X. On “Impossible” the AI uses minimax — the best you can do is draw.', 'Play a friend on another device. The host is X; the first move alternates every round.'];
    var P = null, net = null; // online state
    el.innerHTML = head('Tic-Tac-Toe', RULES[0], modeSeg() +
      '<span class="game-row solo-only">' + seg('tDiff', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Impossible'], ['pvp', '2 Players']], diff) + '<button class="btn btn-ghost btn-sm" id="tNew">New round</button></span>') +
      onlineFrame('<div class="game-center"><div class="score-row"><div><b id="tsX">0</b><small id="tlX">You (X)</small></div><div><b id="tsD">0</b><small>Draws</small></div><div><b id="tsO">0</b><small id="tlO">AI (O)</small></div></div>' +
      '<div class="ttt" id="tBoard"></div><div class="game-msg" id="tMsg"></div></div>');
    var board = el.querySelector('#tBoard'), msg = el.querySelector('#tMsg');
    for (var i = 0; i < 9; i++) board.appendChild(h('button', { 'data-i': i, 'aria-label': 'Square ' + (i + 1) }));
    function winner(s) {
      for (var k = 0; k < LINES.length; k++) { var l = LINES[k]; if (s[l[0]] && s[l[0]] === s[l[1]] && s[l[0]] === s[l[2]]) return { p: s[l[0]], line: l }; }
      return s.indexOf('') < 0 ? { p: 'D' } : null;
    }
    function minimax(s, player, depth) {
      var w = winner(s); if (w) return { score: w.p === 'O' ? 10 - depth : w.p === 'X' ? depth - 10 : 0 };
      var bestM = { score: player === 'O' ? -99 : 99 };
      for (var i = 0; i < 9; i++) if (!s[i]) {
        s[i] = player; var r = minimax(s, player === 'O' ? 'X' : 'O', depth + 1); s[i] = '';
        if (player === 'O' ? r.score > bestM.score : r.score < bestM.score) bestM = { score: r.score, i: i };
      }
      return bestM;
    }
    function aiMove() {
      var free = []; b.forEach(function (v, i) { if (!v) free.push(i); });
      var rnd = free[Math.floor(Math.random() * free.length)];
      if (diff === 'easy') return rnd;
      if (diff === 'medium' && Math.random() < 0.45) return rnd;
      return minimax(b.slice(), 'O', 0).i;
    }
    function mySym() { return !P ? '' : P.ids.X === net.me() ? 'X' : P.ids.O === net.me() ? 'O' : ''; }
    function render(w) {
      Array.prototype.forEach.call(board.children, function (c, i) {
        c.className = b[i] ? b[i].toLowerCase() : '';
        if (w && w.line && w.line.indexOf(i) >= 0) c.classList.add('win');
        if (c.dataset.v !== b[i]) { c.innerHTML = b[i] ? '<span>' + b[i] + '</span>' : ''; c.dataset.v = b[i]; }
        c.disabled = over || !!b[i] || (mode === 'cpu' && turn === 'O') || (mode === 'online' && turn !== mySym());
      });
      el.querySelector('#tsX').textContent = score.X; el.querySelector('#tsO').textContent = score.O; el.querySelector('#tsD').textContent = score.D;
      el.querySelector('#tlX').textContent = mode === 'cpu' ? 'You (X)' : mode === 'online' ? P.names.X + ' (X)' : 'Player X';
      el.querySelector('#tlO').textContent = mode === 'cpu' ? 'AI (O)' : mode === 'online' ? P.names.O + ' (O)' : 'Player O';
    }
    function play(i) {
      if (over || b[i]) return;
      if (mode === 'online') return net.send({ mv: i });
      b[i] = turn; var w = winner(b);
      if (w) {
        over = true; score[w.p]++;
        msg.className = 'game-msg ' + (w.p === 'D' ? '' : (mode === 'cpu' && w.p === 'O') ? 'lose' : 'win');
        msg.textContent = w.p === 'D' ? '🤝 Draw!' : mode === 'cpu' ? (w.p === 'X' ? '🎉 You beat the AI!' : '🤖 AI wins!') : '🎉 ' + w.p + ' wins!';
        render(w); return;
      }
      turn = turn === 'X' ? 'O' : 'X';
      msg.className = 'game-msg'; msg.textContent = mode === 'cpu' ? (turn === 'O' ? 'AI is thinking…' : 'Your move') : turn + ' to move';
      render();
      if (mode === 'cpu' && turn === 'O') aiTimer = setTimeout(function () { play(aiMove()); }, 380);
    }
    function newRound() {
      clearTimeout(aiTimer); b = ['', '', '', '', '', '', '', '', '']; over = false; turn = starter;
      Array.prototype.forEach.call(board.children, function (c) { c.dataset.v = ''; c.innerHTML = ''; });
      msg.className = 'game-msg'; msg.textContent = mode === 'cpu' ? (turn === 'X' ? 'Your move' : 'AI starts this round') : turn + ' to move';
      render();
      if (mode === 'cpu' && turn === 'O') aiTimer = setTimeout(function () { play(aiMove()); }, 450);
      starter = starter === 'X' ? 'O' : 'X';
    }
    function solo() { P = null; mode = diff === 'pvp' ? 'pvp' : 'cpu'; score = { X: 0, O: 0, D: 0 }; starter = 'X'; newRound(); }
    board.addEventListener('click', function (e) { var c = e.target.closest('button'); if (c && !c.disabled) play(+c.dataset.i); });
    el.querySelector('#tNew').addEventListener('click', newRound);
    bindSeg(el.querySelector('#tDiff'), function (v) { diff = v; store('ttt-diff', v); solo(); });

    /* ---- online: host is X and referees every move ---- */
    function showOnline() {
      mode = 'online'; b = P.b; turn = P.turn; over = P.over; score = P.score;
      var w = P.over && !P.left ? winner(P.b) : null, me = mySym();
      render(w);
      if (P.left) { msg.className = 'game-msg'; msg.textContent = '👋 ' + P.left + ' left the game.'; }
      else if (P.over) {
        msg.className = 'game-msg ' + (w.p === 'D' ? '' : w.p === me ? 'win' : 'lose');
        msg.textContent = w.p === 'D' ? '🤝 Draw!' : w.p === me ? '🎉 You win!' : '😵 ' + P.names[w.p] + ' wins!';
      } else { msg.className = 'game-msg' + (turn === me ? ' win' : ''); msg.textContent = turn === me ? '👉 Your move' : P.names[turn] + ' is thinking…'; }
      net.board.innerHTML = ['X', 'O'].map(function (s) {
        var p = P.players.filter(function (q) { return q.id === P.ids[s]; })[0] || { colorHex: '#888' };
        return '<div class="race-row' + (P.turn === s && !P.over ? ' turn' : '') + '"><span class="token" style="background:' + p.colorHex + '"></span><span class="nm">' + esc(P.names[s]) + (P.ids[s] === net.me() ? ' <small>(you)</small>' : '') + '</span><span class="race-info">' + s + ' · ' + P.score[s] + ' win' + (P.score[s] === 1 ? '' : 's') + '</span></div>';
      }).join('');
    }
    function push() { net.broadcast({ ttt: P }); showOnline(); }
    net = setupOnline(el, {
      key: 'ttt', title: 'Tic-Tac-Toe', min: 2, max: 2, rules: RULES, againLabel: 'New round', floatSel: '#tBoard',
      emojis: ['😂', '🔥', '😱', '👏', '😎', '🤔', '😤', '🙏'],
      blurb: 'Two players, two devices. Create a room and send the link to a friend.',
      onStart: function (list) {
        clearTimeout(aiTimer); Array.prototype.forEach.call(board.children, function (c) { c.dataset.v = ''; c.innerHTML = ''; });
        if (!net.isHost()) { mode = 'online'; msg.textContent = 'Starting…'; return; }
        var same = P && P.ids.X === list[0].id && P.ids.O === list[1].id;
        P = { b: ['', '', '', '', '', '', '', '', ''], over: false, left: '', players: list,
          ids: { X: list[0].id, O: list[1].id }, names: { X: list[0].name, O: list[1].name },
          score: same ? P.score : { X: 0, O: 0, D: 0 }, starter: same ? (P.starter === 'X' ? 'O' : 'X') : 'X' };
        P.turn = P.starter;
        push();
      },
      onData: function (from, d) {
        if (!P || P.over || d == null || d.mv == null) return;
        var s = P.ids.X === from ? 'X' : P.ids.O === from ? 'O' : '', i = +d.mv;
        if (!s || s !== P.turn || !(i >= 0 && i < 9) || P.b[i]) return;
        P.b[i] = s; var w = winner(P.b);
        if (w) { P.over = true; P.score[w.p]++; } else P.turn = s === 'X' ? 'O' : 'X';
        push();
      },
      onState: function (d) { if (d && d.ttt) { P = d.ttt; showOnline(); } },
      onGone: function (id) {
        if (!net.isHost() || !P) return;
        var s = P.ids.X === id ? 'X' : P.ids.O === id ? 'O' : ''; if (!s) return;
        P.over = true; P.left = P.names[s]; push();
      },
      onSolo: solo
    });
    if (net) net.checkInvite();
    solo();
    return function () { clearTimeout(aiTimer); if (net) net.destroy(); };
  }

  /* =====================================================================
     Mount the game for this page (/games/<name>.html → #gameStage[data-game])
     ===================================================================== */
  var GAMES = { sudoku: sudoku, snakes: snakes, 'word-ladder': ladder, memory: memory, 'tic-tac-toe': ttt };
  var fn = GAMES[stage.dataset.game];
  if (fn) fn(stage);
})();
