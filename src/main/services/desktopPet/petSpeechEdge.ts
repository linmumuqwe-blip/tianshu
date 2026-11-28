/**
 * Edge 在线语音：把一句话合成成 mp3 字节。
 *
 * 桌宠默认用它说话——应用内自带的 Windows 系统语音是桌面版 Huihui，读起来发闷；
 * 这套在线音色是神经语音，与 DSH 桌宠用的是同一组嗓子。
 *
 * 只能跑在主进程：服务端会校验 Origin，浏览器里被固定成 `file://` 会被直接掐断，
 * 而这里可以用 `ws` 带上朗读客户端自己的 Origin 头。
 * @module desktopPet/petSpeechEdge
 */
import { createHash, randomBytes } from 'node:crypto'

import WebSocket from 'ws'

import { loggerService } from '@logger'

const logger = loggerService.withContext('petSpeechEdge')

/** 服务端的公开客户端令牌，所有 Edge 朗读客户端共用这一个。 */
const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'

/** 合成端点；旧的 `speech.platform.bing.com` 已不接受新的鉴权参数。 */
const SYNTHESIS_URL = 'wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1'

/** 鉴权头里的客户端版本，服务端会与 Sec-MS-GEC 一起校验。 */
const GEC_VERSION = '1-155.0.4283.45'

/** 24kHz 单声道 48kbps：念台词够用，体积也小。 */
const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3'

/** 一次合成的总上限；超时按失败处理，调用方回退系统语音。 */
const SYNTHESIS_TIMEOUT_MS = 20_000

/**
 * 朗读客户端自己的握手头。
 *
 * `Origin` 是必须的：服务端只认这个扩展来源，缺了或换成别的会被 403 / 1006 掐断。
 */
const HANDSHAKE_HEADERS = {
  Pragma: 'no-cache',
  'Cache-Control': 'no-cache',
  Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
  'Accept-Encoding': 'gzip, deflate, br',
  'Accept-Language': 'en-US,en;q=0.9'
}

/** 受支持的音色 short name；不在清单里时退回第一个。 */
export const EDGE_VOICE_IDS = [
  'zh-CN-XiaoyiNeural',
  'zh-CN-XiaoxiaoNeural',
  'zh-CN-YunxiNeural',
  'zh-CN-YunjianNeural'
] as const

/** 默认音色。 */
export const DEFAULT_EDGE_VOICE = EDGE_VOICE_IDS[0]

/** 32 位十六进制随机 id，既做连接 id 也做请求 id。 */
function randomId(): string {
  return randomBytes(16).toString('hex').toUpperCase()
}

/**
 * 生成 `Sec-MS-GEC` 鉴权参数。
 *
 * 取当前时间（向下取整到 300 秒）× 10^7 的 Windows 时间刻度，拼接客户端令牌后取 SHA-256。
 * 服务端按同一个 300 秒窗口校验，本机时钟偏差超过 5 分钟就会被拒——届时按失败回退。
 */
function securityToken(): string {
  const seconds = Math.floor(Date.now() / 1000) + 11_644_473_600
  const rounded = seconds - (seconds % 300)
  return createHash('sha256')
    .update(`${rounded * 10_000_000}${TRUSTED_CLIENT_TOKEN}`, 'ascii')
    .digest('hex')
    .toUpperCase()
}

/** 转义 SSML 文本；`&` 不转会毁掉整段标记。 */
function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 拼一句 SSML；语速用百分比表达，`+0%` 是原速。 */
function buildSsml(text: string, voiceId: string, ratePercent: number): string {
  const rate = `${ratePercent >= 0 ? '+' : ''}${ratePercent}%`
  return (
    "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'>" +
    `<voice name='${voiceId}'><prosody pitch='+0Hz' rate='${rate}' volume='+0%'>${escapeXml(text)}</prosody></voice>` +
    '</speak>'
  )
}

/** 从二进制帧里剥掉「2 字节头长度 + 头文本」，剩下的是 mp3 片段。 */
function audioBody(frame: Buffer): Buffer | null {
  if (frame.length < 2) return null
  const headerLength = frame.readUInt16BE(0)
  const start = 2 + headerLength
  if (start >= frame.length) return null
  return frame.subarray(start)
}

/**
 * 合成一句话。
 *
 * @param text - 要念的正文，调用方负责截断长度。
 * @param voiceId - 音色 short name；不在清单里时按默认音色处理。
 * @param options - `rate` 是语速百分比（0 = 原速）。
 * @returns mp3 字节；空音频或任何协议失败都抛错。
 */
export async function synthesizeEdgeSpeech(
  text: string,
  voiceId: string,
  options: { rate?: number } = {}
): Promise<Buffer> {
  const trimmed = text.trim()
  if (!trimmed) throw new Error('empty_text')

  const voice = (EDGE_VOICE_IDS as readonly string[]).includes(voiceId) ? voiceId : DEFAULT_EDGE_VOICE
  const url =
    `${SYNTHESIS_URL}?Ocp-Apim-Subscription-Key=${TRUSTED_CLIENT_TOKEN}` +
    `&Sec-MS-GEC=${securityToken()}` +
    `&Sec-MS-GEC-Version=${GEC_VERSION}` +
    `&ConnectionId=${randomId()}`

  return await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    let settled = false
    const socket = new WebSocket(url, { headers: HANDSHAKE_HEADERS })

    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.terminate()
      } catch {
        // 已断开：忽略
      }
      if (error) {
        reject(error)
        return
      }
      if (chunks.length === 0) {
        reject(new Error('empty_audio'))
        return
      }
      resolve(Buffer.concat(chunks))
    }

    const timer = setTimeout(() => finish(new Error('timeout')), SYNTHESIS_TIMEOUT_MS)

    socket.on('open', () => {
      const timestamp = new Date().toUTCString()
      socket.send(
        `X-Timestamp:${timestamp}\r\n` +
          'Content-Type:application/json; charset=utf-8\r\n' +
          'Path:speech.config\r\n\r\n' +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                  outputFormat: OUTPUT_FORMAT
                }
              }
            }
          })
      )
      socket.send(
        `X-RequestId:${randomId()}\r\n` +
          'Content-Type:application/ssml+xml\r\n' +
          `X-Timestamp:${timestamp}\r\n` +
          'Path:ssml\r\n\r\n' +
          buildSsml(trimmed, voice, Math.round(options.rate ?? 0))
      )
    })

    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (!isBinary) {
        // 文本帧是协议信令；只有 turn.end 表示这一句合成完了。
        if (data.toString().includes('Path:turn.end')) finish()
        return
      }
      const body = audioBody(data)
      if (body) chunks.push(body)
    })

    socket.on('error', (error: Error) => {
      logger.warn('edge speech failed', error)
      finish(error)
    })
    socket.on('close', () => finish(new Error('socket_closed')))
  })
}
