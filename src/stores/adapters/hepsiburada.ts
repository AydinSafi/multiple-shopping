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
      var pwdInputs = Array.from(document.querySelectorAll('input[type="password"]'));
      var hasVisiblePasswordInput = pwdInputs.some(function (el) { return __isVisible(el); });
      if (onAuthPage || hasVisiblePasswordInput) {
        __post({ type: 'auth_status', loggedIn: false, url: url });
        return;
      }

      var headerEl = document.querySelector('header, nav');
      var headerText = __norm((headerEl && headerEl.innerText) || '');
      var hasAccountSignal =
        /hesabım|siparişlerim|çıkış/.test(headerText) ||
        !!document.querySelector(
          'a[href*="/hesabim"], a[href*="/siparislerim"], [data-test-id="account"], [class*="myAccount"]'
        );
      var hasHeaderLoginLink =
        !!(headerEl && headerEl.querySelector('a[href*="giris.hepsiburada.com"], a[href*="/uyegiris"]'));
      var hasLoginPrompt =
        (!hasAccountSignal && (/giriş yap|üye girişi/.test(headerText) || hasHeaderLoginLink));

      var onCartPage = /\\/sepetim/.test(lowerUrl);
      var hasCartSignal = false;
      if (onCartPage) {
        var bodyNorm = __norm((document.body && document.body.innerText) || '');
        var hasCartItems =
          document.querySelectorAll(
            '[class*="basket_item"], [data-test-id*="cart-item"], a[href*="-p-"], a[href*="-pm-"]'
          ).length > 0;
        var hasCartCopy =
          bodyNorm.indexOf('sepetin şu an boş') >= 0 ||
          bodyNorm.indexOf('sepetinde ürün bulunmamaktadır') >= 0 ||
          bodyNorm.indexOf('sepetinizde ürün bulunmamaktadır') >= 0 ||
          bodyNorm.indexOf('sepetinde ürün bulunmuyor') >= 0 ||
          bodyNorm.indexOf('sepetin boş') >= 0 ||
          bodyNorm.indexOf('alışverişe başla') >= 0 ||
          bodyNorm.indexOf('alışverişi tamamla') >= 0 ||
          bodyNorm.indexOf('sepeti onayla') >= 0;
        var cartHydrated = hasCartItems || hasCartCopy;
        if (!cartHydrated && !hasAccountSignal && !hasLoginPrompt) {
          return; // Still hydrating Hepsiburada checkout SPA; watchdog will retry cleanly
        }
        hasCartSignal = cartHydrated;
      }
      var loggedIn = !hasLoginPrompt && (hasAccountSignal || hasCartSignal);
      __post({ type: 'auth_status', loggedIn: loggedIn, url: url });
      `
    );
  },

  buildReadCartScript(): string {
    const cfg = getStoreSelectorConfig('hepsiburada');
    const basketApiUrl = JSON.stringify(cfg.basketItemsApiUrl ?? '');
    const cartRowQuery = JSON.stringify(cfg.cartRowSelectors.join(', '));
    return wrapInjectedScript(
      'read_cart',
      `
      var url = window.location.href;
      if (__isChallengePage()) {
        __post({ type: 'error', action: 'read_cart', message: 'Doğrulama ekranı algılandı. Lütfen önce doğrulamayı tamamlayın.' });
        return;
      }

      function readCartFromDom() {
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

        var rowImgs = Array.from(row.querySelectorAll('img'));
        var BAD_IMG_RE = /(?:kargo|cargo|delivery|truck|badge|icon|logo|campaign|hepsijet|spinner|placeholder|\\.svg(?:[?#]|$))/i;
        var imgEl =
          rowImgs.find(function (im) {
            var s = im.currentSrc || im.getAttribute('src') || im.getAttribute('data-src') || '';
            return s.indexOf('productimages.hepsiburada.net') >= 0 && !BAD_IMG_RE.test(s);
          }) ||
          rowImgs.find(function (im) {
            var s = im.currentSrc || im.getAttribute('src') || im.getAttribute('data-src') || '';
            var alt = im.getAttribute('alt') || '';
            if (!s || BAD_IMG_RE.test(s) || BAD_IMG_RE.test(alt)) return false;
            var w = im.naturalWidth || im.width || 0;
            return w === 0 || w >= 48;
          }) ||
          null;
        var rawImgCandidate = imgEl
          ? (imgEl.currentSrc ||
              imgEl.getAttribute('src') ||
              imgEl.getAttribute('data-src') ||
              (imgEl.getAttribute('srcset') ? imgEl.getAttribute('srcset').split(',')[0].trim().split(/\s+/)[0] : null))
          : null;
        var imageUrl = __extractImageUrl(rawImgCandidate);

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
      }

      var apiUrl = ${basketApiUrl};
      if (!apiUrl) {
        readCartFromDom();
        return;
      }

      fetch(apiUrl, {
        method: 'GET',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      })
        .then(function (resp) {
          if (resp.status === 204) {
            __post({ type: 'cart_items', items: [], url: url });
            return null;
          }
          if (!resp.ok) throw new Error('hb_basket_get_' + resp.status);
          return resp.json();
        })
        .then(function (json) {
          if (!json) return;
          var root = (json && json.data) ? json.data : (json && json.result ? json.result : json);
          var rawItems =
            (root && Array.isArray(root.items) && root.items) ||
            (root && Array.isArray(root.basketItemList) && root.basketItemList) ||
            (root && Array.isArray(root.itemList) && root.itemList) ||
            (root && Array.isArray(root.products) && root.products) ||
            null;
          if (!rawItems) {
            readCartFromDom();
            return;
          }
          var mapped = [];
          rawItems.forEach(function (it) {
            if (!it) return;
            var sku = it.sku || it.productSku || it.catalogName || (it.product && it.product.sku) || null;
            var listingId = it.listingId || it.listing || (it.product && it.product.listingId) || null;
            var title = (it.productName || it.name || (it.product && it.product.name) || '').toString().trim();
            if (!title) return;
            var rawHref = it.productPageUrl || it.productUrl || it.url || (sku ? ('https://www.hepsiburada.com/urun-p-' + sku) : '');
            if (!rawHref) return;
            var fullUrl = __absUrl(rawHref);
            var imgRaw =
              it.productImageUrl ||
              it.imageUrl ||
              it.image ||
              (it.product && (it.product.productImageUrl || it.product.imageUrl || it.product.image || it.product.images)) ||
              (Array.isArray(it.images) ? it.images : null);
            var img = __extractImageUrl(imgRaw);
            var rawPrice =
              (it.price && typeof it.price.amount === 'number' ? it.price.amount : null) ||
              (typeof it.price === 'number' ? it.price : null) ||
              (typeof it.unitPrice === 'number' ? it.unitPrice : null);
            var priceText =
              (it.price && it.price.text) ||
              (typeof rawPrice === 'number' && rawPrice > 0 ? rawPrice.toFixed(2).replace('.', ',') + ' TL' : null);
            var qty = Math.max(1, parseInt(String(it.quantity || 1), 10) || 1);

            var rawMerchantName = it.merchantName || (it.merchant && it.merchant.name) || null;
            mapped.push({
              productUrl: fullUrl,
              productId: sku ? String(sku).toUpperCase() : null,
              merchantId: it.merchantId ? String(it.merchantId) : null,
              merchantName: rawMerchantName ? String(rawMerchantName).trim() : null,
              listingId: listingId ? String(listingId) : null,
              variantLabel: it.variant ? String(it.variant).trim() : null,
              title: title,
              imageUrl: img,
              priceText: priceText,
              priceValue: typeof rawPrice === 'number' && rawPrice > 0 ? rawPrice : __parsePrice(priceText),
              quantity: qty
            });
          });
          if (mapped.length === 0 && rawItems.length > 0) {
            readCartFromDom();
            return;
          }
          __post({ type: 'cart_items', items: mapped, url: url });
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
        var ogImg = document.querySelector('meta[property="og:image"], meta[name="twitter:image"]');
        imageUrl = __extractImageUrl(ogImg && ogImg.content);
      }
      if (!imageUrl) {
        var galleryImg = document.querySelector(
          'img[src*="productimages.hepsiburada.net"], picture img, [class*="product-image"] img, [data-test-id*="image"] img'
        );
        if (galleryImg) {
          imageUrl = __extractImageUrl(
            galleryImg.currentSrc || galleryImg.getAttribute('src') || galleryImg.getAttribute('data-src')
          );
        }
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
    const cfg = getStoreSelectorConfig('hepsiburada');
    const deleteAllUrl = JSON.stringify(cfg.deleteItemApiBaseUrl ?? '');
    const cartRowQuery = JSON.stringify(cfg.cartRowSelectors.join(', '));
    const removeSelectorsJson = JSON.stringify(cfg.removeButtonSelectors);
    return wrapInjectedScript(
      'clear_cart_step',
      `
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
          if ((bt === 'sil' || bt === 'ürünü sil' || bt === 'evet, sil' || bt === 'kaldır') && __isVisible(modalButtons[i])) {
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

      var apiDeleteAllUrl = ${deleteAllUrl};
      if (!apiDeleteAllUrl) {
        clearCartViaDom();
        return;
      }

      fetch(apiDeleteAllUrl, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      })
        .then(function (resp) {
          if (resp.status === 200 || resp.status === 204) {
            __post({
              type: 'clear_cart_step',
              remainingCount: 0,
              clickedRemove: true,
              done: true
            });
          } else {
            clearCartViaDom();
          }
        })
        .catch(function () {
          clearCartViaDom();
        });
      `
    );
  },

  buildAddToCartScript(item: CartItem): string {
    const variantTarget = JSON.stringify((item.variantLabel ?? '').trim());
    const expectedMerchantId = JSON.stringify((item.merchantId ?? '').trim());
    const expectedMerchantName = JSON.stringify((item.merchantName ?? '').trim());
    const allowDifferentMerchant = JSON.stringify(Boolean(item.allowDifferentMerchant));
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

      var expectedMerchantId = ${expectedMerchantId};
      var expectedMerchantName = ${expectedMerchantName};
      var allowDifferentMerchant = ${allowDifferentMerchant};
      if (!allowDifferentMerchant && (expectedMerchantId || expectedMerchantName)) {
        var normExpectedId = __norm(expectedMerchantId);
        var normExpectedName = __norm(expectedMerchantName);
        var pageMerchantMatch = window.location.href.match(/[?&]magaza=([^&]+)/i);
        var pageMagaza = '';
        if (pageMerchantMatch && pageMerchantMatch[1]) {
          try {
            pageMagaza = __norm(decodeURIComponent(pageMerchantMatch[1].replace(/\\+/g, ' ')));
          } catch (_) {
            pageMagaza = __norm(pageMerchantMatch[1]);
          }
        }
        var sellerEl = document.querySelector('[data-test-id="merchant-name"], [class*="merchantName"], [class*="seller-name"]');
        var domSellerName = sellerEl ? __norm(sellerEl.innerText) : '';

        var urlMerchantMismatch =
          !!pageMagaza &&
          ((normExpectedName && pageMagaza !== normExpectedName && (!normExpectedId || pageMagaza !== normExpectedId)) ||
            (!normExpectedName && normExpectedId && pageMagaza !== normExpectedId));
        var domMerchantMismatch =
          !!domSellerName &&
          !!normExpectedName &&
          domSellerName !== normExpectedName;

        if (urlMerchantMismatch || domMerchantMismatch) {
          __post({
            type: 'add_to_cart_result',
            success: false,
            message: 'Sayfadaki satıcı kayıtlı satıcıdan farklı. Farklı satıcı izni kapalı.'
          });
          return;
        }
      }

      var seedVariant = ${variantTarget};
      var desiredVariant = __norm(seedVariant);
      if (desiredVariant) {
        var variantEls = Array.from(document.querySelectorAll('[data-test-id*="variant"], button[class*="variant"], label[class*="variant"]'));
        var variantResult = __matchVariantElements(
          variantEls,
          desiredVariant,
          function (el) { return el.innerText; },
          function (el) { return el.getAttribute('aria-checked') === 'true' || /selected|active/.test(el.className || ''); },
          function (el) { return el.disabled || el.getAttribute('aria-disabled') === 'true' || /disabled|out-of-stock|unavailable/.test(el.className || ''); }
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

          var pageImg = null;
          var ogImgEl = document.querySelector('meta[property="og:image"], meta[name="twitter:image"]');
          pageImg = __extractImageUrl(ogImgEl && ogImgEl.content);
          if (!pageImg) {
            var galImg = document.querySelector(
              'img[src*="productimages.hepsiburada.net"], picture img, [class*="product-image"] img'
            );
            if (galImg) {
              pageImg = __extractImageUrl(
                galImg.currentSrc || galImg.getAttribute('src') || galImg.getAttribute('data-src')
              );
            }
          }
          var pagePriceEl = document.querySelector('[data-test-id="price-current-price"], [data-test-id="default-price"], [itemprop="price"]');
          var pagePriceText = pagePriceEl ? (pagePriceEl.innerText || pagePriceEl.getAttribute('content') || '').trim() : null;
          var pagePriceVal = __parsePrice(pagePriceText);

          __post({
            type: 'add_to_cart_result',
            success: true,
            message: 'Sepete eklendi',
            enrichedItem: (pageImg || pagePriceVal) ? {
              imageUrl: pageImg || undefined,
              priceValue: pagePriceVal || undefined,
              priceText: pagePriceVal ? (pagePriceText || (pagePriceVal.toFixed(2).replace('.', ',') + ' TL')) : undefined
            } : undefined
          });
        }, 900);
      }, 350);
      `
    );
  },

  buildFastAddToCartScript(item: CartItem): string {
    const cfg = getStoreSelectorConfig('hepsiburada');
    const addApiUrl = JSON.stringify(cfg.addItemApiUrl ?? '');
    const seedJson = JSON.stringify({
      sku: item.productId ?? null,
      productUrl: item.productUrl,
      listingId: item.listingId ?? null,
      imageUrl: item.imageUrl ?? '',
      title: item.title,
      quantity: Math.max(1, item.quantity || 1),
    });

    return wrapInjectedScript(
      'fast_add_to_cart',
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

      var addUrl = ${addApiUrl};
      var seed = ${seedJson};
      var sku = seed.sku;
      if (!sku && seed.productUrl) {
        var m = seed.productUrl.match(/-(?:p|pm)-([A-Za-z0-9]+)/i);
        if (m) sku = m[1].toUpperCase();
      }
      if (!addUrl || !sku || !seed.listingId) {
        __post({ type: 'fast_add_fallback', reason: 'missing_hb_sku_or_listing' });
        return;
      }

      var qty = Math.max(1, parseInt(String(seed.quantity || 1), 10) || 1);
      var body = {
        product: {
          metadata: {
            sku: String(sku),
            listingId: String(seed.listingId),
            imageUrl: seed.imageUrl || '',
            name: seed.title || ''
          },
          quantity: qty,
          origin: 'SfProductDetail'
        }
      };

      fetch(addUrl, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(body)
      })
        .then(function (resp) {
          if (resp.status === 401) {
            __post({ type: 'fast_add_fallback', reason: 'hb_put_401' });
            return null;
          }
          if (!resp.ok) throw new Error('hb_put_' + resp.status);
          return resp.json();
        })
        .then(function (json) {
          if (!json) return;
          if (json.success === true) {
            __post({
              type: 'add_to_cart_result',
              success: true,
              addedAllQuantity: true,
              message: 'Hızlı aktarımla sepete eklendi (' + qty + ' adet)'
            });
            return;
          }
          var msg = __norm(json.userFriendlyMessage || '');
          if (msg.indexOf('stok') >= 0 || msg.indexOf('tükendi') >= 0 || msg.indexOf('temin') >= 0) {
            __post({
              type: 'add_to_cart_result',
              success: false,
              message: 'Ürün tükenmiş (stokta yok)'
            });
            return;
          }
          __post({ type: 'fast_add_fallback', reason: 'hb_put_unsuccessful' });
        })
        .catch(function (err) {
          __post({
            type: 'fast_add_fallback',
            reason: (err && err.message) ? String(err.message) : 'hb_put_network_error'
          });
        });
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
