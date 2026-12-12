# claude-code-mods

A collection of mods for [Claude Code](https://claude.com/claude-code).

| Mod | What it does |
|---|---|
| [explain-in-motion](#explain-in-motion) | Plays explanations as animations in a pane beside the chat |
| [render-mermaid](#render-mermaid) | Draws the Mermaid diagrams of the latest message in a pane, as text |

## Install

This repository is a Claude Code plugin marketplace. Install a mod by name.

At the prompt of a Claude Code terminal session:

```
/plugin install explain-in-motion --marketplace makotot/claude-code-mods
/plugin install render-mermaid --marketplace makotot/claude-code-mods
```

Or from a shell:

```
claude plugin install explain-in-motion --marketplace makotot/claude-code-mods
claude plugin install render-mermaid --marketplace makotot/claude-code-mods
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session). The mod is active right away.

In the desktop app, where `/plugin` is not available: click **+** next to the prompt box → **Plugins** → **Add marketplace** with `makotot/claude-code-mods`, then **Add plugin**.

---

## explain-in-motion

Some explanations are easier to follow in motion than in prose, tables or static diagrams: requests bouncing between services, jobs running in parallel, a call stack growing and shrinking. **explain-in-motion** lets Claude play those as small animations in a side pane, step by step, with a one-line note for each step.

![The explain-in-motion pane playing the stages demo: a CI pipeline where lint passes, e2e fails in test, and build and deploy are skipped](docs/explain-in-motion.gif)

Claude writes a short script (the input of the `mcp__explain-in-motion__animate` tool); the mod compiles it into frames and plays them.

### Kinds

Shapes of motion, for any topic:

| kind | Good for |
|---|---|
| `flow` | Messages going back and forth between elements (client↔API↔DB, OAuth, git push/fetch) |
| `stages` | Jobs running in parallel within stages, with stages advancing in order (CI lint→test→build→deploy, build systems) |
| `timeline` | Work that overlaps in time (sequential await vs. `Promise.all`, debounce, retries) |
| `stack` | Things that get pushed and popped (the call stack, microtask/task queues) |
| `state` | State transitions (Promises, UI state machines, the PR lifecycle) |

Specialized, for one domain whose rules the mod works out itself:

| kind | Good for |
|---|---|
| `git` | A commit graph changing: merge vs. rebase vs. squash merge, cherry-pick, reset, stacked branches. The script says what was done (`rebase feat onto main`); the mod works out which commits move, when a merge fast-forwards, and which changes are already there |

### Usage

```
/explain-in-motion [kind] [what to animate]
/explain-in-motion demo <kind>
```

- Both arguments are optional. Leave out the kind and Claude picks one; leave out the topic and Claude picks the hardest-to-follow part of the recent conversation.
- `demo` plays a built-in sample without calling the model — a quick way to see what each kind looks like, e.g. `/explain-in-motion demo flow`.
- You don't have to use the command: Claude may call the tool on its own when an explanation is better shown in motion.
- Press `↻ Replay` (`r`) in the pane to play it again from the start.

### Notes

- The pane opens beside the chat in a terminal session; a narrow terminal may wait for more width before showing it.
- Built and tested with Claude Code 2.1.340.

---

## render-mermaid

A terminal shows a ```` ```mermaid ```` block as its source. **render-mermaid** draws the Mermaid blocks of the latest message that has them, from Claude or from you, in a side pane as text.

![The render-mermaid pane drawing a flowchart Claude wrote: a pull request goes through CI to a review decision, then is merged or closed](docs/render-mermaid.png)

### Supported diagrams

| Type | Drawn as |
|---|---|
| Flowchart (`graph` / `flowchart`, TD/BT/LR/RL) | Boxes in layers, each edge on its own line and port, labels beside their edges |
| Class (`classDiagram`) | Boxes with members in sections; inheritance, composition, aggregation and cardinalities |
| ER (`erDiagram`) | Entities with their attributes; relationships labelled with cardinalities, dotted when not identifying |
| Sequence (`sequenceDiagram`) | Messages between participants, drawn with explain-in-motion's `flow`; notes under their messages |
| State (`stateDiagram-v2`) | States and transitions, drawn with explain-in-motion's `state` |
| Git (`gitGraph`) | The commit graph, drawn with explain-in-motion's `git` |
| Timeline (`timeline`) | Periods down a line, grouped by section |
| Gantt (`gantt`) | Task bars over a date axis; done, active, crit and milestones |
| XY chart (`xychart-beta`) | Bars in eighths of a cell, lines as points |

Other types (pie, mindmap, quadrant, …) are left out. Subgraph frames and styling (`classDef`, `style`) are not drawn.

### Usage

```
/render-mermaid
```

- When a turn brings a message with diagrams, the pane shows those in place of the earlier ones.
- In the pane (give it the keyboard with a click or `ctrl+x tab`):
  - `◀ Prev` (`p`) and `Next ▶` (`n`) page through the diagrams.
  - `Source` (`s`) shows the block as written.
  - A drawing wider than the pane scrolls with `← Left` (`h`) and `Right →` (`l`); the arrow keys scroll it up and down.
- A block that cannot be read shows which line, and its source.

### Notes

- Everything is drawn by the mod itself, on explain-in-motion's canvas. A mod can import only its own files, so `render-mermaid/hooks/motion/` is a copy of explain-in-motion's drawing code: edit it in `explain-in-motion/`, then run `scripts/sync-motion.sh` (`--check` tells whether the copy is current).

---

## Development

```
claude --plugin-dir ./explain-in-motion  # start a session with the mod loaded from this checkout
claude plugin validate explain-in-motion # check the manifest and hooks module
claude plugin test explain-in-motion     # run the tests
```

The same goes for `./render-mermaid`. Several `--plugin-dir` flags load several mods.

## License

[MIT](LICENSE)
