import type { CartItem } from '../../types/cart';
import { colors } from '../../theme/colors';
import { getStoreSelectorConfig } from '../remoteConfig';
import type { StoreAdapter } from '../types';
import { buildHideAppPromoScript, wrapInjectedScript } from './scriptHelpers';

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

const WATSONS_API_HELPER_JS = `
  function __findWatsonsAuthToken() {
    try {
      if (!window.localStorage) return null;
      for (var i = 0; i < window.localStorage.length; i++) {
        var key = window.localStorage.key(i) || '';
        if (!/token|auth|access|spartacus|occ|oauth|user/i.test(key)) continue;
        var raw = (window.localStorage.getItem(key) || '').trim();
        if (!raw) continue;
        if (/^eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$/.test(raw)) {
          return raw;
        }
        try {
          var obj = JSON.parse(raw);
          var t =
            (obj && (obj.access_token || obj.accessToken || obj.token)) ||
            (obj && obj.token && (obj.token.access_token || obj.token.accessToken)) ||
            (obj && obj.auth && obj.auth.userToken && obj.auth.userToken.token && obj.auth.userToken.token.access_token);
          if (typeof t === 'string' && t.trim().length > 15) return t.trim();
        } catch (_) {}
      }
    } catch (_) {}
    return null;
  }

  function __watsonsHeaders(includeContentType) {
    var headers = { Accept: 'application/json' };
    if (includeContentType) {
      headers['Content-Type'] = 'application/json';
    }
    var token = __findWatsonsAuthToken();
    if (token) {
      headers.Authorization = token.indexOf('Bearer ') === 0 ? token : ('Bearer ' + token);
    }
    return headers;
  }

  function __findWatsonsCartCodeSync() {
    try {
      if (window.performance && typeof window.performance.getEntriesByType === 'function') {
        var entries = window.performance.getEntriesByType('resource') || [];
        for (var i = entries.length - 1; i >= 0; i--) {
          var name = entries[i] && entries[i].name ? String(entries[i].name) : '';
          var m = name.match(/users\\/current\\/carts\\/([A-Za-z0-9_-]+)/i);
          if (m && m[1] && m[1].toLowerCase() !== 'current') return m[1];
        }
      }
    } catch (_) {}

    try {
      if (window.localStorage) {
        for (var j = 0; j < window.localStorage.length; j++) {
          var key = window.localStorage.key(j) || '';
          var val = window.localStorage.getItem(key) || '';
          if (!val) continue;
          if (/cart|spartacus/i.test(key)) {
            var urlMatch = val.match(/users\\/current\\/carts\\/([A-Za-z0-9_-]+)/i);
            if (urlMatch && urlMatch[1]) return urlMatch[1];
            try {
              var parsed = JSON.parse(val);
              var cand =
                (parsed && (parsed.code || parsed.cartCode || parsed.cartId || parsed.active)) ||
                (parsed && parsed.cart && (parsed.cart.code || parsed.cart.active));
              if (typeof cand === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(cand.trim()) && cand.trim().toLowerCase() !== 'current') {
                return cand.trim();
              }
            } catch (_) {}
          }
          var anyMatch = val.match(/"(?:cartCode|activeCartCode)"\\s*:\\s*"([A-Za-z0-9_-]{4,64})"/i);
          if (anyMatch && anyMatch[1]) return anyMatch[1];
        }
      }
    } catch (_) {}

    return null;
  }

  function __resolveWatsonsCartCode(apiBase) {
    var syncCode = __findWatsonsCartCodeSync();
    if (syncCode) return Promise.resolve(syncCode);
    if (!apiBase) return Promise.resolve(null);
    return fetch(apiBase + '?lang=tr_TR&curr=TRY', {
      method: 'GET',
      credentials: 'include',
      headers: __watsonsHeaders(false)
    })
      .then(function (resp) {
        if (!resp.ok) return null;
        return resp.json();
      })
      .then(function (json) {
        if (!json) return null;
        if (typeof json.code === 'string' && json.code) return json.code;
        if (Array.isArray(json.carts) && json.carts.length > 0 && json.carts[0] && json.carts[0].code) {
          return String(json.carts[0].code);
        }
        return null;
      })
      .catch(function () {
        return null;
      });
  }
`;

