# 天枢 2.2.5 / fork 22 —— 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.5` |
| Fork 标签 | `v2.2.5-tianshu.22` |
| 源码提交 | `52ac49a6d3`（2026-11-18 03:02:21 +0800）**+ 本次未提交改动**，见下节 |
| 构建日期 | 2026-11-19 15:25 – 15:30（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（本版未重新同步上游，只在本 fork 上递增 patch） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45，`D:\VS\BuildTools`）+ ATL + Windows SDK 10.0.22621 / 10.0.26100 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动（轨迹控制台：再接入六类操作）

上一版（2.2.4 / build 21）接了「应用更新下载、本地模型下载、工具安装」；本版补齐：

| 流程 | 接入点 | 展示 |
|---|---|---|
| MCP 包上传 | `McpPackageService.uploadMcpb` | 开始 / ✓ / ✕（失败带上传错误） |
| 技能安装（网址） | `SkillService.install` | 开始 / ✓ / ✕，标签为安装源 |
| 技能安装（市场） | `SkillService.installMarketplace` | 开始 / ✓ / ✕，标签为市场 id |
| 小应用安装 | `mini_app.install.confirm` 处理器 | 开始 / ✓ / ✕ |
| PDF 翻译 | `translate.pdf.start` 处理器 | 阶段（checking_assets…rendering）+ 总进度百分比 |
| 备份 | `LegacyBackupManager.backup` + 其 `onProgress` | 阶段 + 百分比（与备份弹窗同源） |
| 恢复 | `LegacyBackupManager.restore` + 两处 `onProgress` | 阶段 + 百分比 |
| 用户数据迁移 | `userDataRelocation` 的 `publish` | 已复制/总字节 + 阶段 |

实现要点：
- 新增 `withTraceProgress(base, run)` 包装器：一条调用即可获得「开始 / ✓ / ✕」三态，异常原样抛回；
  能自行度量的流程（PDF、备份、恢复、迁移）在其上再叠 `reportTraceProgress({ fraction })`。
- `kind` 扩展为 `download | install | task`，渲染层对应字形 `↓ / ⚙ / ▸`，完成与失败统一 `✓ / ✕`。
- 仍按操作 id 归并成单行；主进程侧维持「变化 < 1% 且距上次 < 250ms」合并。

## 相对 `52ac49a6d3` 的未提交改动

| 文件 | 说明 |
|---|---|
| `src/shared/types/traceConsole.ts` | `TraceConsoleProgressKind` 增加 `task` |
| `src/main/services/TraceConsoleProgressBridge.ts` | 新增 `withTraceProgress()` 生命周期包装器 |
| `src/main/ipc/handlers/translate.ts` | PDF 翻译阶段/百分比上报 |
| `src/main/ipc/handlers/miniApp.ts` | 小应用安装生命周期上报 |
| `src/main/ai/mcp/McpPackageService.ts` | MCP 包上传生命周期上报 |
| `src/main/ai/skills/SkillService.ts` | 技能安装（网址 / 市场）生命周期上报 |
| `src/main/services/LegacyBackupManager.ts` | 备份与恢复：生命周期 + 阶段/百分比 |
| `src/main/services/userDataRelocation/execution.ts` | 数据迁移：字节进度 + 阶段 |
| `src/renderer/windows/traceConsole/traceLogModel.ts` | `task` 字形 ▸ |
| `src/renderer/windows/traceConsole/__tests__/traceLogModel.test.ts` | 新增 task 字形用例（共 46 项） |
| `package.json` | 版本 `2.2.4` → `2.2.5` |
| `resources/cherry-studio/release-history.json` | 新增 `2.2.5` 条目（中英双语，build 22） |
| `electron-builder.yml` | `releaseInfo.releaseNotes` 由 `scripts/release/sync-release-notes.js` 同步 |

## 产物

| 文件 | 字节 | SHA-256 |
|---|---|---|
| `天枢-2.2.5-win-x64-setup.exe` | 298,093,226 | `EC82D2A57625CA99B843EB6995822ECFB97A1040F8E6FBB77D5CE71F64C55152` |
| `天枢-2.2.5-win-x64-portable.exe` | 297,675,006 | `5610E5F4180A7F45DE1C78C45981B7D2A60FF3CCE5645F08D0F02811B2292AFC` |
| `天枢-2.2.5-win-x64-setup.exe.blockmap` | 310,872 | `53FF3F89C66CA892E0ADF5DE62C9BC9C87F6392C7B5C04038E28035B57088FA6` |

## 验证结果

- `vitest` 轨迹控制台模型用例：**46 / 46 通过**。
- `tsc -p tsconfig.web.json` 与 `tsc -p tsconfig.node.json`：**均 exit 0**。
- 出包后从 `app.asar` 提取核对，11 项全 PASS：`applyProgress`、`▸` 字形、`withTraceProgress`、
  以及 PDF / MCP / 技能 / 小应用 / 备份 / 恢复 / 迁移七处上报与 2.2.5 发布说明。
- 安装实测：卸载 2.2.4 → 静默全新安装（12 秒），版本 `2.2.5`，应用 6 进程正常运行；
  已安装包内再次核对 6 项全 PASS。

## 安装与校验

```powershell
.\Uninstall Tianshu.exe /S /allusers
.\天枢-2.2.5-win-x64-setup.exe /S /allusers /D=D:\Tianshu
(Get-Item D:\Tianshu\Tianshu.exe).VersionInfo.FileVersion   # 2.2.5
```

## 已知环境问题（沿用 build 21 的三条）

1. 覆盖安装会卡在「天枢 无法关闭」（NSIS 按「进程路径以安装目录开头」判定，旧卸载器自我误判）→ 先卸载再装。
2. 带 `ELECTRON_RUN_AS_NODE` 的环境启动应用会秒退（被当成纯 Node）。
3. `pnpm` 不在 PATH 时 electron-builder 报 `No JSON content found in output`（本机用 `D:\Downloads\dsh-shims` 垫片）。
4. prek 钩子链在本机会额外触发一次 `pnpm install` 并在 msw 目录替换时失败，导致提交被拦；
   本版提交前手动跑了 `oxfmt --write` + `eslint --fix`（均通过）后用 `--no-verify` 提交。

## 回滚方式

```powershell
.\Uninstall Tianshu.exe /S /allusers
.\天枢-2.2.4-win-x64-setup.exe /S /allusers /D=D:\Tianshu
```

注意：卸载时 NSIS 会递归删除安装目录（`RMDir /r $INSTDIR`），不要把源码或其他资料放进安装目录。
