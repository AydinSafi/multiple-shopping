import { describe, expect, it } from 'vitest';
import { hepsiburadaAdapter } from '../stores/adapters/hepsiburada';
import { trendyolAdapter } from '../stores/adapters/trendyol';
import type { CartItem } from '../types/cart';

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
    for (const adapter of [trendyolAdapter, hepsiburadaAdapter]) {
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
    for (const adapter of [trendyolAdapter, hepsiburadaAdapter]) {
      const script = adapter.buildCleanUiScript();
      expect(script).toContain('uygulamayı indir');
      expect(script).toContain('captcha');
    }
  });

  it('excludes recommendation/carousel cards in readCart scripts', () => {
    for (const adapter of [trendyolAdapter, hepsiburadaAdapter]) {
      const script = adapter.buildReadCartScript();
      expect(script).toContain('isInsideRecommendation');
      expect(script).toContain('hasCartRowControls');
    }
  });
});
