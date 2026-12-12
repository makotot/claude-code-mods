/** The diagram types the pane draws. */
export type DiagramKind =
  | 'flowchart'
  | 'state'
  | 'sequence'
  | 'class'
  | 'er'
  | 'xychart'
  | 'gitgraph'
  | 'timeline'
  | 'gantt'

/** One ```mermaid block found in the conversation. */
export type Diagram = {
  /** The block's text, as written. */
  source: string
  kind: DiagramKind
  /** Who wrote the message it came from. */
  role: 'user' | 'assistant'
}

/** Which diagram the pane shows, and how far it is scrolled sideways. */
export type View = {
  page: number
  x: number
  /** Show the block's source in place of the drawing. */
  isSource: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'render-mermaid': {
      diagrams: Shaped<Diagram[]>
      view: Shaped<View>
    }
  }
}
