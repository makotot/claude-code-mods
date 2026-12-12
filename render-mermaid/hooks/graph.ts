/**
 * Boxes and arrows laid out in layers, drawn on motion's canvas: what
 * flowcharts, class diagrams and ER diagrams are drawn with.
 *
 * The layout is the usual layered one. Cycles are broken by turning edges
 * round, each node gets the layer after its furthest predecessor, an edge that
 * spans layers gets a dummy in each layer it passes, layers are ordered by
 * the mean position of their neighbours, and positions across are pulled
 * toward the neighbours without overlapping. Between two layers an edge
 * leaves its own port on the box, runs to a track of its own, across, and on
 * to its own port on the next box, so two edges never share a line.
 *
 * Everything is worked out along two axes, `m` (the main axis: down for TD,
 * right for LR) and `c` (across it), and mapped to rows and columns at the end.
 */
import { Canvas, type Lines, type Style, strWidth } from './motion/canvas'

export type Shape = 'rect' | 'round' | 'diamond' | 'circle' | 'subroutine' | 'hexagon' | 'cylinder'
export type Marker = 'none' | 'arrow' | 'triangle' | 'diamond' | 'odiamond' | 'cross' | 'circle'
export type LineKind = 'solid' | 'dotted' | 'thick'
export type GraphNode = {
  id: string
  lines: string[]
  shape: Shape
  /** Lines after which a rule runs across the box (a class's sections). */
  rules?: number[]
  /** The first line is a heading: drawn bold. */
  heading?: boolean
}
export type GraphEdge = { from: string; to: string; label?: string; line: LineKind; head: Marker; tail: Marker }
export type Direction = 'TD' | 'BT' | 'LR' | 'RL'
export type Graph = { dir: Direction; nodes: GraphNode[]; edges: GraphEdge[] }

// ── layering ────────────────────────────────────────────────────────────────

type Item = {
  key: string
  node?: GraphNode
  layer: number
  order: number
  /** Size along the main axis and across it, in cells. */
  m: number
  c: number
  /** Where it sits across (its low edge), and along (its layer's low edge). */
  at: number
  /** The room it takes across: wider than the box where labels need it. */
  room: number
}
/** One edge's way through the layers: the items it passes, in layer order. */
type Route = { edge: GraphEdge; items: Item[]; reversed: boolean }

const BOX_LINES = (n: GraphNode) => n.lines.length + (n.rules?.length ?? 0)

function layers(g: Graph) {
  const ids = g.nodes.map(n => n.id)
  const out = new Map(ids.map(id => [id, [] as number[]]))
  g.edges.forEach((e, i) => out.get(e.from)?.push(i))
  // Break cycles: an edge back to a node still on the walk's stack turns round.
  const reversed = new Set<number>()
  const state = new Map<string, 1 | 2>()
  const visit = (id: string) => {
    state.set(id, 1)
    for (const i of out.get(id) ?? []) {
      const to = g.edges[i]!.to
      if (to === id) continue
      if (state.get(to) === 1) reversed.add(i)
      else if (!state.has(to)) visit(to)
    }
    state.set(id, 2)
  }
  // Start from the sources, in the order written, so the first node is on top.
  const hasIn = new Set(g.edges.filter(e => e.from !== e.to).map(e => e.to))
  for (const id of ids) if (!hasIn.has(id) && !state.has(id)) visit(id)
  for (const id of ids) if (!state.has(id)) visit(id)

  const dag = g.edges
    .map((e, i) => ({ i, from: reversed.has(i) ? e.to : e.from, to: reversed.has(i) ? e.from : e.to }))
    .filter(e => e.from !== e.to)
  // Longest path from a source.
  const layer = new Map(ids.map(id => [id, 0]))
  for (let pass = 0; pass < ids.length; pass++) {
    let moved = false
    for (const e of dag) {
      const want = layer.get(e.from)! + 1
      if (layer.get(e.to)! < want) {
        layer.set(e.to, want)
        moved = true
      }
    }
    if (!moved) break
  }
  return { reversed, dag, layer }
}

// ── layout ──────────────────────────────────────────────────────────────────

export type Layout = ReturnType<typeof layout>

