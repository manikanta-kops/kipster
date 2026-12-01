/** A grid of round LED dots on a canvas. Dots fade between colors; one shared frame loop draws every grid. */

type RGB = [number, number, number]
type Ink = [number, number, number, number]

const ink: Record<string, Ink> = {
  W: [243, 244, 246, 1],
  S: [243, 244, 246, 0.5],
  R: [255, 69, 58, 1],
  Y: [255, 159, 10, 1],
  A: [255, 69, 58, 1],
}

interface Cell {
  fc: RGB
  tc: RGB
  fa: number
  ta: number
  t0: number
  d: number
}

const leds = new Set<Led>()
let frame = 0
const ease = (k: number) => 1 - Math.pow(1 - k, 3)

function loop(now: number) {
  for (const led of leds) led.draw(now)
  frame = leds.size ? requestAnimationFrame(loop) : 0
}

export class Led {
  private readonly ctx: CanvasRenderingContext2D | null
  private readonly cells: Cell[]
  private readonly dpr: number
  private last: { rows: string[]; ox: number; oy: number } | null = null
  readonly canvas: HTMLCanvasElement
  readonly cols: number
  readonly rows: number
  readonly cell: number
  readonly reduce: boolean

  constructor(
    canvas: HTMLCanvasElement,
    cols: number,
    rows: number,
    cell: number,
    reduce = false,
  ) {
    this.canvas = canvas
    this.cols = cols
    this.rows = rows
    this.cell = cell
    this.reduce = reduce
    this.dpr = window.devicePixelRatio || 1
    canvas.width = cols * cell * this.dpr
    canvas.height = rows * cell * this.dpr
    canvas.style.width = cols * cell + 'px'
    canvas.style.height = rows * cell + 'px'
    this.ctx = canvas.getContext('2d')
    this.cells = Array.from({ length: cols * rows }, () => ({
      fc: [255, 255, 255],
      tc: [255, 255, 255],
      fa: 0,
      ta: 0,
      t0: 0,
      d: 1,
    }))
    leds.add(this)
    if (!frame) frame = requestAnimationFrame(loop)
  }

  private value(c: Cell, now: number) {
    const k = Math.min(1, Math.max(0, (now - c.t0) / c.d))
    const e = ease(k)
    return {
      c: c.fc.map((v, i) => v + (c.tc[i] - v) * e) as RGB,
      a: c.fa + (c.ta - c.fa) * e,
    }
  }

  private to(i: number, rgb: RGB | null, a: number, delay = 0, dur = 260) {
    const c = this.cells[i]
    if (!c) return
    const now = performance.now()
    const v = this.value(c, now)
    c.fc = v.c
    c.fa = v.a
    c.tc = rgb ?? v.c
    c.ta = a
    c.t0 = now + (this.reduce ? 0 : delay)
    c.d = this.reduce ? 1 : dur
  }

  /** Light one dot with a sprite key, or turn it off with null. */
  set(x: number, y: number, key: string | null, dur = 120) {
    const col = key ? ink[key] : null
    this.to(
      y * this.cols + x,
      col ? [col[0], col[1], col[2]] : null,
      col ? col[3] : 0,
      0,
      dur,
    )
  }

  /** Light `rows` (sprite strings) at an offset, sweeping out from `origin`. Other dots fade off. */
  show(
    rows: string[],
    {
      ox,
      oy,
      origin,
      stagger = 45,
      dur = 280,
    }: {
      ox?: number
      oy?: number
      origin?: [number, number]
      stagger?: number
      dur?: number
    } = {},
  ) {
    const w = Math.max(1, ...rows.map((r) => r.length))
    const x0 = ox ?? Math.floor((this.cols - w) / 2)
    const y0 = oy ?? Math.floor((this.rows - rows.length) / 2)
    const want = new Map<number, Ink>()
    rows.forEach((row, y) =>
      [...row].forEach((k, x) => {
        const col = ink[k]
        if (col) want.set((y + y0) * this.cols + x + x0, col)
      }),
    )
    const o = origin
      ? [origin[0] + x0, origin[1] + y0]
      : [this.cols / 2, this.rows / 2]
    this.cells.forEach((c, i) => {
      const x = i % this.cols
      const y = Math.floor(i / this.cols)
      const d = Math.hypot(x - o[0], y - o[1])
      const col = want.get(i)
      if (col) this.to(i, [col[0], col[1], col[2]], col[3], d * stagger, dur)
      else if (c.ta > 0) this.to(i, null, 0, d * stagger * 0.4, dur)
    })
    this.last = { rows, ox: x0, oy: y0 }
  }

  repaint() {
    if (this.last)
      this.show(this.last.rows, {
        ox: this.last.ox,
        oy: this.last.oy,
        stagger: 0,
        dur: 300,
      })
  }

  draw(now: number) {
    const { ctx, cell, dpr, cols } = this
    if (!ctx) return
    const r = cell * 0.36 * dpr
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    for (let i = 0; i < this.cells.length; i++) {
      const x = ((i % cols) + 0.5) * cell * dpr
      const y = (Math.floor(i / cols) + 0.5) * cell * dpr
      ctx.shadowBlur = 0
      ctx.fillStyle = 'rgba(255,255,255,0.055)'
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      const v = this.value(this.cells[i], now)
      if (v.a > 0.01) {
        const rgb = v.c.map(Math.round).join(',')
        ctx.shadowBlur = cell * 0.55 * dpr
        ctx.shadowColor = `rgba(${rgb},${v.a * 0.55})`
        ctx.fillStyle = `rgba(${rgb},${v.a})`
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  destroy() {
    leds.delete(this)
    if (!leds.size && frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
  }
}
