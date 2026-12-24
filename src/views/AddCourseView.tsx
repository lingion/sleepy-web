import '../components/schedule/occurrence.css'
/**
 * AddCourseView — Kotlin AddCourseScreen.kt 1:1 移植 (新建/编辑课程)
 * 基础信息(名称/别名) + 周次范围(可应用全部时段) + 每时段卡(MultiDayPicker/节次/
 * 周次/单双周/教师/教室/备注/颜色三态) + 校验卡 + 冲突明细弹窗(仍然保存放行)。
 * 保存: 新建=组共享新 groupId; 编辑=applyDiff 行级 diff 不波及他组 (issue#22)。
 */

import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  IconAdd,
  IconCheck,
  IconClose,
  IconDelete,
  IconEdit,
  IconChevronRight,
} from '../components/icons'
import { useLiveQuery } from 'dexie-react-hooks'
import { Switch } from './mine/shared'
import { db } from '../data/db'
import {
  getTable,
  getCourses,
  getGroupCourses,
  deleteCourseGroup,
  deleteCourse,
} from '../data/repository'
import { hydratedWith, decodeSelectedWeeks, type Course, type Table, type WeekType, type ColorMode } from '../data/types'
import type { HolidayTransferEntry } from '../domain/holiday/transfers'
import { getHolidayTransfers } from '../state/holidayStore'
import { dateOfWeekIso } from '../domain/courseOccurrence'
import { occurrenceConflictDetails, resolveDraftDestinations } from '../domain/occurrenceSave'
import { useOccurrenceDialogs } from '../components/schedule/useOccurrenceDialogs'
import { localizedDay } from '../components/schedule/CardsGridView'
import type { QuickAddSeed } from '../components/schedule/interactionTypes'
import { IntRangeSlider } from '../components/IntRangeSlider'
import { ColorPickerDialog } from '../components/ColorPickerDialog'
import { AlertDialog } from '../components/AlertDialog'
import { DialogActionButtons } from '../components/DialogActionButtons'
import { groupSourceColorHex,parseHex,rgbToHex,SENTINEL_COLOR } from '../domain/courseColor'
import { SegmentedSwitcher } from '../components/SegmentedSwitcher'
import { SubPageHeader } from '../components/SubPageHeader'
import { useDiscardGuard } from '../components/useDiscardGuard'
import {
  groupSlotsForEdit,
  findTargetBlockIndex,
  initialMeetingBlock,
  buildCourseEntity,
  validateCourseDraft,
  parseHm,
  blockEffectiveRange,
  findSameNameCourse,
  type MeetingBlockDraft,
  type ValidationIssue,
} from '../domain/courseDraft'
import {
  parseTimeSlotRows,
  insertEdgeNode,
  updateEdgeNodeTimes,
  edgeCandidates,
  type EdgeCandidate,
  DEFAULT_TIME_JSON,
} from '../domain/timeTable'
import { useDialogFocus } from '../components/useDialogFocus'

