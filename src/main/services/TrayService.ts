import { win32 } from 'node:path'

import type { MenuItemConstructorOptions } from 'electron'
import { Menu, nativeImage, nativeTheme, Tray } from 'electron'
import { v5 as uuidv5 } from 'uuid'

import { application } from '@application'
import { loggerService } from '@logger'
import { type Activatable, BaseService, DependsOn, Injectable, Phase, ServicePhase } from '@main/core/lifecycle'
import { isLinux, isMac, isWin } from '@main/core/platform'
import { getNormalizedExecutablePath } from '@main/core/preboot/userDataLocation'
import { t } from '@main/i18n'
import { getApplicationId } from '@main/utils/appEdition'
import { isRunningWindowsExecutableSigned } from '@main/utils/windowsExecutableSignature'

import icon from '../../../build/tray_icon.png?asset'
import iconDark from '../../../build/tray_icon_dark.png?asset'
import iconLight from '../../../build/tray_icon_light.png?asset'

const logger = loggerService.withContext('TrayService')

/** Stable notification-area identity for Explorer (see #21294, #21484). */
function getWindowsTrayGuid(): string {
  const executablePath = win32.resolve(getNormalizedExecutablePath()).toLowerCase()
  return uuidv5(`${getApplicationId()}:${executablePath}`, uuidv5.URL)
}

function shouldUseWindowsTrayGuid(): boolean {
  // Explorer keys the notification-area entry by this GUID. When the entry goes stale — a
  // force-killed instance, or an install that moved to another path — the live tray registers
  // under a GUID Explorer already holds and simply draws nothing: no icon, not even in the
  // overflow, while `Tray` and `nativeImage` both report success. Unsigned builds therefore
  // register by executable path instead, the same rule portable nightlies already needed.
  return isRunningWindowsExecutableSigned()
}

@Injectable('TrayService')
@ServicePhase(Phase.WhenReady)
@DependsOn(['ComputerUseService'])
export class TrayService extends BaseService implements Activatable {
  private tray: Tray | null = null
  private contextMenu: Menu | null = null

  protected async onInit() {
    this.watchConfigChanges()
    this.registerDisposable(
      application.get('ComputerUseService').onControlsChanged(() => {
        void this.syncVisibility().catch((error) => logger.error('Failed to update control tray', error))
      })
    )
  }

  protected async onReady() {
    if (application.get('PreferenceService').get('app.tray.enabled')) {
      await this.activate()
    }
  }

  /**
   * `icon` is a white plate with a dark compass, so it stays legible on light and dark taskbars;
   * Windows gets exactly that and nothing theme-dependent. macOS template images only use the
   * alpha channel, so their light/dark pair is about the Dock, not this glyph.
   */
  private trayIconPath(): string {
    if (isMac) return nativeTheme.shouldUseDarkColors ? iconLight : iconDark
    return icon
  }

  onActivate(): void {
    const iconPath = this.trayIconPath()
    const tray = isWin && shouldUseWindowsTrayGuid() ? new Tray(iconPath, getWindowsTrayGuid()) : new Tray(iconPath)

    logger.info('Tray created', {
      icon: iconPath,
      darkUi: nativeTheme.shouldUseDarkColors,
      // An asset that failed to load still produces a Tray; it just draws nothing.
      emptyImage: nativeImage.createFromPath(iconPath).isEmpty()
    })

    if (isWin) {
      tray.setImage(iconPath)
    } else if (isMac) {
      const image = nativeImage.createFromPath(iconPath)
      const resizedImage = image.resize({ width: 16, height: 16 })
      resizedImage.setTemplateImage(true)
      tray.setImage(resizedImage)
    } else if (isLinux) {
      const image = nativeImage.createFromPath(iconPath)
      const resizedImage = image.resize({ width: 16, height: 16 })
      tray.setImage(resizedImage)
    }

    this.tray = tray

    this.updateContextMenu()

    if (isLinux) {
      this.tray.setContextMenu(this.contextMenu)
    }

    this.tray.setToolTip('天枢')

    this.tray.on('right-click', () => {
      if (this.contextMenu) {
        this.tray?.popUpContextMenu(this.contextMenu)
      }
    })

    this.tray.on('click', () => {
      const preferenceService = application.get('PreferenceService')
      const quickAssistantEnabled = preferenceService.get('feature.quick_assistant.enabled')
      const clickTrayToShowQuickAssistant = preferenceService.get('feature.quick_assistant.click_tray_to_show')

      if (quickAssistantEnabled && clickTrayToShowQuickAssistant) {
        application.get('QuickAssistantService').showQuickAssistant()
      } else {
        application.get('MainWindowService').showMainWindow()
      }
    })

    // Switching Windows between light and dark mode repaints the taskbar under a fixed glyph.
    nativeTheme.on('updated', this.handleThemeChange)
  }

