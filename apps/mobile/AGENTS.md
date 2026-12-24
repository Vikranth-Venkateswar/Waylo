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
npx expo start --go         # start the dev server for Expo Go (expo-dev-client is installed, so plain `expo start` targets a dev build)
npx expo start              # start the dev server for a development build
npm test                    # unit tests (vitest) for src/tracking and src/services/http
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run typecheck and tests before declaring any task done. `npx expo lint` reports 0 errors (a few old warnings); keep it at 0. Create Animated values with `useState(() => new Animated.Value(0))[0]`, not `useRef(...).current`.

This machine's default Node is v20; use Node 22 (`export PATH="$APPDATA/nvm/v22.14.0:$PATH"`), otherwise vitest crashes.

## Navigation & Routing

- This project uses **React Navigation** (native stack + bottom tabs), not Expo Router — a product decision from the project brief.
- Routes and their params are declared in `src/navigation/types.ts`; navigators live in `src/navigation/RootNavigator.tsx`. Screens live in `src/screens/<area>/`.
- Navigate with the typed `useAppNavigation()` hook from `src/navigation/types.ts`.

## Project conventions

- Screens import UI only from `src/components` and style through `useTheme()` (dark and light must both work).
- Screens read data through `src/hooks/queries.ts` and mutate through the zustand stores in `src/stores`. They never import mock data files directly; `src/services/api.ts` is the contract a real backend will implement.
- The app has two modes, decided in `src/config/runtime.ts`. **Demo mode** (no `EXPO_PUBLIC_API_URL`): sample data and simulators from `src/services/sim`, always visibly labelled simulated. **Live mode** (`EXPO_PUBLIC_API_URL` set): `src/services/http` talks to the API and `src/tracking` records real GPS; nothing simulated may be shown and no GPS or sensor value may be invented. Branch on `isLiveMode` from `runtime.ts`, never on `process.env` directly.
- In live mode, accounts, activities, users/profiles, follows, blocks, settings, feeds, posts, comments, stories, search, hashtags, media upload, reports and ads are backed by the API (`src/services/http/{users,social,media,ads,reports}.ts`, wired through `liveSocial.ts`, `socialStore` and `settingsStore`). What the server says about the signed-in user (liked, saved, following, seen) reaches `socialStore` through `services/http/viewerState.ts`; mappers in `socialDto.ts` take the viewer's own like out of counts because screens add it back. Communities and sponsored events have API modules but no screens yet.
- In live mode, group rides, the live group map, emergency alerts, messages and notifications are also backed by the API (`src/services/http/{groups,messages,notifications,devices}.ts`) and by one Socket.IO connection (`src/services/realtime`, started with the session by `liveSession.ts`). `groupStore`, `messageStore` and `notificationStore` keep their demo behaviour and spread live-mode actions on top (`stores/groupLive.ts`, `stores/messageLive.ts`); server data lives in the query cache (`['groups']`, `['group', id]`, `['conversations']`, `['thread', id]`, `['notifications']`) and the stores hold only optimistic state. A rider's position leaves the phone only after they turn sharing on for that ride (`groupStore.setSharing`), which is also the only place a ride asks for location permission, apart from `components/map/PlaceField.tsx` (start / destination picker: "Use my location", and on Android the first place search, because its on-device geocoder needs location permission; expo-location, no API key); live rides never use the sample route presets; values the server sends as `null` are shown as unknown, never as zero. `src/services/realtime/{session,outbox,liveState}.ts` are pure TypeScript and unit-tested. Push (`src/services/push.ts`, expo-notifications) is on only in Android builds made with `apps/mobile/google-services.json` present (`extra.push.android`); it then creates the `default` channel, asks for notification permission once after sign-in, registers the FCM token through `devices.ts`, and opens a tapped push via `navigation/notificationTarget.ts` (shared with the notifications list). The server sends the target as JSON in the push data; `targetFromPushData` parses it. Without the file nothing is asked or registered.
- Ads come only from `useFeedAds()` (home feed) and `useStoryAd()` (story viewer), always with their label. Never request or show ads on tracking, map, live-ride or emergency screens.
- The signed-in user's id comes from `getMyId()` / `useMyId()` / `isMe()` in `src/stores/authStore.ts`. `ME_ID` is mock data only.
- GPS tracking is documented in `docs/TRACKING.md`. `src/tracking/{recorder,sync,filter,liveStats,stopDetector}.ts` and `src/services/http/client.ts` are pure TypeScript with no native imports so they can be unit tested; keep them that way.
- Maps are drawn through `MapCanvas` only. In dev/production builds it uses MapLibre (`@maplibre/maplibre-react-native`, `components/map/MapLibreCanvas.tsx`) with OpenFreeMap vector tiles (no key; style URLs in `services/maps/tiles.ts`); Google Maps (`GoogleMapCanvas.tsx`) is only a fallback for an older build without MapLibre, and Expo Go gets the vector canvas. Offline maps: a ride's route is split into sections (`services/maps/tiles.ts`, unit-tested) that the rider downloads one by one (`OfflineMapsCard`, `stores/offlineMapStore.ts`, Settings → Offline maps). OpenFreeMap allows offline downloads only when each one is user-started and within 3,000 tiles / 50 MB with an identifying User-Agent (`mapSetup.ts`): never download in the background or automatically. Import the MapLibre library only lazily behind `canUseMapLibre`, or Expo Go crashes. Google keys are build-time only and never go in `EXPO_PUBLIC_*`.
- Tokens are stored with expo-secure-store (`src/services/http/tokenStore.ts`), never in AsyncStorage.
- The product name comes from `src/constants/brand.ts` (`EXPO_PUBLIC_APP_NAME`). Never hard-code it.
- Release builds are signed with the upload key named in the build machine's `~/.gradle/gradle.properties` (`WAYLO_UPLOAD_*`, see `app.config.ts` `withReleaseBuild`) and shrunk with R8; without those properties they fall back to the debug key. Never commit a keystore or its password.
- Do not run cloud builds, log in to EAS or use paid services without the owner's approval.

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.config.ts` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
