import type { SetupProgress } from '../../platform/platform'
import { installText } from './content'

const dots = 30
const opening = 8000
const window_ = 15000

/** One step's latest progress with enough history to tell its download speed. */
export interface Tracked extends SetupProgress {
  since: number
  samples: { at: number; left: number }[]
}

export function track(
  before: Tracked | undefined,
  next: SetupProgress,
  at: number,
): Tracked {
  const kept = (before?.samples ?? []).filter((s) => at - s.at < window_)
  return {
    ...next,
    since: before?.since ?? at,
    samples: next.left === undefined ? [] : [...kept, { at, left: next.left }],
  }
}

/** The time left to download, once the speed is known. */
export function timeLeft({ samples, left, state }: Tracked) {
  const first = samples[0]
  const last = samples.at(-1)
  if (!first || !last || !left || state) return undefined
  const ms = last.at - first.at
  const bytes = first.left - last.left
  if (ms < 2000 || bytes <= 0) return undefined
  const minutes = (left / bytes) * (ms / 60000)
  return minutes < 1
    ? 'less than a minute left'
    : `about ${Math.round(minutes)} min left`
}

const megabytes = (bytes: number) => Math.round(bytes / 1e6)

/** The LED bar of a running step, with what it is doing and a kind word. */
export function InstallProgress({ progress }: { progress: Tracked }) {
  const { percent, done, total, stage, state, step, since, samples } = progress
  if (percent === undefined) return null
  const { doing, message } = installText.stages[stage] ?? { doing: '' }
  const start =
    step === 'backend' &&
    (samples.at(-1)?.at ?? Infinity) - since < opening &&
    !state
  const lit = Math.round((percent / 100) * dots)
  const line = state ? installText[state] : start ? installText.start : message
  return (
    <div className="ob-progress" aria-live="off">
      <div
        className="ob-dots"
        role="progressbar"
        aria-label={doing}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        {Array.from({ length: dots }, (_, i) => (
          <i key={i} className={i < lit ? 'on' : i === lit ? 'next' : ''} />
        ))}
        <span>{percent}%</span>
      </div>
      <div className="ob-progress-line">
        <span>{doing}</span>
        {done !== undefined && total !== undefined && total >= 1e6 && (
          <span>
            {megabytes(done)} of {megabytes(total)} MB
          </span>
        )}
      </div>
      {line && <p className="ob-progress-message">{line}</p>}
    </div>
  )
}
