/**
 * App 壳 — MainActivity.kt AppRoot/Tab 1:1
 * 4 tab: Schedule / Today / Manage / Mine (MainActivity.kt:173-178)。
 * 底栏双形态对齐 PillNavigationBar.kt:
 *   navDock=false → 贴底通栏 (dock=false 分支, MainActivity.kt:392-423)
 *   navDock=true  → 悬浮胶囊 Dock (dock=true 分支, MainActivity.kt:424-474)
 * 平板横屏第三形态 (SleepyNavHost.kt:484-657): 宽≥600 且 横屏 → NavigationRail +
 * 左课表固定/右 Today·Manage·Mine 的 Master-Detail 双栏。
 */

import { Fragment, startTransition, Suspense, useEffect, useRef, useState } from 'react'
import { lazyPage, PageSuspense } from './startup/lazyPage'
import { GlassControls } from './components/glass/GlassControls'
import { GlassNavigation } from './components/glass/GlassNavigation'
import { useTranslation } from 'react-i18next'
import { usePrefsStore } from './state/prefsStore'
import { chainFromHash, installBackHandler, restoreChain, tabFromHash, useBackStack, type BackKey, type TabKey } from './state/backStack'
import { useTabletLayout } from './state/tabletLayout'
import { TabletNavRail } from './components/TabletNavRail'
import { abandonPendingTable } from './state/pendingTable'
import { IconCalendarMonth, IconToday, IconSettings, IconPerson } from './components/startupIcons'
// The default route is part of the HTML's static modulepreload graph. Its
// editors stay lazy, so it no longer starts a second request waterfall at boot.
import { ScheduleView } from './views/ScheduleView'
const TodayView = lazyPage(() => import('./views/TodayView').then(module => ({ default: module.TodayView })))
const ManageView = lazyPage(() => import('./views/ManageView').then(module => ({ default: module.ManageView })))
const MineView = lazyPage(() => import('./views/MineView').then(module => ({ default: module.MineView })))
import { publicScheduleEnabled } from './startup/publicMode'
import { startReminderEngine, stopReminderEngine } from './domain/reminders/scheduler'
import { useReminderStore } from './state/reminderStore'
const DailyAgendaPage = lazyPage(() => import('./views/DailyAgendaPage').then(module => ({ default: module.DailyAgendaPage })))
import { agendaDateFromHash } from './domain/reminders/agenda'
import { shareTokenFromHash } from './domain/share/shareHash'
import type { SharedSchedulePreview } from './domain/share/shareLink'
import { SharedScheduleBanner, SharedScheduleErrorView } from './components/SharedScheduleBanner'

/** Fetch only visible panes and the current deep-link destination during boot. */
export async function preloadInitialRoute(hash = window.location.hash): Promise<void> {
  if (publicScheduleEnabled() || shareTokenFromHash(hash)) return
  if (agendaDateFromHash(hash)) { await DailyAgendaPage.preload(); return }
  const tab = tabFromHash(hash)
  const split = window.innerWidth >= 600 && window.innerWidth >= window.innerHeight && chainFromHash(hash).length === 0
  const routes = { schedule: null, today: TodayView, manage: ManageView, mine: MineView }
  await Promise.all([
    routes[tab]?.preload(),
    split && tab === 'schedule' ? TodayView.preload() : undefined,
    tab === 'mine' ? import('./views/MineView').then(module => module.preloadMineRoute(hash)) : undefined,
    tab === 'manage' ? import('./views/ManageView').then(module => module.preloadManageRoute(hash)) : undefined,
  ])
}

type Tab = TabKey

// MainActivity.kt:173-178 Tab 枚举图标 1:1 (Icons.Outlined.*)
const TAB_ICONS: Record<Tab, (p: { size?: number }) => JSX.Element> = {
  schedule: IconCalendarMonth,
  today: IconToday,
  manage: IconSettings,
  mine: IconPerson,
}

