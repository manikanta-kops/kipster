import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { KipHead } from '../../components/Kip'
import { backendURL } from '../../data/backend-connection'
import { TextClient } from '../../data/text'
import type {
  Platform,
  SetupProvider,
  SetupResult,
} from '../../platform/platform'
import { diskAccess, installText, looks } from './content'
import {
  InstallProgress,
  timeLeft,
  track,
  type Tracked,
} from './InstallProgress'
import { Intro } from './intro/Intro'

type Setup = NonNullable<Platform['setup']>

const obsidian = {
  '--ob-accent': looks.obsidian.accent,
  '--ob-on-accent': looks.obsidian.onAccent,
  '--ob-bg': looks.obsidian.dark,
} as CSSProperties

/** The black first-launch frame with the admin kip's head above the panel. */
export function Frame({ children }: { children: ReactNode }) {
  return (
    <main className="ob-root" style={obsidian} aria-label="Set up Kipster">
      <div className="ob-mark" aria-hidden="true">
        <KipHead />
      </div>
      <div className="ob-flow">{children}</div>
    </main>
  )
}

/**
 * First launch of the Mac app with no saved backend: the intro story, then a
 * choice between installing Kipster Backend here and connecting to another one.
 */
export function FirstLaunch({
  setup,
  connect,
}: {
  setup: Setup
  /** Saves the backend address; throws when it is not a valid address. */
  connect: (address: string) => void
}) {
  const [screen, setScreen] = useState<
    'intro' | 'choice' | 'install' | 'connect'
  >('intro')
  if (screen === 'intro') return <Intro onDone={() => setScreen('choice')} />
  return (
    <Frame>
      {screen === 'choice' && (
        <Choice
          back={() => setScreen('intro')}
          next={(pick) => setScreen(pick)}
        />
      )}
      {screen === 'connect' && (
        <Connect
          initial=""
          back={() => setScreen('choice')}
          connect={connect}
        />
      )}
      {screen === 'install' && (
        <Install
          setup={setup}
          back={() => setScreen('choice')}
          done={connect}
        />
      )}
    </Frame>
  )
}

function Choice({
  back,
  next,
}: {
  back: () => void
  next: (pick: 'install' | 'connect') => void
}) {
  const [pick, setPick] = useState<'install' | 'connect'>('install')
  const [explaining, setExplaining] = useState(false)
  const options = [
    {
      id: 'install' as const,
      title: 'Run Kipster on this Mac',
      text: 'Choose this if it’s your first time.',
    },
    {
      id: 'connect' as const,
      title: 'Connect to Kipster on another device',
      text: 'Kipster already runs on another computer and you want to use it here.',
    },
  ]
  return (
    <div className="ob-panel">
      <h1 id="ob-choice-title">How do you want to use Kipster?</h1>
      <div
        className="ob-options"
        role="radiogroup"
        aria-labelledby="ob-choice-title"
      >
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={option.id === pick}
            autoFocus={option.id === pick}
            className={`ob-opt ${option.id === pick ? 'on' : ''}`}
            onClick={() => setPick(option.id)}
          >
            <i className="ob-radio" />
            <span>
              <b>{option.title}</b>
              <span>{option.text}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="ob-actions">
        <button type="button" className="ob-ghost" onClick={back}>
          Back
        </button>
        <button
          type="button"
          className="ob-link"
          onClick={() => setExplaining(true)}
        >
          What is this?
        </button>
        <span className="ob-grow" />
        <button type="button" className="ob-primary" onClick={() => next(pick)}>
          Continue
        </button>
      </div>
      {explaining && <TwoParts close={() => setExplaining(false)} />}
    </div>
  )
}

