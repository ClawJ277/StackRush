# Soft Launch Checklist — Canada & Australia
## Stack Rush: Tap & Build

> **Why CA + AU?** Both markets have English-speaking audiences, strong IAP conversion rates, and minimal ASO overhead (no localization needed). App Store/Play algorithms treat them as low-risk test beds. Performance data from these markets generalizes well to US/UK/KR launches.

---

## Phase 0: Pre-Submission (1–2 weeks before soft launch)

### Build & Config
- [ ] Run `npm run build` → verify `dist/` output
- [ ] Run `npx cap sync` → confirm `capacitor.js` injected into `dist/`
- [ ] Switch AdMob IDs from **test IDs** → **production IDs** in `capacitor.config.ts`
  - iOS App ID: `ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX`
  - Android App ID: `ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX`
  - Banner/Interstitial/Rewarded unit IDs updated in `js/monetization.js`
- [ ] Replace Firebase placeholder config in `js/firebase-db.js` with production project credentials
- [ ] Set `js/analytics.js` `ENABLED = true` (or remove the flag guard)
- [ ] Verify `IS_NATIVE` flag resolves correctly on device (not simulator)

### iOS — TestFlight Setup
- [ ] Enroll in Apple Developer Program ($99/year)
- [ ] Create App ID `com.stackrush.tapbuild` in developer.apple.com → Certificates, Identifiers & Profiles
- [ ] Create App Store Connect record: "Stack Rush: Tap & Build"
  - Bundle ID: `com.stackrush.tapbuild`
  - SKU: `STACKRUSH001`
  - Primary language: Korean (if targeting KR first) or English
- [ ] Configure In-App Purchase products in App Store Connect:
  - `coins_500` — Consumable — ₩1,200 / $0.99
  - `coins_2000` — Consumable — ₩3,900 / $2.99
  - `coins_5000` — Consumable — ₩7,900 / $5.99
  - `remove_ads` — Non-Consumable — ₩3,900 / $2.99
  - `starter_pack` — Non-Consumable — ₩5,900 / $4.99
- [ ] Submit IAP products for review (can be done before app submission)
- [ ] Configure AdMob app in AdMob console, add `ca-app-pub-...~...` app ID
- [ ] Archive build in Xcode → upload to App Store Connect
- [ ] Create TestFlight external test group: "Soft Launch CA-AU"
  - Add territories: Canada, Australia
  - Max testers: 10,000 (external limit)
- [ ] Submit for TestFlight Beta App Review (usually 1–2 days)
- [ ] Set ATT usage description in `Info.plist`:
  ```
  NSUserTrackingUsageDescription = "광고 관련성 향상을 위해 광고 식별자를 사용합니다. / Used to show more relevant ads."
  ```

### Android — Play Internal Test Setup
- [ ] Enroll in Google Play Developer ($25 one-time)
- [ ] Create app in Play Console: "Stack Rush: Tap & Build"
  - Package name: `com.stackrush.tapbuild`
- [ ] Configure In-App Products in Play Console → Monetize → Products:
  - Same 5 product IDs as above
  - Set prices for Canada (CAD) and Australia (AUD)
- [ ] Configure AdMob Android app, link to Play app
- [ ] Build signed APK/AAB: `npx cap build android` → Android Studio → Generate Signed Bundle
- [ ] Upload AAB to Play Console → Internal testing track
- [ ] Add testers: Internal Testing → Testers → add email list (or use Google Group)
  - Internal testing: up to 100 testers, no review needed
- [ ] Promote to Closed Testing (Alpha) for CA + AU geotargeting:
  - Countries: Canada, Australia only
  - Requires Play review (~3–7 days)

---

## Phase 1: Analytics Validation (Days 1–3 post-launch)

### Firebase Analytics — Required Events
Verify all 4 core events fire correctly in **DebugView** (Firebase Console → Analytics → DebugView):

| Event | Trigger | Parameters to verify |
|-------|---------|---------------------|
| `first_open` | App installed & opened for first time | `platform` (ios/android) |
| `level_complete` | Game over screen shown | `score`, `blocks`, `ab_variant` |
| `ad_watched` | Rewarded ad callback: `earned = true` | `ad_type` (rewarded), `coins_earned` |
| `iap_purchase` | Purchase confirmed in `_confirmPurchase()` | `product_id`, `value` |

