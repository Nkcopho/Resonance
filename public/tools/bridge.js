/* ---------------------------------------------------------------------------
   Resonance tool bridge. Loaded first by tools that run in their own frame
   (Cymatica, Nodal). It connects them to the suite without touching their
   engines:
     - theme      follows Resonance (initial ?theme=, then postMessage)
     - files      every <a download> goes through Resonance's saveFile(),
                  so desktop builds get native save dialogs
     - share      the app's share state arrives via the frame's #hash
     - shortcuts  Ctrl/Cmd+K opens the suite command palette
   ------------------------------------------------------------------------- */
(function () {
  var P = window.parent !== window ? window.parent : null;
  var host = null;
  try { host = P && P.__resonance ? P.__resonance : null; } catch (e) { host = null; }

  // share state: the apps read window.__HASH at boot
  window.__HASH = location.hash || '';

  // theme before first paint
  var t = new URLSearchParams(location.search).get('theme');
  if (t === 'dark' || t === 'light') {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('chladniTheme', t); } catch (e) {}
  }

  // file saving
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var a = this;
    if (a.download && host && host.save) {
      fetch(a.href)
        .then(function (r) { return r.blob(); })
        .then(function (b) { return host.save(b, a.download); })
        .catch(function () { click.call(a); });
      return;
    }
    return click.call(a);
  };

  // suite shortcuts
  var mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  addEventListener('keydown', function (e) {
    if ((mac ? e.metaKey : e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      e.stopPropagation();
      if (host && host.command) host.command('palette');
    }
  }, true);
})();
