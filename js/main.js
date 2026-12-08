/* Portfolio interactions: theme, nav, reveal, counters, hero canvas, filters, form */
(function () {
  'use strict';
  var root = document.documentElement;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  window.siteStore = store;

  function toast(msg) {
    var t = $('#toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  window.siteToast = toast;

  /* ---------- Theme: system (default) -> light -> dark ---------- */
  var icons = {
    system: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    dark: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'
  };
  var labels = { system: 'System', light: 'Light', dark: 'Dark' };
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function currentMode() { var t = store('theme'); return t === 'light' || t === 'dark' ? t : 'system'; }
  function isDark() { var m = currentMode(); return m === 'dark' || (m === 'system' && mq.matches); }
  window.siteIsDark = isDark;
  function applyTheme(mode) {
    if (mode === 'system') { root.removeAttribute('data-theme'); store('theme', null); }
    else { root.setAttribute('data-theme', mode); store('theme', mode); }
    $('#themeIcon').innerHTML = icons[mode];
    $('#themeLabel').textContent = labels[mode];
    $('#themeBtn').title = mode === 'system' ? 'Theme: follows your system (' + (mq.matches ? 'dark' : 'light') + ')' : 'Theme: ' + mode;
    document.dispatchEvent(new CustomEvent('themechange'));
  }
  applyTheme(currentMode());
  $('#themeBtn').addEventListener('click', function () {
    var order = ['system', 'light', 'dark'];
    var next = order[(order.indexOf(currentMode()) + 1) % 3];
    applyTheme(next);
    toast(next === 'system' ? 'Theme follows your system (' + (mq.matches ? 'dark' : 'light') + ')' : labels[next] + ' theme');
  });
  // Live-update when the visitor's OS theme changes
  var onSys = function () { if (currentMode() === 'system') applyTheme('system'); };
  if (mq.addEventListener) mq.addEventListener('change', onSys); else if (mq.addListener) mq.addListener(onSys);

  /* ---------- Nav ---------- */
  var nav = $('#nav'), links = $('#navLinks'), menuBtn = $('#menuBtn'), prog = $('#progress');
  menuBtn.addEventListener('click', function () {
    var open = links.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', open);
  });
  $$('#navLinks a').forEach(function (a) { a.addEventListener('click', function () { links.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }); });
  var sections = $$('main section[id]');
  function onScroll() {
    var y = window.scrollY;
    nav.classList.toggle('scrolled', y > 10);
    var h = document.documentElement.scrollHeight - window.innerHeight;
    prog.style.width = (h > 0 ? (y / h) * 100 : 0) + '%';
    var cur = '';
    sections.forEach(function (s) { if (s.offsetTop - 120 <= y) cur = s.id; });
    $$('#navLinks a').forEach(function (a) { a.classList.toggle('active', a.getAttribute('href') === '#' + cur); });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- Typed roles ---------- */
  var roles = ['Project Manager @ Fynova Technologies', 'Product Owner @ Akshavi Inc', 'Lecturer @ Swastik College', 'Python / Django Developer', 'Chess player & problem solver'];
  var tEl = $('#typed'), ri = 0, ci = 0, del = false;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function type() {
    var r = roles[ri];
    if (reduce) { tEl.textContent = r; ri = (ri + 1) % roles.length; return setTimeout(type, 2500); }
    tEl.textContent = r.slice(0, ci);
    if (!del && ci < r.length) { ci++; return setTimeout(type, 55); }
    if (!del) { del = true; return setTimeout(type, 1600); }
    if (ci > 0) { ci--; return setTimeout(type, 25); }
    del = false; ri = (ri + 1) % roles.length; setTimeout(type, 300);
  }
  type();

  /* ---------- Reveal, counters, bars ---------- */
  function countUp(el) {
    var to = +el.dataset.to, start = null;
    function step(ts) { if (!start) start = ts; var p = Math.min((ts - start) / 1200, 1); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
  }
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var el = e.target; el.classList.add('in');
        $$('.count', el).forEach(countUp);
        $$('.bar', el).forEach(function (b) { $('.bar-fill', b).style.width = b.dataset.v + '%'; });
        io.unobserve(el);
      });
    }, { threshold: 0.12 });
    $$('.reveal').forEach(function (el) { io.observe(el); });
  } else {
    $$('.reveal').forEach(function (el) { el.classList.add('in'); });
  }

  /* ---------- Hero tilt ---------- */
  var card = $('#heroCard');
  if (card && !reduce) {
    card.addEventListener('mousemove', function (e) {
      var r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      card.style.transform = 'perspective(800px) rotateY(' + x * 10 + 'deg) rotateX(' + -y * 10 + 'deg)';
    });
    card.addEventListener('mouseleave', function () { card.style.transform = ''; });
  }

  /* ---------- Hero particle network (theme aware, follows pointer) ---------- */
  var cv = $('#hero-canvas');
  if (cv && cv.getContext) {
    var ctx = cv.getContext('2d'), W = 0, H = 0, pts = [], mouse = { x: -999, y: -999 }, dpr = Math.min(window.devicePixelRatio || 1, 2), col = {}, running = true;
    function readCols() { var cs = getComputedStyle(root); col.a = cs.getPropertyValue('--accent').trim(); col.b = cs.getPropertyValue('--accent-2').trim(); col.line = isDark() ? '255,255,255' : '20,18,30'; }
    function size() {
      W = cv.offsetWidth; H = cv.offsetHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(90, (W * H) / 16000)); pts = [];
      for (var i = 0; i < n; i++) pts.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .4, vy: (Math.random() - .5) * .4, r: Math.random() * 1.8 + .8, c: Math.random() > .5 });
    }
    function frame() {
      if (!running) return;
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i];
        if (!reduce) { p.x += p.vx; p.y += p.vy; }
        if (p.x < 0 || p.x > W) p.vx *= -1; if (p.y < 0 || p.y > H) p.vy *= -1;
        var dx = p.x - mouse.x, dy = p.y - mouse.y, d = Math.sqrt(dx * dx + dy * dy);
        if (d < 120) { p.x += dx / d * 1.2; p.y += dy / d * 1.2; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fillStyle = p.c ? col.a : col.b; ctx.globalAlpha = .7; ctx.fill();
        for (var j = i + 1; j < pts.length; j++) {
          var q = pts[j], ex = p.x - q.x, ey = p.y - q.y, e = ex * ex + ey * ey;
          if (e < 12000) { ctx.globalAlpha = (1 - e / 12000) * .18; ctx.strokeStyle = 'rgb(' + col.line + ')'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
        }
      }
      ctx.globalAlpha = 1;
      requestAnimationFrame(frame);
    }
    readCols(); size(); frame();
    window.addEventListener('resize', size);
    document.addEventListener('themechange', readCols);
    var hero = $('#home');
    hero.addEventListener('pointermove', function (e) { var r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; });
    hero.addEventListener('pointerleave', function () { mouse.x = mouse.y = -999; });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { var was = running; running = en[0].isIntersecting; if (running && !was) frame(); }).observe(hero);
  }

  /* ---------- Experience: filter + expand ---------- */
  $$('#expFilter button').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('#expFilter button').forEach(function (x) { x.setAttribute('aria-selected', x === b); });
      var f = b.dataset.f;
      $$('#timeline .t-item').forEach(function (it) { it.classList.toggle('hide', f !== 'all' && it.dataset.type !== f); });
    });
  });
  $$('#timeline .t-card').forEach(function (c) {
    c.setAttribute('tabindex', '0');
    var toggle = function () { c.parentNode.classList.toggle('open'); };
    c.addEventListener('click', toggle);
    c.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  });

  /* ---------- Projects filter ---------- */
  $$('#projFilter button').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('#projFilter button').forEach(function (x) { x.classList.toggle('on', x === b); });
      var f = b.dataset.f;
      $$('#projectsGrid .project').forEach(function (p) { p.classList.toggle('hide', f !== 'all' && p.dataset.tags.split(' ').indexOf(f) < 0); });
    });
  });

  /* ---------- Contact form (Netlify Forms) ---------- */
  var form = $('#contactForm'), status = $('#formStatus');
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    status.className = 'form-status'; status.textContent = 'Sending…';
    var body = new URLSearchParams(new FormData(form)).toString();
    fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body })
      .then(function (r) {
        if (!r.ok) throw new Error(r.status);
        form.reset(); status.className = 'form-status ok'; status.textContent = 'Thanks! Your message was sent.';
      })
      .catch(function () {
        status.className = 'form-status bad';
        status.innerHTML = 'Could not send right now — please email <a href="mailto:magarprisu4747@gmail.com" style="text-decoration:underline">magarprisu4747@gmail.com</a>.';
      });
  });

  /* ---------- Footer ---------- */
  $('#year').textContent = new Date().getFullYear();
  $('#copyLink').addEventListener('click', function () {
    var url = 'https://sainithapamagar.com.np';
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast('Link copied'); }, function () { toast(url); });
    else toast(url);
  });
})();
