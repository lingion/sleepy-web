/**
 * 返回栈 — MainActivity.kt AppRoot overlayStack (v7.10.8 返回键分层) Web 同构。
 * Android: overlayStack rememberSaveable + BackHandler(enabled = hasOverlay()) 每层只弹自己。
 * Web:     zustand 栈 + history.pushState 进栈 (每层带独立 hash 地址) + popstate 出栈 —
 *          浏览器返回 → 栈非空则出栈一层并广播 popped key, 活动视图同步自己的 page state;
 *          栈空且历史仍是 sleepyTab 占位 → tab 间逐层回退; 真实历史 → 放行浏览器默认。
 *
 * 每页 hash 地址 (需求「每一个页面搞成 #首页」): tab 层 pushTab 写 #/课表 等;
 * 二级页 push(key) 写 HASH_BY_KEY (缺省按 key 推导, 斜杠分层 #/我的/通用设置)。
 * 刷新/直达由 tabFromHash + 各视图 hash 恢复; hash 不经服务端, Pages/Worker 双部署均成立。
 *
 * key 语义 = OverlayScreen 枚举 AddCourse/AllTables/EditTable/Theme/General/Holiday/
 * Export/Reminder/About/License + web 扩展 (Web 独立页不硬仿 Android 的部分)。
 */

import { create } from 'zustand'
import { agendaDateFromHash } from '../domain/reminders/agenda'

export type BackKey =
  | 'dailyAgenda'
  | 'addCourse'
  | 'allTables'
  | 'editTable'
  | 'appearance'
  | 'general'
  | 'backup'
  | 'widgets'
  | 'widgetManagement'
  | 'widgetGallery'
  | 'holiday'
  | 'export'
  | 'reminder'
  | 'tableReminder'
  | 'about'
  | 'license'
  | 'periodTables'
  | 'periodTableEdit'
  | 'courseList'
  | 'periodHeader'
  | 'scheduleDisplay'
  // 预注册覆盖层 (路由已接, 触发入口待对应分区补齐): 自定义主题编辑器 / 教务导入
  | 'customTheme'
  | 'jwImport'
  // web 扩展: 课表页的临时弹层 (Android 是 Compose 局部 dialog/sheet state,
  // 不入 overlayStack;Web 需要「浏览器返回先关弹层」, 故入同一层栈但用独立 hash —
  // ✗ 复用 editTable, 否则点一门课地址栏会跳到 #/管理/编辑课表)。
  | 'courseDetail'
  | 'weekSwitcher'
  | 'weekJump'
  | 'shareSheet'

export type TabKey = 'schedule' | 'today' | 'manage' | 'mine'

/** 每层 hash 常量表 — push 缺省按 key 推导;斜杠分层 (#/我的/通用设置) */
export const HASH_BY_KEY: Record<BackKey, string> = {
  dailyAgenda: '#/今日/课程汇总',
  addCourse: '#/课表/添加课程',
  allTables: '#/管理/全部课表',
  editTable: '#/管理/编辑课表',
  appearance: '#/我的/外观',
  general: '#/我的/通用设置',
  backup: '#/我的/备份',
  widgets: '#/我的/桌面小组件',
  widgetManagement: '#/我的/桌面小组件/管理',
  widgetGallery: '#/我的/桌面小组件/管理/添加',
  holiday: '#/我的/节假日',
  export: '#/管理/导出',
  reminder: '#/我的/提醒',
  tableReminder: '#/我的/提醒/提醒课表',
  about: '#/我的/关于',
  license: '#/我的/许可证',
  periodTables: '#/我的/作息表',
  periodTableEdit: '#/我的/作息表/编辑',
  courseList: '#/我的/课程清单',
  periodHeader: '#/我的/外观/课表显示/节次表头',
  scheduleDisplay: '#/我的/外观/课表显示',
  customTheme: '#/我的/外观/自定义主题',
  // 入口 = 管理 → 导入课表 → 教务直连 (Android ImportSheet 行 1 → JwImportActivity 同构),
  // 故挂 #/管理 系;旧 #/我的/教务导入 深链由 tabFromHash/chainFromHash 兼容。
  jwImport: '#/管理/教务导入',
  courseDetail: '#/课表/课程详情',
  weekSwitcher: '#/课表/切换课表',
  weekJump: '#/课表/周次跳转',
  shareSheet: '#/课表/分享',
}

