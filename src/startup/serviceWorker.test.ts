import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { injectServiceWorker, precacheList } from './precacheServiceWorker.mjs'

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

describe('service worker 预缓存', () => {
  it('清单含脚本和样式, 不含院校目录分包与其他资产', () => {
    expect(precacheList({
      a: { type: 'chunk', fileName: 'assets/index.js', modules: { '/repo/src/main.tsx': {} } },
      b: { type: 'chunk', fileName: 'assets/ImportView.js', modules: { '/repo/src/views/jw/schools.json': {} } },
      c: { type: 'asset', fileName: 'assets/index.css' },
      d: { type: 'asset', fileName: 'index.html' },
    })).toEqual(['./assets/index.css', './assets/index.js'])
  })

  it('安装时缓存注入的清单和首页, 激活时清掉旧版本桶', async () => {
    const worker = loadWorker(injectServiceWorker(source, 'abc', ['./assets/index.js']), { ok: true })
    let done: Promise<unknown> | undefined
    const event = { waitUntil: (value: Promise<unknown>) => { done = value } }
    worker.listeners.install(event)
    await done
    expect(worker.addAll).toHaveBeenCalledWith(['./assets/index.js'])
    expect(worker.add).toHaveBeenCalledTimes(1)

    worker.caches.keys.mockResolvedValue(['sleepy-v1-assets', 'sleepy-v2-abc-assets'])
    worker.listeners.activate(event)
    await done
    expect(worker.remove.mock.calls).toEqual([['sleepy-v1-assets']])
  })
})
