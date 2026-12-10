# Waylo — Project Audit

Audit of the repository as it stood on 9 December 2026, before backend work began. It records what existed, what was real, what was simulated, and the debt carried forward. Later documents (`IMPLEMENTATION_PLAN.md`, `SYSTEM_ARCHITECTURE.md`) describe what was built on top of it.

## 1. What existed

| Area | State at audit |
|---|---|
| Mobile app (`apps/mobile`) | Complete, approved UI. 102 TypeScript files, about 20,500 lines. Type-checks with zero errors. |
| Backend | None. No API, database, authentication or storage. |
| Admin dashboard | None. |
| Infrastructure / CI | None. |
| Version control | The repository root is **not** a git repository. `apps/mobile` contains its own nested `.git` with a single scaffold commit. |
| Builds | One Android APK (`Waylo-preview.apk`, arm64, built on Expo SDK 57). No iOS build. The owner tests on an iPhone 16 Pro through Expo Go. |

## 2. Mobile architecture

- **Framework**: Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6, New Architecture and Hermes. Native projects are generated (`expo prebuild`); `android/` and `ios/` are not committed.
- **Navigation**: React Navigation 7 — a native stack over a six-tab bottom bar (Home, Explore, Activity, Live Map, Messages, Profile) with a custom tab bar. Routes are typed in `src/navigation/types.ts`.
- **State**: Zustand stores persisted to AsyncStorage (`auth`, `social`, `activity`, `group`, `message`, `notification`, `settings`, `toast`).
- **Data access**: TanStack Query hooks in `src/hooks/queries.ts` call an `Api` interface (`src/services/api.ts`). The only implementation was `services/mock`.
- **Forms**: React Hook Form with Zod.
- **Design system**: custom, in `src/theme` (dark and light tokens, spacing, radius, typography) and `src/components` (buttons, layout, controls, overlays, avatars, charts, map, media, post cards).
- **Brand**: name from `EXPO_PUBLIC_APP_NAME` (default "Waylo"), volt lime `#C6F432` on ink `#0A0C10`.

### Screens (all present and navigable)

| Area | Screens |
|---|---|
| Auth | Onboarding, Sign in, Sign up, splash overlay |
| Home | Feed, Post detail, Story viewer, Reel viewer, Create post, Saved posts |
| Explore | Explore, Search, Hashtag |
| Profile | Profile, Followers/Following, Edit profile |
| Activity | Dashboard, Setup, Live tracking, Detail/summary, Stop detail, Journey replay, Analytics, Personal records, History |
| Group | List, Create, Dashboard, Invite, Participant detail, Emergency, Summary |
| Map | Live Map tab, Group live map |
| Messages | Inbox, Chat, New message, Message requests |
| Notifications | List, Notification settings |
| Settings | Settings, Account, Privacy, Appearance, Location info, Blocked users, Security, Help, About |

## 3. What was real and what was simulated

| Capability | State at audit |
|---|---|
| Sign up / sign in | Local only. Any credentials worked; nothing was verified or stored securely. |
| Feed, posts, comments, likes, follows, stories, reels, search | Bundled mock data (13 users, 26 posts) with local changes layered on top. |
| GPS tracking | **Simulated.** A timer replayed a preset route. No location permission was ever requested. |
| Stop detection | Simulated halts at fixed points along the preset route. |
| Group live map | Simulated participants moving along a route; one rider scripted to separate. |
| Emergency alerts | Demonstration only; nothing was sent. |
| Messaging, notifications | Mock threads; no delivery, no push. |
| Maps | A custom vector "demo basemap" drawn in the app. No map provider. |
| Photos / video | Illustrated vector scenes. Reels were animated posters, not video. User-picked photos stayed on the device. |
| Privacy settings, blocking | Stored locally; not enforced anywhere else. |

Every simulated surface was labelled as simulated in the UI.

## 4. Strengths carried forward

- A clean seam between UI and data: screens never import mock data, so a real API can replace the mock behind the `Api` interface and the stores.
- Domain models in `src/types/models.ts` already describe the DTOs a backend should return.
- The map component takes provider-agnostic props, so a real provider can sit behind it.
- Consistent theming, with both dark and light modes working.

## 5. Gaps and technical debt

| # | Item | Impact | Addressed in this phase |
|---|---|---|---|
| 1 | No backend, database, auth or storage | Nothing is real or shared between users | Yes — `apps/api` |
| 2 | Mutations live only in persisted local stores | Data is per-device and lost on reinstall | Yes — stores call the API in live mode |
| 3 | Hard-coded current user id (`u_me`) in hooks | Breaks with server-issued ids | Yes |
| 4 | Lists load whole collections, no pagination | Will not scale | Yes — cursor pagination in the API |
| 5 | No real location, permissions or background tracking | Core feature absent | Yes — tracking engine |
| 6 | No offline handling | Activities could be lost | Yes — local buffer and sync queue |
| 7 | Tokens would have gone to AsyncStorage | Insecure | Yes — secure storage |
| 8 | No automated tests in the mobile app | Regressions go unnoticed | Partly — unit tests for tracking and sync logic |
| 9 | Root is not a git repository; nested `.git` in `apps/mobile` | No history, CI cannot run | **Owner action** — see `DEPLOYMENT_GUIDE.md` |
| 10 | Project sits in OneDrive with a space in its path; Windows long paths are off | Android Gradle builds fail in place and must run from a mirror (`C:\wb\waylo`) | Documented; moving the repo out of OneDrive is recommended |
| 11 | Default Node on the machine is v20; Expo SDK 58 and the API need Node 22 | Commands fail unless Node 22 is first on `PATH` | Documented |
| 12 | Known UI defects noted during emulator review: a map inside a scrolling screen can capture vertical drags; "Pause all notifications" only stored a flag; reel mute was an icon only; trip end name could read "Past Rest stop" | Minor | Flag and names are now server-backed in live mode; the others remain |
| 13 | Several screens were never opened on a device during the UI review (chat threads, settings pages, story/reel viewers, create post, search, group create/invite, light theme) | Unverified UI | Remains — needs device QA |

## 6. Configuration found

- `apps/mobile/app.config.ts`: app name and slug from `EXPO_PUBLIC_APP_NAME`, Android package `com.waylo.app`, automatic light/dark, plugins for fonts, splash screen and image picker.
- `apps/mobile/.env.example`: app name only.
- No secrets were found anywhere in the repository.

## 7. Decisions taken from the audit

1. Keep the mobile architecture and add a NestJS API beside it in the same repository (`apps/api`), a small admin dashboard (`apps/admin`) and infrastructure code (`infra/`).
2. Build a modular monolith: one deployable API with clear feature modules, not microservices.
3. Keep the mock services as an explicit **demo mode** (no API URL configured) so the UI can always be shown without a server, and make **live mode** the default whenever an API URL is set.
4. Treat the mobile models as the API contract, so screens do not change.
