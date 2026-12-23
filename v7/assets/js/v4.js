/* V4 (Charlotte, 10 Dec 2026): the two new pieces of behaviour V4 adds to V2. Plain JS, no dependencies, one file,
   so each ports to its own Astro island: Flow (How it works), Voices (the partner quotes) and Parallax (the photos).
   Every V4 look is in v4.css; V2's own scripts are unchanged. */
(function () {
  'use strict';
  var RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var NS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function onScreen(node, cb, threshold) {
    if (!('IntersectionObserver' in window)) { cb(true); return; }
    new IntersectionObserver(function (es) { es.forEach(function (e) { cb(e.isIntersecting); }); },
      { threshold: threshold || 0 }).observe(node);
  }
  var easeIO = function (t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };
  var clamp01 = function (t) { return t < 0 ? 0 : t > 1 ? 1 : t; };

  /* ---------- Flow: How it works, a live Precision Points model the visitor drives ----------
     Second pass (Luke, 15 Dec: "where are the more techy playful interactions ... a bit like the gravity site"). The
     first pass was a loop to watch. This one answers the visitor, the way Gravity's operating-model diagram answers its
     index columns:
     - One fixed dot grid runs the width of the three steps. Your supplier's stock sits over "We buy", the block we hold
       (with a 12-tick rule for the copy's "up to 12 months") over "We hold", and your line over "You pull".
     - One visual grammar (fourth pass): size says unit or place (a unit is a full dot, a place or the field a fine
       one); colour says whose (purple ours, ink yours); outline says not bought yet (the supplier's).
     - The three steps, and the three sentences of the heading, drive it: hover, focus or tap one and that stage comes
       forward while the others step back. Left alone and on screen it plays buy, hold, pull in turn, the keyline over
       the current step filling as it goes.
     - The stock is live. Buying sends units from the supplier into the block; holding counts the rule tick by tick;
       pulling sends units to you. Click (or press Enter on) the held block and you pull a unit yourself: it travels to
       you, and a moment later we buy its replacement. Found, not announced.
     - Over the block, the unit nearest the pointer swells: the one a click would pull. (The field itself stays still:
       the hero's field already answers the pointer, and a page never plays the same trick twice.)
     - Any explicit choice (click, tap, Enter, a pull) ends the self-play: the chosen stage plays to its rest and stays.
     Stock keeps to the grid: along its row, across on the middle row, then up its column (straight lines, guidelines p31, p32).
     Reduced motion: no autoplay and nothing travels; the steps still switch stage and a pull still moves a unit, at once.
     rAF runs only while the section is on screen. Rebuilt on resize; the stock survives the rebuild. */
  function Flow(host) {
    var how = host.closest('.how');
    var steps = [].slice.call(how.querySelectorAll('.step'));
    var title = how.querySelector('.h2');
    var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    var DUR = [5200, 7000, 5600];                          // ms on each stage when it plays itself
    var BUY = 430, PULL = 520, LIFE = 7000;                // ms between units; how long a pulled unit stays with you
    var svg, G = null, pullBtn, lastW = 0;
    var stage = -1, stageT = 0, local = 0, held = false, full = false, visible = false, raf = 0, last = 0, clock = 0;
    var B = [], C = [], movers = [], tBuy = 0, tPull = 0, tUse = 0, owed = 0, quota = 0, aNext = 0, near = -1, tickAt = -1, auto = true, paused = false;

    /* ---- the steps become the controls ---- */
    var btns = steps.map(function (li, i) {
      var h = li.querySelector('.step__title'), b = document.createElement('button');
      b.type = 'button'; b.className = 'step__btn'; b.setAttribute('aria-pressed', 'false');
      while (h.firstChild) b.appendChild(h.firstChild);
      h.appendChild(b);
      var p = document.createElement('span'); p.className = 'step__prog'; p.setAttribute('aria-hidden', 'true');
      li.insertBefore(p, li.firstChild);
      b.addEventListener('click', function () { choose(i); });
      b.addEventListener('focus', function () { var kb = true; try { kb = b.matches(':focus-visible'); } catch (e) {} if (kb) hold(true); setStage(i); });
      b.addEventListener('blur', function () { hold(false); });
      if (fine) li.addEventListener('pointerenter', function () { hold(true); setStage(i); });
      return b;
    });
    // the heading's three sentences (motion.js re-splits the heading on resize, so this is delegated)
    if (title) {
      var clauseOf = function (e) { var c = e.target.closest && e.target.closest('[data-clause]'); return c ? +c.getAttribute('data-clause') : -1; };
      if (fine) title.addEventListener('pointerover', function (e) { var n = clauseOf(e); if (n >= 0) { hold(true); setStage(n); } });
      title.addEventListener('click', function (e) { var n = clauseOf(e); if (n >= 0) choose(n); });
    }
    how.addEventListener('pointerleave', function () { hold(false); });

    // someone is driving (pointer on a step, or keyboard focus): the stage stays put, its keyline full. On release the
    // line stays full for a beat, then it plays on from there.
    function hold(v) {
      if (v === held) return;
      held = v; how.classList.toggle('is-held', v);
      if (v) { if (stage >= 0) steps[stage].style.setProperty('--p', 1); }
      else if (auto) { full = true; stageT = Math.max(stageT, DUR[stage] - 1500); }
      kick();
    }
    // an explicit choice (click, tap, Enter, or pulling a unit) ends the self-play for good, as the quotes' tabs do:
    // the chosen stage plays to its rest and stays. This is also how the motion is stopped (WCAG 2.2.2).
    function choose(n) {
      auto = false; how.classList.add('is-chosen');
      setStage(n, true);
      quota = n === 2 && G ? Math.min(count(1), Math.max(3, count(1) - Math.floor(G.n / 2))) : 0;
    }

    function setStage(n, again) {
      if (n === stage && !again) return;
      var same = n === stage;
      stage = n; stageT = 0; local = 0; tickAt = -1; full = false;
      how.setAttribute('data-stage', n);
      btns.forEach(function (b, i) { b.setAttribute('aria-pressed', i === n ? 'true' : 'false'); });
      steps.forEach(function (li, i) { li.classList.toggle('is-active', i === n); li.style.setProperty('--p', i === n && (RM || held || !auto) ? 1 : 0); });
      if (G) G.ticks.forEach(function (t) { t.classList.toggle('is-lit', RM && n === 1); t.classList.remove('is-now'); });
      if (RM && G && !(same && n === 2)) { if (n === 0) { while (buy()) {} } else if (n === 2) { pull(); pull(); pull(); } }   // nothing travels: the stage simply shows its result
      kick();
    }

    /* ---- geometry ---- */
    function build() {
      var W = host.clientWidth;
      if (!W || W === lastW) return;
      lastW = W;
      var hb = host.getBoundingClientRect(), L = steps.map(function (s) { return s.getBoundingClientRect().left - hb.left; });
      var side = L.length === 3 && L[1] > L[0] + 40;       // the steps sit side by side
      var want = W >= 1100 ? 40 : W >= 700 ? 32 : 21;
      var bh = 5, rows = 7, mid = 3, s, b0, c0, nCols, bw;
      if (side) {                                          // the pitch snaps to the step columns: each block starts on its step's text edge
        var per = Math.max(8, Math.round(L[1] / want));
        s = L[1] / per; bw = Math.min(6, per - 4);
        b0 = per; c0 = Math.round(L[2] / s);
        nCols = Math.floor((W - s * .4) / s) + 1;
      } else {                                             // stacked steps: three even zones
        nCols = Math.floor((W - want * .4) / want) + 1;
        bw = nCols >= 20 ? 5 : 3;
        if ((nCols - bw) % 2) nCols--;                     // an even split, so the two lines are the same length
        s = (W - want * .4) / (nCols - 1);
        b0 = Math.round((nCols - bw) / 2); c0 = nCols - bw;
      }
      var ur = Math.max(3.4, Math.min(7, s * .17)), fr = Math.max(1.2, s * .045), x0 = s * .2;
      var pad = Math.round(s * .7), H = pad * 2 + s * (rows - 1);
      var X = function (i) { return x0 + i * s; }, Y = function (j) { return pad + j * s; }, ym = Y(mid);
      function block(c) { var a = []; for (var i = 0; i < bw; i++) for (var j = 0; j < bh; j++) a.push({ x: X(c + i), y: Y(1 + j), k: i + j }); return a; }
      var SA = block(0), SB = block(b0), SC = block(c0), n = bw * bh;
      // the stock aligns with each step's text edge (all three clusters do). Fourth pass (Luke, 15 Dec: "it does need
      // some refinement so it all feels very clear and expertly designed"): no frame round the block (it hung 12px off
      // the keyline and was the drawing's one box); the block is named, ruled and live, which says "held" without it.
      // fx..fy..fw..fh is still the block's area: the pull button's target and the pointer's hot zone.
      var fx = X(b0) - s / 2, fy = Y(1) - s / 2, fw = bw * s, fh = bh * s;
      var AB = { x1: X(bw - 1) + s * .5, x2: X(b0) - s * .5 }, BC = { x1: X(b0 + bw - 1) + s * .5, x2: X(c0) - s * .5 };
      var yR = Y(rows - 1) + (s >= 30 ? 5 : 3), tMaj = s >= 30 ? 11 : 7, tMin = s >= 30 ? 6 : 4, fs = 12;   // 12px at every pitch (V4 QA, 15 Dec: 11px on phones was under the page's smallest text)

      if (svg) host.removeChild(svg);
      if (pullBtn) host.removeChild(pullBtn);
      svg = el('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true', focusable: 'false' }, host);
      var defs = el('defs', {}, svg);
      [['fl-gab', AB], ['fl-gbc', BC]].forEach(function (d) {
        var g = el('linearGradient', { id: d[0], gradientUnits: 'userSpaceOnUse', x1: d[1].x1, y1: 0, x2: d[1].x2, y2: 0 }, defs);
        el('stop', { offset: 0, 'stop-color': '#5A266E', 'stop-opacity': .12 }, g);
        el('stop', { offset: 1, 'stop-color': '#5A266E', 'stop-opacity': 1 }, g);
      });
      // the field: the stock's five rows only, the width of the steps. Fourth pass: nothing on the names' row or the
      // rule's row (each has its own job), and the two transfer lines run clean, no dots under them.
      var gF = el('g', { 'class': 'fl-field' }, svg);
      var rx0 = X(b0) - ur, rx1 = X(b0 + bw - 1) + ur, lab0 = rx1 + 12;
      for (var i = 0; i < nCols; i++) for (var j = 1; j <= bh; j++) {
        var x = X(i);
        if (i < bw || (i >= b0 && i < b0 + bw) || (i >= c0 && i < c0 + bw)) continue;
        if (j === mid && ((x > AB.x1 - 2 && x < AB.x2 + 2) || (x > BC.x1 - 2 && x < BC.x2 + 2))) continue;
        el('circle', { cx: x, cy: Y(j), r: fr, 'class': 'fl-dot' }, gF);
      }
      function units(g, S, cls, r) { return S.map(function (p) { var c = el('circle', { cx: p.x, cy: p.y, r: r, 'class': cls }, g); c.style.setProperty('--k', p.k); return c; }); }
      // A: your supplier's stock (not ours yet, so drawn in outline), and the line it leaves by
      var gA = el('g', { 'class': 'fl-g fl-g--a' }, svg);
      el('line', { x1: AB.x1, y1: ym, x2: AB.x2, y2: ym, stroke: 'url(#fl-gab)', pathLength: 1, 'class': 'fl-line' }, gA);
      var au = units(gA, SA, 'fl-u is-on', ur - .65);
      // B: the block we hold
      var gB = el('g', { 'class': 'fl-g fl-g--b' }, svg);
      SB.forEach(function (p) { el('circle', { cx: p.x, cy: p.y, r: fr, 'class': 'fl-slot' }, gB); });
      var bu = units(gB, SB, 'fl-u', ur);
      // the 12-month rule under it, the width of the stock (its first unit's edge to its last's)
      var gR = el('g', { 'class': 'fl-g fl-g--r' }, svg), ticks = [];
      for (var t = 0; t <= 12; t++) {
        var tx = rx0 + (rx1 - rx0) * t / 12, major = t % 6 === 0;
        var tk = el('line', { x1: tx, y1: yR, x2: tx, y2: yR + (major ? tMaj : tMin), 'class': 'fl-tick' + (major ? ' fl-tick--major' : '') }, gR);
        tk.style.setProperty('--k', t); ticks.push(tk);
      }
      var lab = el('text', { x: lab0, y: yR + tMaj, 'class': 'fl-label', 'font-size': fs }, svg); lab.textContent = '12 months';   // outside the group: it never dims
      // C: your line, and the line stock reaches it by
      var gC = el('g', { 'class': 'fl-g fl-g--c' }, svg);
      el('line', { x1: BC.x1, y1: ym, x2: BC.x2, y2: ym, stroke: 'url(#fl-gbc)', pathLength: 1, 'class': 'fl-line fl-line--pull' }, gC);
      SC.forEach(function (p) { el('circle', { cx: p.x, cy: p.y, r: fr, 'class': 'fl-slot' }, gC); });   // your line's places, waiting (one size of place throughout)
      var cu = units(gC, SC, 'fl-u', ur);
      var gM = el('g', { 'class': 'fl-movers' }, svg);
      // whose stock it is, over each cluster (third pass; the fresh read: "nothing on the drawing says who owns it").
      // Studio copy, logged in docs/copy-notes.md. Where the steps stack under the drawing, their numbers lead the
      // names, so 01 02 03 key the clusters to the steps; side by side each cluster already sits over its own step.
      ['Supplier', 'Invensa', 'You'].forEach(function (name, k) {
        var c = [0, b0, c0][k];
        var t = el('text', { x: X(c) - ur, y: Y(0) + 4, 'class': 'fl-key', 'data-i': k }, svg);
        if (!side) { var n = el('tspan', { 'class': 'fl-key__n' }, t); n.textContent = '0' + (k + 1) + '  '; }
        var o = el('tspan', {}, t); o.textContent = name;
      });

      // the block is a button: click it (or press Enter) to pull a unit
      pullBtn = document.createElement('button');
      pullBtn.type = 'button'; pullBtn.className = 'fl-pull'; pullBtn.setAttribute('aria-label', 'Pull a unit of stock');
      pullBtn.style.cssText = 'left:' + fx + 'px;top:' + fy + 'px;width:' + fw + 'px;height:' + fh + 'px';
      pullBtn.addEventListener('click', function (e) {
        var k = -1;
        if (e.detail) { var r = host.getBoundingClientRect(); k = nearest(e.clientX - r.left, e.clientY - r.top); }
        userPull(k);
      });
      host.appendChild(pullBtn);

      // stock moves through the block: it comes in on the supplier's side and leaves on yours, middle row first
      var inO = [], outO = [];
      for (var c = 0; c < bw; c++) [2, 1, 3, 0, 4].forEach(function (r) { inO.push(c * bh + r); outO.push((bw - 1 - c) * bh + r); });
      // stock survives a rebuild; a new size of block starts half full
      movers.forEach(function (m) { m.done(true); }); movers = [];
      if (B.length !== n) { B = []; C = []; for (var q = 0; q < n; q++) { B.push(0); C.push({ s: 0, t: 0 }); } for (q = 0; q < Math.ceil(n / 2); q++) B[inO[q]] = 1; }
      B.forEach(function (v, k) { if (v === 2) B[k] = 0; bu[k].classList.toggle('is-on', B[k] === 1); });
      C.forEach(function (v, k) { if (v.s === 2) v.s = 0; cu[k].classList.toggle('is-on', v.s === 1); });
      G = { W: W, H: H, s: s, ur: ur, fr: fr, ym: ym, SA: SA, SB: SB, SC: SC, AB: AB, BC: BC, au: au, bu: bu, cu: cu, ticks: ticks, gM: gM, gC: gC,
            fx: fx, fy: fy, fw: fw, fh: fh, n: n, inO: inO, outO: outO };
      if (stage === 1 && RM) ticks.forEach(function (tk2) { tk2.classList.add('is-lit'); });
    }

    /* ---- stock ---- */
    function count(v) { var c = 0; for (var k = 0; k < B.length; k++) if (B[k] === v) c++; return c; }
    function nearest(px, py) {
      var best = -1, bd = 1e9;
      for (var k = 0; k < B.length; k++) if (B[k] === 1) { var dx = G.SB[k].x - px, dy = G.SB[k].y - py, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = k; } }
      return best;
    }
    function route(pts) { var Ls = [0]; for (var k = 1; k < pts.length; k++) Ls.push(Ls[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y)); return { pts: pts, L: Ls, len: Ls[Ls.length - 1] }; }
    function at(r, u) {
      var d = u * r.len, k = 1; while (k < r.L.length - 1 && r.L[k] < d) k++;
      var a = r.pts[k - 1], b = r.pts[k], f = (d - r.L[k - 1]) / ((r.L[k] - r.L[k - 1]) || 1);
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    // a unit in flight keeps to the grid: along its row, down to the middle row, across, then up its column to its place
    function send(pts, line, done) {
      var node = el('circle', { r: G.ur, 'class': 'fl-mover' }, G.gM);
      var tail = el('line', { 'class': 'fl-tail', y1: G.ym, y2: G.ym }, G.gM);
      var r = route(pts);
      var m = { r: r, t: 0, ms: 650 + r.len * 1.7, node: node, tail: tail, line: line, done: function (cut) { if (node.parentNode) { G.gM.removeChild(node); G.gM.removeChild(tail); } done(cut); } };
      movers.push(m); place(m);
    }
    function place(m) {
      var p = at(m.r, easeIO(clamp01(m.t / m.ms)));
      m.node.setAttribute('cx', p.x.toFixed(2)); m.node.setAttribute('cy', p.y.toFixed(2));
      var on = Math.abs(p.y - G.ym) < .5 && p.x > m.line.x1 && p.x < m.line.x2 + 1;      // a short wake, on the straight only
      m.tail.setAttribute('x1', Math.max(m.line.x1, p.x - G.s * 1.4).toFixed(2)); m.tail.setAttribute('x2', p.x.toFixed(2));
      m.tail.style.opacity = on ? .55 : 0;
    }
    function buy() {
      var k = -1; for (var q = 0; q < G.n; q++) if (B[G.inO[q]] === 0) { k = G.inO[q]; break; }
      if (k < 0) return false;
      var a = G.outO[aNext++ % G.n], an = G.au[a];           // the supplier's units leave from the side nearest the line
      if (RM) { B[k] = 1; G.bu[k].classList.add('is-on'); return true; }
      B[k] = 2;
      an.classList.add('is-away'); setTimeout(function () { an.classList.remove('is-away'); }, 760);
      send([G.SA[a], { x: G.AB.x1, y: G.SA[a].y }, { x: G.AB.x1, y: G.ym }, { x: G.AB.x2, y: G.ym }, { x: G.SB[k].x, y: G.ym }, G.SB[k]], G.AB, function () { B[k] = 1; if (G.bu[k]) G.bu[k].classList.add('is-on'); });
      return true;
    }
    function pull(k) {
      var q;
      if (k == null || k < 0 || B[k] !== 1) { k = -1; for (q = 0; q < G.n; q++) if (B[G.outO[q]] === 1) { k = G.outO[q]; break; } }
      if (k < 0) return false;
      var m = -1, oldest = -1;
      for (q = 0; q < G.n; q++) { var ci = G.inO[q]; if (C[ci].s === 0) { m = ci; break; } if (C[ci].s === 1 && (oldest < 0 || C[ci].t < C[oldest].t)) oldest = ci; }
      if (m < 0) { if (oldest < 0) return false; m = oldest; G.cu[m].classList.remove('is-on'); }   // your line is full: the oldest unit has been used
      B[k] = 0; G.bu[k].classList.remove('is-on', 'is-near'); if (near === k) near = -1;
      var arrive = function (cut) { C[m] = { s: 1, t: clock }; if (G.cu[m]) G.cu[m].classList.add('is-on'); if (!cut && !RM) ring(G.SC[m]); };
      if (RM) { arrive(true); return true; }
      C[m] = { s: 2, t: 0 };
      send([G.SB[k], { x: G.SB[k].x, y: G.ym }, { x: G.BC.x1, y: G.ym }, { x: G.BC.x2, y: G.ym }, { x: G.SC[m].x, y: G.ym }, G.SC[m]], G.BC, arrive);
      return true;
    }
    function ring(p) {
      var c = el('circle', { cx: p.x, cy: p.y, r: G.ur, 'class': 'fl-pulse' }, G.gC);
      c.addEventListener('animationend', function () { if (c.parentNode) c.parentNode.removeChild(c); });
    }
    function userPull(k) {
      if (!G) return;
      var was = stage;
      auto = false; how.classList.add('is-chosen');
      setStage(2, true); quota = 0;
      if (!(RM && was !== 2) && pull(k)) { owed++; tBuy = 0; }   // we buy its replacement a moment later
      if (RM && owed) { buy(); owed = 0; }
      kick();
    }

    /* ---- the loop ---- */
    function frame(now) {
      raf = 0;
      if (!visible || !G || RM || paused) { last = 0; return; }
      var dt = last ? Math.min(64, now - last) : 16; last = now; clock += dt; local += dt; tBuy += dt; tPull += dt;
      var live = auto || held, busy = false;
      // it plays itself until someone drives it (hover, focus) or chooses a stage (click, tap, Enter, a pull)
      if (auto && !held) {
        stageT += dt;
        if (stageT >= DUR[stage]) setStage((stage + 1) % 3);
        steps[stage].style.setProperty('--p', full ? 1 : Math.min(1, stageT / DUR[stage]).toFixed(4));
      }
      // stock. A chosen stage plays to its rest and stops: the block full, the rule counted once, a few units pulled.
      if (owed > 0) { busy = true; if (tBuy >= 700) { if (buy()) { owed--; tBuy = 0; } else owed = 0; } }
      if (stage === 0) {
        if (tBuy >= BUY && buy()) tBuy = 0;
        if (count(0) > 0) busy = true;
      } else if (stage === 1) {
        var at = Math.floor(local / 430), at12 = live ? at % 19 : Math.min(at, 13), lit = Math.min(12, at12);
        if (at12 !== tickAt) { tickAt = at12; G.ticks.forEach(function (t, k) { t.classList.toggle('is-lit', k <= lit); t.classList.toggle('is-now', k === lit && at12 <= 12); }); }
        if (at12 < 13) busy = true;
      } else {
        if ((live || quota > 0) && tPull >= PULL && count(1) > 0 && pull()) { tPull = 0; if (!live) quota--; }
        if (!live && count(1) === 0) quota = 0;
        if (live && count(1) + count(2) <= G.n * .35 && tBuy >= 900 && buy()) tBuy = 0;      // we keep it stocked
        if (quota > 0) busy = true;
      }
      // what you pulled is used in time, one unit at a time (at rest it stays with you)
      if (live && clock - tUse > 320) {
        var old = -1; for (var q = 0; q < C.length; q++) if (C[q].s === 1 && clock - C[q].t > LIFE && (old < 0 || C[q].t < C[old].t)) old = q;
        if (old >= 0) { C[old].s = 0; G.cu[old].classList.remove('is-on'); tUse = clock; }
      }
      // units in flight
      for (var i = movers.length - 1; i >= 0; i--) {
        var m = movers[i]; m.t += dt;
        if (m.t >= m.ms) { movers.splice(i, 1); m.done(false); } else place(m);
      }
      if (live || busy || movers.length) raf = requestAnimationFrame(frame);
    }
    function kick() { if (visible && !raf && !RM && !paused) { last = 0; raf = requestAnimationFrame(frame); } }

    // over the block, the unit nearest the pointer swells: the one a click would pull
    if (fine) {
      host.addEventListener('pointermove', function (e) {
        if (!G) return;
        var r = host.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, nk = -1;
        if (x > G.fx - 6 && x < G.fx + G.fw + 6 && y > G.fy - 6 && y < G.fy + G.fh + 6) nk = nearest(x, y);
        if (nk !== near) { if (near >= 0 && G.bu[near]) G.bu[near].classList.remove('is-near'); near = nk; if (near >= 0) G.bu[near].classList.add('is-near'); }
      });
      host.addEventListener('pointerleave', function () { if (near >= 0 && G && G.bu[near]) G.bu[near].classList.remove('is-near'); near = -1; });
    }
    build();
    setStage(0);
    how.classList.add('is-live');
    onScreen(how, function (on) { visible = on; kick(); });          // the stage clock runs while any of the section is on screen
    onScreen(host, function (on) {
      if (on && !host.classList.contains('is-drawn')) {
        host.classList.add('is-drawn');                     // lines and frame draw, the stock assembles dot by dot
        setTimeout(function () { host.classList.add('is-ready'); }, 2400);
      }
    }, .2);
    var rt = 0;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { build(); kick(); }, 180); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { lastW = 0; build(); });
    // for the page-level pause control due before launch (WCAG 2.2.2), like V2's pressure drawings
    return {
      play: function () { paused = false; auto = true; how.classList.remove('is-chosen'); kick(); },
      pause: function () { paused = true; }
    };
  }

  /* ---------- HowStrip: How it works, one plain diagram that plays once (V6, 18 Dec) ----------
     Charlotte: V4's animation is "a nice concept" but V2's is "cleaner and easier to understand quicker. Is there a
     compromise?" Nat, 18 Dec: "simple animation, but much less busy than v4 ... much shorter". So: three labelled
     places on one hairline, your supplier, Invensa and you, each a small block of points. Six points leave the supplier
     and arrive with us (We buy), the block is framed (We hold), three leave for you (You pull). Colour says whose they
     are, as in V4: grey with your supplier, Smart Purple while we own them, ink once they are yours. About 4s, once,
     when it comes into view; the heading's lines and the steps light in turn, then everything rests. Nothing loops,
     nothing is clickable. Reduced motion and "Pause motion" show the finished picture. */
  function HowStrip(how) {
    var host = how.querySelector('[data-strip]'), steps = [].slice.call(how.querySelectorAll('.step'));
    if (!host || steps.length !== 3) return null;
    var root = document.documentElement;
    var GREY = [117, 110, 123], PURPLE = [90, 38, 110], INK = [31, 24, 35];
    var ST = [0, 1500, 2600, 4200], BUY = 55, BUYDUR = 620, PULLAT = 2600, PULLGAP = 100, PULLDUR = 650, NU = 18, WIPE = 1400, ST0 = 750;   // the outline starts at 750ms: halfway between starting with the dots (0, V6 first try) and after the last dot has landed (1500)
    var G = null, W = 0, cur = 0, running = false, finished = false, raf = 0, t0 = 0;
    steps.forEach(function (li) {
      var p = document.createElement('span'); p.className = 'step__prog'; p.setAttribute('aria-hidden', 'true');
      li.insertBefore(p, li.firstChild);
    });
    var mix = function (a, b, k) { return 'rgb(' + [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * k); }).join(',') + ')'; };

    /* V4's look at half its weight (Nat, 18 Dec: "a bit closer to v4 but reduce the number of dots, perhaps halfway"):
       V4 held 30 units a block and filled the whole row with faint dots; here each block holds 18 (6 by 3) and the faint
       field is every other dot. Same grid idea: the blocks start on the steps' text edges, the pitch snaps to the columns. */
    function build() {
      var w = Math.round(host.clientWidth);
      if (!w || w === W) return;
      W = w;
      while (host.firstChild) host.removeChild(host.firstChild);
      var hb = host.getBoundingClientRect(), L = steps.map(function (li) { return li.getBoundingClientRect().left - hb.left; });
      var side = L[1] > L[0] + 40;
      var want = w >= 1100 ? 36 : w >= 700 ? 28 : 15, bw = 6, bh = 3, s, X, c0, b0, nC;
      if (side) {
        var per = Math.max(8, Math.round(L[1] / want)); s = L[1] / per; bw = Math.min(6, per - 3);
        b0 = per; c0 = Math.round(L[2] / s);
      } else {
        nC = Math.floor((w - want * .4) / want) + 1; if ((nC - bw) % 2) nC--;
        s = (w - want * .4) / (nC - 1); b0 = Math.round((nC - bw) / 2); c0 = nC - bw;
      }
      var r = Math.max(3, Math.min(6, s * .17)), fr = Math.max(1.2, s * .045), x0 = s * .2;
      nC = Math.floor((w - s * .4) / s) + 1;
      var pad = Math.round(s * .8), ym = pad + s, ly = Math.round(pad + 2 * s + s * .9 + 10), H = ly + 8;
      var gx = function (c) { return x0 + c * s; }, gy = function (j) { return pad + j * s; };
      var cols = [0, b0, c0];
      var inset = s * .6;                                      // the Invensa dots sit inside the grey panel, whose left edge is the step's text edge
      var slot = function (i, k) { return { x: gx(cols[i] + (k % bw)) + (i === 1 ? inset : 0), y: gy(Math.floor(k / bw)) }; };
      var pl = gx(b0) - x0, pr = gx(b0 + bw - 1) + inset + s * .8;
      NU = bw * bh;
      var svg = el('svg', { viewBox: '0 0 ' + w + ' ' + H, width: w, height: H, class: 'hs' }, host);
      var AB = { a: gx(bw - 1) + s * .5, b: pl - 6 }, BC = { a: pr + 6, b: gx(c0) - s * .5 };   // the grey lines stop 6px short of the panel
      // the faint field: every other dot, stock rows only, clear of the blocks and of the two transfer lines
      for (var c = 0; c < nC; c++) for (var j = 0; j < bh; j++) {
        if ((c + j) % 2) continue;
        if (c < bw || (c >= b0 && c < b0 + bw + 1) || (c >= c0 && c < c0 + bw)) continue;
        var x = gx(c);
        if (j === 1 && ((x > AB.a - 2 && x < AB.b + 2) || (x > BC.a - 2 && x < BC.b + 2))) continue;
        el('circle', { cx: x, cy: gy(j), r: fr, class: 'hs-bg' }, svg);
      }
      [AB, BC].forEach(function (d) { if (d.b > d.a) el('line', { x1: d.a, x2: d.b, y1: ym, y2: ym, class: 'hs-line' }, svg); });
      var geo = { x: pl, y: gy(0) - s * .7, w: pr - pl, h: 2 * s + s * 1.4 };
      // a purple outline whose left edge is the step's text edge. It is drawn as two lines from the bottom left corner,
      // one up the left side and across the top, one along the bottom and up the right side; they meet at the top right.
      var gx0 = geo.x + .5, gy0 = geo.y + .5, gx1 = geo.x + geo.w - .5, gy1 = geo.y + geo.h - .5;
      var fA = el('path', { d: 'M' + gx0 + ' ' + gy1 + 'L' + gx0 + ' ' + gy0 + 'L' + gx1 + ' ' + gy0, pathLength: 1, class: 'hs-frame' }, svg);
      var fB = el('path', { d: 'M' + gx0 + ' ' + gy1 + 'L' + gx1 + ' ' + gy1 + 'L' + gx1 + ' ' + gy0, pathLength: 1, class: 'hs-frame' }, svg);
      var frame = [fA, fB];
      for (var i = 0; i < 3; i++) {
        for (var k = 0; k < NU; k++) { var sp = slot(i, k); el('circle', { cx: sp.x, cy: sp.y, r: fr * 1.4, class: 'hs-slot' }, svg); }
        var t = el('text', { x: i === 1 ? pl : gx(cols[i]) - r, y: ly, class: 'hs-lab', 'data-i': i }, svg); t.textContent = ['Your supplier', 'Invensa', 'You'][i];
      }
      var dots = [];
      for (var q = 0; q < NU; q++) dots.push(el('circle', { r: r, class: 'hs-dot' }, svg));
      G = { slot: slot, frame: frame, dots: dots, geo: geo };
    }
    var ease = function (t) { return t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t); };
    function draw(t) {
      cur = t;
      if (!G) return;
      var q = Math.max(0, Math.min(1, (t - ST0) / WIPE)), pp = q < .5 ? 4 * q * q * q : 1 - Math.pow(-2 * q + 2, 3) / 2;   // ease in and out
      G.frame.forEach(function (f) { f.style.strokeDashoffset = (1.02 * (1 - pp)).toFixed(4); });
      G.dots.forEach(function (d, k) {
        var a = G.slot(0, k), b = G.slot(1, k), c = G.slot(2, k), x, y, col;
        var jn = k % 2 ? -1 : k / 2;                         // every other unit is pulled, in order
        var p1 = ease((t - k * BUY) / BUYDUR), p2 = jn < 0 ? 0 : ease((t - PULLAT - jn * PULLGAP) / PULLDUR);
        if (p2 > 0) { x = b.x + (c.x - b.x) * p2; y = b.y + (c.y - b.y) * p2; col = mix(PURPLE, INK, p2); }
        else { x = a.x + (b.x - a.x) * p1; y = a.y + (b.y - a.y) * p1; col = mix(GREY, PURPLE, p1); }
        d.setAttribute('cx', x.toFixed(1)); d.setAttribute('cy', y.toFixed(1)); d.style.fill = col;
      });
      var n = t < ST[1] ? 0 : t < ST[2] ? 1 : 2;
      if (running) {
        if (how.getAttribute('data-stage') !== String(n)) how.setAttribute('data-stage', n);
        steps.forEach(function (li, i) {
          li.classList.toggle('is-active', i === n);
          li.style.setProperty('--p', i < n ? 1 : i > n ? 0 : Math.min(1, (t - ST[n]) / (ST[n + 1] - ST[n])).toFixed(3));
        });
      }
    }
    var HOLD = 2800, onNow = false, holdTimer = 0;
    function reset() {                                       // back to the start of a run: supplier full, nothing framed, keylines empty
      how.removeAttribute('data-stage');
      steps.forEach(function (li) { li.classList.remove('is-active'); li.style.setProperty('--p', 0); });
      draw(0);
    }
    function rest() {                                        // the finished picture, everything plain and still (reduced motion, Pause motion)
      running = false; finished = true; cancelAnimationFrame(raf); raf = 0; clearTimeout(holdTimer);
      how.classList.remove('is-live'); how.removeAttribute('data-stage');
      steps.forEach(function (li) { li.classList.remove('is-active'); li.style.setProperty('--p', 1); });
      draw(ST[3]);
    }
    function still() { return RM || root.classList.contains('motion-paused'); }
    function frame(now) {
      raf = 0;
      var t = now - t0;
      if (t >= ST[3]) {                                      // finished: hold the picture, then go round again
        draw(ST[3]); how.removeAttribute('data-stage');
        steps.forEach(function (li) { li.classList.remove('is-active'); li.style.setProperty('--p', 1); });
        running = false; how.classList.remove('is-live');
        holdTimer = setTimeout(function () { if (onNow && !still()) start(); }, HOLD);
        return;
      }
      draw(t); raf = requestAnimationFrame(frame);
    }
    function start() {
      if (running) return;
      if (still()) { rest(); return; }
      clearTimeout(holdTimer);
      running = true; finished = false; how.classList.add('is-live'); reset(); t0 = performance.now(); raf = requestAnimationFrame(frame);
    }
    build(); draw(0);
    // loops while the strip is on screen; off screen it stops where it is (nothing runs unseen) and starts a fresh run on return
    onScreen(host, function (on) {
      onNow = on;
      if (on) { if (!running && !holdTimer || finished) start(); else if (!running) start(); }
      else { cancelAnimationFrame(raf); raf = 0; clearTimeout(holdTimer); holdTimer = 0; if (running) { running = false; how.classList.remove('is-live'); } }
    }, .3);
    // "Pause motion" (a class on <html>) ends it at once, on the finished picture
    new MutationObserver(function () { if (root.classList.contains('motion-paused')) rest(); else if (onNow && !running) start(); }).observe(root, { attributes: true, attributeFilter: ['class'] });
    var rt = 0;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { W = 0; build(); draw(finished ? ST[3] : cur); }, 180); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { W = 0; build(); draw(finished ? ST[3] : cur); });
    return { play: start };
  }

  /* ---------- Partner quotes: the backer rises out of the quote mark (fifth pass, 15 Dec) ----------
     Luke: "a little button you could click to see the other testominal but have it do that automatically on scroll".
     Scroll position picks the speaker: Jose while his words sit in the lower part of the screen, Symon once they have
     passed above the middle (back to Jose if you scroll up; a band of hysteresis so it never flickers). No pin, no
     timer: nothing moves unless the visitor scrolls or clicks, so there is nothing to pause. The button under each quote
     shows the other backer and swaps to him; that choice holds until the band leaves the screen, then scroll has it again. CSS does the
     motion (v4.css 07b): the speaker sinks into the bar, the next rises out of it. Reduced motion: the same, at once. */
  function Voices(root) {
    var figs = [].slice.call(root.querySelectorAll('[data-voice]'));
    var men = [].slice.call(root.querySelectorAll('.voices__fig .voices__man'));
    var dashes = [].slice.call(root.querySelectorAll('.voices__dash'));
    var pin = root.querySelector('.voices__pin'), stage = root.querySelector('.voices__stage'), quotes = root.querySelector('.voices__quotes');
    var mark = root.querySelector('.voices__mark'), wrapD = root.querySelector('.voices__dashes');
    var bPrev = root.querySelector('.voices__btn--prev'), bNext = root.querySelector('.voices__btn--next');
    if (figs.length !== 2 || men.length !== 2 || dashes.length !== 2 || !pin || !stage || !mark) return null;
    // the takeover's script, in screen heights of scroll after the band pins: the ground darkens over the first .35, the
    // words and Jose arrive at .22, Symon takes over at 1.1 (a little either way, so it never flickers), the band lets go at 2.1
    var T = 1.7, FADE = .28, LIT = .16, SWAP = .9, HYS = .04;
    var T0 = 0;   // V4 QA (15 Dec): 2.1 screens for two quotes stalled the page before the close; 1.7 (each backer about .75 of a screen)   // the dark and the words a little sooner (Luke, 15 Dec: "a lot of waiting"): were .35 and .22
    // white to the dark ground by way of Smart Purple (a straight mix went through a dead grey-lilac, design review 15 Dec);
    // the 10% tint to the dark tint, a half step from the ground so the bar no longer strikes through the words
    var BG0 = [255, 255, 255], BGM = [90, 38, 110], BG1 = [90, 38, 110], TI0 = [241, 234, 243], TI1 = [112, 47, 138];
    var cur = -1, manual = false, take = false, lit = false, raf = 0, wasW = 0, wasH = 0, dark = -1;
    function mix(a, b, k) { return 'rgb(' + a.map(function (v, i) { return Math.round(v + (b[i] - v) * k); }).join(',') + ')'; }
    function ground(k) { return k < .55 ? mix(BG0, BGM, k / .55) : mix(BGM, BG1, (k - .55) / .45); }
    function show(i) {
      if (i === cur) return; cur = i;
      figs.forEach(function (f, k) { f.classList.toggle('is-active', k === i); });
      men.forEach(function (m, k) { m.classList.toggle('is-on', k === i); });
      dashes.forEach(function (d, k) { d.setAttribute('aria-pressed', k === i ? 'true' : 'false'); });
      fill(i === 0 ? 1 : 0, i === 1 ? 1 : 0);
      if (bPrev) bPrev.disabled = i === 0;
      if (bNext) bNext.disabled = i === 1;
    }
    function ss(a, b, x) { x = clamp01((x - a) / (b - a)); return x * x * (3 - 2 * x); }
    function setLit(v) { if (v !== lit) { lit = v; root.classList.toggle('is-lit', v); } }
    function fill(a, b) { dashes[0].style.setProperty('--f', a.toFixed(3)); dashes[1].style.setProperty('--f', b.toFixed(3)); }
    function setDark(k) {
      var q = Math.round(k * 200) / 200;
      if (q === dark) return; dark = q;
      root.style.setProperty('--v-bg', ground(q)); root.style.setProperty('--v-tint', mix(TI0, TI1, q));
      if (q > .5) root.setAttribute('data-theme', 'dark'); else root.removeAttribute('data-theme');   // the cursor reads it
    }
    function tick() {
      raf = 0;
      if (take) {
        // V6 (Nat, 18 Dec): the band is one screen tall and scrolls like any other section: no pin, no scroll-through, the quote
        // chosen by the dashes or the arrows. It still comes up the screen on the white ground, the first backer standing in
        // the mark; the colour then changes with where the band's top edge is (t: 0 as it enters, 1 when it fills the screen),
        // over the last 60% of that rise (was 28% of a screen of scroll once pinned), eased at both ends, so it is a slow turn
        var rr = root.getBoundingClientRect(), vh = window.innerHeight, t = clamp01((vh - rr.top) / vh);
        var e = ss(.4, 1, t), q = ss(0, 1, e);
        setDark(e); setLit(e >= .58);
        navSync(rr.top <= 1 && rr.bottom > (navEl ? navEl.offsetHeight : 76));
        // the purple bar and its neighbour dissolve towards the ground's own purple while it passes through it, then come back,
        // so the graphic never sits at odds with the ground (it was a flat purple strip against a changing colour)
        var dip = ss(.15, .5, e) * (1 - ss(.55, .95, e));
        root.style.setProperty('--sa', (1 - .55 * dip).toFixed(3));
        // the first backer comes in as the band enters, not half way up it
        var a0 = clamp01((t - .02) / .42), e0 = a0 * a0 * (3 - 2 * a0);
        men[0].style.transition = a0 < 1 ? 'none' : '';   // scroll drives him while he comes in, not the swap's timer
        men[0].style.opacity = a0 < 1 ? e0.toFixed(3) : '';
        men[0].style.translate = a0 < 1 ? '0 ' + (36 * (1 - e0)).toFixed(1) + 'px' : '';
      }
    }
    function ask() { if (!raf) raf = requestAnimationFrame(tick); }
    // while the band is under the nav, the nav's bar takes the band's colour at every moment (no white bar over the
    // fade, no frosted bar over the dark as it leaves), and its type turns white once the ground is dark (v4.css)
    var navEl = document.querySelector('.nav'), navOn = false, navDk = false, docEl = document.documentElement;
    function navSync(under) {
      if (under !== navOn) { navOn = under; docEl.classList.toggle('is-voices-nav', under); }
      if (under) docEl.style.setProperty('--vnav', ground(Math.max(dark, 0))); else docEl.style.removeProperty('--vnav');
      var dk = under && dark > .5;
      if (dk !== navDk) { navDk = dk; docEl.classList.toggle('is-voices-dark', dk); }
    }
    // both quotes start at one height (design review: centring each made the first line jump about 100px between the
    // backers): the first line's capitals on the mark's top edge, the dashes above them, level with his crown. Where
    // the longer quote would run into the foot of the screen (short screens) the column lifts, as far as the nav allows
    var CAP = .25;   // Red Hat Display at 1.16 leading: the line box's top to the capitals' top, in ems (measured)
    function place() {
      stage.style.removeProperty('margin-top');
      if (!take || window.matchMedia('(max-width: 899.98px)').matches) return;
      var pr = pin.getBoundingClientRect(), mr = mark.getBoundingClientRect(), qr = quotes.getBoundingClientRect(), sr = stage.getBoundingClientRect();
      var navH = navEl ? navEl.offsetHeight : 76, fs = parseFloat(getComputedStyle(figs[0].querySelector('.voice__quote')).fontSize);
      var want = mr.top - pr.top - fs * CAP - (qr.top - sr.top);             // the column's top: the dashes come first (v4.css)
      var lo = navH + Math.max(24, pr.height * .05), hi = pr.height - Math.max(28, pr.height * .045) - sr.height;
      stage.style.marginTop = (Math.max(lo, Math.min(want, hi)) - navH).toFixed(1) + 'px';
    }
    // the takeover only where the band fits a screen: the words clear the nav and, side by side, the foot of the
    // screen and his head; stacked, they clear his head
    var figEl = root.querySelector('.voices__fig');
    function fits() {
      var pr = pin.getBoundingClientRect(), sr = stage.getBoundingClientRect(), mr = mark.getBoundingClientRect(), fr = figEl.getBoundingClientRect();
      var nav = document.querySelector('.nav'), top = (nav ? nav.offsetHeight : 76) + 8;
      var stacked = window.matchMedia('(max-width: 899.98px)').matches;     // the words above the mark (v4.css)
      if (sr.top - pr.top < top) return false;
      if (!stacked) return sr.bottom < pr.bottom - 24 && sr.right + 24 < fr.right - fr.width * .64;   // side by side: the words clear the screen's foot and his head's left edge (.34 of --M in from his frame's right)
      return sr.bottom + 20 < mr.bottom - mr.width * .70;                     // stacked: his head is .7 of the mark's width above its floor
    }
    function layout() {
      var W = window.innerWidth, H = window.innerHeight;
      if (wasW && W === wasW && Math.abs(H - wasH) < 120) return;            // a phone's toolbar coming and going is not a new layout
      wasW = W; wasH = H; dark = -1;
      root.style.removeProperty('--M'); var small = false;
      root.classList.remove('is-static'); root.classList.add('is-take'); take = true;
      place();
      if (window.matchMedia('(max-width: 899.98px)').matches) {
        // stacked (tablets and phones): the backer as big as the room under the words allows, his crown about .67 of
        // the mark's width above the floor (design review: at 768 and 390 he had shrunk to a thumbnail under a gap)
        var pr = pin.getBoundingClientRect(), sr = stage.getBoundingClientRect();
        var room = (pr.bottom - sr.bottom - 28) / .72, small = room < 300;   // short phones: the plain band, where he shows at full size
        if (!small) root.style.setProperty('--M', Math.min(room, window.innerWidth * 1.3, 760).toFixed(0) + 'px');
      }
      take = !RM && !small && fits();
      if (!take) {
        root.classList.remove('is-take'); root.classList.add('is-static');
        root.style.removeProperty('--v-bg'); root.style.removeProperty('--v-tint'); root.style.removeProperty('--M'); root.setAttribute('data-theme', 'dark');
        navSync(false); place(); men.forEach(function (m) { m.style.translate = ''; m.style.opacity = ''; });
        fill(cur === 0 ? 1 : 0, cur === 1 ? 1 : 0);
        setLit(lit || RM);
      }
      ask();
    }
    root.classList.add('is-turns');
    wrapD.hidden = false;
    show(0);
    layout();
    window.addEventListener('scroll', ask, { passive: true });
    var rt = 0;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(layout, 150); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { wasW = 0; layout(); });
    dashes.forEach(function (d, k) {
      // a keyboard visitor tabbing to a dash is taken to that quote, so the focus ring is never white on the white
      // ground before the band darkens (V4 QA, 15 Dec)
      d.addEventListener('click', function () { quotes.setAttribute('aria-live', 'polite'); show(k); });
    });
    if (bPrev) bPrev.addEventListener('click', function () { quotes.setAttribute('aria-live', 'polite'); show(0); });
    if (bNext) bNext.addEventListener('click', function () { quotes.setAttribute('aria-live', 'polite'); show(1); });
    onScreen(root, function (on) {
      if (on) { if (!take) setLit(true); }
      else { manual = false; quotes.removeAttribute('aria-live'); }
    }, .2);
    return { play: ask, pause: function () {} };
  }


  /* ---------- The backing figures roll up (Luke, 15 Dec: "have the numbers count up ... but do it in a classy way") ----------
     Each digit becomes a column (v4.css .odo) holding 0 up to its own digit, the last digit a full turn more; the
     columns roll once, left to right, when the figures are half in view. The figure as written stays for screen
     readers; the columns are hidden from them. Reduced motion: the figures as written, nothing rolls. */
  function Odometer(nums) {
    if (RM || !nums.length || !('IntersectionObserver' in window)) return;
    nums.forEach(function (p, n) {
      var txt = p.textContent.trim(), digits = txt.replace(/\D/g, '').length, seen = 0;
      var vis = document.createElement('span'); vis.className = 'odo'; vis.setAttribute('aria-hidden', 'true');
      txt.split('').forEach(function (ch) {
        if (!/\d/.test(ch)) { var s = document.createElement('span'); s.textContent = ch; vis.appendChild(s); return; }
        var d = +ch, run = ++seen === digits ? 10 + d : d;
        var col = document.createElement('span'), keep = document.createElement('span'), strip = document.createElement('span');
        col.className = 'odo__col'; keep.className = 'odo__keep'; keep.textContent = ch; strip.className = 'odo__strip';
        for (var k = 0; k <= run; k++) { var g = document.createElement('span'); g.textContent = k % 10; strip.appendChild(g); }
        strip.style.setProperty('--run', run); strip.style.setProperty('--i', n * 2 + seen);
        col.appendChild(keep); col.appendChild(strip); vis.appendChild(col);
      });
      var sr = document.createElement('span'); sr.className = 'vh'; sr.textContent = txt;
      p.textContent = ''; p.appendChild(sr); p.appendChild(vis);
    });
    var wrap = nums[0].closest('.stats') || nums[0];
    onScreen(wrap, function (on) { if (on) wrap.classList.add('is-rolled'); }, .5);
  }

  /* ---------- Parallax: the photos drift a little slower than the page (Luke, 15 Dec) ----------
     For each [data-parallax] image, its frame is its positioned parent (the card, the suppliers frame). Across the
     frame's trip through the window the image moves from 7% down to 7% up of the frame's height (CSS gives it that
     room), via the `translate` property. Only frames on screen are measured, once per frame while scrolling. */
  function Parallax(imgs) {
    if (RM || !imgs.length || !('IntersectionObserver' in window)) return;
    var live = [], raf = 0;
    function tick() {
      raf = 0;
      var vh = window.innerHeight;
      live.forEach(function (img) {
        var r = img.offsetParent ? img.offsetParent.getBoundingClientRect() : null;
        if (!r) return;
        var p = (r.top + r.height / 2 - vh / 2) / (vh / 2 + r.height / 2);   // 1 entering below, 0 centred, -1 leaving above
        p = p < -1 ? -1 : p > 1 ? 1 : p;
        img.style.translate = '0 ' + (-p * r.height * .07).toFixed(1) + 'px';
      });
    }
    function ask() { if (!raf) raf = requestAnimationFrame(tick); }
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var img = e.target.__px, k = live.indexOf(img);
        if (e.isIntersecting && k < 0) live.push(img); else if (!e.isIntersecting && k > -1) live.splice(k, 1);
      });
      ask();
    }, { rootMargin: '15% 0px' });
    imgs.forEach(function (img) { var f = img.offsetParent; if (f) { f.__px = img; io.observe(f); } });
    window.addEventListener('scroll', ask, { passive: true });
    window.addEventListener('resize', ask);
  }

  /* ---------- Closing banner: the film read as points (Luke, 15 Dec: "add some more tech magic to the bottom CTA ...
     create a bit of awe and wonder"; then "this is impossible to read so needs way more design refining") ----------
     Film A plays unseen and is read, frame by frame, onto a grid of points at a quarter of the Precision Points pitch,
     on the field's own origin (every fourth point is one of the field's). It has its own space: right of the copy and
     off the right edge, or below the copy on narrow screens. Nothing of the picture sits under the type. The field's
     grid runs on under it, so the picture grows out of the grid over a long, eased run rather than starting at an edge. Each point's area follows the light in its
     patch of film, as a halftone does, and each shot is exposed on its own (its darkest 4% and brightest 1% become
     an empty point and a full one), so a night yard reads as well as a bright warehouse. Points ease towards
     each new frame, so the film's hard cuts become a flow of points from one scene to the next. As the band arrives
     the picture develops outwards from the headline's full stop. A mouse lifts the points near it. Reduced motion:
     one still frame, drawn once. Pause motion: the film holds where it is. */
  function DotFilm(band) {
    var video = band.querySelector('[data-dot-film]'), canvas = band.querySelector('.cta__film');
    if (!video || !canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var probe = document.createElement('canvas'), pctx = probe.getContext('2d', { willReadFrequently: true });
    var DIV = 4, SS = 3, R_MAX = .4, ALPHA = .8, LENS = 140;   // a full point is 6px across on a 7.5px pitch: points, never a solid
    var side = window.matchMedia('(min-width: 900px)');                   // the banner's own breakpoint (main.css)
    var W = 0, H = 0, sp, cols = 0, rows = 0, N = 0, X, Y, cur, tgt, att, dist, lum, lo = -1, hi = 1;
    var hist = new Uint32Array(64);
    var src = null, loaded = false, visible = false, raf = 0, lastT = -1, last = 0, wave = -1, t0 = 0;
    var m = { x: -1e4, y: -1e4, tx: -1e4, ty: -1e4, k: 0, on: false };
    function paused() { return document.documentElement.classList.contains('motion-paused'); }
    var still = RM;

    function build() {
      var r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      W = r.width; H = r.height;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var big = W >= 1100 ? 30 : W >= 700 ? 28 : 24;                      // the field's pitch (precision-points.js)
      var bc = Math.floor((W - big) / big) + 1, br = Math.floor((H - big) / big) + 1;
      var bx = (W - (bc - 1) * big) / 2, by = (H - (br - 1) * big) / 2;
      sp = big / DIV;
      var ox = bx - sp * Math.floor(bx / sp), oy = by - sp * Math.floor(by / sp);
      var hr = band.getBoundingClientRect(), sd = band.querySelector('.cta__side'), rx0 = 0, ry0 = 0, fade;
      if (side.matches) {
        // Luke, 15 Dec: "make the fade into it on the left hand side look more seamless to the rest of the CTA section".
        // The picture starts growing at column 7, just past the title's columns (1 to 6), and comes up out of the
        // field's grid over two thirds of the room to the right, on a curve with no visible start
        var h2 = band.querySelector('.h2');
        rx0 = (h2 ? h2.getBoundingClientRect().right - hr.left : W * .5) + 48;
        fade = Math.max(320, (W - rx0) * .66);
      } else {
        ry0 = (sd ? sd.getBoundingClientRect().bottom - hr.top : H * .5) + 20;
        fade = Math.max(150, (H - ry0) * .46);
      }
      band.style.setProperty('--film-x', side.matches ? rx0.toFixed(0) + 'px' : '100%');
      band.style.setProperty('--film-y', side.matches ? '100%' : ry0.toFixed(0) + 'px');
      var i0 = Math.ceil((rx0 - ox) / sp), j0 = Math.ceil((ry0 - oy) / sp);
      cols = Math.max(0, Math.floor((W - ox) / sp) - i0 + 1); rows = Math.max(0, Math.floor((H - oy) / sp) - j0 + 1);
      N = cols * rows;
      X = new Float32Array(N); Y = new Float32Array(N); cur = new Float32Array(N); tgt = new Float32Array(N);
      att = new Float32Array(N); dist = new Float32Array(N); lum = new Float32Array(N);
      probe.width = Math.max(1, cols * SS); probe.height = Math.max(1, rows * SS);
      var st = band.querySelector('.cta__stop'), sx = W * .3, sy = H * .5;
      if (st) { var s = st.getBoundingClientRect(); sx = s.left - hr.left + s.width / 2; sy = s.bottom - hr.top - s.height * .28; }
      for (var j = 0, k = 0; j < rows; j++) for (var i = 0; i < cols; i++, k++) {
        var x = ox + (i0 + i) * sp, y = oy + (j0 + j) * sp;
        // the dissolve's front drifts a little along its length, so it never reads as a ruled line, and each point
        // takes a fixed nudge in the middle of the fade (a dither, set once, so nothing flickers)
        var drift = side.matches ? 34 * Math.sin(y / H * 3.6 + .7) + 16 * Math.sin(y * .029 + 2.1)
                                 : 18 * Math.sin(x / W * 4.2 + .4) + 8 * Math.sin(x * .041 + 1.3);
        var f = clamp01(side.matches ? (x - rx0 - drift) / fade : (y - ry0 - drift) / fade);
        f = f * f * f * (f * (f * 6 - 15) + 10);                           // smootherstep: no visible edge where it starts
        f *= Math.sqrt(f);                                                 // and held back through the first half: a quarter strength at the middle
        var hsh = Math.sin((i0 + i) * 12.9898 + (j0 + j) * 78.233) * 43758.5453; hsh -= Math.floor(hsh);
        f = clamp01(f + (hsh - .5) * .5 * f * (1 - f));
        X[k] = x; Y[k] = y;
        att[k] = f * clamp01(Math.min(y, H - y) / (sp * 2));                // no half points at the band's edges
        dist[k] = Math.hypot(x - sx, y - sy);
      }
      lastT = -1; lo = -1;
      if (src) { sample(); if (still || wave < 0) cur.set(tgt); }
      draw();
    }

    function sample() {
      var vw = src.videoWidth || src.naturalWidth, vh = src.videoHeight || src.naturalHeight;
      if (!vw || !vh || !N) return;
      var ta = cols / rows, sw = vw, sh = vh;                              // cover: the picture fills its space
      if (vw / vh > ta) sw = vh * ta; else sh = vw / ta;
      try { pctx.drawImage(src, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, probe.width, probe.height); } catch (e) { return; }
      var d = pctx.getImageData(0, 0, probe.width, probe.height).data, pw = probe.width, inv = 1 / (SS * SS * 255);
      hist.fill(0);
      for (var j = 0, k = 0; j < rows; j++) for (var i = 0; i < cols; i++, k++) {
        var sum = 0;
        for (var b = 0; b < SS; b++) { var row = ((j * SS + b) * pw + i * SS) * 4; for (var a = 0; a < SS; a++) sum += d[row + a * 4]; }
        var l = sum * inv; lum[k] = l; hist[Math.min(63, l * 64 | 0)]++;
      }
      // each shot's exposure: its darkest 4% become an empty point, its brightest 1% a full one. Eased, so a cut
      // never pumps, and never stretched past a .3 range, so a flat frame is not blown up into noise
      var c = 0, p0 = -1, p1 = 1;
      for (var q = 0; q < 64; q++) { c += hist[q]; if (p0 < 0 && c >= N * .04) p0 = q / 64; if (c >= N * .99) { p1 = (q + 1) / 64; break; } }
      if (p0 < 0) p0 = 0;
      if (p1 - p0 < .3) { var mid = (p0 + p1) / 2; p0 = Math.max(0, mid - .15); p1 = p0 + .3; }
      if (lo < 0) { lo = p0; hi = p1; } else { lo += (p0 - lo) * .14; hi += (p1 - hi) * .14; }
      var span = 1 / (hi - lo);
      for (k = 0; k < N; k++) { var v = clamp01((lum[k] - lo) * span); tgt[k] = v < .07 ? 0 : Math.sqrt(v); }
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      if (!N) return;
      ctx.globalAlpha = ALPHA; ctx.fillStyle = '#fff'; ctx.beginPath();
      var rm = sp * R_MAX, dev = !(still || wave < 0), soft = sp * 30, lens = m.k > .01, L2 = LENS * LENS;
      for (var k = 0; k < N; k++) {
        var f = dev ? clamp01((wave - dist[k]) / soft) : 1;
        if (f <= 0) continue;
        var r = rm * cur[k] * att[k] * f * f * (3 - 2 * f);
        if (lens) {
          var dx = X[k] - m.x, dy = Y[k] - m.y, q = dx * dx + dy * dy;
          if (q < L2) { var u = 1 - Math.sqrt(q) / LENS; r = Math.min(rm * 1.08, r + rm * .45 * u * u * m.k * cur[k] * att[k]); }
        }
        if (r < .4) continue;
        ctx.moveTo(X[k] + r, Y[k]); ctx.arc(X[k], Y[k], r, 0, 6.2832);
      }
      ctx.fill();
    }

    function frame(now) {
      raf = 0;
      var dt = Math.min(64, now - (last || now)); last = now;
      if (src === video && video.readyState >= 2 && video.currentTime !== lastT) { lastT = video.currentTime; sample(); }
      if (wave >= 0) wave = (now - t0) * 1.1;                              // px per ms: a laptop's width in about 1.3 s
      var K = 1 - Math.pow(1 - .12, dt / 16.7), moving = false;            // about a quarter of a second to settle
      for (var k = 0; k < N; k++) { var e = tgt[k] - cur[k]; if (e > .004 || e < -.004) { cur[k] += e * K; moving = true; } }
      m.k += ((m.on ? 1 : 0) - m.k) * (1 - Math.pow(1 - .08, dt / 16.7));
      var mk = 1 - Math.pow(1 - .16, dt / 16.7);
      m.x += (m.tx - m.x) * mk; m.y += (m.ty - m.y) * mk;
      draw();
      var developing = wave >= 0 && wave < W + H + sp * 30;
      if (visible && (!video.paused || moving || developing || m.k > .01)) raf = requestAnimationFrame(frame);
    }
    function kick() { if (!raf && !still) { last = 0; raf = requestAnimationFrame(frame); } }

    function load() {
      if (loaded) return; loaded = true;
      if (still) {
        var img = new Image();
        img.onload = function () { src = img; sample(); cur.set(tgt); draw(); };
        img.src = video.getAttribute('data-still');
        return;
      }
      video.addEventListener('loadeddata', function () { src = video; sample(); kick(); });
      video.src = video.getAttribute('data-src');
      video.load();
    }
    function play() {
      if (still || !loaded) return;
      if (visible && !paused()) { var p = video.play(); if (p && p.catch) p.catch(function () {}); } else video.pause();
      kick();
    }

    build();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(build);
    var rt = 0, lw = window.innerWidth;
    window.addEventListener('resize', function () {
      if (Math.abs(window.innerWidth - lw) < 2 && Math.abs(canvas.getBoundingClientRect().height - H) < 2) return;   // a phone's toolbar
      lw = window.innerWidth; clearTimeout(rt); rt = setTimeout(build, 150);
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { if (es[0].isIntersecting) load(); }, { rootMargin: '900px 0px' }).observe(band);
    } else load();
    onScreen(band, function (on) {
      visible = on;
      if (on && wave < 0 && !still && !paused()) { wave = 0; t0 = performance.now(); }
      play();
    });
    new MutationObserver(play).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    if (!still) {
      band.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse' || paused()) return;
        var r = canvas.getBoundingClientRect();
        m.tx = e.clientX - r.left; m.ty = e.clientY - r.top;
        if (!m.on && m.k < .01) { m.x = m.tx; m.y = m.ty; }
        m.on = true; kick();
      });
      band.addEventListener('pointerleave', function () { m.on = false; kick(); });
    }
  }


  function init() {
    var f = document.querySelector('[data-flow]');
    if (f) Flow(f);   // V4's schematic: not on the page since V6 (kept for site/v4-r6)
    var how = document.querySelector('.how');
    // V7: V1's three drawings (precision-points.js) replace the strip
    // if (how && !f) HowStrip(how);
    var v = document.querySelector('[data-voices]');
    if (v) Voices(v);
    Parallax([].slice.call(document.querySelectorAll('img[data-parallax]')));
    Odometer([].slice.call(document.querySelectorAll('.stats .stat__num')));
    var cta = document.querySelector('.cta[data-pp-root]');
    if (cta) DotFilm(cta);   // img only: the hero film's [data-parallax] belongs to main.js
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
