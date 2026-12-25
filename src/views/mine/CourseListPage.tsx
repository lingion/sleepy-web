/**
 * CourseListPage — Kotlin ui/screen/mine/CourseListScreen.kt 1:1 移植 (含 PR #504)
 * 按课程名聚合；当同一门课的不同时段有不同老师或教室时，按上课安排分别展示差异。
 */

import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { db } from '../../data/db'
import type { Course } from '../../data/types'
import { SettingsScaffold } from './shared'
import { IconClass, IconLocationOn, IconPerson } from '../../components/icons'

/** CourseEntity.shortNodeString: ownTime→"start-end", 否则 course_period_range 节次区间 */
function shortNodeString(c: Course, t: TFunction): string {
  if (c.ownTime && c.startTime.trim() !== '' && c.endTime.trim() !== '') {
    return `${c.startTime}-${c.endTime}`
  }
  return t('course_period_range', { v1: c.startNode, v2: c.startNode + c.step - 1 })
}

interface CourseGroup {
  key: string
  name: string
  rows: Course[]
  hasSharedTeacherAndRoom: boolean
}

export function groupCoursesForList(courses: Course[]): CourseGroup[] {
  const map = new Map<string, { name: string; rows: Course[] }>()
  for (const course of courses) {
    const keyName = course.courseName.trim() === '' ? course.groupId : course.courseName.trim()
    const entry = map.get(keyName) ?? {
      name: course.courseName.trim() === '' ? keyName : course.courseName,
      rows: [] as Course[],
    }
    entry.rows.push(course)
    map.set(keyName, entry)
  }
  return [...map.entries()]
    .map<CourseGroup>(([key, g]) => {
      const sortedRows = [...g.rows].sort((a, b) => a.day - b.day || a.startNode - b.startNode || a.startWeek - b.startWeek || a.id - b.id)
      const firstTeacher = sortedRows[0]?.teacher.trim() ?? ''
      const firstRoom = sortedRows[0]?.room.trim() ?? ''
      const hasSharedTeacherAndRoom = sortedRows.every(
        (r) => r.teacher.trim() === firstTeacher && r.room.trim() === firstRoom,
      )
      return {
        key,
        name: g.name,
        rows: sortedRows,
        hasSharedTeacherAndRoom,
      }
    })
    .sort((a, b) => {
      const x = a.name.toLowerCase()
      const y = b.name.toLowerCase()
      return x < y ? -1 : x > y ? 1 : 0
    })
}

export function CourseListPage({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation()
  const table = useLiveQuery(() => db.timetables.where('isDefault').equals(1).first())
  const courses = useLiveQuery(
    () => (table ? db.courses.where('tableId').equals(table.id).toArray() : Promise.resolve([] as Course[])),
    [table?.id],
  )

  const groups = useMemo<CourseGroup[]>(() => groupCoursesForList(courses ?? []), [courses])

  return (
    <SettingsScaffold title={t('course_list_title')} onBack={onBack}>
      {groups.length === 0 ? (
        <div
          style={{
            minHeight: '50vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <span className="m3-body-medium" style={{ color: 'var(--md-on-surface-variant)' }}>
            {t('course_list_empty')}
          </span>
        </div>
      ) : (
        <>
          <div className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>
            {t('course_list_subtitle')}
          </div>
          {groups.map((group) => (
            <CourseGroupCard key={group.key} group={group} t={t} />
          ))}
        </>
      )}
    </SettingsScaffold>
  )
}

/** CourseGroupCard: surfaceContainer r16(shapes.large) pad16 gap8 */
function CourseGroupCard({ group, t }: { group: CourseGroup; t: TFunction }) {
  const firstRow = group.rows[0]
  return (
    <div
      style={{
        background: 'var(--md-surface-container)',
        borderRadius: 16,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div className="m3-title-medium" style={{ fontWeight: 600, color: 'var(--md-on-surface)' }}>
        {group.name.trim() === '' ? t('course_detail_title') : group.name}
      </div>
      {group.hasSharedTeacherAndRoom && firstRow && <TeacherAndRoom row={firstRow} />}
      <div className="m3-label-small" style={{ color: 'var(--md-on-surface-variant)' }}>
        {t('course_list_arrangements', { v1: group.rows.length })}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: group.hasSharedTeacherAndRoom ? 4 : 8 }}>
        {group.rows.map((row) => (
          <div key={row.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <ArrangementRow row={row} t={t} />
            {!group.hasSharedTeacherAndRoom && (
              <div style={{ paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <TeacherAndRoom row={row} />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function TeacherAndRoom({ row }: { row: Course }) {
  return (
    <>
      {row.teacher.trim() !== '' && <MetaRow icon={IconPerson} text={row.teacher.trim()} />}
      {row.room.trim() !== '' && <MetaRow icon={IconLocationOn} text={row.room.trim()} />}
    </>
  )
}

/** MetaRow: 14dp 图标 onSurfaceVariant + 6dp + bodySmall onSurface */
function MetaRow({ icon: Icon, text }: { icon: (p: { size?: number; color?: string }) => JSX.Element; text: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <Icon size={14} color="var(--md-on-surface-variant)" />
      <span className="m3-body-small" style={{ color: 'var(--md-on-surface)' }}>
        {text}
      </span>
    </div>
  )
}

/** ArrangementRow: 12dp Class 图标 + 4dp + "周X · 节次区间 (周次)" bodySmall onSurfaceVariant */
function ArrangementRow({ row, t }: { row: Course; t: TFunction }) {
  const day = row.day >= 1 && row.day <= 7 ? row.day : 1
  const dayLabel = t(`day_short_${day}`)
  const weekRangeLabel = t('course_week_range', {
    v1: shortNodeString(row, t),
    v2: row.startWeek,
    v3: row.endWeek,
  })
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <IconClass size={12} color="var(--md-on-surface-variant)" />
      <span className="m3-body-small" style={{ color: 'var(--md-on-surface-variant)' }}>
        {`${dayLabel} · ${weekRangeLabel}`}
      </span>
    </div>
  )
}