/** 同一页面从「我的」进入时的地址 — 默认表里这两页归管理 tab, 从我的进入须覆盖, 否则返回/刷新切错 tab */
export const MINE_HASH_BY_KEY: Partial<Record<BackKey, string>> = {
  allTables: '#/我的/全部课表',
  export: '#/我的/导出',
}

export const HASH_BY_TAB: Record<TabKey, string> = {
  schedule: '#/课表',
  today: '#/今日',
  manage: '#/管理',
  mine: '#/我的',
}

/**
 * URL hash → tab (启动恢复/浏览器返回) — 未匹配落 schedule。
 * 前缀匹配: 二/三级页 hash (#/我的/外观、#/我的/通用设置/节假日) 从上层 pop 回来时
 * popstate 携带的就是这些 hash, 精确匹配会落 fallback 把用户甩回课表页。
 */
export function tabFromHash(hash: string): TabKey {
  const normalized = pageHash(hash).toLowerCase()
  if (normalized.startsWith(HASH_BY_TAB.today.toLowerCase())) return 'today'
  if (normalized.startsWith(HASH_BY_TAB.manage.toLowerCase())) return 'manage'
  // 旧教务导入深链 (#/我的/教务导入) → 管理 tab (入口已迁到 导入课表 → 教务直连)
  if (normalized === '#/我的/教务导入') return 'manage'
  if (normalized.startsWith(HASH_BY_TAB.mine.toLowerCase())) return 'mine'
  return 'schedule'
}

/** URL hash 解码 (浏览器对中文 hash 自动编码) */
export function pageHash(hash: string): string {
  try {
    return decodeURIComponent(hash)
  } catch {
    return hash
  }
}

/**
 * 刷新/直达恢复链 — 二三级 hash → 应重建的返回栈 (链首在底)。
 * 只列 mine 系无上下文页面 (设置页刷新恢复安全);schedule/manage 的弹层
 * (添加课程/课程详情/编辑课表…) 依赖运行时上下文, 刷新回落 tab 根 (既有行为)。
 * 顺序 = 最长优先精确匹配 (三级在前)。
 */
const SUB_CHAINS: { hash: string; chain: BackKey[] }[] = [
  { hash: '#/我的/通用设置/节假日', chain: ['general', 'holiday'] },
  { hash: '#/我的/外观/自定义主题', chain: ['appearance', 'customTheme'] },
  { hash: '#/我的/作息表/编辑', chain: ['periodTables', 'periodTableEdit'] },
  { hash: '#/我的/作息表', chain: ['periodTables'] },
  { hash: '#/我的/备份', chain: ['backup'] },
  { hash: '#/我的/桌面小组件/管理/添加', chain: ['widgets', 'widgetManagement', 'widgetGallery'] },
  { hash: '#/我的/桌面小组件/管理', chain: ['widgets', 'widgetManagement'] },
  { hash: '#/我的/桌面小组件', chain: ['widgets'] },
  { hash: '#/我的/节假日', chain: ['holiday'] },
  { hash: '#/我的/通用设置/节次表头', chain: ['appearance', 'scheduleDisplay', 'periodHeader'] },
  { hash: '#/我的/外观/节次表头', chain: ['appearance', 'scheduleDisplay', 'periodHeader'] },
  { hash: '#/我的/外观/课表显示/节次表头', chain: ['appearance', 'scheduleDisplay', 'periodHeader'] },
  { hash: '#/我的/外观/课表显示', chain: ['appearance', 'scheduleDisplay'] },
  { hash: '#/我的/提醒/提醒课表', chain: ['reminder', 'tableReminder'] },
  { hash: '#/我的/通用设置', chain: ['general'] },
  { hash: '#/我的/外观', chain: ['appearance'] },
  { hash: '#/我的/关于', chain: ['about'] },
  { hash: '#/我的/许可证', chain: ['about', 'license'] },
  { hash: '#/我的/提醒', chain: ['reminder'] },
  { hash: '#/我的/课程清单', chain: ['courseList'] },
  { hash: '#/我的/全部课表', chain: ['allTables'] },
  { hash: '#/我的/导出', chain: ['export'] },
  { hash: '#/管理/教务导入', chain: ['jwImport'] },
  // 旧深链别名: 恢复链照建, restoreChain pushState 会写成新 hash (URL 自动归一)
  { hash: '#/我的/教务导入', chain: ['jwImport'] },
]

