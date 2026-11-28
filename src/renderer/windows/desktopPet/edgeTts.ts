/**
 * Edge 在线语音：把一句话合成成 mp3。
 *
 * 桌宠的「说话」原先走应用内的语音会话（Windows SAPI / 本地模型），在 Windows 上默认是
 * 桌面版 Huihui，读起来发闷。这里改为走 Edge 的在线语音——同样是无人值守的免费服务，
 * 音色是神经语音，与 DSH 桌宠用的是同一套嗓子。
 *
 * 真正的 WebSocket 握手在主进程（`@main/services/desktopPet/petSpeechEdge`）：服务端校验
 * `Origin`，渲染进程里它被固定成 `file://` 会被直接掐断。这里只负责音色清单、参数校验和
 * 把 base64 还原成字节；任何失败都抛错，由调用方回退到系统语音。
 * @module desktopPet/edgeTts
 */
import { ipcApi } from '@renderer/ipc'

/** 一个可选音色；`id` 是服务端的 short name。 */
export interface EdgeVoice {
  readonly id: string
  readonly name: string
  readonly tag: string
}

/** 四个中文音色，与 DSH 桌宠提供的清单一致；第一个是默认值。 */
export const EDGE_VOICES: readonly EdgeVoice[] = [
  { id: 'zh-CN-XiaoyiNeural', name: '晓伊', tag: '女 · 活泼' },
  { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓', tag: '女 · 通用' },
  { id: 'zh-CN-YunxiNeural', name: '云希', tag: '男 · 年轻' },
  { id: 'zh-CN-YunjianNeural', name: '云健', tag: '男 · 沉稳' }
]

/** 默认音色；清单里第一个。 */
export const DEFAULT_EDGE_VOICE = EDGE_VOICES[0].id

/** 音色 id 是否在受支持的清单里。 */
export function isEdgeVoiceId(value: string): boolean {
  return EDGE_VOICES.some((voice) => voice.id === value)
}

/**
 * 合成一句话。
 *
 * @param text - 要念的正文，调用方负责截断长度。
 * @param voiceId - 音色 short name；不在清单里时退回默认音色。
 * @returns mp3 字节；空音频或任何协议失败都抛错。
 */
export async function synthesizeEdgeSpeech(text: string, voiceId: string): Promise<Uint8Array> {
  const line = text.trim()
  if (!line) throw new Error('empty_text')

  const voice = isEdgeVoiceId(voiceId) ? voiceId : DEFAULT_EDGE_VOICE
  const { audio } = await ipcApi.request('desktop_pet.speak_edge', { text: line, voice })

  const binary = atob(audio)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  if (bytes.length === 0) throw new Error('empty_audio')
  return bytes
}
