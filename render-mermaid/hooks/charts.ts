/**
 * Diagrams drawn here, on motion's canvas: timeline, gantt and xychart. Each
 * takes the source and the room across, and answers styled lines or an error.
 */
import { Canvas, fit, type Lines, type Style, strWidth, wrap } from './motion/canvas'

export type Chart = { lines: Lines } | { error: string }

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, '$1')
const body = (source: string) =>
  source
    .split('\n')
    .slice(1)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('%%'))
/** `title X` on the header line or its own line. */
const titleIn = (line: string) => /^(?:\S+\s+)?title\s+(.+)$/i.exec(line)?.[1]?.trim()

/** Colors handed out in turn to series, slices and sections. */
const PALETTE: Style[] = ['accent', 'ok', 'current', 'hot', 'fail']

// ── timeline ────────────────────────────────────────────────────────────────

type Period = { section?: string; period: string; events: string[] }

export function drawTimeline(source: string, width: number): Chart {
  let title: string | undefined
  let section: string | undefined
  const periods: Period[] = []
  for (const line of body(source)) {
    const t = titleIn(line)
    if (t !== undefined && /^title\s/i.test(line)) {
      title = t
      continue
    }
    const s = /^section\s+(.+)$/i.exec(line)
    if (s) {
      section = s[1]!.trim()
      continue
    }
    const parts = line.split(/\s*:\s*/)
    if (line.startsWith(':')) {
      const last = periods.at(-1)
      if (!last) return { error: `An event with no period: ${line}` }
      last.events.push(...parts.slice(1).filter(Boolean))
      continue
    }
    periods.push({ section, period: parts[0]!, events: parts.slice(1).filter(Boolean) })
  }
  if (periods.length === 0) return { error: 'No periods to draw' }

  const periodW = Math.min(Math.max(...periods.map(p => strWidth(p.period))), Math.floor(width / 3))
  const textX = periodW + 5
  const textW = Math.max(8, width - textX)
  const c = new Canvas(width, 0)
  let y = 0
  if (title) {
    c.put(y, 0, fit(title, width), 'bold')
    y += 2
  }
  let shown: string | undefined
  const sections = [...new Set(periods.map(p => p.section))]
  periods.forEach((p, i) => {
    const color = PALETTE[Math.max(0, sections.indexOf(p.section)) % PALETTE.length]!
    if (p.section !== undefined && p.section !== shown) {
      if (i > 0) y++
      const head = ` ${fit(p.section, width - 6)} `
      c.put(y, 0, '──' + head + '─'.repeat(Math.max(0, width - strWidth(head) - 2)), color)
      y += 2
      shown = p.section
    }
    const label = fit(p.period, periodW)
    c.put(y, periodW - strWidth(label), label, 'bold')
    c.put(y, periodW + 2, '●', color)
    const lines = p.events.flatMap(e => wrap(e, textW - 2).map((l, k) => (k === 0 ? `${l}` : `  ${l}`)))
    if (lines.length === 0) lines.push('')
    lines.forEach((l, k) => {
      if (k > 0) c.put(y, periodW + 2, '│', 'dim')
      c.put(y, textX, l)
      y++
    })
    // The line runs on to the next period, not across into the next section.
    if (i < periods.length - 1 && periods[i + 1]!.section === p.section) {
      c.put(y, periodW + 2, '│', 'dim')
      y++
    }
  })
  return { lines: c.lines() }
}

// ── gantt ───────────────────────────────────────────────────────────────────

type Task = { section?: string; name: string; id?: string; start: number; end: number; tags: Set<string> }
const DAY = 86_400_000

function parseDate(s: string): number | undefined {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(s.trim())
  if (!m) return undefined
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0))
}
function parseSpan(s: string): number | undefined {
  const m = /^([\d.]+)\s*(ms|s|m|h|d|w)$/.exec(s.trim())
  if (!m) return undefined
  const unit = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: DAY, w: 7 * DAY }[m[2] as 'd']
  return Number(m[1]) * unit
}
const day = (t: number) => new Date(t).toISOString().slice(5, 10)

