import { describe, expect, it } from 'vitest'
import { resources } from './resources'

const keys = [
  'close',
  'holiday_transfer_unverified_title',
  'holiday_transfer_unverified_hint',
  'settings_group_appearance_display',
  'settings_group_schedule_reminders',
  'settings_group_general_data',
  'settings_state_on',
  'settings_state_off',
  'settings_update_available_short',
  'mine_schedule_settings',
  'settings_display_views_section',
  'update_check_failed_title',
  'update_check_failed_detail',
  'color_hue',
  'color_saturation',
  'color_sv',
  'color_value',
  'export_calendar_file_subtitle',
  'export_ics_empty',
  'edit_table_max_week_error',
  'discard_changes_title',
  'discard_changes_body',
  'discard_changes_confirm',
  'discard_changes_keep',
  'export_web_link_copied',
  'export_web_link_subtitle',
  'export_web_link_title',
  'no_courses',
  'reset_group_color',
  'save_failed',
  'course_error_pick_table',
  'course_error_table_changed',
  'course_error_fixed_date',
  'course_error_edit_stale',
  'occurrence_quick_title',
  'course_saving',
  'course_more_settings',
  'course_summary_separator',
  'course_slot_collapse',
  'course_slot_expand',
  'table_name',
  'table_name_required',
  'shared_preview_back_to_mine',
  'shared_preview_badge',
  'shared_preview_banner_label',
  'shared_preview_course_count',
  'shared_preview_error_title',
  'shared_preview_exit',
  'shared_preview_loading',
  'shared_preview_save',
  'shared_preview_saved',
  'shared_preview_saving',
  'about_feedback_github_body',
]

describe('界面引用的文案键', () => {
  for (const [language, { translation }] of Object.entries(resources)) {
    it(`${language} 都有译文`, () => {
      const table = translation as Record<string, unknown>
      expect(keys.filter(key => typeof table[key] !== 'string' || !table[key])).toEqual([])
    })
  }
})
