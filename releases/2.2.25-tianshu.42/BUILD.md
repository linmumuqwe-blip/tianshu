# 天枢 2.2.25 / fork 42 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.25` |
| Fork 标签 | `v2.2.25-tianshu.42` |
| 构建日期 | 2026-11-21 07:45–07:51（UTC+8） |
| 上游基线 | 天枢 2.2.24（Cherry Studio 2.2.3） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45，`D:\VS\BuildTools`） |
| 构建命令 | `pnpm build:win:x64` |

## 本版改动

> 安装包已重打包：补充 Mermaid 节点圆角与短标签提示（2026-11-21 08:22）。

- 纯文本架构图：识别方框 + 箭头的 `text` 代码块，渲染成柔和色流程图卡片；支持「代码 / 预览」切换。
- 回答格式提示进一步收紧：流程/架构优先 Mermaid，不再用 ASCII 图。
- 普通文本代码块保持原样，不会误转。

## 验证

- `pnpm typecheck`（全部 packages）：通过
- 解析器 + CodeBlockView 测试：15 项通过
- 回答格式 prompt 测试：3 项通过
- 生产构建：`EXIT=0`
- 安装后 `app.asar` 内 `package.json` = `2.2.25`；`version.log` 记录 `2.2.25|win|prod|packaged|install`
- 启动窗口标题「天枢」，进程响应正常

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
Get-Process -Name 'Tianshu' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process ".\天枢-2.2.25-win-x64-setup.exe" -ArgumentList '/S','/D=D:\Tianshu' -Wait
```
