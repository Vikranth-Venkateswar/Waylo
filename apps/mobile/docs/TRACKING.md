# GPS tracking

How activity recording works in the mobile app, what the operating systems allow, and how to test it on a real device.

Status of this document: the code described here type-checks, bundles for iOS and Android, and its pure logic is covered by unit tests (`npm test`). It has **not** yet been exercised on a physical device or against a running API. Everything under "Platform limits" comes from the Expo SDK 58 and platform documentation, not from our own measurements. Replace statements with measured facts as real-device testing happens.

## Two modes

| | Demo mode | Live mode |
| --- | --- | --- |
| Switch | `EXPO_PUBLIC_API_URL` not set | `EXPO_PUBLIC_API_URL` set |
| Position source | Scripted simulator (`src/services/sim`) | Device GPS (`src/tracking`) |
| Labelling | Always marked "Simulated" | Nothing simulated is shown |
| Location permission | Never requested | Requested only when starting an activity |
| Storage | Sample data in AsyncStorage | SQLite on the device, then the API |

The switch lives in `src/config/runtime.ts`. In live mode the app never invents a position, speed, altitude or heart rate. A value that the device did not report is shown as "—".

Recording does not depend on Google Maps. The map is only a way of drawing the recorded line. No Google request is made per GPS sample.

## Architecture

```
OS location service
   │  background task (dev/production build)  or  foreground watcher (Expo Go)
   ▼
engine.ts ──► recorder.ts ──► sqliteStore.ts   (every raw sample is written before anything else)
                 │                 ▲
                 │ filter.ts       │ reads unsent rows
                 │ liveStats.ts    │
                 │ stopDetector.ts │
                 ▼                 │
          snapshot for the UI    sync.ts ──► API (batches, idempotent)
```

| File | Role |
| --- | --- |
| `profiles.ts` | Per-activity-type tuning (sampling interval, accuracy limit, speed limits, stop thresholds). Mirrors the server's profiles. |
| `permissions.ts` | Reads readiness (services on, foreground, background, precise) and runs the permission requests. |
| `task.ts` | Defines the background location task. Imported first in `index.ts` so the OS can wake it. |
| `engine.ts` | The `tracker` singleton. Starts and stops OS updates, watches for problems, restores interrupted recordings, throttles uploads. |
| `recorder.ts` | State of one recording: lifecycle, samples, stops. Pure TypeScript, no native imports. |
| `filter.ts` | Decides whether a fix is movement, standing still, drift or a spike. |
| `liveStats.ts` | Distance, moving time, speed, elevation from accepted fixes. |
| `stopDetector.ts` | Suggests stops when the user stands still long enough. |
| `sqliteStore.ts` / `memoryStore.ts` | The durable buffer, and the in-memory equivalent used by tests. |
| `sync.ts` | Upload queue with retry and backoff. Pure TypeScript. |
| `session.ts` | Converts recorder state into the shapes the existing screens render. |

### What is stored

The database is `waylo-tracking.db` with three tables: `activities`, `samples` and `ops`. Every fix the OS delivers is stored raw, including the ones the filter rejects, each with a sequence number. The server recomputes final statistics from the raw samples, so the numbers on the phone during a recording are provisional.

### Filtering

- A fix with horizontal accuracy worse than the profile limit (30–50 m depending on activity type) is stored but not used for live statistics.
- A jump faster than the profile's maximum speed is treated as a spike and ignored.
- Movement smaller than the profile's drift radius while standing still is not counted as distance.
- Elevation gain is counted only from fixes whose vertical accuracy is 15 m or better, with a 3 m hysteresis. If the device reports no usable altitude, elevation shows "—" and not 0.
- Maximum speed is the median of three consecutive accurate fixes, so one bad reading cannot set a record.

### Lifecycle and recovery

- Start, pause, resume, finish and discard are written to the local database first and queued as operations for the server.
- If the app is killed during a recording, the next launch finds the unfinished activity and restores it **paused at the last recorded fix**. Time between the last fix and the relaunch is not counted as moving time and no points are invented for the gap. The user chooses to resume or finish.
- Signing out stops the recording and the upload queue. Unsent data stays on the device for that account.

### Upload

- Points are sent in batches of up to 500, at most every 20 seconds while recording, and immediately on finish.
- Every batch carries sequence numbers and the activity carries a client-generated id, so a retry after a lost response cannot create duplicates.
- Failures retry with backoff from 2 seconds up to 5 minutes. With no network the queue waits. If the session expired the queue parks until the user signs in again.
- A finished activity appears immediately from local data with an "uploading" notice and is replaced by the server's copy once the upload completes.

### Problems shown to the user while recording

`permissionRevoked`, `servicesOff`, `reducedAccuracy` (iOS approximate location), `noSignal` (no fix for 30 seconds) and `foregroundOnly` (recording will stop when the app is not on screen). These appear as a status pill on the tracking screen and in Location info.

## Platform limits

### Expo Go

Expo Go cannot record in the background: its own app configuration does not declare the background location mode or our foreground service, so the background task cannot be started. In Expo Go the engine uses a foreground watcher instead and shows the `foregroundOnly` notice. Recording stops delivering points when the phone is locked or another app is opened. Expo Go is suitable for checking screens and the permission flow, not for testing a real ride.

Google Maps also does not use our keys in Expo Go. The built-in vector canvas is used instead and is labelled as not being a real map.

### iOS

