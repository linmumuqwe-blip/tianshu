# Chat Block Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wrap chat Markdown tables and Mermaid/PlantUML/SVG/ECharts diagrams in a consistent card with a title bar and hover/focus actions, without changing model output or Markdown syntax.

**Architecture:** Add a small `BlockCard` primitive (header, actions, portal fullscreen) under `src/renderer/components/BlockCard`. Wrap the existing `MarkdownTable` and the `CodeBlockView` special-view branch. Reuse existing copy/export/download/expand handlers; no parser or renderer replacement.

**Tech Stack:** React 19, TypeScript, Tailwind tokens, `html-to-image`, Vitest, @testing-library/react, @testing-library/user-event.

**Spec:** `docs/superpowers/specs/2026-11-21-chat-block-cards-design.md`

## Global Constraints

- No new Markdown syntax; no ```config / ```flow DSL.
- Card title is always visible; action buttons are visible but muted, and become prominent on hover/focus-within.
- Table actions: copy, export Excel, download PNG, fullscreen. Diagram actions: reuse the existing `CodeToolbar` (copy/download/expand); do not add a second toolbar.
- Use existing color tokens (`--border`, `--background`, `--muted-foreground`, `--accent`); no hard-coded light/dark colors.
- Add new i18n keys to every renderer locale (17 files), sorted by key.
- Keep upstream-shared file edits minimal: `MarkdownTable.tsx`, `CodeBlockView.tsx`, `CodeToolbar.tsx`.

## Review Focus

- A table with no host actions (plain Markdown, tests) must still render, with a title but no host-only buttons.
- Fullscreen must not trap the page or leak body scroll; Escape and backdrop click both close, focus returns to the trigger.
- A diagram still renders exactly once and shows exactly one toolbar after the branch change.
- Download PNG must not run during streaming; a failed capture shows a toast, never a silent no-op.
- Narrow chat panes: header title truncates, actions remain reachable, table scroll stays inside the card.

---

### Task 1: BlockCard primitives

**Files:**
- Create: `src/renderer/components/BlockCard/BlockCard.tsx`
- Create: `src/renderer/components/BlockCard/BlockHeader.tsx`
- Create: `src/renderer/components/BlockCard/BlockActionButton.tsx`
- Create: `src/renderer/components/BlockCard/index.ts`
- Test: `src/renderer/components/BlockCard/__tests__/BlockCard.test.tsx`

**Interfaces:**
- Consumes: React, `createPortal` from `react-dom`, `cn` from `@renderer/utils/style`, lucide `Maximize2`/`X`.
- Produces:

~~~tsx
export interface BlockActionButtonProps {
  label: string
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
}

export interface BlockHeaderProps {
  title: React.ReactNode
  icon?: React.ReactNode
  actions?: React.ReactNode
  onClose?: () => void
  closeLabel?: string
}

export interface BlockCardProps {
  title: React.ReactNode
  icon?: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  contentClassName?: string
  expandable?: boolean
  expandLabel?: string
  dialogLabel?: string
}
~~~

- [ ] **Step 1: Write the failing test**

Test name: `renders a title and action, and opens/closes fullscreen`.

