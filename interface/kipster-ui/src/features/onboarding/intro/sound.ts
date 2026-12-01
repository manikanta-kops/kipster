/** The one-time boot sound: a low swell that opens into a soft shimmer. */

interface Graph {
  ctx: AudioContext
  out: GainNode
  verb: ConvolverNode
}

function impulse(ctx: AudioContext, seconds = 2, decay = 2.6) {
  const length = Math.floor(ctx.sampleRate * seconds)
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buffer.getChannelData(ch)
    for (let i = 0; i < length; i++)
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay)
  }
  return buffer
}

function graph(ctx: AudioContext): Graph {
  const out = ctx.createGain()
  out.gain.value = 0.22
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -18
  comp.ratio.value = 3
  out.connect(comp).connect(ctx.destination)
  const verb = ctx.createConvolver()
  verb.buffer = impulse(ctx)
  const wet = ctx.createGain()
  wet.gain.value = 0.55
  verb.connect(wet).connect(out)
  return { ctx, out, verb }
}

function tone(
  g: Graph,
  {
    freq = 440,
    start = 0,
    attack = 0.02,
    hold = 0,
    release = 1.5,
    gain = 0.3,
    detune = 0,
    send = 0.4,
    pan = 0,
  }: {
    freq?: number
    start?: number
    attack?: number
    hold?: number
    release?: number
    gain?: number
    detune?: number
    send?: number
    pan?: number
  },
) {
  const { ctx } = g
  const t0 = ctx.currentTime + start
  const osc = ctx.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(freq, t0)
  osc.detune.value = detune
  const env = ctx.createGain()
  env.gain.setValueAtTime(0.0001, t0)
  env.gain.exponentialRampToValueAtTime(gain, t0 + attack)
  env.gain.setValueAtTime(gain, t0 + attack + hold)
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release)
  const p = ctx.createStereoPanner()
  p.pan.value = pan
  osc.connect(env).connect(p)
  p.connect(g.out)
  if (send) {
    const s = ctx.createGain()
    s.gain.value = send
    p.connect(s).connect(g.verb)
  }
  osc.start(t0)
  osc.stop(t0 + attack + hold + release + 0.1)
}

function noise(
  g: Graph,
  {
    attack = 0.5,
    release = 2,
    gain = 0.05,
    freq = 1200,
    to,
    send = 0.6,
  }: {
    attack?: number
    release?: number
    gain?: number
    freq?: number
    to?: number
    send?: number
  },
) {
  const { ctx } = g
  const t0 = ctx.currentTime
  const dur = attack + release
  const buffer = ctx.createBuffer(
    1,
    Math.floor(ctx.sampleRate * (dur + 0.1)),
    ctx.sampleRate,
  )
  const d = buffer.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const f = ctx.createBiquadFilter()
  f.type = 'bandpass'
  f.Q.value = 0.7
  f.frequency.setValueAtTime(freq, t0)
  if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur)
  const env = ctx.createGain()
  env.gain.setValueAtTime(0.0001, t0)
  env.gain.exponentialRampToValueAtTime(gain, t0 + attack)
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(f).connect(env).connect(g.out)
  if (send) {
    const s = ctx.createGain()
    s.gain.value = send
    env.connect(s).connect(g.verb)
  }
  src.start(t0)
  src.stop(t0 + dur + 0.1)
}

/** Plays the boot sound once. Returns a function that closes the audio context. */
export function playBootSound(): () => void {
  let ctx: AudioContext | null = null
  try {
    ctx = new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    const g = graph(ctx)
    tone(g, {
      freq: 55,
      attack: 0.6,
      hold: 0.2,
      release: 1.4,
      gain: 0.1,
      send: 0.1,
    })
    tone(g, {
      freq: 110,
      attack: 0.65,
      hold: 0.2,
      release: 1.4,
      gain: 0.2,
      send: 0.3,
    })
    tone(g, {
      freq: 164.8,
      attack: 0.75,
      hold: 0.2,
      release: 1.4,
      gain: 0.11,
      send: 0.4,
      detune: 4,
    })
    noise(g, {
      attack: 0.7,
      release: 1,
      gain: 0.02,
      freq: 500,
      to: 3200,
      send: 0.7,
    })
    ;[880, 1318.5, 1760, 2217.5].forEach((freq, i) =>
      tone(g, {
        freq,
        start: 0.72 + i * 0.05,
        attack: 0.07,
        release: 1.6,
        gain: 0.032,
        detune: i % 2 ? 7 : -7,
        send: 0.95,
        pan: i % 2 ? 0.3 : -0.3,
      }),
    )
    tone(g, {
      freq: 2637,
      start: 0.9,
      attack: 0.12,
      release: 1.4,
      gain: 0.012,
      send: 1,
      pan: 0.1,
    })
  } catch {
    // Audio is a nicety; the story plays without it.
  }
  return () => {
    const c = ctx
    ctx = null
    // Let the sound ring out before closing the context.
    if (c) window.setTimeout(() => void c.close().catch(() => {}), 4000)
  }
}
