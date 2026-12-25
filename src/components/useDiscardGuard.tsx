/** 有未保存改动时, 顶栏返回与浏览器返回先弹放弃确认。 */

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { registerOverlay } from '../state/backStack'
import { AlertDialog } from './AlertDialog'
import { DialogActionButtons } from './DialogActionButtons'

export function useDiscardGuard(dirty: boolean, leave: () => void) {
  const { t } = useTranslation()
  const [asking, setAsking] = useState(false)
  // 弹窗打开后由弹窗自身接管返回键, 这里只在弹窗关闭时占位
  useEffect(() => {
    if (!dirty || asking) return
    return registerOverlay(() => setAsking(true))
  }, [dirty, asking])
  return {
    requestLeave: () => { if (dirty) setAsking(true); else leave() },
    discardDialog: asking ? (
      <AlertDialog title={t('discard_changes_title')} onDismiss={() => setAsking(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="m3-body-medium">{t('discard_changes_body')}</p>
          <DialogActionButtons
            confirmText={t('discard_changes_confirm')}
            onConfirm={() => { setAsking(false); leave() }}
            dismissText={t('discard_changes_keep')}
            onDismiss={() => setAsking(false)}
            destructive
          />
        </div>
      </AlertDialog>
    ) : null,
  }
}
