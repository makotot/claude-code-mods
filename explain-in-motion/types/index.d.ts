export type Kind = 'flow' | 'stages' | 'timeline' | 'stack' | 'state' | 'git'

export type Entity = { id: string; label: string }
export type Container = Entity & { order: 'lifo' | 'fifo' }
export type Stage = Entity & { jobs: Entity[] }
export type JobStatus = 'run' | 'ok' | 'fail' | 'skip'

/** One beat of the script. Which fields count depends on the script's kind. */
export type Step = {
  note?: string
  // flow
  from?: string
  to?: string
  label?: string
  // stages
  job?: string
  jobs?: string[]
  status?: JobStatus
  // timeline
  lane?: string
  at?: number
  duration?: number
  cancelled?: boolean
  // stack (push, pop, move) and git (the rest)
  op?: 'push' | 'pop' | 'move' | GitOp
  target?: string
  // state
  event?: string
  // git
  branch?: string
  onto?: string
  commit?: string
  ff?: boolean
  squash?: boolean
  upstream?: string
}

export type GitOp = 'commit' | 'branch' | 'merge' | 'rebase' | 'cherry-pick' | 'reset'

export type Script = {
  kind: Kind
  title: string
  tickMs?: number
  steps: Step[]
  nodes?: Entity[]
  stages?: Stage[]
  lanes?: Entity[]
  containers?: Container[]
  states?: Entity[]
  initial?: string
  branches?: Entity[]
}

export type Player = { frame: number; playing: boolean; run: number }

declare module 'claude-code' {
  interface PluginState {
    'explain-in-motion': {
      script: Shaped<Script | null>
      player: Shaped<Player>
    }
  }
}
