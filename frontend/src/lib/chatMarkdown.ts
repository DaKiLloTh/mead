// The chat's markdown: headings, paragraphs, fenced code, nested bullet and numbered lists, tables, rules,
// `code`, **bold** and links. Everything it returns is text, so the component draws only text nodes, and a link
// is only ever an http or https address that opens in the browser.

export type ListItem = { text: string; sub: Block[] }

export type Block =
  | { type: 'h'; level: number; text: string }
  | { type: 'p'; text: string }
  | { type: 'code'; text: string }
  | { type: 'hr' }
  | { type: 'ul'; items: ListItem[] }
  | { type: 'ol'; start: number; items: ListItem[] }
  | { type: 'table'; head: string[]; rows: string[][]; align: ('left' | 'center' | 'right' | undefined)[] }

type List = Extract<Block, { type: 'ul' | 'ol' }>

const FENCE = /^\s*```/
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
// A list number has one to three digits, so a line that opens with a year is a sentence.
const ITEM = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/
const SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)*\|?\s*$/

const indentOf = (ws: string) => ws.replace(/\t/g, '    ').length

/** The cells of one table row, without the outer pipes. A backslash keeps a pipe in its cell. */
function cells(line: string): string[] {
  let row = line.trim()
  if (row.startsWith('|')) row = row.slice(1)
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1)
  const out: string[] = []
  let cur = ''
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\' && row[i + 1] === '|') {
      cur += '|'
      i++
    } else if (row[i] === '|') {
      out.push(cur.trim())
      cur = ''
    } else cur += row[i]
  }
  out.push(cur.trim())
  return out
}

const alignOf = (cell: string) => {
  const c = cell.trim()
  const left = c.startsWith(':')
  const right = c.endsWith(':')
  return left && right ? 'center' : right ? 'right' : left ? 'left' : undefined
}

export function parseBlocks(src: string): Block[] {
  const blocks: Block[] = []
  const lines = src.replace(/\r\n/g, '\n').split('\n')
  let para: string[] = []
  // The lists being built, outermost first, with the indent each one's marker sits at.
  let stack: { indent: number; list: List }[] = []
  const flush = () => {
    if (para.length) blocks.push({ type: 'p', text: para.join(' ') })
    para = []
  }
  const push = (b: Block) => {
    flush()
    stack = []
    blocks.push(b)
  }
  const newList = (marker: string, text: string, indent: number): List => {
    const list: List = /^\d/.test(marker)
      ? { type: 'ol', start: parseInt(marker, 10), items: [{ text, sub: [] }] }
      : { type: 'ul', items: [{ text, sub: [] }] }
    stack.push({ indent, list })
    return list
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (FENCE.test(line)) {
      const code: string[] = []
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) code.push(lines[i])
      push({ type: 'code', text: code.join('\n') })
      continue
    }
    if (line.trim() === '') {
      flush() // a list carries on past a blank line if another item follows
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      push({ type: 'h', level: heading[1].length, text: heading[2] })
      continue
    }
    if (RULE.test(line)) {
      push({ type: 'hr' })
      continue
    }
    // A table: a row with pipes, then a separator row of dashes.
    if (line.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && SEPARATOR.test(lines[i + 1])) {
      const head = cells(line)
      const sep = cells(lines[i + 1])
      if (sep.length === head.length) {
        const rows: string[][] = []
        let j = i + 2
        for (; j < lines.length && lines[j].trim() !== '' && lines[j].includes('|'); j++) {
          const row = cells(lines[j])
          // Rows are as wide as the header: extra cells are dropped, missing ones are empty.
          rows.push(head.map((_, n) => row[n] ?? ''))
        }
        push({ type: 'table', head, rows, align: sep.map(alignOf) })
        i = j - 1
        continue
      }
    }
    const item = ITEM.exec(line)
    if (item) {
      flush()
      const indent = indentOf(item[1])
      const [, , marker, text] = item
      const ordered = /^\d/.test(marker)
      if (stack.length === 0) {
        const list = newList(marker, text, indent)
        blocks.push(list)
        continue
      }
      while (stack.length > 1 && stack[stack.length - 1].indent > indent) stack.pop()
      const top = stack[stack.length - 1]
      if (indent > top.indent) {
        // Deeper than the list above: a list inside its last item.
        const parent = top.list.items[top.list.items.length - 1]
        const list = newList(marker, text, indent)
        parent.sub.push(list)
      } else if ((top.list.type === 'ol') === ordered) {
        top.list.items.push({ text, sub: [] })
      } else {
        // The same level changes kind: a new list beside the old one.
        stack.pop()
        const parent = stack[stack.length - 1]
        const list = newList(marker, text, indent)
        if (parent) parent.list.items[parent.list.items.length - 1].sub.push(list)
        else blocks.push(list)
      }
      continue
    }
    // An indented line under a list item goes on that item.
    if (stack.length && para.length === 0 && /^\s+\S/.test(line)) {
      const deepest = stack[stack.length - 1].list
      const last = deepest.items[deepest.items.length - 1]
      last.text += ' ' + line.trim()
      continue
    }
    stack = []
    para.push(line.trim())
  }
  flush()
  return blocks
}

export type Inline = { type: 'text' | 'code' | 'bold'; text: string } | { type: 'link'; text: string; href: string }

// Code, then bold (which may hold a lone asterisk), then a [label](address) link, then a bare address. Only
// http and https addresses are links.
const INLINE =
  /`([^`]+)`|\*\*(\S(?:.*?\S)?)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/g

export function parseInline(src: string): Inline[] {
  const out: Inline[] = []
  const re = new RegExp(INLINE.source, 'g')
  let at = 0
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > at) out.push({ type: 'text', text: src.slice(at, m.index) })
    if (m[1] !== undefined) out.push({ type: 'code', text: m[1] })
    else if (m[2] !== undefined) out.push({ type: 'bold', text: m[2] })
    else if (m[3] !== undefined) out.push({ type: 'link', text: m[3], href: m[4] })
    else out.push({ type: 'link', text: m[5], href: m[5] })
    at = m.index + m[0].length
  }
  if (at < src.length) out.push({ type: 'text', text: src.slice(at) })
  return out
}
