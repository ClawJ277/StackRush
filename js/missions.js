/**
 * missions.js — Daily mission system
 *
 * 3 missions generated per day, reset at midnight.
 * Always includes 'watch_ad' + 2 random picks from the pool.
 * Progress and claims persisted in localStorage.
 */

const TEMPLATES = [
  { id: 'perfect_10', icon: '✨', title: 'Perfect 10번',  desc: '완벽 착지를 10회 달성하세요', target: 10,   reward: 50,  type: 'perfect' },
  { id: 'stack_50',   icon: '🏗️', title: '50층 달성',    desc: '블록을 50개 이상 쌓으세요',   target: 50,   reward: 80,  type: 'blocks'  },
  { id: 'watch_ad',   icon: '📺', title: '광고 1회 시청', desc: '리워드 광고를 1회 시청하세요', target: 1,    reward: 30,  type: 'ad'      },
  { id: 'score_2000', icon: '🎯', title: '2,000점 달성',  desc: '한 게임에서 2,000점 달성',    target: 2000, reward: 60,  type: 'score'   },
  { id: 'play_3',     icon: '🎮', title: '3판 플레이',    desc: '오늘 3게임 이상 플레이하세요', target: 3,    reward: 40,  type: 'games'   },
  { id: 'combo_5',    icon: '🔥', title: '5콤보 달성',    desc: 'Perfect를 5연속 달성하세요',   target: 5,    reward: 100, type: 'combo'   },
];

export class DailyMissions {
  constructor() {
    this._missions = this._loadOrReset();
  }

  get missions() { return this._missions; }

  /**
   * Record progress for a given event type.
   * @param {'perfect'|'blocks'|'ad'|'score'|'games'|'combo'} type
   * @param {number} value — addend for counters; absolute value for 'score'/'combo' (max tracking)
   * @returns {string[]} IDs of missions newly completed this call
   */
  progress(type, value = 1) {
    const completed = [];
    this._missions.forEach(m => {
      if (m.claimed || m.completed || m.type !== type) return;
      if (type === 'score' || type === 'combo') {
        // track maximum reached in one session
        m.progress = Math.max(m.progress, value);
      } else {
        m.progress = Math.min(m.progress + value, m.target);
      }
      if (m.progress >= m.target) {
        m.completed = true;
        completed.push(m.id);
      }
    });
    if (completed.length) this._save();
    return completed;
  }

  /**
   * Claim reward for a completed mission.
   * @returns {number} Coins earned, or 0 if already claimed / not complete
   */
  claim(missionId) {
    const m = this._missions.find(m => m.id === missionId && m.completed && !m.claimed);
    if (!m) return 0;
    m.claimed = true;
    this._save();
    return m.reward;
  }

  /** Unclaimed but completed missions (show badge dot) */
  get unclaimedReady() {
    return this._missions.filter(m => m.completed && !m.claimed);
  }

  /** Milliseconds until next midnight reset */
  get msUntilReset() {
    const next = new Date();
    next.setDate(next.getDate() + 1);
    next.setHours(0, 0, 0, 0);
    return next - Date.now();
  }

  // ── Private ─────────────────────────────────────────────────────────────

  _todayStr() { return new Date().toISOString().slice(0, 10); }

  _loadOrReset() {
    const today = this._todayStr();
    const saved = JSON.parse(localStorage.getItem('sr_missions') || 'null');
    if (saved && localStorage.getItem('sr_mission_date') === today) return saved;
    return this._newDay();
  }

  _newDay() {
    const fixed  = TEMPLATES.find(t => t.id === 'watch_ad');
    const others = TEMPLATES.filter(t => t.id !== 'watch_ad').sort(() => Math.random() - 0.5);
    const picked = [fixed, others[0], others[1]];
    const missions = picked.map(t => ({ ...t, progress: 0, completed: false, claimed: false }));
    localStorage.setItem('sr_missions', JSON.stringify(missions));
    localStorage.setItem('sr_mission_date', this._todayStr());
    return missions;
  }

  _save() {
    localStorage.setItem('sr_missions', JSON.stringify(this._missions));
  }
}
