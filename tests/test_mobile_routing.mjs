import assert from 'node:assert/strict';
import {
  buildDesktopTargetUrl,
  buildMobileTargetUrl,
  detectPhoneBrowser,
  isMobileRoutePath,
  parseViewOverrideFromSearch,
  shouldAutoRedirectRootToMobile,
} from '../src/shared/deviceRouting.js';

// 1. Route recognition
assert.equal(isMobileRoutePath('/mobile'), true);
assert.equal(isMobileRoutePath('/mobile/'), true);
assert.equal(isMobileRoutePath('/mobile.html'), true);
assert.equal(isMobileRoutePath('/mobile/chat'), true);
assert.equal(isMobileRoutePath('/'), false);
assert.equal(isMobileRoutePath('/index.html'), false);

// 2. Phone / DevTools UA detection
assert.equal(
  detectPhoneBrowser({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    innerWidth: 390,
    maxTouchPoints: 5,
  }),
  true,
);
assert.equal(
  detectPhoneBrowser({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36',
    innerWidth: 412,
    maxTouchPoints: 5,
  }),
  true,
);
assert.equal(
  detectPhoneBrowser({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
    innerWidth: 1440,
    maxTouchPoints: 0,
  }),
  false,
);

// 3. Narrow non-touch desktop browser doesn't unexpectedly redirect unless mobile/touch
assert.equal(
  detectPhoneBrowser({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0',
    innerWidth: 700,
    maxTouchPoints: 0,
    hasMatchMediaCoarse: false,
  }),
  false,
);

// 4. Query override & preference precedence
assert.equal(parseViewOverrideFromSearch('?desktop=1'), 'desktop');
assert.equal(parseViewOverrideFromSearch('?mobile=1'), 'mobile');
assert.equal(parseViewOverrideFromSearch('?conv=42'), null);

assert.equal(
  shouldAutoRedirectRootToMobile({
    pathname: '/',
    search: '?handoff=XYZ&conv=7',
    savedPref: '',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
    innerWidth: 390,
    maxTouchPoints: 5,
  }),
  true,
);

// ?desktop=1 suppresses redirect even on phone browser
assert.equal(
  shouldAutoRedirectRootToMobile({
    pathname: '/',
    search: '?desktop=1',
    savedPref: '',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
    innerWidth: 390,
    maxTouchPoints: 5,
  }),
  false,
);

// saved desktop preference suppresses auto-redirect
assert.equal(
  shouldAutoRedirectRootToMobile({
    pathname: '/',
    search: '',
    savedPref: 'desktop',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
    innerWidth: 390,
    maxTouchPoints: 5,
  }),
  false,
);

// already on /mobile never redirects again
assert.equal(
  shouldAutoRedirectRootToMobile({
    pathname: '/mobile',
    search: '',
    savedPref: 'mobile',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
    innerWidth: 390,
    maxTouchPoints: 5,
  }),
  false,
);

// 5. URL switchers preserve query params & strip old overrides
assert.equal(buildMobileTargetUrl('?desktop=1&conv=55&handoff=ABC'), '/mobile?conv=55&handoff=ABC');
assert.equal(buildDesktopTargetUrl('?mobile=1&conv=55'), '/?conv=55&desktop=1');

console.log('ALL MOBILE ROUTING TESTS PASSED!');
