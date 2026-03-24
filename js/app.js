import { StackGame }               from './game.js';
import { adSDK, iap }              from './monetization.js';
import { submitScore, fetchTop10 } from './firebase-db.js';
import { analyticsInit, trackLevelComplete, trackAdWatched, trackIAPPurchase } from './analytics.js';
import { Tutorial }       from './tutorial.js';
import { DailyMissions }  from './missions.js';
import { StreakSystem }   from './streak.js';
import { Notifications }  from './notifications.js';
import { SkinSystem }     from './skins.js';

/**
 * App — Main application controller
 * Manages screens, game lifecycle, monetization, persistence.
 */
class App {
  constructor() {
    // ── Persistence ──
    this.coins        = +localStorage.getItem('sr_coins')  || 100;
    this.bestScore    = +localStorage.getItem('sr_best')   || 0;
    this.scores       = JSON.parse(localStorage.getItem('sr_scores') || '[]');
    this.soundOn      = localStorage.getItem('sr_sound')  !== 'false';
    this.hqMode       = localStorage.getItem('sr_hq')     !== 'false';
    this._gamesPlayed = +localStorage.getItem('sr_games') || 0;
    this._nickname    = localStorage.getItem('sr_nickname') || '';
    this._skins       = new SkinSystem();

    // ── Canvas ──
    this._canvas = document.getElementById('gameCanvas');
    this._setupCanvas();

    // ── Game ──
    this.game = new StackGame(this._canvas);
    this.game.setColors(this._skins.getActiveSkin().colors);  // apply stored skin
    this.game.onScoreUpdate = (s, c) => this._onScoreUpdate(s, c);
    this.game.onGameOver    = (s, b) => this._onGameOver(s, b);
    this.game.onPerfect     = ()     => this._onPerfect();
    this.game.onDrop        = ()     => {
      this._playSound('drop');
      this._tutorial.notifyDrop();
    };

    // ── UI state ──
    this._currentScreen  = null;
    this._continueUsed   = false;
    this._pendingProduct = null;
    this._toastTimer     = null;
    this._audioCtx       = null;

    // ── Retention systems ────────────────────────────────────────────────────
    this._tutorial = new Tutorial();
    // Relay overlay taps to game.drop(); game canvas is pointer-events:none during tutorial
    this._tutorial.onTap = () => this.game.drop();
    // Remove tutorial-active class when tutorial finishes (re-enables canvas & UI)
    this._tutorial.onComplete = () => {
      document.getElementById('app').classList.remove('tutorial-active');
    };
    this._missions = new DailyMissions();
    this._streak   = new StreakSystem();
    // Track total game-overs for notification timing (persisted across sessions)
    this._gameOverTotal = +localStorage.getItem('sr_gameover_total') || 0;

    // ── Monetization state ──────────────────────────────────────────────────
    // ① Rewarded ad session cap (max 3 per app session)
    this._rewardedThisSession = 0;
    // ① Soft prompt fires once per gameover after declining rewarded ad
    this._softPromptShown = false;
    this._softPromptTimer = null;
    // ③ A/B variant: assigned once at install, persisted for consistency
    this._abVariant = localStorage.getItem('sr_ab_variant') || (() => {
      const v = Math.random() < 0.5 ? 'A' : 'B';
      localStorage.setItem('sr_ab_variant', v);
      return v;
    })();
    // ───────────────────────────────────────────────────────────────────────

    // ── Wire up ──
    this._bindInput();
    this._bindButtons();
    this._applyIAP();

    // ── Start ──
    this._showScreen('menu');
    this._updateMenu();
    adSDK.showBanner(!iap.isOwned('remove_ads'));
    this.game.preview();
    analyticsInit();

    // ── Streak: record today's visit, show calendar on new day ──
    const isNew = this._streak.recordVisit();
    if (isNew && !this._streak.todayClaimed) {
      setTimeout(() => this._openStreak(true), 800);
    }
  }

  // ─────────────────────────── Canvas setup ───────────────────────────────