Assertions:
- Render `<BlockCard title="表格" actions={<BlockActionButton label="复制" icon={<span />} onClick={onCopy} />} expandable expandLabel="全屏" dialogLabel="表格">`.
- `screen.getByText('表格')` is visible.
- Click `复制`; `onCopy` called once.
- Click `全屏`; `screen.getByRole('dialog')` exists.
- Press Escape; dialog gone.
- Add a second case: click the close button (name `common.close`) closes the dialog.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run --project renderer src/renderer/components/BlockCard/__tests__/BlockCard.test.tsx`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the primitives**

`BlockActionButton`: native `<button type="button">`, 24×24, `rounded-md`, muted icon, `hover:bg-accent`, `aria-label` and `title`, `disabled:opacity-40`.

`BlockHeader`: `h-9`, `border-b border-border-subtle`, `px-3`, title left with optional icon, actions right, optional close button. Title container `min-w-0 truncate`.

`BlockCard`: wrapper `rounded-xl border-[0.5px] border-border bg-background overflow-hidden`; header; content `contentClassName`. When `expandable`:
- state `expanded`.
- Inline header gets a `Maximize2` action with `expandLabel`.
- Expanded: `createPortal` a `fixed inset-0 z-50 bg-black/40 p-4` backdrop with a `role="dialog" aria-modal="true" aria-label={dialogLabel}` panel `max-w-6xl w-full max-h-full flex flex-col`; same header with `onClose` and `X`.
- `useEffect` on expanded: save `document.activeElement`, focus close button, add `keydown` Escape, set `document.body.style.overflow = 'hidden'`; restore all on cleanup.
- Backdrop `onMouseDown` closes only when `event.target === event.currentTarget`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run --project renderer src/renderer/components/BlockCard/__tests__/BlockCard.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add src/renderer/components/BlockCard
git commit -m "feat(chat): add block card primitives"
~~~

---

### Task 2: Table card integration

**Files:**
- Modify: `src/renderer/components/markdown/MarkdownTable.tsx`
- Test: `src/renderer/components/markdown/__tests__/MarkdownTable.test.tsx`

**Interfaces:**
- Consumes: `BlockCard`, `BlockActionButton` from `@renderer/components/BlockCard`; `toPng` from `html-to-image`.
- Produces: same `MarkdownTable` export; no API change.

- [ ] **Step 1: Write the failing tests**

Extend `MarkdownTable.test.tsx`:
- Test `renders the table as a card with copy, Excel, PNG and fullscreen actions`: render with `MarkdownHostProvider copyRichContent/exportTableAsExcel`; expect buttons named `common.copy`, `common.export.excel`, `chat.block.download_png`, `chat.block.fullscreen`.
- Test `downloads the table as PNG`: mock `html-to-image` with `toPng: vi.fn().mockResolvedValue('data:image/png;base64,x')`; spy `HTMLAnchorElement.prototype.click`; click `chat.block.download_png`; expect `toPng` called with the table element, and `click` called.
- Update `shows table content without actions when no host provides them` to assert `screen.queryByRole('button')` is empty (keep title visible).
- Test `opens the table in fullscreen`: click `chat.block.fullscreen`; expect dialog; Escape closes.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm exec vitest run --project renderer src/renderer/components/markdown/__tests__/MarkdownTable.test.tsx`
Expected: FAIL — missing card/actions.

- [ ] **Step 3: Implement**

