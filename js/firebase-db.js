/**
 * firebase-db.js — Firebase Realtime Database service
 *
 * SDK loading strategy: DYNAMIC imports inside each async function.
 *   - Static server / web dev: dynamic import fails → function returns null gracefully.
 *   - Vite + bundled build: dynamic import resolves from node_modules.
 *
 * Setup checklist:
 *   1. console.firebase.google.com → Create project
 *   2. Add Web app → copy config into .env.local (see .env.example)
 *   3. Enable Realtime Database → "Test mode" for dev
 *   4. Before production, update database rules:
 *      {
 *        "rules": {
 *          "leaderboard": {
 *            ".read": true,
 *            "$entry": {
 *              ".write": "newData.hasChildren(['score','blocks','nickname','ts'])"
 *            }
 *          }
 *        }
 *      }
 *   5. ios/App/App/GoogleService-Info.plist  (after cap add ios)
 *      android/app/google-services.json      (after cap add android)
 */

import { getFirebaseApp } from './firebase-init.js';

let _db = null;

async function getDb() {
  if (_db) return _db;
  const { getDatabase } = await import('firebase/database');
  const app = await getFirebaseApp();
  _db = getDatabase(app);
  return _db;
}

/**
 * Submit a score to the global leaderboard.
 * Silently fails if offline or Firebase SDK is not available (static server / dev).
 *
 * @param {{ score: number, blocks: number, nickname?: string }} entry
 */
export async function submitScore({ score, blocks, nickname = '익명' }) {
  try {
    const { ref, push, serverTimestamp } = await import('firebase/database');
    const db = await getDb();
    await push(ref(db, 'leaderboard'), { score, blocks, nickname, ts: serverTimestamp() });
  } catch (err) {
    // Offline, misconfigured, or SDK not bundled — localStorage already has the score
    console.warn('[Firebase] submitScore skipped:', err.message);
  }
}

/**
 * Fetch top-10 global scores sorted descending by score.
 *
 * @returns {Array|null} Records on success, null if offline/unavailable.
 *   null tells the caller to render the local simulated fallback instead.
 */
export async function fetchTop10() {
  try {
    const { ref, get, query, orderByChild, limitToLast } = await import('firebase/database');
    const db   = await getDb();
    const q    = query(ref(db, 'leaderboard'), orderByChild('score'), limitToLast(10));
    const snap = await get(q);
    if (!snap.exists()) return [];
    const rows = [];
    snap.forEach(child => rows.push(child.val()));
    return rows.sort((a, b) => b.score - a.score);
  } catch (err) {
    console.warn('[Firebase] fetchTop10 skipped:', err.message);
    return null;   // null → caller shows simulated fallback data
  }
}
