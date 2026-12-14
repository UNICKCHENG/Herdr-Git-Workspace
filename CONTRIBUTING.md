# Contributing to Herdr-Git-Workspace

Start a branch from `main`. Use Git and Node.js 22+ for development. The tests require no npm dependencies.

## Tests

```sh
node tests/run.mjs
node tests/run.mjs --only first-paint
node tests/run.mjs --native
```

The suite uses temporary repositories and an isolated app directory. Pass a test filename without `.mjs` to `--only`. Use `--native` in a graphical session with `herdr-app` installed to check all four mods. To compare your everyday installation with this checkout without writing any files, run `node scripts/install.mjs --check`.

For UI changes, test **Herdr-Git-Workspace** in both themes, resize the sidebar, and switch spaces. Check fast local operations and slow SSH responses. Keep the [recipe](RECIPE.md) and the previews in the [English](README.md#workspace-preview) and [Chinese](README.zh-CN.md#工作区预览) READMEs in sync. Use fictional data and link each image in `docs/thumbnails/` to its full-size counterpart in `docs/screenshots/`.

## Pull requests

Explain the user-visible change, how you tested it, and any upgrade steps. Include the Herdr version and operating system for UI issues. Remove credentials and private project details from examples and logs. Keep the [English](README.md) and [Chinese](README.zh-CN.md) READMEs in sync. Document any new file, command, or network access in [INSTALL.md](INSTALL.md).

## Releases

For [Herdr Gallery](https://herdr.dev/gallery/) discovery, keep the `herdr-layout` topic on the public repository.

Set `version` in `herdr-plugin.toml` without the leading `v`. Keep upstream `cloned_from.version` values and historical migration thresholds unchanged. Use `<tag>` or a clearly labeled example in documentation.

[CI](.github/workflows/ci.yml) runs syntax checks and tests on Ubuntu for pull requests and pushes to `main`. Changes limited to READMEs, this guide, `AGENTS.md`, `docs/`, or issue and PR templates skip CI. Only releases and manual runs build and test a ZIP. A manual run also tests desktop integration on Windows and uploads the ZIP for one day without publishing.

Add new runtime files to Git. With `zip` and `unzip` installed, build and test the package from the repository root. The first line reads `version` from the plugin manifest and adds the `v` prefix (for example, `1.2.3` becomes `v1.2.3`).

```sh
tag=$(awk -F '"' '/^version = / { print "v" $2; exit }' herdr-plugin.toml)
node scripts/package.mjs "$tag" &&
  node tests/run.mjs --package "dist/herdr-git-workspace-$tag.zip"
```

GitHub [groups merged PRs by label](.github/release.yml). Use `skip-changelog` to omit a PR from that list. For direct commits, CI takes up to 12 highlights from `feat`, `fix`, `perf` and `revert` subjects since the last stable tag. It skips merges and standard squash titles ending in `(#123)`. Use a descriptive subject such as `fix(files): preserve drafts after a failed save`.

Review the archive, previews, and licenses. Commit the tested changes on `main`. The following commands read the tag from the committed manifest and push it with `main`. **Pushing the tag publishes a release.**

```sh
tag=$(git show HEAD:herdr-plugin.toml | awk -F '"' '/^version = / { print "v" $2; exit }')
git tag -a "$tag" -m "Herdr-Git-Workspace $tag" &&
  git push --atomic origin main "refs/tags/$tag"
```

The [release workflow](.github/workflows/release.yml) checks that the tag matches the manifest, tests the ZIP, verifies its SHA-256 checksum and publishes both files with highlights, version-specific installation instructions and GitHub-generated notes. If the release tag is already visible when CI checks `main`, only the release workflow runs the tests. Use `vMAJOR.MINOR.PATCH` for stable releases. A tag such as `v1.2.3-rc.1` creates a prerelease and keeps the current Latest release. Only the publishing job needs `contents: write`.
