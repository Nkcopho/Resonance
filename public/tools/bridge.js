/* ---------------------------------------------------------------------------
   Resonance tool bridge. Loaded first by tools that run in their own frame
   (Cymatica, Nodal, Fractal Bloom). It connects them to the suite without
   touching their engines:
     - theme      follows Resonance (initial ?theme=, then postMessage)
     - files      every <a download> goes through Resonance's saveFile(),
                  so desktop builds get native save dialogs
     - share      the app's share state arrives via the frame's #hash and
                  leaves as a {hash} message that Resonance turns into a link
     - gallery    the tool's own "favourite" button also saves to the
                  suite gallery
     - panels     the suite header opens and closes the tool's side panels
     - shortcuts  Ctrl/Cmd+K palette, +B left panel, +. right panel, +\\ rail
   The tool id is the folder name (public/tools/<id>/index.html) and is set
   on <html data-tool>, so bridge.css can target one tool.
   ------------------------------------------------------------------------- */
(function () {
  var P = window.parent !== window ? window.parent : null;
  var host = null;
  try { host = P && P.__resonance ? P.__resonance : null; } catch (e) { host = null; }

  var parts = location.pathname.split('/');
  var tool = parts[parts.length - 2] || '';
  document.documentElement.setAttribute('data-tool', tool);

  // Resonance puts the share state in the hash URL-encoded; Fractal Bloom
  // reads location.hash raw (r=<base64>), so hand it the decoded form
  if (tool === 'fractal-bloom' && location.hash.indexOf('%') >= 0) {
    try { history.replaceState(null, '', location.pathname + location.search + decodeURIComponent(location.hash)); } catch (e) {}
  }

  // share state: Cymatica and Nodal read window.__HASH at boot
  window.__HASH = location.hash || '';

  // theme before first paint
  var t = new URLSearchParams(location.search).get('theme');
  if (t === 'dark' || t === 'light') {
    document.documentElement.setAttribute('data-theme', t);
    try {
      localStorage.setItem('chladniTheme', t);
      localStorage.setItem('rs6_theme', t);
    } catch (e) {}
  }

  // Fractal Bloom themes with body.dark and its own switch
  if (tool === 'fractal-bloom') {
    var applyTheme = function (mode) {
      document.documentElement.setAttribute('data-theme', mode);
      if (!document.body) return;
      document.body.classList.toggle('dark', mode === 'dark');
      var sw = document.getElementById('themeSwitch');
      if (sw) sw.checked = mode === 'dark';
      try { localStorage.setItem('rs6_theme', mode); } catch (e) {}
    };
    addEventListener('message', function (e) {
      if (e.source === P && e.data && (e.data.theme === 'dark' || e.data.theme === 'light')) applyTheme(e.data.theme);
    });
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

  // Fractal Bloom: share link and favourites go through Resonance
  if (tool === 'fractal-bloom') {
    var state = function () {
      // S and encB64 are the app's own top-level bindings; an indirect eval
      // reads them from the shared global scope without touching the app
      try {
        return (0, eval)('typeof S!=="undefined"&&typeof encB64==="function"?"r="+encB64(JSON.stringify(S)):""');
      } catch (e) { return ''; }
    };
    window.__resonanceState = state;
    addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('#link,#save') : null;
      if (!el || !P) return;
      if (el.id === 'link') {
        // replace the app's own copy-to-clipboard (it would copy the frame URL)
        e.stopPropagation();
        e.preventDefault();
        var s = state();
        try { history.replaceState(null, '', '#' + s); } catch (err) {}
        P.postMessage({ app: tool, hash: '#' + s }, location.origin);
      } else if (host && host.command) {
        // the app keeps its own favourites too; also file it in the suite gallery
        setTimeout(function () { host.command('favourite'); }, 0);
      }
    }, true);
  }

  // slider fill: Resonance sliders show the filled part of the track via
  // --pct; keep it in step with every range, including values the tool
  // sets itself (presets, undo, randomize)
  var syncRange = function (r) {
    var min = +r.min || 0, max = r.max === '' ? 100 : +r.max, v = +r.value;
    var pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
    var val = Math.max(0, Math.min(100, pct)).toFixed(1) + '%';
    if (r.style.getPropertyValue('--pct') !== val) r.style.setProperty('--pct', val);
  };
  var syncAll = function () {
    if (document.hidden) return;
    var rs = document.querySelectorAll('input[type=range]');
    for (var i = 0; i < rs.length; i++) syncRange(rs[i]);
  };
  addEventListener('input', function (e) {
    if (e.target && e.target.type === 'range') syncRange(e.target);
  }, true);
  addEventListener('DOMContentLoaded', syncAll);
  setInterval(syncAll, 400);

  // panels: the suite header's panel toggles open and close the tool's left
  // and right panels (<html data-left|data-right="closed">, see bridge.css)
  var panels = { left: true, right: true };
  var q = new URLSearchParams(location.search);
  if (q.get('left') === '0') panels.left = false;
  if (q.get('right') === '0') panels.right = false;
  var applyPanels = function () {
    var root = document.documentElement;
    if (panels.left) root.removeAttribute('data-left'); else root.setAttribute('data-left', 'closed');
    if (panels.right) root.removeAttribute('data-right'); else root.setAttribute('data-right', 'closed');
    if (tool === 'fractal-bloom' && document.body) {
      // Fractal Bloom has its own right-panel switch, which also refits the canvas
      var hidden = document.body.classList.contains('noQ');
      var btn = document.getElementById('qTgl');
      if (btn && hidden === panels.right) btn.click();
    }
    dispatchEvent(new Event('resize'));
  };
  applyPanels();
  addEventListener('DOMContentLoaded', applyPanels);
  addEventListener('message', function (e) {
    if (e.source === P && e.data && e.data.panels) {
      panels.left = e.data.panels.left !== false;
      panels.right = e.data.panels.right !== false;
      applyPanels();
    }
  });

  // suite shortcuts
  var mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  addEventListener('keydown', function (e) {
    if (!(mac ? e.metaKey : e.ctrlKey)) return;
    var cmd = e.key === 'k' || e.key === 'K' ? 'palette' : e.key === 'b' || e.key === 'B' ? 'toggle-left' : e.key === '.' ? 'toggle-right' : e.key === '\\' ? 'toggle-rail' : '';
    if (!cmd) return;
    e.preventDefault();
    e.stopPropagation();
    if (host && host.command) host.command(cmd);
  }, true);
})();
