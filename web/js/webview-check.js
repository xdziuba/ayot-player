// A classic script in old syntax, run before the app's modules: on a WebView too old for them (they need
// Chrome 89: top-level await in main.js, ?., ??, flex gap, inset) it explains what to update instead of leaving a black screen.
(function (root) {
  var MIN = 89;
  var match = /Chrome\/(\d+)/.exec((root.navigator && root.navigator.userAgent) || '');
  var major = match ? Number(match[1]) : 0;
  if (major >= MIN) return;
  var box = root.document.createElement('div');
  box.id = 'webview-too-old';
  box.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99;padding:60px;background:#0d1018;'
    + 'color:#f2f2f2;font:20px/1.5 sans-serif';
  box.textContent = 'Ta aplikacja wymaga Android System WebView w wersji ' + MIN + ' lub nowszej'
    + (major ? ' (na tym urządzeniu jest ' + major + ')' : '')
    + '. Zaktualizuj Android System WebView w Sklepie Google Play i uruchom aplikację ponownie.';
  root.document.body.appendChild(box);
})(this);
