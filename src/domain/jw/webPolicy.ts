import { tr } from '../../i18n/tr'

export const JW_WEB_UNSUPPORTED = '网页暂不支持教务导入，请使用安卓版导入'

/** 按当前界面语言取说明文案; 常量只作兜底 */
export function jwWebUnsupported(): string {
  return tr('jw_web_unsupported', JW_WEB_UNSUPPORTED)
}
