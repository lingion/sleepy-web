/**
 * Dexie 数据库 — Room v10 schema 1:1 对应
 * 五表: period_tables / timetables / courses / import_drafts / prefs
 * (store 名不能用 `tables` — Dexie 基类 tables: Table[] 为 schema 列表)
 * 所有写方法统一 captureForUndo 包裹 (与 ScheduleRepository.kt 行为 1:1)。
 *
 * v2 迁移 (issue#40 v7→v8): 新增 period_tables 表; 原 timetables 表新增 periodTableId 字段
 * (可选, 旧版本 null/undefined 视为未绑定, hydratedWith(null)=原样回退兼容列)。
 * v3 迁移 (Room v9→v10): 新增 import_drafts 表; timetables 回退 preBindSnapshotJson 默认 ''
 * (C2 换绑快照列; color 缺省读路径回退 DEFAULT_TABLE_COLOR, 无需回填)。
 */

import Dexie, { type Table as DexieTable } from 'dexie'
import type { Course, ImportDraft, PeriodTable, Table as TimetableEntity, Prefs } from './types'
import { DEFAULT_PREFS } from './types'
import { normalizePeriodHeaderLayout, normalizePeriodHeaderStyle, clampPeriodHeaderHanging } from '../components/schedule/periodHeader'

/** 偏好存取行 — 单行 key/value, key='prefs' */
interface PrefsRow {
  key: string
  value: string
}

export class SleepyDatabase extends Dexie {
  periodTables!: DexieTable<PeriodTable, number>
  timetables!: DexieTable<TimetableEntity, number>
  courses!: DexieTable<Course, number>
  importDrafts!: DexieTable<ImportDraft, string>
  prefs!: DexieTable<PrefsRow, string>
  courseColors!: DexieTable<{ tableKey: string; groupId: string; hue: number }, [string, string]>

  constructor() {
    super('sleepy')
    // Room schema: courses 索引 tableId/day/(startWeek,endWeek); FK tableId CASCADE
    this.version(1).stores({
      timetables: 'id, isDefault',
      courses: 'id, tableId, day, [startWeek+endWeek], groupId',
      prefs: 'key',
    })
    // issue#40 v7→v8: 加 period_tables 表 + timetables 加 periodTableId 索引
    this.version(2).stores({
      periodTables: 'id, name, createdAt',
      timetables: 'id, isDefault, periodTableId',
      courses: 'id, tableId, day, [startWeek+endWeek], groupId',
      prefs: 'key',
    })
    // Room v9→v10: import_drafts 表 (教务导入草稿); timetables 回退 preBindSnapshotJson=''
    this.version(3).stores({
      importDrafts: 'id, sourceType, updatedAt',
    }).upgrade(async (tx) => {
      await tx.table('timetables').toCollection().modify((t: TimetableEntity) => {
        if (t.preBindSnapshotJson === undefined) t.preBindSnapshotJson = ''
      })
    })
    // Room v10→v11 (ref #143): timetables 回填 reminderEnabled=1 — 升级零行为变化
    // (Android 纯 ALTER TABLE ADD COLUMN DEFAULT 1; web 老行缺列读路径亦回退开, 双保险)
    this.version(4).stores({}).upgrade(async (tx) => {
      await tx.table('timetables').toCollection().modify((t: TimetableEntity) => {
        if (t.reminderEnabled === undefined) t.reminderEnabled = 1
      })
    })
    // v1.0.64 additions preserve every existing row and its original palette.
    this.version(5).stores({ courseColors: '[tableKey+groupId], groupId' }).upgrade(async tx => {
      await tx.table('courses').toCollection().modify((c: Course) => { c.fixedDate ??= null })
      await tx.table('timetables').toCollection().modify((t: TimetableEntity) => {
        t.reminderOverride ??= null
        t.importSourceJson ??= ''
      })
    })
    // v1.0.69: selectedWeeks backfill + zero-week timetable recovery
    this.version(6).stores({}).upgrade(async tx => {
      await tx.table('courses').toCollection().modify((c: Course) => { c.selectedWeeks ??= '' })
      const allCourses = await tx.table('courses').toArray() as Course[]
      await tx.table('timetables').toCollection().modify((t: TimetableEntity) => {
        if (t.maxWeek < 1) {
          const maxEnd = allCourses.filter(c => c.tableId === t.id).reduce((acc, c) => Math.max(acc, c.endWeek || 1), 1)
          t.maxWeek = Math.max(1, maxEnd)
        }
      })
    })
  }
}

