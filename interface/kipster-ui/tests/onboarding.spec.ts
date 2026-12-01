import { expect, test, type Page } from '@playwright/test'
import { backendStorageKey } from '../src/data/backend-connection.js'

const endpoint = 'http://127.0.0.1:4999'
const ids = {
  admin: '00000000-0000-4000-8000-000000000001',
  org: '00000000-0000-4000-8000-000000000002',
}
const adapter = (
  id: string,
  models: { id: string; efforts: string[] }[],
  defaultModel: { id: string; effort: string | null } | null,
  available = true,
) => ({
  id,
  version: '1.0.0',
  available,
  reason: available ? null : 'Not signed in',
  models,
  defaultModel,
  supportedOptions: [],
  capabilities: null,
})
const claude = (available = true) =>
  adapter(
    'claude-cli',
    [
      { id: 'opus', efforts: ['low', 'medium', 'high', 'xhigh'] },
      { id: 'haiku', efforts: [] },
    ],
    { id: 'opus', effort: 'high' },
    available,
  )
const codex = () =>
  adapter(
    'codex-cli',
    [
      { id: 'gpt-6-luna', efforts: ['low', 'medium', 'high'] },
      { id: 'gpt-6-mini', efforts: ['low', 'medium'] },
    ],
    { id: 'gpt-6-luna', effort: 'high' },
  )

