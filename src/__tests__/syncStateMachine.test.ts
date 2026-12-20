import { describe, expect, it } from 'vitest';
import {
  createInitialSyncState,
  getSyncSummary,
  MAX_CLEAR_ATTEMPTS,
  syncReducer,
} from '../sync/syncStateMachine';
import type { CartItem } from '../types/cart';

const sampleItems: CartItem[] = [
  {
    id: 'item_1',
    store: 'trendyol',
    productUrl: 'https://www.trendyol.com/x/a-p-1',
    productId: '1',
    title: 'Ürün A',
    quantity: 2,
    addedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'item_2',
    store: 'trendyol',
    productUrl: 'https://www.trendyol.com/x/b-p-2',
    productId: '2',
    title: 'Ürün B',
    quantity: 1,
    addedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('syncStateMachine', () => {
  it('runs replace mode happy path including quantity > 1 repeats', () => {
    let state = syncReducer(createInitialSyncState(), {
      type: 'START_SYNC',
      items: sampleItems,
      mode: 'replace',
    });
    expect(state.phase).toBe('checking_auth');

    state = syncReducer(state, { type: 'AUTH_RESULT', loggedIn: true });
    expect(state.phase).toBe('clearing_cart');

    state = syncReducer(state, {
      type: 'CLEAR_STEP_RESULT',
      remainingCount: 1,
      clickedRemove: true,
      done: false,
    });
    expect(state.phase).toBe('clearing_cart');
    expect(state.clearAttempts).toBe(1);

    state = syncReducer(state, {
      type: 'CLEAR_STEP_RESULT',
      remainingCount: 0,
      clickedRemove: true,
      done: true,
    });
    expect(state.phase).toBe('adding_items');
    expect(state.currentItemIndex).toBe(0);

    // Item 1 has quantity 2
    state = syncReducer(state, { type: 'ADD_ITEM_RESULT', success: true });
    expect(state.phase).toBe('adding_items');
    expect(state.currentItemIndex).toBe(0);
    expect(state.currentQuantityProgress).toBe(1);

    state = syncReducer(state, { type: 'ADD_ITEM_RESULT', success: true });
    expect(state.phase).toBe('adding_items');
    expect(state.currentItemIndex).toBe(1);
    expect(state.itemStatuses.item_1).toBe('added');

    // Item 2 has quantity 1
    state = syncReducer(state, { type: 'ADD_ITEM_RESULT', success: true });
    expect(state.phase).toBe('verifying_cart');
    expect(state.itemStatuses.item_2).toBe('added');

    state = syncReducer(state, { type: 'VERIFICATION_LOADED' });
    expect(state.phase).toBe('completed');
    expect(getSyncSummary(state)).toEqual({ added: 2, skipped: 0, failed: 0, total: 2 });
  });

  it('skips clearing_cart in merge mode', () => {
    let state = syncReducer(createInitialSyncState(), {
      type: 'START_SYNC',
      items: sampleItems,
      mode: 'merge',
    });
    state = syncReducer(state, { type: 'AUTH_RESULT', loggedIn: true });
    expect(state.phase).toBe('adding_items');
  });

  it('pauses on unauthenticated user and resumes checking auth', () => {
    let state = syncReducer(createInitialSyncState(), {
      type: 'START_SYNC',
      items: sampleItems,
      mode: 'replace',
    });
    state = syncReducer(state, { type: 'AUTH_RESULT', loggedIn: false });
    expect(state.phase).toBe('awaiting_user_login');

    state = syncReducer(state, { type: 'USER_RESUMED' });
    expect(state.phase).toBe('checking_auth');
  });

  it('pauses on challenge/CAPTCHA and variant selection, supports skipping', () => {
    let state = syncReducer(createInitialSyncState(), {
      type: 'START_SYNC',
      items: sampleItems,
      mode: 'merge',
    });
    state = syncReducer(state, { type: 'AUTH_RESULT', loggedIn: true });

    state = syncReducer(state, {
      type: 'ADD_ITEM_RESULT',
      success: false,
      needsVariantSelection: true,
      message: 'Lütfen beden seçin.',
    });
    expect(state.phase).toBe('awaiting_user_action');

    state = syncReducer(state, { type: 'SKIP_CURRENT_ITEM' });
    expect(state.itemStatuses.item_1).toBe('skipped');
    expect(state.phase).toBe('adding_items');
    expect(state.currentItemIndex).toBe(1);

    state = syncReducer(state, {
      type: 'ADD_ITEM_RESULT',
      success: false,
      challengeDetected: true,
    });
    expect(state.phase).toBe('awaiting_user_action');
  });

  it('enforces safety cap on clear cart loop', () => {
    let state = syncReducer(createInitialSyncState(), {
      type: 'START_SYNC',
      items: sampleItems,
      mode: 'replace',
    });
    state = syncReducer(state, { type: 'AUTH_RESULT', loggedIn: true });

    for (let i = 0; i < MAX_CLEAR_ATTEMPTS; i++) {
      state = syncReducer(state, {
        type: 'CLEAR_STEP_RESULT',
        remainingCount: 2,
        clickedRemove: true,
        done: false,
      });
    }
    expect(state.phase).toBe('adding_items');
    expect(state.clearAttempts).toBe(MAX_CLEAR_ATTEMPTS);
  });

  it('advances multi-quantity item in a single step when addedAllQuantity is true', () => {
    let state = syncReducer(createInitialSyncState(), {
      type: 'START_SYNC',
      items: [sampleItems[1]], // quantity: 2
      mode: 'merge',
    });
    state = syncReducer(state, { type: 'AUTH_RESULT', loggedIn: true });
    expect(state.phase).toBe('adding_items');

    state = syncReducer(state, {
      type: 'ADD_ITEM_RESULT',
      success: true,
      addedAllQuantity: true,
      message: 'Hızlı aktarımla sepete eklendi (2 adet)',
    });
    expect(state.phase).toBe('verifying_cart');
    expect(state.itemStatuses[sampleItems[1].id]).toBe('added');
  });
});
