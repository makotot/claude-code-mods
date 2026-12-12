// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
import type { Script } from '../script'
import type { Lines } from '../canvas'
import type { View } from '../compile'
import { drawFlow } from './flow'
import { drawGit } from './git'
import { drawStack } from './stack'
import { drawStages } from './stages'
import { drawState } from './state'
import { drawTimeline } from './timeline'

/** Draws one frame's view as styled lines `width` cells wide, in about `rows` rows where a kind can fit itself. */
export function draw(script: Script, view: View, width: number, rows = Infinity): Lines {
  switch (view.kind) {
    case 'flow':
      return drawFlow(script, view, width, rows)
    case 'stages':
      return drawStages(script, view, width)
    case 'timeline':
      return drawTimeline(script, view, width)
    case 'stack':
      return drawStack(script, view, width)
    case 'state':
      return drawState(script, view, width)
    case 'git':
      return drawGit(script, view, width)
  }
}