export function chainFromHash(hash: string): BackKey[] {
  if (!hash) return []
  const h = pageHash(hash)
  if (agendaDateFromHash(h)) return ['dailyAgenda']
  for (const e of SUB_CHAINS) if (h === e.hash) return [...e.chain]
  return []
}

/**
 * 按链重建历史 + 栈 — 当前条目 replaceState 成 tab 根 (sleepyTab 占位),
 * 再逐层 pushState 各级 hash (sleepyBack), 历史与站内逐级点进来完全一致:
 * 浏览器返回 = 回上层, 到顶再返回 = 回 tab 根, 语义与 push/pop 同构。
 */
export function restoreChain(chain: BackKey[], hash: string): void {
  const tab = tabFromHash(hash)
  try {
    history.replaceState({ sleepyTab: true, tab }, '', HASH_BY_TAB[tab])
    for (const key of chain) {
      const own = (tab === 'mine' ? MINE_HASH_BY_KEY[key] : undefined) ?? HASH_BY_KEY[key]
      history.pushState({ sleepyBack: true, key }, '', key === 'dailyAgenda' ? hash : own)
    }
  } catch {
    /* 非浏览器环境 (单测) */
  }
  useBackStack.setState({ stack: [...chain] })
}

interface BackStackState {
  stack: BackKey[]
  push: (key: BackKey, hash?: string) => void
  pushTab: (tab: TabKey) => void
  /** 规范化当前条目 hash 而不新增历史 (刷新/直达带 hash 进入时用) */
  replaceTab: (tab: TabKey) => void
  pop: () => void
  /** 顶栏换层 (不新增历史) — Android「关 sheet + 拉起 Activity」: 返回直达 tab 根 */
  replace: (key: BackKey, hash?: string) => void
  popToRoot: () => void
  peek: () => BackKey | undefined
  reset: () => void
}

export const useBackStack = create<BackStackState>((set, get) => ({
  stack: [],

  push: (key, hash = HASH_BY_KEY[key]) => {
    set((s) => ({ stack: [...s.stack, key] }))
    // 进栈写本层 hash — 浏览器返回键 → popstate → popHandler 出栈一层 + 通知活动视图
    try {
      history.pushState({ sleepyBack: true, key }, '', hash)
    } catch {
      /* 非浏览器环境 (单测) */
    }
  },

  pushTab: (tab) => {
    // tab 层专用入口 — 切 tab 写 hash (不进返回栈, tab 间返回由 popstate 直接切)
    try {
      if (location.hash !== HASH_BY_TAB[tab]) history.pushState({ sleepyTab: true, tab }, '', HASH_BY_TAB[tab])
    } catch {
      /* 非浏览器环境 (单测) */
    }
  },

  replaceTab: (tab) => {
    // 只规范化地址, 不新增历史 — 避免刷新/直达时在历史里留一个无内容的占位条目,
    // 那会让"从课表页按返回"多按一次才离开 (Android 双击退出只需一次)。
    try {
      if (location.hash !== HASH_BY_TAB[tab]) history.replaceState({ sleepyTab: true, tab }, '', HASH_BY_TAB[tab])
    } catch {
      /* 非浏览器环境 (单测) */
    }
  },

  pop: () => {
    const { stack } = get()
    if (stack.length === 0) return
    // 乐观出栈 (UI 立即响应), 再让浏览器退掉这条历史;
    // selfBackPending 记账 — popstate 到达时不得再弹一次 (否则一次返回跨两级)。
    set((s) => ({ stack: s.stack.slice(0, -1) }))
    try {
      if ((history.state as { sleepyBack?: boolean } | null)?.sleepyBack) {
        selfBackPending = Math.min(selfBackPending + 1, 8)
        history.back()
      }
    } catch {
      /* 非浏览器环境 */
    }
  },

  replace: (key, hash = HASH_BY_KEY[key]) => {
    // 顶栏换层: 栈顶替换 + replaceState 改地址 — 历史条目数不变,
    // 浏览器返回 = 回到被换层之下的位置 (Android: sheet 关闭后 activity 返回直达管理页)。
    set((s) => ({ stack: [...s.stack.slice(0, -1), key] }))
    try {
      history.replaceState({ sleepyBack: true, key }, '', hash)
    } catch {
      /* 非浏览器环境 (单测) */
    }
  },

  popToRoot: () => {
    // 一次清整摞 — 历史残留由 popHandler 的"栈空但历史仍是 sleepyBack"兜底逐条退
    set({ stack: [] })
    try {
      if ((history.state as { sleepyBack?: boolean } | null)?.sleepyBack) {
        selfBackPending = Math.min(selfBackPending + 1, 8)
        history.back()
      }
    } catch {
      /* 非浏览器环境 */
    }
  },

  peek: () => get().stack[get().stack.length - 1],

  reset: () => {
    // 记账一并清零 — 否则一次没等到 popstate 的 pop 会永久吞掉后续一次真返回
    selfBackPending = 0
    overlays = []
    set({ stack: [] })
  },
}))

