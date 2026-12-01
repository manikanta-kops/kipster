import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  isDarkOnly,
  palettes,
  type Appearance,
  type PaletteId,
  type ThemeMode,
} from '../../app/appearance'
import {
  CoreSettingsClient,
  type PermissionMode,
} from '../../data/core-settings'
import { InterfacePreferencesContext } from '../../data/interface-preferences'
import {
  createPluginsClient,
  pluginErrorText,
  pluginProblem,
  signInPollMs,
  signInReturnAddress,
} from '../../data/plugins'
import { PlatformContext } from '../../platform/context'
import { KipHead } from '../../components/Kip'
import { permissionAskedKey } from '../notifications/settings'
import { ModelStep, saveModel, type ModelChoice } from './ModelStep'
import {
  adminSuggestions,
  appearanceChoices,
  freedomChoices,
  looks,
  orgExamples,
  setupPlugins,
  starterHues,
  steps,
} from './content'

const timeout = () => AbortSignal.timeout(15000)

/** Shows onboarding until Core records it as finished, then the workspace. */
export function FirstRun({
  endpoint,
  appearance,
  children,
}: {
  endpoint: string
  appearance: Appearance
  /** Renders the workspace; `finished` is true right after onboarding ends. */
  children: (finished: boolean) => ReactNode
}) {
  const [state, setState] = useState<
    'checking' | 'onboarding' | 'finished' | 'done'
  >('checking')
  useEffect(() => {
    const abort = new AbortController()
    const client = new CoreSettingsClient(endpoint)
    let retry = 0
    const read = () =>
      client
        .onboarding(abort.signal)
        .then((completed) => setState(completed ? 'done' : 'onboarding'))
        .catch(() => {
          if (abort.signal.aborted) return
          // The workspace reports an unreachable Core itself; setup still opens once Core answers.
          setState('done')
          retry = window.setTimeout(() => void read(), 1500)
        })
    void read()
    return () => {
      abort.abort()
      window.clearTimeout(retry)
    }
  }, [endpoint])
  if (state === 'checking')
    return (
      <main className="workspace-state" aria-busy="true">
        <div className="state-card mat thick lifted">
          <h1>Connecting to Kipster</h1>
          <p>Looking for Kipster on this computer…</p>
        </div>
      </main>
    )
  if (state === 'onboarding')
    return (
      <Onboarding
        endpoint={endpoint}
        appearance={appearance}
        onDone={() => setState('finished')}
      />
    )
  return children(state === 'finished')
}

type Starter = { key: string; name: string; description: string }
type Tool = { id: string; name: string }
type ToolState =
  | { step: 'idle' }
  | { step: 'connecting' }
  | { step: 'connected' }
  | { step: 'failed'; text: string }

interface Setup {
  name: string
  palette: PaletteId
  mode: ThemeMode
  admin: string
  adminId: string
  org: string
  orgId: string
  model: ModelChoice | null
  /** Whether the model step has models to pick from; null until it knows. */
  modelOffered: boolean | null
  starters: Starter[]
  picked: string[]
  created: string[]
  tools: Tool[]
  permission: PermissionMode
}