  _setupCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3); // cap at 3× to avoid memory issues
    const W = 375, H = 667;
    this._canvas.width  = W * dpr;
    this._canvas.height = H * dpr;
    this._canvas.style.width  = W + 'px';
    this._canvas.style.height = H + 'px';
    // Expose logical dimensions so StackGame can use them without knowing about DPR
    this._canvas.logicalWidth  = W;
    this._canvas.logicalHeight = H;
    // Scale the 2D context once — all draw calls use logical coordinates from here on
    this._canvas.getContext('2d').scale(dpr, dpr);
  }

  // ─────────────────────────── Input ──────────────────────────────────────

  _bindInput() {
    const drop = (e) => {
      e.preventDefault();
      if (this._currentScreen !== null) return;
      this.game.drop();
    };
    this._canvas.addEventListener('click',      drop);
    this._canvas.addEventListener('touchstart', drop, { passive: false });
    document.addEventListener('keydown', e => {
      if (e.code === 'Space' || e.code === 'ArrowDown') drop(e);
    });
  }

  // ─────────────────────────── Buttons ────────────────────────────────────

  _bindButtons() {
    // Menu
    this._on('btn-play',        () => this.startGame());
    this._on('btn-shop',        () => { this._showScreen('shop'); this._renderSkinsSection(); this._updateShieldStock(); });
    this._on('btn-missions',    () => this._openMissions());
    this._on('btn-leaderboard', () => { this._showScreen('leaderboard'); this._renderLB(); });
    this._on('btn-settings',    () => { this._showScreen('settings'); this._syncSettings(); });
    this._on('btn-missions-close', () => this._showScreen('menu'));
    this._on('btn-streak',      () => this._openStreak(false));

    // Streak modal
    this._on('btn-streak-close', () => document.getElementById('streak-modal').classList.add('hidden'));
    this._on('btn-streak-claim', () => this._claimStreakReward());

    // Notification prompt
    this._on('btn-notif-allow', () => this._handleNotifAllow());
    this._on('btn-notif-deny',  () => {
      document.getElementById('notif-prompt').classList.add('hidden');
      localStorage.setItem('sr_notif_asked', '1');
    });

    // Game over
    this._on('btn-continue',  () => this._continueWithAd());
    this._on('btn-retry',     () => this.startGame());
    this._on('btn-go-home',   () => this._goHome());

    // Shop
    this._on('btn-shop-close', () => this._showScreen('menu'));
    this._on('btn-ad-coins',   () => this._watchAdForCoins());
    this._on('btn-buy-shield', () => this._buyShield());
    document.querySelectorAll('.btn-buy').forEach(b =>
      b.addEventListener('click', () => this._showPurchaseModal(b.dataset.product))
    );

    // Leaderboard
    document.querySelectorAll('.lb-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.lb-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this._renderLB(tab.dataset.tab);
      });
    });
    this._on('btn-lb-close', () => this._showScreen('menu'));

    // Settings
    this._on('btn-settings-close', () => this._showScreen('menu'));
    document.getElementById('toggle-sound').addEventListener('change', e => {
      this.soundOn = e.target.checked;
      localStorage.setItem('sr_sound', this.soundOn);
    });
    document.getElementById('toggle-hq').addEventListener('change', e => {
      this.hqMode = e.target.checked;
      localStorage.setItem('sr_hq', this.hqMode);
    });
    this._on('btn-restore', () => {
      this.showToast('구매 복원 중...');
      iap.restore(ids => {
        this._applyIAP();
        this.showToast(`구매 복원 완료 (${ids.length}개 항목)`);
      });
    });

    // Nickname modal
    this._on('btn-nickname-edit',   () => this._openNicknameModal());
    this._on('btn-nickname-save',   () => this._saveNickname());
    this._on('btn-nickname-cancel', () => document.getElementById('nickname-modal')?.classList.add('hidden'));

    // Purchase modal
    this._on('btn-buy-confirm', () => this._confirmPurchase());
    this._on('btn-buy-cancel',  () => document.getElementById('purchase-modal').classList.add('hidden'));

    // ① Soft prompt (shown 5s after declining rewarded ad)
    this._on('btn-soft-watch',   () => { this._dismissSoftPrompt(); this._continueWithAd(); });
    this._on('btn-soft-dismiss', () => this._dismissSoftPrompt());

    // ③ A/B Variant B popup
    this._on('btn-ab-buy',  () => {
      document.getElementById('ab-popup')?.classList.add('hidden');
      this._showPurchaseModal('starter_pack');
    });
    this._on('btn-ab-skip', () => document.getElementById('ab-popup')?.classList.add('hidden'));
  }

  // ─────────────────────────── Game lifecycle ──────────────────────────────

  startGame() {
    this._continueUsed    = false;
    this._softPromptShown = false;
    clearTimeout(this._softPromptTimer);
    this._dismissSoftPrompt();
    document.getElementById('go-ab-banner')?.classList.add('hidden');

    this._showScreen(null);
    document.getElementById('hud').classList.remove('hidden');
    this._updateHUD(0, 0);
    this._gamesPlayed++;
    localStorage.setItem('sr_games', this._gamesPlayed);

    // Track "games played today" for missions
    const gamesCompleted = this._missions.progress('games');
    gamesCompleted.forEach(id => this._onMissionComplete(id));

    // game.start() spawns the first block; tutorial.onGameStart() immediately
    // re-centers it (game._moving.x = prev.x) so the first tap is a perfect drop.
    this.game.start();
    this._tutorial.onGameStart(this.game);
    if (!this._tutorial.isDone) {
      document.getElementById('app').classList.add('tutorial-active');
    }
  }

  _onScoreUpdate(score, combo) {
    this._updateHUD(score, combo);
  }

  _onGameOver(score, blocks) {
    document.getElementById('hud').classList.add('hidden');

    // ── Persist score ──
    const isNew = score > this.bestScore;
    if (isNew) {
      this.bestScore = score;
      localStorage.setItem('sr_best', this.bestScore);
    }
    this.scores.unshift({ score, blocks, date: new Date().toLocaleDateString('ko-KR') });
    if (this.scores.length > 30) this.scores.pop();
    localStorage.setItem('sr_scores', JSON.stringify(this.scores));
    submitScore({ score, blocks, nickname: this._nickname || '익명' }).catch(() => {});

    // ④ Coin economy: award coins for game completion
    const coinsEarned = this._earnCoinsForGame(blocks);
    this.addCoins(coinsEarned);
    if (coinsEarned > 0) this.showToast(`🪙 +${coinsEarned} 코인`);

    trackLevelComplete({ score, blocks, abVariant: this._abVariant, rewardedUsed: this._continueUsed });

    // Tutorial cleanup (removes tutorial-active class via onComplete callback)
    this._tutorial.onGameOver();

    // Mission progress: blocks & score (score tracks max per game)
    {
      const bc = this._missions.progress('blocks', blocks);
      bc.forEach(id => this._onMissionComplete(id));
      const sc = this._missions.progress('score', score);
      sc.forEach(id => this._onMissionComplete(id));
    }
    this._updateMissionsBadge();

    // Notification prompt: after 3rd total game-over, ask once
    this._gameOverTotal++;
    localStorage.setItem('sr_gameover_total', this._gameOverTotal);
    if (this._gameOverTotal === 3 && !localStorage.getItem('sr_notif_asked')) {
      setTimeout(() => document.getElementById('notif-prompt')?.classList.remove('hidden'), 1800);
    }

    // Nickname prompt: on first game-over, if no nickname has been set yet
    if (!this._nickname && !localStorage.getItem('sr_nickname_asked')) {
      localStorage.setItem('sr_nickname_asked', '1');
      setTimeout(() => this._openNicknameModal(), 900);
    }

    const showGameOver = () => {
      document.getElementById('go-score').textContent  = score.toLocaleString();
      document.getElementById('go-best').textContent   = this.bestScore.toLocaleString();
      document.getElementById('go-blocks').textContent = blocks;
      document.getElementById('new-record').classList.toggle('hidden', !isNew);

      // ① 부활 버튼: 2초 딜레이 후 노출 (세션 캡 도달 시 영구 숨김)
      const continueBtn = document.getElementById('btn-continue');
      continueBtn.style.display = 'none';
      if (!this._continueUsed && this._rewardedThisSession < 3) {
        setTimeout(() => { continueBtn.style.display = 'flex'; }, 2000);
      }

      this._showScreen('gameover');
      this._updateMenu();

      // ③ A/B 테스트 배너 / 팝업 표시
      this._showABVariant();
    };

    this._playSound('gameover');

    // ② 인터스티셜: 3판마다 1회 + IAP 구매 후 24시간 미노출
    const lastIAP     = +localStorage.getItem('sr_last_iap_ts') || 0;
    const iapCooldown = (Date.now() - lastIAP) < 86_400_000; // 24h in ms
    const showInter   = adSDK.onGameEnd() && !iap.isOwned('remove_ads') && !iapCooldown;

    if (showInter) {
      localStorage.setItem('sr_last_inter_ts', Date.now());
      adSDK.showInterstitial(showGameOver);
    } else {
      showGameOver();
    }
  }

  _onPerfect() {
    this._showPerfectPopup();
    this._playSound('perfect');
    this.game._flashAlpha = 0.5;
    // Tutorial & missions
    this._tutorial.notifyPerfect();
    const completed = this._missions.progress('perfect');
    completed.forEach(id => this._onMissionComplete(id));
    // Combo tracking for combo mission
    const comboCompleted = this._missions.progress('combo', this.game._combo);
    comboCompleted.forEach(id => this._onMissionComplete(id));
  }

  // ① 보상형 광고: 세션 캡 + 거부 시 5초 후 소프트 프롬프트
  _continueWithAd() {
    if (this._rewardedThisSession >= 3) {
      this.showToast('이번 세션 부활 광고 횟수(3회)를 모두 사용했어요');
      return;
    }

    clearTimeout(this._softPromptTimer);
    this._dismissSoftPrompt();

    adSDK.showRewarded(
      () => {
        // 광고 시청 완료 — 부활
        this._rewardedThisSession++;
        this._continueUsed = true;
        trackAdWatched({ adType: 'rewarded', coinsEarned: 0 });
        const mc = this._missions.progress('ad');
        mc.forEach(id => this._onMissionComplete(id));
        this._updateMissionsBadge();
        this._showScreen(null);
        document.getElementById('hud').classList.remove('hidden');
        this.game.continueGame();
        this.showToast('계속합니다! 화이팅 🎉');
      },
      earned => {
        if (!earned) {
          this.showToast('광고를 끝까지 시청해야 보상을 받을 수 있어요');
          // 거부 후 5초 뒤 소프트 프롬프트 (세션 내 1회 한도)
          if (!this._softPromptShown && this._rewardedThisSession < 3) {
            this._softPromptTimer = setTimeout(() => this._showSoftPrompt(), 5000);
          }
        }
      }
    );
  }

  _goHome() {
    this.game.stop();
    document.getElementById('hud').classList.add('hidden');
    this._dismissSoftPrompt();
    this._showScreen('menu');
    this._updateMenu();
    adSDK.showBanner(!iap.isOwned('remove_ads'));
    this.game.preview();
  }

  // ─────────────────────────── A/B Test ───────────────────────────────────

  /**
   * ③ A/B 테스트 — 구매 유도
   *
   * Variant A (50%): 게임오버 화면에 "광고 제거 ₩3,900" 배너 상시 노출.
   * Variant B (50%): 정확히 10판 플레이 시 스타터팩 팝업 1회 노출.
   *
   * 분기 결과는 localStorage(sr_ab_variant)에 저장되어 재접속 시에도 일관성 유지.
   */
  _showABVariant() {
    if (iap.isOwned('remove_ads')) return; // 이미 구매한 유저는 노출 불필요

    if (this._abVariant === 'A') {
      document.getElementById('go-ab-banner')?.classList.remove('hidden');
    } else {
      // Variant B: 10판 달성 시 스타터팩 팝업 (1회)
      if (this._gamesPlayed === 10 && !localStorage.getItem('sr_ab_b_shown')) {
        localStorage.setItem('sr_ab_b_shown', '1');
        setTimeout(() => {
          document.getElementById('ab-popup')?.classList.remove('hidden');
        }, 800);
      }
    }
  }

  // ─────────────────────────── Soft Prompt ────────────────────────────────

  _showSoftPrompt() {
    if (this._softPromptShown) return;
    this._softPromptShown = true;
    document.getElementById('soft-prompt')?.classList.remove('hidden');
  }

  _dismissSoftPrompt() {
    clearTimeout(this._softPromptTimer);
    document.getElementById('soft-prompt')?.classList.add('hidden');
  }

  // ─────────────────────────── Screens ────────────────────────────────────

  _showScreen(name) {
    const screens = ['menu', 'gameover', 'shop', 'leaderboard', 'settings', 'missions'];
    screens.forEach(id => {
      document.getElementById('screen-' + id)?.classList.add('hidden');
    });
    if (name) document.getElementById('screen-' + name)?.classList.remove('hidden');
    this._currentScreen = name;
  }

  // ─────────────────────────── HUD & UI ───────────────────────────────────

  _updateHUD(score, combo) {
    document.getElementById('score-value').textContent = score.toLocaleString();
    document.getElementById('best-value').textContent  = this.bestScore.toLocaleString();
    const comboEl = document.getElementById('hud-combo');
    if (combo > 0) {
      comboEl.classList.remove('hidden');
      const mult    = Math.min(Math.pow(1.5, combo), 8);
      const multStr = Number.isInteger(mult) ? `×${mult}` : `×${mult.toFixed(2)}`;
      document.getElementById('combo-value').textContent = multStr;
    } else {
      comboEl.classList.add('hidden');
    }
  }

  _updateMenu() {
    document.getElementById('menu-best').textContent  = this.bestScore.toLocaleString();
    document.getElementById('menu-coins').textContent = this.coins.toLocaleString();
    document.getElementById('shop-coins').textContent = this.coins.toLocaleString();
    // Streak count
    const streakEl = document.getElementById('menu-streak');
    if (streakEl) streakEl.textContent = this._streak.streak;
    // Streak claim dot (unclaimed daily reward)
    const claimDot = document.getElementById('streak-claim-dot');
    if (claimDot) claimDot.classList.toggle('hidden', this._streak.todayClaimed);
    this._updateMissionsBadge();
  }

  _updateMissionsBadge() {
    const btn = document.getElementById('btn-missions');
    if (!btn) return;
    const count = this._missions.unclaimedReady.length;
    let dot = btn.querySelector('.mission-badge-dot');
    if (count > 0) {
      if (!dot) {
        dot = document.createElement('span');
        dot.className = 'mission-badge-dot';
        btn.appendChild(dot);
      }
      dot.textContent = count;
    } else {
      dot?.remove();
    }
    // Update missions-coins if screen open
    const mc = document.getElementById('missions-coins');
    if (mc) mc.textContent = this.coins.toLocaleString();
  }

  _showPerfectPopup() {
    const el = document.getElementById('perfect-popup');
    el.classList.remove('hidden', 'pop-anim');
    void el.offsetWidth;
    el.classList.add('pop-anim');
    setTimeout(() => el.classList.add('hidden'), 750);
  }

  // ─────────────────────────── Leaderboard ────────────────────────────────

  async _renderLB(tab = 'personal') {
    const list  = document.getElementById('lb-list');
    const MEDAL = ['🥇', '🥈', '🥉'];

    const SIMULATED = [
      { score: 48500, blocks: 485, nickname: 'StackMaster_KR' },
      { score: 42300, blocks: 423, nickname: 'TowerKing'      },
      { score: 38100, blocks: 381, nickname: 'PerfectTap99'   },
      { score: 31200, blocks: 312, nickname: 'BlockHero'      },
      { score: 27800, blocks: 278, nickname: 'TapGuru'        },
      { score: 21500, blocks: 215, nickname: 'StackRookie'    },
    ];

    if (tab === 'global') {
      list.innerHTML = '<div class="lb-empty">불러오는 중...</div>';
      const rows = (await fetchTop10()) ?? SIMULATED;
      const myRow = { score: this.bestScore, blocks: Math.round(this.bestScore / 100), nickname: (this._nickname || '나') + ' 👈', _isMe: true };
      const all = [...rows, myRow].sort((a, b) => b.score - a.score);
      list.innerHTML = all.map((r, i) => `
        <div class="lb-row ${i===0?'gold':i===1?'silver':i===2?'bronze':''} ${r._isMe?'my-row':''}">
          <span class="lb-rank">${MEDAL[i] || '#' + (i+1)}</span>
          <div class="lb-details">
            <span class="lb-score">${r.score.toLocaleString()}점</span>
            <span class="lb-meta">${r.blocks}블록 · ${r.nickname}</span>
          </div>
        </div>`).join('');
      return;
    }

    if (!this.scores.length) {
      list.innerHTML = '<div class="lb-empty">아직 기록이 없습니다.<br>플레이 후 여기에 기록이 쌓입니다!</div>';
      return;
    }
    const sorted = [...this.scores].sort((a, b) => b.score - a.score).slice(0, 10);
    list.innerHTML = sorted.map((r, i) => `
      <div class="lb-row ${i===0?'gold':i===1?'silver':i===2?'bronze':''}">
        <span class="lb-rank">${MEDAL[i] || '#' + (i+1)}</span>
        <div class="lb-details">
          <span class="lb-score">${r.score.toLocaleString()}점</span>
          <span class="lb-meta">${r.blocks}블록 · ${r.date}</span>
        </div>
      </div>`).join('');
  }

  // ─────────────────────────── Shop / IAP ─────────────────────────────────

  _showPurchaseModal(productId) {
    const p = iap.get(productId);
    if (!p) return;
    if (iap.isOwned(productId) && p.type !== 'consumable') {
      this.showToast('이미 구매한 상품입니다');
      return;
    }
    document.getElementById('pm-icon').textContent  = p.icon || '🛒';
    document.getElementById('pm-name').textContent  = p.name;
    document.getElementById('pm-desc').textContent  = p.desc || '';
    document.getElementById('pm-price').textContent = p.price;
    this._pendingProduct = productId;
    document.getElementById('purchase-modal').classList.remove('hidden');
  }

  _confirmPurchase() {
    document.getElementById('purchase-modal').classList.add('hidden');
    const id = this._pendingProduct;
    if (!id) return;

    this.showToast('처리 중...');
    iap.purchase(id,
      p => {
        this.showToast(`✅ "${p.name}" 구매 완료!`);
        if (p.coins)          this.addCoins(p.coins);
        if (id === 'remove_ads')  adSDK.removeAds();
        if (id === 'starter_pack') ['neon','pastel','fire'].forEach(s => this._skins.unlock(s));

        // ② IAP 구매 타임스탬프 기록 → 24시간 인터스티셜 억제
        localStorage.setItem('sr_last_iap_ts', Date.now());
        trackIAPPurchase({ productId: id, value: p.priceKrw ?? 0, currency: 'KRW' });

        // AB popup 닫기 (구매 성공 시)
        document.getElementById('ab-popup')?.classList.add('hidden');
        document.getElementById('go-ab-banner')?.classList.add('hidden');

        this._applyIAP();
        this._updateMenu();
      },
      err => this.showToast(`❌ ${err}`)
    );
  }

  _watchAdForCoins() {
    adSDK.showRewarded(
      () => {
        this.addCoins(50);
        trackAdWatched({ adType: 'rewarded', coinsEarned: 50 });
        this.showToast('🪙 코인 50개 획득!');
        const mc = this._missions.progress('ad');
        mc.forEach(id => this._onMissionComplete(id));
        this._updateMissionsBadge();
      },
      earned => { if (!earned) this.showToast('광고를 끝까지 시청해야 코인을 받을 수 있어요'); }
    );
  }

  _applyIAP() {
    if (iap.isOwned('remove_ads')) {
      adSDK.removeAds();
      const b = document.querySelector('[data-product="remove_ads"]');
      if (b) { b.textContent = '구매됨'; b.disabled = true; }
    }
    if (iap.isOwned('starter_pack')) {
      const b = document.querySelector('[data-product="starter_pack"]');
      if (b) { b.textContent = '구매됨'; b.disabled = true; }
    }
  }

  addCoins(n) {
    this.coins += n;
    localStorage.setItem('sr_coins', this.coins);
    this._updateMenu();
  }

  // ─────────────────────────── Coin Economy ────────────────────────────────

  /**
   * ④ 게임 1회 완료 시 블록 수 기반 코인 지급.
   *
   * 공식: max(1, floor(blocks × 0.3))
   * 목표: 일 평균 5게임, 게임당 20블록 → 6코인/게임 × 5 = 30코인/일
   *       14일 누적: 100(시작) + 420 = 520코인 → 500코인 스킨 구매 가능 ✓
   *
   * @param {number} blocks  쌓은 블록 수
   * @returns {number}  지급 코인 수
   */
  _earnCoinsForGame(blocks) {
    return Math.max(1, Math.floor(blocks * 0.3));
  }

  // ─────────────────────────── Settings ───────────────────────────────────

  _syncSettings() {
    document.getElementById('toggle-sound').checked = this.soundOn;
    document.getElementById('toggle-hq').checked    = this.hqMode;
    const nd = document.getElementById('nickname-display');
    if (nd) nd.textContent = this._nickname || '설정 안됨';
  }

  // ─────────────────────────── Toast ──────────────────────────────────────

  showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ─────────────────────────── Audio ──────────────────────────────────────

  _playSound(type) {
    if (!this.soundOn) return;
    try {
      if (!this._audioCtx) this._audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const ctx  = this._audioCtx;
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      const now = ctx.currentTime;
      switch (type) {
        case 'drop':
          osc.type = 'sine';
          osc.frequency.setValueAtTime(520, now);
          osc.frequency.exponentialRampToValueAtTime(260, now + 0.08);
          gain.gain.setValueAtTime(0.25, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.08);
          osc.start(now); osc.stop(now + 0.08);
          break;
        case 'perfect':
          osc.type = 'sine';
          osc.frequency.setValueAtTime(880,  now);
          osc.frequency.setValueAtTime(1320, now + 0.06);
          osc.frequency.setValueAtTime(1760, now + 0.12);
          gain.gain.setValueAtTime(0.35, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
          osc.start(now); osc.stop(now + 0.35);
          break;
        case 'gameover':
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(400, now);
          osc.frequency.exponentialRampToValueAtTime(60, now + 0.55);
          gain.gain.setValueAtTime(0.28, now);
          gain.gain.exponentialRampToValueAtTime(0.01, now + 0.55);
          osc.start(now); osc.stop(now + 0.55);
          break;
      }
    } catch (_) { /* AudioContext not available */ }
  }

  // ─────────────────────────── Missions ───────────────────────────────────

  _openMissions() {
    this._showScreen('missions');
    this._renderMissions();
    const mc = document.getElementById('missions-coins');
    if (mc) mc.textContent = this.coins.toLocaleString();
  }

  _renderMissions() {
    const list = document.getElementById('missions-list');
    if (!list) return;
    list.innerHTML = this._missions.missions.map(m => {
      const pct     = Math.min(100, Math.round((m.progress / m.target) * 100));
      const done    = m.completed;
      const claimed = m.claimed;
      return `
        <div class="mission-item ${done ? 'mission-done' : ''} ${claimed ? 'mission-claimed' : ''}">
          <div class="mission-icon">${m.icon}</div>
          <div class="mission-body">
            <div class="mission-title">${m.title}</div>
            <div class="mission-desc">${m.desc}</div>
            <div class="mission-progress-bar">
              <div class="mission-fill" style="width:${pct}%"></div>
            </div>
            <div class="mission-count">${m.progress} / ${m.target}</div>
          </div>
          <div class="mission-reward">
            ${claimed
              ? '<span class="mission-claimed-lbl">완료</span>'
              : done
                ? `<button class="btn-mission-claim" data-id="${m.id}">🪙 ${m.reward}<br>받기</button>`
                : `<div class="mission-reward-lbl">🪙 ${m.reward}</div>`
            }
          </div>
        </div>`;
    }).join('');

    // Bind claim buttons
    list.querySelectorAll('.btn-mission-claim').forEach(btn => {
      btn.addEventListener('click', () => this._claimMission(btn.dataset.id));
    });

    // Reset timer label
    const resetLbl = document.getElementById('missions-reset-lbl');
    if (resetLbl) {
      const ms  = this._missions.msUntilReset;
      const hrs = Math.floor(ms / 3_600_000);
      const min = Math.floor((ms % 3_600_000) / 60_000);
      resetLbl.textContent = `⏰ ${hrs}시간 ${min}분 후 미션 초기화`;
    }
  }

  _claimMission(missionId) {
    const coins = this._missions.claim(missionId);
    if (!coins) return;
    this.addCoins(coins);
    this.showToast(`🎉 미션 완료! 🪙 +${coins} 코인`);
    this._renderMissions();
    this._updateMissionsBadge();
  }

  _onMissionComplete(id) {
    const m = this._missions.missions.find(m => m.id === id);
    if (!m) return;
    this.showToast(`📋 미션 달성! "${m.title}" — 🪙 ${m.reward}코인 획득 가능!`);
  }

  // ─────────────────────────── Streak ─────────────────────────────────────

  _openStreak(autoShowClaim = false) {
    const modal = document.getElementById('streak-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    this._renderStreakCalendar();

    const claimBtn = document.getElementById('btn-streak-claim');
    if (claimBtn) {
      claimBtn.disabled      = this._streak.todayClaimed;
      claimBtn.textContent   = this._streak.todayClaimed
        ? '오늘 보상 이미 수령 ✓'
        : `오늘 보상 받기 🎁 (+${this._streak.todayReward}코인)`;
    }
  }

  _renderStreakCalendar() {
    const numEl = document.getElementById('streak-num');
    if (numEl) numEl.textContent = this._streak.streak;

    const shieldEl = document.getElementById('streak-shield-count');
    if (shieldEl) shieldEl.textContent = this._streak.shields;

    const cal = document.getElementById('streak-calendar');
    if (!cal) return;
    const days = this._streak.getCalendar();
    cal.innerHTML = days.map((d, i) => `
      <div class="streak-day ${d.claimed ? 'streak-day-done' : ''} ${d.isToday ? 'streak-day-today' : ''}">
        <div class="streak-day-label">${d.label}</div>
        <div class="streak-day-icon">${d.claimed ? '✅' : d.isToday ? '🎁' : '⬜'}</div>
        <div class="streak-day-reward">+${d.reward}</div>
      </div>`).join('');
  }

  _claimStreakReward() {
    const coins = this._streak.claimToday();
    if (!coins) { this.showToast('오늘 보상은 이미 받았어요!'); return; }
    this.addCoins(coins);
    this.showToast(`🔥 ${this._streak.streak}일 연속 출석! 🪙 +${coins} 코인`);
    const claimBtn = document.getElementById('btn-streak-claim');
    if (claimBtn) {
      claimBtn.disabled    = true;
      claimBtn.textContent = '오늘 보상 이미 수령 ✓';
    }
    this._renderStreakCalendar();
    this._updateMenu();
  }

  // ─────────────────────────── Skins ──────────────────────────────────────

  _renderSkinsSection() {
    const list = document.getElementById('skin-list');
    if (!list) return;
    list.innerHTML = this._skins.catalog.map(skin => {
      const owned    = this._skins.isOwned(skin.id);
      const active   = this._skins.activeSkinId === skin.id;
      const swatches = skin.colors.slice(0, 6).map(c =>
        `<span class="skin-swatch" style="background:${c}"></span>`).join('');
      const btn = active
        ? `<button class="btn-skin-action btn-skin-active" disabled>착용중</button>`
        : owned
          ? `<button class="btn-skin-action btn-skin-equip" data-skin="${skin.id}">착용</button>`
          : `<button class="btn-skin-action btn-skin-buy"   data-skin="${skin.id}">🪙 ${skin.price}</button>`;
      return `
        <div class="skin-item ${active ? 'skin-active' : ''}">
          <div class="skin-icon">${skin.icon}</div>
          <div class="skin-body">
            <div class="skin-name">${skin.name}</div>
            <div class="skin-swatches">${swatches}</div>
          </div>
          ${btn}
        </div>`;
    }).join('');

    list.querySelectorAll('.btn-skin-buy').forEach(btn =>
      btn.addEventListener('click', () => this._buySkin(btn.dataset.skin)));
    list.querySelectorAll('.btn-skin-equip').forEach(btn =>
      btn.addEventListener('click', () => this._activateSkin(btn.dataset.skin)));
  }

  _buySkin(id) {
    const skin = this._skins.catalog.find(s => s.id === id);
    if (!skin) return;
    if (this.coins < skin.price) {
      this.showToast('코인이 부족해요 🪙'); return;
    }
    this.addCoins(-skin.price);
    this._skins.buy(id);
    this._activateSkin(id);
    this.showToast(`${skin.icon} "${skin.name}" 스킨 구매 완료!`);
  }

  _activateSkin(id) {
    const colors = this._skins.activate(id);
    if (!colors) return;
    this.game.setColors(colors);
    this._renderSkinsSection();
    const skin = this._skins.getActiveSkin();
    this.showToast(`${skin.icon} "${skin.name}" 스킨 착용!`);
  }

  // ─────────────────────────── Shield shop ────────────────────────────────

  _buyShield() {
    if (this._streak.shields >= 3) {
      this.showToast('실드가 이미 최대 (3개)입니다 🛡️'); return;
    }
    if (this.coins < 200) {
      this.showToast('코인이 부족해요 🪙'); return;
    }
    this.addCoins(-200);
    this._streak.addShield();
    this._updateShieldStock();
    this.showToast(`🛡️ 스트릭 실드 구매 완료! (보유: ${this._streak.shields}/3)`);
  }

  _updateShieldStock() {
    const label = document.getElementById('shield-stock-label');
    if (label) label.textContent = `(${this._streak.shields}/3)`;
    const btn = document.getElementById('btn-buy-shield');
    if (btn) btn.disabled = this._streak.shields >= 3;
  }

  // ─────────────────────────── Nickname ───────────────────────────────────

  _openNicknameModal() {
    const modal = document.getElementById('nickname-modal');
    if (!modal) return;
    const input = document.getElementById('nickname-input');
    if (input) input.value = this._nickname;
    modal.classList.remove('hidden');
    setTimeout(() => input?.focus(), 80);
  }

  _saveNickname() {
    const input = document.getElementById('nickname-input');
    const name  = (input?.value || '').trim().slice(0, 10);
    this._nickname = name;
    localStorage.setItem('sr_nickname', name);
    document.getElementById('nickname-modal')?.classList.add('hidden');
    const nd = document.getElementById('nickname-display');
    if (nd) nd.textContent = name || '설정 안됨';
    this.showToast(name ? `닉네임 "${name}" 저장 완료!` : '닉네임이 초기화되었어요');
  }

  // ─────────────────────────── Notifications ───────────────────────────────

  async _handleNotifAllow() {
    document.getElementById('notif-prompt').classList.add('hidden');
    localStorage.setItem('sr_notif_asked', '1');
    const granted = await Notifications.request();
    this.showToast(granted ? '🔔 알림이 설정되었어요!' : '알림을 허용하지 않았어요');
  }

  // ─────────────────────────── Utils ──────────────────────────────────────

  _on(id, fn) {
    document.getElementById(id)?.addEventListener('click', fn);
  }
}

// ── Boot ──
document.addEventListener('DOMContentLoaded', () => {
  window.app = new App();
});

// ═══════════════════════════════════════════════════════════════════════════
// CoinEconomy — Utility functions for coin economy balancing
//
// Design target: free user playing 5 games/day can afford a 500-coin skin
//                in 14 days WITHOUT watching rewarded ads.
//
//   Coins earned per game: max(1, floor(blocks × 0.3))
//   At 20 blocks/game avg: 6 coins/game × 5 games/day = 30 coins/day
//   Starting coins:         100
//   Days to 500 coins:      ceil(400 / 30) = 14 ✓
//
//   With 1 rewarded ad/day (50 coins): ceil(400 / 80) = 5 days — premium path
// ═══════════════════════════════════════════════════════════════════════════
export const CoinEconomy = {

  /**
   * Required daily coin earnings to afford `skinPrice` coins in `days` days.
   *
   * @param {number} skinPrice     Skin price in coins (default 500)
   * @param {number} days          Target days to goal (default 14)
   * @param {number} startingCoins Coins at install (default 100)
   * @returns {{ dailyTarget: number, perGameAt20Blocks: number, gamesPerDay: number }}
   *
   * @example
   *   CoinEconomy.dailyTarget()
   *   // → { dailyTarget: 29, perGameAt20Blocks: 6, gamesPerDay: 5 }
   */
  dailyTarget(skinPrice = 500, days = 14, startingCoins = 100) {
    const needed          = Math.max(0, skinPrice - startingCoins); // 400
    const dailyNeeded     = Math.ceil(needed / days);               // 29
    const gamesPerDay     = 5;
    const perGameAt20Blks = Math.ceil(dailyNeeded / gamesPerDay);   // 6
    return { dailyTarget: dailyNeeded, perGameAt20Blocks: perGameAt20Blks, gamesPerDay };
  },

  /**
   * Coins earned for a single completed game.
   *
   * @param {number} blocks  Blocks stacked
   * @returns {number}
   */
  coinsForGame(blocks) {
    return Math.max(1, Math.floor(blocks * 0.3));
  },

  /**
   * Full daily income summary for balancing spreadsheets.
   *
   * @param {number} avgGamesPerDay
   * @param {number} avgBlocksPerGame
   * @param {number} rewardedAdsPerDay  Rewarded ads watched per day
   * @returns {{ perGame, fromGames, fromAds, totalPerDay, daysTo500 }}
   *
   * @example
   *   CoinEconomy.dailySummary(5, 20, 0)
   *   // → { perGame: 6, fromGames: 30, fromAds: 0, totalPerDay: 30, daysTo500: 14 }
   *
   *   CoinEconomy.dailySummary(5, 20, 1)
   *   // → { perGame: 6, fromGames: 30, fromAds: 50, totalPerDay: 80, daysTo500: 5 }
   */
  dailySummary(avgGamesPerDay = 5, avgBlocksPerGame = 20, rewardedAdsPerDay = 0) {
    const perGame     = this.coinsForGame(avgBlocksPerGame);
    const fromGames   = perGame * avgGamesPerDay;
    const fromAds     = rewardedAdsPerDay * 50;
    const totalPerDay = fromGames + fromAds;
    const daysTo500   = totalPerDay > 0 ? Math.ceil(400 / totalPerDay) : Infinity;
    return { perGame, fromGames, fromAds, totalPerDay, daysTo500 };
  },
};
