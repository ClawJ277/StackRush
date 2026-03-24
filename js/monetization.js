/**
 * monetization.js — AdMob + In-App Purchases
 *
 * SDK loading strategy: DYNAMIC imports (import()) instead of static imports.
 *   - Static server / web dev: dynamic import fails → falls back to MockAdOverlay silently.
 *   - Vite + Capacitor native build: dynamic import resolves from node_modules → real SDK.
 *
 * This means the file itself always loads successfully in any environment.
 * No bundler is required to run the web prototype.
 *
 * Ad Unit IDs:
 *   Production ad unit IDs from AdMob Console (StackRush project).
 *   ⚠️  Android는 iOS와 동일한 ID 공유 중 — Android 앱 별도 등록 시 교체 필요.
 */

// ─────────────────────────── Ad Unit IDs ─────────────────────────────────────
// Production IDs from AdMob Console (StackRush_Banner_Main / Interstitial_GameOver / Rewarded_Continue)
const AD_UNITS = {
  banner: {
    ios:     'ca-app-pub-7120590737445083/3464531399',
    android: 'ca-app-pub-7120590737445083/6318460591',
  },
  interstitial: {
    ios:     'ca-app-pub-7120590737445083/1563558441',
    android: 'ca-app-pub-7120590737445083/6506162852',
  },
  rewarded: {
    ios:     'ca-app-pub-7120590737445083/3778658249',
    android: 'ca-app-pub-7120590737445083/8042338900',
  },
};

// ─────────────────────────── Platform helpers ─────────────────────────────────

const IS_NATIVE =
  typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform?.() === true;

function adUnit(type) {
  const p = IS_NATIVE ? Capacitor.getPlatform() : 'android';
  return AD_UNITS[type][p] ?? AD_UNITS[type].android;
}

// ─────────────────────────── AdMobSDK ────────────────────────────────────────

class AdMobSDK {
  constructor() {
    this.noAds     = false;
    this._gameEnds = 0;
    this._sdk      = null;   // { AdMob, BannerAd, InterstitialAd, RewardedAd, … }
    this._inter    = null;
    this._rewarded = null;
    this._mock     = null;

    // Web mock readiness flags
    this._interReady  = false;
    this._rewardReady = false;

    if (IS_NATIVE) {
      this._initNative();
    } else {
      this._mock = new MockAdOverlay();
      setTimeout(() => { this._interReady  = true; }, 800);
      setTimeout(() => { this._rewardReady = true; }, 1200);
    }
  }

  // ── Native SDK init (dynamic import — fails gracefully without bundler) ────

  async _initNative() {
    try {
      // Dynamic import: resolves from node_modules only in Vite/bundled builds
      const mod = await import('admob-plus-capacitor');
      this._sdk = mod;

      await mod.AdMob.start({ requestTrackingAuthorization: true });
      await Promise.all([this._loadInterstitial(), this._loadRewarded()]);
    } catch (e) {
      // SDK not available (running as plain web, or native plugin not linked)
      console.warn('[AdMob] Native SDK unavailable, using web mock:', e.message);
      this._mock = new MockAdOverlay();
      setTimeout(() => { this._interReady  = true; }, 800);
      setTimeout(() => { this._rewardReady = true; }, 1200);
    }
  }

  async _loadInterstitial() {
    if (!this._sdk) return;
    try {
      this._inter = new this._sdk.InterstitialAd({ adUnitId: adUnit('interstitial') });
      await this._inter.load();
    } catch (e) { console.warn('[AdMob] interstitial preload:', e.message); }
  }

  async _loadRewarded() {
    if (!this._sdk) return;
    try {
      this._rewarded = new this._sdk.RewardedAd({ adUnitId: adUnit('rewarded') });
      await this._rewarded.load();
    } catch (e) { console.warn('[AdMob] rewarded preload:', e.message); }
  }

  // ── Banner ─────────────────────────────────────────────────────────────────

  async showBanner(show = true) {
    if (this.noAds) { this._setCssBanner(false); return; }
    if (!IS_NATIVE || !this._sdk) { this._setCssBanner(show); return; }

    this._setCssBanner(false); // native OS banner overlays webview — hide CSS mock
    try {
      const { BannerAd, BannerAdSize, BannerAdPosition } = this._sdk;
      if (show) {
        const banner = new BannerAd({
          adUnitId: adUnit('banner'),
          adSize:   BannerAdSize.ADAPTIVE_BANNER,
          position: BannerAdPosition.BOTTOM_CENTER,
        });
        await banner.show();
      } else {
        await BannerAd.hide();
      }
    } catch (e) { console.warn('[AdMob] banner:', e.message); }
  }

  _setCssBanner(show) {
    const el = document.getElementById('banner-ad');
    if (el) el.style.display = (show && !this.noAds) ? 'flex' : 'none';
  }

  // ── Interstitial ───────────────────────────────────────────────────────────

