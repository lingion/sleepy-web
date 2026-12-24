/**
 * CourseDetailSheet — Kotlin ui/component/CourseDetailSheet.kt 1:1 移植
 * 课程详情底部弹层: Header/时间 chip/明细行/默认置顶选择(仅 ≥2 图层冲突簇)/编辑按钮。
 * 簇信息带 timeJson 走分钟域(与网格一致), ownTime 课先归一化 (报障 2026-09-10)。
 */

import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { tr } from '../i18n/tr'
import { courseTimeString } from '../domain/timeTable'
import { usePrefsStore } from '../state/prefsStore'
import { findClusters, chainGroups, conflictClusterKeyOf } from '../domain/conflictLayout'
import { normalizeNode } from '../data/types'
import type { Course } from '../data/types'
import { useDialogFocus } from './useDialogFocus'

export function shortNodeString(c: Course): string {
  if (c.ownTime && c.startTime.trim() !== '' && c.endTime.trim() !== '') {
    return `${c.startTime}-${c.endTime}`
  }
  return c.startNode === c.startNode + c.step - 1
    ? tr('section_single', '第{{v1}}节', { v1: c.startNode })
    : tr('section_node_format', '第{{v1}}-{{v2}}节', { v1: c.startNode, v2: c.startNode + c.step - 1 })
}

