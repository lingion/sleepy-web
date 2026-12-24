import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const source = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')

type Listener = (event: any) => void

function loadWorker(code: string, response: { ok: boolean }) {
  const listeners: Record<string, Listener> = {}
  const put = vi.fn(), add = vi.fn(), addAll = vi.fn(), remove = vi.fn()
  const caches = {
    open: vi.fn(async () => ({ put, add, addAll })),
    match: vi.fn(async () => undefined),
    keys: vi.fn(async (): Promise<string[]> => []),
    delete: remove,
  }
  const self = {
    location: { origin: 'https://example.invalid' },
    addEventListener: (type: string, listener: Listener) => { listeners[type] = listener },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  }
  const res = { ...response, clone: () => ({}) }
  new Function('self', 'caches', 'fetch', 'Request', code)(self, caches, async () => res, class { constructor(public url: string) {} })
  return { listeners, put, add, addAll, remove, caches }
}

async function navigate(ok: boolean) {
  const worker = loadWorker(source, { ok })
  let responded: Promise<unknown> | undefined
  worker.listeners.fetch({
    request: { method: 'GET', mode: 'navigate', url: 'https://example.invalid/' },
    respondWith: (value: Promise<unknown>) => { responded = value },
  })
  await responded
  await Promise.resolve()
  return worker
}

describe('service worker 导航缓存', () => {
  it('错误状态的页面不进缓存', async () => {
    expect((await navigate(false)).put).not.toHaveBeenCalled()
  })

  it('成功的页面进缓存', async () => {
    expect((await navigate(true)).put).toHaveBeenCalledTimes(1)
  })
})
