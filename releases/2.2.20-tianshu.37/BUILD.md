# 天枢 2.2.20 / fork 37 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.20` |
| Fork 标签 | `v2.2.20-tianshu.37` |
| 构建日期 | 2026-11-20 14:05–14:20（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（未重新同步上游） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动

| 问题 | 修复 |
|---|---|
| 本地添加的模型在模型列表里显示成 `D:\AI下载文件\models\…\xxx.Q6_K.gguf` 这样的完整路径 | 新增 `displayModelName`（`src/shared/utils/modelName.ts`）：只对"看起来像文件路径"的名字（盘符绝对路径、以 `/` 开头、含反斜杠、或以 `.gguf` 结尾）取文件名并去掉扩展名；`vendor/model` 这类正常 ID 前缀保留。在 `ModelService.enrichRowsFromRegistryTx` 的读取出口统一处理，列表/选择器/消息头等所有读路径一致生效；发给提供方的 `model_id` 不变 |

## 验证

- 单测：`modelName.test.ts` 5 项通过；`ModelService` 相关 110 项通过
- `tsc --noEmit`（web / node）均 0 错误
- 安装后实测：模型选择器中该模型显示为 `DeepSeek V4 Pro Qwen3.5 9B UNCENSORED Heretic.Q6_K`，页面文本中不再出现 `AI下载文件` 或 `.gguf`

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
& "D:\Tianshu\Uninstall Tianshu.exe" /S /allusers
Start-Process ".\天枢-2.2.20-win-x64-setup.exe" -ArgumentList '/S','/allusers','/D=D:\Tianshu' -Wait
```
