import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Locator,
} from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

let application: ElectronApplication
let server: Server
let directory: string
let baseUrl: string
let errors: string[]

async function launch() {
  const app = await electron.launch({
    args: [
      ...(process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      process.cwd(),
    ],
    env: { ...process.env, WOOK_POST_TEST_DATA_DIR: join(directory, 'data') },
  })
  const page = await app.firstWindow()
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByRole('button', { name: '앱 설정', exact: true })).toBeEnabled()
  return app
}

test.beforeEach(async () => {
  errors = []
  directory = await mkdtemp(join(tmpdir(), 'wpost-json-body-'))
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ body: Buffer.concat(chunks).toString('utf8') }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  application = await launch()
  const page = await application.firstWindow()
  await page.getByRole('textbox', { name: '요청 URL' }).fill(baseUrl + '/echo')
  await page.getByRole('combobox', { name: 'HTTP 메서드' }).selectOption('POST')
  await page.getByRole('tab', { name: '본문', exact: true }).click()
  await page.getByRole('radio', { name: 'JSON', exact: true }).check()
})

test.afterEach(async () => {
  if (application) {
    await application
      .evaluate(({ dialog }) => {
        dialog.showMessageBoxSync = () => 1
      })
      .catch(() => {})
    await application.close()
  }
  server?.closeAllConnections()
  await new Promise<void>((resolve) => server?.close(() => resolve()))
  await rm(directory, { recursive: true, force: true })
  expect(errors).toEqual([])
})

async function select(body: Locator, start: number, end = start) {
  await body.focus()
  await body.evaluate(
    (input: HTMLTextAreaElement, [start, end]) => {
      input.setSelectionRange(start, end)
    },
    [start, end],
  )
}

async function paste(body: Locator, text: string) {
  await application.evaluate(({ clipboard }, text) => clipboard.writeText(text), text)
  await body.press('Control+v')
}

test('JSON editing supports indentation, undo, keyboard navigation and safe formatting', async () => {
  const page = await application.firstWindow()
  const body = page.getByRole('textbox', { name: '요청 본문', exact: true })
  await body.fill('{}')
  await select(body, 1)
  await body.press('Enter')
  await expect(body).toHaveValue('{\n  \n}')
  expect(await body.evaluate((input: HTMLTextAreaElement) => input.selectionStart)).toBe(4)
  await body.press('Control+z')
  await expect(body).toHaveValue('{}')
  await body.press('Control+y')
  await expect(body).toHaveValue('{\n  \n}')

  await select(body, 4)
  await body.pressSequentially('"items": []')
  await body.press('ArrowLeft')
  await body.press('Enter')
  await expect(body).toHaveValue('{\n  "items": [\n    \n  ]\n}')
  await page.keyboard.insertText('9007199254740993')
  const nested = '{\n  "items": [\n    9007199254740993\n  ]\n}'
  await expect(body).toHaveValue(nested)
  await select(body, 2, nested.lastIndexOf('\n}'))
  await body.press('Tab')
  await expect(body).toHaveValue('{\n    "items": [\n      9007199254740993\n    ]\n}')
  await body.press('Shift+Tab')
  await expect(body).toHaveValue(nested)
  await body.press('Escape')
  await body.press('Shift+Tab')
  await expect(page.getByRole('button', { name: 'JSON 정렬', exact: true })).toBeFocused()

  await body.fill('{\n  "items": [\n    ')
  await body.press(']')
  await expect(body).toHaveValue('{\n  "items": [\n  ]')
  await body.press('Enter')
  await body.press('}')
  await expect(body).toHaveValue('{\n  "items": [\n  ]\n}')

  const source = '{"id":9007199254740993,"amount":1.2300,"key":1,"key":2}'
  const formatted = '{\n  "id": 9007199254740993,\n  "amount": 1.2300,\n  "key": 1,\n  "key": 2\n}'
  await body.fill(source)
  await body.press('Control+Shift+f')
  await expect(body).toHaveValue(formatted)
  await body.press('Control+z')
  await expect(body).toHaveValue(source)
  await body.press('Control+y')
  await expect(body).toHaveValue(formatted)
  await expect(page.locator('.request-tab.active .dirty-dot')).toHaveCount(1)

  await body.fill('{"unfinished":')
  await page.getByRole('button', { name: 'JSON 정렬', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('JSON 형식을 확인하세요')
  await expect(body).toHaveValue('{"unfinished":')
  expect(
    await body.evaluate((input) =>
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
          isComposing: true,
        }),
      ),
    ),
  ).toBe(true)
  await expect(body).toHaveValue('{"unfinished":')

  await page.getByRole('radio', { name: 'Text', exact: true }).check()
  await body.fill('{}')
  await select(body, 1)
  await body.press('Enter')
  await expect(body).toHaveValue('{\n}')
  await body.press('Control+a')
  await paste(body, source)
  await expect(body).toHaveValue(source)
  await body.press('Tab')
  await expect(body).not.toBeFocused()
})

