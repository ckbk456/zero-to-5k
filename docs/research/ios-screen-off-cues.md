# iPhone screen-off cue diagnosis — 2026-10-30

Source: existing iPhone 15 Pro Max, iOS 27.0.1, app 0.2.0 (2), copied native event log. The installed app was built from an exported main `ecf39a8` snapshot with additional Mac-local audio/diagnostic changes; Git main alone did not represent the installed runtime. The original snapshot and full device log remain untouched outside Git. This change incorporates the relevant behavior into a reproducible source build.

At 15:27:56 UTC the Race walk cue (300 seconds) used the system-sound fallback after the primary chime refused playback. At 15:30:58 the audio session became inactive. Walk at 540 seconds was scheduled at 15:31:56.373, followed six milliseconds later by activation error `561015905`. That error branch returned before attempting fallback. The later Walk at 870 seconds, after foreground interaction, reached fallback and its completion callback. Later cues again reached the timer on time but failed activation. These observations support an audio-activation failure rather than timer suspension for this workout. They do not prove that every future background failure has the same cause.

Apple identifies this code as [cannotStartPlaying](https://developer.apple.com/documentation/coreaudiotypes/avaudiosession/errorcode/cannotstartplaying). The fix routes activation failure to prepared bundled system sounds; generation tokens protect retries and callbacks; startup awaits native workout readiness, and final audio retains the workout lifetime. The iPhone background configuration uses `processing`, following Apple's [iPhone and iPad workout-session example](https://developer.apple.com/documentation/healthkit/building-a-workout-app-for-iphone-and-ipad). Configuration alone is not evidence of delivery.

Verification boundaries: host state tests check lifecycle decisions; JS tests/export check app integration; signed native compilation verifies SDK/resource integration; installation verifies delivery. Audible cues after long uninterrupted screen lock, background media behavior, battery, and user acceptance remain physical-device checks. System-sound callbacks are logged as callbacks, not audibility receipts.

## Build and installation evidence

- `npm run check`: passed, 60 tests including week 4 schedule and scene generation; formatting, lint, and typecheck passed.
- Native `CueDeliveryTests.swift`: passed on the Mac with Xcode 27.1.
- `npm run export:mobile`: passed for iOS and Android.
- `npm run doctor`: 20/21 checks passed; dependency compatibility and `npx expo install --check` flag available Expo 57.0.31 and Router 57.0.29 patches. The existing 57.0.30 / 57.0.28 lockfile was retained for this scoped device experiment. This is a known compatibility-check exception, not an all-green gate.
- Clean iOS prebuild and CocoaPods integration passed. Mac installed package versions match the repository lockfile. Release configuration, development signing, Xcode 27.1: build passed. Initial SSH signing failed with `errSecInternalComponent`; the same build signed successfully in a visible local Terminal.
- `codesign --verify --deep --strict` passed. The signed app includes the JavaScript bundle, chime, five spoken CAF resources, iPhone background modes, and the scene manifest.
- Installed over the existing app on iPhone 15 Pro Max (iOS 27.0.1), confirmed bundle `com.khangcao.buildto30`, version 0.2.0, build 3. Database backup integrity passed, and post-install row digests match for saved preferences and workout history. App launched successfully via CoreDevice, without a debugger.
- Full-duration screen-off audibility is pending the user's test. No workout was started by the agent.

Task-owned Mac build records, original device diagnostics, and before/after SQLite backups are retained locally, outside Git. Device data is excluded from Git.

## Dependency update after build 3 — 2026-12-31

The source moved from Expo 57.0.30 to 57.0.34 with its matching SDK 57 patches, because the CI compatibility check rejects the older set. On the updated packages, 60 tests, both mobile exports, doctor (21/21), and iOS project generation passed; the generated AppDelegate still starts React Native through `SceneDelegate`. Build 3 on the phone was compiled with the older packages. No native build has been compiled or run with the updated ones.
