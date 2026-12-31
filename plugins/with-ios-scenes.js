const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

// SDK 57 ships scene support, but its template still starts RN in AppDelegate.
// Preserve the working physical-device iOS 27 setup across clean prebuilds.
function configureDelegate(source) {
  if (!source.includes('ExpoReactNativeFactoryProvider')) {
    const declaration = 'class AppDelegate: ExpoAppDelegate {';
    if (!source.includes(declaration)) {
      throw new Error(
        'Review the iOS scene plugin for the new AppDelegate template.',
      );
    }
    source = source.replace(
      declaration,
      'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {',
    );
  }
  const bootstrap =
    /#if os\(iOS\) \|\| os\(tvOS\)\s+window = UIWindow\(frame: UIScreen\.main\.bounds\)\s+factory\.startReactNative\([\s\S]*?\)\s+#endif/;
  source = source.replace(
    bootstrap,
    '// React Native starts through SceneDelegate.',
  );
  if (source.includes('factory.startReactNative(')) {
    throw new Error(
      'Unexpected window bootstrap: review before enabling iOS scenes.',
    );
  }
  if (!source.includes('class SceneDelegate: ExpoAppSceneDelegate')) {
    source +=
      '\n@objc(SceneDelegate)\nclass SceneDelegate: ExpoAppSceneDelegate {}\n';
  }
  return source;
}

module.exports = function withIosScenes(config) {
  config = withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== 'swift')
      throw new Error('Swift AppDelegate required.');
    mod.modResults.contents = configureDelegate(mod.modResults.contents);
    return mod;
  });
  return withInfoPlist(config, (mod) => {
    mod.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return mod;
  });
};
module.exports.configureDelegate = configureDelegate;
