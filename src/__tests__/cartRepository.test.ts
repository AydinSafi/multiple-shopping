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

  it('keeps same product with different merchantId separate in mergeItems', async () => {
    const repo = createRepo();
    const cart = await repo.createCart({ name: 'Farklı Satıcılar', store: 'trendyol' });

    await repo.addItemToCart(cart.id, {
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/marka/kazak-p-777?merchantId=100',
      productId: '777',
      merchantId: '100',
      variantLabel: 'M',
      title: 'Kazak',
      quantity: 1,
    });

    const updated = await repo.addItemToCart(cart.id, {
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/marka/kazak-p-777?merchantId=200',
      productId: '777',
      merchantId: '200',
      variantLabel: 'M',
      title: 'Kazak',
      quantity: 2,
    });

    expect(updated?.items).toHaveLength(2);
    expect(updated?.items.find((i) => i.merchantId === '100')?.quantity).toBe(1);
    expect(updated?.items.find((i) => i.merchantId === '200')?.quantity).toBe(2);
  });

  it('resets lastPriceCheckedAt to null on replaceCartItems', async () => {
    const repo = createRepo();
    const cart = await repo.createCart({
      name: 'Güncelleme',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/m/u-p-10',
          productId: '10',
          title: 'Eski Ürün',
          quantity: 1,
        },
      ],
    });
    const checkedAt = '2026-12-21T12:00:00.000Z';
    await repo.applyCartPriceUpdates(
      cart.id,
      { [cart.items[0].id]: { priceValue: 100, priceText: '100,00 TL', checkedAt } },
      checkedAt
    );
    expect((await repo.getCart(cart.id))?.lastPriceCheckedAt).toBe(checkedAt);

    const replaced = await repo.replaceCartItems(cart.id, [
      {
        store: 'trendyol',
        productUrl: 'https://www.trendyol.com/m/u-p-20',
        productId: '20',
        title: 'Yeni Ürün',
        quantity: 1,
      },
    ]);
    expect(replaced?.lastPriceCheckedAt).toBeNull();
  });

  it('rejects javascript: URLs and mismatched store items in importBackupJson', async () => {
    const repo = createRepo();
    const maliciousBackup = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-21T12:00:00.000Z',
      carts: [
        {
          id: 'bad_cart',
          name: 'Kötü Sepet',
          store: 'trendyol',
          items: [
            {
              store: 'trendyol',
              productUrl: 'javascript:alert(1)',
              title: 'XSS',
              quantity: 1,
            },
          ],
        },
      ],
    });

    await expect(repo.importBackupJson(maliciousBackup)).rejects.toThrow(
      'Yedekte geçerli sepet bulunamadı.'
    );

    const mixedBackup = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-21T12:00:00.000Z',
      carts: [
        {
          id: 'mixed_cart',
          name: 'Karışık Sepet',
          store: 'trendyol',
          items: [
            {
              store: 'trendyol',
              productUrl: 'javascript:alert(1)',
              title: 'XSS',
              quantity: 1,
            },
            {
              store: 'hepsiburada',
              productUrl: 'https://www.hepsiburada.com/x-p-HBCV1',
              title: 'Yanlış Mağaza',
              quantity: 1,
            },
            {
              store: 'trendyol',
              productUrl: 'https://www.trendyol.com/marka/urun-p-123',
              productId: '123',
              title: 'Geçerli Ürün',
              quantity: 1,
            },
          ],
        },
      ],
    });

    const result = await repo.importBackupJson(mixedBackup);
    expect(result.importedCount).toBe(1);
    const [imported] = await repo.listCarts();
    expect(imported.items).toHaveLength(1);
    expect(imported.items[0].productUrl).toBe('https://www.trendyol.com/marka/urun-p-123');
    expect(imported.items[0].store).toBe('trendyol');
  });

  it('does not wipe corrupt storage JSON on a write attempt while listCarts stays resilient', async () => {
    const storage = createMemoryStorage();
    const corruptRaw = '{not-valid-json';
    await storage.setItem('multiple_shopping:carts:v1', corruptRaw);

    const repo = new CartRepository(storage);

    // listCarts stays resilient and returns [] without touching storage
    expect(await repo.listCarts()).toEqual([]);
    expect(await storage.getItem('multiple_shopping:carts:v1')).toBe(corruptRaw);

    // Mutating write throws instead of overwriting corrupt storage with []
    await expect(
      repo.createCart({ name: 'Yeni Sepet', store: 'trendyol' })
    ).rejects.toThrow('Kayıtlı sepet verisi okunamadı (bozuk JSON).');
    expect(await storage.getItem('multiple_shopping:carts:v1')).toBe(corruptRaw);
  });

  it('clears stale inStock, currentMerchantId, and currentMerchantName when merging fresh incoming items', async () => {
    const repo = createRepo();
    const cart = await repo.createCart({
      name: 'Stok Temizleme',
      store: 'trendyol',
      items: [
        {
          store: 'trendyol',
          productUrl: 'https://www.trendyol.com/m/urun-p-444',
          productId: '444',
          merchantId: '100',
          merchantName: 'Asıl Satıcı',
          title: 'Ürün',
          priceValue: 250,
          priceText: '250,00 TL',
          quantity: 1,
        },
      ],
    });
    const itemId = cart.items[0].id;
    const checkedAt = '2026-12-21T10:00:00.000Z';
    await repo.applyCartPriceUpdates(
      cart.id,
      {
        [itemId]: {
          priceValue: 300,
          priceText: '300,00 TL',
          inStock: false,
          currentMerchantId: '999',
          currentMerchantName: 'Eski Farklı Satıcı',
          checkedAt,
        },
      },
      checkedAt
    );

    // Merging a fresh incoming item without price-check fields clears stale metadata
    const merged = await repo.addItemToCart(cart.id, {
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/m/urun-p-444',
      productId: '444',
      merchantId: '100',
      title: 'Ürün',
      quantity: 1,
    });
    expect(merged?.items).toHaveLength(1);
    expect(merged?.items[0].quantity).toBe(2);
    expect(merged?.items[0].inStock).toBeNull();
    expect(merged?.items[0].currentMerchantId).toBeNull();
    expect(merged?.items[0].currentMerchantName).toBeNull();
  });

  it('ignores non-positive priceValue and savedPriceValue in importBackupJson', async () => {
    const repo = createRepo();
    const backup = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-21T12:00:00.000Z',
      carts: [
        {
          id: 'non_positive_prices',
          name: 'Fiyat Testi',
          store: 'trendyol',
          items: [
            {
              store: 'trendyol',
              productUrl: 'https://www.trendyol.com/marka/urun-p-555',
              productId: '555',
              title: 'Negatif Fiyatlı',
              priceValue: -50,
              savedPriceValue: 0,
              quantity: 1,
            },
          ],
        },
      ],
    });

    const result = await repo.importBackupJson(backup);
    expect(result.importedCount).toBe(1);
    const [imported] = await repo.listCarts();
    expect(imported.items[0].priceValue).toBeNull();
    expect(imported.items[0].savedPriceValue).toBeNull();
  });

  it('persists and sanitizes favoriteStores in getSettings and updateSettings', async () => {
    const storage = createMemoryStorage();
    const repo = new CartRepository(storage);

    // Default is empty array
    const initial = await repo.getSettings();
    expect(initial.favoriteStores).toEqual([]);

    // updateSettings persists valid store IDs, deduplicating and filtering invalid entries
    const updated = await repo.updateSettings({
      favoriteStores: ['trendyol', 'hepsiburada', 'trendyol', 'INVALID ID!', '', 'amazon'],
    });
    expect(updated.favoriteStores).toEqual(['trendyol', 'hepsiburada', 'amazon']);

    const reloaded = await repo.getSettings();
    expect(reloaded.favoriteStores).toEqual(['trendyol', 'hepsiburada', 'amazon']);

    // getSettings sanitizes corrupt / non-array / mixed favoriteStores from raw storage
    await storage.setItem(
      'multiple_shopping:settings:v1',
      JSON.stringify({
        syncMode: 'merge',
        favoriteStores: ['gratis', 123, null, 'gratis', 'Bad Store', 'watsons'],
      })
    );
    const sanitized = await repo.getSettings();
    expect(sanitized.syncMode).toBe('merge');
    expect(sanitized.favoriteStores).toEqual(['gratis', 'watsons']);

    await storage.setItem(
      'multiple_shopping:settings:v1',
      JSON.stringify({ favoriteStores: 'not-an-array' })
    );
    expect((await repo.getSettings()).favoriteStores).toEqual([]);
  });

  it('defaults, persists, and sanitizes themeMode in getSettings and updateSettings', async () => {
    const storage = createMemoryStorage();
    const repo = new CartRepository(storage);

    expect(DEFAULT_APP_SETTINGS.themeMode).toBe('system');
    expect((await repo.getSettings()).themeMode).toBe('system');

    const darkSettings = await repo.updateSettings({ themeMode: 'dark' });
    expect(darkSettings.themeMode).toBe('dark');
    expect((await repo.getSettings()).themeMode).toBe('dark');

    const lightSettings = await repo.updateSettings({ themeMode: 'light' });
    expect(lightSettings.themeMode).toBe('light');
    expect((await repo.getSettings()).themeMode).toBe('light');

    // Invalid value passed to updateSettings falls back to 'system'
    const sanitizedUpdate = await repo.updateSettings({
      themeMode: 'sepia' as unknown as 'system',
    });
    expect(sanitizedUpdate.themeMode).toBe('system');
    expect((await repo.getSettings()).themeMode).toBe('system');

    // Corrupt/invalid value in raw storage falls back to 'system' on getSettings
    await storage.setItem(
      'multiple_shopping:settings:v1',
      JSON.stringify({ themeMode: 'midnight' })
    );
    expect((await repo.getSettings()).themeMode).toBe('system');
  });
});
