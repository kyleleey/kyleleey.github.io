/* Skill merging section (skl-): a grid of square tiles picks a skill; only the active panel's videos load and
   play. */
(function () {
  var tabs = document.querySelectorAll('#skl-tabs .skl-tile');
  var panels = document.querySelectorAll('#skl-panels .skl-panel');
  if (!tabs.length) return;
  var visible = false;
  function play(panel) {
    panel.querySelectorAll('video').forEach(function (v) {
      if (!v.getAttribute('src')) v.setAttribute('src', v.dataset.src);
      v.currentTime = 0;
      var p = v.play(); if (p && p.catch) p.catch(function () {});
    });
  }
  function stop(panel) { panel.querySelectorAll('video').forEach(function (v) { v.pause(); }); }
  function select(i) {
    tabs.forEach(function (t) { t.classList.toggle('is-active', t.dataset.skl == i); });
    panels.forEach(function (p) {
      var on = p.dataset.skl == i;
      p.classList.toggle('is-active', on);
      if (on && visible) play(p); else stop(p);
    });
  }
  tabs.forEach(function (t) { t.addEventListener('click', function () { select(t.dataset.skl); }); });
  var root = document.getElementById('skl-section');
  if ('IntersectionObserver' in window && root) {
    new IntersectionObserver(function (es) {
      visible = es[0].isIntersecting;
      var cur = document.querySelector('#skl-panels .skl-panel.is-active');
      if (cur) { if (visible) play(cur); else stop(cur); }
    }, { rootMargin: '200px 0px' }).observe(root);
  } else { visible = true; select(0); }
})();
