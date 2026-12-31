# Dependency audit

Verified: 2026-10-19 (Asia/Ho_Chi_Minh), using `npm audit --json`, `npm ls braces node-forge uuid decode-uri-component --all`, registry metadata, installed source, and the linked upstream advisories. Dependencies were unchanged during this inspection. Registry findings can change; rerun before releases.

The audit reports **29 affected package entries: 18 high, 11 moderate, zero critical**, from four underlying advisory families. All four packages are transitive dependencies. Audit propagation also flags direct Expo/React Native dependencies; that does not establish 29 independently exploitable vulnerabilities or prove that build tooling ships in the app.

## Runtime dependency: reachability remains uncertain

`expo-router@57.0.28 → query-string@7.1.3 → decode-uri-component@0.2.2` is a navigation-runtime import chain. The [malformed-input denial-of-service advisory](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr) is fixed in decoder 0.5.0. Installed `query-string/index.js` requires the decoder as a callable CommonJS export, whereas [0.5.0 is ESM with a default export](https://raw.githubusercontent.com/SamVerschueren/decode-uri-component/v0.5.0/package.json); a direct override is not a compatible drop-in fix. Query-string 9.5.1 also changes the export shape expected by this Router version. Registry lookup found no newer Router 57 or query-string 7 release.

The active native incoming-link route uses `expo-router/build/fork/getStateFromPath-forks.js:370`, which reads `URL.searchParams`. The React Navigation fallback at `build/react-navigation/core/getStateFromPath.js:499` still calls `queryString.parse`. Thus the vulnerable dependency is present in runtime source imports, but a reachable exploit in the current app has **not been demonstrated**. This was source inspection, not a final bytecode inventory or proof of non-exploitability.

## Build and development tooling

- **braces 3.0.3:** Expo → Metro → metro-file-map → micromatch. [Nested-pattern stack exhaustion](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm), high. `metro-file-map/src/watchers/common.js` matches watcher-configured globs. No app-runtime import found in the inspected paths. Registry latest remains 3.0.3; advisory lists no patched release.
- **node-forge 1.4.0:** Expo CLI / code-signing-certificates. [RSA signature verification](https://github.com/advisories/GHSA-86w9-cpqp-85rv), high. Installed certificate tooling calls verification at `@expo/code-signing-certificates/build/main.js:176,203`. No app-runtime import found in the inspected paths. Registry latest remains 1.4.0; advisory lists no patched release.
- **uuid 7.0.3:** Expo config-plugins → xcode 3.0.1. [Buffer bounds checks](https://github.com/uuidjs/uuid/security/advisories/GHSA-w5hq-g745-h8pq), moderate. Xcode project generation calls `uuid.v4()` without a buffer at `xcode/lib/pbxProject.js:89`; the advisory affects buffered v3/v5/v6, so the observed call does not exercise it. Fixed 11.1.1 retains CommonJS v4 but exceeds xcode's declared `^7.0.3` dependency range.

## Decision and release assessment

Keep the dependency graph unchanged for this delivery. There is no verified patch-only fix for these findings; no cross-major override, decoder replacement, or additional link-handling feature was adopted. An optional xcode-scoped UUID 11.1.1 override would require prebuild compatibility validation and offers little benefit against the observed unaffected v4 call.

Do not run `npm audit fix --force`: its suggestions included incompatible Expo 44 and React Native 0.72 substitutions. The audit remains unresolved, not passed or waived. Track upstream fixes, review signing inputs and build configuration as trusted tooling inputs, and reassess the Router fallback before public release. Any dependency change requires the repository compatibility and validation gates. Functional tests, emulator builds, and source publication do not establish a vulnerability-free or security-approved app release.
