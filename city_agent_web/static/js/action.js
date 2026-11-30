/* Building in action (act-): pick a building and a model; the video plays only while the section is on screen. */
(function () {
  'use strict';
  var root = document.getElementById('act-section');
  var vids = window.ACT_VIDEOS;
  if (!root || !vids) return;
  var video = document.getElementById('act-video'), missing = document.getElementById('act-missing');
  var cur = {b: root.querySelector('#act-bld .is-on').dataset.b, m: root.querySelector('#act-model .is-on').dataset.m};
  var visible = false;
  function show() {
    var v = vids[cur.b + '_' + cur.m];
    missing.classList.toggle('is-hidden', !!v);
    video.style.visibility = v ? '' : 'hidden';
    if (!v) { video.pause(); video.removeAttribute('src'); video.load(); return; }
    if (video.dataset.key !== cur.b + '_' + cur.m) {
      video.dataset.key = cur.b + '_' + cur.m;
      video.poster = v.poster;
      video.src = v.video;
    }
    if (visible) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
  }
  ['bld', 'model'].forEach(function (k) {
    root.querySelectorAll('#act-' + k + ' button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        root.querySelectorAll('#act-' + k + ' button').forEach(function (x) { x.classList.toggle('is-on', x === btn); });
        if (k === 'bld') cur.b = btn.dataset.b; else cur.m = btn.dataset.m;
        show();
      });
    });
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      visible = es[0].isIntersecting;
      if (visible) show(); else video.pause();
    }, {rootMargin: '100px 0px'}).observe(root);
  } else { visible = true; }
  show();
})();
