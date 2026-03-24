'use strict';

/**
 * StackGame — Core game engine
 * Features:
 *   - Block stacking with overlap trimming
 *   - Tower wobble oscillation (25/41/61+ floors)
 *   - Perfect landing impact shake
 *   - Debris particles from cut blocks
 *   - Wind effect (floors 26-50, sine-wave speed variation)
 *   - Random obstacles (floor 51+, clipping on drop)
 *   - Skin system via setColors()
 */
class StackGame {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx    = canvas.getContext('2d');

    // ── Game constants ──
    this.BLOCK_H   = 22;
    this.BLOCK_GAP = 3;
    this.INIT_W    = 160;
    this.MIN_W     = 18;
    this.PERFECT   = 8;

    this.COLORS = [
      '#E63946','#F4A261','#E9C46A','#2A9D8F',
      '#457B9D','#A8DADC','#06D6A0','#EF476F',
      '#FFD166','#118AB2','#7B2D8B','#E76F51',
    ];

    // ── Callbacks ──
    this.onScoreUpdate = null;
    this.onGameOver    = null;
    this.onPerfect     = null;
    this.onDrop        = null;

    // Tutorial controls — set once in constructor, NOT in _reset(),
    // so tutorial.onGameStart() can set them before game.start() and
    // game.start() → _reset() won't clobber them.
    this.tutorialMultiplier = 1.0;
    this.tutorialActive     = false;

    // Logical canvas dimensions (independent of devicePixelRatio).
    // app.js._setupCanvas() sets canvas.logicalWidth/Height after scaling the context;
    // we cache them here so game logic always works in logical (CSS pixel) space.
    this.W = canvas.logicalWidth  ?? canvas.width;
    this.H = canvas.logicalHeight ?? canvas.height;

