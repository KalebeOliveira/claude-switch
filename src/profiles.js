import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * @typedef {object} Paths
 * @property {string} home User home directory.
 * @property {string} toolHome Where claude-switch keeps its registry and the profiles it creates.
 * @property {string} registry
 * @property {string} profilesDir
 * @property {string} defaultConfigDir Claude Code's own default config directory (~/.claude).
 *
 * @typedef {object} Profile
 * @property {string} name
 * @property {string} dir
 * @property {boolean} isDefault
 *
 * @typedef {object} Account
 * @property {string} email
 * @property {string} [organization]
 *
 * @typedef {'linked' | 'already-linked' | 'exists' | 'missing-source'} LinkStatus
 *
 * @typedef {object} LinkResult
 * @property {string} item
 * @property {LinkStatus} status
 *
 * @typedef {{ profiles: Record<string, { dir: string }> }} Registry
 */

export const DEFAULT_PROFILE = 'default';

/** Items of the default config directory that are safe to share between accounts. */
export const DEFAULT_SHARED = ['CLAUDE.md', 'skills', 'agents', 'commands'];

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/i;

export class UsageError extends Error {}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string} [home]
 * @returns {Paths}
 */
export function resolvePaths(env = process.env, home = os.homedir()) {
  const toolHome = env.CLAUDE_SWITCH_HOME
    ? path.resolve(env.CLAUDE_SWITCH_HOME)
    : path.join(home, '.claude-switch');
  return {
    home,
    toolHome,
    registry: path.join(toolHome, 'profiles.json'),
    profilesDir: path.join(toolHome, 'profiles'),
    defaultConfigDir: path.join(home, '.claude'),
  };
}

/**
 * @param {Paths} paths
 * @returns {Registry}
 */
function loadRegistry(paths) {
  let raw;
  try {
    raw = fs.readFileSync(paths.registry, 'utf8');
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return { profiles: {} };
    throw error;
  }
  try {
    const parsed = /** @type {Partial<Registry>} */ (JSON.parse(raw));
    return { profiles: parsed.profiles ?? {} };
  } catch {
    throw new Error(`Registry file is not valid JSON: ${paths.registry}`);
  }
}

/**
 * @param {Paths} paths
 * @param {Registry} registry
 */
function saveRegistry(paths, registry) {
  fs.mkdirSync(paths.toolHome, { recursive: true });
  const tmp = `${paths.registry}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(registry, null, 2)}\n`);
  fs.renameSync(tmp, paths.registry);
}

/**
 * @param {Paths} paths
 * @returns {Profile}
 */
function defaultProfile(paths) {
  return { name: DEFAULT_PROFILE, dir: paths.defaultConfigDir, isDefault: true };
}

/** @param {string} name */
export function validateName(name) {
  if (!NAME_PATTERN.test(name)) {
    throw new UsageError(
      `Invalid profile name "${name}". Use letters, digits, "-" and "_", starting with a letter or digit.`,
    );
  }
  if (name === DEFAULT_PROFILE) {
    throw new UsageError(`"${DEFAULT_PROFILE}" is reserved for Claude Code's own ~/.claude directory.`);
  }
}

/**
 * @param {Paths} paths
 * @returns {Profile[]}
 */
