# Release preparation

Zero to 5K works offline without API keys, a server, or an account. The release tooling prepares native distribution; it does not make a public app appear just by pasting credentials. Store records, signing, declarations, review, and physical-device acceptance remain separate.

## What is prepared

- `app.json` owns the app name, version, permissions, and stable identifier `com.khangcao.buildto30` on both platforms. Keep that identifier for installed-app upgrades.
- `app.config.ts` adds only public Expo project identity and an optional Apple team override. It never puts credentials in `extra` or the JavaScript bundle.
- `eas.json` pins EAS CLI **25.2.0**, Node **24.17.0**, native Release configuration, and remote build-number increments for production. The npm lockfile pins application dependencies. EAS selects its compatible native builder image; a successful cloud build has not yet verified that image/toolchain for this project.
- `scripts/release.mjs` checks local inputs, writes public identity, and wraps explicitly requested signing, build, and submission operations. It loads ignored `.env.release` as dotenv data, never shell code, and reports missing variable names without their values.
- There is no backend, OAuth client, purchase SDK, analytics, crash-reporting service, remote program generator, or OTA update channel to configure. Add these only with a concrete product need, server-side secret handling, consent/data rules, and their own release validation.

| Build profile | Output                               | Use                                                       |
| ------------- | ------------------------------------ | --------------------------------------------------------- |
| `simulator`   | iOS simulator `.app`; Android `.apk` | Self-contained emulator testing, no Metro                 |
| `preview`     | iOS ad hoc `.ipa`; Android `.apk`    | Registered iOS devices / Android testers                  |
| `production`  | iOS store `.ipa`; Android `.aab`     | TestFlight / Play upload; increments remote build numbers |

All profiles use the same app identifier and data sandbox. Installing another build replaces the installed app; Android signing-key changes may prevent an upgrade. Do not uninstall a user's build to bypass a signature mismatch without protecting their data. A simulator build cannot be installed on an iPhone. No `expo-dev-client` dependency is needed for these standalone profiles. [Expo build profiles](https://docs.expo.dev/build/eas-json/)

## One-time account setup

