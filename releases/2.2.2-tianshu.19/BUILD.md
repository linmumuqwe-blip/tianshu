# 天枢 2.2.2 / fork 19 —— 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.2` |
| Fork 标签 | `v2.2.2-tianshu.19` |
| 源码提交 | `34dd4993d1`「build: 打包排除 releases 归档目录」（2026-11-17 21:07:03 +0800） |
| 构建日期 | 2026-11-17 21:57 – 21:58（UTC+8） |
| 上游基线 | `upstream/main` 2.2.0（`d7e53eaf19`） |
| Electron | 45.2.2 |
| Node（构建用） | v24.18.1 |
| 构建命令 | `electron-vite build` + `electron-vite build --config electron.vite.entries.config.ts` + `electron-builder --win --x64 --publish never` |
| 构建环境 | Windows x64，VS 2022 BuildTools 17.14（`C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools`），`vcvarsall.bat x64` + 手工 `VSCMD_VER=17.14.35207.1` |

## 产物

| 文件 | 字节 | SHA-256 |
|---|---|---|
| `天枢-2.2.2-win-x64-setup.exe` | 298,088,329 | `E924A8E3AF0C32953EB94724DF3BF268541E30D7188C987D4F8E2ED1FE45A6CB` |
| `天枢-2.2.2-win-x64-portable.exe` | 297,670,018 | `D564104FBF6CD912D99D5A19171D6FF2C71E20B89CA8105E41F2722ED325BFC6` |
| `天枢-2.2.2-win-x64-setup.exe.blockmap` | 311,613 | —（增量更新用，本 fork 未启用自动更新） |

安装器：NSIS，`oneClick: false`、`allowToChangeInstallationDirectory: true`、`createDesktopShortcut: always`；
默认安装到 `D:\Tianshu`，数据目录 `%APPDATA%\tianshu`，数据库 `Data\tianshu.sqlite`。

## 安装与校验

```powershell
# 静默安装到指定目录
.\天枢-2.2.2-win-x64-setup.exe /S /D=D:\Tianshu

# 校验（SHA-256 应与上表一致）
Get-FileHash .\天枢-2.2.2-win-x64-setup.exe -Algorithm SHA256
```

安装后自检：

```powershell
(Get-Item D:\Tianshu\Tianshu.exe).VersionInfo.FileVersion   # 2.2.2
Test-Path D:\Tianshu\resources\icon.ico                     # 快捷方式图标来源
```

## 这一版相对 fork 18 的改动

1. 新增「轨迹控制台」：会话顶部工具栏一个按钮，弹出**独立可自由拖动的桌面窗口**，
   用等宽深色代码框风格把「工具调用日志（命令、文件路径）」与「模型思考流」按发生顺序实时混排滚动显示。
   数据源是 `ai.projection.attach` / `ai.projection.changed`（agent 会话的 reasoning/tool 以整块 parts 快照推送，
   走 chunk 通道只有 `message-metadata`，接不到内容）。
2. 窗口标题栏四个按钮（复制全部 / 清空 / 置顶 / 关闭）补齐 tooltip；失焦不节流（`backgroundThrottling: false`），
   与聊天窗并排摆放时不设 `alwaysOnTop`，避免挡住聊天点击。
3. 修掉标题栏右侧一大片空白：全局 `#root` 是 `display:flex; flex-direction:row`，窗口根节点按内容宽度收缩到 478px，
   改为铺满后 720px 窗口内容宽 720px（按钮右对齐到 608/634/660/686）。
4. 17 个语言包补齐 `trace.console.*` 共 31 个键，模型层只产出 `labelKey` / `bodyKey`，翻译在 UI 层做。
5. 清掉两处既有门禁失败：`AgentSessionRuntimeService` 的 `enqueue` 类型（在源头收窄 `AgentSessionTurnController`，
   不再靠调用点断言）、`releaseHistoryBundled.test.ts` 的 `no-unsafe-optional-chaining`。
6. 打包不再把 `releases/` 归档目录塞进 `app.asar`：`files: "**/*"` 会把上一版安装包（~570 MB）整包打进去，
   加 `- "!releases"` 后 `app.asar` 842 MB → 274 MB、产物 851 MB → 284 MB。

## 已验证

| 项目 | 结果 |
|---|---|
| `tsc -p tsconfig.web.json` | exit 0 |
| `tsc -p tsconfig.node.json` | exit 0（fork 18 时存在 1 处基线错误，本版已修） |
| `oxlint --deny-warnings src` | 6,708 文件 0 warning 0 error |
| `vitest --project renderer`（traceLogModel） | 30 passed |
| `vitest --project main`（releaseHistoryBundled） | 3 passed |
| 原生打包（无任何 stub） | exit 0；better-sqlite3 由 node-gyp 12.4.0 从源码重编（target electron 45.2.2） |
| 装包启动 | 注册 97 个服务（含 `TraceConsoleService`），`Database migration completed successfully`，窗口标题「天枢」，`Data\tianshu.sqlite` 10,162,176 B |
| 打包版轨迹控制台 | 从 `app.asar` 加载，窗口宽 720 = 内容宽 720，空态与中文文案正确，原生包内可正常打开 |

## 回滚

- 同系列（2.2.x）回滚：直接装旧版安装包，`migrations/` 相同，数据可继续用。
- 跨系列（2.1.x）回滚：会报 `no such column: agent_session.task_schedule_id`，需先备份并删除
  `%APPDATA%\tianshu\Data`，或恢复对应备份目录。

## 注意

- 本目录里的 `.exe` 被 `releases/.gitignore` 排除，不进仓库；文本文件（说明、校验和、本记录）进仓库。
- 构建产物与源码提交一一对应：先出包、后提交，仓库内容与该包一致；再改代码必须重新出包才会生效。
- 本机 VS 安装注册数据被清空（`vswhere -all -products *` 返回空、`Microsoft.VisualStudio.Setup.Configuration.Native.dll` 缺失），
  所以 `node-gyp` / `build.cmd` 找不到 VS。构建时必须先进 VS 开发者命令行（或 `call vcvarsall.bat x64`），
  再手工 `set "VSCMD_VER=17.14.35207.1"` 覆盖 vcvarsall 写坏的版本号，否则报
  `Could not find any Visual Studio installation to use`。
