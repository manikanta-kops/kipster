import { expect, test, type Page } from '@playwright/test'
import {
  backendStorageKey,
  localBackendURL,
} from '../src/data/backend-connection.js'

type Result = { step: string; ok: boolean; [key: string]: unknown }

/**
 * Scripts the Mac setup steps. Each `check`/`fix` call for a step takes the next
 * answer from its queue and repeats the last one when the queue runs out.
 */
async function scriptSetup(
  page: Page,
  answers: Record<string, Omit<Result, 'step'>[]>,
) {
  await page.route(`${localBackendURL}/**`, (route) =>
    route.abort('connectionrefused'),
  )
  await page.addInitScript((answers) => {
    const calls: string[] = []
    const queues = structuredClone(answers)
    Object.assign(window, {
      setupCalls: calls,
      kipsterSetup: {
        prepare: async (part: string) => {
          calls.push(`prepare ${part}`)
          return part === 'node' ? null : "'node' 'cli' setup check STEP"
        },
        onProgress: (listener: unknown) => {
          Object.assign(window, { sendProgress: listener })
          return () => {}
        },
        access: {
          granted: async () => false,
          request: async (hint: string) => {
            calls.push(`access ${hint}`)
            return new Promise((resolve) =>
              Object.assign(window, { answerAccess: resolve }),
            )
          },
          close: async () => {
            calls.push('access close')
          },
        },
        run: async (action: string, step: string) => {
          calls.push(`${action} ${step}`)
          const queue = queues[`${action} ${step}`] ?? [{ ok: true }]
          return { step, ...(queue.length > 1 ? queue.shift() : queue[0]) }
        },
        terminal: async (kind: string, prompt?: string) => {
          calls.push(`terminal ${kind}`)
          Object.assign(window, { fixPrompt: prompt })
        },
      },
    })
  }, answers)
}
const calls = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { setupCalls: string[] }).setupCalls,
  )

const providers = (claude: boolean) => [
  { id: 'claude-cli', name: 'Claude', installed: true, signedIn: claude },
  { id: 'codex-cli', name: 'Codex', installed: false, signedIn: false },
]

