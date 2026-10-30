# Architecture and data contract

One Expo SDK 57 / React Native application targets iOS and Android. Routes live in `src/app/`; screen bodies in `src/screens/`; supported activity values, the ones the app offers (`OFFERED_ACTIVITIES`, race walking only since 2026-10-18), and the words that change with them ("Run" / "Race walk") in `src/domain/activity.ts`. The UI uses the "blue track" palette in `src/theme/colors.ts` (light and dark, chosen by `useColors()` from the system scheme) and safe-area-aware scrolling.

## SQLite

`SQLiteProvider` opens `zero-to-5k.db` in the app sandbox and initializes migrations before rendering consumers. Migrations are append-only, each in its own transaction; failure rolls back that migration and its version.

- Version 1: `app_preferences`, singleton `id = 1` with checked `activity` values `running` or `race-walking`. Fresh installs store running. `offeredActivity()` turns it into the program every screen shows: the stored value when it is offered, otherwise race walking. The home screen's activity switch writes it and appears only when more than one activity is offered.
- Version 2: `session_attempts`, one row per started session: plan version, stage (1–9), session index (0–2), stage attempt, replay flag, start/end times, active seconds, status (`in_progress`, `completed`, `ended_early`, `interrupted`), and the post-session effort (0–10), pain, and decision (`continue`/`restart`). Schema checks allow answers only on completed rows. Repository functions end a row exactly once and record the check and decision exactly once; stale `in_progress` rows from a previous process become `interrupted`, never completed.

- Version 3: `onboarded`, `speech`, and `vibration` preferences.
- Version 4: `session_attempts.source`, `timed` (played by the runtime; existing rows) or `manual` (marked done without playing; completed, no time, never rated).
- Version 5: `session_attempts` is rebuilt so `stage` only needs to be ≥ 1 (race walking has 16 stages; the plan owns the count). Every row, column, other check, and the `AUTOINCREMENT` counter is copied, so deleted ids are never reused.

Rows belong to a program through `plan_version`. History, progress, and **Reset progress** (`resetProgress(db, planVersion)`) cover one program; the other keeps its rows.

`PRAGMA user_version` tracks migrations. Existing data survives repeat initialization, and unknown newer versions are rejected without downgrading. WAL and foreign keys are enabled. Keep a single provider/migration owner and append future migrations instead of resetting data.

## Plan and progression

`src/domain/plan.ts` bundles the current plan per activity (`PLANS`) and immutable historical versions (`PLAN_CATALOG`), each 3 sessions per stage of intervals (`warmup`, `active`, `walk`, `cooldown`) in whole seconds: the approved running plan (`running-v1`, 9 stages, 30-minute goal) and the owner-selected race-walking plan (`race-walking-v2`, 12 stages, 40-minute goal; [preset](../design/race-walking-12-week-plan.md)). The 16-stage `race-walking-v1` remains unchanged and lookuppable. `active` is a run or a race walk depending on the plan's activity; recovery is always a walk. `useProgram(planVersion?)` loads the offered current plan or an explicitly requested historical version with isolated history; the live screen finds a session's plan from its attempt (`getAttempt`, `planByVersion`). `src/domain/progression.ts` derives per-stage done sessions and states (`not_started`, `in_progress`, `completed`, `cleared`), the suggested next session, and the latest played session's pending check or decision from attempt history. Nothing is locked; a restart decision clears only its own stage, following the [MVP spec](../design/mvp-spec.md). Effort 9–10 or pain only recommends a restart; it never blocks.

The UI confirms a selection only after persistence succeeds, exposes failures, and allows retry. Initialization errors propagate to the Router error boundary. No cloud database, credentials, accounts, analytics, or location recording exists. SQLite is not application-level encrypted; review privacy and backup handling before sensitive records are added.

## Validation boundary

`database.test.ts` executes the same SQL using Node SQLite through a narrow adapter. It covers fresh initialization, the version 1 → 2 and 4 → 5 upgrades, reopen persistence, future-version rejection, rollback, invalid values, per-program reset, and attempt write-once rules. `plan.test.ts` checks both bundled plans against their presets; `progression.test.ts` covers clearing, recommendations, restart, keep going, ignored rows, and the goal. This does not verify Expo's native bridge, device filesystem, or screen rendering; those remain in the manual guide.

## Native session runtime

