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

/* Hero loop: the pointer leads the customer round. They glide along the ring
   toward the pointer; each station lights and shows its moment as they arrive.
   Let go and they come back to the start. */
(function () {
  var ring = document.querySelector('.pl-ring--hero');
  if (!ring || !window.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  var area = ring.closest('.pl-hero') || ring;
  var token = ring.querySelector('.pl-token'), arc = ring.querySelector('.pl-ring-prog');
  var nodes = ring.querySelectorAll('.pl-node'), cards = ring.querySelectorAll('.pl-msg');
  var at = 0, want = 0, near = -1, speed = 0, led = false, raf = 0, last = 0;     /* at, want: turns, 0 = Ads, clockwise */

  function gap(a, b) { return ((((b - a) % 1) + 1.5) % 1) - 0.5; }      /* the shorter way round */
  function station(n) {
    if (n === near) return;
    near = n;
    nodes.forEach(function (el, i) { el.classList.toggle('is-near', i === n); });
    cards.forEach(function (el, i) { el.classList.toggle('is-near', i === n); });
  }
  /* take over mid-trip without a jump: start from wherever the trip had got to */
  function take() {
    if (ring.classList.contains('is-play')) {
      var m = getComputedStyle(token).transform.match(/matrix\(([^)]+)\)/);
      if (m) { m = m[1].split(','); at = Math.atan2(+m[1], +m[0]) / 6.28319; }
      arc.style.strokeDashoffset = getComputedStyle(arc).strokeDashoffset;
      ring.classList.remove('is-play');
      void ring.offsetWidth;
      arc.style.transition = 'stroke-dashoffset .7s cubic-bezier(.2, .8, .2, 1)';
      arc.style.strokeDashoffset = '0';
    }
    led = true;
    station(((Math.round(at * 4) % 4) + 4) % 4);
    ring.classList.add('is-led');
  }
  /* a spring with no bounce: picks up speed gently and settles gently */
  function step(now) {
    var t = Math.min(0.034, (now - last) / 1000 || 0.016), w = led ? 9 : 6; last = now;
    var d = gap(at, want), done = Math.abs(d) < 0.0006 && Math.abs(speed) < 0.004;
    speed = done ? 0 : (speed + w * w * d * t) / (1 + 2 * w * t);
    at = done ? want : at + speed * t;
    token.style.transform = 'rotate(' + (at * 360).toFixed(2) + 'deg)';
    if (led) for (var i = 0; i < 4; i++) if (Math.abs(gap(at, i / 4)) < 0.07) station(i);
    raf = done ? 0 : requestAnimationFrame(step);
  }
  function go() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } }
  function leave() { if (!led) return; led = false; want = 0; near = -1; ring.classList.remove('is-led'); go(); }

  area.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    var r = ring.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
    var far = Math.sqrt(dx * dx + dy * dy) / r.width;
    if (far > 0.62) { leave(); return; }
    if (far < 0.1) return;                                              /* too close to the middle to mean a direction */
    if (!led) take();
    want = Math.atan2(dx, -dy) / 6.28319;
    go();
  }, { passive: true });
  area.addEventListener('pointerleave', leave);
})();

/* Answers: a Q&A answer glides open and closed instead of snapping. A second
   click mid-way turns it round from where it is. */
(function () {
  if (!window.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate) return;
  var EASE = 'cubic-bezier(.32, .72, 0, 1)';
  document.querySelectorAll('.pl-faq details').forEach(function (item) {
    var head = item.querySelector('summary'), run = null, opening = item.open;
    if (!head) return;
    head.addEventListener('click', function (e) {
      e.preventDefault();
      var from = item.offsetHeight, words = [].filter.call(item.children, function (c) { return c !== head; });
      var shown = run && words[0] ? +getComputedStyle(words[0]).opacity : (item.open ? 1 : 0);
      if (run) run.forEach(function (a) { a.cancel(); });
      opening = item.open ? !opening : true;
      item.open = true;
      item.classList.toggle('is-closing', !opening);
      var edge = item.offsetHeight - item.clientHeight;
      var to = opening ? item.offsetHeight : head.offsetHeight + edge;
      var time = Math.round(Math.min(560, 380 + Math.abs(to - from) * 0.6));
      item.style.overflow = 'hidden';
      item.style.boxSizing = 'border-box';
      run = [item.animate({ height: [from + 'px', to + 'px'] }, { duration: time, easing: EASE, fill: 'forwards' })];
      words.forEach(function (w) {
        run.push(w.animate({ opacity: [shown, opening ? 1 : 0] }, { duration: opening ? time : time * 0.5, easing: 'ease', fill: 'forwards' }));
      });
      var mine = run;
      run[0].onfinish = function () {
        if (run !== mine) return;
        if (!opening) item.open = false;
        item.classList.remove('is-closing');
        item.style.overflow = item.style.boxSizing = '';
        run = null;
        mine.forEach(function (a) { a.cancel(); });
      };
    });
  });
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
