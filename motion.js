/* hanjo motion system, the scripted half (see motion.css).
   - Work drifts: tiles in a work group move at slightly different rates while
     the group scrolls past (desktop with a mouse only).
   - Hover reads: hovering a cropped work frame scrolls its image to the end.
   - Big numbers rise into place the first time they scroll into view. */
(function () {
  if (!window.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var desktop = matchMedia('(min-width: 900px) and (hover: hover)').matches;

  /* Work groups: [container, tiles, rate per tile] */
  var groups = [
    ['.hx-strip', '.hx-row .hx-shot', [-0.06, 0.04, -0.03, 0.05, -0.05]],
    ['.rx-shots', '.rx-shots > .rx-shot', [-0.05, 0.05]],
    ['.wx-board', '.wx-board > *', [-0.03, 0.06]],
    ['.hero-collage', '.hero-collage .ew-track', [-0.18, 0.18]]
  ];

  var active = [];
  groups.forEach(function (g) {
    var box = document.querySelector(g[0]);
    var tiles = document.querySelectorAll(g[1]);
    if (!box || !tiles.length) return;
    tiles.forEach(function (t) { t.setAttribute('data-m-drift', ''); });
    active.push({ box: box, tiles: tiles, rates: g[2] });
  });

  if (desktop && active.length) {
    var queued = false;
    var drift = function () {
      queued = false;
      active.forEach(function (g) {
        var r = g.box.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) return;
        var y = Math.min(r.top, innerHeight) - innerHeight * 0.5;
        g.tiles.forEach(function (el, i) {
          el.style.transform = 'translateY(' + (y * g.rates[i % g.rates.length]).toFixed(1) + 'px)';
        });
      });
    };
    addEventListener('scroll', function () { if (!queued) { queued = true; requestAnimationFrame(drift); } }, { passive: true });
    drift();
  }

  /* Hover reads */
  if (matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.hx-shot, .rx-shot, .wx-phone').forEach(function (frame) {
      var img = frame.querySelector('img');
      if (!img) return;
      frame.setAttribute('data-m-read', '');
      frame.addEventListener('mouseenter', function () {
        var d = img.offsetHeight - frame.clientHeight;
        if (d > 24) { img.style.transitionDuration = Math.min(5, 1.6 + d / 220).toFixed(1) + 's'; img.style.transform = 'translateY(' + (-d) + 'px)'; }
      });
      frame.addEventListener('mouseleave', function () { img.style.transitionDuration = '1.2s'; img.style.transform = ''; });
    });
  }

  /* Big numbers */
  if ('IntersectionObserver' in window) {
    document.querySelectorAll('.hx-num').forEach(function (num) {
      num.setAttribute('data-m-num', '');
      num.classList.add('is-waiting');
      var io = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        num.classList.remove('is-waiting');
      }, { threshold: 0.35 });
      io.observe(num.parentElement || num);
    });
  }

  /* Reveal: a result or a process line arrives once as it scrolls in.
     Checked on scroll as well as by IntersectionObserver, so nothing can
     stay hidden if one of them doesn't fire. */
  var waiting = [];
  document.querySelectorAll('[data-pl-rise], [data-pl-track]').forEach(function (el) {
    if (el.getBoundingClientRect().top < innerHeight * 0.85) return;
    el.classList.add('is-waiting');
    waiting.push(el);
  });
  if (waiting.length) {
    var reveal = function (el) {
      el.classList.remove('is-waiting');
      waiting = waiting.filter(function (w) { return w !== el; });
      if (!waiting.length) removeEventListener('scroll', check);
    };
    var check = function () {
      waiting.slice().forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < innerHeight * 0.85 && r.bottom > 0) reveal(el);
      });
    };
    addEventListener('scroll', check, { passive: true });
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); reveal(e.target); } });
      }, { threshold: 0.2 });
      waiting.forEach(function (el) { io.observe(el); });
    }
  }
})();

/* Pill: the mark from the logo follows the pointer. It leans and stretches with
   speed, opens into words over work and the main button, and steps aside for
   links and form fields so it never covers what someone is reading. */
