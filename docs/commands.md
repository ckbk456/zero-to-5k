# Command registry

Run at the repository root using Node 24.17.0 and npm 11.13.0. Exact scripts are in `package.json`; the lockfile fixes dependencies. Durations are estimates, not guarantees.

| Purpose                    | Exact command              | Source                                         | Estimate     | CPU-intensive   | Target / ownership                                              |
| -------------------------- | -------------------------- | ---------------------------------------------- | ------------ | --------------- | --------------------------------------------------------------- |
| Install                    | `npm ci`                   | Lockfile                                       | 20 sec–3 min | Yes             | Local/CI, network, no credentials                               |
| Formatting check           | `npm run format:check`     | Prettier config/script                         | <30 sec      | Low             | Deterministic local/CI                                          |
| Apply formatting           | `npm run format`           | Prettier config/script                         | <30 sec      | Low             | Mutating, authorized files only                                 |
| Lint                       | `npm run lint`             | ESLint config/script                           | <1 min       | Yes             | One-shot local/CI                                               |
| Types                      | `npm run typecheck`        | tsconfig/script                                | <1 min       | Yes             | One-shot local/CI                                               |
| Unit, SQL, release tooling | `npm test`                 | `src/**/*.test.ts`, `scripts/release.test.mjs` | <1 min       | Low             | Sequential domain/SQLite and release tests; isolated temp files |
| Release tooling tests      | `npm run test:release`     | `scripts/release.test.mjs`                     | <1 sec       | Low             | Offline, no accounts or real credentials                        |
| Main quality gate          | `npm run check`            | package script                                 | 1–3 min      | Yes, sequential | Deterministic local/CI                                          |
| Mobile JS export           | `npm run export:mobile`    | package script / app.json                      | 1–5 min      | Yes             | iOS/Android, ignored dist output, not native builds             |
| Compatibility              | `npx expo install --check` | Installed Expo CLI                             | <1 min       | Low             | Dependency/config gate, may need network                        |
| Diagnostics                | `npm run doctor`           | Pinned expo-doctor                             | 1–3 min      | Low             | Conditional, network/provider-dependent                         |
| Dependency audit           | `npm audit`                | npm registry advisories                        | <1 min       | Low             | Network-dependent; findings require assessment                  |
| Metro server               | `npm start`                | package script                                 | Long-running | Yes             | Human-owned development; stop afterward                         |
| Native projects            | `npx expo prebuild`        | app.json, app.config.ts, local modules         | 1–3 min      | Low             | Regenerates ignored `ios/` and `android/`                       |
| iOS dev build              | `npm run ios -- --device`  | package script                                 | 5–15 min     | Yes             | Connected iPhone, Xcode signing; serves via Metro               |
| Android dev build          | `npm run android`          | package script                                 | 5–15 min     | Yes             | Connected device or emulator; serves via Metro                  |

## Native emulator builds

Use a booted simulator/emulator and the current integrated checkout. After prebuild, a self-contained iOS simulator build is `xcodebuild -workspace ios/Zeroto5K.xcworkspace -scheme Zeroto5K -configuration Release -sdk iphonesimulator -destination 'platform=iOS Simulator,id=<SIMULATOR_UDID>' -derivedDataPath .local/ios-release CODE_SIGNING_ALLOWED=NO build`. Install it with `xcrun simctl install <SIMULATOR_UDID> .local/ios-release/Build/Products/Release-iphonesimulator/Zeroto5K.app`, then launch `com.khangcao.buildto30` with `simctl launch`. Replace placeholders with an inspected simulator; these commands do not target the user's phone.

For Android, run `./gradlew :app:assembleRelease` from `android/`, then install `android/app/build/outputs/apk/release/app-release.apk` using `adb -s <EMULATOR_SERIAL> install -r <APK_PATH>`. This local APK is debug-signed; it is not a Play artifact. Inspect the selected emulator and signing compatibility before installing. Each native build is CPU-intensive, typically 5–15 minutes, and must retain its original command session. Do not run both builds concurrently in one worktree. Install success alone is not launch or workout-runtime evidence.

No backend or production database migration service is needed. SQLite migrations run automatically during app initialization. Generated native directories and local build output remain ignored.

## Release preparation and provider actions

The [release guide](release.md) is the authority for account prerequisites, hidden token entry, file paths, signing, and store gates. The helper loads `.env.release` without executing shell code. Only `configure` writes public identifiers to `eas.json`; credentials stay outside the repository. Build and submission commands require prior account/signing setup and may consume paid EAS usage.

| Purpose              | Exact command                                                    | Effect / ownership                                                       |
| -------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Save public identity | `npm run release:configure`                                      | Local `eas.json` edit; no network; review and commit                     |
| Local readiness      | `npm run release:check`                                          | Offline input check; does not authenticate or verify provider readiness  |
| Submission readiness | `npm run release:check -- --submit --platform ios`               | Offline iOS key-file check; use `android` for Play                       |
| Signing setup        | `npm run release:credentials -- --platform ios`                  | Interactive provider mutation; use `android` for Android upload signing  |
| Cloud emulator build | `npm run release:build -- --platform all --profile simulator`    | EAS simulator `.app` / Android `.apk`; waits for remote jobs             |
| Cloud internal build | `npm run release:build -- --platform all --profile preview`      | EAS ad hoc `.ipa` / Android `.apk`; iOS device registration required     |
| Store build          | `npm run release:build -- --platform all --profile production`   | EAS store `.ipa` / `.aab`; remote build-number increments; no submission |
| Exact iOS upload     | `npm run release:submit -- --platform ios --id <BUILD_UUID>`     | App Store Connect/TestFlight upload; no App Store publication            |
| Exact Android upload | `npm run release:submit -- --platform android --id <BUILD_UUID>` | Google Play internal-track draft; no production promotion                |

The helper pins EAS CLI 25.2.0. Cloud build/processing times depend on queues and the account plan; keep each job ID and inspect an existing job after a disconnected terminal before retrying. No EAS project, signed provider build, or store approval is implied by these scripts being present. [Privacy](privacy.md) and [store-listing](store-listing.md) drafts still need publisher details and review.

CI installs and runs the quality gate, dependency compatibility, and mobile export sequentially. Device QA, signing, audio reliability, and curriculum review remain separate. Inspect equivalent processes/cwd before intensive commands and preserve the original session; see `AGENTS.md` for investigation and cleanup rules.
