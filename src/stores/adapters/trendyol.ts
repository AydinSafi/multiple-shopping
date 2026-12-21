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

interface TrendyolFamilyOptions {
  id: 'trendyol' | 'trendyolmilla';
  displayName: string;
  shortName: string;
  brandColor: string;
  brandBg: string;
  domain: string;
  homeUrl: string;
  loginUrl: string;
  cartUrl: string;
  appDeepLinkUrl: string;
  appSchemeUrl: string;
  channelId: number;
}

function createTrendyolFamilyAdapter(options: TrendyolFamilyOptions): StoreAdapter {
  const { id, domain, channelId } = options;
  const matchesDomain = (url: string): boolean => {
    const host = safeHostname(url);
    return host === domain || host.endsWith(`.${domain}`);
  };

  return {
    meta: {
      id,
      displayName: options.displayName,
      shortName: options.shortName,
      brandColor: options.brandColor,
      brandBg: options.brandBg,
      homeUrl: options.homeUrl,
      loginUrl: options.loginUrl,
      cartUrl: options.cartUrl,
      appDeepLinkUrl: options.appDeepLinkUrl,
      appSchemeUrl: options.appSchemeUrl,
    },

    isCartPageUrl(url: string): boolean {
      if (!matchesDomain(url)) return false;
      return /\/sepet(?:im)?(?:[/?#]|$)/i.test(url);
    },

    isProductPageUrl(url: string): boolean {
      if (!matchesDomain(url)) return false;
      return /-p-\d+/i.test(url);
    },

  isLoginOrAuthUrl(url: string): boolean {
    return /\/(?:giris|login|uye-ol|hesabim\/giris)/i.test(url);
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
      var onAuthPage = /\\/(giris|login|uye-ol)/.test(lowerUrl);
      var pwdInputs = Array.from(document.querySelectorAll('input[type="password"]'));
      var hasVisiblePasswordInput = pwdInputs.some(function (el) { return __isVisible(el); });
      if (onAuthPage || hasVisiblePasswordInput) {
        __post({ type: 'auth_status', loggedIn: false, url: url });
        return;
      }

      var onCartPage = /\\/sepet/.test(lowerUrl);
      var hasCartSignal = false;
      if (onCartPage) {
        var bodyNorm = __norm((document.body && document.body.innerText) || '');
        var cartHydrated =
          document.querySelectorAll('a[href*="-p-"], .product-details-container, [class*="pb-basket-item"]').length > 0 ||
          bodyNorm.indexOf('sepetinde ürün bulunmamaktadır') >= 0 ||
          bodyNorm.indexOf('sepetinizde ürün bulunmamaktadır') >= 0 ||
          bodyNorm.indexOf('sepetin boş') >= 0 ||
          bodyNorm.indexOf('alışverişe başla') >= 0;
        if (!cartHydrated) {
          return; // Still hydrating Trendyol's spinner; watchdog will retry cleanly
        }
        hasCartSignal = true;
      }
      var headerText = __norm((document.querySelector('header, nav') && document.querySelector('header, nav').innerText) || '');
      var hasAccountSignal =
        /hesabım|siparişlerim|çıkış/.test(headerText) ||
        !!document.querySelector('a[href*="/hesabim"], a[href*="/siparislerim"]');
      var hasLoginPrompt = /giriş yap/.test(headerText) && !hasAccountSignal;
      var loggedIn = !hasLoginPrompt && (hasAccountSignal || hasCartSignal);
      __post({ type: 'auth_status', loggedIn: loggedIn, url: url });
      `
    );
  },

  buildReadCartScript(): string {
    const cfg = getStoreSelectorConfig(id);
    const basketApiUrl = JSON.stringify(cfg.basketItemsApiUrl ?? '');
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

      var RECOMMENDATION_SELECTOR = '[class*="recommend" i], [class*="slider" i], [class*="carousel" i], [class*="widget" i], [class*="similar" i], [class*="cross-sell" i], [class*="upsell" i], [data-testid*="recommend" i], [data-testid*="carousel" i]';

      function isInsideRecommendation(el) {
        return !!(el && el.closest && el.closest(RECOMMENDATION_SELECTOR));
      }

      function hasCartRowControls(row) {
        if (!row) return false;
        return !!(
          row.matches('.product-details-container, [class*="pb-basket-item"], [data-testid*="basket-item"]') ||
          row.querySelector(
            'a.product-details-name, button.compact-mweb-quantity-picker, [data-testid="quantity-selector"], input[type="number"], input[class*="counter-content"], input[type="checkbox"], [aria-label*="Sil" i], [class*="trash" i], [class*="delete" i]'
          )
        );
      }

      // Find the smallest ancestor around a product link that also contains its price/image/quantity
      function findCartRow(linkEl) {
        var node = linkEl.parentElement;
        var depth = 0;
        while (node && node !== document.body && depth < 10) {
          var hasPrice = !!node.querySelector('[class*="basket-product-price"], [class*="pb-basket-item-price"], [class*="price-text"]');
          var hasImg = !!node.querySelector('img.product-img, img');
          var linkCount = node.querySelectorAll('a[href*="-p-"]').length;
          if (hasPrice && hasImg && linkCount <= 2) return node;
          node = node.parentElement;
          depth++;
        }
        return linkEl.closest('.product-details-container, [class*="pb-basket-item"], [class*="basket-item"], [data-testid*="basket-item"], section, article, li') || linkEl.parentElement;
      }

      var containers = Array.from(document.querySelectorAll('[class*="pb-basket-item"], [data-testid*="basket-item"]'))
        .filter(function (row) { return !isInsideRecommendation(row); });

      if (containers.length === 0) {
        // Mobile Trendyol (/sepetim) strictly uses a.product-details-name[href*="-p-"] for actual cart items
        var strictLinks = Array.from(document.querySelectorAll('a.product-details-name[href*="-p-"]'))
          .filter(function (a) { return !isInsideRecommendation(a); });
        strictLinks.forEach(function (a) {
          var row = findCartRow(a);
          if (row && !isInsideRecommendation(row) && containers.indexOf(row) < 0) containers.push(row);
        });
      }

      if (containers.length === 0) {
        // Last-resort fallback: generic product links ONLY if outside recommendation sections AND inside a row with cart controls
        var fallbackLinks = Array.from(document.querySelectorAll('a[href*="-p-"]'))
          .filter(function (a) { return !isInsideRecommendation(a); });
        fallbackLinks.forEach(function (a) {
          var row = findCartRow(a);
          if (row && !isInsideRecommendation(row) && hasCartRowControls(row) && containers.indexOf(row) < 0) {
            containers.push(row);
          }
        });
      }

      containers.forEach(function (row) {
        var linkEl = row.querySelector('a.product-details-name[href*="-p-"], a[href*="-p-"]');
        if (!linkEl) return;
        var href = __absUrl(linkEl.getAttribute('href'));
        var idMatch = href.match(/-p-(\\d+)/i);
        var productId = idMatch ? idMatch[1] : null;
        var merchantMatch = href.match(/[?&]merchantId=(\\d+)/i);
        var merchantId = merchantMatch ? merchantMatch[1] : null;
        var boutiqueMatch = href.match(/[?&]boutiqueId=(\\d+)/i);
        var campaignId = boutiqueMatch ? parseInt(boutiqueMatch[1], 10) : null;

        var brandEl = row.querySelector('.product-brand-name, [class*="brand-name"]');
        var nameEl = row.querySelector('.product-name, [class*="product-name"]');
        var title = '';
        if (brandEl && nameEl) {
          title = ((brandEl.innerText || '') + ' ' + (nameEl.innerText || '')).replace(/\\s+/g, ' ').trim();
        } else {
          var titleEl = row.querySelector('[class*="pb-item"], a.product-details-name, [class*="title"], p[title]') || linkEl;
          title = ((titleEl.getAttribute && titleEl.getAttribute('title')) || (titleEl.innerText || '')).replace(/\\s+/g, ' ').trim();
        }

        var imgEl = row.querySelector('img.product-img, img');
        if ((!title || title.length < 2) && imgEl && imgEl.alt) {
          title = imgEl.alt.replace(/\\s+/g, ' ').trim();
        }
        if (!title || title.length < 2) return;

        var imageUrl = imgEl ? __extractImageUrl(imgEl.currentSrc || imgEl.getAttribute('src') || imgEl.getAttribute('data-src')) : null;

        var priceEl =
          row.querySelector('.basket-product-price-text') ||
          row.querySelector('.pb-basket-item-price') ||
          row.querySelector('[class*="pb-basket-item-price"], [class*="basket-product-price"], [class*="discounted"], [class*="price"]');
        var priceText = priceEl ? (priceEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
        if (priceText) {
          var tlMatch = priceText.match(/\\d[\\d.,]*\\s*(?:TL|₺)/i);
          if (tlMatch) priceText = tlMatch[0].trim();
          else if (!/\\d/.test(priceText)) priceText = null;
        }
        var priceValue = __parsePrice(priceText);

        var qty = 1;
        var qtyBtn = row.querySelector('button.compact-mweb-quantity-picker, [data-testid="quantity-selector"] button, [aria-label*="Ürün adedi"]');
        var qtyInput = row.querySelector('input[type="number"], input[class*="counter-content"], input[aria-label*="Adet"]');
        if (qtyInput && qtyInput.value) {
          var parsedInputQty = parseInt(qtyInput.value, 10);
          if (isFinite(parsedInputQty) && parsedInputQty > 0) qty = parsedInputQty;
        } else if (qtyBtn && qtyBtn.innerText) {
          var qtyMatch = qtyBtn.innerText.match(/(\\d+)/);
          if (qtyMatch) {
            var parsedBtnQty = parseInt(qtyMatch[1], 10);
            if (isFinite(parsedBtnQty) && parsedBtnQty > 0) qty = parsedBtnQty;
          }
        }

        var variantEl = row.querySelector('[class*="size"], [class*="variant"], [class*="option"]');
        var variantLabel = variantEl ? (variantEl.innerText || '').replace(/\\s+/g, ' ').trim() : null;
        if (variantLabel && variantLabel.length > 40) variantLabel = null;

        var key = (productId || href) + '|' + (variantLabel || '');
        if (seen[key]) return;
        seen[key] = true;

        items.push({
          productUrl: href,
          productId: productId,
          merchantId: merchantId,
          campaignId: isFinite(campaignId) ? campaignId : null,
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
        headers: {
          'Content-Type': 'application/json',
          'x-web-req-source': 'SfIntCheckoutGateway'
        }
      })
        .then(function (resp) {
          if (!resp.ok) throw new Error('basket_get_' + resp.status);
          return resp.json();
        })
        .then(function (json) {
          var rawItems = json && json.data && Array.isArray(json.data.items) ? json.data.items : null;
          if (!rawItems) {
            readCartFromDom();
            return;
          }
          var mapped = [];
          rawItems.forEach(function (it) {
            if (!it || !it.productContentId) return;
            var brandName = (it.brand && it.brand.name) ? String(it.brand.name).trim() : '';
            var prodName = it.name ? String(it.name).trim() : '';
            var fullTitle = (brandName && prodName.toLowerCase().indexOf(brandName.toLowerCase()) !== 0)
              ? (brandName + ' ' + prodName).trim()
              : (prodName || brandName);
            if (!fullTitle) return;

            var relUrl = it.productUrl ? String(it.productUrl) : ('/urun-p-' + it.productContentId);
            var fullUrl = __absUrl(relUrl);
            var variantParts = Array.isArray(it.variantAttributes)
              ? it.variantAttributes.map(function (va) { return va && va.value ? String(va.value).trim() : ''; }).filter(Boolean)
              : [];
            var variantLabel = variantParts.length > 0 ? variantParts.join(' / ') : null;
            var mainPrice = it.price && (it.price.mainPrice || it.price.unitPrice);
            var priceText = mainPrice && mainPrice.withCurrency ? String(mainPrice.withCurrency) : null;
            var priceValue = mainPrice && typeof mainPrice.rawPrice === 'number' ? mainPrice.rawPrice : __parsePrice(priceText);
            var img = Array.isArray(it.images) && it.images.length > 0 ? __extractImageUrl(it.images[0]) : null;
            var qty = Math.max(1, parseInt(String(it.quantity || 1), 10) || 1);

            mapped.push({
              productUrl: fullUrl,
              productId: String(it.productContentId),
              merchantId: (it.merchant && it.merchant.id) ? String(it.merchant.id) : null,
              merchantName: (it.merchant && it.merchant.name) ? String(it.merchant.name).trim() : null,
              listingId: it.listingId ? String(it.listingId) : null,
              campaignId: (it.campaign && typeof it.campaign.id === 'number') ? it.campaign.id : null,
              variantLabel: variantLabel,
              title: fullTitle,
              imageUrl: img,
              priceText: priceText,
              priceValue: priceValue,
              quantity: qty
            });
          });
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
      var idMatch = url.match(/-p-(\\d+)/i);
      var productId = idMatch ? idMatch[1] : null;
      var merchantMatch = url.match(/[?&]merchantId=(\\d+)/i);
      var merchantId = merchantMatch ? merchantMatch[1] : null;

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
        var h1 = document.querySelector('h1.pr-new-br, h1[data-testid="product-title"], h1');
        var ogTitle = document.querySelector('meta[property="og:title"]');
        title = (h1 && h1.innerText && h1.innerText.trim()) || (ogTitle && ogTitle.content) || document.title;
      }
      if (title) {
        title = title.replace(/\\s*[-|]\\s*(?:TrendyolMilla|Trendyol).*$/i, '').replace(/\\s+/g, ' ').trim();
      }
      if (!imageUrl) {
        var ogImg = document.querySelector('meta[property="og:image"]');
        imageUrl = (ogImg && ogImg.content) || null;
      }
      if (!priceValue) {
        var priceEl = document.querySelector('[data-testid="price-current-price"], .prc-dsc, [class*="price-current"]');
        priceText = priceEl ? (priceEl.innerText || '').trim() : null;
        priceValue = __parsePrice(priceText);
      } else {
        priceText = priceValue.toFixed(2).replace('.', ',') + ' TL';
      }

      var variantEl = document.querySelector('.sp-itm.selected, [class*="size-variant"][class*="selected"], [data-testid*="variant"][aria-pressed="true"]');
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
    const cfg = getStoreSelectorConfig(id);
    const basketApiUrl = JSON.stringify(cfg.basketItemsApiUrl ?? '');
    const deleteApiBaseUrl = JSON.stringify((cfg.deleteItemApiBaseUrl ?? '').replace(/\/+$/, ''));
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
      if (!/\\/sepet/i.test(window.location.href)) {
        __post({ type: 'clear_cart_step', remainingCount: 0, clickedRemove: false, done: true });
        return;
      }
      var FORBIDDEN_CLICK = /giriş|giris|login|favori|favorite|beğen|begen|heart|onayla|checkout|üye ol|uye ol|hemen al|şifre/i;
      function __isSafeRemoveTarget(el) {
        if (!el || !__isVisible(el)) return false;
        var txt = __norm(el.innerText || '');
        var aria = __norm((el.getAttribute && el.getAttribute('aria-label')) || '');
        var href = (el.getAttribute && el.getAttribute('href')) || '';
        var cls = ((el.getAttribute && el.getAttribute('class')) || '').toString();
        var combined = txt + ' ' + aria + ' ' + href + ' ' + cls;
        if (FORBIDDEN_CLICK.test(combined)) return false;
        return true;
      }

      // Scope strictly inside cart product rows so we NEVER click header/login/promo buttons
      var cartRowQuery = ${cartRowQuery};
      var cartRowRoots = Array.from(document.querySelectorAll(cartRowQuery));
      var removeSelectors = ${removeSelectorsJson};
      var removeButtons = [];
      cartRowRoots.forEach(function (row) {
        removeSelectors.forEach(function (sel) {
          Array.from(row.querySelectorAll(sel)).forEach(function (el) {
            var btn = el.closest('button, [role="button"]') || el;
            if (__isSafeRemoveTarget(btn) && removeButtons.indexOf(btn) < 0) removeButtons.push(btn);
          });
        });
      });

      if (removeButtons.length === 0) {
        // Mobile Trendyol (/sepetim) may render the trash icon as a clickable svg/i
        // in the top-right corner of the product details card.
        cartRowRoots.forEach(function (row) {
          Array.from(row.querySelectorAll('button, [role="button"], i, svg')).forEach(function (el) {
            var cls = (el.getAttribute && (el.getAttribute('class') || '')) || '';
            var aria = __norm((el.getAttribute && el.getAttribute('aria-label')) || '');
            var txt = __norm(el.innerText || '');
            var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
            var isTopRightIcon = rect && rect.left > window.innerWidth * 0.78 && rect.width <= 48 && rect.height <= 48 && (el.tagName.toLowerCase() === 'svg' || el.tagName.toLowerCase() === 'i' || el.tagName.toLowerCase() === 'button');
            if (
              txt === 'sil' ||
              aria.indexOf('sil') >= 0 ||
              /trash|delete|remove/i.test(cls) ||
              isTopRightIcon
            ) {
              var targetEl = el.closest('button, [role="button"]') || el;
              if (__isSafeRemoveTarget(targetEl) && removeButtons.indexOf(targetEl) < 0) {
                removeButtons.push(targetEl);
              }
            }
          });
        });
      }

      if (removeButtons.length === 0) {
        __post({
          type: 'clear_cart_step',
          remainingCount: 0,
          clickedRemove: false,
          done: true
        });
        return;
      }

      var target = removeButtons[0];
      var beforeCount = removeButtons.length;
      target.click();

      setTimeout(function () {
        // Confirm removal dialog ONLY on pure "sil" / "evet, sil" / "kaldır" / "ürünü sil"
        // (NEVER click "Sil ve Favorilere Ekle" or login buttons!)
        var modalButtons = Array.from(document.querySelectorAll('.ty-modal button, [role="dialog"] button, [class*="modal"] button'));
        for (var i = 0; i < modalButtons.length; i++) {
          var bt = __norm(modalButtons[i].innerText);
          if (bt.indexOf('favori') >= 0 || FORBIDDEN_CLICK.test(bt)) continue;
          if ((bt === 'sil' || bt === 'evet, sil' || bt === 'kaldır' || bt === 'ürünü sil' || bt === 'sil ve çıkar') && __isVisible(modalButtons[i])) {
            modalButtons[i].click();
            break;
          }
        }
        setTimeout(function () {
          var remaining = 0;
          var updatedRows = Array.from(document.querySelectorAll(cartRowQuery));
          updatedRows.forEach(function (row) {
            var hasLink = !!row.querySelector('a[href*="-p-"]');
            if (hasLink && __isVisible(row)) remaining += 1;
          });
          __post({
            type: 'clear_cart_step',
            remainingCount: Math.max(0, remaining),
            clickedRemove: true,
            done: remaining === 0 && beforeCount <= 1
          });
        }, 700);
      }, 450);
      }

      var apiListUrl = ${basketApiUrl};
      var apiDeleteBase = ${deleteApiBaseUrl};
      if (!apiListUrl || !apiDeleteBase) {
        clearCartViaDom();
        return;
      }

      fetch(apiListUrl, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-web-req-source': 'SfIntCheckoutGateway'
        }
      })
        .then(function (resp) {
          if (!resp.ok) throw new Error('clear_list_' + resp.status);
          return resp.json();
        })
        .then(function (json) {
          var rawItems = json && json.data && Array.isArray(json.data.items) ? json.data.items : null;
          if (!rawItems) {
            clearCartViaDom();
            return;
          }
          var ids = rawItems.map(function (it) { return it && it.id ? String(it.id) : null; }).filter(Boolean);
          if (ids.length === 0) {
            __post({ type: 'clear_cart_step', remainingCount: 0, clickedRemove: false, done: true });
            return;
          }
          return Promise.all(
            ids.map(function (itemKey) {
              return fetch(apiDeleteBase + '/' + encodeURIComponent(itemKey) + '?channelId=${channelId}', {
                method: 'DELETE',
                credentials: 'include',
                headers: {
                  'Content-Type': 'application/json',
                  'x-web-req-source': 'SfIntCheckoutGateway'
                }
              });
            })
          ).then(function (results) {
            var allOk = results.every(function (r) { return r && (r.status === 200 || r.status === 204 || r.status === 404); });
            if (allOk) {
              __post({ type: 'clear_cart_step', remainingCount: 0, clickedRemove: true, done: true });
            } else {
              clearCartViaDom();
            }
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
    const expectedMerchantId = JSON.stringify((item.merchantId ?? '').trim());
    const allowDifferentMerchant = JSON.stringify(Boolean(item.allowDifferentMerchant));
    const addSelectorsJson = JSON.stringify(getStoreSelectorConfig(id).addToCartSelectors);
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
      var allowDifferentMerchant = ${allowDifferentMerchant};
      if (expectedMerchantId && !allowDifferentMerchant) {
        var pageMerchantMatch = window.location.href.match(/[?&]merchantId=(\\d+)/i);
        var pageMerchantId = pageMerchantMatch ? pageMerchantMatch[1] : null;
        if (pageMerchantId && String(pageMerchantId) !== String(expectedMerchantId)) {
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
        var variantEls = Array.from(document.querySelectorAll('.sp-itm, [class*="size-variant"], [data-testid*="size-box"], button[class*="variant"]'));
        var variantResult = __matchVariantElements(
          variantEls,
          desiredVariant,
          function (el) { return el.innerText; },
          function (el) { return /selected|active/.test(el.className || '') || el.getAttribute('aria-pressed') === 'true'; },
          function (el) { return el.disabled || el.getAttribute('aria-disabled') === 'true' || /so|disabled|out-of-stock/.test(el.className || ''); }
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
            if (/favori|giriş|login|hemen al|hızlı al/.test(label)) continue;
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
            oosText.indexOf('gelince haber ver') >= 0 ||
            oosText.indexOf('stokta yok') >= 0 ||
            oosText.indexOf('satışta değil') >= 0;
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
            !!document.querySelector('.size-warning, [class*="variant-warning"], [class*="select-size-error"]') ||
            bodyText.indexOf('lütfen beden seç') >= 0 ||
            bodyText.indexOf('beden seçiniz') >= 0 ||
            bodyText.indexOf('seçenek belirleyin') >= 0;

          if (hasVariantWarning) {
            __post({
              type: 'add_to_cart_result',
              success: false,
              needsVariantSelection: true,
              message: 'Bu ürün için beden/seçenek seçmeniz gerekiyor. Sayfada seçip sepete ekledikten sonra Devam Et deyin.'
            });
            return;
          }

          if (/\\/(giris|login|uye-ol)/i.test(window.location.href)) {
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
    const cfg = getStoreSelectorConfig(id);
    const addItemApiUrl = JSON.stringify(cfg.addItemApiUrl ?? '');
    const productDetailApiUrl = JSON.stringify(cfg.productDetailApiUrl ?? '');
    const defaultCampaignId = JSON.stringify(cfg.defaultCampaignId ?? 61);
    const payloadFieldsJson = JSON.stringify(
      cfg.addItemPayloadFields ?? {
        contentId: 'contentId',
        campaignId: 'campaignId',
        listingId: 'listingId',
        merchantId: 'merchantId',
        quantity: 'quantity',
      }
    );
    const extraHeadersJson = JSON.stringify(
      cfg.addItemExtraHeaders ?? { 'x-web-req-source': 'StorefrontProductGateway' }
    );
    const payloadSeed = JSON.stringify({
      productUrl: item.productUrl,
      productId: item.productId,
      merchantId: item.merchantId ?? null,
      allowDifferentMerchant: Boolean(item.allowDifferentMerchant),
      listingId: item.listingId ?? null,
      campaignId: item.campaignId ?? null,
      variantLabel: (item.variantLabel ?? '').trim(),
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

      var addUrl = ${addItemApiUrl};
      var detailUrl = ${productDetailApiUrl};
      var defaultCampaignId = ${defaultCampaignId};
      var fieldMap = ${payloadFieldsJson};
      var extraHeaders = ${extraHeadersJson};
      var seed = ${payloadSeed};
      if (!addUrl) {
        __post({ type: 'fast_add_fallback', reason: 'no_api_url' });
        return;
      }

      var urlStr = seed.productUrl || '';
      var contentIdMatch = urlStr.match(/-p-(\\d+)/i);
      var contentId = parseInt(seed.productId || (contentIdMatch ? contentIdMatch[1] : ''), 10);
      var merchantMatch = urlStr.match(/[?&]merchantId=(\\d+)/i);
      var merchantId = parseInt(seed.merchantId || (merchantMatch ? merchantMatch[1] : ''), 10);
      var boutiqueMatch = urlStr.match(/[?&]boutiqueId=(\\d+)/i);
      var rawExplicitCampaign = seed.campaignId || (boutiqueMatch ? boutiqueMatch[1] : '');
      var parsedExplicitCampaign = rawExplicitCampaign ? parseInt(String(rawExplicitCampaign), 10) : NaN;
      var explicitCampaignId = isFinite(parsedExplicitCampaign) && parsedExplicitCampaign > 0 ? parsedExplicitCampaign : null;
      var listingId = seed.listingId || null;
      var quantity = Math.max(1, parseInt(String(seed.quantity || 1), 10) || 1);

      if (!isFinite(contentId) || contentId <= 0) {
        __post({ type: 'fast_add_fallback', reason: 'missing_content_id' });
        return;
      }

      function doPost(resolvedMerchantId, resolvedListingId, resolvedCampaignId) {
        if (!isFinite(resolvedMerchantId) || resolvedMerchantId <= 0 || !resolvedListingId) {
          __post({ type: 'fast_add_fallback', reason: 'missing_listing_or_merchant' });
          return;
        }
        var body = {};
        body[fieldMap.contentId || 'contentId'] = contentId;
        body[fieldMap.campaignId || 'campaignId'] =
          isFinite(resolvedCampaignId) && resolvedCampaignId > 0 ? resolvedCampaignId : defaultCampaignId;
        body[fieldMap.listingId || 'listingId'] = String(resolvedListingId);
        body[fieldMap.merchantId || 'merchantId'] = resolvedMerchantId;
        body[fieldMap.quantity || 'quantity'] = quantity;

        var reqHeaders = { 'Content-Type': 'application/json' };
        if (extraHeaders && typeof extraHeaders === 'object') {
          Object.keys(extraHeaders).forEach(function (k) {
            reqHeaders[k] = extraHeaders[k];
          });
        }
        fetch(addUrl, {
          method: 'POST',
          credentials: 'include',
          headers: reqHeaders,
          body: JSON.stringify(body)
        })
          .then(function (resp) {
            if (resp.status === 200 || resp.status === 201 || resp.status === 204) {
              __post({
                type: 'add_to_cart_result',
                success: true,
                addedAllQuantity: true,
                message: 'Hızlı aktarımla sepete eklendi (' + quantity + ' adet)'
              });
            } else if (resp.status === 401) {
              __post({
                type: 'auth_status',
                loggedIn: false,
                url: window.location.href
              });
            } else {
              __post({ type: 'fast_add_fallback', reason: 'api_status_' + resp.status });
            }
          })
          .catch(function () {
            __post({ type: 'fast_add_fallback', reason: 'post_network_error' });
          });
      }

      if (listingId && isFinite(merchantId) && merchantId > 0) {
        doPost(merchantId, listingId, explicitCampaignId || defaultCampaignId);
        return;
      }

      if (!detailUrl) {
        __post({ type: 'fast_add_fallback', reason: 'no_detail_url' });
        return;
      }

      var itemNumMatch = urlStr.match(/[?&]itemNumber=(\\d+)/i);
      var query = '?contentId=' + contentId + (itemNumMatch ? '&itemNumber=' + itemNumMatch[1] : '') + '&channelId=${channelId}';
      fetch(detailUrl + query, {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' }
      })
        .then(function (resp) {
          if (!resp.ok) throw new Error('detail_status_' + resp.status);
          return resp.json();
        })
        .then(function (data) {
          var root = (data && data.result) ? data.result : data;
          var ml = (root && root.merchantListing) ? root.merchantListing : null;
          var winner = (ml && ml.winnerVariant) || (root && root.winnerVariant) || null;
          var desiredVariant = __norm(seed.variantLabel || '');
          var variants =
            (ml && Array.isArray(ml.variants) && ml.variants.length > 0)
              ? ml.variants
              : (root && Array.isArray(root.variants))
                ? root.variants
                : [];

          if (root && root.inStock === false) {
            __post({
              type: 'add_to_cart_result',
              success: false,
              message: 'Ürün tükenmiş (stokta yok)'
            });
            return;
          }

          var matchedVariant = null;
          var matchedOutOfStock = false;
          if (desiredVariant && variants.length > 0) {
            var tokenMatchedVariant = null;
            var tokenMatchedOutOfStock = false;
            for (var i = 0; i < variants.length; i++) {
              var v = variants[i];
              var vVal = __norm((v && (v.value || v.beautifiedValue || v.attributeValue || v.name)) || '');
              if (!vVal) continue;
              if (vVal === desiredVariant) {
                if (v.inStock === false) {
                  matchedOutOfStock = true;
                } else {
                  matchedVariant = v;
                  break;
                }
              } else if (__isVariantTokenMatch(vVal, desiredVariant)) {
                if (v.inStock === false) {
                  tokenMatchedOutOfStock = true;
                } else if (!tokenMatchedVariant) {
                  tokenMatchedVariant = v;
                }
              }
            }
            if (!matchedVariant && !matchedOutOfStock) {
              if (tokenMatchedOutOfStock) {
                matchedOutOfStock = true;
              } else if (tokenMatchedVariant) {
                matchedVariant = tokenMatchedVariant;
              }
            }
          }

          if (!matchedVariant && matchedOutOfStock) {
            __post({
              type: 'add_to_cart_result',
              success: false,
              message: 'Seçili beden/varyant tükenmiş (' + seed.variantLabel + ')'
            });
            return;
          }

          if (desiredVariant && !matchedVariant) {
            __post({ type: 'fast_add_fallback', reason: 'variant_not_found' });
            return;
          }

          var resolvedDetailMerchantId =
            (ml && ml.merchant && ml.merchant.id)
              ? String(ml.merchant.id)
              : (root && root.merchant && root.merchant.id)
                ? String(root.merchant.id)
                : null;
          var resolvedDetailMerchantName =
            (ml && ml.merchant && ml.merchant.name)
              ? String(ml.merchant.name).trim()
              : (root && root.merchant && root.merchant.name)
                ? String(root.merchant.name).trim()
                : null;

          if (
            seed.merchantId &&
            resolvedDetailMerchantId &&
            String(resolvedDetailMerchantId) !== String(seed.merchantId) &&
            !seed.allowDifferentMerchant
          ) {
            __post({
              type: 'add_to_cart_result',
              success: false,
              message:
                'Kayıtlı satıcı değişmiş (' +
                (resolvedDetailMerchantName || resolvedDetailMerchantId) +
                '). Farklı satıcı izni kapalı.'
            });
            return;
          }

          var detailMerchantInt = parseInt(
            String(
              (matchedVariant && matchedVariant.merchantId) ||
              (ml && ml.merchant && ml.merchant.id) ||
              (root && root.merchant && root.merchant.id) ||
              ''
            ),
            10
          );
          var resolvedMerchant =
            seed.allowDifferentMerchant && isFinite(detailMerchantInt) && detailMerchantInt > 0
              ? detailMerchantInt
              : isFinite(merchantId) && merchantId > 0
                ? merchantId
                : detailMerchantInt;
          var resolvedCampaign =
            explicitCampaignId ||
            parseInt(
              String(
                (ml && ml.campaign && ml.campaign.id) ||
                (root && root.campaign && root.campaign.id) ||
                defaultCampaignId
              ),
              10
            );

          // If a specific variant matched with a different itemNumber than winnerVariant,
          // fetch that exact itemNumber to obtain its listingId.
          if (
            !listingId &&
            matchedVariant &&
            matchedVariant.itemNumber &&
            (!winner || String(winner.itemNumber) !== String(matchedVariant.itemNumber))
          ) {
            return fetch(
              detailUrl + '?contentId=' + contentId + '&itemNumber=' + matchedVariant.itemNumber + '&channelId=${channelId}',
              { method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } }
            )
              .then(function (r2) { return r2.ok ? r2.json() : null; })
              .then(function (d2) {
                var r2Root = (d2 && d2.result) ? d2.result : d2;
                var r2Ml = r2Root && r2Root.merchantListing;
                var r2Winner = (r2Ml && r2Ml.winnerVariant) || (r2Root && r2Root.winnerVariant) || winner;
                var finalListing =
                  (r2Winner && r2Winner.listingId) ||
                  (matchedVariant && matchedVariant.listingId) ||
                  (winner && winner.listingId) ||
                  null;
                doPost(resolvedMerchant, finalListing, resolvedCampaign);
              });
          }

          var resolvedListing =
            listingId ||
            (matchedVariant && matchedVariant.listingId) ||
            (winner && winner.listingId) ||
            null;

          doPost(resolvedMerchant, resolvedListing, resolvedCampaign);
        })
        .catch(function (err) {
          __post({
            type: 'fast_add_fallback',
            reason: (err && err.message) ? String(err.message) : 'detail_fetch_failed'
          });
        });
      `
    );
  },

  buildCleanUiScript(): string {
    return buildHideAppPromoScript(id, getStoreSelectorConfig(id).promoHideSelectors);
  },
  };
}

export const trendyolAdapter: StoreAdapter = createTrendyolFamilyAdapter({
  id: 'trendyol',
  displayName: 'Trendyol',
  shortName: 'TY',
  brandColor: colors.trendyol,
  brandBg: colors.trendyolSoft,
  domain: 'trendyol.com',
  homeUrl: 'https://www.trendyol.com',
  loginUrl: 'https://www.trendyol.com/giris',
  cartUrl: 'https://www.trendyol.com/sepetim',
  appDeepLinkUrl: 'https://www.trendyol.com/sepetim',
  appSchemeUrl: 'ty://sepet',
  channelId: 1,
});

export const trendyolMillaAdapter: StoreAdapter = createTrendyolFamilyAdapter({
  id: 'trendyolmilla',
  displayName: 'TrendyolMilla',
  shortName: 'TM',
  brandColor: colors.trendyolmilla,
  brandBg: colors.trendyolmillaSoft,
  domain: 'trendyol-milla.com',
  homeUrl: 'https://www.trendyol-milla.com',
  loginUrl: 'https://www.trendyol-milla.com/giris',
  cartUrl: 'https://www.trendyol-milla.com/sepetim',
  appDeepLinkUrl: 'https://www.trendyol-milla.com/sepetim',
  appSchemeUrl: 'trendyolmilla://sepet',
  channelId: 8,
});
