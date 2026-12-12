import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import type { Script } from '../types'
import { plain } from './canvas'
import { compile, TWEEN } from './compile'
import { DEMOS } from './demos'
import { draw } from './render'
import { KINDS, validate } from './schema'

const PANE = {
  plugin: 'explain-in-motion',
  component: 'Pane',
  requestId: 'motion',
  props: {
    title: 'explain-in-motion',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

/** The person typing the command at the terminal. */
const TYPED = {
  command: 'explain-in-motion',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 120 },
} as const

/** Stands in for the engine beneath the plugin. */
function engine(on: On) {
  on('command.register', () => ({ value: { command: 'explain-in-motion' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__explain-in-motion__animate' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  return mock.clock(on)
}

test('every demo validates and compiles', async () => {
  for (const kind of KINDS) {
    const checked = validate(DEMOS[kind])
    expect(checked.ok).toBe(true)
    const frames = compile(DEMOS[kind])
    expect(frames.length).toBeGreaterThan(DEMOS[kind].steps.length * TWEEN)
    for (const f of frames) expect(draw(DEMOS[kind], f.view, 60).length).toBeGreaterThan(0)
  }
})

test('a script with unknown ids or an empty pop is rejected with reasons', async () => {
  const flow = validate({
    kind: 'flow',
    title: 'x',
    nodes: [{ id: 'a', label: 'A' }],
    steps: [{ from: 'a', to: 'b' }],
  })
  expect(flow.ok).toBe(false)
  if (!flow.ok) expect(flow.errors.join('\n')).toContain('unknown node "b"')

  const stack = validate({
    kind: 'stack',
    title: 'x',
    containers: [{ id: 's', label: 'S', order: 'lifo' }],
    steps: [{ op: 'pop', target: 's' }],
  })
  expect(stack.ok).toBe(false)
  if (!stack.ok) expect(stack.errors.join('\n')).toContain('empty container')
})

test('a finished flow message is drawn with its label and arrowhead', async () => {
  const s = DEMOS.flow
  const frames = compile(s)
  const settled = frames.find(f => f.step === 0 && f.view.kind === 'flow' && !f.view.active)!
  const text = plain(draw(s, settled.view, 60)).join('\n')
  expect(text).toContain('POST /login')
  expect(text).toContain('▶')
})

test('the tool plays a script in the pane and replay starts it over', async ($, on) => {
  const clock = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ran = await $.tool.call({ tool: 'mcp__explain-in-motion__animate', ...DEMOS.state })
  expect('deny' in ran && ran.deny).toBeFalsy()

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /UI states around a fetch/ })).toBeDefined()
    await ui.unmount()
  }

  // Play past the first step: its note shows.
  await clock.advance(125 * (6 + TWEEN + 2))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Submitting enters loading/ })).toBeDefined()

  // Run to the end, then replay: back before the first step.
  await clock.advance(125 * 2000)
  expect(await ui.find({ type: 'Text', text: /Closing the form goes back to idle/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Done/ })).toBeDefined()
  await ui.press({ key: 'replay' })
  expect(await ui.find({ type: 'Text', text: /Playing/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /0\/5/ })).toBeDefined()
  await ui.unmount()
})

test('a bad script is denied so the model can fix it', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ran = await $.tool.call({ tool: 'mcp__explain-in-motion__animate', kind: 'state', title: 'x', steps: [] })
  const said = 'deny' in ran && ran.deny ? ran.deny : (ran.text ?? '')
  expect(said).toContain('steps must be a non-empty array')
})

test('/explain-in-motion sends the model a prompt naming the kind and topic', async ($, on) => {
  const clock = engine(on)
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ ...TYPED, args: 'stack the event loop' })
  await clock.advance(1)
  expect(sent[0]).toContain('Kind: stack.')
  expect(sent[0]).toContain('Topic: the event loop')
})

test('/explain-in-motion demo plays without the model', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const out = await $.command.run({ ...TYPED, args: 'demo timeline' })
  expect(out.text).toBe('Playing the timeline demo.')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Promise\.all/ })).toBeDefined()
  await ui.unmount()
})

test('every frame of every demo draws at narrow and wide widths', () => {
  // Guards against a drawing loop that never ends (a frozen engine) at odd widths.
  for (const kind of KINDS) {
    const script = DEMOS[kind]
    for (const frame of compile(script))
      for (const width of [20, 33, 47, 60, 100]) expect(draw(script, frame.view, width).length).toBeGreaterThan(0)
  }
})

test('git: a rebase copies the branch onto its new base and leaves the old commit behind', () => {
  const s = DEMOS.git
  const frames = compile(s)
  const rebased = frames.filter(f => f.step === 6).at(-1)!
  const text = plain(draw(s, rebased.view, 60)).join('\n')
  expect(text).toContain("(C')")
  expect(text).toContain('[feat-b]')
  expect(text).toContain('rebase feat-b onto main')
  if (rebased.view.kind === 'git') expect(rebased.view.orphans).toEqual(['C'])

  const merged = frames.at(-1)!
  if (merged.view.kind === 'git') expect(merged.view.tips).toEqual({ main: 'M2', a: 'B', b: "C'" })
})

