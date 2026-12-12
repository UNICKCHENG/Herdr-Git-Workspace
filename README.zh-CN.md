# Herdr Git Workspace

[English](README.md) · **简体中文**

[安装与升级](INSTALL.md) · [效果图](docs/GALLERY.md) · [布局配方](RECIPE.md) · [参与贡献](CONTRIBUTING.md)

在 Herdr App 终端旁浏览文件、暂存和提交更改、查看 Git 历史、PR 与 Issues。右栏跟随当前工作目录和主题，支持本机与已连接的 SSH 工作区。

[![按项目分组的 PR 与 CI 状态](preview.png)](docs/GALLERY.md)

预览使用虚构数据绘制。点击图片查看 8 个完整窗口场景。

## 快速开始

1. 启动一次 Herdr App，确认仓库所在机器已安装 Git。当前验证版本为 macOS 上的 Herdr App 0.1.21。
2. 在 GitHub Releases 下载版本 ZIP 和 SHA-256 校验文件，或直接打开源码目录。
3. 依照 [安装指南](INSTALL.md) 让 Agent 读取配方，或手动复制布局与四个 mod。检查通过后在设置中选择 **Herdr-Git**。命令行仍使用 `git-files`。

本项目按 [Herdr Gallery](https://herdr.dev/gallery/) 的 `herdr-layout` 格式分发。安装无需构建或安装 npm 包。使用前请阅读 [文件、命令与网络访问说明](INSTALL.md#what-the-mods-can-access)。

## 使用

点击右上角的面板按钮打开右栏，再点一次即可收起。每个空间都会记住上次选中的面板。

| 入口 | 功能 | 安装路径 |
| --- | --- | --- |
| 工作区 | 保留内置侧栏、标签页和终端，增加右侧面板栈 | `layouts/git-files.json` |
| 顶栏 | 切换面板、收起侧栏、记住各空间的选择 | `mods/sheet-git/` |
| Files | 变更颜色向父目录传递，分组搜索分支，显示异名上游，打开 worktree 选择器 | `mods/files-git/` |
| Changes 和 Git | 暂存、预览差异、生成说明、提交、查看提交图和文件明细、Pull、Push | `mods/git-panel/` |
| PR 和 Issues | GitHub 和 GitLab 项目聚合、筛选、排序、CI、复制链接、展开详情或移至右侧 pane | `mods/forge/` |

### 提交和同步

在 **Changes** 顶部输入文件名或相对路径即可筛选，不区分大小写。点击分组标题可折叠文件列表，按 **Esc** 或点击 **×** 清空搜索。**Stage matches** 和 **Unstage matches** 只操作匹配文件。**Generate** 和 **Commit staged** 始终使用整个暂存区，包含搜索隐藏的文件。

Changes 只提交已暂存内容。可手写说明，也可在 Generate 前选择机器、Agent 和模型。支持已安装且能由 Herdr 识别的 Codex、Claude、Pi 和 Cursor。模型选择按机器和 Agent 记忆。

在编辑器上方选择生成规范，Herdr 会为每个仓库记住选择。默认的 **Git history** 从最近最多 12 条非合并提交的标题中归纳常见前缀、大小写和语言，只将格式提示交给 Agent，历史标题原文不会加入提示词。没有明显规律时，默认生成简洁的标题。选择 **Conventional Commits** 会跳过历史分析，按 `fix(ui): 保持提交标题可见` 这样的格式生成。

生成时可通过旋转图标和状态栏查看进度。点击编辑器可展开并滚动查看草稿，点击右上角的四角收拢图标即可折叠。生成后自动展开并定位到标题。

在 SSH 工作区中，可通过 **Machine** 选择仓库所在机器、本机（**Local**）或另一台已连接的 SSH 主机来运行 Agent。Herdr 会按仓库所在机器记住选择。如果 Agent 不可用，可手动切换机器或自行填写说明。Git 操作始终在仓库所在机器执行。

点击 Generate 会把已暂存差异的前 12,000 个 JavaScript 字符交给所选 CLI，内容可能交由其模型服务处理。请先检查敏感信息。生成说明后仍需手动确认提交。Pull 使用快进合并，Push 使用普通推送。

### PR 和 Issues

按需要在有访问权的机器登录 `gh` 或 `glab`。自建 GitLab 的登录主机名需匹配 Git 远端。SSH 项目优先使用远端机器的 CLI，也会尝试本机已登录的 CLI。GitLab MR 显示在 PR 面板里。

- 递归扫描当前目录内的 Git 仓库，同时识别包含当前目录的仓库。相同远端项目只列一次。没有托管远端的仓库仍可使用本地 Git 功能。
- 默认显示开放项，每个远端项目每次最多加载 50 条。搜索和排序适用于已加载的数据。点 Load more 继续加载。
- 行末按钮直接复制链接。点 CI 状态打开检查页，点行内其他区域预览详情。右上角可展开、还原或移至右侧 pane。
- 点击底部仓库统计查看扫描情况、权限或连接问题，必要时重试。

## 开发与发布

安装 Git 和 Node.js 22+ 后，运行 `node tests/run.mjs` 执行离线测试。原生检查和[发布步骤](CONTRIBUTING.md#releases)见[贡献指南](CONTRIBUTING.md)。

## 来源

本社区布局使用 Herdr 内置的侧栏、终端、worktree、菜单和图标资源。改动范围与上游许可见 [来源说明](INSTALL.md#credits)。
