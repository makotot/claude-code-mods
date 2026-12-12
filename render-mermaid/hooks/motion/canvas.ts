// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.
/** A grid of terminal cells with a style per cell; renderers draw into it. */

export type Style = 'dim' | 'accent' | 'hot' | 'ok' | 'fail' | 'current' | 'bold' | 'flash'
export type Segment = { text: string; style?: Style }
export type Lines = Segment[][]

const isWide = (cp: number) =>
  (cp >= 0x1100 && cp <= 0x115f) ||
  (cp >= 0x2e80 && cp <= 0x303e) ||
  (cp >= 0x3041 && cp <= 0x33ff) ||
  (cp >= 0x3400 && cp <= 0x4dbf) ||
  (cp >= 0x4e00 && cp <= 0x9fff) ||
  (cp >= 0xa000 && cp <= 0xa4cf) ||
  (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0xfe30 && cp <= 0xfe4f) ||
  (cp >= 0xff00 && cp <= 0xff60) ||
  (cp >= 0xffe0 && cp <= 0xffe6) ||
  (cp >= 0x1f300 && cp <= 0x1faff) ||
  (cp >= 0x20000 && cp <= 0x3fffd)

export const charWidth = (ch: string) => (isWide(ch.codePointAt(0) ?? 0) ? 2 : 1)
export const strWidth = (s: string) => [...s].reduce((n, ch) => n + charWidth(ch), 0)

/** Cuts `s` to at most `w` cells, ending with an ellipsis when cut. */
export function fit(s: string, w: number): string {
  if (w <= 0) return ''
  if (strWidth(s) <= w) return s
  let out = ''
  let n = 0
  for (const ch of s) {
    const cw = charWidth(ch)
    if (n + cw > w - 1) break
    out += ch
    n += cw
  }
  return out + '…'
}

/** Splits `s` into lines of at most `w` cells. */
export function wrap(s: string, w: number): string[] {
  const out: string[] = []
  let line = ''
  let n = 0
  for (const ch of s) {
    const cw = charWidth(ch)
    if (n + cw > w && line) {
      out.push(line)
      line = ''
      n = 0
    }
    line += ch
    n += cw
  }
  if (line) out.push(line)
  return out
}

type Cell = { ch: string; style?: Style }

export class Canvas {
  readonly rows: Cell[][]
  constructor(
    readonly width: number,
    height: number,
  ) {
    this.rows = Array.from({ length: height }, () => this.blank())
  }

  private blank(): Cell[] {
    return Array.from({ length: this.width }, () => ({ ch: ' ' }))
  }

  /** Grows the canvas to at least `height` rows. */
  ensure(height: number) {
    while (this.rows.length < height) this.rows.push(this.blank())
  }

  private clear(row: Cell[], x: number) {
    const cell = row[x]
    if (!cell) return
    // Breaking a wide glyph in half: blank the other half too.
    if (cell.ch === '' && row[x - 1]) row[x - 1] = { ch: ' ' }
    if (cell.ch !== '' && charWidth(cell.ch) === 2 && row[x + 1]) row[x + 1] = { ch: ' ' }
  }

  /** Writes `text` from column `x` of row `y`, clipped to the canvas. */
  put(y: number, x: number, text: string, style?: Style) {
    this.ensure(y + 1)
    const row = this.rows[y]!
    let col = Math.round(x)
    for (const ch of text) {
      const cw = charWidth(ch)
      if (col >= 0 && col + cw <= this.width) {
        this.clear(row, col)
        if (cw === 2) this.clear(row, col + 1)
        row[col] = { ch, style }
        if (cw === 2) row[col + 1] = { ch: '', style }
      }
      col += cw
    }
  }

  /** Writes `text` centered on column `cx`. */
  center(y: number, cx: number, text: string, style?: Style) {
    this.put(y, cx - Math.floor(strWidth(text) / 2), text, style)
  }

  /** Draws `ch` across columns a..b inclusive. */
  hline(y: number, a: number, b: number, ch: string, style?: Style) {
    const [lo, hi] = a <= b ? [a, b] : [b, a]
    for (let x = Math.round(lo); x <= Math.round(hi); x++) this.put(y, x, ch, style)
  }

  isBlank(y: number, x: number) {
    return this.rows[y]?.[x]?.ch === ' '
  }

  /** The character at a cell ('' for the right half of a wide one, ' ' outside). */
  at(y: number, x: number) {
    return this.rows[y]?.[x]?.ch ?? ' '
  }

  lines(): Lines {
    return this.rows.map(row => {
      const segs: Segment[] = []
      for (const cell of row) {
        if (cell.ch === '') continue
        const last = segs[segs.length - 1]
        if (last && last.style === cell.style) last.text += cell.ch
        else segs.push({ text: cell.ch, ...(cell.style ? { style: cell.style } : {}) })
      }
      // Trailing blanks carry nothing.
      const tail = segs[segs.length - 1]
      if (tail && !tail.style) {
        tail.text = tail.text.replace(/ +$/, '')
        if (!tail.text) segs.pop()
      }
      return segs
    })
  }
}

/** The plain text of drawn lines: what tests compare. */
export const plain = (lines: Lines) => lines.map(l => l.map(s => s.text).join(''))
