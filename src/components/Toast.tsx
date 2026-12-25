import type { ReactNode } from 'react'

/**
 * 轻提示 (M3 snackbar 等价), 全站统一位置、圆角与配色。
 * 主题未导出 inverse 令牌, 用 on-surface / surface 反色; 底距抬过导航坞并叠加安全区。
 */
export function Toast({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="m3-body-medium"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed', bottom: 'calc(88px + env(safe-area-inset-bottom, 0px))', left: '50%', transform: 'translateX(-50%)',
        zIndex: 1100, width: 'max-content', maxWidth: 'calc(100vw - 32px)', padding: '10px 16px', borderRadius: 8,
        background: 'var(--md-on-surface)', color: 'var(--md-surface)',
      }}
    >
      {children}
    </div>
  )
}
