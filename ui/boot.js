'use strict';
// Pre-paint CSP-safe check: keeps startup instant (no splash screen by default).
try {
  const show = JSON.parse(localStorage.getItem('showIntro'));
  if (show !== true || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.dataset.noIntro = '1';
  }
} catch {}
