// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { JobStatus, Kind, Script, Step } from './script'
import { Repo } from './git'

export const KINDS: readonly Kind[] = ['flow', 'stages', 'timeline', 'stack', 'state', 'git']

/** When each kind fits: shared by the tool description and the command's prompt. */
export const KIND_GUIDE = `Shapes of motion, for any topic:
- flow: messages travel back and forth between elements (client↔API↔DB, OAuth redirects, git push/fetch, event bubbling). Needs nodes; each step {from, to, label}.
- stages: ordered stages, each holding jobs that run (often in parallel); a stage finishes when all its jobs do, then the next starts, and a failure stops what follows (CI pipeline with lint/test/build/deploy jobs, build systems, multi-phase migrations). Needs stages, each with jobs; each step {job or jobs, status: run|ok|fail|skip}.
- timeline: several lanes progress in time and the overlap is the point (async interleaving, race conditions, debounce/throttle, retry with backoff). Needs lanes; each step {lane, label, at, duration?, cancelled?}, at/duration in any consistent unit (ms); events at the same time on different lanes are drawn as linked (cause and effect).
- stack: things are pushed and popped, possibly moved between containers (recursion and the call stack, microtask/macrotask queues, undo stack). Needs containers (order lifo for stacks, fifo for queues); each step {op: push|pop|move, target, from? (move), label? (push)}.
- state: events move a machine between states (Promise states, UI state machines, PR lifecycle, TCP). Needs states and initial; each step {event, to}.
Specialized, for one domain whose rules the mod works out itself (use it over a shape whenever the topic is that domain):
- git: a git commit graph changes (merge vs rebase vs squash, cherry-pick, reset, branching off, stacked branches). Needs branches (one row each, main first); each step {op: commit|branch|merge|rebase|cherry-pick|reset, branch, ...}: commit {label?}, branch {from}, merge {from, label?, ff?, squash?} (fast-forwards when it can; ff: false always makes a merge commit, like GitHub's merge button; squash: true makes one new commit S of the branch's changes, like Squash and merge), rebase {onto, upstream?} (upstream: like git rebase --onto, also leave out what that branch has, e.g. after its PR was squash-merged; the mod works out which commits move and makes their copies C', D'), cherry-pick {commit}, reset {commit}. Commit labels are short (A, B, fix) and double as ids.`

const entity = {
  type: 'object',
  properties: { id: { type: 'string' }, label: { type: 'string' } },
  required: ['id', 'label'],
}

