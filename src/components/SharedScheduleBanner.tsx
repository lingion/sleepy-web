import { useTranslation } from 'react-i18next'

export function SharedScheduleBanner({
  tableName,
  courseCount,
  saving,
  onSave,
  onExit,
}: {
  tableName: string
  courseCount: number
  saving: boolean
  onSave: () => void
  onExit: () => void
}) {
  const { t } = useTranslation()
  return (
    <div
      role="region"
      aria-label={t('shared_preview_banner_label', '临时分享课表预览')}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '10px 16px calc(10px + env(safe-area-inset-bottom, 0px))',
        background: 'var(--md-secondary-container)',
        color: 'var(--md-on-secondary-container)',
        borderTop: '1px solid var(--md-outline-variant)',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 200px', overflow: 'hidden' }}>
        <span
          className="m3-label-small"
          style={{
            padding: '2px 8px',
            borderRadius: 999,
            background: 'var(--md-primary)',
            color: 'var(--md-on-primary)',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {t('shared_preview_badge', '临时分享')}
        </span>
        <span
          className="m3-title-small"
          style={{
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontWeight: 600,
          }}
          title={tableName}
        >
          {tableName}
        </span>
        <span
          className="m3-label-small"
          style={{ opacity: 0.8, whiteSpace: 'nowrap', flexShrink: 0 }}
        >
          {t('shared_preview_course_count', { v1: courseCount, defaultValue: `${courseCount} 门课` })}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 'auto' }}>
        <button
          type="button"
          className="m3-button-filled"
          disabled={saving}
          onClick={onSave}
          style={{
            minHeight: 34,
            padding: '0 12px',
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          {saving
            ? t('shared_preview_saving', '保存中…')
            : t('shared_preview_save', '保存到我的课表')}
        </button>
        <button
          type="button"
          onClick={onExit}
          disabled={saving}
          style={{
            minHeight: 34,
            padding: '0 12px',
            borderRadius: 999,
            border: '1px solid var(--md-outline)',
            background: 'transparent',
            color: 'var(--md-on-secondary-container)',
            cursor: 'pointer',
            fontSize: 13,
            fontWeight: 500,
            whiteSpace: 'nowrap',
          }}
        >
          {t('shared_preview_exit', '退出预览')}
        </button>
      </div>
    </div>
  )
}

export function SharedScheduleErrorView({
  message,
  onExit,
}: {
  message: string
  onExit: () => void
}) {
  const { t } = useTranslation()
  return (
    <main
      style={{
        minHeight: '100%',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: 'var(--md-background)',
      }}
    >
      <div
        role="alert"
        className="m3-card"
        style={{
          maxWidth: 440,
          width: '100%',
          padding: 24,
          display: 'grid',
          gap: 12,
        }}
      >
        <h2 className="m3-headline-small" style={{ margin: 0 }}>
          {t('shared_preview_error_title', '无法打开分享课表')}
        </h2>
        <p className="m3-body-medium" style={{ margin: 0, color: 'var(--md-on-surface-variant)' }}>
          {message}
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
          <button
            type="button"
            className="m3-button-filled"
            onClick={onExit}
            style={{ minHeight: 40, padding: '0 20px', borderRadius: 999 }}
          >
            {t('shared_preview_back_to_mine', '进入我的课表')}
          </button>
        </div>
      </div>
    </main>
  )
}
