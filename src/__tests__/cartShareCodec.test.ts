import { describe, expect, it } from 'vitest';
import type { SavedCart } from '../types/cart';
import {
  buildSharedCartDeepLink,
  buildSharedCartMessage,
  buildSharedCartWebLink,
  decodeSharedCartInput,
  encodeSharedCartToken,
  extractSharedCartToken,
  LEGACY_SHARED_CART_TOKEN_PREFIX,
  SHARED_CART_DEEP_LINK_BASE,
  SHARED_CART_TOKEN_PREFIX,
  SHARED_CART_WEB_LINK_BASE,
} from '../utils/cartShareCodec';

function makeSampleCart(overrides?: Partial<SavedCart>): SavedCart {
  return {
    id: 'cart_1',
    name: 'Kışlık Alışveriş ğüşıöçĞÜŞİÖÇ',
    store: 'trendyol',
    emoji: '🎁',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    items: [
      {
        id: 'item_1',
        store: 'trendyol',
        productUrl: 'https://www.trendyol.com/marka/siyah-mont-p-123456?merchantId=77',
        productId: '123456',
        title: 'Su Geçirmez Şişme Mont — ğüşıöçĞÜŞİÖÇ',
        quantity: 2,
        variantLabel: 'L / Siyah',
        merchantId: '77',
        merchantName: 'Örnek Mağaza',
        allowDifferentMerchant: true,
        priceValue: 1499.9,
        priceText: '1.499,90 TL',
        imageUrl: 'https://cdn.dsmcdn.com/ty1/product/media/images/mont.jpg',
        addedAt: '2026-12-20T10:00:00.000Z',
      },
      {
        id: 'item_2',
        store: 'trendyol',
        productUrl: 'https://www.trendyol.com/marka/bere-p-654321',
        productId: '654321',
        title: 'Yünlü Bere',
        quantity: 1,
        priceValue: 250,
        priceText: '250,00 TL',
        imageUrl: 'https://cdn.dsmcdn.com/ty1/product/media/images/bere.jpg',
        addedAt: '2026-12-20T10:05:00.000Z',
      },
    ],
    ...overrides,
  };
}

function encodeRawPayload(
  payload: unknown,
  prefix: string = SHARED_CART_TOKEN_PREFIX
): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `${prefix}${b64}`;
}