export function listProfiles(paths) {
  const registry = loadRegistry(paths);
  const named = Object.entries(registry.profiles)
    .map(([name, entry]) => ({ name, dir: entry.dir, isDefault: false }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [defaultProfile(paths), ...named];
}

/**
 * @param {Paths} paths
 * @param {string} name
 * @returns {Profile}
 */
export function getProfile(paths, name) {
  const profile = listProfiles(paths).find((candidate) => candidate.name === name);
  if (!profile) {
    throw new UsageError(`Unknown profile "${name}". Run "claude-switch list" to see the available ones.`);
  }
  return profile;
}

/**
 * @param {Paths} paths
 * @param {string} name
 * @param {string} [dir]
 * @returns {Profile}
 */
export function addProfile(paths, name, dir) {
  validateName(name);
  const registry = loadRegistry(paths);
  if (registry.profiles[name]) {
    throw new UsageError(`Profile "${name}" already exists.`);
  }
  const target = dir ? path.resolve(dir) : path.join(paths.profilesDir, name);
  if (target === paths.defaultConfigDir) {
    throw new UsageError(`${target} already belongs to the "${DEFAULT_PROFILE}" profile.`);
  }
  const owner = Object.entries(registry.profiles).find(([, entry]) => entry.dir === target);
  if (owner) {
    throw new UsageError(`${target} is already used by profile "${owner[0]}".`);
  }
  fs.mkdirSync(target, { recursive: true });
  registry.profiles[name] = { dir: target };
  saveRegistry(paths, registry);
  return { name, dir: target, isDefault: false };
}

/**
 * @param {Paths} paths
 * @param {string} name
 * @param {boolean} purge Also delete the profile directory.
 * @returns {Profile}
 */
export function removeProfile(paths, name, purge) {
  const profile = getProfile(paths, name);
  if (profile.isDefault) {
    throw new UsageError(`The "${DEFAULT_PROFILE}" profile cannot be removed.`);
  }
  const registry = loadRegistry(paths);
  delete registry.profiles[name];
  saveRegistry(paths, registry);
  if (purge) {
    fs.rmSync(profile.dir, { recursive: true, force: true });
  }
  return profile;
}

/**
 * Reads the account Claude Code recorded for a profile. With CLAUDE_CONFIG_DIR set,
 * Claude Code keeps `.claude.json` inside that directory; without it, in the home directory.
 *
 * @param {Paths} paths
 * @param {Profile} profile
 * @returns {Account | null}
 */
export function accountOf(paths, profile) {
  const file = profile.isDefault
    ? path.join(paths.home, '.claude.json')
    : path.join(profile.dir, '.claude.json');
  try {
    const account = JSON.parse(fs.readFileSync(file, 'utf8')).oauthAccount;
    if (typeof account?.emailAddress !== 'string') return null;
    return { email: account.emailAddress, organization: account.organizationName };
  } catch {
    return null;
  }
}

/**
 * Symlinks items from the default config directory into a profile, never overwriting.
 *
 * @param {Paths} paths
 * @param {Profile} profile
 * @param {string[]} items
 * @returns {LinkResult[]}
 */
export function linkShared(paths, profile, items) {
  if (profile.isDefault) {
    throw new UsageError(`The "${DEFAULT_PROFILE}" profile is the source of shared items.`);
  }
  return items.map((item) => {
    if (!item || item !== path.basename(item) || item === '.' || item === '..') {
      throw new UsageError(`Invalid item "${item}". Use a top-level name inside ${paths.defaultConfigDir}.`);
    }
    const source = path.join(paths.defaultConfigDir, item);
    const target = path.join(profile.dir, item);
    if (!fs.existsSync(source)) return { item, status: 'missing-source' };

    const existing = fs.lstatSync(target, { throwIfNoEntry: false });
    if (existing) {
      const sameLink = existing.isSymbolicLink() && fs.readlinkSync(target) === source;
      return { item, status: sameLink ? 'already-linked' : 'exists' };
    }
    fs.symlinkSync(source, target);
    return { item, status: 'linked' };
  });
}

/**
 * Expands a comma-separated list, where "defaults" stands for DEFAULT_SHARED.
 *
 * @param {string} value
 * @returns {string[]}
 */
export function parseShareList(value) {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .flatMap((item) => (item === 'defaults' ? DEFAULT_SHARED : [item]));
  return [...new Set(items)];
}

/**
 * The profile selected by the current environment.
 *
 * @param {Paths} paths
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Profile | null}
 */
export function currentProfile(paths, env = process.env) {
  const configured = env.CLAUDE_CONFIG_DIR;
  if (!configured) return defaultProfile(paths);
  const resolved = path.resolve(configured);
  return listProfiles(paths).find((profile) => profile.dir === resolved) ?? null;
}

/**
 * Environment for launching Claude Code under a profile. The default profile must run
 * with CLAUDE_CONFIG_DIR unset: setting it to ~/.claude changes where state is read from.
 *
 * @param {Profile} profile
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {NodeJS.ProcessEnv}
 */
export function envFor(profile, env = process.env) {
  const next = { ...env };
  if (profile.isDefault) delete next.CLAUDE_CONFIG_DIR;
  else next.CLAUDE_CONFIG_DIR = profile.dir;
  return next;
}

/** @param {string} value */
export function shellQuote(value) {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** @param {Profile} profile */
export function exportLine(profile) {
  return profile.isDefault
    ? 'unset CLAUDE_CONFIG_DIR'
    : `export CLAUDE_CONFIG_DIR=${shellQuote(profile.dir)}`;
}

/**
 * @param {Profile[]} profiles
 * @returns {string[]}
 */
export function aliasLines(profiles) {
  return profiles
    .filter((profile) => !profile.isDefault)
    .map((profile) => {
      const command = `CLAUDE_CONFIG_DIR=${shellQuote(profile.dir)} claude`;
      return `alias claude-${profile.name}=${shellQuote(command)}`;
    });
}
