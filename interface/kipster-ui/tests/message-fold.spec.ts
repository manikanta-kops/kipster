import { demo, expect, startDemo, test } from './demo.ts'
import type { Page } from '@playwright/test'

const title = 'Shape a calmer workspace for the next release'
type Thread = {
  summary: { threadId: string; agentId: string }
  messages: { parts: { text?: string }[] }[]
}
const long = (name: string, sentences = 60) =>
  Array.from(
    { length: sentences },
    (_, i) => `${name} sentence ${i + 1} says a little more.`,
  ).join(' ')

async function setup(page: Page) {
  await startDemo(page)
  const snapshot = await demo(page, '/inspect')
  const thread = (snapshot.threads as Thread[]).find(
    (item) => item.messages[0].parts[0].text === title,
  )!
  let position = thread.messages.length
  const add = async (
    author: 'person' | 'kip',
    text: string,
    extra: Record<string, unknown> = {},
  ) => {
    const message = {
      id: crypto.randomUUID(),
      threadId: thread.summary.threadId,
      position: ++position,
      revision: 1,
      final: true,
      authorId:
        author === 'person' ? snapshot.ids.caller : thread.summary.agentId,
      parts: [{ kind: 'text', text }],
      ...extra,
    }
    await demo(page, '/message', {
      threadId: thread.summary.threadId,
      message,
    })
    return message
  }
  const pane = page.getByRole('region', {
    name: `Thread: ${title}`,
    exact: true,
  })
  return {
    add,
    pane,
    open: async () => {
      await page
        .getByRole('button', { name: `Open thread: ${title}`, exact: true })
        .click()
      await expect(pane).toBeVisible()
      await page.mouse.move(1, 1)
    },
    leave: () => pane.getByRole('button', { name: 'Close thread' }).click(),
    message: (name: string) =>
      pane.locator('.thread-reply').filter({ hasText: `${name} sentence 1 ` }),
  }
}
const more = (message: ReturnType<Page['locator']>) =>
  message.getByRole('button', { name: 'Show more' })
const folded = (message: ReturnType<Page['locator']>) =>
  message.locator('.message-fold.folded')

test('opening a thread collapses every long message before the last one', async ({
  page,
}) => {
  const s = await setup(page)
  await s.add('person', long('Mine'))
  await s.add('kip', long('Earlier'))
  await s.add('kip', 'A short note.')
  await s.add('kip', long('Latest'))
  await s.open()
  await expect(more(s.message('Mine'))).toBeVisible()
  await expect(more(s.message('Earlier'))).toBeVisible()
  await expect(s.pane.locator('.message-more')).toHaveCount(2)
  await expect(folded(s.message('Latest'))).toHaveCount(0)
  const lines = await folded(s.message('Mine')).evaluate((node) => {
    const text = node.querySelector('.message-text')!
    return Math.round(
      node.clientHeight / parseFloat(getComputedStyle(text).lineHeight),
    )
  })
  expect(lines).toBe(6)
})

test('a kip’s messages stay open while the person watches and collapse on the next visit', async ({
  page,
}) => {
  const s = await setup(page)
  await s.add('kip', long('Before'))
  await s.open()
  await expect(folded(s.message('Before'))).toHaveCount(0)
  const draft = await s.add('kip', long('Arriving', 40), { final: false })
  await expect(s.message('Arriving')).toBeVisible()
  await demo(page, '/message', {
    threadId: draft.threadId,
    message: {
      ...draft,
      revision: 2,
      final: true,
      parts: [{ kind: 'text', text: long('Arriving') }],
    },
  })
  await s.add('kip', long('Next'))
  await expect(s.message('Next')).toBeVisible()
  await page.waitForTimeout(400)
  await expect(s.pane.locator('.message-fold.folded')).toHaveCount(0)
  await expect(s.pane.locator('.message-more')).toHaveCount(0)
  await s.leave()
  await s.open()
  await expect(more(s.message('Before'))).toBeVisible()
  await expect(more(s.message('Arriving'))).toBeVisible()
  await expect(folded(s.message('Next'))).toHaveCount(0)
})

test('messages of a run still answering stay open on a new visit', async ({
  page,
}) => {
  const s = await setup(page)
  const snapshot = await demo(page, '/inspect')
  const thread = (
    snapshot.threads as (Thread & { work: { runId: string }[] })[]
  ).find((item) => item.messages[0].parts[0].text === title)!
  const runId = crypto.randomUUID()
  await s.add('person', long('Ask'))
  await s.add('kip', long('Part'), { runId })
  await demo(page, '/work', {
    threadId: thread.summary.threadId,
    work: { ...thread.work[0], runId, state: 'running' },
  })
  await s.add('kip', 'One more thing.', { runId })
  await s.open()
  await expect(more(s.message('Ask'))).toBeVisible()
  await expect(folded(s.message('Part'))).toHaveCount(0)
})

