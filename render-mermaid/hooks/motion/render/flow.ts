// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { Script } from '../script'
import { Canvas, fit, strWidth, type Lines, type Style } from '../canvas'
import type { FlowFrame, Msg } from '../compile'


/**
 * A sequence diagram drawn as it happens: one row per message, oldest at the
 * top. The message in flight carries its label with it; only this step's
 * message and the nodes it joins are lit. A reply to an earlier request runs
 * dashed, so request and response pair up.
 */
export function drawFlow(script: Script, view: FlowFrame, width: number, height = Infinity): Lines {
  const nodes = script.nodes ?? []
  const left = 3
  const slot = (width - left) / Math.max(1, nodes.length)
  const cx = new Map(nodes.map((n, i) => [n.id, left + Math.floor(slot * i + slot / 2)]))
  const name = (id: string) => nodes.find(n => n.id === id)?.label ?? id

  // Which messages answer an earlier one: the first open request the other way.
  const all: Msg[] = [...view.done, ...(view.active ? [view.active] : [])]
  const open: Msg[] = []
  const reply = all.map(m => {
    if (m.from === m.to) return false
    const k = open.findLastIndex(o => o.from === m.to && o.to === m.from)
    if (k >= 0) {
      open.splice(k, 1)
      return true
    }
    open.push(m)
    return false
  })

  const current: Msg | undefined = view.active ?? (view.fresh ? view.done.at(-1) : undefined)
  const lit: Style = view.flash ? 'flash' : 'hot'
  const c = new Canvas(width, 3)

  // Node heads, boxed when every name fits its column; otherwise bare names
  // over two lines, so a crowded diagram still says who is who.
  const col = Math.max(3, Math.floor(slot) - 1)
  const boxed = nodes.every(n => strWidth(n.label) + 4 <= col)
  nodes.forEach(n => {
    const on = current && (view.active ? n.id === current.from : n.id === current.to || n.id === current.from)
    const x0 = cx.get(n.id)!
    const border: Style = on ? 'current' : 'dim'
    const name: Style = on ? (!view.active && view.flash && n.id === current!.to ? 'flash' : 'current') : 'bold'
    if (boxed) {
      const w = strWidth(n.label) + 4
      const x = x0 - Math.floor(w / 2)
      c.put(0, x, '┌' + '─'.repeat(w - 2) + '┐', border)
      c.put(1, x, '│', border)
      c.put(1, x + 2, n.label, name)
      c.put(1, x + w - 1, '│', border)
      c.put(2, x, '└' + '─'.repeat(w - 2) + '┘', border)
    } else {
      // Break between words; a word too long for the column is cut short rather than split.
      const lines: string[] = []
      for (const word of n.label.split(/\s+/)) {
        const last = lines.at(-1)
        if (last !== undefined && strWidth(`${last} ${word}`) <= col) lines[lines.length - 1] = `${last} ${word}`
        else lines.push(fit(word, col))
      }
      const shown = lines.length > 2 ? [lines[0]!, fit(lines.slice(1).join(' '), col)] : lines
      shown.forEach((line, k) => c.center(k + (2 - shown.length), x0, line, name))
    }
    c.put(2, x0, '┬', border)
  })

  // Two rows per message, as in a sequence diagram: its label, then its arrow.
  // Every message while the pane has room; past that, the latest that fit (heads 3 rows, tail 2).
  const keep = Math.max(3, Math.floor((height - 5) / 2))
  const first = Math.max(0, all.length - keep)
  const rows = all.slice(first)
  rows.forEach((msg, r) => {
    const i = first + r
    const y = 3 + 2 * r
    const isCurrent = msg === current
    const inFlight = !!view.active && i === all.length - 1
    const style: Style = isCurrent ? (inFlight ? 'hot' : lit) : 'dim'
    for (const row of [y, y + 1]) nodes.forEach(n => c.put(row, cx.get(n.id)!, '│', 'dim'))
    c.put(y + 1, 0, String(i + 1).padStart(2), isCurrent ? 'hot' : 'dim')
    const a = cx.get(msg.from)!
    const b = cx.get(msg.to)!
    if (a === b) {
      // A message to itself: a small loop out and back, its label beside it.
      c.put(y, a, '├─╮', style)
      c.put(y + 1, a + 1, '◀╯', style)
      c.put(y + 1, a + 4, fit(msg.label, Math.max(1, width - a - 5)), style)
      return
    }
    const dir = b > a ? 1 : -1
    const room = Math.abs(b - a) - 1
    // A label wider than its arrow spills over the neighbouring lifelines on its own row.
    const text = fit(msg.label, Math.max(room, Math.min(strWidth(msg.label), 2 * col + 1, width - left)))
    const tw = strWidth(text)
    c.put(y, Math.max(left, Math.min(width - tw, Math.round((a + b) / 2) - Math.floor(tw / 2))), text, style)
    const t = inFlight ? view.active!.t : 1
    const head = Math.round(a + (b - a) * t)
    const dash = reply[i] ? '╌' : '─'
    for (let x = a + dir; (head - x) * dir > 0; x += dir) c.put(y + 1, x, dash, style)
    if (inFlight && t < 1) c.put(y + 1, head, '●', 'hot')
    else c.put(y + 1, b - dir, dir > 0 ? '▶' : '◀', style)
  })
  const y = 3 + 2 * rows.length
  nodes.forEach(n => c.put(y, cx.get(n.id)!, '│', 'dim'))

  if (current) {
    const self = current.from === current.to
    const text = self ? `${name(current.from)} (self): ${current.label}` : `${name(current.from)} → ${name(current.to)}: ${current.label}`
    c.put(y + 1, 0, fit(`▶ ${text}`, width), view.active ? 'hot' : view.flash ? 'flash' : 'hot')
  }
  return c.lines()
}
