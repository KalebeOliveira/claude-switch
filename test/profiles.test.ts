import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import {
  UsageError,
  accountOf,
  addProfile,
  aliasLines,
  currentProfile,
  envFor,
  exportLine,
  getProfile,
  linkShared,
  listProfiles,
  parseShareList,
  removeProfile,
  resolvePaths,
  shellQuote,
  type Paths,
} from '../src/profiles.js';

let paths: Paths;

beforeEach(() => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-switch-'));
  paths = resolvePaths({}, home);
  fs.mkdirSync(paths.defaultConfigDir);
});

describe('profiles', () => {
  it('always lists the default profile first', () => {
    assert.deepEqual(listProfiles(paths), [
      { name: 'default', dir: paths.defaultConfigDir, isDefault: true },
    ]);
  });

  it('adds a profile, creates its directory and persists it', () => {
    const profile = addProfile(paths, 'work');
    assert.equal(profile.dir, path.join(paths.profilesDir, 'work'));
    assert.ok(fs.statSync(profile.dir).isDirectory());
    assert.deepEqual(
      listProfiles(paths).map((entry) => entry.name),
      ['default', 'work'],
    );
  });

  it('accepts a custom directory', () => {
    const dir = path.join(paths.home, 'elsewhere');
    assert.equal(addProfile(paths, 'work', dir).dir, dir);
  });

  it('rejects invalid, reserved and duplicate names', () => {
    assert.throws(() => addProfile(paths, '../evil'), UsageError);
    assert.throws(() => addProfile(paths, 'default'), UsageError);
    addProfile(paths, 'work');
    assert.throws(() => addProfile(paths, 'work'), UsageError);
  });

  it('rejects a directory already owned by another profile', () => {
    assert.throws(() => addProfile(paths, 'work', paths.defaultConfigDir), UsageError);
    const dir = path.join(paths.home, 'shared');
    addProfile(paths, 'one', dir);
    assert.throws(() => addProfile(paths, 'two', dir), UsageError);
  });

  it('fails clearly for unknown profiles and a corrupt registry', () => {
    assert.throws(() => getProfile(paths, 'nope'), UsageError);
    fs.mkdirSync(paths.toolHome, { recursive: true });
    fs.writeFileSync(paths.registry, '{not json');
    assert.throws(() => listProfiles(paths), /not valid JSON/);
  });

  it('keeps the directory on remove unless purge is requested', () => {
    const kept = addProfile(paths, 'kept');
    removeProfile(paths, 'kept', false);
    assert.ok(fs.existsSync(kept.dir));

    const purged = addProfile(paths, 'purged');
    removeProfile(paths, 'purged', true);
    assert.ok(!fs.existsSync(purged.dir));
    assert.throws(() => removeProfile(paths, 'default', true), UsageError);
    assert.ok(fs.existsSync(paths.defaultConfigDir));
  });
});

describe('accounts', () => {
  const state = { oauthAccount: { emailAddress: 'a@example.com', organizationName: 'Acme' } };

  it('reads the default account from the home directory', () => {
    const [profile] = listProfiles(paths);
    assert.equal(accountOf(paths, profile!), null);
    fs.writeFileSync(path.join(paths.home, '.claude.json'), JSON.stringify(state));
    assert.deepEqual(accountOf(paths, profile!), { email: 'a@example.com', organization: 'Acme' });
  });

  it('reads a named profile account from its own directory', () => {
    const profile = addProfile(paths, 'work');
    assert.equal(accountOf(paths, profile), null);
    fs.writeFileSync(path.join(profile.dir, '.claude.json'), JSON.stringify(state));
    assert.equal(accountOf(paths, profile)?.email, 'a@example.com');
  });
});

describe('shared items', () => {
  it('symlinks existing items and never overwrites', () => {
    fs.writeFileSync(path.join(paths.defaultConfigDir, 'CLAUDE.md'), 'global');
    fs.mkdirSync(path.join(paths.defaultConfigDir, 'skills'));
    const profile = addProfile(paths, 'work');
    fs.writeFileSync(path.join(profile.dir, 'skills'), 'own');

    assert.deepEqual(linkShared(paths, profile, ['CLAUDE.md', 'skills', 'agents']), [
      { item: 'CLAUDE.md', status: 'linked' },
      { item: 'skills', status: 'exists' },
      { item: 'agents', status: 'missing-source' },
    ]);
    assert.equal(fs.readFileSync(path.join(profile.dir, 'CLAUDE.md'), 'utf8'), 'global');
    assert.equal(fs.readFileSync(path.join(profile.dir, 'skills'), 'utf8'), 'own');
    assert.deepEqual(linkShared(paths, profile, ['CLAUDE.md']), [
      { item: 'CLAUDE.md', status: 'already-linked' },
    ]);
  });

  it('rejects paths outside the config directory', () => {
    const profile = addProfile(paths, 'work');
    assert.throws(() => linkShared(paths, profile, ['../secret']), UsageError);
    assert.throws(() => linkShared(paths, profile, ['a/b']), UsageError);
  });

  it('expands "defaults" and removes duplicates', () => {
    assert.deepEqual(parseShareList('defaults, CLAUDE.md,keybindings.json'), [
      'CLAUDE.md',
      'skills',
      'agents',
      'commands',
      'keybindings.json',
    ]);
  });
});

describe('shell integration', () => {
  it('unsets CLAUDE_CONFIG_DIR for the default profile', () => {
    const [profile] = listProfiles(paths);
    assert.equal(envFor(profile!, { CLAUDE_CONFIG_DIR: '/x', KEEP: '1' }).CLAUDE_CONFIG_DIR, undefined);
    assert.equal(exportLine(profile!), 'unset CLAUDE_CONFIG_DIR');
  });

  it('points named profiles at their directory', () => {
    const profile = addProfile(paths, 'work');
    assert.equal(envFor(profile, { KEEP: '1' }).CLAUDE_CONFIG_DIR, profile.dir);
    assert.equal(envFor(profile, { KEEP: '1' }).KEEP, '1');
    assert.equal(exportLine(profile), `export CLAUDE_CONFIG_DIR='${profile.dir}'`);
  });

  it('detects the profile selected by the environment', () => {
    const profile = addProfile(paths, 'work');
    assert.equal(currentProfile(paths, {})?.name, 'default');
    assert.equal(currentProfile(paths, { CLAUDE_CONFIG_DIR: profile.dir })?.name, 'work');
    assert.equal(currentProfile(paths, { CLAUDE_CONFIG_DIR: '/unknown' }), null);
  });

  it('prints one alias per named profile, safely quoted', () => {
    assert.equal(shellQuote("it's"), `'it'\\''s'`);
    const profile = addProfile(paths, 'work', path.join(paths.home, "o'dir"));
    const [line, ...rest] = aliasLines(listProfiles(paths));
    assert.equal(rest.length, 0);
    assert.equal(line, `alias claude-work=${shellQuote(`CLAUDE_CONFIG_DIR=${shellQuote(profile.dir)} claude`)}`);
  });
});
