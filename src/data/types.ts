/**
 * 数据模型 — 与 Sleepy Android Room schema 1:1 对应
 * 来源: app/src/main/java/com/lingion/sleepy/data/entity/{CourseEntity,TimeTableEntity}.kt
 */

/** 周次类型: 0=每周, 1=单周, 2=双周, 3=按周次列指定 */
export const WEEK_TYPE = { EVERY: 0, ODD: 1, EVEN: 2, SPECIFIED: 3 } as const
export type WeekType = (typeof WEEK_TYPE)[keyof typeof WEEK_TYPE]

/** issue#22 颜色模式: 0=组色, 1=自动, 2=自定义 */
export const COLOR_MODE = { GROUP: 0, AUTO: 1, CUSTOM: 2 } as const
export type ColorMode = (typeof COLOR_MODE)[keyof typeof COLOR_MODE]

/** 冲突样式 */
export const CONFLICT_STYLE = { STACK: 'stack', FOLD: 'fold', RAIL: 'rail' } as const
export type ConflictStyle = (typeof CONFLICT_STYLE)[keyof typeof CONFLICT_STYLE]

/** 课程实体 — CourseEntity.kt 1:1 */
export interface Course {
  id: number
  /** 课程组 ID — 同一门课所有节次共享 */
  groupId: string
  /** 所属课表 ID (FK → Table.id) */
  tableId: number
  courseName: string
  teacher: string
  room: string
  note: string
  /** issue#26 别名 — 仅展示场景取用,身份场景一律原名 */
  alias: string
  /** 周几 1-7 (周一=1) */
  day: number
  /** 开始节次 1-based */
  startNode: number
  step: number
  startWeek: number
  endWeek: number
  type: WeekType
  /** ARGB hex, 语义随 colorMode: GROUP=组色 / AUTO=忽略 / CUSTOM=用户色 */
  color: string
  colorMode: ColorMode
  /** 自定义时间标志 — 与 isIrregularTime 永远同值 (§5 同步契约) */
  ownTime: boolean
  /** issue#23 边缘节次槽位卡标志 */
  isIrregularNode: boolean
  /** issue#23 非常规时间覆盖标志 */
  isIrregularTime: boolean
  /** HH:mm, 仅 ownTime/isIrregularTime=true */
  startTime: string
  endTime: string
  credit: number
  level: number
  /** A directly scheduled date bypasses holiday transfer projection. */
  fixedDate?: string | null
  /** type=3 的显式周集合, 逗号分隔升序周号 (e.g. "3,5,7"); 空串=未设置, 沿用 startWeek..endWeek */
  selectedWeeks?: string
}

/** 时间节点 — timeJson 数组元素 */
export interface TimeNode {
  /** 节次编号 1-based; 边缘槽位可为 0/-1/N+1 (issue#23) */
  node: number
  /** HH:mm */
  startTime: string
  endTime: string
  name?: string
}

/** 智能配置 — smartConfigJson */
export interface SmartConfig {
  [key: string]: unknown
}

/** 課表实体 — TimeTableEntity.kt 1:1 */
export interface Table {
  id: number
  name: string
  /** JSON 字符串 — TimeNode[] 序列化, 与 Android 存储形态一致 */
  timeJson: string
  smartConfigJson: string
  /** 默认课表标志 (Room 存 int 0/1) */
  isDefault: 0 | 1
  /**
   * 本表参与提醒开关 (Android TimeTableEntity.reminderEnabled, ref #143)。
   * Room INTEGER NOT NULL DEFAULT 1 → 可选字段: 缺列旧行 = 开 (undefined !== 0 判定), 升级零行为变化。
   */
  reminderEnabled?: 0 | 1
  /** null follows the automatic reminder scope; true/false is an explicit choice. */
  reminderOverride?: boolean | null
  /** Original import identity and suggestions; confirmed timetable fields stay authoritative. */
  importSourceJson?: string
  /** 教务来源描述, 安卓端同名列; 网页端只透传, 不建索引 */
  jwSchoolSourceJson?: string
  /** 学期开始周一 (yyyy-MM-dd), 空串=未设置 */
  startDate: string
  /** 每周节点数 (默认 12) */
  nodeCount: number
  maxWeek: number
  createdAt: number
  /** 课表颜色主题 (#AARRGGBB/#RRGGBB), Android TimeTableEntity.color 同源 (v1.0.58 起) */
  color?: string
  /**
   * issue#40 绑定的独立时间节次表 (period_tables.id)。null/undefined = 未绑定(用旧 timeJson 兼容列)。
   * 课程表 → 时间节次表的单向引用; 一张时间节次表可被多张课程表引用。
   */
  periodTableId?: number | null
  /**
   * C2(2026-09-20): 首次绑定 (null→非null) 时写入的本表兼容列快照 {t,n,s} JSON 包络;
   * 解绑时恢复快照再清空。绑→绑换目标不刷新。Android preBindSnapshotJson 1:1。
   */
  preBindSnapshotJson?: string
}