(function () {
  if (!window.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  var WORDS = {
    en: { work: 'Take a look', talk: 'We reply by email' },
    ja: { work: '中身を見る', talk: 'メールでお返事します' }
  };
  var pill = document.createElement('div');
  pill.className = 'm-pill';
  pill.setAttribute('aria-hidden', 'true');
  pill.innerHTML = '<div class="m-pill-in"><span></span></div>';
  var box = pill.firstChild, word = box.firstChild;
  document.body.appendChild(pill);

  var tx = 0, ty = 0, x = 0, y = 0, vx = 0, vy = 0, raf = 0, last = 0, seen = false, open = false, press = 1, width = 10, dock = null;

  function dark(el) {
    for (; el && el.nodeType === 1; el = el.parentElement) {
      var c = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) || []).map(Number);
      if (c.length >= 3 && (c.length < 4 || c[3] > 0.6)) return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 < 110;
    }
    return false;
  }
  function look(el) {
    if (!el || !el.closest) return;
    var talk = el.closest('.pl-btn[href*="/contact"], .nav-cta[href*="/contact"]');
    var work = !talk && el.closest('[data-m-read]');
    var aside = !talk && !work && el.closest('a, button, input, textarea, select, label, summary, iframe');
    var w = WORDS[document.documentElement.lang === 'ja' ? 'ja' : 'en'];
    open = !!(talk || work);
    dock = talk || null;                      /* beside a button, sit just under it */
    if (open) { word.textContent = talk ? w.talk : w.work; width = word.offsetWidth; } else width = 10;
    box.style.width = width + 'px';
    pill.classList.toggle('is-open', open);
    pill.classList.toggle('is-hidden', !!aside);
    pill.classList.toggle('is-light', dark(talk ? talk.parentElement : el));
  }
  function frame(now) {
    var dt = Math.min(2, (now - last) / 16.7 || 1); last = now;
    var h = open ? 34 : 22;
    var gx = tx + 16, gy = ty + 18;
    if (gx + width > innerWidth - 8) gx = tx - 12 - width;
    if (dock) gy = dock.getBoundingClientRect().bottom + 8;
    if (gy + h > innerHeight - 8) gy = (dock ? dock.getBoundingClientRect().top - 8 : ty - 12) - h;
    var k = 1 - Math.pow(0.8, dt);
    vx = (gx - x) * k; vy = (gy - y) * k;
    x += vx; y += vy; press += (1 - press) * k;
    var speed = Math.min(1, Math.hypot(vx, vy) / 38);
    var lean = open ? 0 : Math.atan2(vy, vx) * 57.3 + 90;
    if (lean > 90) lean -= 180;
    var pull = open ? 0 : speed;
    pill.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0) rotate(' + (lean * Math.min(1, pull * 2.5)).toFixed(1) + 'deg) scale(' + ((1 - pull * 0.35) * press).toFixed(3) + ',' + ((1 + pull * 0.9) * press).toFixed(3) + ')';
    var busy = Math.abs(gx - x) + Math.abs(gy - y) > 0.2 || 1 - press > 0.005;
    raf = busy ? requestAnimationFrame(frame) : 0;
  }
  function go() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    tx = e.clientX; ty = e.clientY;
    if (!seen) { seen = true; x = tx + 16; y = ty + 18; look(e.target); }
    pill.classList.add('is-on'); go();
  }, { passive: true });
  document.addEventListener('pointerover', function (e) { if (e.pointerType === 'mouse') { look(e.target); go(); } }, { passive: true });
  addEventListener('pointerdown', function () { press = 0.8; go(); }, { passive: true });
  document.documentElement.addEventListener('mouseleave', function () { pill.classList.remove('is-on'); seen = false; });
})();

/* Header: hairline appears once the page moves */
(function () {
  var nav = document.querySelector('body > nav');
  if (!nav) return;
  var on = false;
  var set = function () { var s = scrollY > 4; if (s !== on) { on = s; nav.classList.toggle('is-scrolled', s); } };
  addEventListener('scroll', set, { passive: true });
  set();
})();