export function layout(g: Graph) {
  const along = g.dir === 'TD' || g.dir === 'BT'
  const { reversed, dag, layer } = layers(g)
  const nLayers = Math.max(0, ...layer.values()) + 1
  const rows: Item[][] = Array.from({ length: nLayers }, () => [])

  // Ports a box needs on each face: its size across grows to fit them.
  const outs = new Map<string, number>()
  const ins = new Map<string, number>()
  for (const e of dag) {
    outs.set(e.from, (outs.get(e.from) ?? 0) + 1)
    ins.set(e.to, (ins.get(e.to) ?? 0) + 1)
  }
  const items = new Map<string, Item>()
  for (const n of g.nodes) {
    const textW = Math.max(1, ...n.lines.map(strWidth))
    const ports = Math.max(outs.get(n.id) ?? 0, ins.get(n.id) ?? 0)
    let w = textW + 4
    let h = BOX_LINES(n) + 2
    if (along) w = Math.max(w, 2 * ports + 1)
    else h = Math.max(h, ports + 2)
    if (n.shape === 'circle' || n.shape === 'diamond') w += 2
    const it: Item = { key: n.id, node: n, layer: layer.get(n.id)!, order: 0, m: along ? h : w, c: along ? w : h, at: 0, room: 0 }
    items.set(n.id, it)
    rows[it.layer]!.push(it)
  }
  // Dummies for edges that span layers; a route lists every item it passes.
  const routes: Route[] = []
  g.edges.forEach((edge, i) => {
    if (edge.from === edge.to) return
    const rev = reversed.has(i)
    const [a, b] = rev ? [edge.to, edge.from] : [edge.from, edge.to]
    const path = [items.get(a)!]
    for (let l = path[0]!.layer + 1; l < items.get(b)!.layer; l++) {
      const d: Item = { key: `${i}:${l}`, layer: l, order: 0, m: 0, c: 1, at: 0, room: 1 }
      rows[l]!.push(d)
      path.push(d)
    }
    path.push(items.get(b)!)
    routes.push({ edge, items: path, reversed: rev })
  })
  const up = new Map<Item, Item[]>()
  const down = new Map<Item, Item[]>()
  for (const r of routes)
    for (let k = 0; k + 1 < r.items.length; k++) {
      const [p, q] = [r.items[k]!, r.items[k + 1]!]
      down.set(p, [...(down.get(p) ?? []), q])
      up.set(q, [...(up.get(q) ?? []), p])
    }

  // Order within layers: mean position of the neighbours, swept down and up.
  rows.forEach(row => row.forEach((it, k) => (it.order = k)))
  const mean = (xs: Item[] | undefined, fallback: number) =>
    xs && xs.length ? xs.reduce((s, x) => s + x.order, 0) / xs.length : fallback
  for (let sweep = 0; sweep < 8; sweep++) {
    const order = sweep % 2 === 0 ? rows.map((_, l) => l).slice(1) : rows.map((_, l) => l).reverse().slice(1)
    for (const l of order) {
      const row = rows[l]!
      const near = sweep % 2 === 0 ? up : down
      const keyed = row.map(it => ({ it, k: mean(near.get(it), it.order) }))
      keyed.sort((p, q) => p.k - q.k || p.it.order - q.it.order)
      keyed.forEach(({ it }, k) => (it.order = k))
      row.sort((p, q) => p.order - q.order)
    }
  }

  // A label sits on the last stretch of its edge, by the box it points to, so
  // a box makes room across (TD) for its widest incoming label.
  const labelOf = (r: Route) => r.edge.label ?? ''
  const gapAfter = Array.from({ length: nLayers }, () => ({ labels: 0, tracks: 0 }))
  for (const r of routes) {
    const w = strWidth(labelOf(r))
    if (w && along) r.items.at(-1)!.room = Math.max(r.items.at(-1)!.room, w + 2)
  }
  for (const it of items.values()) it.room = Math.max(it.room, it.c)

  // Positions across: packed, then pulled toward the neighbours a few times.
  const sep = along ? 3 : 1
  // A dummy is one line: it may run closer to a box than two boxes stand.
  const gapOf = (a: Item, b: Item) => (along && (!a.node || !b.node) ? 2 : sep)
  const centre = (it: Item) => it.at + it.room / 2
  const place = (row: Item[], want: (it: Item) => number) => {
    row.forEach((it, k) => {
      const prev = row[k - 1]
      it.at = Math.max(want(it) - it.room / 2, prev ? prev.at + prev.room + gapOf(prev, it) : -Infinity)
    })
    for (let k = row.length - 2; k >= 0; k--) {
      const it = row[k]!
      const next = row[k + 1]!
      it.at = Math.min(it.at, next.at - gapOf(it, next) - it.room)
    }
    row.forEach((it, k) => {
      const prev = row[k - 1]
      if (prev) it.at = Math.max(it.at, prev.at + prev.room + gapOf(prev, it))
    })
  }
  for (const row of rows) place(row, () => 0)
  for (let sweep = 0; sweep < 12; sweep++) {
    const ls = sweep % 2 === 0 ? rows.map((_, l) => l).slice(1) : rows.map((_, l) => l).reverse().slice(1)
    for (const l of ls) {
      const near = sweep % 2 === 0 ? up : down
      place(rows[l]!, it => {
        const xs = near.get(it)
        return xs && xs.length ? xs.reduce((s, x) => s + centre(x), 0) / xs.length : centre(it)
      })
    }
  }
  const min = Math.min(...rows.flat().map(it => it.at))
  for (const it of rows.flat()) it.at = Math.round(it.at - min)

  // Ports: each route's end on a box gets its own spot on the face, in the
  // order of where the other end lies, so lines leaving a box don't cross.
  const outPort = new Map<Route, number>()
  const inPort = new Map<Route, number>()
  const spread = (it: Item, rs: { r: Route; toward: number }[], set: Map<Route, number>) => {
    rs.sort((p, q) => p.toward - q.toward)
    if (!it.node) {
      for (const { r } of rs) set.set(r, it.at)
      return
    }
    const inner = it.c - 2
    const x0 = it.at + Math.floor((it.room - it.c) / 2)
    rs.forEach(({ r }, k) => {
      const step = along ? 2 : 1
      const span = (rs.length - 1) * step
      const first = x0 + 1 + Math.floor((inner - 1 - span) / 2)
      set.set(r, rs.length === 1 ? x0 + Math.floor(it.c / 2) : first + k * step)
    })
  }
  const ports = () => {
    for (const it of rows.flat()) {
      const leaving = routes.filter(r => r.items[0] === it || (r.items.includes(it) && r.items.at(-1) !== it && !it.node))
      spread(
        it,
        leaving.map(r => ({ r, toward: centre(r.items[r.items.indexOf(it) + 1]!) })),
        outPort,
      )
      const arriving = routes.filter(r => r.items.at(-1) === it)
      spread(
        it,
        arriving.map(r => ({ r, toward: centre(r.items.at(-2)!) })),
        inPort,
      )
    }
  }
  ports()
  // Straighten: an item with one way in moves the few cells that line it up
  // with where that way leaves the layer above, where its row has the room.
  for (let pass = 0; pass < 2; pass++) {
    for (let l = 1; l < nLayers; l++) {
      const row = rows[l]!
      row.forEach((it, k) => {
        const arriving = routes.filter(r => r.items.includes(it) && r.items[0] !== it)
        if (arriving.length !== 1) return
        const r = arriving[0]!
        const j = r.items.indexOf(it)
        const a = r.items[j - 1]!
        const from = a.node ? outPort.get(r)! : a.at
        const to = it.node ? inPort.get(r)! : it.at
        const delta = from - to
        if (!delta || Math.abs(delta) > 3) return
        // A box moves, pushing its neighbours along where they are in the way;
        // a dummy moves only into room it has.
        const prev = row[k - 1]
        const next = row[k + 1]
        const lo = prev ? prev.at + prev.room + gapOf(prev, it) : -Infinity
        const hi = next ? next.at - gapOf(it, next) - it.room : Infinity
        if (!it.node && (it.at + delta < lo || it.at + delta > hi)) return
        it.at += delta
        if (delta > 0)
          for (let j = k + 1; j < row.length; j++)
            row[j]!.at = Math.max(row[j]!.at, row[j - 1]!.at + row[j - 1]!.room + gapOf(row[j - 1]!, row[j]!))
        else
          for (let j = k - 1; j >= 0; j--)
            row[j]!.at = Math.min(row[j]!.at, row[j + 1]!.at - gapOf(row[j]!, row[j + 1]!) - row[j]!.room)
      })
    }
    ports()
  }
  {
    const lo = Math.min(...rows.flat().map(it => it.at))
    if (lo < 0) for (const it of rows.flat()) it.at -= lo
  }
  // Where a route crosses each gap: from (leaves its item at) to (enters the next).
  const crossing = (r: Route, k: number) => {
    const a = r.items[k]!
    const b = r.items[k + 1]!
    const from = a.node ? outPort.get(r)! : a.at
    const to = b.node ? inPort.get(r)! : b.at
    return { from, to }
  }

  // Tracks: in each gap, a run across takes a track no other run overlaps.
  const track = new Map<string, number>()
  for (let l = 0; l + 1 < nLayers; l++) {
    const runs = routes
      .flatMap(r => {
        const k = r.items.findIndex(it => it.layer === l)
        return k >= 0 && k + 1 < r.items.length ? [{ r, ...crossing(r, k) }] : []
      })
      .filter(x => x.from !== x.to)
      .sort((p, q) => Math.abs(p.to - p.from) - Math.abs(q.to - q.from))
    const taken: [number, number][][] = []
    for (const x of runs) {
      const lo = Math.min(x.from, x.to) - 1
      const hi = Math.max(x.from, x.to) + 1
      let t = 0
      while (taken[t]?.some(([a, b]) => a <= hi && lo <= b)) t++
      ;(taken[t] ??= []).push([lo, hi])
      track.set(`${routes.indexOf(x.r)}:${l}`, t)
    }
    gapAfter[l]!.tracks = taken.length
  }

  // Labels. TD: on the edge's run across when the run is long enough, else in
  // rows above the arrow, centred on it and clear of each other. LR: along the
  // stretch into the box, so the gap is as long as its longest label.
  const labelAt = new Map<Route, { run: true } | { row: number; lo: number }>()
  for (let l = 0; l + 1 < nLayers; l++) {
    const placed: [number, number][][] = []
    const zone: { r: Route; w: number; to: number; target: Item }[] = []
    for (const r of routes) {
      const text = labelOf(r)
      const k = r.items.length - 2
      if (!text || r.items[k]!.layer !== l) continue
      const w = strWidth(text)
      const { from, to } = crossing(r, k)
      if (!along) {
        gapAfter[l]!.labels = Math.max(gapAfter[l]!.labels, w + 2)
        labelAt.set(r, { row: 0, lo: 0 })
      } else if (Math.abs(to - from) - 1 >= w + 2) labelAt.set(r, { run: true })
      else zone.push({ r, w, to, target: r.items.at(-1)! })
    }
    // Into one box: one label sits on its line; with more, the left half go
    // left of their lines and the rest right, so each reads beside its own.
    for (const target of new Set(zone.map(z => z.target))) {
      const mine = zone.filter(z => z.target === target).sort((p, q) => p.to - q.to)
      mine.forEach((z, i) => {
        const lo = mine.length === 1 ? z.to - Math.floor(z.w / 2) : i < mine.length / 2 ? z.to - 1 - z.w : z.to + 2
        const hi = lo + z.w - 1
        let row = 0
        while (placed[row]?.some(([a, b]) => a <= hi + 1 && lo - 1 <= b)) row++
        ;(placed[row] ??= []).push([lo, hi])
        labelAt.set(z.r, { row, lo })
      })
    }
    if (along) gapAfter[l]!.labels = placed.length
  }

  // Labels beside their lines may reach past the outermost boxes.
  const spans = [...labelAt.entries()].flatMap(([r, at]) => ('lo' in at && along ? [[at.lo, at.lo + strWidth(labelOf(r))]] : []))
  const padLo = Math.max(0, ...spans.map(([lo]) => -lo!))

  // Positions along: each layer as deep as its deepest box, then its gap.
  const layerAt: number[] = []
  const layerM = rows.map(row => Math.max(1, ...row.map(it => it.m)))
  {
    let m = 0
    rows.forEach((_, l) => {
      layerAt.push(m)
      const gap = gapAfter[l]!
      m += layerM[l]! + gap.labels + Math.max(1, gap.tracks) + 2
    })
  }
  const total = {
    m: layerAt.at(-1)! + layerM.at(-1)!,
    c: padLo + Math.max(1, ...rows.flat().map(it => it.at + it.room), ...spans.map(([, hi]) => hi!)),
  }
  return { g, along, rows, routes, items, layerAt, layerM, gapAfter, track, labelAt, outPort, inPort, crossing, total, padLo }
}