  async showInterstitial(onClosed) {
    if (this.noAds) { onClosed?.(); return; }

    if (!IS_NATIVE || !this._sdk) {
      if (!this._interReady) { onClosed?.(); return; }
      this._interReady = false;
      this._mock.showInterstitial(() => {
        setTimeout(() => { this._interReady = true; }, 800);
        onClosed?.();
      });
      return;
    }

    if (!this._inter) { onClosed?.(); return; }
    try {
      const listener = await this._inter.addListener('dismiss', () => {
        listener.remove();
        this._loadInterstitial();
        onClosed?.();
      });
      await this._inter.show();
    } catch (e) {
      console.warn('[AdMob] interstitial show:', e.message);
      this._loadInterstitial();
      onClosed?.();
    }
  }

  // ── Rewarded ───────────────────────────────────────────────────────────────

  async showRewarded(onReward, onClosed) {
    if (!IS_NATIVE || !this._sdk) {
      if (!this._rewardReady) {
        window.app?.showToast('광고를 불러오는 중입니다. 잠시 후 다시 시도해주세요.');
        onClosed?.(false);
        return;
      }
      this._rewardReady = false;
      this._mock.showRewarded(onReward, earned => {
        setTimeout(() => { this._rewardReady = true; }, 1200);
        onClosed?.(earned);
      });
      return;
    }

    if (!this._rewarded) {
      window.app?.showToast('광고를 불러오는 중입니다. 잠시 후 다시 시도해주세요.');
      onClosed?.(false);
      return;
    }
    try {
      let earned = false;
      const rl = await this._rewarded.addListener('reward',  () => { earned = true; onReward?.(); });
      const dl = await this._rewarded.addListener('dismiss', () => {
        rl.remove(); dl.remove();
        this._loadRewarded();
        onClosed?.(earned);
      });
      await this._rewarded.show();
    } catch (e) {
      console.warn('[AdMob] rewarded show:', e.message);
      this._loadRewarded();
      onClosed?.(false);
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  onGameEnd() {
    this._gameEnds++;
    return this._gameEnds % 3 === 0;
  }

  removeAds() {
    this.noAds = true;
    this.showBanner(false);
  }
}

// ─────────────────────────── MockAdOverlay (web / dev only) ──────────────────

class MockAdOverlay {
  constructor() {
    this._el = {
      overlay:    document.getElementById('ad-overlay'),
      typeLabel:  document.getElementById('ad-type-label'),
      timerBadge: document.getElementById('ad-timer-badge'),
      countdown:  document.getElementById('ad-countdown'),
      rewardBar:  document.getElementById('ad-reward-bar'),
      rewardMsg:  document.getElementById('reward-msg'),
      closeBtn:   document.getElementById('ad-close-btn'),
    };
    this._timer        = null;
    this._closeHandler = null;
  }

  showInterstitial(onClosed) {
    const el = this._el;
    el.typeLabel.textContent    = '전면 광고 (Web Preview)';
    el.timerBadge.style.display = 'flex';
    el.rewardBar.classList.add('hidden');
    el.closeBtn.classList.add('hidden');
    el.overlay.classList.remove('hidden');
    let t = 5;
    el.countdown.textContent = t;
    this._clearTimer();
    this._timer = setInterval(() => {
      el.countdown.textContent = --t;
      if (t <= 0) { this._clearTimer(); el.closeBtn.classList.remove('hidden'); }
    }, 1000);
    this._onClose(() => { el.overlay.classList.add('hidden'); onClosed?.(); }, () => t <= 0);
  }

  showRewarded(onReward, onClosed) {
    const el = this._el;
    el.typeLabel.textContent    = '보상형 광고 (Web Preview)';
    el.timerBadge.style.display = 'flex';
    el.rewardBar.classList.remove('hidden');
    el.rewardMsg.textContent    = '광고를 끝까지 시청하면 보상을 드립니다';
    el.closeBtn.classList.add('hidden');
    el.overlay.classList.remove('hidden');
    let t = 15, earned = false;
    el.countdown.textContent = t;
    this._clearTimer();
    this._timer = setInterval(() => {
      el.countdown.textContent = --t;
      if (t <= 0) {
        this._clearTimer();
        earned = true;
        el.rewardMsg.textContent       = '🎉 광고 시청 완료! 보상이 준비되었습니다';
        el.closeBtn.classList.remove('hidden');
        el.timerBadge.style.background = '#2A9D8F';
      }
    }, 1000);
    this._onClose(() => {
      el.overlay.classList.add('hidden');
      el.timerBadge.style.background = '';
      if (earned) onReward?.();
      onClosed?.(earned);
    }, () => true);
  }

  _clearTimer() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  }

  _onClose(handler, canClose) {
    const btn = this._el.closeBtn;
    if (this._closeHandler) btn.removeEventListener('click', this._closeHandler);
    this._closeHandler = () => { if (canClose()) handler(); };
    btn.addEventListener('click', this._closeHandler);
  }
}

// ─────────────────────────── IAPService ──────────────────────────────────────

class IAPService {
  constructor() {
    this.CATALOG = {
      remove_ads: {
        id: 'remove_ads', icon: '🚫📺',
        name: '광고 제거', desc: '배너 + 전면광고 영구 제거',
        price: '₩3,900', type: 'non_consumable',
      },
      starter_pack: {
        id: 'starter_pack', icon: '🎁',
        name: '스타터 팩', desc: '프리미엄 스킨 3종 + 코인 500',
        price: '₩1,200', type: 'non_consumable', coins: 500,
      },
      coins_500: {
        id: 'coins_500', icon: '🪙',
        name: '코인 500', desc: '코인 500개 즉시 지급',
        price: '₩990', type: 'consumable', coins: 500,
      },
      coins_2000: {
        id: 'coins_2000', icon: '🪙',
        name: '코인 2,000', desc: '코인 2,000개 즉시 지급',
        price: '₩3,300', type: 'consumable', coins: 2000,
      },
      coins_5000: {
        id: 'coins_5000', icon: '💰',
        name: '코인 5,000 (+25%)', desc: '코인 5,000개 (4,000개 가격에)',
        price: '₩6,600', type: 'consumable', coins: 5000,
      },
    };

    this._owned          = JSON.parse(localStorage.getItem('sr_iap') || '{}');
    this._iap            = null;  // InAppPurchases module (loaded dynamically)
    this._pendingSuccess = null;
    this._pendingFailure = null;

    if (IS_NATIVE) this._initNative();
  }

