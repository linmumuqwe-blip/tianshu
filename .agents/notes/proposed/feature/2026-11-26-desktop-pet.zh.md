# Agent Note：桌面宠物

状态：proposed

[English](2026-11-26-desktop-pet.md) | 中文

## 问题

天枢是一款 AI 工作台，所有工作都发生在单一主窗口内；在长时间的 Agent 运行期间，桌面上没有任何环境状态提示。桌面伙伴可以在不抢焦点的情况下列出状态并提供一个回到应用的快捷入口。本功能必须复用现有的窗口/IPC/偏好基础设施，而不是引入第二个应用外壳。

## 方案

### 架构

在 `windowRegistry.ts` 中注册新的 `WindowType.DesktopPet` 单例：无边框、透明、置顶、跳过任务栏，用 `rememberBounds` 持久化位置，并复用其他浮动助手的 alwaysOnTop 层级与跨工作区行为。`DesktopPetService`（Phase.WhenReady，Activatable）负责功能策略：`feature.desktop_pet.enabled` 偏好驱动窗口的激活/停用（参照 `QuickAssistantService`），IPC 命令驱动显隐/切换/关闭、透明度、缩放以及打开主窗口。

命令走 IpcApi 标准：在 `src/shared/ipc/schemas/desktopPet.ts` 新增 `desktop_pet` 域，在 `src/main/ipc/handlers/desktopPet.ts` 添加薄委托 handler，并合成到全局 schema/handler 表。渲染层是 `src/renderer/windows/desktopPet/` 下的独立窗口 bundle（index.html + entryPoint + App + sprite），在 `electron.vite.config.ts` 中注册为新的 HTML 入口。设置页 `/settings/desktop-pet` 提供启用开关、透明度、大小和全屏自动隐藏。

### 动画与交互

精灵是一张透明 PNG（已去背景、保留头发/翅膀/鱼尾细节），用 CSS keyframes 实现动画。状态跟随真实应用活动：`TraceConsoleService` 对每一条被接受的下载/安装/索引/翻译进度发出类型化 `onProgress` 事件，`DesktopPetService` 将其作为 `desktop_pet.trace_progress` 转发到宠物窗口，渲染层据此在待机漂浮/呼吸、忙碌抖动、完成跳跃、报错摇头之间切换，并配头顶气泡文案。单击打开一次性 AI 对话气泡，复用用户默认模型走 `ai.text.generate`（不创建新主题）；双击打开主窗口；右键显示小型自绘菜单（打开/隐藏/退出）。

点击穿透是动态的：窗口以 `setIgnoreMouseEvents(true, { forward: true })` 启动，渲染层在转发的 mousemove 上对 PNG alpha 通道做命中检测，只在实体像素上恢复输入。由于 CSS `-webkit-app-region: drag` 与点击穿透冲突，拖动改由渲染层通过 `desktop_pet.drag_start/move/end` IPC 驱动。隐藏/关闭后的重新唤出走系统托盘（`tray.show_desktop_pet` → `revealPet()`）或全局快捷键（`Ctrl/Cmd+Shift+P`，命令 `desktop_pet.toggle`）。

### 偏好

通过 `target-key-definitions.json` + generator 新增偏好键：`feature.desktop_pet.enabled`（false）、`feature.desktop_pet.opacity`（1）、`feature.desktop_pet.scale`（1）、`feature.desktop_pet.auto_hide_fullscreen`（true）、`feature.desktop_pet.auto_launch`（false），以及生成的 `shortcut.desktop_pet.toggle` 绑定。位置由 WindowManager 的 `rememberBounds` 持久化，因此不需要单独的位置键。操作系统只有一个登录项：`AppService` 对 `app.launch_on_boot` 与 `feature.desktop_pet.auto_launch` 取 OR；启动时若设置了自启，`DesktopPetService.onReady` 会显示宠物。运行 generator 时暴露了 `topic.naming.enabled` 的上游默认值；本构建有意保持其为 `false`（没有 CherryAI 云凭证），因此在 `target-key-definitions.json` 中加入 override 以在重新生成时保留该 fork 决策。

## 验收标准

- 启用偏好时创建宠物窗口；停用偏好时销毁它。
- 宠物以透明背景渲染并有可见的待机动画；trace 进度事件驱动忙碌/完成/报错状态。
- 透明区域点击穿透；实体区域可拖动、点击聊天、双击和右键。
- 拖动可移动窗口；隐藏/关闭后可通过托盘菜单或全局快捷键恢复。
- 单击打开由默认模型答复的 AI 对话气泡；双击将主窗口带到前台。
- 开机自启只注册一个系统登录项，并在启动时显示宠物。
- 透明度和缩放设置对实时窗口生效。
- 类型检查与构建通过；全部 17 个语言文件包含新键，且本功能的键无占位符。

## 风险

- `setIgnoreMouseEvents`（点击穿透）在本仓库中无先例；forward:true mousemove + alpha 掩码命中检测是新增能力，需要在 Windows 上做人工 GUI 验证。
- 透明无边框窗口需要平台相关标志（macOS 上的 panel/fullscreenable:false）；通过复用经过验证的 Screenshot/QuickAssistant 配置处理。
- 生成的 schema 和路由树切勿手改；两者均由各自的生成器/构建产出。
