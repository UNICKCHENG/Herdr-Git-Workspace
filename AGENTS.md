# Herdr-Git-Workspace

- The layout lives in `layouts/` and the four JavaScript mods in `mods/`. Keep layout IDs and mod paths prefixed with `herdr-git-workspace`.
- For UI changes, check the Herdr App guide in the active App directory (default `~/.config/herdr-app/AGENTS.md`). Keep remote I/O asynchronous. Keep SSH files and truncated previews read-only.
- Use Git and Node.js 22+. Run `node tests/run.mjs` before committing. For UI changes, also run `node tests/run.mjs --native` when Herdr App is available.
- Keep `README.md` and `README.zh-CN.md` in sync. Update `RECIPE.md` for behavior changes and `INSTALL.md` for new permissions or dependencies. Use fictional data in examples and screenshots.
- For releases, update `version` in `herdr-plugin.toml` and follow [CONTRIBUTING.md](CONTRIBUTING.md#releases). Keep release numbers out of reusable instructions.