/** 课表默认色 — Android TimeTableEntity.color 默认值 */
export const DEFAULT_TABLE_COLOR = '#FF6750A4'

/**
 * C2: 首次绑定的新实体 — 兼容列不变, 只写 periodTableId 并把绑定前 {t,n,s} 存进快照列。
 * TimeTableEntity.snapshotForBind 1:1。
 */
export function snapshotForBind(table: Table, targetId: number): Table {
  return {
    ...table,
    periodTableId: targetId,
    preBindSnapshotJson: JSON.stringify({
      t: table.timeJson,
      n: table.nodeCount,
      s: table.smartConfigJson,
    }),
  }
}

/**
 * C2: 解绑的新实体 — 快照存在则恢复绑定前兼容列再清空; 快照缺失(旧数据)按原样解绑。
 * TimeTableEntity.restoredForUnbind 1:1。
 */
export function restoredForUnbind(table: Table): Table {
  let snapshot: { t?: string; n?: number; s?: string } | null = null
  if (table.preBindSnapshotJson) {
    try {
      snapshot = JSON.parse(table.preBindSnapshotJson)
    } catch {
      snapshot = null
    }
  }
  if (!snapshot) return { ...table, periodTableId: null, preBindSnapshotJson: '' }
  return {
    ...table,
    periodTableId: null,
    nodeCount: typeof snapshot.n === 'number' ? snapshot.n : table.nodeCount,
    timeJson: typeof snapshot.t === 'string' ? snapshot.t : table.timeJson,
    smartConfigJson: typeof snapshot.s === 'string' ? snapshot.s : table.smartConfigJson,
    preBindSnapshotJson: '',
  }
}

/** 教务导入草稿 — ImportDraftEntity.kt 1:1 (payloadJson 对库层不透明) */
export interface ImportDraft {
  id: string
  sourceType: string
  sourceUrl: string
  payloadJson: string
  createdAt: number
  updatedAt: number
}

/**
 * 独立时间节次表 (issue#40) — "第 N 节是几点到几点"的真源, 与课程表平行的层级。
 * PeriodTableEntity.kt 1:1。一张可被零或多张课程表引用 (Table.periodTableId 单向指向);
 * 修改本表 = 所有引用它的课程表立即按新作息解释节次; 课程行按 startNode/step 绑定不重算。
 */
export interface PeriodTable {
  id: number
  /** 用户可见名称, 如"春季作息" */
  name: string
  /** 一天的节次数 */
  nodesPerDay: number
  /** TimeNode[] 序列化, 沿用 TimeTableUtils 单一解析来源 */
  timeJson: string
  /** 智慧节次配置 JSON。空串表示手动模式 */
  smartConfigJson: string
  /** 按日期组合的作息, 安卓端同名列; 网页端只透传, 不建索引 */
  comboScheduleJson?: string
  createdAt: number
  updatedAt: number
}

/**
 * 有效时间表水合 (issue#40 设计 §5.1) — TimeTableEntity.hydratedWith 1:1:
 * 绑定存在 → 节次时间/智慧节次/节次数全部以所绑 periodTable 覆盖 (兼容列保留仅作回退);
 * 未绑定或传入 null → 原样返回 (读旧兼容列, 行为与升级前一致)。
 */
export function hydratedWith(table: Table, periodTable: PeriodTable | null | undefined): Table {
  if (!periodTable) return table
  return {
    ...table,
    nodeCount: periodTable.nodesPerDay,
    timeJson: periodTable.timeJson,
    smartConfigJson: periodTable.smartConfigJson,
  }
}

/** 假期设置实体 */
export interface Holiday {
  id: number
  name: string
  /** yyyy-MM-dd */
  startDate: string
  endDate: string
  tableId: number
}

