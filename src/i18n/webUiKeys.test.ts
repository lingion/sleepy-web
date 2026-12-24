import { describe, expect, it } from 'vitest'
import { resources } from './resources'

const keys = [
  'close',
  'color_hue',
  'color_saturation',
  'color_sv',
  'color_value',
  'export_web_link_copied',
  'export_web_link_subtitle',
  'export_web_link_title',
  'no_courses',
  'reset_group_color',
  'save_failed',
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
