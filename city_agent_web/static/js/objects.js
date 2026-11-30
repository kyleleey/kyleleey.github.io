/* Street objects section (obj-): load and play each tile's video only while it is on screen. */
(function () {
  var vids = document.querySelectorAll('#obj-grid .obj-video');
  if (!vids.length) return;
  function show(v) {
    if (!v.getAttribute('src')) { v.setAttribute('src', v.dataset.src); }
    var p = v.play(); if (p && p.catch) p.catch(function () {});
  }
  if (!('IntersectionObserver' in window)) { vids.forEach(show); return; }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) show(e.target); else e.target.pause();
    });
  }, { rootMargin: '200px 0px' });
  vids.forEach(function (v) { io.observe(v); });
})();
