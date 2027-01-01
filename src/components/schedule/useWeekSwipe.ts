/**
 * useWeekSwipe / useWeekPager — 主页左右滑动切换周次 + 跟手翻页动画
 * (ScheduleScreen.kt HorizontalPager 同构)。
 * Android: pagerState pageCount=maxWeek, 手势→changeWeek, 双向同步 syncingFromState
 * 防打架 (Realme OS 闪烁事故); 页面实时平移 (跟手) + 松手翻页/回弹过渡。
 * Web: 原生 touch 事件 + 阈值判定, 无第三方库。
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'

/** 滑动判定阈值 — 超过它视为翻页手势 (px) */
export const SWIPE_THRESHOLD_PX = 60
/** 边缘逃逸阈值 — 起点/终点距容器边小于它视为系统手势 (如 iOS 返回), 忽略 (px) */
export const SWIPE_EDGE_ESCAPE_PX = 24
/**
 * fling 速度阈值 — 位移不足但速度超过它也翻页 (px/ms)。
 * = Android PagerDefaults.snapVelocityThreshold 300 px/s (字节码/源码同值),
 * 旧值 0.6 px/ms 比安卓严一倍, 鼠标轻甩安卓能翻、web 回弹 = "电脑端不好滑"之一。
 */
export const SWIPE_FLING_VELOCITY = 0.3
/**
 * 翻页位移阈值 — 页宽的比例。Android HorizontalPager 默认 fling 的 positional
 * threshold 就是半页 (拖过 1/2 页宽才落下一页), 用绝对 px 在宽屏上会一碰就翻 (丑)。
 */
export const SWIPE_PAGE_FRACTION = 0.5
/**
 * 位移阈值绝对上限 (px) — 不变量: 阈值 = min(半页, 240px)。
 * 半页是比例规则, 但页宽随窗口涨: 安卓页宽恒 ~400dp (拖 200dp 翻页), 桌面浏览器
 * 页宽 = 整个窗口 (1280px → 要拖 640px, 三倍距离 = "电脑端不好滑"主因)。
 * 手机页宽 ≤480px 时封顶不生效 → 与 Android 逐位同规则; 宽窗时封顶回手机力度。
 */
export const SWIPE_MAX_THRESHOLD_PX = 240
/** fling 最小位移 — 低于它不认速度, 防原地微抖误翻页 (px) */
export const SWIPE_FLING_MIN_PX = 16
/**
 * 方向锁判定斜率阈值 (px) — Android HorizontalPager 在 gesture arena 里
 * 过 touch slop (~8dp) 后按主轴方向认领手势的同构: 横移意图一旦确立,
 * pager 独占该手势 (preventDefault 阻止浏览器起原生纵滚 → 不再 pointercancel
 * 杀死翻页 = 反馈"周视图难滑"的根因); 纵移意图则让位给原生滚动。
 */
export const SWIPE_DIRECTION_LOCK_PX = 8
/** 松手落定动画时长 ms (Android pager snap 量级) */
export const PAGER_SETTLE_MS = 260
/**
 * 触摸板/滚轮横滚翻页累计阈值 (px) — 桌面触摸板横滑发的是 wheel deltaX,
 * 不是 pointer 拖拽; 不接 = 桌面"完全没法滑动"。累计 deltaX 过阈值翻一页,
 * 一次手势只翻一页 (冷却期丢弃后续增量, Android 一次 fling 一页同语义)。
 */
export const WHEEL_PAGE_DELTA_PX = 60
/** 滚轮翻页冷却 ms — 过了它, 明显增强的滚轮事件才算新手势 */
export const WHEEL_COOLDOWN_MS = 350
/** 滚轮静默超过它视为手势结束: 惯性吞噬解除, 未翻页的位移回弹 */
export const WHEEL_IDLE_MS = 150
/** 松手速度只看最近这段时间的指针采样 */
export const VELOCITY_WINDOW_MS = 100
/** 抬手时距最后一次移动超过它 = 手指已停住, 速度记 0 */
export const VELOCITY_STALE_MS = 80
/** 横向拖动结束后抑制随后那次 click 的时长 */
const CLICK_SUPPRESS_MS = 400

export interface PointerSample {
  t: number
  x: number
}