/**
 * App 偏好 — AppPrefs.kt 1:1
 * 默认值全部以 AppPrefs.kt getter 兜底值为准 (2026-09-12 逐项核对):
 * displayMode=node, gridSubInfo=room, conflictStyle=rail, conflictStackInset/RailInset=7,
 * showDate=false, navDock=false, lang=zh-CN, widgetSeparator=true。
 */
export interface Prefs {
  uiStyle: 'classic' | 'liquid_glass'
  themeMode: 'system' | 'light' | 'dark'
  /** 预设 key(default/spring/ocean/peach/slate) | 'system' | 'custom:<uuid>' (AppPrefs themeKey 同构) */
  theme: string
  lang: 'system' | 'en' | 'zh-CN' | 'zh-TW' | 'ja' | 'es' | 'en-GB'
  /** 课程时间显示: node=第N节 / time=HH:mm-HH:mm (非视图切换!) */
  displayMode: 'node' | 'time'
  gridSubInfo: 'teacher' | 'room' | 'none'
  conflictStyle: ConflictStyle
  /** CONFLICT_TOP_INSET_RANGE 4-20 dp, 默认 7 */
  conflictStackInset: number
  conflictRailInset: number
  /** CONFLICT_FOLD_SIZE_RANGE 8-28 dp, 默认 16 */
  conflictFoldSize: number
  startView: 'full' | 'cards' | 'today'
  showDate: boolean
  showViewSwitcher: boolean
  /** 可见天集合 1-7 */
  visibleDays: number[]
  /** 0.7-1.3, 默认 1.0 */
  gridScale: number
  weekScale: number
  /** 0-2 圆角比例, 默认 1.0 */
  gridCornerRatio: number
  weekTwoColumn: boolean
  /** 周视图两栏分栏标准: days=按天对半分 / balance=按课程数平衡 */
  weekTwoColumnMode: 'days' | 'balance'
  /** 周视图隐藏无课日 (仅两栏下生效) */
  weekHideEmptyDays: boolean
  /** issue#26 别名显示开关 */
  weekUseAlias: boolean
  gridUseAlias: boolean
  widgetUseAlias: boolean
  /** 冲突簇默认置顶图层 — JSON {"day:startNode:step": layerRepId} (AppPrefs KEY_CONFLICT_DEFAULT_TOP) */
  conflictDefaultTop: Record<string, number>
  navDock: boolean
  highRefresh: boolean
  /** 小组件竖排标点优化, 默认 false */
  vertPunct: boolean
  /** 小组件无色模式, 默认 false */
  widgetColorless: boolean
  /** App 课程胶囊无色模式, 默认 false */
  courseColorless: boolean
  /** Android 0 classic, 1 follows theme, 2 custom hue. */
  courseColorMode: 0 | 1 | 2
  courseColorSeedHue: number
  /** WeekView 小组件课程间分隔线, 默认 true */
  widgetSeparator: boolean
  /** 法定节假日灰显开关 — 默认 true (AppPrefs KEY_HOLIDAY_GREY_HOLIDAY) */
  holidayGreyHoliday: boolean
  /** 周末灰显开关 — 默认 true (AppPrefs KEY_HOLIDAY_GREY_WEEKEND) */
  holidayGreyWeekend: boolean
  /** 灰显样式: grey=半透明 / strikethrough=删除线 (AppPrefs KEY_HOLIDAY_STYLE, 默认 grey) */
  holidayStyle: 'grey' | 'strikethrough'
  /** 补班日忽略 — 默认 true (AppPrefs KEY_HOLIDAY_IGNORE_WORKDAY) */
  holidayIgnoreWorkday: boolean
  /** 实验室: 网格视图自适应行高 — 默认 false (AppPrefs KEY_GRID_ADAPTIVE_HEIGHT) */
  gridAdaptiveHeight: boolean
  /** 实验室: 网格视图双指/滚轮捏放行高 — 默认 false */
  gridPinchZoom: boolean
  /** 网格行高缩放持久化值 — Android gridRowScale 同源 */
  gridRowScale: number
  /** 实验室: 多步撤回深度 — -1 无限 / 0 禁用 / N 级 (AppPrefs KEY_UNDO_DEPTH, 默认 5, ref sleepy#240) */
  undoDepth: number
  /** 今日无课时跳到最近有课日 — Android nearestBusyDay 同源 */
  nearestBusyDay: boolean
  /** 触发时机: after_classes=今天上完课后 / empty_day=仅今天全天无课 */
  nearestBusyDayTrigger: 'after_classes' | 'empty_day'
  /** 分端生效范围 (受总开关 nearestBusyDay 门控) */
  nearestBusyDaySchedule: boolean
  nearestBusyDayToday: boolean
  nearestBusyDayWidgetToday: boolean
  nearestBusyDayWidgetTwoDay: boolean
  nearestBusyDayWidgetWeekGrid: boolean
  nearestBusyDayWidgetWeekList: boolean
  /** 实验室: 全学期无晚课自动收起晚间节次 — 默认 false (AppPrefs KEY_GRID_AUTO_HIDE_EMPTY_EVENING) */
  gridAutoHideEmptyEvening: boolean
  /** 实验室: 晚间起始时间 "HH:mm" — 默认 18:00 (AppPrefs KEY_GRID_EVENING_START) */
  gridEveningStart: string
  /** 时间栏节次表头布局 */
  periodHeaderLayout: 'legacy' | 'three_line'
  /** 节次表头编号样式: arabic/chinese/financial/circled/roman */
  periodHeaderStyle: 'arabic' | 'chinese' | 'financial' | 'circled' | 'roman'
  /** 三行表头中间编号相对时间列的悬挂量 [-1, 1] */
  periodHeaderHanging: number
  /** 单节时显示完整“第 X 节” */
  periodHeaderShowX: boolean
  /** 旧式节次表头隐藏时间；三行布局保留此偏好但不应用。 */
  periodHeaderHideTime: boolean
  /** 旧式两行表头时间轴对齐: dash=连字符字形中心轴 / center=卡片中心 (AppPrefs KEY_PERIOD_HEADER_TIME_ALIGNMENT, ref sleepy#259) */
  periodHeaderTimeAlignment: 'dash' | 'center'
  /** 实验室: 网格视图额外分隔线 — 默认 false (AppPrefs KEY_GRID_SHOW_SEPARATORS) */
  gridShowSeparators: boolean
  /** 实验室: 大小课间(>45min 长课间)加宽间距 — 默认 false (AppPrefs KEY_GRID_LONG_BREAK_SPACING) */
  gridLongBreakSpacing: boolean
  // ---- 日历导出偏好 (AppPrefs KEY_CALENDAR_* 1:1; web 交付为 ICS 文件) ----
  /** 导出范围 (AppPrefs getCalendarImportRange, 默认 NEXT_WEEK) */
  calendarImportRange: 'NEXT_WEEK' | 'NEXT_MONTH' | 'SEMESTER'
  /** 导出考虑调休映射 (AppPrefs KEY_CALENDAR_APPLY_TRANSFERS, 默认 true) */
  calendarApplyTransfers: boolean
  /** 事件提前提醒分钟 0-999; null=不加提醒 (Android -1 哨兵) */
  calendarReminderMinutes: number | null
  /** 首日首课单独闹钟 (实验性, 默认 false) */
  calendarFirstAlarmEnabled: boolean
  /** 首课闹钟提前分钟 0-999, 默认 60 */
  calendarFirstAlarmMinutes: number
  // ---- 更新检查 (AppPrefs KEY_UPDATE_* 1:1) ----
  updateCheckEnabled: boolean
  /** 用户已忽略的版本号 ('' = 未忽略; per-version dismiss) */
  updateNoticeDismissedVersion: string
}