export const watsonsAdapter: StoreAdapter = {
  meta: {
    id: 'watsons',
    displayName: 'Watsons',
    shortName: 'WT',
    brandColor: colors.watsons,
    brandBg: colors.watsonsSoft,
    homeUrl: 'https://www.watsons.com.tr',
    loginUrl: 'https://www.watsons.com.tr/login',
    cartUrl: 'https://www.watsons.com.tr/cart',
    appDeepLinkUrl: 'https://www.watsons.com.tr/cart',
    appSchemeUrl: 'watsons://cart',
  },

  isCartPageUrl(url: string): boolean {
    const host = safeHostname(url);
    if (!host.includes('watsons.com.tr')) return false;
    return /\/(?:cart|sepet|sepetim)(?:[/?#]|$)/i.test(url);
  },

  isProductPageUrl(url: string): boolean {
    const host = safeHostname(url);
    if (!host.includes('watsons.com.tr')) return false;
    return /\/p\/(?:BP_)?\d+/i.test(url);
  },

  isLoginOrAuthUrl(url: string): boolean {
    return /\/(?:login|giris|uye-ol|register)/i.test(url);
  },

  buildCheckAuthScript(): string {
    return wrapInjectedScript(
      'check_auth',
      `
      var url = window.location.href;
      if (__isChallengePage()) {
        __post({ type: 'auth_status', loggedIn: false, url: url, challengeDetected: true });
        return;
      }
      var lowerUrl = url.toLowerCase();
      var onAuthPage = /\\/(login|giris|uye-ol|register)/.test(lowerUrl);
      var pwdInputs = Array.from(document.querySelectorAll('input[type="password"]'));
      var hasVisiblePasswordInput = pwdInputs.some(function (el) { return __isVisible(el); });
      if (onAuthPage || hasVisiblePasswordInput) {
        __post({ type: 'auth_status', loggedIn: false, url: url });
        return;
      }

      var headerText = __norm((document.querySelector('header, nav') && document.querySelector('header, nav').innerText) || '');
      var hasAccountSignal =
        /hesabım|siparişlerim|çıkış|profilim/.test(headerText) ||
        !!document.querySelector('a[href*="/hesabim"], a[href*="/my-account"], a[href*="/account"]');
      var hasLoginPrompt = /giriş yap|üye ol/.test(headerText) && !hasAccountSignal;
      var onCartPage = /\\/(cart|sepet|sepetim)/.test(lowerUrl);
      var bodyNorm = onCartPage ? __norm((document.body && document.body.innerText) || '') : '';
      var hasCartSignal =
        onCartPage &&
        (document.querySelectorAll('[class*="cart-item"], [class*="cx-cart-item"], e2-cart-item, a[href*="/p/"]').length > 0 ||
          bodyNorm.indexOf('sepetinizde ürün bulunmamaktadır') >= 0 ||
          bodyNorm.indexOf('sepetiniz boş') >= 0 ||
          bodyNorm.indexOf('sepetin boş') >= 0);
      var loggedIn = !hasLoginPrompt && (hasAccountSignal || hasCartSignal);
      __post({ type: 'auth_status', loggedIn: loggedIn, url: url });
      `
    );
  },

  buildReadCartScript(): string {
    const cfg = getStoreSelectorConfig('watsons');
    const cartApiBase = JSON.stringify((cfg.cartApiBaseUrl ?? '').replace(/\/+$/, ''));
    const cartRowQuery = JSON.stringify(cfg.cartRowSelectors.join(', '));
    return wrapInjectedScript(
      'read_cart',
      `
      ${WATSONS_API_HELPER_JS}
      var url = window.location.href;
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'read_cart', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
        return;
      }

      function readCartFromDom() {
        var items = [];
        var seen = {};
        var RECOMMENDATION_SELECTOR = '[class*="recommend" i], [class*="slider" i], [class*="carousel" i], [class*="widget" i], [class*="similar" i], [class*="cross-sell" i], [class*="upsell" i]';

        function isInsideRecommendation(el) {
          return !!(el && el.closest && el.closest(RECOMMENDATION_SELECTOR));
        }

        function hasCartRowControls(row) {
          if (!row) return false;
          return !!row.querySelector('input[type="number"], select, [aria-label*="Sil" i], [aria-label*="Kaldır" i], button[class*="delete" i], button[class*="remove" i], [class*="quantity" i]');
        }

        var containers = Array.from(document.querySelectorAll(${cartRowQuery}))
          .filter(function (row) { return !isInsideRecommendation(row); });

        if (containers.length === 0) {
          var links = Array.from(document.querySelectorAll('a[href*="/p/"]'))
            .filter(function (a) { return !isInsideRecommendation(a); });
          links.forEach(function (a) {
            var row = a.closest('li, article, section, [class*="cart-item"], [class*="entry"], [class*="product"]') || a.parentElement;
            if (row && !isInsideRecommendation(row) && hasCartRowControls(row) && containers.indexOf(row) < 0) {
              containers.push(row);
            }
          });
        }

        containers.forEach(function (row) {
          var linkEl = row.querySelector('a[href*="/p/"]');
          if (!linkEl) return;
          var href = __absUrl(linkEl.getAttribute('href'));
          var idMatch = href.match(/\\/p\\/(?:BP_)?(\\d+)/i);
          var productId = idMatch ? idMatch[1] : null;

          var titleEl = row.querySelector('[class*="product-name"], [class*="title"], h3, h4') || linkEl;
          var title = ((titleEl.getAttribute && titleEl.getAttribute('title')) || (titleEl.innerText || '')).replace(/\\s+/g, ' ').trim();
          var imgEl = row.querySelector('img');
          if ((!title || title.length < 2) && imgEl && imgEl.alt) {
            title = imgEl.alt.replace(/\\s+/g, ' ').trim();
          }
          if (!title || title.length < 2) return;

          var imageUrl = imgEl ? __extractImageUrl(imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.getAttribute('data-src')) : null;
          var priceEl = row.querySelector('[class*="price" i]');
          var priceText = priceEl ? (priceEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
          if (priceText) {
            var tlMatch = priceText.match(/\\d[\\d.,]*\\s*(?:TL|₺)/i);
            if (tlMatch) priceText = tlMatch[0].trim();
            else if (!/\\d/.test(priceText)) priceText = null;
          }
          var priceValue = __parsePrice(priceText);

          var qty = 1;
          var qtyInput = row.querySelector('input[type="number"], select[aria-label*="Adet" i], select');
          if (qtyInput && qtyInput.value) {
            var parsedQty = parseInt(qtyInput.value, 10);
            if (isFinite(parsedQty) && parsedQty > 0) qty = parsedQty;
          }

          var key = productId || href;
          if (seen[key]) return;
          seen[key] = true;

          items.push({
            productUrl: href,
            productId: productId,
            merchantId: null,
            variantLabel: null,
            title: title,
            imageUrl: imageUrl,
            priceText: priceText,
            priceValue: priceValue,
            quantity: qty
          });
        });

        __post({ type: 'cart_items', items: items, url: url });
      }

      var apiBase = ${cartApiBase};
      if (!apiBase) {
        readCartFromDom();
        return;
      }

      __resolveWatsonsCartCode(apiBase)
        .then(function (cartCode) {
          if (!cartCode) {
            readCartFromDom();
            return;
          }
          return fetch(
            apiBase + '/' + encodeURIComponent(cartCode) + '?fields=FULL&stocks=true&country=TR&lang=tr_TR&curr=TRY',
            {
              method: 'GET',
              credentials: 'include',
              headers: __watsonsHeaders(false)
            }
          )
            .then(function (resp) {
              if (!resp.ok) throw new Error('watsons_cart_get_' + resp.status);
              return resp.json();
            })
            .then(function (json) {
              var entries = json && Array.isArray(json.entries) ? json.entries : null;
              if (!entries) {
                readCartFromDom();
                return;
              }

              var mapped = [];
              entries.forEach(function (entry) {
                if (!entry || !entry.product) return;
                var prod = entry.product;
                var rawCode = prod.code != null ? String(prod.code).trim() : null;
                var cleanCode = rawCode ? rawCode.replace(/^BP_/i, '') : null;
                var title = (prod.name || '').toString().trim();
                if (!title) return;

                var rawUrl = prod.url ? String(prod.url) : (cleanCode ? ('/p/BP_' + cleanCode) : '');
                if (!rawUrl) return;
                var fullUrl = rawUrl.indexOf('http') === 0 ? rawUrl : ('https://www.watsons.com.tr' + (rawUrl.charAt(0) === '/' ? rawUrl : '/' + rawUrl));

                var imgs = Array.isArray(prod.images) ? prod.images : [];
                var firstImgUrl = imgs.length > 0 && imgs[0] && imgs[0].url ? String(imgs[0].url) : null;
                if (firstImgUrl && firstImgUrl.indexOf('/') === 0 && firstImgUrl.indexOf('//') !== 0) {
                  firstImgUrl = 'https://www.watsons.com.tr' + firstImgUrl;
                }
                var imageUrl = __extractImageUrl(firstImgUrl);

                var priceObj = entry.displayPrice || entry.basePrice || entry.totalPrice || null;
                var priceText = priceObj && priceObj.formattedValue ? String(priceObj.formattedValue).trim() : null;
                var priceValue =
                  priceObj && typeof priceObj.value === 'number' && isFinite(priceObj.value) && priceObj.value > 0
                    ? priceObj.value
                    : __parsePrice(priceText);
                if (!priceText && typeof priceValue === 'number' && priceValue > 0) {
                  priceText = priceValue.toFixed(2).replace('.', ',') + ' TL';
                }

                var qty = Math.max(1, parseInt(String(entry.quantity || 1), 10) || 1);

                mapped.push({
                  productUrl: fullUrl,
                  productId: cleanCode || rawCode,
                  merchantId: null,
                  variantLabel: null,
                  title: title,
                  imageUrl: imageUrl,
                  priceText: priceText,
                  priceValue: priceValue,
                  quantity: qty
                });
              });

              if (mapped.length === 0 && entries.length > 0) {
                readCartFromDom();
                return;
              }
              __post({ type: 'cart_items', items: mapped, url: url });
            });
        })
        .catch(function () {
          readCartFromDom();
        });
      `
    );
  },

  buildReadProductScript(): string {
    return wrapInjectedScript(
      'read_product',
      `
      var url = window.location.href;
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'read_product', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
        return;
      }
      var idMatch = url.match(/\\/p\\/(?:BP_)?(\\d+)/i);
      var productId = idMatch ? idMatch[1] : null;

      var title = null;
      var imageUrl = null;
      var priceValue = null;
      var priceText = null;

      var scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
      scripts.forEach(function (s) {
        if (title && priceValue && imageUrl) return;
        try {
          var data = JSON.parse(s.textContent || '');
          var nodes = Array.isArray(data) ? data : (data && data['@graph'] ? data['@graph'] : [data]);
          nodes.forEach(function (n) {
            if (!n || n['@type'] !== 'Product') return;
            if (!title && typeof n.name === 'string') title = n.name.trim();
            if (!imageUrl && n.image) imageUrl = __extractImageUrl(n.image);
            if (!priceValue && n.offers) {
              var offer = Array.isArray(n.offers) ? n.offers[0] : n.offers;
              var raw = offer && (offer.price || offer.lowPrice);
              if (raw) {
                priceValue = typeof raw === 'number' ? raw : __parsePrice(String(raw));
              }
            }
          });
        } catch (_) {}
      });

      if (!title) {
        var h1 = document.querySelector('h1');
        var ogTitle = document.querySelector('meta[property="og:title"]');
        title = (h1 && h1.innerText && h1.innerText.trim()) || (ogTitle && ogTitle.content) || document.title;
      }
      if (title) {
        title = title.replace(/\\s*[-|]\\s*Watsons.*$/i, '').replace(/\\s+/g, ' ').trim();
      }
      if (!imageUrl) {
        var ogImg = document.querySelector('meta[property="og:image"]');
        imageUrl = (ogImg && ogImg.content) || null;
      }
      if (!priceValue) {
        var priceEl = document.querySelector('[class*="discounted-price" i], [class*="current-price" i], [class*="product-price" i], [class*="price" i]');
        priceText = priceEl ? (priceEl.innerText || '').trim() : null;
        priceValue = __parsePrice(priceText);
      } else {
        priceText = priceValue.toFixed(2).replace('.', ',') + ' TL';
      }

      __post({
        type: 'product_info',
        url: url,
        item: title ? {
          productUrl: url,
          productId: productId,
          merchantId: null,
          variantLabel: null,
          title: title,
          imageUrl: imageUrl,
          priceText: priceText,
          priceValue: priceValue,
          quantity: 1
        } : null
      });
      `
    );
  },

  buildClearCartStepScript(): string {
    const cfg = getStoreSelectorConfig('watsons');
    const cartApiBase = JSON.stringify((cfg.cartApiBaseUrl ?? '').replace(/\/+$/, ''));
    const cartRowQuery = JSON.stringify(cfg.cartRowSelectors.join(', '));
    const removeSelectorsJson = JSON.stringify(cfg.removeButtonSelectors);
    return wrapInjectedScript(
      'clear_cart_step',
      `
      ${WATSONS_API_HELPER_JS}
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'clear_cart_step', message: 'Doğrulama ekranı algılandı.' });
        return;
      }

      function clearCartViaDom() {
        var cartRowQuery = ${cartRowQuery};
        var removeSelectors = ${removeSelectorsJson};
        function findScopedRemoveButtons() {
          var rows = cartRowQuery ? Array.from(document.querySelectorAll(cartRowQuery)) : [];
          var buttons = [];
          rows.forEach(function (row) {
            removeSelectors.forEach(function (sel) {
              Array.from(row.querySelectorAll(sel)).forEach(function (el) {
                var btn = el.closest('button, a, [role="button"]') || el;
                if (__isVisible(btn) && buttons.indexOf(btn) < 0) buttons.push(btn);
              });
            });
          });
          return buttons;
        }

        var removeButtons = findScopedRemoveButtons();

        if (removeButtons.length === 0) {
          __post({
            type: 'clear_cart_step',
            remainingCount: 0,
            clickedRemove: false,
            done: true
          });
          return;
        }

        var beforeCount = removeButtons.length;
        removeButtons[0].click();

        setTimeout(function () {
          var modalButtons = Array.from(document.querySelectorAll('[role="dialog"] button, [class*="modal"] button'));
          for (var i = 0; i < modalButtons.length; i++) {
            var bt = __norm(modalButtons[i].innerText);
            if ((bt === 'sil' || bt === 'evet' || bt === 'evet, sil' || bt === 'kaldır' || bt === 'onayla') && __isVisible(modalButtons[i])) {
              modalButtons[i].click();
              break;
            }
          }
          setTimeout(function () {
            var remaining = findScopedRemoveButtons().length;
            __post({
              type: 'clear_cart_step',
              remainingCount: Math.max(0, remaining),
              clickedRemove: true,
              done: remaining === 0 && beforeCount <= 1
            });
          }, 700);
        }, 450);
      }

      var apiBase = ${cartApiBase};
      if (!apiBase) {
        clearCartViaDom();
        return;
      }

      __resolveWatsonsCartCode(apiBase)
        .then(function (cartCode) {
          if (!cartCode) {
            clearCartViaDom();
            return;
          }
          return fetch(
            apiBase + '/' + encodeURIComponent(cartCode) + '?fields=FULL&stocks=true&country=TR&lang=tr_TR&curr=TRY',
            {
              method: 'GET',
              credentials: 'include',
              headers: __watsonsHeaders(false)
            }
          )
            .then(function (resp) {
              if (!resp.ok) throw new Error('watsons_clear_get_' + resp.status);
              return resp.json();
            })
            .then(function (json) {
              var entries = json && Array.isArray(json.entries) ? json.entries : [];
              var entryNumbers = entries
                .map(function (e) { return e && typeof e.entryNumber === 'number' ? e.entryNumber : -1; })
                .filter(function (n) { return n >= 0; })
                .sort(function (a, b) { return b - a; });

              if (entryNumbers.length === 0) {
                __post({
                  type: 'clear_cart_step',
                  remainingCount: 0,
                  clickedRemove: false,
                  done: true
                });
                return;
              }

              var chain = Promise.resolve();
              entryNumbers.forEach(function (entryNum) {
                chain = chain.then(function () {
                  return fetch(
                    apiBase + '/' + encodeURIComponent(cartCode) + '/entries/' + encodeURIComponent(String(entryNum)) + '?lang=tr_TR&curr=TRY',
                    {
                      method: 'DELETE',
                      credentials: 'include',
                      headers: __watsonsHeaders(false)
                    }
                  ).then(function (delResp) {
                    if (!delResp.ok && delResp.status !== 204 && delResp.status !== 404) {
                      throw new Error('watsons_delete_' + delResp.status);
                    }
                  });
                });
              });

              return chain.then(function () {
                __post({
                  type: 'clear_cart_step',
                  remainingCount: 0,
                  clickedRemove: true,
                  done: true
                });
              });
            });
        })
        .catch(function () {
          clearCartViaDom();
        });
      `
    );
  },

  buildAddToCartScript(item: CartItem): string {
    const variantTarget = JSON.stringify((item.variantLabel ?? '').trim());
    const addSelectorsJson = JSON.stringify(getStoreSelectorConfig('watsons').addToCartSelectors);
    return wrapInjectedScript(
      'add_to_cart',
      `
      if (__isChallengePage()) {
        __post({
          type: 'add_to_cart_result',
          success: false,
          challengeDetected: true,
          message: 'Güvenlik doğrulaması algılandı. Lütfen doğrulamayı tamamlayıp "Devam Et"e basın.'
        });
        return;
      }

      var seedVariant = ${variantTarget};
      var desiredVariant = __norm(seedVariant);
      if (desiredVariant) {
        var variantEls = Array.from(document.querySelectorAll('[class*="variant"], [class*="shade"], [class*="color"], button[aria-pressed]'));
        var variantResult = __matchVariantElements(
          variantEls,
          desiredVariant,
          function (el) { return el.innerText || el.getAttribute('title') || el.getAttribute('aria-label') || ''; },
          function (el) { return /selected|active/.test(el.className || '') || el.getAttribute('aria-pressed') === 'true'; },
          function (el) { return el.disabled || el.getAttribute('aria-disabled') === 'true' || /disabled|out-of-stock/.test(el.className || ''); }
        );
        if (!variantResult.matched) {
          __post({
            type: 'add_to_cart_result',
            success: false,
            needsVariantSelection: true,
            message: 'Seçili beden/varyant (' + seedVariant + ') bulunamadı. Lütfen sayfadan seçip sepete ekleyin, ardından Devam Et deyin.'
          });
          return;
        }
        for (var vc = 0; vc < variantResult.toClick.length; vc++) {
          variantResult.toClick[vc].click();
        }
      }

      setTimeout(function () {
        var addSelectors = ${addSelectorsJson};
        var btn = null;
        for (var a = 0; a < addSelectors.length; a++) {
          var cand = document.querySelector(addSelectors[a]);
          if (cand && __isVisible(cand)) {
            btn = cand;
            break;
          }
        }

        if (!btn) {
          var allButtons = Array.from(document.querySelectorAll('button, [role="button"]'));
          for (var i = 0; i < allButtons.length; i++) {
            var label = __norm(allButtons[i].innerText);
            if (/favori|giriş|login|hemen al/.test(label)) continue;
            if ((label === 'sepete ekle' || label.indexOf('sepete ekle') >= 0) && __isVisible(allButtons[i])) {
              btn = allButtons[i];
              break;
            }
          }
        }

        if (!btn) {
          var oosText = __norm((document.body && document.body.innerText) || '');
          var isOutOfStock =
            oosText.indexOf('tükendi') >= 0 ||
            oosText.indexOf('stokta yok') >= 0 ||
            oosText.indexOf('gelince haber ver') >= 0;
          __post({
            type: 'add_to_cart_result',
            success: false,
            message: isOutOfStock
              ? 'Ürün tükenmiş (stokta yok)'
              : '"Sepete Ekle" butonu bulunamadı.'
          });
          return;
        }

        if (btn.disabled) {
          __post({
            type: 'add_to_cart_result',
            success: false,
            needsVariantSelection: true,
            message: 'Lütfen ürün seçeneğini belirleyip "Sepete Ekle"ye basın, ardından Devam Et deyin.'
          });
          return;
        }

        btn.click();

        setTimeout(function () {
          if (/\\/(login|giris|uye-ol)/i.test(window.location.href)) {
            __post({
              type: 'auth_status',
              loggedIn: false,
              url: window.location.href
            });
            return;
          }

          __post({
            type: 'add_to_cart_result',
            success: true,
            message: 'Sepete eklendi'
          });
        }, 900);
      }, 350);
      `
    );
  },

  buildFastAddToCartScript(item: CartItem): string {
    const cfg = getStoreSelectorConfig('watsons');
    const cartApiBase = JSON.stringify((cfg.cartApiBaseUrl ?? '').replace(/\/+$/, ''));
    const seedJson = JSON.stringify({
      productId: item.productId ?? null,
      productUrl: item.productUrl,
      quantity: Math.max(1, item.quantity || 1),
    });

    return wrapInjectedScript(
      'fast_add_to_cart',
      `
      ${WATSONS_API_HELPER_JS}
      if (__isChallengePage()) {
        __post({
          type: 'add_to_cart_result',
          success: false,
          challengeDetected: true,
          message: 'Güvenlik doğrulaması algılandı. Lütfen doğrulamayı tamamlayıp "Devam Et"e basın.'
        });
        return;
      }

      var apiBase = ${cartApiBase};
      var seed = ${seedJson};
      var productId = seed.productId;
      if (!productId && seed.productUrl) {
        var m = seed.productUrl.match(/\\/p\\/(?:BP_)?(\\d+)/i);
        if (m) productId = m[1];
      }
      if (productId) {
        productId = String(productId).replace(/^BP_/i, '');
      }

      if (!apiBase || !productId) {
        __post({
          type: 'fast_add_fallback',
          reason: !apiBase ? 'no_api_url' : 'missing_product_id'
        });
        return;
      }

      var qty = Math.max(1, parseInt(String(seed.quantity || 1), 10) || 1);
      __resolveWatsonsCartCode(apiBase)
        .then(function (cartCode) {
          if (!cartCode) {
            __post({ type: 'fast_add_fallback', reason: 'missing_watsons_cart_code' });
            return;
          }
          return fetch(
            apiBase + '/' + encodeURIComponent(cartCode) + '/entries?country=TR&lang=tr_TR&curr=TRY',
            {
              method: 'POST',
              credentials: 'include',
              headers: __watsonsHeaders(true),
              body: JSON.stringify({
                quantity: qty,
                product: { code: String(productId) },
                multiGwp: false
              })
            }
          ).then(function (resp) {
            if (resp.status === 200 || resp.status === 201 || resp.status === 204) {
              __post({
                type: 'add_to_cart_result',
                success: true,
                addedAllQuantity: true,
                message: 'Hızlı aktarımla sepete eklendi (' + qty + ' adet)'
              });
            } else if (resp.status === 401) {
              __post({
                type: 'auth_status',
                loggedIn: false,
                url: window.location.href
              });
            } else {
              __post({ type: 'fast_add_fallback', reason: 'watsons_entries_status_' + resp.status });
            }
          });
        })
        .catch(function (err) {
          __post({
            type: 'fast_add_fallback',
            reason: (err && err.message) ? String(err.message) : 'watsons_entries_network_error'
          });
        });
      `
    );
  },

  buildCleanUiScript(): string {
    return buildHideAppPromoScript('watsons', getStoreSelectorConfig('watsons').promoHideSelectors);
  },
};
