import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Kind, Player, Script } from '../types'
import type { Style } from './canvas'
import { strWidth, wrap } from './canvas'
import { compile, type Frame } from './compile'
import { DEMOS } from './demos'
import { draw } from './render'
import { inputSchema, KIND_GUIDE, KINDS, validate } from './schema'

const PANE = 'motion'
const TOOL = 'animate'
const COMMAND = 'explain-in-motion'
const DEFAULT_TICK = 125

// Change a tag when that value's fields change: it declines what an earlier
// version stored, which outlives a reload.
const scriptAtom = atom({ plugin: 'explain-in-motion', key: 'script' } as const, null, { shape: 'script-2' })
const playerAtom = atom({ plugin: 'explain-in-motion', key: 'player' } as const, { frame: 0, playing: false, run: 0 } as Player, {
  shape: 'player-2',
})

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

const isKind = (s: string | undefined): s is Kind => !!s && (KINDS as readonly string[]).includes(s)

export function explainPrompt(kind: Kind | undefined, topic: string): string {
  return [
    `Explain the following as an animation in the explain-in-motion pane: call the mcp__explain-in-motion__${TOOL} tool with a script.`,
    topic
      ? `Topic: ${topic}`
      : 'Topic: the part of our recent conversation that is hardest to grasp from text alone (an order of events, back-and-forth, concurrency, state changes).',
    kind ? `Kind: ${kind}.` : 'Kind: pick the one that fits:\n' + KIND_GUIDE,
    'Use 4-12 steps. Give every step a short note in the language of our conversation; labels stay short. After the call, add at most two sentences.',
  ].join('\n')
}

// Module state: a reload starts it over (and stops the old timer).
let timer: Timer | undefined
let cache: { run: number; frames: Frame[] } | undefined

function framesFor(script: Script, run: number) {
  if (cache?.run !== run) cache = { run, frames: compile(script) }
  return cache.frames
}

function stop() {
  timer?.cancel()
  timer = undefined
}

/** Runs the clock from the player's current frame to the end, then pauses. */
async function run($: EngineInterface, from: number) {
  const script = await read($, scriptAtom)
  if (!script) return
  stop()
  const p = await update($, playerAtom, p => ({ frame: from, playing: true, run: p.run + 1 }))
  const id = p.run
  const frames = framesFor(script, id)
  const t: Timer = $.clock.every(script.tickMs ?? DEFAULT_TICK, () => {
    void update($, playerAtom, p => {
      if (p.run !== id || !p.playing) return p
      if (p.frame >= frames.length - 1) return { ...p, playing: false }
      return { ...p, frame: p.frame + 1 }
    }).then(p => {
      if (p.run !== id || !p.playing) {
        t.cancel()
        if (timer === t) timer = undefined
      }
    })
  })
  timer = t
}

/** Plays the stored script from its first frame. */
async function play($: EngineInterface) {
  await run($, 0)
}

