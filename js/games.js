/* Arcade: Sudoku, Snakes & Ladders, Word Ladder, Memory Match, Tic-Tac-Toe
   Vanilla JS, no dependencies. Each game mounts into #gameStage and returns a cleanup fn. */
(function () {
  'use strict';
  var stage = document.getElementById('gameStage');
  var picker = document.getElementById('gamePicker');
  if (!stage || !picker) return;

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
    el.innerHTML = head('Sudoku', 'Fill each row, column and 3×3 box with 1–9. Keyboard: arrows, 1–9, ⌫, N for notes.',
      seg('sdLvl', Object.keys(LEVELS).map(function (k) { return [k, LEVELS[k][0]]; }), level) +
      '<button class="btn btn-ghost btn-sm" id="sdNew">New</button>') +
      '<div class="hud"><span class="pill">Time <b id="sdTime">0:00</b></span><span class="pill">Mistakes <b id="sdMis">0</b></span><span class="pill">Best <b id="sdBest">—</b></span>' +
      '<button class="btn btn-ghost btn-sm" id="sdNotes">✏️ Notes</button><button class="btn btn-ghost btn-sm" id="sdHint">💡 Hint</button><button class="btn btn-ghost btn-sm" id="sdErase">⌫ Erase</button></div>' +
      '<div class="game-center"><div class="sudoku" id="sdGrid" tabindex="0" aria-label="Sudoku grid"></div><div class="numpad" id="sdPad"></div><div class="game-msg" id="sdMsg"></div></div>';
    var grid = el.querySelector('#sdGrid'), pad = el.querySelector('#sdPad'), msg = el.querySelector('#sdMsg');
    var cells = [];
    for (var i = 0; i < 81; i++) {
      var c = h('div', { class: 'cell', 'data-i': i, role: 'button' });
      if (i % 9 === 2 || i % 9 === 5) c.classList.add('br');
      var r = Math.floor(i / 9); if (r === 2 || r === 5) c.classList.add('bb');
      grid.appendChild(c); cells.push(c);
    }
    for (var d = 1; d <= 9; d++) pad.appendChild(h('button', { 'data-d': d }, d + '<span class="left"></span>'));

    function newGame() {
      msg.textContent = 'Generating…'; msg.className = 'game-msg';
      setTimeout(function () {
        var g = makeSudoku(LEVELS[level][1]);
        S = { sol: g.sol, given: g.puz.map(Boolean), val: g.puz.slice(), notes: Array.from({ length: 81 }, function () { return 0; }) };
        sel = S.val.indexOf(0); secs = 0; mistakes = 0; done = false; hints = 0; msg.textContent = '';
        clearInterval(timer); timer = setInterval(function () { if (!done && !document.hidden) { secs++; el.querySelector('#sdTime').textContent = fmt(secs); } }, 1000);
        el.querySelector('#sdTime').textContent = '0:00';
        var b = best('sudoku-' + level); el.querySelector('#sdBest').textContent = b == null ? '—' : fmt(b);
        render();
      }, 20);
    }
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
      render(); checkWin();
    }
    function checkWin() {
      for (var i = 0; i < 81; i++) if (S.val[i] !== S.sol[i]) return;
      done = true; clearInterval(timer);
      cells.forEach(function (c, i) { setTimeout(function () { c.classList.add('flash'); }, (Math.floor(i / 9) + i % 9) * 30); });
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
      if (done || !S) return;
      var target = sel >= 0 && !S.given[sel] && S.val[sel] !== S.sol[sel] ? sel : -1;
      if (target < 0) { var opts = []; for (var i = 0; i < 81; i++) if (S.val[i] !== S.sol[i]) opts.push(i); if (!opts.length) return; target = opts[Math.floor(Math.random() * opts.length)]; }
      hints++; sel = target; S.val[target] = S.sol[target]; S.notes[target] = 0; render(); checkWin();
    });
    el.querySelector('#sdNew').addEventListener('click', newGame);
    bindSeg(el.querySelector('#sdLvl'), function (v) { level = v; store('sudoku-level', v); newGame(); });
    newGame();
    return function () { clearInterval(timer); };
  }

  /* =====================================================================
     SNAKES & LADDERS
     ===================================================================== */
  function snakes(el) {
    var LADDERS = { 4: 25, 13: 46, 33: 49, 42: 63, 50: 69, 62: 81, 74: 92 };
    var SNAKES = { 27: 5, 40: 3, 43: 18, 54: 31, 66: 45, 76: 58, 89: 53, 99: 41 };
    var SNAKE_COLORS = ['#2f9e5b', '#d94848', '#7d4ae0', '#e08a1e', '#1f8fb8', '#c2387a', '#5b8f1f', '#b8501f'];
    var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
    var mode = store('sl-mode') || 'cpu';
    var players, turn, busy, over, alive = true, cpuTimer = null;

    el.innerHTML = head('Snakes &amp; Ladders', 'Climb ladders, dodge snakes. Land on your opponent to send them home! Exact roll needed for 100; a 6 rolls again.',
      seg('slMode', [['cpu', 'vs Computer'], ['pvp', '2 Players']], mode) + '<button class="btn btn-ghost btn-sm" id="slNew">Restart</button>') +
      '<div class="sl-wrap"><div class="sl-board"><canvas id="slCv"></canvas></div><div class="sl-side">' +
      '<div class="dice" id="slDice" role="img" aria-label="Dice">' + '<i></i>'.repeat(9) + '</div>' +
      '<button class="btn btn-primary" id="slRoll" style="justify-content:center">🎲 Roll dice</button>' +
      '<div id="slPlayers" style="display:grid;gap:8px"></div><div class="game-msg" id="slMsg" style="margin-top:0"></div><div class="sl-log" id="slLog"></div></div></div>';
    var cv = el.querySelector('#slCv'), ctx = cv.getContext('2d'), dice = el.querySelector('#slDice'), rollBtn = el.querySelector('#slRoll');
    var msg = el.querySelector('#slMsg'), log = el.querySelector('#slLog'), W = 0;

    function cellXY(n) {
      if (n < 1) return { x: -0.3, y: 9.5 };
      var r = Math.floor((n - 1) / 10), c = (n - 1) % 10; if (r % 2) c = 9 - c;
      return { x: c + 0.5, y: 9 - r + 0.5 };
    }
    function reset() {
      players = [
        { name: 'You', color: '#e0245e', pos: 0, x: -0.3, y: 9.5, cpu: false },
        { name: mode === 'cpu' ? 'Computer' : 'Player 2', color: '#2f80ed', pos: 0, x: -0.3, y: 9.5, cpu: mode === 'cpu' }
      ];
      if (mode === 'pvp') players[0].name = 'Player 1';
      turn = 0; busy = false; over = false; log.innerHTML = ''; msg.textContent = ''; msg.className = 'game-msg';
      clearTimeout(cpuTimer); showDice(1); renderPlayers(); size();
    }
    function renderPlayers() {
      el.querySelector('#slPlayers').innerHTML = players.map(function (p, i) {
        return '<div class="player-row' + (i === turn && !over ? ' turn' : '') + '"><span class="token" style="background:' + p.color + '"></span><span style="flex:1">' + p.name + '</span><b style="font-family:var(--mono)">' + (p.pos || '—') + '</b></div>';
      }).join('');
      rollBtn.disabled = busy || over || players[turn].cpu;
      rollBtn.style.opacity = rollBtn.disabled ? .5 : 1;
    }
    function addLog(t) { log.insertAdjacentHTML('afterbegin', '<div>' + t + '</div>'); }
    function showDice(n) { Array.prototype.forEach.call(dice.children, function (p, i) { p.classList.toggle('on', PIPS[n].indexOf(i) >= 0); }); dice.setAttribute('aria-label', 'Dice shows ' + n); }
    function size() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2); W = cv.parentNode.clientWidth;
      cv.width = W * dpr; cv.height = W * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
    }
    function draw() {
      if (!W) return;
      var s = W / 10, a = cssVar('--bg-soft'), b = cssVar('--bg-elev'), t = cssVar('--text-faint'), acc = cssVar('--accent');
      ctx.clearRect(0, 0, W, W);
      for (var n = 1; n <= 100; n++) {
        var p = cellXY(n), x = (p.x - .5) * s, y = (p.y - .5) * s;
        ctx.fillStyle = ((Math.floor(p.x) + Math.floor(p.y)) % 2) ? a : b; ctx.fillRect(x, y, s, s);
        ctx.fillStyle = n === 100 ? acc : t; ctx.font = (n === 100 ? '700 ' : '500 ') + Math.round(s * .22) + 'px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(n === 100 ? '🏁 100' : n, x + s * .08, y + s * .07);
      }
      // ladders
      Object.keys(LADDERS).forEach(function (k) {
        var p1 = cellXY(+k), p2 = cellXY(LADDERS[k]), x1 = p1.x * s, y1 = p1.y * s, x2 = p2.x * s, y2 = p2.y * s;
        var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy), nx = -dy / len * s * .16, ny = dx / len * s * .16;
        ctx.lineCap = 'round'; ctx.strokeStyle = '#b07a2a'; ctx.lineWidth = s * .07;
        ctx.beginPath(); ctx.moveTo(x1 + nx, y1 + ny); ctx.lineTo(x2 + nx, y2 + ny); ctx.moveTo(x1 - nx, y1 - ny); ctx.lineTo(x2 - nx, y2 - ny); ctx.stroke();
        ctx.lineWidth = s * .05; ctx.strokeStyle = '#d9a24a';
        var rungs = Math.max(2, Math.round(len / (s * .38)));
        for (var i = 1; i < rungs; i++) { var f = i / rungs, cx = x1 + dx * f, cy = y1 + dy * f; ctx.beginPath(); ctx.moveTo(cx + nx, cy + ny); ctx.lineTo(cx - nx, cy - ny); ctx.stroke(); }
      });
      // snakes
      Object.keys(SNAKES).forEach(function (k, idx) {
        var p1 = cellXY(+k), p2 = cellXY(SNAKES[k]), x1 = p1.x * s, y1 = p1.y * s, x2 = p2.x * s, y2 = p2.y * s;
        var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy), nx = -dy / len, ny = dx / len, amp = s * .6;
        var c1x = x1 + dx * .33 + nx * amp, c1y = y1 + dy * .33 + ny * amp, c2x = x1 + dx * .66 - nx * amp, c2y = y1 + dy * .66 - ny * amp;
        var col = SNAKE_COLORS[idx % SNAKE_COLORS.length];
        ctx.lineCap = 'round'; ctx.strokeStyle = col; ctx.lineWidth = s * .2; ctx.globalAlpha = .9;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x2, y2); ctx.stroke();
        ctx.setLineDash([s * .08, s * .12]); ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = s * .07;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x2, y2); ctx.stroke(); ctx.setLineDash([]);
        ctx.globalAlpha = 1; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x1, y1, s * .2, s * .16, Math.atan2(dy, dx), 0, 6.283); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x1 - s * .06, y1 - s * .04, s * .045, 0, 6.283); ctx.arc(x1 + s * .06, y1 - s * .04, s * .045, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(x1 - s * .06, y1 - s * .04, s * .02, 0, 6.283); ctx.arc(x1 + s * .06, y1 - s * .04, s * .02, 0, 6.283); ctx.fill();
      });
      // tokens
      players.forEach(function (p, i) {
        var same = players[0].pos === players[1].pos, off = same ? (i ? s * .14 : -s * .14) : 0;
        var x = p.x * s + off, y = p.y * s;
        if (p.pos === 0) { x = (i ? .75 : .25) * s; y = 9.75 * s; }
        ctx.globalAlpha = p.pos === 0 ? .55 : 1;
        ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, s * .2, 0, 6.283); ctx.fill();
        ctx.shadowColor = 'transparent'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        ctx.globalAlpha = 1;
      });
    }
    function tween(p, to, ms) {
      var fx = p.x, fy = p.y, t = cellXY(to), start = performance.now();
      return new Promise(function (res) {
        (function step(now) {
          if (!alive) return res();
          var k = Math.min((now - start) / ms, 1), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          p.x = fx + (t.x - fx) * e; p.y = fy + (t.y - fy) * e - (ms < 300 ? Math.sin(k * Math.PI) * .25 : 0);
          draw();
          if (k < 1) requestAnimationFrame(step); else { p.x = t.x; p.y = t.y; draw(); res(); }
        })(start);
      });
    }
    async function roll() {
      if (busy || over) return;
      busy = true; renderPlayers();
      var p = players[turn];
      dice.classList.remove('roll'); void dice.offsetWidth; dice.classList.add('roll');
      for (var i = 0; i < 6; i++) { showDice(1 + Math.floor(Math.random() * 6)); await new Promise(function (r) { setTimeout(r, 70); }); }
      var n = 1 + Math.floor(Math.random() * 6); showDice(n);
      if (!alive) return;
      if (p.pos + n > 100) { addLog(p.name + ' rolled ' + n + ' — needs exactly ' + (100 - p.pos)); }
      else {
        for (var s = 1; s <= n; s++) { p.pos++; await tween(p, p.pos, 170); if (!alive) return; }
        addLog(p.name + ' rolled ' + n + ' → ' + p.pos);
        if (LADDERS[p.pos]) { var up = LADDERS[p.pos]; addLog('🪜 Ladder! ' + p.pos + ' → ' + up); p.pos = up; await tween(p, up, 650); }
        else if (SNAKES[p.pos]) { var dn = SNAKES[p.pos]; addLog('🐍 Snake! ' + p.pos + ' → ' + dn); p.pos = dn; await tween(p, dn, 750); }
        if (!alive) return;
        // Capture: landing on the opponent's square sends them back home
        var opp = players[1 - turn];
        if (p.pos !== 100 && opp.pos === p.pos) {
          addLog('💥 ' + p.name + ' knocked ' + opp.name + ' back home from ' + opp.pos + '!');
          msg.className = 'game-msg ' + (p.cpu ? 'lose' : 'win');
          msg.textContent = '💥 ' + opp.name + ' sent back home!';
          opp.pos = 0; await tween(opp, 0, 700); opp.x = -0.3; opp.y = 9.5; draw();
          if (!alive) return;
        }
        if (p.pos === 100) {
          over = true; busy = false; renderPlayers();
          msg.className = 'game-msg ' + (p.cpu ? 'lose' : 'win');
          msg.textContent = p.cpu ? '🤖 The computer wins this time!' : '🏆 ' + p.name + ' wins!';
          if (!p.cpu && mode === 'cpu') { var w = +(store('sl-wins') || 0) + 1; store('sl-wins', String(w)); addLog('Total wins vs computer: ' + w); }
          return;
        }
      }
      if (n !== 6) turn = 1 - turn; else addLog(p.name + ' rolled a 6 — roll again!');
      busy = false; renderPlayers();
      if (players[turn].cpu) cpuTimer = setTimeout(roll, 750);
    }
    rollBtn.addEventListener('click', roll);
    el.querySelector('#slNew').addEventListener('click', reset);
    bindSeg(el.querySelector('#slMode'), function (v) { mode = v; store('sl-mode', v); reset(); });
    var onResize = function () { size(); };
    window.addEventListener('resize', onResize);
    document.addEventListener('themechange', draw);
    reset();
    return function () { alive = false; clearTimeout(cpuTimer); window.removeEventListener('resize', onResize); document.removeEventListener('themechange', draw); };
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
    DICT_LOADING = fetch('assets/data/words.json').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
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
    el.innerHTML = head('Word Ladder', 'Change one letter at a time to turn the start word into the goal. Every step must be a real word.',
      seg('wlLvl', [['3', 'Easy'], ['4', 'Medium'], ['5', 'Hard']], level) + '<button class="btn btn-ghost btn-sm" id="wlNew">New puzzle</button>') +
      '<div class="hud"><span class="pill">Steps <b id="wlSteps">0</b></span><span class="pill">Par <b id="wlPar">—</b></span><span class="pill">Time <b id="wlTime">0:00</b></span><span class="pill">Solved <b id="wlSolved">0</b></span></div>' +
      '<div class="wl-target"><div class="wl-word" id="wlStart"></div><span style="color:var(--text-faint)">→</span><div class="wl-word goal" id="wlGoal"></div></div>' +
      '<div class="wl-chain" id="wlChain"></div>' +
      '<form class="wl-form" id="wlForm" autocomplete="off"><input id="wlIn" maxlength="5" aria-label="Next word" spellcheck="false"><button class="btn btn-primary btn-sm" type="submit">Add</button><button class="btn btn-ghost btn-sm" type="button" id="wlUndo">↶ Undo</button><button class="btn btn-ghost btn-sm" type="button" id="wlHint">💡 Hint</button><button class="btn btn-ghost btn-sm" type="button" id="wlGive">Show answer</button></form>' +
      '<div class="game-msg" id="wlMsg"></div>';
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
    function newPuzzle() {
      say('Loading dictionary…');
      loadDict().then(function () {
        var n = +level, L = LEVELS[level], common = new Set(COMMON[n].filter(function (w) { return DICT[n].has(w); }));
        var words = Array.from(common), tries = 0, found = null;
        while (!found && tries++ < 60) {
          var s = words[Math.floor(Math.random() * words.length)], r = bfs(s, common);
          var cands = Object.keys(r.dist).filter(function (w) { return r.dist[w] >= L[1] && r.dist[w] <= L[2]; });
          if (!cands.length) cands = Object.keys(r.dist).filter(function (w) { return r.dist[w] >= 3; });
          if (cands.length) { var g = cands[Math.floor(Math.random() * cands.length)]; found = [s, g]; }
        }
        if (!found) found = n === 3 ? ['cat', 'dog'] : n === 4 ? ['cold', 'warm'] : ['stone', 'shale'];
        start = found[0]; goal = found[1]; chain = [start]; done = false;
        var full = pathTo(bfs(start, DICT[n], goal), goal);
        par = full ? full.length - 1 : '—';
        el.querySelector('#wlPar').textContent = par;
        inp.maxLength = n; inp.value = ''; inp.placeholder = '?'.repeat(n);
        secs = 0; el.querySelector('#wlTime').textContent = '0:00';
        clearInterval(timer); timer = setInterval(function () { if (!done && !document.hidden) { secs++; el.querySelector('#wlTime').textContent = fmt(secs); } }, 1000);
        say(''); render();
      });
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
      if (done) return;
      var n = start.length, last = chain[chain.length - 1], used = new Set(chain);
      var set = new Set(Array.from(DICT[n]).filter(function (w) { return !used.has(w) || w === last; }));
      var p = pathTo(bfs(last, set, goal), goal);
      if (!p) return say('No path from here — try Undo.', 'lose');
      say('💡 Try “' + p[1].toUpperCase() + '” (' + (p.length - 1) + ' step' + (p.length > 2 ? 's' : '') + ' to go)');
    });
    el.querySelector('#wlGive').addEventListener('click', function () {
      var p = pathTo(bfs(start, DICT[start.length], goal), goal);
      if (p) say('One shortest path: ' + p.map(function (w) { return w.toUpperCase(); }).join(' → '));
    });
    el.querySelector('#wlNew').addEventListener('click', newPuzzle);
    bindSeg(el.querySelector('#wlLvl'), function (v) { level = v; store('wl-level', v); newPuzzle(); });
    newPuzzle();
    return function () { clearInterval(timer); };
  }

  /* =====================================================================
     MEMORY MATCH
     ===================================================================== */
  function memory(el) {
    var ICONS = [['🐍', 'Python'], ['🌐', 'HTML'], ['🎨', 'CSS'], ['⚡', 'JavaScript'], ['🐘', 'Postgres'], ['🐙', 'Git'], ['📋', 'Jira'], ['🗂️', 'Trello'], ['🤖', 'AI'], ['🖌️', 'Canva'], ['📢', 'Ads'], ['💾', 'SQLite'], ['🧩', 'Django'], ['🟢', 'Node'], ['📱', 'Xamarin'], ['♟️', 'Chess'], ['🏏', 'Cricket'], ['🚀', 'Launch']];
    var LEVELS = { easy: ['Easy', 4, 3], medium: ['Medium', 4, 4], hard: ['Hard', 6, 6] };
    var level = store('mem-level') || 'medium'; if (!LEVELS[level]) level = 'medium';
    var first, lock, moves, found, total, secs, timer = null, started;
    el.innerHTML = head('Memory Match', 'Flip two cards at a time and find every pair of tools from my stack.',
      seg('memLvl', Object.keys(LEVELS).map(function (k) { return [k, LEVELS[k][0]]; }), level) + '<button class="btn btn-ghost btn-sm" id="memNew">Shuffle</button>') +
      '<div class="hud"><span class="pill">Moves <b id="memMoves">0</b></span><span class="pill">Pairs <b id="memPairs">0</b></span><span class="pill">Time <b id="memTime">0:00</b></span><span class="pill">Best <b id="memBest">—</b></span></div>' +
      '<div class="mem-grid" id="memGrid"></div><div class="game-msg" id="memMsg"></div>';
    var grid = el.querySelector('#memGrid'), msg = el.querySelector('#memMsg');
    function upd() {
      el.querySelector('#memMoves').textContent = moves; el.querySelector('#memPairs').textContent = found + '/' + total;
      var b = best('mem-' + level); el.querySelector('#memBest').textContent = b == null ? '—' : b + ' moves';
    }
    function newGame() {
      var L = LEVELS[level], cols = L[1], rows = L[2]; total = cols * rows / 2;
      var picks = shuffle(ICONS.slice()).slice(0, total), deck = shuffle(picks.concat(picks));
      grid.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)'; grid.style.maxWidth = (cols * 92) + 'px';
      grid.innerHTML = deck.map(function (c) {
        return '<button class="mem-card" data-k="' + c[1] + '" aria-label="Hidden card"><span class="face front">?</span><span class="face back">' + c[0] + '<small>' + c[1] + '</small></span></button>';
      }).join('');
      first = null; lock = false; moves = 0; found = 0; secs = 0; started = false; msg.textContent = ''; msg.className = 'game-msg';
      clearInterval(timer); el.querySelector('#memTime').textContent = '0:00'; upd();
    }
    grid.addEventListener('click', function (e) {
      var c = e.target.closest('.mem-card');
      if (!c || lock || c === first || c.classList.contains('matched')) return;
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
    newGame();
    return function () { clearInterval(timer); };
  }

  /* =====================================================================
     TIC-TAC-TOE
     ===================================================================== */
  function ttt(el) {
    var LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    var diff = store('ttt-diff') || 'hard', mode = 'cpu', b, turn, over, aiTimer = null, starter = 'X';
    var score = { X: 0, O: 0, D: 0 };
    el.innerHTML = head('Tic-Tac-Toe', 'You are X. On “Impossible” the AI uses minimax — the best you can do is draw.',
      seg('tDiff', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Impossible'], ['pvp', '2 Players']], diff) + '<button class="btn btn-ghost btn-sm" id="tNew">New round</button>') +
      '<div class="game-center"><div class="score-row"><div><b id="tsX">0</b><small id="tlX">You (X)</small></div><div><b id="tsD">0</b><small>Draws</small></div><div><b id="tsO">0</b><small id="tlO">AI (O)</small></div></div>' +
      '<div class="ttt" id="tBoard"></div><div class="game-msg" id="tMsg"></div></div>';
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
    function render(w) {
      Array.prototype.forEach.call(board.children, function (c, i) {
        c.className = b[i] ? b[i].toLowerCase() : '';
        if (w && w.line && w.line.indexOf(i) >= 0) c.classList.add('win');
        if (c.dataset.v !== b[i]) { c.innerHTML = b[i] ? '<span>' + b[i] + '</span>' : ''; c.dataset.v = b[i]; }
        c.disabled = over || !!b[i] || (mode === 'cpu' && turn === 'O');
      });
      el.querySelector('#tsX').textContent = score.X; el.querySelector('#tsO').textContent = score.O; el.querySelector('#tsD').textContent = score.D;
      el.querySelector('#tlX').textContent = mode === 'cpu' ? 'You (X)' : 'Player X';
      el.querySelector('#tlO').textContent = mode === 'cpu' ? 'AI (O)' : 'Player O';
    }
    function play(i) {
      if (over || b[i]) return;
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
    board.addEventListener('click', function (e) { var c = e.target.closest('button'); if (c && !c.disabled) play(+c.dataset.i); });
    el.querySelector('#tNew').addEventListener('click', newRound);
    bindSeg(el.querySelector('#tDiff'), function (v) {
      diff = v; mode = v === 'pvp' ? 'pvp' : 'cpu'; store('ttt-diff', v);
      score = { X: 0, O: 0, D: 0 }; starter = 'X'; newRound();
    });
    mode = diff === 'pvp' ? 'pvp' : 'cpu';
    newRound();
    return function () { clearTimeout(aiTimer); };
  }

  /* =====================================================================
     Picker
     ===================================================================== */
  var GAMES = { sudoku: sudoku, snakes: snakes, ladder: ladder, memory: memory, ttt: ttt };
  var cleanup = null;
  function open(name) {
    if (!GAMES[name]) name = 'sudoku';
    if (cleanup) { try { cleanup(); } catch (e) {} }
    stage.innerHTML = '';
    Array.prototype.forEach.call(picker.querySelectorAll('button'), function (b) { b.setAttribute('aria-selected', b.dataset.game === name); });
    cleanup = GAMES[name](stage) || null;
    store('last-game', name);
  }
  picker.addEventListener('click', function (e) { var b = e.target.closest('button[data-game]'); if (b) open(b.dataset.game); });
  picker.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    var bs = Array.prototype.slice.call(picker.querySelectorAll('button')), i = bs.indexOf(document.activeElement); if (i < 0) return;
    e.preventDefault(); var n = bs[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length]; n.focus(); open(n.dataset.game);
  });

  // Mount lazily when the games section approaches the viewport
  var initial = store('last-game') || 'sudoku';
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); if (!stage.firstChild) open(initial); } }, { rootMargin: '400px' });
    io.observe(stage);
  } else open(initial);
  if (location.hash === '#games') open(initial);
})();
