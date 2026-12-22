import { describe, expect, it } from 'vitest';
import { amazonAdapter } from '../stores/adapters/amazon';
import { createGenericStoreAdapter } from '../stores/adapters/generic';
import { gratisAdapter } from '../stores/adapters/gratis';
import { hepsiburadaAdapter } from '../stores/adapters/hepsiburada';
import { trendyolAdapter, trendyolMillaAdapter } from '../stores/adapters/trendyol';
import { watsonsAdapter } from '../stores/adapters/watsons';
import type { CartItem } from '../types/cart';

const ALL_ADAPTERS = [
  trendyolAdapter,
  trendyolMillaAdapter,
  hepsiburadaAdapter,
  gratisAdapter,
  watsonsAdapter,
  amazonAdapter,
];

const sampleItem: CartItem = {
  id: 'i1',
  store: 'trendyol',
  productUrl: 'https://www.trendyol.com/x/y-p-123',
  productId: '123',
  variantLabel: 'M',
  title: 'Test',
  quantity: 1,
  addedAt: '2026-01-01T00:00:00.000Z',
};

describe('store adapters injected JS scripts', () => {
  it('wraps every injected script in IIFE try/catch, ends with true;, and parses cleanly', () => {
    for (const adapter of ALL_ADAPTERS) {
      const scripts = [
        adapter.buildCheckAuthScript(),
        adapter.buildReadCartScript(),
        adapter.buildReadProductScript(),
        adapter.buildClearCartStepScript(),
        adapter.buildAddToCartScript(sampleItem),
        adapter.buildCleanUiScript(),
      ];
      if (adapter.buildFastAddToCartScript) {
        scripts.push(adapter.buildFastAddToCartScript(sampleItem));
      }

      for (const raw of scripts) {
        const script = raw.trim();
        expect(script.startsWith('(() => {')).toBe(true);
        expect(script).toContain('try {');
        expect(script).toContain('catch (e)');
        expect(script.endsWith('true;')).toBe(true);
        // Must compile as valid JS without any syntax error
        expect(() => new Function(script)).not.toThrow();
      }
    }
  });

  it('protects auth/captcha/cart controls inside clean UI scripts', () => {
    for (const adapter of ALL_ADAPTERS) {
      const script = adapter.buildCleanUiScript();
      expect(script).toContain('uygulamayı indir');
      expect(script).toContain('captcha');
    }
  });

  it('excludes recommendation/carousel cards in readCart scripts', () => {
    for (const adapter of ALL_ADAPTERS) {
      const script = adapter.buildReadCartScript();
      expect(script).toContain('isInsideRecommendation');
      expect(script).toContain('hasCartRowControls');
    }
  });

  it('uses token-exact variant matching and falls back when Trendyol variant is not found', () => {
    const tyFast = trendyolAdapter.buildFastAddToCartScript!(sampleItem);
    expect(tyFast).toContain('__isVariantTokenMatch');
    expect(tyFast).not.toContain('desiredVariant.indexOf(vVal)');
    expect(tyFast).toContain('variant_not_found');

    const tyDom = trendyolAdapter.buildAddToCartScript({
      ...sampleItem,
      merchantId: '968',
      allowDifferentMerchant: false,
    });
    expect(tyDom).toContain('__isVariantTokenMatch');
    expect(tyDom).not.toContain('desiredVariant.indexOf(vText)');
    expect(tyDom).toContain('needsVariantSelection: true');
    expect(tyDom).toContain('Sayfadaki satıcı kayıtlı satıcıdan farklı');

    const hbDom = hepsiburadaAdapter.buildAddToCartScript(sampleItem);
    expect(hbDom).toContain('__isVariantTokenMatch');
    expect(hbDom).not.toContain('desiredVariant.indexOf(vText)');
    expect(hbDom).toContain('needsVariantSelection: true');

    const grDom = gratisAdapter.buildAddToCartScript(sampleItem);
    expect(grDom).toContain('needsVariantSelection: true');

    const wtDom = watsonsAdapter.buildAddToCartScript(sampleItem);
    expect(wtDom).toContain('needsVariantSelection: true');
  });

  it('recognizes Gratis, Watsons, and Amazon TR cart, product, and login URLs accurately', () => {
    expect(gratisAdapter.isCartPageUrl('https://www.gratis.com/cart')).toBe(true);
    expect(gratisAdapter.isProductPageUrl('https://www.gratis.com/maybelline-maskara-p-10002495')).toBe(true);
    expect(gratisAdapter.isLoginOrAuthUrl('https://www.gratis.com/login')).toBe(true);
    expect(gratisAdapter.isCartPageUrl('https://www.trendyol.com/cart')).toBe(false);

    expect(watsonsAdapter.isCartPageUrl('https://www.watsons.com.tr/cart')).toBe(true);
    expect(watsonsAdapter.isProductPageUrl('https://www.watsons.com.tr/maybelline-maskara/p/BP_123456')).toBe(true);
    expect(watsonsAdapter.isProductPageUrl('https://www.watsons.com.tr/urun/p/987654')).toBe(true);
    expect(watsonsAdapter.isLoginOrAuthUrl('https://www.watsons.com.tr/login')).toBe(true);
    expect(watsonsAdapter.isCartPageUrl('https://www.gratis.com/cart')).toBe(false);

    expect(amazonAdapter.isCartPageUrl('https://www.amazon.com.tr/gp/cart/view.html')).toBe(true);
    expect(amazonAdapter.isCartPageUrl('https://www.amazon.com.tr/cart')).toBe(true);
    expect(amazonAdapter.isProductPageUrl('https://www.amazon.com.tr/Apple-AirPods-Pro/dp/B0CHWRXH8B')).toBe(true);
    expect(amazonAdapter.isProductPageUrl('https://www.amazon.com.tr/gp/product/B0CHWRXH8B')).toBe(true);
    expect(amazonAdapter.isLoginOrAuthUrl('https://www.amazon.com.tr/ap/signin')).toBe(true);
    expect(amazonAdapter.isCartPageUrl('https://www.amazon.com/gp/cart/view.html')).toBe(false);

    expect(trendyolMillaAdapter.isCartPageUrl('https://www.trendyol-milla.com/sepetim')).toBe(true);
    expect(trendyolMillaAdapter.isProductPageUrl('https://www.trendyol-milla.com/trendyolmilla/elbise-p-987654')).toBe(true);
    expect(trendyolMillaAdapter.isLoginOrAuthUrl('https://www.trendyol-milla.com/giris')).toBe(true);
    expect(trendyolMillaAdapter.isCartPageUrl('https://www.trendyol.com/sepetim')).toBe(false);
    expect(trendyolAdapter.isCartPageUrl('https://www.trendyol-milla.com/sepetim')).toBe(false);
  });

  it('scopes Amazon TR cart reading and clearing strictly to #sc-active-cart', () => {
    expect(amazonAdapter.buildReadCartScript()).toContain('#sc-active-cart');
    expect(amazonAdapter.buildClearCartStepScript()).toContain('#sc-active-cart');
    expect(amazonAdapter.buildClearCartStepScript()).toContain('data-action=\\"delete\\"');
  });

  it('requires all tokens of a multi-token variant (e.g. "Siyah / M") and does not pass when one token is missing or disabled', () => {
    const multiVariantItem: CartItem = {
      ...sampleItem,
      variantLabel: 'Siyah / M',
    };

    const runVariantScript = (
      script: string,
      mockEls: Array<{
        innerText: string;
        className: string;
        disabled?: boolean;
        ariaPressed?: string | null;
        ariaChecked?: string | null;
        ariaDisabled?: string | null;
        clicked?: boolean;
      }>
    ) => {
      const posted: unknown[] = [];
      const domEls = mockEls.map((e) => ({
        ...e,
        clicked: false,
        getAttribute(name: string) {
          if (name === 'aria-pressed') return e.ariaPressed ?? null;
          if (name === 'aria-checked') return e.ariaChecked ?? null;
          if (name === 'aria-disabled') return e.ariaDisabled ?? null;
          if (name === 'title' || name === 'aria-label') return e.innerText;
          return null;
        },
        click() {
          this.clicked = true;
        },
      }));
      const mockWindow = {
        location: { href: 'https://www.trendyol.com/x/y-p-123', origin: 'https://www.trendyol.com' },
        ReactNativeWebView: {
          postMessage(msg: string) {
            posted.push(JSON.parse(msg));
          },
        },
        getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
      };
      const mockDocument = {
        title: 'Ürün',
        body: { innerText: '' },
        querySelector: () => null,
        querySelectorAll: (sel: string) => (sel.includes('variant') || sel.includes('sp-itm') ? domEls : []),
      };
      const fn = new Function('window', 'document', 'setTimeout', script);
      fn(mockWindow, mockDocument, () => 0);
      return { posted, domEls };
    };

    for (const adapter of [trendyolAdapter, hepsiburadaAdapter, gratisAdapter, watsonsAdapter]) {
      const script = adapter.buildAddToCartScript(multiVariantItem);
      expect(script).toContain('__matchVariantElements');

      // "Siyah" already selected, "M" disabled -> MUST NOT succeed, MUST request variant selection
      const disabledRun = runVariantScript(script, [
        { innerText: 'Siyah', className: 'selected', ariaPressed: 'true', ariaChecked: 'true' },
        { innerText: 'M', className: 'disabled', disabled: true, ariaDisabled: 'true' },
      ]);
      expect(disabledRun.posted).toHaveLength(1);
      expect(disabledRun.posted[0]).toMatchObject({
        type: 'add_to_cart_result',
        success: false,
        needsVariantSelection: true,
      });

      // "Siyah" already selected, "M" missing -> MUST request variant selection
      const missingRun = runVariantScript(script, [
        { innerText: 'Siyah', className: 'selected', ariaPressed: 'true', ariaChecked: 'true' },
      ]);
      expect(missingRun.posted).toHaveLength(1);
      expect(missingRun.posted[0]).toMatchObject({
        type: 'add_to_cart_result',
        success: false,
        needsVariantSelection: true,
      });

      // "Siyah" already selected, "M" enabled and unselected -> clicks "M" and does not fail
      const validRun = runVariantScript(script, [
        { innerText: 'Siyah', className: 'selected', ariaPressed: 'true', ariaChecked: 'true' },
        { innerText: 'M', className: '' },
      ]);
      expect(validRun.posted).toHaveLength(0);
      expect(validRun.domEls[0].clicked).toBe(false);
      expect(validRun.domEls[1].clicked).toBe(true);
    }
  });

  it('enforces allowDifferentMerchant guard in hepsiburadaAdapter.buildAddToCartScript', () => {
    const lockedScript = hepsiburadaAdapter.buildAddToCartScript({
      ...sampleItem,
      store: 'hepsiburada',
      productUrl: 'https://www.hepsiburada.com/urun-p-HBCV1?magaza=Teknosa',
      merchantId: 'Teknosa',
      merchantName: 'Teknosa',
      allowDifferentMerchant: false,
    });
    expect(lockedScript).toContain('Sayfadaki satıcı kayıtlı satıcıdan farklı');

    const posted: unknown[] = [];
    const mockWindow = {
      location: {
        href: 'https://www.hepsiburada.com/urun-p-HBCV1?magaza=BaskaSatici',
        origin: 'https://www.hepsiburada.com',
      },
      ReactNativeWebView: {
        postMessage(msg: string) {
          posted.push(JSON.parse(msg));
        },
      },
      getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    };
    const mockDocument = {
      title: 'Ürün',
      body: { innerText: '' },
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    new Function('window', 'document', 'setTimeout', lockedScript)(mockWindow, mockDocument, () => 0);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      type: 'add_to_cart_result',
      success: false,
    });
  });

  it('scopes DOM removeButtonSelectors inside cart item rows for hepsiburada, gratis, watsons, and generic', () => {
    const genericAdapter = createGenericStoreAdapter({
      id: 'migros',
      displayName: 'Migros',
      shortName: 'MGR',
      brandColor: '#FF7900',
      brandBg: '#FFF4E6',
      domains: ['migros.com.tr'],
      homeUrl: 'https://www.migros.com.tr',
      loginUrl: 'https://www.migros.com.tr/giris',
      cartUrl: 'https://www.migros.com.tr/sepetim',
      appDeepLinkUrl: 'https://www.migros.com.tr/sepetim',
      cartRowSelectors: ['.cart-item-row'],
      removeButtonSelectors: ['button.remove-item'],
      addToCartSelectors: ['button.add-to-cart-btn'],
      promoHideSelectors: [],
    });

    for (const adapter of [hepsiburadaAdapter, gratisAdapter, watsonsAdapter, genericAdapter]) {
      const clearScript = adapter.buildClearCartStepScript();
      expect(clearScript).toContain('row.querySelectorAll(sel)');
      expect(clearScript).not.toContain('document.querySelectorAll(sel)');
    }
  });

  it('does not falsely return loggedIn: true on empty mobile header when no account/cart signal is present', () => {
    for (const adapter of [trendyolAdapter, hepsiburadaAdapter, gratisAdapter, watsonsAdapter]) {
      const script = adapter.buildCheckAuthScript();
      const posted: unknown[] = [];
      const mockWindow = {
        location: { href: adapter.meta.homeUrl, origin: adapter.meta.homeUrl },
        ReactNativeWebView: {
          postMessage(msg: string) {
            posted.push(JSON.parse(msg));
          },
        },
        getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
      };
      const mockDocument = {
        title: adapter.meta.displayName,
        body: { innerText: 'Anasayfa' },
        querySelector: (sel: string) =>
          sel.includes('header') ? { innerText: '', querySelector: () => null } : null,
        querySelectorAll: () => [],
      };
      new Function('window', 'document', script)(mockWindow, mockDocument);
      expect(posted).toHaveLength(1);
      expect(posted[0]).toMatchObject({
        type: 'auth_status',
        loggedIn: false,
      });
    }
  });

  it('uses OpenID sign-in parameters for Amazon TR loginUrl and recognizes MFA/CVF auth URLs', () => {
    expect(amazonAdapter.meta.loginUrl).toContain('/ap/signin?');
    expect(amazonAdapter.meta.loginUrl).toContain('openid.assoc_handle=trflex');
    expect(amazonAdapter.meta.loginUrl).toContain('openid.mode=checkid_setup');
    expect(amazonAdapter.isLoginOrAuthUrl(amazonAdapter.meta.loginUrl)).toBe(true);
    expect(amazonAdapter.isLoginOrAuthUrl('https://www.amazon.com.tr/ap/mfa?arb=123')).toBe(true);
    expect(amazonAdapter.isLoginOrAuthUrl('https://www.amazon.com.tr/ap/cvf/request')).toBe(true);
  });

  it('waits for Hepsiburada checkout SPA hydration instead of falsely emitting loggedIn: false', () => {
    const script = hepsiburadaAdapter.buildCheckAuthScript();
    const posted: unknown[] = [];
    const mockWindow = {
      location: {
        href: 'https://checkout.hepsiburada.com/sepetim',
        origin: 'https://checkout.hepsiburada.com',
      },
      ReactNativeWebView: {
        postMessage(msg: string) {
          posted.push(JSON.parse(msg));
        },
      },
      getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    };

    // Unhydrated SPA (empty body, minimal checkout header): should NOT post loggedIn: false
    const unhydratedDoc = {
      title: 'Sepetim',
      body: { innerText: '' },
      querySelector: (sel: string) =>
        sel.includes('header') ? { innerText: 'Sepetim', querySelector: () => null } : null,
      querySelectorAll: () => [],
    };
    new Function('window', 'document', script)(mockWindow, unhydratedDoc);
    expect(posted).toHaveLength(0);

    // Hydrated checkout SPA with "Alışverişi Tamamla" and no login prompt: should post loggedIn: true
    const hydratedDoc = {
      title: 'Sepetim',
      body: { innerText: 'Sepetim (2 ürün) Alışverişi Tamamla' },
      querySelector: (sel: string) =>
        sel.includes('header') ? { innerText: 'Sepetim', querySelector: () => null } : null,
      querySelectorAll: () => [],
    };
    new Function('window', 'document', script)(mockWindow, hydratedDoc);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ type: 'auth_status', loggedIn: true });
  });

  it('falls back to DOM instead of forcing login when Hepsiburada fast-add API returns 401', () => {
    const fastScript = hepsiburadaAdapter.buildFastAddToCartScript!({
      ...sampleItem,
      store: 'hepsiburada',
      productId: 'HBCV00001234',
      listingId: 'listing-1',
    });
    expect(fastScript).toContain("fast_add_fallback', reason: 'hb_put_401'");
    expect(fastScript).not.toContain("type: 'auth_status', loggedIn: false");
  });
});
