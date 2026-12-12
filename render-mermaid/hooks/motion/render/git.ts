// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { Script } from '../script'
import { Canvas, fit, strWidth, type Lines, type Style } from '../canvas'
import type { GitFrame } from '../compile'

type Cell = { y: number; x: number; ch: string }

/**
 * A commit graph. Commits are nodes, `(A)`, left to right in the order made,
 * each on a lane as `git log --graph` lines them up: a branch's lane holds its
 * first-parent history that no branch above it has, so when main
 * fast-forwards onto a feature's commits they rise to main's lane. A new commit grows in
 * along its edges from its parents. Branches are labels, `[main]`, sitting
 * above the commit they point at and sliding to the next one when they move,
 * so a fast-forward, a reset or a rebase reads as a label moving. Commits no
 * branch reaches any more are faint. When the graph is wider than the pane,
 * the oldest columns scroll off to the left.
 */
export function drawGit(script: Script, view: GitFrame, width: number): Lines {
  const branches = script.branches ?? []
  const lane = (id: string) => Math.max(0, branches.findIndex(b => b.id === id))
  // Each lane: a row for the branch labels, then the row of commits; lanes 3 rows apart.
  const commitRow = (id: string) => 3 * lane(id) + 1
  const sh = view.shifting
  /** The row a commit is drawn on: its lane's, or on its way between two while it moves. */
  const yOf = (label: string) => {
    const to = commitRow(view.rows[label] ?? byLabel.get(label)?.row ?? '')
    const from = sh?.from[label]
    return from === undefined ? to : Math.round(commitRow(from) + (to - commitRow(from)) * sh!.t)
  }
  const moving = (label: string) => sh?.from[label] !== undefined && sh.t < 1
  const height = Math.max(2, 3 * branches.length - 1)
  const c = new Canvas(width, height + 2)
  const col = new Map(view.commits.map((k, i) => [k.label, i]))
  const byLabel = new Map(view.commits.map(k => [k.label, k]))
  const orphans = new Set(view.orphans)
  const focus = new Set(view.focus)
  const lit: Style = view.flash ? 'flash' : 'hot'

  const nameW = Math.max(4, ...branches.map(b => strWidth(b.label)))
  const gutterW = Math.min(Math.floor(width / 3), nameW) + 1
  const cellW = Math.min(8, view.labelW + 2)
  const stride = cellW + 3
  const x0 = gutterW + 1
  const fitCols = Math.max(1, Math.floor((width - x0 + 3) / stride))
  const shift = Math.max(0, view.commits.length - fitCols)
  const cx = (label: string) => x0 + ((col.get(label) ?? 0) - shift) * stride + Math.floor(cellW / 2)
  const text = (label: string) => `(${fit(label, cellW - 2)})`
  // The first and last cells a commit's text takes.
  const left = (label: string) => cx(label) - Math.floor(strWidth(text(label)) / 2)
  const right = (label: string) => left(label) + strWidth(text(label)) - 1
  // A label centred on `x`, kept inside the graph's columns.
  const place = (x: number, s: string) => Math.max(x0, Math.min(width - strWidth(s), x - Math.floor(strWidth(s) / 2)))

  /** The cells of the edge from parent `p` to commit `k`, in order from the parent. */
  const path = (p: string, k: string, second: boolean): Cell[] => {
    const parent = byLabel.get(p)!
    const child = byLabel.get(k)!
    const py = yOf(parent.label)
    const y = yOf(child.label)
    const px = cx(p)
    const x = cx(k)
    const out: Cell[] = []
    const across = (row: number, a: number, b: number) => {
      for (let i = a; i <= b; i++) out.push({ y: row, x: i, ch: '─' })
    }
    const down = (at: number, a: number, b: number) => {
      const dir = b > a ? 1 : -1
      for (let i = a + dir; i !== b; i += dir) out.push({ y: i, x: at, ch: '│' })
    }
    if (py === y) across(y, right(p) + 1, left(k) - 1)
    else if (!second) {
      // Branching off: down (or up) from the parent, then along to the commit.
      down(px, py, y)
      out.push({ y, x: px, ch: py < y ? '╰' : '╭' })
      across(y, px + 1, left(k) - 1)
    } else {
      // Merged in: along the parent's lane, then up (or down) into the merge,
      // one column left of its centre, so a branch cut from the merge below
      // it runs alongside instead of through the same corner.
      const mx = x - 1
      across(py, right(p) + 1, mx - 1)
      out.push({ y: py, x: mx, ch: py > y ? '╯' : '╮' })
      down(mx, py, y)
    }
    return out
  }
  // Where two edges meet in a cell, the joint that shows both.
  const JOIN: Record<string, string> = {
    '│─': '┼', '─│': '┼',
    '│╰': '├', '╰│': '├', '│╭': '├', '╭│': '├',
    '│╯': '┤', '╯│': '┤', '│╮': '┤', '╮│': '┤',
  }
  const plot = (cells: Cell[], style: Style | undefined) => {
    for (const { y, x, ch } of cells) {
      if (x < x0 || x >= width) continue
      const at = c.at(y, x)
      const joint = JOIN[at + ch]
      if (joint) c.put(y, x, joint, style)
      else if (at === ' ' || (style === 'hot' && at !== ch)) c.put(y, x, ch, style)
    }
  }

  // Edges first, so the commits sit on top of them; the growing commit's edges last, partly drawn.
  const grow = view.growing
  for (const k of view.commits) {
    if (k.label === grow?.label) continue
    const style: Style = focus.has(k.label) && !orphans.has(k.label) ? 'hot' : 'dim'
    k.parents.forEach((p, i) => {
      // Edges of a commit on its way to another lane are drawn again once it lands.
      if (byLabel.has(p) && !moving(p) && !moving(k.label)) plot(path(p, k.label, i > 0), style)
    })
  }
  if (grow) {
    byLabel.get(grow.label)?.parents.forEach((p, i) => {
      if (!byLabel.has(p)) return
      const cells = path(p, grow.label, i > 0)
      plot(cells.slice(0, Math.ceil(cells.length * grow.t)), 'hot')
    })
  }

  // Copies made this step: a dotted line from the commit replayed, under the
  // lanes, to the copy. Not an edge: a copy has no link to its source.
  for (const cp of view.copies ?? []) {
    if (!byLabel.has(cp.from) || !byLabel.has(cp.to) || cx(cp.from) < x0) continue
    const sy = yOf(cp.from)
    const sx = cx(cp.from)
    const ty = yOf(cp.to)
    const tx = cx(cp.to)
    const low = Math.max(sy, ty) + 1
    const cells: Cell[] = []
    for (let y = sy + 1; y < low; y++) cells.push({ y, x: sx, ch: '┊' })
    cells.push({ y: low, x: sx, ch: '╰' })
    for (let x = sx + 1; x < tx; x++) cells.push({ y: low, x, ch: '┈' })
    cells.push({ y: low, x: tx, ch: '╯' })
    for (let y = low - 1; y > ty; y--) cells.push({ y, x: tx, ch: '┊' })
    for (const { y, x, ch } of cells.slice(0, Math.ceil(cells.length * cp.t)))
      if (x >= x0 && x < width && c.at(y, x) === ' ') c.put(y, x, ch, 'accent')
  }

  for (const k of view.commits) {
    if (k.label === grow?.label && grow.t < 1) continue
    if (cx(k.label) < x0) continue
    const style: Style = focus.has(k.label) ? lit : orphans.has(k.label) ? 'dim' : 'bold'
    c.put(yOf(k.label), left(k.label), text(k.label), style)
  }

  // Branch labels, above the commit each points at; the sliding one drawn on its way.
  const tag = (id: string) => `[${branches.find(b => b.id === id)?.label ?? id}]`
  const at = new Map<string, string[]>()
  for (const b of branches) {
    const tip = view.tips[b.id]
    if (!tip || view.sliding?.branch === b.id) continue
    at.set(tip, [...(at.get(tip) ?? []), b.id])
  }
  for (const [tip, ids] of at) {
    const k = byLabel.get(tip)
    const x = cx(tip)
    if (!k || x < x0) continue
    const tags = ids.map(tag).join('')
    const style: Style = ids.some(b => view.moved.includes(b)) ? lit : 'accent'
    c.put(yOf(tip) - 1, place(x, tags), tags, style)
  }
  const sl = view.sliding
  const to = sl && byLabel.get(sl.to)
  if (sl && to) {
    const from = sl.from ? byLabel.get(sl.from) : undefined
    const ty = yOf(to.label) - 1
    const tx = cx(sl.to)
    const fy = from ? yOf(from.label) - 1 : ty
    const fx = from ? cx(sl.from!) : tx
    const y = Math.round(fy + (ty - fy) * sl.t)
    const x = Math.round(fx + (tx - fx) * sl.t)
    const t = tag(sl.branch)
    c.put(y, place(x, t), t, 'flash')
  }

  // The gutter last, over any line that ran into it: each lane's branch name.
  branches.forEach(b => {
    const y = commitRow(b.id)
    c.put(y, 0, ' '.repeat(gutterW), undefined)
    c.put(y, 0, fit(b.label, gutterW - 1), view.moved.includes(b.id) ? lit : 'dim')
  })
  if (shift > 0) c.put(height, gutterW, '…', 'dim')

  if (view.beat) c.put(height + 1, 0, fit(`▶ ${view.beat}`, width), lit)
  return c.lines()
}
