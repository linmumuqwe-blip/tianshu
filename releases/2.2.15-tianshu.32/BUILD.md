# 天枢 2.2.15 / fork 32 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.15` |
| Fork 标签 | `v2.2.15-tianshu.32` |
| 源码提交 | `77f09dc715`（工作树含 2.2.6–2.2.15 未提交改动） |
| 构建日期 | 2026-11-19 18:30–18:35（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（本版未重新同步上游，只在本 fork 递增 patch） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45，`D:\VS\BuildTools`）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动（技能与连接器的界面统一）

| 版本 | 内容 |
|---|---|
| 2.2.6 | 技能市场 GitHub 安装：结果行改用技能目录名（不再显示仓库名）；链接框下方新增解析结果提示 |
| 2.2.7 | 技能页改为三列卡片网格（图标/名称/版本/两行描述/启用开关/立即试用） |
| 2.2.8–2.2.11 | MCP 页从表格行改为卡片网格；列宽、留白、类型徽标位置逐版收敛 |
| 2.2.12 | 内置连接器显示中文名 + 一句话说明 + 图标（ID 不动） |
| 2.2.13 | 内置连接器 ID 去掉 `@cherry/` 前缀；旧行就地迁移，工具 ID 随之变化 |
| 2.2.14 | MCP 页头部新增「连接器市场」按钮 |
| 2.2.15 | 技能页头部新增「技能市场」按钮；市场页分类写入 URL（`?view=skill\|agent\|mcp`） |

## 本版验证

- `vitest`：市场页 + 资源目录 53 项、MCP 设置 55 项、技能市场 60 项全通过
- `tsc --noEmit`：web / node 均 0 错误；eslint 0 错误
- 安装后在 2.2.15 上实测：技能页「技能市场」→ 市场「技能 128」；MCP 页「连接器市场」→ 市场「MCP 13」

## 产物

| 文件 | 字节 | SHA256 |
|---|---|---|
| `天枢-2.2.15-win-x64-setup.exe` | 298,107,087 | `0C4826A3675CB632AB20E05AE2CC738A12530EBF4D488AC317C41DD18ECF0A63` |
| `天枢-2.2.15-win-x64-portable.exe` | 297,688,842 | `46CEFF0C339EE89D699E53B79ED21B84F14330759EA01E039A2BC1378C6C6E52` |
| `天枢-2.2.15-win-x64-setup.exe.blockmap` | 311,234 | `EBBD9FF6788252579E640DF9805242F558FFB880DCD1BE43196A1308875FA2AF` |

> 安装包按 `releases/.gitignore` 不入库；仓库只保留本说明与校验和。

## 安装说明

先卸载旧版（`"D:\Tianshu\Uninstall Tianshu.exe" /S /allusers`），再静默安装：

```powershell
.\天枢-2.2.15-win-x64-setup.exe /S /allusers /D=D:\Tianshu
```

原地覆盖安装会触发 NSIS 的进程匹配问题（旧卸载器自匹配 → 静默退出 2），因此必须先卸载。
