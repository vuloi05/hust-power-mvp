(function () {
  var root =
    typeof globalThis !== 'undefined' && globalThis.document
      ? globalThis.document.documentElement
      : null;
  if (!root) {
    return;
  }

  var theme = null;
  try {
    var storage = globalThis.localStorage;
    if (storage) {
      var saved = storage.getItem('powerlink.theme');
      if (saved === 'light' || saved === 'dark') {
        theme = saved;
      }
    }
  } catch {
    theme = null;
  }

  if (!theme) {
    try {
      var prefersDark =
        typeof globalThis.matchMedia === 'function' &&
        globalThis.matchMedia('(prefers-color-scheme: dark)').matches;
      theme = prefersDark ? 'dark' : 'light';
    } catch {
      theme = 'light';
    }
  }

  root.dataset.theme = theme;
})();
