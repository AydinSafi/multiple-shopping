import { describe, expect, it } from 'vitest';
import { CartRepository } from '../storage/cartRepository';
import { createMemoryStorage } from '../storage/storageDriver';
import { DEFAULT_APP_SETTINGS } from '../types/cart';

function createRepo() {
  return new CartRepository(createMemoryStorage());
}

describe('CartRepository', () => {
  it('defaults syncMode to replace and allowDifferentMerchant to false', async () => {
    expect(DEFAULT_APP_SETTINGS.allowDifferentMerchant).toBe(false);
    const repo = createRepo();
    const settings = await repo.getSettings();
    expect(settings.syncMode).toBe('replace');
    expect(settings.autoOpenStoreApp).toBe(false);
    expect(settings.allowDifferentMerchant).toBe(false);
  });

  it('creates carts and deduplicates identical products by incrementing quantity', async () => {
    const repo = createRepo();
    const cart = await repo.createCart({ name: 'Kışlık', store: 'trendyol' });

    await repo.addItemToCart(cart.id, {
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/marka/kazak-p-111',
      productId: '111',
      variantLabel: 'M',
      title: 'Kazak',
      quantity: 1,
    });

    const updated = await repo.addItemToCart(cart.id, {
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/marka/kazak-p-111',
      productId: '111',
      variantLabel: 'M',
      title: 'Kazak',
      quantity: 2,
    });

    expect(updated?.items).toHaveLength(1);
    expect(updated?.items[0].quantity).toBe(3);

    // Different variant stays separate
    const withDiffVariant = await repo.addItemToCart(cart.id, {
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/marka/kazak-p-111',
      productId: '111',
      variantLabel: 'L',
      title: 'Kazak',
      quantity: 1,
    });
    expect(withDiffVariant?.items).toHaveLength(2);
  });

  it('updates item quantity and removes when quantity <= 0', async () => {
    const repo = createRepo();
    const cart = await repo.createCart({
      name: 'Ev',
      store: 'hepsiburada',
      items: [
        {
          store: 'hepsiburada',
          productUrl: 'https://www.hepsiburada.com/supurge-p-HBCV1',
          productId: 'HBCV1',
          title: 'Süpürge',
          quantity: 1,
        },
      ],
    });
    const itemId = cart.items[0].id;

    const bumped = await repo.updateItemQuantity(cart.id, itemId, 4);
    expect(bumped?.items[0].quantity).toBe(4);

    const removed = await repo.updateItemQuantity(cart.id, itemId, 0);
    expect(removed?.items).toHaveLength(0);
  });

  it('duplicates carts and supports JSON backup export/import round-trip', async () => {
    const repoA = createRepo();
    const cart = await repoA.createCart({
      name: 'Hediye',
      store: 'trendyol',
      emoji: '🎁',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/marka/kupa-p-999',
          productId: '999',
          title: 'Kupa',
          priceValue: 149.9,
          priceText: '149,90 TL',
          quantity: 2,
        },
      ],
    });

    const copy = await repoA.duplicateCart(cart.id);
    expect(copy?.name).toBe('Hediye (Kopya)');
    expect(copy?.items).toHaveLength(1);
    expect(copy?.items[0].id).not.toBe(cart.items[0].id);

    const json = await repoA.exportBackupJson();

    const repoB = createRepo();
    const result = await repoB.importBackupJson(json);
    expect(result.importedCount).toBe(2);
    const loaded = await repoB.listCarts();
    expect(loaded).toHaveLength(2);
  });

  it('pins favorite carts to the top of the list and persists pin state', async () => {
    const repo = createRepo();
    const first = await repo.createCart({ name: 'İlk Sepet', store: 'trendyol' });
    await new Promise((r) => setTimeout(r, 10));
    const second = await repo.createCart({ name: 'Son Sepet', store: 'trendyol' });

    // Before pinning, newer cart is first
    let list = await repo.listCarts();
    expect(list[0].id).toBe(second.id);

    // Pin older cart -> moves to the very top
    await repo.togglePinCart(first.id);
    list = await repo.listCarts();
    expect(list[0].id).toBe(first.id);
    expect(list[0].isPinned).toBe(true);

    // Unpin -> returns to updatedAt order
    await repo.togglePinCart(first.id);
    list = await repo.listCarts();
    expect(list[0].id).toBe(second.id);
    expect(list[1].isPinned).toBe(false);
  });

  it('serializes concurrent writes without clobbering updates', async () => {
    const repo = createRepo();
    const cart = await repo.createCart({ name: 'Hızlı Ekleme', store: 'gratis' });

    await Promise.all([
      repo.addItemToCart(cart.id, {
        store: 'gratis',
        productUrl: 'https://www.gratis.com/urun-p-101',
        productId: '101',
        title: 'Maskara',
        quantity: 1,
      }),
      repo.addItemToCart(cart.id, {
        store: 'gratis',
        productUrl: 'https://www.gratis.com/urun-p-101',
        productId: '101',
        title: 'Maskara',
        quantity: 1,
      }),
      repo.addItemToCart(cart.id, {
        store: 'gratis',
        productUrl: 'https://www.gratis.com/urun-p-202',
        productId: '202',
        title: 'Ruj',
        quantity: 2,
      }),
    ]);

    const loaded = await repo.getCart(cart.id);
    expect(loaded?.items).toHaveLength(2);
    const mascara = loaded?.items.find((i) => i.productId === '101');
    const lipstick = loaded?.items.find((i) => i.productId === '202');
    expect(mascara?.quantity).toBe(2);
    expect(lipstick?.quantity).toBe(2);
  });

  it('preserves listingId, campaignId, variantId, and isPinned across merges and backup import', async () => {
    const repoA = createRepo();
    const cart = await repoA.createCart({
      name: 'Favori Sepet',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/a/b-p-555',
          productId: '555',
          merchantId: '100',
          listingId: 'list-1',
          campaignId: 61,
          variantId: 'var-xl',
          variantLabel: 'XL',
          title: 'Tişört',
          quantity: 1,
        },
      ],
    });
    await repoA.togglePinCart(cart.id);

    // Merging same product without listingId/campaignId/variantId must preserve existing values
    const merged = await repoA.addItemToCart(cart.id, {
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/a/b-p-555',
      productId: '555',
      variantLabel: 'XL',
      title: 'Tişört',
      quantity: 1,
    });
    expect(merged?.items[0].quantity).toBe(2);
    expect(merged?.items[0].listingId).toBe('list-1');
    expect(merged?.items[0].campaignId).toBe(61);
    expect(merged?.items[0].variantId).toBe('var-xl');

    const json = await repoA.exportBackupJson();
    const repoB = createRepo();
    await repoB.importBackupJson(json);
    const [imported] = await repoB.listCarts();
    expect(imported.isPinned).toBe(true);
    expect(imported.items[0].listingId).toBe('list-1');
    expect(imported.items[0].campaignId).toBe(61);
    expect(imported.items[0].variantId).toBe('var-xl');
  });

  it('toggles and persists per-item allowDifferentMerchant and preserves merchant fields across backup', async () => {
    const repo = createRepo();
    const cart = await repo.createCart({
      name: 'Satıcı Kilidi Testi',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/a/b-p-888',
          productId: '888',
          merchantId: '123',
          merchantName: 'Altınyıldız Classics',
          allowDifferentMerchant: false,
          title: 'Ceket',
          quantity: 1,
        },
      ],
    });
    const itemId = cart.items[0].id;
    expect(cart.items[0].allowDifferentMerchant).toBe(false);

    const toggledOn = await repo.toggleItemAllowDifferentMerchant(cart.id, itemId);
    expect(toggledOn?.items[0].allowDifferentMerchant).toBe(true);

    const reloaded = await repo.getCart(cart.id);
    expect(reloaded?.items[0].allowDifferentMerchant).toBe(true);
    expect(reloaded?.items[0].merchantName).toBe('Altınyıldız Classics');

    const json = await repo.exportBackupJson();
    const repoB = createRepo();
    await repoB.importBackupJson(json);
    const [imported] = await repoB.listCarts();
    expect(imported.items[0].merchantName).toBe('Altınyıldız Classics');
    expect(imported.items[0].allowDifferentMerchant).toBe(true);

    const toggledOff = await repo.toggleItemAllowDifferentMerchant(cart.id, itemId);
    expect(toggledOff?.items[0].allowDifferentMerchant).toBe(false);
  });
});
