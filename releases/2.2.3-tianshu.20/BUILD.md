# 天枢 2.2.3 / fork 20 —— 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.3` |
| Fork 标签 | `v2.2.3-tianshu.20` |
| 源码提交 | `52ac49a6d3`「chore(release): 归档 2.2.1 安装包，清理可再生产物」（2026-11-18 03:02:21 +0800）**+ 6 个未提交改动**，见下节 |
| 构建日期 | 2026-11-19 06:47 – 06:49（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（本版未重新同步上游，只在本 fork 上递增 patch） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45，安装于 `D:\VS\BuildTools`）+ ATL + Windows SDK 10.0.22621 / 10.0.26100 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 相对 `52ac49a6d3` 的未提交改动

| 文件 | 说明 |
|---|---|
| `src/renderer/windows/traceConsole/traceLogModel.ts` | 轨迹控制台折叠模型：`hidden` 清空水位、`clearTraceLog`、标签/正文解析与剪贴板格式化 |
| `src/renderer/windows/traceConsole/TraceConsoleApp.tsx` | 轨迹控制台窗口：订阅过滤、重绑不清空、滚动跟随改用状态对象、清空与复制改走新模型 |
| `src/renderer/windows/traceConsole/__tests__/traceLogModel.test.ts` | 新增 9 项单测（共 39 项） |
| `package.json` | 版本 `2.2.2` → `2.2.3` |
| `resources/cherry-studio/release-history.json` | 新增 `2.2.3` 条目（中英双语，build 20） |
| `electron-builder.yml` | `releaseInfo.releaseNotes` 由 `node scripts/release/sync-release-notes.js` 同步为 `2.2.3` 条目 |

## 产物

| 文件 | 字节 | SHA-256 |
|---|---|---|
| `天枢-2.2.3-win-x64-setup.exe` | 298,083,022 | `2509DE5B18743128D97EF4F243E7ECC76085BDFC713DA94C08D02D5A19C6AC5E` |
| `天枢-2.2.3-win-x64-portable.exe` | 297,664,799 | `F1C9DAC539C0CF69677E9A504202340C928F39D396C6D0639093B7270CE95564` |
| `天枢-2.2.3-win-x64-setup.exe.blockmap` | 311,508 | `29F6FAA90498B94874A767CBF636A9C99F91B4B6C555FD9E603622BED9314621`（增量更新用，本 fork 未启用自动更新） |

安装器：NSIS，`oneClick: false`、`allowToChangeInstallationDirectory: true`、`createDesktopShortcut: always`；
默认安装到 `D:\Tianshu`，数据目录 `%APPDATA%\tianshu`，数据库 `Data\tianshu.sqlite`。

## 本版改动（轨迹控制台，4 项修复）

1. **清空不再被立刻填回**：控制台每次投影更新都会把整段对话重新折叠，清空只清列表，约 80ms 后行全部回来。
   现在清空过的行 id 记入 `hidden` 水位并永久退休，之后新产生的工具调用/思考段仍照常追加。
2. **流式输出恢复跟随滚动**：思考行是原地变长、不新增行，而自动滚动只认行数，视图会停在光标上方；
   现改为依据日志状态对象触发。
3. **修复重新绑定会话时偶发自我重置**：`ai.projection.changed` 是窗口级事件，之前未校验订阅；
   现同时校验 `subscriptionId` 与 `topicId`，基线重取也不再清空已有日志。
4. **修复「复制全部」内容错误**：原来输出 `label || labelKey` 与原始 `text`，会得到未翻译的 key 与空正文；
   现复用与界面同一套解析，输出「时间 + 标签 + 正文」，固定短语（已拒绝/待批准/无输出）也正确。

## 验证结果

- `vitest` 轨迹控制台模型用例：**39 / 39 通过**。
- `tsc -p tsconfig.web.json`：轨迹控制台相关**零错误**；仓库另有 33 个与本次改动无关的历史错误
  （`packages/agent-runtime-pi`、`aiCore`、`src/renderer/types/ocr.ts`），故 `pnpm build` 的 typecheck 前置会失败，
  本次直接执行 `electron-vite build` 与 `electron-builder` 出包。
- 出包后从 `app.asar` 提取产物逐项核对：4 项修复的代码特征全部命中，旧的错误复制模板已消失，
  `release-notes-*.js` 内含 2.2.3 中英发布说明。
- 静默安装到 `D:\Tianshu` 实测：`Tianshu.exe` 文件版本 `2.2.3`，卸载项 `DisplayVersion=2.2.3`，
  公共桌面与开始菜单快捷方式已创建，应用可正常启动（主窗口响应 `WM_NULL`）。

## 安装与校验

```powershell
# 静默安装到指定目录
.\天枢-2.2.3-win-x64-setup.exe /S /allusers /D=D:\Tianshu

# 校验（应与上表一致）
Get-FileHash .\天枢-2.2.3-win-x64-setup.exe -Algorithm SHA256

# 安装后自检
(Get-Item D:\Tianshu\Tianshu.exe).VersionInfo.FileVersion   # 2.2.3
```

## 已知环境问题（构建/安装时踩到，已记录以免重复排查）

1. **覆盖安装会卡在「天枢 无法关闭」**：打包版 NSIS 的 `FIND_PROCESS` 用「进程路径以安装目录开头」判定应用是否在运行，
   而覆盖升级时旧卸载器本身就在安装目录内 → 自我误判。静默模式直接中止（`exit 2`），交互模式弹框等待。
   **规避**：先卸载旧版再全新安装（本版即如此，15 秒装完）；或弹框时点「重试」。
2. **应用在带 `ELECTRON_RUN_AS_NODE` 的环境里启动即退出**：该变量会让 Electron 以纯 Node 方式运行，
   表现为进程秒退、不写日志。从桌面/开始菜单正常双击不受影响。
3. 构建期依赖的 `pnpm` 不在 PATH 时，`electron-builder` 枚举生产依赖会报 `No JSON content found in output`，
   需要先让 `pnpm` 可用（本机用 `D:\Downloads\dsh-shims\pnpm.cmd` 垫片）。

## 回滚方式

数据目录 `%APPDATA%\tianshu` 与数据库在本版与 2.2.2 之间兼容，直接装回旧版即可：

```powershell
# 静默装回 2.2.2（releases/2.2.2-tianshu.19/）
.\天枢-2.2.2-win-x64-setup.exe /S /allusers /D=D:\Tianshu
```

注意：卸载时 NSIS 会递归删除安装目录（`RMDir /r $INSTDIR`），**不要**把源码或其他资料放在安装目录里。
