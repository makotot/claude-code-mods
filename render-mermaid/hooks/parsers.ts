/** Flowcharts, class diagrams and ER diagrams, read into graphs for graph.ts. */
import type { Direction, Graph, GraphEdge, GraphNode, LineKind, Marker, Shape } from './graph'

export type ReadGraph = { graph: Graph } | { error: string }

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/s, '$1')
const breaks = (s: string) =>
  unquote(s)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\\n/g, '\n')
    .replace(/<\/?\w+[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .split('\n')
    .map(l => l.trim())
/** The lines after the header, split at `;`, without blanks and comments. */
const statements = (source: string) =>
  source
    .split('\n')
    .slice(1)
    .flatMap(l => l.split(/;\s*$/))
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('%%'))

class Nodes {
  readonly list: GraphNode[] = []
  get(id: string) {
    return this.list.find(n => n.id === id)
  }
  add(id: string, lines?: string[], shape?: Shape) {
    const found = this.get(id)
    if (found) {
      if (lines) found.lines = lines
      if (shape) found.shape = shape
      return found
    }
    const n: GraphNode = { id, lines: lines ?? [id], shape: shape ?? 'rect' }
    this.list.push(n)
    return n
  }
}

// ── flowchart ───────────────────────────────────────────────────────────────

// Openers longest first, each with its closer and the shape it draws.
const SHAPES: [string, string, Shape][] = [
  ['(((', ')))', 'circle'],
  ['((', '))', 'circle'],
  ['([', '])', 'round'],
  ['[[', ']]', 'subroutine'],
  ['[(', ')]', 'cylinder'],
  ['{{', '}}', 'hexagon'],
  ['[/', '/]', 'rect'],
  ['[\\', '\\]', 'rect'],
  ['[/', '\\]', 'rect'],
  ['[\\', '/]', 'rect'],
  ['[', ']', 'rect'],
  ['(', ')', 'round'],
  ['{', '}', 'diamond'],
  ['>', ']', 'rect'],
]
const ID = /^[^\s[\](){}<>|&;:"=~.-]+(?:-(?![-.>xo=])[^\s[\](){}<>|&;:"=~.-]+)*/u

/** One node reference at the start of `s`: answers it and what is left. */
function nodeRef(s: string, nodes: Nodes): { id: string; rest: string } | undefined {
  const m = ID.exec(s)
  if (!m) return undefined
  const id = m[0]
  let rest = s.slice(id.length)
  for (const [open, close, shape] of SHAPES) {
    if (!rest.startsWith(open)) continue
    const body = rest.slice(open.length)
    // A quoted label may hold the closer.
    const quoted = /^\s*"([^"]*)"\s*/.exec(body)
    const end = quoted ? body.indexOf(close, quoted[0].length) : body.indexOf(close)
    if (end < 0) continue
    const text = quoted ? quoted[1]! : body.slice(0, end)
    nodes.add(id, breaks(text), shape)
    rest = body.slice(end + close.length)
    break
  }
  if (!nodes.get(id)) nodes.add(id)
  rest = rest.replace(/^:::[\w-]+/, '')
  return { id, rest }
}

type Link = { line: LineKind; head: Marker; tail: Marker; label?: string }
const END: Record<string, Marker> = { '>': 'arrow', '<': 'arrow', x: 'cross', o: 'circle' }
const kindOf = (body: string): LineKind => (body.includes('=') ? 'thick' : body.includes('.') ? 'dotted' : 'solid')

/** One link at the start of `s` (after blanks). */
function link(s: string): { link: Link; rest: string } | undefined {
  // With its text in the middle: -- text -->, -. text .->, == text ==>.
  const mid = /^\s*([<xo])?(--|-\.|==)\s+(?!>)(.+?)\s+(-{2,}|\.+-|={2,})(>|x(?=\s)|o(?=\s))?\s*/.exec(s)
  // Plain, with an optional |text|.
  const plain = /^\s*([<xo])?(-{2,}|-\.+-|={2,}|~{3})(>|x(?=[\s|])|o(?=[\s|]))?\s*(?:\|([^|]*)\|)?\s*/.exec(s)
  if (mid) {
    const [, tail, body, label, body2, head] = mid
    return {
      link: { line: kindOf(body! + body2!), head: head ? END[head]! : 'none', tail: tail ? END[tail]! : 'none', label: breaks(label!).join(' ') },
      rest: s.slice(mid[0].length),
    }
  }
  if (plain) {
    const [, tail, body, head, label] = plain
    return {
      link: {
        line: body === '~~~' ? 'dotted' : kindOf(body!),
        head: head ? END[head]! : 'none',
        tail: tail ? END[tail]! : 'none',
        ...(label ? { label: breaks(label).join(' ') } : {}),
      },
      rest: s.slice(plain[0].length),
    }
  }
  return undefined
}

