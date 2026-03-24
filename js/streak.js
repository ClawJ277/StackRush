/**
 * streak.js — Daily attendance streak system
 *
 * - Calculates streak on construction (checks date gap since last visit)
 * - Streak shield: 1 shield consumed to survive a missed day
 * - 7-day rolling calendar with per-day coin rewards
 * - Day rewards: [20, 30, 40, 50, 60, 80, 150] coins (day 7 = jackpot)
 */

const DAY_REWARDS  = [20, 30, 40, 50, 60, 80, 150];
const DAY_NAMES_KO = ['일','월','화','수','목','금','토'];

export class StreakSystem {
  constructor() {
    this._streak   = +localStorage.getItem('sr_streak')         || 0;
    this._lastDate =   localStorage.getItem('sr_streak_date')   || '';
    this._shields  = +localStorage.getItem('sr_streak_shields') || 0;
    this._updateStreak();
  }

  get streak()  { return this._streak; }
  get shields() { return this._shields; }

  /** Grant +1 shield (max 3). Returns true if added, false if already at cap. */
  addShield() {
    if (this._shields >= 3) return false;
    this._shields++;
    localStorage.setItem('sr_streak_shields', this._shields);
    return true;
  }

  /** Returns true if this is genuinely the first time today (new visit). */
  get isNewVisit() {
    return !localStorage.getItem('sr_visited_' + this._todayStr());
  }

  /** Record today's visit. Returns true if this was the first visit today. */
  recordVisit() {
    const key = 'sr_visited_' + this._todayStr();
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, '1');
    return true;
  }

  /** True if the daily reward has already been claimed today. */
  get todayClaimed() {
    return !!localStorage.getItem('sr_claimed_' + this._todayStr());
  }

  /** Coins reward for today's day in the cycle (not yet claimed). */
  get todayReward() {
    const cycle = ((Math.max(1, this._streak) - 1) % 7);
    return DAY_REWARDS[cycle];
  }

  /**
   * Mark today as claimed and return the coins earned.
   * Returns 0 if already claimed.
   */
  claimToday() {
    if (this.todayClaimed) return 0;
    const coins = this.todayReward;
    localStorage.setItem('sr_claimed_' + this._todayStr(), '1');
    return coins;
  }

  /**
   * Returns a 7-element array for the calendar UI.
   * Days ordered oldest (index 0 = 6 days ago) → today (index 6).
   */
  getCalendar() {
    const today  = this._todayStr();
    const result = [];
    for (let ago = 6; ago >= 0; ago--) {
      const d = new Date();
      d.setDate(d.getDate() - ago);
      const dateStr = d.toISOString().slice(0, 10);
      result.push({
        label:   DAY_NAMES_KO[d.getDay()],
        dateStr,
        isToday: dateStr === today,
        claimed: !!localStorage.getItem('sr_claimed_' + dateStr),
        reward:  DAY_REWARDS[((Math.max(1, this._streak - ago) - 1) % 7)],  // based on actual streak cycle
      });
    }
    return result;
  }

  // ── Private ─────────────────────────────────────────────────────────────

  _todayStr() { return new Date().toISOString().slice(0, 10); }

  _updateStreak() {
    const today = this._todayStr();
    if (!this._lastDate) {
      // First ever launch
      this._streak   = 1;
      this._lastDate = today;
      this._persist();
      return;
    }
    if (this._lastDate === today) return; // same day, no change needed

    const prev    = new Date(this._lastDate);
    const now     = new Date(today);
    const dayDiff = Math.round((now - prev) / 86_400_000);

    const prevStreak = this._streak;
    if (dayDiff === 1) {
      // Consecutive day
      this._streak++;
    } else if (dayDiff > 1) {
      // Missed one or more days
      if (this._shields > 0) {
        this._shields--;
        this._streak++;                     // shield saves the streak
        localStorage.setItem('sr_streak_shields', this._shields);
      } else {
        this._streak = 1;                   // reset
      }
    }

    // Auto-grant 1 shield every completed 7-day cycle (max 3)
    if (this._streak % 7 === 0 && this._streak > prevStreak) {
      this.addShield();
    }

    this._lastDate = today;
    this._persist();
  }

  _persist() {
    localStorage.setItem('sr_streak',      this._streak);
    localStorage.setItem('sr_streak_date', this._lastDate);
  }
}
