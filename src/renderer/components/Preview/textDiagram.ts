export interface TextDiagramNode {
  lines: string[]
}

const BOX_TOP = /^\s*[┌╭][─-]+[┐╮]\s*$|^\s*\+(?:[-=]+\+)+\s*$/
const BOX_BOTTOM = /^\s*[└╰][─-]+[┘╯]\s*$|^\s*\+(?:[-=]+\+)+\s*$/
const SIDE = /^\s*[│|](.*?)[│|]\s*$/
const ARROW = /[▼↓→]|(?:^|\s)(?:v|V)(?:\s|$)|->/

/**
 * Recognise the common vertical box-and-arrow ASCII diagram and return its
 * box labels in reading order. Returns null for anything else, so ordinary
 * text code blocks are left alone.
 */
export function parseTextDiagram(source: string): TextDiagramNode[] | null {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  if (!ARROW.test(source)) return null

  const nodes: TextDiagramNode[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (!BOX_TOP.test(line)) {
      index += 1
      continue
    }

    // Side-by-side boxes are a different layout; do not guess their columns.
    if ((line.match(/[┌╭]/g)?.length ?? 0) > 1) return null

    const contents: string[] = []
    let cursor = index + 1
    while (cursor < lines.length && !BOX_BOTTOM.test(lines[cursor])) {
      const match = lines[cursor].match(SIDE)
      if (match) {
        contents.push(match[1].trim())
      } else if (lines[cursor].trim() !== '') {
        break
      }
      cursor += 1
    }

    if (cursor >= lines.length || !BOX_BOTTOM.test(lines[cursor]) || contents.length === 0) {
      index += 1
      continue
    }

    nodes.push({ lines: contents.filter((content) => content.length > 0) })
    index = cursor + 1
  }

  return nodes.length >= 2 ? nodes : null
}
