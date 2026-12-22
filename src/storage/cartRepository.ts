import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type CartExportPayload,
  type CartItem,
  type NewCartItemInput,
  type SavedCart,
  type StoreId,
  type ThemeMode,
} from '../types/cart';
import { createId } from '../utils/id';
import type { KeyValueStorage } from './storageDriver';

const CARTS_STORAGE_KEY = 'multiple_shopping:carts:v1';
const SETTINGS_STORAGE_KEY = 'multiple_shopping:settings:v1';

const STORE_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

export function isValidStoreId(value: unknown): value is StoreId {
  return typeof value === 'string' && STORE_ID_RE.test(value);
}

function sanitizeFavoriteStores(value: unknown): StoreId[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<StoreId>();
  const result: StoreId[] = [];
  for (const entry of value) {
    if (isValidStoreId(entry) && !seen.has(entry)) {
      seen.add(entry);
      result.push(entry);
    }
  }
  return result;
}

function sanitizeThemeMode(value: unknown): ThemeMode {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value;
  }
  return DEFAULT_APP_SETTINGS.themeMode;
}

function normalizeUrlKey(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = '';
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.hostname.toLowerCase()}${cleanPath}`.replace(/^www\.|^m\./, '');
  } catch {
    return url.trim().toLowerCase();
  }
}

function isSameProduct(a: CartItem, b: NewCartItemInput): boolean {
  if (a.store !== b.store) return false;
  const variantA = (a.variantLabel ?? '').trim().toLowerCase();
  const variantB = (b.variantLabel ?? '').trim().toLowerCase();
  if (variantA !== variantB) return false;

  const merchantA = (a.merchantId ?? '').trim();
  const merchantB = (b.merchantId ?? '').trim();
  if (merchantA && merchantB && merchantA !== merchantB) return false;

  if (a.productId && b.productId) {
    return a.productId === b.productId;
  }
  return normalizeUrlKey(a.productUrl) === normalizeUrlKey(b.productUrl);
}

function sortCarts(carts: SavedCart[]): SavedCart[] {
  return [...carts].sort((a, b) => {
    const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export interface ItemPriceUpdate {
  priceValue?: number | null;
  priceText?: string | null;
  inStock?: boolean | null;
  imageUrl?: string | null;
  currentMerchantId?: string | null;
  currentMerchantName?: string | null;
  checkedAt: string;
}

function mergeItems(existing: CartItem[], incoming: NewCartItemInput[], now: string): CartItem[] {
  const result = existing.map((item) => ({ ...item }));
  for (const input of incoming) {
    const qty = Math.max(1, Math.floor(input.quantity || 1));
    const matchIndex = result.findIndex((item) => isSameProduct(item, input));
    if (matchIndex >= 0) {
      const current = result[matchIndex];
      result[matchIndex] = {
        ...current,
        quantity: current.quantity + qty,
        priceText: input.priceText ?? current.priceText,
        priceValue: input.priceValue ?? current.priceValue,
        savedPriceValue:
          current.savedPriceValue ??
          current.priceValue ??
          input.savedPriceValue ??
          input.priceValue ??
          null,
        savedPriceText:
          current.savedPriceText ??
          current.priceText ??
          input.savedPriceText ??
          input.priceText ??
          null,
        imageUrl: input.imageUrl ?? current.imageUrl,
        merchantId: input.merchantId ?? current.merchantId,
        merchantName: input.merchantName ?? current.merchantName,
        inStock: typeof input.inStock === 'boolean' ? input.inStock : null,
        currentMerchantId: input.currentMerchantId ?? null,
        currentMerchantName: input.currentMerchantName ?? null,
        allowDifferentMerchant:
          typeof input.allowDifferentMerchant === 'boolean'
            ? input.allowDifferentMerchant
            : current.allowDifferentMerchant,
        listingId: input.listingId ?? current.listingId,
        campaignId: input.campaignId ?? current.campaignId,
        variantId: input.variantId ?? current.variantId,
      };
    } else {
      result.push({
        ...input,
        savedPriceValue: input.savedPriceValue ?? input.priceValue ?? null,
        savedPriceText: input.savedPriceText ?? input.priceText ?? null,
        id: createId('item'),
        quantity: qty,
        addedAt: now,
      });
    }
  }
  return result;
}

export class CartRepository {
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: KeyValueStorage) {}

  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private parseRawCarts(raw: string | null, throwOnCorrupt: boolean): SavedCart[] {
    if (!raw || raw.trim().length === 0) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        if (throwOnCorrupt) {
          throw new Error('Kayıtlı sepet verisi okunamadı (bozuk JSON).');
        }
        return [];
      }
      return parsed.filter(
        (entry): entry is SavedCart =>
          Boolean(entry) &&
          typeof entry.id === 'string' &&
          typeof entry.name === 'string' &&
          isValidStoreId(entry.store) &&
          Array.isArray(entry.items)
      );
    } catch {
      if (throwOnCorrupt) {
        throw new Error('Kayıtlı sepet verisi okunamadı (bozuk JSON).');
      }
      return [];
    }
  }

  private async readCarts(): Promise<SavedCart[]> {
    const raw = await this.storage.getItem(CARTS_STORAGE_KEY);
    return this.parseRawCarts(raw, false);
  }

  private async readCartsForWrite(): Promise<SavedCart[]> {
    const raw = await this.storage.getItem(CARTS_STORAGE_KEY);
    return this.parseRawCarts(raw, true);
  }

  private async writeCarts(carts: SavedCart[]): Promise<void> {
    await this.storage.setItem(CARTS_STORAGE_KEY, JSON.stringify(carts));
  }

  async listCarts(): Promise<SavedCart[]> {
    await this.writeQueue.catch(() => undefined);
    const carts = await this.readCarts();
    return sortCarts(carts);
  }

  async togglePinCart(id: string): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const idx = carts.findIndex((c) => c.id === id);
      if (idx < 0) return null;
      const updated: SavedCart = {
        ...carts[idx],
        isPinned: !carts[idx].isPinned,
      };
      carts[idx] = updated;
      await this.writeCarts(carts);
      return updated;
    });
  }

  async getCart(id: string): Promise<SavedCart | null> {
    await this.writeQueue.catch(() => undefined);
    const carts = await this.readCarts();
    return carts.find((cart) => cart.id === id) ?? null;
  }

  async createCart(input: {
    name: string;
    store: StoreId;
    emoji?: string;
    notes?: string;
    items?: NewCartItemInput[];
  }): Promise<SavedCart> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const now = new Date().toISOString();
      const items = mergeItems([], input.items ?? [], now);

      const cart: SavedCart = {
        id: createId('cart'),
        name: input.name.trim() || 'Yeni Sepet',
        store: input.store,
        emoji: input.emoji ?? '🛒',
        notes: input.notes?.trim() || undefined,
        items,
        createdAt: now,
        updatedAt: now,
      };

      await this.writeCarts([cart, ...carts]);
      return cart;
    });
  }

  async renameCart(id: string, name: string, emoji?: string): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const idx = carts.findIndex((cart) => cart.id === id);
      if (idx < 0) return null;

      const updated: SavedCart = {
        ...carts[idx],
        name: name.trim() || carts[idx].name,
        emoji: emoji ?? carts[idx].emoji,
        updatedAt: new Date().toISOString(),
      };
      carts[idx] = updated;
      await this.writeCarts(carts);
      return updated;
    });
  }

  async replaceCartItems(id: string, items: NewCartItemInput[]): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const idx = carts.findIndex((cart) => cart.id === id);
      if (idx < 0) return null;

      const now = new Date().toISOString();
      const updated: SavedCart = {
        ...carts[idx],
        items: mergeItems([], items, now),
        lastPriceCheckedAt: null,
        updatedAt: now,
      };
      carts[idx] = updated;
      await this.writeCarts(carts);
      return updated;
    });
  }

  async deleteCart(id: string): Promise<void> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const next = carts.filter((cart) => cart.id !== id);
      await this.writeCarts(next);
    });
  }

  async duplicateCart(id: string): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const source = carts.find((cart) => cart.id === id);
      if (!source) return null;
      const now = new Date().toISOString();
      const copy: SavedCart = {
        ...source,
        id: createId('cart'),
        name: `${source.name} (Kopya)`,
        items: source.items.map((item) => ({
          ...item,
          id: createId('item'),
          addedAt: now,
        })),
        createdAt: now,
        updatedAt: now,
        lastSyncedAt: undefined,
      };
      await this.writeCarts([copy, ...carts]);
      return copy;
    });
  }

  async addItemToCart(cartId: string, item: NewCartItemInput): Promise<SavedCart | null> {
    return this.addItemsToCart(cartId, [item]);
  }

  async addItemsToCart(cartId: string, items: NewCartItemInput[]): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const idx = carts.findIndex((cart) => cart.id === cartId);
      if (idx < 0) return null;

      const now = new Date().toISOString();
      const updated: SavedCart = {
        ...carts[idx],
        items: mergeItems(carts[idx].items, items, now),
        updatedAt: now,
      };
      carts[idx] = updated;
      await this.writeCarts(carts);
      return updated;
    });
  }

  async updateItemQuantity(
    cartId: string,
    itemId: string,
    quantity: number
  ): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const idx = carts.findIndex((cart) => cart.id === cartId);
      if (idx < 0) return null;

      const normalizedQty = Math.floor(quantity);
      const nextItems =
        normalizedQty <= 0
          ? carts[idx].items.filter((item) => item.id !== itemId)
          : carts[idx].items.map((item) =>
              item.id === itemId ? { ...item, quantity: normalizedQty } : item
            );

      const updated: SavedCart = {
        ...carts[idx],
        items: nextItems,
        updatedAt: new Date().toISOString(),
      };
      carts[idx] = updated;
      await this.writeCarts(carts);
      return updated;
    });
  }

  async removeItem(cartId: string, itemId: string): Promise<SavedCart | null> {
    return this.updateItemQuantity(cartId, itemId, 0);
  }

  async toggleItemAllowDifferentMerchant(
    cartId: string,
    itemId: string
  ): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const idx = carts.findIndex((cart) => cart.id === cartId);
      if (idx < 0) return null;

      const nextItems = carts[idx].items.map((item) =>
        item.id === itemId
          ? { ...item, allowDifferentMerchant: !Boolean(item.allowDifferentMerchant) }
          : item
      );

      const updated: SavedCart = {
        ...carts[idx],
        items: nextItems,
        updatedAt: new Date().toISOString(),
      };
      carts[idx] = updated;
      await this.writeCarts(carts);
      return updated;
    });
  }

  async markCartSynced(cartId: string): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const idx = carts.findIndex((cart) => cart.id === cartId);
      if (idx < 0) return null;

      const now = new Date().toISOString();
      const updated: SavedCart = {
        ...carts[idx],
        lastSyncedAt: now,
        updatedAt: now,
      };
      carts[idx] = updated;
      await this.writeCarts(carts);
      return updated;
    });
  }

  async applyCartPriceUpdates(
    cartId: string,
    updates: Record<string, ItemPriceUpdate>,
    checkedAt: string
  ): Promise<SavedCart | null> {
    return this.enqueueWrite(async () => {
      const carts = await this.readCartsForWrite();
      const idx = carts.findIndex((cart) => cart.id === cartId);
      if (idx < 0) return null;

      const nextItems = carts[idx].items.map((item) => {
        const upd = updates[item.id];
        if (!upd) return item;

        const hasExistingPrice =
          typeof item.priceValue === 'number' &&
          Number.isFinite(item.priceValue) &&
          item.priceValue > 0;
        const nextSavedPriceValue =
          item.savedPriceValue == null && hasExistingPrice
            ? item.priceValue
            : item.savedPriceValue;
        const nextSavedPriceText =
          item.savedPriceValue == null && hasExistingPrice
            ? (item.savedPriceText ?? item.priceText ?? null)
            : item.savedPriceText;

        const hasNewPrice =
          typeof upd.priceValue === 'number' &&
          Number.isFinite(upd.priceValue) &&
          upd.priceValue > 0;
        const hasNewPriceText =
          typeof upd.priceText === 'string' && upd.priceText.trim().length > 0;

        const nextCurrentMerchantId =
          typeof upd.currentMerchantId === 'string' && upd.currentMerchantId.trim().length > 0
            ? upd.currentMerchantId.trim()
            : null;
        const nextCurrentMerchantName =
          typeof upd.currentMerchantName === 'string' && upd.currentMerchantName.trim().length > 0
            ? upd.currentMerchantName.trim()
            : null;

        const origMerchantId = item.merchantId?.trim() ?? '';
        const origMerchantName = item.merchantName?.trim() ?? '';
        const merchantIdDiffers = Boolean(
          origMerchantId && nextCurrentMerchantId && origMerchantId !== nextCurrentMerchantId
        );
        const merchantNameDiffers = Boolean(
          origMerchantName &&
            nextCurrentMerchantName &&
            origMerchantName.toLocaleLowerCase('tr-TR') !==
              nextCurrentMerchantName.toLocaleLowerCase('tr-TR')
        );
        const isLockedMerchantMismatch =
          (merchantIdDiffers || merchantNameDiffers) && !item.allowDifferentMerchant;

        const canBackfillMerchantName =
          !item.merchantName &&
          Boolean(nextCurrentMerchantName) &&
          (!item.merchantId ||
            !nextCurrentMerchantId ||
            item.merchantId.trim() === nextCurrentMerchantId);

        const nextImageUrl =
          !item.imageUrl && typeof upd.imageUrl === 'string' && upd.imageUrl.trim().length > 0
            ? upd.imageUrl.trim()
            : item.imageUrl;

        return {
          ...item,
          imageUrl: nextImageUrl,
          savedPriceValue: nextSavedPriceValue,
          savedPriceText: nextSavedPriceText,
          priceValue:
            !isLockedMerchantMismatch && hasNewPrice ? upd.priceValue : item.priceValue,
          priceText:
            !isLockedMerchantMismatch && hasNewPriceText ? upd.priceText : item.priceText,
          inStock:
            !isLockedMerchantMismatch && typeof upd.inStock === 'boolean'
              ? upd.inStock
              : item.inStock,
          merchantName: canBackfillMerchantName ? nextCurrentMerchantName : item.merchantName,
          currentMerchantId: nextCurrentMerchantId ?? item.currentMerchantId,
          currentMerchantName: nextCurrentMerchantName ?? item.currentMerchantName,
          priceCheckedAt: upd.checkedAt,
        };
      });

      const updated: SavedCart = {
        ...carts[idx],
        items: nextItems,
        lastPriceCheckedAt: checkedAt,
      };
      carts[idx] = updated;
      await this.writeCarts(carts);
      return updated;
    });
  }

  async getSettings(): Promise<AppSettings> {
    const raw = await this.storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS, favoriteStores: [] };
    try {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      const rawInterval = parsed.priceAlertIntervalHours;
      const priceAlertIntervalHours =
        rawInterval === 6 || rawInterval === 12 || rawInterval === 24
          ? rawInterval
          : DEFAULT_APP_SETTINGS.priceAlertIntervalHours;
      return {
        syncMode: parsed.syncMode === 'merge' ? 'merge' : 'replace',
        autoOpenStoreApp: Boolean(parsed.autoOpenStoreApp),
        allowDifferentMerchant: Boolean(parsed.allowDifferentMerchant),
        priceDropAlertsEnabled: Boolean(parsed.priceDropAlertsEnabled),
        priceAlertIntervalHours,
        favoriteStores: sanitizeFavoriteStores(parsed.favoriteStores),
        themeMode: sanitizeThemeMode(parsed.themeMode),
      };
    } catch {
      return { ...DEFAULT_APP_SETTINGS, favoriteStores: [] };
    }
  }

  async updateSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
    return this.enqueueWrite(async () => {
      const current = await this.getSettings();
      const next: AppSettings = {
        ...current,
        ...partial,
        favoriteStores:
          partial.favoriteStores !== undefined
            ? sanitizeFavoriteStores(partial.favoriteStores)
            : current.favoriteStores,
        themeMode:
          partial.themeMode !== undefined
            ? sanitizeThemeMode(partial.themeMode)
            : current.themeMode,
      };
      await this.storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  async exportBackupJson(): Promise<string> {
    const carts = await this.listCarts();
    const payload: CartExportPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      carts,
    };
    return JSON.stringify(payload, null, 2);
  }

  async importBackupJson(raw: string): Promise<{ importedCount: number }> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('Geçersiz JSON formatı.');
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Yedek verisi okunamadı.');
    }

    const payload = parsed as Partial<CartExportPayload>;
    if (payload.version !== 1 || !Array.isArray(payload.carts)) {
      throw new Error('Desteklenmeyen yedek sürümü.');
    }

    return this.enqueueWrite(async () => {
      const existing = await this.readCartsForWrite();
      const existingIds = new Set(existing.map((c) => c.id));
      const now = new Date().toISOString();
      const imported: SavedCart[] = [];

      for (const entry of payload.carts!) {
        if (
          !entry ||
          typeof entry.name !== 'string' ||
          !isValidStoreId(entry.store) ||
          !Array.isArray(entry.items)
        ) {
          continue;
        }

        const validItems: NewCartItemInput[] = entry.items
          .filter((item) => {
            if (!item || typeof item.productUrl !== 'string' || typeof item.title !== 'string') {
              return false;
            }
            const trimmedUrl = item.productUrl.trim();
            if (!/^https?:\/\//i.test(trimmedUrl)) return false;
            try {
              const parsedUrl = new URL(trimmedUrl);
              if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return false;
            } catch {
              return false;
            }
            if (item.store !== undefined && item.store !== entry.store) {
              return false;
            }
            return true;
          })
          .map((item) => ({
            store: entry.store,
            productUrl: item.productUrl.trim(),
            productId: typeof item.productId === 'string' ? item.productId : null,
            merchantId: typeof item.merchantId === 'string' ? item.merchantId : null,
            merchantName: typeof item.merchantName === 'string' ? item.merchantName : null,
            currentMerchantId:
              typeof item.currentMerchantId === 'string' ? item.currentMerchantId : null,
            currentMerchantName:
              typeof item.currentMerchantName === 'string' ? item.currentMerchantName : null,
            allowDifferentMerchant:
              typeof item.allowDifferentMerchant === 'boolean'
                ? item.allowDifferentMerchant
                : undefined,
            listingId: typeof item.listingId === 'string' ? item.listingId : null,
            campaignId: typeof item.campaignId === 'number' ? item.campaignId : null,
            variantId: typeof item.variantId === 'string' ? item.variantId : null,
            variantLabel: typeof item.variantLabel === 'string' ? item.variantLabel : null,
            title: item.title,
            imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : null,
            priceText: typeof item.priceText === 'string' ? item.priceText : null,
            priceValue:
              typeof item.priceValue === 'number' &&
              Number.isFinite(item.priceValue) &&
              item.priceValue > 0
                ? item.priceValue
                : null,
            savedPriceValue:
              typeof item.savedPriceValue === 'number' &&
              Number.isFinite(item.savedPriceValue) &&
              item.savedPriceValue > 0
                ? item.savedPriceValue
                : null,
            savedPriceText:
              typeof item.savedPriceText === 'string' ? item.savedPriceText : null,
            inStock: typeof item.inStock === 'boolean' ? item.inStock : null,
            priceCheckedAt:
              typeof item.priceCheckedAt === 'string' ? item.priceCheckedAt : null,
            quantity: typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1,
          }));

        if (entry.items.length > 0 && validItems.length === 0) {
          continue;
        }

        const id =
          typeof entry.id === 'string' && !existingIds.has(entry.id) ? entry.id : createId('cart');
        existingIds.add(id);

        imported.push({
          id,
          name: entry.name.trim() || 'İçe Aktarılan Sepet',
          store: entry.store,
          emoji: typeof entry.emoji === 'string' ? entry.emoji : '🛒',
          notes: typeof entry.notes === 'string' ? entry.notes : undefined,
          isPinned: Boolean(entry.isPinned),
          items: mergeItems([], validItems, now),
          createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : now,
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : now,
          lastSyncedAt: typeof entry.lastSyncedAt === 'string' ? entry.lastSyncedAt : undefined,
          lastPriceCheckedAt:
            typeof entry.lastPriceCheckedAt === 'string' ? entry.lastPriceCheckedAt : undefined,
        });
      }

      if (imported.length === 0) {
        throw new Error('Yedekte geçerli sepet bulunamadı.');
      }

      await this.writeCarts([...imported, ...existing]);
      return { importedCount: imported.length };
    });
  }
}