// ── drawing ─────────────────────────────────────────────────────────────────

const U = 1
const D = 2
const L = 4
const R = 8
const THIN: Record<number, string> = {
  [U]: '│', [D]: '│', [U | D]: '│', [L]: '─', [R]: '─', [L | R]: '─',
  [D | R]: '╭', [D | L]: '╮', [U | R]: '╰', [U | L]: '╯',
  [U | D | R]: '├', [U | D | L]: '┤', [D | L | R]: '┬', [U | L | R]: '┴', [U | D | L | R]: '┼',
}
const STRAIGHT: Record<LineKind, { v: string; h: string }> = {
  solid: { v: '│', h: '─' },
  dotted: { v: '┆', h: '┄' },
  thick: { v: '┃', h: '━' },
}
const HEAD: Record<Exclude<Marker, 'none'>, Record<number, string>> = {
  arrow: { [D]: '▼', [U]: '▲', [R]: '►', [L]: '◄' },
  triangle: { [D]: '▽', [U]: '△', [R]: '▷', [L]: '◁' },
  diamond: { [D]: '◆', [U]: '◆', [R]: '◆', [L]: '◆' },
  odiamond: { [D]: '◇', [U]: '◇', [R]: '◇', [L]: '◇' },
  cross: { [D]: '×', [U]: '×', [R]: '×', [L]: '×' },
  circle: { [D]: '○', [U]: '○', [R]: '○', [L]: '○' },
}

