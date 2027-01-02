'use strict';
// Pre-paint CSP-safe check: keeps startup instant (no splash screen by default)
// and applies OLED, color mode, custom accent, ambient tint, background mode and home layout before first paint.
try {
  const root = document.documentElement;
  const rd = (k, d) => {
    try {
      const v = JSON.parse(localStorage.getItem(k));
      return v == null ? d : v;
    } catch { return d; }
  };
  const show = rd('showIntro', false);
  if (show !== true || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.dataset.noIntro = '1';
  }

  const hexRe = /^#[0-9a-fA-F]{6}$/;
  const parseRgb = h => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const toHex = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  const contrastInk = h => {
    const [r, g, b] = parseRgb(h);
    const lin = c => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return lum > 0.36 ? '#08080b' : '#f8f8fb';
  };
  const hoverShade = h => {
    const [r, g, b] = parseRgb(h);
    const ink = contrastInk(h);
    const f = ink === '#08080b' ? 0.88 : 1.18;
    const adj = c => ink === '#08080b' ? c * f : c + (255 - c) * (f - 1);
    return '#' + toHex(adj(r)) + toHex(adj(g)) + toHex(adj(b));
  };

  const DEFAULT_HOME = {
    homePos: 'left',
    bgMode: 'avatar',
    activeAvatar: 'nova',
    oledBlack: true,
    bgGradient: { style: 'solid', c1: '#000000', c2: '#000000', preset: 'obsidian' }
  };
  const novaInit = rd('v071_nova_init', false) === true;
  const oledBlack = novaInit ? (rd('oledBlack', DEFAULT_HOME.oledBlack) === true) : true;
  const colorMode = rd('colorMode', false) === true;
  const rawAccent = rd('customAccent', '');
  const customAccent = (typeof rawAccent === 'string' && hexRe.test(rawAccent)) ? rawAccent.toLowerCase() : '';
  const ambientTint = rd('ambientTint', false) === true;
  const rawTone = rd('tone', 'moon');
  const tone = ['moon', 'ice', 'iris', 'rose'].includes(rawTone) ? rawTone : 'moon';
  const hasCustomBg = rd('hasCustomBg', false) === true;
  const rawBgMode = rd('bgMode', null);
  const normBgMode = rawBgMode === 'luna' ? 'avatar' : rawBgMode;
  const bgMode = !novaInit
    ? 'avatar'
    : (['avatar', 'custom', 'color'].includes(normBgMode)
      ? normBgMode
      : (hasCustomBg ? 'custom' : DEFAULT_HOME.bgMode));
  const rawAvatar = rd('activeAvatar', DEFAULT_HOME.activeAvatar);
  const activeAvatar = !novaInit
    ? 'nova'
    : (rawAvatar === 'nova' ? 'nova' : 'nova');
  const monoFavicons = rd('monoFavicons', false) === true;
  const showHomeSearch = rd('showHomeSearch', true) !== false;
  const rawZoom = rd('zoom', 'normal');
  const zoom = ['normal', 'large', 'close'].includes(rawZoom) ? rawZoom : 'normal';
  const rawCorner = rd('corner', 'tr');
  const corner = ['tr', 'tl', 'br', 'bl'].includes(rawCorner) ? rawCorner : 'tr';
  const rawSearchSize = rd('searchSize', 'normal');
  const searchSize = ['small', 'normal', 'large'].includes(rawSearchSize) ? rawSearchSize : 'normal';
  const rawHomePos = rd('homePos', null);
  const homePos = !novaInit
    ? 'left'
    : (rawHomePos === 'bottom'
      ? 'right'
      : (['right', 'left', 'center'].includes(rawHomePos) ? rawHomePos : DEFAULT_HOME.homePos));
  const rawGrad = rd('bgGradient', null);
  const gStyle = rawGrad ? (rawGrad.style === 'solid' ? 'solid' : 'gradient') : DEFAULT_HOME.bgGradient.style;
  const gC1 = (rawGrad && typeof rawGrad.c1 === 'string' && hexRe.test(rawGrad.c1)) ? rawGrad.c1.toLowerCase() : DEFAULT_HOME.bgGradient.c1;
  const gC2 = (rawGrad && typeof rawGrad.c2 === 'string' && hexRe.test(rawGrad.c2)) ? rawGrad.c2.toLowerCase() : DEFAULT_HOME.bgGradient.c2;
  const homeBg = gStyle === 'solid'
    ? gC1
    : `linear-gradient(135deg, ${gC1} 0%, ${gC2} 100%)`;
  const hexLum = h => {
    const [r, g, b] = parseRgb(h);
    const lin = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const homeLight = bgMode === 'color' && (gStyle === 'solid' ? hexLum(gC1) : (hexLum(gC1) + hexLum(gC2)) / 2) > 0.45;

  const bgRoot = oledBlack ? '#000000' : '#09090b';
  const tones = {
    moon: { accent: '#f6f7fb', glow: '184,190,224' },
    ice:  { accent: '#b4dcff', glow: '73,157,255' },
    iris: { accent: '#dcbeff', glow: '155,102,255' },
    rose: { accent: '#ffbacd', glow: '241,83,133' }
  };

  let accent = '#f6f7fb';
  let glow = '184,190,224';
  let accentInk = '#08080b';
  let accentHover = '#dcdce4';
  if (colorMode) {
    if (customAccent) {
      accent = customAccent;
      glow = parseRgb(customAccent).join(',');
    } else {
      accent = tones[tone].accent;
      glow = tones[tone].glow;
    }
    accentInk = contrastInk(accent);
    accentHover = hoverShade(accent);
  }

  root.dataset.oled = oledBlack ? '1' : '0';
  root.dataset.colorMode = colorMode ? 'color' : 'mono';
  root.dataset.monoFavicons = monoFavicons ? '1' : '0';
  root.dataset.ambient = (colorMode && ambientTint && !oledBlack) ? '1' : '0';
  root.dataset.bgMode = bgMode;
  root.dataset.avatarKind = bgMode === 'avatar' ? 'v3' : 'none';
  root.dataset.avatarId = bgMode === 'avatar' ? activeAvatar : '';
  root.dataset.homeLight = homeLight ? '1' : '0';
  root.dataset.homePos = homePos;
  root.dataset.homeSearch = showHomeSearch ? '1' : '0';
  root.dataset.zoom = zoom;
  root.dataset.corner = corner;
  root.dataset.searchSize = searchSize;
  root.dataset.tone = tone;
  if (bgMode === 'custom' && hasCustomBg) {
    root.classList.add('has-custom-bg');
    root.dataset.customSrc = '0';
  }
  const numOr = (v, lo, hi, fb) => {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return fb;
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
  };
  const customBgDim = Math.round(numOr(rd('customBgDim', 35), 0, 85, 35) / 5) * 5;
  root.style.setProperty('--custom-bg-dim', (customBgDim / 100).toFixed(2));
  const homeScale = Math.round(numOr(rd('homeScale', 100), 60, 140, 100) / 5) * 5;
  const homeScaleAuto = rd('homeScaleAuto', false) === true;
  const sw = (window.screen && window.screen.width) || window.innerWidth || 1920;
  const sh = (window.screen && window.screen.height) || window.innerHeight || 1080;
  const iw = window.innerWidth || sw;
  const ih = window.innerHeight || sh;
  const is1440 = (sw >= 2400 && sh >= 1350) || (iw >= 2200 && ih >= 1220);
  const effScale = homeScaleAuto
    ? (is1440 ? 1.0 : Math.max(0.72, Math.min(1.0, Math.min(iw / 2560, ih / 1440))))
    : (homeScale / 100);
  root.style.setProperty('--home-scale', effScale.toFixed(3));
  // Floating Home text & Clock font pre-paint CSS vars (content is safely set by ui.js via textContent)
  const validFonts = ['sans', 'air', 'geo', 'soft', 'serif', 'italic', 'mono', 'fluid'];
  const rawClockFont = rd('clockFont', 'sans');
  root.dataset.clockFont = validFonts.includes(rawClockFont) ? rawClockFont : 'sans';
  const rawHt = rd('homeText', null);
  const htOn = !!(rawHt && rawHt.enabled === true && typeof rawHt.text === 'string' && rawHt.text.trim().length > 0);
  const htOrient = (rawHt && rawHt.orient === 'vertical') ? 'vertical' : 'horizontal';
  const htFont = (rawHt && validFonts.includes(rawHt.font)) ? rawHt.font : 'serif';
  const htSize = Math.round(numOr(rawHt && rawHt.size, 16, 96, 42));
  const htOpacity = Math.round(numOr(rawHt && rawHt.opacity, 10, 100, 45));
  const htX = numOr(rawHt && rawHt.x, 4, 96, 18);
  const htY = numOr(rawHt && rawHt.y, 6, 94, 50);
  const htLocked = !!(rawHt && rawHt.locked === true);
  root.dataset.homeText = htOn ? '1' : '0';
  root.dataset.htOrient = htOrient;
  root.dataset.htFont = htFont;
  root.dataset.htLocked = htLocked ? '1' : '0';
  root.style.setProperty('--ht-size', htSize + 'px');
  root.style.setProperty('--ht-opacity', (htOpacity / 100).toFixed(2));
  root.style.setProperty('--ht-x', htX.toFixed(2) + '%');
  root.style.setProperty('--ht-y', htY.toFixed(2) + '%');
  root.style.backgroundColor = bgRoot;
  root.style.setProperty('--bg-root', bgRoot);
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--glow', glow);
  root.style.setProperty('--accent-ink', accentInk);
  root.style.setProperty('--accent-hover', accentHover);
  root.style.setProperty('--home-bg', homeBg);
} catch {}
