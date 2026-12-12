// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { Script } from '../script'
import { Canvas, fit, strWidth, type Lines, type Style } from '../canvas'
import type { StateFrame } from '../compile'

type Edge = { key: string; from: string; to: string; event: string; up: boolean; ax: number; bx: number; level: number }

/**
 * The whole machine at once: states as boxes in a row, every transition the
 * script uses as an arrow between them (rightward ones above the row,
 * leftward ones below), labelled with its event. A token travels the arrow
 * being taken; only that arrow and the state it reaches are lit.
 */
export function drawState(script: Script, view: StateFrame, width: number): Lines {
  const states = script.states ?? []
  const n = Math.max(1, states.length)

  // Edges, one per distinct (from, to, event), in the order the script first takes them.
  const edges: Edge[] = []
  const index = (id: string) => states.findIndex(s => s.id === id)
  {
    let at = script.initial ?? ''
    for (const s of script.steps) {
      // A step that names `from` starts there (a diagram listing transitions rather than one walk).
      if (s.from !== undefined) at = s.from
      const key = `${at}>${s.to}>${s.event ?? ''}`
      if (!edges.some(e => e.key === key))
        edges.push({ key, from: at, to: s.to!, event: s.event ?? '', up: index(at) <= index(s.to!), ax: 0, bx: 0, level: 0 })
      at = s.to!
    }
  }

  // Boxes, spaced so event labels have room between them where the width allows.
  const full = states.reduce((sum, s) => sum + Math.max(strWidth(s.label) + 4, 7), 0) + 3 * (n - 1)
  const maxLabel = full <= width ? Infinity : Math.max(3, Math.floor((width - 3 * (n - 1)) / n) - 4)
  const labels = states.map(s => (maxLabel === Infinity ? s.label : fit(s.label, maxLabel)))
  const widths = labels.map(l => Math.max(strWidth(l) + 4, 7))
  const used = widths.reduce((a, b) => a + b, 0)
  const longest = Math.max(0, ...edges.map(e => strWidth(e.event)))
  const gap = n < 2 ? 0 : Math.max(3, Math.min(longest + 4, Math.floor((width - used) / (n - 1))))
  const xs: number[] = []
  {
    let x = Math.max(0, Math.floor((width - used - gap * (n - 1)) / 2))
    for (const w of widths) {
      xs.push(x)
      x += w + gap
    }
  }
  const center = (id: string) => xs[index(id)]! + Math.floor(widths[index(id)]! / 2)

  // Where each arrow leaves and meets a box: spread along its edge, ordered by where the other end lies.
  for (const up of [true, false]) {
    states.forEach((s, k) => {
      const ends: { e: Edge; end: 'a' | 'b'; toward: number }[] = []
      for (const e of edges.filter(e => e.up === up)) {
        if (e.from === s.id) ends.push({ e, end: 'a', toward: e.from === e.to ? -1 : center(e.to) })
        if (e.to === s.id) ends.push({ e, end: 'b', toward: e.from === e.to ? 1e9 : center(e.from) })
      }
      ends.sort((p, q) => p.toward - q.toward)
      const inner = widths[k]! - 2
      ends.forEach(({ e, end }, i) => {
        const x = xs[k]! + 1 + Math.min(inner - 1, Math.floor(((i + 1) * inner) / (ends.length + 1)))
        if (end === 'a') e.ax = x
        else e.bx = x
      })
    })
    // Levels: shortest arrows nearest the boxes; arrows that overlap take different levels.
    const taken: [number, number][][] = []
    for (const e of edges.filter(e => e.up === up).sort((p, q) => Math.abs(p.bx - p.ax) - Math.abs(q.bx - q.ax))) {
      const lo = Math.min(e.ax, e.bx) - 1
      const hi = Math.max(e.ax, e.bx) + 1
      let l = 0
      while (taken[l]?.some(([a, b]) => a <= hi && lo <= b)) l++
      ;(taken[l] ??= []).push([lo, hi])
      e.level = l + 1
    }
  }
  const upLevels = Math.max(0, ...edges.filter(e => e.up).map(e => e.level))
  const downLevels = Math.max(0, ...edges.filter(e => !e.up).map(e => e.level))
  const boxTop = upLevels + 1
  const rowOf = (e: Edge) => (e.up ? boxTop - 1 - e.level : boxTop + 3 + e.level)
  const nearOf = (e: Edge) => (e.up ? boxTop - 1 : boxTop + 3)

  // An arrow as the cells it passes, from its tail to its head.
  const path = (e: Edge): [number, number][] => {
    const y = rowOf(e)
    const near = nearOf(e)
    const step = e.up ? -1 : 1
    const cells: [number, number][] = []
    for (let r = near; r !== y; r += step) cells.push([r, e.ax])
    const dx = e.bx > e.ax ? 1 : -1
    for (let x = e.ax; x !== e.bx; x += dx) cells.push([y, x])
    for (let r = y; r !== near - step; r -= step) cells.push([r, e.bx])
    return cells
  }

  const height = boxTop + 3 + downLevels + (downLevels ? 1 : 0) + 2
  const c = new Canvas(width, height)
  const move = view.active ?? view.last
  const litKey = move ? `${move.from}>${move.to}>${move.event}` : undefined

  // Columns where an arrow runs vertically through a row: labels keep clear of them.
  const verticals = new Set<string>()
  for (const e of edges)
    for (let r = Math.min(rowOf(e), nearOf(e)); r <= Math.max(rowOf(e), nearOf(e)); r++)
      if (r !== rowOf(e)) for (const x of [e.ax, e.bx]) verticals.add(`${r},${x}`)
  const labelAt = (e: Edge): [number, string] | undefined => {
    const lo = Math.min(e.ax, e.bx)
    const hi = Math.max(e.ax, e.bx)
    if (hi - lo - 1 < 3 || !e.event) return undefined
    const text = ` ${fit(e.event, hi - lo - 3)} `
    const w = strWidth(text)
    const mid = (lo + hi) / 2
    let best: number | undefined
    for (let x = lo + 1; x + w <= hi; x++) {
      const clear = [...Array(w).keys()].every(k => !verticals.has(`${rowOf(e)},${x + k}`))
      if (clear && (best === undefined || Math.abs(x + w / 2 - mid) < Math.abs(best + w / 2 - mid))) best = x
    }
    return [best ?? Math.round(mid - w / 2), text]
  }

  const drawLines = (e: Edge, style: Style) => {
    const y = rowOf(e)
    const near = nearOf(e)
    // Lines cross as ┼ and never write over a label.
    const line = (r: number, x: number, ch: string) => {
      const was = c.at(r, x)
      if (was === ' ' || '─│┼┌┐└┘▲▼'.includes(was))
        c.put(r, x, (ch === '│' && was === '─') || (ch === '─' && was === '│') || was === '┼' ? '┼' : ch, style)
    }
    for (let x = Math.min(e.ax, e.bx) + 1; x < Math.max(e.ax, e.bx); x++) line(y, x, '─')
    for (let r = Math.min(y, near); r <= Math.max(y, near); r++) {
      if (r === y) continue
      line(r, e.ax, '│')
      line(r, e.bx, '│')
    }
    c.put(y, Math.min(e.ax, e.bx), e.up ? '┌' : '└', style)
    c.put(y, Math.max(e.ax, e.bx), e.up ? '┐' : '┘', style)
    c.put(near, e.bx, e.up ? '▼' : '▲', style)
  }
  const drawLabel = (e: Edge, style: Style) => {
    const at = labelAt(e)
    if (at) c.put(rowOf(e), at[0], at[1], style)
  }
  const lit = edges.find(e => e.key === litKey)
  for (const e of edges) if (e !== lit) drawLines(e, 'dim')
  for (const e of edges) if (e !== lit) drawLabel(e, 'dim')
  if (lit) {
    drawLines(lit, 'hot')
    drawLabel(lit, 'hot')
  }

  states.forEach((s, k) => {
    const x = xs[k]!
    const w = widths[k]!
    const isCurrent = s.id === view.current
    const border: Style = isCurrent ? 'current' : 'dim'
    c.put(boxTop, x, '┌' + '─'.repeat(w - 2) + '┐', border)
    c.put(boxTop + 1, x, '│', border)
    c.put(boxTop + 1, x + w - 1, '│', border)
    c.put(boxTop + 1, x + 2, labels[k]!, isCurrent ? (view.flash ? 'flash' : 'current') : undefined)
    c.put(boxTop + 2, x, '└' + '─'.repeat(w - 2) + '┘', border)
  })

  // The token on its way.
  if (view.active && lit) {
    const cells = path(lit)
    const [y, x] = cells[Math.min(cells.length - 1, Math.round(view.active.t * (cells.length - 1)))]!
    c.put(y, x, '●', 'hot')
  }

  const label = (id: string) => states.find(s => s.id === id)?.label ?? id
  const log = height - 2
  if (move) c.put(log, 0, fit(`▶ ${label(move.from)} ─${move.event}→ ${label(move.to)}`, width), view.flash ? 'flash' : 'hot')
  else c.put(log, 0, fit(`● now: ${label(view.current)}`, width), 'current')
  const trail = view.trail.map(label).join(' → ')
  c.put(log + 1, 0, strWidth(trail) > width ? '…' + [...trail].slice(-(width - 1)).join('') : trail, 'dim')
  return c.lines()
}
