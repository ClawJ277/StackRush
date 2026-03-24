/**
 * firebase-init.js — Single shared Firebase app initialisation
 *
 * Both firebase-db.js and analytics.js import getFirebaseApp() from here.
 * This guarantees a single Firebase App instance regardless of import order.
 *
 * Config is read from Vite environment variables (import.meta.env.VITE_*).
 * Setup:
 *   1. Copy .env.example → .env.local
 *   2. Fill in your Firebase project values (console.firebase.google.com)
 *   3. Add .env.local to .gitignore (already there if you used Vite's template)
 *
 * Note: VITE_* vars are inlined at bundle time and visible in the browser bundle.
 * Restrict the API key in the Firebase console → API key restrictions.
 */

// import.meta.env is injected by Vite at build time.
// On a plain static file server (no bundler) import.meta.env is undefined —
// optional-chain it so we always fall back to the placeholder strings safely.
const _env = import.meta.env ?? {};

export const FIREBASE_CONFIG = {
  apiKey:            _env.VITE_FIREBASE_API_KEY             ?? 'YOUR_API_KEY',
  authDomain:        _env.VITE_FIREBASE_AUTH_DOMAIN         ?? 'YOUR_PROJECT.firebaseapp.com',
  databaseURL:       _env.VITE_FIREBASE_DATABASE_URL        ?? 'https://YOUR_PROJECT-default-rtdb.firebaseio.com',
  projectId:         _env.VITE_FIREBASE_PROJECT_ID          ?? 'YOUR_PROJECT',
  storageBucket:     _env.VITE_FIREBASE_STORAGE_BUCKET      ?? 'YOUR_PROJECT.appspot.com',
  messagingSenderId: _env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? 'YOUR_SENDER_ID',
  appId:             _env.VITE_FIREBASE_APP_ID              ?? 'YOUR_APP_ID',
  measurementId:     _env.VITE_FIREBASE_MEASUREMENT_ID      ?? 'G-XXXXXXXXXX',
};

let _app = null;

/**
 * Returns (or lazily creates) the single shared Firebase App instance.
 * Uses getApps() to prevent duplicate-app errors when called from multiple modules.
 *
 * @returns {Promise<import('firebase/app').FirebaseApp>}
 */
export async function getFirebaseApp() {
  if (_app) return _app;
  const { initializeApp, getApps } = await import('firebase/app');
  _app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG, 'stack-rush');
  return _app;
}
