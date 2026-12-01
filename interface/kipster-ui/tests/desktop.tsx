import { createRoot } from 'react-dom/client'
import { ConnectedApp } from '../src/features/workspace/ConnectionSetup'
import { PlatformContext } from '../src/platform/context'
import { resolvePlatform } from '../src/platform/resolve'
import { History, Settings } from './desktop-harness'
import { dragWindowFromTop } from '../src/platform/window-drag'
import '../src/styles/app.css'

import type { Platform } from '../src/platform/platform'

// First-launch tests script the Mac setup steps through this global.
const setup = (window as { kipsterSetup?: Platform['setup'] }).kipsterSetup
const platform = { ...(await resolvePlatform()), ...(setup ? { setup } : {}) }
// Window tests count the moves and zooms the page asks for.
const moves = (window as { kipsterWindow?: string[] }).kipsterWindow
if (moves) {
  document.documentElement.classList.add('titlebar-overlay')
  dragWindowFromTop(
    () => moves.push('drag'),
    () => moves.push('zoom'),
  )
}
createRoot(document.getElementById('root')!).render(
  <PlatformContext.Provider value={platform}>
    {location.search.includes('history') ? (
      <History />
    ) : location.search.includes('settings') ? (
      <Settings platform={platform} />
    ) : (
      <ConnectedApp />
    )}
  </PlatformContext.Provider>,
)
