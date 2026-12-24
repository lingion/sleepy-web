/**
 * ExportView — Kotlin ExportScreen.kt 1:1 移植
 * 三格式导出: WakeUp 兼容 JSON / 分享文本 / ICS 日历 + Sleepy 原生 (.sleepy)
 * 分享文本: 复制到剪贴板 (web 无原生 chooser intent, 复制为最贴近 Android shareText 体验)
 * 文件下载: Blob + a.download (浏览器的 MediaStore.Downloads 等价物)
 *
 * ShareScheduleSheetView — Kotlin ShareScheduleSheet.kt (顶栏分享底部弹窗) 的 web 等价物。
 * 挂载点在 ScheduleView 顶栏 (跨分区, 由编排方接线): 视图切换左侧加分享按钮
 * (IconIosShare size 20, title=t('share_sheet_title')), 弹层传当前表 + 课程。
 *
 * 对齐注记:
 * - 选表弹窗: Android 为居中 AlertDialog (ExportScreen.kt:271), web 保留底部弹层形态
 *   (平台差异), 行内容/徽标/勾选 1:1。
 * - snackbar: themes.ts 未导出 inverse 系 token, 以 on-surface/surface 近似 (审计#4 允许并注明)。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  IconStar, IconCode, IconShare, IconLink, IconCalendarMonth, IconArrowBack,
  IconCheck, IconExpandMore,
} from '../components/icons'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../data/db'
import { getCourses, getDefaultTable } from '../data/repository'
import { exportWakeUpJson, exportIcs } from '../domain/import/scheduleExporter'
import { exportDatedIcs, type IcsRange } from '../domain/import/icsRangeExporter'
import { exportSleepyV1File, exportSleepyV1RawBody, exportSleepyV1ShareText, exportPeriodTableShareText, exportPeriodTableJson } from '../domain/import/sleepyNativeExporter'
import { encodeShareLink } from '../domain/share/shareLink'
import type { Table, Course, PeriodTable } from '../data/types'
import type { ExportCourse } from '../domain/import/scheduleExporter'
import { usePrefsStore } from '../state/prefsStore'
import { getHolidayTransfers } from '../state/holidayStore'

export function ExportView({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const tables = useLiveQuery(() => db.timetables.orderBy('id').toArray(), []) ?? []
  const defaultTable = useLiveQuery(() => getDefaultTable(), [])
  // v1.0.56 T11: 作息表候选 — 展开框下半列 (ExportScreen.kt allPeriodTables 1:1)
  const periodTables = useLiveQuery(() => db.periodTables.orderBy('id').toArray(), []) ?? []
  const { notice, show } = useAutoNotice()

  // 导出目标课表 — 本地选择, 不污染主页 selectedTableId
  const [exportTableId, setExportTableId] = useState<number | null>(null)
  // v1.0.56 T11: 二元选择 — exportPeriodTableId 非空 = 导作息表; null = 跟随课表
  // (ExportScreen.kt:94-98 1:1: null,null = 未选跟随当前课表)
  const [exportPeriodTableId, setExportPeriodTableId] = useState<number | null>(null)
  const selectedPeriodTable = periodTables.find((pt) => pt.id === exportPeriodTableId) ?? null
  const effectiveId = exportPeriodTableId != null ? null : (exportTableId ?? defaultTable?.id ?? tables[0]?.id)
  const selectedTable = tables.find((tb) => tb.id === effectiveId)
  const boundPeriod = periodTables.find(pt => pt.id === selectedTable?.periodTableId)
  const table = selectedTable && boundPeriod ? {...selectedTable,timeJson:boundPeriod.timeJson,nodeCount:boundPeriod.nodesPerDay,smartConfigJson:boundPeriod.smartConfigJson} : selectedTable
  const [pickerOpen, setPickerOpen] = useState(false)
  // Android state.selectedTableId (主页当前表) 的 web 对应 = 默认课表
  const homeTableId = defaultTable?.id ?? tables[0]?.id

  // 当前表的课程: useLiveQuery 反应式
  const courses = useLiveQuery(async () => {
    if (!effectiveId) return []
    return await getCourses(effectiveId)
  }, [effectiveId]) ?? []

  async function handleJson() {
    if (!table) return
    const fileName = `sleepy_${table.name}_${await stamp()}.json`
    const json = exportWakeUpJson(toExportTable(table), toExportCourses(courses))
    try {
      await downloadFile(fileName, json, 'application/json')
      show(t('export_saved_to', { v1: fileName, defaultValue: `已保存到 Download/Sleepy/${fileName}` }))
    } catch {
      show(t('export_failed', '导出失败，请重试'))
    }
  }

  async function handleShareText() {
    if (!table) return
    const text = await nativePayload(table, courses)
    try {
      await copyText(text)
      show(t('copy_done', '已复制'))
    } catch {
      show(t('export_failed', '导出失败，请重试'))
    }
  }

  async function handleWebShareLink() {
    if (!table) return
    try {
      const link = await buildWebShareLink(table, courses)
      await copyText(link)
      show(t('export_web_link_copied', '已复制网页预览链接'))
    } catch {
      show(t('export_failed', '导出失败，请重试'))
    }
  }

  // ICS 双形态 (用户 2026-10-03 拍板): 循环事件 = Android exportIcs 1:1;
  // 逐日事件 = SystemCalendarManager.buildEventSpecs 语义, 范围取 calendarImportRange
  // (CalendarImportDialog 同一 prefs 键)。弹层选形态, 默认循环 (Android 出厂行为)。
  const [icsOverlay, setIcsOverlay] = useState(false)
  const calendarPrefs = usePrefsStore((s) => s.prefs)
  const [icsDated, setIcsDated] = useState(false)
  const [icsRange, setIcsRange] = useState<IcsRange>(calendarPrefs.calendarImportRange)

  // C4 §4: 「添加到系统日历」对位 — web 无系统日历 API → 下载范围 .ics (预置 dated 模式)。
  // Android 走系统日历写入选取器; 文件头注明平台差异。
  function handleIcsOpen(preset?: { date?: boolean; range?: IcsRange }) {
    if (preset?.date !== undefined) setIcsDated(preset.date)
    if (preset?.range !== undefined) setIcsRange(preset.range)
    setIcsOverlay(true)
  }
  async function handleIcs() {
    if (!table) return
    const fileName = `sleepy_${table.name}_${await stamp()}.ics`
    const ics = icsDated
      ? exportDatedIcs(toExportTable(table), toExportCourses(courses), {
          range: icsRange,
          today: new Date(),
          transfers: calendarPrefs.calendarApplyTransfers ? getHolidayTransfers(table.id) : [],
          reminderMinutes: calendarPrefs.calendarReminderMinutes,
          firstAlarmEnabled: calendarPrefs.calendarFirstAlarmEnabled,
          firstAlarmMinutes: calendarPrefs.calendarFirstAlarmMinutes,
        })
      : exportIcs(toExportTable(table), toExportCourses(courses), calendarPrefs.calendarApplyTransfers ? getHolidayTransfers(table.id) : [])
    try {
      await downloadFile(fileName, ics, 'text/calendar')
      show(t('export_saved_to', { v1: fileName, defaultValue: `已保存到 Download/Sleepy/${fileName}` }))
      setIcsOverlay(false)
    } catch {
      show(t('export_failed', '导出失败，请重试'))
    }
  }

  async function handleNative() {
    if (!table) return
    const fileName = `sleepy_${table.name}_${await stamp()}.sleepy`
    const out = await nativePayload(table,courses,true)
    try {
      await downloadFile(fileName, out, 'text/plain')
      show(t('export_saved_to', { v1: fileName, defaultValue: `已保存到 Download/Sleepy/${fileName}` }))
    } catch {
      show(t('export_failed', '导出失败，请重试'))
    }
  }

  // v1.0.56 T11: 作息表两项导出 (ExportScreen.kt:193-234 1:1)
  async function handlePeriodNative() {
    if (!selectedPeriodTable) return
    const fileName = `sleepy_${selectedPeriodTable.name}_${await stamp()}.sleepy`
    try {
      await downloadFile(fileName, exportPeriodTableShareText(selectedPeriodTable), 'text/plain')
      show(t('export_saved_to', { v1: fileName, defaultValue: `已保存到 Download/Sleepy/${fileName}` }))
    } catch {
      show(t('export_failed', '导出失败，请重试'))
    }
  }
  async function handlePeriodJson() {
    if (!selectedPeriodTable) return
    const fileName = `sleepy_${selectedPeriodTable.name}_${await stamp()}.json`
    try {
      await downloadFile(fileName, exportPeriodTableJson(selectedPeriodTable), 'application/json')
      show(t('export_saved_to', { v1: fileName, defaultValue: `已保存到 Download/Sleepy/${fileName}` }))
    } catch {
      show(t('export_failed', '导出失败，请重试'))
    }
  }

  if ((tables.length === 0 && periodTables.length === 0) || (!table && !selectedPeriodTable)) {
    return (
      <div style={{ padding: 16 }}>
        <Header onBack={onBack} title={t('export_title')} />
        <p className="m3-body-medium" style={{ color: 'var(--md-on-surface-variant)', textAlign: 'center', marginTop: 32 }}>
          {t('export_no_table')}
        </p>
      </div>
    )
  }

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Header onBack={onBack} title={t('export_title')} />

      {/* 表选择卡 — Android clip(shapes.large=16dp) primaryContainer (ExportScreen.kt:153-158) */}
      <button data-glass-plain
        type="button"
        onClick={() => setPickerOpen(true)}
        style={{
          background: 'var(--md-primary-container)', color: 'var(--md-on-primary-container)',
          borderRadius: 16,
          padding: 20, textAlign: 'left', cursor: 'pointer', border: 'none',
          display: 'flex', flexDirection: 'column', gap: 4,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div className="m3-title-medium" style={{ fontWeight: 700, flex: 1 }}>
            {selectedPeriodTable?.name ?? table!.name}
          </div>
          {/* Icons.Outlined.ExpandMore 1:1 (icons.tsx IconExpandMore) */}
          <IconExpandMore size={24} style={{ flexShrink: 0 }} />
        </div>
        <div className="m3-body-medium">
          {selectedPeriodTable != null
            ? `${t('period_tables_title')} · ${t('period_table_nodes_count', { v1: selectedPeriodTable.nodesPerDay })}`
            : (
              <>
                {/* startDate '—' 兜底为 web 添加 (Android 直传原文, 空串直接空) */}
                {t('export_course_count', { v1: courses.length })} · {t('export_start_date', { v1: table!.startDate || '—' })}
              </>
            )}
        </div>
      </button>

      {/* 格式选项 — 选中作息表只剩原生+JSON 两项 (ExportScreen.kt:191-194 用户 2026-09-16);
          选中课表完整四项 */}
      <div
        style={{ padding: 0, overflow: 'hidden', borderRadius: 16, background: 'var(--md-surface-container)' }}
      >
        {selectedPeriodTable != null ? (
          <>
            <ExportItem
              icon={<IconStar size={24} />} title={t('period_table_share_native_title')} subtitle={t('period_table_share_native_sub')}
              onClick={() => { void handlePeriodNative() }}
            />
            <Hairline />
            <ExportItem
              icon={<IconCode size={24} />} title={t('period_table_share_json_title')} subtitle={t('period_table_share_json_sub')}
              onClick={() => { void handlePeriodJson() }}
            />
          </>
        ) : (
          <>
            <ExportItem
              icon={<IconLink size={24} />}
              title={t('export_web_link_title', '分享网页预览链接')}
              subtitle={t('export_web_link_subtitle', '生成加密链接，打开即在 Sleepy Web 预览课表')}
              onClick={() => { void handleWebShareLink() }}
            />
            <Hairline />
            <ExportItem
              icon={<IconCode size={24} />} title={t('export_json_title')} subtitle={t('export_json_subtitle')}
              onClick={() => { void handleJson() }}
            />
            <Hairline />
            <ExportItem
              icon={<IconShare size={24} />} title={t('export_share_title')} subtitle={t('export_share_subtitle')}
              onClick={() => { void handleShareText() }}
            />
            <Hairline />
            <ExportItem
              icon={<IconCalendarMonth size={24} />} title={t('export_ics_title')} subtitle={t('export_ics_subtitle')}
              onClick={() => { void handleIcsOpen({ date: true }) }}
            />
            <Hairline />
            {/* 甲案 C4 §4: 「添加到系统日历」(ExportScreen.kt:339-361, 卡内 ICS 与原生之间)。
                Android 走系统日历写入选取器; web 无系统日历 API → 下载范围 .ics (预置 dated)。平台差异: 仅形态对位 */}
            <ExportItem
              icon={<IconCalendarMonth size={24} />}
              title={t('calendar_import_title')}
              subtitle={t('calendar_import_subtitle')}
              onClick={() => { void handleIcsOpen({ date: true }) }}
            />
            <Hairline />
            <ExportItem
              icon={<IconStar size={24} />} title={t('export_native_title')} subtitle={t('export_native_subtitle')}
              onClick={() => { void handleNative() }}
            />
          </>
        )}
      </div>

      {/* M3 snackbar 等价 — inverse token 未导出, on-surface/surface 近似, 4s 自动消失 */}
      {notice && (
        <div
          role="status"
          style={{
            position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
            zIndex: 1100, maxWidth: 'calc(100vw - 32px)',
            background: 'var(--md-on-surface)', color: 'var(--md-surface)',
            borderRadius: 4, padding: '10px 16px',
            fontSize: 14, lineHeight: '20px',
          }}
        >
          {notice}
        </div>
      )}

      {icsOverlay && (
        <IcsOptionsSheet
          dated={icsDated}
          range={icsRange}
          onDatedChange={setIcsDated}
          onRangeChange={setIcsRange}
          onExport={() => { void handleIcs() }}
          onDismiss={() => setIcsOverlay(false)}
        />
      )}
      {pickerOpen && (
        <Picker
          tables={tables}
          periodTables={periodTables}
          selectedTableId={selectedPeriodTable != null ? null : table!.id}
          selectedPeriodTableId={exportPeriodTableId}
          homeTableId={homeTableId}
          onPickTable={(id) => { setExportPeriodTableId(null); setExportTableId(id); setPickerOpen(false) }}
          onPickPeriodTable={(id) => { setExportPeriodTableId(id); setPickerOpen(false) }}
          onDismiss={() => setPickerOpen(false)}
        />
      )}
    </div>
  )
}

