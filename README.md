# Waylo — social activity network (mobile frontend prototype)

Waylo is a social network where journeys are content: an Instagram-style feed, Strava-style activity tracking with stop-by-stop timelines, and live group rides on a shared map.

> **Phase: frontend only.** This repository contains the React Native app running entirely on local demo data. There is no backend, no AWS, no database and no real GPS tracking yet. Every route, participant position and emergency alert is **simulated on the device** and labelled as such in the UI.

"Waylo" is a working name. See [Renaming the app](#renaming-the-app).

## Contents

```
apps/
  mobile/            Expo (React Native) app — everything lives here for now
    App.tsx          Providers, fonts, splash
    app.config.ts    Native config (name, icons, package ids)
    assets/          App icon, adaptive icon, splash
    src/
      components/    Design system + shared components (ui, map, charts, media, social, activity)
      constants/     Brand name and shared copy
      hooks/         Data hooks used by screens (TanStack Query + local state)
      navigation/    Route types, root stack, bottom tab bar
      screens/       auth, home, explore, activity, group, map, messages, profile, notifications, settings
      services/
        api.ts       The API contract (interface) screens depend on
        mock/        Demo implementation of that contract + seeded data
        sim/         GPS recording simulator and live group-ride simulator
      stores/        Persisted zustand stores (auth, settings, social, activity, groups, messages, notifications)
      theme/         Colour tokens (dark + light), typography, spacing
      types/         Typed domain models
      utils/         Formatting, geo maths, analytics roll-ups
```

## Requirements

| Tool | Version | Notes |
|---|---|---|
| Node.js | 22.13+ | Expo SDK 58 / React Native 0.88 (Node 20 is no longer supported) |
| JDK | 17 or 21 | Android builds |
| Android SDK | Platform 36, build-tools 36 | Install through Android Studio. NDK and CMake are downloaded by Gradle on first build |
| Xcode | 16+ on macOS | iOS builds only |

## Run in development

```bash
cd apps/mobile
npm install
npx expo run:android      # builds and installs a development build on a connected phone / emulator
npx expo start            # afterwards: start Metro and reload the installed dev build
```

The app uses native modules (image picker, SVG, haptics), so use a **development build** rather than Expo Go.

Useful checks:

```bash
npx tsc --noEmit          # typecheck
npx expo-doctor           # dependency / config health
npx expo export --platform android   # verify the JS bundle builds
```

## Install on an Android phone (preview APK)

A standalone APK embeds the JavaScript bundle, so it runs without a computer.

```bash
cd apps/mobile
npm install
npx expo prebuild --platform android
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Output: `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`

Install it:

- **USB:** enable *Developer options → USB debugging* on the phone, connect it, then `adb install -r app-release.apk`.
- **File transfer:** copy the APK to the phone, open it, and allow *Install unknown apps* for the file manager when prompted.

The preview build is signed with the Android **debug keystore** that the Expo template generates. That is fine for device testing; a Play Store release needs your own upload keystore (configure it in `android/app/build.gradle` or let EAS manage it).

### Windows notes

Native Android builds are sensitive to the project path. If the project sits inside OneDrive, has a space in its path, or the path is long, Gradle/CMake can fail in confusing ways. Build from a short path instead:

```powershell
robocopy "<project>\apps\mobile" C:\wb\waylo /MIR /XD node_modules .expo android ios .git
cd C:\wb\waylo
npm ci
npx expo prebuild --platform android
cd android
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat assembleRelease "-PreactNativeArchitectures=arm64-v8a"
```

`android/` and `ios/` are generated folders (Continuous Native Generation) and are git-ignored. Change native settings in `app.config.ts`, not by editing those folders.

### Cloud alternative (no local Android toolchain)

```bash
npm install -g eas-cli
eas login
eas build:configure
eas build --platform android --profile preview   # add "buildType": "apk" to the preview profile in eas.json
```

EAS needs a free Expo account. It is optional and not set up in this repository.

## iOS development build

iOS builds require macOS and Xcode.

1. `cd apps/mobile && npm install && npx expo prebuild --platform ios`
2. Open `ios/*.xcworkspace` in Xcode.
3. *Signing & Capabilities* → select your team. A free Apple ID works for installing on your own device for 7 days; TestFlight and longer-lived builds need the paid Apple Developer Program.
4. Set a unique bundle identifier (`IOS_BUNDLE_ID` in `.env`, then re-run prebuild).
5. Connect the iPhone, trust the computer, select the device and press Run. On the phone, enable *Settings → Privacy & Security → Developer Mode* and trust the developer certificate under *General → VPN & Device Management*.

Alternatively `eas build --platform ios --profile development` builds in the cloud and handles certificates and provisioning for you (paid Apple Developer account required for device installs).

No IPA has been produced in this phase.

## Environment variables

Copy `apps/mobile/.env.example` to `apps/mobile/.env`. Everything is optional right now.

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_APP_NAME` | Product name on the launcher and in the app |
| `ANDROID_PACKAGE`, `IOS_BUNDLE_ID` | Native identifiers |
| `EXPO_PUBLIC_API_URL` | Reserved for the backend phase |
| `GOOGLE_MAPS_*` | Reserved for the production map renderer — never commit keys |

## Renaming the app

Set `EXPO_PUBLIC_APP_NAME` in `.env`. `app.config.ts` uses it for the launcher label and `src/constants/brand.ts` uses it for every in-app mention, including the wordmark. Rebuild the native app afterwards. The logo mark is drawn in `src/components/media/MediaView.tsx` (`LogoMark`); the PNG icons in `assets/` were rendered from the same shape.

## Architecture

**Data flow**

```
screens ──► hooks/queries.ts ──► services/index.ts (api) ──► services/mock   (today)
   │                                                     └─► services/http   (later: NestJS)
   └──────► stores/* (zustand + AsyncStorage) for the user's own actions
```

- `services/api.ts` is the contract. `services/mock` implements it with seeded data and a small artificial delay. To connect a backend, add an HTTP implementation of the same interface and switch the export in `services/index.ts`.
- Store actions (`toggleLike`, `createPost`, `createGroup`, `send`, …) are the single place each mutation happens, so each becomes one API call later while the optimistic local update stays.
- Local state persists across restarts through AsyncStorage. *Settings → Reset demo data* clears it.

**Simulators (`services/sim`)**

- `recording.ts` advances a recording session once per second along a planned route, produces speed/distance/timers, pulls over twice to demonstrate automatic stop detection, and converts a finished session into a full `Activity` with segments and stops.
- `groupSim.ts` moves every participant along the group route, makes one rider fall behind to demonstrate separation alerts and regrouping, and holds the group during an emergency demo.

In production these are replaced by a native location service and Socket.IO events feeding the same shapes.

**Maps**

`components/map/MapCanvas.tsx` is the only map component. It takes provider-agnostic props (`routes`, `markers`, `fitTo`, `follow`) and currently draws its own vector demo basemap (coastline, arterial roads, town labels) so maps work offline and need no API key. To move to Google Maps later, keep the props and replace the renderer inside this one file; screens do not change.

**Media**

No stock photography is bundled. Seeded posts, stories, covers and reel posters are vector illustrations drawn by `components/media/SceneImage.tsx`, matched to each post's content. Photos the user picks from their device are displayed normally. Reels play as animated posters because no video files are bundled.

## What is a demonstration only

| Area | In this prototype | Needed later |
|---|---|---|
| Sign in / sign up | Local session, nothing verified | Real auth, tokens, secure storage |
| GPS tracking | Simulated route playback | Native foreground/background location, permissions |
| Live group positions | Simulated on device | Socket.IO + Redis presence, PostGIS |
| Separation alerts | Derived from the simulation | Server-side geofence / gap detection |
| Emergency alerts | UI flow only — **nothing is sent** | Push, SMS, emergency contacts |
| Notifications | In-app list from demo data | FCM / APNs |
| Sensors (heart rate, cadence, power) | Empty "no sensor" states | BLE integrations |
| Reels / video | Animated illustrated posters | Video upload, transcoding, player |
| Search, feed ranking | Local filtering | Backend search and ranking |

## Planned production stack (not implemented)

React Native · Node.js / TypeScript / NestJS · PostgreSQL + PostGIS · Prisma · Redis · Socket.IO · AWS with S3-compatible media storage · Firebase Cloud Messaging and APNs.
