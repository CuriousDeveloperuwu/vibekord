// Exercise the actual updater source in an isolated module scope. No network,
// Electron runtime, DB, shared module mocks, or real process restarts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { compileFunction } from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const loadUpdater = (isDocker = false) => {
  const calls = [];
  const version = '0.0.33';
  class BunUpdater {
    constructor(options) {
      calls.push(['constructor', options]);
    }
    async getLatestVersion() {
      calls.push('getLatestVersion');
      return '99.0.0';
    }
    async hasUpdates() {
      calls.push('hasUpdates');
      return true;
    }
    async checkForUpdates() {
      calls.push('checkForUpdates');
    }
  }
  const noop = () => {};
  const imports = {
    '@sharkord/shared': { getErrorMessage: String },
    'bun-sfe-autoupdater': { BunUpdater },
    '../config': { config: { server: { autoupdate: true } } },
    '../logger': { logger: { debug: noop, info: noop, error: noop } },
    '../utils/env': {
      SERVER_VERSION: version,
      IS_PRODUCTION: true,
      IS_DOCKER: isDocker
    }
  };
  const source = readFileSync(
    new URL('../../../apps/server/src/helpers/updater.ts', import.meta.url),
    'utf8'
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  });
  const mod = { exports: {} };
  const load = compileFunction(outputText, ['require', 'module', 'exports', 'setInterval']);
  load(
    (name) => {
      assert.ok(Object.hasOwn(imports, name), `Unexpected import: ${name}`);
      return imports[name];
    },
    mod,
    mod.exports,
    () => { throw new Error('An unverified updater must not start a timer'); }
  );
  return { updater: mod.exports.updater, calls, version };
};

for (const isDocker of [false, true]) {
  test(`server updater is fail-closed in ${isDocker ? 'Docker' : 'standalone production'}`, async () => {
    const { updater, calls, version } = loadUpdater(isDocker);
    assert.equal(updater.canUpdate(), false);
    assert.equal(await updater.getLatestVersion(), version);
    assert.equal(await updater.hasUpdates(), false);
    await updater.update();
    updater.stop();
    assert.deepEqual(calls, [['constructor', {
      repoOwner: 'CuriousDeveloperuwu',
      repoName: 'vibekord',
      currentVersion: version
    }]]);
  });
}
