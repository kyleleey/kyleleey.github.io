// BibTeX copy button. navigator.clipboard needs a secure context; the textarea fallback covers the rest.
(function () {
  var btn = document.getElementById('bib-copy');
  var code = document.getElementById('bib-text');
  if (!btn || !code) return;

  function fallback(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function done(ok) {
    if (!ok) {  // leave the entry selected so a manual copy works
      var r = document.createRange();
      r.selectNodeContents(code);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    }
    btn.textContent = ok ? 'Copied' : 'Press Ctrl+C';
    btn.classList.toggle('is-done', ok);
    clearTimeout(btn._t);
    btn._t = setTimeout(function () { btn.textContent = 'Copy'; btn.classList.remove('is-done'); }, 1600);
  }

  btn.addEventListener('click', function () {
    var text = code.textContent;
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallback(text)); });
    } else {
      done(fallback(text));
    }
  });
})();
