# claude-switch

A CLI to switch between multiple Claude Code accounts.

Claude Code has no built-in profile switching. The documented approach is the
`CLAUDE_CONFIG_DIR` environment variable: each config directory has its own login,
settings and session history, and on macOS each directory uses a separate Keychain entry.
`claude-switch` manages those directories for you.

Reference: [Log in with multiple accounts](https://code.claude.com/docs/en/authentication).

## Install

Requires Node.js 20 or later and Claude Code.

```bash
npm install -g github:KalebeOliveira/claude-switch
```

This installs the `claude-switch` and `ccs` (shortcut) commands. There is no build step
and there are no runtime dependencies.

To try it without installing:

```bash
npx github:KalebeOliveira/claude-switch list
```

To update, run the same `npm install -g` again. To uninstall:
`npm uninstall -g claude-switch`.

## Quick start

```bash
# create the profile and share CLAUDE.md, skills, agents and commands from ~/.claude
ccs add work --share defaults

# first run: log in with the second account
ccs run work

# check which account each profile uses
ccs list
```

```
* default  you@personal.com (Personal)  /Users/you/.claude
  work     you@company.com (Company)    /Users/you/.claude-switch/profiles/work
```

The `default` profile is the `~/.claude` directory Claude Code already uses. It keeps
working with the plain `claude` command and is never modified.

## Commands

| Command | What it does |
| --- | --- |
| `ccs add <name> [--dir <path>] [--share <items>]` | Creates a profile. |
| `ccs list` | Lists profiles and the account logged in on each. `*` marks the current shell's profile. |
| `ccs run <name> [args...]` | Starts Claude Code under the profile. Extra arguments go to `claude`. |
| `ccs link <name> <item...>` | Symlinks items from `~/.claude` into the profile. |
| `ccs env <name>` | Prints the shell line that selects the profile. |
| `ccs aliases` | Prints `claude-<name>` aliases for every profile. |
| `ccs current` | Shows the profile selected by the current shell. |
| `ccs remove <name> [--purge]` | Forgets the profile. `--purge` also deletes its directory. |

### Shell aliases

To get `claude-work`, `claude-personal` and so on in every terminal, add this to your
`~/.zshrc` or `~/.bashrc`:

```bash
eval "$(claude-switch aliases)"
```

### Switch the current shell's profile

```bash
eval "$(ccs env work)"      # from here on, `claude` uses the work profile
eval "$(ccs env default)"   # back to ~/.claude
```

## Sharing configuration

A new profile starts empty: no global `CLAUDE.md`, skills, agents or commands.
Use `--share` or `ccs link` to symlink them from `~/.claude`:

```bash
ccs link work CLAUDE.md skills keybindings.json
ccs link work defaults        # CLAUDE.md, skills, agents, commands
```

`link` never overwrites: an item that already exists in the profile is skipped.

Avoid sharing `settings.json` if the accounts need different permissions, hooks or MCP
servers. Hooks with a hardcoded `~/.claude/...` path keep pointing at the `default`
profile's directory.

## Limitations

- The desktop app and cloud sessions do not read `CLAUDE_CONFIG_DIR`. This only applies
  to Claude Code in the terminal.
- `ccs remove --purge` deletes the directory but not the credential. Run `/logout` inside
  the profile before removing it to revoke the login.
- A Console login without an API key is stored outside the config directory, so it is
  not isolated per profile.

## Development

The code is plain JavaScript (ES modules) with JSDoc types, so it runs straight from the
repository with no compilation.

```bash
git clone git@github.com:KalebeOliveira/claude-switch.git
cd claude-switch
npm install         # development dependencies only
npm link            # use your local copy as `claude-switch` and `ccs`
npm test            # run the tests
npm run typecheck   # check the JSDoc types with TypeScript
```

Useful variables: `CLAUDE_SWITCH_HOME` (where profiles are kept, default
`~/.claude-switch`) and `CLAUDE_SWITCH_BIN` (the Claude Code executable, default `claude`).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started, and
report security problems as described in [SECURITY.md](SECURITY.md).

## License

MIT