export const db = new SleepyDatabase()

// ---- ID 自增 (Dexie 无 autoGenerate 时手动管理) ------------------------

/** 下一个可用课表 id — 与 Room 自增 Long 语义一致 */
export async function nextTableId(): Promise<number> {
  const all = await db.timetables.toArray()
  return all.length === 0 ? 1 : Math.max(...all.map((t) => t.id)) + 1
}

export async function nextCourseId(): Promise<number> {
  const all = await db.courses.toArray()
  return all.length === 0 ? 1 : Math.max(...all.map((c) => c.id)) + 1
}

/** 下一个可用作息表 id */
export async function nextPeriodTableId(): Promise<number> {
  const all = await db.periodTables.toArray()
  return all.length === 0 ? 1 : Math.max(...all.map((p) => p.id)) + 1
}

// ---- 偏好 -------------------------------------------------------------

export async function loadPrefs(): Promise<Prefs> {
  const row = await db.prefs.get('prefs')
  if (!row) return { ...DEFAULT_PREFS }
  try {
    const parsed = JSON.parse(row.value)
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      uiStyle: parsed.uiStyle === 'liquid_glass' ? 'liquid_glass' : 'classic',
      courseColorMode: [0, 1, 2].includes(parsed.courseColorMode) ? parsed.courseColorMode : 0,
      courseColorSeedHue: Number.isFinite(parsed.courseColorSeedHue) && parsed.courseColorSeedHue >= 0 && parsed.courseColorSeedHue <= 360 ? parsed.courseColorSeedHue : -1,
      periodHeaderLayout: normalizePeriodHeaderLayout(parsed.periodHeaderLayout),
      periodHeaderStyle: normalizePeriodHeaderStyle(parsed.periodHeaderStyle),
      periodHeaderHanging: clampPeriodHeaderHanging(Number(parsed.periodHeaderHanging)),
      periodHeaderShowX: parsed.periodHeaderShowX === true,
      periodHeaderHideTime: parsed.periodHeaderHideTime === true,
      gridRowScale: Math.min(1.8, Math.max(0.7, Number(parsed.gridRowScale) || DEFAULT_PREFS.gridRowScale)),
      nearestBusyDay: parsed.nearestBusyDay === true,
      nearestBusyDayTrigger: parsed.nearestBusyDayTrigger === 'empty_day' ? 'empty_day' : 'after_classes',
      nearestBusyDaySchedule: parsed.nearestBusyDaySchedule !== false,
      nearestBusyDayToday: parsed.nearestBusyDayToday !== false,
      nearestBusyDayWidgetToday: parsed.nearestBusyDayWidgetToday !== false,
      nearestBusyDayWidgetTwoDay: parsed.nearestBusyDayWidgetTwoDay !== false,
      nearestBusyDayWidgetWeekGrid: parsed.nearestBusyDayWidgetWeekGrid !== false,
      nearestBusyDayWidgetWeekList: parsed.nearestBusyDayWidgetWeekList !== false,
      startView: parsed.startView === 'full' || parsed.startView === 'today' ? parsed.startView : 'cards',
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export async function savePrefs(prefs: Prefs): Promise<void> {
  await db.prefs.put({ key: 'prefs', value: JSON.stringify(prefs) })
}

/** 事务内读最新行再合并补丁 — 别的标签页改过的字段不被本页的旧内存值覆盖 */
export async function patchPrefs(patch: Partial<Prefs>): Promise<void> {
  await db.transaction('rw', db.prefs, async () => {
    await savePrefs({ ...await loadPrefs(), ...patch })
  })
}
