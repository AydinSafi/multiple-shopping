import type { CartItem } from '../../types/cart';
import type { DynamicStoreDefinition } from '../remoteConfig';
import type { StoreAdapter } from '../types';
import { buildHideAppPromoScript, wrapInjectedScript } from './scriptHelpers';

const DEFAULT_CART_URL_RE = /\/(?:sepet|sepetim|cart|basket)/i;
const DEFAULT_PRODUCT_URL_RE = /(?:-p-|\/p\/|\/dp\/)/i;
const DEFAULT_LOGIN_URL_RE = /\/(?:giris|login|signin|uye-ol)/i;

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function matchesDomains(hostname: string, domains: string[]): boolean {
  if (!hostname) return false;
  return domains.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
}

function compileRegex(pattern: string | undefined, fallback: RegExp): RegExp {
  if (!pattern) return fallback;
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return fallback;
  }
}

function formatFallbackDisplayName(storeId: string): string {
  const cleaned = storeId.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Mağaza';
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toLocaleUpperCase('tr-TR') + word.slice(1))
    .join(' ');
}

export function createGenericStoreAdapter(def: DynamicStoreDefinition): StoreAdapter {
  const cartUrlRe = compileRegex(def.cartUrlRegex, DEFAULT_CART_URL_RE);
  const productUrlRe = compileRegex(def.productUrlRegex, DEFAULT_PRODUCT_URL_RE);
  const loginUrlRe = compileRegex(def.loginUrlRegex, DEFAULT_LOGIN_URL_RE);

  return {
    meta: {
      id: def.id,
      displayName: def.displayName,
      shortName: def.shortName,
      brandColor: def.brandColor,
      brandBg: def.brandBg,
      homeUrl: def.homeUrl,
      loginUrl: def.loginUrl,
      cartUrl: def.cartUrl,
      appDeepLinkUrl: def.appDeepLinkUrl,
      appSchemeUrl: def.appSchemeUrl || def.appDeepLinkUrl,
    },

    isCartPageUrl(url: string): boolean {
      const host = safeHostname(url);
      if (!matchesDomains(host, def.domains)) return false;
      return cartUrlRe.test(url);
    },

    isProductPageUrl(url: string): boolean {
      const host = safeHostname(url);
      if (!matchesDomains(host, def.domains)) return false;
      return productUrlRe.test(url);
    },

    isLoginOrAuthUrl(url: string): boolean {
      return loginUrlRe.test(url);
    },

    buildCheckAuthScript(): string {
      const loginPatternJson = JSON.stringify(loginUrlRe.source);
      return wrapInjectedScript(
        'check_auth',
        `
        var url = window.location.href;
        if (__isChallengePage()) {
          __post({ type: 'auth_status', loggedIn: false, url: url, challengeDetected: true });
          return;
        }
        var loginRe = new RegExp(${loginPatternJson}, 'i');
        var onAuthPage = loginRe.test(url);
        var pwdInputs = Array.from(document.querySelectorAll('input[type="password"]'));
        var hasVisiblePasswordInput = pwdInputs.some(function (el) { return __isVisible(el); });
        if (onAuthPage || hasVisiblePasswordInput) {
          __post({ type: 'auth_status', loggedIn: false, url: url });
          return;
        }
        var headerEl = document.querySelector('header, nav, [role="banner"]');
        var headerText = __norm((headerEl && headerEl.innerText) || '');
        var hasAccountSignal = /hesabım|siparişlerim|çıkış|profilim|account|logout/.test(headerText);
        var hasLoginPrompt = /giriş yap|üye girişi|oturum aç|sign in|log in/.test(headerText);
        var loggedIn = hasAccountSignal && !hasLoginPrompt;
        __post({ type: 'auth_status', loggedIn: loggedIn, url: url });
        `
      );
    },

    buildReadCartScript(): string {
      const rowSelectorsJson = JSON.stringify(def.cartRowSelectors);
      const productPatternJson = JSON.stringify(productUrlRe.source);
      return wrapInjectedScript(
        'read_cart',
        `
        var url = window.location.href;
        if (__isChallengePage()) {
          __post({ type: 'error', action: 'read_cart', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
          return;
        }

        var RECOMMENDATION_SELECTOR = '[class*="recommend" i], [class*="carousel" i], [class*="similar" i], [class*="upsell" i], [class*="cross-sell" i]';
        function isInsideRecommendation(el) {
          return !!(el && el.closest && el.closest(RECOMMENDATION_SELECTOR));
        }

        var rowSelectors = ${rowSelectorsJson};
        var productRe = new RegExp(${productPatternJson}, 'i');
        var rows = [];
        rowSelectors.forEach(function (sel) {
          try {
            Array.from(document.querySelectorAll(sel)).forEach(function (el) {
              if (!isInsideRecommendation(el) && rows.indexOf(el) < 0) {
                rows.push(el);
              }
            });
          } catch (_) {}
        });

        var items = [];
        var seen = {};

        rows.forEach(function (row) {
          var links = Array.from(row.querySelectorAll('a[href]'));
          var productLink = links.find(function (a) {
            return productRe.test(a.getAttribute('href') || '');
          }) || links[0];
          var href = productLink ? __absUrl(productLink.getAttribute('href')) : '';
          if (!href) return;

          var productId = null;
          var customMatch = href.match(productRe);
          if (customMatch && customMatch[1]) {
            productId = customMatch[1];
          } else {
            var genericMatch = href.match(/(?:-p-|\\/p\\/|\\/dp\\/)([A-Za-z0-9_-]+)/i);
            if (genericMatch && genericMatch[1]) productId = genericMatch[1];
          }

          var titleEl =
            row.querySelector('h1, h2, h3, h4, [class*="title" i], [class*="name" i]') ||
            productLink;
          var title = titleEl ? (titleEl.textContent || titleEl.innerText || '').replace(/\\s+/g, ' ').trim() : '';
          var imgEl = row.querySelector('img');
          if ((!title || title.length < 2) && imgEl && imgEl.alt) {
            title = imgEl.alt.replace(/\\s+/g, ' ').trim();
          }
          if (!title || title.length < 2) return;

          var imageUrl = imgEl
            ? __extractImageUrl(imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.getAttribute('data-src'))
            : null;

          var priceEl = row.querySelector('[class*="price" i], [data-testid*="price" i], [itemprop="price"]');
          var priceText = priceEl ? (priceEl.textContent || priceEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
          var priceValue = __parsePrice(priceText);
          if (!priceText && typeof priceValue === 'number' && priceValue > 0) {
            priceText = priceValue.toFixed(2).replace('.', ',') + ' TL';
          }

          var qty = 1;
          var qtyEl = row.querySelector('input[type="number"], input[name*="qty" i], input[name*="quantity" i], select[name*="quantity" i], [class*="quantity" i] input, [class*="qty" i] input, [class*="counter" i]');
          if (qtyEl) {
            var rawQty = qtyEl.value || qtyEl.textContent || '';
            var parsedQty = parseInt(String(rawQty).replace(/[^\\d]/g, ''), 10);
            if (isFinite(parsedQty) && parsedQty > 0 && parsedQty < 100) qty = parsedQty;
          }

          var itemKey = productId || href;
          if (seen[itemKey]) return;
          seen[itemKey] = true;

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
        `
      );
    },

    buildReadProductScript(): string {
      const productPatternJson = JSON.stringify(productUrlRe.source);
      const displayNameJson = JSON.stringify(def.displayName);
      return wrapInjectedScript(
        'read_product',
        `
        var url = window.location.href;
        if (__isChallengePage()) {
          __post({ type: 'error', action: 'read_product', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
          return;
        }

        var productRe = new RegExp(${productPatternJson}, 'i');
        var productId = null;
        var idMatch = url.match(productRe);
        if (idMatch && idMatch[1]) {
          productId = idMatch[1];
        } else {
          var fallbackId = url.match(/(?:-p-|\\/p\\/|\\/dp\\/)([A-Za-z0-9_-]+)/i);
          if (fallbackId && fallbackId[1]) productId = fallbackId[1];
        }

        var ldTitle = null;
        var ldImage = null;
        var ldPrice = null;
        try {
          var ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
          for (var i = 0; i < ldScripts.length; i++) {
            var rawJson = (ldScripts[i].textContent || '').trim();
            if (!rawJson) continue;
            var parsed = JSON.parse(rawJson);
            var nodes = Array.isArray(parsed)
              ? parsed
              : (parsed && Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed]);
            for (var j = 0; j < nodes.length; j++) {
              var node = nodes[j];
              var nodeType = node && node['@type'];
              if (nodeType === 'Product' || (Array.isArray(nodeType) && nodeType.indexOf('Product') >= 0)) {
                if (typeof node.name === 'string' && node.name.trim()) ldTitle = node.name.trim();
                ldImage = __extractImageUrl(node.image);
                var offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
                var rawOfferPrice = offer && (offer.price !== undefined ? offer.price : offer.lowPrice);
                ldPrice = typeof rawOfferPrice === 'number' ? rawOfferPrice : __parsePrice(rawOfferPrice);
                break;
              }
            }
            if (ldTitle) break;
          }
        } catch (_) {}

        var ogTitleEl = document.querySelector('meta[property="og:title"]');
        var h1El = document.querySelector('h1');
        var title =
          ldTitle ||
          (h1El && (h1El.textContent || h1El.innerText || '').replace(/\\s+/g, ' ').trim()) ||
          (ogTitleEl && ogTitleEl.content) ||
          document.title ||
          '';
        if (title) {
          var brandSuffix = ${displayNameJson}.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
          title = title.replace(new RegExp('\\\\s*[-|:]\\\\s*' + brandSuffix + '.*$', 'i'), '').replace(/\\s+/g, ' ').trim();
        }

        var ogImgEl = document.querySelector('meta[property="og:image"]');
        var mainImgEl = document.querySelector('main img, [class*="product" i] img, img');
        var imageUrl =
          ldImage ||
          (ogImgEl && __extractImageUrl(ogImgEl.content)) ||
          (mainImgEl && __extractImageUrl(mainImgEl.currentSrc || mainImgEl.getAttribute('src') || mainImgEl.getAttribute('data-src'))) ||
          null;

        var priceMetaEl = document.querySelector('meta[property="product:price:amount"], meta[property="og:price:amount"]');
        var priceEl = document.querySelector('[itemprop="price"], [class*="price" i]');
        var priceText = priceEl ? (priceEl.textContent || priceEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
        var priceValue = ldPrice || __parsePrice(priceMetaEl && priceMetaEl.content) || __parsePrice(priceText);
        if (!priceText && typeof priceValue === 'number' && priceValue > 0) {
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
      const rowSelectorsJson = JSON.stringify(def.cartRowSelectors);
      const removeSelectorsJson = JSON.stringify(def.removeButtonSelectors);
      return wrapInjectedScript(
        'clear_cart_step',
        `
        if (__isChallengePage()) {
          __post({ type: 'error', action: 'clear_cart_step', message: 'Doğrulama ekranı algılandı.' });
          return;
        }

        var RECOMMENDATION_SELECTOR = '[class*="recommend" i], [class*="carousel" i], [class*="similar" i], [class*="upsell" i], [class*="cross-sell" i]';
        function isInsideRecommendation(el) {
          return !!(el && el.closest && el.closest(RECOMMENDATION_SELECTOR));
        }

        var rowSelectors = ${rowSelectorsJson};
        var removeSelectors = ${removeSelectorsJson};
        function findRemoveButtons() {
          var rows = [];
          rowSelectors.forEach(function (rowSel) {
            try {
              Array.from(document.querySelectorAll(rowSel)).forEach(function (row) {
                if (!isInsideRecommendation(row) && rows.indexOf(row) < 0) rows.push(row);
              });
            } catch (_) {}
          });
          var btns = [];
          rows.forEach(function (row) {
            removeSelectors.forEach(function (sel) {
              try {
                Array.from(row.querySelectorAll(sel)).forEach(function (el) {
                  var btn = el.closest('button, a, [role="button"]') || el;
                  if (__isVisible(btn) && btns.indexOf(btn) < 0) btns.push(btn);
                });
              } catch (_) {}
            });
          });
          return btns;
        }

        var removeButtons = findRemoveButtons();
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
          var remaining = findRemoveButtons().length;
          __post({
            type: 'clear_cart_step',
            remainingCount: Math.max(0, remaining),
            clickedRemove: true,
            done: remaining === 0 && beforeCount <= 1
          });
        }, 900);
        `
      );
    },

    buildAddToCartScript(_item: CartItem): string {
      const addSelectorsJson = JSON.stringify(def.addToCartSelectors);
      const loginPatternJson = JSON.stringify(loginUrlRe.source);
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

        var addSelectors = ${addSelectorsJson};
        var btn = null;
        for (var a = 0; a < addSelectors.length; a++) {
          try {
            var cand = document.querySelector(addSelectors[a]);
            if (cand && __isVisible(cand)) {
              btn = cand;
              break;
            }
          } catch (_) {}
        }

        if (!btn) {
          var clickables = Array.from(document.querySelectorAll('button, a[role="button"], input[type="submit"]'));
          for (var c = 0; c < clickables.length; c++) {
            var el = clickables[c];
            if (!__isVisible(el)) continue;
            var label = __norm(el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || '');
            if (
              label.indexOf('sepete ekle') >= 0 ||
              label.indexOf('add to cart') >= 0 ||
              label.indexOf('add to basket') >= 0
            ) {
              btn = el;
              break;
            }
          }
        }

        if (!btn) {
          var bodyText = __norm((document.body && document.body.innerText) || '');
          var isOutOfStock =
            bodyText.indexOf('tükendi') >= 0 ||
            bodyText.indexOf('stokta yok') >= 0 ||
            bodyText.indexOf('şu anda mevcut değil') >= 0 ||
            bodyText.indexOf('out of stock') >= 0;
          __post({
            type: 'add_to_cart_result',
            success: false,
            message: isOutOfStock
              ? 'Ürün tükendi (stokta yok)'
              : '"Sepete Ekle" butonu bulunamadı.'
          });
          return;
        }

        if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') {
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
          var loginRe = new RegExp(${loginPatternJson}, 'i');
          if (loginRe.test(window.location.href)) {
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
        }, 1000);
        `
      );
    },

    buildCleanUiScript(): string {
      return buildHideAppPromoScript(def.id, def.promoHideSelectors);
    },
  };
}

