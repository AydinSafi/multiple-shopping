import { describe, expect, it } from 'vitest';
import { extractSharedProductInput } from '../utils/shareIntent';

describe('extractSharedProductInput', () => {
  it('extracts Trendyol short link from native Android share text', () => {
    const result = extractSharedProductInput({
      text: "Trendyol'da şunu buldum! Nike Koşu Ayakkabısı https://ty.gl/abc123xyz",
    });
    expect(result).toBe('https://ty.gl/abc123xyz');
  });

  it('extracts Hepsiburada short link from native share text', () => {
    const result = extractSharedProductInput({
      text: "Hepsiburada'da bu ürüne göz at: https://app.hb.biz/AbCdEf12!",
    });
    expect(result).toBe('https://app.hb.biz/AbCdEf12');
  });

  it('prefers recognized store URL over generic text', () => {
    const result = extractSharedProductInput({
      text: 'Bak: https://example.com/not-a-store',
      webUrl: 'https://www.trendyol.com/brand/urun-p-998877?merchantId=12',
    });
    expect(result).toBe('https://www.trendyol.com/brand/urun-p-998877?merchantId=12');
  });

  it('falls back to non-store URL so modal can show a clear message', () => {
    const result = extractSharedProductInput({
      text: 'Şu linke bak https://example.com/item',
    });
    expect(result).toBe('https://example.com/item');
  });

  it('returns null when payload has no URL', () => {
    expect(extractSharedProductInput({ text: 'Sadece düz metin', webUrl: null })).toBeNull();
    expect(extractSharedProductInput({})).toBeNull();
  });
});
