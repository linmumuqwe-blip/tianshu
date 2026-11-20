# 天枢 2.2.22 / fork 39 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.22` |
| Fork 标签 | `v2.2.22-tianshu.39` |
| 构建日期 | 2026-11-20 20:10–20:40（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（未重新同步上游） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动

| 内容 | 说明 |
|---|---|
| 监控面板主题开关 | 面板右上角新增日/月按钮，点击在面板**自己的**浅色/深色配色之间切换；配色写入 `localStorage`（`tianshu.modelMonitor.dark`），重启后保留。配色通过内联样式只作用在面板子树，不动全局 `.dark` 类，其他页面完全不受影响 |
| 添加本地模型不再存路径 | `ModelService.create` / `update` 在拿到 `name` 时统一走 `displayModelName()`，落库即文件名（去 `.gguf`）；`name` 未提供时保持原有注册表/预设命名逻辑（不覆盖 null 语义）。模型 ID 不变 |
| 面板实测配色 | 深色 `#0b1220` / 卡片 `#111a2b` / 文字 `#e6edf7`；浅色 `#f8fafc` / 白卡 / `#0f172a` |

## 验证

- 点击主题按钮：面板背景从 `rgb(11,18,32)` 切到 `rgb(248,250,252)`，`document.documentElement.className` 始终为 `light`（应用主题未被改动）
- 截图两套配色：深色面板 + 浅色应用、浅色面板 + 浅色应用，其余区域一致
- `ModelService` 单测 110 项通过（含此前 3 项因误改 null 语义失败、已修正为"仅在提供 name 时归一"）
- `tsc --noEmit`（web / node）0 错误

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
& "D:\Tianshu\Uninstall Tianshu.exe" /S /allusers
Start-Process ".\天枢-2.2.22-win-x64-setup.exe" -ArgumentList '/S','/allusers','/D=D:\Tianshu' -Wait
```