`modules/session-runtime` is a local Expo module (Swift and Kotlin) that owns session truth: elapsed time, pause/resume, cues, and background execution. The UI only observes it. Expo Go cannot run it; use development or release builds.

- **API** (`@modules/session-runtime`): `prepare`, `start(config)`, `pause`, `resume`, `end`, `reset`, `getState`, and an `onStateChange` event. Statuses: `idle`, `running`, `paused`, `finished` (planned time reached), `ended` (user ended early). `finished` and `ended` persist until JavaScript records the result and calls `reset`.
- **Timing:** elapsed = monotonic clock that counts through sleep (`CLOCK_MONOTONIC` on iOS, `elapsedRealtime` on Android) − paused time. A 250 ms tick only decides when to check it. When several cues are overdue, only the latest is considered. iOS skips interval cue playback more than two seconds late and records the failure; it does not replay a backlog.
- **Cues:** `src/domain/cues.ts` builds one cue per interval change ("Race walk" or "Run", "Walk", and "Done"). Native code plays a bundled chime (`scripts/generate-chime.py`), speaks the word, and optionally vibrates. iOS retains a mixing audio session between cues, but expects the OS to deactivate it. Activation errors and refused chime playback use prepared system sounds, including bundled spoken CAF files regenerated on macOS with `scripts/generate-cue-words.sh`. Primary playback requests ducking/pausing of other audio; the system-sound fallback cannot promise those controls or audibility. No continuous or silent audio is played. Each cue has a cancellation token, a two-second start deadline, and a six-second completion watchdog. Pause/end invalidate callbacks; the final cue retains background execution until completion or timeout. A callback records API completion, never proof of audible delivery.
- **iOS background:** `prepare` requests workout sharing permission. `start` waits for both `HKWorkoutSession` running and its live builder starting collection (iOS 26+), bounded to five seconds, before starting elapsed time or reporting `backgroundCapable`. No Health samples are queried or workouts saved; the builder is discarded on teardown. Failure uses the screen-on fallback with an explanation; backgrounding during startup cancels it. Runtime workout failure revokes screen-off capability and pauses if already backgrounded. Entitlement: HealthKit; iPhone background modes: `audio`, `processing`. The scene config plugin preserves the physical-device iOS 27 startup configuration across clean prebuilds. Local event diagnostics are capped at 512 lines in `Library/Caches/session-runtime-diagnostics.log`; no per-tick or Health metrics are logged.
- **Android background:** a `specialUse` foreground service with a partial wake lock and an ongoing notification (interval countdown, Pause/Resume, End). Notification permission is requested from JavaScript.
- **Calls:** an incoming or active call pauses the session (`pausedBy: 'call'`); the user resumes manually.
- **Process death:** if the app process dies, the session dies with it. On next launch an `in_progress` attempt without a live native session becomes `interrupted`. If the native session is still alive (Android service), the UI reattaches.

Do not add GPS or silent audio solely to evade platform restrictions. Device validation of screen-off cue delivery lives in the [workout runtime guide](../../testing/MANUAL%20TO-DO/workout-runtime.md).

Native directories are generated by `npx expo prebuild` and ignored. Provisional identifiers: bundle ID and Android package `com.khangcao.buildto30`, Apple team `5U4584QFCQ`; store identity is a release gate.

## Version authority

The lockfile pins installed dependencies; `app.json` declares only iOS/Android. Web is not supported. SDK 57 was originally selected for physical-device Expo Go during the SDK 58 transition; the native runtime now requires development builds, following [Expo guidance](https://docs.expo.dev/get-started/create-a-project/) inspected 2026-10-16. Use version-specific docs and installed types.

## 2026-10-19 delivery additions

History offers each catalog version and total recorded unpaused session time; the legacy column `active_seconds` includes warm-ups/recovery and is not target-activity or vigorous time. Previews use `activeSeconds(session)` separately from `totalSeconds(session)`. New v2 content requires no schema change.

The cue-check route runs a native 30-second schedule with a nonnumeric `cue-check` key, no database row, and cleanup restricted to that key. The guide is bundled offline text; only the explicit official-rules link opens a browser.

Controller operations serialize start/settle per runtime. Finished results survive genuine database failures and are reset only after persistence is confirmed. iOS fallback pauses when backgrounded; Android speech failures have a bounded audio-focus release. See native implementation and manual guide for platform-specific validation boundaries.
