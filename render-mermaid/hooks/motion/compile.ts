// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { JobStatus, Script, Step } from './script'
import { strWidth } from './canvas'
import { type Commit, describe, Repo } from './git'

/** Frames a transition is drawn over, and the frames a settled step holds. */
export const TWEEN = 6
export const holdFor = (note?: string) => 8 + Math.min(40, Math.ceil((note?.length ?? 0) * 0.8))

export type Msg = { from: string; to: string; label: string }

export type FlowFrame = {
  kind: 'flow'
  /** Messages delivered so far; the last is this step's while it holds. */
  done: Msg[]
  /** The message in flight. */
  active?: Msg & { t: number }
  /** Whether the last of `done` is this step's (lit), and just delivered (flashing). */
  fresh: boolean
  flash: boolean
}
export type StagesFrame = {
  kind: 'stages'
  /** Each job's status; absent while it waits. */
  jobs: Record<string, JobStatus>
  /** The jobs that just changed, and how far into the change. */
  changed?: { ids: string[]; t: number }
  /** A counter that runs every frame: turns the running jobs' spinners. */
  tick: number
}
export type TimelineFrame = {
  kind: 'timeline'
  now: number
  end: number
  /** Every event, in time order. */
  events: Step[]
  /** How many of `events` have started. */
  revealed: number
  /** Set only while the playhead stops at a moment where something changes. */
  moment?: {
    /** Events that started at this moment, so far. */
    started: number[]
    /** Spans that finished (or were cut) at this moment. */
    ended: number[]
    /** The changes appearing in this beat; drawn flashing while `flash`. */
    focus: number[]
  }
  flash: boolean
}
export type StackFrame = {
  kind: 'stack'
  /** Settled contents, oldest first, of each container. */
  contents: Record<string, string[]>
  depth: number
  /**
   * An item in transit: lifted out of `from` (still listed there, at `index`,
   * but drawn moving), carried over the boxes, dropped into `to`.
   */
  moving?: { label: string; from?: string; index?: number; to?: string; phase: 'lift' | 'carry' | 'drop'; t: number }
  /** What this step does, shown for the whole step; `flash` just after it lands. */
  beat?: { op: 'push' | 'pop' | 'move'; label: string; from?: string; to?: string }
  flash: boolean
}
export type StateFrame = {
  kind: 'state'
  current: string
  trail: string[]
  last?: { from: string; to: string; event: string }
  active?: { from: string; to: string; event: string; t: number }
  /** Just arrived: the new state flashes. */
  flash: boolean
}

export type GitFrame = {
  kind: 'git'
  /** Every commit on show, in the order made: that order is its column. */
  commits: Commit[]
  /** Where each branch points; absent before it has a commit. */
  tips: Record<string, string>
  /** Commits no branch reaches any more, drawn faint. */
  orphans: string[]
  /** The lane each commit is drawn on (a branch id): it can change when a branch moves. */
  rows: Record<string, string>
  /** Commits moving to another lane, and the lane each comes from. */
  shifting?: { from: Record<string, string>; t: number }
  /** Copies made this step (rebase, cherry-pick): a dotted line from each source, drawn as far as `t`. */
  copies?: { from: string; to: string; t: number }[]
  /** The commit being drawn in: its edges grow from its parents, and it appears when `t` reaches 1. */
  growing?: { label: string; t: number }
  /** A branch label sliding from one commit to another (`from` absent: it appears at `to`). */
  sliding?: { branch: string; from?: string; to: string; t: number }
  /** What this step made or moved: lit for the step, flashing while `flash`. */
  focus: string[]
  /** The branches this step moved. */
  moved: string[]
  /** The step in words. */
  beat?: string
  flash: boolean
  /** The widest commit label the whole script makes, so columns keep one width throughout. */
  labelW: number
}

export type View = FlowFrame | StagesFrame | TimelineFrame | StackFrame | StateFrame | GitFrame
/** `step` is the beat on show: -1 before the first. */
/** `rest`: the last frame of a step's hold, where stepping by hand stops. */
export type Frame = { step: number; note?: string; view: View; rest?: boolean }

const tweens = () => Array.from({ length: TWEEN }, (_, i) => (i + 1) / TWEEN)
const INTRO = 6

