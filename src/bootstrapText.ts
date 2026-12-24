/** 访问密钥页与启动失败页的文案: 这两页可能在 i18next 初始化之前渲染, 不能走 t()。 */
import i18next from 'i18next'
import type { Lang } from './i18n'

interface BootstrapText {
  accessKey: string
  wrongKey: string
  enter: string
  loadFailed: string
  checkDeployment: string
  reload: string
}

const TEXT: Record<Lang, BootstrapText> = {
  'zh-CN': { accessKey: '访问密钥', wrongKey: '密钥不正确', enter: '进入课表', loadFailed: '课表加载失败', checkDeployment: '请检查部署中的 schedule.sleepy 文件和访问路径。', reload: '重新加载' },
  'zh-TW': { accessKey: '存取金鑰', wrongKey: '金鑰不正確', enter: '進入課表', loadFailed: '課表載入失敗', checkDeployment: '請檢查部署中的 schedule.sleepy 檔案和存取路徑。', reload: '重新載入' },
  en: { accessKey: 'Access key', wrongKey: 'Incorrect key', enter: 'Open timetable', loadFailed: 'Could not load the timetable', checkDeployment: 'Check the deployed schedule.sleepy file and its path.', reload: 'Reload' },
  'en-GB': { accessKey: 'Access key', wrongKey: 'Incorrect key', enter: 'Open timetable', loadFailed: 'Could not load the timetable', checkDeployment: 'Check the deployed schedule.sleepy file and its path.', reload: 'Reload' },
  ja: { accessKey: 'アクセスキー', wrongKey: 'キーが正しくありません', enter: '時間割を開く', loadFailed: '時間割を読み込めませんでした', checkDeployment: 'デプロイ先の schedule.sleepy ファイルとパスを確認してください。', reload: '再読み込み' },
  es: { accessKey: 'Clave de acceso', wrongKey: 'Clave incorrecta', enter: 'Abrir horario', loadFailed: 'No se pudo cargar el horario', checkDeployment: 'Comprueba el archivo schedule.sleepy desplegado y su ruta.', reload: 'Recargar' },
}

export function bootstrapText(): BootstrapText {
  const lang = i18next.resolvedLanguage ?? navigator.language
  if (lang in TEXT) return TEXT[lang as Lang]
  if (/^zh-(TW|HK|MO|Hant)/.test(lang)) return TEXT['zh-TW']
  const base = lang.slice(0, 2)
  return TEXT[base === 'en' || base === 'ja' || base === 'es' ? base : 'zh-CN']
}
