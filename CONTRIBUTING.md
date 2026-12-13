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

For [Herdr Gallery](https://herdr.dev/gallery/) discovery, add the `herdr-layout` topic to the public repository. Keep the upstream `cloned_from.version` values when tagging this project.

[CI](.github/workflows/ci.yml) runs syntax checks and tests on Ubuntu for pull requests and pushes to `main`. Changes limited to READMEs, this guide, `docs/`, or issue templates skip CI. A manual run also tests desktop integration on Windows and uploads a tested ZIP for one day without publishing.

To test a package locally, add new runtime files to Git and use `zip` and `unzip` with these commands.

```sh
version=v1.2.3-rc.1
node scripts/package.mjs "$version"
node tests/run.mjs --package "dist/herdr-git-workspace-$version.zip"
```

Label PRs before merging to [group release notes](.github/release.yml). Use `skip-changelog` to omit a PR. Review the archive, previews, and licenses. From a tested commit, replace the example version below. **Pushing the tag publishes a release.**

```sh
version=v1.2.3
git tag -a "$version" -m "Herdr-Git-Workspace $version"
git push origin "$version"
```

The [release workflow](.github/workflows/release.yml) builds and tests the tagged ZIP, verifies its SHA-256 checksum, and publishes both files with GitHub-generated notes. If the release tag is already visible when CI checks `main`, only the release workflow runs the tests. Use `vMAJOR.MINOR.PATCH` for stable releases. A tag such as `v1.2.3-rc.1` creates a prerelease and keeps the current Latest release. Only the publishing job needs `contents: write`.
