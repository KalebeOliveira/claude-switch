#!/usr/bin/env node
import { spawn } from 'node:child_process';
import {
  DEFAULT_SHARED,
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
} from './profiles.js';

/**
 * @typedef {import('./profiles.js').Paths} Paths
 * @typedef {import('./profiles.js').Profile} Profile
 * @typedef {import('./profiles.js').LinkResult} LinkResult
 */

const HELP = `claude-switch — switch between Claude Code accounts

Each profile is an isolated Claude Code config directory (CLAUDE_CONFIG_DIR) with its
own login, settings and session history. "default" is Claude Code's own ~/.claude.

Usage:
  claude-switch add <name> [--dir <path>] [--share <items>]
  claude-switch list
  claude-switch run <name> [claude args...]
  claude-switch link <name> <item...>
  claude-switch env <name>
  claude-switch aliases
  claude-switch current
  claude-switch remove <name> [--purge]

Commands:
  add       Create a profile. Log in on its first run.
  list      Show profiles and the account logged in on each.
  run       Start Claude Code under a profile. Extra arguments go to claude.
  link      Symlink items from ~/.claude into a profile (never overwrites).
  env       Print a shell line selecting the profile: eval "$(claude-switch env work)"
  aliases   Print "claude-<name>" aliases: eval "$(claude-switch aliases)"
  current   Show the profile selected by the current shell.
  remove    Forget a profile. --purge also deletes its directory.

Options:
  --share <items>   Comma-separated items to symlink from ~/.claude.
                    "defaults" means: ${DEFAULT_SHARED.join(', ')}
  --dir <path>      Use this directory instead of ~/.claude-switch/profiles/<name>.

Environment:
  CLAUDE_SWITCH_HOME   Where profiles are kept (default: ~/.claude-switch)
  CLAUDE_SWITCH_BIN    Claude Code executable (default: claude)
`;

/**
 * @param {string[]} args
 * @param {string} flag
 * @returns {string | undefined}
 */
function takeOption(args, flag) {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new UsageError(`Option ${flag} needs a value.`);
  }
  args.splice(index, 2);
  return value;
}

/**
 * @param {string[]} args
 * @param {string} flag
 */
function takeFlag(args, flag) {
  const index = args.indexOf(flag);
  if (index === -1) return false;
  args.splice(index, 1);
  return true;
}

/**
 * @param {string[]} args
 * @param {string} command
 */
function requireName(args, command) {
  const name = args.shift();
  if (!name) throw new UsageError(`Missing profile name. Usage: claude-switch ${command} <name>`);
  return name;
}

/** @param {string[]} args */
function rejectExtra(args) {
  if (args.length > 0) throw new UsageError(`Unexpected argument: ${args[0]}`);
}

/**
 * @param {Paths} paths
 * @param {Profile} profile
 */
function describeAccount(paths, profile) {
  const account = accountOf(paths, profile);
  if (!account) return 'not logged in';
  return account.organization ? `${account.email} (${account.organization})` : account.email;
}

/** @type {Record<LinkResult['status'], string>} */
const LINK_MESSAGES = {
  linked: 'linked',
  'already-linked': 'already linked',
  exists: 'skipped, already exists in the profile',
  'missing-source': 'skipped, not found in ~/.claude',
};

/** @param {LinkResult[]} results */
function reportLinks(results) {
  for (const result of results) console.log(`  ${result.item}: ${LINK_MESSAGES[result.status]}`);
}

/**
 * @param {Profile} profile
 * @param {string[]} args
 * @returns {Promise<number>}
 */
function runClaude(profile, args) {
  const binary = process.env.CLAUDE_SWITCH_BIN || 'claude';
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: 'inherit', env: envFor(profile) });
    // Ctrl+C reaches the child through the terminal; this process only waits for it.
    const ignore = () => {};
    process.on('SIGINT', ignore);
    const forward = () => child.kill('SIGTERM');
    process.on('SIGTERM', forward);
    child.on('error', (error) => {
      reject(
        /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT'
          ? new Error(`Could not find "${binary}" in PATH. Install Claude Code or set CLAUDE_SWITCH_BIN.`)
          : error,
      );
    });
    child.on('exit', (code, signal) => {
      process.off('SIGINT', ignore);
      process.off('SIGTERM', forward);
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}

/**
 * @param {string[]} argv
 * @returns {Promise<number>}
 */
async function main(argv) {
  const paths = resolvePaths();
  const [command, ...args] = argv;

  switch (command) {
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      process.stdout.write(HELP);
      return 0;

    case 'add': {
      const dir = takeOption(args, '--dir');
      const share = takeOption(args, '--share');
      const name = requireName(args, 'add');
      rejectExtra(args);
      const profile = addProfile(paths, name, dir);
      console.log(`Created profile "${profile.name}" at ${profile.dir}`);
      if (share) reportLinks(linkShared(paths, profile, parseShareList(share)));
      console.log(`Log in with: claude-switch run ${profile.name}`);
      return 0;
    }

    case 'list':
    case 'ls': {
      rejectExtra(args);
      const profiles = listProfiles(paths);
      const active = currentProfile(paths);
      const width = Math.max(...profiles.map((profile) => profile.name.length));
      for (const profile of profiles) {
        const marker = profile.name === active?.name ? '*' : ' ';
        console.log(
          `${marker} ${profile.name.padEnd(width)}  ${describeAccount(paths, profile)}  ${profile.dir}`,
        );
      }
      return 0;
    }

    case 'run': {
      const name = requireName(args, 'run');
      const passthrough = args[0] === '--' ? args.slice(1) : args;
      return runClaude(getProfile(paths, name), passthrough);
    }

    case 'link': {
      const name = requireName(args, 'link');
      if (args.length === 0) {
        throw new UsageError('Missing items. Usage: claude-switch link <name> <item...>');
      }
      reportLinks(linkShared(paths, getProfile(paths, name), parseShareList(args.join(','))));
      return 0;
    }

    case 'env': {
      const name = requireName(args, 'env');
      rejectExtra(args);
      console.log(exportLine(getProfile(paths, name)));
      return 0;
    }

    case 'aliases': {
      rejectExtra(args);
      for (const line of aliasLines(listProfiles(paths))) console.log(line);
      return 0;
    }

    case 'current': {
      rejectExtra(args);
      const profile = currentProfile(paths);
      if (!profile) {
        console.log(`CLAUDE_CONFIG_DIR=${process.env.CLAUDE_CONFIG_DIR} (not a registered profile)`);
        return 1;
      }
      console.log(`${profile.name}  ${describeAccount(paths, profile)}`);
      return 0;
    }

    case 'remove':
    case 'rm': {
      const purge = takeFlag(args, '--purge');
      const name = requireName(args, 'remove');
      rejectExtra(args);
      const profile = removeProfile(paths, name, purge);
      console.log(
        purge
          ? `Removed profile "${profile.name}" and deleted ${profile.dir}`
          : `Removed profile "${profile.name}". Its directory was kept: ${profile.dir}`,
      );
      return 0;
    }

    default:
      throw new UsageError(`Unknown command "${command}". Run "claude-switch help".`);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(`claude-switch: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  },
);
