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

export const hepsiburadaAdapter: StoreAdapter = {
  meta: {
    id: 'hepsiburada',
    displayName: 'Hepsiburada',
    shortName: 'HB',
    brandColor: colors.hepsiburada,
    brandBg: colors.hepsiburadaSoft,
    homeUrl: 'https://www.hepsiburada.com',
    loginUrl: 'https://giris.hepsiburada.com',
    cartUrl: 'https://checkout.hepsiburada.com/sepetim',
    appDeepLinkUrl: 'https://checkout.hepsiburada.com/sepetim',
    appSchemeUrl: 'hepsiburada://cart',
  },

  isCartPageUrl(url: string): boolean {
    const host = safeHostname(url);
    if (!host.includes('hepsiburada.com')) return false;
    return /\/sepetim(?:[/?#]|$)/i.test(url);
  },

  isProductPageUrl(url: string): boolean {
    const host = safeHostname(url);
    if (!host.includes('hepsiburada.com')) return false;
    return /-(?:p|pm)-[a-z0-9]+/i.test(url);
  },

  isLoginOrAuthUrl(url: string): boolean {
    const lower = url.toLowerCase();
    return lower.includes('giris.hepsiburada.com') || /\/(?:giris|login|uyegiris)/i.test(lower);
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
      var onAuthPage = lowerUrl.indexOf('giris.hepsiburada.com') >= 0 || /\\/(giris|login|uyegiris)/.test(lowerUrl);
      var hasPasswordInput = !!document.querySelector('input[type="password"]');
      if (onAuthPage || hasPasswordInput) {
        __post({ type: 'auth_status', loggedIn: false, url: url });
        return;
      }

      var headerText = __norm((document.querySelector('header, nav') && document.querySelector('header, nav').innerText) || '');
      var hasLoginPrompt = /giriş yap/.test(headerText) && !/hesabım|çıkış/.test(headerText);
      var onCart = /\\/sepetim/.test(lowerUrl);
      var loggedIn = !hasLoginPrompt || onCart;
      if (/hesabım|siparişlerim|çıkış/.test(headerText)) {
        loggedIn = true;
      }
      __post({ type: 'auth_status', loggedIn: loggedIn, url: url });
      `
    );
  },

  buildReadCartScript(): string {
    const cartRowQuery = JSON.stringify(getStoreSelectorConfig('hepsiburada').cartRowSelectors.join(', '));
    return wrapInjectedScript(
      'read_cart',
      `
      var url = window.location.href;
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'read_cart', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
        return;
      }
      var items = [];
      var seen = {};
      var RECOMMENDATION_SELECTOR = '[class*="recommend" i], [class*="slider" i], [class*="carousel" i], [class*="widget" i], [class*="similar" i], [class*="cross-sell" i], [data-test-id*="recommend" i]';
      function isInsideRecommendation(el) {
        return !!(el && el.closest && el.closest(RECOMMENDATION_SELECTOR));
      }
      function hasCartRowControls(row) {
        if (!row) return false;
        return !!row.querySelector('input[name="quantity"], input[type="number"], [aria-label*="Sil" i], [data-test-id*="delete"], [class*="delete_product"]');
      }

      var containers = Array.from(document.querySelectorAll(${cartRowQuery}))
        .filter(function (row) { return !isInsideRecommendation(row); });
      if (containers.length === 0) {
        var links = Array.from(document.querySelectorAll('a[href*="-p-"], a[href*="-pm-"]'))
          .filter(function (a) { return !isInsideRecommendation(a); });
        links.forEach(function (a) {
          var row = a.closest('li, article, section, [class*="product_item"], [class*="item"]') || a.parentElement;
          if (row && !isInsideRecommendation(row) && hasCartRowControls(row) && containers.indexOf(row) < 0) {
            containers.push(row);
          }
        });
      }

      containers.forEach(function (row) {
        var linkEl = row.querySelector('a[href*="-p-"], a[href*="-pm-"]');
        if (!linkEl) return;
        var href = __absUrl(linkEl.getAttribute('href'));
        var idMatch = href.match(/-(?:p|pm)-([A-Za-z0-9]+)/i);
        var productId = idMatch ? idMatch[1].toUpperCase() : null;
        var merchantMatch = href.match(/[?&]magaza=([^&]+)/i);
        var merchantId = merchantMatch ? decodeURIComponent(merchantMatch[1]) : null;

        var titleEl = row.querySelector('[class*="product_name"] a, [class*="product_name"], [data-test-id="product-name"]') || linkEl;
        var title = (titleEl.innerText || titleEl.getAttribute('title') || '').replace(/\\s+/g, ' ').trim();
        if (!title || title.length < 2) return;

        var imgEl = row.querySelector('img');
        var imageUrl = imgEl ? (imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.getAttribute('data-src')) : null;
        if (imageUrl && imageUrl.indexOf('data:') === 0) imageUrl = null;

        var priceEl = row.querySelector('[class*="price_"], [data-test-id*="price"], [class*="product_price"]');
        var priceText = priceEl ? (priceEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
        if (priceText && !/\\d/.test(priceText)) priceText = null;
        var priceValue = __parsePrice(priceText);

        var qtyInput = row.querySelector('input[name="quantity"], input[type="number"], input[aria-label*="Adet"]');
        var qty = 1;
        if (qtyInput && qtyInput.value) {
          var parsedQty = parseInt(qtyInput.value, 10);
          if (isFinite(parsedQty) && parsedQty > 0) qty = parsedQty;
        }

        var variantEl = row.querySelector('[class*="variant"], [class*="property"], [class*="option"]');
        var variantLabel = variantEl ? (variantEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
        if (variantLabel && variantLabel.length > 40) variantLabel = null;

        var key = (productId || href) + '|' + (variantLabel || '');
        if (seen[key]) return;
        seen[key] = true;

        items.push({
          productUrl: href,
          productId: productId,
          merchantId: merchantId,
          variantLabel: variantLabel,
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
    return wrapInjectedScript(
      'read_product',
      `
      var url = window.location.href;
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'read_product', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
        return;
      }
      var idMatch = url.match(/-(?:p|pm)-([A-Za-z0-9]+)/i);
      var productId = idMatch ? idMatch[1].toUpperCase() : null;
      var merchantMatch = url.match(/[?&]magaza=([^&]+)/i);
      var merchantId = merchantMatch ? decodeURIComponent(merchantMatch[1]) : null;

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
        var h1 = document.querySelector('h1[data-test-id="title"], #product-name, h1');
        var ogTitle = document.querySelector('meta[property="og:title"]');
        title = (h1 && h1.innerText && h1.innerText.trim()) || (ogTitle && ogTitle.content) || document.title;
      }
      if (title) {
        title = title.replace(/\\s*[-|]\\s*Hepsiburada.*$/i, '').replace(/\\s+/g, ' ').trim();
      }
      if (!imageUrl) {
        var ogImg = document.querySelector('meta[property="og:image"]');
        imageUrl = (ogImg && ogImg.content) || null;
      }
      if (!priceValue) {
        var priceEl = document.querySelector('[data-test-id="price-current-price"], [data-test-id="default-price"], [itemprop="price"]');
        priceText = priceEl ? (priceEl.innerText || priceEl.getAttribute('content') || '').trim() : null;
        priceValue = __parsePrice(priceText);
      } else {
        priceText = priceValue.toFixed(2).replace('.', ',') + ' TL';
      }

      var variantEl = document.querySelector('[data-test-id*="variant"][aria-checked="true"], [class*="variant"][class*="selected"]');
      var variantLabel = variantEl ? (variantEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;

      __post({
        type: 'product_info',
        url: url,
        item: title ? {
          productUrl: url,
          productId: productId,
          merchantId: merchantId,
          variantLabel: variantLabel,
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
    const removeSelectorsJson = JSON.stringify(
      getStoreSelectorConfig('hepsiburada').removeButtonSelectors
    );
    return wrapInjectedScript(
      'clear_cart_step',
      `
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'clear_cart_step', message: 'Doğrulama ekranı algılandı.' });
        return;
      }
      var removeSelectors = ${removeSelectorsJson};
      var removeButtons = [];
      removeSelectors.forEach(function (sel) {
        Array.from(document.querySelectorAll(sel)).forEach(function (el) {
          var btn = el.closest('button, a, [role="button"]') || el;
          if (__isVisible(btn) && removeButtons.indexOf(btn) < 0) removeButtons.push(btn);
        });
      });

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
          if ((bt === 'sil' || bt === 'ürünü sil' || bt === 'evet, sil' || bt === 'kaldır') && __isVisible(modalButtons[i])) {
            modalButtons[i].click();
            break;
          }
        }
        setTimeout(function () {
          var remaining = 0;
          removeSelectors.forEach(function (sel) {
            var count = Array.from(document.querySelectorAll(sel)).filter(function (el) {
              return __isVisible(el.closest('button, a, [role="button"]') || el);
            }).length;
            if (count > remaining) remaining = count;
          });
          __post({
            type: 'clear_cart_step',
            remainingCount: Math.max(0, remaining),
            clickedRemove: true,
            done: remaining === 0 && beforeCount <= 1
          });
        }, 700);
      }, 450);
      `
    );
  },

  buildAddToCartScript(item: CartItem): string {
    const variantTarget = JSON.stringify((item.variantLabel ?? '').trim());
    const addSelectorsJson = JSON.stringify(
      getStoreSelectorConfig('hepsiburada').addToCartSelectors
    );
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

      var desiredVariant = __norm(${variantTarget});
      if (desiredVariant) {
        var variantEls = Array.from(document.querySelectorAll('[data-test-id*="variant"], button[class*="variant"], label[class*="variant"]'));
        for (var v = 0; v < variantEls.length; v++) {
          var vText = __norm(variantEls[v].innerText);
          var isSelected = variantEls[v].getAttribute('aria-checked') === 'true' || /selected|active/.test(variantEls[v].className || '');
          if (vText && (vText === desiredVariant || desiredVariant.indexOf(vText) >= 0) && !isSelected) {
            variantEls[v].click();
            break;
          }
        }
      }

      setTimeout(function () {
        var addSelectors = ${addSelectorsJson};
        var btn = null;
        for (var a = 0; a < addSelectors.length; a++) {
          var cand = document.querySelector(addSelectors[a]);
          if (cand) {
            btn = cand;
            break;
          }
        }

        if (!btn) {
          var allButtons = Array.from(document.querySelectorAll('button, [role="button"]'));
          for (var i = 0; i < allButtons.length; i++) {
            var label = __norm(allButtons[i].innerText);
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
            oosText.indexOf('gelince haber ver') >= 0 ||
            oosText.indexOf('temin edilememektedir') >= 0;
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
            message: 'Lütfen beden / seçenek belirleyip "Sepete Ekle"ye basın, ardından Devam Et deyin.'
          });
          return;
        }

        btn.click();

        setTimeout(function () {
          var bodyText = __norm((document.body && document.body.innerText) || '');
          var hasVariantWarning =
            bodyText.indexOf('lütfen seçim yapın') >= 0 ||
            bodyText.indexOf('beden seçiniz') >= 0 ||
            bodyText.indexOf('varyant seçin') >= 0;

          if (hasVariantWarning) {
            __post({
              type: 'add_to_cart_result',
              success: false,
              needsVariantSelection: true,
              message: 'Bu ürün için beden/seçenek seçmeniz gerekiyor. Sayfada seçip sepete ekledikten sonra Devam Et deyin.'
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

  buildCleanUiScript(): string {
    return buildHideAppPromoScript(
      'hepsiburada',
      getStoreSelectorConfig('hepsiburada').promoHideSelectors
    );
  },
};
