/**
 * 弹窗焦点管理: 打开时焦点移入、Tab 圈定在弹窗内、Escape 与浏览器返回关闭、关闭后归还焦点。
 * 返回的 ref 挂在带 role="dialog" 且 tabIndex={-1} 的节点上;调用方组件须随弹窗一起挂载和卸载。
 */

import { useEffect, useRef, useState } from 'react'
import { registerOverlay } from '../state/backStack'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export function useDialogFocus<T extends HTMLElement = HTMLDivElement>(onDismiss: () => void) {
  const ref = useRef<T>(null)
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  // 首次渲染时记下触发元素, 早于弹窗内 autoFocus 抢走焦点
  const [opener] = useState(() => document.activeElement as HTMLElement | null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.contains(document.activeElement)) dialog.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement
      // 嵌套弹窗时只由焦点所在的最内层响应
      if (event.defaultPrevented || !active || active.closest('[role="dialog"],[role="alertdialog"]') !== dialog) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        dismiss.current()
      } else if (event.key === 'Tab') {
        const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)]
        const first = items[0], last = items[items.length - 1]
        const wrap = event.shiftKey ? active === first || active === dialog : active === last
        if (items.length && !wrap) return
        event.preventDefault()
        ;(event.shiftKey ? last : first)?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    const unregister = registerOverlay(() => dismiss.current())
    return () => {
      unregister()
      document.removeEventListener('keydown', onKeyDown)
      opener?.focus()
    }
  }, [opener])
  return ref
}
