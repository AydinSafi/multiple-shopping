import { describe, expect, it } from 'vitest';
import { amazonAdapter } from '../stores/adapters/amazon';
import { gratisAdapter } from '../stores/adapters/gratis';
import { hepsiburadaAdapter } from '../stores/adapters/hepsiburada';
import { trendyolAdapter } from '../stores/adapters/trendyol';
import { watsonsAdapter } from '../stores/adapters/watsons';
import type { CartItem } from '../types/cart';

const ALL_ADAPTERS = [
  trendyolAdapter,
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
  });

  it('scopes Amazon TR cart reading and clearing strictly to #sc-active-cart', () => {
    expect(amazonAdapter.buildReadCartScript()).toContain('#sc-active-cart');
    expect(amazonAdapter.buildClearCartStepScript()).toContain('#sc-active-cart');
    expect(amazonAdapter.buildClearCartStepScript()).toContain('data-action=\\"delete\\"');
  });
});
