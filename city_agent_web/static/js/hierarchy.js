/* Hierarchy section: one turntable loop per level, all on the same camera path, so a level change keeps the
   building turning (the next loop starts at the current loop's time). Plays each level for one loop, then the
   next; a click on a level jumps there; "hold" keeps the current level. No dependencies; works from file://.
   Markup: .hier > .hier-btab[data-bld] ; .hier-bld[data-bld] > .hier-lvl[data-lvl], video.hier-vid[data-lvl],
   .hier-card[data-lvl], .hier-hold. */
(function () {
  function initBuilding(bld, section) {
    var lvls = Array.prototype.slice.call(bld.querySelectorAll('.hier-lvl'));
    var vids = Array.prototype.slice.call(bld.querySelectorAll('.hier-vid'));
    var cards = Array.prototype.slice.call(bld.querySelectorAll('.hier-card'));
    var tag = bld.querySelector('.hier-tag');
    var hold = bld.querySelector('.hier-hold');
    var cur = 0, auto = true;

    function vidOf(i) { return vids[i]; }

    function show(i, keepTime) {
      i = (i + vids.length) % vids.length;
      var old = vidOf(cur), nv = vidOf(i);
      var t = keepTime && old && isFinite(old.currentTime) ? old.currentTime : 0;
      if (nv !== old) {
        try { nv.currentTime = nv.duration ? t % nv.duration : t; } catch (e) { /* not loaded yet */ }
      }
      if (section.active) { var p = nv.play(); if (p && p.catch) p.catch(function () {}); }
      nv.classList.add('is-on');
      if (nv !== old) { old.classList.remove('is-on'); setTimeout(function () { if (!old.classList.contains('is-on')) old.pause(); }, 400); }
      lvls.forEach(function (b, k) { b.classList.toggle('is-active', k === i); b.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
      cards.forEach(function (c, k) { c.classList.toggle('is-active', k === i); });
      if (tag) tag.textContent = lvls[i].getAttribute('data-tag') || '';
      cur = i;
    }

    vids.forEach(function (v, k) {
      v.loop = false;
      v.addEventListener('ended', function () {
        if (k !== cur) return;
        if (auto) show(cur + 1, false);
        else { v.currentTime = 0; var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      });
    });
    vids.forEach(function (v, k) {               /* a loop that cannot play must not stall the tour */
      v.addEventListener('error', function () { if (k === cur && auto) setTimeout(function () { if (k === cur) show(cur + 1, false); }, 2500); });
    });
    lvls.forEach(function (b, k) { b.addEventListener('click', function () { show(k, true); }); });
    if (hold) hold.addEventListener('click', function () {
      auto = !auto;
      hold.textContent = auto ? '❚❚ hold this level' : '▶ play all levels';
    });

    return {
      play: function () { var v = vidOf(cur); var p = v.play(); if (p && p.catch) p.catch(function () {}); },
      pause: function () { vids.forEach(function (v) { v.pause(); }); },
      start: function () { show(cur, true); }
    };
  }

  function init(root) {
    var section = { active: false };
    var tabs = Array.prototype.slice.call(root.querySelectorAll('.hier-btab'));
    var blds = Array.prototype.slice.call(root.querySelectorAll('.hier-bld'));
    var ctl = blds.map(function (b) { return initBuilding(b, section); });
    var curB = 0;

    function pick(k) {
      curB = k;
      tabs.forEach(function (t, j) { t.classList.toggle('is-active', j === k); t.setAttribute('aria-selected', j === k ? 'true' : 'false'); });
      blds.forEach(function (b, j) { b.classList.toggle('is-active', j === k); if (j !== k) ctl[j].pause(); });
      ctl[k].start();
    }
    tabs.forEach(function (t, k) { t.addEventListener('click', function () { pick(k); }); });

    function onVisible(v) {
      section.active = v;
      if (v) ctl[curB].play(); else ctl.forEach(function (c) { c.pause(); });
    }
    pick(0);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { es.forEach(function (e) { onVisible(e.isIntersecting); }); },
                               { threshold: 0.2 }).observe(root);
    } else { onVisible(true); }
  }

  function boot() { Array.prototype.forEach.call(document.querySelectorAll('.hier'), init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
