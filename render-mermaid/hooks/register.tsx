import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Diagram, DiagramKind, View } from '../types'
import { findBlocks, kindOf } from './diagrams'
import type { Lines, Style } from './motion/canvas'
import { clipLine, render, type Rendered } from './render'

const PANE = 'mermaid'
const COMMAND = 'render-mermaid'

// Change a tag when that value's fields change: it declines what an earlier
// version stored, which outlives a reload.
const diagramsAtom = atom({ plugin: 'render-mermaid', key: 'diagrams' } as const, [] as Diagram[], { shape: 'diagrams-4' })
const viewAtom = atom({ plugin: 'render-mermaid', key: 'view' } as const, { page: 0, x: 0, isSource: false } as View, {
  shape: 'view-1',
})

export const KIND_LABEL: Record<DiagramKind, string> = {
  flowchart: 'Flowchart',
  state: 'State diagram',
  sequence: 'Sequence diagram',
  class: 'Class diagram',
  er: 'ER diagram',
  xychart: 'XY chart',
  gitgraph: 'Git graph',
  timeline: 'Timeline',
  gantt: 'Gantt chart',
}

/** motion's styles, as the terminal paints them. */
const STYLE: Record<Style, Record<string, unknown>> = {
  dim: { dimColor: true },
  accent: { color: 'claude' },
  hot: { color: 'warning', bold: true },
  ok: { color: 'success' },
  fail: { color: 'error', bold: true },
  current: { color: 'suggestion', bold: true },
  flash: { color: 'warning', bold: true, underline: true },
  bold: { bold: true },
}

const blank = (): View => ({ page: 0, x: 0, isSource: false })

// Module state: a reload starts it over, and the next scan reads the
// transcript again.
let seen: string | undefined
const drawings = new Map<string, Rendered>()

function drawingOf(source: string, room: number): Rendered {
  const key = `${room}\u0000${source}`
  let d = drawings.get(key)
  if (!d) {
    if (drawings.size > 64) drawings.clear()
    d = render(source, room)
    drawings.set(key, d)
  }
  return d
}

/**
 * Reads the messages since the last scan. When one of them holds Mermaid
 * blocks, the latest such message's diagrams replace what the pane shows, from
 * its first page. Resolves whether they did.
 */
export async function scan($: EngineInterface): Promise<boolean> {
  const got = await $.session.messages(seen === undefined ? { last: 4096 } : { after: seen })
  if ('deny' in got) {
    seen = undefined
    return false
  }
  seen = got.at(-1)?.uuid ?? seen
  const latest = got.findLast(m => findBlocks(m.text).length > 0)
  if (!latest) return false
  const sources = [...new Set(findBlocks(latest.text))]
  // A type not drawn here is left out.
  const found = sources.flatMap(source => {
    const kind = kindOf(source)
    return kind ? [{ source, kind, role: latest.role }] : []
  })
  await update($, diagramsAtom, () => found)
  await update($, viewAtom, blank)
  return true
}

/** Shows another page. */
async function turn($: EngineInterface, page: (v: View) => number) {
  const total = (await read($, diagramsAtom)).length
  await update($, viewAtom, v => ({ ...blank(), page: Math.max(0, Math.min(total - 1, page(v))) }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: COMMAND,
      description: 'Draw the Mermaid diagrams from the latest message that has them in a pane',
    })
    void scan($).catch(() => {})
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      seen = undefined
      await update($, diagramsAtom, () => [])
      await update($, viewAtom, blank)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    // Keeps an open pane current: a message with diagrams replaces what it shows.
    if (e.agentId === undefined) await scan($)
    return result
  })

  on('command.run', { command: COMMAND }, async $ => {
    await scan($)
    const list = await read($, diagramsAtom)
    const opened = await $.ui.open({ id: PANE, title: 'render-mermaid', backgroundColor: 'transparent' })
    if (!opened.isPlaced) return { text: 'The render-mermaid pane could not be shown here (the window may be too narrow).' }
    return {
      text: list.length === 0 ? 'No Mermaid diagrams to draw yet.' : `${list.length} diagrams.`,
      isTextDisplayOnly: true,
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const list = await read($, diagramsAtom)
    if (list.length === 0) {
      return (
        <Box flexDirection="column">
          <Text dimColor>No Mermaid diagrams to draw yet.</Text>
          <Text dimColor>A ```mermaid block in a message shows up here.</Text>
        </Box>
      )
    }
    const view = await read($, viewAtom)
    const page = Math.max(0, Math.min(list.length - 1, view.page))
    const d = list[page]!
    const width = Math.max(20, e.props.bodyColumns)
    const drawing = drawingOf(d.source, width)

    const isSource = view.isSource || 'error' in drawing
    const lines: Lines = isSource
      ? d.source.split('\n').map(l => [{ text: l, ...('error' in drawing ? { style: 'dim' as const } : {}) }])
      : 'error' in drawing
        ? []
        : drawing.lines
    const wide = isSource || 'error' in drawing ? 0 : drawing.width
    const step = Math.max(8, Math.floor(width / 2))
    const maxX = Math.max(0, wide - width)
    const x = Math.min(view.x, maxX)
    const scrollX = (dx: number) => update($, viewAtom, v => ({ ...v, x: Math.max(0, Math.min(maxX, v.x + dx)) }))

    return (
      <Box flexDirection="column">
        <Text>
          <Text bold>{KIND_LABEL[d.kind]}</Text>
          <Text dimColor>
            {'  '}
            {d.role === 'assistant' ? 'from Claude' : 'from you'}
            {'  '}
            {page + 1}/{list.length}
          </Text>
          {maxX > 0 && (
            <Text dimColor>
              {'  '}
              cols {x + 1}-{Math.min(wide, x + width)} of {wide}
            </Text>
          )}
        </Text>
        {/* The buttons sit above the drawing, so they stay put whatever its height. */}
        <Box gap={2} flexWrap="wrap">
          <Button key="prev" hotkey="p" label="◀ Prev" dimColor={page === 0} onPress={() => turn($, v => v.page - 1)} />
          <Button
            key="next"
            hotkey="n"
            label="Next ▶"
            dimColor={page >= list.length - 1}
            onPress={() => turn($, v => v.page + 1)}
          />
          {!('error' in drawing) && (
            <Button
              key="source"
              hotkey="s"
              label={view.isSource ? 'Diagram' : 'Source'}
              onPress={() => update($, viewAtom, v => ({ ...v, isSource: !v.isSource }))}
            />
          )}
          {maxX > 0 && <Button key="left" hotkey="h" label="← Left" dimColor={x === 0} onPress={() => scrollX(-step)} />}
          {maxX > 0 && (
            <Button key="right" hotkey="l" label="Right →" dimColor={x >= maxX} onPress={() => scrollX(step)} />
          )}
        </Box>
        <Text> </Text>
        {'error' in drawing && <Text color="error">Could not draw it: {drawing.error}</Text>}
        {lines.map(l => {
          const segs = isSource ? l : clipLine(l, x, width)
          return (
            <Text>{segs.length === 0 ? ' ' : segs.map(s => (s.style ? <Text {...STYLE[s.style]}>{s.text}</Text> : s.text))}</Text>
          )
        })}
      </Box>
    )
  })
}