test('git: a fast-forward moves the feature commits up to main\'s lane', () => {
  const checked = validate({
    kind: 'git',
    title: 'x',
    branches: [
      { id: 'main', label: 'main' },
      { id: 'f', label: 'feature' },
    ],
    steps: [
      { op: 'commit', branch: 'main', label: 'A' },
      { op: 'branch', branch: 'f', from: 'main' },
      { op: 'commit', branch: 'f', label: 'B' },
      { op: 'merge', branch: 'main', from: 'f' },
    ],
  })
  expect(checked.ok).toBe(true)
  if (!checked.ok) return
  const frames = compile(checked.script)
  const before = frames.filter(f => f.step === 2).at(-1)!.view
  const after = frames.at(-1)!.view
  if (before.kind !== 'git' || after.kind !== 'git') throw new Error('not git')
  expect(before.rows.B).toBe('f')
  expect(after.rows.B).toBe('main')
  expect(frames.some(f => f.view.kind === 'git' && f.view.shifting?.from.B === 'f')).toBe(true)
  // Both branches now point at B, drawn on main's lane.
  const text = plain(draw(checked.script, after, 60))
  expect(text[0]).toContain('[main][feature]')
  expect(text[1]).toContain('(B)')
})

test('git: a merge of diverged branches makes a merge commit with two parents', () => {
  const checked = validate({
    kind: 'git',
    title: 'x',
    branches: [
      { id: 'main', label: 'main' },
      { id: 'f', label: 'feature' },
    ],
    steps: [
      { op: 'commit', branch: 'main', label: 'A' },
      { op: 'branch', branch: 'f', from: 'main' },
      { op: 'commit', branch: 'f', label: 'B' },
      { op: 'commit', branch: 'main', label: 'C' },
      { op: 'merge', branch: 'main', from: 'f' },
    ],
  })
  expect(checked.ok).toBe(true)
  if (!checked.ok) return
  const last = compile(checked.script).at(-1)!
  if (last.view.kind !== 'git') throw new Error('not git')
  expect(last.view.commits.at(-1)).toEqual({ label: 'M', row: 'main', parents: ['C', 'B'] })
  const text = plain(draw(checked.script, last.view, 60)).join('\n')
  expect(text).toContain('(M)')
  expect(text).toContain('╯')
})

test('git: a step naming an unknown branch or commit is rejected with reasons', () => {
  const checked = validate({
    kind: 'git',
    title: 'x',
    branches: [{ id: 'main', label: 'main' }],
    steps: [
      { op: 'commit', branch: 'dev', label: 'A' },
      { op: 'reset', branch: 'main', commit: 'Z' },
    ],
  })
  expect(checked.ok).toBe(false)
  if (!checked.ok) {
    expect(checked.errors.join('\n')).toContain('steps[0]: branch must be the id of one of the branches')
    expect(checked.errors.join('\n')).toContain('steps[1]: commit must be the label of a commit made earlier')
  }
})

test('git: a rebase shows a dotted line from each replayed commit to its copy, for that step only', () => {
  const s = DEMOS.git
  const frames = compile(s)
  const held = frames.filter(f => f.step === 6).at(-1)!
  if (held.view.kind !== 'git') throw new Error('not git')
  expect(held.view.copies).toEqual([{ from: 'C', to: "C'", t: 1 }])
  expect(plain(draw(s, held.view, 60)).join('\n')).toContain('┈')
  // A copy is not a child of its source: no edge joins them, and the line goes once the step is over.
  expect(held.view.commits.find(k => k.label === "C'")?.parents).toEqual(['M1'])
  const next = frames.filter(f => f.step === 7).at(-1)!
  expect(plain(draw(s, next.view, 60)).join('\n')).not.toContain('┈')
})

/** A PR stacked on another: pr1 has B and B2, pr2 has C on top. */
const stacked = (last: Record<string, unknown>[]) => ({
  kind: 'git',
  title: 'x',
  branches: [
    { id: 'main', label: 'main' },
    { id: 'pr1', label: 'pr1' },
    { id: 'pr2', label: 'pr2' },
  ],
  steps: [
    { op: 'commit', branch: 'main', label: 'A' },
    { op: 'branch', branch: 'pr1', from: 'main' },
    { op: 'commit', branch: 'pr1', label: 'B' },
    { op: 'commit', branch: 'pr1', label: 'B2' },
    { op: 'branch', branch: 'pr2', from: 'pr1' },
    { op: 'commit', branch: 'pr2', label: 'C' },
    { op: 'merge', branch: 'main', from: 'pr1', squash: true },
    ...last,
  ],
})

test('git: a squash merge makes one commit from the branch\'s commits and leaves the branch as it was', () => {
  const checked = validate(stacked([]))
  expect(checked.ok).toBe(true)
  if (!checked.ok) return
  const frames = compile(checked.script)
  const last = frames.at(-1)!.view
  if (last.kind !== 'git') throw new Error('not git')
  expect(last.commits.at(-1)).toEqual({ label: 'S', row: 'main', parents: ['A'], src: ['B', 'B2'] })
  expect(last.tips).toEqual({ main: 'S', pr1: 'B2', pr2: 'C' })
  // While it lands, dotted lines run from both squashed commits.
  const held = frames.filter(f => f.step === 6 && f.view.kind === 'git' && !!f.view.copies).at(-1)!.view
  if (held.kind === 'git') expect(held.copies?.map(c => c.from)).toEqual(['B', 'B2'])
})

test('git: after a squash merge, a plain rebase replays the squashed commits again; --onto leaves them out', () => {
  const plainRebase = validate(stacked([{ op: 'rebase', branch: 'pr2', onto: 'main' }]))
  const onto = validate(stacked([{ op: 'rebase', branch: 'pr2', onto: 'main', upstream: 'pr1' }]))
  if (!plainRebase.ok || !onto.ok) throw new Error('invalid')
  const tipsOf = (s: Script) => {
    const v = compile(s).at(-1)!.view
    if (v.kind !== 'git') throw new Error('not git')
    return v.commits.filter(k => k.parents[0] === 'S' || k.src).map(k => k.label)
  }
  expect(tipsOf(plainRebase.script)).toEqual(['S', "B'", "B2'", "C'"])
  expect(tipsOf(onto.script)).toEqual(['S', "C'"])
})
