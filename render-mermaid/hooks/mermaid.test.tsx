import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { findBlocks, kindOf } from './diagrams'
import { drawGraph } from './graph'
import { plain, strWidth } from './motion/canvas'
import { classGraph, erGraph, flowchartGraph } from './parsers'
import { clipLine, render } from './render'
import { gitScript, sequenceScript, stateScript } from './scripts'

const PANE = {
  plugin: 'render-mermaid',
  component: 'Pane',
  requestId: 'mermaid',
  props: {
    title: 'render-mermaid',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const TYPED = {
  command: 'render-mermaid',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 120 },
} as const

const FLOW = 'flowchart LR\n  A[Start] --> B[Done]'
const SEQ = 'sequenceDiagram\n  Alice->>Bob: hi\n  Bob-->>Alice: yo'
const MINDMAP = 'mindmap\n  root'

/** Stands in for the engine beneath the plugin, the transcript holding `messages`. */
function engine(on: On, messages: { role: 'user' | 'assistant'; text: string }[]) {
  const toasts: string[] = []
  on('command.register', () => ({ value: { command: 'render-mermaid' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: unknown }).text ?? e))
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.messages', () => ({
    value: messages.map((m, i) => ({ ...m, toolUses: [], uuid: `u${i}` })),
  }))
  return { toasts }
}

const block = (s: string) => '```mermaid\n' + s + '\n```'
const text = (source: string, width = 60) => {
  const r = render(source, width)
  if ('error' in r) throw new Error(r.error)
  return plain(r.lines)
}

test('fenced mermaid blocks are found, and only the types drawn here kept', () => {
  const found = findBlocks(`Here:\n${block(FLOW)}\nand\n~~~mermaid\n${SEQ}\n~~~\n${block(MINDMAP)}\n\`\`\`mermaid\ngraph TD\n  cut`)
  expect(found).toEqual([FLOW, SEQ, MINDMAP])
  expect(found.map(kindOf)).toEqual(['flowchart', 'sequence', undefined])
  expect(kindOf('---\ntitle: x\n---\n%% note\nstateDiagram-v2\n  [*] --> A')).toBe('state')
  for (const [head, kind] of [
    ['gitGraph', 'gitgraph'],
    ['timeline', 'timeline'],
    ['gantt', 'gantt'],
    ['xychart-beta', 'xychart'],
    ['classDiagram', 'class'],
    ['erDiagram', 'er'],
  ] as const)
    expect(kindOf(`${head}\n  x`)).toBe(kind)
  expect(kindOf('pie title Pets\n  "Dogs" : 3')).toBeUndefined()
})

test('a flowchart is laid out in layers, its labels by their edges, wide characters counted as two cells', () => {
  // Fullwidth letters stand in for CJK text: each takes two cells.
  const r = flowchartGraph('flowchart TD\n  A[Ｓｔａｒｔ] --> B{Ｃｈｅｃｋ}\n  B -->|ｙｅｓ| C[Ｄｏｎｅ]\n  B -->|ｎｏ| A')
  if ('error' in r) throw new Error(r.error)
  expect(r.graph.nodes.map(n => [n.id, n.shape])).toEqual([
    ['A', 'rect'],
    ['B', 'diamond'],
    ['C', 'rect'],
  ])
  expect(r.graph.edges.map(e => [e.from, e.to, e.label ?? ''])).toEqual([
    ['A', 'B', ''],
    ['B', 'C', 'ｙｅｓ'],
    ['B', 'A', 'ｎｏ'],
  ])
  const lines = plain(drawGraph(r.graph))
  const all = lines.join('\n')
  for (const w of ['Ｓｔａｒｔ', 'Ｃｈｅｃｋ', 'Ｄｏｎｅ', 'ｙｅｓ', 'ｎｏ']) expect(all).toContain(w)
  // A box's sides line up: its label row is as wide as its top.
  const mid = lines.find(l => l.includes('Ｓｔａｒｔ'))!
  const top = lines[lines.indexOf(mid) - 1]!
  const seg = (l: string, a: string, b: string) => strWidth(l.slice(l.indexOf(a), l.indexOf(b, l.indexOf(a) + 1) + 1))
  expect(seg(mid, '│', '│')).toBe(seg(top, '┌', '┐'))
  // The edge back up to A is drawn with its arrow into A.
  expect(all).toMatch(/[▲◄►▼]/)
})