/**
 * 松手速度 (px/ms, 纯函数可测): 取最近窗口内首末样本的平均速度。
 * 抬手坐标几乎总等于最后一次 move, 只用这两点算出来恒为 0, 轻甩永远不成立。
 * 采样稀疏到窗口内只剩末样本时, 退回用前一个样本。
 */
export function releaseVelocity(samples: readonly PointerSample[], releaseTime: number): number {
  if (samples.length < 2) return 0
  const last = samples[samples.length - 1]
  if (releaseTime - last.t > VELOCITY_STALE_MS) return 0
  let first = samples[samples.length - 2]
  for (let i = samples.length - 3; i >= 0 && last.t - samples[i].t <= VELOCITY_WINDOW_MS; i--) {
    first = samples[i]
  }
  const dt = last.t - first.t
  return dt > 0 ? (last.x - first.x) / dt : 0
}

export interface SwipeHandlers {
  onTouchStart: (e: { touches: ArrayLike<{ clientX: number; clientY: number }> }) => void
  onTouchEnd: (e: { changedTouches: ArrayLike<{ clientX: number; clientY: number }> }) => void
  /** 外部周次变化同步进 hook (Android scrollToPage 同位, 防双向同步打架) */
  __setWeek: (w: number) => void
}

/**
 * 滑动→周次切换纯逻辑 (可测): dx<0 (左滑) → 下一周; dx>0 (右滑) → 上一周。
 * clamp 1..maxWeek; 纵向位移 > 横向 → 纵向滚动, 不翻页。
 */
/**
 * Pager 的跟手位移。边界方向使用阻尼，避免内容被拖出屏幕；普通方向 1:1，
 * 但绝对值不超过一页宽 (轨道只渲染邻接页, 拖过一屏会露出轨道外)。
 * @param overscrollLeft true = 当前在最后一周且继续左拖
 */
export function pagerOffset(dx: number, pageWidth: number, overscrollLeft = false, overscrollRight = false): number {
  if (overscrollLeft || overscrollRight) return dx / 3
  if (pageWidth <= 0) return dx
  return Math.max(-pageWidth, Math.min(pageWidth, dx))
}

/**
 * 松手后的目标周次 — Android HorizontalPager 默认 snap 语义, 一次最多一页:
 * 速度够快时翻向由速度决定, 往回甩则回弹; 速度不够时拖过半页才翻。
 * 阈值按页宽比例, 不用绝对 px (宽屏一碰就翻)。
 *
 * @param dx 页面相对当前周的位移
 * @param dragDx 本次手势手指走过的距离。中途接管动画时页面本身带着偏移,
 *   甩动方向要和手指比, 否则连续轻甩会被误判成反向。
 */
export function pagerTargetWeek(
  dx: number,
  velocityX: number,
  pageWidth: number,
  currentWeek: number,
  maxWeek: number,
  dragDx: number = dx
): number | null {
  if (pageWidth <= 0) return null
  const fling = Math.abs(velocityX) >= SWIPE_FLING_VELOCITY && Math.abs(dragDx) >= SWIPE_FLING_MIN_PX
  let dir: number
  if (fling) {
    if (Math.sign(velocityX) !== Math.sign(dragDx)) return null
    dir = Math.sign(velocityX)
  } else {
    const threshold = Math.min(pageWidth * SWIPE_PAGE_FRACTION, SWIPE_MAX_THRESHOLD_PX)
    if (Math.abs(dx) < threshold) return null
    dir = Math.sign(dx)
  }
  if (dir < 0) return currentWeek < maxWeek ? currentWeek + 1 : null
  if (dir > 0) return currentWeek > 1 ? currentWeek - 1 : null
  return null
}

/**
 * 轨道渲染的周次序列 — 邻接周一起渲染, 三页同宽并排, 整条轨道平移 →
 * 相邻两周视觉上"连起来"一起移动 (HorizontalPager pageCount 同语义)。
 * 边界裁剪: 第 1 周无左邻, 第 maxWeek 周无右邻。
 */
export function pagerTrackWeeks(week: number, maxWeek: number): number[] {
  const clamped = Math.max(1, Math.min(maxWeek, week))
  const weeks: number[] = []
  if (clamped > 1) weeks.push(clamped - 1)
  weeks.push(clamped)
  if (clamped < maxWeek) weeks.push(clamped + 1)
  return weeks
}