export function AddCourseView({
  editingCourse,
  quickAdd,
  targetTableId,
  onBack,
  onSaved,
}: {
  editingCourse?: Course | null
  quickAdd?: QuickAddSeed | null
  targetTableId?: number
  onBack: () => void
  onSaved: () => void
}) {
  const { t, i18n } = useTranslation()
  const tableRows = useLiveQuery(async () => Promise.all((await db.timetables.orderBy('id').toArray()).map(async (table) => hydratedWith(table,table.periodTableId ? await db.periodTables.get(table.periodTableId) : null))), [])
  const tables = tableRows ?? []
  const [activeEditingCourse, setActiveEditingCourse] = useState<Course | null>(editingCourse ?? null)
  const selectedTableId = activeEditingCourse?.tableId ?? targetTableId ?? quickAdd?.tableId
  const defaultTable = selectedTableId != null
    ? tables.find(table => table.id === selectedTableId)
    : tables.find(table => table.isDefault === 1) ?? tables[0]

  const isEditing = activeEditingCourse != null
  const [compact, setCompact] = useState(!!quickAdd)
  const [saving, setSaving] = useState(false)
  const savingRef=useRef(false)
  const [saveError,setSaveError]=useState('')
  const { ask,host:saveDialogs }=useOccurrenceDialogs()
  const nameInputRef = useRef<HTMLInputElement>(null)
  const carriedBlocksRef = useRef<MeetingBlockDraft[] | null>(null)
  const existingTableCourses = useLiveQuery(
    () => (defaultTable ? db.courses.where('tableId').equals(defaultTable.id).toArray() : Promise.resolve([] as Course[])),
    [defaultTable?.id],
  )

  // issue#23 逐卡: 待落库新建槽位/已有槽位时间编辑 — 落库前不污染 timeJson
  const [pendingEdgeInserts, setPendingEdgeInserts] = useState<
    Array<{ edgeClass: 'before' | 'after'; node: number; start: string; end: string; ownerBlockId: number }>
  >([])
  const [pendingEdgeEdits, setPendingEdgeEdits] = useState<
    Array<{ node: number; start: string; end: string }>
  >([])

  // 兜底 DEFAULT_TIME_JSON (TimeTableEntity.kt:30 单一来源, timeJson 永不空串) — 禁 '[]'
  const baseTimeJson = defaultTable?.timeJson ?? DEFAULT_TIME_JSON
  // issue#9/23: 生效时间表 = 课表 timeJson + 暂存槽位 — 候选/校验/落库唯一依据
  const effectiveTimeJson = (() => {
    let json = baseTimeJson
    for (const ins of pendingEdgeInserts) json = insertEdgeNode(json, ins.edgeClass, ins.start, ins.end)
    for (const ed of pendingEdgeEdits) json = updateEdgeNodeTimes(json, ed.node, ed.start, ed.end)
    return json
  })()

  const [courseName, setCourseName] = useState(editingCourse?.courseName ?? '')
  const [courseAlias, setCourseAlias] = useState(editingCourse?.alias ?? '')
  const [startWeek, setStartWeek] = useState(editingCourse?.startWeek ?? quickAdd?.week ?? 1)
  const [endWeek, setEndWeek] = useState(editingCourse?.endWeek ?? quickAdd?.week ?? 16)
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>([])
  // ref #144 (安卓 :255): 编辑模式初始卡按 editingCourse 自身回填 —
  // 空 groupId 存量课组回填为空 (防呆), 该初始卡即最终形态且 sourceIds 命中主键 →
  // 跳转照样落位; 组加载成功则整列表替换为多卡。
  const [meetingBlocks, setMeetingBlocks] = useState<MeetingBlockDraft[]>([
    { ...initialMeetingBlock(1, editingCourse ?? null), ...(quickAdd ? { days:[quickAdd.day],startNode:quickAdd.startNode,step:quickAdd.step,startWeek:quickAdd.week,endWeek:quickAdd.week } : {}) },
  ])
  const [blocksSynced, setBlocksSynced] = useState(!editingCourse)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [groupColor,setGroupColor]=useState(editingCourse?.colorMode===0 ? editingCourse.color : '')
  const [showGroupPicker,setShowGroupPicker]=useState(false)
  // 改组色草稿: 确认后只进编辑页草稿并在页面预览, 保存课程时随同一事务落库; 不保存退出即丢弃。
  const [pendingGroupColor,setPendingGroupColor]=useState<string|null>(null)

  // 用户点开课程胶囊 → 编辑页自动落到那颗胶囊所在时段卡 (ref #144, 安卓 LaunchedEffect :326)
  const blockRefs = useRef(new Map<number, HTMLDivElement>())
  const scrolledStage = useRef<string | null>(null)

  // 编辑模式: 同 groupId 全部课按时段特征分组回填多卡 (issue#22)
  useEffect(() => {
    if (!activeEditingCourse || blocksSynced || !defaultTable) return
    let active=true
    void (async () => {
      // ref #144: 空 groupId 不是组 — 跳过组回填 (安卓 :268 eg.groupId.isNotBlank() 同构)
      const group = activeEditingCourse.groupId === '' ? [activeEditingCourse] : await getGroupCourses(defaultTable.id, activeEditingCourse.groupId)
      if (group.length > 0) {
        if(active && !pendingGroupColor) setGroupColor(groupSourceColorHex(group))
        const slots = groupSlotsForEdit(group)
        const edgeNodes = new Set(
          parseTimeSlotRows(effectiveTimeJson).filter((r) => r.edgeClass !== null).map((r) => r.node),
        )
        let bid = 1
        const blocks = slots.map((slotCourses) => {
          const first = slotCourses[0]
          const isEdge = edgeNodes.has(first.startNode)
          const b: MeetingBlockDraft = {
            id: bid++,
            sourceIds: slotCourses.map((c) => c.id),
            fixedDate: (first as Course & { fixedDate?: string|null }).fixedDate,
            days: [...new Set(slotCourses.map((c) => c.day))].sort((a, b) => a - b),
            startNode: first.startNode,
            step: first.step,
            isIrregularTime: first.ownTime,
            startTime: first.startTime || '08:00',
            endTime: first.endTime || '09:40',
            isIrregularNode: isEdge,
            selectedEdgeNode: isEdge ? first.startNode : 0,
            startWeek: first.startWeek,
            endWeek: first.endWeek,
            weekType: first.type as WeekType,
            selectedWeeks: (() => {
              const s = decodeSelectedWeeks(first.selectedWeeks)
              return s ? [...s].sort((a, b) => a - b) : undefined
            })(),
            room: first.room,
            teacher: first.teacher,
            note: first.note,
            color: first.color,
            colorMode: first.colorMode as ColorMode,
            clamped: false,
          }
          return b
        })
        const carried = carriedBlocksRef.current
        carriedBlocksRef.current = null
        if (carried && carried.length > 0) {
          for (const cb of carried) {
            blocks.push({ ...cb, id: bid++, sourceIds: [] })
          }
        }
        if(active) setMeetingBlocks(blocks)
      }
      if(active) setBlocksSynced(true)
    })()
    return ()=>{ active=false }
  },[activeEditingCourse,blocksSynced,defaultTable?.id])

  // ref #144 跳转 (安卓 :326 LaunchedEffect(editingCourse?.id, meetingBlocks.size)):
  // 阶段 = 最终回填态 (synced) 或初始自身卡 (空组直开)。同课程同形态只滚一次 —
  // 用户手动上翻后编辑卡属性 (size 变化) 不再劫持视口。PK 命中 sourceIds 才滚。
  useEffect(() => {
    if (!isEditing || !blocksSynced) return
    const stage = activeEditingCourse!.groupId === '' ? 'init' : 'group'
    if (scrolledStage.current === `${activeEditingCourse!.id}:${stage}`) return
    const idx = findTargetBlockIndex(meetingBlocks, activeEditingCourse ?? null)
    if (idx < 0) return
    scrolledStage.current = `${activeEditingCourse!.id}:${stage}`
    blockRefs.current.get(meetingBlocks[idx].id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, blocksSynced, meetingBlocks.length, activeEditingCourse?.id])

  // 草稿与初始内容的差异; 编辑已有课程时以组内时段回填完成后的内容为基线
  const draftSnapshot = JSON.stringify([courseName, courseAlias, startWeek, endWeek, meetingBlocks, pendingGroupColor, pendingEdgeInserts, pendingEdgeEdits])
  const draftBaseline = useRef<string | null>(null)
  if (draftBaseline.current === null && blocksSynced) draftBaseline.current = draftSnapshot
  const dirty = draftBaseline.current !== null && draftBaseline.current !== draftSnapshot
  const { requestLeave, discardDialog } = useDiscardGuard(dirty && !saving, onBack)

  const sameNameMatch = !isEditing ? findSameNameCourse(courseName, existingTableCourses ?? []) : null
  const canSave = tableRows !== undefined && courseName.trim() !== '' && meetingBlocks.length > 0 && sameNameMatch == null

  function isUntouchedBlankBlock(b: MeetingBlockDraft): boolean {
    if (compact && quickAdd) return false
    const blank = initialMeetingBlock(b.id, null)
    return (
      b.days.length === 1 &&
      b.days[0] === blank.days[0] &&
      b.startNode === blank.startNode &&
      b.step === blank.step &&
      b.isIrregularTime === blank.isIrregularTime &&
      b.isIrregularNode === blank.isIrregularNode &&
      b.startWeek === blank.startWeek &&
      b.endWeek === blank.endWeek &&
      b.weekType === blank.weekType &&
      (!b.selectedWeeks || b.selectedWeeks.length === 0) &&
      b.room === '' &&
      b.teacher === '' &&
      b.note === '' &&
      b.colorMode === 0 &&
      !b.fixedDate
    )
  }

  function switchToEditExisting(target: Course) {
    const nonBlank = meetingBlocks.filter((b) => !isUntouchedBlankBlock(b))
    carriedBlocksRef.current = nonBlank
    setActiveEditingCourse(target)
    setCourseName(target.courseName)
    setCourseAlias(target.alias)
    setCompact(false)
    setBlocksSynced(false)
  }

  function updateBlock(id: number, patch: Partial<MeetingBlockDraft>) {
    setMeetingBlocks((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  }

  function validationStrs() {
    return {
      course_name_empty: t('course_name_empty'),
      week_must_be_positive: t('week_must_be_positive'),
      slot_at_least_one_day: (n: number) => t('slot_at_least_one_day', { v1: n }),
      slot_week_order: (n: number) => t('slot_week_order', { v1: n }),
      irregular_node_required: (n: number) => t('irregular_node_required', { v1: n }),
      slot_start_node_positive: (n: number) => t('slot_start_node_positive', { v1: n }),
      slot_step_positive: (n: number) => t('slot_step_positive', { v1: n }),
      slot_step_exceeds_max: (n: number, s: number, e: number, max: number) =>
        t('slot_step_exceeds_max', { v1: n, v2: s, v3: e, v4: max }),
      irregular_time_format: t('irregular_time_format'),
      irregular_time_order: t('irregular_time_order'),
      slot_time_overlap: (i: number, j: number, days: string) =>
        t('slot_time_overlap', { v1: i, v2: j, v3: days }),
      localizedDay: (d: number) => localizedDay(d, i18n.language),
    }
  }

  /** All questions belong to this immutable draft and snapshot. */
  async function performSave() {
    if(savingRef.current) return
    const issues=validateCourseDraft(courseName,meetingBlocks,startWeek,endWeek,effectiveTimeJson,validationStrs())
    setValidationIssues(issues)
    if(issues.length) return
    savingRef.current=true;setSaving(true);setSaveError('')
    try {
      let table:Table|undefined=defaultTable
      if(!table) {
        if(selectedTableId != null) throw new Error(t('import_target_missing'))
        const { createEmptyTable }=await import('../data/repository')
        const id=await createEmptyTable()
        table=await getTable(id)
      }
      if(!table) throw new Error(t('course_error_pick_table'))
      if(quickAdd && quickAdd.tableId!==undefined && quickAdd.tableId!==table.id) throw new Error(t('course_error_table_changed'))
      const expectedTable={...table}
      const snapshot=await getCourses(table.id)
      const transfers=getHolidayTransfers(table.id)
      const groupId=activeEditingCourse?.groupId ?? cryptoGroupId()
      const drafts=meetingBlocks.flatMap((block)=>block.days.slice().sort((a,b)=>a-b).map((day)=>{
        const colorBlock=block.colorMode===0 ? {...block,color:pendingGroupColor!==null ? pendingGroupColor : (groupColor || block.color)} : block
        const course={...buildCourseEntity(table!.id,groupId,courseName.trim(),colorBlock,day,courseAlias.trim(),effectiveTimeJson),id:0} as Course
        if(block.fixedDate) {
          if(block.startWeek!==block.endWeek || block.days.length!==1) throw new Error(t('course_error_fixed_date'))
          return {...course,fixedDate:dateOfWeekIso(table!.startDate,block.startWeek,day)} as Course
        }
        return course
      }))
      const resolved=isEditing ? drafts : await resolveDraftDestinations(drafts,table,transfers,ask)
      if(!resolved) return
      const existing=snapshot.filter((course)=>isEditing ? (activeEditingCourse!.groupId ? course.groupId!==activeEditingCourse!.groupId : course.id!==activeEditingCourse!.id) : true)
      const details=occurrenceConflictDetails(resolved,existing,{...table,timeJson:effectiveTimeJson},transfers,[1,2,3,4,5,6,7].map((day)=>localizedDay(day,i18n.language)),t('conflict_detail_line'))
      if(details.length && await ask(t('conflict_detail_title'),details.join('\n'),[t('conflict_detail_save_anyway')],true)===null) return
      const repository=await import('../data/repository') as typeof import('../data/repository') & {
        saveCourseDraft:(drafts:Course[],replacingGroupId:string|null,expectedCourses:Course[],expectedTable:Table,draftTimeJson:string,expectedTransfers:HolidayTransferEntry[],replacingCourseId?:number)=>Promise<boolean>
      }
      if(!await repository.saveCourseDraft(resolved,isEditing ? activeEditingCourse!.groupId : null,snapshot,expectedTable,effectiveTimeJson,transfers,isEditing && !activeEditingCourse!.groupId ? activeEditingCourse!.id : undefined,pendingGroupColor ?? undefined)) throw new Error(t('course_error_edit_stale'))
      onSaved()
    } catch(error) {setSaveError(error instanceof Error ? error.message : t('save_failed'))}
    finally {savingRef.current=false;setSaving(false)}
  }

  async function handleDeleteGroup() {
    if (!activeEditingCourse || !defaultTable) return
    if(activeEditingCourse.groupId) await deleteCourseGroup(defaultTable.id, activeEditingCourse.groupId)
    else await deleteCourse(activeEditingCourse.id)
    onSaved()
  }

  async function changeGroupColor(hex:string) {
    setShowGroupPicker(false)
    if(await ask(t('group_color_confirm_title','确认修改组色'),`${hex}\n${t('group_color_confirm_msg','组色会影响本课程所有跟随组色的节次。')}`)===null)return
    // 草稿语义: 确认后只更新编辑页草稿并在页面预览, 保存课程时才随同一事务落库;
    // 不保存直接退出就丢弃 (与安卓 #487 一致)。新建模式同样生效。
    setGroupColor(hex)
    setPendingGroupColor(hex)
    setMeetingBlocks(blocks=>blocks.map(block=>block.colorMode===0 ? {...block,color:hex} : block))
  }

  const sameNamePrompt = sameNameMatch ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div role="status" aria-live="polite" className="m3-body-small" style={{ color: 'var(--md-error)', fontWeight: 500 }}>
        {t('course_same_name_title', '已存在同名课程')}
      </div>
      <div className="m3-body-small" style={{ color: 'var(--md-error)' }}>
        {t('course_same_name_question', '接下来怎么做？')}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button
          type="button"
          className="m3-label-large"
          onClick={() => nameInputRef.current?.focus()}
          style={{
            padding: '6px 12px',
            borderRadius: 999,
            border: '1px solid var(--md-outline)',
            background: 'transparent',
            color: 'var(--md-on-surface)',
            cursor: 'pointer',
          }}
        >
          {t('course_same_name_rename', '改名')}
        </button>
        <button
          type="button"
          className="m3-label-large"
          onClick={() => switchToEditExisting(sameNameMatch)}
          style={{
            padding: '6px 12px',
            borderRadius: 999,
            border: 'none',
            background: 'var(--md-secondary-container)',
            color: 'var(--md-on-secondary-container)',
            cursor: 'pointer',
          }}
        >
          {t('course_same_name_edit_existing', '在同名课程基础上修改')}
        </button>
      </div>
    </div>
  ) : null
  async function resetGroupColor() {
    if(await ask(t('group_color_confirm_title','确认修改组色'),`${t('color_group_auto','自动')}\n${t('group_color_confirm_msg','组色会影响本课程所有跟随组色的节次。')}`)===null)return
    setGroupColor('')
    setPendingGroupColor('')
    setMeetingBlocks(blocks=>blocks.map(block=>block.colorMode===0 ? {...block,color:''} : block))
  }

  if (compact && quickAdd) {
    const block=meetingBlocks[0]
    return <div style={{ padding:16,display:'flex',flexDirection:'column',gap:16 }}>
      <SubPageHeader title={t('occurrence_quick_title')} onBack={()=>{if(!saving)requestLeave()}} />
      {discardDialog}
      <fieldset disabled={saving} style={{ margin:0,border:0,minWidth:0,padding:16,borderRadius:28,background:'var(--md-surface-container)',display:'flex',flexDirection:'column',gap:12 }}>
        <div className="m3-body-medium">{[quickAdd.date, localizedDay(quickAdd.day,i18n.language), t('occurrence_periods',{v1:quickAdd.startNode,v2:quickAdd.startNode+quickAdd.step-1})].join(t('course_summary_separator'))}</div>
        <Field inputRef={nameInputRef} label={t('course_name_required')} value={courseName} onChange={setCourseName} />
        {sameNamePrompt}
        <Field label={t('course_alias')} value={courseAlias} onChange={setCourseAlias} />
        <Field label={t('course_teacher')} value={block.teacher} onChange={(teacher) => updateBlock(block.id,{ teacher })} />
        <Field label={t('course_room')} value={block.room} onChange={(room) => updateBlock(block.id,{ room })} />
        <Field multiline label={t('course_note')} value={block.note} onChange={(note) => updateBlock(block.id,{ note })} />
        <ColorSection compact block={block} groupColor={groupColor} onChange={(patch) => updateBlock(block.id,patch)} />
        {validationIssues.map((issue,i) => <div key={i} role="alert" style={{ color:'var(--md-error)' }}>{issue.message}</div>)}
      </fieldset>
      <div className="quick-add-footer">
      <button data-glass-role="tinted" data-glass-tint="var(--md-primary)" className="occurrence-primary" style={{minHeight:56}} disabled={!canSave || saving} onClick={() => void performSave()}>{saving ? t('course_saving') : t('save_course')}</button>
      <button data-glass-role="tinted" data-glass-tint="var(--md-secondary-container)" className="occurrence-secondary" disabled={saving} onClick={() => setCompact(false)}>{t('course_more_settings')}</button>
      </div>
      {saveError && <p role="alert" style={{color:'var(--md-error)'}}>{saveError}</p>}
      {saveDialogs}
    </div>
  }

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <SubPageHeader onBack={()=>{if(!saving)requestLeave()}} title={isEditing ? t('edit_course') : t('create_course')} />
      {discardDialog}

      {validationIssues.length > 0 && (
        <div
          className="m3-card"
          style={{
            padding: 14,
            borderRadius: 16,
            background: 'var(--md-error-container)',
            color: 'var(--md-on-error-container)',
          }}
        >
          <div className="m3-title-small" style={{ fontWeight: 600, marginBottom: 6 }}>
            {t('fix_issues_first')}
          </div>
          {validationIssues.slice(0, 4).map((iss, i) => (
            <div key={i} className="m3-body-small">• {iss.message}</div>
          ))}
          {validationIssues.length > 4 && (
            <div className="m3-label-small">
              {t('more_unexpanded', { v1: validationIssues.length - 4 })}
            </div>
          )}
        </div>
      )}

      {/* 基础信息 — 与时段卡同用 large 圆角 (Android AddCourseScreen CardSection) */}
      <div
        className="m3-card m3-card-shape-large"
        style={{
          padding: 16,
          background: 'var(--md-surface-container)',
          display: 'flex', flexDirection: 'column', gap: 12,
        }}
      >
        <div>
          <div className="m3-title-medium" style={{ fontWeight: 600 }}>{t('course_basic_info')}</div>
          <div className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>{t('course_basic_info_sub')}</div>
        </div>
        <Field inputRef={nameInputRef} label={t('course_name_required')} value={courseName} onChange={setCourseName} />
        {sameNamePrompt}
        <Field label={t('course_alias')} value={courseAlias} onChange={setCourseAlias} />
        <div style={{display:'flex',flexDirection:'column',gap:8}}>
          <span className="m3-label-large" style={{color:'var(--md-on-surface-variant)'}}>{t('course_group_color','组色')}</span>
          <div style={{display:'flex',flexWrap:'wrap',justifyContent:'space-between',alignItems:'center',gap:8}}>
            <GroupColorValue hex={groupColor}/>
            <div style={{display:'flex',alignItems:'center',gap:8}}>
              {groupColor.trim() !== '' && groupColor.toUpperCase() !== SENTINEL_COLOR && (
                <button data-glass-role="plain" type="button" className="occurrence-secondary" disabled={saving} onClick={()=>void resetGroupColor()}>
                  {t('reset_group_color','恢复默认')}
                </button>
              )}
              <button data-glass-role="tinted" data-glass-tint="var(--md-secondary-container)" type="button" className="occurrence-secondary" disabled={saving} onClick={()=>setShowGroupPicker(true)}>{t('change_group_color','改组色')}</button>
            </div>
          </div>
        </div>
      </div>

      {/* 周次范围 — 28dp 圆角 + surfaceContainer */}
      <div
        className="m3-card m3-card-shape-large"
        style={{
          padding: 16,
          background: 'var(--md-surface-container)',
          display: 'flex', flexDirection: 'column', gap: 12,
        }}
      >
        <div>
          <div className="m3-title-medium" style={{ fontWeight: 600 }}>{t('week_range')}</div>
          <div className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>{t('week_range_sub')}</div>
        </div>
        <IntRangeSlider label={`${t('week_range')} ${startWeek}–${endWeek}`} max={Math.max(defaultTable?.maxWeek ?? 20, endWeek)} start={startWeek} end={endWeek} initialStart={editingCourse?.startWeek} initialEnd={editingCourse?.endWeek} onChange={(s,e) => { setStartWeek(s); setEndWeek(e) }} />
        <button data-glass-role="tinted" data-glass-tint="var(--md-secondary-container)"
          onClick={() => setMeetingBlocks((bs) => bs.map((b) => ({ ...b, startWeek, endWeek })))}
          style={{
            height: 48, borderRadius: 16, padding: '0 16px', border: 'none', cursor: 'pointer',
            background: 'var(--md-secondary-container)', color: 'var(--md-on-secondary-container)',
            fontSize: 14, fontWeight: 600,
          }}
        >
          {t('apply_to_all_slots')}
        </button>
      </div>

      {/* 上课时段 */}
      <div style={{ padding: '0 4px' }}>
        <div className="m3-title-medium" style={{ fontWeight: 600 }}>{t('meeting_slots')}</div>
        <div className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>{t('meeting_slots_sub')}</div>
      </div>

      {meetingBlocks.map((block, index) => (
        <div
          key={`${block.id}:${block.sourceIds?.join(',') ?? 'new'}`}
          ref={(el) => {
            // ref #144: 记录卡 DOM 节点供跳转 scrollIntoView
            if (el) blockRefs.current.set(block.id, el)
            else blockRefs.current.delete(block.id)
          }}
        >
        <MeetingBlockCard
          title={t('slot_n', { v1: index + 1 })}
          block={block}
          groupColor={groupColor}
          defaultExpanded={!isEditing || !block.sourceIds?.length || (blocksSynced && findTargetBlockIndex(meetingBlocks, activeEditingCourse ?? null) === index)}
          maxWeek={Math.max(defaultTable?.maxWeek ?? 20, block.endWeek)}
          isEditing={isEditing}
          canRemove={meetingBlocks.length > 1}
          maxStd={maxStdOf(effectiveTimeJson)}
          timeJson={effectiveTimeJson}
          issues={validationIssues.filter((iss) => iss.blockId === block.id).map((iss) => iss.message)}
          onRemove={() => setMeetingBlocks((bs) => bs.filter((b) => b.id !== block.id))}
          onChange={(patch) => updateBlock(block.id, patch)}
          onPickExistingEdge={(node) =>
            updateBlock(block.id, { isIrregularNode: true, selectedEdgeNode: node, clamped: false })
          }
          onPickNewEdgeSlot={(start, end, node, edgeClass) => {
            // node 由 edgeCandidates 同构计算(insertEdgeNode 内的 same 编号算法)
            // 这里把候选 node 一并存入, 关闭开关时按 ownerBlockId + node 回收
            setPendingEdgeInserts((arr) => [
              ...arr.filter((x) => x.ownerBlockId !== block.id),
              { edgeClass, node, start, end, ownerBlockId: block.id },
            ])
            updateBlock(block.id, { isIrregularNode: true, selectedEdgeNode: node, clamped: false })
          }}
          onEditExistingSlot={(node, start, end) => {
            setPendingEdgeEdits((arr) => [...arr.filter((x) => x.node !== node), { node, start, end }])
          }}
          onDeselectEdge={(released) => {
            // 本卡独占的新建槽位: 无他卡引用同 node 即回收 (Android §2.3 槽位复用)
            setPendingEdgeInserts((arr) => arr.filter((ins) => {
              if (ins.ownerBlockId !== block.id || ins.node !== released) return true
              return meetingBlocks.some((o) => o.id !== block.id && o.isIrregularNode && o.selectedEdgeNode === released)
            }))
            updateBlock(block.id, { isIrregularNode: false, selectedEdgeNode: 0 })
          }}
          onToggleIrregularTime={(next) => {
            if (next) {
              // §2.4 B 规则: 起止空时按本卡生效时间预填, 编辑模式回填已在 blocks 构造时给值
              const patch: Partial<MeetingBlockDraft> = { isIrregularTime: true }
              if (block.startTime === '' || block.endTime === '') {
                const r = blockEffectiveRange({ ...block, isIrregularTime: false }, effectiveTimeJson)
                patch.startTime = r?.[0] ?? '08:00'
                patch.endTime = r?.[1] ?? '09:40'
              }
              updateBlock(block.id, patch)
            } else {
              updateBlock(block.id, { isIrregularTime: false })
            }
          }}
        />
        </div>
      ))}

      <button data-glass-role="tinted" data-glass-tint="var(--md-secondary-container)"
        onClick={() =>
          setMeetingBlocks((bs) => [
            ...bs,
            {
              ...initialMeetingBlock(Math.max(...bs.map((b) => b.id), 0) + 1),
              days: [2],
              startNode: 3,
              startTime: '10:00',
              endTime: '11:40',
            },
          ])
        }
        style={{
          height: 48, borderRadius: 16, padding: '0 16px', border: 'none', cursor: 'pointer',
          background: 'var(--md-secondary-container)', color: 'var(--md-on-secondary-container)',
          fontSize: 14, fontWeight: 600,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}
      >
        <IconAdd size={18} />
        {t('add_slot')}
      </button>

      <button data-glass-role="tinted" data-glass-tint="var(--md-primary)"
        onClick={() => void performSave()}
        disabled={!canSave || saving}
        style={{
          height: 56, borderRadius: 16, padding: '0 16px', border: 'none', cursor: canSave ? 'pointer' : 'default',
          background: 'var(--md-primary)', color: 'var(--md-on-primary)',
          fontSize: 15, fontWeight: 600, opacity: canSave ? 1 : 0.5,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}
      >
        <IconCheck size={18} />
        {isEditing ? t('save_course') : t('create_course_btn')}
      </button>

      {isEditing && (
        <button data-glass-role="tinted" data-glass-tint="var(--md-error-container)"
          onClick={() => setShowDeleteConfirm(true)}
          style={{
            height: 48, borderRadius: 16, padding: '0 16px', border: 'none', cursor: 'pointer',
            background: 'var(--md-error-container)', color: 'var(--md-on-error-container)',
            fontSize: 14, fontWeight: 600,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}
        >
          <IconDelete size={18} />
          {t('delete_course')}
        </button>
      )}

      {saveError && <p role="alert" style={{color:'var(--md-error)'}}>{saveError}</p>}
      {saveDialogs}

      {showGroupPicker && <ColorPickerDialog initialHex={groupColor || SENTINEL_COLOR} onDismiss={()=>setShowGroupPicker(false)} onConfirm={hex=>void changeGroupColor(hex)}/>}

      {showDeleteConfirm && (
        <AlertDialog title={t('confirm_delete')} onDismiss={() => setShowDeleteConfirm(false)}>
          <div className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>
            {t('delete_course_confirm', { v1: activeEditingCourse?.courseName ?? '' })}
          </div>
          <div style={{marginTop:12}}><DialogActionButtons confirmText={t('delete')} destructive onConfirm={()=>{setShowDeleteConfirm(false);void handleDeleteGroup()}} dismissText={t('cancel')} onDismiss={()=>setShowDeleteConfirm(false)}/></div>
        </AlertDialog>
      )}
    </div>
  )
}

// ── MeetingBlockCard — 单时段卡 ─────────────────────────────────────────

function MeetingBlockCard({
  title, block, groupColor,defaultExpanded, maxWeek, isEditing, canRemove, maxStd, issues, timeJson, onRemove, onChange,
  onPickExistingEdge, onPickNewEdgeSlot, onEditExistingSlot, onDeselectEdge, onToggleIrregularTime,
}: {
  title: string
  defaultExpanded: boolean
  maxWeek: number
  isEditing: boolean
  block: MeetingBlockDraft
  groupColor:string
  canRemove: boolean
  maxStd: number
  issues: string[]
  timeJson: string
  onRemove: () => void
  onChange: (patch: Partial<MeetingBlockDraft>) => void
  onPickExistingEdge: (node: number) => void
  onPickNewEdgeSlot: (start: string, end: string, node: number, edgeClass: 'before' | 'after') => void
  onEditExistingSlot: (node: number, start: string, end: string) => void
  onDeselectEdge: (released: number) => void
  onToggleIrregularTime: (next: boolean) => void
}) {
  const { t, i18n } = useTranslation()

  const [expanded, setExpanded] = useState(defaultExpanded)
  const baseline = useRef({ startNode: block.startNode, endNode: block.startNode + block.step - 1, startWeek: block.startWeek, endWeek: block.endWeek })
  useEffect(() => { if (defaultExpanded) setExpanded(true) }, [defaultExpanded])

  // 受控折叠态 — 编辑已启用任一非常规项的卡时默认展开 (Android §4 IrregularOptionsSection)
  const [irregularOpen, setIrregularOpen] = useState(block.isIrregularNode || block.isIrregularTime)
  const [edgePickerOpen, setEdgePickerOpen] = useState(false)
  const [newSlotDraft, setNewSlotDraft] = useState<{ node: number; start: string; end: string; edgeClass: 'before' | 'after' } | null>(null)
  const [slotEditDraft, setSlotEditDraft] = useState<{ node: number; start: string; end: string } | null>(null)

  function toggleDay(day: number) {
    const days = block.days.includes(day)
      ? block.days.filter((d) => d !== day)
      : [...block.days, day]
    onChange({ days })
  }

  const weekTypes: Array<[WeekType, string]> = [
    [0, t('week_every')], [1, t('week_odd')], [2, t('week_even')], [3, t('week_custom')],
  ]

  const selectedCandidate: EdgeCandidate | null = block.isIrregularNode
    ? edgeCandidates(timeJson).find((c) => c.node === block.selectedEdgeNode) ?? null
    : null

  // §2.4 B 规则: 联动起止与时长 (任一为 null → duration 为空; 改时长反推 end, 跨午夜回退清空)
  function setStart(start: string) {
    const s = parseHm(start)
    const e = parseHm(block.endTime)
    const patch: Partial<MeetingBlockDraft> = { startTime: start }
    if (s !== null && e !== null && e > s) patch.endTime = endHm(s, e - s)
    onChange(patch)
  }
  function setEnd(end: string) {
    const s = parseHm(block.startTime)
    const e = parseHm(end)
    const patch: Partial<MeetingBlockDraft> = { endTime: end }
    if (s !== null && e !== null && e > s) patch.endTime = end
    onChange(patch)
  }
  function setDuration(mins: number) {
    const s = parseHm(block.startTime)
    if (s === null || mins <= 0) {
      onChange({ startTime: block.startTime, endTime: block.endTime })
      return
    }
    const eMin = s + mins
    // plusMinutes 跨午夜(end<=start) → 回退清空交由校验
    if (eMin <= s || eMin >= 24 * 60) {
      onChange({ startTime: '', endTime: '' })
      return
    }
    onChange({ startTime: hmOf(s), endTime: hmOf(eMin) })
  }

  return (
    <div
      className="m3-card"
      style={{
        padding: 14,
        borderRadius: 16,
        // issue#9 延伸: NumberField 被夹紧时 block.clamped=true 也走 errorContainer
        background: issues.length > 0 || block.clamped ? 'var(--md-error-container)' : 'var(--md-surface-container-high)',
        display: 'flex', flexDirection: 'column', gap: 12,
      }}
    >
      {block.clamped && (
        <div className="m3-label-small" style={{ color: 'var(--md-on-error-container)' }}>
          {t('slot_step_clamped_hint', { v3: maxStd })}
        </div>
      )}
      <div data-slot-header style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div data-glass-plain role="button" tabIndex={0} aria-label={title} aria-expanded={expanded} onClick={() => setExpanded(!expanded)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(!expanded) } }} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
          <div className="m3-title-small" style={{ fontWeight: 600 }}>{title}</div>
          <div className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>
            {block.days.length === 0
              ? t('select_at_least_one_day')
              : t('selected_days', { v1: block.days.slice().sort((a, b) => a - b).map((d) => localizedDay(d, i18n.language)).join(' / ') })}
          </div>
          <div className="m3-label-small">{[
            t('slot_summary_week_range', { v1: block.startWeek, v2: block.endWeek }),
            block.isIrregularTime ? `${block.startTime}–${block.endTime}` : t('occurrence_periods', { v1: block.startNode, v2: block.startNode + block.step - 1 }),
            block.room,
            block.teacher,
          ].filter(Boolean).join(t('course_summary_separator'))}</div>
        </div>
        {canRemove && (
          <button data-glass-role="regular" data-glass-icon="true"
            onClick={onRemove}
            aria-label={t('delete_slot')}
            style={{
              border: 'none', background: 'transparent', cursor: 'pointer',
              padding: 0, width:48, height:48, flexShrink:0, borderRadius:24, color: 'var(--md-on-surface-variant)',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <IconClose size={18} />
          </button>
        )}
        <button data-glass-role="regular" data-glass-icon="true" type="button" aria-label={t(expanded ? 'course_slot_collapse' : 'course_slot_expand')} aria-expanded={expanded} onClick={() => setExpanded(!expanded)} style={{ width: 48, height: 48, flexShrink:0, border: 'none', background: 'transparent', borderRadius: 18, cursor: 'pointer', transform: expanded ? 'rotate(90deg)' : 'none', color: 'var(--md-on-surface-variant)' }}><IconChevronRight size={20} /></button>
      </div>

      {expanded && <>
      {/* 星期多选 — 两行网格: 4 列 × 2 行 + 第 2 行末占位 (Android MultiDayPicker §10) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
          {[1, 2, 3, 4].map((d) => {
            const on = block.days.includes(d)
            return (
              <button data-glass-role="regular" data-glass-selected={on ? "true" : undefined} data-glass-tint={on ? "var(--md-primary)" : undefined}
                key={d}
                onClick={() => toggleDay(d)}
                aria-pressed={on}
                style={{
                  height: 40, borderRadius: 12, border: 'none', cursor: 'pointer', fontSize: 14,
                  background: on ? 'var(--md-primary)' : 'var(--md-surface-container-highest)',
                  color: on ? 'var(--md-on-primary)' : 'var(--md-on-surface)',
                  fontWeight: 500,
                }}
              >
                {localizedDay(d, i18n.language)}
              </button>
            )
          })}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
          {[5, 6, 7].map((d) => {
            const on = block.days.includes(d)
            return (
              <button data-glass-role="regular" data-glass-selected={on ? "true" : undefined} data-glass-tint={on ? "var(--md-primary)" : undefined}
                key={d}
                onClick={() => toggleDay(d)}
                aria-pressed={on}
                style={{
                  height: 40, borderRadius: 12, border: 'none', cursor: 'pointer', fontSize: 14,
                  background: on ? 'var(--md-primary)' : 'var(--md-surface-container-highest)',
                  color: on ? 'var(--md-on-primary)' : 'var(--md-on-surface)',
                  fontWeight: 500,
                }}
              >
                {localizedDay(d, i18n.language)}
              </button>
            )
          })}
          <div aria-hidden="true" />
        </div>
      </div>

      {/* 标准节次 — max=maxStd (§10); 任一字段成功编辑复位 clamped */}
      {!block.isIrregularNode && (
        <IntRangeSlider label={t('occurrence_periods', { v1: block.startNode, v2: block.startNode + block.step - 1 })} max={maxStd} start={Math.max(1, Math.min(maxStd, block.startNode))} end={Math.max(1, Math.min(maxStd, block.startNode + block.step - 1))} initialStart={isEditing ? baseline.current.startNode : undefined} initialEnd={isEditing ? baseline.current.endNode : undefined} onChange={(s,e) => onChange({ startNode: s, step: e-s+1, clamped: false })} />
      )}

      {/* 非常规选项折叠栏 — surfaceContainerHighest 底, 12dp 圆角, chevron 旋转动画 (§4) */}
      <div
        style={{
          background: 'var(--md-surface-container-highest)',
          borderRadius: 12,
        }}
      >
        <div data-glass-plain
          role="button"
          aria-expanded={irregularOpen}
          onClick={() => setIrregularOpen((v) => !v)}
          style={{
            display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
            padding: '10px 12px', userSelect: 'none',
          }}
        >
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="m3-body-medium" style={{ fontWeight: 600 }}>
              {t('irregular_options_section')}
            </span>
            <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>
              {irregularOpen
                ? t('irregular_options_section_sub')
                : irregularOptionsSummary(
                    block.isIrregularNode,
                    block.isIrregularTime,
                    block.startTime,
                    block.endTime,
                    t('edge_node_label', { v1: block.selectedEdgeNode }),
                    block.selectedEdgeNode,
                    t('irregular_node_switch'),
                    t('irregular_time_switch'),
                  ) || t('irregular_options_section_sub')}
            </span>
          </div>
          <div
            style={{
              transition: 'transform 0.2s ease',
              transform: `rotate(${irregularOpen ? 90 : 0}deg)`,
              display: 'inline-flex',
              color: 'var(--md-on-surface-variant)',
            }}
          >
            <IconChevronRight size={20} />
          </div>
        </div>
        <div
          style={{
            maxHeight: irregularOpen ? 600 : 0,
            opacity: irregularOpen ? 1 : 0,
            overflow: 'hidden',
            transition: 'max-height 0.2s ease, opacity 0.2s ease',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '0 12px 12px' }}>
            {/* 开关一 — 非常规节次 */}
            <SwitchRow
              label={t('irregular_node_switch')}
              sub={t('irregular_node_switch_sub')}
              checked={block.isIrregularNode}
              onChange={(on) => {
                if (on) {
                  // 开 → 弹候选弹层; selectedEdgeNode 暂不锁, 待弹层回调再写
                  setEdgePickerOpen(true)
                } else {
                  const released = block.selectedEdgeNode
                  onChange({ isIrregularNode: false, selectedEdgeNode: 0, clamped: false })
                  onDeselectEdge(released)
                }
                setIrregularOpen(true)
              }}
            />
            {block.isIrregularNode && selectedCandidate && (
              <div
                style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  background: selectedCandidate.exists ? 'var(--md-secondary-container)' : 'var(--md-surface-container-highest)',
                  color: selectedCandidate.exists ? 'var(--md-on-secondary-container)' : 'var(--md-on-surface)',
                  borderRadius: 12, padding: '10px 12px',
                }}
              >
                <span className="m3-body-medium" style={{ flex: 1 }}>
                  {selectedCandidate.exists
                    ? t('edge_node_range', { v1: selectedCandidate.node, v2: selectedCandidate.start, v3: selectedCandidate.end })
                    : t('edge_node_label', { v1: selectedCandidate.node })}
                </span>
                {selectedCandidate.exists && (
                  <button data-glass-role="regular" data-glass-icon="true"
                    onClick={() =>
                      setSlotEditDraft({
                        node: selectedCandidate.node,
                        start: selectedCandidate.start,
                        end: selectedCandidate.end,
                      })
                    }
                    aria-label={t('irregular_slot_edit_title', { v1: selectedCandidate.node })}
                    style={{
                      border: 'none', background: 'transparent', cursor: 'pointer',
                      padding: 0, width: 48, height: 48, borderRadius: 24, flexShrink: 0, color: 'var(--md-on-surface-variant)',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >
                    <IconEdit size={18} />
                  </button>
                )}
              </div>
            )}
            {/* 开关二 — 非常规时间 */}
            <SwitchRow
              label={t('irregular_time_switch')}
              sub={t('irregular_time_switch_sub')}
              checked={block.isIrregularTime}
              onChange={(on) => onToggleIrregularTime(on)}
            />
            {block.isIrregularTime && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', gap: 12 }}>
                  <TimeField
                    label={t('start_time')}
                    value={block.startTime}
                    onChange={setStart}
                  />
                  <TimeField
                    label={t('end_time')}
                    value={block.endTime}
                    onChange={setEnd}
                  />
                </div>
                <NumberField
                  label={t('irregular_duration_label')}
                  value={durationMinutes(block.startTime, block.endTime)}
                  max={1440}
                  onChange={setDuration}
                  onClamp={() => onChange({ startTime: '', endTime: '' })}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 每卡周次 */}
      <IntRangeSlider label={t('slot_summary_week_range', { v1: block.startWeek, v2: block.endWeek })} max={maxWeek} start={block.startWeek} end={block.endWeek} initialStart={isEditing ? baseline.current.startWeek : undefined} initialEnd={isEditing ? baseline.current.endWeek : undefined} onChange={(s,e) => onChange({ startWeek:s, endWeek:e })} />

      {/* 单双周 4 态 — AddCourseScreen.kt: SegmentedSwitcher fillMaxWidth, 默认容器 */}
      <SegmentedSwitcher
        options={weekTypes.map(([, label]) => label)}
        selected={weekTypes.findIndex(([val]) => val === block.weekType)}
        onSelect={(i) => {
          const nextType = weekTypes[i][0]
          if (nextType === 3) {
            const existing = block.selectedWeeks?.length
              ? block.selectedWeeks
              : Array.from({ length: Math.max(0, block.endWeek - block.startWeek + 1) }, (_, idx) => block.startWeek + idx).filter((w) =>
                  block.weekType === 1 ? w % 2 === 1 : block.weekType === 2 ? w % 2 === 0 : true
                )
            onChange({ weekType: nextType, selectedWeeks: existing })
          } else {
            onChange({ weekType: nextType })
          }
        }}
      />

      {block.weekType === 3 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>
              {t('course_weeks_pick_individual', '按周次点选')}
            </span>
            <span className="m3-label-small" style={{ color: 'var(--md-primary)' }}>
              {t('course_weeks_selected_count', { v1: (block.selectedWeeks ?? []).length, defaultValue: `已选 ${(block.selectedWeeks ?? []).length} 周` })}
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {Array.from({ length: maxWeek }, (_, idx) => idx + 1).map((w) => {
              const selectedSet = new Set(block.selectedWeeks ?? [])
              const active = selectedSet.has(w)
              return (
                <button
                  key={w}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    const nextSet = new Set(selectedSet)
                    if (nextSet.has(w)) {
                      if (nextSet.size <= 1) return
                      nextSet.delete(w)
                    } else {
                      nextSet.add(w)
                    }
                    const sorted = [...nextSet].sort((a, b) => a - b)
                    onChange({
                      selectedWeeks: sorted,
                      startWeek: sorted[0],
                      endWeek: sorted[sorted.length - 1],
                    })
                  }}
                  style={{
                    minWidth: 34,
                    height: 30,
                    padding: '0 8px',
                    borderRadius: 999,
                    border: active ? '1px solid var(--md-primary)' : '1px solid var(--md-outline-variant)',
                    background: active ? 'var(--md-primary-container)' : 'transparent',
                    color: active ? 'var(--md-on-primary-container)' : 'var(--md-on-surface-variant)',
                    fontSize: 12,
                    fontWeight: active ? 600 : 400,
                    cursor: 'pointer',
                  }}
                >
                  {w}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <Field label={t('course_teacher')} value={block.teacher} onChange={(v) => onChange({ teacher: v })} />
      <Field label={t('course_room')} value={block.room} onChange={(v) => onChange({ room: v })} />
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>{t('course_note')}</span>
        <textarea value={block.note} onChange={(e) => onChange({ note: e.target.value })} rows={2} style={{ ...fieldStyle, resize: 'vertical' }} />
      </label>

      {/* 颜色三态 — 开关 + 32dp 圆点 + Switch 首次开 → AUTO (Android ColorSection §11) */}
      <ColorSection block={block} groupColor={groupColor} onChange={onChange} />

      {issues.map((issue, i) => (
        <div key={i} className="m3-label-small" style={{ color: 'var(--md-error)' }}>{issue}</div>
      ))}

      </>}

      {/* 候选节次弹层 — Before/After 两组, exists 行 secondaryContainer, else 行 surfaceContainerHighest (§2.2) */}
      {edgePickerOpen && (
        <Overlay onDismiss={() => setEdgePickerOpen(false)}>
          <h2 className="m3-title-medium" style={{ margin: 0 }}>{t('irregular_node_pick')}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {edgeCandidates(timeJson).map((c) => (
              <button data-glass-plain
                key={`${c.edgeClass}-${c.node}`}
                onClick={() => {
                  if (c.exists) {
                    onPickExistingEdge(c.node)
                    setEdgePickerOpen(false)
                  } else {
                    setNewSlotDraft({ node: c.node, start: '', end: '', edgeClass: c.edgeClass })
                    setEdgePickerOpen(false)
                  }
                }}
                className="m3-body-medium"
                style={{
                  width: '100%', textAlign: 'left',
                  padding: '10px 12px', border: 'none', cursor: 'pointer',
                  borderRadius: 12,
                  background: c.exists ? 'var(--md-secondary-container)' : 'var(--md-surface-container-highest)',
                  color: c.exists ? 'var(--md-on-secondary-container)' : 'var(--md-on-surface)',
                }}
              >
                {c.exists
                  ? t('edge_node_range', { v1: c.node, v2: c.start, v3: c.end })
                  : t('irregular_node_new', { v1: c.node })}
              </button>
            ))}
          </div>
        </Overlay>
      )}
      {/* 新建槽位弹窗 — 起止 + 校验 disabled (§2.2) */}
      {newSlotDraft && (
        <NewEdgeSlotDialog
          node={newSlotDraft.node}
          start={newSlotDraft.start}
          end={newSlotDraft.end}
          onChangeStart={(s) => setNewSlotDraft({ ...newSlotDraft, start: s })}
          onChangeEnd={(e) => setNewSlotDraft({ ...newSlotDraft, end: e })}
          onConfirm={() => {
            if (parseHm(newSlotDraft.start) === null || parseHm(newSlotDraft.end) === null) return
            onPickNewEdgeSlot(newSlotDraft.start, newSlotDraft.end, newSlotDraft.node, newSlotDraft.edgeClass)
            setNewSlotDraft(null)
          }}
          onDismiss={() => setNewSlotDraft(null)}
        />
      )}
      {/* 已有槽位默认时间编辑弹窗 (§2.5) */}
      {slotEditDraft && (
        <NewEdgeSlotDialog
          node={slotEditDraft.node}
          start={slotEditDraft.start}
          end={slotEditDraft.end}
          onChangeStart={(s) => setSlotEditDraft({ ...slotEditDraft, start: s })}
          onChangeEnd={(e) => setSlotEditDraft({ ...slotEditDraft, end: e })}
          onConfirm={() => {
            if (parseHm(slotEditDraft.start) === null || parseHm(slotEditDraft.end) === null) return
            onEditExistingSlot(slotEditDraft.node, slotEditDraft.start, slotEditDraft.end)
            setSlotEditDraft(null)
          }}
          onDismiss={() => setSlotEditDraft(null)}
        />
      )}
    </div>
  )
}

// ── helpers ─────────────────────────────────────────────────────────────

/** endHm — minutes 加到 s 分钟数后转 HH:mm 字符串 (parseHm 已是分钟数) */
function endHm(startMin: number, deltaMin: number): string {
  return hmOf(startMin + deltaMin)
}

/** hmOf — 分钟数 → HH:mm 字符串 (0..1439) */
function hmOf(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** durationMinutes — 起止差(分钟), 任一失败返 0 (回填 NumberField 用) */
function durationMinutes(start: string, end: string): number {
  const s = parseHm(start)
  const e = parseHm(end)
  if (s === null || e === null || e <= s) return 0
  return e - s
}

/** irregularOptionsSummary — 收起时栏头摘要 (§4 折叠栏) */
function irregularOptionsSummary(
  isIrregularNode: boolean,
  isIrregularTime: boolean,
  startTime: string,
  endTime: string,
  edgeNodeLabel: string,
  selectedEdgeNode: number,
  nodeSwitchLabel: string,
  timeSwitchLabel: string,
): string {
  const parts: string[] = []
  if (isIrregularNode) {
    parts.push(selectedEdgeNode > 0 ? `${nodeSwitchLabel} · ${edgeNodeLabel}` : nodeSwitchLabel)
  }
  if (isIrregularTime) {
    if (startTime && endTime) parts.push(`${timeSwitchLabel} · ${startTime}–${endTime}`)
    else parts.push(timeSwitchLabel)
  }
  return parts.join(' / ')
}

/** '#RRGGBB' → '#FFRRGGBB' (ARGB, Course.color 存储形态) */
// export function argbOf ... — 当前未消费, 保留接口但暂不导出 (T21 courseColor 落地后接入)

function maxStdOf(timeJson: string): number {
  // 避免循环 import — 本地实现 maxStandardNode (标准 1..N 连续段上界)
  try {
    const rows = parseTimeSlotRows(timeJson).filter((r) => r.edgeClass === null)
    let expect = 1
    for (const r of rows) {
      if (r.node !== expect) break
      expect++
    }
    return expect - 1
  } catch {
    return 12
  }
}

/** crypto.randomUUID 兜底 (http 非安全上下文) */
function cryptoGroupId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `g_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

// ── 颜色三态 (§11 ColorSection) ─────────────────────────────────────────

function cssCourseColor(hex:string) {const rgb=parseHex(hex);return rgb ? rgbToHex(rgb) : 'var(--md-surface-variant)'}
function GroupColorValue({hex}:{hex:string}) {
  const {t}=useTranslation()
  const custom=hex.trim()!=='' && hex.toUpperCase()!==SENTINEL_COLOR
  return <div style={{display:'flex',alignItems:'center',gap:8,paddingRight:8}}><span aria-hidden style={{width:20,height:20,flexShrink:0,borderRadius:'50%',background:custom ? cssCourseColor(hex) : 'var(--md-surface-variant)'}}/><span className="m3-label-small" style={{color:'var(--md-on-surface-variant)'}}>{custom ? hex : t('color_group_auto','自动（黄金角色）')}</span></div>
}

function ColorSection({
  block, groupColor,onChange,compact = false,
}: {
  compact?: boolean
  block: MeetingBlockDraft
  groupColor:string
  onChange: (patch: Partial<MeetingBlockDraft>) => void
}) {
  const { t } = useTranslation()
  const useDifferent = block.colorMode !== 0
  const [showPicker, setShowPicker] = useState(false)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {compact ? <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <span className="m3-label-large" style={{ flex: 1 }}>{t('course_color')}</span>
        <button type="button" data-glass-role="regular" data-glass-selected={block.colorMode !== 2 ? 'true' : undefined} data-glass-tint={block.colorMode !== 2 ? 'var(--md-primary)' : undefined} aria-pressed={block.colorMode !== 2} onClick={() => onChange({ colorMode: 0, color: '' })} style={{ minHeight: 40, padding: '8px 16px', border: 'none', borderRadius: 12, cursor: 'pointer', background: block.colorMode !== 2 ? 'var(--md-primary-container)' : 'var(--md-surface-container-high)', color: 'var(--md-on-surface)' }}>{t('color_auto')}</button>
        <button type="button" className="m3-button-tonal" data-glass-role="tinted" data-glass-tint="var(--md-secondary-container)" onClick={() => setShowPicker(true)}>{t('color_custom')}</button>
      </div> : <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span className="m3-label-large" style={{ color: 'var(--md-on-surface-variant)' }}>
          {t('course_color')}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>
            {t('color_custom_switch','自定义颜色')}
          </span>
          <Switch
            label={t('color_custom_switch','自定义颜色')}
            checked={useDifferent}
            onChange={() => {
              if (useDifferent) {
                onChange({ colorMode: 0 })
              } else {
                // 首次打开: 落 AUTO (Android 同构)
                onChange({ colorMode: 1 })
              }
            }}
          />
        </div>
      </div>
      {!useDifferent && <GroupColorValue hex={groupColor}/>}
      {useDifferent && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* 自动 — 32dp 高胶囊, 选中 primaryContainer 底, 文字随语言加宽 */}
          <button data-glass-plain
            onClick={() => onChange({ colorMode: 1, color: '' })}
            aria-label={t('color_auto')}
            style={{
              minWidth: 32, height: 32, padding: '0 8px', borderRadius: 16, border: 'none', cursor: 'pointer',
              background: block.colorMode === 1 ? 'var(--md-primary-container)' : 'var(--md-surface-variant)',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 11, fontWeight: 500,
              color: block.colorMode === 1 ? 'var(--md-on-primary-container)' : 'var(--md-on-surface-variant)',
            }}
          >
            {t('color_auto')}
          </button>
          {/* 自定义 — 32dp 圆点, 有色显该色, 无色 surfaceVariant + 「＋」 */}
          <button data-glass-plain
            onClick={() => setShowPicker(true)}
            aria-label={t('color_custom')}
            style={{
              width: 32, height: 32, borderRadius: 16, border: 'none', cursor: 'pointer',
              background: block.colorMode === 2 && block.color ? cssCourseColor(block.color) : 'var(--md-surface-variant)',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 14, color: 'var(--md-on-surface-variant)',
            }}
          >
            {!(block.colorMode === 2 && block.color) && '＋'}
          </button>
          {block.colorMode === 2 && block.color && (
            <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>
              {block.color}
            </span>
          )}
        </div>
      )}
      </>}
      {showPicker && (
        <ColorPickerDialog
          initialHex={block.color || '#FF6750A4'}
          onConfirm={(hex) => {
            onChange({ colorMode: 2, color: hex })
            setShowPicker(false)
          }}
          onDismiss={() => setShowPicker(false)}
        />
      )}
    </div>
  )
}

// ── 通用 UI ─────────────────────────────────────────────────────────────

const fieldStyle: React.CSSProperties = {
  background: 'var(--md-surface-container-highest)',
  color: 'var(--md-on-surface)',
  border: 'none',
  borderRadius: 12,
  padding: '10px 12px',
  fontSize: 14,
}

const ghostStyle: React.CSSProperties = {
  padding: '8px 14px',
  borderRadius: 12,
  border: 'none',
  cursor: 'pointer',
  background: 'var(--md-surface-container-high)',
  color: 'var(--md-on-surface)',
  fontSize: 13,
}

function Field({ label, value, onChange, multiline = false, inputRef }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; inputRef?: React.RefObject<HTMLInputElement> }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>{label}</span>
      {multiline ? <textarea rows={2} value={value} onChange={(e)=>onChange(e.target.value)} style={{...fieldStyle,resize:'vertical'}} /> : <input ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} style={fieldStyle} />}
    </label>
  )
}

function NumberField({
  label, value, onChange, max = 30, grow, onClamp,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  max?: number
  grow?: boolean
  onClamp?: () => void
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: grow ? 1 : undefined }}>
      <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>{label}</span>
      <input
        type="number"
        value={value}
        min={1}
        max={max}
        onChange={(e) => {
          // Android NumberField: 空 → 回调 min, 保证 model 恒有合法值
          if (e.target.value === '') {
            onChange(1)
            return
          }
          const v = parseInt(e.target.value, 10)
          if (!Number.isNaN(v)) {
            const clamped = Math.min(Math.max(1, v), max)
            if (clamped !== v) onClamp?.()
            onChange(clamped)
          }
        }}
        style={fieldStyle}
      />
    </label>
  )
}

function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
      <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>{label}</span>
      <input type="time" value={value} onChange={(e) => onChange(e.target.value)} style={fieldStyle} />
    </label>
  )
}

/** SwitchRow — label + sub + Switch, M3 风格 (§11) */
function SwitchRow({
  label, sub, checked, onChange,
}: {
  label: string
  sub: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span className="m3-body-medium">{label}</span>
        <span className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>{sub}</span>
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

/** NewEdgeSlotDialog — 新建槽位 / 已有槽位默认时间编辑 复用 (Android 同构, §2.2/§2.5) */
function NewEdgeSlotDialog({
  node, start, end, onChangeStart, onChangeEnd, onConfirm, onDismiss,
}: {
  node: number
  start: string
  end: string
  onChangeStart: (v: string) => void
  onChangeEnd: (v: string) => void
  onConfirm: () => void
  onDismiss: () => void
}) {
  const { t } = useTranslation()
  const valid = parseHm(start) !== null && parseHm(end) !== null
  return (
    <Overlay onDismiss={onDismiss}>
      <h2 className="m3-title-medium" style={{ margin: 0 }}>
        {t('irregular_node_new_title', { v1: node })}
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <TimeField label={t('edge_insert_start_label')} value={start} onChange={onChangeStart} />
        <TimeField label={t('edge_insert_end_label')} value={end} onChange={onChangeEnd} />
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button data-glass-role="tinted" data-glass-tint="var(--md-secondary-container)" onClick={onDismiss} style={ghostStyle}>{t('cancel')}</button>
        <button data-glass-role="tinted" data-glass-tint="var(--md-primary)"
          disabled={!valid}
          onClick={onConfirm}
          style={{
            padding: '8px 16px', borderRadius: 12, border: 'none', cursor: valid ? 'pointer' : 'default',
            background: 'var(--md-primary)', color: 'var(--md-on-primary)', fontWeight: 600,
            opacity: valid ? 1 : 0.5,
          }}
        >
          {t('edge_insert_ok')}
        </button>
      </div>
    </Overlay>
  )
}

function Overlay({ children, onDismiss, glassRole = 'alert' }: { children: React.ReactNode; onDismiss: () => void; glassRole?: 'alert' | 'menu' | false }) {
  const dialogRef = useDialogFocus(onDismiss)
  return (
    <div
      onClick={onDismiss}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'color-mix(in srgb, var(--md-scrim) 40%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        data-glass-role={glassRole || undefined}
        data-glass-motion={glassRole ? "static" : undefined}
        data-glass-plain={glassRole === false ? true : undefined}
        ref={dialogRef} tabIndex={-1} role="dialog"
        aria-modal="true"
        className="m3-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 440, width: '100%', minWidth:0,maxHeight:'calc(100dvh - 32px)',overflowY:'auto',boxSizing:'border-box',display: 'flex', flexDirection: 'column', gap: 12, padding: 20 }}
      >
        {children}
      </div>
    </div>
  )
}
