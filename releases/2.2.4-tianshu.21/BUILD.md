# 天枢 2.2.4 / fork 21 —— 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.4` |
| Fork 标签 | `v2.2.4-tianshu.21` |
| 源码提交 | `52ac49a6d3`「chore(release): 归档 2.2.1 安装包，清理可再生产物」（2026-11-18 03:02:21 +0800）**+ 本次未提交改动**，见下节 |
| 构建日期 | 2026-11-19 10:14 – 10:19（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（本版未重新同步上游，只在本 fork 上递增 patch） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45，`D:\VS\BuildTools`）+ ATL + Windows SDK 10.0.22621 / 10.0.26100 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 相对 `52ac49a6d3` 的未提交改动

| 文件 | 说明 |
|---|---|
| `src/shared/types/traceConsole.ts` | 新增 `TraceConsoleProgressEvent`（id / kind / label / phase / fraction / 字节 / 速度 / detail） |
| `src/shared/ipc/schemas/traceConsole.ts` | 新增 `trace_console.progress` 事件类型（控制台唯一的自有事件） |
| `src/shared/ipc/schemas/ipcSchemas.ts` | 把 `TraceConsoleEventSchemas` 并入全局事件表 |
| `src/main/services/TraceConsoleService.ts` | `reportProgress()`：窗口存在才发、按 1%/250ms 合并、`start/done/error` 必发 |
| `src/main/services/TraceConsoleProgressBridge.ts`（新增） | `reportTraceProgress()` 尽力而为桥接：控制台未开或单测无服务图时静默跳过 |
| `src/main/services/AppUpdaterService.ts` | 应用更新下载的百分比 / 已下载 / 总量 / 速度 → 控制台；下载完成与失败收尾 |
| `src/main/ai/localModel/installation/BundleInstaller.ts` | 本地模型包的加权下载进度 → 控制台；按 ready / cancelled / failed 收尾 |
| `src/main/services/binaryManager/BinaryManager.ts` | `setOperation` 的 installing / 清除 / failed 转成安装进度行 |
| `src/renderer/windows/traceConsole/traceLogModel.ts` | 新增 `progress` 行类型（`icon` 覆盖前缀字符）、`applyProgress()` 与字节/速度格式化 |
| `src/renderer/windows/traceConsole/TraceConsoleApp.tsx` | 订阅 `trace_console.progress`，进度行渲染（↓ / ⚙ / ✓ / ✕，琥珀色） |
| `src/renderer/windows/traceConsole/__tests__/traceLogModel.test.ts` | 新增 6 项进度行单测（共 45 项） |
| `package.json` | 版本 `2.2.3` → `2.2.4` |
| `resources/cherry-studio/release-history.json` | 新增 `2.2.4` 条目（中英双语，build 21） |
| `electron-builder.yml` | `releaseInfo.releaseNotes` 由 `scripts/release/sync-release-notes.js` 同步 |

## 产物

| 文件 | 字节 | SHA-256 |
|---|---|---|
| `天枢-2.2.4-win-x64-setup.exe` | 298,087,681 | `8B8C6258792FA810EBCB1F10956E76398356FDFD44EDCDB303C7210F26A36E5F` |
| `天枢-2.2.4-win-x64-portable.exe` | 297,669,455 | `7BB0CB812668EE48EA374F444203A7FA09C10CB912341B4CE2017E6C1B992B0D` |
| `天枢-2.2.4-win-x64-setup.exe.blockmap` | 310,969 | `0DC571A5CEB6AE37D9FC59E5672840D720859D3C4617CEFC7B5979AC6EA9FF4B`（增量更新用，本 fork 未启用自动更新） |

安装器：NSIS，`oneClick: false`、`allowToChangeInstallationDirectory: true`、`createDesktopShortcut: always`；
默认安装到 `D:\Tianshu`，数据目录 `%APPDATA%\tianshu`，数据库 `Data\tianshu.sqlite`。

## 本版改动（轨迹控制台：下载/安装进度）

1. **应用更新下载**：百分比、已下载/总量、速度实时成行；下载完成打 ✓，失败打 ✕ 并带原始错误。
2. **本地模型包下载**：沿用设置面板里那条加权进度（`BundleInstaller` 的 `report`），
   按 bundle id 归并；ready / cancelled 收尾为完成，失败收尾为 ✕ 并带原因。
3. **工具/运行时安装**：`BinaryManager.setOperation` 的 installing → 开始行，
   条目被清除（成功）→ ✓，failed → ✕ 带错误。
4. 行按操作 id 归并：一个汇报上百次的下载始终只占一行并原地刷新，
   不会把控制台刷满；主进程侧再按「变化 < 1% 且距上次 < 250ms」合并，减少跨进程发送。
5. 进度文案只由「数字 + 单位 + 符号」组成（`42% · 44.0 MB / 104 MB · 2.5 MB/s`），
   不做翻译，任何界面语言下一致。

## 验证结果

- `vitest` 轨迹控制台模型用例：**45 / 45 通过**（新增 6 项进度行用例）。
- `tsc -p tsconfig.web.json` 与 `tsc -p tsconfig.node.json`：**均 exit 0**。
- 出包后从 `app.asar` 提取核对：`applyProgress`、`trace_console.progress` 订阅、`↓`/`⚙` 字形、
  主进程 `reportProgress` 与三处上报点（`local-model:` / `tool:` / `app-update`）、2.2.4 发布说明，**9 项全部 PASS**。
- 安装实测：静默装到 `D:\Tianshu`（12.1 秒，`/allusers`），`Tianshu.exe` 版本 `2.2.4`，
  卸载项 `DisplayVersion=2.2.4`，应用可正常启动（6 进程、主窗口响应）。

## 安装与校验

```powershell
# 覆盖安装前先卸载（见「已知环境问题」1）
.\Uninstall Tianshu.exe /S /allusers
.\天枢-2.2.4-win-x64-setup.exe /S /allusers /D=D:\Tianshu

Get-FileHash .\天枢-2.2.4-win-x64-setup.exe -Algorithm SHA256
(Get-Item D:\Tianshu\Tianshu.exe).VersionInfo.FileVersion   # 2.2.4
```

## 已知环境问题（构建/安装时踩到，已记录以免重复排查）

1. **覆盖安装会卡在「天枢 无法关闭」**：打包版 NSIS 的 `FIND_PROCESS` 用「进程路径以安装目录开头」判定应用是否在运行，
   覆盖升级时旧卸载器本身就在安装目录内 → 自我误判。静默模式直接中止（`exit 2`），交互模式弹框等待。
   **规避**：先静默卸载旧版再全新安装（本版即如此）。
2. **应用在带 `ELECTRON_RUN_AS_NODE` 的环境里启动即退出**：该变量让 Electron 以纯 Node 方式运行，
   表现为进程秒退、不写日志。从桌面/开始菜单双击不受影响。
3. `pnpm` 不在 PATH 时，`electron-builder` 枚举生产依赖会报 `No JSON content found in output`，
   需要先让 `pnpm` 可用（本机用 `D:\Downloads\dsh-shims\pnpm.cmd` / `pnpm` 两个垫片）。

## 回滚方式

数据目录与数据库在 2.2.3 / 2.2.4 之间兼容，直接装回旧版即可：

```powershell
.\Uninstall Tianshu.exe /S /allusers
.\天枢-2.2.3-win-x64-setup.exe /S /allusers /D=D:\Tianshu
```

注意：卸载时 NSIS 会递归删除安装目录（`RMDir /r $INSTDIR`），**不要**把源码或其他资料放在安装目录里。
