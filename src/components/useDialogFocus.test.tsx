import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AlertDialog } from './AlertDialog'
import { installBackHandler, useBackStack } from '../state/backStack'
import { UpdateChangelogDialog } from '../views/mine/UpdateChangelogDialog'

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})
afterEach(() => cleanup())

const state = { kind: 'available' as const, version: '9.9.9', changelog: '', url: 'https://example.invalid' }

function Host({ onDismiss }: { onDismiss: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>打开</button>
      {open && <UpdateChangelogDialog state={state} onDismiss={() => { onDismiss(); setOpen(false) }} onDownload={() => {}} onRetry={() => {}} />}
    </>
  )
}

describe('弹窗焦点管理', () => {
  it('移入焦点, Tab 不出弹窗, Escape 关闭后归还焦点', () => {
    const onDismiss = vi.fn()
    render(<Host onDismiss={onDismiss} />)
    const trigger = screen.getByRole('button', { name: '打开' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog')
    expect(document.activeElement).toBe(dialog)

    const buttons = dialog.querySelectorAll('button')
    buttons[buttons.length - 1].focus()
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
    expect(document.activeElement).toBe(buttons[0])

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(trigger)
  })

  it('浏览器返回只关掉弹窗: 页面栈不出栈, 当前历史条目补回', () => {
    const popped: unknown[] = []
    const off = installBackHandler((key) => popped.push(key))
    useBackStack.getState().reset()
    useBackStack.getState().push('jwImport')
    const onDismiss = vi.fn()
    render(<Host onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const hash = location.hash
    history.replaceState(null, '', '#/previous')
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(location.hash).toBe(hash)
    expect(useBackStack.getState().stack).toEqual(['jwImport'])
    expect(popped).toEqual([])
    // 弹窗已注销, 再返回才退页面
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    expect(popped).toEqual(['jwImport'])
    off()
    useBackStack.getState().reset()
  })

  it('嵌套时 Escape 只关闭最内层', () => {
    const outer = vi.fn(), inner = vi.fn()
    const tree = (nested: boolean) => (
      <AlertDialog title="外层" onDismiss={outer}>
        {nested && <AlertDialog title="内层" onDismiss={inner}>内容</AlertDialog>}
      </AlertDialog>
    )
    const view = render(tree(false))
    view.rerender(tree(true))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(inner).toHaveBeenCalledTimes(1)
    expect(outer).not.toHaveBeenCalled()
  })
})