export const DEFAULT_PREFS: Prefs = {
  uiStyle: 'classic',
  themeMode: 'system',
  theme: 'default',
  lang: 'zh-CN',
  displayMode: 'time', // 安卓 2026-09-14 出厂改 "time" (默认显示时间段)
  gridSubInfo: 'room',
  conflictStyle: 'rail',
  conflictStackInset: 7,
  conflictRailInset: 7,
  conflictFoldSize: 16,
  startView: 'cards', // 安卓出厂默认 cards (AppPrefs.kt:388)
  showDate: true, // 安卓出厂默认 true (AppPrefs.kt:399)
  showViewSwitcher: true, // 安卓 GSS L255, 默认 true
  visibleDays: [1, 2, 3, 4, 5, 6, 7],
  gridScale: 1.0,
  weekScale: 1.0,
  gridCornerRatio: 1.0,
  weekTwoColumn: false,
  weekTwoColumnMode: 'days',
  weekHideEmptyDays: false,
  weekUseAlias: false,
  gridUseAlias: false,
  widgetUseAlias: false,
  conflictDefaultTop: {},
  navDock: false,
  highRefresh: true,
  vertPunct: false,
  widgetColorless: false,
  courseColorless: false,
  courseColorMode: 0,
  courseColorSeedHue: -1,
  widgetSeparator: true,
  holidayGreyHoliday: true,
  holidayGreyWeekend: true,
  holidayStyle: 'grey',
  holidayIgnoreWorkday: true,
  gridAdaptiveHeight: false,
  gridPinchZoom: false,
  gridRowScale: 1,
  undoDepth: 5,
  nearestBusyDay: false,
  nearestBusyDayTrigger: 'after_classes',
  nearestBusyDaySchedule: true,
  nearestBusyDayToday: true,
  nearestBusyDayWidgetToday: true,
  nearestBusyDayWidgetTwoDay: true,
  nearestBusyDayWidgetWeekGrid: true,
  nearestBusyDayWidgetWeekList: true,
  gridAutoHideEmptyEvening: false,
  gridEveningStart: '18:00',
  periodHeaderLayout: 'legacy',
  periodHeaderStyle: 'arabic',
  periodHeaderHanging: 0,
  periodHeaderShowX: false,
  periodHeaderHideTime: false,
  periodHeaderTimeAlignment: 'dash',
  gridShowSeparators: false,
  gridLongBreakSpacing: false,
  calendarImportRange: 'NEXT_WEEK',
  calendarApplyTransfers: true,
  calendarReminderMinutes: 15,
  calendarFirstAlarmEnabled: false,
  calendarFirstAlarmMinutes: 60,
  updateCheckEnabled: true,
  updateNoticeDismissedVersion: '',
}

