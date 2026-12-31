import { spawnSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const EAS_VERSION = '25.2.0';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_ID = 'com.khangcao.buildto30';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEAM_ID = /^[A-Z0-9]{10}$/;

export function publicIdentity(env, config) {
  const previous = config.build.base.env;
  return Object.fromEntries(
    ['EAS_OWNER', 'EAS_PROJECT_ID', 'APPLE_TEAM_ID'].map((name) => [
      name,
      env[name]?.trim() || previous[name] || '',
    ]),
  );
}

export function identityErrors(identity, platform = 'all') {
  const errors = [];
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(identity.EAS_OWNER)) {
    errors.push('Set EAS_OWNER to the Expo account or organization slug.');
  }
  if (!UUID.test(identity.EAS_PROJECT_ID)) {
    errors.push('Set EAS_PROJECT_ID to the existing Expo project UUID.');
  }
  if (platform !== 'android' && !TEAM_ID.test(identity.APPLE_TEAM_ID)) {
    errors.push(
      'Set APPLE_TEAM_ID to the 10-character Apple Developer team ID.',
    );
  }
  return errors;
}

function credentialFileError(name, value, root) {
  if (!value || !isAbsolute(value))
    return `${name}: use an absolute file path outside the repository.`;
  try {
    const file = realpathSync(value);
    const fromRoot = relative(realpathSync(root), file);
    if (!fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot)) {
      return `${name}: keep private credentials outside the repository, including symlink targets.`;
    }
    if (!statSync(file).isFile()) return `${name}: expected a readable file.`;
    const content = readFileSync(file, 'utf8');
    if (
      name === 'ASC_API_KEY_PATH' &&
      !content.includes('-----BEGIN PRIVATE KEY-----')
    ) {
      return `${name}: expected an App Store Connect .p8 private key.`;
    }
    if (name === 'GOOGLE_SERVICE_ACCOUNT_KEY_PATH') {
      const parsed = JSON.parse(content);
      if (
        parsed.type !== 'service_account' ||
        !parsed.client_email ||
        !parsed.private_key
      ) {
        return `${name}: expected a Google service-account key JSON file.`;
      }
    }
  } catch {
    return `${name}: file is missing, unreadable, or has an invalid format.`;
  }
  return null;
}

export function readinessErrors({
  config,
  app,
  env,
  platform = 'all',
  profile = 'production',
  submit = false,
  root = ROOT,
}) {
  const identity = publicIdentity(env, config);
  const errors = identityErrors(
    identity,
    profile === 'simulator' && !submit ? 'android' : platform,
  );
  for (const [name, value] of Object.entries(identity)) {
    if (config.build.base.env[name] !== value)
      errors.push(
        `${name}: run the configure command to save public identity.`,
      );
  }
  if (app.ios?.bundleIdentifier !== APP_ID || app.android?.package !== APP_ID) {
    errors.push(
      'App identifiers changed; review upgrade and store compatibility before release.',
    );
  }
  if (config.cli.version !== EAS_VERSION)
    errors.push('EAS CLI version differs from the release helper.');
  if (!env.EXPO_TOKEN?.trim())
    errors.push(
      'Set EXPO_TOKEN in this terminal using the hidden prompt in docs/release.md.',
    );
  if (submit && platform === 'all')
    errors.push('Submit one platform at a time with its exact build ID.');
  if (submit && platform === 'ios') {
    if (!/^\d+$/.test(config.submit.production.ios.ascAppId ?? ''))
      errors.push('Set ASC_APP_ID and run configure.');
    if (
      env.ASC_APP_ID?.trim() &&
      env.ASC_APP_ID.trim() !== config.submit.production.ios.ascAppId
    )
      errors.push('ASC_APP_ID differs from eas.json; run configure.');
    if (!/^[A-Z0-9]{1,30}$/.test(env.ASC_API_KEY_ID ?? ''))
      errors.push('Set ASC_API_KEY_ID.');
    if (!UUID.test(env.ASC_API_KEY_ISSUER_ID ?? ''))
      errors.push('Set ASC_API_KEY_ISSUER_ID to the issuer UUID.');
    const error = credentialFileError(
      'ASC_API_KEY_PATH',
      env.ASC_API_KEY_PATH,
      root,
    );
    if (error) errors.push(error);
  }
  if (submit && platform === 'android') {
    const error = credentialFileError(
      'GOOGLE_SERVICE_ACCOUNT_KEY_PATH',
      env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH,
      root,
    );
    if (error) errors.push(error);
  }
  return errors;
}