test('chains, groups and link kinds read as mermaid writes them', () => {
  const r = flowchartGraph('graph LR\n  A & B --> C -.-> D ==> E\n  E -- text --> F\n  F --- G')
  if ('error' in r) throw new Error(r.error)
  expect(r.graph.edges.map(e => `${e.from}${e.to}:${e.line}:${e.head}:${e.label ?? ''}`)).toEqual([
    'AC:solid:arrow:',
    'BC:solid:arrow:',
    'CD:dotted:arrow:',
    'DE:thick:arrow:',
    'EF:solid:arrow:text',
    'FG:solid:none:',
  ])
  expect(text('graph LR\n  A & B --> C -.-> D ==> E')).toBeTruthy()
})

test('a class diagram puts the parent above, with its members in sections', () => {
  const r = classGraph('classDiagram\n  class Animal {\n    +String name\n    +speak() void\n  }\n  Animal <|-- Dog\n  Dog "1" --> "*" Leg : has')
  if ('error' in r) throw new Error(r.error)
  const animal = r.graph.nodes.find(n => n.id === 'Animal')!
  expect(animal.lines).toEqual(['Animal', '+String name', '+speak() void'])
  expect(animal.rules).toEqual([0, 1])
  expect(r.graph.edges[0]).toMatchObject({ from: 'Animal', to: 'Dog', tail: 'triangle', head: 'none' })
  expect(r.graph.edges[1]).toMatchObject({ from: 'Dog', to: 'Leg', head: 'arrow', label: 'has (1:*)' })
  const lines = text(r.graph.nodes.length ? 'classDiagram\n  Animal <|-- Dog' : '')
  expect(lines.findIndex(l => l.includes('Animal'))).toBeLessThan(lines.findIndex(l => l.includes('Dog')))
  expect(lines.join('\n')).toContain('△')
})

test('an ER diagram shows its attributes and cardinalities', () => {
  const er = 'erDiagram\n  USER ||--o{ ORDER : places\n  ORDER }|..|| ADDRESS : "ships to"\n  USER {\n    string name PK "login"\n  }'
  const r = erGraph(er)
  if ('error' in r) throw new Error(r.error)
  expect(r.graph.nodes.find(n => n.id === 'USER')!.lines).toEqual(['USER', 'string name PK'])
  expect(r.graph.edges.map(e => [e.label, e.line])).toEqual([
    ['places (1:0..*)', 'solid'],
    ['ships to (1..*:1)', 'dotted'],
  ])
  const all = text(er).join('\n')
  for (const w of ['USER', 'string name PK', 'places (1:0..*)', 'ships to (1..*:1)', 'ADDRESS']) expect(all).toContain(w)
})

test('sequence, state and gitGraph read into motion scripts', () => {
  const seq = sequenceScript('sequenceDiagram\n  participant U as User\n  U->>A: GET\n  Note over A: checks\n  A-->>U: 200', 'x')
  if ('error' in seq) throw new Error(seq.error)
  expect(seq.script.nodes).toEqual([
    { id: 'U', label: 'User' },
    { id: 'A', label: 'A' },
  ])
  expect(seq.script.steps).toEqual([
    { from: 'U', to: 'A', label: 'GET', note: 'checks' },
    { from: 'A', to: 'U', label: '200' },
  ])
  const st = stateScript('stateDiagram-v2\n  [*] --> Idle\n  Idle --> Run: go\n  Run --> Idle: stop\n  Run --> [*]', 'x')
  if ('error' in st) throw new Error(st.error)
  expect(st.script.initial).toBe('Idle')
  expect(st.script.steps.map(s => `${s.from}>${s.to}:${s.event}`)).toEqual(['Idle>Run:go', 'Run>Idle:stop', 'Run>[*]end:'])
  const git = gitScript('gitGraph\n  commit id: "A"\n  branch dev\n  checkout dev\n  commit\n  checkout main\n  merge dev', 'x')
  if ('error' in git) throw new Error(git.error)
  expect(git.script.branches!.map(b => b.id)).toEqual(['main', 'dev'])
  expect(git.script.steps.at(-1)).toEqual({ op: 'merge', branch: 'main', from: 'dev', ff: false })
  const drawn = text('gitGraph\n  commit id: "A"\n  branch dev\n  checkout dev\n  commit\n  checkout main\n  merge dev').join('\n')
  expect(drawn).toContain('(A)')
  expect(drawn).toContain('[main]')
})

