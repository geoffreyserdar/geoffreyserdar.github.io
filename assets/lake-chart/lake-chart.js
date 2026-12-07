/* Lake chart: load the SVG only when the frame is near the screen. */
(function () {
  if (window.__lakeChart) return;
  window.__lakeChart = true;
  var frames = document.querySelectorAll(".lake-chart");
  if (!frames.length) return;
  var started = false;
  function start() {
    if (started) return;
    started = true;
    if (!document.querySelector("link[data-lake-fonts]")) {
      var font = document.createElement("link");
      font.rel = "stylesheet";
      font.href = "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500;1,600&family=Zilla+Slab:wght@600&display=swap";
      font.setAttribute("data-lake-fonts", "");
      document.head.appendChild(font);
    }
    var lakeName = frames[0].getAttribute("data-lake") || "minnetonka";
    fetch("/assets/lake-chart/lake-" + lakeName + "-chart.svg")
      .then(function (r) { return r.text(); })
      .then(function (txt) { frames.forEach(function (fig) { mount(fig, txt); }); })
      .catch(function () {});
  }
  if (!("IntersectionObserver" in window)) { start(); return; }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { start(); io.disconnect(); } });
  }, { rootMargin: "160px" });
  frames.forEach(function (fig) { io.observe(fig); });

  function mount(fig, txt) {
    var view = document.createElement("div");
    view.className = "lake-chart-view";
    view.innerHTML = txt;
    fig.classList.add("is-live");
    fig.appendChild(view);
    var svg = view.querySelector("svg");
    var chart = svg.querySelector("#chart");
    if (chart) pinSpecs(fig).forEach(function (spec) { addPin(spec, view, chart, svg); });
    var here = fig.getAttribute("data-here");
    if (here) markHere(svg, here);
    padHits(svg);
    svg.querySelectorAll("a.nav").forEach(function (a) {
      ["pointerenter", "focus", "pointerdown"].forEach(function (ev) { a.addEventListener(ev, function () { ensureTrace(svg, a); }); });
      a.addEventListener("pointerdown", function () {
        svg.querySelectorAll("a.nav.is-hot").forEach(function (n) { n.classList.remove("is-hot"); });
        a.classList.add("is-hot");
      });
    });
    chart = holdClip(chart);
    bindZoom(fig, view, svg, chart);
  }

  /* The bay is marked by a thin dashed ink-red line along its own shore only: the lake's coast, cut to this bay's region. */
  function ensureTrace(svg, a) {
    if (a._trace !== undefined) return a._trace;
    a._trace = null;
    var poly = a.querySelector(".bay-water");
    /* A lake drawn from its own outline (Lake Virginia) traces that outline; it is not part of #water. */
    if (poly && a.hasAttribute("data-own-shore")) {
      var own = poly.cloneNode(false);
      own.setAttribute("class", "bay-trace");
      own.setAttribute("pointer-events", "none");
      own.setAttribute("aria-hidden", "true");
      a.insertBefore(own, poly.nextSibling);
      a._trace = own;
      return own;
    }
    var water = svg.querySelector("#water");
    var defs = svg.querySelector("defs");
    if (!poly || !water || !defs) return null;
    var ns = "http://www.w3.org/2000/svg";
    var id = "trace-mask-" + (a.getAttribute("data-bay") || "x");
    var mk = document.createElementNS(ns, "mask");
    mk.setAttribute("id", id);
    mk.setAttribute("maskUnits", "userSpaceOnUse");
    mk.setAttribute("x", "0"); mk.setAttribute("y", "0"); mk.setAttribute("width", "800"); mk.setAttribute("height", "860");
    var region = document.createElementNS(ns, "path");
    region.setAttribute("d", poly.getAttribute("d"));
    region.setAttribute("fill", "#fff"); region.setAttribute("stroke", "#fff");
    region.setAttribute("stroke-width", "2.5"); region.setAttribute("stroke-linejoin", "round");
    mk.appendChild(region);
    defs.appendChild(mk);
    var tr = water.cloneNode(false);
    tr.removeAttribute("id");
    tr.setAttribute("class", "bay-trace");
    tr.setAttribute("mask", "url(#" + id + ")");
    tr.setAttribute("pointer-events", "none");
    tr.setAttribute("aria-hidden", "true");
    var holder = poly.parentNode;
    a.insertBefore(tr, holder.nextSibling);
    a._trace = tr;
    return tr;
  }

  function markHere(svg, here) {
    var mark = svg.querySelector('[data-bay="' + here + '"],[data-town="' + here + '"]');
    if (!mark) return;
    mark.classList.add("is-here");
    /* Draw the marked bay first among the links, so its outline lies under every other name. */
    var firstNav = mark.parentNode && mark.parentNode.querySelector(":scope > a[data-bay], :scope > a[data-town]");
    if (firstNav && firstNav !== mark) mark.parentNode.insertBefore(mark, firstNav);
    ensureTrace(svg, mark);
    var labels = mark.querySelectorAll("text.bay, text.town");
    if (!labels.length) return;
    /* The marked bay's name is set a touch larger. */
    labels.forEach(function (t) {
      if (!t.classList.contains("bay")) return;
      var fs = parseFloat(t.getAttribute("font-size"));
      if (!fs || t.getAttribute("data-grown")) return;
      var gs = Math.round(fs * 1.12 * 10) / 10;
      t.setAttribute("font-size", String(gs));
      t.setAttribute("data-grown", "1");
      t.querySelectorAll("tspan[dy]").forEach(function (s) { s.setAttribute("dy", String(Math.round(parseFloat(s.getAttribute("dy")) * 1.12 * 10) / 10)); });
      /* If the larger name would touch a sale pin, keep the original size. */
      var lb = t.getBBox(), hitPin = false;
      svg.querySelectorAll(".pin").forEach(function (pg) {
        var tr = pg.transform.baseVal.consolidate(), mm = tr ? tr.matrix : { e: 0, f: 0 };
        if (mm.e > lb.x - 10 && mm.e < lb.x + lb.width + 10 && mm.f > lb.y - 10 && mm.f < lb.y + lb.height + 10) hitPin = true;
      });
      if (hitPin) {
        t.setAttribute("font-size", String(fs));
        t.removeAttribute("data-grown");
        t.querySelectorAll("tspan[dy]").forEach(function (s) { s.setAttribute("dy", String(Math.round(parseFloat(s.getAttribute("dy")) / 1.12 * 10) / 10)); });
      }
    });
    var ns = "http://www.w3.org/2000/svg";
    var chart = svg.querySelector("#chart");
    var note = document.createElementNS(ns, "text");
    note.setAttribute("class", "here");
    note.setAttribute("font-family", "Cormorant Garamond, Georgia, Times New Roman, serif");
    note.setAttribute("font-weight", "600");
    note.setAttribute("fill", "#8C3A2A");
    note.setAttribute("pointer-events", "none");
    note.setAttribute("text-anchor", "middle");
    var topLine = document.createElementNS(ns, "tspan");
    topLine.textContent = "You are";
    var botLine = document.createElementNS(ns, "tspan");
    botLine.textContent = "here";
    note.appendChild(topLine);
    note.appendChild(botLine);
    chart.appendChild(note);
    var bg = document.createElementNS(ns, "rect");
    bg.setAttribute("class", "here-tag");
    bg.setAttribute("rx", "4");
    bg.setAttribute("fill", "#F7F1E4");
    bg.setAttribute("stroke", "#8C3A2A");
    bg.setAttribute("stroke-width", "1.4");
    bg.setAttribute("pointer-events", "none");
    var line = document.createElementNS(ns, "line");
    line.setAttribute("class", "here-line");
    line.setAttribute("stroke", "#8C3A2A");
    line.setAttribute("stroke-width", "2.4");
    line.setAttribute("pointer-events", "none");
    var pin = document.createElementNS(ns, "polygon");
    pin.setAttribute("class", "here-pin");
    pin.setAttribute("fill", "#8C3A2A");
    pin.setAttribute("pointer-events", "none");
    chart.insertBefore(pin, note);
    chart.insertBefore(line, pin);
    chart.insertBefore(bg, line);
    var target = unionBoxes(labels);
    var hereWater = mark.querySelector(".bay-water");
    var hereAim = { x: target.x + target.w / 2, y: target.y + target.h / 2 };
    if (hereWater) {
      try {
        var hb = hereWater.getBBox();
        var ax = hb.x + hb.width / 2, ay = hb.y + hb.height / 2;
        if (inLake(hereWater, null, ax, ay)) hereAim = { x: ax, y: ay };
      } catch (err) {}
    }
    var water = svg.querySelector("#water");
    var otherLake = svg.querySelector("#minnewashta");
    var parts = [note, bg, line, pin];
    function place(limit) {
      /* Measure with the tag shown; a hidden tag has no box. */
      parts.forEach(function (el) { el.style.display = ""; });
      var savedX = topLine.getAttribute("x");
      var savedY = topLine.getAttribute("y");
      var savedSize = note.getAttribute("font-size");
      var savedDy = botLine.getAttribute("dy");
      var blocked = obstacles(chart, mark);
      /* Zoomed in, the tag keeps the size it has on the whole plate, so it never grows into a slab. */
      var csm = chart.getScreenCTM();
      var ssm = svg.getScreenCTM();
      var ppu = csm ? csm.a : 1;
      var zs = limit && csm && ssm && ssm.a ? csm.a / ssm.a : 1;
      var kk = 1 / zs;
      curKK = kk;
      var visBox = target;
      if (hereWater) {
        try {
          var vb = hereWater.getBBox();
          if (vb.width) visBox = { x: vb.x, y: vb.y, w: vb.width, h: vb.height };
        } catch (err2) {}
      }
      var visible = !limit || (visBox.x < limit.x + limit.w && visBox.x + visBox.w > limit.x && visBox.y < limit.y + limit.h && visBox.y + visBox.h > limit.y);
      var work = limit;
      if (limit && !visible) {
        var inset = Math.min(30 / ppu, limit.w / 4, limit.h / 4);
        work = { x: limit.x + inset, y: limit.y + inset, w: limit.w - inset * 2, h: limit.h - inset * 2 };
      }
      var sizes = limit ? (visible ? [26, 22, 18, 15] : [20, 17, 15]).map(function (s) { return s * kk; }) : [24, 20, 17, 15];
      var capLen = limit ? 80 / ppu : 120;
      var aim = aimInView(hereWater, hereAim, limit);
      var chosen = null;
      var rise = 0;
      /* Try every size beside the place first; only then force the tag into the window. */
      for (var k = 0; k < sizes.length * 2 && !chosen; k++) {
        var forcing = k >= sizes.length || (limit && !visible);
        if (forcing && !limit) break;
        var size = sizes[k % sizes.length];
        note.setAttribute("font-size", String(Math.round(size * 10) / 10));
        topLine.setAttribute("x", "400");
        topLine.setAttribute("y", "400");
        botLine.setAttribute("x", "400");
        botLine.setAttribute("dy", String(Math.round(size * 1.08 * 10) / 10));
        var sample = note.getBBox();
        var tw = sample.width + 16 * kk, th = sample.height + 12 * kk;
        if (limit && (tw > work.w || th > work.h)) continue;
        rise = 400 - sample.y;
        chosen = forcing
          ? forceInside(target, blocked, tw, th, work)
          : besideHere(target, blocked, water, otherLake, tw, th, limit, capLen, hereWater, aim);
      }
      if (!chosen && !limit) {
        /* Full view must always show the tag; sit it in the window if the short-pointer search missed. */
        var size = 20;
        note.setAttribute("font-size", "20");
        topLine.setAttribute("x", "400");
        topLine.setAttribute("y", "400");
        botLine.setAttribute("x", "400");
        botLine.setAttribute("dy", String(Math.round(20 * 1.08 * 10) / 10));
        var sample2 = note.getBBox();
        tw = sample2.width + 16;
        th = sample2.height + 12;
        rise = 400 - sample2.y;
        chosen = forceInside(target, blocked, tw, th, { x: 22, y: 100, w: 752, h: 530 });
      }
      if (!chosen && limit) {
        /* Zoomed in with no clear spot: the tinted water still shows the place; the tag waits for more room. */
        parts.forEach(function (el) { el.style.display = "none"; });
        return;
      }
      if (!chosen) {
        parts.forEach(function (el) { el.style.display = "none"; });
        return;
      }
      var ax = chosen.x + chosen.w / 2;
      var ay = chosen.y + rise + 6 * kk;
      topLine.setAttribute("x", String(Math.round(ax * 10) / 10));
      topLine.setAttribute("y", String(Math.round(ay * 10) / 10));
      botLine.setAttribute("x", String(Math.round(ax * 10) / 10));
      bg.setAttribute("x", String(Math.round(chosen.x * 10) / 10));
      bg.setAttribute("y", String(Math.round(chosen.y * 10) / 10));
      bg.setAttribute("width", String(Math.round(chosen.w * 10) / 10));
      bg.setAttribute("height", String(Math.round(chosen.h * 10) / 10));
      bg.setAttribute("stroke-width", limit ? String(Math.round(1.3 / ppu * 100) / 100) : "1.4");
      bg.setAttribute("rx", limit ? String(Math.round(3 / ppu * 100) / 100) : "4");
      line.setAttribute("stroke-width", limit ? String(Math.round(2 / ppu * 100) / 100) : "2.4");
      /* The pointer aims at the tinted bay (or the town name), and stays short, inside the frame. */
      var aimPt = chosen.tip || aim;
      var tail = edgePoint(chosen, aimPt.x, aimPt.y);
      var tip = chosen.tip ? { x: aimPt.x, y: aimPt.y } : clipTip(limit, tail, aimPt);
      var onPlace = hereWater ? inLake(hereWater, null, chosen.x + chosen.w / 2, chosen.y + chosen.h / 2) : false;
      var maxLen = limit ? (visible ? 80 : 36) / ppu : 90;
      var dl = Math.hypot(tip.x - tail.x, tip.y - tail.y);
      if (onPlace || chosen.onHere || chosen.touching) {
        line.style.display = "none";
        pin.style.display = "none";
      } else {
        line.style.display = "";
        pin.style.display = "";
        if (dl > maxLen) tip = { x: tail.x + (tip.x - tail.x) / dl * maxLen, y: tail.y + (tip.y - tail.y) / dl * maxLen };
        if (segHits(tip, tail, blocked.lines)) tip = tail;
        line.setAttribute("x1", String(Math.round(tip.x * 10) / 10));
        line.setAttribute("y1", String(Math.round(tip.y * 10) / 10));
        line.setAttribute("x2", String(Math.round(tail.x * 10) / 10));
        line.setAttribute("y2", String(Math.round(tail.y * 10) / 10));
        line.setAttribute("points", Math.round(tip.x * 10) / 10 + "," + Math.round(tip.y * 10) / 10 + " " + Math.round(tail.x * 10) / 10 + "," + Math.round(tail.y * 10) / 10);
        pin.setAttribute("points", hereArrow(tip.x, tip.y, tail.x, tail.y, limit ? kk : 1));
      }
    }
    svg._seatHere = place;
    place(null);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { place(svg._hereLimit || null); if (svg._declutter) svg._declutter(); });
    }
  }

  function inLake(water, other, x, y) {
    var svg = (water || other) && (water || other).ownerSVGElement;
    if (!svg) return false;
    var p = svg.createSVGPoint();
    p.x = x;
    p.y = y;
    if (water && water.isPointInFill(p)) return true;
    if (other && other.isPointInFill(p)) return true;
    return false;
  }

  function aimInView(hereWater, fallback, limit) {
    var aim = fallback;
    if (hereWater) {
      try {
        var b = hereWater.getBBox();
        var cx = b.x + b.width / 2, cy = b.y + b.height / 2;
        if (inLake(hereWater, null, cx, cy)) aim = { x: cx, y: cy };
        if (limit) {
          var inLim = function (x, y) { return x >= limit.x && x <= limit.x + limit.w && y >= limit.y && y <= limit.y + limit.h; };
          if (!inLim(aim.x, aim.y)) {
            var best = null, bestD = 1e12;
            for (var x = b.x; x <= b.x + b.width; x += 8) {
              for (var y = b.y; y <= b.y + b.height; y += 8) {
                if (!inLim(x, y) || !inLake(hereWater, null, x, y)) continue;
                var d = Math.hypot(x - cx, y - cy);
                if (d < bestD) { bestD = d; best = { x: x, y: y }; }
              }
            }
            if (best) aim = best;
          }
        }
      } catch (e) {}
    }
    return aim;
  }

  /* The tag marks the tinted bay itself: first choice is a tag centred on the tint,
     otherwise the nearest open spot with a short pointer that ends on the tint. */
  var curKK = 1;
  function besideHere(target, blocked, water, other, tw, th, limit, capLen, hereWater, aim) {
    var cx = (aim && aim.x != null) ? aim.x : target.x + target.w / 2;
    var cy = (aim && aim.y != null) ? aim.y : target.y + target.h / 2;
    var kk = curKK;
    var samples = [];
    var bb = null;
    if (hereWater) {
      try {
        var hb = hereWater.getBBox();
        bb = { x: hb.x, y: hb.y, w: hb.width, h: hb.height };
        var all = [];
        var inLim = function (x, y) { return !limit || (x >= limit.x + 2 && x <= limit.x + limit.w - 2 && y >= limit.y + 2 && y <= limit.y + limit.h - 2); };
        for (var sx = bb.x + 2; sx < bb.x + bb.w; sx += 3) {
          for (var sy = bb.y + 2; sy < bb.y + bb.h; sy += 3) {
            if (!inLim(sx, sy) || !inLake(hereWater, null, sx, sy)) continue;
            all.push({ x: sx, y: sy });
          }
        }
        /* Keep points off the place's own name and off pins, so the pointer lands on open tint. */
        for (var q = 0; q < all.length; q++) {
          var pt = { x: all[q].x, y: all[q].y, w: 0, h: 0 };
          if (!hitsBox({ x: pt.x - 1, y: pt.y - 1, w: 2, h: 2 }, blocked.lines)) samples.push(all[q]);
        }
        if (!samples.length) samples = all;
      } catch (err) {}
    }
    if (!samples.length) samples = [{ x: cx, y: cy }];
    var maxPtr = limit ? Math.max(28, 70 * kk) : 46;
    var reachPad = maxPtr;
    var rx0 = (bb ? bb.x : cx) - reachPad - tw;
    var ry0 = (bb ? bb.y : cy) - reachPad - th;
    var rx1 = (bb ? bb.x + bb.w : cx) + reachPad;
    var ry1 = (bb ? bb.y + bb.h : cy) + reachPad;
    var step = 4 * kk;
    var tinyLake = !!(bb && hereWater.closest("a") && hereWater.closest("a").hasAttribute("data-own-shore") && (bb.w < tw || bb.h < th));
    var best = null, bestScore = 1e12;
    for (var top = ry0; top <= ry1; top += step) {
      for (var left = rx0; left <= rx1; left += step) {
        var box = { x: left, y: top, w: tw, h: th };
        if (!boxFits(box, limit)) continue;
        if (hitsBox(box, blocked.tags) || hitsBox(box, [target])) continue;
        /* A small lake (Lake Virginia) is smaller than its own tag: the tag sits beside it and points in, never on top of it. */
        if (tinyLake && (hitsBox(box, [{ x: bb.x - 3, y: bb.y - 3, w: bb.w + 6, h: bb.h + 6 }]) || tagTouchesWater(box, water, other))) continue;
        var mx = box.x + box.w / 2, my = box.y + box.h / 2;
        var onHere = !!(hereWater && inLake(hereWater, null, mx, my));
        var wet = !onHere && tagOnWater(box, water, other);
        if (onHere) {
          var sc = -5000 + Math.hypot(mx - cx, my - cy);
          if (sc < bestScore) { bestScore = sc; best = { x: box.x, y: box.y, w: box.w, h: box.h, onHere: true, tip: { x: mx, y: my } }; }
          continue;
        }
        var bestS = null, bestD = 1e12;
        for (var i = 0; i < samples.length; i++) {
          var dx = Math.max(box.x - samples[i].x, 0, samples[i].x - box.x - box.w);
          var dy = Math.max(box.y - samples[i].y, 0, samples[i].y - box.y - box.h);
          var d = Math.hypot(dx, dy);
          if (d < bestD) { bestD = d; bestS = samples[i]; }
        }
        if (!bestS || bestD > maxPtr) continue;
        var tail = edgePoint(box, bestS.x, bestS.y);
        if (segHits(tail, bestS, blocked.lines)) continue;
        var score = bestD * 2 + (wet ? 400 : 0) + Math.hypot(mx - cx, my - cy) * 0.04;
        if (score < bestScore) { bestScore = score; best = { x: box.x, y: box.y, w: box.w, h: box.h, tip: { x: bestS.x, y: bestS.y }, touching: bestD < 2 }; }
      }
    }
    if (best) return best;
    return besideHereFar(target, blocked, water, other, tw, th, limit, capLen, hereWater, aim);
  }

  /* Older search: nearest open parchment with a pointer to the place's centre. Only used when no spot reaches the tint. */
  function besideHereFar(target, blocked, water, other, tw, th, limit, capLen, hereWater, aim) {
    var cx = (aim && aim.x != null) ? aim.x : target.x + target.w / 2;
    var cy = (aim && aim.y != null) ? aim.y : target.y + target.h / 2;
    var angles = 24;
    var reaches = [0, 8, 16, 28, 42, 58, 76, 98].map(function (r) { return r * curKK; });
    var best = null;
    var bestScore = 1e12;
    var besideLandOnly = true;
    function consider(box) {
      if (!boxFits(box, limit)) return;
      if (hitsBox(box, blocked.tags) || hitsBox(box, [target])) return;
      var a = { x: cx, y: cy };
      var b = edgePoint(box, cx, cy);
      var plen = Math.hypot(cx - (box.x + box.w / 2), cy - (box.y + box.h / 2));
      var cap = capLen || (limit ? Math.max(180, Math.hypot(limit.w, limit.h)) : 90);
      if (plen > cap) return;
      if (segHits(a, b, blocked.lines)) return;
      var onHere = !!(hereWater && inLake(hereWater, null, box.x + box.w / 2, box.y + box.h / 2));
      var wet = !onHere && tagOnWater(box, water, other);
      if (besideLandOnly && wet) return;
      var score = (wet ? 8000 : 0) + (onHere ? -250 : 0) + plen * 1.6;
      if (score < bestScore) {
        bestScore = score;
        best = { x: box.x, y: box.y, w: box.w, h: box.h, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
      }
    }
    for (var r = 0; r < reaches.length; r++) {
      for (var i = 0; i < angles; i++) {
        var ang = (Math.PI * 2 * i) / angles;
        var ux = Math.cos(ang);
        var uy = Math.sin(ang);
        var reach = support(target, ux, uy) + reaches[r] + support({ x: 0, y: 0, w: tw, h: th }, ux, uy);
        consider({ x: cx + ux * reach - tw / 2, y: cy + uy * reach - th / 2, w: tw, h: th });
      }
    }
    if (best) return best;
    besideLandOnly = false;
    for (var r2 = 0; r2 < reaches.length; r2++) {
      for (var i2 = 0; i2 < angles; i2++) {
        var ang2 = (Math.PI * 2 * i2) / angles;
        var ux2 = Math.cos(ang2);
        var uy2 = Math.sin(ang2);
        var reach2 = support(target, ux2, uy2) + reaches[r2] + support({ x: 0, y: 0, w: tw, h: th }, ux2, uy2);
        consider({ x: cx + ux2 * reach2 - tw / 2, y: cy + uy2 * reach2 - th / 2, w: tw, h: th });
      }
    }
    if (best) return best;
    var x0 = limit ? limit.x : 22;
    var y0 = limit ? limit.y : 98;
    var x1 = limit ? limit.x + limit.w - tw : 776 - tw;
    var y1 = limit ? limit.y + limit.h - th : 640 - th;
    var step = (limit ? 12 : 18) * curKK;
    for (var top = y0; top <= y1; top += step) {
      for (var left = x0; left <= x1; left += step) consider({ x: left, y: top, w: tw, h: th });
    }
    return best;
  }

  function clipTip(limit, inside, tip) {
    if (!limit) return tip;
    if (tip.x >= limit.x && tip.x <= limit.x + limit.w && tip.y >= limit.y && tip.y <= limit.y + limit.h) return tip;
    var dx = tip.x - inside.x;
    var dy = tip.y - inside.y;
    var hits = [];
    function add(t) { if (t > 0 && t <= 1) hits.push(t); }
    if (dx) { add((limit.x - inside.x) / dx); add((limit.x + limit.w - inside.x) / dx); }
    if (dy) { add((limit.y - inside.y) / dy); add((limit.y + limit.h - inside.y) / dy); }
    var best = 0;
    for (var i = 0; i < hits.length; i++) {
      var t = hits[i];
      var px = inside.x + dx * t;
      var py = inside.y + dy * t;
      if (px < limit.x - 1 || px > limit.x + limit.w + 1 || py < limit.y - 1 || py > limit.y + limit.h + 1) continue;
      if (t > best) best = t;
    }
    return { x: inside.x + dx * best, y: inside.y + dy * best };
  }

  function boxFits(box, limit) {
    if (limit) {
      return box.x >= limit.x - 0.5 && box.y >= limit.y - 0.5 && box.x + box.w <= limit.x + limit.w + 0.5 && box.y + box.h <= limit.y + limit.h + 0.5;
    }
    return box.x >= 20 && box.y >= 98 && box.x + box.w <= 780 && box.y + box.h <= 644;
  }

  function support(box, ux, uy) {
    return Math.abs(ux) * box.w / 2 + Math.abs(uy) * box.h / 2;
  }

  function tagOnWater(box, water, other) {
    /* Center decides: a tag may hang off a thin point of land and still sit on parchment. */
    return inLake(water, other, box.x + box.w / 2, box.y + box.h / 2);
  }

  /* Stricter than tagOnWater: any part of the tag (nine sample points) over water. */
  function tagTouchesWater(box, water, other) {
    for (var i = 0; i <= 2; i++) for (var j = 0; j <= 2; j++) {
      if (inLake(water, other, box.x + box.w * i / 2, box.y + box.h * j / 2)) return true;
    }
    return false;
  }

  function hereArrow(x1, y1, x2, y2, kk) {
    kk = kk || 1;
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len = Math.hypot(dx, dy) || 1;
    var ux = dx / len;
    var uy = dy / len;
    var px = -uy;
    var py = ux;
    var base = Math.min(9 * kk, len * 0.45);
    var wing = 3.4 * kk;
    return [
      x1, y1,
      x1 + ux * base + px * wing, y1 + uy * base + py * wing,
      x1 + ux * base - px * wing, y1 + uy * base - py * wing
    ].map(function (n) { return Math.round(n * 10) / 10; }).join(",");
  }

  function aX(box, target) {
    var x = target.x + target.w / 2;
    if (x < box.x) return box.x;
    if (x > box.x + box.w) return box.x + box.w;
    return x;
  }

  function aY(box, target) {
    var y = target.y + target.h / 2;
    if (y < box.y) return box.y;
    if (y > box.y + box.h) return box.y + box.h;
    return y;
  }

  function unionBoxes(nodes) {
    var b = null;
    for (var i = 0; i < nodes.length; i++) {
      var o = nodes[i].getBBox();
      if (!o.width && !o.height) continue;
      if (!b) b = { x: o.x, y: o.y, w: o.width, h: o.height };
      else {
        var x0 = Math.min(b.x, o.x), y0 = Math.min(b.y, o.y);
        var x1 = Math.max(b.x + b.w, o.x + o.width), y1 = Math.max(b.y + b.h, o.y + o.height);
        b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      }
    }
    return b;
  }

  function obstacles(chart, mark) {
    var tags = [];
    var lines = [];
    chart.querySelectorAll("text, .town-dot").forEach(function (el) {
      if (el.classList && (el.classList.contains("here") || el.classList.contains("minor"))) return;
      /* The current bay or town name stays visible; the tag sits off it. */
      var o = el.getBBox();
      if (!o.width && !o.height) return;
      var sw = parseFloat(el.getAttribute("stroke-width") || "0") || 0;
      var loose = sw / 2 + 8;
      var tight = sw / 2 + 1;
      tags.push({ x: o.x - loose, y: o.y - loose, w: o.width + loose * 2, h: o.height + loose * 2 });
      lines.push({ x: o.x - tight, y: o.y - tight, w: o.width + tight * 2, h: o.height + tight * 2 });
    });
    var svg = chart.ownerSVGElement;
    var roseEls = svg ? [svg.querySelector(".rose"), svg.querySelector(".rose-cap")] : [];
    roseEls.forEach(function (rose) {
    if (rose && rose.getScreenCTM && chart.getScreenCTM && chart.getScreenCTM() && rose.getBoundingClientRect().width) {
      var rb = rose.getBBox();
      var rm = chart.getScreenCTM().inverse().multiply(rose.getScreenCTM());
      var c1 = { x: rm.a * rb.x + rm.c * rb.y + rm.e, y: rm.b * rb.x + rm.d * rb.y + rm.f };
      var c2 = { x: rm.a * (rb.x + rb.width) + rm.c * (rb.y + rb.height) + rm.e, y: rm.b * (rb.x + rb.width) + rm.d * (rb.y + rb.height) + rm.f };
      var rbox = { x: Math.min(c1.x, c2.x) - 4, y: Math.min(c1.y, c2.y) - 4, w: Math.abs(c2.x - c1.x) + 8, h: Math.abs(c2.y - c1.y) + 8 };
      tags.push(rbox);
    }
    });
    chart.querySelectorAll(".pin circle.outer").forEach(function (pin) {
      var pb = pin.getBBox();
      var tr = pin.parentNode.transform.baseVal.consolidate();
      var m = tr ? tr.matrix : { e: 0, f: 0 };
      var box = { x: m.e + pb.x - 4, y: m.f + pb.y - 4, w: pb.width + 8, h: pb.height + 8 };
      tags.push(box);
      lines.push(box);
    });
    /* The zoom buttons sit over the chart; the tag stays clear of them. */
    var barEl = svg && svg.parentNode && svg.parentNode.querySelector(".lake-zoom");
    if (barEl && chart.getScreenCTM && chart.getScreenCTM()) {
      var br = barEl.getBoundingClientRect();
      if (br.width && br.height) {
        var inv = chart.getScreenCTM().inverse();
        var p1 = svg.createSVGPoint(); p1.x = br.left - 4; p1.y = br.top - 4;
        var p2 = svg.createSVGPoint(); p2.x = br.right + 4; p2.y = br.bottom + 4;
        var q1 = p1.matrixTransform(inv), q2 = p2.matrixTransform(inv);
        tags.push({ x: Math.min(q1.x, q2.x), y: Math.min(q1.y, q2.y), w: Math.abs(q2.x - q1.x), h: Math.abs(q2.y - q1.y) });
      }
    }
    return { tags: tags, lines: lines };
  }

  /* The zoom hint sits on the bottom edge of the map window. */
  function chromeZones() {
    return [{ x: 150, y: 620, w: 500, h: 70 }];
  }

  function findHereSpot(target, mine, blocked, tw, th, rise, step) {
    var tcx = target.x + target.w / 2;
    var tcy = target.y + target.h / 2;
    var best = null;
    var bestScore = 1e12;
    for (var top = 108; top <= 640 - th; top += step) {
      for (var left = 26; left <= 774 - tw; left += step) {
        var box = { x: left, y: top, w: tw, h: th };
        if (hitsBox(box, mine) || hitsBox(box, blocked) || hitsBox(box, chromeZones())) continue;
        var route = hereRoute(target, box, blocked);
        if (!route) continue;
        var ax = left + tw / 2;
        var ay = top + rise + 6;
        var score = route.len + Math.hypot(ax - tcx, ay - tcy) * 0.15;
        if (score < bestScore) bestScore = score;
        else continue;
        best = { x: ax, y: ay, box: box, points: route.points };
      }
    }
    return best;
  }

  function hereRoute(target, box, blocked) {
    var tcx = target.x + target.w / 2;
    var tcy = target.y + target.h / 2;
    var tagX = tcx < box.x ? box.x : (tcx > box.x + box.w ? box.x + box.w : tcx);
    var tagY = tcy < box.y ? box.y : (tcy > box.y + box.h ? box.y + box.h : tcy);
    var routes = [
      [{ x: tagX, y: tcy }, { x: tagX, y: tagY }],
      [{ x: tcx, y: tagY }, { x: tagX, y: tagY }]
    ];
    var best = null;
    for (var i = 0; i < routes.length; i++) {
      var elbow = routes[i][0];
      var end = routes[i][1];
      var start = edgePoint(target, elbow.x, elbow.y);
      if (segHits(start, elbow, blocked) || segHits(elbow, end, blocked)) continue;
      var len = Math.abs(elbow.x - start.x) + Math.abs(elbow.y - start.y) + Math.abs(end.x - elbow.x) + Math.abs(end.y - elbow.y);
      if (!best || len < best.len) best = { len: len, points: [start, elbow, end] };
    }
    return best;
  }

  function edgePoint(box, tx, ty) {
    var cx = box.x + box.w / 2;
    var cy = box.y + box.h / 2;
    var dx = tx - cx;
    var dy = ty - cy;
    if (!dx && !dy) return { x: cx, y: cy };
    var sx = dx ? (box.w / 2) / Math.abs(dx) : 1e9;
    var sy = dy ? (box.h / 2) / Math.abs(dy) : 1e9;
    var s = Math.min(sx, sy);
    return { x: cx + dx * s, y: cy + dy * s };
  }

  /* Last resort while zoomed: the closest open cell that stays inside the view. */
  function forceInside(target, blocked, tw, th, limit) {
    if (!limit || tw > limit.w || th > limit.h) return null;
    var best = null;
    var bestScore = 1e12;
    var cx = target.x + target.w / 2;
    var cy = target.y + target.h / 2;
    for (var y = limit.y; y <= limit.y + limit.h - th; y += 10 * curKK) {
      for (var x = limit.x; x <= limit.x + limit.w - tw; x += 10 * curKK) {
        var box = { x: x, y: y, w: tw, h: th };
        if (hitsBox(box, blocked.tags) || hitsBox(box, [target])) continue;
        var a = edgePoint(target, x + tw / 2, y + th / 2);
        var b = edgePoint(box, cx, cy);
        var score = Math.hypot(a.x - b.x, a.y - b.y);
        if (score < bestScore) {
          bestScore = score;
          best = { x: x, y: y, w: tw, h: th, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
        }
      }
    }
    return best;
  }

  function hitsBox(box, list) {
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (box.x < o.x + o.w && box.x + box.w > o.x && box.y < o.y + o.h && box.y + box.h > o.y) return true;
    }
    return false;
  }

  function segHits(a, b, list) {
    if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5) return false;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (inside(a, o) || inside(b, o)) return true;
      var edges = [
        [o.x, o.y, o.x + o.w, o.y],
        [o.x + o.w, o.y, o.x + o.w, o.y + o.h],
        [o.x, o.y + o.h, o.x + o.w, o.y + o.h],
        [o.x, o.y, o.x, o.y + o.h]
      ];
      for (var e = 0; e < 4; e++) {
        if (segsCross(a.x, a.y, b.x, b.y, edges[e][0], edges[e][1], edges[e][2], edges[e][3])) return true;
      }
    }
    return false;
  }

  function inside(p, o) {
    return p.x > o.x + 0.4 && p.x < o.x + o.w - 0.4 && p.y > o.y + 0.4 && p.y < o.y + o.h - 0.4;
  }

  function segsCross(ax, ay, bx, by, cx, cy, dx, dy) {
    function cross(x1, y1, x2, y2, x3, y3) { return (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1); }
    var d1 = cross(cx, cy, dx, dy, ax, ay);
    var d2 = cross(cx, cy, dx, dy, bx, by);
    var d3 = cross(ax, ay, bx, by, cx, cy);
    var d4 = cross(ax, ay, bx, by, dx, dy);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  function pinBox(pin) {
    var pb = pin.getBBox();
    var tr = pin.transform.baseVal.consolidate();
    if (!tr) return pb;
    var m = tr.matrix;
    return { x: m.e + pb.x, y: m.f + pb.y, width: pb.width, height: pb.height };
  }

  function padHits(svg) {
    var box = svg.getBoundingClientRect();
    if (!box.width) return;
    var unit = svg.viewBox.baseVal.width / box.width;
    var need = 44 * unit;
    var ns = "http://www.w3.org/2000/svg";
    svg.querySelectorAll("a.nav").forEach(function (a) {
      var texts = a.querySelectorAll("text");
      if (!texts.length) return;
      var b = texts[0].getBBox();
      for (var i = 1; i < texts.length; i++) {
        var t = texts[i].getBBox();
        var x0 = Math.min(b.x, t.x), y0 = Math.min(b.y, t.y);
        var x1 = Math.max(b.x + b.width, t.x + t.width);
        var y1 = Math.max(b.y + b.height, t.y + t.height);
        b = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      }
      var w = Math.max(b.width + 12, need);
      var h = Math.max(b.height + 12, need);
      var r = document.createElementNS(ns, "rect");
      r.setAttribute("class", "hit");
      r.setAttribute("x", b.x - (w - b.width) / 2);
      r.setAttribute("y", b.y - (h - b.height) / 2);
      r.setAttribute("width", w);
      r.setAttribute("height", h);
      r.setAttribute("fill", "transparent");
      a.insertBefore(r, a.firstChild);
    });
    svg.querySelectorAll(".pin").forEach(function (pin) {
      if (pin.querySelector(".pin-hit")) return;
      var hit = document.createElementNS(ns, "circle");
      hit.setAttribute("class", "pin-hit");
      hit.setAttribute("r", String(need / 2));
      hit.setAttribute("fill", "transparent");
      pin.insertBefore(hit, pin.firstChild);
    });
  }

  /* A page can carry up to three sales: data-pin-*, data-pin2-*, data-pin3-*. */
  function pinSpecs(fig) {
    var out = [];
    ["pin", "pin2", "pin3"].forEach(function (p) {
      var x = fig.getAttribute("data-" + p + "-x");
      var y = fig.getAttribute("data-" + p + "-y");
      var addr = String(fig.getAttribute("data-" + p + "-addr") || "").replace(/^\s*\d+[A-Za-z]?\s+/, ""); /* house rule: street name only, never the house number */
      var town = fig.getAttribute("data-" + p + "-town") || "";
      if (!x || !y || !(addr || town)) return;
      out.push({
        id: p, x: parseFloat(x), y: parseFloat(y), addr: addr, town: town,
        sold: fig.getAttribute("data-" + p + "-sold") || "",
        price: fig.getAttribute("data-" + p + "-price") || ""
      });
    });
    return out;
  }

  function overlaps(a, b, pad) {
    pad = pad || 0;
    return a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
  }

  function addPin(spec, view, chart, svg) {
    var ns = "http://www.w3.org/2000/svg";
    var x = spec.x;
    var y = spec.y;
    var g = document.createElementNS(ns, "g");
    g.setAttribute("class", "pin");
    g.setAttribute("transform", "translate(" + x + " " + y + ")");
    g.setAttribute("role", "button");
    g.setAttribute("tabindex", "0");
    g.setAttribute("data-pin", spec.id);
    var label = [spec.addr, spec.town].filter(Boolean).join(", ") + (spec.sold ? ", sold " + spec.sold : "") + (spec.price ? ", " + spec.price : "");
    g.setAttribute("aria-label", label);
    var outer = document.createElementNS(ns, "circle");
    outer.setAttribute("class", "outer");
    outer.setAttribute("r", "5.5");
    var inner = document.createElementNS(ns, "circle");
    inner.setAttribute("class", "inner");
    inner.setAttribute("r", "2.2");
    g.appendChild(outer);
    g.appendChild(inner);
    chart.appendChild(g);
    var card = document.createElement("div");
    card.className = "lake-pin-card";
    card.hidden = true;
    function esc(s) { return String(s || "").replace(/[&<>]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]; }); }
    card.setAttribute("data-pin", spec.id);
    card.innerHTML = "<button type=\"button\" class=\"x\" aria-label=\"Close\">×</button>" + (spec.addr ? "<p>" + esc(spec.addr) + "</p>" : "") + (spec.town ? "<p>" + esc(spec.town) + "</p>" : "") + (spec.sold ? "<p>Sold " + esc(spec.sold) + "</p>" : "") + (spec.price ? "<p class=\"price\">" + esc(spec.price) + "</p>" : "");
    view.appendChild(card);
    /* The card opens beside the pin, on the side that keeps the You are here tag, the other pins and the zoom buttons in view. */
    function place() {
      var pr = g.getBoundingClientRect();
      var vr = view.getBoundingClientRect();
      var cw = card.offsetWidth, ch = card.offsetHeight, gap = 10;
      var keep = [];
      view.querySelectorAll(".here-tag, text.here, .lake-zoom").forEach(function (el) {
        if (el.style && el.style.display === "none") return;
        var r = el.getBoundingClientRect();
        if (r.width && r.height) keep.push(r);
      });
      view.querySelectorAll(".pin").forEach(function (el) {
        if (el !== g) keep.push(el.getBoundingClientRect());
      });
      var midY = pr.top - vr.top + pr.height / 2 - ch / 2;
      var midX = pr.left - vr.left + pr.width / 2 - cw / 2;
      var tries = [
        { left: pr.left - vr.left - cw - gap, top: pr.top - vr.top - 4 },
        { left: pr.right - vr.left + gap, top: pr.top - vr.top - 4 },
        { left: pr.left - vr.left - cw - gap, top: midY },
        { left: pr.right - vr.left + gap, top: midY },
        { left: midX, top: pr.bottom - vr.top + gap },
        { left: midX, top: pr.top - vr.top - ch - gap },
        { left: pr.left - vr.left - cw - gap, top: pr.bottom - vr.top - ch + 4 },
        { left: pr.right - vr.left + gap, top: pr.bottom - vr.top - ch + 4 }
      ];
      function clampBox(c) {
        var l = Math.min(Math.max(8, c.left), vr.width - cw - 8);
        var tp = Math.min(Math.max(8, c.top), vr.height - ch - 8);
        return { left: l, top: tp };
      }
      /* Names on screen: the card avoids bay names first, then lake and town names. */
      var names = [];
      chart.querySelectorAll("text:not(.here)").forEach(function (t) {
        if (t.classList.contains("is-under")) return;
        if (t.classList.contains("minor") && !t.classList.contains("is-open")) return;
        var r = t.getBoundingClientRect();
        if (!r.width || !r.height) return;
        var w = t.classList.contains("bay") ? 1000 : (t.classList.contains("town") ? 60 : 200);
        names.push({ r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, w: w });
      });
      /* The plate's own title, compass and scale are kept clear where there is room. */
      svg.querySelectorAll("text").forEach(function (t) {
        if (chart.contains(t)) return;
        var r = t.getBoundingClientRect();
        if (!r.width || !r.height) return;
        names.push({ r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, w: 30 });
      });
      function nameCost(box) {
        var cost = 0;
        for (var n = 0; n < names.length; n++) if (overlaps(box, names[n].r, 1)) cost += names[n].w;
        return cost;
      }
      function hardClear(box, pad) {
        if (overlaps(box, pr, 4)) return false;
        for (var k = 0; k < keep.length; k++) if (overlaps(box, keep[k], pad)) return false;
        return true;
      }
      var pick = null, fallback = null, bestCost = 1e12;
      var pcx = pr.left + pr.width / 2, pcy = pr.top + pr.height / 2;
      function consider(c) {
        var box = { left: vr.left + c.left, top: vr.top + c.top, right: vr.left + c.left + cw, bottom: vr.top + c.top + ch };
        if (!hardClear(box, 6)) return;
        var dist = Math.hypot((box.left + box.right) / 2 - pcx, (box.top + box.bottom) / 2 - pcy);
        var cost = nameCost(box) + dist * 0.1;
        if (cost < bestCost) { bestCost = cost; pick = c; }
      }
      for (var i = 0; i < tries.length; i++) {
        var c = clampBox(tries[i]);
        var box0 = { left: vr.left + c.left, top: vr.top + c.top, right: vr.left + c.left + cw, bottom: vr.top + c.top + ch };
        if (overlaps(box0, pr, 4)) continue;
        if (!fallback) fallback = c;
        consider(c);
      }
      if (!pick || bestCost >= 60) {
        for (var top = 8; top <= vr.height - ch - 8; top += 8) {
          for (var left = 8; left <= vr.width - cw - 8; left += 8) consider({ left: left, top: top });
        }
      }
      pick = pick || fallback || clampBox(tries[0]);
      card.style.left = pick.left + "px";
      card.style.top = pick.top + "px";
    }
    /* On phone widths the card is a slim strip just under the chart frame, so it covers no names, compass, scale or buttons. */
    var fig = view.parentNode;
    function phone() { return Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth) <= 430; }
    function shutOthers() {
      document.querySelectorAll(".lake-pin-card").forEach(function (c) { if (c !== card) c.hidden = true; });
    }
    function open(e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      shutOthers();
      if (phone()) {
        if (card.parentNode !== fig.parentNode) fig.parentNode.insertBefore(card, fig.nextSibling);
        card.classList.add("is-docked");
        card.style.left = ""; card.style.top = "";
        card.hidden = false;
        var cr = card.getBoundingClientRect();
        if (cr.bottom > window.innerHeight - 8) window.scrollBy(0, cr.bottom - window.innerHeight + 12);
      } else {
        if (card.parentNode !== view) view.appendChild(card);
        card.classList.remove("is-docked");
        card.hidden = false;
        place();
      }
      if (svg._declutter) svg._declutter();
    }
    function shut(e) {
      if (e) e.stopPropagation();
      card.hidden = true;
      if (svg._declutter) svg._declutter();
    }
    g.addEventListener("click", open);
    g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") open(e); });
    card.querySelector(".x").addEventListener("click", shut);
    view.addEventListener("click", function (e) {
      if (card.hidden) return;
      if (e.target.closest && (e.target.closest(".pin") || e.target.closest(".lake-pin-card"))) return;
      card.hidden = true;
      if (svg._declutter) svg._declutter();
    });
  }

  /* The clip stays on a parent that does not zoom, so the lake cannot paint outside the frame. */
  function holdClip(chart) {
    var clip = chart.getAttribute("clip-path");
    if (!clip) return chart;
    var ns = "http://www.w3.org/2000/svg";
    var holder = document.createElementNS(ns, "g");
    holder.setAttribute("clip-path", clip);
    chart.removeAttribute("clip-path");
    chart.parentNode.insertBefore(holder, chart);
    holder.appendChild(chart);
    return chart;
  }

  function bindZoom(fig, view, svg, chart) {
    if (!chart) return;
    var scale = 1, tx = 0, ty = 0;
    var pinch = null, pan = null, drag = null, pageDrag = null, gestureOn = null;
    var lastTap = 0, lastXY = null, touchZoomAt = 0, pinchLift = false;
    var winEl = svg.querySelector("#mapwindow rect");
    var W = {
      x: parseFloat(winEl.getAttribute("x")),
      y: parseFloat(winEl.getAttribute("y")),
      w: parseFloat(winEl.getAttribute("width")),
      h: parseFloat(winEl.getAttribute("height"))
    };
    var bar = document.createElement("div");
    bar.className = "lake-zoom";
    bar.innerHTML = '<button type="button" data-z="in" aria-label="Zoom in"><span>+</span></button><button type="button" data-z="out" aria-label="Zoom out"><span>−</span></button><button type="button" data-z="reset" aria-label="Show the whole lake"><span>↺</span></button>';
    var hint = document.createElement("p");
    hint.className = "lake-zoom-hint";
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    hint.textContent = coarse ? "Pinch or tap + for more bays" : "Pinch or click + for more bays";
    view.appendChild(bar);
    view.appendChild(hint);
    function userPoint(el, clientX, clientY) {
      var pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      var ctm = el.getScreenCTM();
      if (ctm) {
        var p = pt.matrixTransform(ctm.inverse());
        return { x: p.x, y: p.y };
      }
      var box = svg.getBoundingClientRect();
      var vb = svg.viewBox.baseVal;
      return {
        x: vb.x + (clientX - box.left) / box.width * vb.width,
        y: vb.y + (clientY - box.top) / box.height * vb.height
      };
    }
    function clampPan() {
      if (scale <= 1.001) { scale = 1; tx = 0; ty = 0; return; }
      var maxX = W.x * (1 - scale);
      var minX = (W.x + W.w) * (1 - scale);
      var maxY = W.y * (1 - scale);
      var minY = (W.y + W.h) * (1 - scale);
      if (tx > maxX) tx = maxX;
      if (tx < minX) tx = minX;
      if (ty > maxY) ty = maxY;
      if (ty < minY) ty = minY;
    }
    /* The matrix updates on every finger move. The tag and the small labels settle once, when the finger lifts. */
    function matrix() {
      clampPan();
      chart.setAttribute("transform", "matrix(" + scale + " 0 0 " + scale + " " + tx + " " + ty + ")");
      svg._scale = scale;
      view.style.touchAction = scale > 1.04 ? "none" : "pan-y";
      fig.classList.toggle("is-zoomed", scale > 1.05);
      if (scale > 1.05) hint.classList.add("is-gone");
    }
    function settle() {
      matrix();
      svg.classList.toggle("is-detail", scale >= 1.55);
      var limit = null;
      if (scale > 1.02) {
        var x0 = (W.x + 4 - tx) / scale;
        var y0 = (W.y + 4 - ty) / scale;
        var x1 = (W.x + W.w - 4 - tx) / scale;
        var y1 = (W.y + W.h - 4 - ty) / scale;
        limit = { x: x0, y: y0, w: Math.max(20, x1 - x0), h: Math.max(20, y1 - y0) };
      }
      svg._hereLimit = limit;
      if (svg._seatHere) svg._seatHere(limit);
      declutter();
      updateScale();
    }
    /* Names open with zoom. Level 0 is the whole lake; each level lets a smaller set of real names in.
       A name opens only when it is on screen, clear of other names, pins, You are here, an open card and the buttons. */
    function levelNow() { return scale >= 2.8 ? 3 : scale >= 1.9 ? 2 : scale >= 1.3 ? 1 : 0; }
    function sbox(el) {
      var r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    function segCrossesBox(a, b, r) {
      function inside(p) { return p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom; }
      if (inside(a) || inside(b)) return true;
      var e = [[r.left, r.top, r.right, r.top], [r.right, r.top, r.right, r.bottom], [r.left, r.bottom, r.right, r.bottom], [r.left, r.top, r.left, r.bottom]];
      for (var i = 0; i < 4; i++) if (segsCross(a.x, a.y, b.x, b.y, e[i][0], e[i][1], e[i][2], e[i][3])) return true;
      return false;
    }
    function declutter() {
      var on = scale > 1.02;
      var br = bar.getBoundingClientRect();
      var ctm = svg.getScreenCTM();
      var chartCtm = chart.getScreenCTM();
      if (!ctm || !chartCtm) return;
      var ppu = chartCtm.a;
      var fr = { left: ctm.a * W.x + ctm.e, top: ctm.d * W.y + ctm.f, right: ctm.a * (W.x + W.w) + ctm.e, bottom: ctm.d * (W.y + W.h) + ctm.f };
      function isClipped(r, pad) {
        pad = pad == null ? 0.75 : pad;
        if (!r.width) return true;
        return r.left < fr.left - pad || r.right > fr.right + pad || r.top < fr.top - pad || r.bottom > fr.bottom + pad;
      }
      /* Zoomed in, the compass medallion covers the lake under the N; names stay off it. */
      var capEl = svg.querySelector(".rose-cap");
      var capR = null;
      if (scale > 1.05 && capEl) {
        var cb = capEl.getBoundingClientRect();
        if (cb.width) capR = { left: cb.left - 1, top: cb.top - 1, right: cb.right + 1, bottom: cb.bottom + 1 };
      }
      function inCap(r) { return !!capR && overlaps(r, capR, 0); }
      var majors = chart.querySelectorAll("text:not(.minor):not(.here)");
      for (var m = 0; m < majors.length; m++) {
        var mr = majors[m].getBoundingClientRect();
        var hide = isClipped(mr, 0.75);
        if (!hide && br.width) hide = overlaps(mr, br, 3);
        if (!hide && inCap(mr)) hide = true;
        majors[m].classList.toggle("is-under", hide);
      }
      chart.querySelectorAll("a.nav").forEach(function (a) {
        var ts = a.querySelectorAll("text:not(.minor):not(.here)");
        var any = false;
        ts.forEach(function (t) { if (t.classList.contains("is-under")) any = true; });
        if (any) ts.forEach(function (t) { t.classList.add("is-under"); });
      });
      var lv = levelNow();
      svg.setAttribute("data-level", String(lv));
      var block = [];
      chart.querySelectorAll("text:not(.minor):not(.here):not(.is-under)").forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.width) block.push({ left: r.left - 1, top: r.top - 1, right: r.right + 1, bottom: r.bottom + 1 });
      });
      chart.querySelectorAll(".town-dot").forEach(function (el) { block.push(sbox(el)); });
      chart.querySelectorAll(".pin circle.outer").forEach(function (el) {
        var r = el.getBoundingClientRect();
        block.push({ left: r.left - 4, top: r.top - 4, right: r.right + 4, bottom: r.bottom + 4 });
      });
      var hereBg = chart.querySelector(".here-tag");
      if (hereBg && hereBg.style.display !== "none") {
        block.push(sbox(hereBg));
        var ht = chart.querySelector("text.here");
        if (ht) block.push(sbox(ht));
      }
      view.querySelectorAll(".lake-pin-card").forEach(function (c) { if (!c.hidden) block.push(sbox(c)); });
      if (br.width) block.push({ left: br.left - 3, top: br.top - 3, right: br.right + 3, bottom: br.bottom + 3 });
      var seg = null;
      var hl = chart.querySelector(".here-line");
      if (hl && hereBg && hereBg.style.display !== "none") {
        var nums = (hl.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
        var lc = hl.getScreenCTM();
        if (nums.length >= 4 && lc) {
          seg = [0, 2].map(function (i) {
            var pt = svg.createSVGPoint(); pt.x = nums[i]; pt.y = nums[i + 1];
            var q = pt.matrixTransform(lc); return { x: q.x, y: q.y };
          });
        }
      }
      var minors = Array.prototype.slice.call(chart.querySelectorAll("text.minor"));
      minors.sort(function (a, b) { return (+a.getAttribute("data-tier") || 9) - (+b.getAttribute("data-tier") || 9); });
      var opened = [];
      minors.forEach(function (el) {
        var tier = +el.getAttribute("data-tier") || 9;
        var want = tier <= lv;
        if (want) {
          /* Names stay about 11 screen pixels tall once the chart is zoomed, whatever the screen size. */
          var base = +el.getAttribute("data-fs") || 10;
          var fs = Math.min(15, Math.max(base, 11 / ppu));
          /* A name that must sit wholly on a thin water (Libbs Lake) keeps its size and shows only once it is big enough to read. */
          var fitOnly = el.hasAttribute("data-fit");
          if (fitOnly) fs = base;
          el.setAttribute("font-size", String(Math.round(fs * 10) / 10));
          el.style.strokeWidth = String(Math.round(fs * (fitOnly ? 0.14 : 0.24) * 10) / 10);
          var r = el.getBoundingClientRect();
          var box = { left: r.left - 1.5, top: r.top - 1.5, right: r.right + 1.5, bottom: r.bottom + 1.5 };
          if (fitOnly && fs * ppu < 7.4) want = false;
          want = want && r.width > 0 && r.left >= fr.left && r.right <= fr.right && r.top >= fr.top && r.bottom <= fr.bottom;
          if (want && inCap(box)) want = false;
          for (var i = 0; want && i < block.length; i++) if (overlaps(box, block[i], 0)) want = false;
          for (var j = 0; want && j < opened.length; j++) if (overlaps(box, opened[j], 0)) want = false;
          if (want && seg && segCrossesBox(seg[0], seg[1], box)) want = false;
          if (want) opened.push(box);
        }
        el.classList.toggle("is-open", want);
      });
    }
    /* The scale bar is true. The chart's own coordinates run about 62 units to the mile
       (a degree of longitude is 3009.7 units, about 48.9 miles here; a degree of latitude is 4328 units, about 69.1 miles).
       The bar re-measures itself at every zoom, and picks a round distance that fits. */
    var UNITS_PER_MILE = 62;
    var scaleG = svg.querySelector(".scale");
    function updateScale() {
      if (!scaleG) return;
      var rects = scaleG.querySelectorAll("rect");
      var nums = scaleG.querySelectorAll("text:not(.scale-label)");
      var title = scaleG.querySelector("text.scale-label");
      if (rects.length < 2 || nums.length < 3) return;
      var ppm = UNITS_PER_MILE * scale;
      var steps = [2, 1, 0.5, 0.25, 0.1];
      var maxBar = 140;
      var seg = steps[steps.length - 1];
      for (var i = 0; i < steps.length; i++) { if (steps[i] * ppm * 2 <= maxBar) { seg = steps[i]; break; } }
      var w = seg * ppm;
      function fmt(m) { return m === 0.25 ? "\u00BC" : m === 0.5 ? "\u00BD" : m === 0.75 ? "\u00BE" : m === 0.1 ? "0.1" : m === 0.2 ? "0.2" : String(m); }
      rects[0].setAttribute("width", String(Math.round(w * 10) / 10));
      rects[1].setAttribute("x", String(Math.round(w * 10) / 10));
      rects[1].setAttribute("width", String(Math.round(w * 10) / 10));
      nums[0].setAttribute("x", "0"); nums[0].textContent = "0";
      nums[1].setAttribute("x", String(Math.round(w * 10) / 10)); nums[1].textContent = fmt(seg);
      nums[2].setAttribute("x", String(Math.round(w * 20) / 10)); nums[2].textContent = fmt(seg * 2);
      if (title) title.setAttribute("x", String(Math.round(w * 10) / 10));
    }
    svg._declutter = declutter;
    function clearBar() { declutter(); }
    function apply() {
      settle();
    }
    function endZoom() {
      if (scale <= 1.04) { scale = 1; tx = 0; ty = 0; }
      settle();
    }
    /* One matrix: scale about 0,0 then translate. The chart point under the pointer stays put. */
    function zoomAt(next, clientX, clientY) {
      next = Math.min(4, Math.max(1, next));
      var u = userPoint(chart, clientX, clientY);
      var root = userPoint(svg, clientX, clientY);
      tx = root.x - u.x * next;
      ty = root.y - u.y * next;
      scale = next;
      apply();
    }
    function viewCenter() {
      var pt = svg.createSVGPoint();
      pt.x = W.x + W.w / 2;
      pt.y = W.y + W.h / 2;
      var ctm = svg.getScreenCTM();
      if (!ctm) {
        var r = svg.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      var s = pt.matrixTransform(ctm);
      return { x: s.x, y: s.y };
    }
    function zoomBy(factor, clientX, clientY) {
      if (clientX == null) {
        var c = viewCenter();
        clientX = c.x;
        clientY = c.y;
      }
      zoomAt(scale * factor, clientX, clientY);
    }
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      e.stopPropagation();
      var z = b.getAttribute("data-z");
      hint.classList.add("is-gone");
      if (z === "in") zoomBy(1.45);
      else if (z === "out") zoomBy(1 / 1.45);
      else { scale = 1; tx = 0; ty = 0; apply(); }
    });
    view.addEventListener("dblclick", function (e) {
      e.preventDefault();
      if (e.target && e.target.closest && e.target.closest(".lake-zoom, .lake-pin-card, .pin")) return;
      if (Date.now() - touchZoomAt < 700) return;
      zoomAt(Math.min(4, scale * 1.6), e.clientX, e.clientY);
    });
    /* A normal two-finger trackpad scroll or mouse wheel must always move the page,
       at full view and while zoomed. Only a pinch (ctrlKey/metaKey wheel, Safari
       gesture events, or two-finger touch) zooms, plus the + / − / reset buttons.
       Safari can fire both a gesture pinch and a ctrl+wheel; if a gesture is already
       in progress, ignore the wheel so the scale does not jump. */
    var wheelSettle = null;
    view.addEventListener("wheel", function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (gestureOn) return;
      e.preventDefault();
      hint.classList.add("is-gone");
      var dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      if (e.deltaMode === 2) dy *= 80;
      var factor = Math.exp(-dy * 0.008);
      if (factor > 1.25) factor = 1.25;
      if (factor < 0.8) factor = 0.8;
      var next = Math.min(4, Math.max(1, scale * factor));
      var u = userPoint(chart, e.clientX, e.clientY);
      var root = userPoint(svg, e.clientX, e.clientY);
      tx = root.x - u.x * next;
      ty = root.y - u.y * next;
      scale = next;
      matrix();
      if (wheelSettle) clearTimeout(wheelSettle);
      wheelSettle = setTimeout(function () { wheelSettle = null; endZoom(); }, 90);
    }, { passive: false });
    function dist(a, b) {
      var dx = a.clientX - b.clientX, dy = a.clientY - b.clientY;
      return Math.sqrt(dx * dx + dy * dy);
    }
    /* Safari pinch. preventDefault stops the browser zooming the page toward the corner. */
    view.addEventListener("gesturestart", function (e) {
      e.preventDefault();
      hint.classList.add("is-gone");
      pinch = null;
      pan = null;
      drag = null;
      view.style.touchAction = "none";
      var u = userPoint(chart, e.clientX, e.clientY);
      gestureOn = { scale: scale, ux: u.x, uy: u.y };
    }, { passive: false });
    view.addEventListener("gesturechange", function (e) {
      e.preventDefault();
      if (!gestureOn) return;
      var next = Math.min(4, Math.max(1, gestureOn.scale * (e.scale || 1)));
      var root = userPoint(svg, e.clientX, e.clientY);
      tx = root.x - gestureOn.ux * next;
      ty = root.y - gestureOn.uy * next;
      scale = next;
      matrix();
    }, { passive: false });
    view.addEventListener("gestureend", function (e) {
      if (e.preventDefault) e.preventDefault();
      gestureOn = null;
      pinch = null;
      drag = null;
      endZoom();
    }, { passive: false });
    /* A mouse can still drag the map once it is zoomed. A real thumb scrolls the page
       itself (pan-y). A synthetic finger, which the browser will not scroll, follows
       the same distance, and a delta bigger than the screen is ignored. That oversized
       delta is what window.scrollTo used to turn into a jump to the top. */
    function fingerDelta(e, origin) {
      var dy = e.clientY - origin;
      if (!Number.isFinite(dy) || Math.abs(dy) > window.innerHeight * 0.95) return null;
      return dy;
    }
    view.addEventListener("pointerdown", function (e) {
      if (pinch || gestureOn) return;
      if (e.pointerType === "touch") {
        if (!e.isTrusted && scale <= 1.02) pageDrag = { id: e.pointerId, scroll: window.scrollY, y: e.clientY };
        return;
      }
      if (scale <= 1.02) return;
      var root = userPoint(svg, e.clientX, e.clientY);
      pan = { id: e.pointerId, tx: tx, ty: ty, rx: root.x, ry: root.y };
    });
    view.addEventListener("pointermove", function (e) {
      if (pageDrag && pageDrag.id === e.pointerId && !e.isTrusted && scale <= 1.02 && !pinch && !gestureOn) {
        var dy = fingerDelta(e, pageDrag.y);
        if (dy == null) return;
        window.scrollTo(window.scrollX, pageDrag.scroll - dy);
        return;
      }
      if (!pan || pan.id !== e.pointerId || pinch || gestureOn) return;
      var moved = userPoint(svg, e.clientX, e.clientY);
      tx = pan.tx + (moved.x - pan.rx);
      ty = pan.ty + (moved.y - pan.ry);
      matrix();
    });
    view.addEventListener("pointerup", function (e) {
      if (pageDrag && pageDrag.id === e.pointerId) pageDrag = null;
      if (pan && pan.id === e.pointerId) {
        pan = null;
        settle();
      }
    });
    view.addEventListener("pointercancel", function () {
      pageDrag = null;
      if (pan) { pan = null; settle(); }
    });
    view.addEventListener("touchstart", function (e) {
      if (e.touches.length === 1 && lastXY && Date.now() - lastTap < 300 && !(e.target && e.target.closest && e.target.closest(".lake-zoom, .lake-pin-card, .pin"))) {
        var start = e.touches[0];
        if (Math.hypot(start.clientX - lastXY.x, start.clientY - lastXY.y) < 28 && e.cancelable) e.preventDefault();
      }
      if (e.touches.length >= 2) {
        pan = null;
        drag = null;
        pinchLift = false;
        var mx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        var my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        var u = userPoint(chart, mx, my);
        pinch = { d: dist(e.touches[0], e.touches[1]), scale: scale, ux: u.x, uy: u.y };
        view.style.touchAction = "none";
        return;
      }
      if (e.touches.length === 1 && scale > 1.02 && !gestureOn) {
        var t = e.touches[0];
        var root = userPoint(svg, t.clientX, t.clientY);
        drag = { tx: tx, ty: ty, rx: root.x, ry: root.y, x: t.clientX, y: t.clientY, moved: false };
      }
    }, { passive: false });
    view.addEventListener("touchmove", function (e) {
      if (e.touches.length < 2 && scale <= 1.02) return;
      if (e.touches.length >= 2 && pinch && !gestureOn) {
        e.preventDefault();
        var d = dist(e.touches[0], e.touches[1]);
        if (!pinch.d) return;
        var next = Math.min(4, Math.max(1, pinch.scale * (d / pinch.d)));
        var mx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        var my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        var root = userPoint(svg, mx, my);
        tx = root.x - pinch.ux * next;
        ty = root.y - pinch.uy * next;
        scale = next;
        matrix();
        return;
      }
      if (drag && e.touches.length === 1 && scale > 1.02 && !gestureOn && !pinch) {
        e.preventDefault();
        var t = e.touches[0];
        if (Math.hypot(t.clientX - drag.x, t.clientY - drag.y) > 8) drag.moved = true;
        var moved = userPoint(svg, t.clientX, t.clientY);
        tx = drag.tx + (moved.x - drag.rx);
        ty = drag.ty + (moved.y - drag.ry);
        matrix();
      }
    }, { passive: false });
    view.addEventListener("touchend", function (e) {
      if (e.touches.length >= 2) return;
      if (pinch || gestureOn) {
        pinch = null;
        drag = null;
        if (e.touches.length > 0) {
          pinchLift = true;
          return;
        }
        pinchLift = false;
        endZoom();
        return;
      }
      if (pinchLift) {
        pinchLift = false;
        drag = null;
        if (e.touches.length === 0) endZoom();
        return;
      }
      if (drag) {
        var movedDrag = drag.moved;
        drag = null;
        if (movedDrag) {
          settle();
          lastTap = 0;
          lastXY = null;
          return;
        }
      }
      if (e.touches.length > 0) return;
      if (!e.changedTouches || !e.changedTouches.length) return;
      /* Quick taps on the zoom buttons, a pin or its card are not a double-tap on the map. */
      if (e.target && e.target.closest && e.target.closest(".lake-zoom, .lake-pin-card, .pin")) {
        lastTap = 0;
        lastXY = null;
        return;
      }
      var t = e.changedTouches[0];
      var now = Date.now();
      if (lastXY && now - lastTap < 300 && Math.hypot(t.clientX - lastXY.x, t.clientY - lastXY.y) < 28) {
        if (e.preventDefault) e.preventDefault();
        touchZoomAt = now;
        zoomAt(Math.min(4, scale * 1.6), t.clientX, t.clientY);
        lastTap = 0;
        lastXY = null;
      } else {
        lastTap = now;
        lastXY = { x: t.clientX, y: t.clientY };
      }
    });
    apply();
  }
})();