function Onboarding({
  endpoint,
  appearance,
  onDone,
}: {
  endpoint: string
  appearance: Appearance
  onDone: () => void
}) {
  const client = useMemo(() => new CoreSettingsClient(endpoint), [endpoint])
  const preferences = useContext(InterfacePreferencesContext)
  const [setup, setSetup] = useState<Setup | null>(null)
  const [loadError, setLoadError] = useState('')
  const [index, setIndex] = useState(0)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const abort = new AbortController()
    const signal = abort.signal
    const plugins = createPluginsClient(endpoint)
    void (async () => {
      try {
        const [person, directory, starters, permissions, catalog] =
          await Promise.all([
            client.person(signal),
            client.directory(signal),
            client.starters(signal),
            client.permissions(signal),
            plugins
              .listPlugins({ signal })
              .then((list) => list.plugins)
              .catch(() => []),
            preferences?.load({}, signal),
          ])
        const admin = directory.agents.find(
          (agent) => agent.admin && agent.lifecycle === 'active',
        )
        const org = directory.organizations.find(
          (organization) => organization.lifecycle === 'active',
        )
        if (!admin || !org)
          throw new Error('Kipster has no admin kip or organization yet.')
        const members = new Set(
          directory.memberships
            .filter((m) => m.organizationId === org.id)
            .map((m) => m.agentId),
        )
        const existing = new Set(
          directory.agents
            .filter((agent) => members.has(agent.id))
            .map((agent) => agent.name),
        )
        const tools = setupPlugins.flatMap((id) => {
          const plugin = catalog.find((p) => p.id === id)
          return plugin && plugin.available && !plugin.needsAddress
            ? [{ id: plugin.id, name: plugin.name }]
            : []
        })
        const saved = preferences?.value
        setSetup({
          name: person === 'Owner' ? '' : person,
          palette:
            palettes.find((p) => p.id === saved?.palette)?.id ?? 'obsidian',
          mode:
            saved?.theme === 'light' || saved?.theme === 'system'
              ? saved.theme
              : 'dark',
          admin: admin.name,
          adminId: admin.id,
          org: org.name,
          orgId: org.id,
          model: null,
          modelOffered: null,
          starters,
          picked: [],
          created: starters
            .filter((s) => existing.has(s.name))
            .map((s) => s.key),
          tools,
          permission:
            permissions.mode === 'fullAccess' ||
            permissions.mode === 'supervised'
              ? permissions.mode
              : 'auto',
        })
      } catch (error) {
        if (!signal.aborted)
          setLoadError(
            error instanceof Error ? error.message : 'Kipster is unavailable.',
          )
      }
    })()
    return () => abort.abort()
  }, [client, endpoint, preferences, attempt])

  const look = looks[setup?.palette ?? 'obsidian']
  const light =
    setup !== null &&
    !isDarkOnly(setup.palette) &&
    (setup.mode === 'light' ||
      (setup.mode === 'system' &&
        window.matchMedia?.('(prefers-color-scheme: light)').matches))
  const style = {
    '--ob-accent': light ? look.lightAccent : look.accent,
    '--ob-on-accent': light ? '#ffffff' : look.onAccent,
    '--ob-bg': light ? look.light : look.dark,
  } as CSSProperties

  let body: ReactNode
  if (loadError)
    body = (
      <div className="ob-panel" role="alert">
        <h1>Setup could not start</h1>
        <p className="ob-lead">{loadError}</p>
        <div className="ob-actions">
          <span className="ob-grow" />
          <button
            className="ob-primary"
            onClick={() => {
              setLoadError('')
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </button>
        </div>
      </div>
    )
  else if (!setup) body = <div className="ob-panel" aria-busy="true" />
  else
    body = (
      <Step
        key={steps[index]!.id}
        index={index}
        setup={setup}
        change={(next) => setSetup((current) => ({ ...current!, ...next }))}
        client={client}
        endpoint={endpoint}
        appearance={appearance}
        back={index > 0 ? () => setIndex(index - 1) : undefined}
        next={() => (index + 1 < steps.length ? setIndex(index + 1) : onDone())}
      />
    )

  return (
    <main
      className={`ob-root ${light ? 'ob-light' : ''}`}
      style={style}
      aria-label="Set up Kipster"
    >
      <div className="ob-mark" aria-hidden="true">
        <KipHead />
      </div>
      <div className="ob-flow">{body}</div>
    </main>
  )
}

const fill = (text: string, setup: Setup) =>
  text.replaceAll('{admin}', setup.admin || 'your admin kip')

function Step({
  index,
  setup,
  change,
  client,
  endpoint,
  appearance,
  back,
  next,
}: {
  index: number
  setup: Setup
  change: (next: Partial<Setup>) => void
  client: CoreSettingsClient
  endpoint: string
  appearance: Appearance
  back?: () => void
  next: () => void
}) {
  const step = steps[index]!
  const platform = useContext(PlatformContext)
  const preferences = useContext(InterfacePreferencesContext)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const first = useRef<HTMLElement | null>(null)
  useEffect(() => {
    first.current?.focus({ preventScroll: true })
  }, [])

  async function save(action: () => Promise<unknown>) {
    setSaving(true)
    setError('')
    try {
      await action()
      next()
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message
          ? failure.message
          : 'Kipster could not save this. Try again.',
      )
      setSaving(false)
    }
  }

  let content: ReactNode
  let ready = true
  let why = ''
  let primary: string | null = 'Continue'
  let submit: () => void = next

  switch (step.id) {
    case 'name': {
      const name = setup.name.trim()
      ready = Boolean(name)
      why = 'Enter your name to continue'
      submit = () => void save(() => client.savePerson(name, timeout()))
      content = (
        <label className="ob-field">
          <span>Your name</span>
          <input
            ref={(node) => {
              first.current = node
            }}
            className="ob-input big"
            placeholder="Your name"
            value={setup.name}
            maxLength={120}
            spellCheck={false}
            autoComplete="given-name"
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
      )
      break
    }
    case 'theme': {
      const darkOnly = isDarkOnly(setup.palette)
      submit = () => {
        appearance.setPalette(setup.palette)
        appearance.setMode(setup.mode)
        next()
      }
      content = (
        <>
          <div className="ob-palettes" role="radiogroup" aria-label="Palette">
            {palettes.map((palette) => (
              <button
                key={palette.id}
                type="button"
                role="radio"
                aria-checked={palette.id === setup.palette}
                ref={(node) => {
                  if (palette.id === setup.palette) first.current = node
                }}
                className={`ob-pal ${palette.id === setup.palette ? 'on' : ''}`}
                onClick={() => change({ palette: palette.id })}
              >
                <span
                  className="ob-swatch"
                  style={{
                    background: `linear-gradient(135deg, ${looks[palette.id].tones.join(', ')})`,
                  }}
                />
                <b>{palette.name}</b>
              </button>
            ))}
          </div>
          <div className="ob-seg" role="radiogroup" aria-label="Appearance">
            {appearanceChoices.map((choice) => (
              <button
                key={choice.mode}
                type="button"
                role="radio"
                aria-checked={!darkOnly && choice.mode === setup.mode}
                disabled={darkOnly}
                className={
                  (
                    darkOnly
                      ? choice.mode === 'dark'
                      : choice.mode === setup.mode
                  )
                    ? 'on'
                    : ''
                }
                onClick={() => change({ mode: choice.mode })}
              >
                {choice.label}
              </button>
            ))}
          </div>
          {darkOnly && <p className="ob-small">Obsidian is always dark.</p>}
        </>
      )
      break
    }
    case 'admin': {
      const name = setup.admin.trim()
      ready = Boolean(name)
      why = 'Give your admin kip a name'
      submit = () =>
        void save(() => client.renameAgent(setup.adminId, name, timeout()))
      content = (
        <>
          <label className="ob-field">
            <span>Give it a name</span>
            <input
              ref={(node) => {
                first.current = node
              }}
              className="ob-input"
              value={setup.admin}
              maxLength={80}
              spellCheck={false}
              onChange={(event) => change({ admin: event.target.value })}
            />
          </label>
          <div className="ob-chips" aria-label="Suggestions">
            {adminSuggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                aria-pressed={suggestion === name}
                className={`ob-chip ${suggestion === name ? 'on' : ''}`}
                onClick={() => change({ admin: suggestion })}
              >
                {suggestion}
              </button>
            ))}
          </div>
        </>
      )
      break
    }
    case 'org': {
      const name = setup.org.trim()
      ready = Boolean(name)
      why = 'Name your organization to continue'
      submit = () =>
        void save(() => client.renameOrganization(setup.orgId, name, timeout()))
      content = (
        <>
          <label className="ob-field">
            <span>Organization name</span>
            <input
              ref={(node) => {
                first.current = node
              }}
              className="ob-input"
              value={setup.org}
              maxLength={80}
              spellCheck={false}
              onChange={(event) => change({ org: event.target.value })}
            />
          </label>
          <div className="ob-examples">
            <span>For example</span>
            {orgExamples.map((example) => (
              <em key={example}>{example}</em>
            ))}
          </div>
        </>
      )
      break
    }
    case 'model': {
      const { model } = setup
      ready = model !== null || setup.modelOffered === false
      why = setup.modelOffered ? 'Pick a model to continue' : ''
      submit = () =>
        model
          ? void save(() =>
              saveModel(client, setup.adminId, setup.orgId, model, timeout()),
            )
          : next()
      content = (
        <ModelStep
          client={client}
          adminId={setup.adminId}
          model={setup.model}
          change={change}
        />
      )
      break
    }
    case 'starters': {
      const adding = setup.picked.filter((key) => !setup.created.includes(key))
      primary = adding.length ? 'Continue' : 'Skip for now'
      if (setup.created.length && !adding.length) primary = 'Continue'
      submit = () =>
        adding.length
          ? void save(async () => {
              await client.createStarters(setup.orgId, adding, timeout())
              change({ created: [...setup.created, ...adding] })
            })
          : next()
      content = (
        <div className="ob-starters">
          {setup.starters.map((starter, i) => {
            const created = setup.created.includes(starter.key)
            const on = created || setup.picked.includes(starter.key)
            return (
              <button
                key={starter.key}
                type="button"
                aria-pressed={on}
                disabled={created}
                ref={(node) => {
                  if (i === 0) first.current = node
                }}
                className={`ob-starter ${on ? 'on' : ''}`}
                onClick={() =>
                  change({
                    picked: on
                      ? setup.picked.filter((key) => key !== starter.key)
                      : [...setup.picked, starter.key],
                  })
                }
              >
                <span
                  className="ob-avatar"
                  style={{
                    color: `var(--hue-${starterHues[starter.key] ?? 'iris'})`,
                  }}
                  aria-hidden="true"
                >
                  {starter.name[0]}
                </span>
                <span>
                  <b>{starter.name}</b>
                  <span>{created ? 'Added' : starter.description}</span>
                </span>
                <i className="ob-check" aria-hidden="true" />
              </button>
            )
          })}
        </div>
      )
      break
    }
    case 'tools':
      primary = 'Continue'
      content = (
        <Tools
          endpoint={endpoint}
          tools={setup.tools}
          focus={(node) => {
            first.current = node
          }}
        />
      )
      break
    case 'freedom':
      submit = () =>
        void save(() =>
          client.savePermissions({ mode: setup.permission }, timeout()),
        )
      content = (
        <Freedom
          mode={setup.permission}
          choose={(permission) => change({ permission })}
          focus={(node) => {
            first.current = node
          }}
        />
      )
      break
    case 'notify':
      primary = null
      content = (
        <Notify
          focus={(node) => {
            first.current = node
          }}
          finish={(on) =>
            void save(async () => {
              platform?.preferences.set(permissionAskedKey, 'yes')
              await preferences?.save({ desktopNotifications: on })
              await client.completeOnboarding(timeout())
            })
          }
        />
      )
      break
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (ready && !saving && primary) submit()
  }

  return (
    <form className="ob-panel" onSubmit={onSubmit} noValidate>
      <div className="ob-steps">
        {steps.map((s, i) => (
          <i
            key={s.id}
            className={i < index ? 'done' : i === index ? 'on' : ''}
          />
        ))}
        <span>
          Step {index + 1} of {steps.length}
        </span>
      </div>
      <h1>{fill(step.title, setup)}</h1>
      {step.lead && <p className="ob-lead">{fill(step.lead, setup)}</p>}
      <div className="ob-body">{content}</div>
      {error && (
        <p className="ob-error" role="alert">
          {error}
        </p>
      )}
      <div className="ob-actions">
        {back && (
          <button
            type="button"
            className="ob-ghost"
            onClick={back}
            disabled={saving}
          >
            Back
          </button>
        )}
        <span className="ob-grow" />
        {primary && !ready && why && <span className="ob-why">{why}</span>}
        {primary && (
          <button
            type="submit"
            className="ob-primary"
            disabled={!ready || saving}
          >
            {primary}
          </button>
        )}
      </div>
    </form>
  )
}