function TwoParts({ close }: { close: () => void }) {
  const parts = [
    {
      name: 'Kipster Backend',
      text: 'Runs your kips and keeps your data. It lives on one computer.',
    },
    {
      name: 'Kipster app',
      text: 'How you talk to your kips. Install it on any computer and connect it to the backend.',
    },
  ]
  return (
    <div className="ob-modal-wrap">
      <div
        className="ob-modal ob-modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ob-parts-title"
      >
        <h2 id="ob-parts-title">Kipster has two parts</h2>
        <div className="ob-diagram" aria-hidden="true">
          <div className="ob-node">
            <span className="ob-device">This Mac</span>
            <span className="ob-box">{parts[0]!.name}</span>
            <span className="ob-box">{parts[1]!.name}</span>
          </div>
          <div className="ob-wire">
            <i />
          </div>
          <div className="ob-node">
            <span className="ob-device">Laptop</span>
            <span className="ob-box">{parts[1]!.name}</span>
          </div>
        </div>
        <div className="ob-parts">
          {parts.map((part) => (
            <div key={part.name}>
              <b>{part.name}</b>
              <p>{part.text}</p>
            </div>
          ))}
        </div>
        <p className="ob-small">
          Most people run both on one Mac. You can connect a laptop later.
        </p>
        <div className="ob-actions">
          <span className="ob-grow" />
          <button
            type="button"
            className="ob-primary"
            autoFocus
            onClick={close}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  )
}

/** Asks for a backend address and saves it once Kipster answers there. */
export function Connect({
  initial,
  initialError = '',
  note,
  back,
  backLabel = 'Back',
  connect,
}: {
  initial: string
  initialError?: string
  note?: string
  back?: () => void
  backLabel?: string
  connect: (address: string) => void
}) {
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState(initialError)
  const [checking, setChecking] = useState(false)
  async function submit() {
    setError('')
    let address: string
    try {
      address = backendURL(draft)
    } catch (failure) {
      return setError(
        failure instanceof Error
          ? failure.message
          : 'The backend address could not be read.',
      )
    }
    setChecking(true)
    try {
      await new TextClient(address).bootstrap(AbortSignal.timeout(10000))
    } catch {
      setChecking(false)
      return setError(
        `Kipster did not answer at ${address}. Check the address and that Kipster Backend is running there.`,
      )
    }
    setChecking(false)
    connect(address)
  }
  return (
    <form
      className="ob-panel"
      onSubmit={(event) => {
        event.preventDefault()
        if (!checking) void submit()
      }}
    >
      <h1>Connect to Kipster</h1>
      <p className="ob-lead">
        Enter the address of the computer that runs Kipster Backend.
      </p>
      <label className="ob-field">
        <span>Backend address</span>
        <input
          className="ob-input"
          type="url"
          required
          autoFocus
          value={draft}
          placeholder="https://studio.your-network.ts.net"
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          autoCapitalize="none"
        />
      </label>
      <p className="ob-small">
        Use its private HTTPS address. For this computer, use http://127.0.0.1
        with its port.
      </p>
      {note && <p className="ob-small">{note}</p>}
      {error && (
        <p className="ob-error" role="alert">
          {error}
        </p>
      )}
      <div className="ob-actions">
        {back && (
          <button type="button" className="ob-ghost" onClick={back}>
            {backLabel}
          </button>
        )}
        <span className="ob-grow" />
        <button
          type="submit"
          className="ob-primary"
          disabled={checking || !draft.trim()}
        >
          {checking ? 'Checking' : 'Connect'}
        </button>
      </div>
    </form>
  )
}

type RowId =
  'node' | 'installer' | 'ai' | 'brew' | 'database' | 'backend' | 'disk'
type RowState = 'idle' | 'work' | 'wait' | 'ok' | 'fail' | 'skip'
interface Row {
  state: RowState
  status: string
  error?: string
}

const rows: { id: RowId; title: string; detail?: string; working: string }[] = [
  { id: 'node', title: 'Node runtime', working: 'Downloading and verifying' },
  {
    id: 'installer',
    title: 'Kipster installer',
    working: 'Downloading and verifying',
  },
  {
    id: 'ai',
    title: 'Claude and Codex',
    working: 'Looking for Claude and Codex',
  },
  { id: 'brew', title: 'Homebrew', working: 'Looking for Homebrew' },
  {
    id: 'database',
    title: 'Database',
    detail: 'PostgreSQL 18 with pgvector',
    working: 'Checking PostgreSQL 18',
  },
  {
    id: 'backend',
    title: 'Kipster Backend',
    working: 'Getting ready',
  },
  { id: 'disk', title: diskAccess.title, working: 'Checking' },
]

