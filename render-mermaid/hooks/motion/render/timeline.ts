// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { Script, Step } from '../script'
import { Canvas, fit, strWidth, type Lines, type Style } from '../canvas'
import type { TimelineFrame } from '../compile'

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(0))

/**
 * Lanes against time. The playhead runs between moments of change and stops
 * at each: only then are that moment's starts and ends lit, tied across lanes,
 * and the line under the axis says what changed.
 */
export function drawTimeline(script: Script, view: TimelineFrame, width: number): Lines {
  const lanes = script.lanes ?? []
  const labelW = Math.min(12, Math.max(...lanes.map(l => strWidth(l.label)), 4)) + 1
  const track = Math.max(4, width - labelW - 1)
  const x = (t: number) => labelW + Math.round((t / view.end) * (track - 1))

  // Each label takes the first row under its lane where it overlaps no other,
  // laid out from every event at once so nothing moves during play.
  const MAX_LABEL_ROWS = 3
  const labelRow = new Map<Step, number>()
  const laneTop: number[] = []
  let y0 = 0
  lanes.forEach(lane => {
    laneTop.push(y0)
    const ends: number[] = []
    for (const ev of view.events.filter(e => e.lane === lane.id)) {
      const from = x(ev.at ?? 0)
      let k = ends.findIndex(end => end < from)
      if (k < 0) k = ends.length < MAX_LABEL_ROWS ? ends.length : ends.length - 1
      ends[k] = from + strWidth(ev.label ?? '')
      labelRow.set(ev, k)
    }
    y0 += 1 + Math.max(1, ends.length)
  })
  const height = y0
  const rowOf = (ev: Step) => {
    const r = lanes.findIndex(l => l.id === ev.lane)
    return r < 0 ? -1 : laneTop[r]!
  }
  const c = new Canvas(width, height + 2)
  const m = view.moment
  const lit = (i: number): Style | undefined =>
    !m || !(m.started.includes(i) || m.ended.includes(i)) ? undefined : view.flash && m.focus.includes(i) ? 'flash' : 'hot'
  const changedLanes = new Set(m ? [...m.started, ...m.ended].map(i => view.events[i]!.lane) : [])

  lanes.forEach((lane, r) => {
    const y = laneTop[r]!
    c.put(y, 0, fit(lane.label, labelW - 1), changedLanes.has(lane.id) ? 'hot' : 'bold')
    c.hline(y, labelW, labelW + track - 1, '·', 'dim')
  })

  // Spans that follow one another on a lane alternate their fill, so each reads as its own.
  const fill = new Map<Step, string>()
  lanes.forEach(lane => {
    view.events.filter(e => e.lane === lane.id && e.duration).forEach((e, k) => fill.set(e, k % 2 ? '▓' : '█'))
  })
  const cuts: [number, number, Style][] = []

  // Only what changes at this moment is lit; everything else is history.
  view.events.slice(0, view.revealed).forEach((ev, i) => {
    const y = rowOf(ev)
    if (y < 0) return
    const style = lit(i)
    const start = ev.at ?? 0
    const stop = start + (ev.duration ?? 0)
    const x0 = x(start)
    if (ev.duration) {
      const reached = Math.min(stop, view.now)
      const cut = !!ev.cancelled && view.now >= stop
      const x1 = Math.max(x0, x(reached) - 1)
      // A span just starting is lit at its first cell; one just ending, whole.
      const body: Style = style && m!.ended.includes(i) ? style : cut ? 'dim' : 'accent'
      if (reached > start) c.hline(y, x0, x1, fill.get(ev) ?? '█', body)
      if (style && m!.started.includes(i)) c.put(y, x0, reached > start ? fill.get(ev) ?? '█' : '▌', style)
      else if (reached <= start) c.put(y, x0, '▌', 'accent')
      if (cut) cuts.push([y, x1, style ?? 'fail'])
    } else c.put(y, x0, '◆', style ?? 'accent')
    c.put(y + 1 + (labelRow.get(ev) ?? 0), x0, fit(ev.label ?? '', width - x0), style ?? 'dim')
  })
  // A span cut short ends in ✗, drawn over whatever starts there.
  for (const [y, cx, style] of cuts) c.put(y, cx, '✗', style === 'flash' ? 'flash' : 'fail')

  // The lanes changing together at this moment are tied by a line down the playhead.
  const px = x(view.now)
  if (m && changedLanes.size > 1) {
    const rows = [...changedLanes].map(id => laneTop[lanes.findIndex(l => l.id === id)]!).sort((p, q) => p - q)
    for (let y = rows[0]! + 1; y < rows[rows.length - 1]!; y++) if (c.isBlank(y, px)) c.put(y, px, '┊', 'hot')
  }
  for (let y = 0; y < height; y++) if (c.isBlank(y, px)) c.put(y, px, '│', 'current')

  const axis = height
  c.hline(axis, labelW, labelW + track - 1, '─', 'dim')
  c.put(axis, labelW, '0', 'dim')
  c.put(axis, labelW + track - strWidth(fmt(view.end)), fmt(view.end), 'dim')
  c.center(axis, px, `▲${fmt(view.now)}`, 'current')

  // What changes at this moment, in words; nothing while time just passes.
  if (m) {
    // Each change wears the mark it has in the chart: ✗ cut, ✓ done, ◆ instant, ▌ span start.
    const parts = [
      ...m.ended.map(i => view.events[i]!).map(ev => `${ev.cancelled ? '✗' : '✓'} ${ev.label ?? ''}`),
      ...m.started.map(i => view.events[i]!).map(ev => (ev.duration ? `▌${ev.label ?? ''}(${fmt(ev.duration)})` : `◆ ${ev.label ?? ''}`)),
    ]
    c.put(axis + 1, 0, fit(`▶ t=${fmt(view.now)}  ${parts.join('  ')}`, width), view.flash ? 'flash' : 'hot')
  }
  return c.lines()
}