/** A scripted Core in the middle of onboarding. */
async function core(
  page: Page,
  options: {
    adapters: ReturnType<typeof adapter>[]
    refreshed?: ReturnType<typeof adapter>[]
    defaultAdapter?: string
  },
) {
  let adapters = options.adapters
  const saves: { path: string; settings: unknown }[] = []
  await page.route(`${endpoint}/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const key = `${request.method()} ${path}`
    if (path.endsWith('/settings') && request.method() === 'PUT') {
      const { settings } = request.postDataJSON() as { settings: unknown }
      saves.push({ path, settings })
      const id = path.split('/')[3]!
      return route.fulfill({
        json: {
          version: 1,
          settings: { target: 'agent', id, revision: 1, settings: {} },
        },
      })
    }
    if (key === 'POST /v1/execution-adapters/refresh')
      adapters = options.refreshed ?? adapters
    const answers: Record<string, unknown> = {
      'GET /v1/settings/onboarding': { completed: false },
      'GET /v1/settings/person': { name: 'Sam' },
      'GET /v1/directory': {
        cursor: '1',
        organizations: [
          { id: ids.org, name: 'Playground', lifecycle: 'active' },
        ],
        agents: [
          { id: ids.admin, name: 'Kip', lifecycle: 'active', admin: true },
        ],
        memberships: [],
      },
      'GET /v1/starters': { starters: [] },
      'GET /v1/settings/permissions': {
        revision: 0,
        mode: 'auto',
        alwaysAllowed: [],
      },
      'GET /v1/settings/interface': {
        revision: 0,
        palette: null,
        theme: null,
        desktopNotifications: null,
        notifyNeeds: null,
        notifyFailures: null,
        notifyReplies: null,
        inAppBanners: null,
        dockBadge: null,
        threadFilter: null,
      },
      'PUT /v1/settings/interface': {
        revision: 1,
        palette: 'obsidian',
        theme: 'dark',
        desktopNotifications: null,
        notifyNeeds: null,
        notifyFailures: null,
        notifyReplies: null,
        inAppBanners: null,
        dockBadge: null,
        threadFilter: null,
      },
      'GET /v1/execution-adapters': { revision: 1, adapters },
      'POST /v1/execution-adapters/refresh': { revision: 2, adapters },
      [`GET /v1/agents/${ids.admin}/effective-settings`]: {
        status: 'ready',
        reason: null,
        settings: { adapterId: options.defaultAdapter },
        sources: { adapterId: 'default' },
      },
    }
    const answer =
      answers[key] ?? (request.method() === 'PUT' ? { version: 1 } : undefined)
    return answer
      ? route.fulfill({ json: { version: 1, ...answer } })
      : route.fulfill({
          status: 404,
          json: { code: 'invalid', message: 'Not found' },
        })
  })
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [backendStorageKey, endpoint],
  )
  await page.goto('/tests/desktop.html')
  const next = () => page.getByRole('button', { name: 'Continue' }).click()
  const heading = (name: string) =>
    expect(page.getByRole('heading', { name })).toBeVisible()
  await heading('What should your kips call you?')
  await next()
  await heading('Pick a look')
  await next()
  await heading('Meet your admin kip')
  await next()
  await heading('Your first organization')
  await next()
  await heading('Pick a model for your kips')
  return { saves, next, heading }
}
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }))

const model = (page: Page, name: RegExp | string) =>
  page
    .getByRole('radiogroup', { name: 'Model' })
    .getByRole('radio', { name, exact: typeof name === 'string' })
const provider = (page: Page, name: string) =>
  page
    .getByRole('radiogroup', { name: 'Provider' })
    .getByRole('radio', { name, exact: true })
const efforts = (page: Page) => page.getByRole('radiogroup', { name: 'Effort' })

test('nothing is suggested; the person picks one model for every kip', async ({
  page,
}) => {
  const s = await core(page, {
    adapters: [claude(), codex()],
    defaultAdapter: 'codex-cli',
  })
  await expect(page.getByText('Step 5 of 9')).toBeVisible()
  await expect(model(page, 'opus')).toBeVisible()
  await expect(
    page
      .getByRole('radiogroup', { name: 'Model' })
      .locator('[aria-checked="true"]'),
  ).toHaveCount(0)
  await expect(page.getByText('Recommended')).toHaveCount(0)
  await expect(efforts(page)).toHaveCount(0)
  await expect(page.getByText('Pick a model to continue')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()

  await provider(page, 'Codex').click()
  await expect(model(page, 'opus')).toHaveCount(0)
  await model(page, 'gpt-6-luna').click()
  await expect(efforts(page).getByRole('radio')).toHaveText([
    'Low',
    'Medium',
    'High',
  ])
  await expect(
    efforts(page).getByRole('radio', { name: 'High', exact: true }),
  ).toBeChecked()
  await s.next()
  await s.heading('Add starter kips')
  const settings = {
    adapterId: { set: 'codex-cli' },
    modelId: { set: 'gpt-6-luna' },
    effort: { set: 'high' },
  }
  expect(s.saves).toEqual([
    { path: `/v1/agents/${ids.admin}/settings`, settings },
    { path: `/v1/organizations/${ids.org}/settings`, settings },
  ])
})

test('effort follows the picked model, and a choice survives going back', async ({
  page,
}) => {
  const s = await core(page, { adapters: [claude(), codex()] })
  await provider(page, 'Codex').click()
  await model(page, 'gpt-6-mini').click()
  await expect(efforts(page).getByRole('radio')).toHaveText(['Low', 'Medium'])
  await expect(
    efforts(page).getByRole('radio', { name: 'Medium' }),
  ).toBeChecked()
  await provider(page, 'Claude').click()
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  await model(page, 'haiku').click()
  await expect(efforts(page)).toHaveCount(0)
  await s.next()
  await s.heading('Add starter kips')
  expect(s.saves[0]!.settings).toEqual({
    adapterId: { set: 'claude-cli' },
    modelId: { set: 'haiku' },
    effort: { clear: true },
  })
  await page.getByRole('button', { name: 'Back' }).click()
  await s.heading('Pick a model for your kips')
  await expect(model(page, 'haiku')).toBeChecked()
})

test('only providers that are ready are offered', async ({ page }) => {
  await core(page, {
    adapters: [claude(false), codex()],
    defaultAdapter: 'claude-cli',
  })
  await expect(model(page, 'gpt-6-luna')).toBeVisible()
  await expect(model(page, 'opus')).toHaveCount(0)
  await expect(provider(page, 'Claude')).toHaveCount(0)
})

test('without a ready catalog the step says so and the person continues', async ({
  page,
}) => {
  const s = await core(page, { adapters: [], refreshed: [] })
  await expect(
    page.getByText('Your models aren’t available yet.'),
  ).toBeVisible()
  await s.next()
  await s.heading('Add starter kips')
  expect(s.saves).toEqual([])
})

test('checking again shows models that became ready', async ({ page }) => {
  const options: Parameters<typeof core>[1] = {
    adapters: [claude(false)],
    refreshed: [claude(false)],
  }
  await core(page, options)
  await expect(
    page.getByText('Your models aren’t available yet.'),
  ).toBeVisible()
  options.refreshed = [claude()]
  await page.getByRole('button', { name: 'Check again' }).click()
  await expect(model(page, 'opus')).toBeVisible()
})