- Background recording needs the `location` background mode (set in `app.config.ts`) and at least "While Using the App" permission with the recording started while the app is on screen. The blue status-bar indicator is shown while recording in the background.
- "Always" permission is requested only after the user has seen an explanation, and is optional. iOS may show its own later prompt asking the user to keep or downgrade "Always".
- With "Precise Location" turned off, iOS reports positions accurate to a few kilometres. The app warns and the recording will be poor.
- If the user force-quits the app from the app switcher, iOS stops location updates and does not relaunch the app for them. The recording is restored as paused the next time the app is opened.
- Low Power Mode and poor sky view reduce accuracy and update frequency.

### Android

- Background recording runs as a foreground service with a permanent notification (configured in `app.config.ts`). The notification cannot be hidden while recording; this is an Android requirement.
- Android 10+ asks for background location separately, and on Android 11+ the system sends the user to a settings page to choose "Allow all the time". Android 13+ also needs notification permission for the service notification to be visible.
- Manufacturer battery savers (Xiaomi, Oppo, Vivo, Samsung, OnePlus, Huawei and others) can stop the service after minutes with the screen off. The user has to exclude the app from battery optimisation in system settings. The app does not yet detect this or guide the user to the right page.
- Doze mode can delay network uploads while the screen is off. Points are still stored locally and upload later.

### Battery

Sampling is tuned per activity type: every 1–3 seconds and every 3–10 metres. Continuous high-accuracy GPS for several hours uses a significant amount of battery on any phone. No battery measurements have been taken yet.

## Google Maps

- `MapCanvas` chooses the renderer. Google Maps is used only in a development or production build that was built with a key for that platform; otherwise the vector canvas is used.
- Keys are read at build time from `GOOGLE_MAPS_ANDROID_API_KEY` and `GOOGLE_MAPS_IOS_API_KEY` and written into the native projects by the `react-native-maps` config plugin. They are not in the JavaScript bundle. Only a present/absent flag is exposed to the app.
- Restrict each key in Google Cloud: the Android key to the package name and signing certificate SHA-1 with only "Maps SDK for Android"; the iOS key to the bundle identifier with only "Maps SDK for iOS". Server-side Google APIs use a third key that lives only in the API's environment.
- Google Maps rendering has not been tested, because no key has been supplied.

## Store review requirements

Both stores review background location closely. Before submitting:

- **Apple**: the three usage strings in `app.config.ts` must describe the real use. Reviewers expect background location to be clearly tied to a user-started feature and visible in the app. The App Privacy section must declare precise location, linked to the user.
- **Google Play**: background location needs a Permissions Declaration with a short video showing the in-app disclosure and the feature. The app must show a prominent disclosure before the system prompt (the rationale dialog in the activity setup screen is intended to serve this purpose; confirm its wording against the current policy before submitting). The Data safety form must declare location collection. The foreground service type "location" must be declared, which the Expo plugin does.
- Location permission must not be required for browsing the social parts of the app. It is requested only from the activity setup screen.

## Testing on a real device

Real tracking needs a development build; a simulator or Expo Go is not enough.

1. Start the API and note this computer's LAN address.
2. Create `.env` from `.env.example` and set `EXPO_PUBLIC_API_URL=http://<LAN-IP>:3000`. Optionally set the Google Maps keys.
3. Build a development client:
   - Android: `npx expo run:android` locally, or `npx eas-cli@latest build --profile development --platform android`.
   - iOS: `npx eas-cli@latest build --profile development --platform ios` (needs an Apple Developer account; the device must be registered).
4. Start the bundler with `npm run dev-client` and open the app.

Checklist for a first field test:

- [ ] Sign up, sign out, sign in again, and reopen the app after closing it (session restored).
- [ ] Browse without ever being asked for location.
- [ ] Start an activity: foreground prompt, then the background explanation, then the system prompt.
- [ ] Deny each permission in turn and confirm the app explains what to do and does not crash.
- [ ] Record for 20+ minutes with the screen locked and the phone in a pocket. Compare distance with a known route.
- [ ] Turn on flight mode mid-recording, continue, turn it off: all points upload, none duplicated.
- [ ] Force-quit mid-recording and reopen: recording is restored paused, no invented points.
- [ ] Stand still for a few minutes: a stop is suggested, distance does not creep up.
- [ ] Turn off location services and, on iOS, Precise Location mid-recording: the warning pill appears.
- [ ] Android: repeat the locked-screen test on a phone with an aggressive battery saver.
- [ ] Note battery percentage before and after an hour of recording.
- [ ] Finish, and compare the summary on the phone with the activity returned by the server.

In the Android emulator, a route can be played from Extended controls → Location, which is enough to check the pipeline but not accuracy or battery behaviour.

## Group rides with the screen off

The live group map's own position feed (`services/realtime/locationFeed.ts`) only delivers while the app is on screen. While the rider is sharing their location with a ride **and** recording an activity, the recording's background task also forwards the newest real fix to that ride (`services/realtime/backgroundShare.ts`): at most one every 10 s, over `POST /groups/:id/location`. The shared ride is saved in AsyncStorage (a group id, never a token) because the OS may start a fresh JS runtime just to deliver a fix. It is cleared when sharing stops on the device or the server answers that sharing is over. Without "Allow all the time" location permission, or in Expo Go, there is no background task and the marker goes stale while the screen is off.

Manual check: two phones in the same live ride, both sharing; start recording on phone A, lock it and walk; phone B's map should keep updating A's marker ("Updated …s ago" stays under ~15 s).