export function drawGantt(source: string, width: number): Chart {
  let title: string | undefined
  let section: string | undefined
  const tasks: Task[] = []
  const byId = new Map<string, Task>()
  for (const line of body(source)) {
    if (/^(dateFormat|axisFormat|tickInterval|excludes|includes|todayMarker|weekday|inclusiveEndDates|topAxis)\b/i.test(line)) continue
    const t = /^title\s+(.+)$/i.exec(line)
    if (t) {
      title = t[1]!.trim()
      continue
    }
    const s = /^section\s+(.+)$/i.exec(line)
    if (s) {
      section = s[1]!.trim()
      continue
    }
    const m = /^(.+?)\s*:\s*(.+)$/.exec(line)
    if (!m) return { error: `Could not read: ${line}` }
    const parts = m[2]!.split(',').map(p => p.trim())
    const tags = new Set<string>()
    while (parts.length && /^(done|active|crit|milestone)$/.test(parts[0]!)) tags.add(parts.shift()!)
    // What is left: [id,] [start,] end — the end alone, or start and end, or all three.
    let id: string | undefined
    if (parts.length === 3) id = parts.shift()
    let start: number | undefined
    if (parts.length === 2) {
      const from = parts.shift()!
      const after = /^after\s+(.+)$/i.exec(from)
      if (after) {
        const ends = after[1]!.split(/\s+/).map(x => byId.get(x)?.end)
        if (ends.some(e => e === undefined)) return { error: `Unknown task in: ${from}` }
        start = Math.max(...(ends as number[]))
      } else start = parseDate(from)
      if (start === undefined) return { error: `Could not read the start: ${from}` }
    }
    start ??= tasks.at(-1)?.end
    if (start === undefined) return { error: `The first task needs a start date: ${line}` }
    const until = parts[0] ?? ''
    const end = parseDate(until) ?? (parseSpan(until) !== undefined ? start + parseSpan(until)! : undefined)
    if (end === undefined) return { error: `Could not read the end: ${until}` }
    const task: Task = { section, name: m[1]!.trim(), id, start, end, tags }
    tasks.push(task)
    if (id) byId.set(id, task)
  }
  if (tasks.length === 0) return { error: 'No tasks to draw' }

  const t0 = Math.min(...tasks.map(t => t.start))
  const t1 = Math.max(...tasks.map(t => t.end), t0 + DAY)
  const nameW = Math.min(Math.max(...tasks.map(t => strWidth(t.name))), Math.floor(width / 3))
  const x0 = nameW + 2
  const span = Math.max(10, width - x0 - 1)
  const col = (t: number) => x0 + Math.round(((t - t0) / (t1 - t0)) * span)
  const c = new Canvas(width, 0)
  let y = 0
  if (title) {
    c.put(y, 0, fit(title, width), 'bold')
    y += 2
  }
  // The axis: first and last day, and the middle where there is room.
  const ticks = [t0, t1]
  if (span >= 30) ticks.splice(1, 0, t0 + (t1 - t0) / 2)
  c.hline(y + 1, x0, x0 + span, '─', 'dim')
  for (const t of ticks) {
    const x = col(t)
    const label = day(t)
    c.put(y, Math.min(Math.max(x0, x - 2), x0 + span - strWidth(label) + 1), label, 'dim')
    c.put(y + 1, x, '┬', 'dim')
  }
  y += 2
  let shown: string | undefined
  const sections = [...new Set(tasks.map(t => t.section))]
  for (const t of tasks) {
    if (t.section !== undefined && t.section !== shown) {
      c.put(y, 0, fit(t.section, width), 'bold')
      y++
      shown = t.section
    }
    const color: Style = t.tags.has('crit')
      ? 'fail'
      : t.tags.has('done')
        ? 'dim'
        : t.tags.has('active')
          ? 'current'
          : PALETTE[Math.max(0, sections.indexOf(t.section)) % 2 === 0 ? 0 : 1]!
    const name = fit(t.name, nameW)
    c.put(y, 0, name, t.tags.has('done') ? 'dim' : undefined)
    const a = col(t.start)
    const b = Math.max(a, col(t.end) - 1)
    if (t.tags.has('milestone') || t.end === t.start) c.put(y, a, '◆', color)
    else c.put(y, a, (t.tags.has('done') ? '▒' : '█').repeat(b - a + 1), color)
    y++
  }
  return { lines: c.lines() }
}

// ── xychart ─────────────────────────────────────────────────────────────────

const EIGHTHS = ' ▁▂▃▄▅▆▇█'
const list = (s: string) =>
  s
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map(x => unquote(x))
    .filter(x => x !== '')

