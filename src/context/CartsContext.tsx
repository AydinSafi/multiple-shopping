import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CartRepository, type ItemPriceUpdate } from '../storage/cartRepository';
import { asyncStorageDriver } from '../storage/storageDriver';
import { fetchCartPricesBatch, isCartPriceStale } from '../stores/priceChecker';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type NewCartItemInput,
  type SavedCart,
  type StoreId,
} from '../types/cart';
import type { DecodedSharedCart } from '../utils/cartShareCodec';

interface CartsContextValue {
  carts: SavedCart[];
  settings: AppSettings;
  loading: boolean;
  refresh: () => Promise<void>;
  createCart: (input: {
    name: string;
    store: StoreId;
    emoji?: string;
    notes?: string;
    items?: NewCartItemInput[];
  }) => Promise<SavedCart>;
  renameCart: (id: string, name: string, emoji?: string) => Promise<SavedCart | null>;
  togglePinCart: (id: string) => Promise<SavedCart | null>;
  replaceCartItems: (id: string, items: NewCartItemInput[]) => Promise<SavedCart | null>;
  deleteCart: (id: string) => Promise<void>;
  duplicateCart: (id: string) => Promise<SavedCart | null>;
  addItemToCart: (cartId: string, item: NewCartItemInput) => Promise<SavedCart | null>;
  addItemsToCart: (cartId: string, items: NewCartItemInput[]) => Promise<SavedCart | null>;
  updateItemQuantity: (
    cartId: string,
    itemId: string,
    quantity: number
  ) => Promise<SavedCart | null>;
  removeItem: (cartId: string, itemId: string) => Promise<SavedCart | null>;
  toggleItemAllowDifferentMerchant: (
    cartId: string,
    itemId: string
  ) => Promise<SavedCart | null>;
  markCartSynced: (cartId: string) => Promise<SavedCart | null>;
  backfillItemMetadata: (
    cartId: string,
    itemId: string,
    metadata: { imageUrl?: string; priceValue?: number; priceText?: string }
  ) => Promise<void>;
  refreshCartPrices: (
    cartId: string,
    options?: { force?: boolean }
  ) => Promise<{ updatedCount: number; checkedCount: number }>;
  refreshingCartIds: Record<string, boolean>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
  toggleFavoriteStore: (storeId: StoreId) => Promise<AppSettings>;
  exportBackupJson: () => Promise<string>;
  importBackupJson: (raw: string) => Promise<{ importedCount: number }>;
  importSharedCart: (decoded: DecodedSharedCart, customName?: string) => Promise<SavedCart>;
  pendingSharedUrl: string | null;
  setPendingSharedUrl: (url: string | null) => void;
  pendingSharedCart: DecodedSharedCart | null;
  setPendingSharedCart: (cart: DecodedSharedCart | null) => void;
}

const CartsContext = createContext<CartsContextValue | null>(null);

const defaultRepository = new CartRepository(asyncStorageDriver);