function decodeRawJson(token: string): unknown {
  const b64url = token.slice(token.indexOf(':') + 1);
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

describe('cartShareCodec', () => {
  it('encodes SPT2 compactly and round-trips Turkish characters, emojis, and derived fields', () => {
    const cart = makeSampleCart();
    const token = encodeSharedCartToken(cart);

    expect(token.startsWith('SPT2:')).toBe(true);
    expect(token.startsWith(SHARED_CART_TOKEN_PREFIX)).toBe(true);
    expect(token).not.toContain('+');
    expect(token).not.toContain('/');
    expect(token).not.toContain('=');

    // Verify compact wire structure: short store code, stripped canonical origin, no imageUrl/merchantName
    const wire = decodeRawJson(token) as [string, string, string, unknown[][]];
    expect(wire[0]).toBe('ty');
    expect(wire[1]).toBe('Kışlık Alışveriş ğüşıöçĞÜŞİÖÇ');
    expect(wire[2]).toBe('🎁');
    expect(wire[3][0][0]).toBe('/marka/siyah-mont-p-123456?merchantId=77');
    expect(wire[3][1]).toEqual(['/marka/bere-p-654321', 'Yünlü Bere', 1, 250]);

    const decoded = decodeSharedCartInput(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('Kışlık Alışveriş ğüşıöçĞÜŞİÖÇ');
    expect(decoded?.store).toBe('trendyol');
    expect(decoded?.emoji).toBe('🎁');
    expect(decoded?.items).toHaveLength(2);

    expect(decoded?.items[0]).toMatchObject({
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/marka/siyah-mont-p-123456?merchantId=77',
      productId: '123456',
      title: 'Su Geçirmez Şişme Mont — ğüşıöçĞÜŞİÖÇ',
      quantity: 2,
      variantLabel: 'L / Siyah',
      merchantId: '77',
      merchantName: null,
      allowDifferentMerchant: true,
      priceValue: 1499.9,
      priceText: '1.499,90 TL',
      imageUrl: null,
    });

    expect(decoded?.items[1]).toMatchObject({
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/marka/bere-p-654321',
      productId: '654321',
      title: 'Yünlü Bere',
      quantity: 1,
      priceValue: 250,
      priceText: '250,00 TL',
      imageUrl: null,
    });
  });

  it('produces significantly shorter tokens in SPT2 than legacy SPT1', () => {
    const cart = makeSampleCart();
    const spt2Token = encodeSharedCartToken(cart);

    const legacyV1Token = encodeRawPayload(
      {
        v: 1,
        s: cart.store,
        n: cart.name,
        e: cart.emoji,
        i: cart.items.map((item) => ({
          u: item.productUrl,
          p: item.productId,
          t: item.title,
          ...(item.quantity > 1 ? { q: item.quantity } : {}),
          ...(item.variantLabel ? { vl: item.variantLabel } : {}),
          ...(item.merchantId ? { m: item.merchantId } : {}),
          ...(item.merchantName ? { mn: item.merchantName } : {}),
          ...(item.allowDifferentMerchant ? { dm: 1 } : {}),
          ...(item.priceValue ? { pv: item.priceValue } : {}),
          ...(item.priceText ? { pt: item.priceText } : {}),
          ...(item.imageUrl ? { im: item.imageUrl } : {}),
        })),
      },
      LEGACY_SHARED_CART_TOKEN_PREFIX
    );

    expect(spt2Token.length).toBeLessThan(legacyV1Token.length * 0.55);
  });

  it('compacts Amazon TR URLs to 10-char ASIN and reconstructs canonical /dp/<ASIN> URL on decode', () => {
    const amazonCart = makeSampleCart({
      store: 'amazon',
      name: 'Teknoloji',
      emoji: '🎧',
      items: [
        {
          id: 'amz_1',
          store: 'amazon',
          productUrl:
            'https://www.amazon.com.tr/Apple-AirPods-Pro-2-Nesil/dp/B0CHWRXH8B?ref_=ast_sto_dp',
          productId: 'B0CHWRXH8B',
          title: 'Apple AirPods Pro (2. Nesil)',
          quantity: 1,
          priceValue: 9499.9,
          priceText: '9.499,90 TL',
          imageUrl: 'https://m.media-amazon.com/images/I/61f1YfTkTDL._AC_SL1500_.jpg',
          addedAt: '2026-12-20T10:00:00.000Z',
        },
        {
          id: 'amz_2',
          store: 'amazon',
          productUrl: 'https://www.amazon.com.tr/dp/b09v3kxjpb',
          productId: null,
          title: 'USB-C Kablo',
          quantity: 1,
          addedAt: '2026-12-20T10:01:00.000Z',
        },
      ],
    });

    const token = encodeSharedCartToken(amazonCart);
    const wire = decodeRawJson(token) as [string, string, string, unknown[][]];
    expect(wire[0]).toBe('az');
    expect(wire[3][0][0]).toBe('B0CHWRXH8B');
    // Second item has qty=1 and no optional fields, so trailing defaults are stripped
    expect(wire[3][1]).toEqual(['B09V3KXJPB', 'USB-C Kablo']);

    const decoded = decodeSharedCartInput(token);
    expect(decoded?.store).toBe('amazon');
    expect(decoded?.items[0]).toMatchObject({
      store: 'amazon',
      productUrl: 'https://www.amazon.com.tr/dp/B0CHWRXH8B',
      productId: 'B0CHWRXH8B',
      title: 'Apple AirPods Pro (2. Nesil)',
      priceValue: 9499.9,
      priceText: '9.499,90 TL',
    });
    expect(decoded?.items[1]).toMatchObject({
      store: 'amazon',
      productUrl: 'https://www.amazon.com.tr/dp/B09V3KXJPB',
      productId: 'B09V3KXJPB',
      title: 'USB-C Kablo',
      quantity: 1,
      priceValue: null,
      priceText: null,
    });
  });

  it('compacts canonical origins for all built-in stores and preserves non-canonical/dynamic URLs', () => {
    const cases: Array<{
      store: SavedCart['store'];
      code: string;
      url: string;
      expectedCompact: string;
      expectedProductId: string | null;
    }> = [
      {
        store: 'trendyolmilla',
        code: 'tm',
        url: 'https://www.trendyol-milla.com/trendyolmilla/elbise-p-987654',
        expectedCompact: '/trendyolmilla/elbise-p-987654',
        expectedProductId: '987654',
      },
      {
        store: 'hepsiburada',
        code: 'hb',
        url: 'https://www.hepsiburada.com/kahve-makinesi-p-HBCV000012345',
        expectedCompact: '/kahve-makinesi-p-HBCV000012345',
        expectedProductId: 'HBCV000012345',
      },
      {
        store: 'gratis',
        code: 'gr',
        url: 'https://www.gratis.com/nemlendirici-krem-p-100234',
        expectedCompact: '/nemlendirici-krem-p-100234',
        expectedProductId: '100234',
      },
      {
        store: 'watsons',
        code: 'wt',
        url: 'https://www.watsons.com.tr/gunes-kremi/p/BP_554433',
        expectedCompact: '/gunes-kremi/p/BP_554433',
        expectedProductId: '554433',
      },
      {
        store: 'myshop',
        code: 'myshop',
        url: 'https://www.myshop.com.tr/urun-p-42',
        expectedCompact: 'https://www.myshop.com.tr/urun-p-42',
        expectedProductId: null,
      },
    ];

    for (const c of cases) {
      const cart = makeSampleCart({
        store: c.store,
        items: [
          {
            id: 'i1',
            store: c.store,
            productUrl: c.url,
            productId: c.expectedProductId,
            title: 'Test Ürünü',
            quantity: 1,
            addedAt: '2026-12-20T10:00:00.000Z',
          },
        ],
      });

      const token = encodeSharedCartToken(cart);
      const wire = decodeRawJson(token) as [string, string, string, unknown[][]];
      expect(wire[0]).toBe(c.code);
      expect(wire[3][0][0]).toBe(c.expectedCompact);

      const decoded = decodeSharedCartInput(token);
      expect(decoded?.store).toBe(c.store);
      expect(decoded?.items[0].productUrl).toBe(c.url);
      expect(decoded?.items[0].productId).toBe(c.expectedProductId);
    }
  });

  it('extracts and decodes SPT2 tokens from full WhatsApp messages, clickable https web links, and deep links', () => {
    const cart = makeSampleCart({ store: 'hepsiburada', name: 'Ev İhtiyaçları', emoji: '🏠' });
    const deepLink = buildSharedCartDeepLink(cart);
    const webLink = buildSharedCartWebLink(cart);
    const message = buildSharedCartMessage(cart);

    expect(deepLink.startsWith(`${SHARED_CART_DEEP_LINK_BASE}SPT2:`)).toBe(true);
    expect(webLink.startsWith(`${SHARED_CART_WEB_LINK_BASE}SPT2:`)).toBe(true);
    expect(message).toContain(webLink);
    expect(extractSharedCartToken(deepLink)).toBe(encodeSharedCartToken(cart));
    expect(extractSharedCartToken(webLink)).toBe(encodeSharedCartToken(cart));
    expect(extractSharedCartToken(message)).toBe(encodeSharedCartToken(cart));

    // Also handle URL-encoded colon (SPT2%3A...)
    const urlEncodedLink = deepLink.replace('SPT2:', 'SPT2%3A');
    expect(extractSharedCartToken(urlEncodedLink)).toBe(encodeSharedCartToken(cart));

    const fromMessage = decodeSharedCartInput(message);
    expect(fromMessage?.name).toBe('Ev İhtiyaçları');
    expect(fromMessage?.store).toBe('hepsiburada');
    expect(fromMessage?.emoji).toBe('🏠');
    expect(fromMessage?.items).toHaveLength(2);

    const fromDeepLink = decodeSharedCartInput(deepLink);
    expect(fromDeepLink?.items).toHaveLength(2);
  });

  it('keeps full backward-compatible decoding for legacy SPT1 tokens', () => {
    const legacyToken = encodeRawPayload(
      {
        v: 1,
        s: 'trendyol',
        n: 'Eski Paylaşım',
        e: '🛍️',
        i: [
          {
            u: 'https://www.trendyol.com/marka/siyah-mont-p-123456?merchantId=77',
            p: '123456',
            t: 'Klasik Mont',
            q: 2,
            vl: 'M / Siyah',
            m: '77',
            mn: 'Eski Satıcı',
            dm: 1,
            pv: 1499.9,
            pt: '1.499,90 TL',
            im: 'https://cdn.dsmcdn.com/ty1/product/media/images/mont.jpg',
          },
        ],
      },
      LEGACY_SHARED_CART_TOKEN_PREFIX
    );

    expect(extractSharedCartToken(`multipleshopping://import?c=${legacyToken}`)).toBe(legacyToken);
    expect(
      extractSharedCartToken(`multipleshopping://import?c=${legacyToken.replace('SPT1:', 'SPT1%3A')}`)
    ).toBe(legacyToken);

    const decoded = decodeSharedCartInput(legacyToken);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('Eski Paylaşım');
    expect(decoded?.store).toBe('trendyol');
    expect(decoded?.emoji).toBe('🛍️');
    expect(decoded?.items[0]).toMatchObject({
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/marka/siyah-mont-p-123456?merchantId=77',
      productId: '123456',
      title: 'Klasik Mont',
      quantity: 2,
      variantLabel: 'M / Siyah',
      merchantId: '77',
      merchantName: 'Eski Satıcı',
      allowDifferentMerchant: true,
      priceValue: 1499.9,
      priceText: '1.499,90 TL',
      imageUrl: 'https://cdn.dsmcdn.com/ty1/product/media/images/mont.jpg',
    });
  });

  it('formats human-readable Turkish WhatsApp message with quantities, total, and SPT2 link', () => {
    const cart = makeSampleCart();
    const message = buildSharedCartMessage(cart);

    expect(message).toContain('🎁 Kışlık Alışveriş ğüşıöçĞÜŞİÖÇ (Trendyol)');
    expect(message).toContain('• 2x Su Geçirmez Şişme Mont — ğüşıöçĞÜŞİÖÇ —');
    expect(message).toContain('• Yünlü Bere —');
    expect(message).toContain('Tahmini Toplam:');
    expect(message).toContain("Sepetlerim'de tek tıkla aç:");
    expect(message).toContain('https://aydinsafi.github.io/multiple-shopping/#SPT2:');
  });

  it('truncates overly long titles cleanly to max 60 chars in SPT2 encode', () => {
    const longTitle = 'A'.repeat(220);
    const cart = makeSampleCart({
      items: [
        {
          id: 'item_long',
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/p-1',
          productId: '1',
          title: longTitle,
          quantity: 1,
          addedAt: '2026-12-20T10:00:00.000Z',
        },
      ],
    });
    const decoded = decodeSharedCartInput(encodeSharedCartToken(cart));
    expect(decoded?.items[0].title.length).toBeLessThanOrEqual(60);
    expect(decoded?.items[0].title.endsWith('…')).toBe(true);
  });

  it('rejects corrupted tokens, malformed base64, and invalid V1/V2 structures', () => {
    expect(decodeSharedCartInput('')).toBeNull();
    expect(decodeSharedCartInput('Merhaba, normal bir mesaj')).toBeNull();
    expect(decodeSharedCartInput('SPT1:!!!not-valid-base64!!!')).toBeNull();
    expect(decodeSharedCartInput('SPT2:!!!not-valid-base64!!!')).toBeNull();
    expect(decodeSharedCartInput('SPT1:YWJjZGVmZ2g')).toBeNull(); // valid base64url, not JSON
    expect(decodeSharedCartInput('SPT2:YWJjZGVmZ2g')).toBeNull();
    expect(
      decodeSharedCartInput(
        encodeRawPayload({ v: 2, s: 'trendyol', n: 'Test', i: [] }, LEGACY_SHARED_CART_TOKEN_PREFIX)
      )
    ).toBeNull();
    expect(
      decodeSharedCartInput(
        encodeRawPayload({ not: 'an-array' }, SHARED_CART_TOKEN_PREFIX)
      )
    ).toBeNull();
  });

  it('rejects unsupported protocols (javascript:, data:, //evil.com) and invalid store IDs in both V1 and V2', () => {
    const jsUrlV1 = encodeRawPayload(
      {
        v: 1,
        s: 'trendyol',
        n: 'Kötü Sepet',
        i: [{ u: 'javascript:alert(1)', t: 'XSS' }],
      },
      LEGACY_SHARED_CART_TOKEN_PREFIX
    );
    expect(decodeSharedCartInput(jsUrlV1)).toBeNull();

    const dataUrlV1 = encodeRawPayload(
      {
        v: 1,
        s: 'trendyol',
        n: 'Data Sepet',
        i: [{ u: 'data:text/html,<h1>hi</h1>', t: 'Data' }],
      },
      LEGACY_SHARED_CART_TOKEN_PREFIX
    );
    expect(decodeSharedCartInput(dataUrlV1)).toBeNull();

    const invalidStoreV1 = encodeRawPayload(
      {
        v: 1,
        s: 'INVALID STORE!!',
        n: 'Test',
        i: [{ u: 'https://www.trendyol.com/p-1', t: 'Valid' }],
      },
      LEGACY_SHARED_CART_TOKEN_PREFIX
    );
    expect(decodeSharedCartInput(invalidStoreV1)).toBeNull();

    // V2 security checks
    const jsUrlV2 = encodeRawPayload(
      ['ty', 'Kötü', '', [['javascript:alert(1)', 'XSS']]],
      SHARED_CART_TOKEN_PREFIX
    );
    expect(decodeSharedCartInput(jsUrlV2)).toBeNull();

    const protoRelV2 = encodeRawPayload(
      ['ty', 'ProtoRel', '', [['//evil.com/phish', 'Phish']]],
      SHARED_CART_TOKEN_PREFIX
    );
    expect(decodeSharedCartInput(protoRelV2)).toBeNull();

    const invalidStoreV2 = encodeRawPayload(
      ['INVALID STORE!!', 'Test', '', [['https://www.trendyol.com/p-1', 'Valid']]],
      SHARED_CART_TOKEN_PREFIX
    );
    expect(decodeSharedCartInput(invalidStoreV2)).toBeNull();
  });

  it('clamps quantity to 1..99 and caps item count at 100 for both V1 and V2', () => {
    const manyItemsV1 = Array.from({ length: 120 }, (_, idx) => ({
      u: `https://www.trendyol.com/urun-p-${idx + 1}`,
      t: `Ürün ${idx + 1}`,
      q: idx === 0 ? 500 : idx === 1 ? -5 : 3,
    }));

    const v1Token = encodeRawPayload(
      {
        v: 1,
        s: 'trendyol',
        n: 'Büyük Sepet V1',
        i: manyItemsV1,
      },
      LEGACY_SHARED_CART_TOKEN_PREFIX
    );

    const decodedV1 = decodeSharedCartInput(v1Token);
    expect(decodedV1).not.toBeNull();
    expect(decodedV1?.items).toHaveLength(100);
    expect(decodedV1?.items[0].quantity).toBe(99);
    expect(decodedV1?.items[1].quantity).toBe(1);
    expect(decodedV1?.items[2].quantity).toBe(3);

    const manyItemsV2 = Array.from({ length: 120 }, (_, idx) => [
      `/urun-p-${idx + 1}`,
      `Ürün ${idx + 1}`,
      idx === 0 ? 500 : idx === 1 ? -5 : 3,
    ]);

    const v2Token = encodeRawPayload(
      ['ty', 'Büyük Sepet V2', '', manyItemsV2],
      SHARED_CART_TOKEN_PREFIX
    );

    const decodedV2 = decodeSharedCartInput(v2Token);
    expect(decodedV2).not.toBeNull();
    expect(decodedV2?.items).toHaveLength(100);
    expect(decodedV2?.items[0].quantity).toBe(99);
    expect(decodedV2?.items[1].quantity).toBe(1);
    expect(decodedV2?.items[2].quantity).toBe(3);
  });
});