test('timeline, gantt and xychart are drawn', () => {
  expect(text('timeline\n  title History\n  2002 : LinkedIn\n  2004 : Facebook : Google').join('\n')).toContain('2004  ●  Facebook')
  const gantt = text('gantt\n  dateFormat YYYY-MM-DD\n  a :done, a1, 2026-01-01, 3d\n  b :after a1, 2d\n  m : milestone, after a1, 0d').join('\n')
  expect(gantt).toContain('▒▒')
  expect(gantt).toContain('◆')
  const xy = text('xychart-beta\n  x-axis [jan, feb]\n  y-axis 0 --> 10\n  bar [5, 10]\n  line [2, 8]').join('\n')
  expect(xy).toContain('jan')
  expect(xy).toContain('█')
  expect(xy).toContain('●')
})

test('a diagram that cannot be read says which line', () => {
  const r = render('sequenceDiagram\n  Alice ~~ Bob', 60)
  expect('error' in r && r.error).toContain('Alice ~~ Bob')
})

test('a styled line is clipped by cells', () => {
  // Ｗ is a fullwidth letter, two cells wide.
  expect(clipLine([{ text: 'ab' }, { text: 'Ｗcd', style: 'dim' }], 1, 3)).toEqual([
    { text: 'b' },
    { text: 'Ｗ', style: 'dim' },
  ])
  expect(clipLine([{ text: 'abＷcd' }], 3, 3)).toEqual([{ text: ' cd' }])
})

test('the pane pages through the diagrams of the latest message that has them', async ($, on) => {
  const { toasts } = engine(on, [
    { role: 'user', text: `draw this\n${block('flowchart LR\n  X[Old] --> Y[Gone]')}` },
    { role: 'assistant', text: `${block(SEQ)}\n${block(MINDMAP)}\n${block(FLOW)}\n${block(SEQ)}` },
    { role: 'user', text: 'thanks' },
  ])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const out = await $.command.run({ ...TYPED, args: '' })
  expect(JSON.stringify(out)).toContain('2 diagrams')
  expect(toasts).toEqual([])

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Sequence diagram/ }))?.text).toContain('from Claude  1/2')
    expect(await ui.find({ type: 'Text', text: /Alice/ })).toBeTruthy()
    await ui.press({ key: 'source' })
    expect(await ui.find({ type: 'Text', text: /Alice->>Bob: hi/ })).toBeTruthy()
    await ui.press({ key: 'next' })
    expect((await ui.find({ type: 'Text', text: /Flowchart/ }))?.text).toContain('2/2')
    expect(await ui.find({ type: 'Text', text: /Start/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /mindmap|Old/ })).toBeFalsy()
    await ui.press({ key: 'next' })
    expect((await ui.find({ type: 'Text', text: /Flowchart/ }))?.text).toContain('2/2')
    await ui.press({ key: 'prev' })
    expect((await ui.find({ type: 'Text', text: /Sequence diagram/ }))?.text).toContain('1/2')
    await ui.unmount()
  }
})

test('with no diagrams the pane says so', async ($, on) => {
  engine(on, [{ role: 'user', text: 'hello' }])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /No Mermaid diagrams/ })).toBeTruthy()
  await ui.unmount()
})
