/**
 * Mermaid diagrams that motion's kinds already draw, read into motion scripts:
 * a sequence diagram as `flow`, a state diagram as `state`, a gitGraph as
 * `git`. Each answers a script, or an error saying which line it could not read.
 */
import type { Entity, Script, Step } from './motion/script'

export type Read = { script: Script } | { error: string }

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, '$1')
/** The diagram's lines after the header, trimmed, without blanks and comments. */
const body = (source: string) =>
  source
    .split('\n')
    .slice(1)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('%%'))

class Names {
  readonly list: Entity[] = []
  add(id: string, label = id) {
    const found = this.list.find(e => e.id === id)
    if (found) {
      if (label !== id) found.label = label
    } else this.list.push({ id, label })
    return id
  }
}

const ARROW = /^(.+?)\s*(-->>|->>|-->|->|--x|-x|--\)|-\))\s*([+-]?)\s*(.+?)\s*:\s*(.*)$/
const SKIP_SEQ = /^(autonumber|activate|deactivate|loop|alt|else|opt|par|and|critical|break|rect|end|box|title|link|links|create|destroy)\b/i

export function sequenceScript(source: string, title: string): Read {
  const nodes = new Names()
  const steps: Step[] = []
  let pending: string[] = []
  for (const line of body(source)) {
    const who = /^(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/i.exec(line)
    if (who) {
      nodes.add(unquote(who[2]!), who[3] ? unquote(who[3]) : undefined)
      continue
    }
    // A note explains the message before it (or, at the start, the first one).
    const note = /^note\s+(?:left of|right of|over)\s+[^:]+:\s*(.*)$/i.exec(line)
    if (note) {
      const text = note[1]!.replace(/<br\s*\/?>/gi, ' ')
      const last = steps.at(-1)
      if (last) last.note = last.note ? `${last.note} / ${text}` : text
      else pending.push(text)
      continue
    }
    const m = ARROW.exec(line)
    if (m) {
      const from = nodes.add(unquote(m[1]!))
      const to = nodes.add(unquote(m[4]!))
      const step: Step = { from, to, label: m[5]!.replace(/<br\s*\/?>/gi, ' ') }
      if (pending.length) {
        step.note = pending.join(' / ')
        pending = []
      }
      steps.push(step)
      continue
    }
    if (SKIP_SEQ.test(line)) continue
    return { error: `Could not read: ${line}` }
  }
  if (steps.length === 0) return { error: 'No messages to draw' }
  return { script: { kind: 'flow', title, nodes: nodes.list, steps } }
}

const START = '[*]'
const END_ID = '[*]end'

export function stateScript(source: string, title: string): Read {
  const states = new Names()
  const steps: Step[] = []
  let initial: string | undefined
  let depth = 0
  for (const line of body(source)) {
    if (/^direction\s/i.test(line) || /^(note|classDef|class|style)\b/i.test(line) || /^end note$/i.test(line)) continue
    if (line === '}') {
      depth = Math.max(0, depth - 1)
      continue
    }
    // A composite state is drawn as one state: what is inside it is left out.
    if (/\{$/.test(line)) {
      const name = /^state\s+(?:"[^"]*"\s+as\s+)?(\S+)/i.exec(line)?.[1]
      if (depth === 0 && name) states.add(name)
      depth++
      continue
    }
    if (depth > 0) continue
    const decl = /^state\s+"([^"]+)"\s+as\s+(\S+)$/i.exec(line)
    if (decl) {
      states.add(decl[2]!, decl[1])
      continue
    }
    const plain = /^state\s+(\S+?)(?:\s+<<\w+>>)?$/i.exec(line)
    if (plain) {
      states.add(plain[1]!)
      continue
    }
    const described = /^([^\s:]+)\s*:\s*(.+)$/.exec(line)
    if (described && !line.includes('-->')) {
      states.add(described[1]!, described[2]!.trim())
      continue
    }
    const t = /^(\S+)\s*-->\s*(\S+?)\s*(?::\s*(.*))?$/.exec(line)
    if (t) {
      const [from, to, event = ''] = [t[1]!, t[2]!, t[3]?.trim()]
      if (from === START) {
        initial ??= states.add(to)
        continue
      }
      states.add(from)
      steps.push({ from, to: to === START ? states.add(END_ID, '◉ end') : states.add(to), event })
      continue
    }
    return { error: `Could not read: ${line}` }
  }
  initial ??= steps[0]?.from ?? states.list[0]?.id
  if (!initial) return { error: 'No states to draw' }
  // The end goes last, so arrows into it run rightward.
  const list = [...states.list.filter(s => s.id !== END_ID), ...states.list.filter(s => s.id === END_ID)]
  return { script: { kind: 'state', title, states: list, initial, steps } }
}

const attr = (line: string, key: string) => new RegExp(`\\b${key}:\\s*"([^"]*)"`).exec(line)?.[1]

export function gitScript(source: string, title: string): Read {
  const branches = new Names()
  const steps: Step[] = []
  let current = branches.add('main')
  for (const line of body(source)) {
    const [word, rest = ''] = [line.split(/\s+/)[0]!.toLowerCase(), line.split(/\s+/).slice(1).join(' ')]
    switch (word) {
      case 'commit': {
        const id = attr(line, 'id') ?? attr(line, 'tag')
        steps.push({ op: 'commit', branch: current, ...(id ? { label: id } : {}) })
        break
      }
      case 'branch': {
        const name = unquote(rest.split(/\s+order:/)[0]!)
        branches.add(name)
        steps.push({ op: 'branch', branch: name, from: current })
        current = name
        break
      }
      case 'checkout':
      case 'switch':
        current = branches.add(unquote(rest))
        break
      case 'merge': {
        const from = unquote(rest.split(/\s+(?:id|tag|type):/)[0]!)
        const id = attr(line, 'id') ?? attr(line, 'tag')
        // Mermaid always draws a merge commit.
        steps.push({ op: 'merge', branch: current, from, ff: false, ...(id ? { label: id } : {}) })
        break
      }
      case 'cherry-pick': {
        const id = attr(line, 'id')
        if (!id) return { error: `cherry-pick needs an id: ${line}` }
        steps.push({ op: 'cherry-pick', branch: current, commit: id })
        break
      }
      default:
        return { error: `Could not read: ${line}` }
    }
  }
  if (steps.length === 0) return { error: 'No commits to draw' }
  return { script: { kind: 'git', title, branches: branches.list, steps } }
}
