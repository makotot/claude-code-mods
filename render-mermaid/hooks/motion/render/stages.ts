// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { JobStatus, Script, Stage } from '../script'
import { Canvas, fit, type Lines, type Style } from '../canvas'
import type { StagesFrame } from '../compile'

const SPIN = ['◐', '◓', '◑', '◒']

/** How a stage stands, from its jobs: what its box and the arrow out of it show. */
function stageStyle(stage: Stage, jobs: Record<string, JobStatus>): Style {
  const all = stage.jobs.map(j => jobs[j.id])
  if (all.some(s => s === 'fail')) return 'fail'
  if (all.some(s => s === 'run')) return 'hot'
  // A stage whose jobs were all skipped never ran: it stays dim, not green.
  if (all.every(s => s === 'skip')) return 'dim'
  if (all.every(s => s === 'ok' || s === 'skip')) return 'ok'
  if (all.some(s => s !== undefined)) return 'accent'
  return 'dim'
}

/**
 * A pipeline: each stage a box of its jobs, the boxes joined by arrows in
 * order. Jobs wait (○), run (a spinner), pass (✓), fail (✗) or are skipped (–);
 * a box takes the colour of how its stage stands.
 */
export function drawStages(script: Script, view: StagesFrame, width: number): Lines {
  const stages = script.stages ?? []
  const n = Math.max(1, stages.length)
  const gap = 3
  const across = Math.floor((width - gap * (n - 1)) / n)
  // Too narrow for side by side: stack the stages top to bottom instead.
  const vertical = across < 12
  const boxW = vertical ? Math.min(width, 40) : across
  const depth = Math.max(1, ...stages.map(s => s.jobs.length))
  const boxH = depth + 2
  const c = new Canvas(width, vertical ? n * (boxH + 1) : boxH)
  const changed = new Set(view.changed?.ids ?? [])

  stages.forEach((stage, i) => {
    const x0 = vertical ? 0 : i * (boxW + gap)
    const y0 = vertical ? i * (boxH + 1) : 0
    const edge = stageStyle(stage, view.jobs)
    const frame: Style = edge === 'dim' ? 'dim' : edge

    c.put(y0, x0, '┌' + '─'.repeat(boxW - 2) + '┐', frame)
    c.put(y0, x0 + 2, ` ${fit(stage.label, boxW - 6)} `, edge === 'dim' ? 'bold' : edge)
    for (let r = 1; r <= depth; r++) {
      c.put(y0 + r, x0, '│', frame)
      c.put(y0 + r, x0 + boxW - 1, '│', frame)
    }
    c.put(y0 + boxH - 1, x0, '└' + '─'.repeat(boxW - 2) + '┘', frame)

    stage.jobs.forEach((job, r) => {
      const status = view.jobs[job.id]
      const y = y0 + 1 + r
      const icon =
        status === 'run'
          ? SPIN[view.tick % SPIN.length]!
          : status === 'ok'
            ? '✓'
            : status === 'fail'
              ? '✗'
              : status === 'skip'
                ? '–'
                : '○'
      const iconStyle: Style =
        status === 'run' ? 'hot' : status === 'ok' ? 'ok' : status === 'fail' ? 'fail' : 'dim'
      const flash = changed.has(job.id) && (view.changed?.t ?? 1) < 1
      c.put(y, x0 + 2, icon, iconStyle)
      c.put(
        y,
        x0 + 4,
        fit(job.label, boxW - 6),
        flash ? 'current' : status === undefined || status === 'skip' ? 'dim' : undefined,
      )
    })

    // The arrow on to the next stage lights once this one has passed.
    if (i < stages.length - 1) {
      const lit: Style = edge === 'ok' ? 'ok' : 'dim'
      if (vertical) c.put(y0 + boxH, x0 + Math.floor(boxW / 2), '▼', lit)
      else c.put(y0 + 1, x0 + boxW, ' ─▶'.slice(0, gap), lit)
    }
  })
  return c.lines()
}