export type GraphStyle = { box: Style; line: Style; label?: Style }
const DEFAULT_STYLE: GraphStyle = { box: 'accent', line: 'dim' }

export function drawGraph(g: Graph, style: GraphStyle = DEFAULT_STYLE): Lines {
  if (g.nodes.length === 0) return []
  const lay = layout(g)
  const { along, rows, routes, layerAt, layerM, gapAfter, track, labelAt, crossing, total, padLo } = lay
  const flip = g.dir === 'BT' || g.dir === 'RL'
  // Abstract (m, c) to the canvas's (row, column).
  const toCell = (m: number, c: number): [number, number] => {
    const mm = flip ? total.m - 1 - m : m
    return along ? [mm, c + padLo] : [c, mm]
  }
  const height = along ? total.m : total.c
  const width = along ? total.c : total.m
  const canvas = new Canvas(width + 2, height)

  // Lines first, as directions per cell, so crossings and joins come out right.
  const cells = new Map<string, { mask: number; kind: LineKind | 'mixed' }>()
  const mark = (row: number, col: number, dir: number, kind: LineKind) => {
    const key = `${row},${col}`
    const was = cells.get(key)
    if (!was) cells.set(key, { mask: dir, kind })
    else {
      was.mask |= dir
      if (was.kind !== kind) was.kind = 'mixed'
    }
  }
  const dirOf = (a: [number, number], b: [number, number]) =>
    b[0] > a[0] ? D : b[0] < a[0] ? U : b[1] > a[1] ? R : L
  const back = (d: number) => (d === U ? D : d === D ? U : d === L ? R : L)
  /** Draws a polyline through canvas cells; answers the direction it starts and ends in. */
  const polyline = (pts: [number, number][], kind: LineKind) => {
    let first = 0
    let last = 0
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k]!
      const b = pts[k + 1]!
      if (a[0] === b[0] && a[1] === b[1]) continue
      const d = dirOf(a, b)
      if (!first) first = d
      last = d
      let [r, c] = a
      while (r !== b[0] || c !== b[1]) {
        mark(r, c, d, kind)
        r += d === D ? 1 : d === U ? -1 : 0
        c += d === R ? 1 : d === L ? -1 : 0
        mark(r, c, back(d), kind)
      }
    }
    return { first, last }
  }

  const heads: { at: [number, number]; marker: Marker; dir: number }[] = []
  const labels: { row: number; col: number; text: string }[] = []
  const boxM0 = (it: Item) => layerAt[it.layer]! + Math.floor((layerM[it.layer]! - it.m) / 2)
  routes.forEach((r, ri) => {
    // The cells along: out of the first box, through each gap and dummy, into the last.
    const pts: [number, number][] = []
    for (let k = 0; k + 1 < r.items.length; k++) {
      const a = r.items[k]!
      const b = r.items[k + 1]!
      const l = a.layer
      const { from, to } = crossing(r, k)
      const g0 = layerAt[l]! + layerM[l]!
      const tracks = Math.max(1, gapAfter[l]!.tracks)
      const run = g0 + 1 + (track.get(`${ri}:${l}`) ?? 0)
      // Out of a box's face; a dummy is passed straight through, its layer's whole depth.
      const start = a.node ? boxM0(a) + a.m : layerAt[l]! + layerM[l]! - 1
      const end = b.node ? boxM0(b) - 1 : layerAt[l + 1]! + layerM[l + 1]! - 1
      if (k === 0) pts.push(toCell(start, from))
      pts.push(toCell(run, from), toCell(run, to), toCell(end, to))
      const at = k === r.items.length - 2 ? labelAt.get(r) : undefined
      if (at) {
        const text = r.edge.label!
        const w = strWidth(text)
        if ('run' in at) {
          const [row, col] = toCell(run, Math.round((from + to) / 2))
          labels.push({ row, col: col - Math.floor(w / 2), text })
        } else if (along) {
          const [row, col] = toCell(g0 + 1 + tracks + at.row, at.lo)
          labels.push({ row, col, text })
        } else {
          const [row, c1] = toCell(g0 + 1 + tracks + 1, to)
          const [, c2] = toCell(g0 + 1 + tracks + w, to)
          labels.push({ row, col: Math.min(c1, c2), text })
        }
      }
    }
    const { first, last } = polyline(pts, r.edge.line)
    const [head, tail] = r.reversed ? [r.edge.tail, r.edge.head] : [r.edge.head, r.edge.tail]
    if (head !== 'none') heads.push({ at: pts.at(-1)!, marker: head, dir: last })
    if (tail !== 'none') heads.push({ at: pts[0]!, marker: tail, dir: back(first) })
  })
  for (const [key, { mask, kind }] of cells) {
    const [row, col] = key.split(',').map(Number) as [number, number]
    const straight = kind !== 'mixed' && (mask === (U | D) || mask === U || mask === D)
      ? STRAIGHT[kind].v
      : kind !== 'mixed' && (mask === (L | R) || mask === L || mask === R)
        ? STRAIGHT[kind].h
        : undefined
    canvas.put(row, col, straight ?? THIN[mask] ?? '┼', style.line)
  }
  for (const h of heads) if (h.marker !== 'none') canvas.put(h.at[0], h.at[1], HEAD[h.marker][h.dir] ?? '●', style.line)
  for (const l of labels) canvas.put(l.row, Math.max(0, l.col), l.text, style.label)

  // Boxes over the lines.
  for (const row of rows)
    for (const it of row) {
      if (!it.node) continue
      const m0 = layerAt[it.layer]! + Math.floor((layerM[it.layer]! - it.m) / 2)
      const c0 = it.at + Math.floor((it.room - it.c) / 2)
      const [r0, c0c] = along ? toCell(flip ? m0 + it.m - 1 : m0, c0) : toCell(flip ? m0 + it.m - 1 : m0, c0)
      const w = along ? it.c : it.m
      const h = along ? it.m : it.c
      box(canvas, r0, c0c, w, h, it.node, style)
    }
  return canvas.lines()
}

