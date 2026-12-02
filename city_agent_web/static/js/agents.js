/* "Generalize to different models & harnesses" (user 12-01/02): three building tiles, each a real photo; below them
   a 2x4 grid of views of the chosen building, one per model & harness setting, that all move together. One WebGL
   context draws the eight views (viewport + scissor per cell), each with only its own model visible, through ONE
   camera fitted to the largest model -- so the eight keep their true relative scale -- and dragging in any view turns
   all eight models at once; the wheel zooms all of them. */
(function () {
  'use strict';
  var root = document.getElementById('ag-section');
  if (!root || !window.BldViewer || !window.AG_DATA || !window.THREE) return;
  // {variants: [{id, model, harness}],
  //  buildings: [{id, name, photo, credit, models: [id|null], notes: [[under the tag, title]|null]}]}
  var D = window.AG_DATA;
  var V = D.variants.length;
  var stage = document.getElementById('ag-stage');
  var cellsEl = document.getElementById('ag-cells');
  var loading = document.getElementById('ag-loading');

  var bi = -1, gen = 0;
  var slots = [], maxH = 1, maxR = 1, spin = 0, home = 0, elev = 0.22, zoom = 1;
  // (declared first: the viewer draws once inside its constructor)
  var viewer = new BldViewer(document.getElementById('ag-canvas'), {look: 'rgb', draw: drawAll});
  viewer.controls.enabled = false;               // the grid turns its models instead of orbiting the camera

  // --- the eight cells: an HTML frame over each view, with the setting in a tag at its top right ---------
  var cells = D.variants.map(function (v) {
    var c = document.createElement('div');
    c.className = 'ag-cell';
    c.innerHTML = '<div class="ag-tag"><b>' + v.model + '</b><span>' + v.harness + '</span><em></em></div>' +
      '<div class="ag-missing">no model: the agent did not finish this building</div>';
    cellsEl.appendChild(c);
    return c;
  });
  viewer.resize();                               // the cells give the stage its height; the canvas follows it
  if (window.ResizeObserver) new ResizeObserver(function () { viewer.resize(); }).observe(stage);

  // --- the building tiles (a real photo behind the name) and the photo credits --------------------------
  var gal = document.getElementById('ag-gallery');
  D.buildings.forEach(function (b, i) {
    var d = document.createElement('button');
    d.className = 'ag-card';
    d.type = 'button';
    d.title = b.name;
    if (!b.photo) d.classList.add('is-text');
    d.innerHTML = (b.photo ? '<img src="' + b.photo + '" alt="" loading="lazy">' : '<em>' + (b.place || []).join('<br>') + '</em>') +
      '<span>' + b.name + '</span>';
    d.addEventListener('click', function () { loadBuilding(i); });
    gal.appendChild(d);
  });
  var cred = document.getElementById('ag-credits');
  if (cred) {
    var lines = D.buildings.filter(function (b) { return b.credit; }).map(function (b) {
      return '<li>' + b.name + ': ' + b.credit + '</li>';
    });
    if (lines.length) cred.querySelector('ul').innerHTML = lines.join('');
    else cred.style.display = 'none';
  }

  // --- RGB only (user 12-02); the one button resets the view ------------------------------------------
  document.getElementById('ag-reset').addEventListener('click', function () {
    spin = home; elev = 0.22; zoom = 1; applySpin();
  });

  // --- drag in any view to turn all eight, wheel to zoom ------------------------------------------------
  var drag = null;
  stage.addEventListener('pointerdown', function (e) {
    drag = {x: e.clientX, y: e.clientY, spin: spin, elev: elev};
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', function (e) {
    if (!drag) return;
    spin = drag.spin + (e.clientX - drag.x) * 0.01;
    elev = Math.max(0.02, Math.min(1.2, drag.elev + (e.clientY - drag.y) * 0.005));
    applySpin();
  });
  stage.addEventListener('pointerup', function () { drag = null; });
  stage.addEventListener('pointercancel', function () { drag = null; });
  stage.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoom = Math.max(0.5, Math.min(4, zoom * Math.exp(-e.deltaY * 0.0012)));
    viewer.dirty = true;
  }, {passive: false});

  // --- one building's eight models ------------------------------------------------------------------
  function clearModels() {
    slots.forEach(function (s) {
      if (!s || !s.m) return;
      viewer.removeModel(s.m);
      viewer.scene.remove(s.pivot);
    });
    slots = [];
  }

  function loadBuilding(b) {
    if (b === bi) return;
    bi = b;
    var my = ++gen;
    document.querySelectorAll('.ag-card').forEach(function (el, k) { el.classList.toggle('is-on', k === b); });
    clearModels();
    tagCells();
    loading.classList.remove('is-hidden');
    viewer.dirty = true;
    var ids = D.buildings[b].models, got = new Array(V), left = 0;
    ids.forEach(function (mid) { if (mid) left++; });
    ids.forEach(function (mid, k) {
      if (!mid) return;
      viewer.fetchModel(mid, function (d) {
        if (my !== gen) return;                   // another building was picked meanwhile
        got[k] = d;
        if (--left === 0) build(got);
      });
    });
    if (!left) build(got);
  }

  function build(got) {
    var front = null;
    maxH = 1; maxR = 1;
    slots = got.map(function (d) {
      if (!d) return {m: null};
      var m = viewer.makeModel(d);
      m.root.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(m.root);
      var c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      if (front === null) {                       // one facing for all: they share the site's frame
        var keep = {meta: viewer.meta, parts: viewer.parts};
        viewer.meta = m.meta; viewer.parts = m.parts;
        front = viewer.frontAzimuth(c);
        viewer.meta = keep.meta; viewer.parts = keep.parts;
      }
      m.root.position.set(-c.x, -box.min.y, -c.z);       // the base's centre on the pivot, every model at the origin
      var pivot = new THREE.Group();
      viewer.addModel(m);                          // (adds the root to the scene; it moves under its pivot)
      pivot.add(m.root);
      pivot.visible = false;                       // each view shows only its own model
      viewer.scene.add(pivot);
      maxH = Math.max(maxH, sz.y);
      maxR = Math.max(maxR, Math.hypot(sz.x, sz.z) / 2);
      return {m: m, pivot: pivot};
    });
    home = spin = 32 * Math.PI / 180 - (front || 0);
    var g = viewer.ground;
    g.position.set(0, -0.02, 0);
    g.scale.set(8 * maxR + 2 * maxH, 8 * maxR + 2 * maxH, 1);
    tagCells();
    loading.classList.add('is-hidden');
    applySpin();
  }

  function tagCells() {
    var b = bi >= 0 ? D.buildings[bi] : null;
    cells.forEach(function (c, k) {
      var built = slots.length ? !!(slots[k] && slots[k].m) : true;
      var note = b && b.notes && b.notes[k];
      var em = c.querySelector('.ag-tag em');
      em.textContent = note ? note[0] : '';
      c.title = note ? note[1] : '';
      c.classList.toggle('is-missing', !built);
    });
  }

  function applySpin() {
    slots.forEach(function (s) { if (s.pivot) s.pivot.rotation.y = spin; });
    viewer.dirty = true;
  }

  // the camera: fitted so the largest model's turning box (radius maxR, height maxH) fills a cell with a margin
  function aim(ty, dist) {
    var cam = viewer.cam;
    cam.position.set(0, ty + dist * Math.sin(elev), dist * Math.cos(elev));
    cam.lookAt(0, ty, 0);
    cam.updateMatrixWorld(true);
  }

  function fit(aspect) {
    var cam = viewer.cam, v = new THREE.Vector3();
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
    var tanH = Math.tan(cam.fov * Math.PI / 360), M = 0.93;
    var dist = Math.max(maxH, maxR * 2) / tanH, ty = maxH * 0.5;
    for (var it = 0; it < 8; it++) {
      aim(ty, dist);
      var lo = 1e9, hi = -1e9, wx = 0;
      [-maxR, maxR].forEach(function (x) { [0, maxH].forEach(function (y) { [-maxR, maxR].forEach(function (z) {
        v.set(x, y, z).project(cam);
        lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); wx = Math.max(wx, Math.abs(v.x));
      }); }); });
      dist *= Math.max((hi - lo) / (2 * M), wx / M);
      ty += (lo + hi) / 2 * dist * tanH;
    }
    dist /= zoom;
    aim(ty, dist);
    cam.near = Math.max(0.05, dist / 200);
    cam.far = dist * 20 + 4 * maxR;
    cam.updateProjectionMatrix();
    var s = viewer.sun, r = Math.max(maxH, 2 * maxR) * 2.2;
    s.position.set(r * 0.55, r * 1.1, r * 0.8);     // ~45 deg: short shadows
    s.target.position.set(0, 0, 0);
    var sc = s.shadow.camera, half = Math.max(maxH, 2 * maxR) * 1.1;
    sc.left = sc.bottom = -half; sc.right = sc.top = half;
    sc.near = r * 0.1; sc.far = r * 6;
    sc.updateProjectionMatrix();
  }

  // draw: clear the canvas, then each cell's view inside its own rectangle
  function drawAll() {
    if (!viewer) return;                         // (the viewer's first frame runs inside its own constructor)
    var r = viewer.renderer, cv = r.domElement.getBoundingClientRect();
    r.setScissorTest(false);
    r.setClearColor(0xffffff, 1);
    r.clear();
    if (!slots.length) return;
    var rects = cells.map(function (c) { return c.getBoundingClientRect(); });
    fit(rects[0].width / Math.max(1, rects[0].height));
    r.setScissorTest(true);
    rects.forEach(function (q, k) {
      var s = slots[k];
      if (!s || !s.pivot || q.width < 2) return;
      var x = q.left - cv.left, y = cv.bottom - q.bottom;
      slots.forEach(function (o) { if (o.pivot) o.pivot.visible = (o === s); });
      r.setViewport(x, y, q.width, q.height);
      r.setScissor(x, y, q.width, q.height);
      r.render(viewer.scene, viewer.cam);
    });
    r.setScissorTest(false);
    r.setViewport(0, 0, cv.width, cv.height);
  }

  window.addEventListener('resize', function () { viewer.dirty = true; });

  // start when the section scrolls near the view
  var started = false;
  function start() {
    if (started) return;
    started = true;
    loadBuilding(0);
  }
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (es) { if (es[0].isIntersecting) start(); }, {rootMargin: '400px'}).observe(root);
  } else { start(); }
})();