export const inputSchema = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: KINDS, description: 'Which kind of motion the explanation is.' },
    title: { type: 'string', description: 'One short line naming what is shown.' },
    tickMs: { type: 'number', description: 'Milliseconds per animation frame (default 125; leave it unset unless asked for another speed).' },
    nodes: { type: 'array', items: entity, description: 'flow: the elements messages travel between, left to right.' },
    stages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          jobs: { type: 'array', items: entity, description: 'The jobs inside this stage.' },
        },
        required: ['id', 'label', 'jobs'],
      },
      description: 'stages: the stages in order, each with its jobs. Job ids are unique across stages.',
    },
    lanes: { type: 'array', items: entity, description: 'timeline: one lane per actor/thread.' },
    containers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          order: { type: 'string', enum: ['lifo', 'fifo'] },
        },
        required: ['id', 'label', 'order'],
      },
      description: 'stack: the stacks (lifo) and queues (fifo).',
    },
    states: { type: 'array', items: entity, description: 'state: every state of the machine.' },
    branches: { type: 'array', items: entity, description: 'git: the branches, one row each, top to bottom (main first). None has commits until a step makes them.' },
    initial: { type: 'string', description: 'state: id of the starting state.' },
    steps: {
      type: 'array',
      minItems: 1,
      description: 'The beats, in order. Give each a short note: the one line explaining that moment.',
      items: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'One line explaining this moment.' },
          from: { type: 'string', description: 'flow: sender node id. stack: source container id of a move. git: the branch a new branch starts from, or the branch merged in.' },
          to: { type: 'string', description: 'flow: receiver node id. state: next state id.' },
          label: { type: 'string', description: 'flow: message text. timeline: event text. stack: pushed item text. git: the new commit\'s short label (commit, merge), unique.' },
          job: { type: 'string', description: 'stages: the job whose status changes.' },
          jobs: { type: 'array', items: { type: 'string' }, description: 'stages: several jobs changing at once (parallel).' },
          status: {
            type: 'string',
            enum: ['run', 'ok', 'fail', 'skip'],
            description: 'stages: the job(s) start running, succeed, fail, or are skipped.',
          },
          lane: { type: 'string', description: 'timeline: lane id.' },
          at: { type: 'number', description: 'timeline: start time.' },
          duration: { type: 'number', description: 'timeline: length (0 or absent: an instant).' },
          cancelled: {
            type: 'boolean',
            description: 'timeline: the span was cut off at its end (a timer reset, a request aborted) rather than finishing.',
          },
          op: {
            type: 'string',
            enum: ['push', 'pop', 'move', 'commit', 'branch', 'merge', 'rebase', 'cherry-pick', 'reset'],
            description: 'stack: push, pop or move. git: commit, branch, merge, rebase, cherry-pick or reset.',
          },
          target: { type: 'string', description: 'stack: container id acted on (destination of a move).' },
          event: { type: 'string', description: 'state: the event causing the transition.' },
          branch: { type: 'string', description: 'git: the branch the step acts on (gets the commit, is created, merged into, rebased, reset).' },
          onto: { type: 'string', description: 'git: rebase onto this branch.' },
          commit: { type: 'string', description: 'git: the label of an earlier commit (cherry-pick, reset).' },
          upstream: { type: 'string', description: 'git rebase: like `git rebase --onto <onto> <upstream>`: commits this branch shares with upstream are not replayed (a stacked branch after the PR below it was squash-merged).' },
          squash: { type: 'boolean', description: 'git merge: true squashes the merged branch\'s commits into one new commit on the branch (Squash and merge); the merged branch is left as it is.' },
          ff: { type: 'boolean', description: 'git merge: false always makes a merge commit (--no-ff, GitHub\'s merge button); default fast-forwards when it can.' },
        },
      },
    },
  },
  required: ['kind', 'title', 'steps'],
} as const

