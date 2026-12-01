import { backendURL, localBackendURL } from '../src/data/backend-connection.js'
import { expect, test, type Page } from '@playwright/test'

type Moves = { kipsterWindow: string[] }
test.beforeEach(({ page }) =>
  page.addInitScript(() => Object.assign(window, { kipsterWindow: [] })),
)
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }))

async function moved(page: Page, action: () => Promise<void>) {
  await page.evaluate(() => {
    ;(window as unknown as Moves).kipsterWindow.length = 0
  })
  await action()
  return page.evaluate(() => (window as unknown as Moves).kipsterWindow)
}
const press = (page: Page, x: number, y: number) => () => page.mouse.click(x, y)

async function workspace(page: Page) {
  const session = `/__test-core/${crypto.randomUUID()}`
  await page.route(`${backendURL(localBackendURL)}/**`, async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/events'))
      return route.fulfill({ contentType: 'text/event-stream', body: '' })
    return route.fulfill({
      response: await route.fetch({
        url: new URL(session + url.pathname + url.search, page.url()).href,
      }),
    })
  })
  await page.goto('/tests/desktop.html')
  await expect(page.locator('.app-shell')).toBeVisible()
}

test('the top of the first launch and setup screens moves the window', async ({
  page,
}) => {
  await page.route(`${localBackendURL}/**`, (route) => route.abort())
  await page.addInitScript(() =>
    Object.assign(window, {
      kipsterSetup: {
        prepare: async () => null,
        run: async (_: string, step: string) => ({ step, ok: true }),
        terminal: async () => {},
        onProgress: () => () => {},
        access: {
          granted: async () => true,
          request: async () => true,
          close: async () => {},
        },
      },
    }),
  )
  await page.goto('/tests/desktop.html')
  const skip = page.getByRole('button', { name: /Skip intro/ })
  await expect(skip).toBeVisible()
  expect(await moved(page, press(page, 400, 20))).toEqual(['drag'])
  expect(await moved(page, press(page, 400, 400))).toEqual([])
  await skip.click()
  await expect(page.getByRole('radio').first()).toBeVisible()
  expect(await moved(page, press(page, 720, 10))).toEqual(['drag'])
  expect(await moved(page, press(page, 100, 500))).toEqual([])
})

test('the workspace moves from its top edge and headers, never from controls', async ({
  page,
}) => {
  await workspace(page)
  for (const [x, y] of [
    [720, 3],
    [1000, 12],
    [150, 12],
  ] as const)
    expect(await moved(page, press(page, x, y)), `${x},${y}`).toEqual(['drag'])
  expect(
    await moved(page, () =>
      page.getByRole('button', { name: 'Collapse sidebar' }).click(),
    ),
  ).toEqual([])
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  expect(await moved(page, press(page, 720, 450))).toEqual([])
  const title = 'Shape a calmer workspace for the next release'
  await page
    .getByRole('button', { name: `Open thread: ${title}`, exact: true })
    .click()
  const pane = page.getByRole('region', { name: `Thread: ${title}` })
  const header = pane.locator('.pane-header')
  await expect(header).toBeVisible()
  await page.waitForTimeout(1200)
  const box = (await header.boundingBox())!
  expect(
    await moved(
      page,
      press(page, box.x + box.width / 2, box.y + box.height - 4),
    ),
  ).toEqual(['drag'])
  expect(
    await moved(page, () =>
      pane.getByRole('button', { name: 'Close thread' }).click(),
    ),
  ).toEqual([])
})

test('a double-click on the top zooms the window', async ({ page }) => {
  await workspace(page)
  expect(await moved(page, () => page.mouse.dblclick(720, 6))).toEqual([
    'drag',
    'zoom',
  ])
})