- Import `Download`, `Maximize2` (or use BlockCard's built-in expand), `toPng`; import `BlockCard`, `BlockActionButton`.
- Compute `hasHostActions = canCopyTable || canExportExcel`.
- Replace the outer `div.table-wrapper` with `BlockCard title={t('chat.block.table')} icon={<TableIcon />} expandable={hasHostActions} expandLabel={t('chat.block.fullscreen')} dialogLabel={t('chat.block.table')} actions={hasHostActions ? (...) : undefined}`.
- Keep the existing table markup and cell classes inside `children`.
- Move copy/export handlers into `BlockActionButton` actions; keep `copied` check icon.
- `handleDownloadPng`: if no `tableRef.current` return; `toPng(tableRef.current, { backgroundColor: getComputedStyle(document.body).backgroundColor || '#fff', pixelRatio: 2 })`; create `<a download="table-<timestamp>.png">`, click, remove. Catch → `actions?.notifyError?.(t('message.error.table.invalid'))` and log.
- Remove the old absolute hover toolbar; do not render two toolbars.
- Preserve `data-testid`/table semantics.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm exec vitest run --project renderer src/renderer/components/markdown/__tests__/MarkdownTable.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add src/renderer/components/markdown/MarkdownTable.tsx src/renderer/components/markdown/__tests__/MarkdownTable.test.tsx
git commit -m "feat(chat): render tables as block cards"
~~~

---

### Task 3: Diagram card integration

**Files:**
- Modify: `src/renderer/components/CodeToolbar/CodeToolbar.tsx`
- Modify: `src/renderer/components/CodeBlockView/CodeBlockView.tsx`
- Create: `src/renderer/components/CodeBlockView/specialViewTitles.ts`
- Test: `src/renderer/components/CodeBlockView/__tests__/specialViewTitles.test.ts`
- Test: `src/renderer/components/CodeBlockView/__tests__/CodeBlockView.test.tsx`

**Interfaces:**
- Produces: `specialViewTitleKey(language: string): 'chat.block.diagram' | 'chat.block.chart'` — `mermaid` → `chat.block.diagram`; `plantuml`, `svg`, `echarts`, `dot`, `graphviz` → `chat.block.chart`.
- `CodeToolbar` gains optional `inline?: boolean`; when true, render the same tools in a `flex h-6 items-center gap-1` row without the sticky/absolute wrapper.

- [ ] **Step 1: Write failing tests**

`specialViewTitles.test.ts`:
~~~ts
expect(specialViewTitleKey('mermaid')).toBe('chat.block.diagram')
expect(specialViewTitleKey('plantuml')).toBe('chat.block.chart')
expect(specialViewTitleKey('javascript')).toBe('chat.block.chart')
~~~

`CodeBlockView.test.tsx` add:
- Mock `@renderer/components/Preview/MermaidPreview` to `() => <div data-testid="mermaid-preview" />`.
- Render `<CodeBlockView language="mermaid" editable={false}>graph TD; A-->B;</CodeBlockView>`.
- Assert `screen.getByText('chat.block.diagram')` exists.
- Assert exactly one toolbar region: `screen.getAllByRole('button')` includes copy/download/expand once (or assert `document.querySelectorAll('.code-toolbar')` length 1).
- Assert `data-testid="mermaid-preview"` exists once.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm exec vitest run --project renderer src/renderer/components/CodeBlockView/__tests__/specialViewTitles.test.ts src/renderer/components/CodeBlockView/__tests__/CodeBlockView.test.tsx`
Expected: FAIL — helper missing / no card title.

- [ ] **Step 3: Implement**

- Add helper file.
- `CodeToolbar`: extract the inner button row into a variable; if `inline`, return `<div className="flex h-6 items-center gap-1">{...}</div>`; otherwise return the current sticky/absolute wrapper unchanged.
- `CodeBlockView`: when `isInSpecialView`, render:
~~~tsx
<BlockCard
  title={t(specialViewTitleKey(language))}
  actions={showToolbar ? <CodeToolbar tools={tools} inline /> : undefined}
  contentClassName="..."
>
  {renderContent}
</BlockCard>
~~~
and skip the old `renderHeader` + floating `CodeToolbar` for that branch. Keep the existing outer border logic for non-special and split modes. Ensure `showToolbar=false` omits actions.
- Do not show BlockCard fullscreen; the existing expand tool remains in the inline toolbar.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm exec vitest run --project renderer src/renderer/components/CodeBlockView/__tests__/specialViewTitles.test.ts src/renderer/components/CodeBlockView/__tests__/CodeBlockView.test.tsx src/renderer/components/CodeToolbar/__tests__/CodeToolbar.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add src/renderer/components/CodeToolbar/CodeToolbar.tsx src/renderer/components/CodeBlockView
git commit -m "feat(chat): render diagrams as block cards"
~~~

---

### Task 4: i18n, full verification, release note

**Files:**
- Modify: `src/renderer/i18n/locales/*.json` (17 files)
- Modify: `更新日志.md` (one bullet under 2.2.24 or current unreleased section)

**Interfaces:**
- Keys: `chat.block.table`, `chat.block.diagram`, `chat.block.chart`, `chat.block.download_png`, `chat.block.fullscreen`.

- [ ] **Step 1: Add the keys**

Insert each key in sorted order into every renderer locale. Use English values for non-Chinese locales until translated:
- `chat.block.table` = 表格 / Table
- `chat.block.diagram` = 流程图 / Flowchart
- `chat.block.chart` = 图表 / Chart
- `chat.block.download_png` = 下载图片 / Download image
- `chat.block.fullscreen` = 全屏 / Fullscreen

- [ ] **Step 2: Run i18n check**

Run: `pnpm i18n:check`
Expected: PASS.

- [ ] **Step 3: Run typecheck**

Run: `pnpm typecheck`
Expected: exit 0.

- [ ] **Step 4: Run targeted renderer tests**

Run: `pnpm exec vitest run --project renderer src/renderer/components/BlockCard src/renderer/components/markdown/__tests__/MarkdownTable.test.tsx src/renderer/components/CodeBlockView/__tests__/CodeBlockView.test.tsx`
Expected: PASS.

- [ ] **Step 5: Add a release note bullet**

Add one bullet to the unreleased/next version section in `更新日志.md`: chat tables and diagrams now render as cards with copy/export/download/fullscreen, no new syntax.

- [ ] **Step 6: Commit**

~~~bash
git add src/renderer/i18n/locales 更新日志.md
git commit -m "docs(i18n): add chat block card labels"
~~~
