import type { ConfigContext, ExpoConfig } from 'expo/config';

import easConfig from './eas.json';

// Only public build identity belongs in Expo config. Never copy process.env,
// tokens, signing files, or submission credentials into `extra`.
export default ({ config }: ConfigContext): ExpoConfig => {
  const identity = easConfig.build.base.env;
  const owner = process.env.EAS_OWNER?.trim() || identity.EAS_OWNER;
  const projectId =
    process.env.EAS_PROJECT_ID?.trim() || identity.EAS_PROJECT_ID;
  const appleTeamId =
    process.env.APPLE_TEAM_ID?.trim() || identity.APPLE_TEAM_ID;

  return {
    ...config,
    name: config.name ?? 'Zero to 5K',
    slug: config.slug ?? 'zero-to-5k',
    ...(owner ? { owner } : {}),
    extra: {
      ...config.extra,
      ...(projectId ? { eas: { projectId } } : {}),
    },
    ios: {
      ...config.ios,
      ...(appleTeamId ? { appleTeamId } : {}),
      // The offline app adds no cryptography beyond platform-provided features.
      config: { ...config.ios?.config, usesNonExemptEncryption: false },
    },
  };
};