export function createFallbackStoreAdapter(storeId: string): StoreAdapter {
  const displayName = formatFallbackDisplayName(storeId);
  const shortName = (storeId.replace(/[^a-z0-9]/gi, '').slice(0, 3) || 'MĞZ').toUpperCase();

  return {
    meta: {
      id: storeId,
      displayName,
      shortName,
      brandColor: '#111827',
      brandBg: '#F3F4F6',
      homeUrl: 'https://example.com',
      loginUrl: 'https://example.com',
      cartUrl: 'https://example.com',
      appDeepLinkUrl: 'https://example.com',
      appSchemeUrl: 'https://example.com',
    },

    isCartPageUrl(): boolean {
      return false;
    },

    isProductPageUrl(): boolean {
      return false;
    },

    isLoginOrAuthUrl(): boolean {
      return false;
    },

    buildCheckAuthScript(): string {
      return wrapInjectedScript(
        'check_auth',
        `__post({ type: 'auth_status', loggedIn: false, url: window.location.href });`
      );
    },

    buildReadCartScript(): string {
      return wrapInjectedScript(
        'read_cart',
        `__post({ type: 'cart_items', items: [], url: window.location.href });`
      );
    },

    buildReadProductScript(): string {
      return wrapInjectedScript(
        'read_product',
        `__post({ type: 'product_info', item: null, url: window.location.href });`
      );
    },

    buildClearCartStepScript(): string {
      return wrapInjectedScript(
        'clear_cart_step',
        `__post({ type: 'clear_cart_step', remainingCount: 0, clickedRemove: false, done: true });`
      );
    },

    buildAddToCartScript(_item: CartItem): string {
      return wrapInjectedScript(
        'add_to_cart',
        `__post({ type: 'add_to_cart_result', success: false, message: 'Bu mağaza yapılandırması henüz yüklenmedi.' });`
      );
    },

    buildCleanUiScript(): string {
      return buildHideAppPromoScript(storeId, []);
    },
  };
}
