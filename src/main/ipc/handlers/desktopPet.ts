import { application } from '@application'
import { synthesizeEdgeSpeech } from '@main/services/desktopPet/petSpeechEdge'
import type { desktopPetRequestSchemas } from '@shared/ipc/schemas/desktopPet'
import type { IpcHandlersFor } from '@shared/ipc/types'

/**
 * Desktop pet handlers — thin delegates to DesktopPetService, where window
 * lifecycle + appearance policy lives.
 */
export const desktopPetHandlers: IpcHandlersFor<typeof desktopPetRequestSchemas> = {
  'desktop_pet.show': async () => {
    application.get('DesktopPetService').showPet()
  },
  'desktop_pet.hide': async () => {
    application.get('DesktopPetService').hidePet()
  },
  'desktop_pet.toggle': async () => {
    application.get('DesktopPetService').togglePet()
  },
  'desktop_pet.close': async () => {
    application.get('DesktopPetService').closePet()
  },
  'desktop_pet.set_opacity': async ({ opacity }) => {
    application.get('DesktopPetService').setOpacity(opacity)
  },
  'desktop_pet.set_scale': async ({ scale }) => {
    application.get('DesktopPetService').setScale(scale)
  },
  'desktop_pet.set_input_lock': async ({ locked }) => {
    application.get('DesktopPetService').setInputLock(locked)
  },
  'desktop_pet.set_hit_mask': async ({ cols, rows, cells }) => {
    application.get('DesktopPetService').setHitMask({ cols, rows, cells })
  },
  'desktop_pet.drag_start': async ({ screenX, screenY }) => {
    application.get('DesktopPetService').dragStart(screenX, screenY)
  },
  'desktop_pet.drag_move': async ({ screenX, screenY }) => {
    application.get('DesktopPetService').dragMove(screenX, screenY)
  },
  'desktop_pet.drag_end': async () => {
    application.get('DesktopPetService').dragEnd()
  },
  'desktop_pet.open_main_window': async () => {
    application.get('DesktopPetService').openMainWindow()
  },
  'desktop_pet.wander': async () => {
    application.get('DesktopPetService').wander()
  },
  'desktop_pet.walk_to': async ({ x, y }) => {
    application.get('DesktopPetService').walkTo({ x, y })
  },
  'desktop_pet.stop_walk': async () => {
    application.get('DesktopPetService').stopWalking()
  },
  'desktop_pet.chase_cursor': async () => {
    application.get('DesktopPetService').chaseCursor()
  },
  'desktop_pet.dash_to_edge': async () => {
    application.get('DesktopPetService').dashToEdge()
  },
  'desktop_pet.snap_corner': async ({ corner }) => {
    application.get('DesktopPetService').snapToCorner(corner)
  },
  'desktop_pet.reload': async () => {
    await application.get('DesktopPetService').reloadPet()
  },
  'desktop_pet.speak_edge': async ({ text, voice }) => {
    // 合成放在主进程：渲染进程的 WebSocket Origin 被固定成 `file://`，服务端会掐断。
    const audio = await synthesizeEdgeSpeech(text, voice)
    return { audio: audio.toString('base64') }
  },
  'desktop_pet.reset_position': async () => {
    application.get('DesktopPetService').resetPosition()
  },
  'desktop_pet.notify': async ({ type, title, message }) => {
    await application.get('DesktopPetService').notifyForPet(type, title, message)
  },
  'desktop_pet.weather': async ({ city }) => application.get('DesktopPetService').weather(city),
  'desktop_pet.wallet_list': async () => ({ sources: await application.get('DesktopPetService').walletList() }),
  'desktop_pet.wallet_save': async (input) => ({
    source: await application.get('DesktopPetService').walletSave(input)
  }),
  'desktop_pet.wallet_delete': async ({ id }) => {
    await application.get('DesktopPetService').walletDelete(id)
  },
  'desktop_pet.wallet_refresh': async ({ id }) => ({
    source: await application.get('DesktopPetService').walletRefresh(id)
  }),
  'desktop_pet.wallet_refresh_all': async () => ({
    sources: await application.get('DesktopPetService').walletRefreshAll()
  }),
  'desktop_pet.baifan_begin': async () => {
    await application.get('DesktopPetService').baifanBegin()
  },
  'desktop_pet.baifan_end': async ({ score }) => {
    await application.get('DesktopPetService').baifanEnd(score)
  }
}