test('the person’s own long message collapses once something follows it, never under the pointer', async ({
  page,
}) => {
  const s = await setup(page)
  await s.open()
  await s.add('person', long('Mine'))
  const mine = s.message('Mine')
  await expect(mine).toBeVisible()
  await page.waitForTimeout(200)
  await expect(folded(mine)).toHaveCount(0)
  await s.pane.locator('.thread-scroll').hover()
  const height = await mine.evaluate((node) => node.clientHeight)
  await s.add('kip', 'On it.')
  await expect(s.pane.getByText('On it.')).toBeVisible()
  await page.waitForTimeout(300)
  expect(await mine.evaluate((node) => node.clientHeight)).toBe(height)
  await page.mouse.move(1, 1)
  await expect(more(mine)).toBeVisible()
  // The answer stays in view when the message above it gets shorter.
  await expect(s.pane.getByText('On it.')).toBeInViewport()
})

test('collapsing a message above the view leaves what the person reads in place', async ({
  page,
}) => {
  const s = await setup(page)
  await s.add('kip', long('Old', 90))
  await s.open()
  await s.add('person', long('Mine'))
  await s.pane.locator('.thread-scroll').hover()
  await s.add('kip', long('Reply', 160))
  await expect(s.message('Reply')).toBeVisible()
  const scroll = s.pane.locator('.thread-scroll')
  await scroll.evaluate((node) => {
    const reply = [...node.querySelectorAll('.thread-reply')].at(-1)!
    node.scrollTop +=
      reply.getBoundingClientRect().top - node.getBoundingClientRect().top + 120
  })
  await page.waitForTimeout(200)
  const top = () =>
    s.message('Reply').evaluate((node) => node.getBoundingClientRect().top)
  const before = await top()
  await page.mouse.move(1, 1)
  await expect(folded(s.message('Mine'))).toHaveCount(1)
  expect(Math.abs((await top()) - before)).toBeLessThan(2)
})

test('Show more stays open until the person leaves the thread', async ({
  page,
}) => {
  const s = await setup(page)
  await s.add('kip', long('Earlier'))
  await s.add('kip', 'A short note.')
  await s.open()
  const earlier = s.message('Earlier')
  await more(earlier).focus()
  await page.keyboard.press('Enter')
  const less = earlier.getByRole('button', { name: 'Show less' })
  await expect(less).toHaveAttribute('aria-expanded', 'true')
  await s.add('kip', 'Another note.')
  await expect(s.pane.getByText('Another note.')).toBeVisible()
  await expect(less).toBeVisible()
  await s.pane.getByRole('button', { name: 'Expand thread' }).click()
  await expect(less).toBeVisible()
  await s.pane.getByRole('button', { name: 'Restore split view' }).click()
  await page.waitForTimeout(600)
  await less.scrollIntoViewIfNeeded()
  const y = (await less.boundingBox())!.y
  await less.click()
  await expect(more(earlier)).toBeVisible()
  const after = (await more(earlier).boundingBox())!.y
  const limit = await s.pane
    .locator('.thread-scroll')
    .evaluate((node) => node.scrollTop)
  if (limit > 1) expect(Math.abs(after - y)).toBeLessThan(3)
  await more(earlier).click()
  await s.leave()
  await s.open()
  await expect(more(earlier)).toBeVisible()
})

test('a message only collapses when it hides at least two lines', async ({
  page,
}) => {
  const s = await setup(page)
  const lines = (name: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${name} sentence ${i + 1} `).join(
      '\n',
    )
  await s.add('kip', lines('Seven', 7))
  await s.add('kip', lines('Eight', 8))
  await s.add('kip', 'Done.')
  await s.open()
  await expect(more(s.message('Eight'))).toBeVisible()
  await expect(more(s.message('Seven'))).toHaveCount(0)
})

test('collapsed text can be copied whole, and a hidden link opens it for the keyboard', async ({
  page,
}) => {
  const s = await setup(page)
  await s.add('kip', `${long('Linked')} [The report](https://example.com/r)`)
  await s.add('kip', 'A short note.')
  await s.open()
  const linked = s.message('Linked')
  await expect(more(linked)).toBeVisible()
  const copied = await linked.locator('.message-fold').evaluate((node) => {
    getSelection()!.selectAllChildren(node)
    const text = getSelection()!.toString()
    getSelection()!.removeAllRanges()
    return text
  })
  expect(copied).toContain('Linked sentence 60 ')
  await linked.getByRole('link', { name: 'The report' }).focus()
  await expect(linked.getByRole('button', { name: 'Show less' })).toBeVisible()
})
