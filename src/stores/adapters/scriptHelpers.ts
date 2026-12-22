/**
 * Shared inline JS helpers injected into store WebViews.
 * Note: Scripts must NEVER attempt to solve or bypass CAPTCHAs or bot checks;
 * they only detect them so the app can pause and let the user handle them directly.
 */
export const INJECTED_COMMON_JS = `
  function __post(payload) {
    try {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    } catch (_) {}
  }

  function __norm(text) {
    return (text || '')
      .toString()
      .replace(/\\s+/g, ' ')
      .trim()
      .toLocaleLowerCase('tr-TR');
  }

  function __parsePrice(text) {
    if (!text) return null;
    var cleaned = text.toString().replace(/\\u00a0/g, ' ').replace(/[^\\d.,]/g, '').trim();
    if (!cleaned) return null;
    var hasComma = cleaned.indexOf(',') >= 0;
    var hasDot = cleaned.indexOf('.') >= 0;
    var normalized = cleaned;
    if (hasComma && hasDot) {
      normalized = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
        ? cleaned.replace(/\\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
    } else if (hasComma) {
      var cp = cleaned.split(',');
      normalized = cp[cp.length - 1].length <= 2 ? cp.slice(0, -1).join('') + '.' + cp[cp.length - 1] : cp.join('');
    } else if (hasDot) {
      var dp = cleaned.split('.');
      if (dp.length > 2 || dp[dp.length - 1].length === 3) normalized = dp.join('');
    }
    var val = parseFloat(normalized);
    return isFinite(val) && val > 0 ? val : null;
  }

  function __isChallengePage() {
    var title = __norm(document.title);
    var bodyText = __norm((document.body && document.body.innerText || '').slice(0, 1500));
    if (
      document.querySelector('#challenge-running, #challenge-form, .cf-turnstile, iframe[src*="challenges.cloudflare.com"], iframe[src*="recaptcha"], iframe[src*="hcaptcha"]')
    ) {
      return true;
    }
    if (
      title.indexOf('just a moment') >= 0 ||
      title.indexOf('attention required') >= 0 ||
      bodyText.indexOf('verify you are human') >= 0 ||
      bodyText.indexOf('robot olmadığınızı') >= 0 ||
      bodyText.indexOf('güvenlik doğrulaması') >= 0
    ) {
      return true;
    }
    return false;
  }

  function __absUrl(href) {
    try {
      return new URL(href, window.location.origin).toString();
    } catch (_) {
      return href || '';
    }
  }

  function __extractImageUrl(raw) {
    if (!raw) return null;
    if (typeof raw === 'string') {
      var trimmed = raw.trim().replace(/\\{size\\}|##size##/gi, '500');
      if (trimmed.indexOf('data:') === 0) return null;
      if (trimmed.indexOf('http://') === 0 || trimmed.indexOf('https://') === 0) return trimmed;
      if (trimmed.indexOf('//') === 0) return 'https:' + trimmed;
      return null;
    }
    if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var found = __extractImageUrl(raw[i]);
        if (found) return found;
      }
      return null;
    }
    if (typeof raw === 'object') {
      return __extractImageUrl(raw.contentUrl || raw.url || raw.src || raw.thumbnailUrl);
    }
    return null;
  }

  function __isVisible(el) {
    if (!el) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    var style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function __splitVariantTokens(desired) {
    if (!desired) return [];
    return desired
      .split(/[\\/,|]/)
      .map(function (t) { return t.trim(); })
      .filter(Boolean);
  }

  function __isVariantTokenMatch(candidate, desired) {
    if (!candidate || !desired) return false;
    var tokens = __splitVariantTokens(desired);
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i] === candidate) return true;
    }
    return false;
  }

  function __matchVariantElements(variantEls, desiredVariant, getTextFn, isSelectedFn, isDisabledFn) {
    var tokens = __splitVariantTokens(desiredVariant);
    var uniqueTokens = [];
    for (var t = 0; t < tokens.length; t++) {
      if (uniqueTokens.indexOf(tokens[t]) < 0) uniqueTokens.push(tokens[t]);
    }
    var exactMatched = false;
    var exactToClick = null;
    var tokenMatches = {};
    for (var v = 0; v < variantEls.length; v++) {
      var el = variantEls[v];
      var vText = __norm(getTextFn(el));
      if (!vText || isDisabledFn(el)) continue;
      var selected = isSelectedFn(el);
      if (vText === desiredVariant) {
        exactMatched = true;
        exactToClick = selected ? null : el;
        break;
      }
      if (__isVariantTokenMatch(vText, desiredVariant)) {
        if (!tokenMatches[vText] || selected) {
          tokenMatches[vText] = { el: el, selected: selected };
        }
      }
    }
    if (exactMatched) {
      return { matched: true, toClick: exactToClick ? [exactToClick] : [] };
    }
    if (uniqueTokens.length === 0) {
      return { matched: false, toClick: [] };
    }
    var toClick = [];
    for (var k = 0; k < uniqueTokens.length; k++) {
      var entry = tokenMatches[uniqueTokens[k]];
      if (!entry) {
        return { matched: false, toClick: [] };
      }
      if (!entry.selected && toClick.indexOf(entry.el) < 0) {
        toClick.push(entry.el);
      }
    }
    return { matched: true, toClick: toClick };
  }
`;

