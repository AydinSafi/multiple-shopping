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

export const amazonAdapter: StoreAdapter = {
  meta: {
    id: 'amazon',
    displayName: 'Amazon TR',
    shortName: 'AMZ',
    brandColor: colors.amazon,
    brandBg: colors.amazonSoft,
    homeUrl: 'https://www.amazon.com.tr',
    loginUrl:
      'https://www.amazon.com.tr/ap/signin?openid.pape.max_auth_age=0&openid.return_to=https%3A%2F%2Fwww.amazon.com.tr%2F&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.assoc_handle=trflex&openid.mode=checkid_setup&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0',
    cartUrl: 'https://www.amazon.com.tr/gp/cart/view.html',
    appDeepLinkUrl: 'https://www.amazon.com.tr/gp/cart/view.html',
    appSchemeUrl: 'com.amazon.mobile.shopping://www.amazon.com.tr/gp/cart/view.html',
  },

  isCartPageUrl(url: string): boolean {
    const host = safeHostname(url);
    if (!host.includes('amazon.com.tr')) return false;
    return /\/(?:gp\/cart\/view\.html|cart)(?:[/?#]|$)/i.test(url);
  },

  isProductPageUrl(url: string): boolean {
    const host = safeHostname(url);
    if (!host.includes('amazon.com.tr')) return false;
    return /\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(url);
  },

  isLoginOrAuthUrl(url: string): boolean {
    return /\/ap\/(?:signin|mfa|cvf)/i.test(url);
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
      var onAuthPage = /\\/ap\\/(signin|mfa|cvf)/.test(lowerUrl);
      var pwdInputs = Array.from(document.querySelectorAll('input[type="password"]'));
      var hasVisiblePasswordInput = pwdInputs.some(function (el) { return __isVisible(el); });
      if (onAuthPage || hasVisiblePasswordInput) {
        __post({ type: 'auth_status', loggedIn: false, url: url });
        return;
      }

      var navText = __norm(
        (document.querySelector('#nav-link-accountList, #nav-greeting-name, #nav-logobar-greeting, header, nav') &&
          document.querySelector('#nav-link-accountList, #nav-greeting-name, #nav-logobar-greeting, header, nav').innerText) ||
          ''
      );
      var hasSignInLink = !!document.querySelector('#nav-logobar-greeting[href*="/ap/signin"], a[data-nav-role="signin"]');
      var hasAccountSignal = /merhaba,\s*(?!giriş)/i.test(navText) || /hesabım|siparişlerim|çıkış/.test(navText);
      var loggedIn = hasAccountSignal && !hasSignInLink;
      __post({ type: 'auth_status', loggedIn: loggedIn, url: url });
      `
    );
  },

  buildReadCartScript(): string {
    const cfg = getStoreSelectorConfig('amazon');
    const cartRowQuery = JSON.stringify(cfg.cartRowSelectors.join(', '));
    return wrapInjectedScript(
      'read_cart',
      `
      var url = window.location.href;
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'read_cart', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
        return;
      }

      var RECOMMENDATION_SELECTOR = '#sc-saved-cart, #sc-rec-right, #sc-rec-bottom, [class*="recommend" i], [class*="carousel" i], [class*="similar" i]';

      function isInsideRecommendation(el) {
        return !!(el && el.closest && el.closest(RECOMMENDATION_SELECTOR));
      }

      function hasCartRowControls(row) {
        if (!row) return false;
        return !!row.querySelector('input[data-action="delete"], [data-action="delete"], select[name="quantity"], [data-a-selector="value"]');
      }

      var activeCartRoot = document.querySelector('#sc-active-cart');
      if (!activeCartRoot) {
        __post({ type: 'cart_items', items: [], url: url });
        return;
      }

      var rows = Array.from(activeCartRoot.querySelectorAll(${cartRowQuery}))
        .filter(function (row) {
          return !isInsideRecommendation(row) && hasCartRowControls(row);
        });

      var items = [];
      var seen = {};

      rows.forEach(function (row) {
        var asin = (row.getAttribute('data-asin') || '').trim().toUpperCase();
        var linkEl = row.querySelector('a[href*="/dp/"], a[href*="/gp/product/"], a.sc-product-link');
        var href = linkEl
          ? __absUrl(linkEl.getAttribute('href'))
          : (asin ? ('https://www.amazon.com.tr/dp/' + asin) : '');

        if (!asin && href) {
          var m = href.match(/\\/(?:dp|gp\\/product)\\/([A-Z0-9]{10})/i);
          if (m && m[1]) asin = m[1].toUpperCase();
        }
        if (!href) return;

        var titleEl =
          row.querySelector('.sc-product-title .a-truncate-full, .sc-product-title .a-truncate-cut, .sc-product-title, h4') ||
          linkEl;
        var title = titleEl ? (titleEl.textContent || titleEl.innerText || '').replace(/\\s+/g, ' ').trim() : '';
        var imgEl = row.querySelector('img.sc-product-image, img');
        if ((!title || title.length < 2) && imgEl && imgEl.alt) {
          title = imgEl.alt.replace(/\\s+/g, ' ').trim();
        }
        if (!title || title.length < 2) return;

        var imageUrl = imgEl ? __extractImageUrl(imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.getAttribute('data-src')) : null;

        var priceAttr = row.getAttribute('data-price');
        var priceEl = row.querySelector('.sc-product-price, .sc-badge-price-to-pay .a-offscreen, .a-price .a-offscreen');
        var priceText = priceEl ? (priceEl.textContent || priceEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
        var priceValue = __parsePrice(priceText || priceAttr);
        if (!priceText && typeof priceValue === 'number' && priceValue > 0) {
          priceText = priceValue.toFixed(2).replace('.', ',') + ' TL';
        }

        var qty = 1;
        var qtyAttr = row.getAttribute('data-quantity');
        if (qtyAttr) {
          var attrQty = parseInt(qtyAttr, 10);
          if (isFinite(attrQty) && attrQty > 0) qty = attrQty;
        } else {
          var qtyEl = row.querySelector('select[name="quantity"], input[name*="quantity"], [data-a-selector="value"], .a-dropdown-prompt');
          var rawQty = qtyEl ? (qtyEl.value || qtyEl.textContent || '') : '';
          var parsedQty = parseInt(String(rawQty).replace(/[^\\d]/g, ''), 10);
          if (isFinite(parsedQty) && parsedQty > 0) qty = parsedQty;
        }

        var merchantName = null;
        var rowText = (row.innerText || row.textContent || '').replace(/\\s+/g, ' ');
        var sellerMatch = rowText.match(/Satıcı\\s*:\\s*([^\\n|•]{2,60})/i);
        if (sellerMatch && sellerMatch[1]) {
          merchantName = sellerMatch[1].trim();
        } else if (/Amazon\\.com\\.tr/i.test(rowText)) {
          merchantName = 'Amazon.com.tr';
        }

        var itemKey = row.getAttribute('data-itemid') || asin || href;
        if (seen[itemKey]) return;
        seen[itemKey] = true;

        items.push({
          productUrl: asin ? ('https://www.amazon.com.tr/dp/' + asin) : href,
          productId: asin || null,
          merchantId: null,
          merchantName: merchantName,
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
    return wrapInjectedScript(
      'read_product',
      `
      var url = window.location.href;
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'read_product', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
        return;
      }
      var idMatch = url.match(/\\/(?:dp|gp\\/product)\\/([A-Z0-9]{10})/i);
      var productId = idMatch ? idMatch[1].toUpperCase() : null;

      var titleEl = document.querySelector('#productTitle, #title, h1');
      var title = titleEl ? (titleEl.textContent || titleEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
      if (!title) {
        var ogTitle = document.querySelector('meta[property="og:title"]');
        title = (ogTitle && ogTitle.content) || document.title;
      }
      if (title) {
        title = title.replace(/\\s*[:|-]\\s*Amazon\\.com\\.tr.*$/i, '').replace(/\\s+/g, ' ').trim();
      }

      var imgEl = document.querySelector('#landingImage, #imgBlkFront, #main-image-container img');
      var ogImg = document.querySelector('meta[property="og:image"]');
      var imageUrl =
        (imgEl && __extractImageUrl(imgEl.getAttribute('data-old-hires') || imgEl.currentSrc || imgEl.getAttribute('src'))) ||
        (ogImg && __extractImageUrl(ogImg.content)) ||
        null;

      var priceEl = document.querySelector('#corePriceDisplay_desktop_feature_div .a-price .a-offscreen, #corePrice_feature_div .a-price .a-offscreen, .a-price .a-offscreen, #priceblock_ourprice');
      var priceText = priceEl ? (priceEl.textContent || priceEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
      var priceValue = __parsePrice(priceText);
      if (!priceText && typeof priceValue === 'number' && priceValue > 0) {
        priceText = priceValue.toFixed(2).replace('.', ',') + ' TL';
      }

      __post({
        type: 'product_info',
        url: url,
        item: title ? {
          productUrl: productId ? ('https://www.amazon.com.tr/dp/' + productId) : url,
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
    const removeSelectorsJson = JSON.stringify(getStoreSelectorConfig('amazon').removeButtonSelectors);
    return wrapInjectedScript(
      'clear_cart_step',
      `
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'clear_cart_step', message: 'Doğrulama ekranı algılandı.' });
        return;
      }

      var activeCartRoot = document.querySelector('#sc-active-cart');
      if (!activeCartRoot) {
        __post({
          type: 'clear_cart_step',
          remainingCount: 0,
          clickedRemove: false,
          done: true
        });
        return;
      }

      var removeSelectors = ${removeSelectorsJson};
      function findDeleteButtons() {
        var btns = [];
        removeSelectors.forEach(function (sel) {
          Array.from(activeCartRoot.querySelectorAll(sel)).forEach(function (el) {
            if (__isVisible(el) && btns.indexOf(el) < 0) btns.push(el);
          });
        });
        return btns;
      }

      var removeButtons = findDeleteButtons();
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
        var remaining = findDeleteButtons().length;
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
    const addSelectorsJson = JSON.stringify(getStoreSelectorConfig('amazon').addToCartSelectors);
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
        var cand = document.querySelector(addSelectors[a]);
        if (cand && __isVisible(cand)) {
          btn = cand;
          break;
        }
      }

      if (!btn) {
        var oosText = __norm((document.body && document.body.innerText) || '');
        var isOutOfStock =
          oosText.indexOf('şu anda mevcut değil') >= 0 ||
          oosText.indexOf('stokta yok') >= 0 ||
          oosText.indexOf('tükendi') >= 0;
        __post({
          type: 'add_to_cart_result',
          success: false,
          message: isOutOfStock
            ? 'Ürün şu anda mevcut değil (stokta yok)'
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
        if (/\\/ap\\/signin/i.test(window.location.href)) {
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
    return buildHideAppPromoScript('amazon', getStoreSelectorConfig('amazon').promoHideSelectors);
  },
};