/** Turns a validated script into the frames the pane plays, one per tick. */
export function compile(script: Script): Frame[] {
  const frames: Frame[] = []
  const rest = () => {
    frames[frames.length - 1]!.rest = true
  }
  const hold = (step: number, note: string | undefined, view: View) => {
    for (let i = 0; i < holdFor(note); i++) frames.push({ step, note, view })
    rest()
  }
  const steps = script.steps

  switch (script.kind) {
    case 'flow': {
      const ids = (script.nodes ?? []).map(n => n.id)
      const done: Msg[] = []
      const view = (extra: Partial<FlowFrame> = {}): FlowFrame => ({ kind: 'flow', done: [...done], fresh: false, flash: false, ...extra })
      for (let i = 0; i < INTRO; i++) frames.push({ step: -1, view: view() })
      steps.forEach((s, i) => {
        const msg = { from: s.from!, to: s.to!, label: s.label ?? '' }
        // Farther hops take longer, so the speed reads the same.
        const hops = Math.max(1, Math.abs(ids.indexOf(msg.to) - ids.indexOf(msg.from)))
        const n = TWEEN + 3 * hops
        for (let k = 1; k <= n; k++) frames.push({ step: i, note: s.note, view: view({ active: { ...msg, t: k / n } }) })
        done.push(msg)
        for (let k = 0; k < TWEEN; k++) frames.push({ step: i, note: s.note, view: view({ fresh: true, flash: true }) })
        hold(i, s.note, view({ fresh: true }))
      })
      for (let i = 0; i < INTRO; i++) frames.push({ step: steps.length - 1, note: steps.at(-1)?.note, view: view() })
      break
    }
    case 'stages': {
      const jobs: Record<string, JobStatus> = {}
      const view = (changed?: StagesFrame['changed']): StagesFrame => ({
        kind: 'stages',
        jobs: { ...jobs },
        tick: frames.length,
        ...(changed ? { changed } : {}),
      })
      for (let i = 0; i < INTRO; i++) frames.push({ step: -1, view: view() })
      steps.forEach((s, i) => {
        const ids = [...(s.job ? [s.job] : []), ...(s.jobs ?? [])]
        for (const id of ids) jobs[id] = s.status!
        for (const t of tweens()) frames.push({ step: i, note: s.note, view: view({ ids, t }) })
        for (let k = 0; k < holdFor(s.note); k++) frames.push({ step: i, note: s.note, view: view() })
        rest()
      })
      break
    }
    case 'timeline': {
      // Played in time order, whatever order the steps were written in.
      const events = [...steps].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
      const stopOf = (e: Step) => (e.at ?? 0) + (e.duration ?? 0)
      const end = Math.max(1, ...events.map(stopOf))
      const view = (now: number, revealed: number, moment?: TimelineFrame['moment'], flash = false): TimelineFrame => ({
        kind: 'timeline',
        now,
        end,
        events,
        revealed,
        flash,
        ...(moment ? { moment } : {}),
      })
      // The playhead runs between moments of change and stops at each one;
      // only while it stops are that moment's changes lit. A sweep never
      // lands on its target, so nothing at the next moment shows early.
      let step = -1
      let note: string | undefined
      const sweep = (from: number, to: number, revealed: number) => {
        const n = Math.max(4, Math.min(16, Math.round(((to - from) / end) * 40)))
        for (let k = 1; k < n; k++) frames.push({ step, note, view: view(from + ((to - from) * k) / n, revealed) })
      }
      const beat = (now: number, revealed: number, moment: NonNullable<TimelineFrame['moment']>) => {
        for (let k = 0; k < TWEEN; k++) frames.push({ step, note, view: view(now, revealed, moment, true) })
        for (let k = 0; k < holdFor(note); k++) frames.push({ step, note, view: view(now, revealed, moment) })
        rest()
      }
      for (let i = 0; i < INTRO; i++) frames.push({ step: -1, view: view(0, 0) })
      const times = [...new Set(events.flatMap(e => (e.duration ? [e.at ?? 0, stopOf(e)] : [e.at ?? 0])))].sort((a, b) => a - b)
      let now = 0
      let revealed = 0
      for (const t of times) {
        if (t > now) sweep(now, t, revealed)
        now = t
        const ended = events.flatMap((e, i) => (e.duration && stopOf(e) === t ? [i] : []))
        const starting = events.flatMap((e, i) => ((e.at ?? 0) === t ? [i] : []))
        if (!starting.length) {
          note = ended.map(i => `${events[i]!.label ?? ''} ${events[i]!.cancelled ? 'cancelled' : 'done'}`).join(', ')
          beat(now, revealed, { started: [], ended, focus: ended })
          continue
        }
        // One beat per event starting here; the spans ending here show with the first.
        starting.forEach((i, k) => {
          step = i
          note = events[i]!.note
          revealed = i + 1
          beat(now, revealed, { started: starting.slice(0, k + 1), ended, focus: k ? [i] : [i, ...ended] })
        })
      }
      // Settle: the last picture with nothing lit.
      for (let i = 0; i < INTRO; i++) frames.push({ step, note, view: view(now, revealed) })
      break
    }
    case 'stack': {
      const contents: Record<string, string[]> = {}
      const ids = (script.containers ?? []).map(c => c.id)
      for (const id of ids) contents[id] = []
      const order = (id: string) => script.containers?.find(c => c.id === id)?.order ?? 'lifo'
      // The deepest any container gets, so the boxes keep one height throughout.
      let depth = 1
      {
        const sizes: Record<string, number> = {}
        for (const s of steps) {
          const src = s.op === 'move' ? s.from! : s.target!
          if (s.op !== 'push') sizes[src] = (sizes[src] ?? 0) - 1
          if (s.op !== 'pop') sizes[s.target!] = (sizes[s.target!] ?? 0) + 1
          depth = Math.max(depth, ...Object.values(sizes))
        }
      }
      const snap = () => Object.fromEntries(Object.entries(contents).map(([k, v]) => [k, [...v]]))
      const view = (extra: Partial<StackFrame> = {}): StackFrame => ({ kind: 'stack', contents: snap(), depth, flash: false, ...extra })
      for (let i = 0; i < INTRO; i++) frames.push({ step: -1, view: view() })
      steps.forEach((s, i) => {
        const push = (v: StackFrame) => frames.push({ step: i, note: s.note, view: v })
        const op = s.op as 'push' | 'pop' | 'move'
        const from = s.op === 'push' ? undefined : s.op === 'move' ? s.from! : s.target!
        const to = s.op === 'pop' ? undefined : s.target!
        let label = s.label ?? ''
        if (from) {
          const list = contents[from]!
          const index = order(from) === 'lifo' ? list.length - 1 : 0
          label = list[index] ?? ''
          const beat = { op, label, from, ...(to ? { to } : {}) }
          for (const t of tweens()) push(view({ beat, moving: { label, from, index, phase: 'lift', t } }))
          list.splice(index, 1)
        }
        const beat = { op, label, ...(from ? { from } : {}), ...(to ? { to } : {}) }
        if (from && to && from !== to) {
          // Carried over the boxes, slower the farther it goes.
          const n = 3 * Math.abs(ids.indexOf(to) - ids.indexOf(from))
          for (let k = 1; k <= n; k++) push(view({ beat, moving: { label, from, to, phase: 'carry', t: k / n } }))
        }
        if (to) {
          for (const t of tweens()) push(view({ beat, moving: { label, to, phase: 'drop', t } }))
          contents[to]!.push(label)
        }
        for (let k = 0; k < TWEEN; k++) push(view({ beat, flash: true }))
        for (let k = 0; k < holdFor(s.note); k++) push(view({ beat }))
        rest()
      })
      // Settle: the last picture with nothing lit.
      for (let i = 0; i < INTRO; i++) frames.push({ step: steps.length - 1, note: steps.at(-1)?.note, view: view() })
      break
    }
    case 'state': {
      let current = script.initial!
      const trail = [current]
      const view = (extra: Partial<StateFrame> = {}): StateFrame => ({ kind: 'state', current, trail: [...trail], flash: false, ...extra })
      for (let i = 0; i < INTRO; i++) frames.push({ step: -1, view: view() })
      steps.forEach((s, i) => {
        if (s.from !== undefined && s.from !== current) {
          current = s.from
          trail.push(current)
        }
        const move = { from: current, to: s.to!, event: s.event ?? '' }
        // The token travels the arrow; slower than other tweens, as the path is long.
        for (let k = 1; k <= 2 * TWEEN; k++) frames.push({ step: i, note: s.note, view: view({ active: { ...move, t: k / (2 * TWEEN) } }) })
        current = s.to!
        trail.push(current)
        for (let k = 0; k < TWEEN; k++) frames.push({ step: i, note: s.note, view: view({ last: move, flash: true }) })
        hold(i, s.note, view({ last: move }))
      })
      // Settle: the machine at rest in its last state, no arrow lit.
      for (let i = 0; i < INTRO; i++) frames.push({ step: steps.length - 1, note: steps.at(-1)?.note, view: view() })
      break
    }
    case 'git': {
      const ids = (script.branches ?? []).map(b => b.id)
      let labelW = 1
      {
        const dry = new Repo(ids)
        for (const s of steps) dry.apply(s)
        labelW = Math.max(1, ...dry.commits.map(k => strWidth(k.label)))
      }
      const repo = new Repo(ids)
      const name = (id?: string) => script.branches?.find(b => b.id === id)?.label ?? id ?? ''
      // What is on show: commits appear and branch labels move one at a time,
      // trailing the repository, which applies each step at once.
      let shown = 0
      let tips: Record<string, string | undefined> = { ...repo.tips }
      const view = (extra: Partial<GitFrame> = {}): GitFrame => ({
        kind: 'git',
        commits: repo.commits.slice(0, shown),
        tips: Object.fromEntries(Object.entries(tips).filter((e): e is [string, string] => !!e[1])),
        orphans: [...repo.orphans(tips)],
        rows: repo.lanes(tips, ids, shown),
        focus: [],
        moved: [],
        flash: false,
        labelW,
        ...extra,
      })
      for (let i = 0; i < INTRO; i++) frames.push({ step: -1, view: view() })
      steps.forEach((s, i) => {
        const r = repo.apply(s)
        const made = 'made' in r ? r.made : []
        const moved = Object.keys(repo.tips).filter(b => repo.tips[b] !== tips[b])
        const beat = describe(s, made, name)
        let push = (extra: Partial<GitFrame>) => frames.push({ step: i, note: s.note, view: view({ moved, beat, ...extra }) })
        const slide = (branch: string, to: string) => {
          const from = tips[branch]
          for (let k = 1; k <= 2 * TWEEN; k++) push({ sliding: { branch, ...(from ? { from } : {}), to, t: k / (2 * TWEEN) }, focus: [to] })
          tips = { ...tips, [branch]: to }
        }
        // Each new commit grows in from its parents, then its branch's label moves onto it.
        // A copy first draws a dotted line from the commit it replays.
        const copies: NonNullable<GitFrame['copies']> = []
        const base = push
        push = extra => base({ ...(copies.length ? { copies: [...copies] } : {}), ...extra })
        for (const label of made) {
          shown++
          const src = repo.get(label)!.src ?? []
          if (src.length) {
            const at = copies.length
            for (let k = 1; k <= 2 * TWEEN; k++) {
              copies.splice(at, src.length, ...src.map(from => ({ from, to: label, t: k / (2 * TWEEN) })))
              push({ growing: { label, t: 0 }, focus: src })
            }
          }
          for (let k = 1; k <= 2 * TWEEN; k++) push({ growing: { label, t: k / (2 * TWEEN) }, focus: [label] })
          for (let k = 0; k < TWEEN; k++) push({ focus: [label], flash: true })
          slide(repo.get(label)!.row, label)
        }
        // Branches that moved without a new commit (a fast-forward, a new branch, a reset) slide on their own.
        const lanesBefore = repo.lanes(tips, ids, shown)
        for (const b of moved) if (tips[b] !== repo.tips[b]) slide(b, repo.tips[b]!)
        // A commit that is now on an earlier branch's history (main fast-forwarded onto it) moves to that lane.
        const lanesAfter = repo.lanes(tips, ids, shown)
        const from = Object.fromEntries(Object.entries(lanesBefore).filter(([l, b]) => lanesAfter[l] !== b))
        if (Object.keys(from).length)
          for (let k = 1; k <= 2 * TWEEN; k++) push({ shifting: { from, t: k / (2 * TWEEN) }, focus: Object.keys(from) })
        const focus = made.length ? made : moved.map(b => repo.tips[b]!).filter(Boolean)
        for (let k = 0; k < TWEEN; k++) push({ focus, flash: true })
        hold(i, s.note, view({ moved, beat, focus, ...(copies.length ? { copies } : {}) }))
      })
      for (let i = 0; i < INTRO; i++) frames.push({ step: steps.length - 1, note: steps.at(-1)?.note, view: view() })
      break
    }
  }
  return frames
}
