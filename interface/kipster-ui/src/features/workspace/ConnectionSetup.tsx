import { useContext, useEffect, useMemo, useState } from 'react'
import {
  backendURL,
  localBackendURL,
  readBackendConnection,
  saveBackendConnection,
} from '../../data/backend-connection'
import { TextClient } from '../../data/text'
import { Workspace } from './Workspace'
import { FirstRun } from '../onboarding/Onboarding'
import { Connect, FirstLaunch, Frame } from '../onboarding/FirstLaunch'
import { useAppearance } from '../../app/appearance'
import { PlatformContext } from '../../platform/context'
import {
  InterfacePreferences,
  InterfacePreferencesContext,
} from '../../data/interface-preferences'

export function ConnectedApp({ demoURL }: { demoURL?: string }) {
  const platform = useContext(PlatformContext)!
  const [initial] = useState(() => {
    if (demoURL) return { endpoint: demoURL, error: '' }
    try {
      return { endpoint: readBackendConnection(), error: '' }
    } catch (failure) {
      return {
        endpoint: '',
        error:
          failure instanceof Error
            ? failure.message
            : 'The backend address could not be read.',
      }
    }
  })
  const [endpoint, setEndpoint] = useState(initial.endpoint)
  const preferences = useMemo(
    () => (endpoint ? new InterfacePreferences(endpoint) : null),
    [endpoint],
  )
  const appearance = useAppearance(platform, preferences)
  const [discovering, setDiscovering] = useState(
    !initial.endpoint && !initial.error,
  )
  const [editing, setEditing] = useState(!endpoint && !discovering)
  const [draft, setDraft] = useState(endpoint || localBackendURL)
  const [error, setError] = useState(initial.error)
  useEffect(() => {
    if (initial.endpoint || initial.error) return
    const abort = new AbortController()
    // Show setup even if the webview delays rejecting an aborted request.
    const timeout = window.setTimeout(() => {
      abort.abort()
      setEditing(true)
      setDiscovering(false)
    }, 3000)
    void (async () => {
      try {
        // Discovery stays on this address even if a local service redirects.
        await new TextClient(localBackendURL).bootstrap(abort.signal, 'error')
        if (abort.signal.aborted) return
        saveBackendConnection(localBackendURL)
        setEndpoint(localBackendURL)
      } catch {
        if (!abort.signal.aborted) setEditing(true)
      } finally {
        window.clearTimeout(timeout)
        if (!abort.signal.aborted) setDiscovering(false)
      }
    })()
    return () => {
      window.clearTimeout(timeout)
      abort.abort()
    }
  }, [initial])
  if (discovering)
    return (
      <main className="workspace-state" aria-busy="true">
        <div className="state-card mat thick lifted">
          <h1>Connecting to Kipster</h1>
          <p>Looking for Kipster on this computer…</p>
        </div>
      </main>
    )
  if (!editing)
    return (
      <InterfacePreferencesContext.Provider value={preferences}>
        <FirstRun key={endpoint} endpoint={endpoint} appearance={appearance}>
          {(finished) => (
            <Workspace
              appearance={appearance}
              endpoint={endpoint}
              openAdminKip={finished}
              changeConnection={
                demoURL
                  ? undefined
                  : () => {
                      setDraft(endpoint)
                      setEditing(true)
                    }
              }
            />
          )}
        </FirstRun>
      </InterfacePreferencesContext.Provider>
    )
  const connect = (value: string) => {
    const next = backendURL(value)
    saveBackendConnection(next)
    if (endpoint && next !== endpoint) {
      // Tear down the old web context as well as React subscriptions, including
      // any already in-flight uploads/saves. Durable journals stay endpoint-scoped.
      window.location.reload()
      return
    }
    setEndpoint(next)
    setError('')
    setEditing(false)
  }
  if (!endpoint && !error && platform.setup)
    return <FirstLaunch setup={platform.setup} connect={connect} />
  return (
    <Frame>
      <Connect
        initial={draft}
        initialError={error}
        note={
          endpoint
            ? 'Drafts and unsent messages stay with their original connection.'
            : undefined
        }
        backLabel="Cancel"
        back={
          endpoint
            ? () => {
                setError('')
                setEditing(false)
              }
            : undefined
        }
        connect={connect}
      />
    </Frame>
  )
}
