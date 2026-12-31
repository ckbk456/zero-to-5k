import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { configureDelegate } = createRequire(import.meta.url)(
  '../../plugins/with-ios-scenes.js',
) as { configureDelegate(source: string): string };

test('scene prebuild preserves URL handling and starts RN exactly once', () => {
  const original = `class AppDelegate: ExpoAppDelegate {
    var reactNativeFactory: RCTReactNativeFactory?
    func start() {
      reactNativeFactory = factory
      #if os(iOS) || os(tvOS)
      window = UIWindow(frame: UIScreen.main.bounds)
      factory.startReactNative(
        withModuleName: "main",
        in: window,
        launchOptions: launchOptions)
      #endif
    }
    func openURL() { RCTLinkingManager.application(app, open: url, options: options) }
  }`;
  const transformed = configureDelegate(original);
  assert.match(transformed, /ExpoReactNativeFactoryProvider/);
  assert.match(transformed, /RCTLinkingManager.application/);
  assert.match(transformed, /class SceneDelegate: ExpoAppSceneDelegate/);
  assert.doesNotMatch(transformed, /factory.startReactNative\(/);
  assert.equal(configureDelegate(transformed), transformed);
});

test('scene plugin refuses an unfamiliar native bootstrap', () => {
  assert.throws(() => configureDelegate('class AppDelegate: NewDelegate {}'));
  assert.throws(() =>
    configureDelegate(
      'class AppDelegate: ExpoAppDelegate { func start() { factory.startReactNative() } }',
    ),
  );
});
