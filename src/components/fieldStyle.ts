import type { CSSProperties } from 'react'

/** 行内紧凑输入框: 与 FilledTextField 同一套填充底色与圆角 */
export const compactFieldStyle: CSSProperties = {
  background: 'var(--md-surface-container-highest)',
  color: 'var(--md-on-surface)',
  border: 'none',
  borderRadius: 12,
  padding: '10px 12px',
  fontSize: 14,
}
