import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PROFILE = 'default';

/** Items of the default config directory that are safe to share between accounts. */
export const DEFAULT_SHARED = ['CLAUDE.md', 'skills', 'agents', 'commands'];

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/i;

export class UsageError extends Error {}

export interface Paths {
  /** User home directory. */
  home: string;
  /** Where claude-switch keeps its registry and the profiles it creates. */
  toolHome: string;
  registry: string;
  profilesDir: string;
  /** Claude Code's own default config directory (~/.claude). */
  defaultConfigDir: string;
}

export interface Profile {
  name: string;
  dir: string;
  isDefault: boolean;
}

export interface Account {
  email?: string;
  organization?: string;
}

export type LinkStatus = 'linked' | 'already-linked' | 'exists' | 'missing-source';

export interface LinkResult {
  item: string;
  status: LinkStatus;
}

interface Registry {
  profiles: Record<string, { dir: string }>;
}

export function resolvePaths(
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): Paths {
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

function loadRegistry(paths: Paths): Registry {
  let raw: string;
  try {
    raw = fs.readFileSync(paths.registry, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { profiles: {} };
    throw error;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Registry>;
    return { profiles: parsed.profiles ?? {} };
  } catch {
    throw new Error(`Registry file is not valid JSON: ${paths.registry}`);
  }
}

function saveRegistry(paths: Paths, registry: Registry): void {
  fs.mkdirSync(paths.toolHome, { recursive: true });
  const tmp = `${paths.registry}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(registry, null, 2)}\n`);
  fs.renameSync(tmp, paths.registry);
}

function defaultProfile(paths: Paths): Profile {
  return { name: DEFAULT_PROFILE, dir: paths.defaultConfigDir, isDefault: true };
}

export function validateName(name: string): void {
  if (!NAME_PATTERN.test(name)) {
    throw new UsageError(
      `Invalid profile name "${name}". Use letters, digits, "-" and "_", starting with a letter or digit.`,
    );
  }
  if (name === DEFAULT_PROFILE) {
    throw new UsageError(`"${DEFAULT_PROFILE}" is reserved for Claude Code's own ~/.claude directory.`);
  }
}

export function listProfiles(paths: Paths): Profile[] {
  const registry = loadRegistry(paths);
  const named = Object.entries(registry.profiles)
    .map(([name, entry]) => ({ name, dir: entry.dir, isDefault: false }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [defaultProfile(paths), ...named];
}

export function getProfile(paths: Paths, name: string): Profile {
  const profile = listProfiles(paths).find((candidate) => candidate.name === name);
  if (!profile) {
    throw new UsageError(`Unknown profile "${name}". Run "claude-switch list" to see the available ones.`);
  }
  return profile;
}

export function addProfile(paths: Paths, name: string, dir?: string): Profile {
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

export function removeProfile(paths: Paths, name: string, purge: boolean): Profile {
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
 */
export function accountOf(paths: Paths, profile: Profile): Account | null {
  const file = profile.isDefault
    ? path.join(paths.home, '.claude.json')
    : path.join(profile.dir, '.claude.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      oauthAccount?: { emailAddress?: string; organizationName?: string };
    };
    const account = parsed.oauthAccount;
    if (!account?.emailAddress) return null;
    return { email: account.emailAddress, organization: account.organizationName };
  } catch {
    return null;
  }
}

/** Symlinks items from the default config directory into a profile, never overwriting. */
export function linkShared(paths: Paths, profile: Profile, items: string[]): LinkResult[] {
  if (profile.isDefault) {
    throw new UsageError(`The "${DEFAULT_PROFILE}" profile is the source of shared items.`);
  }
  return items.map((item) => {
    if (!item || item !== path.basename(item) || item === '.' || item === '..') {
      throw new UsageError(`Invalid item "${item}". Use a top-level name inside ${paths.defaultConfigDir}.`);
    }
    const source = path.join(paths.defaultConfigDir, item);
    const target = path.join(profile.dir, item);
    if (!fs.existsSync(source)) return { item, status: 'missing-source' as const };

    const existing = fs.lstatSync(target, { throwIfNoEntry: false });
    if (existing) {
      const sameLink = existing.isSymbolicLink() && fs.readlinkSync(target) === source;
      return { item, status: sameLink ? ('already-linked' as const) : ('exists' as const) };
    }
    fs.symlinkSync(source, target);
    return { item, status: 'linked' as const };
  });
}

/** Expands a comma-separated list, where "defaults" stands for DEFAULT_SHARED. */
export function parseShareList(value: string): string[] {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .flatMap((item) => (item === 'defaults' ? DEFAULT_SHARED : [item]));
  return [...new Set(items)];
}

/** The profile selected by the current environment. */
export function currentProfile(paths: Paths, env: NodeJS.ProcessEnv = process.env): Profile | null {
  const configured = env.CLAUDE_CONFIG_DIR;
  if (!configured) return defaultProfile(paths);
  const resolved = path.resolve(configured);
  return listProfiles(paths).find((profile) => profile.dir === resolved) ?? null;
}

/**
 * Environment for launching Claude Code under a profile. The default profile must run
 * with CLAUDE_CONFIG_DIR unset: setting it to ~/.claude changes where state is read from.
 */
export function envFor(profile: Profile, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const next = { ...env };
  if (profile.isDefault) delete next.CLAUDE_CONFIG_DIR;
  else next.CLAUDE_CONFIG_DIR = profile.dir;
  return next;
}

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function exportLine(profile: Profile): string {
  return profile.isDefault
    ? 'unset CLAUDE_CONFIG_DIR'
    : `export CLAUDE_CONFIG_DIR=${shellQuote(profile.dir)}`;
}

export function aliasLines(profiles: Profile[]): string[] {
  return profiles
    .filter((profile) => !profile.isDefault)
    .map((profile) => {
      const command = `CLAUDE_CONFIG_DIR=${shellQuote(profile.dir)} claude`;
      return `alias claude-${profile.name}=${shellQuote(command)}`;
    });
}
