<h1 align="center">Herdr-Git-Workspace</h1>

<p align="center">在 <a href="https://herdr.dev/">Herdr App</a> 的终端旁浏览文件、提交更改、跟进 PR，支持本机和 SSH 工作区。</p>

<p align="center">
  <a href="https://github.com/UNICKCHENG/Herdr-Git-Workspace/actions/workflows/ci.yml"><img src="https://github.com/UNICKCHENG/Herdr-Git-Workspace/actions/workflows/ci.yml/badge.svg?branch=main" alt="持续集成"></a>
  <a href="https://github.com/UNICKCHENG/Herdr-Git-Workspace/releases/latest"><img src="https://img.shields.io/github/v/release/UNICKCHENG/Herdr-Git-Workspace" alt="最新版本"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT 开源协议"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
  <br>
  <a href="#安装">安装</a> · <a href="#使用指南">使用指南</a> · <a href="#更新">更新</a> · <a href="#卸载">卸载</a> · <a href="RECIPE.md">布局配方</a> · <a href="CONTRIBUTING.md">参与贡献</a>
</p>

## 工作区预览

| 暂存区与提交说明 | 提交历史 |
| :---: | :---: |
| [![SSH 工作区中的暂存差异与提交编辑器](docs/thumbnails/changes.png)](docs/screenshots/changes.png) | [![显示分支走向和合并节点的提交图](docs/thumbnails/history.png)](docs/screenshots/history.png) |

| 文件状态 | 分支选择 |
| :---: | :---: |
| [![文件和父目录的 Git 状态标记](docs/thumbnails/files.png)](docs/screenshots/files.png) | [![浅色主题下按本地、其他工作树和远端分组的分支列表](docs/thumbnails/branches.png)](docs/screenshots/branches.png) |

| 拉取请求 | 议题 |
| :---: | :---: |
| [![按项目分组的拉取请求和 CI 结果](docs/thumbnails/pull-requests.png)](docs/screenshots/pull-requests.png) | [![浅色主题下跨项目筛选的议题列表](docs/thumbnails/issues.png)](docs/screenshots/issues.png) |

| 提交明细 | 分栏阅读 PR |
| :---: | :---: |
| [![单次提交的文件列表和带行号的差异](docs/thumbnails/commit.png)](docs/screenshots/commit.png) | [![在终端和列表之间分栏显示 PR 描述](docs/thumbnails/reader.png)](docs/screenshots/reader.png) |

## 安装