const goals: Partial<Record<RowId, string>> = {
  database:
    'Homebrew’s postgresql@18 with pgvector runs, on any port, and accepts the kipster login saved in ~/.kipster/setup/database.json. Leave every other PostgreSQL on this Mac as it is.',
  backend:
    'Kipster Backend is installed in ~/.kipster/home and answers at http://127.0.0.1:43120/v1/bootstrap.',
}

const idle = Object.fromEntries(
  rows.map((row) => [row.id, { state: 'idle', status: 'Waiting' }]),
) as Record<RowId, Row>

/** Installs Kipster Backend on this Mac, one checked step at a time. */
function Install({
  setup,
  back,
  done,
}: {
  setup: Setup
  back: () => void
  done: (address: string) => void
}) {
  const [state, setState] = useState(idle)
  const [index, setIndex] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [providers, setProviders] = useState<SetupProvider[]>([])
  const [address, setAddress] = useState('')
  const [skipping, setSkipping] = useState(false)
  const [progress, setProgress] = useState<Partial<Record<RowId, Tracked>>>({})
  const [asking, setAsking] = useState(false)
  const check = useRef('')
  const current = rows[index]?.id
  const set = (id: RowId, row: Row) =>
    setState((all) => ({ ...all, [id]: row }))
  const again = () => setAttempt((n) => n + 1)

  useEffect(
    () =>
      setup.onProgress((next) => {
        if (next.step !== 'restart')
          setProgress((all) => ({
            ...all,
            [next.step]: track(all[next.step as RowId], next, Date.now()),
          }))
      }),
    [setup],
  )
  useEffect(() => () => void setup.access.close(), [setup])

  const restart = async () => {
    set('disk', { state: 'work', status: 'Restarting Kipster' })
    const result = await setup
      .run('fix', 'restart')
      .catch((failure): SetupResult => ({
        step: 'restart',
        ok: false,
        error: String(failure),
      }))
    if (result.ok) {
      set('disk', { state: 'ok', status: 'On' })
      setIndex(rows.length)
    } else
      set('disk', {
        state: 'wait',
        status: result.error ?? result.detail ?? 'Kipster did not restart',
      })
  }
  const turnOn = async () => {
    setSkipping(false)
    setAsking(true)
    set('disk', { state: 'wait', status: 'Waiting for you' })
    try {
      if (await setup.access.request(diskAccess.panel)) await restart()
    } catch (failure) {
      set('disk', { state: 'wait', status: String(failure) })
    }
    setAsking(false)
  }

  useEffect(() => {
    if (!current) return
    let live = true
    const title = rows[index]!
    const show = (row: Row) => live && set(current, row)
    const finish = (detail?: string) => {
      if (!live) return
      set(current, { state: 'ok', status: detail ?? 'Ready' })
      setIndex((n) => n + 1)
    }
    const problem = (result: SetupResult) =>
      result.error ?? result.detail ?? 'This step did not finish.'
    show({ state: 'work', status: title.working })
    setProgress((all) => ({ ...all, [current]: undefined }))
    void (async () => {
      if (current === 'disk') {
        // Access that was already on needs no restart: Core started with it.
        const granted = await setup.access.granted().catch(() => false)
        if (granted) return finish('On')
        return show({ state: 'wait', status: 'Waiting for you' })
      }
      if (current === 'node' || current === 'installer') {
        for (let tries = 0; ; tries++) {
          try {
            const command = await setup.prepare(current)
            if (command) check.current = command
            return finish('Ready')
          } catch (failure) {
            if (tries === 0) continue
            return show({
              state: 'fail',
              status: 'Failed twice',
              error: String(failure),
            })
          }
        }
      }
      let result = await setup
        .run('check', current)
        .catch((failure): SetupResult => ({
          step: current,
          ok: false,
          error: String(failure),
        }))
      if (!live) return
      if (result.providers) setProviders(result.providers)
      if (result.ok) {
        if (result.url) setAddress(result.url)
        return finish(result.detail)
      }
      if (result.needs === 'person')
        return show({ state: 'wait', status: result.detail ?? 'Needs you' })
      for (let tries = 0; tries < 2 && !result.ok; tries++) {
        if (tries) show({ state: 'work', status: 'Trying again' })
        result = await setup
          .run('fix', current)
          .catch((failure): SetupResult => ({
            step: current,
            ok: false,
            error: String(failure),
          }))
        if (!live) return
      }
      if (result.ok) {
        if (result.url) setAddress(result.url)
        return finish(result.detail)
      }
      show({ state: 'fail', status: 'Failed twice', error: problem(result) })
    })()
    return () => {
      live = false
    }
  }, [current, index, attempt, setup])

  // Coming back from Terminal or System Settings checks a waiting step again.
  const waiting = current !== undefined && state[current].state === 'wait'
  useEffect(() => {
    if (!waiting || current === 'disk') return
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [waiting, current])

  const busy = Object.values(state).some((row) => row.state === 'work')
  const finished = index >= rows.length
  const fixer = providers.find((p) => p.signedIn)

  const extra = (id: RowId): ReactNode => {
    const row = state[id]
    if (id === 'ai' && row.state === 'wait')
      return (
        <>
          <div className="ob-providers">
            {providers.map((provider) => (
              <div className="ob-prov" key={provider.id}>
                <i className={`ob-led ${provider.signedIn ? 'ok' : ''}`} />
                <b>{provider.name}</b>
                <span>
                  {provider.signedIn
                    ? 'Signed in'
                    : provider.installed
                      ? 'Installed, not signed in'
                      : 'Not installed'}
                </span>
                {provider.installed && !provider.signedIn && (
                  <button
                    type="button"
                    className="ob-mini"
                    onClick={() =>
                      void setup.terminal(
                        provider.id === 'claude-cli'
                          ? 'claude-login'
                          : 'codex-login',
                      )
                    }
                  >
                    Sign in
                  </button>
                )}
              </div>
            ))}
          </div>
          <p className="ob-small">
            {providers.some((p) => p.installed)
              ? 'At least one must work. You can sign in to the other later.'
              : 'Kipster works through Claude Code or Codex. Install one, sign in, then check again.'}
          </p>
          <div className="ob-row-actions">
            {!providers.some((p) => p.installed) && (
              <>
                <button
                  type="button"
                  className="ob-primary"
                  onClick={() => void setup.terminal('claude-install')}
                >
                  Install Claude Code
                </button>
                <button
                  type="button"
                  className="ob-ghost"
                  onClick={() => void setup.terminal('codex-install')}
                >
                  Install Codex
                </button>
              </>
            )}
            <button type="button" className="ob-ghost" onClick={again}>
              Check again
            </button>
          </div>
        </>
      )
    if (id === 'brew' && row.state === 'wait')
      return (
        <>
          <p className="ob-small">
            Kipster uses Homebrew to install its database. The installer asks
            for your Mac password in Terminal.
          </p>
          <div className="ob-row-actions">
            <button
              type="button"
              className="ob-primary"
              onClick={() => void setup.terminal('brew')}
            >
              Install Homebrew
            </button>
            <button type="button" className="ob-ghost" onClick={again}>
              Check again
            </button>
          </div>
        </>
      )
    if (id === 'disk' && row.state === 'wait')
      return (
        <>
          <p className="ob-small">
            {asking ? diskAccess.panel : diskAccess.text}
          </p>
          <div className="ob-row-actions">
            {!asking && (
              <button
                type="button"
                className="ob-primary"
                onClick={() => void turnOn()}
              >
                {diskAccess.turnOn}
              </button>
            )}
            <button
              type="button"
              className="ob-ghost"
              onClick={() => {
                void setup.access.close()
                setSkipping(true)
              }}
            >
              {diskAccess.notNow}
            </button>
          </div>
        </>
      )
    if (id === 'disk' && row.state === 'ok')
      return <p className="ob-small">{diskAccess.done}</p>
    if (row.state === 'work' && progress[id])
      return <InstallProgress progress={progress[id]} />
    if (id === 'backend' && row.state === 'ok' && progress.backend)
      return <p className="ob-small">{installText.done}</p>
    if (row.state === 'fail') {
      const prompt = [
        `I’m setting up Kipster on this Mac. The ${rows.find((r) => r.id === id)!.title} step failed twice.`,
        `Error: ${row.error}`,
        goals[id] && `Goal: ${goals[id]}`,
        check.current &&
          `Check that must pass: ${check.current.replace('STEP', id)}`,
        'Rules: stay in ~/.kipster and Kipster’s own database, don’t use sudo, never delete data and don’t change other apps.',
      ]
        .filter(Boolean)
        .join('\n')
      return (
        <div className="ob-fail">
          <code>{row.error}</code>
          <p>This step needs a hand.</p>
          <div className="ob-row-actions">
            {fixer && goals[id] && (
              <button
                type="button"
                className="ob-primary"
                onClick={() =>
                  void setup.terminal(
                    fixer.id === 'claude-cli' ? 'claude-fix' : 'codex-fix',
                    prompt,
                  )
                }
              >
                Fix with {fixer.name}
              </button>
            )}
            {goals[id] && <CopyButton text={prompt} />}
            <span className="ob-grow" />
            <button type="button" className="ob-ghost" onClick={again}>
              Check again
            </button>
          </div>
        </div>
      )
    }
    return null
  }

  const status = (id: RowId) => {
    const row = state[id]
    const step = progress[id]
    if (row.state !== 'work' || !step) return row.status
    if (step.percent === undefined)
      return installText.stages[step.stage]?.doing ?? row.status
    return timeLeft(step) ?? ''
  }

  return (
    <div className="ob-panel ob-wide">
      <h1>Setting up Kipster on this Mac</h1>
      <p className="ob-lead">
        This takes a few minutes. You can leave it running.
      </p>
      <div className="ob-checklist" aria-live="polite">
        {rows.map((row) => (
          <div className="ob-row" data-state={state[row.id].state} key={row.id}>
            <i className={`ob-led ${state[row.id].state}`} />
            <div className="ob-row-main">
              <div className="ob-row-title">
                <b>{row.title}</b>
                {row.detail && <small>{row.detail}</small>}
                <span className="ob-row-status">{status(row.id)}</span>
              </div>
              {extra(row.id)}
            </div>
          </div>
        ))}
      </div>
      <div className="ob-actions">
        <button
          type="button"
          className="ob-ghost"
          disabled={busy}
          onClick={back}
        >
          Back
        </button>
        {finished && (
          <span className="ob-install-done">
            <i className="ob-led ok" />
            Kipster is installed.
          </span>
        )}
        <span className="ob-grow" />
        <button
          type="button"
          className="ob-primary"
          disabled={!finished || !address}
          onClick={() => done(address)}
        >
          Continue
        </button>
      </div>
      {skipping && (
        <div className="ob-modal-wrap">
          <div
            className="ob-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ob-skip-title"
          >
            <h2 id="ob-skip-title">{diskAccess.skip.title}</h2>
            <p className="ob-lead">{diskAccess.skip.text}</p>
            <div className="ob-actions">
              <button
                type="button"
                className="ob-ghost"
                disabled={asking}
                onClick={() => void turnOn()}
              >
                {diskAccess.turnOn}
              </button>
              <span className="ob-grow" />
              <button
                type="button"
                className="ob-primary"
                autoFocus
                onClick={() => {
                  setSkipping(false)
                  set('disk', { state: 'skip', status: 'Skipped' })
                  setIndex(rows.length)
                }}
              >
                {diskAccess.skip.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="ob-link"
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1600)
        })
      }
    >
      {copied ? 'Copied' : 'Copy prompt'}
    </button>
  )
}
