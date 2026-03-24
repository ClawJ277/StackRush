/**
 * tutorial.js — First-run tutorial overlay
 *
 * localStorage check is deferred to onGameStart() (DOMContentLoaded context)
 * to guarantee the DOM and storage are both ready.
 *
 * Step 1: Overlay shown, block frozen (tutorialActive = true).
 *         Bouncing hand + "탭해서 블록을 쌓아보세요!"
 * Step 2: First tap → block unfreezes, speed is 70% reduced for 5 drops.
 * Step 3: Perfect landing → "완벽해요! +콤보 보너스!"
 * Completes after 5 drops → fade-out, set localStorage.
 *
 * Callbacks (set by app.js before use):
 *   onTap()      — relay overlay tap to game.drop()
 *   onComplete() — remove tutorial-active class from #app
 */
export class Tutorial {
  constructor() {
    this._dropCount  = 0;
    this._wasPerfect = false;
    this._game       = null;
    this._msgTimer   = null;

    // Callbacks wired by app.js
    this.onTap      = null;
    this.onComplete = null;

    // DOM refs — resolved lazily inside _init() (called inside DOMContentLoaded)
    this._overlay = null;
    this._hand    = null;
    this._msg     = null;
    this._stepLbl = null;
    this._dots    = null;
  }

  /**
   * Lazy isDone getter — reads localStorage each time so it's always fresh.
   * Called inside DOMContentLoaded → localStorage is guaranteed available.
   */
  get isDone() {
    return !!localStorage.getItem('tutorialCompleted');
  }

  // ── Public API ───────────────────────────────────────────────────────────

  /**
   * Called at game start (inside DOMContentLoaded via app.js startGame()).
   * Shows the overlay and freezes the moving block.
   */
  onGameStart(game) {
    if (this.isDone) return;

    this._game       = game;
    this._dropCount  = 0;
    this._wasPerfect = false;

    // Freeze block until first tap; slow speed for all 5 tutorial drops
    game.tutorialActive     = true;
    game.tutorialMultiplier = 0.3;

    // The block was already spawned by game.start() → _spawnMoving() with the
    // default multiplier (1.0). Re-center it over the top stack block for a
    // perfect first drop, and clamp its speed to the tutorial rate.
    if (game._moving && game._blocks.length > 0) {
      const prev        = game._blocks[game._blocks.length - 1];
      const tutSpd      = game._speed() * 0.3;
      game._moving.x     = prev.x;                          // perfect landing position
      game._moving.speed = game._moving.speed > 0 ? tutSpd : -tutSpd; // slow speed
    }

    this._init();
    this._overlay.classList.remove('hidden', 'tut-fadeout');
    this._hand.style.opacity = '1';
    this._hand.classList.add('tut-bounce');
    this._msg.textContent = '탭해서 블록을 쌓아보세요!';
    this._updateDots(0);
  }

  /** Call from app.js game.onPerfect callback. */
  notifyPerfect() {
    if (this.isDone) return;
    this._wasPerfect = true;
  }

  /** Call from app.js game.onDrop callback. */
  notifyDrop() {
    if (this.isDone) return;
    const perfect    = this._wasPerfect;
    this._wasPerfect = false;
    this._dropCount++;

    // Unfreeze block movement after the very first tap
    if (this._dropCount === 1 && this._game) {
      this._game.tutorialActive = false;
      this._hand.classList.remove('tut-bounce');
      this._hand.style.opacity = '0';
    }

    this._updateDots(this._dropCount);

    if (perfect) {
      this._flashMsg('완벽해요! +콤보 보너스! 🎉', 1600);
    } else {
      this._flashMsg('좋아요! 계속 쌓아보세요 👍', 900);
    }

    if (this._dropCount >= 5) {
      setTimeout(() => this._finish(), 600);
    }
  }

  /** Call on game over before tutorial finishes — cleans up game state. */
  onGameOver() {
    if (this.isDone) return;
    if (this._game) {
      this._game.tutorialActive    = false;
      this._game.tutorialMultiplier = 1.0;
    }
    this._overlay?.classList.add('hidden');
    this.onComplete?.();
  }

  // ── Private ─────────────────────────────────────────────────────────────

  /**
   * Lazy DOM init — always safe to call inside DOMContentLoaded.
   * Sets up the overlay click handler once.
   */
  _init() {
    if (this._overlay) return;  // already initialised

    this._overlay = document.getElementById('tutorial-overlay');
    this._hand    = document.getElementById('tut-hand');
    this._msg     = document.getElementById('tut-msg');
    this._stepLbl = document.getElementById('tut-step-lbl');
    this._dots    = document.querySelectorAll('.tut-dot');

    // Overlay click → relay to game via onTap callback (skip button excluded)
    this._overlay.addEventListener('click', e => {
      if (e.target.closest('#btn-tut-skip')) return;
      if (!this.isDone) this.onTap?.();
    });

    document.getElementById('btn-tut-skip')
      ?.addEventListener('click', () => this._finish());
  }

  _updateDots(count) {
    if (!this._dots) return;
    this._dots.forEach((dot, i) => {
      dot.classList.toggle('filled', i < count);
    });
    if (this._stepLbl) this._stepLbl.textContent = `${count} / 5`;
  }

  _flashMsg(text, duration) {
    clearTimeout(this._msgTimer);
    this._msg.textContent = text;
    this._msg.classList.add('tut-flash');
    this._msgTimer = setTimeout(() => {
      this._msg?.classList.remove('tut-flash');
      if (!this.isDone && this._dropCount < 5) {
        this._msg.textContent = '계속 쌓아보세요!';
      }
    }, duration);
  }

  _finish() {
    if (this.isDone) return;
    localStorage.setItem('tutorialCompleted', '1');  // set before any callbacks

    if (this._game) {
      this._game.tutorialActive    = false;
      this._game.tutorialMultiplier = 1.0;
    }
    clearTimeout(this._msgTimer);

    // Ensure _init ran (needed if skip was clicked very early)
    this._init();
    this._overlay.classList.add('tut-fadeout');
    setTimeout(() => this._overlay.classList.add('hidden'), 400);

    this.onComplete?.();
  }
}