test('full JSON paste formats losslessly and survives sending, saving and restart', async () => {
  let page = await application.firstWindow()
  let body = page.getByRole('textbox', { name: '요청 본문', exact: true })
  const raw = '{"id":9007199254740993,"amount":1.2300,"key":1,"key":2,"items":["한글 { [ }",{},[]]}'
  const formatted = [
    '{',
    '  "id": 9007199254740993,',
    '  "amount": 1.2300,',
    '  "key": 1,',
    '  "key": 2,',
    '  "items": [',
    '    "한글 { [ }",',
    '    {},',
    '    []',
    '  ]',
    '}',
  ].join('\n')
  await body.focus()
  await paste(body, raw)
  await expect(body).toHaveValue(formatted)
  await body.press('Control+z')
  await expect(body).toHaveValue('')
  await body.press('Control+y')
  await expect(body).toHaveValue(formatted)

  await body.press('Control+a')
  await paste(body, '{"unfinished":')
  await expect(body).toHaveValue('{"unfinished":')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await body.fill('{"value":}')
  await select(body, 9)
  await paste(body, '{"nested":true}')
  await expect(body).toHaveValue('{"value":{"nested":true}}')
  await body.press('Control+a')
  await paste(body, '{"url":"{{baseUrl}}"}')
  await expect(body).toHaveValue('{\n  "url": "{{baseUrl}}"\n}')
  await body.press('Control+a')
  await paste(body, '{"count":{{count}}}')
  await expect(body).toHaveValue('{"count":{{count}}}')

  await body.press('Control+a')
  await paste(body, raw)
  await expect(body).toHaveValue(formatted)
  await body.press('Control+Enter')
  await expect(page.getByText('200 OK', { exact: true })).toBeVisible()
  const history = await page.evaluate(async () => {
    const state = await window.wook.load()
    return window.wook.getHistory(state.history[0].id)
  })
  expect(history!.request.body).toBe(formatted)
  expect(JSON.parse(history!.response.bodyText).body).toBe(formatted)
  await body.press('Control+s')
  await page.getByRole('textbox', { name: '저장 이름' }).fill('들여쓴 JSON 요청')
  await page.getByRole('dialog').getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await application.close()
  application = await launch()
  page = await application.firstWindow()
  await page
    .locator('.request-row')
    .filter({ hasText: '들여쓴 JSON 요청' })
    .locator('button')
    .first()
    .click()
  await page.getByRole('tab', { name: /^본문/ }).click()
  body = page.getByRole('textbox', { name: '요청 본문', exact: true })
  await expect(body).toHaveValue(formatted)
  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1440, 940),
  )
  await page.screenshot({ path: 'test-results/json-body-indentation.png' })

  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1000, 700),
  )
  await page.getByRole('button', { name: '앱 설정', exact: true }).click()
  await page.getByRole('slider', { name: '요청·응답 글자 크기' }).fill('150')
  await page.getByRole('button', { name: '설정 저장', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(body).toHaveCSS('font-size', '25.5px')
  await expect(body).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('Tab / Shift+Tab 들여쓰기 · Esc 다음 Tab으로 이동')).toBeInViewport()
  await expect(page.getByRole('button', { name: 'JSON 정렬', exact: true })).toBeInViewport()
  await expect(page.getByRole('button', { name: /^전송/ })).toBeInViewport()
  await page.screenshot({ path: 'test-results/json-body-indentation-compact.png' })
})
