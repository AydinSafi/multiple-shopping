import { describe, expect, it } from 'vitest';
import {
  extractUrlFromText,
  fetchProductMetadata,
  parsePriceText,
  parseProductUrl,
} from '../stores/urlParser';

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
  it('parses full Trendyol product URLs and preserves merchantId and itemNumber', () => {
    const parsed = parseProductUrl(
      'https://www.trendyol.com/nike/erkek-kosu-ayakkabi-p-12345678?merchantId=99&boutiqueId=5&itemNumber=778899&utm_source=share'
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.store).toBe('trendyol');
    expect(parsed?.productId).toBe('12345678');
    expect(parsed?.merchantId).toBe('99');
    expect(parsed?.isShortLink).toBe(false);
    expect(parsed?.normalizedUrl).toContain('merchantId=99');
    expect(parsed?.normalizedUrl).toContain('itemNumber=778899');
    expect(parsed?.normalizedUrl).not.toContain('utm_source');
    expect(parsed?.derivedTitle).toBe('Erkek Kosu Ayakkabi');
  });

  it('parses TrendyolMilla product URLs and preserves merchantId, boutiqueId, and itemNumber', () => {
    const parsed = parseProductUrl(
      'https://www.trendyol-milla.com/trendyolmilla/siyah-midi-elbise-p-99887766?merchantId=968&boutiqueId=61&itemNumber=445566&utm_medium=share'
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.store).toBe('trendyolmilla');
    expect(parsed?.productId).toBe('99887766');
    expect(parsed?.merchantId).toBe('968');
    expect(parsed?.isShortLink).toBe(false);
    expect(parsed?.normalizedUrl).toContain('merchantId=968');
    expect(parsed?.normalizedUrl).toContain('boutiqueId=61');
    expect(parsed?.normalizedUrl).toContain('itemNumber=445566');
    expect(parsed?.normalizedUrl).not.toContain('utm_medium');
    expect(parsed?.derivedTitle).toBe('Siyah Midi Elbise');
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

  it('parses Gratis product URLs and derives slug title', () => {
    const parsed = parseProductUrl(
      'https://www.gratis.com/maybelline-new-york-lash-sensational-maskara-p-10002495?utm_medium=share'
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.store).toBe('gratis');
    expect(parsed?.productId).toBe('10002495');
    expect(parsed?.isShortLink).toBe(false);
    expect(parsed?.normalizedUrl).toBe(
      'https://www.gratis.com/maybelline-new-york-lash-sensational-maskara-p-10002495'
    );
    expect(parsed?.derivedTitle).toBe('Maybelline New York Lash Sensational Maskara');
  });

  it('parses Watsons product URLs with BP_ and numeric codes', () => {
    const p1 = parseProductUrl(
      'https://www.watsons.com.tr/loreal-paris-telescopic-maskara/p/BP_112233?utm_source=app'
    );
    expect(p1).not.toBeNull();
    expect(p1?.store).toBe('watsons');
    expect(p1?.productId).toBe('112233');
    expect(p1?.isShortLink).toBe(false);
    expect(p1?.normalizedUrl).toBe(
      'https://www.watsons.com.tr/loreal-paris-telescopic-maskara/p/BP_112233'
    );
    expect(p1?.derivedTitle).toBe('Loreal Paris Telescopic Maskara');

    const p2 = parseProductUrl('https://www.watsons.com.tr/yuz-temizleme-jeli/p/445566');
    expect(p2?.store).toBe('watsons');
    expect(p2?.productId).toBe('445566');
  });

  it('parses Amazon TR product URLs (/dp/, /gp/product/) and short links (amzn.eu, amzn.to)', () => {
    const p1 = parseProductUrl(
      'https://www.amazon.com.tr/Apple-AirPods-Pro-2-Nesil/dp/B0CHWRXH8B/ref=sr_1_1?tag=abc'
    );
    expect(p1).not.toBeNull();
    expect(p1?.store).toBe('amazon');
    expect(p1?.productId).toBe('B0CHWRXH8B');
    expect(p1?.isShortLink).toBe(false);
    expect(p1?.normalizedUrl).not.toContain('tag=');
    expect(p1?.derivedTitle).toBe('Apple AirPods Pro 2 Nesil');

    const p2 = parseProductUrl('https://www.amazon.com.tr/gp/product/B09V3KXJPB');
    expect(p2?.store).toBe('amazon');
    expect(p2?.productId).toBe('B09V3KXJPB');

    const shortEu = parseProductUrl('https://amzn.eu/d/01aBcDeF');
    expect(shortEu?.store).toBe('amazon');
    expect(shortEu?.isShortLink).toBe(true);

    const shortTo = parseProductUrl('https://amzn.to/3XyZ123');
    expect(shortTo?.store).toBe('amazon');
    expect(shortTo?.isShortLink).toBe(true);
  });

  it('returns null for unsupported domains', () => {
    expect(parseProductUrl('https://example.com/product-p-123')).toBeNull();
  });

  it('normalizes Hepsiburada {size} and protocol-relative image URLs in fetchProductMetadata', async () => {
    const parsed = parseProductUrl('https://www.hepsiburada.com/ornek-urun-p-HBCV00001234')!;
    const mockFetch = (async () =>
      ({
        ok: true,
        url: parsed.normalizedUrl,
        text: async () =>
          `<html><head>
            <meta property="og:title" content="Örnek Ürün - Hepsiburada" />
            <meta property="og:image" content="//productimages.hepsiburada.net/s/123/{size}/110000123.jpg" />
          </head></html>`,
      }) as Response) as typeof fetch;

    const meta = await fetchProductMetadata(parsed, 3000, mockFetch);
    expect(meta.title).toBe('Örnek Ürün');
    expect(meta.imageUrl).toBe('https://productimages.hepsiburada.net/s/123/500/110000123.jpg');
  });
});
