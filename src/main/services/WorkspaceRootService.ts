import type { BrowserWindow } from 'electron'
import { app, dialog } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import {
  asWorkspaceRoot,
  firstAvailableWorkspaceDrive,
  getSystemWorkspacesRoot,
  readWorkspaceRootOverride,
  suggestedWorkspaceDirectory,
  writeWorkspaceRootOverride
} from '@main/ai/agents/workspaceRoot'
import { BaseService, DependsOn, Injectable, Phase, ServicePhase } from '@main/core/lifecycle'
import { WindowType } from '@main/core/window/types'
import { t } from '@main/i18n'

const logger = loggerService.withContext('WorkspaceRootService')

/** How long to wait for the main window before showing the picker unparented. */
const WINDOW_SHOW_TIMEOUT_MS = 8_000

/**
 * First-launch choice of the system workspace root.
 *
 * Agent sessions keep their files under `feature.agents.system_workspaces`,
 * which lives inside userData — on Windows that is the system drive, where a
 * long-lived session tree is a poor default. So the very first launch asks once
 * where the user wants it, stores the answer in `workspace-root.json` (see
 * `ai/agents/workspaceRoot`), and never asks again.
 *
 * Deliberately NOT awaited by the lifecycle: the picker is a user interaction,
 * and blocking the WhenReady phase would hold back IPC registration and leave a
 * window that cannot talk to main until the user answers. It starts as soon as
 * the main window exists instead.
 */
@Injectable('WorkspaceRootService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['MainWindowService'])
export class WorkspaceRootService extends BaseService {
  protected onReady(): void {
    void this.ensureConfigured().catch((error) => {
      // Without a stored root every consumer keeps using the registry default,
      // so a failed first launch is a degraded prompt, never a broken app.
      logger.error('Workspace root setup failed; system workspaces keep using the app default', error as Error)
    })
  }

  async ensureConfigured(): Promise<void> {
    const existing = readWorkspaceRootOverride()
    if (existing) {
      logger.info('System workspace root is set', { root: existing })
      return
    }
    if (process.env.CS_DEV_PROFILE_ROOT) {
      // Isolated dev/e2e profiles are disposable and automated: a modal picker
      // would block every unattended launch.
      logger.info('Skipping the workspace root picker for an isolated dev profile')
      return
    }

    const fallback = getSystemWorkspacesRoot()
    const picked = await this.pickDirectory(
      suggestedWorkspaceDirectory(firstAvailableWorkspaceDrive(), app.getPath('documents'))
    )
    const root = picked ? asWorkspaceRoot(picked) : fallback
    writeWorkspaceRootOverride(root)
    logger.info('System workspace root configured', { root, source: picked ? 'user' : 'default' })
  }

  /** The root new sessions use right now (override file, else the app default). */
  currentRoot(): string {
    return getSystemWorkspacesRoot()
  }

  /**
   * Ask again where session workspaces live (settings → data → workspace root).
   *
   * Deliberately separate from `ensureConfigured`: this one is user-initiated, must not
   * write anything on cancel, and returns the new root so the caller can report it.
   * Existing sessions keep their own directories; the next session resolves the new root
   * because every consumer reads `getSystemWorkspacesRoot()` instead of the registry value.
   */
  async chooseWorkspaceRoot(): Promise<string | null> {
    const picked = await this.pickDirectory(getSystemWorkspacesRoot())
    if (!picked) {
      logger.info('Workspace root change cancelled')
      return null
    }
    const root = asWorkspaceRoot(picked)
    writeWorkspaceRootOverride(root)
    logger.info('System workspace root changed', { root })
    return root
  }

  private async pickDirectory(defaultPath: string): Promise<string | null> {
    const window = await this.mainWindow()
    const options: Electron.OpenDialogOptions = {
      title: t('dialog.workspace_root.title'),
      buttonLabel: t('dialog.workspace_root.confirm'),
      defaultPath,
      properties: ['openDirectory', 'createDirectory']
    }
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  }

  private async mainWindow(): Promise<BrowserWindow | undefined> {
    const window = application.get('WindowManager').getWindowsByType(WindowType.Main)[0]
    if (!window || window.isDestroyed()) return undefined
    if (window.isVisible()) return window
    // A modal dialog shown against a hidden parent can open behind the app on
    // Windows; wait for the first show, then proceed with or without it.
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer)
        window.removeListener('show', finish)
        window.removeListener('closed', finish)
        resolve()
      }
      // `finish` only runs from the timer or an event, both of which fire after
      // this declaration has executed.
      const timer = setTimeout(finish, WINDOW_SHOW_TIMEOUT_MS)
      window.once('show', finish)
      window.once('closed', finish)
    })
    return window.isDestroyed() ? undefined : window
  }
}