    this._state = 'idle';
    this._reset();
  }

  // ─────────────────────────── public API ───────────────────────────────

  start() {
    this._stop();
    this._reset();
    this._initStack();
    this._spawnMoving();
    this._state = 'playing';
    this._lastTs = performance.now();
    this._raf = requestAnimationFrame(ts => this._loop(ts));
  }

  drop() {
    if (this._state !== 'playing' || !this._moving) return;

    const prev = this._blocks[this._blocks.length - 1];
    const curr = this._moving;

    // ⑤ Obstacle clipping: chew off the side of the block that overlaps an obstacle.
    //    Runs before the stack-overlap check so curr.x/w are already trimmed.
    for (const obs of this._obstacles) {
      if (obs.side === 'left') {
        const obsRight = obs.x + obs.w;
        if (curr.x < obsRight) {
          const cut = Math.min(obsRight - curr.x, curr.w);
          if (cut > 1) this._spawnDebris(curr.x, curr.y, cut, curr.h, curr.color, -1);
          curr.x += cut;
          curr.w -= cut;
        }
      } else {
        if (curr.x + curr.w > obs.x) {
          const cut = Math.min((curr.x + curr.w) - obs.x, curr.w);
          if (cut > 1) this._spawnDebris(curr.x + curr.w - cut, curr.y, cut, curr.h, curr.color, 1);
          curr.w -= cut;
        }
      }
    }
    this._obstacles = [];   // consumed — cleared regardless of game-over
    if (curr.w <= 0) {
      this._state = 'gameover';
      this._shake(18);
      if (this.onGameOver) this.onGameOver(this._score, this._count);
      return;
    }

    const oLeft  = Math.max(curr.x, prev.x);
    const oRight = Math.min(curr.x + curr.w, prev.x + prev.w);
    const oW     = oRight - oLeft;

    if (oW <= 0) {
      this._state = 'gameover';
      this._shake(18);
      if (this.onGameOver) this.onGameOver(this._score, this._count);
      return;
    }

    const diff      = Math.abs(curr.x - prev.x);
    const isPerfect = diff <= this.PERFECT;

    if (isPerfect) {
      this._combo++;
      curr.x = prev.x;
      curr.w = prev.w;
      this._spawnParticles(curr.x + curr.w / 2, curr.y, '#FFD700');
      this._triggerImpact();      // ← perfect landing "쾅" effect
      if (this.onPerfect) this.onPerfect();
    } else {
      this._combo = 0;

      // ── Spawn debris from cut piece(s) ──────────────────────────────
      const leftCutW = oLeft - curr.x;              // left overhang
      if (leftCutW > 1) {
        this._spawnDebris(curr.x, curr.y, leftCutW, curr.h, curr.color, -1);
      }
      const rightCutW = (curr.x + curr.w) - oRight; // right overhang
      if (rightCutW > 1) {
        this._spawnDebris(oRight, curr.y, rightCutW, curr.h, curr.color, 1);
      }
      // ────────────────────────────────────────────────────────────────

      curr.x = oLeft;
      curr.w = oW;
    }

    const base       = 100 + Math.floor(this._speed() * 8);
    const multiplier = isPerfect ? Math.min(Math.pow(1.5, this._combo), 8) : 1;
    const pts        = Math.round(base * multiplier);
    this._score += pts;
    this._count++;

    this._blocks.push({ x: curr.x, y: curr.y, w: curr.w, h: curr.h, color: curr.color, perfect: isPerfect });

    // Camera scroll
    const topY    = curr.y;
    const threshold = this.H * 0.38;
    if (topY - this._camY < threshold) this._camTarget = topY - threshold;

    if (this.onScoreUpdate) this.onScoreUpdate(this._score, this._combo);
    if (this.onDrop)        this.onDrop();
    this._spawnMoving();
  }

  continueGame() {
    if (this._state !== 'gameover') return;
    this._stop();

    // Clear gameover visual artifacts
    this._shakeTimer = 0;
    this._shakeX     = 0;
    this._shakeForce = 0;
    this._impactAmp  = 0;

    // Revival flash: bright green screen pulse
    this._flashColor = '#4DFF91';
    this._flashAlpha = 0.75;

    // Spawn revival particles from top of stack
    const top = this._blocks[this._blocks.length - 1];
    if (top) this._spawnParticles(top.x + top.w / 2, top.y, '#4DFF91');

    this._state = 'playing';
    this._spawnMoving();
    this._lastTs = performance.now();
    this._raf = requestAnimationFrame(ts => this._loop(ts));
  }

  preview() {
    this._stop();
    this._reset();
    const cx   = this.W / 2;
    const base = this.H - 100;
    const ws   = [160, 140, 120, 100, 80, 60, 40, 24];
    ws.forEach((w, i) => {
      this._blocks.push({
        x: cx - w / 2,
        y: base - i * (this.BLOCK_H + this.BLOCK_GAP),
        w, h: this.BLOCK_H,
        color: this.COLORS[i % this.COLORS.length],
        perfect: i % 3 === 0,
      });
    });
    this._state = 'preview';
    this._raf = requestAnimationFrame(ts => this._loop(ts));
  }

  stop() { this._stop(); }

  /** Replace the active block color palette (called when player equips a skin). */
  setColors(colors) {
    if (!Array.isArray(colors) || !colors.length) return;
    this.COLORS = [...colors];
  }

  // ─────────────────────────── private ──────────────────────────────────

  _reset() {
    this._blocks     = [];
    this._moving     = null;
    this._score      = 0;
    this._combo      = 0;
    this._count      = 0;
    this._camY       = 0;
    this._camTarget  = 0;
    this._colorIdx   = 0;
    this._lastTs     = 0;

    // Existing effects
    this._particles  = [];
    this._flashAlpha = 0;
    this._flashColor = '#FFD700';
    this._shakeX     = 0;
    this._shakeTimer = 0;
    this._shakeForce = 0;

    // ① Tower wobble oscillation
    this._wobbleT    = 0;   // time accumulator (seconds)

    // ② Perfect impact shake
    this._impactAmp  = 0;   // current impact amplitude (decays)
    this._impactT    = 0;   // impact oscillation phase (seconds)

    // ③ Debris particles
    this._debris     = [];

    // ④ Wind effect
    this._windT      = 0;   // wind time accumulator (seconds)
    this._windStreaks = [];  // visual wind streak particles
    this._windSpawnTimer = 0;

    // ⑤ Obstacles (floor 51+)
    this._obstacles  = [];

    // Preview
    this._previewT   = 0;

    // (tutorialMultiplier and tutorialActive live in the constructor — not reset here)
  }

  _stop() {
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; }
  }

  _initStack() {
    const cx = this.W / 2;
    this._blocks.push({
      x: cx - this.INIT_W / 2,
      y: this.H - 80,
      w: this.INIT_W, h: this.BLOCK_H,
      color: this.COLORS[0], perfect: false,
    });
  }

  _speed() {
    return Math.min(2.5 + Math.floor(this._count / 8) * 0.35, 9);
  }

  _spawnMoving() {
    const prev  = this._blocks[this._blocks.length - 1];
    const spd   = this._speed() * (this.tutorialMultiplier ?? 1);
    const fromL = this._count % 2 === 0;
    const n     = this._count;

    this._moving = {
      x:            fromL ? -prev.w : this.W,
      y:            prev.y - this.BLOCK_H - this.BLOCK_GAP,
      w:            prev.w,
      h:            this.BLOCK_H,
      speed:        fromL ? spd : -spd,
      color:        this.COLORS[(this._colorIdx++) % this.COLORS.length],
      windAffected: n >= 25 && n < 50,   // ④ wind zone
    };
    this._maybeSpawnObstacle(this._moving.y);  // ⑤ possibly place obstacle for this floor
  }

  // ⑤ Randomly place one obstacle at landing height when floor >= 51.
  //   Chance increases every 10 floors (20% → 30% → 40%+ at 70+).
  _maybeSpawnObstacle(y) {
    if (this._count < 50) return;
    const chance = this._count >= 70 ? 0.40 : this._count >= 60 ? 0.30 : 0.20;
    if (Math.random() >= chance) return;
    const onLeft = Math.random() < 0.5;
    this._obstacles = [{
      x:    onLeft ? 0 : this.W - 30,
      y,
      w:    30,
      h:    this.BLOCK_H,
      side: onLeft ? 'left' : 'right',
    }];
  }

  _shake(intensity) {
    this._shakeTimer = 22;
    this._shakeForce = intensity;
  }

  // ② Trigger perfect-landing impact shake
  _triggerImpact() {
    const n = this._count;
    // Impact amplitude scales with wobble zone
    this._impactAmp = n >= 61 ? 9 : n >= 41 ? 6 : n >= 25 ? 4 : 3;
    this._impactT   = 0;
  }

  // ① Compute total wobble X offset
  _wobbleOffset() {
    if (this._state !== 'playing') return 0;
    const n = this._count;

    let amp = 0, period = 1;
    if      (n >= 61) { amp = 10; period = 0.6; }
    else if (n >= 41) { amp = 5;  period = 0.9; }
    else if (n >= 25) { amp = 2;  period = 1.2; }
    else return this._impactAmp > 0 ? this._impactAmp * Math.sin(this._impactT * 28) : 0;

    // Smooth fade-in over 5 floors when crossing each threshold
    const threshold = n >= 61 ? 61 : n >= 41 ? 41 : 25;
    const fadeIn    = Math.min((n - threshold) / 5, 1);

    // Base oscillation
    const base = amp * fadeIn * Math.sin(2 * Math.PI * this._wobbleT / period);

    // ② Impact overlay: fast-decaying high-frequency oscillation ("쾅" thump)
    const impact = this._impactAmp * Math.sin(this._impactT * 28); // ~4.5 Hz ring

    return base + impact;
  }

  // ③ Spawn debris from a cut block piece
  _spawnDebris(x, y, w, h, color, dir) {
    // Cap total debris
    if (this._debris.length >= 30) return;

    const numPieces = w > 25 ? 2 : 1;
    const pw = w / numPieces;

    for (let i = 0; i < numPieces; i++) {
      this._debris.push({
        x:    x + pw * i,
        y,
        w:    pw,
        h,
        vx:   dir * (2.5 + Math.random() * 3.5),
        vy:   -(0.5 + Math.random() * 2),  // slight upward pop
        rot:  0,
        vrot: (Math.random() - 0.5) * 0.18,
        color,
        life:  1,
        decay: 0.018 + Math.random() * 0.012,
      });
    }
  }

  // ④ Spawn visual wind streak near movingBlock Y
  _spawnWindStreak(worldY) {
    if (this._windStreaks.length >= 20) return;
    const windStrength = Math.sin(this._windT * Math.PI);
    if (Math.abs(windStrength) < 0.1) return;

    const dir     = Math.sign(windStrength);
    const startX  = dir > 0 ? -60 : this.W + 60;

    this._windStreaks.push({
      x:     startX,
      y:     worldY + (Math.random() - 0.5) * 80,
      vx:    dir * (3 + Math.random() * 3) * Math.abs(windStrength),
      len:   12 + Math.random() * 28,
      dir,
      life:  1,
      decay: 0.035 + Math.random() * 0.025,
    });
  }

  _loop(ts) {
    const dt = Math.min((ts - (this._lastTs || ts)) / 16.67, 3);
    this._lastTs = ts;
    this._update(dt);
    this._render();
    if (this._state !== 'gameover') {
      this._raf = requestAnimationFrame(t => this._loop(t));
    }
  }

  _update(dt) {
    const dtSec = dt / 60; // convert to seconds

    // ── Moving block + ④ wind ──────────────────────────────────────────
    // Freeze block position while tutorial overlay is active (waiting for first tap)
    if (this._moving && this._state === 'playing' && !this.tutorialActive) {
      const mb = this._moving;
      const W  = this.W;

      // ④ Wind: additive sine-wave force on block position
      let windAdd = 0;
      if (mb.windAffected) {
        // Amplitude 0.8 px/frame, period ~2s, fades in over first 5 floors
        const windFade = Math.min((this._count - 25) / 5, 1);
        windAdd = 0.8 * windFade * Math.sin(this._windT * Math.PI);
      }

      mb.x += (mb.speed + windAdd) * dt;

      if (mb.x < -mb.w * 0.6) {
        mb.x     = -mb.w * 0.6;
        mb.speed =  Math.abs(mb.speed);
      } else if (mb.x + mb.w > W + mb.w * 0.6) {
        mb.x     = W - mb.w * 0.4;
        mb.speed = -Math.abs(mb.speed);
      }
    }

    // ── Time accumulators ─────────────────────────────────────────────

    // ① Wobble time
    if (this._count >= 25 && this._state === 'playing') {
      this._wobbleT += dtSec;
    }

    // ④ Wind time (active during wind zone)
    if (this._count >= 25 && this._count < 50 && this._state === 'playing') {
      this._windT += dtSec;
    }

    // ② Impact decay: exponential ring-down
    if (this._impactAmp > 0.05) {
      this._impactT   += dtSec;
      this._impactAmp *= Math.pow(0.82, dt); // ~5 frame half-life
    } else {
      this._impactAmp = 0;
    }

    // Preview float
    if (this._state === 'preview') {
      this._previewT += 0.02 * dt;
    }

    // ── Camera lerp ───────────────────────────────────────────────────
    this._camY += (this._camTarget - this._camY) * 0.07 * dt;

    // ── Gameover shake ────────────────────────────────────────────────
    if (this._shakeTimer > 0) {
      this._shakeTimer -= dt;
      this._shakeX = (Math.random() - 0.5) * this._shakeForce * (this._shakeTimer / 22);
    } else { this._shakeX = 0; }

    // ── Flash ─────────────────────────────────────────────────────────
    if (this._flashAlpha > 0) this._flashAlpha -= 0.06 * dt;

    // ── Circle particles (perfect landing) ───────────────────────────
    this._particles = this._particles.filter(p => p.life > 0);
    this._particles.forEach(p => {
      p.x  += p.vx * dt;
      p.y  += p.vy * dt;
      p.vy += 0.18 * dt;
      p.life -= p.decay * dt;
    });

    // ── ③ Debris physics ──────────────────────────────────────────────
    this._debris = this._debris.filter(d => d.life > 0);
    this._debris.forEach(d => {
      d.x   += d.vx  * dt;
      d.y   += d.vy  * dt;
      d.vy  += 0.35  * dt;     // stronger gravity than particles
      d.vx  *= Math.pow(0.99, dt); // subtle air resistance
      d.rot += d.vrot * dt;
      d.life -= d.decay * dt;
    });

    // ── ④ Wind streaks ────────────────────────────────────────────────
    if (this._moving && this._count >= 25 && this._count < 50 && this._state === 'playing') {
      this._windSpawnTimer -= dt;
      if (this._windSpawnTimer <= 0) {
        this._spawnWindStreak(this._moving.y);
        this._windSpawnTimer = 8 + Math.random() * 12;
      }
    }

    this._windStreaks = this._windStreaks.filter(s => s.life > 0);
    this._windStreaks.forEach(s => {
      s.x    += s.vx * dt;
      s.life -= s.decay * dt;
    });
  }

  _render() {
    const ctx = this.ctx;
    const W   = this.W;
    const H   = this.H;

    ctx.clearRect(0, 0, W, H);
    this._drawBg(ctx, W, H);

    ctx.save();

    // ① Wobble + ② impact + gameover shake all combined as X offset
    const wobble = this._wobbleOffset();
    ctx.translate((this._shakeX + wobble) | 0, 0);
    ctx.translate(0, -(this._camY | 0));

    // Stacked blocks
    this._blocks.forEach((b, i) => this._drawBlock(ctx, b, i === 0));

    // ⑤ Obstacles — drawn in world space so they scroll with camera
    this._obstacles.forEach(obs => this._drawObstacle(ctx, obs));

    // Guide line
    if (this._moving && this._state === 'playing') {
      const prev = this._blocks[this._blocks.length - 1];
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth   = 1;
      ctx.setLineDash([5, 5]);
      ctx.strokeRect(prev.x + 0.5, this._moving.y + 0.5, prev.w - 1, this._moving.h - 1);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Moving block
    if (this._moving && this._state === 'playing') {
      this._drawBlock(ctx, { ...this._moving, perfect: false }, false, 0.88);
    }

    // ③ Debris (world-space rectangles with rotation)
    this._drawDebris(ctx);

    // Circle particles (perfect landing)
    this._particles.forEach(p => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle   = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // ④ Wind streaks
    if (this._windStreaks.length > 0) {
      this._drawWindStreaks(ctx);
    }

    ctx.restore();

    // Screen-space flash (color varies: gold for perfect, green for revival)
    if (this._flashAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(this._flashAlpha, 0.45);
      ctx.fillStyle   = this._flashColor || '#FFD700';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // ④ Wind zone indicator (screen-space HUD hint)
    if (this._state === 'playing' && this._count >= 25 && this._count < 50) {
      this._drawWindHUD(ctx, W);
    }
  }

  // ─────────────────────────── draw helpers ─────────────────────────────

  _drawBg(ctx, W, H) {
    const t   = Math.min(this._count / 55, 1);
    const top = this._lerpColor([8,8,25],   [10,5,50],  [50,5,60],  t);
    const bot = this._lerpColor([20,10,45], [5,30,80],  [30,0,50],  t);

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, `rgb(${top})`);
    grad.addColorStop(1, `rgb(${bot})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Stars
    if (this._count > 12) {
      const alpha = Math.min((this._count - 12) / 18, 0.7);
      ctx.save();
      for (let i = 0; i < 35; i++) {
        const sx = (i * 134.7 + 50) % W;
        const sy = (i * 97.3  + 20) % (H * 0.7);
        const sr = 0.4 + (i % 4) * 0.4;
        const flicker = this._state === 'preview'
          ? 0.5 + 0.5 * Math.sin(this._previewT * 2 + i) : 1;
        ctx.globalAlpha = alpha * flicker;
        ctx.fillStyle   = '#fff';
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawBlock(ctx, b, isBase, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.shadowColor   = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur    = 10;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle     = b.color;
    this._rr(ctx, b.x, b.y, b.w, b.h, 5);
    ctx.fill();
    ctx.shadowColor   = 'transparent';
    ctx.shadowBlur    = 0;
    ctx.shadowOffsetY = 0;

    // Top highlight
    const hl = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h * 0.5);
    hl.addColorStop(0, 'rgba(255,255,255,0.28)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl;
    this._rr(ctx, b.x, b.y, b.w, b.h, 5);
    ctx.fill();

    // Perfect glow
    if (b.perfect) {
      ctx.shadowColor = '#FFD700';
      ctx.shadowBlur  = 14;
      ctx.strokeStyle = 'rgba(255,215,0,0.6)';
      ctx.lineWidth   = 1.5;
      this._rr(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, 4);
      ctx.stroke();
      ctx.shadowBlur  = 0;
      ctx.shadowColor = 'transparent';
    }

    ctx.restore();
  }

  // ③ Draw falling debris chunks
  _drawDebris(ctx) {
    this._debris.forEach(d => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, d.life);
      ctx.translate(d.x + d.w / 2, d.y + d.h / 2);
      ctx.rotate(d.rot);

      // Block body
      ctx.fillStyle = d.color;
      this._rr(ctx, -d.w / 2, -d.h / 2, d.w, d.h, 3);
      ctx.fill();

      // Top highlight on debris
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      this._rr(ctx, -d.w / 2, -d.h / 2, d.w, d.h * 0.4, 3);
      ctx.fill();

      ctx.restore();
    });
  }

  // ④ Draw horizontal wind streaks
  _drawWindStreaks(ctx) {
    this._windStreaks.forEach(s => {
      ctx.save();
      ctx.globalAlpha = s.life * 0.45;

      // Gradient streak: bright center, fades to transparent
      const gx = ctx.createLinearGradient(s.x, s.y, s.x + s.len * s.dir, s.y);
      gx.addColorStop(0,   'rgba(180,220,255,0)');
      gx.addColorStop(0.4, 'rgba(180,220,255,0.8)');
      gx.addColorStop(1,   'rgba(180,220,255,0)');
      ctx.strokeStyle = gx;
      ctx.lineWidth   = 1 + Math.random() * 0.5;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + s.len * s.dir, s.y);
      ctx.stroke();

      ctx.restore();
    });
  }

  // ④ Wind zone HUD indicator (screen-space — drawn after ctx.restore)
  _drawWindHUD(ctx, W) {
    const windStrength = Math.sin(this._windT * Math.PI);
    if (Math.abs(windStrength) < 0.08) return;

    const dir    = Math.sign(windStrength);
    const power  = Math.abs(windStrength);
    const label  = dir > 0 ? '💨 →' : '← 💨';
    const alpha  = power * 0.7;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font        = '13px -apple-system, sans-serif';
    ctx.fillStyle   = 'rgba(180,220,255,0.9)';
    ctx.textAlign   = dir > 0 ? 'left' : 'right';
    ctx.fillText(label, dir > 0 ? 12 : W - 12, 140);

    // Wind strength bar
    const barW = 40 * power;
    const barX = dir > 0 ? 12 : W - 12 - barW;
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, 'rgba(100,180,255,0)');
    grad.addColorStop(1, 'rgba(100,180,255,0.6)');
    ctx.fillStyle = grad;
    ctx.fillRect(barX, 145, barW, 2);

    ctx.restore();
  }

  // ⑤ Draw a hazard obstacle block with warning stripe pattern
  _drawObstacle(ctx, obs) {
    ctx.save();
    // Base fill
    ctx.fillStyle = '#FF2200';
    this._rr(ctx, obs.x, obs.y, obs.w, obs.h, 3);
    ctx.fill();

    // Diagonal stripe overlay
    ctx.save();
    this._rr(ctx, obs.x, obs.y, obs.w, obs.h, 3);
    ctx.clip();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth   = 4;
    for (let i = -obs.h; i < obs.w + obs.h; i += 7) {
      ctx.beginPath();
      ctx.moveTo(obs.x + i,          obs.y);
      ctx.lineTo(obs.x + i + obs.h,  obs.y + obs.h);
      ctx.stroke();
    }
    ctx.restore();

    // Top highlight
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    this._rr(ctx, obs.x, obs.y, obs.w, obs.h * 0.4, 3);
    ctx.fill();

    // Border
    ctx.strokeStyle = '#FF6600';
    ctx.lineWidth   = 1.5;
    this._rr(ctx, obs.x + 0.75, obs.y + 0.75, obs.w - 1.5, obs.h - 1.5, 3);
    ctx.stroke();

    // ⚠ label
    ctx.globalAlpha = 0.9;
    ctx.font        = `bold ${obs.h - 4}px -apple-system, sans-serif`;
    ctx.fillStyle   = '#FFF';
    ctx.textAlign   = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚠', obs.x + obs.w / 2, obs.y + obs.h / 2);

    ctx.restore();
  }

  // ─────────────────────────── particle helpers ──────────────────────────

  _spawnParticles(cx, cy, color) {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2;
      const spd   = 1.5 + Math.random() * 3;
      this._particles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 1.5,
        r:  2 + Math.random() * 3,
        color,
        life: 1, decay: 0.03 + Math.random() * 0.02,
      });
    }
  }

  // ─────────────────────────── canvas utils ─────────────────────────────

  _rr(ctx, x, y, w, h, r) {
    if (w < 2 * r) r = w / 2;
    if (h < 2 * r) r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y,     x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x,     y + h, r);
    ctx.arcTo(x,     y + h, x,     y,     r);
    ctx.arcTo(x,     y,     x + w, y,     r);
    ctx.closePath();
  }

  _lerpColor(a, b, c, t) {
    const [A, B] = t < 0.5 ? [a, b] : [b, c];
    const f = t < 0.5 ? t * 2 : (t - 0.5) * 2;
    return A.map((v, i) => Math.round(v + (B[i] - v) * f)).join(',');
  }
}

export { StackGame };