/** Bars and lines over categories: bars in eighths of a cell, lines as points. */
export function drawXY(source: string, width: number): Chart {
  const head = source.split('\n')[0] ?? ''
  const horizontal = /\bhorizontal\b/i.test(head)
  let title: string | undefined
  let cats: string[] | undefined
  let yRange: [number, number] | undefined
  let yTitle: string | undefined
  const series: { kind: 'bar' | 'line'; values: number[] }[] = []
  for (const line of body(source)) {
    const t = /^title\s+(.+)$/i.exec(line)
    if (t) {
      title = unquote(t[1]!)
      continue
    }
    // Categories are drawn as given; a numeric x range leaves them numbered.
    if (/^x-axis\b/i.test(line)) {
      const bracket = /\[(.*)\]/.exec(line)
      if (bracket) cats = list(bracket[1]!)
      continue
    }
    if (/^y-axis\b/i.test(line)) {
      const r = /(-?[\d.]+)\s*-->\s*(-?[\d.]+)/.exec(line)
      if (r) yRange = [Number(r[1]), Number(r[2])]
      const q = /^y-axis\s+"([^"]*)"/i.exec(line) ?? /^y-axis\s+([^\d\s-][^\s]*)/i.exec(line)
      if (q) yTitle = q[1]
      continue
    }
    const s = /^(bar|line)\s+(?:"[^"]*"\s+)?\[(.*)\]$/i.exec(line)
    if (s) {
      series.push({ kind: s[1]!.toLowerCase() as 'bar' | 'line', values: list(s[2]!).map(Number) })
      continue
    }
    return { error: `Could not read: ${line}` }
  }
  if (series.length === 0) return { error: 'No bar or line to draw' }
  const n = Math.max(...series.map(s => s.values.length))
  const labels = cats ?? Array.from({ length: n }, (_, i) => String(i + 1))
  const all = series.flatMap(s => s.values).filter(Number.isFinite)
  const [lo, hi] = yRange ?? [Math.min(0, ...all), Math.max(...all)]
  const span = hi - lo || 1
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(1)}`)
  const bars = series.filter(s => s.kind === 'bar')
  const c = new Canvas(width, 0)
  let y = 0
  if (title) {
    c.put(y, 0, fit(title, width), 'bold')
    y += 2
  }
  if (yTitle) {
    c.put(y, 0, fit(yTitle, width), 'dim')
    y++
  }

  if (horizontal) {
    const labelW = Math.min(Math.max(...labels.map(strWidth)), Math.floor(width / 3))
    const barW = Math.max(4, width - labelW - 9)
    labels.forEach((label, i) => {
      series.forEach((s, k) => {
        const v = s.values[i]
        if (v === undefined || !Number.isFinite(v)) return
        const cells = Math.max(0, ((v - lo) / span) * barW)
        const whole = Math.floor(cells)
        const color = PALETTE[k % PALETTE.length]
        if (k === 0) c.put(y, labelW - strWidth(fit(label, labelW)), fit(label, labelW))
        c.put(y, labelW + 1, '│', 'dim')
        if (s.kind === 'bar') c.put(y, labelW + 2, '█'.repeat(whole) + (cells - whole >= 0.5 ? '▌' : ''), color)
        else c.put(y, labelW + 2 + Math.min(barW - 1, whole), '●', color)
        c.put(y, labelW + 3 + barW, fmt(v), 'dim')
        y++
      })
    })
    return { lines: c.lines() }
  }

  const axisW = Math.max(strWidth(fmt(lo)), strWidth(fmt(hi)), strWidth(fmt((lo + hi) / 2)))
  const x0 = axisW + 2
  const colW = Math.max(2, Math.min(Math.max(3, ...labels.map(l => strWidth(l) + 1)), Math.floor((width - x0) / Math.max(1, n))))
  const barW = Math.max(1, Math.floor((colW - 1) / Math.max(1, bars.length)))
  const H = 10
  const rowOf = (v: number) => H - 1 - Math.round(((v - lo) / span) * (H - 1))
  // The y axis: top, middle and bottom values.
  for (let r = 0; r < H; r++) c.put(y + r, axisW + 1, '│', 'dim')
  for (const v of [hi, (lo + hi) / 2, lo]) {
    c.put(y + rowOf(v), axisW - strWidth(fmt(v)), fmt(v), 'dim')
    c.put(y + rowOf(v), axisW + 1, '┤', 'dim')
  }
  labels.forEach((_, i) => {
    const left = x0 + i * colW
    bars.forEach((s, k) => {
      const v = s.values[i]
      if (v === undefined || !Number.isFinite(v)) return
      const eighths = Math.max(0, Math.round(((v - lo) / span) * H * 8))
      const color = PALETTE[series.indexOf(s) % PALETTE.length]
      for (let r = 0; r < H; r++) {
        const fill = Math.min(8, Math.max(0, eighths - (H - 1 - r) * 8))
        if (fill > 0) c.put(y + r, left + k * barW, EIGHTHS[fill]!.repeat(barW), color)
      }
    })
    series.forEach((s, k) => {
      if (s.kind !== 'line') return
      const v = s.values[i]
      if (v === undefined || !Number.isFinite(v)) return
      c.put(y + rowOf(v), left + Math.floor((colW - 1) / 2), '●', PALETTE[k % PALETTE.length])
    })
  })
  c.put(y + H, axisW + 1, '└' + '─'.repeat(Math.max(0, n * colW)), 'dim')
  labels.forEach((l, i) => c.put(y + H + 1, x0 + i * colW, fit(l, colW - 1), 'dim'))
  return { lines: c.lines() }
}
