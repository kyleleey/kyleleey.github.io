/* The interactive 3D buildings section: one BldViewer, a grid of building tiles, look buttons, articulation controls. */
(function () {
  'use strict';
  var root = document.getElementById('bv-section');
  if (!root || !window.BldViewer || !window.BV_MODELS) return;
  var models = window.BV_MODELS;
  var stage = document.getElementById('bv-stage');
  var loading = document.getElementById('bv-loading');
  var nameEl = document.getElementById('bv-name'), statsEl = document.getElementById('bv-stats');
  var legend = document.getElementById('bv-legend');
  var artic = document.getElementById('bv-artic'), slider = document.getElementById('bv-slider');
  var playBtn = document.getElementById('bv-play'), hlBox = document.getElementById('bv-hl');
  var rotBtn = document.getElementById('bv-rotate');
  var current = null;

  var viewer = new BldViewer(stage, {
    look: 'rgb', az: 35, el: 16,
    onloading: function () { loading.classList.remove('is-hidden'); },
    onload: function (meta) {
      loading.classList.add('is-hidden');
      var s = meta.stats, full = s.triangles_full || s.triangles;
      statsEl.textContent = s.links.toLocaleString() + ' parts · ' + s.moving_joints.toLocaleString() +
        ' moving joints · ' + (s.triangles / 1e3).toFixed(0) + 'k triangles' +
        (full > s.triangles * 1.05 ? ' (of ' + (full / 1e3).toFixed(0) + 'k)' : '');
      var has = s.moving_joints > 0;
      artic.classList.toggle('is-disabled', !has);
      fillLegend(meta);
    },
    ontick: function (t) { slider.value = Math.round(t * 100); },
    onautorotate: function (on) { rotBtn.classList.toggle('is-on', on); }
  });

  function fillLegend(meta) {
    var used = viewer.classCounts || {};
    var html = '';
    meta.classes.forEach(function (c, i) {
      if (!used[i]) return;
      html += '<div><i style="background:' + c[1] + '"></i>' + c[0].replace(/_/g, ' ') + '</div>';
    });
    legend.innerHTML = html;
  }

  function select(i) {
    var m = models[i];
    current = i;
    document.querySelectorAll('.bv-card').forEach(function (el, k) { el.classList.toggle('is-on', k === i); });
    nameEl.textContent = m.name;
    statsEl.textContent = '';
    viewer.playArticulation(false);
    playBtn.classList.remove('is-on');
    slider.value = 0;
    viewer.t = 0;
    viewer.load(m.id);
  }

  // the picker (user 11-27): a 5 x 5 grid of square tiles, the building's render with its name below it
  var gal = document.getElementById('bv-gallery');
  models.forEach(function (m, i) {
    var d = document.createElement('button');
    d.className = 'bv-card';
    d.type = 'button';
    d.title = m.name;
    d.innerHTML = '<img src="static/images/models/card_' + m.id + '.jpg" alt="" loading="lazy"><span>' + m.name + '</span>';
    d.addEventListener('click', function () { select(i); });
    gal.appendChild(d);
  });

  document.querySelectorAll('#bv-looks button').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('#bv-looks button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      viewer.setLook(b.dataset.look);
      legend.style.display = b.dataset.look === 'semantic' ? 'block' : 'none';
    });
  });
  slider.addEventListener('input', function () {
    viewer.playArticulation(false);
    playBtn.classList.remove('is-on');
    viewer.setArticulation(slider.value / 100);
  });
  playBtn.addEventListener('click', function () {
    var on = !playBtn.classList.contains('is-on');
    playBtn.classList.toggle('is-on', on);
    viewer.playArticulation(on);
  });
  hlBox.addEventListener('change', function () { viewer.setHighlight(hlBox.checked); });
  rotBtn.addEventListener('click', function () { viewer.setAutoRotate(!viewer.controls.autoRotate); });
  document.getElementById('bv-reset').addEventListener('click', function () { viewer.resetView(); });

  // load the first model only when the section scrolls near the view
  var started = false;
  function start() { if (!started) { started = true; select(0); } }
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (es) { if (es[0].isIntersecting) start(); }, {rootMargin: '400px'}).observe(root);
  } else { start(); }
})();