/** 手势方向: 'h' = 横滑翻页归 pager, 'v' = 纵滑归原生滚动, 'none' = 未过 slop 未定 */
export type DragLock = 'none' | 'h' | 'v'

/**
 * 方向锁判定 (纯函数可测) — 位移过 slop 后按主轴定归属;
 * 未过 slop 返回 'none' (不锁, 给手指起步留余地); 主轴相等偏 'v' (保滚动)。
 */
export function lockDirection(dx: number, dy: number): DragLock {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_DIRECTION_LOCK_PX) return 'none'
  return Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
}

/**
 * 滚轮/触摸板横滚 → 目标周次 (纯函数可测): 累计 deltaX 过阈值才翻,
 * 左滚 (deltaX>0) = 下一周 (内容左移, 与拖拽同向); 边界裁剪。
 */
export function wheelTargetWeek(
  accDeltaX: number,
  currentWeek: number,
  maxWeek: number
): number | null {
  if (Math.abs(accDeltaX) < WHEEL_PAGE_DELTA_PX) return null
  if (accDeltaX > 0) return currentWeek < maxWeek ? currentWeek + 1 : null
  return currentWeek > 1 ? currentWeek - 1 : null
}

export function swipeTargetWeek(
  startX: number,
  endX: number,
  startY: number,
  endY: number,
  currentWeek: number,
  maxWeek: number
): number | null {
  const dx = endX - startX
  const dy = endY - startY
  if (Math.abs(dy) > Math.abs(dx)) return null
  if (Math.abs(dx) < SWIPE_THRESHOLD_PX) return null
  if (dx < 0) {
    // 左滑 = 下一周 (Android pager currentPage+1 同向)
    return currentWeek < maxWeek ? currentWeek + 1 : null
  }
  return currentWeek > 1 ? currentWeek - 1 : null
}

/**
 * 周次滑动 hook — 绑定到课表主区域。
 * @param onWeekChange 周次变化回调 (ScheduleScreen viewModel.changeWeek 同位)
 */
export function useWeekSwipe(onWeekChange: (week: number) => void, maxWeek: number): SwipeHandlers {
  const start = useRef<{ x: number; y: number } | null>(null)
  const cbRef = useRef(onWeekChange)
  cbRef.current = onWeekChange
  const maxRef = useRef(maxWeek)
  maxRef.current = maxWeek

  const onTouchStart = useCallback((e: { touches: ArrayLike<{ clientX: number; clientY: number }> }) => {
    const t = e.touches[0]
    if (!t) return
    start.current = { x: t.clientX, y: t.clientY }
  }, [])

  const onTouchEnd = useCallback((e: { changedTouches: ArrayLike<{ clientX: number; clientY: number }> }) => {
    const s = start.current
    start.current = null
    if (!s) return
    const t = e.changedTouches[0]
    if (!t) return
    const next = swipeTargetWeek(s.x, t.clientX, s.y, t.clientY, currentWeekRef.current, maxRef.current)
    if (next !== null) cbRef.current(next)
  }, [])

  // currentWeek 走 ref 避免闭包陈旧 (回调重建不触发 handler 重建)
  const currentWeekRef = useRef(1)
  const setWeek = useCallback((w: number) => {
    currentWeekRef.current = w
  }, [])

  return { onTouchStart, onTouchEnd, __setWeek: setWeek }
}

/** pointer 事件最小形状 (单测可用纯对象构造, 不依赖 jsdom 事件类) */
interface PointerLike {
  pointerId: number
  clientX: number
  clientY: number
  timeStamp?: number
  isPrimary?: boolean
  button?: number
  buttons?: number
  pointerType?: string
  target?: EventTarget | null
}

export interface WeekPagerHandlers {
  onPointerDown: (e: PointerLike) => void
  onPointerMove: (e: PointerLike) => void
  onPointerUp: (e: PointerLike) => void
  onPointerCancel: (e?: PointerLike) => void
  onLostPointerCapture: (e: PointerLike) => void
}

interface Gesture {
  id: number
  x: number
  y: number
  /** 按下时页面已有的位移 (接管动画时非 0) */
  grabbed: number
  lock: DragLock
  samples: PointerSample[]
}

