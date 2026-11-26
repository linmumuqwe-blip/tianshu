# Agent Note: Desktop Pet

Status: proposed

English | [中文](2026-11-26-desktop-pet.zh.md)

## Problem

Tianshu is an AI workstation whose work happens inside a single main window; during long agent runs the user gets no ambient signal on the desktop. A desktop companion can surface status and offer a quick entry back into the app without stealing focus. The build must reuse the existing window/IPC/preference infrastructure rather than introduce a second application shell.

## Proposal

### Architecture

Add a new `WindowType.DesktopPet` singleton registered in `windowRegistry.ts`: frameless, transparent, always-on-top, skip-taskbar, `rememberBounds` for position persistence, with the same alwaysOnTop level + cross-workspace behavior used by other floating helpers. `DesktopPetService` (Phase.WhenReady, Activatable) owns the feature policy: the `feature.desktop_pet.enabled` preference drives activate/deactivate of the window (mirroring `QuickAssistantService`), and IPC commands drive show/hide/toggle/close, opacity, scale, and opening the main window.

Commands go through the IpcApi standard: a new `desktop_pet` domain in `src/shared/ipc/schemas/desktopPet.ts` plus thin handlers in `src/main/ipc/handlers/desktopPet.ts`, composed into the global schema/handler maps. The renderer is a standalone window bundle under `src/renderer/windows/desktopPet/` (index.html + entryPoint + App + sprite), registered as a new HTML entry in `electron.vite.config.ts`. A settings section at `/settings/desktop-pet` exposes the enable switch, opacity, size, and fullscreen auto-hide.

### Animation and interaction

The sprite is a transparent PNG (background removed, hair/wing/tail detail preserved) animated with CSS keyframes. Mood follows real app activity: `TraceConsoleService` fires a typed `onProgress` event for every accepted download/install/index/translate update, `DesktopPetService` forwards it to the pet window as `desktop_pet.trace_progress`, and the renderer switches between idle float/breathing, busy shiver, done jump, and error shake, with a speech-bubble caption. Single click opens a one-shot AI chat bubble that reuses the user's default model via `ai.text.generate` (no new topic); double-click opens the main window; right-click shows a small custom menu (open / hide / exit).

Click-through is dynamic: the window starts with `setIgnoreMouseEvents(true, { forward: true })` and the renderer hit-tests the PNG alpha channel on forwarded mousemove, flipping input back on only over opaque pixels. Because a CSS `-webkit-app-region: drag` strip conflicts with click-through, dragging is renderer-driven through `desktop_pet.drag_start/move/end` IPC. Re-entry after hide/close is via the system tray (`tray.show_desktop_pet` → `revealPet()`) or a global shortcut (`Ctrl/Cmd+Shift+P`, command `desktop_pet.toggle`).

### Preferences

New preference keys via `target-key-definitions.json` + generator: `feature.desktop_pet.enabled` (false), `feature.desktop_pet.opacity` (1), `feature.desktop_pet.scale` (1), `feature.desktop_pet.auto_hide_fullscreen` (true), `feature.desktop_pet.auto_launch` (false), plus the generated `shortcut.desktop_pet.toggle` binding. Position is persisted by WindowManager's `rememberBounds`, so no separate position key. There is a single OS login item: `AppService` OR-s `app.launch_on_boot` and `feature.desktop_pet.auto_launch`; on boot `DesktopPetService.onReady` reveals the pet when auto-launch is set. The generator run also surfaced an upstream default for `topic.naming.enabled`; this build intentionally keeps it `false` (no CherryAI cloud credentials), so an override in `target-key-definitions.json` preserves that fork decision across regenerations.

## Acceptance criteria

- Enabling the preference creates the pet window; disabling destroys it.
- The pet renders with a transparent background and visible idle motion; trace progress events drive busy/done/error moods.
- Transparent areas pass clicks through; opaque sprite areas accept drag, click-to-chat, double-click and right-click.
- Drag moves the window; hide/close can be undone from the tray menu or the global shortcut.
- Single click opens an AI chat bubble answered by the default model; double-click brings the main window to the front.
- Auto-launch registers a single OS login item and reveals the pet at boot.
- Opacity and scale settings take effect on the live window.
- Typecheck and build pass; all 17 locale files contain the new keys with no placeholders in this feature's keys.

## Risks

- `setIgnoreMouseEvents` (click-through) had no prior use in the repo; forward:true mousemove + alpha-mask hit testing is new and needs manual GUI validation on Windows.
- Transparent frameless windows need platform-specific flags (panel/fullscreenable:false on macOS); handled by reusing proven Screenshot/QuickAssistant options.
- Generated schema and route tree are never hand-edited; both are produced by their generators/build.
