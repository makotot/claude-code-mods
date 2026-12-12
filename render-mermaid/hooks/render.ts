/**
 * One diagram, drawn: which drawer each type goes to, and what the pane gets
 * back: styled lines and their width.
 */
import type { DiagramKind } from '../types'
import { type Chart, drawGantt, drawTimeline, drawXY } from './charts'
import { kindOf, normalize } from './diagrams'
import { drawGraph } from './graph'
import { charWidth, type Lines, type Segment, strWidth } from './motion/canvas'
import { compile, type GitFrame } from './motion/compile'
import { draw as drawScript } from './motion/render'
import { validate } from './motion/schema'
import type { Script } from './motion/script'
import { classGraph, erGraph, flowchartGraph, type ReadGraph } from './parsers'
import { gitScript, type Read, sequenceScript, stateScript } from './scripts'

export type Rendered = { lines: Lines; width: number } | { error: string }

const widthOf = (lines: Lines) => Math.max(0, ...lines.map(l => l.reduce((n, s) => n + strWidth(s.text), 0)))
const done = (lines: Lines): Rendered => {
  while (lines.length && lines.at(-1)!.length === 0) lines.pop()
  return { lines, width: widthOf(lines) }
}

const READERS: Partial<Record<DiagramKind, (source: string, title: string) => Read>> = {
  sequence: sequenceScript,
  state: stateScript,
  gitgraph: gitScript,
}

/** The whole diagram at rest: every message, transition or commit, nothing lit. */
function still(script: Script, width: number): Lines {
  switch (script.kind) {
    case 'flow': {
      const done = script.steps.map(s => ({ from: s.from!, to: s.to!, label: s.label ?? '' }))
      return drawScript(script, { kind: 'flow', done, fresh: false, flash: false }, width)
    }
    case 'state': {
      const view = { kind: 'state' as const, current: script.initial!, trail: [], flash: false }
      // The last two rows say where the machine is now: nothing, when nothing plays.
      return drawScript(script, view, width).slice(0, -2)
    }
    default: {
      const frames = compile(script)
      const last = frames.at(-1)!.view as GitFrame
      const view: GitFrame = { ...last, focus: [], moved: [], flash: false, beat: undefined }
      delete view.copies
      delete view.growing
      delete view.sliding
      delete view.shifting
      return drawScript(script, view, width)
    }
  }
}

export function render(source: string, width: number): Rendered {
  const kind = kindOf(source)
  const text = normalize(source)
  const read = kind && READERS[kind]
  if (read) {
    const got = read(text, 'Mermaid')
    if ('error' in got) return got
    const checked = validate(got.script)
    if (!checked.ok) return { error: checked.errors.join('; ') }
    return done(still(checked.script, width))
  }
  const chart = kind && CHARTS[kind]
  if (chart) {
    const got = chart(text, width)
    return 'error' in got ? got : done(got.lines)
  }
  const graph = kind && GRAPHS[kind]
  if (graph) {
    const got = graph(text)
    return 'error' in got ? got : done(drawGraph(got.graph))
  }
  return { error: 'This type of diagram is not drawn here' }
}

const CHARTS: Partial<Record<DiagramKind, (source: string, width: number) => Chart>> = {
  timeline: drawTimeline,
  gantt: drawGantt,
  xychart: drawXY,
}
const GRAPHS: Partial<Record<DiagramKind, (source: string) => ReadGraph>> = {
  flowchart: flowchartGraph,
  class: classGraph,
  er: erGraph,
}

/** The cells of a styled line from column `x`, `width` wide; a wide character cut by an edge becomes a space. */
export function clipLine(line: Segment[], x: number, width: number): Segment[] {
  const out: Segment[] = []
  let col = 0
  for (const seg of line) {
    let text = ''
    for (const ch of seg.text) {
      const w = charWidth(ch)
      const end = col + w
      if (end > x && col < x + width) text += col < x || end > x + width ? ' ' : ch
      col = end
    }
    if (text) out.push({ ...seg, text })
    if (col >= x + width) break
  }
  return out
}
