// The intro story. Pure black, the red dot and the admin kip's LED head. Each idea shows as one
// simple example card under a fixed headline, with Back, pause, Continue and a segmented progress bar.
import { kipHead, kipStanding } from '../../../components/kip-sprite'
import { Led } from './led'
import { playBootSound } from './sound'
import {
  adminAsks,
  approval,
  brief,
  helloSub,
  kipMessages,
  morningBrief,
  story,
  tools,
  type Beat,
} from './content'

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const STOP = Symbol('stop')

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  )
function el(html: string) {
  const t = document.createElement('template')
  t.innerHTML = html.trim()
  return t.content.firstElementChild as HTMLElement
}

// ---------- Sprites as SVG ----------
const ink: Record<string, string> = {
  W: '#f3f4f6',
  S: 'rgba(243, 244, 246, 0.55)',
  R: '#ff453a',
  Y: '#ff9f0a',
}
function spriteSvg(rows: string[], cell = 10, r = 4.2) {
  let dots = ''
  rows.forEach((row, y) =>
    [...row].forEach((key, x) => {
      if (ink[key])
        dots += `<circle cx="${x * cell + cell / 2}" cy="${y * cell + cell / 2}" r="${r}" fill="${ink[key]}"/>`
    }),
  )
  const cols = Math.max(...rows.map((row) => row.length))
  return `<svg viewBox="0 0 ${cols * cell} ${rows.length * cell}" aria-hidden="true">${dots}</svg>`
}
const appIcon = (size: number) =>
  `<div class="kip-appicon" style="--s:${size}px">${spriteSvg(kipStanding, 10, 4.1)}</div>`

// ---------- Small LED pictograms above each headline (11 x 9) ----------
const PICTO: Record<string, string[]> = {
  blank: ['...........'],
  chat: [
    '...........',
    '.WWWWWWWWW.',
    '.W.......W.',
    '.W.A.A.A.W.',
    '.W.......W.',
    '.WWWWWWWWW.',
    '..WW.......',
    '..W........',
    '...........',
  ],
  talk: [
    '...........',
    '.AA.....AA.',
    '.WW.....WW.',
    '.WW.....WW.',
    '...........',
    'WWWW...WWWW',
    'WWWW...WWWW',
    '...........',
    '...........',
  ],
  doc: [
    '..WWWWW....',
    '..W...WW...',
    '..W....WW..',
    '..W.SSS.W..',
    '..W.....W..',
    '..W.SSSSW..',
    '..W.....W..',
    '..W.AAA.W..',
    '..WWWWWWW..',
  ],
  cursor: [
    '..W........',
    '..WW.......',
    '..WSW......',
    '..WSSW.....',
    '..WSSSW....',
    '..WSSSSW...',
    '..WSSWWWW..',
    '..WW.WW....',
    '..W...WW...',
  ],
  tiles: [
    '...........',
    '.WWW...WWW.',
    '.WWW...WWW.',
    '.WWW...WWW.',
    '...........',
    '.WWW...AAA.',
    '.WWW...AAA.',
    '.WWW...AAA.',
    '...........',
  ],
  clock: [
    '...SSSSS...',
    '..S.....S..',
    '.S...W...S.',
    '.S...W...S.',
    '.S...WAA.S.',
    '.S.......S.',
    '..S.....S..',
    '...SSSSS...',
    '...........',
  ],
  check: [
    '...........',
    '.........W.',
    '........W..',
    '.......W...',
    '.W....W....',
    '..W..W.....',
    '...WW......',
    '...........',
    '...........',
  ],
}
const PICTO_FOR: Record<string, string> = {
  admin: 'chat',
  talk: 'talk',
  brief: 'doc',
  shape: 'cursor',
  tools: 'tiles',
  away: 'clock',
  charge: 'check',
}

// Slide lengths on autoplay (ms). A slide advances 1.5 s after its example finishes, and never before its length.
const DUR: Record<Beat['id'], number> = {
  hello: 8500,
  admin: 8200,
  talk: 6000,
  brief: 5800,
  shape: 9000,
  tools: 6000,
  away: 6400,
  charge: 6000,
  end: 3200,
}
const TAIL: Partial<Record<Beat['id'], number>> = { hello: 1400 }

// ---------- Icons ----------
const P = {
  clock: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>',
  check: '<path d="M3.5 8.5l3 3 6-7"/>',
}
const ic = (n: keyof typeof P, s = 16) =>
  `<svg class="i-ic" viewBox="0 0 16 16" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`
