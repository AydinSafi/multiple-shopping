This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
- **Explicit Confirmation Required for APK / Release Builds:** NEVER trigger Android/iOS APK, AAB, or release builds (`gh workflow run android-apk.yml`, `eas build`, `./gradlew assembleRelease`, or `expo run:android|ios`) without the user's explicit request or approval for that specific build. After finishing code changes, report the results and wait for the user to ask before starting a build.

## Product Vision & Architecture (Sepetlerim)

- **Core Concept (Hybrid Mobile Multi-Cart Assistant):** Mobile-first (Android & iOS via Expo/React Native) multi-cart shopping assistant for Turkish e-commerce stores (currently **Trendyol** and **Hepsiburada**). Users keep browsing comfortably in the native Trendyol/Hepsiburada apps, capture products into multiple named carts via **OS Share Sheet (`Paylaş → Sepetlerim`)** or bulk-import their active store cart, switch/load any saved cart in one tap (replacing the store's active cart by default), and hand off directly to the native store app for checkout.
- **Account-Connected Native UX (No Mini-Browser Friction):** Do NOT force users to browse heavy e-commerce mobile websites inside a WebView. Provide clean native store connection cards (**Mağazalar** tab) with **Giriş Yap / Hesap Değiştir** (focused login modal WebView), **Mevcut Sepeti Kaydet** (silent hidden WebView fetching real cart JSON into native `ImportCartModal`), and **Uygulamayı Aç** (handoff to native Trendyol/Hepsiburada apps).
- **API-First Sync with DOM Fallback + Remote JSON:** Prefer authenticated in-session store API calls (`GET` cart, parallel `DELETE` clear, `POST` fast add with out-of-stock detection) configured via `remote-config/adapters.json` (domain-allowlisted to `*.trendyol.com` / `*.hepsiburada.com`), with automatic DOM automation fallback.
- **Server-Side Cart Sync:** Logged-in carts live server-side per account (shared between web and native store apps). Rely on the user's own authenticated WebView session rather than attempting cross-app cookie access or guest cookie swapping.
- **Modular Store Adapters:** Keep all store-specific URLs, DOM selectors, and injected JS inside `src/stores/adapters/` implementing `StoreAdapter`. Every injected WebView script MUST wrap logic in an IIFE with `try/catch` and end with `true;`.
- **Human Verification Safety:** Never attempt to solve or bypass CAPTCHAs, Cloudflare, or anti-bot challenges. Detect them and pause sync in `awaiting_user_action` so the user completes verification directly in the visible WebView.
- **Local-First Persistence:** All cart reads/writes go through `CartRepository` (`src/storage/cartRepository.ts`) so future cloud sync and short-code cart sharing can be layered cleanly without rewriting UI screens.
- **Mobile Performance & Anti-Lag:** Lazy-mount store WebViews only on first visit (never at cold start), never open WebViews during `Paylaş → Sepetlerim` share capture, cache all product images on disk via `expo-image` (`memory-disk`), memoize WebView `source` props, and never trigger heavy JS injection or state updates inside high-frequency events like `onLoadProgress`.

## Local Environment & SDK 58 Gotchas

- **Windows PowerShell:** ExecutionPolicy blocks `npm.ps1`/`npx.ps1`; use `.\node_modules\.bin\<tool>.cmd` (e.g. `.\node_modules\.bin\tsc.cmd`, `.\node_modules\.bin\vitest.cmd`, `.\node_modules\.bin\expo.cmd`) or `npm.cmd` directly to avoid `npx.cmd` overhead.
- **Verification & Quota Discipline:** Run `.\node_modules\.bin\tsc.cmd --noEmit` and `.\node_modules\.bin\vitest.cmd run` before declaring changes done. Avoid repetitive Android emulator `adb tap` + `screencap` polling loops; prefer fast unit/DOM tests and copyable in-app diagnostic logs for live device testing.
- **TypeScript 6 + `react-native-webview`:** Parameterize `WebView` as `WebView<object>` (both in `useRef<WebView<object>>` and `<WebView<object>>`) to avoid TS6 collapsing `<P = undefined>` to `never`.
- **React Native 0.88 Styles:** Avoid `StyleSheet.absoluteFillObject` (removed from RN 0.88 types); use explicit `position: 'absolute', top: 0, right: 0, bottom: 0, left: 0` or `StyleSheet.absoluteFill`.