// 课表页弹层族 = Android 局部 sheet/dialog (不入 overlayStack 语义), Web 入栈只为
// 浏览器返回先关弹层; 平板双栏下不触发拆栏回落 (见上 fullOverlay 注释)。
const PANE_DIALOG_KEYS: ReadonlySet<BackKey> = new Set<BackKey>([
  'courseDetail',
  'weekSwitcher',
  'weekJump',
  'shareSheet',
])

export function App() {
  const { t } = useTranslation()
  const navDock = usePrefsStore((s) => s.prefs.navDock)
  const startView = usePrefsStore((s) => s.prefs.startView)
  const prefsLoaded = usePrefsStore((s) => s.loaded)
  const uiStyle = usePrefsStore((s) => (s.prefs as { uiStyle?: 'classic' | 'liquid_glass' }).uiStyle ?? 'classic')
  const publicSchedule = publicScheduleEnabled()
  const [shareToken, setShareToken] = useState<string | null>(() =>
    publicSchedule ? null : shareTokenFromHash(window.location.hash)
  )
  const [sharedState, setSharedState] = useState<
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'ready'; preview: SharedSchedulePreview }
    | { status: 'error'; message: string }
  >(() => (shareToken ? { status: 'loading' } : { status: 'idle' }))
  const [savingShared, setSavingShared] = useState(false)
  const [sharedNotice, setSharedNotice] = useState<string | null>(null)
  const isSharePreview = shareToken !== null
  const [tab, setTab] = useState<Tab>(() => {
    if (publicSchedule || isSharePreview) return 'schedule'
    if (!window.location.hash && usePrefsStore.getState().loaded && usePrefsStore.getState().prefs.startView === 'today') return 'today'
    return tabFromHash(window.location.hash)
  })
  const appliedStartTab = useRef(false)
  const [agendaDate, setAgendaDate] = useState(() => agendaDateFromHash(window.location.hash))
  const [dockExtra, setDockExtra] = useState(76)
  const [routeError, setRouteError] = useState<string | null>(null)
  const pushTab = useBackStack((s) => s.pushTab)
  const replaceTab = useBackStack((s) => s.replaceTab)
  // 平板横屏 Master-Detail (SleepyNavHost.kt:484-494): 宽≥600 且 宽≥高 → 左课表固定 + 右 Today/Manage/Mine。
  // 全屏覆盖层 (二级/三级页) 打开时回落单栏 — Android overlay 是 NavHost 全屏目的地, 盖住整个双栏;
  // 课表页弹层族 (详情/切表/跳周/分享) 是 fixed 浮层, 不拆栏 (Android 本就是 sheet/dialog 局部层)。
  const tablet = useTabletLayout()
  const stack = useBackStack((s) => s.stack)
  const [initialHash] = useState(() => window.location.hash)
  // 最近一次被操作的栏。双栏下子页可能从任一栏打开 (左课表的添加课程、右栏的导出…),
  // 回落单栏时必须保留发起子页的那一栏, 而不是按 tab 猜。
  const paneOwner = useRef<Tab | null>(null)
  useEffect(() => {
    if (appliedStartTab.current || !prefsLoaded) return
    appliedStartTab.current = true
    if (!publicSchedule && !isSharePreview && !initialHash && startView === 'today') {
      replaceTab('today')
      startTransition(() => setTab('today'))
    }
  }, [prefsLoaded, publicSchedule, isSharePreview, initialHash, startView, replaceTab])
  const [navigationRestored, setNavigationRestored] = useState(() => chainFromHash(initialHash).length === 0)
  const navigationStarted = useRef(false)
  // Lazy children must see the destination from the very first render, before
  // the history-restoration effect runs (including notification deep links).
  const activeStack = publicSchedule || isSharePreview ? [] : navigationRestored ? stack : chainFromHash(initialHash)
  const fullOverlay = activeStack.some((k) => !PANE_DIALOG_KEYS.has(k))
  const tabletSplit = tablet && !publicSchedule && !isSharePreview && !fullOverlay

  // 临时网页分享链接 (#share=<token>) 解码与 hashchange 监听
  useEffect(() => {
    if (publicSchedule) return
    const onHashChange = () => {
      const nextToken = shareTokenFromHash(window.location.hash)
      setShareToken(nextToken)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [publicSchedule])

  useEffect(() => {
    if (!shareToken) {
      setSharedState((prev) => (prev.status === 'idle' ? prev : { status: 'idle' }))
      return
    }
    let active = true
    setSharedState({ status: 'loading' })
    void import('./domain/share/shareLink').then(m => m.decodeSharedSchedule(shareToken)).then(
      (preview) => {
        if (active) setSharedState({ status: 'ready', preview })
      },
      (error) => {
        if (active) {
          setSharedState({
            status: 'error',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      },
    )
    return () => { active = false }
  }, [shareToken])

  const exitSharePreview = () => {
    setShareToken(null)
    setSharedState({ status: 'idle' })
    window.history.replaceState(null, '', '#/课表')
    setTab('schedule')
  }

  const saveSharedToLocal = async () => {
    if (sharedState.status !== 'ready' || savingShared) return
    setSavingShared(true)
    try {
      const [{ applyPortableImport }, { setDefault }] = await Promise.all([
        import('./domain/import/importApplication'),
        import('./data/repository'),
      ])
      const newId = await applyPortableImport({ result: sharedState.preview.parseResult })
      await setDefault(newId)
      setSharedNotice(t('shared_preview_saved', '已保存到我的课表'))
      window.setTimeout(() => setSharedNotice(null), 3500)
      exitSharePreview()
    } catch (error) {
      setSharedNotice(error instanceof Error ? error.message : t('export_failed', '操作失败，请重试'))
      window.setTimeout(() => setSharedNotice(null), 4000)
    } finally {
      setSavingShared(false)
    }
  }

  // tab hash 首次进入不新增历史;之后点击 tab 写入独立地址。
  // 直达/刷新落在二三级页 hash → 重建返回栈链 (replaceTab 会把子页 hash 抹平甩回 tab 根)。
  useEffect(() => {
    if (publicSchedule) {
      if (window.location.hash !== '#/课表') window.history.replaceState(null, '', '#/课表')
      setTab('schedule')
      return
    }
    if (!navigationStarted.current) {
      navigationStarted.current = true
      if (!shareTokenFromHash(initialHash)) {
        const chain = chainFromHash(initialHash)
        if (chain.length > 0) restoreChain(chain, initialHash)
        else if (initialHash) replaceTab(tab)
        else pushTab(tab)
      }
    }
    setNavigationRestored(true)
    return installBackHandler((popped, hash) => {
      const nextToken = shareTokenFromHash(hash)
      if (nextToken !== null) {
        setShareToken(nextToken)
        return
      }
      if (popped === 'editTable') void abandonPendingTable()
      const next = tabFromHash(hash)
      // 栈里还有子页 = 仍在原视图内; 子页 hash 可能挂在别的 tab 名下 (我的→全部课表 #/管理/…),
      // 此时按 hash 切 tab 会卸掉当前视图。
      if (useBackStack.getState().stack.length === 0) {
        paneOwner.current = null
        startTransition(() => setTab(next))
      }
      setAgendaDate(agendaDateFromHash(hash))
    })
  }, [])

  useEffect(() => {
    let active = true
    const openAgenda = (event: Event) => {
      const hash = (event as CustomEvent<unknown>).detail
      if (typeof hash !== 'string') return
      const date = agendaDateFromHash(hash)
      if (!date) return
      void DailyAgendaPage.preload().then(() => {
        if (!active) return
        setRouteError(null)
        useBackStack.getState().pushTab('today')
        useBackStack.getState().push('dailyAgenda', hash)
        startTransition(() => { setTab('today'); setAgendaDate(date) })
      }, error => { if (active) setRouteError(String(error)) })
    }
    window.addEventListener('sleepy:open-agenda', openAgenda)
    return () => { active = false; window.removeEventListener('sleepy:open-agenda', openAgenda) }
  }, [])

  const selectTab = (next: Tab) => {
    if (publicSchedule || next === tab) return
    paneOwner.current = null
    pushTab(next)
    startTransition(() => setTab(next))
  }

  // 提醒引擎 (页内定时器, CourseNotificationScheduler 对位): 常驻挂载, 提醒配置一变即重排。
  useEffect(() => {
    startReminderEngine()
    const unsub = useReminderStore.subscribe(() => startReminderEngine())
    return () => {
      unsub()
      stopReminderEngine()
    }
  }, [])

  // Dock 滚动余量 (MainActivity dockOverlayPx→dockExtraDp 同构): 理论估算兜底
  // (首帧前, 64 高 + bottom 12 = 76), dock nav 实测高到位后覆盖 —
  // 猜值必小于真值, 实测保证最后一项能滚到 Dock 上方完全可见。
  // overlay 在栈上时底栏不渲染, 跳过测量 (否则 ResizeObserver 观测到卸载节点会把
  // dockExtra 污染成 0, 回主页面后底部留白消失)。
  const dockNavRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!navDock || fullOverlay) return
    const el = dockNavRef.current
    if (!el) return
    const measure = () => {
      const h = el.offsetHeight
      if (h > 0) setDockExtra(h + 12)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    return () => ro.disconnect()
  }, [navDock, fullOverlay])

  // Tab 枚举顺序 = MainActivity.kt:173 Schedule/Today/Manage/Mine (startView=today 时 Today 置顶)
  const items: [Tab, string][] = publicSchedule
    ? [['schedule', t('tab_schedule', '课表')]]
    : startView === 'today'
      ? [
          ['today', t('tab_today', '今日')],
          ['schedule', t('tab_schedule', '课表')],
          ['manage', t('tab_manage', '课表管理')],
          ['mine', t('tab_mine', '我的')],
        ]
      : [
          ['schedule', t('tab_schedule', '课表')],
          ['today', t('tab_today', '今日')],
          ['manage', t('tab_manage', '课表管理')],
          ['mine', t('tab_mine', '我的')],
        ]

  if (agendaDate && activeStack.includes('dailyAgenda')) return <><GlassControls style={uiStyle} /><Suspense fallback={null}><DailyAgendaPage date={agendaDate} onBack={() => { useBackStack.getState().pop(); setAgendaDate(null) }} /></Suspense></>

  // ── 临时网页分享预览 (#share=<token>) ──────────────────────────────
  if (isSharePreview) {
    if (sharedState.status === 'error') {
      return (
        <>
          <GlassControls style={uiStyle} />
          <SharedScheduleErrorView message={sharedState.message} onExit={exitSharePreview} />
        </>
      )
    }
    if (sharedState.status !== 'ready') {
      return (
        <main style={{ minHeight: '100%', display: 'grid', placeItems: 'center', background: 'var(--md-background)' }}>
          <GlassControls style={uiStyle} />
          <span className="m3-body-medium" style={{ color: 'var(--md-on-surface-variant)' }}>
            {t('shared_preview_loading', '正在解码分享课表…')}
          </span>
        </main>
      )
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative', background: 'var(--md-background)' }}>
        <GlassControls style={uiStyle} />
        <PageSuspense>
          <main style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            <ScheduleView
              navExtraBottom={0}
              readOnly
              overrideSchedule={{
                table: sharedState.preview.table,
                courses: sharedState.preview.courses,
              }}
            />
          </main>
        </PageSuspense>
        <SharedScheduleBanner
          tableName={sharedState.preview.table.name}
          courseCount={sharedState.preview.courses.length}
          saving={savingShared}
          onSave={() => { void saveSharedToLocal() }}
          onExit={exitSharePreview}
        />
      </div>
    )
  }

  // ── 主界面: 单栏与平板横屏 Master-Detail (SleepyNavHost.kt:494-657) 共用一棵树 ──
  // 左 50% = 课表永久固定; 右 50% = Today/Manage/Mine 跟 rail 切;
  // tab=Schedule 时右栏派生 Today (Android「宽屏派生为 Tab.Today」同构)。
  // 各视图以 key=视图名挂在同一个 <main> 下, 单双栏切换只改样式: 视图实例不卸载,
  // 子页的本地状态 (正在填写的表单) 随之保留。
  const rightTab = (tab === 'schedule' ? 'today' : tab) as 'today' | 'manage' | 'mine'
  const singleTab = activeStack.length > 0 ? paneOwner.current ?? tab : tab
  const panes: Tab[] = tabletSplit ? ['schedule', rightTab] : [singleTab]
  const navExtraBottom = !tabletSplit && !fullOverlay && navDock ? dockExtra : 0

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: tabletSplit ? 'row' : 'column',
        height: '100%',
        position: 'relative',
        background: 'var(--md-background)',
      }}
    >
      {/* H1 唯一持有者 = index.html 壳层静态标签(Bing 只读源码,运行期注入不可见,
          2026-10-28 复报定案)。App 内不再渲染 h1,否则文档双 H1;各 tab 内容标题
          维持 m3-title-large div(Android TopAppBar 1:1 对齐不许动)。 */}
      <GlassControls style={uiStyle} />
      {tabletSplit && <TabletNavRail
        current={rightTab}
        labels={{
          today: t('tab_today', '今日'),
          manage: t('tab_manage', '课表管理'),
          mine: t('tab_mine', '我的'),
        }}
        onSelect={selectTab}
      />}
      {!tabletSplit && routeError && <p role="alert">{t('read_failed', { v1: routeError })}</p>}
      <PageSuspense>
      <main
        style={tabletSplit
          ? { flex: 1, minWidth: 0, display: 'flex', padding: '12px 16px', gap: 16 }
          : { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
      >
        {panes.map((view, index) => (
          <Fragment key={view}>
            {/* 暗色沟槽 12dp (Android gap Box, 背景=background) */}
            {index > 0 && <div style={{ width: 12, flexShrink: 0, background: 'var(--md-background)' }} />}
            <div
              className={tabletSplit ? undefined : 'app-page-transition'}
              style={tabletSplit
                ? { flex: 1, minWidth: 0, borderRadius: 16, background: 'var(--md-surface-container-low)', overflow: 'auto' }
                : { flex: 1, minHeight: 0, overflow: 'auto' }}
              onPointerDownCapture={() => { paneOwner.current = view }}
              onClickCapture={() => { paneOwner.current = view }}
              onKeyDownCapture={() => { paneOwner.current = view }}
            >
              {view === 'schedule' && <ScheduleView navExtraBottom={navExtraBottom} readOnly={publicSchedule} />}
              {view === 'today' && <TodayView navExtraBottom={navExtraBottom} />}
              {view === 'manage' && <ManageView navExtraBottom={navExtraBottom} />}
              {view === 'mine' && <MineView navExtraBottom={navExtraBottom} />}
            </div>
          </Fragment>
        ))}
      {publicSchedule && (
        <div style={{ position: 'fixed', top: 12, right: 12, zIndex: 950, padding: '6px 10px', borderRadius: 999, background: 'var(--md-secondary-container)', color: 'var(--md-on-secondary-container)' }}>
          <span className="m3-label-small">{t('public_readonly', { defaultValue: '只读分享' })}</span>
        </div>
      )}
      </main>
      </PageSuspense>
      {/* 局部弹层保留主页面和底栏；完整子页才离开底栏目的地。 */}
      {!publicSchedule && !fullOverlay && !tabletSplit && <GlassNavigation
        ref={dockNavRef} items={items.map(([key, label]) => ({ key, label, icon: TAB_ICONS[key] }))}
        current={tab} dock={navDock} onSelect={(key) => selectTab(key as Tab)}
      />}
      {sharedNotice && (
        <div
          role="status"
          style={{
            position: 'fixed', bottom: 88, left: '50%', transform: 'translateX(-50%)',
            zIndex: 1100, maxWidth: 'calc(100vw - 32px)',
            background: 'var(--md-on-surface)', color: 'var(--md-surface)',
            borderRadius: 8, padding: '10px 16px',
            fontSize: 14, lineHeight: '20px',
          }}
        >
          {sharedNotice}
        </div>
      )}
    </div>
  )
}
