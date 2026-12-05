import { describe, expect, it } from 'vitest'
import { encodeSelectedWeeks, decodeSelectedWeeks, inWeek, type Course } from '../data/types'
import { findSameNameCourse, importNameKey, buildCourseEntity, initialMeetingBlock } from './courseDraft'
import { parseWeekSpec, weekSpecToToken } from './import/sleepyNativeFormat'
import { parse as parseMarkdown, parseInline } from './markdownBlocks'
import { rowToTable } from './migration/dbCodec'
import { groupCoursesForList } from '../views/mine/CourseListPage'

function course(overrides: Partial<Course> = {}): Course {
  return {
    id: 1,
    groupId: 'g1',
    tableId: 1,
    courseName: '高等数学',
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

describe('Android v1.0.69 parity contracts', () => {
  it('encodes, decodes, and filters explicit selectedWeeks for type=3 courses', () => {
    expect(encodeSelectedWeeks([7, 3, 5, 3, 0, -1])).toBe('3,5,7')
    expect([...(decodeSelectedWeeks('3, 5, 7') ?? [])]).toEqual([3, 5, 7])
    const c = course({ startWeek: 3, endWeek: 7, type: 3, selectedWeeks: '3,5,7' })
    expect(inWeek(c, 3)).toBe(true)
    expect(inWeek(c, 4)).toBe(false)
    expect(inWeek(c, 5)).toBe(true)
    expect(inWeek(c, 7)).toBe(true)
  })

  it('round-trips explicit week lists in sleepy-v1 format', () => {
    const parsed = parseWeekSpec('3,5,7-9定')
    expect(parsed).toEqual({
      start: 3,
      end: 9,
      type: 3,
      selected: new Set([3, 5, 7, 8, 9]),
    })
    expect(weekSpecToToken(3, 9, 3, parsed?.selected)).toBe('3,5,7-9定')
  })

  it('writes selectedWeeks from MeetingBlockDraft into Course entity', () => {
    const block = {
      ...initialMeetingBlock(1, null),
      weekType: 3 as const,
      selectedWeeks: [2, 5, 8],
    }
    const entity = buildCourseEntity(1, 'g1', '实验课', block, 1)
    expect(entity.startWeek).toBe(2)
    expect(entity.endWeek).toBe(8)
    expect(entity.type).toBe(3)
    expect(entity.selectedWeeks).toBe('2,5,8')
  })

  it('matches same-name courses ignoring case, leading/trailing and repeated spaces', () => {
    expect(importNameKey('  Linear   Algebra ')).toBe('linear algebra')
    expect(importNameKey('LinearAlgebra')).not.toBe(importNameKey('Linear Algebra'))
    const list = [
      course({ id: 5, courseName: 'Linear Algebra' }),
      course({ id: 2, courseName: 'linear   algebra' }),
    ]
    expect(findSameNameCourse('  LINEAR ALGEBRA ', list)?.id).toBe(2)
    expect(findSameNameCourse('LinearAlgebra', list)).toBeNull()
    expect(findSameNameCourse('   ', list)).toBeNull()
  })

  it('groups course list by name and flags differing teacher/room per arrangement', () => {
    const shared = [
      course({ id: 1, courseName: '高数', day: 1, teacher: '张老师', room: 'A101' }),
      course({ id: 2, courseName: '高数', day: 3, teacher: '张老师', room: 'A101' }),
    ]
    expect(groupCoursesForList(shared)[0].hasSharedTeacherAndRoom).toBe(true)

    const diff = [
      course({ id: 1, courseName: '实验', day: 1, teacher: '李老师', room: 'Lab1' }),
      course({ id: 2, courseName: '实验', day: 4, teacher: '王老师', room: 'Lab2' }),
    ]
    const grouped = groupCoursesForList(diff)
    expect(grouped).toHaveLength(1)
    expect(grouped[0].hasSharedTeacherAndRoom).toBe(false)
    expect(grouped[0].rows).toHaveLength(2)
  })

  it('strips raw HTML tags in changelog markdown blocks and inline spans', () => {
    const blocks = parseMarkdown('<a id="en-test"></a>\n\n### Title\n\n- **Item** <span>note</span>')
    expect(blocks).toEqual([
      { kind: 'heading', level: 3, text: 'Title' },
      { kind: 'bullet', items: ['**Item** note'] },
    ])
    expect(parseInline('Hello <b>world</b> `code`')).toEqual([
      { kind: 'text', text: 'Hello ' },
      { kind: 'text', text: 'world' },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'code' },
    ])
  })

  it('repairs zero-week timetable rows during backup decode', () => {
    const t = rowToTable({
      id: 1,
      name: '旧表',
      startDate: '2026-09-07',
      maxWeek: 0,
      nodesPerDay: 12,
      timeJson: '[]',
      color: '#FF6750A4',
      isDefault: true,
      reminderEnabled: true,
      smartConfigJson: '',
      createdAt: 1,
      periodTableId: null,
      preBindSnapshotJson: '',
    })
    expect(t.maxWeek).toBe(1)
  })
})
