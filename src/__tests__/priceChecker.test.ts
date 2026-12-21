import { describe, expect, it, vi } from 'vitest';
import { CartRepository } from '../storage/cartRepository';
import { createMemoryStorage } from '../storage/storageDriver';
import {
  PRICE_CACHE_TTL_MS,
  fetchCartPricesBatch,
  fetchItemLivePrice,
  isCartPriceStale,
} from '../stores/priceChecker';
import { trendyolAdapter } from '../stores/adapters/trendyol';
import type { CartItem, SavedCart } from '../types/cart';
import { getCartSavedPriceComparison, hasMerchantChanged } from '../utils/format';

function makeItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    id: 'item_1',
    store: 'trendyol',
    productUrl: 'https://www.trendyol.com/marka/urun-p-123456',
    productId: '123456',
    title: 'Test Ürün',
    priceValue: 500,
    priceText: '500,00 TL',
    savedPriceValue: 500,
    savedPriceText: '500,00 TL',
    quantity: 1,
    addedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeCart(overrides: Partial<SavedCart> = {}): SavedCart {
  return {
    id: 'cart_1',
    name: 'Test Sepeti',
    store: 'trendyol',
    items: [makeItem()],
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe('priceChecker', () => {
  it('parses Trendyol JSON price and inStock: false (including variant match)', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const urlStr = String(url);
      expect(urlStr).toContain('contentId=123456');
      expect(urlStr).toContain('channelId=1');
      return jsonResponse({
        result: {
          inStock: true,
          merchantListing: {
            winnerVariant: {
              inStock: true,
              price: {
                sellingPrice: { value: 449.9, text: '449,90 TL' },
              },
            },
            variants: [
              {
                value: 'M',
                inStock: false,
                price: {
                  sellingPrice: { value: 399.5, text: '399,50 TL' },
                },
              },
            ],
          },
        },
      });
    }) as unknown as typeof fetch;

    const item = makeItem({ variantLabel: 'Siyah / M' });
    const res = await fetchItemLivePrice(item, { fetchImpl: fetchMock });

    expect(res).toEqual({
      priceValue: 399.5,
      priceText: '399,50 TL',
      inStock: false,
    });
  });

  it('parses Trendyol top-level inStock: false and winnerVariant price', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        result: {
          inStock: false,
          merchantListing: {
            winnerVariant: {
              price: {
                sellingPrice: { value: 299.9, text: '299,90 TL' },
              },
            },
          },
        },
      })
    ) as unknown as typeof fetch;

    const item = makeItem({ productId: null, productUrl: 'https://www.trendyol.com/m/x-p-777888' });
    const res = await fetchItemLivePrice(item, { fetchImpl: fetchMock });

    expect(res).toEqual({
      priceValue: 299.9,
      priceText: '299,90 TL',
      inStock: false,
    });
  });

  it('parses TrendyolMilla live JSON price and stock with channelId=8', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const urlStr = String(url);
      expect(urlStr).toContain('apigw.trendyol-milla.com');
      expect(urlStr).toContain('contentId=554433');
      expect(urlStr).toContain('channelId=8');
      return jsonResponse({
        result: {
          inStock: true,
          merchantListing: {
            merchant: { id: 968, name: 'TRENDYOLMİLLA' },
            winnerVariant: {
              inStock: true,
              price: {
                sellingPrice: { value: 649.9, text: '649,90 TL' },
              },
            },
          },
        },
      });
    }) as unknown as typeof fetch;

    const item = makeItem({
      store: 'trendyolmilla',
      productId: '554433',
      productUrl: 'https://www.trendyol-milla.com/trendyolmilla/elbise-p-554433',
    });
    const res = await fetchItemLivePrice(item, { fetchImpl: fetchMock });

    expect(res).toEqual({
      priceValue: 649.9,
      priceText: '649,90 TL',
      inStock: true,
      merchantId: '968',
      merchantName: 'TRENDYOLMİLLA',
    });
  });

  it('parses Watsons JSON price and outOfStock status', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      expect(String(url)).toBe(
        'https://api.watsons.com.tr/api/v2/wtctr-spa/products/104567?fields=FULL&lang=tr_TR&curr=TRY'
      );
      return jsonResponse({
        price: {
          value: 189.9,
          formattedValue: '189,90 TL',
        },
        stock: {
          stockLevelStatus: 'outOfStock',
        },
      });
    }) as unknown as typeof fetch;

    const item = makeItem({
      store: 'watsons',
      productId: '104567',
      productUrl: 'https://www.watsons.com.tr/urun/p/BP_104567',
    });

    const res = await fetchItemLivePrice(item, { fetchImpl: fetchMock });
    expect(res).toEqual({
      priceValue: 189.9,
      priceText: '189,90 TL',
      inStock: false,
      merchantName: 'Watsons',
    });
  });

  it('enforces concurrency limit and fails soft on network/WAF errors', async () => {
    let inFlight = 0;
    let maxInFlight = 0;

    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 15));
      inFlight -= 1;

      const urlStr = String(url);
      if (urlStr.includes('contentId=2')) {
        throw new Error('Network error');
      }
      if (urlStr.includes('contentId=4')) {
        return jsonResponse({}, false, 403);
      }
      const match = urlStr.match(/contentId=(\d+)/);
      const id = Number(match?.[1] ?? 1);
      return jsonResponse({
        result: {
          inStock: true,
          merchantListing: {
            winnerVariant: {
              price: {
                sellingPrice: { value: id * 100, text: `${id * 100},00 TL` },
              },
            },
          },
        },
      });
    }) as unknown as typeof fetch;

    const items = [1, 2, 3, 4, 5, 6].map((n) =>
      makeItem({
        id: `item_${n}`,
        productId: String(n),
        productUrl: `https://www.trendyol.com/m/u-p-${n}`,
      })
    );

    const results = await fetchCartPricesBatch(items, {
      concurrency: 3,
      fetchImpl: fetchMock,
    });

    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(results['item_1']?.priceValue).toBe(100);
    expect(results['item_2']).toBeUndefined();
    expect(results['item_3']?.priceValue).toBe(300);
    expect(results['item_4']).toBeUndefined();
    expect(results['item_5']?.priceValue).toBe(500);
    expect(results['item_6']?.priceValue).toBe(600);
  });

  it('checks isCartPriceStale with 6-hour TTL', () => {
    const now = Date.parse('2026-12-21T12:00:00.000Z');

    // Empty cart is never stale
    expect(isCartPriceStale(makeCart({ items: [], lastPriceCheckedAt: null }), now)).toBe(false);

    // Never checked -> stale
    expect(isCartPriceStale(makeCart({ lastPriceCheckedAt: null }), now)).toBe(true);

    // Checked 2 hours ago -> fresh
    const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000).toISOString();
    expect(isCartPriceStale(makeCart({ lastPriceCheckedAt: twoHoursAgo }), now)).toBe(false);

    // Checked exactly 6 hours ago -> stale
    const sixHoursAgo = new Date(now - PRICE_CACHE_TTL_MS).toISOString();
    expect(isCartPriceStale(makeCart({ lastPriceCheckedAt: sixHoursAgo }), now)).toBe(true);
  });

  it('extracts merchantId and merchantName from Trendyol product-detail JSON', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        result: {
          inStock: true,
          merchantListing: {
            merchant: {
              id: 968,
              name: 'Altınyıldız Classics',
            },
            winnerVariant: {
              inStock: true,
              price: {
                sellingPrice: { value: 599.9, text: '599,90 TL' },
              },
            },
          },
        },
      })
    ) as unknown as typeof fetch;

    const res = await fetchItemLivePrice(makeItem(), { fetchImpl: fetchMock });
    expect(res).toEqual({
      priceValue: 599.9,
      priceText: '599,90 TL',
      inStock: true,
      merchantId: '968',
      merchantName: 'Altınyıldız Classics',
    });
  });

  it('includes merchant lock check and allowDifferentMerchant flag in trendyolAdapter.buildFastAddToCartScript', () => {
    const lockedScript = trendyolAdapter.buildFastAddToCartScript!(
      makeItem({ merchantId: '968', allowDifferentMerchant: false })
    );
    expect(lockedScript).toContain('"allowDifferentMerchant":false');
    expect(lockedScript).toContain('Kayıtlı satıcı değişmiş');
    expect(lockedScript).toContain('!seed.allowDifferentMerchant');

    const allowedScript = trendyolAdapter.buildFastAddToCartScript!(
      makeItem({ merchantId: '968', allowDifferentMerchant: true })
    );
    expect(allowedScript).toContain('"allowDifferentMerchant":true');
  });

  it('does not silently fall back to winnerVariant price/stock when specified variantLabel does not match', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        result: {
          inStock: true,
          price: { sellingPrice: { value: 999, text: '999,00 TL' } },
          merchantListing: {
            merchant: { id: 100, name: 'Test Satıcı' },
            winnerVariant: {
              inStock: true,
              price: { sellingPrice: { value: 499, text: '499,00 TL' } },
            },
            variants: [
              {
                value: 'S',
                inStock: true,
                price: { sellingPrice: { value: 499, text: '499,00 TL' } },
              },
            ],
          },
        },
      })
    ) as unknown as typeof fetch;

    const item = makeItem({ variantLabel: 'XXL' });
    const res = await fetchItemLivePrice(item, { fetchImpl: fetchMock });

    expect(res).toEqual({
      priceValue: null,
      priceText: null,
      inStock: null,
      merchantId: '100',
      merchantName: 'Test Satıcı',
    });
  });

  it('prefers out-of-stock token match when multi-token variant has an out-of-stock token', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        result: {
          inStock: true,
          merchantListing: {
            variants: [
              {
                value: 'Siyah',
                inStock: true,
                price: { sellingPrice: { value: 300, text: '300,00 TL' } },
              },
              {
                value: 'M',
                inStock: false,
                price: { sellingPrice: { value: 300, text: '300,00 TL' } },
              },
            ],
          },
        },
      })
    ) as unknown as typeof fetch;

    const item = makeItem({ variantLabel: 'Siyah / M' });
    const res = await fetchItemLivePrice(item, { fetchImpl: fetchMock });

    expect(res?.inStock).toBe(false);
  });
});