const SVG = {
  back: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 6-6 6 6 6"/></svg>',
  pause:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><rect x="7" y="5.5" width="3.6" height="13" rx="1.2"/><rect x="13.4" y="5.5" width="3.6" height="13" rx="1.2"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M8 5.8v12.4a1 1 0 0 0 1.5.9l9.6-6.2a1 1 0 0 0 0-1.7L9.5 4.9A1 1 0 0 0 8 5.8z"/></svg>',
}
const POINTER =
  '<svg class="i-pointer" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 8-6.2 1.6L9.8 19z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>'

// ---------- Avatars ----------
const HUE: Record<string, string> = {
  Planner: 'amber',
  Researcher: 'rose',
  Writer: 'sage',
  Coach: 'sky',
  'Tax Helper': 'iris',
}
const ledAvatar = (size = 28) =>
  `<span class="i-av i-av-kip" style="--s:${size}px" aria-hidden="true">${spriteSvg(kipHead, 10, 4)}</span>`
const av = (name: string, size = 30, hue?: string) =>
  name === 'Kip'
    ? ledAvatar(size)
    : `<span class="i-av hue-${hue || HUE[name] || 'you'}" style="--s:${size}px" aria-hidden="true">${esc(name[0])}</span>`

const TOOL_HUE: Record<string, string> = {
  Notion: '#f1f1ef',
  Todoist: '#e44332',
  Linear: '#5e6ad2',
  Atlassian: '#1868db',
  Calendly: '#006bff',
  Stripe: '#635bff',
  Airtable: '#fcb400',
  Evernote: '#00a82d',
}
const TOOL_INK: Record<string, string> = { Notion: '#111', Airtable: '#111' }

// The example box's natural size; it scales down to fit small windows.
const DEMO_W = 680
const DEMO_H = 420
// The admin kip's head on a 9x9 grid. The eye sits at (5, 4).
const EYE: [number, number] = [5, 4]
const combOnly = kipHead.map((row, y) =>
  (y < 2 ? row : '').replace(/[^R]/g, '.'),
)

