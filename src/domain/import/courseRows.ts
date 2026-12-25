import type { Course } from '../../data/types'
import type { ParseResult } from './scheduleParser'

/** 解析结果到只读课表课程行的唯一映射 (分享预览与公开部署共用)。 */
export function toCourseRows(courses: ParseResult['courses'], tableId: number): Course[] {
  return courses.map((course, index) => ({
    id: index + 1,
    groupId: course.groupId,
    tableId,
    fixedDate: course.fixedDate ?? null,
    courseName: course.courseName,
    teacher: course.teacher,
    room: course.room,
    note: course.note,
    alias: course.alias,
    day: course.day,
    startNode: course.startNode,
    step: course.step,
    startWeek: course.startWeek,
    endWeek: course.endWeek,
    type: course.type as Course['type'],
    selectedWeeks: course.selectedWeeks ?? '',
    color: course.color,
    colorMode: 0,
    ownTime: course.ownTime,
    isIrregularNode: false,
    isIrregularTime: course.ownTime,
    startTime: course.startTime,
    endTime: course.endTime,
    credit: 0,
    level: 0,
  }))
}