  onDeactivate(): void {
    nativeTheme.off('updated', this.handleThemeChange)
    if (this.tray) {
      this.tray.destroy()
      this.tray = null
    }
    this.contextMenu = null
  }

  /** macOS keeps a light/dark pair for its menu bar; Windows has one dual-tone glyph. */
  private handleThemeChange = (): void => {
    if (!this.tray || !isMac) return
    const iconPath = this.trayIconPath()
    const image = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    image.setTemplateImage(true)
    this.tray.setImage(image)
    logger.info('Tray glyph updated for the new theme', { icon: iconPath })
  }

  private updateContextMenu() {
    const preferenceService = application.get('PreferenceService')
    const quickAssistantEnabled = preferenceService.get('feature.quick_assistant.enabled')
    const desktopPetEnabled = preferenceService.get('feature.desktop_pet.enabled')
    const selectionAssistantEnabled = preferenceService.get('feature.selection.enabled')

    const template = [
      {
        label: t('tray.show_window'),
        click: () => application.get('MainWindowService').showMainWindow()
      },
      quickAssistantEnabled && {
        label: t('tray.show_quick_assistant'),
        click: () => application.get('QuickAssistantService').showQuickAssistant()
      },
      desktopPetEnabled && {
        label: t('tray.show_desktop_pet'),
        click: () => {
          void application.get('DesktopPetService').revealPet()
        }
      },
      (isWin || isMac) && {
        label: t('selection.name') + (selectionAssistantEnabled ? ' - On' : ' - Off'),
        click: () => {
          application.get('SelectionService').toggleEnabled()
          this.updateContextMenu()
        }
      },
      ...this.computerUseMenu(),
      { type: 'separator' },
      {
        label: t('tray.quit'),
        click: () => this.quit()
      }
    ].filter(Boolean) as MenuItemConstructorOptions[]

    this.contextMenu = Menu.buildFromTemplate(template)
    if (isLinux) this.tray?.setContextMenu(this.contextMenu)
  }

  private computerUseMenu(): MenuItemConstructorOptions[] {
    const service = application.get('ComputerUseService')
    const controls = service.getControls()
    if (!controls.length) return []
    const statusLabels = {
      opening: t('tray.computer_use.opening'),
      active: t('tray.computer_use.active'),
      stopping: t('tray.computer_use.stopping'),
      stopped: t('tray.computer_use.stopped'),
      unconfirmed: t('tray.computer_use.unconfirmed')
    }
    return [
      {
        label: t('tray.computer_use.title'),
        submenu: [
          ...controls.map(
            (control): MenuItemConstructorOptions => ({
              label: t('tray.computer_use.entry', {
                app: (control.appName ?? t('tray.computer_use.all_apps')).replaceAll('&', '&&'),
                task: control.label.replaceAll('&', '&&'),
                status: statusLabels[control.status]
              }),
              submenu: [
                {
                  label: control.status === 'stopped' ? t('tray.computer_use.allow') : t('tray.computer_use.stop'),
                  enabled: ['opening', 'active', 'stopped'].includes(control.status),
                  click: () => {
                    if (control.status === 'stopped') service.allowControl(control.ownerId, control.appId)
                    else if (control.appId) void service.stopApp(control.ownerId, control.appId)
                  }
                }
              ]
            })
          ),
          { type: 'separator' },
          {
            label: t('tray.computer_use.stop_all'),
            enabled: controls.some((control) => ['opening', 'active'].includes(control.status)),
            click: () => {
              void service.stopAll()
            }
          }
        ]
      }
    ]
  }

  private async syncVisibility(): Promise<void> {
    const needed =
      application.get('PreferenceService').get('app.tray.enabled') ||
      application.get('ComputerUseService').getControls().length > 0
    if (needed) {
      await this.activate()
      this.updateContextMenu()
    } else await this.deactivate()
  }

  private watchConfigChanges() {
    const preferenceService = application.get('PreferenceService')
    this.registerDisposable(
      preferenceService.subscribeChange('app.tray.enabled', () => {
        void this.syncVisibility().catch((error) => logger.error('Failed to update tray visibility', error))
      })
    )
    this.registerDisposable(
      preferenceService.subscribeChange('app.language', () => {
        if (this.isActivated) this.updateContextMenu()
      })
    )
    this.registerDisposable(
      preferenceService.subscribeChange('feature.quick_assistant.enabled', () => {
        if (this.isActivated) this.updateContextMenu()
      })
    )
    this.registerDisposable(
      preferenceService.subscribeChange('feature.desktop_pet.enabled', () => {
        if (this.isActivated) this.updateContextMenu()
      })
    )
    this.registerDisposable(
      preferenceService.subscribeChange('feature.selection.enabled', () => {
        if (this.isActivated) this.updateContextMenu()
      })
    )
  }

  private quit() {
    application.quit()
  }
}