/** Stores a script, opens the pane and plays it. */
async function show($: EngineInterface, script: Script) {
  await update($, scriptAtom, () => script)
  const opened = await $.ui.open({ id: PANE, title: 'explain-in-motion', backgroundColor: 'transparent' })
  await play($)
  return opened
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: COMMAND,
      description: 'Explain something as an animation in a pane',
      argumentHint: '[flow|stages|timeline|stack|state|git] [what to explain] | demo <kind>',
    })
    await $.tool.register({
      name: TOOL,
      title: 'Animate',
      description:
        'Play a short animation in the explain-in-motion pane beside the chat, from a script you write. ' +
        'Use it when an explanation is about motion (an order of events, messages going back and forth, ' +
        'concurrency, pushing and popping, state changes) and prose or a static diagram would show it all at once. ' +
        'Kinds:\n' +
        KIND_GUIDE,
      whenToUse: 'When an explanation depends on order, back-and-forth, timing overlap, stacking or state changes.',
      inputSchema,
      isDeferred: false,
      isReadOnly: true,
    })
    // A reload stops the old timer: pick the stored animation up where it was.
    const p = await read($, playerAtom)
    if (p.playing) void run($, p.frame)
    return next(e)
  })

  on('tool.run', { tool: 'mcp__explain-in-motion__animate' }, async ($, e) => {
    const { tool: _t, tool_use_id: _id, ...input } = e as Record<string, unknown>
    const checked = validate(input)
    if (!checked.ok) return { deny: 'Script rejected; fix and call again:\n- ' + checked.errors.join('\n- ') }
    const opened = await show($, checked.script)
    const steps = checked.script.steps.length
    const where = opened.isPlaced
      ? 'It is playing in the explain-in-motion pane.'
      : 'The pane could not be shown right now (the window may be too narrow).'
    // A registered tool's result is text (or content blocks), not an object.
    return {
      result: `Animation "${checked.script.title}" (${checked.script.kind}, ${steps} steps) accepted. ${where}`,
    }
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const words = e.args.trim().split(/\s+/).filter(Boolean)
    if (words[0] === 'demo') {
      const kind = words[1]
      if (!isKind(kind)) return { text: `Usage: /${COMMAND} demo <${KINDS.join('|')}>` }
      await show($, DEMOS[kind])
      return { text: `Playing the ${kind} demo.`, isTextDisplayOnly: true }
    }
    const kind = isKind(words[0]) ? words[0] : undefined
    const topic = (kind ? words.slice(1) : words).join(' ')
    const text = explainPrompt(kind, topic)
    // Started as the person's own turn where the host allows it from here;
    // where it refuses (the command holds a turn), sent once the hook is done.
    void $.prompt.submit({ text, consent: `Typed /${COMMAND} ${e.args}`.trim() }).catch(() => {
      $.clock.after(0, () => void $.prompt.submit({ text }).catch(() => $.ui.toast('motion: could not send the prompt')))
    })
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const script = await read($, scriptAtom)
    if (!script) {
      return (
        <Box flexDirection="column">
          <Text dimColor>Nothing to play yet.</Text>
          <Text dimColor>Try /{COMMAND} demo flow</Text>
        </Box>
      )
    }
    const p = await read($, playerAtom)
    const frames = framesFor(script, p.run)
    const frame = frames[Math.min(p.frame, frames.length - 1)]!
    const width = Math.max(20, e.props.bodyColumns)
    const total = script.steps.length
    const at = frame.step < 0 ? 0 : frame.step + 1
    const note = frame.note ? wrap(frame.note, width) : []
    // Rows left for the drawing once the title, status, note and button have theirs.
    const rows = e.props.scroll.bodyRows - (6 + Math.max(1, note.length))
    const lines = draw(script, frame.view, width, rows)
    const done = !p.playing
    const ended = done && p.frame >= frames.length - 1
    const status = !done ? '▶ Playing' : ended ? '■ Done' : '⏸ Paused'
    const count = `${at}/${total}`
    // The bar takes the rest of the row: status, two spaces, bar, two spaces, count.
    const barW = Math.max(6, width - strWidth(status) - strWidth(count) - 4)
    // The bar moves with the step count alone, a step at a time, not with each frame.
    const filled = total === 0 ? 0 : Math.round((barW * at) / total)

    return (
      <Box flexDirection="column">
        <Text>
          <Text bold>{script.title}</Text>
          <Text dimColor>
            {'  '}
            {script.kind}
          </Text>
        </Text>
        <Text>
          <Text color={ended ? 'success' : 'claude'}>{status}</Text>
          {'  '}
          <Text color={ended ? 'success' : 'claude'}>{'━'.repeat(filled)}</Text>
          <Text dimColor>{'─'.repeat(barW - filled)}</Text>
          <Text dimColor>
            {'  '}
            {count}
          </Text>
        </Text>
        <Text> </Text>
        {lines.map(segs => (
          <Text>
            {segs.length === 0 ? ' ' : segs.map(s => (s.style ? <Text {...STYLE[s.style]}>{s.text}</Text> : s.text))}
          </Text>
        ))}
        <Text> </Text>
        {note.map(l => (
          <Text color="claude">{l}</Text>
        ))}
        <Box marginTop={1} gap={2}>
          <Button key="replay" hotkey="r" label="↻ Replay" onPress={() => play($)} />
        </Box>
      </Box>
    )
  })
}
