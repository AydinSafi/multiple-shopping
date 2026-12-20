import { describe, expect, it } from 'vitest';
import { extractUrlFromText, parsePriceText, parseProductUrl } from '../stores/urlParser';

describe('extractUrlFromText', () => {
  it('extracts URL from Turkish share messages', () => {
    expect(extractUrlFromText('Şuna bak! https://ty.gl/abc123 çok güzel')).toBe(
      'https://ty.gl/abc123'
    );
  });

  it('strips trailing punctuation from extracted URL', () => {
    expect(extractUrlFromText('Link: (https://www.trendyol.com/marka/urun-p-12345).')).toBe(
      'https://www.trendyol.com/marka/urun-p-12345'
    );
  });

  it('returns null when there is no URL', () => {
    expect(extractUrlFromText('Sadece metin var')).toBeNull();
  });
});

describe('parsePriceText', () => {
  it('parses Turkish currency strings', () => {
    expect(parsePriceText('1.249,90 TL')).toBe(1249.9);
    expect(parsePriceText('89,90 ₺')).toBe(89.9);
    expect(parsePriceText('2.500 TL')).toBe(2500);
    expect(parsePriceText('1299.50')).toBe(1299.5);
  });

  it('returns null for invalid price strings', () => {
    expect(parsePriceText('')).toBeNull();
    expect(parsePriceText('Tükendi')).toBeNull();
    expect(parsePriceText(null)).toBeNull();
  });
});

describe('parseProductUrl', () => {
  it('parses full Trendyol product URLs and preserves merchantId', () => {
    const parsed = parseProductUrl(
      'https://www.trendyol.com/nike/erkek-kosu-ayakkabi-p-12345678?merchantId=99&boutiqueId=5&utm_source=share'
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.store).toBe('trendyol');
    expect(parsed?.productId).toBe('12345678');
    expect(parsed?.merchantId).toBe('99');
    expect(parsed?.isShortLink).toBe(false);
    expect(parsed?.normalizedUrl).toContain('merchantId=99');
    expect(parsed?.normalizedUrl).not.toContain('utm_source');
    expect(parsed?.derivedTitle).toBe('Erkek Kosu Ayakkabi');
  });

  it('parses Trendyol short links (ty.gl)', () => {
    const parsed = parseProductUrl('Bunu alalım: https://ty.gl/xyz987');
    expect(parsed?.store).toBe('trendyol');
    expect(parsed?.isShortLink).toBe(true);
    expect(parsed?.productId).toBeNull();
  });

  it('parses Hepsiburada -p- and -pm- URLs', () => {
    const p1 = parseProductUrl(
      'https://www.hepsiburada.com/apple-airpods-pro-2-nesil-p-HBCV000031?magaza=Hepsiburada&wt_gl=foo'
    );
    expect(p1?.store).toBe('hepsiburada');
    expect(p1?.productId).toBe('HBCV000031');
    expect(p1?.merchantId).toBe('Hepsiburada');
    expect(p1?.normalizedUrl).toContain('magaza=Hepsiburada');
    expect(p1?.normalizedUrl).not.toContain('wt_gl');

    const p2 = parseProductUrl(
      'https://www.hepsiburada.com/kahve-makinesi-pm-HB0000123ABC'
    );
    expect(p2?.store).toBe('hepsiburada');
    expect(p2?.productId).toBe('HB0000123ABC');
  });

  it('parses Hepsiburada short links (app.hb.biz)', () => {
    const parsed = parseProductUrl('https://app.hb.biz/AbCdEf');
    expect(parsed?.store).toBe('hepsiburada');
    expect(parsed?.isShortLink).toBe(true);
  });

  it('returns null for unsupported domains', () => {
    expect(parseProductUrl('https://example.com/product-p-123')).toBeNull();
  });
});
