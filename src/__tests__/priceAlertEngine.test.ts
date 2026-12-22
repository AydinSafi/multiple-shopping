import { describe, expect, it } from 'vitest';
import {
  formatCartNotification,
  isMeaningfulPriceDrop,
  readPriceAlertState,
  runPriceAlertCheck,
  type ItemPriceAlert,
} from '../notifications/priceAlertEngine';
import { CartRepository } from '../storage/cartRepository';
import { createMemoryStorage } from '../storage/storageDriver';
import type { ItemLivePriceResult } from '../stores/priceChecker';
import type { CartItem } from '../types/cart';

function makeFetchBatch(map: Record<string, ItemLivePriceResult>) {
  return async (items: CartItem[]): Promise<Record<string, ItemLivePriceResult>> => {
    const out: Record<string, ItemLivePriceResult> = {};
    for (const item of items) {
      if (map[item.id]) {
        out[item.id] = map[item.id];
      }
    }
    return out;
  };
}

describe('priceAlertEngine', () => {
  it('applies meaningful price-drop thresholds (>= 5 TL OR >= 1%)', () => {
    // 100 -> 99 is 1 TL but 1% -> meaningful
    expect(isMeaningfulPriceDrop(100, 99)).toBe(true);
    // 100 -> 99.5 is 0.5 TL and 0.5% -> ignored
    expect(isMeaningfulPriceDrop(100, 99.5)).toBe(false);
    // 1000 -> 995 is 5 TL and 0.5% -> meaningful
    expect(isMeaningfulPriceDrop(1000, 995)).toBe(true);
    // 1000 -> 996 is 4 TL and 0.4% -> ignored
    expect(isMeaningfulPriceDrop(1000, 996)).toBe(false);
    // Price increase or invalid values -> ignored
    expect(isMeaningfulPriceDrop(500, 520)).toBe(false);
    expect(isMeaningfulPriceDrop(0, 100)).toBe(false);
    expect(isMeaningfulPriceDrop(100, 0)).toBe(false);
  });

  it('detects meaningful price drops, ignores trivial drops, and persists updated prices + lastCheckedAt', async () => {
    const storage = createMemoryStorage();
    const repo = new CartRepository(storage);

    const cart = await repo.createCart({
      name: 'Kışlıklar',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/p-1001',
          productId: '1001',
          title: 'Yün Kazak',
          priceValue: 1000,
          priceText: '1.000,00 TL',
          inStock: true,
          quantity: 1,
        },
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/p-1002',
          productId: '1002',
          title: 'Kışlık Bere',
          priceValue: 1000,
          priceText: '1.000,00 TL',
          inStock: true,
          quantity: 1,
        },
      ],
    });

    const [kazak, bere] = cart.items;
    const now = new Date('2026-12-22T12:00:00.000Z');

    const result = await runPriceAlertCheck({
      repository: repo,
      storage,
      now,
      fetchBatch: makeFetchBatch({
        [kazak.id]: { priceValue: 850, priceText: '850,00 TL', inStock: true },
        [bere.id]: { priceValue: 997, priceText: '997,00 TL', inStock: true }, // 3 TL / 0.3% -> below threshold
      }),
    });

    expect(result.checkedCartsCount).toBe(1);
    expect(result.checkedItemsCount).toBe(2);
    expect(result.updatedItemsCount).toBe(2);
    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0]).toMatchObject({
      type: 'price_drop',
      cartId: cart.id,
      itemId: kazak.id,
      previousPrice: 1000,
      newPrice: 850,
      dropAmount: 150,
    });
    expect(result.notifications).toHaveLength(1);
    expect(result.notifications[0].data).toEqual({ cartId: cart.id });

    // CartRepository persisted updated price
    const updatedCart = await repo.getCart(cart.id);
    expect(updatedCart?.items.find((i) => i.id === kazak.id)?.priceValue).toBe(850);

    // State persisted lastCheckedAt
    const state = await readPriceAlertState(storage);
    expect(state.lastCheckedAt).toBe(now.toISOString());
    expect(state.items[kazak.id]?.lastNotifiedPrice).toBe(850);
  });

  it('detects back-in-stock transitions and deduplicates repeated checks', async () => {
    const storage = createMemoryStorage();
    const repo = new CartRepository(storage);

    const cart = await repo.createCart({
      name: 'Kozmetik',
      store: 'watsons',
      items: [
        {
          store: 'watsons',
          productUrl: 'https://www.watsons.com.tr/p/BP_555',
          productId: '555',
          title: 'Güneş Kremi 50 SPF',
          priceValue: 400,
          priceText: '400,00 TL',
          inStock: false,
          quantity: 1,
        },
      ],
    });
    const [cream] = cart.items;

    // First check: back in stock -> should notify
    const first = await runPriceAlertCheck({
      repository: repo,
      storage,
      now: new Date('2026-12-22T10:00:00.000Z'),
      fetchBatch: makeFetchBatch({
        [cream.id]: { priceValue: 400, priceText: '400,00 TL', inStock: true },
      }),
    });

    expect(first.alerts).toHaveLength(1);
    expect(first.alerts[0].type).toBe('back_in_stock');
    expect(first.notifications[0].title).toContain('Tekrar Stokta');

    // Second check with same inStock: true -> should NOT notify again
    const second = await runPriceAlertCheck({
      repository: repo,
      storage,
      now: new Date('2026-12-22T16:00:00.000Z'),
      fetchBatch: makeFetchBatch({
        [cream.id]: { priceValue: 400, priceText: '400,00 TL', inStock: true },
      }),
    });

    expect(second.alerts).toHaveLength(0);
    expect(second.notifications).toHaveLength(0);

    // Goes out of stock again, then returns -> should notify again
    await runPriceAlertCheck({
      repository: repo,
      storage,
      now: new Date('2026-12-22T20:00:00.000Z'),
      fetchBatch: makeFetchBatch({
        [cream.id]: { priceValue: 400, priceText: '400,00 TL', inStock: false },
      }),
    });

    const fourth = await runPriceAlertCheck({
      repository: repo,
      storage,
      now: new Date('2026-12-23T08:00:00.000Z'),
      fetchBatch: makeFetchBatch({
        [cream.id]: { priceValue: 400, priceText: '400,00 TL', inStock: true },
      }),
    });

    expect(fourth.alerts).toHaveLength(1);
    expect(fourth.alerts[0].type).toBe('back_in_stock');
  });

  it('suppresses alerts when locked merchant mismatches, and allows when allowDifferentMerchant is true', async () => {
    const storage = createMemoryStorage();
    const repo = new CartRepository(storage);

    const cart = await repo.createCart({
      name: 'Elektronik',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/p-2001',
          productId: '2001',
          merchantId: 'M-ORIG',
          merchantName: 'Resmi Satıcı',
          allowDifferentMerchant: false,
          title: 'Kulaklık Locked',
          priceValue: 2000,
          inStock: true,
          quantity: 1,
        },
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/p-2002',
          productId: '2002',
          merchantId: 'M-ORIG',
          merchantName: 'Resmi Satıcı',
          allowDifferentMerchant: true,
          title: 'Kulaklık Flexible',
          priceValue: 2000,
          inStock: true,
          quantity: 1,
        },
      ],
    });
    const [locked, flexible] = cart.items;

    const result = await runPriceAlertCheck({
      repository: repo,
      storage,
      fetchBatch: makeFetchBatch({
        [locked.id]: {
          priceValue: 1500,
          priceText: '1.500,00 TL',
          inStock: true,
          merchantId: 'M-OTHER',
          merchantName: 'Başka Satıcı',
        },
        [flexible.id]: {
          priceValue: 1500,
          priceText: '1.500,00 TL',
          inStock: true,
          merchantId: 'M-OTHER',
          merchantName: 'Başka Satıcı',
        },
      }),
    });

    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0].itemId).toBe(flexible.id);
  });

  it('deduplicates price drops across bounce back and re-notifies only on a deeper drop', async () => {
    const storage = createMemoryStorage();
    const repo = new CartRepository(storage);

    const cart = await repo.createCart({
      name: 'Spor',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/p-3001',
          productId: '3001',
          title: 'Koşu Ayakkabısı',
          priceValue: 1000,
          inStock: true,
          quantity: 1,
        },
      ],
    });
    const [shoe] = cart.items;

    // 1000 -> 900: notifies
    const check1 = await runPriceAlertCheck({
      repository: repo,
      storage,
      fetchBatch: makeFetchBatch({ [shoe.id]: { priceValue: 900, inStock: true } }),
    });
    expect(check1.alerts).toHaveLength(1);

    // 900 -> 960: price went up, no alert
    const check2 = await runPriceAlertCheck({
      repository: repo,
      storage,
      fetchBatch: makeFetchBatch({ [shoe.id]: { priceValue: 960, inStock: true } }),
    });
    expect(check2.alerts).toHaveLength(0);

    // 960 -> 900: same price already notified -> deduplicated
    const check3 = await runPriceAlertCheck({
      repository: repo,
      storage,
      fetchBatch: makeFetchBatch({ [shoe.id]: { priceValue: 900, inStock: true } }),
    });
    expect(check3.alerts).toHaveLength(0);

    // 900 -> 800: deeper drop -> notifies again
    const check4 = await runPriceAlertCheck({
      repository: repo,
      storage,
      fetchBatch: makeFetchBatch({ [shoe.id]: { priceValue: 800, inStock: true } }),
    });
    expect(check4.alerts).toHaveLength(1);
    expect(check4.alerts[0].newPrice).toBe(800);
  });

  it('formats single and grouped Turkish notifications cleanly', () => {
    const cart = { id: 'cart_1', name: 'Haftalık Alışveriş' };

    const singleDrop: ItemPriceAlert[] = [
      {
        type: 'price_drop',
        cartId: cart.id,
        cartName: cart.name,
        itemId: 'i1',
        itemTitle: 'Filtre Kahve 1 kg',
        previousPrice: 500,
        newPrice: 400,
        dropAmount: 100,
        dropPercent: 20,
      },
    ];
    const singlePayload = formatCartNotification(cart, singleDrop);
    expect(singlePayload).not.toBeNull();
    expect(singlePayload?.title).toBe('Fiyat Düştü · Haftalık Alışveriş');
    expect(singlePayload?.body).toContain('Filtre Kahve 1 kg');
    expect(singlePayload?.body).toContain('500 TL → 400 TL');
    expect(singlePayload?.body).toContain('%20 indirim');
    expect(singlePayload?.data).toEqual({ cartId: 'cart_1' });

    const multiDrops: ItemPriceAlert[] = [
      ...singleDrop,
      {
        type: 'price_drop',
        cartId: cart.id,
        cartName: cart.name,
        itemId: 'i2',
        itemTitle: 'Zeytinyağı 2 L',
        previousPrice: 800,
        newPrice: 720,
        dropAmount: 80,
        dropPercent: 10,
      },
      {
        type: 'price_drop',
        cartId: cart.id,
        cartName: cart.name,
        itemId: 'i3',
        itemTitle: 'Çay 1 kg',
        previousPrice: 300,
        newPrice: 270,
        dropAmount: 30,
        dropPercent: 10,
      },
    ];
    const groupedPayload = formatCartNotification(cart, multiDrops);
    expect(groupedPayload?.title).toBe('Haftalık Alışveriş: 3 üründe indirim');
    expect(groupedPayload?.body).toContain('ve 1 ürün daha');
    expect(groupedPayload?.data).toEqual({ cartId: 'cart_1' });
  });
});
