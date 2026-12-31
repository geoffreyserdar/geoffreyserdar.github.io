/* Lake map: one interactive lake map with one tab per layer (Cities, Bays, Islands, ...).
   Drop it on any page:
     <div class="lm" data-lake-map data-src="/assets/lake-map/lake-minnetonka.json"
          data-tabs="cities,bays,islands" data-default-tab="islands"></div>
   Optional: data-view="chain" (start view), data-hash (open #island-<id>), data-toggles="off",
   data-focus="cities:shorewood" (open centered and zoomed on that place, with a "You are here" tag),
   data-here="bays:st-albans" (the tag only, no zoom), data-pins='[...]'
   (sale pins: [{"x":..,"y":..,"addr":"Street name","town":"..","sold":"..","price":".."}]),
   and <script type="application/json" class="lm-extra"> with extra "layers" or "views".
   data-default-tab takes any layer id: cities, bays, islands, nearby-lakes, sales, docks.
   A layer may set "extent" ([x, y, w, h]) to frame more than the lake, "aspect" for a taller map, and "base" to restyle the lake behind it.
   Layers are data. A new tab (for example public boat launches) is one more entry in the
   JSON "layers" list with type "points" or "areas"; nothing in this file changes.
   Names open with the zoom: tier 1 at the whole lake, tiers 2 and 3 at the zoom set in
   layer.labels.tiers. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var LakeMap = window.LakeMap = window.LakeMap || { maps: [] };
  var clipSeq = LakeMap.clipSeq || 0;

  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function h(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  var mctx = null, wcache = {};
  function textW(str, px, weight) {
    var key = str + '|' + px + '|' + weight;
    if (wcache[key]) return wcache[key];
    if (!mctx) mctx = document.createElement('canvas').getContext('2d');
    mctx.font = weight + ' ' + px + 'px Montserrat, Inter, system-ui, sans-serif';
    return (wcache[key] = mctx.measureText(str).width);
  }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function overlap(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

  function init(root) {
    if (root.__lakeMap) return;
    root.__lakeMap = true;
    var src = root.getAttribute('data-src');
    var extraEl = root.querySelector('script.lm-extra');
    var extra = {};
    try { if (extraEl) extra = JSON.parse(extraEl.textContent); } catch (e) { extra = {}; }
    fetch(src, { credentials: 'same-origin' }).then(function (r) { return r.json(); })
      .then(function (data) { build(root, data, extra); })
      .catch(function () { /* the plain image stays */ });
  }

  function build(root, data, extra) {
    var FULL = { x: data.viewBox[0], y: data.viewBox[1], w: data.viewBox[2], h: data.viewBox[3] };
    var BASE_ASPECT = FULL.w / FULL.h;
    /* a layer may set "extent": [x, y, w, h] to let the map frame more than the lake itself (Nearby Lakes does) */
    function extent() { var L = byId[active], e = L && L.extent; return e ? { x: e[0], y: e[1], w: e[2], h: e[3] } : FULL; }
    function aspect() { var r = fig && fig.getBoundingClientRect(); return r && r.width && r.height ? r.width / r.height : BASE_ASPECT; }
    var views = {};
    Object.keys(data.views || {}).forEach(function (k) { views[k] = data.views[k]; });
    Object.keys(extra.views || {}).forEach(function (k) { views[k] = extra.views[k]; });
    var all = (data.layers || []).concat(extra.layers || []);
    var byId = {};
    all.forEach(function (L) { byId[L.id] = L; L.children = []; });
    var overlays = [];
    all.forEach(function (L) { if (L.attach === '*') overlays.push(L); else if (L.attach && byId[L.attach]) byId[L.attach].children.push(L); });
    var tabIds = (root.getAttribute('data-tabs') || all.filter(function (L) { return !L.attach; }).map(function (L) { return L.id; }).join(','))
      .split(',').map(function (s) { return s.trim(); }).filter(function (id) { return byId[id] && !byId[id].attach; });
    if (!tabIds.length) return;
    tabIds.forEach(function (id) { overlays.forEach(function (o) { byId[id].children.push(o); }); });

    /* sale pins carried over from the old chart: one overlay layer on every tab */
    var pins = extra.pins;
    if (!pins && root.getAttribute('data-pins')) { try { pins = JSON.parse(root.getAttribute('data-pins')); } catch (e) { pins = null; } }
    if (pins && pins.length) {
      var pinLayer = { id: 'sale-pins', attach: '*', type: 'points', marker: 'pin', r: 6, color: '#8C3A2A', labels: { pill: 'light' }, features: [], children: [] };
      pins.forEach(function (p, i) {
        var meta = [[p.town ? '<li><b>Town</b>' + p.town + '</li>' : '', p.sold ? '<li><b>Sold</b>' + p.sold + '</li>' : '', p.price ? '<li><b>Price</b>' + p.price + '</li>' : ''].join('')];
        pinLayer.features.push({ id: 'sale-pin-' + (i + 1), name: p.addr || 'Sale', x: +p.x, y: +p.y, tier: 1,
          panel: '<p class="lm-panel-kicker">Sale on the map</p><h3 class="lm-panel-name">' + (p.addr || 'Sale') + '</h3>' + (meta[0] ? '<ul class="lm-meta">' + meta[0] + '</ul>' : '') });
      });
      byId[pinLayer.id] = pinLayer;
      tabIds.forEach(function (id) { byId[id].children.push(pinLayer); });
    }

    /* You are here: data-focus zooms to the place on the opening tab; data-here only marks it */
    function placeOf(spec) {
      if (!spec) return null;
      var parts = spec.split(':'), lid = parts.length > 1 ? parts[0].trim() : null, fid = parts[parts.length - 1].trim();
      var ids = lid ? [lid] : tabIds, found = null;
      ids.forEach(function (id) { var L = byId[id]; if (!L || found) return; [].concat(L.features || [], [].concat.apply([], (L.children || []).map(function (c) { return c.features || []; }))).forEach(function (f) { if (!found && f.id === fid) found = { layer: id, f: f }; }); });
      return found;
    }
    var focusSpec = root.getAttribute('data-focus');
    var herePlace = placeOf(focusSpec || root.getAttribute('data-here'));
    var active = root.getAttribute('data-default-tab');
    if (tabIds.indexOf(active) < 0) active = tabIds[0];
    var togglesOn = root.getAttribute('data-toggles') !== 'off';

    var tabsBox = root.querySelector('.lm-tabs') || h('div', 'lm-tabs', root);
    var bar = root.querySelector('.lm-bar') || h('div', 'lm-bar', root);
    var fig = root.querySelector('.lm-figure');
    var holder = root.querySelector('.lm-svg');
    var cue = root.querySelector('.lm-cue');
    var ctrl = root.querySelector('.lm-ctrl') || h('div', 'lm-ctrl', root);
    var hint = root.querySelector('.lm-hint');
    var panel = root.querySelector('.lm-panel');
    var pageIntro = panel && panel.innerHTML.trim() ? panel.innerHTML : null, introTab = null;

    var svg = el('svg', { viewBox: data.viewBox.join(' '), preserveAspectRatio: 'xMidYMid meet', role: 'group',
      'aria-label': 'Interactive map of ' + data.name + '. Use the tabs to switch between layers.' });
    var C = data.base.colors;
    el('rect', { x: -2000, y: -2000, width: 5000, height: 5000, fill: C.land, 'class': 'lm-land' }, svg);
    var waterEl = el('path', { d: data.base.water, fill: C.water, stroke: C.shore, 'fill-rule': 'evenodd', 'class': 'lm-water' }, svg);
    var otherEl = el('path', { d: data.base.other_water, fill: C.other_water, stroke: C.shore, 'class': 'lm-water' }, svg);
    /* a layer may restyle the base lake, for example a soft neutral Lake Minnetonka behind Nearby Lakes */
    function styleBase(L) {
      var b = L.base || {};
      waterEl.setAttribute('fill', b.water || C.water); waterEl.setAttribute('stroke', b.shore || C.shore);
      otherEl.setAttribute('fill', b.other_water || b.water || C.other_water); otherEl.setAttribute('stroke', b.shore || C.shore);
    }
    holder.innerHTML = '';
    holder.appendChild(svg);
    var hereG = el('g', { 'class': 'lm-here', 'pointer-events': 'none' }, svg);
    /* bay fills follow the real water: clip the bays layer to the lake water polygon */
    var defs = el('defs', {}, svg);
    var clipW = el('clipPath', { id: 'lm-clip-water-' + (++clipSeq), clipPathUnits: 'userSpaceOnUse' }, defs);
    LakeMap.clipSeq = clipSeq;
    el('path', { d: data.base.water, 'clip-rule': 'evenodd' }, clipW);
    svg.insertBefore(defs, svg.firstChild);
    var topLabels = el('g', { 'class': 'lm-top-labels' }, svg);
    root.classList.add('lm-ready');
    /* name pills now live in the top label layer, outside their tab's group: route their taps,
       keyboard and hover to the active tab */
    topLabels.addEventListener('click', function (ev) {
      if (moved) return;
      var t = ev.target.closest('[data-id]');
      if (!t) return;
      var s0 = st(); if (!s0) return;
      var n = s0.nodes[t.getAttribute('data-id')];
      if (n && n.f.panel) select(n.f.id, false);
    });
    topLabels.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var t = ev.target.closest('[data-id]');
      var s0 = st(); if (!t || !s0) return;
      ev.preventDefault(); select(t.getAttribute('data-id'), false);
    });
    topLabels.addEventListener('pointerover', function (ev) {
      if (ev.pointerType !== 'mouse') return;
      var t = ev.target.closest('[data-id]');
      var s0 = st(); if (!s0) return;
      var id = t ? t.getAttribute('data-id') : null;
      if (id !== s0.hover) { s0.hover = id; mark(); layout(); }
    });
    topLabels.addEventListener('pointerleave', function () { var s0 = st(); if (s0 && s0.hover) { s0.hover = null; mark(); layout(); } });

    var view = { x: FULL.x, y: FULL.y, w: FULL.w, h: FULL.h };
    var state = {};

    /* ---------- layers ---------- */
    function catOf(L, f) {
      var cs = L.categories || [];
      for (var i = 0; i < cs.length; i++) if (cs[i].id === f.cat) return cs[i];
      return null;
    }
    function ensure(L) {
      if (state[L.id]) return state[L.id];
      var st = state[L.id] = { sel: null, hover: null, filter: 'all', toggles: {}, nodes: {}, pills: {} };
      var g = st.g = el('g', { 'class': 'lm-layer lm-type-' + L.type + ' lm-l-' + L.id, 'data-layer': L.id }, svg);
      var shapes = el('g', { 'class': 'lm-shapes' }, g);
      if (L.id === 'bays') shapes.setAttribute('clip-path', 'url(#' + clipW.getAttribute('id') + ')');
      st.toggleG = el('g', { 'class': 'lm-toggles' }, g);
      st.leaders = el('g', { 'class': 'lm-leaders' }, g);
      st.marks = el('g', { 'class': 'lm-marks' }, g);
      st.labels = el('g', { 'class': 'lm-labels' }, g);
      /* 2026-12-14 hit order: name pills and badges sit UNDER the island/area shapes, so a
         neighbour's label or badge can never steal a tap on a small island. Pills stay
         clickable wherever no shape covers them. */
      /* 2026-12-14 hit order: badges and leader lines sit UNDER the shapes, so a neighbour's
         badge can never steal a tap on a small island. Name pills are lifted into the single
         top-most label layer (topLabels) so every name paints above all colored fills. */
      g.insertBefore(st.marks, shapes);
      g.insertBefore(st.leaders, shapes);
      g.removeChild(st.labels);
      st.labels.setAttribute('data-layer', L.id);
      topLabels.appendChild(st.labels);
      function addFeatures(layer, owner) {
        (layer.features || []).forEach(function (f) {
          f.__layer = layer;
          var cat = catOf(layer, f);
          var color = f.color || (cat && cat.color) || layer.color || '#6E5228';
          var stroke = (cat && cat.stroke) || layer.stroke || '#FFFFFF';
          var node = { f: f, color: color };
          var interactive = !!f.panel && !f.ref;
          if (layer.type === 'areas' && f.d) {
            node.path = el('path', { d: f.d, fill: color, stroke: stroke, 'fill-rule': 'evenodd', 'class': 'lm-area', 'data-id': f.id }, shapes);
            if (interactive) { node.path.setAttribute('tabindex', '0'); node.path.setAttribute('role', 'button'); node.path.setAttribute('aria-label', f.name); }
          }
          if (layer.type === 'points' || (layer.badges && layer.type === 'areas' && f.d)) {
            var mg = node.mark = el('g', { 'class': 'lm-mark lm-mark-' + (layer.marker || 'dot') + (interactive ? '' : ' lm-static'), 'data-id': f.id }, st.marks);
            el('circle', { 'class': 'hit', r: 1 }, mg);
            if (layer.marker === 'pin') {
              el('circle', { 'class': 'dot lm-pin-outer', fill: '#F6EFE0', stroke: color }, mg);
              el('circle', { 'class': 'lm-pin-inner', fill: color }, mg);
            }
            else if (layer.marker === 'square') el('rect', { 'class': 'dot', fill: color, stroke: stroke }, mg);
            else el('circle', { 'class': 'dot', fill: color, stroke: '#FFFFFF' }, mg);
            node.leader = el('line', { 'class': 'lm-leader', stroke: color }, st.leaders);
            if (interactive) { mg.setAttribute('tabindex', '0'); mg.setAttribute('role', 'button'); mg.setAttribute('aria-label', f.name); }
          }
          var pg = node.pill = el('g', { 'class': 'lm-pill lm-pill-' + ((layer.labels && layer.labels.pill) || 'light') + ' lm-t' + (f.tier || 1) + (interactive ? '' : ' lm-static') + (f.ref ? ' lm-ref' : ''), 'data-id': f.id, 'aria-hidden': 'true' }, st.labels);
          el('rect', {}, pg);
          var t = el('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central' }, pg);
          t.textContent = f.short || f.name;
          node.owner = owner;
          st.nodes[f.id] = node;
        });
      }
      addFeatures(L, L);
      L.children.forEach(function (c) { addFeatures(c, L); });
      (L.toggles || []).forEach(function (tg) {
        var tgG = el('g', { 'class': 'lm-toggle', 'data-toggle': tg.id, display: 'none' }, st.toggleG);
        el('path', { d: tg.d, fill: tg.fill, stroke: tg.stroke, 'class': 'lm-toggle-shape' }, tgG);
        tg.__g = tgG;
      });
      g.addEventListener('click', function (ev) {
        if (moved) return;
        var t = ev.target.closest('[data-id]');
        if (t) {
          var n = st.nodes[t.getAttribute('data-id')];
          if (n && n.f.panel && !n.f.ref) { select(n.f.id, false); return; }
        }
        var tg = ev.target.closest('[data-toggle]');
        if (tg) showToggle(tg.getAttribute('data-toggle'));
      });
      g.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        var t = ev.target.closest('[data-id]');
        if (t) { ev.preventDefault(); select(t.getAttribute('data-id'), false); }
      });
      g.addEventListener('pointerover', function (ev) {
        if (ev.pointerType !== 'mouse') return;
        var t = ev.target.closest('[data-id]');
        var id = t ? t.getAttribute('data-id') : null;
        if (id !== st.hover) { st.hover = id; mark(); layout(); }
      });
      g.addEventListener('pointerleave', function () { if (st.hover) { st.hover = null; mark(); layout(); } });
      if (L.id !== active) {
        g.style.visibility = 'hidden';
        g.style.pointerEvents = 'none';
        st.labels.style.visibility = 'hidden';
        st.labels.style.pointerEvents = 'none';
      }
      return st;
    }
    function layer() { return byId[active]; }
    function st() { return state[active]; }
    function matches(L, f, filter) {
      if (!filter || filter === 'all' || f.__layer !== L) return true;
      return f.cat === filter;
    }

    /* ---------- view ---------- */
    function px() { return svg.getBoundingClientRect().width || 800; }
    function unit() { return view.w / px(); }
    function fitBox(b, minW) {
      var w = b[2] - b[0], hh = b[3] - b[1], cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
      var A = aspect();
      w = Math.max(w, hh * A, minW || 0);
      w = Math.min(w, extent().w);
      var v = { w: w, h: w / A, x: cx - w / 2, y: cy - w / A / 2 };
      return clamp(v);
    }
    function clamp(v) {
      var A = aspect();
      var X = extent();
      v.w = Math.min(Math.max(v.w, FULL.w / 9), X.w); v.h = v.w / A;
      v.x = Math.min(Math.max(v.x, X.x), X.x + X.w - v.w);
      if (v.h >= X.h) v.y = X.y + (X.h - v.h) / 2;
      else v.y = Math.min(Math.max(v.y, X.y), X.y + X.h - v.h);
      return v;
    }
    var anim = null;
    function go(target, instant) {
      if (anim) cancelAnimationFrame(anim);
      var from = { x: view.x, y: view.y, w: view.w, h: view.h };
      if (instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { view = target; apply(); return; }
      var t0 = null;
      function step(ts) {
        if (!t0) t0 = ts;
        var p = Math.min(1, (ts - t0) / 560), e = ease(p);
        view = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, w: from.w + (target.w - from.w) * e, h: from.h + (target.h - from.h) * e };
        apply();
        if (p < 1) anim = requestAnimationFrame(step); else anim = null;
      }
      anim = requestAnimationFrame(step);
    }
    function goView(name, instant) {
      if (name === 'here') {
        var hp = hereTarget();
        if (hp && hp.f.bounds) {
          var hb = hp.f.bounds, hw = Math.max(hb[2] - hb[0], hb[3] - hb[1]), hpad = Math.max(hw * 0.35, 20);
          /* 2026-12-14: stay on the tab the visitor is using; just frame the page's place */
          go(fitBox([hb[0] - hpad, hb[1] - hpad, hb[2] + hpad, hb[3] + hpad], 150), instant);
          return;
        }
        name = 'all';
      }
      var v = views[name];
      go(fitBox(v ? v.box : [FULL.x, FULL.y, FULL.x + FULL.w, FULL.y + FULL.h]), instant);
    }
    /* "This town / bay / island / lake": the page's own place (data-focus or data-here) */
    function hereTarget() {
      var fp = focusSpec ? placeOf(focusSpec) : null;
      if (fp) return fp;
      var hs = root.getAttribute('data-here');
      return hs ? placeOf(hs) : null;
    }
    function hereLabel() {
      var hp = hereTarget();
      if (!hp) return null;
      /* name the button for the tab in view; the page's place when that tab has no feature there */
      return { cities: 'This town', bays: 'This bay', islands: 'This island', 'nearby-lakes': 'This lake', sales: 'This sale' }[hp.layer] || 'This place';
    }
    function zoomBy(f, cx, cy) {
      if (cx === undefined) { cx = view.x + view.w / 2; cy = view.y + view.h / 2; }
      var w = view.w * f;
      var rx = (cx - view.x) / view.w, ry = (cy - view.y) / view.h;
      go(clamp({ w: w, h: w / aspect(), x: cx - rx * w, y: cy - ry * (w / aspect()) }));
    }
    function apply() {
      svg.setAttribute('viewBox', view.x + ' ' + view.y + ' ' + view.w + ' ' + view.h);
      root.classList.toggle('lm-zoomed', view.w < extent().w - 0.5);
      layout();
    }

    /* ---------- names, badges, leaders ---------- */
    function layout() {
      var L = layer(), s = st();
      if (!L || !s) return;
      var u = unit(), P = px(), narrow = P < 560;
      var k = (P / view.w) / (900 / FULL.w);  /* reveal scale: 1 = the whole lake on a desktop-width map */
      var tiers = (L.labels && L.labels.tiers) || {};
      var placed = [], hiddenByZoom = 0;
      var W = P, H = svg.getBoundingClientRect().height || P / BASE_ASPECT;
      var zoomEl = fig && fig.querySelector('.lm-zoom');
      var brandEl = fig && fig.querySelector('.lm-brand');
      [cue && !cue.hidden ? cue : null, zoomEl, brandEl].forEach(function (ob) { if (!ob) return; var cr = ob.getBoundingClientRect(), sr = svg.getBoundingClientRect(); if (cr.width) placed.push({ x: cr.left - sr.left - 6, y: cr.top - sr.top - 6, w: cr.width + 12, h: cr.height + 12, id: '__ui' }); });
      function toPx(x, y) { return [(x - view.x) / u, (y - view.y) / u]; }
      var nodes = Object.keys(s.nodes).map(function (id) { return s.nodes[id]; });
      // badges for small shapes, markers for points
      var badges = [];
      nodes.forEach(function (n) {
        var f = n.f, lay = f.__layer, on = matches(L, f, s.filter);
        if (n.path) n.path.classList.toggle('lm-off', !on);
        if (!n.mark) return;
        var show = on, r;
        if (lay.type === 'areas') {
          var b = f.bounds, size = Math.max(b[2] - b[0], b[3] - b[1]) / u;
          show = on && size < (lay.badges.minPx || 11);
          r = (lay.badges.r || 8) - (narrow ? 1.5 : 0);
        } else r = (lay.r || 6) - (narrow ? 1 : 0);
        n.badge = null;
        if (!show) { n.mark.style.display = 'none'; n.leader.style.display = 'none'; return; }
        var a = f.anchor || [f.x, f.y], p0 = toPx(a[0], a[1]);
        n.badge = { n: n, ox: p0[0], oy: p0[1], x: p0[0], y: p0[1], r: r, fixed: lay.type === 'points' };
        badges.push(n.badge);
      });
      for (var it = 0; it < 60; it++) {
        var movedAny = false;
        for (var i = 0; i < badges.length; i++) for (var j = i + 1; j < badges.length; j++) {
          var A = badges[i], B = badges[j];
          if (A.fixed && B.fixed) continue;
          var dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy), need = A.r + B.r + 5;
          if (d >= need) continue;
          if (d < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); d = 1; }
          var push = (need - d) / 2, ux = dx / d, uy = dy / d;
          if (!A.fixed) { A.x -= ux * push * (B.fixed ? 2 : 1); A.y -= uy * push * (B.fixed ? 2 : 1); }
          if (!B.fixed) { B.x += ux * push * (A.fixed ? 2 : 1); B.y += uy * push * (A.fixed ? 2 : 1); }
          movedAny = true;
        }
        if (!movedAny) break;
      }
      badges.forEach(function (bd) {
        var n = bd.n, f = n.f, sel = f.id === s.sel || f.id === s.hover;
        var x = view.x + bd.x * u, y = view.y + bd.y * u, rr = bd.r * (sel ? 1.25 : 1);
        n.mark.style.display = '';
        n.mark.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
        var dot = n.mark.querySelector('.dot'), hit = n.mark.querySelector('.hit');
        hit.setAttribute('r', (bd.r + 9) * u);
        if (dot.tagName === 'rect') { dot.setAttribute('x', -rr * u); dot.setAttribute('y', -rr * u); dot.setAttribute('width', 2 * rr * u); dot.setAttribute('height', 2 * rr * u); }
        else dot.setAttribute('r', rr * u);
        var pinIn = n.mark.querySelector('.lm-pin-inner');
        if (pinIn) pinIn.setAttribute('r', rr * 0.4 * u);
        var moved2 = Math.abs(bd.x - bd.ox) + Math.abs(bd.y - bd.oy) > 3;
        n.leader.style.display = moved2 ? '' : 'none';
        if (moved2) {
          var a = f.anchor || [f.x, f.y];
          n.leader.setAttribute('x1', a[0]); n.leader.setAttribute('y1', a[1]); n.leader.setAttribute('x2', x); n.leader.setAttribute('y2', y);
        }
        /* every pin, including this name's own, blocks a label. The pad keeps the pill off the stroke. */
        placed.push({ x: bd.x - bd.r - 6, y: bd.y - bd.r - 6, w: 2 * bd.r + 12, h: 2 * bd.r + 12, id: f.id + '__dot', badge: true });
      });
      // island shapes a name should not cover when it can sit beside them instead
      var shapes = [];
      nodes.forEach(function (n) {
        var f = n.f, lay = f.__layer;
        if (lay.type !== 'areas' || (lay.labels && lay.labels.inside) || n.badge || !f.bounds || !f.d || !matches(L, f, s.filter)) return;
        var b0 = toPx(f.bounds[0], f.bounds[1]), b1 = toPx(f.bounds[2], f.bounds[3]);
        shapes.push({ x: b0[0], y: b0[1], w: b1[0] - b0[0], h: b1[1] - b0[1], id: f.id });
      });
      /* 2026-12-14: reserve the You are here tag first so no name is placed under it */
      herePlan = planHere(W, H, narrow);
      if (herePlan) placed.push({ x: herePlan.box.x - 3, y: herePlan.box.y - 2, w: herePlan.box.w + 6, h: herePlan.box.h + 4, id: '__here' });
      // names, in order of importance
      var order = nodes.slice().sort(function (a, b) {
        function pri(n) {
          var f = n.f;
          if (f.id === s.sel) return -3;
          if (f.id === s.hover) return -2;
          return (f.tier || 1) * 10 - (f.__layer === L ? 0 : -1);
        }
        var d = pri(a) - pri(b);
        if (d) return d;
        var ab = a.f.bounds ? (a.f.bounds[2] - a.f.bounds[0]) * (a.f.bounds[3] - a.f.bounds[1]) : 0;
        var bb = b.f.bounds ? (b.f.bounds[2] - b.f.bounds[0]) * (b.f.bounds[3] - b.f.bounds[1]) : 0;
        return bb - ab;
      });
      var maxNeed = 1;
      order.forEach(function (n) {
        var f = n.f, lay = f.__layer, pill = n.pill;
        var on = matches(L, f, s.filter);
        var tier = f.tier || 1, need = tier > 1 ? (((lay.labels && lay.labels.tiers) || tiers)[String(tier)] || 1.6) : 0;
        if (need > maxNeed) maxNeed = need;
        var forced = f.id === s.sel || f.id === s.hover;
        var want = on && (forced || k >= need - 0.001);
        if (on && !want) hiddenByZoom++;
        if (!want) { pill.classList.remove('on'); if (n.leader) n.leader.style.display = 'none'; return; }
        var fs = (tier === 1 ? 13.5 : tier === 2 ? 12.5 : 12) - (narrow ? 1 : 0);
        var weight = tier === 1 ? 700 : 600;
        var label = (narrow && f.mini) || f.short || f.name;
        pill.querySelector('text').textContent = label;
        var tw = textW(label, fs, weight), pw = tw + 16, ph = Math.round(fs * 1.9);
        var cands = [];
        var a = f.anchor || [f.x, f.y], p0 = toPx(a[0], a[1]);
        if (f.spots && (p0[0] < pw / 2 || p0[1] < ph || p0[0] > W - pw / 2 || p0[1] > H - ph)) {
          /* the main name spot is off the map: use the spot nearest the middle of what is showing */
          var best = null, bd2 = Infinity;
          f.spots.forEach(function (sp) {
            var q = toPx(sp[0], sp[1]);
            if (q[0] < pw / 2 || q[1] < ph || q[0] > W - pw / 2 || q[1] > H - ph) return;
            var d2 = Math.pow(q[0] - W / 2, 2) + Math.pow(q[1] - H / 2, 2);
            if (d2 < bd2) { bd2 = d2; best = q; }
          });
          if (best) p0 = best;
        }
        var bxy = n.badge ? [n.badge.x, n.badge.y] : p0;
        if (bxy[0] < 0 || bxy[1] < 0 || bxy[0] > W || bxy[1] > H) { pill.classList.remove('on'); if (n.leader) n.leader.style.display = 'none'; return; }
        var inside = lay.labels && lay.labels.inside;
        if (n.badge) {
          var bx = n.badge.x, by = n.badge.y, pad = n.badge.r + 10;
          cands = sides(f.side, function (sd) { return around(bx - pad, by - pad, 2 * pad, 2 * pad, sd); });
        } else if (f.bounds) {
          var b0 = toPx(f.bounds[0], f.bounds[1]), b1 = toPx(f.bounds[2], f.bounds[3]);
          var bw = b1[0] - b0[0], bh = b1[1] - b0[1];
          if (inside) {
            var cx0 = Math.min(Math.max(p0[0] - pw / 2, 6), W - pw - 6), cy0 = Math.min(Math.max(p0[1] - ph / 2, 6), H - ph - 6);
            [[0, 0], [0, ph + 4], [0, -ph - 4], [pw * 0.4, 0], [-pw * 0.4, 0], [0, 2 * ph + 8], [0, -2 * ph - 8]].forEach(function (o) { cands.push({ x: cx0 + o[0], y: cy0 + o[1] }); });
          } else {
            if (lay.type !== 'areas' || (bw > pw * 0.9 && bh > ph * 1.4)) cands.push({ x: p0[0] - pw / 2, y: p0[1] - ph / 2 });
            cands = cands.concat(sides(f.side, function (sd) { return around(b0[0] - 3, b0[1] - 3, bw + 6, bh + 6, sd); }));
          }
        } else cands.push({ x: p0[0] - pw / 2, y: p0[1] - ph / 2 });
        function around(x, y, w, hh, sd) {
          if (sd === 'r') return { x: x + w + 2, y: y + hh / 2 - ph / 2 };
          if (sd === 'l') return { x: x - pw - 2, y: y + hh / 2 - ph / 2 };
          if (sd === 't') return { x: x + w / 2 - pw / 2, y: y - ph - 2 };
          return { x: x + w / 2 - pw / 2, y: y + hh + 2 };
        }
        /* 2026-12-14: more spots around the feature (slid along each side, then one step further out) */
        (function () {
          var base = cands.slice(), extra = [];
          base.forEach(function (c0) {
            [ph + 6, -(ph + 6), pw * 0.5 + 6, -(pw * 0.5 + 6)].forEach(function (d) { extra.push({ x: c0.x + d, y: c0.y }); });
            [ph + 6, -(ph + 6)].forEach(function (d) { extra.push({ x: c0.x, y: c0.y + d }); });
          });
          if (f.bounds) {
            var e0 = toPx(f.bounds[0], f.bounds[1]), e1 = toPx(f.bounds[2], f.bounds[3]);
            ['t', 'b', 'r', 'l'].forEach(function (sd) {
              var c1 = around(e0[0] - 3, e0[1] - 3, e1[0] - e0[0] + 6, e1[1] - e0[1] + 6, sd);
              if (sd === 't' || sd === 'b') extra.push({ x: c1.x, y: c1.y + (sd === 't' ? -ph - 4 : ph + 4) });
              else extra.push({ x: c1.x + (sd === 'l' ? -pw * 0.5 - 4 : pw * 0.5 + 4), y: c1.y });
            });
          }
          cands = base.concat(extra);
        })();
        /* score each spot: earlier candidates are closer to the name's own shape; a major
           name may sit over a small badge at a small cost rather than drift away from its island */
        function leaderBlocked(box) {
          var pin = n.badge;
          var lx = Math.max(box.x, Math.min(pin.x, box.x + box.w));
          var ly = Math.max(box.y, Math.min(pin.y, box.y + box.h));
          var gap = Math.hypot(pin.x - lx, pin.y - ly) - pin.r;
          if (gap > 22) return true;
          if (gap <= 14) return false;
          var x1 = pin.x, y1 = pin.y, x2 = lx, y2 = ly, dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
          for (var bi = 0; bi < badges.length; bi++) {
            var b = badges[bi];
            if (b.n.f.id === f.id) continue;
            var t = Math.max(0, Math.min(1, ((b.x - x1) * dx + (b.y - y1) * dy) / len2));
            if (Math.hypot(b.x - (x1 + t * dx), b.y - (y1 + t * dy)) < b.r + 6) return true;
          }
          return false;
        }
        var pick = null, bestScore = Infinity;
        for (var c = 0; c < cands.length; c++) {
          var box = { x: Math.min(Math.max(cands[c].x, 4), W - pw - 4), y: Math.min(Math.max(cands[c].y, 4), H - ph - 4), w: pw, h: ph };
          if (Math.abs(box.x - cands[c].x) > pw * 0.6 || Math.abs(box.y - cands[c].y) > ph * 1.2) continue;
          /* keep the whole name inside the frame: if clamping moved it, it must end fully inside */
          if (box.x < 3.5 || box.y < 3.5 || box.x + pw > W - 3.5 || box.y + ph > H - 3.5) continue;
          /* keep it near its own feature */
          var fcx = Math.min(Math.max(p0[0], f.bounds ? toPx(f.bounds[0], f.bounds[1])[0] : p0[0]), f.bounds ? toPx(f.bounds[2], f.bounds[3])[0] : p0[0]);
          var fcy = Math.min(Math.max(p0[1], f.bounds ? toPx(f.bounds[0], f.bounds[1])[1] : p0[1]), f.bounds ? toPx(f.bounds[2], f.bounds[3])[1] : p0[1]);
          var ndx = Math.max(box.x - fcx, fcx - (box.x + pw), 0), ndy = Math.max(box.y - fcy, fcy - (box.y + ph), 0);
          if (!n.badge && Math.hypot(ndx, ndy) > Math.max(pw, 70)) continue;
          if (n.badge && leaderBlocked(box)) continue;
          var hit = false, badgeHits = 0;
          for (var q = 0; q < placed.length; q++) {
            if (placed[q].id === f.id || !overlap(box, placed[q])) continue;
            /* 2026-12-14: names sit on the top layer, so a name over another island's badge would
               steal its tap: badges are hard obstacles now */
            hit = true; break;
          }
          if (hit) continue;
          var shapeHits = 0;
          for (var q2 = 0; q2 < shapes.length; q2++) if (shapes[q2].id !== f.id && overlap(box, shapes[q2])) {
            /* never cover a small island (under 40px): its whole tap target would be under the name */
            if (shapes[q2].w < 40 && shapes[q2].h < 40) { shapeHits = 99; break; }
            shapeHits++;
          }
          if (shapeHits >= 99) continue;
          var score = c + badgeHits * 1.5 + shapeHits * 3;
          if (score < bestScore) { bestScore = score; pick = box; }
        }
        if (!pick && n.badge) {
          /* one short step out, still next to this pin, for a thin leader when the cluster is crowded */
          var bx2 = n.badge.x, by2 = n.badge.y, best = null, bestGap = Infinity;
          [18].forEach(function (dist) {
            for (var a = 0; a < 12; a++) {
              var ang = (a / 12) * Math.PI * 2;
              var box2 = { x: bx2 + Math.cos(ang) * dist - pw / 2, y: by2 + Math.sin(ang) * dist - ph / 2, w: pw, h: ph };
              if (box2.x < 4 || box2.y < 4 || box2.x + pw > W - 4 || box2.y + ph > H - 4) continue;
              if (leaderBlocked(box2)) continue;
              var nx = Math.max(box2.x, Math.min(bx2, box2.x + pw));
              var ny = Math.max(box2.y, Math.min(by2, box2.y + ph));
              var gap2 = Math.hypot(bx2 - nx, by2 - ny) - n.badge.r;
              var blocked = false;
              for (var q4 = 0; q4 < placed.length; q4++) {
                if (placed[q4].id === f.id || !overlap(box2, placed[q4])) continue;
                blocked = true; break;
              }
              if (!blocked && gap2 < bestGap) { bestGap = gap2; best = box2; }
            }
          });
          if (best) pick = best;
        }
        if (!pick && forced && !n.badge && cands.length) pick = { x: Math.min(Math.max(cands[0].x, 4), W - pw - 4), y: Math.min(Math.max(cands[0].y, 4), H - ph - 4), w: pw, h: ph };
        if (!pick) { pill.classList.remove('on'); if (n.leader) n.leader.style.display = 'none'; return; }
        if (n.badge && n.leader) {
          var pin = n.badge;
          var lx = Math.max(pick.x, Math.min(pin.x, pick.x + pw));
          var ly = Math.max(pick.y, Math.min(pin.y, pick.y + ph));
          var gap = Math.hypot(pin.x - lx, pin.y - ly) - pin.r;
          if (gap > 14) {
            var dx = lx - pin.x, dy = ly - pin.y, len = Math.hypot(dx, dy) || 1;
            n.leader.style.display = '';
            n.leader.setAttribute('stroke', '#2C2924');
            n.leader.setAttribute('x1', view.x + (pin.x + dx / len * (pin.r + 2)) * u);
            n.leader.setAttribute('y1', view.y + (pin.y + dy / len * (pin.r + 2)) * u);
            n.leader.setAttribute('x2', view.x + lx * u);
            n.leader.setAttribute('y2', view.y + ly * u);
          } else n.leader.style.display = 'none';
        }
        placed.push({ x: pick.x - 3, y: pick.y - 2, w: pick.w + 6, h: pick.h + 4, id: f.id });
        var rect = pill.querySelector('rect'), text = pill.querySelector('text');
        rect.setAttribute('x', view.x + pick.x * u); rect.setAttribute('y', view.y + pick.y * u);
        rect.setAttribute('width', pw * u); rect.setAttribute('height', ph * u); rect.setAttribute('rx', ph / 2 * u);
        text.setAttribute('x', view.x + (pick.x + pw / 2) * u); text.setAttribute('y', view.y + (pick.y + ph / 2 + 0.5) * u);
        text.setAttribute('font-size', fs * u); text.setAttribute('font-weight', weight);
        pill.classList.add('on');
        pill.classList.toggle('sel', f.id === s.sel);
      });
      drawHere(placed, W, H, u, narrow);
      if (cue) {
        var showCue = hiddenByZoom > 0 && k < maxNeed;
        cue.hidden = !showCue;
      }
    }
    function planHere(W, H, narrow, placed) {
      if (!herePlace) return null;
      placed = placed || [];
      var f = herePlace.f, a = f.anchor || (f.bounds ? [(f.bounds[0] + f.bounds[2]) / 2, (f.bounds[1] + f.bounds[3]) / 2] : [f.x, f.y]);
      var cx = (a[0] - view.x) / unit(), cy = (a[1] - view.y) / unit();
      if (cx < -20 || cy < -20 || cx > W + 20 || cy > H + 20) return null;
      var fs = narrow ? 11 : 12, label = (location.pathname === '/lake-minnetonka/smithtown-bay/' || location.pathname === '/lake-minnetonka/smithtown-bay/index.html') ? 'Smithtown Bay' : 'You are here';
      var tw = textW(label, fs, 700), pw = tw + 16, ph = Math.round(fs * 1.8), gap = 12;
      var spots = [[cx - pw / 2, cy - gap - ph], [cx - pw / 2, cy + gap], [cx + gap, cy - ph / 2], [cx - gap - pw, cy - ph / 2],
        [cx - pw / 2, cy - gap - 2 * ph - 6], [cx - pw / 2, cy + gap + ph + 6], [cx + gap, cy - gap - ph], [cx - gap - pw, cy - gap - ph], [cx + gap, cy + gap], [cx - gap - pw, cy + gap]];
      var pick = null;
      for (var i = 0; i < spots.length && !pick; i++) {
        var box = { x: spots[i][0], y: spots[i][1], w: pw, h: ph };
        if (box.x < 4 || box.y < 4 || box.x + pw > W - 4 || box.y + ph > H - 4) continue;
        if (!placed.some(function (p) { return overlap(box, p); })) pick = box;
      }
      if (!pick) for (var j = 0; j < spots.length && !pick; j++) {
        var b2 = { x: spots[j][0], y: spots[j][1], w: pw, h: ph };
        if (b2.x >= 4 && b2.y >= 4 && b2.x + pw <= W - 4 && b2.y + ph <= H - 4) pick = b2;
      }
      if (!pick) pick = { x: Math.min(Math.max(cx - pw / 2, 4), W - pw - 4), y: Math.min(Math.max(cy - gap - ph, 4), H - ph - 4), w: pw, h: ph };
      return { box: pick, cx: cx, cy: cy, fs: fs, label: label };
    }
    var herePlan = null;
    function drawHere(placed, W, H, u, narrow) {
      while (hereG.firstChild) hereG.removeChild(hereG.firstChild);
      /* A later tab's layer group is appended after the names. Always lift the names, then
         the You are here tag, so a fill or pin from the tab in view cannot cover a name. */
      svg.appendChild(topLabels);
      svg.appendChild(hereG);
      var plan = herePlan || planHere(W, H, narrow, placed);
      if (!plan) return;
      var pick = plan.box, cx = plan.cx, cy = plan.cy, fs = plan.fs, label = plan.label, pw = pick.w, ph = pick.h;
      var X = function (v) { return view.x + v * u; };
      /* 2026-12-14: y positions must use view.y (view.x differs whenever the view is not square-aligned, which shifted the You are here tag onto names) */
      var Y = function (v) { return view.y + v * u; };
      var tx = Math.min(Math.max(cx, pick.x + 6), pick.x + pw - 6), ty = cy < pick.y ? pick.y : (cy > pick.y + ph ? pick.y + ph : pick.y + ph / 2);
      var dist = Math.hypot(cx - tx, cy - ty);
      if (dist > 10) el('line', { x1: X(cx), y1: Y(cy), x2: X(tx), y2: Y(ty), 'class': 'lm-here-line' }, hereG);
      el('circle', { cx: X(cx), cy: Y(cy), r: 4.5 * u, 'class': 'lm-here-dot' }, hereG);
      el('rect', { x: X(pick.x), y: Y(pick.y), width: pw * u, height: ph * u, rx: 4 * u, 'class': 'lm-here-tag' }, hereG);
      var t = el('text', { x: X(pick.x + pw / 2), y: Y(pick.y + ph / 2 + 0.5), 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': fs * u, 'font-weight': 700, 'class': 'lm-here-text' }, hereG);
      t.textContent = label;
    }
    function sides(pref, fn) {
      var order = [pref || 'r', 'r', 'l', 't', 'b'], out = [], seen = {};
      order.forEach(function (sd) { if (!seen[sd]) { seen[sd] = 1; out.push(fn(sd)); } });
      return out;
    }
    function mark() {
      var s = st();
      Object.keys(s.nodes).forEach(function (id) {
        var n = s.nodes[id], on = id === s.sel, hv = id === s.hover;
        if (n.path) { n.path.classList.toggle('sel', on); n.path.classList.toggle('hov', hv); if (on) n.path.parentNode.appendChild(n.path); }
        if (n.mark) { n.mark.classList.toggle('sel', on); n.mark.classList.toggle('hov', hv); }
      });
      s.g.classList.toggle('lm-has-sel', !!s.sel);
    }

    /* ---------- panel, selection, filters ---------- */
    function introFor(L) { return (pageIntro && L.id === introTab) ? pageIntro : L.intro; }
    function showPanel(html) { if (panel) { panel.innerHTML = html; panel.hidden = false; } }
    function lakePanelHtml() {
      var ref = byId['nearby-lakes'] && (byId['nearby-lakes'].features || []).filter(function (f) { return f.id === 'minnetonka-ref'; })[0];
      return (ref && ref.panel) || '<p class="lm-panel-kicker">Lake Minnetonka</p><h3 class="lm-panel-name">Lake Minnetonka</h3><p class="lm-panel-story">Tap a named bay for that bay\'s guide, or open the bays hub.</p><p class="lm-panel-cta"><a class="lm-go" href="/lake-minnetonka-bays/">Open the Lake Minnetonka bays hub</a></p><p class="lm-panel-cta"><button type="button" class="lm-go" data-lm-tab="bays">View the Bays tab</button></p>';
    }
    function svgPoint(ev) {
      var ctm = svg.getScreenCTM();
      if (!ctm) return null;
      var pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      return pt.matrixTransform(ctm.inverse());
    }
    function inFill(path, pt) {
      if (!path || !pt || typeof path.isPointInFill !== 'function') return false;
      try { return path.isPointInFill(pt); } catch (e) { return false; }
    }
    function featureAt(layerId, pt) {
      var L = byId[layerId];
      if (!L || !pt || L.type !== 'areas') return null;
      var s = ensure(L);
      var hit = null, hitArea = Infinity;
      (L.features || []).forEach(function (f) {
        if (!f.panel || f.ref) return;
        var n = s.nodes[f.id];
        if (!n || !n.path || !inFill(n.path, pt)) return;
        var b = f.bounds, area = b ? Math.max(1, (b[2] - b[0]) * (b[3] - b[1])) : Infinity;
        if (area < hitArea) { hit = f; hitArea = area; }
      });
      return hit;
    }
    function bayAt(pt) {
      return featureAt('bays', pt);
    }
    function nearestBay(pt) {
      var bays = byId.bays;
      if (!bays || !pt) return null;
      ensure(bays);
      var best = null, bestD = Infinity;
      (bays.features || []).forEach(function (f) {
        if (!f.panel || !f.anchor) return;
        var dx = f.anchor[0] - pt.x, dy = f.anchor[1] - pt.y, d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = f; }
      });
      return best;
    }
    function openLayerFeature(layerId, feature) {
      if (!feature || tabIds.indexOf(layerId) < 0) return false;
      if (active !== layerId) setTab(layerId, true, true);
      select(feature.id, false);
      return true;
    }
    function handleMapTap(ev) {
      var pt = svgPoint(ev);
      if (!pt) return false;
      /* Islands sit inside bays, so an island polygon wins even when the Bays
         tab is open and a bay fill or name is painted under the thumb. */
      if (tabIds.indexOf('islands') >= 0) {
        var island = featureAt('islands', pt);
        if (island) return openLayerFeature('islands', island);
      }
      /* Nearby lakes sit off Lake Minnetonka. On every other tab, a tap inside
         Christmas Lake or Lake Virginia opens that lake, even if a page pin sits on it. */
      if (active !== 'nearby-lakes' && tabIds.indexOf('nearby-lakes') >= 0) {
        var nearby = featureAt('nearby-lakes', pt);
        if (nearby) return openLayerFeature('nearby-lakes', nearby);
      }
      if (featureHit(ev)) return false;
      /* Bays cover the lake. Cities cover the shore. */
      var order = ['bays', 'cities'];
      for (var i = 0; i < order.length; i++) {
        var lid = order[i];
        if (lid === active || tabIds.indexOf(lid) < 0) continue;
        var hit = featureAt(lid, pt);
        if (hit) return openLayerFeature(lid, hit);
      }
      if (inFill(waterEl, pt) || inFill(otherEl, pt)) {
        var bay = bayAt(pt) || nearestBay(pt);
        if (bay && tabIds.indexOf('bays') >= 0) return openLayerFeature('bays', bay);
        if (active === 'bays') {
          var s = st();
          if (s) { s.sel = null; mark(); }
        }
        showPanel(lakePanelHtml());
        return true;
      }
      return false;
    }
    function featureHit(ev) {
      var t = ev.target.closest && ev.target.closest('[data-id]');
      if (!t) return false;
      var s0 = st();
      var n = s0 && s0.nodes[t.getAttribute('data-id')];
      return !!(n && n.f.panel && !n.f.ref);
    }
    function select(id, zoom) {
      var L = layer(), s = st(), n = s.nodes[id];
      if (!n || !n.f.panel) return;
      s.sel = id;
      mark();
      showPanel(n.f.panel);
      if (zoom && n.f.bounds) {
        var b = n.f.bounds, w = Math.max(b[2] - b[0], b[3] - b[1]);
        go(fitBox([b[0] - w, b[1] - w, b[2] + w, b[3] + w], 150));
      } else layout();
      root.dispatchEvent(new CustomEvent('lakemap:select', { bubbles: true, detail: { layer: L.id, id: id } }));
    }
    function showToggle(tid) {
      var L = layer(), s = st();
      (L.toggles || []).forEach(function (tg) {
        if (tg.id !== tid) return;
        var on = s.toggles[tid] = !s.toggles[tid];
        tg.__g.setAttribute('display', on ? 'inline' : 'none');
        var chip = bar.querySelector('[data-toggle="' + tid + '"]');
        if (chip) chip.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (on) { showPanel(tg.panel); go(fitBox(tg.bounds, 260)); }
        else showPanel(s.sel ? s.nodes[s.sel].f.panel : introFor(L));
      });
    }
    function setFilter(fid) {
      var L = layer(), s = st();
      s.filter = fid;
      bar.querySelectorAll('[data-filter]').forEach(function (c) { c.setAttribute('aria-pressed', c.getAttribute('data-filter') === fid ? 'true' : 'false'); });
      if (fid === 'all') startView(L);
      else {
        var xs = [], ys = [];
        L.features.forEach(function (f) { if (f.cat === fid) { xs.push(f.bounds[0], f.bounds[2]); ys.push(f.bounds[1], f.bounds[3]); } });
        if (xs.length) go(fitBox([Math.min.apply(null, xs) - 30, Math.min.apply(null, ys) - 30, Math.max.apply(null, xs) + 30, Math.max.apply(null, ys) + 30]));
        else layout();
      }
      root.dispatchEvent(new CustomEvent('lakemap:filter', { bubbles: true, detail: { layer: L.id, filter: fid } }));
    }
    function startView(L, instant) {
      var v = L.id === introTab ? root.getAttribute('data-view') : null;
      if (!v && L.start) v = px() < 560 ? L.start.narrow : L.start.wide;
      goView(v || 'all', instant);
    }

    /* ---------- tabs, bar, controls ---------- */
    function buildTabs() {
      tabsBox.innerHTML = '';
      tabsBox.hidden = tabIds.length < 2;
      tabsBox.setAttribute('role', 'tablist');
      tabsBox.setAttribute('aria-label', 'Map layers');
      tabIds.forEach(function (id) {
        var b = h('button', 'lm-tab', tabsBox, tabLabel(id));
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('data-tab', id);
        b.addEventListener('click', function () { setTab(id); });
      });
    }
    function tabLabel(id) {
      var L = byId[id];
      return (px() < 520 && L.tabMini) || L.tab || id;
    }
    function paintTabs() {
      tabsBox.querySelectorAll('[data-tab]').forEach(function (b) {
        b.textContent = tabLabel(b.getAttribute('data-tab'));
      });
    }
    function buildBar(L) {
      bar.innerHTML = '';
      var s = st();
      if (L.filters && L.categories) {
        var allB = h('button', 'lm-chip', bar, L.all_label || 'All');
        allB.type = 'button'; allB.setAttribute('data-filter', 'all');
        L.categories.forEach(function (c) {
          var b = h('button', 'lm-chip', bar);
          b.type = 'button'; b.setAttribute('data-filter', c.id);
          var sw = h('i', 'lm-sw', b); sw.style.setProperty('--sw', c.color); sw.style.setProperty('--sw-line', c.stroke || c.color);
          h('span', '', b, ((px() < 560 && c.mini) || c.label) + (c.count ? ' ' + c.count : ''));
        });
      }
      if (togglesOn) (L.toggles || []).forEach(function (tg) {
        var b = h('button', 'lm-chip lm-chip-toggle', bar);
        b.type = 'button'; b.setAttribute('data-toggle', tg.id);
        b.setAttribute('aria-pressed', s.toggles[tg.id] ? 'true' : 'false');
        var sw = h('i', 'lm-sw lm-sw-dash', b); sw.style.setProperty('--sw-line', tg.stroke);
        h('span', '', b, (px() < 560 && tg.mini) || tg.label);
      });
      bar.hidden = !bar.children.length;
      bar.querySelectorAll('[data-filter]').forEach(function (c) {
        c.setAttribute('aria-pressed', c.getAttribute('data-filter') === s.filter ? 'true' : 'false');
        c.addEventListener('click', function () { setFilter(c.getAttribute('data-filter')); });
      });
      bar.querySelectorAll('[data-toggle]').forEach(function (c) { c.addEventListener('click', function () { showToggle(c.getAttribute('data-toggle')); }); });
    }
    function buildCtrl(L) {
      ctrl.innerHTML = '';
      /* 2026-12-14: every tab gets the layer's full set of views; a page's data-views can only add
         (for example the Islands drive-in view), never shrink the set */
      var vlist = (L.views || ['all']).slice();
      (root.getAttribute('data-views') || '').split(',').forEach(function (v) { v = v.trim(); if (v && views[v] && vlist.indexOf(v) < 0 && !(v === 'chain' && L.id !== 'islands')) vlist.push(v); });
      var vb = h('div', 'lm-views', ctrl);
      vlist.forEach(function (v) {
        v = v.trim();
        if (!views[v]) return;
        var text = (px() < 560 && views[v].short) || views[v].label;
        if (v === 'here') { text = hereLabel(); if (!text) return; }
        var b = h('button', 'lm-viewbtn', vb, text);
        b.setAttribute('data-view', v);
        b.type = 'button';
        b.addEventListener('click', function () { goView(v); });
      });
      var zb = fig.querySelector('.lm-zoom') || h('div', 'lm-zoom', fig);
      zb.innerHTML = '';
      [['in', '+', 'Zoom in'], ['out', '\u2212', 'Zoom out']].forEach(function (z) {
        var b = h('button', 'lm-zbtn', zb, z[1]);
        b.type = 'button'; b.setAttribute('aria-label', z[2]);
        b.addEventListener('click', function () { zoomBy(z[0] === 'in' ? 0.6 : 1 / 0.6); });
      });
      if (hint) hint.textContent = L.hint || '';
    }
    function setTab(id, instant, keepView) {
      if (!byId[id]) return;
      active = id;
      var L = layer(), s = ensure(L);
      Object.keys(state).forEach(function (k) {
        var on = k === id;
        /* keep inactive shapes in the SVG tree so a tap can still hit-test them */
        state[k].g.style.display = '';
        state[k].g.style.visibility = on ? '' : 'hidden';
        state[k].g.style.pointerEvents = on ? '' : 'none';
        if (state[k].labels) {
          state[k].labels.style.display = '';
          state[k].labels.style.visibility = on ? '' : 'hidden';
          state[k].labels.style.pointerEvents = on ? '' : 'none';
        }
      });
      tabsBox.querySelectorAll('[data-tab]').forEach(function (b) {
        var on = b.getAttribute('data-tab') === id;
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
      root.setAttribute('data-active', id);
      /* keep the selected tab in the phone row when a fifth layer (Docks) makes the row scroll */
      requestAnimationFrame(function () {
        paintTabs();
        var b = tabsBox.querySelector('[data-tab="' + id + '"]');
        if (!b || tabsBox.scrollWidth <= tabsBox.clientWidth + 1) return;
        var br = tabsBox.getBoundingClientRect(), r = b.getBoundingClientRect();
        if (r.left < br.left + 4) tabsBox.scrollLeft -= (br.left - r.left) + 8;
        else if (r.right > br.right - 4) tabsBox.scrollLeft += (r.right - br.right) + 8;
      });
      styleBase(L);
      if (fig) fig.style.aspectRatio = (L.aspect && px() >= 560) ? String(L.aspect) : '';  /* a layer may ask for a taller map on wide screens */
      buildBar(L); buildCtrl(L);
      showPanel(s.sel ? s.nodes[s.sel].f.panel : introFor(L));
      mark();
      if (keepView) {
        view = clamp({ x: view.x, y: view.y, w: view.w, h: view.h });
        apply();
      } else startView(L, instant);
      root.dispatchEvent(new CustomEvent('lakemap:tab', { bubbles: true, detail: { layer: id } }));
    }
    if (cue) cue.addEventListener('click', function () { zoomBy(0.6); });
    if (panel) panel.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-lm-tab]');
      if (!b) return;
      setTab(b.getAttribute('data-lm-tab'));
    });
    svg.addEventListener('click', function (ev) {
      if (moved) return;
      handleMapTap(ev);
    });

    /* ---------- pan and pinch (whole-lake view: one finger scrolls the page) ---------- */
    var moved = false, pts = {}, start = null;
    svg.addEventListener('pointerdown', function (ev) {
      pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      var ids = Object.keys(pts);
      start = { view: { x: view.x, y: view.y, w: view.w, h: view.h }, pts: JSON.parse(JSON.stringify(pts)) };
      if (ids.length === 1) moved = false;
    });
    svg.addEventListener('pointermove', function (ev) {
      if (!pts[ev.pointerId] || !start) return;
      pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      var ids = Object.keys(pts), rect = svg.getBoundingClientRect(), u = start.view.w / rect.width;
      if (ids.length >= 2 && start.pts[ids[0]] && start.pts[ids[1]]) {
        var a0 = start.pts[ids[0]], b0 = start.pts[ids[1]], a1 = pts[ids[0]], b1 = pts[ids[1]];
        var d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y), d1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
        if (d0 < 10) return;
        var mx = ((a0.x + b0.x) / 2 - rect.left) * u + start.view.x, my = ((a0.y + b0.y) / 2 - rect.top) * u + start.view.y;
        var w = start.view.w * d0 / d1;
        var rx = (mx - start.view.x) / start.view.w, ry = (my - start.view.y) / start.view.h;
        view = clamp({ w: w, h: w / aspect(), x: mx - rx * w, y: my - ry * (w / aspect()) });
        moved = true; apply(); return;
      }
      if (start.view.w >= extent().w - 0.5) return;
      var p0 = start.pts[ev.pointerId]; if (!p0) return;
      var dx = ev.clientX - p0.x, dy = ev.clientY - p0.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!moved) { try { svg.setPointerCapture(ev.pointerId); } catch (e) {} }
      moved = true;
      view = clamp({ x: start.view.x - dx * u, y: start.view.y - dy * u, w: start.view.w, h: start.view.h });
      apply();
    });
    function up(ev) { delete pts[ev.pointerId]; start = Object.keys(pts).length ? { view: { x: view.x, y: view.y, w: view.w, h: view.h }, pts: JSON.parse(JSON.stringify(pts)) } : null; setTimeout(function () { if (!start) moved = false; }, 0); }
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', function (ev) {
      if (!ev.ctrlKey) return;
      ev.preventDefault();
      var rect = svg.getBoundingClientRect(), u = unit();
      zoomBy(Math.exp(ev.deltaY * 0.01), view.x + (ev.clientX - rect.left) * u, view.y + (ev.clientY - rect.top) * u);
    }, { passive: false });
    var rz = null;
    window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { paintTabs(); view = clamp({ x: view.x, y: view.y, w: view.w, h: view.h }); apply(); }, 80); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { wcache = {}; layout(); });

    /* ---------- go ---------- */
    introTab = active;
    if (byId.bays) ensure(byId.bays);
    if (byId.islands) ensure(byId.islands);
    if (byId['nearby-lakes']) ensure(byId['nearby-lakes']);
    if (byId.cities) ensure(byId.cities);
    buildTabs();
    setTab(active, true);
    var focusPlace = focusSpec ? placeOf(focusSpec) : null;
    if (focusPlace && focusPlace.layer === active && focusPlace.f.bounds) {
      var fb = focusPlace.f.bounds, fw = fb[2] - fb[0], fh = fb[3] - fb[1], pad = Math.max(fw, fh) * 0.35 + 20;
      ensure(layer());
      if (focusPlace.f.panel) select(focusPlace.f.id, false);
      go(fitBox([fb[0] - pad, fb[1] - pad, fb[2] + pad, fb[3] + pad], 150), true);
    }
    var api = {
      root: root,
      setTab: setTab,
      select: function (layerId, id, zoom) { if (active !== layerId) setTab(layerId, true); select(id, zoom !== false); },
      filter: function (layerId, fid) { if (active !== layerId) setTab(layerId, true); setFilter(fid); },
      view: goView
    };
    root.lakeMap = api;
    LakeMap.maps.push(api);
    if (root.hasAttribute('data-hash')) {
      var hsh = (location.hash || '').slice(1);
      tabIds.forEach(function (id) {
        var L = byId[id];
        if (L.hash && hsh.indexOf(L.hash) === 0) { var fid = hsh.slice(L.hash.length); ensure(L); if (state[id].nodes[fid]) api.select(id, fid, true); }
      });
    }
  }

  /* "Show on the map" buttons anywhere on the page: data-map-show="islands:phelps".
     Cards with data-map-item="islands:phelps" and data-cat follow the map's filter. */
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-map-show]');
    if (!b) return;
    var parts = b.getAttribute('data-map-show').split(':');
    var m = LakeMap.maps[0];
    if (!m) return;
    m.root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    m.select(parts[0], parts[1], true);
  });
  document.addEventListener('lakemap:filter', function (ev) {
    var lid = ev.detail.layer, fid = ev.detail.filter, any = false;
    document.querySelectorAll('[data-map-item^="' + lid + ':"]').forEach(function (card) {
      card.hidden = !(fid === 'all' || card.getAttribute('data-cat') === fid);
      any = true;
    });
    if (!any) return;
    document.querySelectorAll('[data-map-group]').forEach(function (sec) { sec.hidden = !sec.querySelector('[data-map-item]:not([hidden])'); });
    document.querySelectorAll('[data-map-filter-note]').forEach(function (n) { n.hidden = fid === 'all'; });
  });

  function boot() { document.querySelectorAll('[data-lake-map]').forEach(init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