test('installing on this Mac checks each step, hands failures to Claude and saves the local backend', async ({
  page,
}) => {
  await scriptSetup(page, {
    'check ai': [
      {
        ok: false,
        needs: 'person',
        detail: 'Claude is installed but not signed in',
        providers: providers(false),
      },
      { ok: true, detail: 'Claude is signed in', providers: providers(true) },
    ],
    'check database': [{ ok: false, detail: 'PostgreSQL 18 is not running' }],
    'fix database': [
      { ok: false, error: 'Port 5432 is already in use.' },
      { ok: false, error: 'Port 5432 is already in use.' },
      { ok: true, detail: 'PostgreSQL 18 is running' },
    ],
    'check backend': [
      { ok: true, detail: 'Kipster Backend is running', url: localBackendURL },
    ],
  })
  await page.goto('/tests/desktop.html')
  await page.getByRole('button', { name: /Skip intro/ }).click()
  await expect(
    page.getByRole('heading', { name: 'How do you want to use Kipster?' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'What is this?' }).click()
  await expect(
    page.getByRole('dialog', { name: 'Kipster has two parts' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Got it' }).click()
  await expect(
    page.getByRole('radio', { name: /Run Kipster on this Mac/ }),
  ).toBeChecked()
  await page.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByText('Installed, not signed in')).toBeVisible()
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Check again' }).click()

  await expect(page.getByText('Port 5432 is already in use.')).toBeVisible()
  await page.getByRole('button', { name: 'Fix with Claude' }).click()
  const prompt = await page.evaluate(
    () => (window as unknown as { fixPrompt: string }).fixPrompt,
  )
  expect(prompt).toContain('The Database step failed twice.')
  expect(prompt).toContain("'node' 'cli' setup check database")
  await page.getByRole('button', { name: 'Check again' }).click()

  await expect(page.getByText('Kipster Backend is running')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  await page.getByRole('button', { name: 'Turn it on' }).click()
  await expect(
    page.getByText('Drag Kipster Backend into the list above'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()
  await page.evaluate(() =>
    (window as unknown as { answerAccess: (on: boolean) => void }).answerAccess(
      false,
    ),
  )
  await page
    .getByRole('alertdialog', { name: 'No problem' })
    .getByRole('button', { name: 'Continue' })
    .click()
  await expect(page.getByText('Kipster is installed.')).toBeVisible()

  expect(await calls(page)).toEqual([
    'prepare node',
    'prepare installer',
    'check ai',
    'terminal claude-login',
    'check ai',
    'check brew',
    'check database',
    'fix database',
    'fix database',
    'terminal claude-fix',
    'check database',
    'fix database',
    'check backend',
    'access Drag Kipster Backend into the list above, then turn it on.',
    'access close',
  ])
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect
    .poll(() =>
      page.evaluate((key) => localStorage.getItem(key), backendStorageKey),
    )
    .toBe(localBackendURL)
})

test('connecting to another device saves the address once Kipster answers there', async ({
  page,
}) => {
  await scriptSetup(page, {})
  let up = false
  await page.route('https://studio.example/**', async (route) => {
    const url = new URL(route.request().url())
    if (!up || !url.pathname.endsWith('/bootstrap')) return route.abort()
    const response = await route.fetch({
      url: new URL('/__test-core/connect' + url.pathname, page.url()).href,
    })
    return route.fulfill({ response })
  })
  await page.goto('/tests/desktop.html')
  await expect(page.getByRole('button', { name: /Skip intro/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await page
    .getByRole('radio', { name: /Connect to Kipster on another device/ })
    .click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByLabel('Backend address')).toHaveValue('')
  await page.getByLabel('Backend address').fill('https://studio.example')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(
    'Kipster did not answer at https://studio.example',
  )
  expect(
    await page.evaluate((key) => localStorage.getItem(key), backendStorageKey),
  ).toBeNull()
  up = true
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect
    .poll(() =>
      page.evaluate((key) => localStorage.getItem(key), backendStorageKey),
    )
    .toBe('https://studio.example')
  expect(await calls(page)).toEqual([])
})

test('setup opens once a restarting Core answers', async ({ page }) => {
  await page.addInitScript(({ key, url }) => localStorage.setItem(key, url), {
    key: backendStorageKey,
    url: localBackendURL,
  })
  let asked = 0
  await page.route(`${localBackendURL}/**`, (route) => {
    if (!route.request().url().endsWith('/v1/settings/onboarding'))
      return route.abort()
    asked += 1
    if (asked < 3) return route.abort('connectionrefused')
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { version: 1, completed: false, completedAt: null },
    })
  })
  await page.goto('/tests/desktop.html')
  await expect(
    page.getByRole('heading', { name: 'Workspace unavailable' }),
  ).toBeVisible()
  await expect(page.getByLabel('Set up Kipster')).toBeVisible()
})

test('Claude Code and Codex can both be installed when neither is there', async ({
  page,
}) => {
  await scriptSetup(page, {
    'check ai': [
      {
        ok: false,
        needs: 'person',
        detail: 'Neither Claude nor Codex is installed',
        providers: providers(false).map((p) => ({ ...p, installed: false })),
      },
    ],
  })
  await page.goto('/tests/desktop.html')
  await page.getByRole('button', { name: /Skip intro/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Install Claude Code' }).click()
  await page.getByRole('button', { name: 'Install Codex' }).click()
  expect((await calls(page)).filter((c) => c.startsWith('terminal'))).toEqual([
    'terminal claude-install',
    'terminal codex-install',
  ])
})

test('the backend step shows its progress and Full Disk Access finishes setup once it is on', async ({
  page,
}) => {
  await scriptSetup(page, {
    'check backend': [
      { ok: false, detail: 'Kipster Backend is not installed' },
    ],
    'fix backend': [{ ok: true, wait: true, url: localBackendURL }],
  })
  await page.addInitScript(() => {
    const setup = (
      window as unknown as {
        kipsterSetup: { run(action: string, step: string): Promise<unknown> }
      }
    ).kipsterSetup
    const run = setup.run
    setup.run = async (action, step) => {
      const result = await run(action, step)
      if (`${action} ${step}` === 'fix backend')
        await new Promise((resolve) =>
          Object.assign(window, { finishBackend: resolve }),
        )
      return result
    }
  })
  const send = (event: object) =>
    page.evaluate(
      (event) =>
        (
          window as unknown as { sendProgress: (event: object) => void }
        ).sendProgress(event),
      { step: 'backend', ...event },
    )
  await page.goto('/tests/desktop.html')
  await page.getByRole('button', { name: /Skip intro/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('Getting ready')).toBeVisible()

  const speech = { stage: 'speech', done: 100e6, total: 740e6 }
  await send({ ...speech, percent: 30, left: 673e6 })
  await expect(page.getByText('Good time for a coffee.')).toBeVisible()
  await expect(page.getByText('100 of 740 MB')).toBeVisible()
  await page.waitForTimeout(2100)
  await send({ ...speech, percent: 33, done: 140e6, left: 633e6 })
  await expect(page.getByRole('progressbar')).toHaveAttribute(
    'aria-valuenow',
    '33',
  )
  await expect(page.getByText('less than a minute left')).toBeVisible()
  await send({ ...speech, percent: 33, left: 633e6, state: 'slow' })
  await expect(
    page.getByText('Your internet is taking its time.'),
  ).toBeVisible()
  await send({ ...speech, percent: 33, left: 633e6, state: 'lost' })
  await expect(page.getByText('We lost the connection.')).toBeVisible()
  await expect(page.getByText(/minute left/)).toBeHidden()
  await send({ stage: 'install', percent: 92 })
  await expect(page.getByText('Putting everything in its place.')).toBeVisible()
  await expect(page.getByText(/of 740 MB/)).toBeHidden()
  await page.evaluate(() =>
    (window as unknown as { finishBackend: () => void }).finishBackend(),
  )
  await expect(page.getByText('All set. Thanks for waiting.')).toBeVisible()

  await page.getByRole('button', { name: 'Turn it on' }).click()
  await page.evaluate(() =>
    (window as unknown as { answerAccess: (on: boolean) => void }).answerAccess(
      true,
    ),
  )
  await expect(
    page.getByText('Done. Your kips can work on their own.'),
  ).toBeVisible()
  expect((await calls(page)).slice(-1)).toEqual(['fix restart'])
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled()
})
