import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  commandArgs,
  main,
  publicIdentity,
  readinessErrors,
} from './release.mjs';

const identity = {
  EAS_OWNER: 'test-owner',
  EAS_PROJECT_ID: '11111111-2222-4333-8444-555555555555',
  APPLE_TEAM_ID: 'TESTTEAM01',
};
const app = {
  ios: { bundleIdentifier: 'com.khangcao.buildto30' },
  android: { package: 'com.khangcao.buildto30' },
};
const base = JSON.parse(
  readFileSync(new URL('../eas.json', import.meta.url), 'utf8'),
);

function config() {
  const value = structuredClone(base);
  value.build.base.env = { ...identity };
  value.submit.production.ios.ascAppId = '1234567890';
  return value;
}

test('public identity explicitly excludes every token and private key', () => {
  const env = {
    ...identity,
    EXPO_TOKEN: 'never-copy-this',
    ASC_API_KEY_PATH: '/secret/key.p8',
    EXPO_PUBLIC_SECRET: 'never-copy-this-either',
  };
  assert.deepEqual(publicIdentity(env, config()), identity);
});

test('readiness errors reveal field names without echoing supplied values', () => {
  const errors = readinessErrors({
    config: config(),
    app,
    env: { EAS_PROJECT_ID: 'do-not-echo-this' },
  });
  assert.ok(errors.some((error) => error.includes('EAS_PROJECT_ID')));
  assert.ok(errors.some((error) => error.includes('EXPO_TOKEN')));
  assert.ok(!errors.join('\n').includes('do-not-echo-this'));
});

test('configured offline identity and token presence pass only the local input check', () => {
  assert.deepEqual(
    readinessErrors({
      config: config(),
      app,
      env: { ...identity, EXPO_TOKEN: 'fixture-only' },
    }),
    [],
  );
});

test('Android-only release preparation does not require an Apple team', () => {
  const androidConfig = config();
  androidConfig.build.base.env.APPLE_TEAM_ID = '';
  assert.deepEqual(
    readinessErrors({
      config: androidConfig,
      app,
      env: { EXPO_TOKEN: 'fixture-only' },
      platform: 'android',
    }),
    [],
  );
});

test('cloud simulator input checks do not require Apple signing identity', () => {
  const simulatorConfig = config();
  simulatorConfig.build.base.env.APPLE_TEAM_ID = '';
  assert.deepEqual(
    readinessErrors({
      config: simulatorConfig,
      app,
      env: { EXPO_TOKEN: 'fixture-only' },
      platform: 'ios',
      profile: 'simulator',
    }),
    [],
  );
});

test('unsupported command options fail before reading credentials or contacting a provider', () => {
  assert.throws(
    () => main(['build', '--submit']),
    /--submit is not supported by build/,
  );
  assert.throws(
    () => main(['submit', '--profile', 'preview']),
    /--profile is not supported by submit/,
  );
  assert.throws(() => main(['check', '--profile', 'unknown']), /Use profile/);
});

test('changed app identifiers or unsaved public IDs block release', () => {
  const errors = readinessErrors({
    config: config(),
    app: { ...app, android: { package: 'another.app' } },
    env: {
      ...identity,
      EXPO_TOKEN: 'fixture-only',
      EAS_OWNER: 'different-owner',
    },
  });
  assert.ok(errors.some((error) => error.includes('identifiers changed')));
  assert.ok(
    errors.some((error) => error.includes('EAS_OWNER: run the configure')),
  );
});

test('submission requires an exact single-platform build and never uses latest or auto-submit', () => {
  const args = commandArgs('submit', {
    platform: 'ios',
    id: identity.EAS_PROJECT_ID,
  });
  assert.ok(args.includes(identity.EAS_PROJECT_ID));
  assert.ok(!args.includes('--latest'));
  assert.ok(!args.includes('--auto-submit'));
  assert.throws(() =>
    commandArgs('submit', { platform: 'all', id: identity.EAS_PROJECT_ID }),
  );
  assert.throws(() => commandArgs('submit', { platform: 'android' }));
  assert.throws(() => commandArgs('build', { platform: 'invalid' }));
});

test('build profiles create standalone releases; Play submission stops at an internal draft', () => {
  assert.equal(base.cli.appVersionSource, 'remote');
  assert.equal(base.build.simulator.ios.simulator, true);
  assert.equal(base.build.preview.android.buildType, 'apk');
  assert.equal(base.build.production.android.buildType, 'app-bundle');
  assert.equal(base.build.production.autoIncrement, true);
  assert.equal(base.submit.production.android.track, 'internal');
  assert.equal(base.submit.production.android.releaseStatus, 'draft');
  for (const profile of Object.values(base.build))
    assert.notEqual(profile.developmentClient, true);
});

test('submission checks reject repository-contained credentials, including symlinks, without exposing contents', () => {
  const root = mkdtempSync(join(tmpdir(), 'zero5k-release-root-'));
  const outside = mkdtempSync(join(tmpdir(), 'zero5k-release-keys-'));
  try {
    const inside = join(root, 'key.p8');
    writeFileSync(
      inside,
      '-----BEGIN PRIVATE KEY-----\nfixture-only-do-not-echo\n',
    );
    const link = join(outside, 'key.p8');
    symlinkSync(inside, link);
    const env = {
      ...identity,
      EXPO_TOKEN: 'fixture-only',
      ASC_API_KEY_ID: 'KEYID12345',
      ASC_API_KEY_ISSUER_ID: identity.EAS_PROJECT_ID,
      ASC_API_KEY_PATH: link,
    };
    const errors = readinessErrors({
      config: config(),
      app,
      env,
      platform: 'ios',
      submit: true,
      root,
    });
    assert.ok(errors.some((error) => error.includes('symlink targets')));
    assert.ok(!errors.join('\n').includes('fixture-only-do-not-echo'));
    env.ASC_API_KEY_PATH = join(outside, 'real.p8');
    writeFileSync(
      env.ASC_API_KEY_PATH,
      '-----BEGIN PRIVATE KEY-----\nfixture-only\n',
    );
    assert.deepEqual(
      readinessErrors({
        config: config(),
        app,
        env,
        platform: 'ios',
        submit: true,
        root,
      }),
      [],
    );
    env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = join(outside, 'play.json');
    writeFileSync(
      env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH,
      JSON.stringify({
        type: 'service_account',
        client_email: 'fixture@example.test',
        private_key: 'fixture-only',
      }),
    );
    assert.deepEqual(
      readinessErrors({
        config: config(),
        app,
        env,
        platform: 'android',
        submit: true,
        root,
      }),
      [],
    );
  } finally {
    rmSync(root, { recursive: true });
    rmSync(outside, { recursive: true });
  }
});
