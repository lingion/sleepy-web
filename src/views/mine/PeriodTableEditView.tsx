/**
 * PeriodTableEditView — PeriodTableEditScreen.kt 1:1 移植 (issue#40)。
 * 名称 + 时间节次表 (与 EditTableView 共用 TimeSlotSection) + 保存前预览 (受影响的绑定课表
 * 时间变化) + 复制/分享/删除。
 * 新建未保存 = 返回时丢弃 (与课表侧 pendingNewTableId 同款 §4.2 语义)。
 */

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../data/db'
import {
  getPeriodTable,
  updatePeriodTableContent,
  deletePeriodTable,
  getCourses,
  copyPeriodTableAs,
} from '../../data/repository'
import {
  parseTimeSlotRows,
  buildTimeJsonFromRows,
  type TimeSlotRow,
} from '../../domain/timeTable'
import {
  decodeSmartConfig,
  encodeSmartConfig,
  inferSmartConfig,
  type SmartPeriodConfig,
} from '../../domain/smartPeriod'
import { previewPeriodTableChange } from '../../domain/periodTablePreview'
import { validatePeriodRows, periodValidationMessage } from '../../domain/periodValidation'
import { resolveAutoPeriodConfig } from '../../domain/periodEditor'
import { suggestUniqueName } from './periodTableNames'
import { TimeSlotSection } from './TimeSlotSection'
import { SettingsScaffold } from './shared'
import {
  IconCheck, IconContentCopy, IconDelete, IconShare,
} from '../../components/icons'
import { AlertDialog } from '../../components/AlertDialog'
import { DialogActionButtons } from '../../components/DialogActionButtons'
import { FilledTextField } from '../../components/FilledTextField'
import {
  exportPeriodTableShareText, exportPeriodTableJson,
} from '../../domain/import/sleepyNativeExporter'
import { downloadFile, copyText } from './periodTableIo'
import type { PeriodTable, Course } from '../../data/types'
import { useDialogFocus } from '../../components/useDialogFocus'

