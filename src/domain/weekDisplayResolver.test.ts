import { describe, expect, it } from 'vitest'
import type { Course } from '../data/types'
import { DEFAULT_TIME_JSON } from './timeTable'
import { parseFlexibleHm, resolveWeekDisplay } from './weekDisplayResolver'

function makeCourse(overrides: Partial<Course> = {}): Course {
  return {
    id: 1,
    groupId: 'g1',
    tableId: 1,
    courseName: '高数',
    teacher: '张老师',
    room: 'A101',
    note: '',
    alias: '',
    day: 1,
    startNode: 1,
    step: 2,
    startWeek: 1,
    endWeek: 16,
    type: 0,
    color: '#FF6750A4',
    colorMode: 0,
    ownTime: false,
    isIrregularNode: false,
    isIrregularTime: false,
    startTime: '',
    endTime: '',
    credit: 0,
    level: 0,
    ...overrides,
  }
}

describe('weekDisplayResolver', () => {
  it('parses H:mm and HH:mm end times flexibly', () => {
    expect(parseFlexibleHm('9:50')).toBe(9 * 60 + 50)
    expect(parseFlexibleHm('09:50')).toBe(9 * 60 + 50)
    expect(parseFlexibleHm('25:00')).toBeNull()
  })

  it('jumps after_classes once today last class finishes (including single-digit hour)', () => {
    // 2026-09-07 is Monday week 1; Tuesday is 2026-09-08
    const monCourse = makeCourse({ day: 1, ownTime: true, startTime: '8:00', endTime: '9:50' })
    const tueCourse = makeCourse({ id: 2, day: 2 })
    const beforeEnd = resolveWeekDisplay({
      startDate: '2026-09-07',
      maxWeek: 16,
      now: new Date(2026, 8, 7, 9, 45),
      courses: [monCourse, tueCourse],
      timeJson: DEFAULT_TIME_JSON,
      enabled: true,
      trigger: 'after_classes',
    })
    expect(beforeEnd.status).toBe('normal')
    expect(beforeEnd.targetDate).toBe('2026-09-07')

    const afterEnd = resolveWeekDisplay({
      startDate: '2026-09-07',
      maxWeek: 16,
      now: new Date(2026, 8, 7, 9, 55),
      courses: [monCourse, tueCourse],
      timeJson: DEFAULT_TIME_JSON,
      enabled: true,
      trigger: 'after_classes',
    })
    expect(afterEnd.status).toBe('nearest_busy_day')
    expect(afterEnd.targetDate).toBe('2026-09-08')
  })

  it('stays on today under empty_day trigger even after classes finish', () => {
    const monCourse = makeCourse({ day: 1, ownTime: true, startTime: '08:00', endTime: '09:50' })
    const tueCourse = makeCourse({ id: 2, day: 2 })
    const res = resolveWeekDisplay({
      startDate: '2026-09-07',
      maxWeek: 16,
      now: new Date(2026, 8, 7, 20, 0),
      courses: [monCourse, tueCourse],
      timeJson: DEFAULT_TIME_JSON,
      enabled: true,
      trigger: 'empty_day',
    })
    expect(res.status).toBe('normal')
    expect(res.targetDate).toBe('2026-09-07')
  })

  it('respects explicit selectedWeeks on type=3 courses', () => {
    const wedWeek3 = makeCourse({ day: 3, startWeek: 1, endWeek: 5, type: 3, selectedWeeks: '3' })
    const res = resolveWeekDisplay({
      startDate: '2026-09-07',
      maxWeek: 16,
      now: new Date(2026, 8, 7, 8, 0),
      courses: [wedWeek3],
      timeJson: DEFAULT_TIME_JSON,
      enabled: true,
      trigger: 'after_classes',
    })
    expect(res.status).toBe('nearest_busy_day')
    expect(res.targetDate).toBe('2026-09-23')
    expect(res.targetWeek).toBe(3)
  })
})