describe('CartRepository.applyCartPriceUpdates & getCartSavedPriceComparison', () => {
  it('preserves savedPriceValue while updating priceValue, inStock, and lastPriceCheckedAt without bumping updatedAt', async () => {
    const repo = new CartRepository(createMemoryStorage());
    const cart = await repo.createCart({
      name: 'İndirim Takibi',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/m/ayakkabi-p-101',
          productId: '101',
          title: 'Ayakkabı',
          priceValue: 1000,
          priceText: '1.000,00 TL',
          quantity: 2,
        },
      ],
    });

    const originalUpdatedAt = cart.updatedAt;
    const itemId = cart.items[0].id;
    expect(cart.items[0].savedPriceValue).toBe(1000);
    expect(cart.items[0].savedPriceText).toBe('1.000,00 TL');

    const checkedAt1 = '2026-12-21T14:00:00.000Z';
    const updated1 = await repo.applyCartPriceUpdates(
      cart.id,
      {
        [itemId]: {
          priceValue: 850,
          priceText: '850,00 TL',
          inStock: false,
          checkedAt: checkedAt1,
        },
      },
      checkedAt1
    );

    expect(updated1?.updatedAt).toBe(originalUpdatedAt);
    expect(updated1?.lastPriceCheckedAt).toBe(checkedAt1);
    expect(updated1?.items[0].savedPriceValue).toBe(1000);
    expect(updated1?.items[0].priceValue).toBe(850);
    expect(updated1?.items[0].priceText).toBe('850,00 TL');
    expect(updated1?.items[0].inStock).toBe(false);
    expect(updated1?.items[0].priceCheckedAt).toBe(checkedAt1);

    // Subsequent failed price fetch (null) must NOT wipe existing priceValue
    const checkedAt2 = '2026-12-21T20:00:00.000Z';
    const updated2 = await repo.applyCartPriceUpdates(
      cart.id,
      {
        [itemId]: {
          priceValue: null,
          priceText: null,
          inStock: true,
          checkedAt: checkedAt2,
        },
      },
      checkedAt2
    );

    expect(updated2?.items[0].priceValue).toBe(850);
    expect(updated2?.items[0].savedPriceValue).toBe(1000);
    expect(updated2?.items[0].inStock).toBe(true);

    const comparison = getCartSavedPriceComparison(updated1!.items);
    expect(comparison).toEqual({
      currentTotal: 1700,
      savedTotal: 2000,
      diff: -300,
      outOfStockCount: 1,
      hasBaseline: true,
    });
  });

  it('backfills savedPriceValue on older saved items that lack it', async () => {
    const storage = createMemoryStorage();
    const legacyCart: SavedCart = {
      id: 'legacy_1',
      name: 'Eski Sepet',
      store: 'trendyol',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      items: [
        {
          id: 'legacy_item_1',
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/m/canta-p-202',
          productId: '202',
          title: 'Çanta',
          priceValue: 600,
          priceText: '600,00 TL',
          quantity: 1,
          addedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
    await storage.setItem('multiple_shopping:carts:v1', JSON.stringify([legacyCart]));

    const repo = new CartRepository(storage);
    const checkedAt = '2026-12-21T15:00:00.000Z';
    const updated = await repo.applyCartPriceUpdates(
      'legacy_1',
      {
        legacy_item_1: {
          priceValue: 720,
          priceText: '720,00 TL',
          inStock: true,
          checkedAt,
        },
      },
      checkedAt
    );

    expect(updated?.items[0].savedPriceValue).toBe(600);
    expect(updated?.items[0].savedPriceText).toBe('600,00 TL');
    expect(updated?.items[0].priceValue).toBe(720);
  });

  it('detects merchant changes with hasMerchantChanged and keeps original merchantName in applyCartPriceUpdates', async () => {
    const repo = new CartRepository(createMemoryStorage());
    const cart = await repo.createCart({
      name: 'Satıcı Takibi',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/m/gomlek-p-303',
          productId: '303',
          merchantId: '100',
          merchantName: 'Altınyıldız Classics',
          title: 'Gömlek',
          priceValue: 400,
          priceText: '400,00 TL',
          quantity: 1,
        },
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/m/pantolon-p-404',
          productId: '404',
          merchantId: '200',
          merchantName: null,
          title: 'Pantolon',
          priceValue: 700,
          priceText: '700,00 TL',
          quantity: 1,
        },
      ],
    });

    const [shirt, pants] = cart.items;
    expect(hasMerchantChanged(shirt)).toBe(false);

    const checkedAt = '2026-12-21T16:00:00.000Z';
    const updated = await repo.applyCartPriceUpdates(
      cart.id,
      {
        [shirt.id]: {
          priceValue: 420,
          priceText: '420,00 TL',
          inStock: true,
          currentMerchantId: '999',
          currentMerchantName: 'Farklı Mağaza',
          checkedAt,
        },
        [pants.id]: {
          priceValue: 700,
          priceText: '700,00 TL',
          inStock: true,
          currentMerchantId: '200',
          currentMerchantName: 'Mavi',
          checkedAt,
        },
      },
      checkedAt
    );

    const updatedShirt = updated!.items.find((i) => i.id === shirt.id)!;
    const updatedPants = updated!.items.find((i) => i.id === pants.id)!;

    // Original merchantName preserved while recording new currentMerchantName -> changed!
    expect(updatedShirt.merchantName).toBe('Altınyıldız Classics');
    expect(updatedShirt.currentMerchantId).toBe('999');
    expect(updatedShirt.currentMerchantName).toBe('Farklı Mağaza');
    expect(hasMerchantChanged(updatedShirt)).toBe(true);
    // Merchant lock (allowDifferentMerchant = false) must NOT overwrite priceValue/priceText/inStock
    expect(updatedShirt.priceValue).toBe(400);
    expect(updatedShirt.priceText).toBe('400,00 TL');
    expect(updatedShirt.inStock).toBeUndefined();

    // When allowDifferentMerchant is true, priceValue/priceText/inStock SHOULD update
    await repo.toggleItemAllowDifferentMerchant(cart.id, shirt.id);
    const updatedAllowed = await repo.applyCartPriceUpdates(
      cart.id,
      {
        [shirt.id]: {
          priceValue: 420,
          priceText: '420,00 TL',
          inStock: false,
          currentMerchantId: '999',
          currentMerchantName: 'Farklı Mağaza',
          checkedAt,
        },
      },
      checkedAt
    );
    const allowedShirt = updatedAllowed!.items.find((i) => i.id === shirt.id)!;
    expect(allowedShirt.priceValue).toBe(420);
    expect(allowedShirt.priceText).toBe('420,00 TL');
    expect(allowedShirt.inStock).toBe(false);

    // Null merchantName backfilled when merchantId matches -> unchanged!
    expect(updatedPants.merchantName).toBe('Mavi');
    expect(updatedPants.currentMerchantName).toBe('Mavi');
    expect(hasMerchantChanged(updatedPants)).toBe(false);

    // Case-insensitive Turkish name match should not trigger false positive
    expect(
      hasMerchantChanged(
        makeItem({
          merchantId: null,
          merchantName: 'İSTANBUL MODA',
          currentMerchantName: 'istanbul moda',
        })
      )
    ).toBe(false);
  });
});
