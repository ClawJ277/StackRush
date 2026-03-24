/**
 * analytics.js — Firebase Analytics wrapper
 *
 * Uses dynamic import so it fails gracefully on static server (no bundler).
 * All calls are fire-and-forget; errors are suppressed to never affect gameplay.
 *
 * Events:
 *   first_open     — auto-collected by Firebase SDK, no manual fire needed
 *   level_complete — fired on every game over
 *   ad_watched     — fired when any ad completes (rewarded, interstitial)
 *   iap_purchase   — fired on confirmed IAP
 */

import { getFirebaseApp } from './firebase-init.js';

let _analytics = null;

async function _getAnalytics() {
  if (_analytics) return _analytics;
  try {
    const { getAnalytics, isSupported } = await import('firebase/analytics');
    const app = await getFirebaseApp();
    if (!(await isSupported())) return null;
    _analytics = getAnalytics(app);
    return _analytics;
  } catch {
    return null;
  }
}

/**
 * Fires a Firebase Analytics event.
 * @param {string} name  — event name
 * @param {object} params — event parameters (all values must be string|number|boolean)
 */
async function logEvent(name, params = {}) {
  try {
    const analytics = await _getAnalytics();
    if (!analytics) return;
    const { logEvent: fbLogEvent } = await import('firebase/analytics');
    fbLogEvent(analytics, name, params);
  } catch {
    // Silently swallow — analytics must never break gameplay
  }
}

// ─── Public API ────────────────────────────────────────────────────────────────

/**
 * Call once at app start (after ATT/consent resolved on native).
 * Firebase auto-fires `first_open` on its own; this just ensures the SDK warms up.
 */
export async function analyticsInit() {
  await _getAnalytics();
}

/**
 * Fired on every game over screen.
 * @param {{ score: number, blocks: number, abVariant: string, rewardedUsed: boolean }} p
 */
export function trackLevelComplete({ score, blocks, abVariant, rewardedUsed = false }) {
  logEvent('level_complete', {
    score,
    blocks,
    ab_variant: abVariant,
    rewarded_used: rewardedUsed,
  });
}

/**
 * Fired when an ad of any type completes or is shown.
 * @param {{ adType: 'rewarded'|'interstitial'|'banner', coinsEarned?: number }} p
 */
export function trackAdWatched({ adType, coinsEarned = 0 }) {
  logEvent('ad_watched', {
    ad_type: adType,
    coins_earned: coinsEarned,
  });
}

/**
 * Fired on confirmed IAP purchase.
 * @param {{ productId: string, value: number, currency?: string }} p
 */
export function trackIAPPurchase({ productId, value, currency = 'KRW' }) {
  logEvent('iap_purchase', {
    product_id: productId,
    value,
    currency,
  });
  // Also fire Firebase's recommended purchase event for revenue tracking
  logEvent('purchase', {
    transaction_id: `${productId}_${Date.now()}`,
    value,
    currency,
    items: [{ item_id: productId, item_name: productId }],
  });
}
