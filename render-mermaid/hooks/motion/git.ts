// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { Step } from './script'

/**
 * A commit in a git script: `label` is also its id, `row` the branch it was
 * made on. A commit made from others has `src`, the commits it was made from:
 * one for a copy (rebase, cherry-pick), several for a squash. A commit with
 * the same change as one other has `of`, the original all its copies share:
 * git treats those as already applied when rebasing.
 */
export type Commit = { label: string; row: string; parents: string[]; of?: string; src?: string[] }

/** A commit graph built step by step: what validation checks and compile draws. */
export class Repo {
  readonly commits: Commit[] = []
  readonly tips: Record<string, string | undefined> = {}
  private auto = 0

  constructor(branches: string[]) {
    for (const b of branches) this.tips[b] = undefined
  }

  get(label: string) {
    return this.commits.find(c => c.label === label)
  }

  /** Every commit reachable from `label`, itself included. */
  ancestors(label: string | undefined): Set<string> {
    const seen = new Set<string>()
    const todo = label ? [label] : []
    while (todo.length) {
      const l = todo.pop()!
      if (seen.has(l)) continue
      seen.add(l)
      todo.push(...(this.get(l)?.parents ?? []))
    }
    return seen
  }

  /** The commits no branch reaches (with `tips`, else the branches as they are): left behind by a rebase or a reset. */
  orphans(tips: Record<string, string | undefined> = this.tips): Set<string> {
    const live = new Set<string>()
    for (const tip of Object.values(tips)) for (const l of this.ancestors(tip)) live.add(l)
    return new Set(this.commits.map(c => c.label).filter(l => !live.has(l)))
  }

  /**
   * The lane each commit is drawn on, as `git log --graph` would line them up:
   * each branch in `order` (main first) claims the commits along its
   * first-parent history that no branch before it has. A commit no branch
   * reaches stays on the lane it was made on.
   */
  lanes(tips: Record<string, string | undefined>, order: string[], upTo = this.commits.length): Record<string, string> {
    const shown = new Set(this.commits.slice(0, upTo).map(k => k.label))
    const out: Record<string, string> = {}
    for (const b of order)
      for (let k = this.get(tips[b] ?? ''); k && shown.has(k.label) && !out[k.label]; k = this.get(k.parents[0] ?? '')) out[k.label] = b
    for (const k of this.commits.slice(0, upTo)) out[k.label] ??= k.row
    return out
  }

  /** A label not taken yet: `want` if free, else with primes added (C', C''); c1, c2… when none is given. */
  private fresh(want: string | undefined): string {
    if (!want) {
      let l: string
      do l = `c${++this.auto}`
      while (this.get(l))
      return l
    }
    let l = want
    while (this.get(l)) l += "'"
    return l
  }

  private add(label: string, row: string, parents: string[], src: Commit[] = []) {
    // A squash of one commit carries the same change as it, so it counts as a copy; of several, as new work.
    const copy = src.length ? { ...(src.length === 1 ? { of: src[0]!.of ?? src[0]!.label } : {}), src: src.map(k => k.label) } : {}
    this.commits.push({ label, row, parents, ...copy })
    this.tips[row] = label
    return label
  }