  async _initNative() {
    try {
      // Dynamic import — resolves only in Vite native builds
      const { InAppPurchases } = await import('@capacitor-community/in-app-purchases');
      this._iap = InAppPurchases;

      const productIds = Object.values(this.CATALOG).map(p => ({
        productId:   p.id,
        productType: p.type === 'consumable' ? 'inapp' :
                     p.type === 'subscription' ? 'subs' : 'inapp',
      }));

      const { products } = await InAppPurchases.getProducts({ productIds });
      products?.forEach(sp => {
        if (this.CATALOG[sp.productId]) this.CATALOG[sp.productId].price = sp.price;
      });

      await InAppPurchases.addListener('transactionUpdated', async result => {
        const tx = result.transaction;
        if (!tx) return;
        if (tx.transactionState === 'purchased' || tx.transactionState === 'restored') {
          await this._handleSuccess(tx.productId, tx.transactionState === 'restored');
          await InAppPurchases.finishTransaction({
            transaction:  tx,
            isConsumable: this.CATALOG[tx.productId]?.type === 'consumable',
          }).catch(() => {});
        } else if (tx.transactionState === 'failed') {
          this._pendingFailure?.('구매가 취소되었습니다');
          this._pendingSuccess = this._pendingFailure = null;
        }
      });

      await this._restoreNative(/* silent= */ true);
    } catch (e) {
      console.warn('[IAP] Native SDK unavailable:', e.message);
    }
  }

  async _handleSuccess(productId, silent = false) {
    const p = this.CATALOG[productId];
    if (!p) return;
    if (p.type !== 'consumable') {
      this._owned[productId] = { ts: Date.now() };
      localStorage.setItem('sr_iap', JSON.stringify(this._owned));
    }
    if (!silent && this._pendingSuccess) {
      this._pendingSuccess(p);
      this._pendingSuccess = this._pendingFailure = null;
    }
  }

  async _restoreNative(silent = false) {
    if (!this._iap) return;
    try {
      const { transactions } = await this._iap.restoreTransactions();
      for (const tx of transactions ?? []) {
        if (tx.transactionState === 'restored') await this._handleSuccess(tx.productId, silent);
      }
    } catch (e) { console.warn('[IAP] restore failed:', e.message); }
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  get(id)     { return this.CATALOG[id]; }
  isOwned(id) { return !!this._owned[id]; }
  allOwned()  { return Object.keys(this._owned); }

  async purchase(id, onSuccess, onFailure) {
    const p = this.CATALOG[id];
    if (!p) { onFailure?.('Product not found'); return; }

    if (!IS_NATIVE || !this._iap) {
      // Web / dev mode: simulate purchase
      setTimeout(() => {
        if (Math.random() < 0.96) {
          if (p.type !== 'consumable') {
            this._owned[id] = { ts: Date.now() };
            localStorage.setItem('sr_iap', JSON.stringify(this._owned));
          }
          onSuccess?.(p);
        } else {
          onFailure?.('구매가 취소되었습니다');
        }
      }, 1200);
      return;
    }

    this._pendingSuccess = onSuccess;
    this._pendingFailure = onFailure;
    try {
      await this._iap.purchaseProduct({ productId: id });
    } catch (e) {
      this._pendingSuccess = this._pendingFailure = null;
      onFailure?.(e.message || '구매 실패');
    }
  }

  async restore(onComplete) {
    if (!IS_NATIVE || !this._iap) {
      setTimeout(() => onComplete?.(this.allOwned()), 900);
      return;
    }
    await this._restoreNative(/* silent= */ false);
    onComplete?.(this.allOwned());
  }
}

// ── Singleton exports ─────────────────────────────────────────────────────────
export const adSDK = new AdMobSDK();
export const iap   = new IAPService();
