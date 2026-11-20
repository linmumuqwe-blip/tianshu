# 聊天块级卡片（Chat Block Cards）设计

- 日期：2026-11-21
- 范围：天枢聊天回答里的 Markdown 表格、Mermaid/PlantUML/SVG/ECharts 图
- 状态：待确认

## 目标

把聊天里的表格和图统一成“独立卡片”：标题在左上，操作在右上，内容在卡片内；不改变模型输出格式，不新增 Markdown 语法。

## 非目标

- 不做自定义 ```config / ```flow DSL
- 不做插件系统
- 不改 Mermaid 渲染器本身
- 不改服务端/主进程

## 方案 A（已选）

新增通用组件：

- `BlockCard`：卡片外壳（边框、圆角、标题栏、操作区、全屏容器）
- `BlockHeader`：32px 标题栏；标题左，操作右；操作在 hover / focus-within 时显示
- `BlockAction`：图标按钮（aria-label + tooltip），支持 disabled

### 表格

`MarkdownTable` 外层套 `BlockCard`：

- 标题：`chat.block.table`（表格）
- 操作：复制、导出 Excel、下载 PNG、全屏
- 保留现有复制/导出逻辑；把原本悬浮的 toolbar 收进标题栏，避免两套按钮
- 全屏：`BlockCard` 用 portal 渲染 `position: fixed` 的覆盖层，内容仍是同一棵 React 子树；ESC / 关闭按钮退出，打开时聚焦关闭按钮，关闭后焦点回到触发按钮
- 下载 PNG：用 `html-to-image` 对内容容器截图；只在点击时执行，不参与流式渲染

### 图

`CodeBlockView` 的特殊视图（mermaid / plantuml / svg / echarts）外层套 `BlockCard`：

- 标题按语言映射：mermaid → `chat.block.diagram`（流程图），plantuml/svg/echarts → `chat.block.chart`（图表）
- 操作：复用现有 `CodeToolbar` 的复制/下载/放大，不再新增一套按钮
- 外层原边框在特殊视图下改为透明，由 `BlockCard` 统一提供，避免双边框
- 全屏继续用现有 `useExpandTool`，不经过 BlockCard

## 视觉

- 卡片：`rounded-lg border-[0.5px] border-border bg-background`
- 标题栏：`h-8 px-2.5 text-xs text-muted-foreground`，底部分隔线 `border-border-subtle`
- 操作按钮：24×24，圆角 6px，hover `bg-accent`
- 移动端：标题栏不换行，操作保持图标；表格横向滚动限制在内容区
- 深浅色都使用现有 token，不写死颜色

## i18n

新增键（17 个 renderer locale 同步，非中文先用英文兜底，按 key 排序）：

- `chat.block.table` = 表格
- `chat.block.diagram` = 流程图
- `chat.block.chart` = 图表
- `chat.block.download_png` = 下载图片
- `chat.block.fullscreen` = 全屏

复制/下载/展开复用 `common.copy` / `common.download` / `common.expand`。

## 冲突面

改动文件：

- `src/renderer/components/markdown/MarkdownTable.tsx`
- `src/renderer/components/CodeBlockView/CodeBlockView.tsx`
- `src/renderer/i18n/locales/*.json`

新增文件：

- `src/renderer/components/BlockCard/BlockCard.tsx`
- `src/renderer/components/BlockCard/BlockHeader.tsx`
- `src/renderer/components/BlockCard/types.ts`
- 对应测试

预计上游同步时 1–2 处冲突，集中在 MarkdownTable / CodeBlockView 的容器层；新增组件不冲突。

## 验证

- 组件测试：标题、操作按钮、复制/导出 Excel 仍工作、全屏打开/ESC 关闭、下载调用 mock
- CodeBlockView 测试：特殊视图只出现一套工具栏、标题正确、无双边框
- 手动：浅色/深色、窄窗口、长表格、宽图、流式输出中不闪烁
- `pnpm typecheck`、相关 renderer 测试、`pnpm i18n:check`

## 风险

- 全屏 portal 与聊天虚拟列表的 transform 叠层：用 portal 到 body 规避
- 流式输出时 BlockCard 频繁重渲染：memo + 只在展开时创建 portal
- 下载 PNG 对跨域图片/阴影 DOM 的限制：失败时 toast 提示，不静默
