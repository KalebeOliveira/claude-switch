# Contributing to claude-switch

Thanks for helping. Bug reports, ideas, docs fixes and pull requests are all welcome.

## Before you start

- For a bug, open an issue with the steps to reproduce it.
- For a new feature or a larger change, open an issue first so we can agree on the
  approach before you write the code.
- Small fixes (typos, docs, obvious bugs) can go straight to a pull request.

## Setting up

Requires Node.js 20 or later.

```bash
git clone git@github.com:<your-user>/claude-switch.git
cd claude-switch
npm install         # development dependencies only
npm link            # use your local copy as `claude-switch` and `ccs`
```

The code is plain JavaScript (ES modules) with JSDoc types. There is no build step.

## Checks

Run both before opening a pull request. CI runs them on Node 20, 22 and 24.

```bash
npm test            # node --test
npm run typecheck   # tsc over the JSDoc types
```

Add or update tests in `test/` for any change in behaviour.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Keep the change focused on one thing.
3. Use [Conventional Commits](https://www.conventionalcommits.org/) for the title,
   for example `feat: add ccs rename` or `fix: keep symlinks on remove`.
4. Update the README if you add or change a command or flag.
5. Open the pull request and fill in the template.

`main` is protected: every change goes through a pull request, needs CI to pass and a
review from a maintainer, and is squash-merged.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). By taking part you
agree to follow it.