const CORNERS: Record<Shape, [string, string, string, string, string, string]> = {
  // top-left, top-right, bottom-left, bottom-right, left side, right side
  rect: ['┌', '┐', '└', '┘', '│', '│'],
  round: ['╭', '╮', '╰', '╯', '│', '│'],
  cylinder: ['╭', '╮', '╰', '╯', '│', '│'],
  circle: ['╭', '╮', '╰', '╯', '(', ')'],
  diamond: ['◇', '◇', '◇', '◇', '│', '│'],
  hexagon: ['╱', '╲', '╲', '╱', '│', '│'],
  subroutine: ['╓', '╖', '╙', '╜', '║', '║'],
}

function box(c: Canvas, row: number, col: number, w: number, h: number, n: GraphNode, style: GraphStyle) {
  const [tl, tr, bl, br, ls, rs] = CORNERS[n.shape]
  c.put(row, col, tl + '─'.repeat(w - 2) + tr, style.box)
  for (let y = 1; y < h - 1; y++) {
    c.put(row + y, col, ls + ' '.repeat(w - 2) + rs, style.box)
  }
  c.put(row + h - 1, col, bl + '─'.repeat(w - 2) + br, style.box)
  if (n.shape === 'cylinder' && h > 3) c.put(row + 1, col, '├' + '─'.repeat(w - 2) + '┤', style.box)
  const body = BOX_LINES(n)
  let y = row + 1 + Math.floor((h - 2 - body) / 2) + (n.shape === 'cylinder' && h > 3 ? 0 : 0)
  n.lines.forEach((text, k) => {
    const x = col + Math.floor((w - strWidth(text)) / 2)
    c.put(y, x, text, k === 0 && n.heading ? 'bold' : undefined)
    y++
    if (n.rules?.includes(k)) {
      c.put(y, col, '├' + '─'.repeat(w - 2) + '┤', style.box)
      y++
    }
  })
}