export function commandArgs(
  command,
  { platform = 'all', profile = 'production', id } = {},
) {
  if (!['ios', 'android', 'all'].includes(platform))
    throw new Error('Use platform ios, android, or all.');
  if (!['simulator', 'preview', 'production'].includes(profile))
    throw new Error('Use profile simulator, preview, or production.');
  if (command === 'submit' && profile !== 'production')
    throw new Error('Submission uses the production profile only.');
  if (command === 'build')
    return [
      'build',
      '--platform',
      platform,
      '--profile',
      profile,
      '--non-interactive',
      '--wait',
    ];
  if (command === 'credentials' && platform !== 'all')
    return ['credentials', '--platform', platform];
  if (command === 'submit' && platform !== 'all' && UUID.test(id ?? '')) {
    return [
      'submit',
      '--platform',
      platform,
      '--profile',
      'production',
      '--id',
      id,
      '--non-interactive',
      '--wait',
      '--no-auto-testflight-setup',
    ];
  }
  throw new Error(
    'Credentials requires one platform. Submit requires one platform and --id with its exact EAS build UUID.',
  );
}

function requireNoErrors(errors) {
  if (errors.length)
    throw new Error(errors.map((error) => `- ${error}`).join('\n'));
}

export function main(argv = process.argv.slice(2)) {
  const { values, positionals, tokens } = parseArgs({
    args: argv,
    allowPositionals: true,
    tokens: true,
    options: {
      platform: { type: 'string', default: 'all' },
      profile: { type: 'string', default: 'production' },
      id: { type: 'string' },
      submit: { type: 'boolean' },
    },
  });
  const command = positionals[0] ?? 'help';
  if (command === 'help') {
    console.log(
      'Release preparation (Node 24). See docs/release.md.\n\nconfigure   Save public IDs only; no network\ncheck       Check local configuration and credential presence; no network\ncredentials --platform ios|android   Configure remote signing interactively\nbuild       Start a paid EAS build; --platform and --profile select the target\nsubmit      Upload one exact --id to TestFlight / Google Play internal draft\n\ncheck --submit --platform ios|android also checks local submission key files.',
    );
    return;
  }
  if (
    positionals.length !== 1 ||
    !['configure', 'check', 'credentials', 'build', 'submit'].includes(command)
  )
    throw new Error('Unknown release command; run with help.');
  if (!['ios', 'android', 'all'].includes(values.platform))
    throw new Error('Use platform ios, android, or all.');
  if (!['simulator', 'preview', 'production'].includes(values.profile))
    throw new Error('Use profile simulator, preview, or production.');
  const allowedOptions = {
    configure: ['platform', 'profile'],
    check: ['platform', 'profile', 'submit'],
    credentials: ['platform'],
    build: ['platform', 'profile'],
    submit: ['platform', 'id'],
  };
  for (const token of tokens) {
    if (
      token.kind === 'option' &&
      !allowedOptions[command].includes(token.name)
    ) {
      throw new Error(`--${token.name} is not supported by ${command}.`);
    }
  }
  const envFile = resolve(ROOT, '.env.release');
  if (existsSync(envFile)) loadEnvFile(envFile);
  const configFile = resolve(ROOT, 'eas.json');
  const config = JSON.parse(readFileSync(configFile, 'utf8'));
  const app = JSON.parse(readFileSync(resolve(ROOT, 'app.json'), 'utf8')).expo;
  const env = process.env;

  if (command === 'configure') {
    const identity = publicIdentity(env, config);
    requireNoErrors(
      identityErrors(
        identity,
        values.profile === 'simulator' ? 'android' : values.platform,
      ),
    );
    const ascAppId = env.ASC_APP_ID?.trim();
    if (ascAppId && !/^\d+$/.test(ascAppId))
      throw new Error('ASC_APP_ID must contain only digits.');
    config.build.base.env = { ...config.build.base.env, ...identity };
    if (identity.APPLE_TEAM_ID)
      config.submit.production.ios.appleTeamId = identity.APPLE_TEAM_ID;
    if (ascAppId) config.submit.production.ios.ascAppId = ascAppId;
    writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
    console.log(
      'Saved public Expo/project/team identity and any supplied ASC_APP_ID in eas.json. Review and commit that file. No credentials copied; no remote action taken.',
    );
    return;
  }

  requireNoErrors(
    readinessErrors({
      config,
      app,
      env,
      platform: values.platform,
      profile: values.profile,
      submit: command === 'submit' || values.submit,
    }),
  );
  if (command === 'check') {
    console.log(
      'Local inputs are present. Account access, signing, build success, store review, curriculum review, and device QA are not verified by this check.',
    );
    return;
  }
  const args = commandArgs(command, values);
  console.log(
    `Starting EAS ${command}. This contacts Expo; build and submission usage may incur charges.`,
  );
  const result = spawnSync(
    'npx',
    ['--yes', `eas-cli@${EAS_VERSION}`, ...args],
    { cwd: ROOT, env, stdio: 'inherit' },
  );
  if (result.error)
    throw new Error(
      'Could not start EAS CLI. Check Node/npm installation and network access.',
    );
  process.exitCode = result.status ?? 1;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Release preparation failed.',
    );
    process.exitCode = 1;
  }
}