/**
 * 顶栏分享底部弹窗 — ShareScheduleSheet.kt:44-151 1:1。
 * Android: ModalBottomSheet(containerColor=surface, skipPartiallyExpanded);
 * web 等价 = fixed 底部弹层。选中即执行且弹层保持展开 (点遮罩关闭)。
 * 第 4 条原生走 exportSleepyV1ShareText (marker 包裹 + 无 chk 的 IM 粘贴形态,
 * ShareScheduleSheet.kt:137-146), 复制到剪贴板, 不用 exportSleepyV1File。
 * 下载条目静默 (浏览器自带下载反馈 ≈ Android 系统分享面板); 剪贴板条目无可见副作用,
 * 补 export_copied_hint 提示 (web 添加)。
 */
export function ShareScheduleSheetView({
  table, courses, onDismiss,
}: {
  table: Table
  courses: Course[]
  onDismiss: () => void
}) {
  const { t } = useTranslation()
  const { notice, show } = useAutoNotice()

  async function handleWebShareLink() {
    const link = await buildWebShareLink(table, courses)
    await copyText(link)
    show(t('export_web_link_copied', '已复制网页预览链接'))
  }
  async function handleJson() {
    const fileName = `sleepy_${table.name}_${await stamp()}.json`
    await downloadFile(fileName, exportWakeUpJson(toExportTable(await effectiveExportTable(table)), toExportCourses(courses)), 'application/json')
  }
  async function handleShareText() {
    await copyText(await nativePayload(table,courses))
    show(t('copy_done', '已复制'))
  }
  async function handleIcs() {
    const fileName = `sleepy_${table.name}_${await stamp()}.ics`
    await downloadFile(fileName, exportIcs(toExportTable(await effectiveExportTable(table)), toExportCourses(courses), usePrefsStore.getState().prefs.calendarApplyTransfers ? getHolidayTransfers(table.id) : []), 'text/calendar')
  }
  async function handleNativeShare() {
    // 分享形态: marker 包裹 + 无 chk (IM 场景最小体积), 接收方粘贴导入
    await copyText(await nativePayload(table,courses))
    show(t('copy_done', '已复制'))
  }
  function guard(fn: () => Promise<void>) {
    return () => { void fn().catch(() => show(t('export_failed', '导出失败，请重试'))) }
  }

  return (
    <div className="m3-sheet-scrim"
      onClick={onDismiss}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div data-glass-role="menu" data-glass-motion="static"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 480, borderRadius: '28px 28px 0 0',
          background: 'var(--md-surface)', color: 'var(--md-on-surface)', paddingBottom: 'calc(24px + env(safe-area-inset-bottom))',
        }}
      >
        <div
          className="m3-title-medium"
          style={{ fontWeight: 600, color: 'var(--md-on-surface)', padding: '12px 16px' }}
        >
          {t('share_sheet_title', '分享课表')}
        </div>
        <ExportItem
          icon={<IconLink size={24} />}
          title={t('export_web_link_title', '分享网页预览链接')}
          subtitle={t('export_web_link_subtitle', '生成加密链接，打开即在 Sleepy Web 预览课表')}
          onClick={guard(handleWebShareLink)}
        />
        <Hairline />
        <ExportItem
          icon={<IconCode size={24} />} title={t('export_json_title')} subtitle={t('export_json_subtitle')}
          onClick={guard(handleJson)}
        />
        <Hairline />
        <ExportItem
          icon={<IconShare size={24} />} title={t('export_share_title')} subtitle={t('export_share_subtitle')}
          onClick={guard(handleShareText)}
        />
        <Hairline />
        <ExportItem
          icon={<IconCalendarMonth size={24} />} title={t('export_ics_title')} subtitle={t('export_ics_subtitle')}
          onClick={guard(handleIcs)}
        />
        <Hairline />
        <ExportItem
          icon={<IconStar size={24} />} title={t('export_native_title')} subtitle={t('export_native_subtitle')}
          onClick={guard(handleNativeShare)}
        />
      </div>
      {notice && (
        <div
          role="status"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
            zIndex: 1100, maxWidth: 'calc(100vw - 32px)',
            background: 'var(--md-on-surface)', color: 'var(--md-surface)',
            borderRadius: 4, padding: '10px 16px',
            fontSize: 14, lineHeight: '20px',
          }}
        >
          {notice}
        </div>
      )}
    </div>
  )
}