  /**
   * Applies one step. Returns the commits it made, in order (each its own beat
   * when drawn), or why the step cannot apply.
   */
  apply(s: Step): { made: string[] } | { error: string } {
    const known = (b: unknown): b is string => typeof b === 'string' && b in this.tips
    const b = s.branch
    if (!known(b)) return { error: `branch must be the id of one of the branches (got "${String(b)}")` }
    const taken = s.label !== undefined && this.get(s.label) ? { error: `label "${s.label}" is already used by a commit` } : undefined
    switch (s.op) {
      case 'commit': {
        if (taken) return taken
        const tip = this.tips[b]
        return { made: [this.add(this.fresh(s.label), b, tip ? [tip] : [])] }
      }
      case 'branch': {
        if (!known(s.from)) return { error: `from must be the id of one of the branches (got "${String(s.from)}")` }
        if (!this.tips[s.from]) return { error: `branch "${s.from}" has no commits to start from` }
        this.tips[b] = this.tips[s.from]
        return { made: [] }
      }
      case 'merge': {
        if (!known(s.from)) return { error: `from must be the id of one of the branches (got "${String(s.from)}")` }
        const theirs = this.tips[s.from]
        if (!theirs) return { error: `branch "${s.from}" has no commits to merge` }
        if (taken) return taken
        const ours = this.tips[b]
        if (s.squash) {
          // One new commit on this branch with everything theirs has that ours lacks; theirs stays as it is.
          const have = this.ancestors(ours)
          const theirOwn = this.commits.filter(k => this.ancestors(theirs).has(k.label) && !have.has(k.label))
          if (!theirOwn.length) return { made: [] }
          return { made: [this.add(this.fresh(s.label ?? 'S'), b, ours ? [ours] : [], theirOwn)] }
        }
        // Nothing of ours to keep: the branch only moves up (a fast-forward), unless told not to.
        if (!ours || (this.ancestors(theirs).has(ours) && s.ff !== false)) {
          this.tips[b] = theirs
          return { made: [] }
        }
        return { made: [this.add(this.fresh(s.label ?? 'M'), b, [ours, theirs])] }
      }
      case 'rebase': {
        if (!known(s.onto)) return { error: `onto must be the id of one of the branches (got "${String(s.onto)}")` }
        const base = this.tips[s.onto]
        if (!base) return { error: `branch "${s.onto}" has no commits to rebase onto` }
        if (s.upstream !== undefined && !known(s.upstream))
          return { error: `upstream must be the id of one of the branches (got "${String(s.upstream)}")` }
        const shared = this.ancestors(base)
        // `git rebase --onto <onto> <upstream>`: what upstream has is not this branch's to replay either.
        const stop = new Set([...shared, ...this.ancestors(s.upstream ? this.tips[s.upstream] : undefined)])
        // The branch's own commits: back along first parents to the shared history.
        const own: Commit[] = []
        for (let c = this.get(this.tips[b] ?? ''); c && !stop.has(c.label); c = this.get(c.parents[0] ?? '')) own.unshift(c)
        // Already on top of it: nothing to replay.
        if (own.length && own[0]!.parents[0] === base) return { made: [] }
        // Like git, skip a commit whose change is already there as a copy (C, when C' is in the base).
        const there = new Set([...shared].map(l => this.get(l)!).map(k => k.of ?? k.label))
        const replay = own.filter(c => !there.has(c.of ?? c.label))
        if (!replay.length) {
          this.tips[b] = base
          return { made: [] }
        }
        let parent = base
        return { made: replay.map(c => (parent = this.add(this.fresh(c.of ?? c.label), b, [parent], [c]))) }
      }
      case 'cherry-pick': {
        const c = typeof s.commit === 'string' ? this.get(s.commit) : undefined
        if (!c) return { error: `commit must be the label of a commit made earlier (got "${String(s.commit)}")` }
        const tip = this.tips[b]
        return { made: [this.add(this.fresh(c.of ?? c.label), b, tip ? [tip] : [], [c])] }
      }
      case 'reset': {
        if (typeof s.commit !== 'string' || !this.get(s.commit))
          return { error: `commit must be the label of a commit made earlier (got "${String(s.commit)}")` }
        this.tips[b] = s.commit
        return { made: [] }
      }
      default:
        return { error: 'op must be commit, branch, merge, rebase, cherry-pick or reset' }
    }
  }
}

/** The step in words, for the line under the drawing. */
export function describe(s: Step, made: string[], name: (id?: string) => string): string {
  switch (s.op) {
    case 'commit':
      return `commit ${made[0]} on ${name(s.branch)}`
    case 'branch':
      return `branch ${name(s.branch)} from ${name(s.from)}`
    case 'merge':
      if (s.squash) return made.length ? `squash-merge ${name(s.from)} into ${name(s.branch)}: ${made[0]}` : `squash-merge ${name(s.from)}: nothing new`
      return made.length
        ? `merge ${name(s.from)} into ${name(s.branch)}${s.ff === false ? ' --no-ff' : ''}: ${made[0]}`
        : `merge ${name(s.from)} into ${name(s.branch)} (fast-forward)`
    case 'rebase':
      return `rebase ${s.upstream ? `--onto ${name(s.onto)} ${name(s.upstream)} ${name(s.branch)}` : `${name(s.branch)} onto ${name(s.onto)}`}${made.length ? `: ${made.join(' ')}` : ''}`
    case 'cherry-pick':
      return `cherry-pick ${s.commit} onto ${name(s.branch)}: ${made[0]}`
    case 'reset':
      return `reset ${name(s.branch)} to ${s.commit}`
    default:
      return ''
  }
}