// 用事件自带时间: 主线程卡顿时多个 move 会挤在同一刻处理, 现取时钟会算错速度
const eventTime = (e: PointerLike) => e.timeStamp || performance.now()

/**
 * useWeekPager — 连动翻页 hook (ScheduleScreen.kt HorizontalPager 同构)。
 *
 * 轨道同时渲染 [上周|本周|下周] 三页并排, 整条轨道平移。轨道的 transform 和
 * transition 完全由本 hook 直接写 DOM, 跟手期间不触发 React 渲染,
 * 调用方不要再在轨道 style 里写这两项。
 * 松手按 pagerTargetWeek 判定 → 落定动画滑到邻页槽位, 动画结束才提交周次。
 * 动画途中又有新手势时立即提交, 并从当前视觉位置继续。
 * 外部改周 (TopBar 箭头/跳周菜单/切表) → 立即归零无动画 (Android scrollToPage 同位)。
 *
 * @param onWeekChange 翻页提交回调 (viewModel.changeWeek 同位)
 * @param maxWeek 总周数 (pageCount)
 * @param week 当前周
 * @param pageWidth 单页宽 px = 滚动容器 clientWidth (阈值与落定位移都按它算)
 */
export function useWeekPager(
  onWeekChange: (week: number) => void,
  maxWeek: number,
  week: number,
  pageWidth: number
): WeekPagerHandlers & {
  /** 挂到滚动容器: 原生 touchmove / wheel / click 通道 */
  attachPager: (el: HTMLElement | null) => void
  /** 挂到轨道元素 */
  attachTrack: (el: HTMLElement | null) => void
} {
  const gesture = useRef<Gesture | null>(null)
  /** 双指期间被忽略的指针 */
  const blocked = useRef(new Set<number>())
  const settleTimer = useRef<number | null>(null)
  const frame = useRef<number | null>(null)
  const track = useRef<HTMLElement | null>(null)
  const pagerEl = useRef<HTMLElement | null>(null)
  const offset = useRef(0)
  const animating = useRef(false)
  const pending = useRef<number | null>(null)
  const suppressClickUntil = useRef(0)
  const wheel = useRef({ acc: 0, base: 0, t: 0, abs: 0, pagedAt: 0, active: false, swallow: false })
  const wheelTimer = useRef<number | null>(null)
  /** 接管时提前提交的周次: 这次周变化要保留位移, 不能归零 */
  const keepOffsetFor = useRef<number | null>(null)
  const cbRef = useRef(onWeekChange)
  cbRef.current = onWeekChange
  const maxRef = useRef(maxWeek)
  maxRef.current = maxWeek
  const weekRef = useRef(week)
  weekRef.current = week
  const widthRef = useRef(pageWidth)
  widthRef.current = pageWidth
  const renderedWeek = useRef(week)

  const write = useCallback(() => {
    if (frame.current !== null) {
      window.cancelAnimationFrame(frame.current)
      frame.current = null
    }
    const el = track.current
    if (!el) return
    const weeks = pagerTrackWeeks(weekRef.current, maxRef.current)
    const index = Math.max(0, weeks.indexOf(weekRef.current))
    el.style.transition = animating.current
      ? `transform ${PAGER_SETTLE_MS}ms cubic-bezier(0.2, 0, 0, 1)`
      : 'none'
    el.style.transform = `translate3d(calc(${(-index * (100 / weeks.length)).toFixed(4)}% + ${offset.current}px), 0, 0)`
  }, [])

  // 跟手写入按帧合并, 高采样率指针不重复刷样式
  const follow = useCallback((raw: number) => {
    const atLastWeek = weekRef.current >= maxRef.current && raw < 0
    const atFirstWeek = weekRef.current <= 1 && raw > 0
    offset.current = pagerOffset(raw, widthRef.current, atLastWeek, atFirstWeek)
    if (frame.current === null) {
      frame.current = window.requestAnimationFrame(() => {
        frame.current = null
        write()
      })
    }
  }, [write])

  // 同一任务里紧接着又起动画时, 浏览器会从旧动画的中间值过渡; 先让停住的位置生效
  const commitStyle = useCallback(() => {
    void track.current?.offsetWidth
  }, [])

  const clearSettle = useCallback(() => {
    if (settleTimer.current !== null) {
      window.clearTimeout(settleTimer.current)
      settleTimer.current = null
    }
  }, [])

  const endWheel = useCallback(() => {
    if (wheelTimer.current !== null) {
      window.clearTimeout(wheelTimer.current)
      wheelTimer.current = null
    }
    wheel.current.active = false
    wheel.current.acc = 0
  }, [])

  // 落定/回弹共用: 有目标 → 滑到邻页槽位, 动画结束提交周次; 无目标 → 回弹原页
  const snapTo = useCallback((next: number | null) => {
    clearSettle()
    animating.current = true
    if (next !== null && widthRef.current > 0) {
      pending.current = next
      offset.current = next > weekRef.current ? -widthRef.current : widthRef.current
      settleTimer.current = window.setTimeout(() => {
        settleTimer.current = null
        pending.current = null
        cbRef.current(next)
      }, PAGER_SETTLE_MS)
    } else {
      pending.current = null
      offset.current = 0
      settleTimer.current = window.setTimeout(() => {
        settleTimer.current = null
        animating.current = false
      }, PAGER_SETTLE_MS)
    }
    write()
  }, [clearSettle, write])

  const springBack = useCallback(() => {
    if (offset.current !== 0) snapTo(null)
  }, [snapTo])

  /**
   * 新手势打断动画: 停在当前视觉位置; 若有待提交的翻页先提交, 位移换算到新周的坐标系,
   * 否则丢页且画面跳变。
   */
  const interrupt = useCallback(() => {
    if (!animating.current) return
    const target = offset.current
    let visual = target
    const el = track.current
    const matrix = el ? /^matrix(3d)?\((.+)\)$/.exec(window.getComputedStyle(el).transform) : null
    if (matrix) {
      const weeks = pagerTrackWeeks(weekRef.current, maxRef.current)
      const index = Math.max(0, weeks.indexOf(weekRef.current))
      const tx = Number(matrix[2].split(',')[matrix[1] ? 12 : 4])
      visual = tx + index * widthRef.current
    }
    clearSettle()
    animating.current = false
    const next = pending.current
    pending.current = null
    if (next === null) {
      offset.current = visual
      write()
      commitStyle()
      return
    }
    offset.current = visual - target
    keepOffsetFor.current = next
    weekRef.current = next
    // 同步渲染: 轨道内容和基准位移要在同一帧换过去
    flushSync(() => cbRef.current(next))
    write()
    commitStyle()
  }, [clearSettle, commitStyle, write])

  // 周次变化 (外部切周, 以及本 hook 落定后的提交) → 无动画归零重新居中,
  // 放在 layout effect 里, 避免新内容配旧位移闪一帧
  useLayoutEffect(() => {
    if (renderedWeek.current !== week) {
      renderedWeek.current = week
      if (keepOffsetFor.current !== week) {
        clearSettle()
        endWheel()
        pending.current = null
        animating.current = false
        offset.current = 0
        if (gesture.current) gesture.current.grabbed = 0
      }
      keepOffsetFor.current = null
    }
    write()
  }, [week, maxWeek, pageWidth, clearSettle, endWheel, write])

  useEffect(() => () => {
    clearSettle()
    endWheel()
    if (frame.current !== null) window.cancelAnimationFrame(frame.current)
    frame.current = null
  }, [clearSettle, endWheel])

  const abandon = useCallback(() => {
    const g = gesture.current
    if (!g) return
    gesture.current = null
    if (g.lock === 'h') suppressClickUntil.current = performance.now() + CLICK_SUPPRESS_MS
    springBack()
  }, [springBack])

  const onPointerDown = useCallback((e: PointerLike) => {
    if (e.button !== undefined && e.button > 0) return
    // 主指针按下说明之前的手指都已抬起, 清掉漏收事件留下的记录
    if (e.isPrimary) blocked.current.clear()
    if (blocked.current.size > 0) {
      blocked.current.add(e.pointerId)
      return
    }
    const active = gesture.current
    if (active && active.id !== e.pointerId && !e.isPrimary) {
      // 第二根手指是缩放意图, 放弃翻页
      blocked.current.add(active.id).add(e.pointerId)
      abandon()
      return
    }
    endWheel()
    suppressClickUntil.current = 0
    interrupt()
    // 接住还在滑动的页面只是为了停住它, 不应顺带点开课程
    if (Math.abs(offset.current) > SWIPE_DIRECTION_LOCK_PX) suppressClickUntil.current = performance.now() + CLICK_SUPPRESS_MS
    let grabbed = offset.current
    // 边缘处的位移是阻尼过的, 还原成手指位移, 免得再阻尼一次跳变
    if ((weekRef.current >= maxRef.current && grabbed < 0) || (weekRef.current <= 1 && grabbed > 0)) grabbed *= 3
    gesture.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      grabbed,
      lock: 'none',
      samples: [{ t: eventTime(e), x: e.clientX }],
    }
  }, [abandon, endWheel, interrupt])

  const onPointerMove = useCallback((e: PointerLike) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    // 鼠标在容器外松开时收不到 up
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      abandon()
      return
    }
    const t = eventTime(e)
    g.samples.push({ t, x: e.clientX })
    while (g.samples.length > 2 && t - g.samples[1].t > VELOCITY_WINDOW_MS) g.samples.shift()
    const dx = e.clientX - g.x
    // 方向锁 (Android gesture arena 同构): 过 slop 按主轴定归属一次, 之后不换手。
    // 'v' → 让位原生纵滚; 'h' → pager 独占, 捕获指针保证移出容器也能收尾。
    if (g.lock === 'none') {
      g.lock = lockDirection(dx, e.clientY - g.y)
      if (g.lock === 'h') {
        try {
          pagerEl.current?.setPointerCapture?.(g.id)
        } catch {
          // 指针已经失效时捕获会抛错, 后续的 up/cancel 照常收尾
        }
      } else if (g.lock === 'v') {
        springBack()
      }
    }
    if (g.lock === 'v') return
    follow(g.grabbed + dx)
  }, [abandon, follow, springBack])

  const onPointerUp = useCallback((e: PointerLike) => {
    blocked.current.delete(e.pointerId)
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    gesture.current = null
    const dx = e.clientX - g.x
    const lock = g.lock === 'none' ? lockDirection(dx, e.clientY - g.y) : g.lock
    if (lock !== 'h') {
      springBack()
      return
    }
    suppressClickUntil.current = performance.now() + CLICK_SUPPRESS_MS
    const now = eventTime(e)
    if (e.clientX !== g.samples[g.samples.length - 1].x) g.samples.push({ t: now, x: e.clientX })
    snapTo(pagerTargetWeek(
      g.grabbed + dx, releaseVelocity(g.samples, now), widthRef.current, weekRef.current, maxRef.current, dx
    ))
  }, [snapTo, springBack])

  const onPointerCancel = useCallback((e?: PointerLike) => {
    if (e) {
      blocked.current.delete(e.pointerId)
      if (gesture.current && gesture.current.id !== e.pointerId) return
    }
    abandon()
  }, [abandon])

  const onLostPointerCapture = useCallback((e: PointerLike) => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return
    // 触摸默认捕获在子元素上, 容器接手时子元素也会冒泡上来一次, 不能当作丢失
    if (g.lock === 'h' && e.target !== pagerEl.current) return
    abandon()
  }, [abandon])

  // 长按拖课会把指针捕获到外层容器, 本容器收不到抬手; 在 window 捕获阶段兜底清掉手势
  useEffect(() => {
    const onEnd = (e: Event) => {
      if (e.target instanceof Node && pagerEl.current?.contains(e.target)) return
      onPointerCancel(e as unknown as PointerLike)
    }
    window.addEventListener('pointerup', onEnd, true)
    window.addEventListener('pointercancel', onEnd, true)
    return () => {
      window.removeEventListener('pointerup', onEnd, true)
      window.removeEventListener('pointercancel', onEnd, true)
    }
  }, [onPointerCancel])

  // 原生 touchmove (passive:false) — React 合成 touch 事件是 passive 的, 无法
  // preventDefault; 方向锁 'h' 确立后阻止浏览器起原生滚动, 否则 touch-action:pan-y
  // 下任何纵向分量都会 pointercancel 杀死翻页 (周视图"难滑"根因)。
  const onTouchMoveNative = useCallback((e: TouchEvent) => {
    if (gesture.current?.lock === 'h') e.preventDefault()
  }, [])
  // 原生 wheel (passive:false) — 触摸板横滑发 wheel deltaX 而非 pointer 拖拽,
  // 不接 = 桌面"完全没法滑动"; preventDefault 同时掐掉 Chrome 横滑=前进后退导航。
  const onWheelNative = useCallback((e: WheelEvent) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return // 纵向滚动让给原生
    if (gesture.current) return // 手指/鼠标正拖着, 不抢
    e.preventDefault()
    const w = wheel.current
    const now = performance.now()
    const abs = Math.abs(e.deltaX)
    const quiet = now - w.t >= WHEEL_IDLE_MS
    // 翻页后的惯性事件逐渐衰减; 静默过, 或冷却后明显变强, 才是新的一次滑动
    const stronger = now - w.pagedAt >= WHEEL_COOLDOWN_MS && abs > w.abs * 1.5 + 4
    w.t = now
    w.abs = abs
    if (w.swallow && !quiet && !stronger) return
    w.swallow = false
    if (!w.active || quiet) {
      endWheel()
      interrupt()
      w.base = offset.current
      w.active = true
    }
    if (w.acc * e.deltaX < 0) w.acc = 0 // 反向清零
    w.acc += e.deltaX
    const next = wheelTargetWeek(w.acc, weekRef.current, maxRef.current)
    if (next !== null) {
      endWheel()
      w.swallow = true
      w.pagedAt = now
      snapTo(next)
      return
    }
    // 边界页封顶不积累, 防离界后一泄如注连翻
    w.acc = Math.max(-WHEEL_PAGE_DELTA_PX, Math.min(WHEEL_PAGE_DELTA_PX, w.acc))
    follow(w.base - w.acc)
    if (wheelTimer.current !== null) window.clearTimeout(wheelTimer.current)
    wheelTimer.current = window.setTimeout(() => {
      wheelTimer.current = null
      endWheel()
      springBack()
    }, WHEEL_IDLE_MS)
  }, [endWheel, follow, interrupt, snapTo, springBack])

  // 捕获阶段拦掉拖动后的 click, 免得误开课程详情
  const onClickNative = useCallback((e: Event) => {
    if (performance.now() >= suppressClickUntil.current) return
    suppressClickUntil.current = 0
    e.preventDefault()
    e.stopPropagation()
  }, [])

  const attachPager = useCallback((el: HTMLElement | null) => {
    // 元素级幂等: 已绑 handler 记在元素上, 绑定前先清该元素上的任何历史残留。
    // ref 回调内联重建 / hook 重挂载复用同一 DOM 节点时, removeEventListener
    // 可能因回调身份变化失配 → 监听器泄漏 → 一个 wheel 事件被处理 N 次 (连翻多页)。
    type Bound = { touch: EventListener; wheel: EventListener; click: EventListener }
    type WithBound = HTMLElement & { __pagerHandlers?: Bound }
    const detach = (e: WithBound) => {
      const prev = e.__pagerHandlers
      if (!prev) return
      e.removeEventListener('touchmove', prev.touch)
      e.removeEventListener('wheel', prev.wheel)
      e.removeEventListener('click', prev.click, true)
      delete e.__pagerHandlers
    }
    const prevEl = pagerEl.current
    if (prevEl && prevEl !== el) detach(prevEl as WithBound)
    pagerEl.current = el
    if (!el) return
    detach(el as WithBound)
    const bound: Bound = {
      touch: onTouchMoveNative as EventListener,
      wheel: onWheelNative as EventListener,
      click: onClickNative,
    }
    ;(el as WithBound).__pagerHandlers = bound
    el.addEventListener('touchmove', bound.touch, { passive: false })
    el.addEventListener('wheel', bound.wheel, { passive: false })
    el.addEventListener('click', bound.click, true)
  }, [onTouchMoveNative, onWheelNative, onClickNative])
  useEffect(() => () => attachPager(null), [attachPager])

  const attachTrack = useCallback((el: HTMLElement | null) => {
    track.current = el
    write()
  }, [write])

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onLostPointerCapture,
    attachPager,
    attachTrack,
  }
}
