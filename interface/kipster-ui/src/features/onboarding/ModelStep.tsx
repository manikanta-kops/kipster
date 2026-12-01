import { useEffect, useState } from 'react'
import {
  CoreSettingsClient,
  type ExecutionAdapter,
  type SettingsPatch,
} from '../../data/core-settings'
import { effortLabel } from '../settings/format'

export type ModelChoice = {
  adapterId: string
  modelId: string
  effort: string | null
}

const providers: Record<string, string> = {
  'claude-cli': 'Claude',
  'codex-cli': 'Codex',
}

/** One model for the admin kip and, through the organization's defaults, every other kip. */
export async function saveModel(
  client: CoreSettingsClient,
  adminId: string,
  orgId: string,
  { adapterId, modelId, effort }: ModelChoice,
  signal: AbortSignal,
) {
  const patch: SettingsPatch = {
    adapterId: { set: adapterId },
    modelId: { set: modelId },
    effort: effort ? { set: effort } : { clear: true },
  }
  for (const [target, id] of [
    ['agent', adminId],
    ['organization', orgId],
  ] as const)
    await client.saveSettings(target, id, crypto.randomUUID(), patch, signal)
}

const effortsOf = (adapters: ExecutionAdapter[], choice: ModelChoice) =>
  adapters
    .find((a) => a.id === choice.adapterId)
    ?.models.find((m) => m.id === choice.modelId)?.efforts

/** The choice with an effort its model supports, or null when the model is not offered. */
function offered(
  adapters: ExecutionAdapter[],
  choice: ModelChoice | null,
): ModelChoice | null {
  const efforts = choice && effortsOf(adapters, choice)
  if (!choice || !efforts) return null
  const fallback = adapters.find((a) => a.id === choice.adapterId)?.defaultModel
  const effort = [choice.effort, fallback?.effort, 'high', efforts.at(-1)].find(
    (e) => e && efforts.includes(e),
  )
  return { ...choice, effort: effort ?? null }
}

export function ModelStep({
  client,
  adminId,
  model,
  change,
}: {
  client: CoreSettingsClient
  adminId: string
  model: ModelChoice | null
  change: (next: { model?: ModelChoice | null; modelOffered?: boolean }) => void
}) {
  const [adapters, setAdapters] = useState<ExecutionAdapter[] | null>(null)
  const [provider, setProvider] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const abort = new AbortController()
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(30_000)])
    void (async () => {
      const ready = (list: { adapters: ExecutionAdapter[] }) =>
        list.adapters.filter((a) => a.available && a.models.length)
      const list = await client
        .adapters(signal)
        .then(ready)
        .then(async (found) =>
          found.length ? found : ready(await client.refreshAdapters(signal)),
        )
        .catch(() => [])
      const effective = await client
        .effective(adminId, null, signal)
        .catch(() => null)
      if (abort.signal.aborted) return
      const { adapterId, modelId, effort } = effective?.settings ?? {}
      const saved =
        effective?.sources.modelId === 'agent' && adapterId && modelId
          ? { adapterId, modelId, effort: effort ?? null }
          : null
      change({
        model: offered(list, model) ?? offered(list, saved),
        modelOffered: list.length > 0,
      })
      setAdapters(list)
    })()
    return () => abort.abort()
    // Reads the catalog when the step opens and when the person checks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, adminId, attempt])

  if (!adapters)
    return (
      <p className="ob-small" aria-live="polite">
        Looking for your models…
      </p>
    )
  if (!adapters.length)
    return (
      <div className="ob-empty" aria-live="polite">
        <p className="ob-small">
          Your models aren’t available yet. You can continue and pick one later
          in Settings.
        </p>
        <button
          type="button"
          className="ob-ghost"
          onClick={() => {
            setAdapters(null)
            setAttempt((n) => n + 1)
          }}
        >
          Check again
        </button>
      </div>
    )
  const adapter =
    adapters.find((a) => a.id === (model?.adapterId ?? provider)) ??
    adapters[0]!
  const efforts = (model && effortsOf(adapters, model)) ?? []
  return (
    <>
      {adapters.length > 1 && (
        <div className="ob-seg" role="radiogroup" aria-label="Provider">
          {adapters.map(({ id }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === adapter.id}
              className={id === adapter.id ? 'on' : ''}
              onClick={() => {
                if (id === adapter.id) return
                setProvider(id)
                change({ model: null })
              }}
            >
              {providers[id] ?? id}
            </button>
          ))}
        </div>
      )}
      <div
        key={adapter.id}
        className="ob-models"
        role="radiogroup"
        aria-label="Model"
      >
        {adapter.models.map(({ id }) => {
          const on = id === model?.modelId
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              className={`ob-opt ob-model ${on ? 'on' : ''}`}
              onClick={() =>
                change({
                  model: offered(adapters, {
                    adapterId: adapter.id,
                    modelId: id,
                    effort: model?.effort ?? null,
                  }),
                })
              }
            >
              <i className="ob-radio" />
              <b>{id}</b>
            </button>
          )
        })}
      </div>
      <div className="ob-effort">
        {model && efforts.length > 0 && (
          <>
            <span className="ob-group" id="ob-effort">
              Effort
            </span>
            <div
              className="ob-seg"
              role="radiogroup"
              aria-labelledby="ob-effort"
            >
              {efforts.map((effort) => (
                <button
                  key={effort}
                  type="button"
                  role="radio"
                  aria-checked={effort === model.effort}
                  className={effort === model.effort ? 'on' : ''}
                  onClick={() => change({ model: { ...model, effort } })}
                >
                  {effortLabel(effort)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  )
}
