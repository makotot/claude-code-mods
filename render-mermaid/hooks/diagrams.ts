import type { DiagramKind } from '../types'

/** Every ```mermaid (or ~~~mermaid) fenced block in a message's text, in order. */
export function findBlocks(text: string): string[] {
  const out: string[] = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s*(`{3,}|~{3,})\s*mermaid\b.*$/i.exec(lines[i]!)
    if (!open) continue
    const fence = open[1]!
    const body: string[] = []
    let j = i + 1
    for (; j < lines.length; j++) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(lines[j]!)
      if (close && close[1]![0] === fence[0] && close[1]!.length >= fence.length) break
      body.push(lines[j]!)
    }
    // An unclosed fence (a message cut short) is no diagram.
    if (j >= lines.length) break
    const source = body.join('\n').trim()
    if (source) out.push(source)
    i = j
  }
  return out
}

/** The diagram with its header on the first line: front matter and leading `%%` comments dropped. */
export function normalize(source: string): string {
  let lines = source.replace(/\r\n?/g, '\n').split('\n')
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---')
    if (end > 0) lines = lines.slice(end + 1)
  }
  while (lines.length && (lines[0]!.trim() === '' || lines[0]!.trim().startsWith('%%'))) lines.shift()
  return lines.join('\n').trim()
}

/** The diagram type from the header line, or undefined for one the pane does not draw. */
export function kindOf(source: string): DiagramKind | undefined {
  const head = (normalize(source).split('\n')[0] ?? '').trim()
  if (/^(graph|flowchart)\s+(TD|TB|LR|BT|RL)\s*;?$/i.test(head)) return 'flowchart'
  if (/^stateDiagram(-v2)?\s*$/i.test(head)) return 'state'
  if (/^sequenceDiagram\s*$/i.test(head)) return 'sequence'
  if (/^classDiagram\s*$/i.test(head)) return 'class'
  if (/^erDiagram\s*$/i.test(head)) return 'er'
  if (/^xychart(-beta)?\b/i.test(head)) return 'xychart'
  if (/^gitGraph\b/i.test(head)) return 'gitgraph'
  if (/^timeline\s*$/i.test(head)) return 'timeline'
  if (/^gantt\s*$/i.test(head)) return 'gantt'
  return undefined
}
