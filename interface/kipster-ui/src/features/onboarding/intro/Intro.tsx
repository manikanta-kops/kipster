import { useEffect, useRef } from 'react'
import { playIntro } from './story'

/** The first-launch story on a black screen. Calls `onDone` once when the person finishes or skips it. */
export function Intro({ onDone }: { onDone: () => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])
  useEffect(() => {
    let called = false
    return playIntro(stage.current!, () => {
      if (called) return
      called = true
      done.current()
    })
  }, [])
  return <div ref={stage} className="ob-intro-stage" />
}
