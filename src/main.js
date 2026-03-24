// Vite entry point — import order matters
// 1. Game engine (defines StackGame class)
// 2. Monetization (creates adSDK / iap singletons, starts SDK init)
// 3. App controller (boots on DOMContentLoaded, references above singletons)
import '../js/game.js';
import '../js/monetization.js';
import '../js/firebase-init.js';  // shared Firebase app — imported before db + analytics
import '../js/skins.js';
import '../js/tutorial.js';
import '../js/missions.js';
import '../js/streak.js';
import '../js/notifications.js';
import '../js/app.js';
