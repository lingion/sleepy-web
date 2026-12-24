/**
 * EditTableView — Kotlin EditTableScreen.kt 1:1 移植
 * 基础信息(名称/起始周一/总周数) + 可折叠节次时间表 + 保存(节次重映射) + 删除(明示课数)。
 * 保存走 updateTableRemappingCourses (issue#28 P3: timeJson 变了课程节次自适应)。
 */

import { useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { IconCheck, IconDelete } from '../components/icons'
import { AlertDialog } from '../components/AlertDialog'
import { DialogActionButtons } from '../components/DialogActionButtons'
import { Switch } from './mine/shared'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../data/db'
import type { PeriodTable, Table } from '../data/types'
import { usePendingTable } from '../state/pendingTable'
import {
  updateTableRemappingCourses,
  deleteTable,
  countCourses,
  loadPeriodTables,
  updateBoundTableSettings,
  updateTableMetadataAndBind,
  executePolicyAndSave,
  getTablesBoundTo,
  setTableReminderEnabled,
} from '../data/repository'
import { resolveReminderTableScope } from '../domain/reminders/tableScope'
import { undoManager } from '../data/undoStore'
import { EditPolicyState, SchedulePolicy } from '../domain/schedulePolicy'
import { validatePeriodRows, periodValidationMessage } from '../domain/periodValidation'
import { ScheduleConflictBottomSheet, PendingPolicyBanner } from './mine/ScheduleConflictSheet'
import {
  parseTimeSlotRows,
  buildTimeJsonFromRows,
  type TimeSlotRow,
} from '../domain/timeTable'
import {
  decodeSmartConfig,
  encodeSmartConfig,
  inferSmartConfig,
  type SmartPeriodConfig,
} from '../domain/smartPeriod'
import { normalizeStartDateToMonday } from './importExportUtils'
import { TimeSlotSection } from './mine/TimeSlotSection'
import { resolveAutoPeriodConfig } from '../domain/periodEditor'
import { SubPageHeader } from '../components/SubPageHeader'
import { useDiscardGuard } from '../components/useDiscardGuard'

/** 总周数上限, 与原生格式导入的钳制范围一致 */
const MAX_WEEK_LIMIT = 60

type RebindPolicy = Exclude<SchedulePolicy, SchedulePolicy.NONE>

/** 编辑区内容与目标作息表是否不同; 按编辑区载入时的同一套归一化比较 */
function scheduleDiffers(target: PeriodTable, timeJson: string, smartConfigJson: string): boolean {
  const rows = parseTimeSlotRows(target.timeJson)
  const config = resolveAutoPeriodConfig(rows, decodeSmartConfig(target.smartConfigJson)) ?? inferSmartConfig(rows)
  return buildTimeJsonFromRows(rows) !== timeJson || encodeSmartConfig(config) !== smartConfigJson
}

/** normalizeStartDate — DateUtils.kt: 任意日期归一到该周周一 */
function normalizeStartDate(raw: string): string {
  return normalizeStartDateToMonday(raw)
}

export function EditTableView({
  tableId,
  pendingNewTableId = null,
  onBack,
  onDiscardPending,
  onSaved,
  onDeleted,
}: {
  tableId?: number
  /** 非空 = 这张表刚建出来还没保存 (MainActivity.pendingNewTableId 同构) */
  pendingNewTableId?: number | null
  onBack: () => void
  /** 待保存期间退出 = 丢弃新表 (EditTableScreen.kt:142 onDiscardPending) */
  onDiscardPending?: () => void
  onSaved: () => void
  onDeleted: () => void
}) {
  const { t } = useTranslation()
  const tables = useLiveQuery(() => db.timetables.orderBy('id').toArray(), []) ?? []
  const table = useLiveQuery(async () => {
    if (tableId !== undefined) return await db.timetables.get(tableId)
    return (await db.timetables.toArray()).find((x) => x.isDefault === 1)
  }, [tableId])
  const courseCount = useLiveQuery(async () => {
    if (!table) return 0
    return await countCourses(table.id)
  }, [table?.id]) ?? 0
  // issue#40: 全部作息表(换绑选择器数据源 §4.3) + 本表当前绑定
  // 原值 (undefined = 首载未完成) 用于甲案会话 original 定型时机 — 防止把未加载当"未绑定"
  const allPeriodTablesLive = useLiveQuery(() => loadPeriodTables(), [])
  const allPeriodTables = allPeriodTablesLive ?? []

  const [name, setName] = useState<string | null>(null)
  const [startDate, setStartDate] = useState<string | null>(null)
  const [maxWeekText, setMaxWeekText] = useState<string | null>(null)
  // ref #143 每表提醒开关: null = 本次未拨动, 显示调度器实际采用的生效值
  const [reminderChoice, setReminderChoice] = useState<boolean | null>(null)
  const [timeSlotsExpanded, setTimeSlotsExpanded] = useState(false)
  // 节次草稿 + 智慧节次配置提升到父层 — Android slotRows mutableStateListOf 同构:
  // 编辑器直接改草稿, 主保存按钮持久化草稿 (旧版主保存用原始 rows, 编辑会被静默丢弃)
  const [rowsDraft, setRowsDraft] = useState<TimeSlotRow[] | null>(null)
  const [smartConfig, setSmartConfig] = useState<SmartPeriodConfig | null>(null)
  const [editorSource, setEditorSource] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 节次草稿载入时的内容, 用于判断是否改过
  const scheduleBaseline = useRef('')
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  // issue#40: 换绑选择(§5.3) — null 起始 = 未动过; 确认时才写 periodTableId。
  // pendingBind != table.periodTableId 时保存流程走换绑分支。
  const [pendingBind, setPendingBind] = useState<number | null>(null)
  const [pendingBindInit, setPendingBindInit] = useState(false)
  // issue#40 §5.3: 换绑确认弹窗 — 非 null 时弹「确认换绑」, 确认才真正写 periodTableId
  const [pendingRebind, setPendingRebind] = useState<number | null>(null)
  // 甲案 §2.2: 作息冲突三选项 — 绑定共享作息表时改了作息内容, 保存先弹三选项。
  const [showConflictSheet, setShowConflictSheet] = useState(false)
  const [boundCount, setBoundCount] = useState(0)
  // 换绑同时改了节次且目标表另有课表在用: 三选项确认, 选定前不落库
  const [rebindConflict, setRebindConflict] = useState<{ target: PeriodTable; rows: TimeSlotRow[] } | null>(null)
  // 甲案: 会话状态 remember(table.id) 语义 — 只随 table.id 重建;
  // 首载 (allPeriodTablesLive===undefined) 时不建会话, 防止把未加载误判成未绑定 (original=null)
  const editStateRef = useRef<{ tableId: number; state: EditPolicyState } | null>(null)
  function getEditState(): EditPolicyState | null {
    if (!table || allPeriodTablesLive === undefined) return null
    if (!editStateRef.current || editStateRef.current.tableId !== table.id) {
      const origPt = table.periodTableId != null
        ? allPeriodTables.find((pt) => pt.id === table.periodTableId) ?? null
        : null
      editStateRef.current = { tableId: table.id, state: new EditPolicyState(table.id, origPt) }
    }
    return editStateRef.current.state
  }
  const editState = getEditState()
  const subscribePolicy = (fn: () => void) => (editState ? editState.subscribe(fn) : () => {})
  const getPolicy = () => editState?.pendingSchedulePolicy ?? SchedulePolicy.NONE
  const pendingPolicy = useSyncExternalStore(subscribePolicy, getPolicy, getPolicy)

  // 返回分层 (EditTableScreen.kt:142): 待保存的新表 → 退出即丢弃, 普通编辑 → 直接返回
  const handleBack = () => {
    if (pendingNewTableId != null && onDiscardPending) onDiscardPending()
    else onBack()
  }
  // 保存/删除后新表已落定, 待保存标记作废 (MainActivity:323/327 popOverlay 同时清 pending)
  const settle = (done: () => void) => () => {
    if (pendingNewTableId != null) usePendingTable.getState().clear()
    done()
  }

  // 表异步到达后再初始化受控值 (remember(table.id) 等价);
  // 甲案取消撤销后 rowsDraft/smartConfig 复位 null → 此处按"有效真值"重建
  // (绑定共享表时 = 共享表内容, 非本表兼容列)
  if (table && name === null) setName(table.name)
  if (table && startDate === null) setStartDate(table.startDate)
  if (table && maxWeekText === null) setMaxWeekText(String(table.maxWeek))
  const initBindId = pendingBindInit ? pendingBind : (table?.periodTableId ?? null)
  const initPeriod = initBindId != null ? allPeriodTables.find((pt) => pt.id === initBindId) : undefined
  const sourceKey = table ? JSON.stringify([table.id, initPeriod?.id ?? null, initPeriod?.timeJson ?? table.timeJson]) : null
  if (table && allPeriodTablesLive !== undefined && (rowsDraft === null || editorSource !== sourceKey)) {
    const rows = parseTimeSlotRows(initPeriod?.timeJson ?? table.timeJson)
    const stored = decodeSmartConfig(initPeriod?.smartConfigJson ?? table.smartConfigJson)
    const loaded = resolveAutoPeriodConfig(rows, stored) ?? inferSmartConfig(rows)
    scheduleBaseline.current = buildTimeJsonFromRows(rows) + encodeSmartConfig(loaded)
    setRowsDraft(rows)
    setSmartConfig(loaded)
    setEditorSource(sourceKey)
  }
  // pendingBind 初始化一次性 — table.periodTableId (remember(table.id, table.periodTableId) 等价)
  if (table && !pendingBindInit) {
    setPendingBind(table.periodTableId ?? null)
    setPendingBindInit(true)
  }

  const dirty = !!table && name !== null && startDate !== null && maxWeekText !== null && rowsDraft !== null && smartConfig !== null && (
    name !== table.name
    || startDate !== table.startDate
    || maxWeekText !== String(table.maxWeek)
    || reminderChoice !== null
    || pendingBind !== (table.periodTableId ?? null)
    || buildTimeJsonFromRows(rowsDraft) + encodeSmartConfig(smartConfig) !== scheduleBaseline.current
  )
  // 保存中不拦返回: 写库已经发出, 放弃确认不再有意义
  const { requestLeave, discardDialog } = useDiscardGuard(dirty && !saving, handleBack)

  if (!table || name === null || startDate === null || maxWeekText === null || rowsDraft === null || smartConfig === null) {
    return (
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <SubPageHeader onBack={handleBack} title={t('edit_table_title')} />
        <p className="m3-body-medium" role="status">
          {tables.length > 0 && !table ? t('edit_table_not_found') : t('loading')}
        </p>
      </div>
    )
  }

  const slotRows: TimeSlotRow[] = rowsDraft
  const maxWeekInvalid = !/^\d+$/.test(maxWeekText) || Number(maxWeekText) < 1 || Number(maxWeekText) > MAX_WEEK_LIMIT
  const reminderChecked = reminderChoice
    ?? resolveReminderTableScope(tables).some((x) => x.id === table.id && x.reminderEnabled !== 0)
  // null/undefined 守卫后取本地常量 — TS 闭包不收窄 React state / useLiveQuery 值
  const tbl = table
  const tableName = name
  const tableStart = startDate
  const tableMaxWeek = maxWeekText
  const config = smartConfig
  const smartJson = encodeSmartConfig(smartConfig)
  // issue#40: 编辑的就是"有效时间表" — 绑定了独立作息表时节次编辑区展示/修改该作息表
  // (多张绑定课表同享); 换绑修复: 有效表跟随 pendingBind(下拉改选立即切换编辑区来源),
  // 否则已绑定表的 effectivePeriodTable 恒非空, 保存永远走"写回旧表"分支, 换绑成死代码。
  // 换绑下拉改选 → 编辑区切到 pendingBind 所指表的节次内容 (Android effectivePeriodTable
  // 跟随 pendingBind 同构); 未绑定时回退本表兼容列
  const effectivePeriodTable =
    pendingBind != null ? allPeriodTables.find((pt) => pt.id === pendingBind) ?? null : null
  const draftScheduleCarrier = effectivePeriodTable ?? {
    id: 0, name: tbl.name, timeJson: tbl.timeJson, smartConfigJson: tbl.smartConfigJson,
    nodesPerDay: tbl.nodeCount, createdAt: 0, updatedAt: 0,
  }

  /** 返回 true = 已提交(或异步提交中); false = 校验失败; 'confirm' = 弹出换绑确认框;
   *  'conflict' = 弹出作息三选项 Sheet (EditTableScreen.kt:397-422 三选项闸门) */
  function handleSave(
    newRows: TimeSlotRow[], skipBindConfirm = false, rebindPolicy?: RebindPolicy,
  ): Promise<boolean> | 'confirm' | 'conflict' | false {
    // 总周数非法时行内已有提示, 这里只阻止提交
    if (maxWeekInvalid) return false
    const maxWeek = Number(tableMaxWeek)
    // ref sleepy#289: 节次校验与 Android validatePeriodRows 同构
    const validation = validatePeriodRows(newRows)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tableStart)) {
      setError(t('edit_table_validation_error'))
      return false
    }
    if (validation.kind !== 'valid') {
      setError(periodValidationMessage(validation, (k, o) => t(k, o)))
      return false
    }
    setError(null)
    const trimmedName = tableName.trim()
    const newTimeJson = buildTimeJsonFromRows(newRows)
    const bindChanged = pendingBind !== (tbl.periodTableId ?? null)
    if (bindChanged && pendingBind != null && !skipBindConfirm) {
      // issue#40 §5.3: 换绑须先预览确认 — 弹换绑确认框, 确认才写
      setPendingRebind(pendingBind)
      return 'confirm'
    }
    const metaTable: Table = {
      ...tbl,
      name: trimmedName === '' ? tbl.name : trimmedName,
      startDate: normalizeStartDate(tableStart),
      maxWeek,
      timeJson: newTimeJson,
      smartConfigJson: smartJson,
      nodeCount: Math.max(1, newRows.length),
    }
    // 甲案 §2.2 三选项闸门 (绑定保持不变 + 编辑区是共享作息表时):
    // ①改了作息+无策略 → 弹窗 (invariant ②; 选择后再改的策略已被 updateDraft
    //   自动作废, 自然落回此分支 = invariant ⑤ 重弹)
    // ②有策略(=选择后未再动作息) → 执行策略 (invariant ④)
    if (!bindChanged && effectivePeriodTable != null && editState) {
      if (editState.hasScheduleChanged() && pendingPolicy === SchedulePolicy.NONE) {
        void getTablesBoundTo(effectivePeriodTable.id).then(setBoundCount)
        setShowConflictSheet(true)
        return 'conflict'
      }
      if (pendingPolicy !== SchedulePolicy.NONE) {
        const policy = pendingPolicy
        const draft = editState.draftEffectiveSchedule ?? effectivePeriodTable
        return (async () => {
          await executePolicyAndSave(
            tbl.id, metaTable, newTimeJson, smartJson, Math.max(1, newRows.length), policy, draft,
          )
          // 策略执行完清零 — 下次保存不再弹窗 (invariant ④, Android editState.selectPolicy(NONE))
          editState.selectPolicy(SchedulePolicy.NONE)
          return true
        })()
      }
    }
    return (async () => {
      if (bindChanged) {
        // 换绑/解绑/绑定 — 元数据 + 绑定态原子落库 (Android updateTableMetadataAndBind 1:1,
        // 症状3修复); 绑到目标时编辑区内容随 periodContent 落回目标作息表,
        // 解绑时编辑区内容落回恢复快照后的兼容列。课程行零改动。
        const targetPt = pendingBind != null
          ? allPeriodTables.find((pt) => pt.id === pendingBind) ?? null
          : null
        const edited = targetPt
          ? { ...targetPt, timeJson: newTimeJson, smartConfigJson: smartJson, nodesPerDay: Math.max(1, newRows.length) }
          : undefined
        const changed = targetPt != null && scheduleDiffers(targetPt, newTimeJson, smartJson)
        if (targetPt && edited && changed && rebindPolicy) {
          // 先只换绑, 再按所选策略写节次; 两步并成一个撤回点
          undoManager.beginBatch()
          try {
            await updateTableMetadataAndBind(metaTable, targetPt.id)
            const bound = await db.timetables.get(tbl.id)
            if (!bound) return false
            await executePolicyAndSave(
              tbl.id,
              { ...metaTable, periodTableId: targetPt.id, preBindSnapshotJson: bound.preBindSnapshotJson },
              newTimeJson, smartJson, edited.nodesPerDay, rebindPolicy, edited,
            )
          } finally {
            await undoManager.endBatch()
          }
          return true
        }
        if (targetPt && changed) {
          const others = await getTablesBoundTo(targetPt.id)
          if (others > 0) {
            setBoundCount(others + 1)
            setRebindConflict({ target: targetPt, rows: newRows })
            return false
          }
        }
        await updateTableMetadataAndBind(metaTable, pendingBind, changed ? edited : undefined)
      } else if (effectivePeriodTable != null) {
        // issue#40: 节次编辑区改的是共享作息表 — 同时保存当前课表元数据，
        // 再同步全部绑定课表兼容列(§5.2); 课程行零改动(§9.1)
        await updateBoundTableSettings(metaTable, {
          ...effectivePeriodTable,
          timeJson: newTimeJson,
          smartConfigJson: smartJson,
          nodesPerDay: Math.max(1, newRows.length),
        })
      } else {
        await updateTableRemappingCourses(metaTable)
      }
      return true
    })()
  }

  /** 主保存按钮: 提交成功后再导航 (确认框直通路径同理) */
  function saveAndSettle(newRows: TimeSlotRow[], skipBindConfirm = false, rebindPolicy?: RebindPolicy) {
    if (savingRef.current) return
    // 提醒开关走提醒范围接口 (调度器读的是 reminderOverride); 与本次保存并成一个撤回点
    const choice = reminderChoice
    if (choice !== null) undoManager.beginBatch()
    const endBatch = async () => { if (choice !== null) await undoManager.endBatch() }
    const r = handleSave(newRows, skipBindConfirm, rebindPolicy)
    if (r === 'confirm' || r === 'conflict' || r === false) {
      void endBatch()
      return
    }
    savingRef.current = true
    setSaving(true)
    void r.then(async (ok) => {
      if (ok && choice !== null) await setTableReminderEnabled(tbl.id, choice)
      return ok
    }).finally(endBatch).then((ok) => {
      if (ok) settle(onSaved)()
    }).catch(() => setError(t('save_failed'))).finally(() => {
      savingRef.current = false
      setSaving(false)
    })
  }

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <SubPageHeader onBack={requestLeave} title={t('edit_table_title')} />
      {discardDialog}

      {/* 基础信息 — 圆角与下方作息表卡一致 (Android EditTableScreen 为 extraLarge 28) */}
      <div className="m3-card" style={{ borderRadius: 28, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="m3-title-medium" style={{ fontWeight: 600 }}>{t('edit_table_basic_info')}</div>
        <Field label={t('edit_table_name')} value={name} onChange={setName} />
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>
            {t('edit_table_start_date')}
          </span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            style={fieldStyle}
          />
        </label>
        <Field
          label={t('edit_table_max_week')}
          value={maxWeekText}
          onChange={(v) => setMaxWeekText(v.replace(/\D/g, ''))}
          inputMode="numeric"
          error={maxWeekInvalid ? t('edit_table_max_week_error', { v1: MAX_WEEK_LIMIT }) : undefined}
        />
        {/* 每表独立提醒开关: 关闭后本表不发课前提醒/每日摘要/流体云(全局开关仍总控) — Android EditTableScreen 同位 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="m3-body-medium">{t('edit_table_reminder_enable')}</div>
            <div className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>{t('edit_table_reminder_desc')}</div>
          </div>
          <Switch checked={reminderChecked} onChange={setReminderChoice} label={t('edit_table_reminder_enable')} />
        </div>
      </div>

      {/* 节次时间表 (可折叠) — v1.0.56 T6 第三 Tab「作息表」= 换绑入口 */}
      <TimeSlotSection
        expanded={timeSlotsExpanded}
        onToggle={() => setTimeSlotsExpanded((v) => !v)}
        rows={slotRows}
        onRowsChange={(newRows) => {
          setRowsDraft(newRows)
          const newConfig = resolveAutoPeriodConfig(newRows, config) ?? config
          setSmartConfig(newConfig)
          // 甲案 §2.1: 节次编辑即草稿变化 — 同步进会话状态;
          // 策略已登记时自动失效 (invariant ⑤, 下次保存重弹)
          if (editState) {
            editState.updateDraft({
              ...draftScheduleCarrier,
              timeJson: buildTimeJsonFromRows(newRows),
              smartConfigJson: encodeSmartConfig(newConfig),
              nodesPerDay: Math.max(1, newRows.length),
            })
          }
        }}
        smartConfig={config}
        onSmartConfigChange={(newCfg) => {
          setSmartConfig(newCfg)
          // 甲案 §2.1: 自动模式配置也属作息草稿 — 变化即同步+旧策略作废
          if (editState) {
            editState.updateDraft({
              ...draftScheduleCarrier,
              timeJson: buildTimeJsonFromRows(slotRows),
              smartConfigJson: encodeSmartConfig(newCfg),
              nodesPerDay: Math.max(1, slotRows.length),
            })
          }
        }}
        periodTableOptions={allPeriodTables.map((pt) => ({
          id: pt.id, name: pt.name, nodesPerDay: pt.nodesPerDay,
        }))}
        selectedPeriodTableId={pendingBind}
        onSelectPeriodTable={(id) => {
          setPendingBind(id)
          editState?.selectPolicy(SchedulePolicy.NONE)
        }}
      />

      {error && (
        <div role="alert" className="m3-body-medium" style={{ color: 'var(--md-error)' }}>{error}</div>
      )}

      {/* 甲案 §4.2: 待执行提醒 — 登记策略后常驻; 「修改」重弹三选项(草稿不丢);
          作息草稿再变 → 策略自动作废(updateDraft 内), Banner 随 NONE 消失。 */}
      {pendingPolicy !== SchedulePolicy.NONE && (
        <PendingPolicyBanner
          policy={pendingPolicy}
          onModify={() => {
            void (effectivePeriodTable
              ? getTablesBoundTo(effectivePeriodTable.id).then(setBoundCount)
              : Promise.resolve())
            setShowConflictSheet(true)
          }}
        />
      )}

      {/* 保存 — Buttons.ctaHeight 56 / shape large r16 */}
      <button data-glass-role="tinted" data-glass-tint="var(--md-primary)"
        onClick={() => saveAndSettle(slotRows)}
        disabled={maxWeekInvalid || saving}
        style={{
          height: 56, borderRadius: 16, border: 'none', cursor: maxWeekInvalid || saving ? 'not-allowed' : 'pointer', opacity: maxWeekInvalid || saving ? 0.38 : 1,
          background: 'var(--md-primary)', color: 'var(--md-on-primary)',
          fontSize: 15, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}
      >
        <IconCheck size={18} /> {saving ? t('course_saving') : t('edit_table_save')}
      </button>

      {/* 删除 — 最后一张表也可删 (用户 2026-09-03), 空态由 Schedule 兜底;
          待保存的新表隐藏删除键 (EditTableScreen.kt:312: pendingNewTableId == null 才渲染)
          — Buttons.regularHeight 48 / r16 / Icons.Outlined.Delete */}
      {pendingNewTableId == null && (
      <button data-glass-role="tinted" data-glass-tint="var(--md-error-container)"
        onClick={() => setShowDeleteConfirm(true)}
        style={{
          height: 48, borderRadius: 16, border: 'none', cursor: 'pointer',
          background: 'var(--md-error-container)', color: 'var(--md-on-error-container)',
          fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}
      >
        <IconDelete size={18} /> {t('edit_table_delete')}
      </button>
      )}

      {showDeleteConfirm && (
        <AlertDialog title={t('edit_table_delete_confirm')} onDismiss={() => setShowDeleteConfirm(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p className="m3-body-medium" style={{ color: 'var(--md-on-surface-variant)' }}>
              {courseCount > 0
                ? t('edit_table_delete_msg_count', { v1: table.name, v2: courseCount })
                : t('edit_table_delete_msg', { v1: table.name })}
            </p>
            <DialogActionButtons
              confirmText={t('delete')}
              onConfirm={() => {
                setShowDeleteConfirm(false)
                void deleteTable(table.id).then(settle(onDeleted)).catch(() => setError(t('save_failed')))
              }}
              dismissText={t('cancel')}
              onDismiss={() => setShowDeleteConfirm(false)}
              destructive
            />
          </div>
        </AlertDialog>
      )}

      {/* issue#40 §5.3: 换绑确认 — 换绑后本课表按新作息表解释节次, 自定义时间课程不受影响 */}
      {pendingRebind != null && (
        <AlertDialog title={t('period_table_bind_preview_title')} onDismiss={() => setPendingRebind(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p className="m3-body-medium" style={{ color: 'var(--md-on-surface-variant)' }}>
              {t('period_table_bind_preview_body')}
            </p>
            <DialogActionButtons
              confirmText={t('period_table_preview_confirm')}
              onConfirm={() => {
                setPendingRebind(null)
                // 确认后整单提交 — 元数据 + 换绑 + 编辑区内容原子落库 (不再裸写指针)
                saveAndSettle(rowsDraft ?? [], true)
              }}
              dismissText={t('cancel')}
              onDismiss={() => setPendingRebind(null)}
            />
          </div>
        </AlertDialog>
      )}

      {rebindConflict && (
        <ScheduleConflictBottomSheet
          periodTableName={rebindConflict.target.name}
          boundTableCount={boundCount}
          onSelect={(policy) => {
            setRebindConflict(null)
            if (policy !== SchedulePolicy.NONE) saveAndSettle(rebindConflict.rows, true, policy)
          }}
          onCancel={() => {
            setRebindConflict(null)
            setRowsDraft(null)
          }}
        />
      )}

      {/* 甲案 §4.1: 三选项底部弹层。「取消」/点外部 = 撤销本次作息改动,
          其他字段草稿保留 (invariant ⑥): cancelPolicy + rowsDraft/smartConfig 复位重建。 */}
      {showConflictSheet && effectivePeriodTable != null && (
        <ScheduleConflictBottomSheet
          periodTableName={effectivePeriodTable.name}
          boundTableCount={boundCount}
          onSelect={(policy) => {
            setShowConflictSheet(false)
            editState?.selectPolicy(policy)
          }}
          onCancel={() => {
            setShowConflictSheet(false)
            editState?.cancelPolicy()
            // scheduleEpoch++ 等价: 复位受控草稿 → 渲染层按库中真值重建 (EditTableScreen.kt:568-572)
            setRowsDraft(null)
          }}
        />
      )}
    </div>
  )
}

// ── 基础组件 ─────────────────────────────────────────────────────────────

const fieldStyle: React.CSSProperties = {
  background: 'var(--md-surface-container-high)',
  color: 'var(--md-on-surface)',
  border: '1px solid var(--md-outline)',
  borderRadius: 8,
  padding: '8px 10px',
  fontSize: 14,
}


function Field({
  label, value, onChange, inputMode, error,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  inputMode?: 'numeric' | 'text'
  error?: string
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode={inputMode}
        aria-invalid={error ? true : undefined}
        style={fieldStyle}
      />
      {error && <span role="alert" className="m3-body-small" style={{ color: 'var(--md-error)' }}>{error}</span>}
    </label>
  )
}
