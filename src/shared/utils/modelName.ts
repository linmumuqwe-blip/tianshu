/**
 * Model ids from OpenAI-compatible servers are sometimes filesystem paths: llama-server reports the
 * `.gguf` path as the model id unless it was started with `--alias`. Tianshu stores that id as the
 * model name, so the selector and every model list show `D:\models\....gguf` instead of a name.
 *
 * Shorten only values that really look like a path, so ordinary `vendor/model` ids
 * (`meta-llama/Llama-3-8B`, `Qwen/Qwen3-8B`) keep their prefix.
 */
const WINDOWS_ABSOLUTE = /^[A-Za-z]:[\\/]/
const GGUF_SUFFIX = /\.gguf$/i

export function looksLikeModelPath(value: string): boolean {
  const name = value.trim()
  if (!name) return false
  return WINDOWS_ABSOLUTE.test(name) || name.startsWith('/') || name.includes('\\') || GGUF_SUFFIX.test(name)
}

export function displayModelName(name: string): string {
  if (!looksLikeModelPath(name)) return name
  const base = name.trim().split(/[\\/]/).pop() ?? name
  const withoutExtension = base.replace(GGUF_SUFFIX, '')
  return withoutExtension || name
}