export function CourseDetailSheet({
  course,
  allCourses,
  timeJson,
  onDismiss,
  onEdit,
  onDefaultTopChanged,
  onAdjustOccurrence,
  onDeleteOccurrence,
}: {
  course: Course
  allCourses: Course[]
  timeJson?: string | null
  onDismiss: () => void
  onEdit?: (c: Course) => void
  onAdjustOccurrence?: (c: Course) => void
  onDeleteOccurrence?: (c: Course) => void
  /** v7.10.5 同 Android: 回调优先 — 同帧驱动网格换层(会话级 override); 无回调宿主退回纯持久化路径 */
  onDefaultTopChanged?: (clusterKey: string, layerRepId: number | null) => void
}) {
  const dialogRef = useDialogFocus(onDismiss)
  const { t } = useTranslation()
  const prefs = usePrefsStore((s) => s.prefs)
  // 上课时间由弹层自己按节次表算, 各入口显示一致; 算不出钟点时退回节次
  const timeString =
    courseTimeString(course.startNode, course.step, timeJson ?? '', course.ownTime, course.startTime, course.endTime) ??
    t('course_node_format', { v1: `${course.startNode}-${course.startNode + course.step - 1}` })
  const update = usePrefsStore((s) => s.update)

  // course 所在冲突簇 — 带 timeJson 走分钟域, ownTime 先归一化
  const clusterInfo = useMemo(() => {
    const sameDay = allCourses
      .filter((c) => c.day === course.day)
      .map((c) => (timeJson ? normalizeNode(c, timeJson) : c))
    const clusters = findClusters(sameDay, timeJson ?? null)
    const hit = clusters.find((cl) => cl.courses.some((c) => c.id === course.id))
    return hit && hit.courses.length >= 2 ? hit : null
  }, [course, allCourses, timeJson])

  const layers = useMemo(
    () => (clusterInfo ? chainGroups(clusterInfo.courses) : []),
    [clusterInfo],
  )
  const clusterKey = clusterInfo ? conflictClusterKeyOf(clusterInfo) : ''
  const savedRepId = prefs.conflictDefaultTop[clusterKey]

  async function setDefaultTop(repId: number | null) {
    // v7.10.5: 回调优先 — 同帧驱动网格换层(会话级 override);
    // 无回调宿主时退回纯持久化路径 (与 Android CourseDetailSheet.kt 同构)
    if (onDefaultTopChanged) {
      onDefaultTopChanged(clusterKey, repId)
      return
    }
    const next = { ...prefs.conflictDefaultTop }
    if (repId === null) delete next[clusterKey]
    else next[clusterKey] = repId
    await update({ conflictDefaultTop: next })
  }

  // i18next 未 init 时 t() 返 undefined — 全部 key 带中文 defaultValue 兜底 (zh-CN 基准)
  return (
    <div className="m3-sheet-scrim"
      onClick={onDismiss}
      style={{
        position: 'fixed', inset: 0, zIndex: 1100,
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div data-glass-role="menu" data-glass-motion="static"
        ref={dialogRef} tabIndex={-1} role="dialog"
        aria-modal="true"
        aria-label={t('course_detail_title', '课程详情')}
        onClick={(e) => e.stopPropagation()}
        className="m3-card"
        style={{
          width: '100%', maxWidth: 560, borderRadius: '28px 28px 0 0',
          paddingBottom: 'calc(24px + env(safe-area-inset-bottom))', maxHeight: '85vh', overflow: 'auto',
        }}
      >
        {/* Header */}
        <div
          style={{
            background: 'var(--md-surface-container)', padding: '16px 20px 12px',
            borderRadius: '28px 28px 0 0',
          }}
        >
          {/* maxLines=3 + Ellipsis 同 Android SheetHeader */}
          <div
            className="m3-title-large"
            style={{
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {course.courseName || t('course_detail_title', '课程详情')}
          </div>
        </div>

        <div style={{ padding: '12px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span
            className="m3-label-medium"
            style={{
              alignSelf: 'flex-start', background: 'var(--md-secondary-container)',
              // SleepyTheme.shapes.medium = RoundedCornerShape(12.dp)
              color: 'var(--md-on-secondary-container)', padding: '6px 12px', borderRadius: 12,
            }}
          >
            {timeString}
          </span>

          <DetailRow label={t('course_field_name', '课程')} value={course.courseName || '—'} />
          {course.teacher.trim() !== '' && <DetailRow label={t('course_field_teacher', '老师')} value={course.teacher} />}
          {course.room.trim() !== '' && <DetailRow label={t('course_field_room', '地点')} value={course.room} />}
          <DetailRow
            label={t('course_field_week', '时间')}
            value={t('course_week_range', { v1: shortNodeString(course), v2: course.startWeek, v3: course.endWeek, defaultValue: `${shortNodeString(course)} (${course.startWeek}-${course.endWeek}周)` })}
          />
          {course.note.trim() !== '' && <DetailRow label={t('course_field_note', '备注')} value={course.note} />}

          {/* 默认置顶选择区 — 仅 ≥2 图层冲突簇显示 (v7.10.16p) */}
          {clusterInfo && layers.length >= 2 && (
            <div role="radiogroup" aria-label={t('conflict_default_top_title', '选择默认置顶课程')} style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingTop: 4 }}>
              <div className="m3-title-small" style={{ fontWeight: 600, padding: '4px 0' }}>
                {t('conflict_default_top_title', '选择默认置顶课程')}
              </div>
              {layers.map((layer) => {
                const layerRepId = layer[0].id
                const label = layer.map((c) => c.courseName || '—').join('、')
                const selected = savedRepId === layerRepId
                return (
                  <label
                    key={layerRepId}
                    // spacedBy(4dp) 同 Android Row
                    style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 0', cursor: 'pointer' }}
                  >
                    <input
                      type="radio"
                      name={`conflict-top-${clusterKey}`}
                      aria-label={label}
                      checked={selected}
                      onChange={() => void setDefaultTop(selected ? null : layerRepId)}
                      // M3 RadioButton: selected=primary / unselected=onSurfaceVariant (accent-color 只控选中态)
                      style={{ accentColor: 'var(--md-primary)', width: 18, height: 18, cursor: 'pointer', flexShrink: 0 }}
                    />
                    <span className="m3-body-medium" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {label}
                    </span>
                  </label>
                )
              })}
            </div>
          )}

          {(onAdjustOccurrence || onDeleteOccurrence) && <div className="occurrence-inline">
            {onAdjustOccurrence && <button data-glass-role="tinted" data-glass-tint="var(--md-secondary-container)" className="occurrence-secondary" onClick={() => onAdjustOccurrence(course)}>{tr('occurrence_adjust', '调整本次')}</button>}
            {onDeleteOccurrence && <button data-glass-role="tinted" data-glass-tint="var(--md-error-container)" className="occurrence-danger" onClick={() => onDeleteOccurrence(course)}>{tr('occurrence_delete', '删除本次')}</button>}
          </div>}
          {onEdit && (
            <button data-glass-role="tinted" data-glass-tint="var(--md-primary)"
              onClick={() => onEdit(course)}
              style={{
                // SleepyTheme.shapes.large = RoundedCornerShape(16.dp); 14px 纵向 padding 贴 M3 Button 40dp 高
                padding: '14px 12px', borderRadius: 16, border: 'none', cursor: 'pointer',
                background: 'var(--md-primary)', color: 'var(--md-on-primary)',
                fontSize: 14, fontWeight: 600,
              }}
            >
              {t('course_detail_edit_course', '编辑这节课')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
      <span className="m3-body-medium" style={{ color: 'var(--md-on-surface-variant)', width: 54, flexShrink: 0 }}>
        {label}
      </span>
      <span className="m3-body-medium" style={{ flex: 1 }}>{value}</span>
    </div>
  )
}