/**
 * popstate 接线 — App 挂载时调一次 (带活动视图回退回调)。
 * 浏览器返回 → 栈非空: 出栈一层 + onPop(弹出的 key) 通知视图同步 page state;
 * 栈空但历史残留 sleepyBack/sleepyTab 态: 继续退直至真实历史。
 */
type PopListener = (popped: BackKey | undefined, hash: string) => void
const popListeners = new Set<PopListener>()
let popstateInstalled = false
// 自己调 history.back() 的次数 — pop() 已乐观出栈, history.back() 的 popstate 是
// 异步的, 到达时若再弹一次 = 一次返回跨两级 (v7.10.8「每层只弹自己」被破坏)。
let selfBackPending = 0

// 打开中的弹窗 (后登记者在上)。弹窗不单独占历史条目, 只记下打开时所在的条目,
// 浏览器返回时补回该条目并关掉最上层弹窗, 页面与未保存输入留在原处。
type Overlay = { dismiss: () => void; state: unknown; url: string }
let overlays: Overlay[] = []

function listenPopState() {
  if (popstateInstalled) return
  window.addEventListener('popstate', onPopState)
  popstateInstalled = true
}

function unlistenPopStateIfIdle() {
  if (popListeners.size > 0 || overlays.length > 0) return
  window.removeEventListener('popstate', onPopState)
  popstateInstalled = false
}

/** 登记一个打开中的弹窗, 返回注销函数。 */
export function registerOverlay(dismiss: () => void): () => void {
  const overlay: Overlay = { dismiss, state: history.state, url: location.pathname + location.search + location.hash }
  overlays.push(overlay)
  listenPopState()
  return () => {
    overlays = overlays.filter((o) => o !== overlay)
    unlistenPopStateIfIdle()
  }
}

/**
 * 注册活动视图回退监听器。模块只装一个 popstate handler,避免 App/Mine 等多个
 * 订阅者各自弹一次栈;同一 popped key 广播给所有订阅者。
 */
export function installBackHandler(onPop?: PopListener): () => void {
  if (onPop) popListeners.add(onPop)
  listenPopState()
  return () => {
    if (onPop) popListeners.delete(onPop)
    unlistenPopStateIfIdle()
  }
}

function onPopState() {
  const hash = pageHash(location.hash)
  // 自己 pop() 触发的那次: 栈已同步, 只广播 hash, 不再弹一层
  if (selfBackPending > 0) {
    selfBackPending -= 1
    for (const listener of popListeners) listener(undefined, hash)
    return
  }
  const overlay = overlays[overlays.length - 1]
  if (overlay) {
    try {
      history.pushState(overlay.state, '', overlay.url)
    } catch {
      /* 非浏览器环境 */
    }
    overlay.dismiss()
    return
  }
  const { stack } = useBackStack.getState()
  let popped: BackKey | undefined
  if (stack.length > 0) {
    popped = stack[stack.length - 1]
    useBackStack.setState({ stack: stack.slice(0, -1) })
  }
  for (const listener of popListeners) listener(popped, hash)
}