export function CartsProvider({ children }: { children: React.ReactNode }) {
  const [carts, setCarts] = useState<SavedCart[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_APP_SETTINGS,
    favoriteStores: [],
  }));
  const [loading, setLoading] = useState(true);
  const [pendingSharedUrl, setPendingSharedUrl] = useState<string | null>(null);
  const [pendingSharedCart, setPendingSharedCart] = useState<DecodedSharedCart | null>(null);
  const [refreshingCartIds, setRefreshingCartIds] = useState<Record<string, boolean>>({});
  const inFlightPriceRefreshRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    const [nextCarts, nextSettings] = await Promise.all([
      defaultRepository.listCarts(),
      defaultRepository.getSettings(),
    ]);
    setCarts(nextCarts);
    setSettings(nextSettings);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [nextCarts, nextSettings] = await Promise.all([
          defaultRepository.listCarts(),
          defaultRepository.getSettings(),
        ]);
        if (active) {
          setCarts(nextCarts);
          setSettings(nextSettings);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const createCart = useCallback(
    async (input: {
      name: string;
      store: StoreId;
      emoji?: string;
      notes?: string;
      items?: NewCartItemInput[];
    }) => {
      const created = await defaultRepository.createCart(input);
      setCarts(await defaultRepository.listCarts());
      return created;
    },
    []
  );

  const renameCart = useCallback(async (id: string, name: string, emoji?: string) => {
    const updated = await defaultRepository.renameCart(id, name, emoji);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const togglePinCart = useCallback(async (id: string) => {
    const updated = await defaultRepository.togglePinCart(id);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const replaceCartItems = useCallback(async (id: string, items: NewCartItemInput[]) => {
    const updated = await defaultRepository.replaceCartItems(id, items);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const deleteCart = useCallback(async (id: string) => {
    await defaultRepository.deleteCart(id);
    setCarts(await defaultRepository.listCarts());
  }, []);

  const duplicateCart = useCallback(async (id: string) => {
    const copy = await defaultRepository.duplicateCart(id);
    setCarts(await defaultRepository.listCarts());
    return copy;
  }, []);

  const addItemToCart = useCallback(async (cartId: string, item: NewCartItemInput) => {
    const updated = await defaultRepository.addItemToCart(cartId, item);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const addItemsToCart = useCallback(async (cartId: string, items: NewCartItemInput[]) => {
    const updated = await defaultRepository.addItemsToCart(cartId, items);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const updateItemQuantity = useCallback(
    async (cartId: string, itemId: string, quantity: number) => {
      const updated = await defaultRepository.updateItemQuantity(cartId, itemId, quantity);
      setCarts(await defaultRepository.listCarts());
      return updated;
    },
    []
  );

  const removeItem = useCallback(async (cartId: string, itemId: string) => {
    const updated = await defaultRepository.removeItem(cartId, itemId);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const toggleItemAllowDifferentMerchant = useCallback(async (cartId: string, itemId: string) => {
    const updated = await defaultRepository.toggleItemAllowDifferentMerchant(cartId, itemId);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const markCartSynced = useCallback(async (cartId: string) => {
    const updated = await defaultRepository.markCartSynced(cartId);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const refreshCartPrices = useCallback(
    async (
      cartId: string,
      options?: { force?: boolean }
    ): Promise<{ updatedCount: number; checkedCount: number }> => {
      if (inFlightPriceRefreshRef.current.has(cartId)) {
        return { updatedCount: 0, checkedCount: 0 };
      }

      const cart = await defaultRepository.getCart(cartId);
      if (!cart || cart.items.length === 0) {
        return { updatedCount: 0, checkedCount: 0 };
      }

      if (!options?.force && !isCartPriceStale(cart)) {
        return { updatedCount: 0, checkedCount: 0 };
      }

      inFlightPriceRefreshRef.current.add(cartId);
      setRefreshingCartIds((prev) => ({ ...prev, [cartId]: true }));

      try {
        const fetched = await fetchCartPricesBatch(cart.items);
        const checkedAt = new Date().toISOString();
        const updates: Record<string, ItemPriceUpdate> = {};
        for (const [itemId, res] of Object.entries(fetched)) {
          updates[itemId] = {
            priceValue: res.priceValue,
            priceText: res.priceText,
            inStock: res.inStock,
            currentMerchantId: res.merchantId ?? null,
            currentMerchantName: res.merchantName ?? null,
            checkedAt,
          };
        }

        const updatedCount = Object.keys(updates).length;
        if (updatedCount > 0) {
          await defaultRepository.applyCartPriceUpdates(cartId, updates, checkedAt);
          setCarts(await defaultRepository.listCarts());
        }

        return {
          updatedCount,
          checkedCount: cart.items.length,
        };
      } finally {
        inFlightPriceRefreshRef.current.delete(cartId);
        setRefreshingCartIds((prev) => {
          if (!prev[cartId]) return prev;
          const next = { ...prev };
          delete next[cartId];
          return next;
        });
      }
    },
    []
  );

  const backfillItemMetadata = useCallback(
    async (
      cartId: string,
      itemId: string,
      metadata: { imageUrl?: string; priceValue?: number; priceText?: string }
    ) => {
      if (!metadata.imageUrl && !metadata.priceValue) return;
      const checkedAt = new Date().toISOString();
      await defaultRepository.applyCartPriceUpdates(
        cartId,
        {
          [itemId]: {
            imageUrl: metadata.imageUrl ?? null,
            priceValue: metadata.priceValue ?? null,
            priceText: metadata.priceText ?? null,
            checkedAt,
          },
        },
        checkedAt
      );
      setCarts(await defaultRepository.listCarts());
    },
    []
  );

  const updateSettings = useCallback(async (partial: Partial<AppSettings>) => {
    const next = await defaultRepository.updateSettings(partial);
    setSettings(next);
    return next;
  }, []);

  const toggleFavoriteStore = useCallback(
    async (storeId: StoreId) => {
      const current = settings.favoriteStores;
      const nextFavorites = current.includes(storeId)
        ? current.filter((id) => id !== storeId)
        : [...current, storeId];
      return updateSettings({ favoriteStores: nextFavorites });
    },
    [settings.favoriteStores, updateSettings]
  );

  const exportBackupJson = useCallback(() => defaultRepository.exportBackupJson(), []);

  const importBackupJson = useCallback(async (raw: string) => {
    const result = await defaultRepository.importBackupJson(raw);
    setCarts(await defaultRepository.listCarts());
    return result;
  }, []);

  const importSharedCart = useCallback(
    async (decoded: DecodedSharedCart, customName?: string) => {
      return createCart({
        name: customName?.trim() || decoded.name,
        store: decoded.store,
        emoji: decoded.emoji,
        items: decoded.items,
      });
    },
    [createCart]
  );

  const value = useMemo<CartsContextValue>(
    () => ({
      carts,
      settings,
      loading,
      refresh,
      createCart,
      renameCart,
      togglePinCart,
      replaceCartItems,
      deleteCart,
      duplicateCart,
      addItemToCart,
      addItemsToCart,
      updateItemQuantity,
      removeItem,
      toggleItemAllowDifferentMerchant,
      markCartSynced,
      backfillItemMetadata,
      refreshCartPrices,
      refreshingCartIds,
      updateSettings,
      toggleFavoriteStore,
      exportBackupJson,
      importBackupJson,
      importSharedCart,
      pendingSharedUrl,
      setPendingSharedUrl,
      pendingSharedCart,
      setPendingSharedCart,
    }),
    [
      carts,
      settings,
      loading,
      refresh,
      createCart,
      renameCart,
      togglePinCart,
      replaceCartItems,
      deleteCart,
      duplicateCart,
      addItemToCart,
      addItemsToCart,
      updateItemQuantity,
      removeItem,
      toggleItemAllowDifferentMerchant,
      markCartSynced,
      backfillItemMetadata,
      refreshCartPrices,
      refreshingCartIds,
      updateSettings,
      toggleFavoriteStore,
      exportBackupJson,
      importBackupJson,
      importSharedCart,
      pendingSharedUrl,
      pendingSharedCart,
    ]
  );

  return <CartsContext.Provider value={value}>{children}</CartsContext.Provider>;
}

export function useCarts(): CartsContextValue {
  const ctx = useContext(CartsContext);
  if (!ctx) {
    throw new Error('useCarts must be used inside CartsProvider');
  }
  return ctx;
}