先启动一次 Herdr App，确认仓库所在机器已安装 Git。阅读[文件、命令和网络访问说明](INSTALL.md#what-the-mods-can-access)后，任选一种方式安装。

### Herdr CLI

在运行 Herdr App 的机器上安装 `herdr`、Git 和 Node.js 22+，然后执行以下[安装命令](INSTALL.md#herdr-cli)。

```sh
herdr plugin install UNICKCHENG/Herdr-Git-Workspace
```

此命令安装仓库默认分支上的版本。若要固定版本，请[按发布标签安装](INSTALL.md#herdr-cli)。

### 编程 Agent

将以下提示词粘贴给编程 Agent。如果使用了[自定义 App 目录](INSTALL.md#app-directory)，请先替换默认路径。

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/UNICKCHENG/Herdr-Git-Workspace
Install the complete Herdr-Git-Workspace layout (herdr-git-workspace) and all four mods. Review RECIPE.md and the code first. Preserve existing files and check each mod before switching layouts.
```

### 手动安装

1. 从 [GitHub Releases](https://github.com/UNICKCHENG/Herdr-Git-Workspace/releases/latest) 下载 ZIP 和校验文件，[校验并解压](INSTALL.md#install-manually)。
2. 将 `mods/` 下的四个文件夹复制到 `~/.config/herdr-app/mods/`。
3. 将 `layouts/herdr-git-workspace.json` 复制到 `~/.config/herdr-app/layouts/`。

> [!NOTE]
> 首次使用时，先[检查四个 mod](INSTALL.md#verify-and-activate)，然后在设置中选择 **Herdr-Git-Workspace**，也可以在 Herdr App 运行时执行 `herdr-app do layout.switch --name herdr-git-workspace` 切换布局。

## 使用指南

点击右上角的面板按钮即可展开侧栏，再点一次即可收起。每个空间都会记住上次打开的面板。

| 面板 | 常用操作 |
| --- | --- |
| **Files** | 预览图片、Markdown 和 HTML，管理端口，编辑本机文本，浏览分支和工作树。被 Git 忽略的文件会淡化显示，嵌套仓库同样适用。 |
| **Changes** | 按文件名或路径筛选，暂存文件，查看差异，手写或生成提交说明。 |
| **Git** | 查看分支和合并历史，打开提交检查文件明细。Pull 仅允许快进合并，Push 使用普通推送。 |
| **PR** 和 **Issues** | 跨项目搜索、查看 CI 检查、分栏阅读详情。GitLab 的合并请求也显示在 **PR** 中。 |

> [!IMPORTANT]
> **Generate** 和 **Commit staged** 使用整个暂存区，包括筛选后隐藏的文件。**Stage matches** 和 **Unstage matches** 只操作匹配项。按 **Esc** 清空搜索。

<details>
<summary>文件预览与编辑</summary>

- 本机和 SSH 都能预览 PNG、JPEG、WebP、GIF 和 SVG。用 **+**、**−** 和 **Fit** 缩放或适配窗口。点击 Markdown 图片可放大，相对链接按文档所在目录解析。
- 按住 ⌘/Ctrl 点击终端链接，打开文件或网址。访问 SSH 主机上的回环地址时，确认机器后点击 **Open**。要停止预览，在 **Files → Ports** 的对应端口行或 **Browser previews** 分组中点击 **Stop**。
- **Files → Ports** 列出 macOS 或 Linux 上当前 Git 工作树或目录内的 TCP 监听端口。在 SSH 工作区，点击 **Forward** 或手动输入远端端口。点铅笔可指定本地端口和 HTTP 或 HTTPS，点 **Update** 修改已有转发。**Stop** 只关闭隧道，服务继续运行。
- 网页一直加载时，可点转发旁的 **Check**，通过隧道检查网站根路径。成功只代表这次请求有响应，还需留意应用是否另用了 API 或 WebSocket 端口。
- HTML 默认以阅读模式显示。要查看 CSS 和脚本效果，打开项目开发服务的网址，或在[项目所在机器安装 miniserve](INSTALL.md#what-the-mods-can-access) 后选择 **Browser → Serve & open**。该操作会通过回环地址提供所选目录及其子目录中的文件，请仅对可信目录使用。
- **Preview** 会渲染 Markdown。切到 **Edit** 可编辑本机文本，点击 **Save** 或按 <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> 保存。文件名旁的小圆点表示有未保存的修改。切回预览可以查看草稿，切换布局或退出前请先保存。
- 文本默认自动换行。点击工具栏的换行图标或在编辑器中按 <kbd>Alt+Z</kbd> 可切换为横向滚动。面板会记住选择，文件内容不受影响。
- 点击文件名复制路径，点击文件夹图标定位本机文件。**Open** 默认使用系统关联的应用，旁边的下拉箭头可临时选择其他应用。Windows 调用系统的“打开方式”，Linux 根据桌面环境列出已关联的应用。外部应用打开的是磁盘上已保存的版本。
- **Quick preview** 使用 macOS 自带的快速查看、Windows 上的 PowerToys Peek 或 QuickLook，或 Linux 上的 GNOME Sushi。可预览的格式取决于本机工具。没有可用预览工具时，可用 **Open** 打开 SVG、PDF、Office 文档等文件。
- SSH 文件和截断的预览只读。若文件已在外部修改，保存会停止并保留草稿。

</details>

<details>
<summary>提交说明、SSH 与数据处理</summary>

- **Git history** 默认参考最近最多 12 条非合并提交标题的语言和格式。**Conventional Commits** 按 `fix(ui): 保持提交标题可见` 这样的格式生成。每个仓库单独保存偏好。
- 在 SSH 工作区中，通过 **Machine** 选择本机、仓库所在机器或另一台已连接的主机来运行 Codex、Claude、Pi 或 Cursor。Git 操作始终在仓库所在机器执行。Herdr 按仓库所在主机记住机器选择，按机器和 Agent 记住模型。
- **Generate** 会把暂存差异的前 12,000 个 JavaScript 字符交给所选 CLI。默认模式还会附上推断出的格式提示，省略历史标题原文。CLI 可能把内容发送给模型服务，请先检查敏感信息。
- 点击编辑器可展开并滚动查看草稿，确认内容后再手动提交。

</details>

<details>
<summary>配置 GitHub 和 GitLab</summary>

使用 `gh` 或 `glab` 登录。自建 GitLab 的登录主机名需与 Git 远端一致。SSH 工作区优先使用远端的 CLI，也会尝试本机已登录的 CLI。

面板会扫描当前仓库和嵌套仓库，每个远端项目只列一次。筛选只作用于已加载的条目。点击 **Load more** 可为每个项目再加载最多 50 条。点击项目数量可排查访问问题并重试。

</details>

## 更新

CLI 会按安装时选定的分支或标签更新。若已固定版本，重新安装时去掉 `--ref` 即可恢复跟随默认分支。更新后，Herdr App 会自动重载布局和 mod。

```sh
herdr plugin update herdr-git-workspace
```

如果多个布局同名，用 `herdr-app do layout.switch --name herdr-git-workspace` 选中此布局。详见[升级与回滚](INSTALL.md#upgrade-or-roll-back)。

## 卸载

1. 在 Herdr App 设置中切换到其他布局。
2. 打开 App 配置目录（默认为 `~/.config/herdr-app/`），删除 `layouts/herdr-git-workspace.json`。
3. 在 `mods/` 下删除 `herdr-git-workspace-tabs`、`herdr-git-workspace-files`、`herdr-git-workspace-git` 和 `herdr-git-workspace-forge` 四个目录。其他布局仍在使用的目录请保留。
4. **如果通过 CLI 安装**，再执行 `herdr plugin uninstall herdr-git-workspace`。这条命令仅取消安装器注册，不会删除 App 中的文件。

macOS 和 Linux 用户也可以直接运行[卸载命令](INSTALL.md#uninstall)。

## 参与贡献

安装 Git 和 Node.js 22+ 后，运行 `node tests/run.mjs` 执行测试。原生检查和发版流程见[贡献指南](CONTRIBUTING.md)。

## 开源协议

原创部分采用 [MIT 开源协议](LICENSE)。Herdr App、Lucide 和 Feather 的许可见[来源与许可说明](INSTALL.md#credits)。