/** `A & B` at the start of `s`. */
function group(s: string, nodes: Nodes): { ids: string[]; rest: string } | undefined {
  const ids: string[] = []
  let rest = s.replace(/^\s+/, '')
  for (;;) {
    const r = nodeRef(rest, nodes)
    if (!r) return ids.length ? { ids, rest } : undefined
    ids.push(r.id)
    const amp = /^\s*&\s*/.exec(r.rest)
    rest = amp ? r.rest.slice(amp[0].length) : r.rest
    if (!amp) return { ids, rest }
  }
}

const SKIP_FLOW = /^(classDef|class|style|linkStyle|click|direction|end)\b/

export function flowchartGraph(source: string): ReadGraph {
  const head = /^(?:graph|flowchart)\s+(TD|TB|LR|BT|RL)/i.exec(source.split('\n')[0]!.trim())
  const dir = (head?.[1]?.toUpperCase().replace('TB', 'TD') ?? 'TD') as Direction
  const nodes = new Nodes()
  const edges: GraphEdge[] = []
  for (const st of statements(source)) {
    if (SKIP_FLOW.test(st)) continue
    // A subgraph's members are drawn as any other node; its frame is left out.
    if (/^subgraph\b/.test(st)) continue
    let g = group(st, nodes)
    if (!g) return { error: `Could not read: ${st}` }
    let rest = g.rest
    while (rest.trim()) {
      const l = link(rest)
      if (!l) return { error: `Could not read: ${st}` }
      const next = group(l.rest, nodes)
      if (!next) return { error: `Could not read: ${st}` }
      for (const from of g.ids) for (const to of next.ids) edges.push({ from, to, ...l.link })
      g = next
      rest = next.rest
    }
  }
  if (nodes.list.length === 0) return { error: 'No nodes to draw' }
  return { graph: { dir, nodes: nodes.list, edges } }
}

// ── class diagram ───────────────────────────────────────────────────────────

