/* Workflow section: auto-advancing step diagram (no dependencies; works from file://).
   Markup: .wf root > .wf-steps > .wf-step[data-step] ; .wf-stage > .wf-panel[data-step][data-dur ms] ;
   .wf-ctl > .wf-prev / .wf-play / .wf-next. Plays while the section is on screen; a click on a step jumps
   there; the pause button stops the auto-advance (a panel's own animations still run). */
(function () {
  function init(root) {
    var steps = Array.prototype.slice.call(root.querySelectorAll('.wf-step'));
    var panels = Array.prototype.slice.call(root.querySelectorAll('.wf-panel'));
    var playBtn = root.querySelector('.wf-play');
    var cur = -1, timer = null, playing = true, visible = false, started = false;
    var remaining = 0, t0 = 0;

    function dur(i) { return +(panels[i].getAttribute('data-dur') || 8000); }
    function running() { return playing && visible; }

    function restartAnim(el) { el.classList.remove('is-active'); void el.offsetWidth; el.classList.add('is-active'); }

    function show(i) {
      i = (i + panels.length) % panels.length;
      panels.forEach(function (p, k) { if (k === i) restartAnim(p); else p.classList.remove('is-active'); });
      steps.forEach(function (s, k) {
        s.classList.toggle('is-active', k === i);
        s.classList.toggle('is-done', k < i);
        s.setAttribute('aria-selected', k === i ? 'true' : 'false');
      });
      cur = i;
      var bar = steps[i].querySelector('.wf-bar i');
      if (bar) { bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = 'wf-fill ' + dur(i) + 'ms linear forwards'; }
      remaining = dur(i);
      arm();
    }

    function arm() {
      clearTimeout(timer);
      root.classList.toggle('is-paused', !running());
      if (running()) { t0 = Date.now(); timer = setTimeout(function () { show(cur + 1); }, remaining); }
    }

    function hold() {               /* stop the clock, keep what is left of this step */
      if (timer) { clearTimeout(timer); timer = null; remaining = Math.max(0, remaining - (Date.now() - t0)); }
      root.classList.add('is-paused');
    }

    function setPlaying(p) {
      playing = p;
      if (playBtn) { playBtn.textContent = p ? '❚❚ pause' : '▶ play'; playBtn.setAttribute('aria-pressed', p ? 'false' : 'true'); }
      if (p) arm(); else hold();
    }

    steps.forEach(function (s, k) { s.addEventListener('click', function () { show(k); }); });
    var prev = root.querySelector('.wf-prev'), next = root.querySelector('.wf-next');
    if (prev) prev.addEventListener('click', function () { show(cur - 1); });
    if (next) next.addEventListener('click', function () { show(cur + 1); });
    if (playBtn) playBtn.addEventListener('click', function () { setPlaying(!playing); });

    var m = /^#workflow-(\d+)$/.exec(window.location.hash || '');     /* deep link: #workflow-3 opens step 3 */
    var first = m ? Math.min(panels.length, Math.max(1, +m[1])) - 1 : 0;

    function onVisible(v) {
      visible = v;
      if (v && !started) { started = true; show(first); return; }
      if (cur < 0) return;
      if (v) arm(); else hold();
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { es.forEach(function (e) { onVisible(e.isIntersecting); }); },
                               { threshold: 0.25 }).observe(root);
    } else { onVisible(true); }
    setPlaying(true);
  }
  function boot() { Array.prototype.forEach.call(document.querySelectorAll('.wf'), init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
