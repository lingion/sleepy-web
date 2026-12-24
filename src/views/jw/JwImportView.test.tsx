import 'fake-indexeddb/auto'
import { beforeAll, afterEach, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { JwCapturePage } from './JwCapturePage'
import { JwImportView } from './JwImportView'
import { initI18n, prepareI18n } from '../../i18n'
import { SCHOOLS } from './schools'
import { JW_WEB_UNSUPPORTED } from '../../domain/jw/webPolicy'
import { db } from '../../data/db'
import { fetchViaProxy } from './proxyClient'
beforeAll(()=>initI18n('zh-CN'))
afterEach(()=>{cleanup();vi.restoreAllMocks()})
it.each(['supported','unverified','grad_unverified'])('学校状态 %s 一律提示且零网络零落库',async status=>{
  const fetcher=vi.fn(), network=vi.spyOn(globalThis,'fetch'), before=await db.courses.count()
  const school=SCHOOLS.find(s=>s.status===status)!
  expect(school).toBeTruthy()
  render(<JwImportView onBack={()=>{}} fetcher={fetcher}/> )
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:school.name}})
  fireEvent.click(screen.getAllByRole('option',{name:school.name})[0])
  expect(screen.getByRole('alertdialog').textContent).toContain(JW_WEB_UNSUPPORTED)
  expect(fetcher).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();expect(await db.courses.count()).toBe(before)
})
it('直接 URL 与旧客户端无法绕过',async()=>{
  const network=vi.fn()
  render(<JwImportView onBack={()=>{}}/> )
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'https://jw.example.edu.cn/login'}})
  fireEvent.click(screen.getByRole('option',{name:'直接用此 URL 登录'}))
  expect(screen.getByText(JW_WEB_UNSUPPORTED)).toBeTruthy()
  const result=await fetchViaProxy('https://jw.example.edu.cn',{},network)
  expect(result.ok).toBe(false);expect(network).not.toHaveBeenCalled()
})

it('旧捕获组件直接挂载也没有登录、抓取或写库入口',()=>{
  const fetcher=vi.fn(),onHtml=vi.fn(),open=vi.spyOn(window,'open')
  render(<JwCapturePage school={SCHOOLS[0]} fetcher={fetcher} onHtml={onHtml} onFetchError={()=>{}} />)
  expect(screen.getByRole('alert').textContent).toBe('网页暂不支持教务导入，请使用安卓版导入')
  expect(screen.queryByRole('button')).toBeNull();expect(screen.queryByRole('link')).toBeNull()
  expect(fetcher).not.toHaveBeenCalled();expect(onHtml).not.toHaveBeenCalled();expect(open).not.toHaveBeenCalled()
})

it('不支持说明、对话框名称和按钮跟随界面语言', async () => {
  await prepareI18n('en')
  try {
    render(<JwImportView onBack={()=>{}}/>)
    fireEvent.change(screen.getByRole('searchbox'),{target:{value:'https://jw.example.edu.cn/login'}})
    fireEvent.click(document.querySelector('[role="option"]')!)
    const dialog = screen.getByRole('alertdialog', { name: 'Academic Import' })
    expect(dialog.textContent).toContain('Academic import is not supported on the web')
    expect(screen.getByRole('button', { name: 'Got it' })).toBeTruthy()
  } finally {
    await prepareI18n('zh-CN')
  }
})