export function PeriodTableEditView({
  id,
  unsavedNew = false,
  onBack,
  onSaved,
}: {
  id: number
  unsavedNew?: boolean
  onBack: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const periodTable = useLiveQuery(() => getPeriodTable(id), [id])
  const allTables = useLiveQuery(() => db.timetables.toArray(), []) ?? []

  const [name, setName] = useState<string | null>(null)
  const [rowsDraft, setRowsDraft] = useState<TimeSlotRow[] | null>(null)
  const [smartConfig, setSmartConfig] = useState<SmartPeriodConfig | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [timeSlotsExpanded, setTimeSlotsExpanded] = useState(true)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleteBlockedMsg, setDeleteBlockedMsg] = useState<string | null>(null)
  const [showCopyDialog, setShowCopyDialog] = useState(false)
  const [copyName, setCopyName] = useState('')
  const [showShareSheet, setShowShareSheet] = useState(false)
  const [pendingPreview, setPendingPreview] = useState<{
    updated: PeriodTable
    changedCourses: Array<{ courseName: string; startNode: number; step: number; oldTime: string | null; newTime: string | null; changedNodes: number[] }>
    unchangedCount: number
  } | null>(null)

  // 表异步到达后再初始化受控值
  if (periodTable && name === null) setName(periodTable.name)
  if (periodTable && rowsDraft === null) setRowsDraft(parseTimeSlotRows(periodTable.timeJson))
  if (periodTable && smartConfig === null) {
    setSmartConfig(
      resolveAutoPeriodConfig(parseTimeSlotRows(periodTable.timeJson), decodeSmartConfig(periodTable.smartConfigJson)) ?? inferSmartConfig(parseTimeSlotRows(periodTable.timeJson))
    )
  }

  if (!periodTable || name === null || rowsDraft === null || smartConfig === null) {
    return <div style={{ padding: 24 }} />
  }

  const pt = periodTable
  const tableName = name

  const handleBack = async () => {
    // 未保存的新表 → 丢弃残留行 (Android discardNewPeriodTable)
    if (unsavedNew) await deletePeriodTable(pt.id, true)
    onBack()
  }

  const handleSave = async (newRows: TimeSlotRow[]) => {
    // ref sleepy#289: 与 Android validatePeriodRows 同构 — 重复编号/格式/倒挂/相邻重叠
    const validation = validatePeriodRows(newRows)
    if (validation.kind !== 'valid') {
      setError(periodValidationMessage(validation, (k, o) => t(k, o)))
      return
    }
    setError(null)
    const newTimeJson = buildTimeJsonFromRows(newRows)
    const smartJson = encodeSmartConfig(smartConfig)
    const updated: PeriodTable = {
      ...pt,
      name: tableName.trim() === '' ? pt.name : tableName,
      nodesPerDay: newRows.length,
      timeJson: newTimeJson,
      smartConfigJson: smartJson,
    }
    if (updated.timeJson === pt.timeJson && updated.smartConfigJson === pt.smartConfigJson && updated.name === pt.name && updated.nodesPerDay === pt.nodesPerDay) {
      // 无变化 — 直接关闭
      onSaved()
      return
    }
    // 预览: 全部绑定课表的时间变化
    const boundIds = allTables.filter((tb) => tb.periodTableId === pt.id).map((tb) => tb.id)
    const allCourses: Course[] = []
    for (const id of boundIds) {
      const cs = await getCourses(id)
      allCourses.push(...cs)
    }
    const pv = previewPeriodTableChange(pt.timeJson, newTimeJson, allCourses)
    setPendingPreview({
      updated,
      changedCourses: pv.changed,
      unchangedCount: pv.unchangedCount,
    })
  }

  const handleShare = async (kind: 'native' | 'json') => {
    setShowShareSheet(false)
    if (kind === 'native') {
      const text = exportPeriodTableShareText(pt)
      try {
        await copyText(text)
      } catch {
        await downloadFile(`sleepy_pt_${pt.name}.sleepy`, text, 'text/plain')
      }
    } else {
      const text = exportPeriodTableJson(pt)
      await downloadFile(`sleepy_pt_${pt.name}.json`, text, 'application/json')
    }
  }

  const handleCopy = async () => {
    const courseNames = allTables.map((tb) => tb.name)
    const periodNames = (await db.periodTables.toArray()).map((p) => p.name)
    setCopyName(suggestUniqueName(pt.name,courseNames,periodNames))
    setShowCopyDialog(true)
  }

  const handleDelete = async () => {
    setShowDeleteConfirm(false)
    const ok = await deletePeriodTable(pt.id)
    if (ok) {
      onSaved()
    } else {
      const bound = allTables.filter((tb) => tb.periodTableId === pt.id).length
      setDeleteBlockedMsg(t('period_table_delete_blocked', { v1: bound }))
    }
  }

  return (
    <SettingsScaffold title={t('period_tables_title')} onBack={handleBack} gap={14} actions={<TopBar
        onShare={() => setShowShareSheet(true)}
        onCopy={handleCopy}
      />}>
      {/* 名称 */}
      <div style={{ padding: 16, borderRadius: 28, background: 'var(--md-surface-container)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <FilledTextField
          label={t('period_table_name_label')}
          value={name}
          onChange={setName}
        />
      </div>
      {/* 节次时间表 — Android PeriodTableEditScreen.kt:116 禁作息表间取入, 无第三 Tab */}
      <TimeSlotSection
        expanded={timeSlotsExpanded}
        onToggle={() => setTimeSlotsExpanded((v) => !v)}
        rows={rowsDraft}
        onRowsChange={(rows) => {
          setRowsDraft(rows)
          setSmartConfig(resolveAutoPeriodConfig(rows, smartConfig) ?? smartConfig)
        }}
        smartConfig={smartConfig}
        onSmartConfigChange={setSmartConfig}
      />
      {error && (
        <div role="alert" className="m3-body-medium" style={{ color: 'var(--md-error)' }}>{error}</div>
      )}
      {/* 保存 — Buttons.ctaHeight 56 / shape large r16 */}
      <button data-glass-role="tinted" data-glass-tint="var(--md-primary)"
        onClick={() => handleSave(rowsDraft)}
        style={{
          height: 56, borderRadius: 16, border: 'none', cursor: 'pointer',
          background: 'var(--md-primary)', color: 'var(--md-on-primary)', fontWeight: 600,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}
      >
        <IconCheck size={18} /> {t('edit_table_save')}
      </button>
      {/* 删除 (新建未保存的表不显示 — 退出即丢弃) — Buttons.regularHeight 48 / r16 */}
      {!unsavedNew && (
        <button data-glass-role="tinted" data-glass-tint="var(--md-error-container)"
          onClick={() => setShowDeleteConfirm(true)}
          style={{
            height: 48, borderRadius: 16, border: 'none', cursor: 'pointer',
            background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', fontWeight: 600,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}
        >
          <IconDelete size={18} /> {t('period_table_delete_confirm')}
        </button>
      )}

      {/* 保存前预览确认弹窗 */}
      {pendingPreview && (
        <PreviewConfirmDialog
          boundCount={allTables.filter((tb) => tb.periodTableId === pt.id).length}
          changedCourses={pendingPreview.changedCourses}
          unchangedCount={pendingPreview.unchangedCount}
          onDismiss={() => setPendingPreview(null)}
          onConfirm={async () => {
            const toSave = pendingPreview.updated
            setPendingPreview(null)
            await updatePeriodTableContent(toSave)
            onSaved()
          }}
        />
      )}

      {/* 删除确认弹窗 */}
      {showDeleteConfirm && (
        <ConfirmDialog
          title={t('period_table_delete_confirm')}
          body={<div className="m3-body-medium" style={{ color: 'var(--md-on-surface-variant)' }}>
            <p style={{ margin: 0 }}>{t('period_table_delete_msg_body', { v1: pt.name })}</p>
            {allTables.some(tb => tb.periodTableId === pt.id) && <p>{t('period_table_delete_bound_hint', { v1: allTables.filter(tb => tb.periodTableId === pt.id).length })}</p>}
          </div>}
          confirmText={t('delete')}
          destructive
          onConfirm={handleDelete}
          onDismiss={() => setShowDeleteConfirm(false)}
        />
      )}

      {/* 删除被绑定拦截 */}
      {deleteBlockedMsg && (
        <ConfirmDialog
          title={t('period_table_delete_confirm')}
          body={<p className="m3-body-medium" style={{ color: 'var(--md-on-surface-variant)', margin: 0 }}>{deleteBlockedMsg}</p>}
          confirmText={t('ok')}
          dismissText={null}
          onConfirm={() => setDeleteBlockedMsg(null)}
          onDismiss={() => setDeleteBlockedMsg(null)}
        />
      )}

      {/* 复制命名框 */}
      {showCopyDialog && (
        <ConfirmDialog
          title={t('period_table_copy_dialog_title')}
          body={
            <FilledTextField
              label={t('period_table_name_label')}
              value={copyName}
              onChange={setCopyName}
            />
          }
          confirmText={t('ok')}
          confirmDisabled={copyName.trim() === ''}
          onConfirm={async () => {
            setShowCopyDialog(false)
            await copyPeriodTableAs(pt.id, copyName)
            onSaved()
          }}
          onDismiss={() => setShowCopyDialog(false)}
        />
      )}

      {/* 分享底部弹窗 */}
      {showShareSheet && (
        <ShareSheet onSelect={handleShare} onDismiss={() => setShowShareSheet(false)} />
      )}
    </SettingsScaffold>
  )
}

function TopBar({ onShare, onCopy }: { onShare: () => void; onCopy: () => void }) {
  const { t } = useTranslation()
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
      <button data-glass-role="regular" data-glass-icon="true"
        aria-label={t('period_table_share_sheet_title')}
        onClick={onShare}
        style={{
          width: 48, height: 48, borderRadius: 24, border: 'none', background: 'transparent',
          color: 'var(--md-on-background)', cursor: 'pointer', display: 'inline-flex',
          alignItems: 'center', justifyContent: 'center',
        }}
      ><IconShare size={20} /></button>
      <button data-glass-role="regular" data-glass-icon="true"
        aria-label={t('period_table_copy')}
        onClick={onCopy}
        style={{
          width: 48, height: 48, borderRadius: 24, border: 'none', background: 'transparent',
          color: 'var(--md-on-background)', cursor: 'pointer', display: 'inline-flex',
          alignItems: 'center', justifyContent: 'center',
        }}
      ><IconContentCopy size={20} /></button>
    </div>
  )
}

function PreviewConfirmDialog({
  boundCount, changedCourses, unchangedCount, onConfirm, onDismiss,
}: {
  boundCount: number
  changedCourses: Array<{ courseName: string; startNode: number; step: number; oldTime: string | null; newTime: string | null; changedNodes: number[] }>
  unchangedCount: number
  onConfirm: () => void
  onDismiss: () => void
}) {
  const { t } = useTranslation()
  return (
      <AlertDialog title={t('period_table_save_preview_title')} onDismiss={onDismiss}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div>{t('period_table_preview_summary', { v1: boundCount, v2: changedCourses.length, v3: unchangedCount })}</div>
          {changedCourses.slice(0, 8).map((ch, i) => {
            const tag = ch.changedNodes.length === 1
              ? t('course_node_format', { v1: String(ch.changedNodes[0]) })
              : `${ch.changedNodes[0]}-${ch.changedNodes[ch.changedNodes.length - 1]}`
            return (
              <div key={i} className="m3-body-small" style={{ color: 'var(--md-on-surface)' }}>
                {ch.courseName}({tag}): {ch.oldTime ?? '?'} → {ch.newTime ?? '?'}
              </div>
            )
          })}
          {changedCourses.length > 8 && (
            <div className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>
              {t('period_table_preview_more', { v1: changedCourses.length - 8 })}
            </div>
          )}
          <div style={{ height: 12 }} />
          <DialogActionButtons
            confirmText={t('period_table_preview_confirm')}
            onConfirm={onConfirm}
            dismissText={t('cancel')}
            onDismiss={onDismiss}
          />
        </div>
      </AlertDialog>
  )
}

function ConfirmDialog({
  title, body, confirmText, dismissText, confirmDisabled, destructive, onConfirm, onDismiss,
}: {
  title: string
  body: React.ReactNode
  confirmText: string
  /** null = 单键弹窗 (Android 绑定拦截「知道了」无取消位) */
  dismissText?: string | null
  confirmDisabled?: boolean
  destructive?: boolean
  onConfirm: () => void
  onDismiss: () => void
}) {
  const { t } = useTranslation()
  const dis = dismissText === null ? null : (dismissText ?? t('cancel'))
  return (
    <AlertDialog title={title} onDismiss={onDismiss}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {body}
        <DialogActionButtons
          confirmText={confirmText}
          onConfirm={onConfirm}
          {...(dis != null ? { dismissText: dis, onDismiss } : {})}
          destructive={destructive === true}
          confirmEnabled={confirmDisabled !== true}
        />
      </div>
    </AlertDialog>
  )
}

function ShareSheet({ onSelect, onDismiss }: { onSelect: (kind: 'native' | 'json') => void; onDismiss: () => void }) {
  const dialogRef = useDialogFocus(onDismiss)
  const { t } = useTranslation()
  return (
    <div
      onClick={onDismiss}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'color-mix(in srgb, var(--md-scrim) 40%, transparent)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: 16,
      }}
    >
      <div data-glass-role="menu" data-glass-motion="static"
        ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 480, width: '100%', display: 'flex', flexDirection: 'column', gap: 8, padding: 12, marginBottom: 16, borderRadius: 28, background: 'var(--md-surface-container-high)', color: 'var(--md-on-surface)' }}
      >
        <h3 className="m3-title-medium" style={{ margin: '4px 8px' }}>{t('period_table_share_sheet_title')}</h3>
        <button data-glass-plain
          onClick={() => onSelect('native')}
          style={{
            padding: 14, borderRadius: 12, border: 'none', cursor: 'pointer', textAlign: 'left',
            background: 'var(--md-surface-container-high)', color: 'var(--md-on-surface)', fontSize: 14, fontWeight: 500,
          }}
        >
          <div>{t('period_table_share_native_title')}</div>
          <div className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>{t('period_table_share_native_sub')}</div>
        </button>
        <button data-glass-plain
          onClick={() => onSelect('json')}
          style={{
            padding: 14, borderRadius: 12, border: 'none', cursor: 'pointer', textAlign: 'left',
            background: 'var(--md-surface-container-high)', color: 'var(--md-on-surface)', fontSize: 14, fontWeight: 500,
          }}
        >
          <div>{t('period_table_share_json_title')}</div>
          <div className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>{t('period_table_share_json_sub')}</div>
        </button>
        <button data-glass-plain onClick={onDismiss} style={{
          padding: 10, borderRadius: 12, border: 'none', cursor: 'pointer',
          background: 'transparent', color: 'var(--md-on-surface-variant)', fontSize: 13,
        }}>{t('cancel')}</button>
      </div>
    </div>
  )
}