/**
 * ICS 导出方式弹层 — web 扩展 (Android 只有 RRULE 循环事件一条路;
 * 逐日事件是 SystemCalendarManager 日历导入的语义, web 无系统日历写权限 →
 * 以弹层把两个形态都交付)。范围文案 = calendar_range_* (CalendarImportDialog 同源)。
 */
function IcsOptionsSheet({
  dated, range, onDatedChange, onRangeChange, onExport, onDismiss,
}: {
  dated: boolean
  range: IcsRange
  onDatedChange: (v: boolean) => void
  onRangeChange: (r: IcsRange) => void
  onExport: () => void
  onDismiss: () => void
}) {
  const { t } = useTranslation()
  const ranges: [IcsRange, string][] = [
    ['NEXT_WEEK', t('calendar_range_week')],
    ['NEXT_MONTH', t('calendar_range_month')],
    ['SEMESTER', t('calendar_range_semester')],
  ]
  const radio = (selected: boolean) => (
    <span
      aria-hidden
      style={{
        width: 18, height: 18, borderRadius: '50%', flexShrink: 0,
        border: selected ? '5px solid var(--md-primary)' : '2px solid var(--md-outline)',
        boxSizing: 'border-box',
      }}
    />
  )
  const optionRow = (selected: boolean, label: string, onClick: () => void) => (
    <button data-glass-plain
      type="button"
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left',
        padding: '10px 4px', background: 'transparent', border: 'none', cursor: 'pointer',
        color: 'var(--md-on-surface)',
      }}
    >
      {radio(selected)}
      <span className="m3-body-medium">{label}</span>
    </button>
  )
  return (
    <div className="m3-sheet-scrim"
      onClick={onDismiss}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div data-glass-plain
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 520, background: 'var(--md-surface-container-low)',
          borderRadius: '28px 28px 0 0', padding: '20px 20px calc(20px + env(safe-area-inset-bottom))',
        }}
      >
        <div className="m3-title-medium" style={{ marginBottom: 8 }}>{t('ics_export_options_title')}</div>
        {optionRow(!dated, t('ics_recurring_label'), () => onDatedChange(false))}
        {optionRow(dated, t('ics_dated_label'), () => onDatedChange(true))}
        {dated && (
          <div style={{ marginLeft: 30 }}>
            <div className="m3-label-medium" style={{ color: 'var(--md-on-surface-variant)', padding: '4px 0' }}>
              {t('calendar_range_label')}
            </div>
            <div className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)', padding: '0 0 4px' }}>
              {t('ics_dated_note')}
            </div>
            {ranges.map(([r, label]) => (
              <div key={r} style={{ marginLeft: 16 }}>
                {optionRow(range === r, label, () => onRangeChange(r))}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          <button data-glass-role="regular"
            type="button"
            onClick={onDismiss}
            className="m3-label-large"
            style={{
              padding: '10px 20px', borderRadius: 20, border: 'none', cursor: 'pointer',
              background: 'transparent', color: 'var(--md-primary)',
            }}
          >
            {t('cancel')}
          </button>
          <button data-glass-role="tinted" data-glass-tint="var(--md-primary)"
            type="button"
            onClick={onExport}
            className="m3-label-large"
            style={{
              padding: '10px 24px', borderRadius: 20, border: 'none', cursor: 'pointer',
              background: 'var(--md-primary)', color: 'var(--md-on-primary)',
            }}
          >
            {t('export_ics_title')}
          </button>
        </div>
      </div>
    </div>
  )
}

async function effectiveExportTable(table: Table): Promise<Table> {
  const period = table.periodTableId != null ? await db.periodTables.get(table.periodTableId) : undefined
  return period ? {...table,timeJson:period.timeJson,nodeCount:period.nodesPerDay,smartConfigJson:period.smartConfigJson} : table
}

async function nativePayload(table: Table, courses: Course[], file = false): Promise<string> {
  const effective = await effectiveExportTable(table)
  const period = table.periodTableId != null ? await db.periodTables.get(table.periodTableId) : undefined
  const serialize = file ? exportSleepyV1File : exportSleepyV1ShareText
  return serialize(effective.name,effective.startDate,effective.maxWeek,effective.nodeCount,effective.timeJson,
    toExportCourses(courses),period ?? null,(table as Table & {importSourceJson?:string}).importSourceJson ?? '',table.jwSchoolSourceJson ?? '')
}

async function buildWebShareLink(table: Table, courses: Course[]): Promise<string> {
  const effective = await effectiveExportTable(table)
  const period = table.periodTableId != null ? await db.periodTables.get(table.periodTableId) : undefined
  const body = exportSleepyV1RawBody(
    effective.name, effective.startDate, effective.maxWeek, effective.nodeCount,
    effective.timeJson, toExportCourses(courses), period ?? null,
  )
  return encodeShareLink(body)
}

function toExportTable(tb: Table): import('../domain/import/scheduleExporter').ExportTable {
  // scheduleExporter 的 ExportTable 用 nodesPerDay; web 端 Table 是 nodeCount
  return {
    id: tb.id,
    name: tb.name,
    startDate: tb.startDate,
    maxWeek: tb.maxWeek,
    nodesPerDay: tb.nodeCount,
    timeJson: tb.timeJson,
    color: tb.color ?? '#FF6750A4',
    importSourceJson: (tb as Table & {importSourceJson?:string}).importSourceJson ?? '',
    jwSchoolSourceJson: tb.jwSchoolSourceJson ?? '',
  }
}

function toExportCourses(cs: Course[]): ExportCourse[] {
  return cs.map((c) => ({
    id: c.id,
    fixedDate: (c as Course & {fixedDate?:string|null}).fixedDate ?? null,
    groupId: c.groupId,
    tableId: c.tableId,
    courseName: c.courseName,
    alias: c.alias,
    teacher: c.teacher,
    room: c.room,
    note: c.note,
    day: c.day,
    startNode: c.startNode,
    step: c.step,
    startWeek: c.startWeek,
    endWeek: c.endWeek,
    type: c.type,
    ...(c.selectedWeeks ? { selectedWeeks: c.selectedWeeks } : {}),
    color: c.color,
    ownTime: c.ownTime,
    startTime: c.startTime,
    endTime: c.endTime,
    isIrregularTime: c.isIrregularTime,
  }))
}

// Android SimpleDateFormat('yyyyMMdd_HHmmss', Locale.US) (ExportScreen.kt:380-381) — 含秒
async function stamp(): Promise<string> {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** 顶栏 (ExportScreen.kt:119-136 titleLarge SemiBold) + 返回键 (contentDescription=back) */
function Header({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useTranslation()
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <button data-glass-role="regular" data-glass-icon="true"
        type="button"
        onClick={onBack}
        aria-label={t('back', '返回')}
        style={{
          width: 48, height: 48, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 24, border: 'none', cursor: 'pointer',
          background: 'transparent', color: 'var(--md-on-surface)',
        }}
      >
        <IconArrowBack size={20} />
      </button>
      <h1 className="m3-title-large" style={{ margin: 0, fontWeight: 600 }}>{title}</h1>
    </div>
  )
}

/** 条目 — ExportScreen.kt:331-369 ExportItem (44dp 图标容器 primaryContainer + titleSmall/Medium + bodySmall) */
function ExportItem({ icon, title, subtitle, onClick }: { icon: React.ReactNode; title: string; subtitle: string; onClick: () => void }) {
  return (
    <button data-glass-plain
      type="button"
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: 16, padding: 16, width: '100%', textAlign: 'left',
        background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit',
      }}
    >
      <div
        aria-hidden
        style={{
          width: 44, height: 44, borderRadius: 12,
          background: 'var(--md-primary-container)', color: 'var(--md-on-primary-container)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}
      >
        {icon}
      </div>
      <div style={{ flex: 1 }}>
        <div className="m3-title-small" style={{ color: 'var(--md-on-surface)', marginBottom: 2 }}>{title}</div>
        <div style={{ fontSize: 12, lineHeight: '16px', color: 'var(--md-on-surface-variant)' }}>{subtitle}</div>
      </div>
    </button>
  )
}

/** HorizontalDivider 0.5dp inset 16 outlineVariant.copy(alpha=0.3) (ExportScreen.kt:371-378) */
function Hairline() {
  return <div style={{ height: 1, margin: '0 16px', background: 'color-mix(in srgb, var(--md-outline-variant) 30%, transparent)' }} />
}

/**
 * 选表弹窗 — ExportScreen.kt:270-327 + 2026-09-16 展开框重构 1:1:
 * 上半全部课表 + 横向分隔线 + 下半全部作息表 (课表优先展开完, 用户指定顺序)。
 * 作息表行 subtitle = period_tables_title「作息表」; 选中态 primaryContainer+对勾。
 * web 保留底部弹层形态 (平台差异, 见文件头注记), 行样式 1:1。
 */
function Picker({
  tables, periodTables, selectedTableId, selectedPeriodTableId, homeTableId,
  onPickTable, onPickPeriodTable, onDismiss,
}: {
  tables: Table[]
  periodTables: PeriodTable[]
  selectedTableId: number | null
  selectedPeriodTableId: number | null
  homeTableId: number | undefined
  onPickTable: (id: number) => void
  onPickPeriodTable: (id: number) => void
  onDismiss: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="m3-sheet-scrim"
      onClick={onDismiss}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div data-glass-role="alert" data-glass-motion="static"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 480, borderRadius: '28px 28px 0 0', padding: '16px 16px calc(16px + env(safe-area-inset-bottom))', background: 'var(--md-surface)', color: 'var(--md-on-surface)' }}
      >
        <div style={{ fontSize: 16, lineHeight: '24px', fontWeight: 500, color: 'var(--md-on-surface)', marginBottom: 12 }}>
          {t('export_pick_table', '选择要导出的课表')}
        </div>
        <div style={{ maxHeight: 360, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {tables.map((tb) => {
            const isSelected = tb.id === selectedTableId
            const isHome = tb.id === homeTableId
            return (
              <button data-glass-plain
                key={tb.id}
                type="button"
                onClick={() => onPickTable(tb.id)}
                style={{
                  display: 'flex', alignItems: 'center', width: '100%',
                  borderRadius: 8, padding: '10px 8px', border: 'none', cursor: 'pointer', textAlign: 'left',
                  background: isSelected ? 'var(--md-primary-container)' : 'var(--md-surface-container)',
                  color: isSelected ? 'var(--md-on-primary-container)' : 'var(--md-on-surface)',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 14, lineHeight: '20px', fontWeight: 500,
                      display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden',
                    }}
                  >
                    {tb.name}
                  </div>
                  {isHome && (
                    <div
                      className="m3-label-small"
                      style={{ color: isSelected ? 'var(--md-on-primary-container)' : 'var(--md-on-surface-variant)' }}
                    >
                      {t('export_current_table_badge', '当前课表')}
                    </div>
                  )}
                </div>
                {isSelected && <IconCheck size={18} color="var(--md-primary)" style={{ flexShrink: 0 }} />}
              </button>
            )
          })}
          {/* 横向分隔线 — 有作息表才画 (ExportScreen.kt:365-370) */}
          {periodTables.length > 0 && (
            <div style={{ height: 1, margin: '8px 0', background: 'var(--md-outline-variant)' }} />
          )}
          {/* 下半: 全部作息表 */}
          {periodTables.map((pt) => {
            const isSelected = pt.id === selectedPeriodTableId
            return (
              <button data-glass-plain
                key={pt.id}
                type="button"
                onClick={() => onPickPeriodTable(pt.id)}
                style={{
                  display: 'flex', alignItems: 'center', width: '100%',
                  borderRadius: 8, padding: '10px 8px', border: 'none', cursor: 'pointer', textAlign: 'left',
                  background: isSelected ? 'var(--md-primary-container)' : 'var(--md-surface-container)',
                  color: isSelected ? 'var(--md-on-primary-container)' : 'var(--md-on-surface)',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 14, lineHeight: '20px', fontWeight: 500,
                      display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden',
                    }}
                  >
                    {pt.name}
                  </div>
                  <div
                    className="m3-label-small"
                    style={{ color: isSelected ? 'var(--md-on-primary-container)' : 'var(--md-on-surface-variant)' }}
                  >
                    {t('period_tables_title')}
                  </div>
                </div>
                {isSelected && <IconCheck size={18} color="var(--md-primary)" style={{ flexShrink: 0 }} />}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** 提示条状态 — 4s 自动清除, 新提示重置计时, 卸载清理 */
function useAutoNotice(durationMs = 4000) {
  const [notice, setNotice] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const show = useCallback((msg: string) => {
    setNotice(msg)
    if (timer.current !== undefined) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setNotice(null), durationMs)
  }, [durationMs])
  useEffect(() => () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current)
  }, [])
  return { notice, show }
}

// ── 浏览器 API 适配 ──────────────────────────────────────────────────────

async function downloadFile(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime + ';charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

async function copyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  // 老浏览器 fallback: 临时 textarea + execCommand
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  try {
    if (!document.execCommand('copy')) throw Error('复制失败，请检查浏览器权限。')
  } finally {
    ta.remove()
  }
}
