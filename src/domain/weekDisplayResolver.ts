/**
 * WeekDisplayResolver — Android WeekDisplayResolver.kt 1:1 移植
 * 统一解析「最近有课的一天」展示上下文（主课表、今日页、平板今日栏、小组件预览共用）。
 */

import type { Course } from '../data/types'
import type { HolidayTransferEntry } from './holiday/transfers'
import { coursesForDate, dateOfWeekIso, isoDay, isoOfDay, weekOfDate } from './courseOccurrence'
import { currentWeek, semesterStatus, type SemesterStatus } from './semester'
import { parseNodes } from './timeTable'

export type NearestBusyDayTrigger = 'after_classes' | 'empty_day'
export type WeekDisplayStatus = 'normal' | 'nearest_busy_day'

export interface WeekDisplayContext {
  actualWeek: number
  targetDate: string
  targetWeek: number
  todayHasRemaining: boolean
  status: WeekDisplayStatus
  semesterStatus: SemesterStatus
  today: string
  enabled: boolean
}

/** 兼容 H:mm 与 HH:mm 的分钟解析 */
export function parseFlexibleHm(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!m) return null
  const h = Number.parseInt(m[1], 10)
  const min = Number.parseInt(m[2], 10)
  if (h < 0 || h > 23 || min < 0 || min > 59) return null
  return h * 60 + min
}

/** 获取课程下课时间（分钟，0..1439）；无法解析返回 null（视为未结束）。 */
export function courseEndMinutes(course: Course, timeJson: string): number | null {
  if (course.ownTime && course.endTime.trim() !== '') {
    return parseFlexibleHm(course.endTime)
  }
  const nodes = parseNodes(timeJson)
  const endNode = course.startNode + course.step - 1
  const match = nodes.find((n) => n.node === endNode)
  if (!match || !match.end) return null
  return parseFlexibleHm(match.end)
}

export function formatIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function findNearestBusyDays(params: {
  startDate: string
  maxWeek: number
  today: string
  courses: Course[]
  transfers?: HolidayTransferEntry[]
  count?: number
}): string[] {
  const { startDate, maxWeek, today, courses, transfers = [], count = 1 } = params
  if (!startDate || count <= 0) return []
  const safeMaxWeek = Math.max(1, maxWeek)
  const termEnd = dateOfWeekIso(startDate, safeMaxWeek, 7)
  const startDayNum = isoDay(today) + 1
  const endDayNum = isoDay(termEnd)
  const result: string[] = []
  for (let dayNum = startDayNum; dayNum <= endDayNum; dayNum++) {
    const iso = isoOfDay(dayNum)
    const rows = coursesForDate(iso, startDate, safeMaxWeek, courses, transfers)
    if (rows.length > 0) {
      result.push(iso)
      if (result.length >= count) break
    }
  }
  return result
}

export function resolveWeekDisplay(params: {
  startDate: string
  maxWeek: number
  now: Date
  courses: Course[]
  timeJson: string
  enabled: boolean
  transfers?: HolidayTransferEntry[]
  trigger?: NearestBusyDayTrigger
}): WeekDisplayContext {
  const {
    startDate,
    maxWeek,
    now,
    courses,
    timeJson,
    enabled,
    transfers = [],
    trigger = 'after_classes',
  } = params
  const safeMaxWeek = Math.max(1, maxWeek)
  const today = formatIsoDate(now)
  const todayMidday = new Date(`${today}T12:00:00`)
  const semStatus = semesterStatus(startDate, safeMaxWeek, todayMidday)
  const rawActual = startDate ? currentWeek(startDate, todayMidday) : 1
  const actualWeek = Math.max(1, Math.min(safeMaxWeek, rawActual))

  const todayCourses = coursesForDate(today, startDate, safeMaxWeek, courses, transfers)
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const todayHasRemaining =
    trigger === 'empty_day'
      ? todayCourses.length > 0
      : todayCourses.some((course) => {
          const endMin = courseEndMinutes(course, timeJson)
          return endMin === null ? true : endMin > nowMinutes
        })

  let targetDate = today
  if (enabled && semStatus === 'IN_RANGE' && !todayHasRemaining) {
    const found = findNearestBusyDays({
      startDate,
      maxWeek: safeMaxWeek,
      today,
      courses,
      transfers,
      count: 1,
    })
    if (found.length > 0) targetDate = found[0]
  }

  const targetWeek =
    targetDate === today && !transfers.some((tr) => tr.targetDate === today)
      ? actualWeek
      : startDate
        ? Math.max(1, Math.min(safeMaxWeek, weekOfDate(startDate, targetDate)))
        : actualWeek

  const status: WeekDisplayStatus =
    enabled && semStatus === 'IN_RANGE' && targetDate !== today ? 'nearest_busy_day' : 'normal'

  return {
    actualWeek,
    targetDate,
    targetWeek,
    todayHasRemaining,
    status,
    semesterStatus: semStatus,
    today,
    enabled,
  }
}
