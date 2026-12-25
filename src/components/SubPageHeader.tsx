import { useTranslation } from 'react-i18next'
import { IconArrowBack } from './icons'

/** 子页顶栏 — 高 64, 返回钮 48, 标题 titleLarge, 与 SettingsScaffold 顶栏同规格。
 *  负边距抵消父容器的 16 内边距, 使返回钮与标题落在和 SettingsScaffold 相同的位置。 */
export function SubPageHeader({ title, onBack, disabled }: { title: string; onBack: () => void; disabled?: boolean }) {
  const { t } = useTranslation()
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, minHeight: 64, flexShrink: 0, margin: '-16px -12px 0' }}>
      <button
        type="button"
        data-glass-role="regular" data-glass-icon="true"
        onClick={onBack}
        disabled={disabled}
        aria-label={t('back', { defaultValue: '返回' })}
        style={{
          width: 48, height: 48, flexShrink: 0, padding: 0, borderRadius: 24, border: 'none', background: 'transparent',
          color: 'var(--md-on-surface)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        <IconArrowBack size={24} />
      </button>
      <h1 className="m3-title-large" style={{ margin: 0, minWidth: 0 }}>{title}</h1>
    </div>
  )
}