const LEFT: Record<string, Marker> = { '<|': 'triangle', '*': 'diamond', o: 'odiamond', '<': 'arrow', '': 'none' }
const RIGHT: Record<string, Marker> = { '|>': 'triangle', '*': 'diamond', o: 'odiamond', '>': 'arrow', '': 'none' }
const REL = /^(\S+?)\s*(?:"([^"]*)"\s*)?(<\||\*|o|<)?(--|\.\.)(\|>|\*|o|>)?\s*(?:"([^"]*)"\s*)?(\S+?)\s*(?::\s*(.+))?$/

type Klass = { annotation?: string; attrs: string[]; methods: string[]; label?: string }

export function classGraph(source: string): ReadGraph {
  let dir: Direction = 'TD'
  const classes = new Map<string, Klass>()
  const edges: GraphEdge[] = []
  const klass = (raw: string) => {
    const m = /^([^\s~<]+)(?:~([^~]+)~)?(?:\["([^"]*)"\])?$/.exec(raw.trim())
    const name = m?.[1] ?? raw.trim()
    let k = classes.get(name)
    if (!k) classes.set(name, (k = { attrs: [], methods: [] }))
    if (m?.[2]) k.label = `${name}<${m[2]}>`
    if (m?.[3]) k.label = m[3]
    return name
  }
  const member = (name: string, text: string) => {
    const t = text.trim()
    if (!t) return
    const ann = /^<<(.+)>>$/.exec(t)
    if (ann) classes.get(name)!.annotation = `«${ann[1]}»`
    else (/\)/.test(t) ? classes.get(name)!.methods : classes.get(name)!.attrs).push(t)
  }
  let inside: string | undefined
  for (const st of statements(source)) {
    if (inside) {
      if (st === '}') inside = undefined
      else member(inside, st)
      continue
    }
    const d = /^direction\s+(TB|TD|BT|LR|RL)$/i.exec(st)
    if (d) {
      dir = d[1]!.toUpperCase().replace('TB', 'TD') as Direction
      continue
    }
    if (/^(note|style|classDef|cssClass|click|link|callback)\b/.test(st)) continue
    const open = /^class\s+(.+?)\s*\{$/.exec(st)
    if (open) {
      inside = klass(open[1]!)
      continue
    }
    const decl = /^class\s+(.+?)(?:\s*:::\w+)?$/.exec(st)
    if (decl) {
      klass(decl[1]!)
      continue
    }
    const ann = /^<<(.+)>>\s+(\S+)$/.exec(st)
    if (ann) {
      member(klass(ann[2]!), `<<${ann[1]}>>`)
      continue
    }
    const rel = REL.exec(st)
    if (rel) {
      const [, a, ca, l, body, r, cb, b, label] = rel
      let e: GraphEdge = {
        from: klass(a!),
        to: klass(b!),
        line: body === '..' ? 'dotted' : 'solid',
        tail: LEFT[l ?? '']!,
        head: RIGHT[r ?? '']!,
      }
      const cards = ca || cb ? ` (${ca ?? ''}:${cb ?? ''})` : ''
      if (label || cards) e.label = `${label?.trim() ?? ''}${cards}`.trim()
      // The parent (the end with the triangle or diamond) goes above.
      if (e.tail === 'none' && ['triangle', 'diamond', 'odiamond'].includes(e.head))
        e = { ...e, from: e.to, to: e.from, head: e.tail, tail: e.head }
      edges.push(e)
      continue
    }
    const m = /^(\S+?)\s*:\s*(.+)$/.exec(st)
    if (m) {
      member(klass(m[1]!), m[2]!)
      continue
    }
    return { error: `Could not read: ${st}` }
  }
  if (classes.size === 0) return { error: 'No classes to draw' }
  const nodes: GraphNode[] = [...classes].map(([name, k]) => {
    const lines = [...(k.annotation ? [k.annotation] : []), k.label ?? name]
    const rules: number[] = []
    if (k.attrs.length || k.methods.length) {
      rules.push(lines.length - 1)
      lines.push(...k.attrs)
      if (k.methods.length) {
        if (k.attrs.length) rules.push(lines.length - 1)
        lines.push(...k.methods)
      }
    }
    return { id: name, lines, shape: 'rect', rules, heading: !k.annotation }
  })
  return { graph: { dir, nodes, edges } }
}

// ── ER diagram ──────────────────────────────────────────────────────────────

const CARD: Record<string, string> = {
  '||': '1',
  '|o': '0..1',
  'o|': '0..1',
  '}o': '0..*',
  'o{': '0..*',
  '}|': '1..*',
  '|{': '1..*',
}
const ER_REL = /^(\S+)\s+(\|\||\|o|o\||\}o|o\{|\}\||\|\{)(--|\.\.)(\|\||\|o|o\||\}o|o\{|\}\||\|\{)\s+(\S+)\s*:\s*(.+)$/

/**
 * Each entity a box with its attributes; each relationship a line (dotted when
 * not identifying) labelled with its name and both cardinalities.
 */
export function erGraph(source: string): ReadGraph {
  const nodes = new Nodes()
  const attrs = new Map<string, string[]>()
  const edges: GraphEdge[] = []
  let dir: Direction = 'TD'
  let inside: string | undefined
  const entity = (raw: string) => {
    const m = /^([^[\s]+)(?:\["?([^"\]]*)"?\])?$/.exec(unquote(raw))
    const id = m?.[1] ?? unquote(raw)
    const n = nodes.add(id)
    if (m?.[2]) n.lines = [m[2]]
    if (!attrs.has(id)) attrs.set(id, [])
    return id
  }
  for (const st of statements(source)) {
    if (inside !== undefined) {
      if (st === '}') inside = undefined
      else attrs.get(inside)!.push(st.replace(/\s+"[^"]*"\s*$/, '').replace(/\s+/g, ' '))
      continue
    }
    const d = /^direction\s+(TB|TD|BT|LR|RL)$/i.exec(st)
    if (d) {
      dir = d[1]!.toUpperCase().replace('TB', 'TD') as Direction
      continue
    }
    const open = /^(.+?)\s*\{$/.exec(st)
    if (open) {
      inside = entity(open[1]!)
      continue
    }
    const rel = ER_REL.exec(st)
    if (rel) {
      const [, a, ca, l, cb, b, label] = rel
      edges.push({
        from: entity(a!),
        to: entity(b!),
        label: `${unquote(label!)} (${CARD[ca!]}:${CARD[cb!]})`,
        line: l === '--' ? 'solid' : 'dotted',
        head: 'none',
        tail: 'none',
      })
      continue
    }
    if (/^\S+$/.test(st)) {
      entity(st)
      continue
    }
    return { error: `Could not read: ${st}` }
  }
  if (nodes.list.length === 0) return { error: 'No entities to draw' }
  for (const n of nodes.list) {
    const a = attrs.get(n.id) ?? []
    if (a.length) {
      n.rules = [n.lines.length - 1]
      n.lines = [...n.lines, ...a]
    }
    n.heading = true
  }
  return { graph: { dir, nodes: nodes.list, edges } }
}
