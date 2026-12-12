// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { Script } from '../script'
import { Canvas, fit, strWidth, type Lines, type Style } from '../canvas'
import type { StackFrame } from '../compile'

/**
 * Containers side by side. An item moves along a path you can follow: lifted
 * out of the top of its box, carried over the boxes, dropped into the next.
 * Only the step's own item and boxes are lit, and only during that step.
 */
export function drawStack(script: Script, view: StackFrame, width: number): Lines {
  const containers = script.containers ?? []
  const depth = Math.min(Math.max(3, view.depth), 12)
  const boxW = Math.max(8, Math.floor((width + 1) / Math.max(1, containers.length)) - 1)
  const inner = boxW - 4
  // Rows: the air items travel through, top border, `depth` slots, bottom border, the log line.
  const air = 0
  const top = 1
  const slot0 = top + 1
  const bottom = slot0 + depth
  const c = new Canvas(width, bottom + 2)
  const beat = view.beat
  const lit: Style = view.flash ? 'flash' : 'hot'
  const xOf = (id: string) => Math.max(0, containers.findIndex(b => b.id === id)) * (boxW + 1)
  const lifo = (id: string) => containers.find(b => b.id === id)?.order !== 'fifo'
  // A stack fills from the bottom, its top uppermost; a queue lists its front uppermost.
  const rowOf = (id: string, i: number, n: number) => (lifo(id) ? bottom - n + i : slot0 + i)

  containers.forEach(box => {
    const x0 = xOf(box.id)
    const involved = beat && (beat.from === box.id || beat.to === box.id)
    const frame: Style = involved ? 'hot' : 'dim'
    c.put(top, x0, '┌' + '─'.repeat(boxW - 2) + '┐', frame)
    c.put(top, x0 + 2, fit(` ${box.label} `, boxW - 4), involved ? 'hot' : 'bold')
    for (let r = slot0; r < bottom; r++) {
      c.put(r, x0, '│', frame)
      c.put(r, x0 + boxW - 1, '│', frame)
    }
    c.put(bottom, x0, '└' + '─'.repeat(boxW - 2) + '┘', frame)
    const kind = box.order === 'lifo' ? ' LIFO ' : ' FIFO '
    c.put(bottom, x0 + boxW - 2 - strWidth(kind), kind, 'dim')

    const m = view.moving
    const list = view.contents[box.id] ?? []
    const shown = list.slice(-depth)
    if (!shown.length && !(m?.phase === 'drop' && m.to === box.id)) c.put(slot0 + Math.floor(depth / 2), x0 + 2, fit('(empty)', inner), 'dim')
    shown.forEach((label, i) => {
      const index = list.length - shown.length + i
      if (m?.phase === 'lift' && m.from === box.id && m.index === index) return
      // The item this step just put here is lit; the rest is as it was.
      const arrived = beat?.to === box.id && !m && index === list.length - 1
      const isTop = lifo(box.id) && i === shown.length - 1
      c.put(rowOf(box.id, i, shown.length), x0 + 2, fit(label, isTop ? inner - 4 : inner), arrived ? lit : undefined)
    })
    if (lifo(box.id) && shown.length) c.put(bottom - shown.length, x0 + boxW - 2 - strWidth('top'), 'top', 'dim')
  })

  // The item in transit, on the cells it passes over.
  const m = view.moving
  if (m) {
    let y = air
    let x = 0
    if (m.phase === 'lift') {
      const list = view.contents[m.from!] ?? []
      const row = rowOf(m.from!, Math.min(m.index ?? 0, depth - 1), Math.min(list.length, depth))
      y = Math.round(row + (air - row) * m.t)
      x = xOf(m.from!) + 2
    } else if (m.phase === 'carry') {
      x = Math.round(xOf(m.from!) + (xOf(m.to!) - xOf(m.from!)) * m.t) + 2
    } else {
      const n = Math.min((view.contents[m.to!] ?? []).length, depth - 1)
      const row = lifo(m.to!) ? bottom - n - 1 : slot0 + n
      y = Math.round(air + (row - air) * m.t)
      x = xOf(m.to!) + 2
    }
    const text = fit(m.label, inner)
    // Inside a box it slides behind what is already there; it skips the top
    // border row, where it would hide the box's name.
    const clear = [...Array(strWidth(text)).keys()].every(k => c.isBlank(y, x + k))
    if (y !== top && (y < top || y >= bottom || clear)) c.put(y, x, text, 'hot')
  }

  // A popped item stays in the air above its box for the step, marked done.
  if (beat?.op === 'pop' && !m) c.put(air, xOf(beat.from!) + 2, fit(`✓ ${beat.label}`, inner + 2), lit)

  // What this step does, in words.
  if (beat) {
    const name = (id?: string) => containers.find(b => b.id === id)?.label ?? id ?? ''
    const text =
      beat.op === 'push' ? `push ${beat.label} → ${name(beat.to)}`
      : beat.op === 'pop' ? `pop ${beat.label} ← ${name(beat.from)}`
      : `move ${beat.label}: ${name(beat.from)} → ${name(beat.to)}`
    c.put(bottom + 1, 0, fit(`▶ ${text}`, width), view.flash ? 'flash' : 'hot')
  }
  return c.lines()
}