/** 把周集合编码为存储串: 去重、升序、逗号分隔; 空集合 → 空串。 */
export function encodeSelectedWeeks(weeks: Iterable<number>): string {
  const unique = new Set<number>()
  for (const w of weeks) {
    if (Number.isInteger(w) && w > 0) unique.add(w)
  }
  return [...unique].sort((a, b) => a - b).join(',')
}

/** 解码存储串为周集合; 空或无有效项 → null。 */
export function decodeSelectedWeeks(raw?: string): Set<number> | null {
  if (!raw || raw.trim() === '') return null
  const set = new Set<number>()
  for (const part of raw.split(',')) {
    const n = Number.parseInt(part.trim(), 10)
    if (Number.isInteger(n) && n > 0) set.add(n)
  }
  return set.size === 0 ? null : set
}

/** 显式周集合; 未设置或全部落在区间外 → null。 */
export function explicitWeeks(c: Pick<Course, 'selectedWeeks' | 'startWeek' | 'endWeek'>): Set<number> | null {
  const decoded = decodeSelectedWeeks(c.selectedWeeks)
  if (!decoded) return null
  const filtered = new Set<number>()
  for (const w of decoded) {
    if (w >= c.startWeek && w <= c.endWeek) filtered.add(w)
  }
  return filtered.size === 0 ? null : filtered
}

/** inWeek(week) — CourseEntity.kt L125-134 1:1 */
export function inWeek(c: Course, week: number): boolean {
  if (week < c.startWeek || week > c.endWeek) return false
  if (c.type === 3) {
    const explicit = explicitWeeks(c)
    if (explicit) return explicit.has(week)
  }
  switch (c.type) {
    case 0: return true
    case 1: return week % 2 === 1
    case 2: return week % 2 === 0
    case 3: return true
    default: return true
  }
}

/**
 * normalizeNode — CourseEntity.kt L163-170 1:1
 * ownTime=true 的课按时间表反算等效 startNode/step;
 * issue#23 边缘槽位卡禁止重映射,槽位编号即网格位置。
 */
export function normalizeNode(c: Course, timeJson: string): Course {
  if (c.isIrregularNode) return c
  if (!c.ownTime || !c.startTime || !c.endTime) return c
  const mapped = timeToNode(c.startTime, c.endTime, timeJson)
  if (!mapped) return c
  return { ...c, startNode: mapped[0], step: mapped[1] }
}

/** timeToNode — TimeTableUtils.kt 反算逻辑 (导入循环依赖,运行时注入) */
import { timeToNode } from '../domain/timeTable'