1. Create or select an Expo project with slug `zero-to-5k` in the intended account/organization. Copy its project UUID and owner slug from the Expo dashboard. No project was created by this change. EAS may charge for builds or submissions under the account's plan. [EAS pricing](https://expo.dev/pricing)
2. For iOS, verify the intended Apple Developer team, accept outstanding program agreements, register the existing bundle ID with HealthKit, and create its App Store Connect record. Record its numeric Apple ID. The checked-in local development team is provisional; supplying `APPLE_TEAM_ID` confirms the release team. A simulator build does not establish distribution-signing readiness. [Apple app records](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/)
3. For Android, create the matching Play Console app and set up Play App Signing. Upload the first `.aab` manually in Play Console before using the submission API. Create a service account with access to this app and the needed release permissions. It is separate from the Android upload signing key. [Expo Android submission](https://docs.expo.dev/submit/android/)
4. Store downloaded `.p8` and Google service-account JSON files **outside this repository**, for example in a private credentials folder. Restrict their filesystem access. Do not put private material in `EXPO_PUBLIC_*`, app config, source code, screenshots, or issues.

## Paste configuration, then prepare

From the integrated checkout, use Node 24 and the installed dependencies:

```sh
cp .env.example .env.release
```

Edit `.env.release` with the real values. `EAS_OWNER`, `EAS_PROJECT_ID`, and `APPLE_TEAM_ID` are public identifiers; `ASC_APP_ID` is needed for iOS submission, not building. Key variables contain absolute file paths, not key contents. The file is ignored. Leave unsupported-platform fields blank and pass `--platform android` for Android-only setup.

```sh
npm run release:configure
./node_modules/.bin/prettier --write eas.json
git diff -- eas.json
```

`configure` changes only public identity in `eas.json`; it neither logs in nor contacts a provider. Review and commit that identity on a task branch before building. App Store app ID and team ID are written as literal public values because EAS does not interpolate those submission fields. API key fields remain environment references. Keep `.env.release` and credentials untracked. [EAS configuration](https://docs.expo.dev/eas/json/)

For cloud iOS simulator builds without an Apple Developer team, configure with `npm run release:configure -- --profile simulator`, then check with `npm run release:check -- --profile simulator`. A physical-iPhone preview or production build still requires the team and signing setup.

For Expo authentication, paste this entire command into the macOS terminal. The token is requested with echo disabled; the token itself does not become a shell-history command. The child shell exits after the chosen task. Replace `check` with `build --platform all --profile production` when signing is ready:

```sh
bash -c 'read -r -s -p "Expo access token: " EXPO_TOKEN; printf "\n"; export EXPO_TOKEN; node scripts/release.mjs check'
```

This is a local input check, not proof that credentials are valid, that the account owns the project, or that a store will accept a binary. The helper never needs an AI provider key. [Expo programmatic access](https://docs.expo.dev/accounts/programmatic-access/)

## Signing and builds

Run signing setup once per platform using the same hidden token prompt (replace the command after `node` as shown). It opens EAS's interactive signing flow and may create or upload credentials. Verify the displayed account, project, and identifiers before proceeding:

```sh
bash -c 'read -r -s -p "Expo access token: " EXPO_TOKEN; printf "\n"; export EXPO_TOKEN; node scripts/release.mjs credentials --platform ios'
bash -c 'read -r -s -p "Expo access token: " EXPO_TOKEN; printf "\n"; export EXPO_TOKEN; node scripts/release.mjs credentials --platform android'
```

Configure production signing first. iOS preview also needs an ad hoc provisioning profile containing the tester's registered device. Preserve and back up the Android upload key; a new random key is not an upgrade path for an already published app. [EAS credentials](https://docs.expo.dev/app-signing/managed-credentials/)

After the repository's code/export/config checks pass on the intended commit:

```sh
# Production store artifacts; does not submit or publish them.
bash -c 'read -r -s -p "Expo access token: " EXPO_TOKEN; printf "\n"; export EXPO_TOKEN; node scripts/release.mjs build --platform all --profile production'

# Optional cloud-built emulator artifacts (the local emulator build is independent).
bash -c 'read -r -s -p "Expo access token: " EXPO_TOKEN; printf "\n"; export EXPO_TOKEN; node scripts/release.mjs build --platform all --profile simulator'
```

The helper uses `npx --yes eas-cli@25.2.0`, waits for the job, and propagates its exit status. Missing remote signing fails noninteractively; return to signing setup rather than repeatedly queueing builds. Capture each EAS build UUID, source commit, version/build number, artifact type, and result. Remote jobs may continue if a terminal disconnects: inspect the existing job in Expo before retrying. Changes to native code, entitlements, or bundled curriculum require a new binary; no OTA delivery is enabled. [EAS CLI](https://docs.expo.dev/eas/cli/)

## Upload an exact build

For iOS, create a suitable App Store Connect team API key and fill `ASC_API_KEY_PATH`, `ASC_API_KEY_ID`, `ASC_API_KEY_ISSUER_ID`, and `ASC_APP_ID`. Rerun `configure` when the app ID changes. The submission check reads the key format without printing it. [Expo iOS submission](https://docs.expo.dev/submit/ios/)

```sh
bash -c 'read -r -s -p "Expo access token: " EXPO_TOKEN; printf "\n"; export EXPO_TOKEN; node scripts/release.mjs check --submit --platform ios'
```

Replace the uppercase build-ID placeholder below with the successful **production** EAS build UUID for that platform. Inspect its commit and identifier in Expo first. Submission deliberately never chooses a potentially unrelated “latest” build:

```sh
bash -c 'read -r -s -p "Expo access token: " EXPO_TOKEN; printf "\n"; export EXPO_TOKEN; node scripts/release.mjs submit --platform ios --id IOS_BUILD_UUID'
bash -c 'read -r -s -p "Expo access token: " EXPO_TOKEN; printf "\n"; export EXPO_TOKEN; node scripts/release.mjs submit --platform android --id ANDROID_BUILD_UUID'
```

iOS submission uploads to App Store Connect for processing/TestFlight. It does not submit an App Store version for review or release it. The helper does not create TestFlight groups. Android submission creates an **internal-track draft**; finish the release in Play Console and explicitly promote an accepted build later. Build IDs must be UUIDs, and only one platform is submitted at a time. [TestFlight](https://docs.expo.dev/submit/testflight/), [Play release preparation](https://support.google.com/googleplay/android-developer/answer/9859348)

## Public release gates

- Complete the [app/data](../testing/MANUAL%20TO-DO/app-and-data.md) and [workout runtime](../testing/MANUAL%20TO-DO/workout-runtime.md) checks on physical devices. Emulators cannot establish music/podcast ducking, Bluetooth, calls, long locked-screen behavior, or battery usage. The owner's phone can stay untouched during emulator work.
- Have a qualified race-walking coach review the authored curriculum and technique copy. The time-based progression is a product draft, not a validated clinical protocol. Never promise a particular pace, an actual measured 5 km, legal competition technique, or joint safety.
- Publish a reviewed privacy policy and support contact. [privacy.md](privacy.md) and [store-listing.md](store-listing.md) are drafts; replace their publisher/contact/URL placeholders and link the policy from the app before public distribution.
- Review App Store privacy answers and the packaged dependency privacy manifests/required-reason APIs against the **actual signed binary**. Verify HealthKit entitlement, descriptions, and the workout-session use case. No health records are currently read or saved. Apple requires a privacy policy for HealthKit use. [Apple HealthKit privacy](https://developer.apple.com/documentation/healthkit/protecting-user-privacy), [App privacy details](https://developer.apple.com/app-store/app-privacy-details/)
- Declare Android's foreground-service use and provide evidence of the visible workout notification and user controls. `specialUse` currently keeps the interval clock and spoken cues active without health sensors; its manifest subtype and fitness justification require Play review. Do not claim approval or switch service type solely to bypass review. [Foreground-service policy](https://support.google.com/googleplay/android-developer/answer/13392821), [Android service types](https://developer.android.com/develop/background-work/services/fgs/service-types#special-use)
- Complete Google's Health apps declaration (fitness/activity coaching applies even without Health Connect), Data safety, target audience, content rating, screenshots, and support/privacy URLs. [Health declaration](https://support.google.com/googleplay/android-developer/answer/14738291)
- If the Play developer account is a personal account created after November 13, 2023, production access currently requires at least 12 closed-test participants continuously opted in for 14 days, followed by an application for access. Internal testing alone does not satisfy it. [Google's testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465)

Keep local checks, CI, native emulator builds, physical-device QA, curriculum approval, provider builds, store processing, review approval, and public availability as separate evidence. Supplying credentials completes none of those automatically.

Sources and EAS CLI metadata checked 2026-10-19; verify provider policy and builder availability again when publishing.