export function wrapInjectedScript(actionName: string, body: string): string {
  return `(() => {
  try {
    ${INJECTED_COMMON_JS}
    ${body}
  } catch (e) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'error',
        action: ${JSON.stringify(actionName)},
        message: String(e && e.message ? e.message : e)
      }));
    } catch (_) {}
  }
})();
true;`;
}

/**
 * Hides recurring "Uygulamayı İndir / Uygulamada Aç" promo banners & bottom sheets
 * while NEVER touching login modals, CAPTCHAs/human verification, cart controls, or
 * variant pickers. Also eagerly triggers near-viewport lazy images so product
 * photos appear faster inside the Mini Browser WebView.
 */
export function buildHideAppPromoScript(storeKey: string, extraSelectors: string[]): string {
  const cssRules =
    extraSelectors.length > 0
      ? `${extraSelectors.join(', ')} { display: none !important; visibility: hidden !important; pointer-events: none !important; }`
      : '';
  const observerFlag = `__sepetlerimCleanUi_${storeKey}`;
  const styleId = `sepetlerim-clean-ui-${storeKey}`;

  return wrapInjectedScript(
    'clean_ui',
    `
    var styleId = ${JSON.stringify(styleId)};
    if (!document.getElementById(styleId) && document.head) {
      var style = document.createElement('style');
      style.id = styleId;
      style.textContent = ${JSON.stringify(cssRules)};
      document.head.appendChild(style);
    }

    var PROMO_PHRASES = [
      'uygulamayı indir',
      'uygulamada aç',
      'uygulamadan devam et',
      'app\\'te aç',
      'hemen indir',
      'daha hızlı alışveriş',
      'uygulamaya git',
      'trendyol uygulamas',
      'hepsiburada uygulamas',
      'mobil uygulamamız'
    ];

    var PROTECTED_PHRASES = [
      'giriş yap',
      'şifre',
      'parola',
      'doğrulama',
      'captcha',
      'robot',
      'sepete ekle',
      'beden seç',
      'ödeme',
      'sil',
      'kaldır',
      'sipariş',
      'teslimat'
    ];

    function __hasAny(text, list) {
      for (var i = 0; i < list.length; i++) {
        if (text.indexOf(list[i]) >= 0) return true;
      }
      return false;
    }

    function __cleanAppPromos() {
      var selectors = ${JSON.stringify(extraSelectors)};
      for (var s = 0; s < selectors.length; s++) {
        try {
          var matches = document.querySelectorAll(selectors[s]);
          for (var m = 0; m < matches.length; m++) {
            matches[m].style.setProperty('display', 'none', 'important');
          }
        } catch (_) {}
      }

      // Inspect fixed/sticky overlays & bottom sheets for app-install promos
      var candidates = document.querySelectorAll('div, section, aside, footer, header');
      for (var i = 0; i < candidates.length; i++) {
        var el = candidates[i];
        if (!el || el.getAttribute('data-sp-hidden') === '1') continue;
        var st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        if (st.position !== 'fixed' && st.position !== 'sticky') continue;

        var rect = el.getBoundingClientRect();
        if (rect.height < 32 || rect.height > window.innerHeight * 0.55) continue;
        if (rect.width < window.innerWidth * 0.55) continue;

        var text = __norm(el.innerText || '').slice(0, 400);
        if (!text) continue;
        if (__hasAny(text, PROTECTED_PHRASES)) continue;
        if (!__hasAny(text, PROMO_PHRASES)) continue;

        // First try clicking a safe "continue in browser / close" control if present
        var closeBtn = el.querySelector('button[aria-label*="kapat" i], button[aria-label*="close" i], [class*="close"]');
        if (closeBtn && typeof closeBtn.click === 'function') {
          try { closeBtn.click(); } catch (_) {}
        }
        el.setAttribute('data-sp-hidden', '1');
        el.style.setProperty('display', 'none', 'important');
        el.style.setProperty('visibility', 'hidden', 'important');
        el.style.setProperty('pointer-events', 'none', 'important');

        // Also unlock body scroll if the popup locked it
        if (document.body && document.body.style.overflow === 'hidden') {
          document.body.style.overflow = '';
        }
      }
    }

    function __eagerImages() {
      var imgs = document.querySelectorAll('img');
      var limitY = window.innerHeight * 2.5;
      for (var i = 0; i < imgs.length; i++) {
        var img = imgs[i];
        var rect = img.getBoundingClientRect();
        if (rect.top > limitY) continue;
        if (img.getAttribute('loading') === 'lazy') {
          img.setAttribute('loading', 'eager');
        }
        img.setAttribute('decoding', 'async');
        var dataSrc = img.getAttribute('data-src') || img.getAttribute('data-original');
        var currentSrc = img.getAttribute('src') || '';
        if (dataSrc && (!currentSrc || currentSrc.indexOf('data:') === 0)) {
          img.setAttribute('src', dataSrc);
        }
      }
    }

    function __runCleanPass() {
      __cleanAppPromos();
      __eagerImages();
    }

    __runCleanPass();

    if (!window[${JSON.stringify(observerFlag)}]) {
      window[${JSON.stringify(observerFlag)}] = true;
      var __timer = null;
      var schedulePass = function () {
        if (__timer) return;
        __timer = setTimeout(function () {
          __timer = null;
          __runCleanPass();
        }, 250);
      };
      if (window.MutationObserver && document.documentElement) {
        var observer = new MutationObserver(schedulePass);
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
      window.addEventListener('scroll', schedulePass, { passive: true });
    }
    `
  );
}