**How to enable DebugView on device:**
- iOS: Add `-FIRAnalyticsDebugEnabled` to Xcode scheme arguments
- Android: `adb shell setprop debug.firebase.analytics.app com.stackrush.tapbuild`

### Key Metrics to Baseline (Day 1–3)
- [ ] `first_open` count matches install count from Store Console
- [ ] `level_complete` fires on every game over (check for duplicates)
- [ ] `ad_watched` / `level_complete` ratio > 0 (rewarded ads loading)
- [ ] Zero crash rate in Firebase Crashlytics (add to `package.json` if not yet: `@capacitor-community/firebase-crashlytics`)

---

## Phase 2: Core KPI Monitoring (Days 3–14)

### Retention
- [ ] **D1 retention** target: ≥ 40%
- [ ] **D7 retention** target: ≥ 20%
- [ ] Track in Firebase Analytics → Retention cohorts
- [ ] If D1 < 30%: investigate first-session UX (tutorial? difficulty spike?)

### Monetization
- [ ] **ARPDAU** (Average Revenue Per Daily Active User) baseline: $0.02–$0.05 for hypercasual
- [ ] **IAP conversion rate** target: ≥ 2% of DAU
- [ ] **Rewarded ad fill rate** target: ≥ 85% (check AdMob mediation if below)
- [ ] **A/B test read**: check `sr_ab_variant` distribution in Firebase Custom Events
  - Expect ~50/50 split of variant A vs B
  - Compare `iap_purchase` rate between variants after Day 7

### Ads
- [ ] **Banner CPM** baseline check in AdMob Reports
- [ ] **Interstitial show rate**: `ad_watched` (interstitial) / `level_complete` ≥ 25% (fires every 3 games)
- [ ] **Rewarded ad eCPM** target: ≥ $5 (hypercasual benchmark)

---

## Phase 3: Pre-Global Launch Gate

### Must-pass before global launch:
- [ ] D1 retention ≥ 35%
- [ ] Crash-free rate ≥ 99%
- [ ] AdMob ads serving without policy violations
- [ ] IAP products approved and purchasing successfully
- [ ] No ATT/GAID consent flow errors in Firebase
- [ ] Privacy policy URL live and accessible at GitHub Pages URL
- [ ] App Store rating ≥ 4.0 (request review via `SKStoreReviewController` after 3rd game)
- [ ] Google Play rating ≥ 4.0 (use `in-app-review` API — add `@capacitor/google-play-in-app-review`)
- [ ] A/B test winner identified (minimum 200 conversions per variant)

---

## Phase 4: Global Launch Expansion

### Markets to open sequentially:
1. **Korea (KR)** — Primary market, Korean metadata ready
2. **United States (US)** — English metadata ready, high IAP conversion
3. **Japan (JP)** — Localize UI strings to Japanese (high ARPU market)
4. **United Kingdom (GB)** / **Germany (DE)** — GDPR consent banner required

### GDPR Checklist (EU/UK launch):
- [ ] Implement Google UMP (User Messaging Platform) SDK for consent
- [ ] Add `@capacitor-community/google-ump` or native UMP integration
- [ ] Show consent dialog before any AdMob initialization
- [ ] Store consent result; pass `npa=1` to AdMob if denied

---

## Quick Reference: Firebase Analytics Events Schema

```javascript
// first_open — auto-collected by Firebase, no manual fire needed

// level_complete
analytics.logEvent('level_complete', {
  score: 142,
  blocks: 28,
  ab_variant: 'A',         // 'A' or 'B'
  rewarded_used: false     // whether continue-with-ad was used
});

// ad_watched
analytics.logEvent('ad_watched', {
  ad_type: 'rewarded',     // 'rewarded' | 'interstitial' | 'banner'
  coins_earned: 8          // 0 for non-rewarded types
});

// iap_purchase
analytics.logEvent('iap_purchase', {
  product_id: 'remove_ads',
  value: 3900,             // in KRW (or local currency minor units)
  currency: 'KRW'
});
```

---

## Contacts & Resources

| Resource | URL |
|----------|-----|
| App Store Connect | https://appstoreconnect.apple.com |
| Google Play Console | https://play.google.com/console |
| Firebase Console | https://console.firebase.google.com |
| AdMob Console | https://admob.google.com |
| TestFlight Beta Review guidelines | https://developer.apple.com/testflight/ |
| AdMob test ad IDs | https://developers.google.com/admob/ios/test-ads |
