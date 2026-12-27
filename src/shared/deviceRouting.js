export const VIEW_PREF_STORAGE_KEY = 'engibot_view_pref';

export const MOBILE_UA_REGEX = /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Windows Phone|Silk/i;

export function isMobileRoutePath(pathname = '') {
  const clean = String(pathname || '/').replace(/\/+$/, '') || '/';
  return clean === '/mobile' || clean === '/mobile.html' || clean.startsWith('/mobile/');
}

export function getSavedViewPreference() {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(VIEW_PREF_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveViewPreference(mode) {
  if (typeof window === 'undefined') return;
  try {
    if (mode === 'desktop' || mode === 'mobile') {
      localStorage.setItem(VIEW_PREF_STORAGE_KEY, mode);
    } else {
      localStorage.removeItem(VIEW_PREF_STORAGE_KEY);
    }
  } catch {
    // Ignore storage privacy restriction
  }
}

export function detectPhoneBrowser({
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  innerWidth = typeof window !== 'undefined' ? window.innerWidth : 1280,
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
  hasMatchMediaCoarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches,
} = {}) {
  if (MOBILE_UA_REGEX.test(userAgent || '')) {
    return true;
  }
  // iPadOS / touch tablets / narrow touch viewports <= 768px
  if (innerWidth > 0 && innerWidth <= 768 && (maxTouchPoints > 0 || hasMatchMediaCoarse)) {
    return true;
  }
  return false;
}

export function parseViewOverrideFromSearch(search = '') {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const desktopParam = params.get('desktop');
  const mobileParam = params.get('mobile');
  if (desktopParam === '1' || desktopParam === 'true') return 'desktop';
  if (mobileParam === '1' || mobileParam === 'true') return 'mobile';
  return null;
}

export function stripViewOverrideParams(search = '') {
  const params = new URLSearchParams(search || '');
  params.delete('desktop');
  params.delete('mobile');
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function shouldAutoRedirectRootToMobile({
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
  search = typeof window !== 'undefined' ? window.location.search : '',
  savedPref = getSavedViewPreference(),
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  innerWidth = typeof window !== 'undefined' ? window.innerWidth : 1280,
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
  hasMatchMediaCoarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches,
} = {}) {
  if (isMobileRoutePath(pathname)) return false;

  const urlOverride = parseViewOverrideFromSearch(search);
  if (urlOverride === 'desktop') return false;
  if (urlOverride === 'mobile') return true;

  if (savedPref === 'desktop') return false;
  if (savedPref === 'mobile') return true;

  return detectPhoneBrowser({
    userAgent,
    innerWidth,
    maxTouchPoints,
    hasMatchMediaCoarse,
  });
}

export function buildMobileTargetUrl(search = '') {
  const cleanSearch = stripViewOverrideParams(search);
  return `/mobile${cleanSearch}`;
}

export function buildDesktopTargetUrl(search = '') {
  const params = new URLSearchParams(stripViewOverrideParams(search));
  params.set('desktop', '1');
  const qs = params.toString();
  return `/${qs ? `?${qs}` : ''}`;
}

export function switchToMobileSite(search = typeof window !== 'undefined' ? window.location.search : '') {
  saveViewPreference('mobile');
  if (typeof window !== 'undefined') {
    window.location.assign(buildMobileTargetUrl(search));
  }
}

export function switchToDesktopSite(search = typeof window !== 'undefined' ? window.location.search : '') {
  saveViewPreference('desktop');
  if (typeof window !== 'undefined') {
    window.location.assign(buildDesktopTargetUrl(search));
  }
}
