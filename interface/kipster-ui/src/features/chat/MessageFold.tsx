import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { Markdown } from './Markdown'
import { contentScrollEnd } from './use-scroll-history'

const shownLines = 6
/** A message that would hide fewer lines than this stays whole. */
const leastHidden = 2

type Opening = {
  /** The last message's position when the person opened the thread. */
  position: number
  /** Runs that were answering then; their messages never fold during this visit. */
  activeRuns: ReadonlySet<string>
}
const FoldContext = createContext<{
  opening: Opening
  /** Parts the person opened with Show more, kept until they leave the thread. */
  opened: Set<string>
} | null>(null)

/** One visit to a thread. What was there when it loaded may fold; a kip's later messages never do. */
export function FoldScope({
  ready,
  children,
  ...now
}: Opening & { ready: boolean; children: ReactNode }) {
  const [first, setFirst] = useState<Opening | null>(null)
  const [opened] = useState(() => new Set<string>())
  if (ready && !first) setFirst(now)
  return (
    <FoldContext.Provider value={{ opening: first ?? now, opened }}>
      {children}
    </FoldContext.Provider>
  )
}

export type Fold = {
  id: string
  own: boolean
  position: number
  runId?: string
  draft: boolean
  /** The thread's last message. */
  last: boolean
}

function useFolds(fold: Fold | undefined) {
  const scope = useContext(FoldContext)
  if (!scope || !fold || fold.draft || fold.last) return false
  if (fold.own) return true
  const { position, activeRuns } = scope.opening
  return fold.position < position && !(fold.runId && activeRuns.has(fold.runId))
}

const lineHeight = (element: Element) =>
  parseFloat(getComputedStyle(element).lineHeight)

/**
 * The height of the first lines, or null when folding would hide too little. Only layout sizes count,
 * because the arriving pane is still turning in perspective.
 */
function foldedHeight(element: HTMLElement) {
  const line = lineHeight(element)
  let height = shownLines * line
  if (element.offsetHeight - height < leastHidden * line - 2) return null
  // End on a whole line of the paragraph that crosses the limit.
  for (const block of element.querySelectorAll<HTMLElement>(
    'p, li, h1, h2, h3, h4, h5, h6',
  )) {
    const top = block.offsetTop - element.offsetTop
    if (top < line || top >= height || top + block.offsetHeight <= height)
      continue
    const own = lineHeight(block)
    height = top + Math.floor((height - top) / own) * own
  }
  return Math.round(height)
}

export function FoldedText({
  text,
  streaming,
  fold,
  part,
}: {
  text: string
  streaming: boolean
  fold: Fold | undefined
  part: number
}) {
  const scope = useContext(FoldContext)
  const folds = useFolds(fold)
  const key = `${fold?.id}:${part}`
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [height, setHeight] = useState<number | null>(null)
  const [open, setOpen] = useState(() => scope?.opened.has(key) ?? false)
  const [settled, setSettled] = useState(folds)
  const own = !!fold?.own

  useLayoutEffect(() => {
    const content = box.current?.firstElementChild as HTMLElement | null
    if (!folds || !content) return
    const measure = () => setHeight(foldedHeight(content))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content)
    return () => observer.disconnect()
  }, [folds, text])

  // A message already on screen folds only once nothing the person points at, selects or focuses would move.
  useEffect(() => {
    if (!folds || settled) return
    const element = box.current
    const scroll = element?.closest('.thread-scroll')
    if (!element || !scroll) return
    const attempt = () => {
      const selection = window.getSelection()
      if (
        own &&
        ((matchMedia('(hover: hover)').matches && scroll.matches(':hover')) ||
          element.contains(document.activeElement) ||
          (selection &&
            !selection.isCollapsed &&
            selection.containsNode(element, true)))
      )
        return
      const top = scroll.scrollTop
      const before = scroll.scrollHeight
      const history = element.closest('.history-window') ?? scroll
      const keep =
        top > contentScrollEnd(scroll, history) - 80 ||
        element.getBoundingClientRect().top < scroll.getBoundingClientRect().top
      flushSync(() => setSettled(true))
      if (keep) scroll.scrollTop = top - (before - scroll.scrollHeight)
    }
    const timer = setTimeout(attempt)
    scroll.addEventListener('pointerleave', attempt)
    document.addEventListener('selectionchange', attempt)
    element.addEventListener('focusout', attempt)
    return () => {
      clearTimeout(timer)
      scroll.removeEventListener('pointerleave', attempt)
      document.removeEventListener('selectionchange', attempt)
      element.removeEventListener('focusout', attempt)
    }
  }, [folds, settled, own])

  const foldable = folds && settled && height !== null
  const folded = foldable && !open
  function choose(next: boolean) {
    if (next) scope?.opened.add(key)
    else scope?.opened.delete(key)
    const scroll = box.current?.closest('.thread-scroll')
    const before = button.current?.getBoundingClientRect().top ?? 0
    flushSync(() => setOpen(next))
    // Show less keeps the button where the person pressed it.
    const after = button.current?.getBoundingClientRect().top ?? before
    if (!next && scroll) scroll.scrollTop += after - before
  }
  // A link reached with Tab inside the hidden lines shows them.
  const reveal = (event: FocusEvent) => {
    const bottom = box.current?.getBoundingClientRect().bottom ?? Infinity
    if (folded && event.target.getBoundingClientRect().bottom > bottom)
      choose(true)
  }
  const content = <Markdown text={text} streaming={streaming} />
  if (!fold) return content
  return (
    <>
      <div
        ref={box}
        id={id}
        className={folded ? 'message-fold folded' : 'message-fold'}
        style={folded ? { maxHeight: height } : undefined}
        onFocus={reveal}
      >
        {content}
      </div>
      {foldable && (
        <button
          ref={button}
          type="button"
          className="message-more"
          aria-expanded={!folded}
          aria-controls={id}
          onClick={() => choose(folded)}
        >
          {folded ? 'Show more' : 'Show less'}
        </button>
      )}
    </>
  )
}
