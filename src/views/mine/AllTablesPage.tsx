/**
 * AllTablesPage — 全部课表 (AllTablesScreen.kt 1:1)。从 MineView.tsx 拆出。
 * 列表 + 设为默认 + 复制 + 进入 EditTable (走返回栈, MainActivity:317 pushOverlay(EditTable))。
 * EditTable 是本页内的子层: editingId 局部态 + push('editTable') 让浏览器返回先收回编辑页。
 */

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import i18next from 'i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../data/db'
import { installBackHandler, useBackStack } from '../../state/backStack'
import { abandonPendingTable, beginNewTable, usePendingTable } from '../../state/pendingTable'
import { computeCurrentWeek } from '../ScheduleView'
import { EditTableView } from '../EditTableView'
import { duplicateTable, setDefault } from '../../data/repository'
import { IconCheckCircle, IconContentCopy, IconSettings, IconAdd } from '../../components/icons'
import { AlertDialog } from '../../components/AlertDialog'
import { Toast } from '../../components/Toast'
import { DialogActionButtons } from '../../components/DialogActionButtons'
import type { Table } from '../../data/types'
import { SettingsScaffold } from './shared'


export function AllTablesPage({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const tables = useLiveQuery(() => db.timetables.orderBy('id').toArray(), []) ?? []
  const selectedId = useLiveQuery(async () => (await db.timetables.where('isDefault').equals(1).first())?.id)
  const [copying, setCopying] = useState<Table | null>(null)
  const [copyName, setCopyName] = useState('')
  const [copyError, setCopyError] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const push = useBackStack((s) => s.push)
  const back = useBackStack((s) => s.pop)
  const pendingId = usePendingTable((s) => s.pendingId)
  const [toast, setToast] = useState('')

  useEffect(() => {
    if (toast === '') return
    const id = window.setTimeout(() => setToast(''), TOAST_MS)
    return () => window.clearTimeout(id)
  }, [toast])

  // EditTable 走返回栈 (MainActivity:317 pushOverlay(EditTable)) — 此前 editingId 是纯局部态,
  // 浏览器返回只弹历史不收回页面, 且底栏在编辑页仍露出来 (违反 overlay 不变量)。
  useEffect(() => installBackHandler((key) => {
    if (key === 'editTable') setEditingId(null)
  }), [])

  if (editingId !== null) {
    return (
      <EditTableView
        tableId={editingId}
        pendingNewTableId={pendingId}
        onBack={() => { back(); setEditingId(null) }}
        onDiscardPending={() => { void abandonPendingTable(); back(); setEditingId(null) }}
        onSaved={() => { back(); setEditingId(null) }}
        onDeleted={() => { back(); setEditingId(null) }}
      />
    )
  }

  return (
    <SettingsScaffold title={t('all_tables')} onBack={onBack}>
      {copying && <AlertDialog glassRole={false} title={t('all_tables_duplicate', '复制课表')} onDismiss={() => setCopying(null)} buttons={<DialogActionButtons dismissText={t('cancel')} onDismiss={() => setCopying(null)} confirmText={t('confirm', '确定')} onConfirm={() => {
        if (!copyName.trim()) { setCopyError(t('table_name_required', '请输入课表名称')); return }
        void duplicateTable(copying.id, copyName).then(() => setCopying(null)).catch(() => setCopyError(t('save_failed', '保存失败，请重试')))
      }} />}>
        <input aria-label={t('table_name', '课表名称')} value={copyName} autoFocus onChange={e => setCopyName(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: 12, borderRadius: 12, background: 'var(--md-surface-container)', color: 'var(--md-on-surface)', border: '1px solid var(--md-outline)' }} />
        {copyError && <p role="alert">{copyError}</p>}
      </AlertDialog>}
      <div style={{ height: 4 }} />
      {tables.map((tb: Table) => {
        const isCurrent = tb.id === selectedId
        return (
          <div
            key={tb.id}
            onClick={() => {
              if (!isCurrent) void setDefault(tb.id).then(() => setToast(t('all_tables_set_current_done', { v1: tb.name })))
            }}
            style={{
              display: 'flex', alignItems: 'center', gap: 12, padding: 14, cursor: 'pointer', borderRadius: 16,
              background: isCurrent ? 'var(--md-primary-container)' : 'var(--md-surface-container)',
            }}
          >
            <button data-glass-plain type="button" aria-current={isCurrent ? 'true' : undefined} style={rowMainStyle}>
              {isCurrent ? (
                <span style={{ color: 'var(--md-primary)', flexShrink: 0 }}><IconCheckCircle size={24} /></span>
              ) : (
                <span style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--md-outline-variant)', flexShrink: 0 }} />
              )}
              <span style={{ display: 'block', flex: 1, minWidth: 0 }}>
                <span className="m3-title-small" style={{ display: 'block', fontWeight: 600, color: isCurrent ? 'var(--md-on-primary-container)' : 'var(--md-on-surface)' }}>{tb.name}</span>
                <span className="m3-body-small" style={{ display: 'block', color: isCurrent ? 'color-mix(in srgb, var(--md-on-primary-container) 70%, transparent)' : 'var(--md-on-surface-variant)' }}>
                  {isCurrent ? formatWeekLine(tb) : startDateLine(tb)}
                </span>
                {tb.createdAt > 0 && (
                  <span className="m3-body-small" style={{ display: 'block', color: isCurrent ? 'color-mix(in srgb, var(--md-on-primary-container) 70%, transparent)' : 'var(--md-on-surface-variant)' }}>
                    {formatCreatedAt(tb.createdAt)}
                  </span>
                )}
              </span>
            </button>
            <button data-glass-role="regular" data-glass-icon="true"
              onClick={(e) => { e.stopPropagation(); setCopying(tb); setCopyError(''); let suffix = 2; while (tables.some(t => t.name === `${tb.name}${suffix}`)) suffix++; setCopyName(`${tb.name}${suffix}`) }}
              aria-label={t('all_tables_duplicate')}
              style={iconBtnStyle}
            >
              <IconContentCopy size={20} />
            </button>
            <button data-glass-role="regular" data-glass-icon="true"
              onClick={(e) => { e.stopPropagation(); push('editTable'); setEditingId(tb.id) }}
              aria-label={t('action_settings')}
              style={iconBtnStyle}
            >
              <IconSettings size={20} />
            </button>
          </div>
        )
      })}
      <button data-glass-role="tinted" data-glass-tint="var(--md-secondary-container)"
        onClick={() => {
          // 待保存新建 (MainActivity:311-317): 建空表不切选中 → EditTable, 不保存返回即丢弃
          void beginNewTable().then((id) => { push('editTable'); setEditingId(id) })
        }}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          height: 48, borderRadius: 16, cursor: 'pointer', border: 'none', width: '100%',
          background: 'var(--md-secondary-container)', color: 'var(--md-on-secondary-container)',
        }}
      >
        <IconAdd size={20} />
        <span className="m3-label-large">{t('all_tables_new')}</span>
      </button>
      {toast !== '' && <Toast>{toast}</Toast>}
    </SettingsScaffold>
  )
}

const TOAST_MS = 2000

/** 行主体按钮: 只提供焦点与读屏语义, 点击冒泡给整行处理 */
const rowMainStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, border: 'none', padding: 0,
  background: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
}

const iconBtnStyle: React.CSSProperties = {
  width: 48, height: 48, borderRadius: 24, border: 'none', background: 'transparent',
  color: 'var(--md-on-surface-variant)', cursor: 'pointer', display: 'flex',
  alignItems: 'center', justifyContent: 'center', flexShrink: 0,
}

function formatWeekLine(tb: Table): string {
  return t2('current_table_week', { v1: computeCurrentWeek(tb.startDate, tb.maxWeek || 20) })
}
function startDateLine(tb: Table): string {
  return t2('table_start_date', { v1: tb.startDate || '—' })
}
function formatCreatedAt(ms: number): string {
  const d = new Date(ms)
  const p = (x: number) => String(x).padStart(2, '0')
  return t2('table_created_at', { v1: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` })
}
/** AllTables 行副标题专用 — 组件顶层外禁 hook, 用 i18next 实例轻量包装 */
function t2(key: string, opts?: Record<string, unknown>): string {
  return i18next.t(key, opts)
}