type Result = { ok: true; script: Script } | { ok: false; errors: string[] }

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Checks a script the model wrote, ids included, and returns it cleaned. */
export function validate(input: unknown): Result {
  const errors: string[] = []
  if (!isObj(input)) return { ok: false, errors: ['input must be an object'] }
  const kind = input.kind as Kind
  if (!KINDS.includes(kind)) errors.push(`kind must be one of ${KINDS.join(', ')}`)
  if (typeof input.title !== 'string' || !input.title.trim()) errors.push('title is required')
  if (!Array.isArray(input.steps) || input.steps.length === 0) errors.push('steps must be a non-empty array')
  if (errors.length) return { ok: false, errors }

  const list = (name: string, extra?: (e: Record<string, unknown>, i: number) => void) => {
    const v = input[name]
    if (!Array.isArray(v) || v.length === 0) {
      errors.push(`${kind} needs a non-empty "${name}" array`)
      return new Set<string>()
    }
    const ids = new Set<string>()
    v.forEach((e, i) => {
      if (!isObj(e) || typeof e.id !== 'string' || typeof e.label !== 'string') {
        errors.push(`${name}[${i}] needs string id and label`)
        return
      }
      if (ids.has(e.id)) errors.push(`${name}[${i}]: duplicate id "${e.id}"`)
      ids.add(e.id)
      extra?.(e, i)
    })
    return ids
  }
  const steps = input.steps as unknown[]
  const ref = (ids: Set<string>, step: Record<string, unknown>, i: number, field: string, what: string) => {
    const v = step[field]
    if (typeof v !== 'string') errors.push(`steps[${i}].${field} is required (${what} id)`)
    else if (!ids.has(v)) errors.push(`steps[${i}].${field}: unknown ${what} "${v}"`)
  }

  steps.forEach((s, i) => {
    if (!isObj(s)) errors.push(`steps[${i}] must be an object`)
  })
  if (errors.length) return { ok: false, errors }
  const objs = steps as Record<string, unknown>[]

  switch (kind) {
    case 'flow': {
      const ids = list('nodes')
      objs.forEach((s, i) => {
        ref(ids, s, i, 'from', 'node')
        ref(ids, s, i, 'to', 'node')
      })
      break
    }
    case 'stages': {
      const jobIds = new Set<string>()
      list('stages', (st, i) => {
        if (!Array.isArray(st.jobs) || st.jobs.length === 0) {
          errors.push(`stages[${i}] needs a non-empty "jobs" array`)
          return
        }
        st.jobs.forEach((j, k) => {
          if (!isObj(j) || typeof j.id !== 'string' || typeof j.label !== 'string')
            errors.push(`stages[${i}].jobs[${k}] needs string id and label`)
          else if (jobIds.has(j.id)) errors.push(`stages[${i}].jobs[${k}]: duplicate job id "${j.id}"`)
          else jobIds.add(j.id)
        })
      })
      const STATUSES: JobStatus[] = ['run', 'ok', 'fail', 'skip']
      objs.forEach((s, i) => {
        const named = [...(typeof s.job === 'string' ? [s.job] : []), ...(Array.isArray(s.jobs) ? s.jobs : [])]
        if (named.length === 0) errors.push(`steps[${i}] needs job or jobs`)
        for (const j of named)
          if (typeof j !== 'string' || !jobIds.has(j)) errors.push(`steps[${i}]: unknown job "${String(j)}"`)
        if (!STATUSES.includes(s.status as JobStatus)) errors.push(`steps[${i}].status must be run, ok, fail or skip`)
      })
      break
    }
    case 'timeline': {
      const ids = list('lanes')
      objs.forEach((s, i) => {
        ref(ids, s, i, 'lane', 'lane')
        if (typeof s.at !== 'number' || s.at < 0) errors.push(`steps[${i}].at must be a number >= 0`)
        if (s.duration !== undefined && (typeof s.duration !== 'number' || s.duration < 0))
          errors.push(`steps[${i}].duration must be a number >= 0`)
        if (typeof s.label !== 'string') errors.push(`steps[${i}].label is required`)
      })
      break
    }
    case 'stack': {
      const ids = list('containers', (c, i) => {
        if (c.order !== 'lifo' && c.order !== 'fifo') errors.push(`containers[${i}].order must be lifo or fifo`)
      })
      // Replay the ops so a pop of an empty container is caught here, not drawn.
      const sizes = new Map<string, number>([...ids].map(id => [id, 0]))
      objs.forEach((s, i) => {
        if (s.op !== 'push' && s.op !== 'pop' && s.op !== 'move') {
          errors.push(`steps[${i}].op must be push, pop or move`)
          return
        }
        ref(ids, s, i, 'target', 'container')
        if (s.op === 'move') ref(ids, s, i, 'from', 'container')
        if (s.op === 'push' && typeof s.label !== 'string') errors.push(`steps[${i}].label is required for push`)
        const source = s.op === 'move' ? (s.from as string) : (s.target as string)
        if (s.op !== 'push') {
          const n = sizes.get(source)
          if (n === 0) errors.push(`steps[${i}]: ${s.op} from empty container "${source}"`)
          else if (n !== undefined) sizes.set(source, n - 1)
        }
        if (s.op !== 'pop') {
          const n = sizes.get(s.target as string)
          if (n !== undefined) sizes.set(s.target as string, n + 1)
        }
      })
      break
    }
    case 'state': {
      const ids = list('states')
      if (typeof input.initial !== 'string' || !ids.has(input.initial))
        errors.push('initial must be the id of one of the states')
      objs.forEach((s, i) => {
        ref(ids, s, i, 'to', 'state')
        if (s.from !== undefined) ref(ids, s, i, 'from', 'state')
        if (typeof s.event !== 'string') errors.push(`steps[${i}].event is required`)
      })
      break
    }
    case 'git': {
      const ids = list('branches')
      // Replay the steps on a repository so a bad reference is caught here, not drawn.
      const repo = new Repo([...ids])
      objs.forEach((s, i) => {
        const r = repo.apply(s as Step)
        if ('error' in r) errors.push(`steps[${i}]: ${r.error}`)
      })
      break
    }
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 20) }

  const pick = <K extends keyof Script>(k: K) => (input[k] === undefined ? {} : { [k]: input[k] })
  const script: Script = {
    kind,
    title: input.title as string,
    steps: objs as Step[],
    ...(typeof input.tickMs === 'number' && input.tickMs >= 30 ? { tickMs: Math.min(input.tickMs, 1000) } : {}),
    ...pick('nodes'),
    ...pick('stages'),
    ...pick('lanes'),
    ...pick('containers'),
    ...pick('states'),
    ...pick('initial'),
    ...pick('branches'),
  }
  return { ok: true, script }
}
