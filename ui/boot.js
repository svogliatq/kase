'use strict';
// Pre-paint CSP-safe check: prevents a black flash when splash screen is disabled.
try {
  const show = JSON.parse(localStorage.getItem('showIntro'));
  if (show === false || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.dataset.noIntro = '1';
  }
} catch {}