function Freedom({
  mode,
  choose,
  focus,
}: {
  mode: PermissionMode
  choose: (mode: PermissionMode) => void
  focus: (node: HTMLElement | null) => void
}) {
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <div className="ob-options" role="radiogroup" aria-label="Freedom">
        {freedomChoices.map((choice) => (
          <button
            key={choice.mode}
            type="button"
            role="radio"
            aria-checked={choice.mode === mode}
            ref={(node) => {
              if (choice.mode === mode) focus(node)
            }}
            className={`ob-opt ${choice.mode === mode ? 'on' : ''}`}
            onClick={() =>
              choice.mode === 'fullAccess' && mode !== 'fullAccess'
                ? setConfirming(true)
                : choose(choice.mode)
            }
          >
            <i className="ob-radio" />
            <span>
              <b>
                {choice.name}
                {choice.recommended && <em className="ob-rec">Recommended</em>}
              </b>
              <span>{choice.text}</span>
            </span>
          </button>
        ))}
      </div>
      {confirming && (
        <div className="ob-modal-wrap">
          <div
            className="ob-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ob-full-title"
          >
            <h2 id="ob-full-title">Turn on Full access?</h2>
            <p className="ob-lead">
              Kips won’t ask before anything, including messages sent in your
              name.
            </p>
            <div className="ob-actions">
              <button
                type="button"
                className="ob-ghost"
                onClick={() => setConfirming(false)}
              >
                Cancel
              </button>
              <span className="ob-grow" />
              <button
                type="button"
                className="ob-primary ob-danger"
                autoFocus
                onClick={() => {
                  choose('fullAccess')
                  setConfirming(false)
                }}
              >
                Turn on
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function Tools({
  endpoint,
  tools,
  focus,
}: {
  endpoint: string
  tools: Tool[]
  focus: (node: HTMLElement | null) => void
}) {
  const platform = useContext(PlatformContext)
  const plugins = useMemo(() => createPluginsClient(endpoint), [endpoint])
  const returnAddress = signInReturnAddress(endpoint)
  const [states, setStates] = useState<Record<string, ToolState>>({})
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  const set = (id: string, state: ToolState) =>
    alive.current && setStates((all) => ({ ...all, [id]: state }))

  async function connect(id: string) {
    if (!returnAddress) return
    set(id, { step: 'connecting' })
    try {
      const start = await plugins.startPluginSignIn(
        id,
        { returnAddress },
        { signal: timeout() },
      )
      if (start.status !== 'redirect' || !('authorizationUrl' in start))
        return set(id, { step: 'failed', text: pluginProblem('failed') })
      if (platform?.openExternal)
        await platform.openExternal(start.authorizationUrl)
      else window.open(start.authorizationUrl, '_blank', 'noopener')
      while (alive.current && Date.now() < Date.parse(start.expiresAt)) {
        await new Promise((resolve) => setTimeout(resolve, signInPollMs))
        const status = await plugins
          .getPluginSignIn(start.id, { signal: timeout() })
          .catch(() => null)
        if (status?.status === 'completed')
          return set(id, { step: 'connected' })
        if (status?.status === 'failed' && 'code' in status)
          return set(id, { step: 'failed', text: pluginProblem(status.code) })
      }
      set(id, { step: 'failed', text: pluginProblem('expired') })
    } catch (error) {
      set(id, { step: 'failed', text: pluginErrorText(error) })
    }
  }

  if (!tools.length)
    return (
      <p className="ob-small">
        Plugins are not available right now. You can connect them later in
        Settings → Plugins.
      </p>
    )
  const failure = Object.values(states).find((s) => s.step === 'failed')
  return (
    <>
      <div className="ob-plugins">
        {tools.map((tool, i) => {
          const state = states[tool.id] ?? { step: 'idle' }
          return (
            <div
              key={tool.id}
              className={`ob-plugin ${state.step === 'connected' ? 'on' : ''}`}
            >
              <span className="ob-mono" aria-hidden="true">
                {tool.name[0]}
              </span>
              <b>{tool.name}</b>
              <button
                type="button"
                className="ob-mini"
                ref={(node) => {
                  if (i === 0) focus(node)
                }}
                aria-label={`Connect ${tool.name}`}
                disabled={
                  !returnAddress ||
                  state.step === 'connecting' ||
                  state.step === 'connected'
                }
                onClick={() => void connect(tool.id)}
              >
                {state.step === 'connecting'
                  ? 'Waiting'
                  : state.step === 'connected'
                    ? 'Connected'
                    : 'Connect'}
              </button>
            </div>
          )
        })}
      </div>
      {failure?.step === 'failed' && (
        <p className="ob-error" role="alert">
          {failure.text}
        </p>
      )}
      <p className="ob-small">
        {returnAddress
          ? 'More in Settings → Plugins.'
          : 'Connect plugins from the computer running Kipster, in Settings → Plugins.'}
      </p>
    </>
  )
}

function Notify({
  finish,
  focus,
}: {
  finish: (on: boolean) => void
  focus: (node: HTMLElement | null) => void
}) {
  const platform = useContext(PlatformContext)
  const [denied, setDenied] = useState(false)
  async function allow() {
    const ask = platform?.notifications.requestPermission
    const result = ask ? await ask().catch(() => 'denied' as const) : 'granted'
    if (result === 'granted') return finish(true)
    setDenied(true)
  }
  return (
    <>
      <div className="ob-checkins">
        <div>
          <b>8:00</b>
          <span>Morning check-in</span>
        </div>
        <div>
          <b>18:00</b>
          <span>Evening wrap-up</span>
        </div>
      </div>
      <div className="ob-choose">
        <button
          type="button"
          className="ob-allow"
          ref={focus}
          onClick={() => void allow()}
        >
          {denied ? 'Try again' : 'Allow notifications'}
        </button>
        <button type="button" className="ob-link" onClick={() => finish(false)}>
          {denied ? 'Continue without notifications' : 'Skip for now'}
        </button>
        {denied && (
          <p className="ob-later">
            Notifications are off for Kipster. You can turn them on later in
            System Settings.
          </p>
        )}
      </div>
    </>
  )
}