/** Plays the story inside `stage`. `onDone` runs once when the person finishes or skips. Returns a cleanup. */
export function playIntro(stage: HTMLElement, onDone: () => void) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  const $ = <T extends Element = HTMLElement>(
    s: string,
    r: ParentNode = root,
  ) => r.querySelector<T>(s)!
  const $$ = <T extends Element = HTMLElement>(
    s: string,
    r: ParentNode = root,
  ) => [...r.querySelectorAll<T>(s)]

  // ---------- Cancellation and pause: every async sequence awaits these sleeps ----------
  interface Pending {
    r: number
    b: number | null
    left: number
    end?: number
    t?: number
    rej: (reason: unknown) => void
    fire: () => void
    start: () => void
  }
  let run = 0
  let beatId = 0
  let paused = false
  let destroyed = false
  const pending = new Set<Pending>()
  function sleep(ms: number, beatScoped = false) {
    return new Promise<void>((res, rej) => {
      // A queued sequence can resume after cleanup; nothing runs once destroyed.
      if (destroyed) return rej(STOP)
      const p: Pending = {
        r: run,
        b: beatScoped ? beatId : null,
        left: ms,
        rej,
        fire: () => {
          pending.delete(p)
          if (p.r === run && (p.b === null || p.b === beatId)) res()
          else rej(STOP)
        },
        start: () => {
          p.end = performance.now() + p.left
          p.t = window.setTimeout(p.fire, p.left)
        },
      }
      pending.add(p)
      if (!(paused && p.b !== null)) p.start()
    })
  }
  const bsleep = (ms: number) => sleep(ms, true)
  function cancel(all: boolean) {
    for (const p of [...pending]) {
      if (all || p.b !== null) {
        window.clearTimeout(p.t)
        pending.delete(p)
        p.rej(STOP)
      }
    }
  }
  function setPaused(v: boolean) {
    if (paused === v) return
    paused = v
    const now = performance.now()
    for (const p of pending) {
      if (p.b === null) continue
      if (v) {
        window.clearTimeout(p.t)
        p.left = Math.max(0, (p.end ?? now) - now)
      } else p.start()
    }
    $('.i-story').classList.toggle('paused', v)
    $('.i-ctrl-note').textContent = v ? 'Paused · press Space to resume' : ''
    const pb = $('.i-cpause')
    pb.innerHTML = v ? SVG.play : SVG.pause
    pb.setAttribute('aria-label', v ? 'Resume' : 'Pause')
    pb.setAttribute('aria-pressed', String(v))
  }
  const go = (fn: () => Promise<void> | void) =>
    Promise.resolve()
      .then(() => (destroyed ? undefined : fn()))
      .catch((e: unknown) => {
        if (e !== STOP) console.error(e)
      })

  // ---------- DOM ----------
  const N = story.length
  const root = el(`<div class="ob-intro i-black" data-host="center">
    <canvas class="i-host"></canvas>
    <section class="i-story" data-layout="title" aria-label="Kipster introduction">
      <div class="i-head" aria-live="polite"><canvas class="i-picto" aria-hidden="true"></canvas><h2></h2><p></p></div>
      <div class="i-demo" aria-hidden="true"></div>
      <div class="i-open" aria-live="polite"><h2></h2><p class="i-tag"></p><p class="i-sub"></p></div>
      <div class="i-end"><canvas aria-hidden="true"></canvas></div>
      <div class="i-ctrl-note" aria-live="polite"></div>
      <nav class="i-ctrl" aria-label="Introduction controls">
        <button class="i-cbtn i-cback" type="button">${SVG.back}<span>Back</span></button>
        <button class="i-cbtn icon i-cpause" type="button" aria-label="Pause" aria-pressed="false">${SVG.pause}</button>
        <div class="i-segs">${story.map((b, i) => `<button class="i-pseg" type="button" data-i="${i}" aria-label="Part ${i + 1} of ${N}: ${esc(b.title)}"><i></i></button>`).join('')}</div>
        <button class="i-cbtn primary i-cnext" type="button">Continue</button>
      </nav>
      <button class="i-skip" type="button">Skip intro <kbd>esc</kbd></button>
    </section>
  </div>`)
  stage.appendChild(root)
  const host = new Led($<HTMLCanvasElement>('.i-host'), 9, 9, 26, reduce)
  const picto = new Led($<HTMLCanvasElement>('.i-picto'), 11, 9, 6, reduce)
  let endLed: Led | null = null
  let current = -1
  let inStory = false
  let finished = false
  let stopSound: (() => void) | null = null

  function blink() {
    host.set(EYE[0], EYE[1], 'W', 70)
    window.setTimeout(() => {
      if (!destroyed) host.set(EYE[0], EYE[1], null, 110)
    }, 150)
  }
  const showHead = (opts: { stagger?: number; dur?: number } = {}) =>
    host.show(kipHead, { ox: 1, oy: 1, origin: [4, 0], ...opts })

  // The headline and the example box sit as one group around the middle of the screen.
  function fitFrame() {
    const W = root.clientWidth || innerWidth
    const H = root.clientHeight || innerHeight
    const top = Math.max(28, Math.round(H / 2 - 300))
    root.style.setProperty('--ht', top + 'px')
    root.style.setProperty(
      '--fs',
      Math.min(1, (W - 32) / DEMO_W, (H - top - 150 - 104) / DEMO_H).toFixed(4),
    )
  }

  const keyHandler = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || finished) return
    const onButton = (e.target as HTMLElement | null)?.tagName === 'BUTTON'
    if (e.key === 'Escape') {
      e.preventDefault()
      finishStory()
    } else if (!inStory) return
    else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !onButton)) {
      e.preventDefault()
      enterBeat(current + 1)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      enterBeat(current - 1)
    } else if (e.key === ' ' && !onButton) {
      e.preventDefault()
      setPaused(!paused)
    }
  }
  $('.i-skip').onclick = finishStory
  $('.i-cback').onclick = () => enterBeat(current - 1)
  $('.i-cnext').onclick = () => enterBeat(current + 1)
  $('.i-cpause').onclick = () => setPaused(!paused)
  $$('.i-pseg').forEach(
    (b) => (b.onclick = () => enterBeat(Number(b.dataset.i))),
  )
  document.addEventListener('keydown', keyHandler)
  window.addEventListener('resize', fitFrame)
  fitFrame()

  // ---------- Story player ----------
  function startStory() {
    inStory = true
    stopSound = playBootSound()
    const s = $('.i-story')
    s.classList.remove('out')
    s.classList.add('on')
    $('.i-cnext').focus({ preventScroll: true })
    enterBeat(0)
  }

  function enterBeat(i: number) {
    if (!inStory || i < 0) return
    if (i >= N) return finishStory()
    setPaused(false)
    beatId++
    cancel(false)
    current = i
    const b = story[i]
    $<HTMLButtonElement>('.i-cback').disabled = i === 0
    $('.i-cnext').textContent = i === N - 1 ? 'Get started' : 'Continue'
    $$('.i-pseg').forEach((s, j) => {
      s.classList.remove('on')
      s.classList.toggle('done', j < i)
      s.removeAttribute('aria-current')
      if (j === i) {
        void s.offsetWidth
        s.style.setProperty('--d', DUR[b.id] + 'ms')
        s.classList.add('on')
        s.setAttribute('aria-current', 'step')
      }
    })
    const mine = beatId
    void go(async () => {
      await Promise.all([
        BEATS[b.id](b).then(() => bsleep(TAIL[b.id] ?? 1500)),
        bsleep(DUR[b.id]),
      ])
      if (mine === beatId && inStory) enterBeat(i + 1)
    })
  }

  function finishStory() {
    if (finished) return
    inStory = false
    finished = true
    setPaused(false)
    beatId++
    cancel(false)
    const s = $('.i-story')
    s.classList.remove('on')
    s.classList.add('out')
    root.dataset.host = 'dock'
    root.classList.remove('i-opening')
    host.show(kipHead, { ox: 1, oy: 1, stagger: 0, dur: 300 })
    void go(async () => {
      await sleep(500)
      onDone()
    })
  }

  function setLayout(layout: 'title' | 'demo', hostState?: 'center' | 'hide') {
    $('.i-story').dataset.layout = layout
    root.dataset.host = hostState || 'hide'
    root.classList.toggle(
      'i-opening',
      layout === 'title' && hostState === 'center',
    )
    $('.i-open').classList.remove('i-t1', 'i-t2')
  }

  async function setHead(b: Beat, delay = 300) {
    const h = $('.i-head')
    h.classList.remove('on')
    picto.show(PICTO[PICTO_FOR[b.id] || 'blank'], {
      ox: 0,
      oy: 0,
      origin: [0, 0],
      stagger: 32,
      dur: 280,
    })
    await bsleep(delay)
    $('h2', h).textContent = b.title
    $('p', h).textContent = b.line
    h.classList.add('on')
  }
  const clearHead = () => $('.i-head').classList.remove('on')
  // The line finishes fading in about 0.65 s after the headline; the example waits 0.8 s more.
  const afterLine = () => bsleep(1450)

  function enter(node: HTMLElement, { y = 8, delay = 0, dur = 420 } = {}) {
    const from = reduce
      ? { opacity: 0 }
      : { opacity: 0, transform: `translateY(${y}px)` }
    const to = reduce ? { opacity: 1 } : { opacity: 1, transform: 'none' }
    node.animate([from, to], {
      duration: dur,
      delay,
      easing: EASE,
      fill: 'backwards',
    })
    return node
  }

  // ----- The example box -----
  const demoBox = () => $('.i-demo')
  function clearDemo() {
    for (const old of [...demoBox().children] as HTMLElement[]) {
      if (old.classList.contains('leaving')) continue
      old.classList.add('leaving')
      old.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 240,
        easing: EASE,
        fill: 'forwards',
      })
      window.setTimeout(() => old.remove(), 250)
    }
  }
  function showCard(kind: string, html: string, { fade = true } = {}) {
    clearDemo()
    const c = el(
      `<div class="i-x i-x-${kind}" data-kind="${kind}">${html}</div>`,
    )
    demoBox().appendChild(c)
    if (fade) enter(c, { y: 8, dur: 460 })
    return c
  }
  const show = (node: Element | undefined | null) => node?.classList.add('on')
  async function showEach(nodes: Element[], gap: number) {
    for (const n of nodes) {
      show(n)
      await bsleep(gap)
    }
  }
  const dim = (node: Element | undefined | null) => node?.classList.add('dim')

  // A calm pointer that lives inside one card.
  function pointerIn(card: HTMLElement) {
    const p = el(POINTER)
    card.appendChild(p)
    p.style.transform = `translate(${card.offsetWidth - 70}px, ${card.offsetHeight - 30}px)`
    p.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 300,
      fill: 'backwards',
    })
    return p
  }
  function pointerTo(
    p: HTMLElement,
    card: HTMLElement,
    target: Element,
    {
      at = 'center',
      ms = 600,
    }: { at?: 'start' | 'end' | 'center'; ms?: number } = {},
  ) {
    const cr = card.getBoundingClientRect()
    const r = target.getBoundingClientRect()
    const s = cr.width / card.offsetWidth || 1
    const x =
      ((at === 'start'
        ? r.left + 2
        : at === 'end'
          ? r.right - 2
          : r.left + r.width / 2) -
        cr.left) /
      s
    const y = (r.top + r.height / 2 - cr.top) / s
    const to = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    p.animate([{ transform: p.style.transform }, { transform: to }], {
      duration: reduce ? 1 : ms,
      easing: 'cubic-bezier(0.45, 0, 0.2, 1)',
    })
    p.style.transform = to
    return bsleep(ms + 40)
  }
  async function press(node: HTMLElement) {
    if (!reduce)
      node.animate([{ scale: 1 }, { scale: 0.95 }, { scale: 1 }], {
        duration: 220,
        easing: EASE,
      })
    await bsleep(180)
  }

  function docCard() {
    const day = ([label, text]: string[], i: number) =>
      `<li class="i-rv" data-d="${i}"><b>${esc(label)}</b><span class="i-dtext">${esc(text)}</span></li>`
    return `<div class="i-card-x i-doc">
      <header class="i-x-head i-rv">${av(brief.by, 26)}<b>${esc(brief.by)}</b><span class="i-x-tag">Brief</span></header>
      <h3 class="i-doc-t i-rv">${esc(brief.title)}</h3>
      <div class="i-doc-body">
        <ul class="i-days">${brief.days.map(day).join('')}</ul>
        <aside class="i-margin"><div class="i-cmt i-rv">${av('You', 22, 'you')}<div><b>You</b><p>${esc(brief.comment)}</p></div></div></aside>
      </div>
      <div class="i-qs">${brief.questions.map((q, qi) => `<div class="i-q i-rv" data-q="${qi}"><p>${esc(q.q)}</p><div class="i-chips">${q.options.map((o, oi) => `<span class="i-chip" data-o="${oi}">${esc(o)}</span>`).join('')}</div></div>`).join('')}</div>
      <footer class="i-doc-foot i-rv"><span class="i-doc-st">0 of 2 answered</span><span class="i-submit"><span class="a">Submit</span><span class="b">${ic('check', 14)}${esc(brief.submitted)}</span></span></footer>
    </div>`
  }

  // ---------- Beats ----------
  const BEATS: Record<Beat['id'], (b: Beat) => Promise<void>> = {
    async hello(b) {
      setLayout('title', 'center')
      clearDemo()
      clearHead()
      picto.show(PICTO.blank, { stagger: 0 })
      $('.i-sub').classList.remove('on')
      $('.i-end').classList.remove('on')
      const head = $('.i-open')
      $('h2', head).textContent = b.title
      $('.i-tag', head).textContent = b.line
      $('.i-sub').textContent = helloSub
      host.show(['.'], { stagger: 0, dur: 300 })
      await bsleep(600)
      host.show(combOnly, { ox: 1, oy: 1, stagger: 0, dur: 520 })
      await bsleep(900)
      showHead({ stagger: 110, dur: 420 })
      await bsleep(2000)
      head.classList.add('i-t1')
      await bsleep(1300)
      head.classList.add('i-t2')
      await bsleep(1300)
      $('.i-sub').classList.add('on')
      await bsleep(900)
      blink()
    },

    // A chat with the admin kip. The first ask switches this card to a darker theme.
    async admin(b) {
      setLayout('demo')
      clearDemo()
      await setHead(b)
      await afterLine()
      const reply = (a: { result: string }, i: number) => {
        if (i === 2)
          return `<div class="i-who">${a.result
            .split(' · ')
            .map((p) => {
              const [n, w] = p.split(': ')
              return `<div>${av(n, 22)}<b>${esc(n)}</b><span>${esc(w)}</span></div>`
            })
            .join('')}</div>`
        if (i === 1)
          return esc(a.result).replace(
            'Tax Helper',
            `<span class="i-inl">${av('Tax Helper', 20)}<b>Tax Helper</b></span>`,
          )
        return esc(a.result)
      }
      const c = showCard(
        'admin',
        `<div class="i-card-x i-chat light">
        <header class="i-x-head">${ledAvatar(28)}<b>Kip</b><span class="i-x-tag">admin kip</span></header>
        ${adminAsks
          .map(
            (a, i) => `<div class="i-pair">
          <div class="i-ask i-rv"><span>${esc(a.text)}</span></div>
          <div class="i-reply i-rv">${ledAvatar(26)}<div>${reply(a, i)}</div></div>
        </div>`,
          )
          .join('')}
      </div>`,
      )
      const card = $('.i-chat', c)
      const pairs = $$('.i-pair', c)
      for (const [i, pair] of pairs.entries()) {
        if (i > 0) dim(pairs[i - 1])
        await bsleep(i === 0 ? 350 : 400)
        show($('.i-ask', pair))
        await bsleep(600)
        show($('.i-reply', pair))
        if (i === 0) {
          await bsleep(300)
          card.classList.remove('light')
          await bsleep(600)
        } else await bsleep(600)
      }
    },

    async talk(b) {
      setLayout('demo')
      clearDemo()
      await setHead(b)
      await afterLine()
      const msg = (
        m: (typeof kipMessages)[number],
      ) => `<div class="i-card-x i-kmsg i-rv">
        ${av(m.from, 36)}
        <div><p class="i-route">${esc(m.from)} <span aria-hidden="true">→</span> ${esc(m.to)}</p><p class="i-kmsg-t">${esc(m.text)}</p></div>
      </div>`
      const c = showCard(
        'talk',
        `<div class="i-talk">${kipMessages.map(msg).join('')}</div>`,
        {
          fade: false,
        },
      )
      const [ask, answer] = $$('.i-kmsg', c)
      show(ask)
      await bsleep(1500)
      show(answer)
      await bsleep(500)
    },

    async brief(b) {
      setLayout('demo')
      clearDemo()
      await setHead(b)
      await afterLine()
      const c = showCard('doc', docCard())
      await showEach($$('.i-x-head, .i-doc-t', c), 220)
      await showEach($$('.i-days li', c), 150)
      await bsleep(200)
      await showEach($$('.i-q', c), 220)
      show($('.i-doc-foot', c))
      await bsleep(450)
      c.dataset.ready = '1'
    },

    // The same doc: tint Day 2, comment on it, pick an answer per question, then submit.
    async shape(b) {
      setLayout('demo')
      const old = demoBox().querySelector<HTMLElement>('.i-x-doc:not(.leaving)')
      const reuse = old?.dataset.ready === '1'
      await setHead(b)
      let c: HTMLElement
      if (reuse) {
        // Swap in a fresh copy of the finished brief, identical on screen, so this slide always starts clean.
        old!.remove()
        c = showCard('doc', docCard(), { fade: false })
      } else {
        clearDemo()
        await afterLine()
        c = showCard('doc', docCard())
      }
      c.classList.add('i-instant')
      $$('.i-rv:not(.i-cmt)', c).forEach(show)
      void c.offsetWidth
      c.classList.remove('i-instant')
      if (reuse) await afterLine()
      else await bsleep(500)
      const card = $('.i-doc', c)
      const line = $('.i-days li[data-d="1"] .i-dtext', c)
      const st = $('.i-doc-st', c)
      const p = pointerIn(card)
      await pointerTo(p, card, line, { at: 'start', ms: 650 })
      line.classList.add('tint')
      await pointerTo(p, card, line, { at: 'end', ms: 700 })
      await bsleep(200)
      show($('.i-cmt', c))
      st.textContent = '0 of 2 answered · 1 comment'
      await bsleep(900)
      for (const [qi, q] of brief.questions.entries()) {
        const chip = $(`.i-q[data-q="${qi}"] .i-chip[data-o="${q.pick}"]`, c)
        await pointerTo(p, card, chip, { ms: 550 })
        await press(chip)
        chip.classList.add('on')
        st.textContent = `${qi + 1} of 2 answered · 1 comment`
        await bsleep(200)
      }
      const submit = $('.i-submit', c)
      submit.classList.add('ready')
      await pointerTo(p, card, submit, { ms: 550 })
      await press(submit)
      submit.classList.add('sent')
      await bsleep(250)
      p.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 300,
        fill: 'forwards',
      })
      blink()
    },

    async tools(b) {
      setLayout('demo')
      clearDemo()
      await setHead(b)
      await afterLine()
      const c = showCard(
        'tools',
        `<div class="i-tiles">${tools
          .map(
            (t) => `<div class="i-card-x i-tile i-rv" data-name="${esc(t)}">
        <span class="i-tile-ic" style="background:${TOOL_HUE[t] || '#666'};color:${TOOL_INK[t] || '#fff'}">${esc(t[0])}</span>
        <b>${esc(t)}</b><span class="i-tile-st"><i></i><span>Connect</span></span>
      </div>`,
          )
          .join('')}</div>`,
        { fade: false },
      )
      const tiles = $$('.i-tile', c)
      await showEach(tiles, 50)
      await bsleep(500)
      for (const name of ['Notion', 'Todoist']) {
        const t = tiles.find((n) => n.dataset.name === name)!
        const st = $('.i-tile-st', t)
        st.className = 'i-tile-st busy'
        $('span', st).textContent = 'Connecting…'
        await bsleep(450)
        st.className = 'i-tile-st ok'
        $('span', st).textContent = 'Connected'
        await bsleep(150)
      }
      await bsleep(150)
      tiles.filter((t) => !t.querySelector('.i-tile-st.ok')).forEach(dim)
      await bsleep(500)
    },

    async away(b) {
      setLayout('demo')
      clearDemo()
      await setHead(b)
      await afterLine()
      const c = showCard(
        'away',
        `<div class="i-away">
        <div class="i-card-x i-rt i-rv">
          <span class="i-rt-ic">${ic('clock', 20)}</span>
          <div class="i-rt-txt"><b>Morning brief</b><span>Every day at 8:00</span></div>
          <span class="i-rt-next">Next run tomorrow 8:00</span>
        </div>
        <div class="i-note i-rv">
          <span class="i-note-app">${appIcon(38)}</span>
          <div class="i-note-body">
            <p class="i-note-top"><b>Kipster</b><time>8:00</time></p>
            <p class="i-note-title">${esc(morningBrief.title)} · Kip</p>
            <p class="i-note-text">${esc(morningBrief.text)}</p>
          </div>
        </div>
      </div>`,
        { fade: false },
      )
      show($('.i-rt', c))
      await bsleep(1300)
      dim($('.i-rt', c))
      show($('.i-note', c))
      await bsleep(1300)
    },

    async charge(b) {
      setLayout('demo')
      clearDemo()
      await setHead(b)
      await afterLine()
      const a = approval
      const c = showCard(
        'charge',
        `<div class="i-card-x i-ap">
        <p class="i-ap-eye">${av(a.kip, 24)}<span>${esc(a.kip)} · Approval requested</span></p>
        <h3>${esc(a.kip)} wants to send an email to Anna Weber</h3>
        <p class="i-ap-detail">${esc(a.detail)}</p>
        <div class="i-ap-act">
          <div class="i-ap-btns"><span class="i-btn pri">${esc(a.allow)}</span><span class="i-btn">Decline</span></div>
          <p class="i-ap-done">${ic('check', 16)}Approved. ${esc(a.kip)} sent the email.</p>
        </div>
      </div>`,
      )
      await bsleep(1000)
      dim($('.i-btn:not(.pri)', c))
      await bsleep(300)
      await press($('.i-btn.pri', c))
      $('.i-ap-act', c).classList.add('done')
      await bsleep(500)
    },

    async end(b) {
      setLayout('title', 'hide')
      clearDemo()
      $('.i-sub').classList.remove('on')
      const end = $('.i-end')
      end.classList.add('on')
      if (!endLed)
        endLed = new Led(
          $<HTMLCanvasElement>('canvas', end),
          15,
          13,
          18,
          reduce,
        )
      endLed.show(['.'], { stagger: 0, dur: 150 })
      await setHead(b)
      await bsleep(300)
      endLed.show(kipStanding, {
        ox: 1,
        oy: 1,
        origin: [9, 0],
        stagger: 55,
        dur: 340,
      })
      await bsleep(1300)
    },
  }

  void go(async () => {
    await sleep(300)
    if (!finished) startStory()
  })

  return () => {
    destroyed = true
    inStory = false
    run++
    beatId++
    cancel(true)
    document.removeEventListener('keydown', keyHandler)
    window.removeEventListener('resize', fitFrame)
    host.destroy()
    picto.destroy()
    endLed?.destroy()
    stopSound?.()
    root.remove()
  }
}
