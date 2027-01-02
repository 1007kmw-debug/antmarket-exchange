import { isAit, subscribeBack } from './aitBridge'
import type { GuidePage } from './guide'
import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { COIN_BY_ID } from './coins'
import { COPY, DEFAULT_COPY_MODE } from './copy'
import {
  CANDLE_SEC,
  COUNTDOWN_SEC,
  DEFAULT_LEVERAGE,
  INITIAL_SEED,
  RESCUE_DURATION_SEC,
  RESCUE_TARGET_TAPS,
  calcPositionValue,
  calcTotalEquity,
  completeRescue,
  createMarket,
  enterPosition,
  exitPosition,
  isBankrupt,
  playerTitle,
  setPositionOrders,
  stepMarket,
  type Leverage,
  type SimEvent,
  type TradeSide
} from './engine'
import {
  CURRENCY_UNIT,
  formatBean,
  formatCompactBean,
  formatPriceBean,
  formatSignedPercent
} from './currency'
import { calcRefChangePct, getCoinRefPrice, hasMarketDailyOpen } from './dailyOpen'
import { MarketAudio } from './audio'
import type { ChartTheme } from './ChartCanvas'
import { type TimeframeSec } from './chartTimeframe'
import { computeNavGlassVars, getRoomQuotePrice } from './chartUtils'
import { LivePlayback } from './livePlayback'
import type { MarketBalanceInput } from './marketSummary'
import {
  ApiError,
  blockUser,
  bootstrapGuestSession,
  claimServerMission,
  closeOrder,
  connectMarketSocket,
  equipChatBadge,
  fetchBlocks,
  fetchChatBadges,
  fetchEmergencyRescueStatus,
  fetchMe,
  fetchMissions,
  fetchPortfolio,
  fetchRoomChat,
  openOrder,
  reissueGuestSession,
  reportMessage,
  requestEmergencyRescue,
  syncTraderScore,
  toggleChatLike,
  unblockUser,
  updatePositionTpSl,
  updateProfile,
  type Account,
  type BadgeId,
  type BadgeProfile,
  type ChatMessageDto,
  type EmergencyRescueStatus,
  type MarketSocketClient,
  type MissionsResponse,
  type PortfolioUpdatePayload,
  type PublicUser,
  type ReportReason,
  type ServerPositionDto,
  type TradeReceiptDto,
  type WalletDto,
  type WsErrorPayload
} from './api'
import {
  applyChatLikeToMap,
  getAttachablePositionSummary,
  getChatBadgeDef,
  toggleOptimisticChatLike
} from './chatFeed'
import {
  appendUniqueChat,
  applyMarketSnapshot,
  applyMarketTick,
  marketPeakEvent,
  applyRoomDelisted,
  applyRoomRelisted,
  applyRoomSnapshot,
  dispatchPortfolioWsMessage,
  filterVisibleChats,
  isPlayerChatSide
} from './marketSync'
import {
  calcServerPositionPnl,
  calcServerTotalEquity,
  createIdempotencyManager,
  createReceiptDeduper,
  dedupKeyForUpdate,
  formatPortfolioFeedback,
  serverPositionToUiPosition,
  shouldApplyPortfolioVersion
} from './tradingAdapter'
import {
  LIQUIDATION_POPUP_TTL_MS,
  buildLiquidationNoticeFromLocalEvent,
  buildLiquidationNoticeFromReceipt,
  formatLiquidationNoticeText,
  resolveLiquidationPopupState,
  shouldSuppressGenericToastForReason,
  type LiquidationNotice
} from './liquidationPopup'
import { kstTodayKey, sanitizeNickname, NICKNAME_MAX_LEN } from './leaderboard'
import {
  claimMissionReward,
  normalizeDailyMissionState,
  recordDelistSurvival,
  recordExitOutcome,
  recordScaleIn,
  recordSlSet,
  type DailyMissionState,
  type MissionId,
  type MissionUpdateResult
} from './missions'
import {
  applyMissionClaim, mergeMissionList, missionClaimToast, missionErrorMessage,
  missionsExpired, missionView, missionUpdateEffect
} from './missionSync'
import {
  AlertTriangleIcon,
  AntLogoIcon,
  AssetBadge,
  BackChevronIcon,
  ChevronDownIcon,
  CloseIcon,
  MarketNavIcon,
  SettingsIcon,
  SoundIcon,
  StarIcon,
  ThemeIcon,
  TrophyNavIcon,
  WalletNavIcon
} from './Icons'
import { formatSignedBean, parseOrderInput } from './uiFormat'
import { ChartTab } from './views/ChartTab'
import { PositionTab, type OrderFilter } from './views/PositionTab'
import { InfoTab } from './views/InfoTab'
import { TalkTab } from './views/TalkTab'
import { MarketTab, type MarketSubTab, type SortMode } from './views/MarketTab'
import { MoveLog } from './homeMarket'
import { HomeMarket } from './views/HomeMarket'
import { DuelSheet, InviteCards, LeagueHome } from './views/LeagueCards'
import { useLeague } from './leagueApi'
import { HomeTab } from './views/Lobby'
import { BottomSheet, ModalHeader, SheetCloseButton } from './sheets/BottomSheet'

const EntrySheet = lazy(() => import('./sheets/EntrySheet').then(m => ({ default: m.EntrySheet })))
const ManageSheet = lazy(() => import('./sheets/ManageSheet').then(m => ({ default: m.ManageSheet })))
const OrderSheet = lazy(() => import('./sheets/OrderSheet').then(m => ({ default: m.OrderSheet })))
const SwitcherSheet = lazy(() => import('./sheets/SwitcherSheet').then(m => ({ default: m.SwitcherSheet })))
const MissionSheet = lazy(() => import('./sheets/MissionSheet').then(m => ({ default: m.MissionSheet })))
const ChatActionSheet = lazy(() => import('./sheets/ChatActionSheet').then(m => ({ default: m.ChatActionSheet })))
const BlockListSheet = lazy(() => import('./sheets/BlockListSheet').then(m => ({ default: m.BlockListSheet })))
const BadgeGallerySheet = lazy(() => import('./sheets/BadgeGallerySheet').then(m => ({ default: m.BadgeGallerySheet })))
const LiquidationDetailSheet = lazy(() => import('./sheets/LiquidationDetailSheet').then(m => ({ default: m.LiquidationDetailSheet })))
const PortfolioTab = lazy(() => import('./views/PortfolioTab').then(m => ({ default: m.PortfolioTab })))
const RankingTab = lazy(() => import('./views/RankingTab').then(m => ({ default: m.RankingTab })))
const MoreTab = lazy(() => import('./views/MoreTab'))
const GuideTour = lazy(() => import('./views/GuideTour'))

type MainTab = 'home' | 'market' | 'portfolio' | 'ranking' | 'more'
type RoomTab = 'chart' | 'position' | 'info' | 'talk'

const NICK_KEY = 'rugpull.nickname'
const TRADER_ID_KEY = 'rugpull.traderId'
const GUEST_ID_KEY = 'rugpull.guestId.v1'
const THEME_KEY = 'rugpull.theme'
const FAVS_KEY = 'rugpull.favorites.v1'
const MISSIONS_KEY = 'rugpull.missions.v1'
const NAV_GLASS_KEY = 'rugpull.navGlassTransparency.v1'
const SIM_SPEED_KEY = 'rugpull.simSpeed.v1'

type MarketSpeed = 'calm' | 'normal' | 'fast'
const SPEED_CONFIG: Record<
  MarketSpeed,
  { label: string; desc: string; quoteIntervalSec: number }
> = {
  calm: { label: '차분', desc: '0.6초마다 현재가 갱신', quoteIntervalSec: 0.6 },
  normal: { label: '보통', desc: '0.4초마다 현재가 갱신 · 권장', quoteIntervalSec: 0.4 },
  fast: { label: '빠름', desc: '0.15초마다 현재가 갱신', quoteIntervalSec: 0.15 }
}

function loadMarketSpeed(): MarketSpeed {
  try {
    const raw = localStorage.getItem(SIM_SPEED_KEY)
    if (raw === 'calm' || raw === 'normal' || raw === 'fast') return raw
    return 'normal'
  } catch {
    return 'normal'
  }
}

function loadNavGlassTransparency(): number {
  try {
    const raw = localStorage.getItem(NAV_GLASS_KEY)
    if (raw === null || raw === '') return 45
    const n = Number(raw)
    if (!Number.isFinite(n)) return 45
    return Math.max(0, Math.min(100, Math.round(n / 5) * 5))
  } catch {
    return 45
  }
}

function stopHaptic() {
  try { navigator.vibrate?.(0) } catch {}
}

function triggerHaptic(
  kind: 'tap' | 'order' | 'profit' | 'bigProfit' | 'loss' | 'alert',
  muted = false
) {
  if (muted || document.hidden) return
  try {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return
    }
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
    const pattern =
      kind === 'tap'
        ? 10
        : kind === 'order'
          ? 18
          : kind === 'profit'
            ? [18, 30, 22]
            : kind === 'bigProfit'
              ? [22, 30, 22, 30, 35]
              : kind === 'loss'
                ? [35, 35, 25]
                : [60, 40, 80]
    navigator.vibrate(pattern)
  } catch {}
}

function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function loadMissionState(): DailyMissionState {
  try {
    const raw = localStorage.getItem(MISSIONS_KEY)
    return normalizeDailyMissionState(raw ? JSON.parse(raw) : null, kstTodayKey())
  } catch {
    return normalizeDailyMissionState(null, kstTodayKey())
  }
}

function loadStorage(key: string): string {
  try {
    return localStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

function saveStorage(key: string, val: string) {
  try {
    localStorage.setItem(key, val)
  } catch {}
}

function removeStorage(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {}
}

function useLazyRef<T>(create: () => T) {
  const ref = useRef<T | null>(null)
  if (ref.current === null) ref.current = create()
  return ref as React.RefObject<T>
}

function formatCooldownKorean(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  if (mins > 0) return `${mins}분 ${String(secs).padStart(2, '0')}초`
  return `${secs}초`
}

function wsErrorMessage(err: WsErrorPayload): string {
  switch (err.code) {
    case 'CHAT_EMPTY':
      return '메시지를 입력해 주세요.'
    case 'CHAT_TOO_LONG':
      return '메시지는 최대 80자까지 입력할 수 있어요.'
    case 'CHAT_COOLDOWN':
      return '잠시 후 다시 메시지를 보낼 수 있어요.'
    case 'CHAT_DISALLOWED':
      return '허용되지 않는 표현이나 링크가 포함되어 있어요.'
    case 'INVALID_COIN':
      return '종목 정보를 확인하는 중입니다. 잠시 후 다시 시도해 주세요.'
    default:
      return err.message || '요청을 처리하지 못했어요.'
  }
}

export function App() {
  const initialNick = useMemo(() => sanitizeNickname(loadStorage(NICK_KEY), '익명개미'), [])
  const initialTheme: ChartTheme = useMemo(
    () => ((loadStorage(THEME_KEY) || (isAit ? 'light' : 'dark')) === 'light' ? 'light' : 'dark'),
    []
  )
  const initialFavs = useMemo(() => loadFavorites(), [])

  const moveLog = useLazyRef(() => new MoveLog())
  const marketRef = useLazyRef(() => createMarket(initialNick, Math.random, 'ultra-only'))
  const audioRef = useLazyRef(() => new MarketAudio())
  const activePointers = useLazyRef(() => new Set<number>())
  const traderIdRef = useLazyRef(() => loadStorage(TRADER_ID_KEY))
  const rescueActiveRef = useRef(false)
  const rescueStartRef = useRef(0)
  const rescueTapsRef = useRef(0)
  const seenNotifIdsRef = useRef(new Set<string>())
  const seenLiqIdsRef = useRef(new Set<string>())
  const seenTradeLogIdsRef = useRef(new Set<string>())
  const seenDelistKeysRef = useRef(new Set<string>())
  const lastBotLiqSoundRef = useRef(0)
  const lastFlashAtRef = useRef(0)
  const mutedRef = useRef(false)
  const survivalTimerRef = useRef<number | undefined>(undefined)
  const toastQueueRef = useRef<string[]>([])
  const toastActiveRef = useRef(false)
  const toastTimerRef = useRef<number | undefined>(undefined)
  const headerPriceRef = useRef<HTMLDivElement>(null)
  const headerSubRef = useRef<HTMLDivElement>(null)
  const closeBtnPnlRef = useRef<HTMLSpanElement>(null)
  const lastHeroPriceRef = useRef<{ coinId: string; formatted: string; price: number } | null>(null)
  const missionStateRef = useRef<DailyMissionState | null>(null)
  const [, setTick] = useState(0)

  const [theme, setTheme] = useState<ChartTheme>(initialTheme)
  const [favorites, setFavorites] = useState<string[]>(initialFavs)
  const [offlineMissions, setOfflineMissions] = useState<DailyMissionState | null>(null)
  const [serverMissions, setServerMissions] = useState<MissionsResponse | null>(null)
  const [missionError, setMissionError] = useState<string | null>(null)
  const [claimingMissionId, setClaimingMissionId] = useState<MissionId | null>(null)
  const claimingMissionRef = useRef<MissionId | null>(null)
  const missionRequest = useRef({ pending: false, queued: false })
  const [tab, selectTab] = useState<MainTab>('home')
  // Keep the current screen visible until the requested tab is ready.
  const setTab = (next: MainTab) => startTransition(() => selectTab(next))
  const [marketSubTab, setMarketSubTab] = useState<MarketSubTab>('active')
  const [roomTab, setRoomTab] = useState<RoomTab>('chart')
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('all')
  const [sort, setSort] = useState<SortMode>('all')
  const [guide, setGuide] = useState<'menu' | 'start' | null>(null)
  const [panel, setPanel] = useState<'account' | 'duel' | 'badges' | null>(null)
  const dailyPnl = useRef(new Map<string, number>())
  const [selectedCoinId, setSelectedCoinId] = useState<string | null>(null)
  const [timeframeSec, setTimeframeSec] = useState<TimeframeSec>(CANDLE_SEC)
  const [entryMode, setEntryMode] = useState<'amount' | 'qty'>('amount')
  const [posDetailsOpen, setPosDetailsOpen] = useState(false)
  const [leverage, setLeverage] = useState<Leverage>(DEFAULT_LEVERAGE)
  const [muted, setMuted] = useState(false)
  const [survivalBanner, setSurvivalBanner] = useState<string | null>(null)
  const [nickname, setNickname] = useState(initialNick)
  const [nickSaved, setNickSaved] = useState(false)
  const [rescueOpen, setRescueOpen] = useState(false)
  const [rescueTaps, setRescueTaps] = useState(0)
  const [rescueLeft, setRescueLeft] = useState(RESCUE_DURATION_SEC)
  const [entrySheetOpen, setEntrySheetOpen] = useState(false)
  const [manageSheetOpen, setManageSheetOpen] = useState(false)
  const [orderSheetOpen, setOrderSheetOpen] = useState(false)
  const [switcherSheetOpen, setSwitcherSheetOpen] = useState(false)
  const [missionSheetOpen, setMissionSheetOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [navGlassTransparency, setNavGlassTransparency] = useState<number>(() => loadNavGlassTransparency())
  const [marketSpeed, setMarketSpeed] = useState<MarketSpeed>(() => loadMarketSpeed())
  const marketSpeedRef = useRef<MarketSpeed>(marketSpeed)
  const [talkFilter, setTalkFilter] = useState<'all' | 'chat'>('all')
  const [toast, setToast] = useState<string | null>(null)
  const [liquidationNotice, setLiquidationNotice] = useState<LiquidationNotice | null>(null)
  const liquidationNoticeRef = useRef<LiquidationNotice | null>(null)
  liquidationNoticeRef.current = liquidationNotice
  const [liquidationDetail, setLiquidationDetail] = useState<LiquidationNotice | null>(null)
  const liqPopupDeduperRef = useLazyRef(() => createReceiptDeduper(120))
  const offlineBankruptNotifiedRef = useRef(false)
  const [wsMode, setWsMode] = useState<'live' | 'local'>('local')
  const [connState, setConnState] = useState<'offline' | 'live' | 'reconnecting'>('offline')
  const connStateRef = useRef<'offline' | 'live' | 'reconnecting'>('offline')
  const hasConnectedServerRef = useRef(false)
  const wsConnectedRef = useRef(false)
  const connectionEpochRef = useRef(0)
  const fetchedPortfolioEpochRef = useRef(-1)
  const playback = useLazyRef(() => new LivePlayback()).current
  const idempotencyRef = useLazyRef(() => createIdempotencyManager())
  const receiptDeduperRef = useLazyRef(() => createReceiptDeduper(160))
  const socketRef = useRef<MarketSocketClient | null>(null)
  const [serverWallet, setServerWallet] = useState<WalletDto | null>(null)
  const serverWalletRef = useRef<WalletDto | null>(null)
  const walletVersionRef = useRef<number | null>(null)
  const [serverPositions, setServerPositions] = useState<ServerPositionDto[]>([])
  const serverPositionsRef = useRef<ServerPositionDto[]>([])
  const [serverRecentTrades, setServerRecentTrades] = useState<TradeReceiptDto[]>([])
  const [orderPending, setOrderPending] = useState(false)
  const orderPendingRef = useRef(false)
  const [rescuePending, setRescuePending] = useState(false)
  const rescuePendingRef = useRef(false)
  const [serverRescueCooldownLeft, setServerRescueCooldownLeft] = useState(0)
  const [emergencyRescue, setEmergencyRescue] = useState<EmergencyRescueStatus | null>(null)
  const emergencyRescueRef = useRef<EmergencyRescueStatus | null>(null)
  const [myPublicId, setMyPublicId] = useState('')
  const myPublicIdRef = useRef('')
  const serverOffsetMsRef = useRef(0)
  const [serverOffsetMs, setServerOffsetMs] = useState(0)
  const [roomChatsByCoin, setRoomChatsByCoin] = useState<Record<string, ChatMessageDto[]>>({})
  const [blockedUsers, setBlockedUsers] = useState<PublicUser[]>([])
  const [blockedIds, setBlockedIds] = useState<Set<string>>(() => new Set())
  const blockedIdsRef = useRef<Set<string>>(new Set())
  const [reportedIds, setReportedIds] = useState<Set<string>>(() => new Set())
  const [chatActionTarget, setChatActionTarget] = useState<ChatMessageDto | null>(null)
  const [chatActionBusy, setChatActionBusy] = useState(false)
  const [blockListOpen, setBlockListOpen] = useState(false)
  const [blocksLoading, setBlocksLoading] = useState(false)
  const [unblockBusyId, setUnblockBusyId] = useState<string | null>(null)
  const [badgeProfile, setBadgeProfile] = useState<BadgeProfile>({ unlockedBadges: [], equippedBadge: null })
  const [badgeBusy, setBadgeBusy] = useState(false)
  const likeBusyRef = useRef<Set<string>>(new Set())
  const lastLocalChatAtRef = useRef(0)
  const handlersRef = useRef<{
    processSimEvents: (events: SimEvent[], nowMs: number) => void
    consumeNotifications: (heldBefore: Set<string>) => void
    checkBankruptcy: (nowMs: number) => void
    applyServerPortfolio: (
      wallet: WalletDto,
      positions: ServerPositionDto[],
      opts?: { receipt?: TradeReceiptDto; recentTrades?: TradeReceiptDto[] }
    ) => boolean
    handleServerFeedback: (payload: PortfolioUpdatePayload, immediate?: boolean) => void
  }>({
    processSimEvents: () => {},
    consumeNotifications: () => {},
    checkBankruptcy: () => {},
    applyServerPortfolio: () => false,
    handleServerFeedback: () => {}
  })

  const refreshChatBadges = useCallback(async () => {
    if (!hasConnectedServerRef.current) return
    try {
      const next = await fetchChatBadges()
      setBadgeProfile(next)
    } catch {}
  }, [])

  const refreshMissions = useCallback(async (changed = false) => {
    if (!hasConnectedServerRef.current) return
    const request = missionRequest.current
    if (request.pending) {
      // Coalesce new events during a GET into one trailing read.
      if (changed) request.queued = true
      return
    }
    request.pending = true
    do {
      request.queued = false
      try {
        const data = await fetchMissions()
        setServerMissions(prev => mergeMissionList(prev, data))
        setMissionError(null)
      } catch (err) {
        setMissionError(err instanceof ApiError ? missionErrorMessage(err.status, err.message) : missionErrorMessage())
      }
    } while (request.queued)
    request.pending = false
  }, [])

  const resetAt = serverMissions?.resetAt
  useEffect(() => {
    if (resetAt == null) return
    let timer: number
    const checkDay = () => {
      window.clearTimeout(timer)
      const now = Date.now() + serverOffsetMsRef.current
      if (missionsExpired(resetAt, now)) void refreshMissions(true)
      else timer = window.setTimeout(checkDay, resetAt - now)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkDay()
    }
    checkDay()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [resetAt, refreshMissions])

  const syncMissionDay = (): DailyMissionState => {
    if (!missionStateRef.current) {
      missionStateRef.current = loadMissionState()
      setOfflineMissions(missionStateRef.current)
    }
    const normalized = normalizeDailyMissionState(missionStateRef.current, kstTodayKey())
    if (normalized.dayKey !== missionStateRef.current.dayKey) {
      missionStateRef.current = normalized
      setOfflineMissions(normalized)
      saveStorage(MISSIONS_KEY, JSON.stringify(normalized))
    }
    return missionStateRef.current
  }

  const localDay = offlineMissions ? kstTodayKey() : null
  useEffect(() => {
    if (localDay && !hasConnectedServerRef.current && missionStateRef.current?.dayKey !== localDay) {
      syncMissionDay()
    }
  }, [localDay])

  const applyMissionResult = (res: MissionUpdateResult) => {
    if (res.state !== missionStateRef.current) {
      missionStateRef.current = res.state
      setOfflineMissions(res.state)
      saveStorage(MISSIONS_KEY, JSON.stringify(res.state))
    }
    if (res.newlyCompleted) {
      enqueueToast(`미션 완료! ${res.newlyCompleted.title} · +${formatBean(res.newlyCompleted.reward)}`)
    }
  }

  const toggleFavorite = (coinId: string) => {
    triggerHaptic('tap', mutedRef.current)
    setFavorites(prev => {
      const next = prev.includes(coinId) ? prev.filter(id => id !== coinId) : [...prev, coinId]
      saveStorage(FAVS_KEY, JSON.stringify(next))
      return next
    })
  }

  const pumpToastQueue = () => {
    if (toastActiveRef.current) return
    const next = toastQueueRef.current.shift()
    if (!next) {
      setToast(null)
      return
    }
    toastActiveRef.current = true
    setToast(next)
    toastTimerRef.current = window.setTimeout(() => {
      toastActiveRef.current = false
      pumpToastQueue()
    }, 2100)
  }

  const enqueueToast = (msg: string) => {
    toastQueueRef.current.push(msg)
    if (toastQueueRef.current.length > 6) toastQueueRef.current.shift()
    pumpToastQueue()
  }

  const showToast = (msg: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastQueueRef.current = []
    toastActiveRef.current = true
    setToast(msg)
    toastTimerRef.current = window.setTimeout(() => {
      toastActiveRef.current = false
      pumpToastQueue()
    }, 2100)
  }

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.setAttribute('data-copy-mode', DEFAULT_COPY_MODE)
    saveStorage(THEME_KEY, theme)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'light' ? '#ffffff' : '#0f1218')
  }, [theme])

  const syncMissionsFromTradeLog = () => {
    if (hasConnectedServerRef.current) return
    const logs = marketRef.current.player.tradeLog
    if (logs.length === 0) return
    const unseen = [...logs].reverse().filter(lg => !seenTradeLogIdsRef.current.has(lg.id))
    if (unseen.length === 0) return
    for (const lg of unseen) {
      const day = kstTodayKey()
      dailyPnl.current.set(day, (dailyPnl.current.get(day) ?? 0) + lg.pnl)
      seenTradeLogIdsRef.current.add(lg.id)
      if (seenTradeLogIdsRef.current.size > 200) {
        const oldest = seenTradeLogIdsRef.current.values().next().value
        if (oldest) seenTradeLogIdsRef.current.delete(oldest)
      }
      if (lg.frozenAtHalt) {
        if (lg.pnl < 0) applyMissionResult(recordExitOutcome(syncMissionDay(), lg.pnl))
      } else {
        applyMissionResult(recordExitOutcome(syncMissionDay(), lg.pnl))
      }
    }
  }

  const clearSurvivalBanner = () => {
    if (survivalTimerRef.current) {
      window.clearTimeout(survivalTimerRef.current)
      survivalTimerRef.current = undefined
    }
    setSurvivalBanner(null)
  }

  const showSurvivalBanner = (msg: string) => {
    if (survivalTimerRef.current) window.clearTimeout(survivalTimerRef.current)
    setSurvivalBanner(msg)
    survivalTimerRef.current = window.setTimeout(() => {
      setSurvivalBanner(null)
      survivalTimerRef.current = undefined
    }, 2800)
  }

  const playEvent = (ev: SimEvent | null, currentCoinId: string | null) => {
    if (!ev) return
    const audio = audioRef.current
    if (ev.kind === 'order') audio.order('long')
    else if (ev.kind === 'bigProfit') audio.profit(true)
    else if (ev.kind === 'profit') audio.profit(false)
    else if (ev.kind === 'loss') audio.loss()
    else if (ev.kind === 'shill') audio.shill(false)
    else if (ev.kind === 'paidShill') audio.shill(true)
    else if (ev.kind === 'betrayal') {
      audio.betrayal()
      enqueueToast('타이밍 이탈 기록! 발언 직후 탈출')
    } else if (ev.kind === 'shortSqueeze' && ev.coinId === currentCoinId) audio.squeeze()
    else if (ev.kind === 'longFlush' && ev.coinId === currentCoinId) audio.longFlush()
    else if (ev.kind === 'milestone' && ev.coinId === currentCoinId) audio.milestone(ev.value ?? 2)
    else if (ev.kind === 'rug' && ev.coinId === currentCoinId) audio.rugpull()
  }

  const syncScoreNow = (overrideNick?: string) => {
    if (hasConnectedServerRef.current) return
    const m = marketRef.current
    const eq = calcTotalEquity(m)
    const nick = sanitizeNickname(overrideNick ?? m.player.nickname, '익명개미')
    m.player.nickname = nick
    void syncTraderScore({
      id: traderIdRef.current || undefined,
      nickname: nick,
      equity: eq,
      maxMult: m.player.maxMult,
      betrayals: m.player.betrayals,
      bankruptcies: m.player.bankruptcies,
      title: playerTitle(m.player, eq)
    }).then(res => {
      if (res.id) {
        traderIdRef.current = res.id
        saveStorage(TRADER_ID_KEY, res.id)
      }
    })
  }

  const projectServerStateToMarket = (wallet: WalletDto, positions: ServerPositionDto[]) => {
    const m = marketRef.current
    m.player.cash = wallet.cashBeans
    m.player.realizedPnl = wallet.realizedPnl
    m.player.wins = wallet.winCount
    m.player.losses = wallet.lossCount
    m.player.bankruptcies = wallet.rescueCount
    const nextMap: Record<string, ReturnType<typeof serverPositionToUiPosition>> = {}
    for (const dto of positions) {
      const coin = COIN_BY_ID[dto.coinId]
      const room = m.rooms[dto.coinId]
      const base = coin?.basePrice ?? dto.entryPrice
      const curPrice = room ? base * room.mult : dto.entryPrice
      nextMap[dto.coinId] = serverPositionToUiPosition(dto, base, curPrice)
    }
    m.player.positions = nextMap
  }

  const applyServerPortfolio = (
    wallet: WalletDto,
    positions: ServerPositionDto[],
    opts?: { receipt?: TradeReceiptDto; recentTrades?: TradeReceiptDto[] }
  ): boolean => {
    if (!shouldApplyPortfolioVersion(walletVersionRef.current, wallet.version)) {
      return false
    }
    walletVersionRef.current = wallet.version
    serverWalletRef.current = wallet
    setServerWallet(wallet)
    serverPositionsRef.current = positions
    setServerPositions(positions)

    if (opts?.recentTrades) {
      setServerRecentTrades(opts.recentTrades.slice(0, 30))
    } else if (opts?.receipt) {
      const rec = opts.receipt
      setServerRecentTrades(prev => (prev.some(t => t.id === rec.id) ? prev : [rec, ...prev].slice(0, 30)))
    }

    projectServerStateToMarket(wallet, positions)

    const rec = opts?.receipt
    if (rec?.coinId && (rec.type === 'delist_shield' || rec.type === 'delist_loss' || rec.type === 'delist_short')) {
      const m = marketRef.current
      const rm = m.rooms[rec.coinId]
      const serverRec = {
        pnl: rec.realizedPnl,
        peakPrice: rm?.settlement?.peakPrice ?? (rec.price ?? 0),
        drawdownPct: rm?.settlement && rm.settlement.peakPrice > 0
          ? Math.max(0, (1 - rm.settlement.lastTradingPrice / rm.settlement.peakPrice) * 100)
          : 0,
        survivalSec: rm?.settlement?.survivalSec ?? 0,
        defensePrice: rec.type === 'delist_shield' ? rec.price : null,
        label: rec.type === 'delist_shield'
          ? '손절 방어'
          : rec.type === 'delist_short'
            ? '동결 정산'
            : '상폐 손실'
      }
      if (rm?.settlement) {
        rm.settlement = { ...rm.settlement, receipt: serverRec }
      }
      const gIdx = m.graveyard.findIndex(g => g.coinId === rec.coinId && g.season === rec.season)
      if (gIdx >= 0) {
        m.graveyard[gIdx] = { ...m.graveyard[gIdx], receipt: serverRec }
      }
    }

    return true
  }

  const presentLiquidationNotice = (incoming: LiquidationNotice | null) => {
    const next = resolveLiquidationPopupState(
      liquidationNoticeRef.current,
      incoming,
      liqPopupDeduperRef.current,
      Date.now()
    )
    if (next !== liquidationNoticeRef.current) {
      liquidationNoticeRef.current = next
      setLiquidationNotice(next)
    }
  }

  useEffect(() => {
    if (!liquidationNotice) return
    const remainingMs = Math.max(16, liquidationNotice.expiresAtMs - Date.now())
    const timerId = window.setTimeout(() => {
      if (liquidationNoticeRef.current?.id === liquidationNotice.id) {
        liquidationNoticeRef.current = null
        setLiquidationNotice(null)
      }
    }, remainingMs)
    return () => window.clearTimeout(timerId)
  }, [liquidationNotice?.id, liquidationNotice?.expiresAtMs])

  const handleServerFeedback = (payload: PortfolioUpdatePayload, immediate = false) => {
    const key = dedupKeyForUpdate(payload)
    if (!receiptDeduperRef.current.markIfNew(key)) return
    const effect = missionUpdateEffect(payload)
    if (effect.refresh) void refreshMissions(true)
    // Only the claim HTTP response knows whether this tab received a new payment.
    if (effect.silent) return
    const fb = formatPortfolioFeedback(payload, id => COIN_BY_ID[id]?.name ?? id)
    const audio = audioRef.current
    if (fb.audio === 'order') audio.order('long')
    else if (fb.audio === 'profit') audio.profit(false)
    else if (fb.audio === 'bigProfit') audio.profit(true)
    else if (fb.audio === 'loss') audio.loss()
    else if (fb.audio === 'liquidation') audio.liquidation()
    else if (fb.audio === 'rug') audio.rugpull()
    else if (fb.audio === 'rescue') audio.rescueDone()

    if (fb.haptic !== 'none') triggerHaptic(fb.haptic, mutedRef.current)
    if (shouldSuppressGenericToastForReason(payload.reason) && payload.receipt) {
      const notice = buildLiquidationNoticeFromReceipt(
        payload.receipt,
        id => COIN_BY_ID[id]?.name ?? id,
        Date.now(),
        LIQUIDATION_POPUP_TTL_MS
      )
      presentLiquidationNotice(notice)
    } else {
      if (immediate) showToast(fb.toast)
      else enqueueToast(fb.toast)

      if (fb.banner && payload.receipt?.coinId === selectedCoinRef.current) {
        showSurvivalBanner(fb.banner)
      }
    }

  }

  const selectedCoinRef = useRef<string | null>(null)
  selectedCoinRef.current = selectedCoinId

  const closeAllSheets = () => {
    setPanel(null)
    setEntrySheetOpen(false)
    setManageSheetOpen(false)
    setOrderSheetOpen(false)
    setSwitcherSheetOpen(false)
    setMissionSheetOpen(false)
    setSettingsOpen(false)
    setChatActionTarget(null)
    setBlockListOpen(false)
    setLiquidationDetail(null)
  }

  const processSimEvents = (events: SimEvent[], nowMs: number) => {
    const audio = audioRef.current
    syncMissionsFromTradeLog()
    for (const ev of events) {
      if (ev.kind === 'shortSqueeze' || ev.kind === 'longFlush') {
        if (ev.coinId === selectedCoinRef.current) {
          playEvent(ev, selectedCoinRef.current)
          triggerHaptic('tap', mutedRef.current)
        }
      } else if (ev.kind === 'botLiquidation') {
        const liqId = ev.liquidation?.id
        if (liqId) {
          if (seenLiqIdsRef.current.has(liqId)) continue
          seenLiqIdsRef.current.add(liqId)
          if (seenLiqIdsRef.current.size > 200) {
            const oldest = seenLiqIdsRef.current.values().next().value
            if (oldest) seenLiqIdsRef.current.delete(oldest)
          }
        }
        if (ev.coinId === selectedCoinRef.current && nowMs - lastBotLiqSoundRef.current >= 260) {
          lastBotLiqSoundRef.current = nowMs
          audio.botLiqPop()
        }
      } else if (ev.kind === 'liquidation') {
        const liq = ev.liquidation
        if (liq) {
          if (seenLiqIdsRef.current.has(liq.id)) continue
          seenLiqIdsRef.current.add(liq.id)
          if (seenLiqIdsRef.current.size > 200) {
            const oldest = seenLiqIdsRef.current.values().next().value
            if (oldest) seenLiqIdsRef.current.delete(oldest)
          }
        }
        audio.liquidation()
        triggerHaptic('alert', mutedRef.current)
        const notice = buildLiquidationNoticeFromLocalEvent(
          ev,
          id => COIN_BY_ID[id]?.name ?? id,
          Date.now(),
          LIQUIDATION_POPUP_TTL_MS
        )
        presentLiquidationNotice(notice)
        syncScoreNow()
      } else if (ev.kind === 'nearLiquidation') {
        audio.dangerPing()
        triggerHaptic('alert', mutedRef.current)
        if (ev.coinId !== selectedCoinRef.current) {
          const coinName = COIN_BY_ID[ev.coinId]?.name ?? ev.coinId
          enqueueToast(`⚠ ${coinName} 청산 임박 (거리 ${(ev.value ?? 0).toFixed(1)}%)`)
        }
      } else if (ev.kind === 'nearMiss') {
        audio.nearMissSurvive()
        triggerHaptic('profit', mutedRef.current)
        const closest = (ev.value ?? 0).toFixed(1)
        if (ev.coinId === selectedCoinRef.current) {
          showSurvivalBanner(`청산가 ${closest}% 앞에서 생존!`)
        } else {
          const coinName = COIN_BY_ID[ev.coinId]?.name ?? ev.coinId
          enqueueToast(`${coinName} 청산가 ${closest}% 앞에서 생존!`)
        }
      } else if (ev.kind === 'rug' || ev.kind === 'milestone' || ev.kind === 'loss') {
        playEvent(ev, selectedCoinRef.current)
      }
    }
  }

  const consumeNotifications = (heldBefore: Set<string>) => {
    const m = marketRef.current
    const audio = audioRef.current
    for (const n of m.notifications) {
      if (seenNotifIdsRef.current.has(n.id)) continue
      seenNotifIdsRef.current.add(n.id)
      if (seenNotifIdsRef.current.size > 160) {
        const oldest = seenNotifIdsRef.current.values().next().value
        if (oldest) seenNotifIdsRef.current.delete(oldest)
      }

      // Player forced liquidation already handled once via ev.kind === 'liquidation'
      if (n.kind === 'squeeze' && n.isSelf && n.tone === 'danger') continue

      if (n.kind === 'rug') {
        const archived = m.graveyard.find(g => g.coinId === n.coinId && Math.abs(g.delistedAt - n.at) < 0.05)
        if (!hasConnectedServerRef.current && archived?.receipt) {
          const delistKey = `${archived.coinId}-${archived.season}`
          if (!seenDelistKeysRef.current.has(delistKey)) {
            seenDelistKeysRef.current.add(delistKey)
            const hasFrozenShort = m.player.tradeLog.some(
              l => l.coinId === n.coinId && l.frozenAtHalt && Math.abs(l.at - n.at) < 0.05
            )
            if (archived.receipt.defensePrice != null || (archived.receipt.pnl > 0 && !hasFrozenShort)) {
              applyMissionResult(recordDelistSurvival(syncMissionDay()))
            }
          }
        }
        if (n.coinId !== selectedCoinRef.current && heldBefore.has(n.coinId)) {
          const coinDef = COIN_BY_ID[n.coinId]
          enqueueToast(`보유 종목 ${coinDef?.name ?? n.coinId} 상장폐지!`)
          triggerHaptic('alert', mutedRef.current)
          audio.rugpull()
        }
      } else {
        enqueueToast(n.text)
        if (n.kind === 'exit') {
          if (n.tone === 'up') {
            audio.profit(false)
            triggerHaptic('profit', mutedRef.current)
          } else {
            audio.loss()
            triggerHaptic('loss', mutedRef.current)
          }
          syncScoreNow()
        } else if (n.tone === 'danger') {
          audio.loss()
          triggerHaptic('loss', mutedRef.current)
        }
      }
    }
  }

  const checkBankruptcy = (_nowMs: number) => {
    if (hasConnectedServerRef.current) return
    const bankrupt = isBankrupt(marketRef.current)
    if (!bankrupt) {
      offlineBankruptNotifiedRef.current = false
      return
    }
    if (!offlineBankruptNotifiedRef.current) {
      offlineBankruptNotifiedRef.current = true
      syncScoreNow()
    }
  }

  handlersRef.current = {
    processSimEvents,
    consumeNotifications,
    checkBankruptcy,
    applyServerPortfolio,
    handleServerFeedback
  }

  // Auto guest session & realtime WebSocket connection (gracefully falls back to local sim)
  useEffect(() => {
    let cancelled = false
    let recoveringSession = false
    let runtimeRecoveryUsed = false

    const applyBlockedSet = (ids: string[]) => {
      const next = new Set(ids)
      blockedIdsRef.current = next
      setBlockedIds(next)
    }

    const startAccountSession = (account: Account) => {
      myPublicIdRef.current = account.publicId
      setMyPublicId(account.publicId)
      const cleanedNick = sanitizeNickname(account.nickname, '익명개미')
      setNickname(cleanedNick)
      marketRef.current.player.nickname = cleanedNick
      saveStorage(NICK_KEY, cleanedNick)

      void fetchBlocks()
        .then(res => {
          if (cancelled) return
          setBlockedUsers(res.blocks)
          applyBlockedSet(res.blocks.map(b => b.publicId))
        })
        .catch(() => {})

      const fetchPortfolioOnceForEpoch = () => {
        const epoch = connectionEpochRef.current
        if (fetchedPortfolioEpochRef.current === epoch) return
        fetchedPortfolioEpochRef.current = epoch
        void fetchPortfolio()
          .then(res => {
            if (cancelled) return
            handlersRef.current.applyServerPortfolio(res.wallet, res.positions, {
              recentTrades: res.recentTrades
            })
            setTick(v => (v + 1) % 1_000_000)
          })
          .catch(err => {
            fetchedPortfolioEpochRef.current = -1
            if (err instanceof ApiError && err.status === 401) void recoverAfter401()
          })
        void refreshChatBadges()
      }

      const client = connectMarketSocket({
        onOpen: () => {
          if (cancelled || socketRef.current !== client) return
          runtimeRecoveryUsed = false
          playback.reset()
          if (!hasConnectedServerRef.current) moveLog.current = new MoveLog()
          hasConnectedServerRef.current = true
          connectionEpochRef.current += 1
          wsConnectedRef.current = true
          connStateRef.current = 'live'
          setConnState('live')
          setWsMode('live')
          setRescueOpen(false)
          rescueActiveRef.current = false
          const cur = selectedCoinRef.current
          if (cur) client.subscribe(cur)
          fetchPortfolioOnceForEpoch()
          void refreshMissions(true)
        },
        onClose: event => {
          if (cancelled || socketRef.current !== client) return
          playback.reset()
          if (hasConnectedServerRef.current) {
            // Stay in server-authoritative mode while reconnecting so local engine never takes over.
            wsConnectedRef.current = true
            connStateRef.current = 'reconnecting'
            setConnState('reconnecting')
            setWsMode('local')
          } else {
            wsConnectedRef.current = false
            connStateRef.current = 'offline'
            setConnState('offline')
            setWsMode('local')
            syncMissionDay()
          }
          if (event.code !== 1000) void recoverAfter401()
        },
        onMessage: msg => {
          if (cancelled || socketRef.current !== client) return
          const offset = msg.serverTime - Date.now()
          serverOffsetMsRef.current = offset
          setServerOffsetMs(offset)
          const m = marketRef.current

          if (
            dispatchPortfolioWsMessage(msg, {
              onPortfolioSnapshot: payload => {
                hasConnectedServerRef.current = true
                wsConnectedRef.current = true
                connStateRef.current = 'live'
                setConnState('live')
                setWsMode('live')
                handlersRef.current.applyServerPortfolio(payload.wallet, payload.positions)
                fetchPortfolioOnceForEpoch()
                setTick(v => (v + 1) % 1_000_000)
              },
              onPortfolioUpdate: payload => {
                const applied = handlersRef.current.applyServerPortfolio(
                  payload.wallet,
                  payload.positions,
                  { receipt: payload.receipt }
                )
                if (applied || payload.receipt || payload.reason === 'mission_reward') {
                  handlersRef.current.handleServerFeedback(payload, false)
                }
                setTick(v => (v + 1) % 1_000_000)
              }
            })
          ) {
            return
          }

          if (msg.type === 'session.ready') {
            runtimeRecoveryUsed = false
            hasConnectedServerRef.current = true
            wsConnectedRef.current = true
            connStateRef.current = 'live'
            setConnState('live')
            setWsMode('live')
            myPublicIdRef.current = msg.payload.publicId
            setMyPublicId(msg.payload.publicId)
            const nick = sanitizeNickname(msg.payload.nickname, '익명개미')
            setNickname(nick)
            m.player.nickname = nick
            applyBlockedSet(msg.payload.blockedUserIds)
            fetchPortfolioOnceForEpoch()
          } else if (msg.type === 'market.snapshot') {
            playback.reset()
            applyMarketSnapshot(m, msg.payload, msg.serverTime)
            moveLog.current.observe(m, msg.serverTime)
            if (serverWalletRef.current) {
              projectServerStateToMarket(serverWalletRef.current, serverPositionsRef.current)
            }
            setTick(v => (v + 1) % 1_000_000)
          } else if (msg.type === 'room.snapshot') {
            playback.reset()
            const chats = applyRoomSnapshot(m, msg.payload, msg.serverTime)
            moveLog.current.observe(m, msg.serverTime)
            const visible = filterVisibleChats(chats, blockedIdsRef.current)
            setRoomChatsByCoin(prev => ({ ...prev, [msg.payload.coinId]: visible }))
            setTick(v => (v + 1) % 1_000_000)
          } else if (msg.type === 'market.tick') {
            const selected = selectedCoinRef.current
            if (msg.payload.coins.some(c => c.status === 'delisted' && m.rooms[c.id]?.status === 'active')) {
              void refreshMissions(true)
            }
            playback.begin(selected ? m.rooms[selected] : undefined, msg.payload, performance.now())
            const events = applyMarketTick(m, msg.payload, msg.serverTime, {
              serverAuthoritative: hasConnectedServerRef.current
            })
            moveLog.current.observe(m, msg.serverTime)
            if (serverWalletRef.current) {
              projectServerStateToMarket(serverWalletRef.current, serverPositionsRef.current)
            }
            if (!hasConnectedServerRef.current) {
              const heldBefore = new Set<string>(
                Object.keys(m.player.positions).filter(id => !!m.player.positions[id])
              )
              handlersRef.current.processSimEvents(events, performance.now())
              handlersRef.current.consumeNotifications(heldBefore)
              handlersRef.current.checkBankruptcy(performance.now())
            } else {
              for (const ev of events) {
                if (
                  (ev.kind === 'shortSqueeze' || ev.kind === 'longFlush') &&
                  ev.coinId === selectedCoinRef.current
                ) {
                  playEvent(ev, selectedCoinRef.current)
                  triggerHaptic('tap', mutedRef.current)
                }
              }
            }
            setTick(v => (v + 1) % 1_000_000)
          } else if (msg.type === 'room.delisted') {
            if (m.rooms[msg.payload.coinId]?.status !== 'delisted') void refreshMissions(true)
            if (selectedCoinRef.current === msg.payload.coinId) playback.reset()
            const events = applyRoomDelisted(m, msg.payload, msg.serverTime, {
              serverAuthoritative: hasConnectedServerRef.current
            })
            if (!hasConnectedServerRef.current) {
              const heldBefore = new Set<string>(
                Object.keys(m.player.positions).filter(id => !!m.player.positions[id])
              )
              handlersRef.current.processSimEvents(events, performance.now())
              handlersRef.current.consumeNotifications(heldBefore)
              handlersRef.current.checkBankruptcy(performance.now())
            } else if (msg.payload.coinId === selectedCoinRef.current) {
              audioRef.current.rugpull()
            }
            setTick(v => (v + 1) % 1_000_000)
          } else if (msg.type === 'room.relisted') {
            const { oldCoinId, newCoinId } = applyRoomRelisted(m, msg.payload, msg.serverTime)
            if (selectedCoinRef.current === oldCoinId) playback.reset()
            if (oldCoinId !== newCoinId) {
              setRoomChatsByCoin(prev => {
                if (!(oldCoinId in prev)) return prev
                const next = { ...prev }
                delete next[oldCoinId]
                return next
              })
            }
            if (selectedCoinRef.current === oldCoinId) {
              if (oldCoinId !== newCoinId) {
                closeAllSheets()
                clearSurvivalBanner()
                lastHeroPriceRef.current = null
                setRoomTab('chart')
                selectedCoinRef.current = newCoinId
                setSelectedCoinId(newCoinId)
                const nextDef = COIN_BY_ID[newCoinId]
                enqueueToast(`${nextDef?.name ?? msg.payload.coin.name} 신규 상장! 화면 전환`)
              }
              client.subscribe(newCoinId)
            }
            setTick(v => (v + 1) % 1_000_000)
          } else if (msg.type === 'chat.message') {
            if (blockedIdsRef.current.has(msg.payload.senderId)) return
            setRoomChatsByCoin(prev => ({
              ...prev,
              [msg.payload.coinId]: appendUniqueChat(prev[msg.payload.coinId] ?? [], msg.payload, 50)
            }))
          } else if (msg.type === 'chat.like') {
            setRoomChatsByCoin(prev => applyChatLikeToMap(prev, msg.payload))
          } else if (msg.type === 'error') {
            showToast(wsErrorMessage(msg.payload))
          }
        }
      })
      socketRef.current = client
    }

    const recoverAfter401 = async () => {
      if (cancelled || recoveringSession || runtimeRecoveryUsed) return
      recoveringSession = true
      try {
        let expired = false
        try {
          await fetchMe()
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            expired = true
          } else {
            return
          }
        }
        if (!expired || cancelled) return
        runtimeRecoveryUsed = true
        const oldSocket = socketRef.current
        socketRef.current = null
        oldSocket?.close(1000, 'Session expired')
        const session = await reissueGuestSession({
          clearGuestId: () => removeStorage(GUEST_ID_KEY),
          saveGuestId: id => saveStorage(GUEST_ID_KEY, id)
        })
        if (cancelled) return
        walletVersionRef.current = null
        fetchedPortfolioEpochRef.current = -1
        serverWalletRef.current = null
        serverPositionsRef.current = []
        emergencyRescueRef.current = null
        setServerWallet(null)
        setServerPositions([])
        setServerRecentTrades([])
        setEmergencyRescue(null)
        setBadgeProfile({ unlockedBadges: [], equippedBadge: null })
        startAccountSession(session)
      } catch {
        if (!cancelled && !hasConnectedServerRef.current) syncMissionDay()
      } finally {
        recoveringSession = false
      }
    }

    const bootstrap = async () => {
      const result = await bootstrapGuestSession({
        clearGuestId: () => removeStorage(GUEST_ID_KEY),
        saveGuestId: id => saveStorage(GUEST_ID_KEY, id)
      })
      if (cancelled || !result) return
      if (result.recovered) runtimeRecoveryUsed = true
      startAccountSession(result.account)
    }

    void bootstrap().then(() => {
      if (!cancelled && !socketRef.current && !hasConnectedServerRef.current) syncMissionDay()
    })

    return () => {
      cancelled = true
      wsConnectedRef.current = false
      socketRef.current?.close()
      socketRef.current = null
    }
  }, [])

  // Subscribe/unsubscribe room channel on coin selection or live reconnect
  useEffect(() => {
    playback.reset()
    const client = socketRef.current
    if (!client || wsMode !== 'live') return
    if (selectedCoinId) client.subscribe(selectedCoinId)
    else client.unsubscribe()
  }, [selectedCoinId, wsMode])

  const openRoom = (coinId: string) => {
    audioRef.current.unlock()
    closeAllSheets()
    clearSurvivalBanner()
    lastHeroPriceRef.current = null
    setPosDetailsOpen(false)
    setRoomTab('chart')
    setOrderFilter('all')
    setSelectedCoinId(coinId)
  }

  // Close position-dependent sheets if position disappears or delists
  const activePosForSheet = selectedCoinId ? marketRef.current.player.positions[selectedCoinId] : undefined
  const activeRoomForSheet = selectedCoinId ? marketRef.current.rooms[selectedCoinId] : undefined
  useEffect(() => {
    if ((orderSheetOpen || manageSheetOpen) && (!activePosForSheet || activeRoomForSheet?.status !== 'active')) {
      setOrderSheetOpen(false)
      setManageSheetOpen(false)
    }
    if (entrySheetOpen && (activePosForSheet || activeRoomForSheet?.status !== 'active')) {
      setEntrySheetOpen(false)
    }
  }, [orderSheetOpen, manageSheetOpen, entrySheetOpen, activePosForSheet, activeRoomForSheet?.status])

  useEffect(() => {
    marketSpeedRef.current = marketSpeed
  }, [marketSpeed])

  useEffect(() => {
    const audio = audioRef.current
    let last = performance.now()
    let quoteAccum = 0
    let rescueAccum = 0
    let prevObservedCoinId: string | null = null
    let prevObservedPhase: string | null = null
    let frame = 0
    let timer = 0
    const schedule = () => {
      if (document.visibilityState !== 'visible') return
      if (wsConnectedRef.current) {
        timer = window.setTimeout(() => loop(performance.now()), rescueActiveRef.current ? 80 : 210)
      } else {
        frame = requestAnimationFrame(loop)
      }
    }

    const loop = (now: number) => {
      const dt = Math.min(wsConnectedRef.current ? 0.5 : 0.08, Math.max(0, (now - last) / 1000))
      last = now
      const m = marketRef.current

      const curCoinId = selectedCoinRef.current
      let events: SimEvent[] = []
      if (wsConnectedRef.current) {
        // Server owns prices/candles/delistings while WS is connected; advance local clock smoothly for timers.
        m.nowSec += dt
      } else {
        const heldBefore = new Set<string>(
          Object.keys(m.player.positions).filter(id => !!m.player.positions[id])
        )
        const viewingDelistedNext =
          curCoinId && m.rooms[curCoinId]?.status === 'delisted'
            ? m.rooms[curCoinId].nextCoinId
            : null
        // Step local simulation at full 60fps so ChartCanvas candlestick movement glides smoothly.
        events = stepMarket(m, dt)

        // Auto-transition seamlessly when a delisted room rotates in local mode.
        if (curCoinId && !m.rooms[curCoinId]) {
          closeAllSheets()
          clearSurvivalBanner()
          lastHeroPriceRef.current = null
          setRoomTab('chart')
          if (viewingDelistedNext && m.rooms[viewingDelistedNext]) {
            selectedCoinRef.current = viewingDelistedNext
            setSelectedCoinId(viewingDelistedNext)
            const nextDef = COIN_BY_ID[viewingDelistedNext]
            enqueueToast(`${nextDef?.name ?? viewingDelistedNext} 신규 상장! 화면 전환`)
          } else {
            selectedCoinRef.current = null
            setSelectedCoinId(null)
          }
        }

        handlersRef.current.processSimEvents(events, now)
        handlersRef.current.consumeNotifications(heldBefore)
        handlersRef.current.checkBankruptcy(now)
      }

      if (hasConnectedServerRef.current) {
        const w = serverWalletRef.current
        const er = emergencyRescueRef.current
        if (w && serverPositionsRef.current.length === 0 && w.cashBeans < 10_000 && er && er.freeRemaining === 0 && er.nextAvailableAt != null) {
          const leftMs = Math.max(0, er.nextAvailableAt - (Date.now() + serverOffsetMsRef.current))
          setServerRescueCooldownLeft(leftMs / 1000)
        } else {
          setServerRescueCooldownLeft(0)
        }
        rescueAccum = 0
      } else if (rescueActiveRef.current) {
        rescueAccum += dt
        if (rescueAccum >= 0.08) {
          rescueAccum = 0
          const elapsed = (now - rescueStartRef.current) / 1000
          const left = Math.max(0, RESCUE_DURATION_SEC - elapsed)
          setRescueLeft(left)
          if (left <= 0) {
            rescueActiveRef.current = false
            const reward = completeRescue(m, rescueTapsRef.current)
            audio.rescueDone()
            setRescueOpen(false)
            enqueueToast(`단기 알바 복구 완료! +${formatBean(reward)} 지급`)
            syncScoreNow()
          }
        }
      } else {
        rescueAccum = 0
      }

      // Decoupled calm quote display refresh (candles glide at 60fps; displayed numbers update calmly)
      const activeId = selectedCoinRef.current
      const activeRoom = activeId ? m.rooms[activeId] : undefined
      const activePhase = activeRoom?.phase ?? null
      const contextChanged = activeId !== prevObservedCoinId || activePhase !== prevObservedPhase
      const hasMajorEvent = events.some(
        e =>
          e.kind === 'liquidation' ||
          e.kind === 'rug' ||
          e.kind === 'nearLiquidation' ||
          e.kind === 'nearMiss' ||
          e.kind === 'shortSqueeze' ||
          e.kind === 'longFlush'
      )
      prevObservedCoinId = activeId
      prevObservedPhase = activePhase

      quoteAccum += dt
      const cfg = SPEED_CONFIG[marketSpeedRef.current]
      const effectiveInterval = wsConnectedRef.current ? 0.2 : activePhase === 'countdown' ? 0.1 : cfg.quoteIntervalSec
      if (quoteAccum >= effectiveInterval || contextChanged || hasMajorEvent) {
        quoteAccum = 0
        if (!wsConnectedRef.current && !hasConnectedServerRef.current) moveLog.current.observe(m, Date.now())

        const activeDef = activeId ? COIN_BY_ID[activeId] : undefined
        const display = activeRoom ? playback.sample(activeRoom, now) : undefined
        if (activeId && activeRoom && activeDef && activeRoom.status === 'active' && activeRoom.phase === 'flying') {
          const lp = display?.price ?? getRoomQuotePrice(activeRoom, activeDef.basePrice)
          const formatted = formatPriceBean(lp)
          const refPrice = getCoinRefPrice(m, activeId, activeDef.basePrice)
          const refLabel = hasMarketDailyOpen(m, activeId) ? '오전 9시 대비' : '기준가 대비'
          const diff = lp - refPrice
          const lpPct = calcRefChangePct(lp, refPrice)
          const toneClass = lpPct >= 400 ? 'hot' : lpPct >= 0 ? 'up' : 'down'
          if (headerPriceRef.current) {
            headerPriceRef.current.textContent = formatted
            const prev = lastHeroPriceRef.current
            if (
              prev &&
              prev.coinId === activeId &&
              prev.formatted !== formatted &&
              now - lastFlashAtRef.current >= 800 &&
              Math.abs((lp - prev.price) / Math.max(0.01, prev.price)) >= 0.002
            ) {
              lastFlashAtRef.current = now
              headerPriceRef.current.classList.remove('tick-flash-up', 'tick-flash-down')
              void headerPriceRef.current.offsetWidth
              headerPriceRef.current.classList.add(lp > prev.price ? 'tick-flash-up' : 'tick-flash-down')
            }
          }
          lastHeroPriceRef.current = { coinId: activeId, formatted, price: lp }
          if (headerSubRef.current) {
            headerSubRef.current.className = `hero-diff tabular tone-${toneClass}`
            headerSubRef.current.textContent = `${refLabel} ${formatSignedBean(diff)} (${formatSignedPercent(lpPct)})`
          }
        }

        if (closeBtnPnlRef.current && activeId && activeRoom && activeRoom.status === 'active') {
          if (hasConnectedServerRef.current) {
            const srvPos = serverPositionsRef.current.find(p => p.coinId === activeId)
            if (srvPos && activeDef) {
              const markPrice = display?.price ?? getRoomQuotePrice(activeRoom, activeDef.basePrice)
              const { pnl: livePnl } = calcServerPositionPnl(srvPos, markPrice)
              const roundedPnl = Math.round(livePnl)
              closeBtnPnlRef.current.textContent = formatSignedBean(livePnl)
              closeBtnPnlRef.current.className = `cta-close-pnl tabular ${roundedPnl > 0 ? 'up' : roundedPnl < 0 ? 'down' : 'flat'}`
            }
          } else {
            const activePos = m.player.positions[activeId]
            if (activePos) {
              const liveVal = calcPositionValue(activePos, display && activeDef ? display.price / activeDef.basePrice : activeRoom.mult)
              const livePnl = liveVal - activePos.stake
              const roundedPnl = Math.round(livePnl)
              closeBtnPnlRef.current.textContent = formatSignedBean(livePnl)
              closeBtnPnlRef.current.className = `cta-close-pnl tabular ${roundedPnl > 0 ? 'up' : roundedPnl < 0 ? 'down' : 'flat'}`
            }
          }
        }

        setTick(v => (v + 1) % 1_000_000)
      }
      schedule()
    }

    const onPtrUp = (e: PointerEvent) => {
      activePointers.current.delete(e.pointerId)
    }
    const onBlur = () => activePointers.current.clear()
    window.addEventListener('pointerup', onPtrUp)
    window.addEventListener('pointercancel', onPtrUp)
    window.addEventListener('blur', onBlur)

    const onVisibility = () => {
      audio.setBackground(document.hidden)
      if (document.hidden) stopHaptic()
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      playback.reset()
      last = performance.now()
      schedule()
    }
    document.addEventListener('visibilitychange', onVisibility)
    schedule()
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
      window.removeEventListener('pointerup', onPtrUp)
      window.removeEventListener('pointercancel', onPtrUp)
      window.removeEventListener('blur', onBlur)
      audio.close()
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      if (survivalTimerRef.current) window.clearTimeout(survivalTimerRef.current)
    }
  }, [])

  const m = marketRef.current
  const isServerMode = connState !== 'offline'
  const missionState = useMemo(
    () => missionView(isServerMode, serverMissions, offlineMissions),
    [isServerMode, serverMissions, offlineMissions]
  )
  const orderDisabledReason = connState === 'reconnecting' ? '연결 복구 중...' : null
  const activeDisplayMark = (coinId: string): number => {
    const coin = COIN_BY_ID[coinId]
    const rm = m.rooms[coinId]
    if (!coin || !rm) return 0
    if (rm.status === 'delisted') return rm.settlement?.lastTradingPrice ?? coin.basePrice * rm.mult
    if (coinId === selectedCoinId && wsMode === 'live') {
      const sample = playback.sample(rm, performance.now())
      if (sample) return sample.price
    }
    return coin.basePrice * rm.mult
  }
  const serverEquitySummary =
    isServerMode && serverWallet
      ? calcServerTotalEquity(serverWallet, serverPositions, activeDisplayMark)
      : null
  const equity = serverEquitySummary ? serverEquitySummary.totalEquity : calcTotalEquity(m)
  const marketBalance: MarketBalanceInput =
    isServerMode && serverWallet && serverEquitySummary
      ? {
          cashBeans: serverWallet.cashBeans,
          activeMarginBeans: serverPositions.reduce((sum, p) => sum + p.marginBeans, 0),
          openPositionCount: serverPositions.length,
          unrealizedPnl: serverEquitySummary.unrealizedPnl,
          winCount: serverWallet.winCount,
          lossCount: serverWallet.lossCount
        }
      : (() => {
          const openEntries = Object.entries(m.player.positions)
          let activeMarginBeans = 0
          let openPositionCount = 0
          let unrealizedPnl = 0
          for (const [coinId, pos] of openEntries) {
            if (!pos) continue
            openPositionCount += 1
            activeMarginBeans += pos.stake
            const rm = m.rooms[coinId]
            if (rm) {
              unrealizedPnl += calcPositionValue(pos, rm.mult) - pos.stake
            }
          }
          return {
            cashBeans: m.player.cash,
            activeMarginBeans,
            openPositionCount,
            unrealizedPnl,
            winCount: m.player.wins,
            lossCount: m.player.losses
          }
        })()
  const isServerBankrupt =
    isServerMode && !!serverWallet && serverPositions.length === 0 && serverWallet.cashBeans < 10_000
  const isOfflineBankrupt = !isServerMode && isBankrupt(m)
  const isBankruptNow = isServerMode ? isServerBankrupt : isOfflineBankrupt

  useEffect(() => {
    if (!isBankruptNow && rescueOpen) {
      rescueActiveRef.current = false
      setRescueOpen(false)
    }
  }, [isBankruptNow, rescueOpen])

  const refreshEmergencyRescueStatus = useCallback(() => {
    if (!hasConnectedServerRef.current || connStateRef.current !== 'live') return
    void fetchEmergencyRescueStatus()
      .then(status => {
        emergencyRescueRef.current = status
        setEmergencyRescue(status)
        if (status.freeRemaining === 0 && status.nextAvailableAt != null) {
          setServerRescueCooldownLeft(Math.max(0, status.nextAvailableAt - (Date.now() + serverOffsetMsRef.current)) / 1000)
        } else {
          setServerRescueCooldownLeft(0)
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (isServerBankrupt && connState === 'live') {
      refreshEmergencyRescueStatus()
    }
  }, [isServerBankrupt, connState, refreshEmergencyRescueStatus])

  const openRescueModal = () => {
    liquidationNoticeRef.current = null
    setLiquidationNotice(null)
    setLiquidationDetail(null)
    if (isServerMode) {
      refreshEmergencyRescueStatus()
    } else {
      rescueActiveRef.current = true
      rescueStartRef.current = performance.now()
      rescueTapsRef.current = 0
      setRescueTaps(0)
      setRescueLeft(RESCUE_DURATION_SEC)
    }
    setRescueOpen(true)
  }

  const closeRescueModal = () => {
    rescueActiveRef.current = false
    setRescueOpen(false)
  }

  const handleEnter = (coinId: string, side: TradeSide, exactStake: number) => {
    audioRef.current.unlock()
    if (hasConnectedServerRef.current) {
      if (connStateRef.current !== 'live') {
        showToast('연결 복구 중입니다. 잠시 후 다시 시도해 주세요.')
        return
      }
      if (orderPendingRef.current) return
      const room = m.rooms[coinId]
      if (!room || room.status !== 'active' || room.phase !== 'flying') {
        showToast('상장 카운트다운 종료 후 진입할 수 있습니다.')
        return
      }
      const actionKey = `open:${coinId}`
      const idemKey = idempotencyRef.current.getOrCreate(actionKey, `${side}:${leverage}:${exactStake}`)
      orderPendingRef.current = true
      setOrderPending(true)
      void openOrder({
        coinId,
        side,
        leverage,
        marginBeans: exactStake,
        idempotencyKey: idemKey,
        season: room.roundNum
      })
        .then(res => {
          idempotencyRef.current.clear(actionKey)
          handlersRef.current.applyServerPortfolio(res.wallet, res.positions, { receipt: res.receipt })
          handlersRef.current.handleServerFeedback(res, true)
          setEntrySheetOpen(false)
          setTick(v => v + 1)
        })
        .catch(err => {
          if (!idempotencyRef.current.isRetryableError(err)) {
            idempotencyRef.current.clear(actionKey)
          }
          showToast(
            err instanceof ApiError ? err.message : '네트워크 오류로 주문에 실패했어요. 다시 시도해 주세요.'
          )
        })
        .finally(() => {
          orderPendingRef.current = false
          setOrderPending(false)
        })
      return
    }

    const ev = enterPosition(m, coinId, side, 1, leverage, exactStake)
    if (!ev) {
      showToast(`보유 ${CURRENCY_UNIT}이 부족하거나 반대 포지션 보유 중입니다`)
      return
    }
    audioRef.current.order(side)
    triggerHaptic('order', mutedRef.current)
    setEntrySheetOpen(false)
    showToast(`${side === 'long' ? '롱' : '공매도'} ${leverage}배 진입 완료`)
    setTick(v => v + 1)
  }

  const handleScaleIn = (coinId: string, side: TradeSide, addRatio: number) => {
    audioRef.current.unlock()
    if (hasConnectedServerRef.current) {
      if (connStateRef.current !== 'live') {
        showToast('연결 복구 중입니다. 잠시 후 다시 시도해 주세요.')
        return
      }
      if (orderPendingRef.current) return
      const room = m.rooms[coinId]
      const wallet = serverWalletRef.current
      const srvPos = serverPositionsRef.current.find(p => p.coinId === coinId)
      if (!room || room.status !== 'active' || room.phase !== 'flying' || !wallet || !srvPos) return
      const marginBeans = addRatio >= 1 ? wallet.cashBeans : Math.max(1, Math.floor(wallet.cashBeans * addRatio))
      if (marginBeans < 1 || marginBeans > wallet.cashBeans) {
        showToast(`보유 ${CURRENCY_UNIT}이 부족합니다`)
        return
      }
      const actionKey = `add:${coinId}`
      const idemKey = idempotencyRef.current.getOrCreate(actionKey, `${srvPos.side}:${srvPos.leverage}:${marginBeans}`)
      orderPendingRef.current = true
      setOrderPending(true)
      void openOrder({
        coinId,
        side: srvPos.side,
        leverage: srvPos.leverage,
        marginBeans,
        idempotencyKey: idemKey,
        season: room.roundNum
      })
        .then(res => {
          idempotencyRef.current.clear(actionKey)
          handlersRef.current.applyServerPortfolio(res.wallet, res.positions, { receipt: res.receipt })
          handlersRef.current.handleServerFeedback(res, true)
          setTick(v => v + 1)
        })
        .catch(err => {
          if (!idempotencyRef.current.isRetryableError(err)) {
            idempotencyRef.current.clear(actionKey)
          }
          showToast(
            err instanceof ApiError ? err.message : '네트워크 오류로 추가 진입에 실패했어요. 다시 시도해 주세요.'
          )
        })
        .finally(() => {
          orderPendingRef.current = false
          setOrderPending(false)
        })
      return
    }

    const coin = COIN_BY_ID[coinId]
    const room = m.rooms[coinId]
    const prevPos = m.player.positions[coinId]
    if (!coin || !room || !prevPos) return
    const prevAvg = prevPos.avgEntryPrice
    const curPrice = getRoomQuotePrice(room, coin.basePrice)
    const ev = enterPosition(m, coinId, side, addRatio)
    if (!ev) {
      showToast(`보유 ${CURRENCY_UNIT}이 부족합니다`)
      return
    }
    const nextPos = m.player.positions[coinId]
    audioRef.current.order(side)
    triggerHaptic('order', mutedRef.current)
    applyMissionResult(recordScaleIn(syncMissionDay()))
    if (nextPos) {
      const isAvgDown = side === 'long' ? curPrice < prevAvg : curPrice > prevAvg
      const tag = isAvgDown ? '물타기' : '불타기'
      const liqNote =
        nextPos.liquidationPrice != null ? ` · 청산 ${formatPriceBean(nextPos.liquidationPrice)}` : ''
      showToast(`${tag} 완료 · 평단 ${formatPriceBean(prevAvg)} → ${formatPriceBean(nextPos.avgEntryPrice)}${liqNote}`)
    }
    setTick(v => v + 1)
  }

  const handleExit = (coinId: string, fraction: 0.5 | 1) => {
    audioRef.current.unlock()
    if (hasConnectedServerRef.current) {
      if (connStateRef.current !== 'live') {
        showToast('연결 복구 중입니다. 잠시 후 다시 시도해 주세요.')
        return
      }
      if (orderPendingRef.current) return
      const room = m.rooms[coinId]
      const srvPos = serverPositionsRef.current.find(p => p.coinId === coinId)
      if (!room || room.status !== 'active' || !srvPos) return
      const mode: 'half' | 'all' = fraction < 1 ? 'half' : 'all'
      const actionKey = `close:${coinId}`
      const idemKey = idempotencyRef.current.getOrCreate(actionKey, `${mode}:${srvPos.id}:${srvPos.marginBeans}`)
      orderPendingRef.current = true
      setOrderPending(true)
      void closeOrder({
        coinId,
        mode,
        idempotencyKey: idemKey,
        season: room.roundNum
      })
        .then(res => {
          idempotencyRef.current.clear(actionKey)
          handlersRef.current.applyServerPortfolio(res.wallet, res.positions, { receipt: res.receipt })
          handlersRef.current.handleServerFeedback(res, true)
          if (mode === 'all') setManageSheetOpen(false)
          setTick(v => v + 1)
        })
        .catch(err => {
          if (!idempotencyRef.current.isRetryableError(err)) {
            idempotencyRef.current.clear(actionKey)
          }
          showToast(
            err instanceof ApiError ? err.message : '네트워크 오류로 청산에 실패했어요. 다시 시도해 주세요.'
          )
        })
        .finally(() => {
          orderPendingRef.current = false
          setOrderPending(false)
        })
      return
    }

    const ev = exitPosition(m, coinId, fraction)
    playEvent(ev, coinId)
    if (ev) {
      if (ev.kind === 'bigProfit') triggerHaptic('bigProfit', mutedRef.current)
      else if (ev.kind === 'profit') triggerHaptic('profit', mutedRef.current)
      else if (ev.kind === 'loss') triggerHaptic('loss', mutedRef.current)
      else if (ev.kind === 'betrayal') triggerHaptic('alert', mutedRef.current)
    }
    syncMissionsFromTradeLog()
    if (fraction >= 1) setManageSheetOpen(false)
    syncScoreNow()
    setTick(v => v + 1)
  }

  const openOrderSheet = () => {
    if (!selectedCoinId) return
    const pos = m.player.positions[selectedCoinId]
    if (!pos) {
      showToast('포지션 진입 후 자동 청산 예약(TP/SL)을 설정할 수 있습니다.')
      return
    }
    setManageSheetOpen(false)
    setOrderSheetOpen(true)
  }

  const handleSaveOrders = async (tpInput: string, slInput: string): Promise<boolean> => {
    if (!selectedCoinId) return false
    const tpParsed = parseOrderInput(tpInput)
    const slParsed = parseOrderInput(slInput)
    if (tpParsed === 'invalid' || slParsed === 'invalid') {
      showToast(`예약가는 0${CURRENCY_UNIT}보다 큰 숫자로 입력해 주세요.`)
      return false
    }

    if (hasConnectedServerRef.current) {
      if (connStateRef.current !== 'live') {
        showToast('연결 복구 중입니다. 잠시 후 다시 시도해 주세요.')
        return false
      }
      if (orderPendingRef.current) return false
      orderPendingRef.current = true
      setOrderPending(true)
      try {
        const res = await updatePositionTpSl(selectedCoinId, {
          tpPrice: tpParsed,
          slPrice: slParsed
        })
        handlersRef.current.applyServerPortfolio(res.wallet, res.positions, { receipt: res.receipt })
        handlersRef.current.handleServerFeedback(res, true)
        setOrderSheetOpen(false)
        setTick(v => v + 1)
        return true
      } catch (err) {
        showToast(
          err instanceof ApiError ? err.message : '예약 저장 중 오류가 발생했어요. 다시 시도해 주세요.'
        )
        return false
      } finally {
        orderPendingRef.current = false
        setOrderPending(false)
      }
    }

    const res = setPositionOrders(m, selectedCoinId, {
      takeProfitPrice: tpParsed,
      stopLossPrice: slParsed
    })
    if (!res.ok) {
      showToast(res.error)
      return false
    }
    triggerHaptic('tap', mutedRef.current)
    if (slParsed !== null) applyMissionResult(recordSlSet(syncMissionDay()))
    setOrderSheetOpen(false)
    if (tpParsed === null && slParsed === null) {
      showToast('자동 청산 예약이 모두 해제되었습니다.')
    } else {
      showToast('자동 청산 예약 (TP/SL)이 저장되었습니다.')
    }
    setTick(v => v + 1)
    return true
  }

  const handleClaimMission = async (id: MissionId) => {
    if (hasConnectedServerRef.current) {
      const mission = serverMissions?.missions.find(m => m.id === id)
      if (!mission?.completed || mission.claimed || claimingMissionRef.current) return
      if (missionsExpired(resetAt, Date.now() + serverOffsetMsRef.current)) {
        void refreshMissions()
        return
      }
      claimingMissionRef.current = id
      setClaimingMissionId(id)
      try {
        const res = await claimServerMission(id)
        handlersRef.current.applyServerPortfolio(res.wallet, serverPositionsRef.current)
        setServerMissions(prev => applyMissionClaim(prev, res))
        if (res.dayKey !== serverMissions?.dayKey) void refreshMissions(true)
        const toast = missionClaimToast(res)
        if (toast) showToast(toast)
      } catch (err) {
        showToast(err instanceof ApiError ? missionErrorMessage(err.status, err.message) : missionErrorMessage())
        if (err instanceof ApiError && err.status === 400) void refreshMissions(true)
      } finally {
        claimingMissionRef.current = null
        setClaimingMissionId(null)
      }
      return
    }
    const res = claimMissionReward(syncMissionDay(), id)
    if (!res.ok) return
    missionStateRef.current = res.state
    setOfflineMissions(res.state)
    saveStorage(MISSIONS_KEY, JSON.stringify(res.state))
    m.player.cash += res.reward
    audioRef.current.unlock()
    audioRef.current.profit(true)
    triggerHaptic('profit', mutedRef.current)
    showToast(`미션 보상 +${formatBean(res.reward)} 지급!`)
    syncScoreNow()
    setTick(v => v + 1)
  }

  const handleClearAllOrders = async (): Promise<boolean> => {
    if (!selectedCoinId) return false
    if (hasConnectedServerRef.current) {
      if (connStateRef.current !== 'live') {
        showToast('연결 복구 중입니다. 잠시 후 다시 시도해 주세요.')
        return false
      }
      if (orderPendingRef.current) return false
      orderPendingRef.current = true
      setOrderPending(true)
      try {
        const res = await updatePositionTpSl(selectedCoinId, { tpPrice: null, slPrice: null })
        handlersRef.current.applyServerPortfolio(res.wallet, res.positions, { receipt: res.receipt })
        setOrderSheetOpen(false)
        showToast('자동 청산 예약을 모두 해제했습니다.')
        setTick(v => v + 1)
        return true
      } catch (err) {
        showToast(
          err instanceof ApiError ? err.message : '예약 해제 중 오류가 발생했어요.'
        )
        return false
      } finally {
        orderPendingRef.current = false
        setOrderPending(false)
      }
    }

    const res = setPositionOrders(m, selectedCoinId, {
      takeProfitPrice: null,
      stopLossPrice: null
    })
    if (!res.ok) {
      showToast(res.error)
      return false
    }
    setOrderSheetOpen(false)
    showToast('자동 청산 예약을 모두 해제했습니다.')
    setTick(v => v + 1)
    return true
  }

  const handleServerRescue = () => {
    if (!hasConnectedServerRef.current) return
    if (connStateRef.current !== 'live') {
      showToast('연결 복구 중입니다. 잠시 후 다시 시도해 주세요.')
      return
    }
    if (rescuePendingRef.current || serverRescueCooldownLeft > 0) return
    audioRef.current.unlock()
    const wallet = serverWalletRef.current
    const actionKey = 'rescue'
    const idemKey = idempotencyRef.current.getOrCreate(actionKey, `emergency-rescue:${wallet?.rescueCount ?? 0}`)
    rescuePendingRef.current = true
    setRescuePending(true)
    void requestEmergencyRescue(idemKey)
      .then(res => {
        idempotencyRef.current.clear(actionKey)
        emergencyRescueRef.current = res.rescue
        setEmergencyRescue(res.rescue)
        setServerRescueCooldownLeft(res.rescue.cooldownRemainingMs / 1000)
        handlersRef.current.applyServerPortfolio(res.wallet, res.positions, { receipt: res.receipt })
        handlersRef.current.handleServerFeedback(res, true)
        setRescueOpen(false)
        setTick(v => v + 1)
      })
      .catch(err => {
        if (!idempotencyRef.current.isRetryableError(err)) {
          idempotencyRef.current.clear(actionKey)
        }
        refreshEmergencyRescueStatus()
        showToast(
          err instanceof ApiError ? err.message : '네트워크 오류로 무료 콩 충전에 실패했어요.'
        )
      })
      .finally(() => {
        rescuePendingRef.current = false
        setRescuePending(false)
      })
  }

  const handleRescueTap = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    if (!rescueActiveRef.current) return
    if (activePointers.current.has(e.pointerId)) return
    activePointers.current.add(e.pointerId)
    audioRef.current.unlock()
    audioRef.current.rescueTap()
    triggerHaptic('tap', mutedRef.current)
    rescueTapsRef.current += 1
    setRescueTaps(rescueTapsRef.current)
  }

  const handleSendFreeChat = (
    coinId: string,
    rawText: string,
    side: TradeSide | undefined,
    attachPosition = false
  ): boolean => {
    const trimmed = rawText.trim()
    if (!trimmed) {
      showToast('메시지를 입력해 주세요.')
      return false
    }
    if (trimmed.length > 80) {
      showToast('메시지는 최대 80자까지 입력할 수 있어요.')
      return false
    }
    const safeSide = isPlayerChatSide(side) ? side : undefined
    const client = socketRef.current
    if (wsConnectedRef.current && client && client.readyState() === WebSocket.OPEN) {
      const sent = client.sendChat(coinId, trimmed, safeSide, undefined, attachPosition)
      if (!sent) {
        showToast('연결 상태를 확인한 뒤 다시 시도해 주세요.')
        return false
      }
      audioRef.current.unlock()
      audioRef.current.shill(false)
      return true
    }

    // Local fallback when backend WebSocket is offline
    const nowMs = Date.now()
    if (nowMs - lastLocalChatAtRef.current < 2200) {
      showToast('잠시 후 다시 메시지를 보낼 수 있어요.')
      return false
    }
    lastLocalChatAtRef.current = nowMs
    const room = m.rooms[coinId]
    const coinDef = COIN_BY_ID[coinId]
    const localCard = attachPosition && room && coinDef
      ? getAttachablePositionSummary({
          coinId,
          season: room.roundNum,
          basePrice: coinDef.basePrice,
          livePrice: getRoomQuotePrice(room, coinDef.basePrice),
          openPos: m.player.positions[coinId],
          isServerMode: false,
          serverRecentTrades: [],
          localTradeLog: m.player.tradeLog,
          nowMs
        })
      : null
    const localMsg: ChatMessageDto = {
      id: `local-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      coinId,
      season: room?.roundNum ?? 1,
      senderId: myPublicIdRef.current || 'local-self',
      senderNickname: m.player.nickname,
      senderSide: safeSide,
      badgeId: badgeProfile.equippedBadge,
      holdingSide: safeSide ?? null,
      positionCard: localCard,
      likeCount: 0,
      liked: false,
      text: trimmed,
      createdAt: nowMs
    }
    setRoomChatsByCoin(prev => ({
      ...prev,
      [coinId]: appendUniqueChat(prev[coinId] ?? [], localMsg, 50)
    }))
    audioRef.current.unlock()
    audioRef.current.shill(false)
    return true
  }

  const handleToggleChatLike = (coinId: string, messageId: string) => {
    if (likeBusyRef.current.has(messageId)) return
    let snapshot: ChatMessageDto | null = null
    setRoomChatsByCoin(prev => {
      const list = prev[coinId]
      if (!list) return prev
      const res = toggleOptimisticChatLike(list, messageId)
      snapshot = res.previous
      if (res.next === list) return prev
      return { ...prev, [coinId]: res.next }
    })
    if (!hasConnectedServerRef.current || !snapshot) return
    const fallback = snapshot as ChatMessageDto
    likeBusyRef.current.add(messageId)
    void toggleChatLike(messageId)
      .then(res => {
        setRoomChatsByCoin(prev => applyChatLikeToMap(prev, res))
      })
      .catch(err => {
        setRoomChatsByCoin(prev => {
          const list = prev[coinId]
          if (!list) return prev
          const idx = list.findIndex(item => item.id === messageId)
          if (idx < 0) return prev
          const next = list.slice()
          next[idx] = { ...next[idx], likeCount: fallback.likeCount ?? 0, liked: fallback.liked ?? false }
          return { ...prev, [coinId]: next }
        })
        showToast(err instanceof ApiError ? err.message : '공감 처리에 실패했어요.')
      })
      .finally(() => {
        likeBusyRef.current.delete(messageId)
      })
  }

  const openBadges = () => {
    if (hasConnectedServerRef.current) void refreshChatBadges()
    setPanel('badges')
  }

  const handleEquipBadge = async (badgeId: BadgeId | null) => {
    if (!hasConnectedServerRef.current) {
      setBadgeProfile(prev => {
        if (badgeId !== null && !prev.unlockedBadges.includes(badgeId)) return prev
        return { ...prev, equippedBadge: badgeId }
      })
      showToast('실시간 서버 연결 시 뱃지 장착이 계정에 저장돼요.')
      setPanel(null)
      return
    }
    setBadgeBusy(true)
    try {
      const next = await equipChatBadge(badgeId)
      setBadgeProfile(next)
      const label = getChatBadgeDef(next.equippedBadge)?.label
      showToast(label ? `${label} 뱃지를 장착했어요.` : '뱃지 장착을 해제했어요.')
      setPanel(null)
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : '뱃지 장착에 실패했어요.')
    } finally {
      setBadgeBusy(false)
    }
  }

  const handleOpenBlockList = () => {
    setBlockListOpen(true)
    if (wsMode !== 'live') return
    setBlocksLoading(true)
    void fetchBlocks()
      .then(res => {
        setBlockedUsers(res.blocks)
        const next = new Set(res.blocks.map(b => b.publicId))
        blockedIdsRef.current = next
        setBlockedIds(next)
      })
      .catch(() => {
        showToast('차단 목록을 불러오지 못했어요.')
      })
      .finally(() => setBlocksLoading(false))
  }

  const handleReportChat = (msg: ChatMessageDto, reason: ReportReason) => {
    if (wsMode !== 'live') {
      setReportedIds(prev => new Set(prev).add(msg.id))
      setChatActionTarget(null)
      showToast('로컬 모드: 내 화면에서 메시지가 가려졌습니다.')
      return
    }
    setChatActionBusy(true)
    void reportMessage(msg.id, reason)
      .then(() => {
        setReportedIds(prev => new Set(prev).add(msg.id))
        setChatActionTarget(null)
        showToast('신고가 접수되었습니다.')
      })
      .catch(err => {
        if (err instanceof ApiError && err.status === 409) {
          setReportedIds(prev => new Set(prev).add(msg.id))
          setChatActionTarget(null)
          showToast('이미 신고한 메시지입니다.')
        } else {
          showToast('신고 접수에 실패했어요. 잠시 후 다시 시도해 주세요.')
        }
      })
      .finally(() => setChatActionBusy(false))
  }

  const handleBlockUser = (msg: ChatMessageDto) => {
    const applyLocalBlock = () => {
      const nextIds = new Set(blockedIdsRef.current)
      nextIds.add(msg.senderId)
      blockedIdsRef.current = nextIds
      setBlockedIds(nextIds)
      setBlockedUsers(prev =>
        prev.some(u => u.publicId === msg.senderId)
          ? prev
          : [{ publicId: msg.senderId, nickname: msg.senderNickname }, ...prev]
      )
      setRoomChatsByCoin(prev => {
        const next: Record<string, ChatMessageDto[]> = {}
        for (const [cid, list] of Object.entries(prev)) {
          next[cid] = list.filter(c => c.senderId !== msg.senderId)
        }
        return next
      })
      setChatActionTarget(null)
      showToast('차단되었습니다. 차단 관리에서 해제할 수 있습니다.')
    }

    if (wsMode !== 'live') {
      applyLocalBlock()
      return
    }

    setChatActionBusy(true)
    void blockUser(msg.senderId)
      .then(applyLocalBlock)
      .catch(() => {
        showToast('차단 처리에 실패했어요. 잠시 후 다시 시도해 주세요.')
      })
      .finally(() => setChatActionBusy(false))
  }

  const handleUnblockUser = (publicId: string) => {
    setUnblockBusyId(publicId)
    void unblockUser(publicId)
      .then(() => {
        const nextIds = new Set(blockedIdsRef.current)
        nextIds.delete(publicId)
        blockedIdsRef.current = nextIds
        setBlockedIds(nextIds)
        setBlockedUsers(prev => prev.filter(u => u.publicId !== publicId))
        const cur = selectedCoinRef.current
        if (cur) {
          void fetchRoomChat(cur)
            .then(res => {
              const visible = filterVisibleChats(res.messages, blockedIdsRef.current)
              setRoomChatsByCoin(prev => ({ ...prev, [cur]: visible }))
            })
            .catch(() => {})
        }
        showToast('차단이 해제되었습니다.')
      })
      .catch(() => {
        showToast('차단 해제에 실패했어요.')
      })
      .finally(() => setUnblockBusyId(null))
  }

  const handleSaveNick = (e: React.FormEvent) => {
    e.preventDefault()
    const cleaned = sanitizeNickname(nickname, '익명개미')
    if (hasConnectedServerRef.current) {
      void updateProfile(cleaned)
        .then(acc => {
          const saved = sanitizeNickname(acc.nickname, '익명개미')
          setNickname(saved)
          m.player.nickname = saved
          saveStorage(NICK_KEY, saved)
          setNickSaved(true)
          showToast(`닉네임 "${saved}" 저장 완료`)
        })
        .catch(err => {
          showToast(err instanceof ApiError ? err.message : '닉네임 저장에 실패했어요.')
        })
      return
    }
    setNickname(cleaned)
    m.player.nickname = cleaned
    saveStorage(NICK_KEY, cleaned)
    setNickSaved(true)
    syncScoreNow(cleaned)
    showToast(`닉네임 "${cleaned}" 저장 완료`)
  }

  const handleResetAccount = () => {
    if (hasConnectedServerRef.current) {
      showToast('실시간 모드에서는 계좌를 초기화할 수 없어요.')
      return
    }
    const nick = sanitizeNickname(nickname, '익명개미')
    marketRef.current = createMarket(nick, Math.random, 'ultra-only')
    seenNotifIdsRef.current.clear()
    seenLiqIdsRef.current.clear()
    seenTradeLogIdsRef.current.clear()
    dailyPnl.current.clear()
    moveLog.current = new MoveLog()
    seenDelistKeysRef.current.clear()
    clearSurvivalBanner()
    lastHeroPriceRef.current = null
    closeAllSheets()
    setSelectedCoinId(null)
    setRoomTab('chart')
    setTab('market')
    setMarketSubTab('active')
    showToast(`시드 ${formatCompactBean(INITIAL_SEED)}으로 초기화 완료`)
    setTick(v => v + 1)
  }

  const selectedCoin = selectedCoinId ? COIN_BY_ID[selectedCoinId] : null
  const selectedRoom = selectedCoinId ? m.rooms[selectedCoinId] : null
  const selectedPos = selectedCoinId ? m.player.positions[selectedCoinId] : undefined
  const chartChats = selectedCoinId && roomTab === 'chart' ? roomChatsByCoin[selectedCoinId] : undefined
  const latestChat = useMemo(() => {
    if (!chartChats) return
    for (let i = chartChats.length - 1; i >= 0; i--) {
      if (!blockedIds.has(chartChats[i].senderId)) return chartChats[i]
    }
  }, [chartChats, blockedIds])
  const isSelectedDelisted = !!selectedRoom && selectedRoom.status === 'delisted'
  const displayedPrice = selectedRoom && wsMode === 'live'
    ? playback.sample(selectedRoom, performance.now())?.price : undefined
  const talkAttachCandidate = selectedCoin && selectedRoom && roomTab === 'talk'
    ? getAttachablePositionSummary({
        coinId: selectedCoin.id,
        season: selectedRoom.roundNum,
        basePrice: selectedCoin.basePrice,
        livePrice: displayedPrice ?? getRoomQuotePrice(selectedRoom, selectedCoin.basePrice),
        openPos: selectedPos,
        isServerMode,
        serverRecentTrades,
        localTradeLog: m.player.tradeLog,
        nowMs: Date.now() + serverOffsetMs
      })
    : null

  const closeGuide = () => {
    setGuide(null)
    setPanel(null)
    setMissionSheetOpen(false)
    setEntrySheetOpen(false)
    setManageSheetOpen(false)
  }

  const back = useRef<() => boolean>(() => false)
  back.current = () => {
    if (guide) closeGuide()
    else if (rescueOpen && isBankruptNow) closeRescueModal()
    else if (liquidationDetail) setLiquidationDetail(null)
    else if (blockListOpen) setBlockListOpen(false)
    else if (chatActionTarget) setChatActionTarget(null)
    else if (panel) setPanel(null)
    else if (missionSheetOpen) setMissionSheetOpen(false)
    else if (switcherSheetOpen) setSwitcherSheetOpen(false)
    else if (orderSheetOpen) setOrderSheetOpen(false)
    else if (manageSheetOpen) setManageSheetOpen(false)
    else if (entrySheetOpen) setEntrySheetOpen(false)
    else if (settingsOpen) setSettingsOpen(false)
    else if (liquidationNotice) {
      liquidationNoticeRef.current = null
      setLiquidationNotice(null)
    } else if (selectedCoinId) {
      clearSurvivalBanner()
      lastHeroPriceRef.current = null
      setSelectedCoinId(null)
    } else if (tab !== 'home') setTab('home')
    else return false
    return true
  }
  useEffect(() => subscribeBack(() => back.current()), [])

  const openMissions = () => {
    setPanel(null)
    if (hasConnectedServerRef.current) void refreshMissions()
    else if (missionStateRef.current) syncMissionDay()
    setMissionSheetOpen(true)
  }
  const trade = (id?: MissionId) => {
    const holding = marketBalance.openPositionCount && (id === 'scale_in' || id === 'sl_set')
    setSort(holding ? 'holding' : id === 'delist_survive' ? 'risk' : 'all')
    setMarketSubTab('active')
    setTab('market')
    if (id) showToast(missionState?.missions.find(m => m.id === id)?.desc ?? '종목을 선택해 주세요')
  }

  const league = useLeague(connState === 'live', selectedCoin ? 'room' : tab, serverOffsetMs, showToast)
  const openDuel = () => setPanel('duel')
  const openRank = (scope: number) => {
    setPanel(null)
    league.select(scope)
    setTab('ranking')
  }
  const leagueLinks = { league, openDuel, rank: openRank }

  const visitGuidePage = (page: GuidePage) => {
    closeAllSheets()
    if (page === 'chart' || page === 'position' || page === 'talk') {
      const stable = m.activeCoins.filter(c => !c.delistable && m.rooms[c.id])
      const coin = stable.find(c => !m.player.positions[c.id]) ?? stable[0]
      if (!coin) return
      setTab('market')
      if (coin.id !== selectedCoinId) openRoom(coin.id)
      setRoomTab(page)
      return
    }
    setSelectedCoinId(null)
    if (page === 'ranking') league.select(1)
    if (page === 'market' || page === 'graveyard') {
      setSort('all')
      setMarketSubTab(page === 'graveyard' ? 'graveyard' : 'active')
      setTab('market')
    } else setTab(page)
  }

  const shellStyle = computeNavGlassVars(navGlassTransparency) as React.CSSProperties

  return (
    <div className="app-shell" data-copy-mode={DEFAULT_COPY_MODE} style={shellStyle}>
      {/* Unified Slim Top Header */}
      <header className="top-header">
        <div className="brand-group">
          {!isAit && selectedCoin && (
            <button
              type="button"
              className="icon-btn back-btn"
              aria-label="거래소로 돌아가기"
              onClick={() => {
                closeAllSheets()
                clearSurvivalBanner()
                lastHeroPriceRef.current = null
                setSelectedCoinId(null)
              }}
            >
              <BackChevronIcon size={17} />
            </button>
          )}
          {!isAit && <div className="brand">
            <span className="brand-logo">
              <AntLogoIcon size={20} />
            </span>
            <span>{COPY.brandName}</span>
          </div>}
          <span
            className={`conn-pill ${connState}`}
            title={
              connState === 'live'
                ? '실시간 공용 서버 연결됨'
                : connState === 'reconnecting'
                  ? '서버 연결 복구 중'
                  : '로컬 시뮬레이션 모드'
            }
          >
            <span className="conn-dot" aria-hidden="true" />
            {connState === 'live' ? 'LIVE' : connState === 'reconnecting' ? '복구 중' : '로컬'}
          </span>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className={`icon-btn settings-trigger${settingsOpen ? ' active' : ''}`}
            aria-label="환경설정"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(prev => !prev)}
          >
            <SettingsIcon size={16} />
          </button>
        </div>
      </header>

      {/* Settings Floating Popover (keeps bottom navbar visible for live preview) */}
      {settingsOpen && (
        <>
          <div className="settings-backdrop" onClick={() => setSettingsOpen(false)} />
          <div className="settings-popover" role="dialog" aria-label="환경설정">
            <div className="settings-head">
              <strong>환경설정</strong>
              <SheetCloseButton onClose={() => setSettingsOpen(false)} />
            </div>

            <div className="settings-row">
              <span className="settings-label">화면 테마</span>
              <div className="settings-seg" role="radiogroup" aria-label="화면 테마 선택">
                <button
                  type="button"
                  role="radio"
                  aria-checked={theme === 'dark'}
                  className={`settings-seg-btn${theme === 'dark' ? ' active' : ''}`}
                  onClick={() => setTheme('dark')}
                >
                  <ThemeIcon theme="light" size={13} />
                  다크
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={theme === 'light'}
                  className={`settings-seg-btn${theme === 'light' ? ' active' : ''}`}
                  onClick={() => setTheme('light')}
                >
                  <ThemeIcon theme="dark" size={13} />
                  라이트
                </button>
              </div>
            </div>

            <div className="settings-row">
              <span className="settings-label">효과음 · 진동</span>
              <button
                type="button"
                className={`settings-toggle-btn${!muted ? ' on' : ''}`}
                aria-pressed={!muted}
                onClick={() => {
                  const next = !muted
                  mutedRef.current = next
                  audioRef.current.setMuted(next)
                  if (next) stopHaptic()
                  if (!next) audioRef.current.unlock()
                  setMuted(next)
                }}
              >
                <SoundIcon muted={muted} size={14} />
                <span>{muted ? '음소거' : '켜짐'}</span>
              </button>
            </div>

            <div className="settings-speed-block">
              <div className="settings-speed-head">
                <span className="settings-label">현재가 갱신</span>
                <span className="settings-speed-desc">{SPEED_CONFIG[marketSpeed].desc}</span>
              </div>
              <div className="settings-seg three" role="radiogroup" aria-label="현재가 갱신 주기 선택">
                {(['calm', 'normal', 'fast'] as MarketSpeed[]).map(sp => (
                  <button
                    key={sp}
                    type="button"
                    role="radio"
                    aria-checked={marketSpeed === sp}
                    className={`settings-seg-btn${marketSpeed === sp ? ' active' : ''}`}
                    onClick={() => {
                      marketSpeedRef.current = sp
                      setMarketSpeed(sp)
                      saveStorage(SIM_SPEED_KEY, sp)
                    }}
                  >
                    {SPEED_CONFIG[sp].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-slider-block">
              <div className="settings-slider-head">
                <span className="settings-label">하단 바 투명도</span>
                <span className="settings-val tabular">{navGlassTransparency}%</span>
              </div>
              <input
                type="range"
                className="settings-range"
                min={0}
                max={100}
                step={5}
                value={navGlassTransparency}
                aria-label="하단 네비게이션 바 투명도"
                onChange={e => {
                  const next = Math.max(0, Math.min(100, Number(e.target.value)))
                  setNavGlassTransparency(next)
                  saveStorage(NAV_GLASS_KEY, String(next))
                }}
              />
              <div className="settings-slider-hints">
                <span>진하게</span>
                <span>투명하게</span>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Toast */}
      {toast && (
        <div className="app-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {liquidationNotice && (
        <div className="liq-float-wrap" aria-live="polite">
          {(() => {
            const { headline, subline } = formatLiquidationNoticeText(liquidationNotice)
            return (
              <div className="liq-popup-card" role="status">
                <span className="alert-badge tone-red">청산</span>
                <button
                  type="button"
                  className="liq-popup-body tabular"
                  onClick={() => {
                    const target = liquidationNotice
                    liquidationNoticeRef.current = null
                    setLiquidationNotice(null)
                    setLiquidationDetail(target)
                  }}
                >
                  <span className="liq-popup-headline">{headline}</span>
                  {subline && <span className="liq-popup-subline">{subline}</span>}
                </button>
                <div className="liq-popup-actions">
                  {isBankruptNow ? (
                    <button
                      type="button"
                      className="liq-rescue-btn"
                      onClick={openRescueModal}
                    >
                      무료 콩 받기
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="liq-detail-btn"
                      onClick={() => {
                        const target = liquidationNotice
                        liquidationNoticeRef.current = null
                        setLiquidationNotice(null)
                        setLiquidationDetail(target)
                      }}
                    >
                      상세
                    </button>
                  )}
                  <button
                    type="button"
                    className="liq-close-btn"
                    aria-label="청산 알림 닫기"
                    onClick={() => {
                      liquidationNoticeRef.current = null
                      setLiquidationNotice(null)
                    }}
                  >
                    <CloseIcon size={16} />
                  </button>
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {/* Active / Delisted Coin Room (4-tab matte game structure) */}
      <Suspense fallback={null}>
      {selectedCoin && selectedRoom ? (
        <div className="room-view">
          {/* Large Price Hero Header */}
          <div className="room-price-hero">
            <div className="hero-meta-row">
              <button
                type="button"
                className="hero-switcher-btn"
                aria-label="종목 빠른 전환"
                onClick={() => setSwitcherSheetOpen(true)}
              >
                <span className="hero-emoji">
                  <AssetBadge coin={selectedCoin} size={20} />
                </span>
                <strong className="hero-name">{selectedCoin.name}</strong>
                {selectedCoin.delistable && <span className="season-ver-badge tabular" aria-label={`시즌 ${selectedRoom.roundNum}`}>
                  {selectedRoom.roundNum}.0
                </span>}
                <span className="hero-ticker">{selectedCoin.ticker}</span>
                <ChevronDownIcon size={13} />
              </button>
              <span className={`hero-risk risk-${selectedCoin.risk}`}>{selectedCoin.riskLabel}</span>
              <button
                type="button"
                className={`hero-fav-btn${favorites.includes(selectedCoin.id) ? ' active' : ''}`}
                aria-label={favorites.includes(selectedCoin.id) ? '관심 종목 해제' : '관심 종목 등록'}
                onClick={() => toggleFavorite(selectedCoin.id)}
              >
                <StarIcon filled={favorites.includes(selectedCoin.id)} size={14} />
              </button>
            </div>
            {(() => {
              const livePrice = displayedPrice ?? getRoomQuotePrice(selectedRoom, selectedCoin.basePrice)
              const refPrice = getCoinRefPrice(m, selectedCoin.id, selectedCoin.basePrice)
              const refLabel = hasMarketDailyOpen(m, selectedCoin.id) ? '오전 9시 대비' : '기준가 대비'
              const diff = livePrice - refPrice
              const roomPct = calcRefChangePct(livePrice, refPrice)
              const colorClass = isSelectedDelisted
                ? 'muted'
                : roomPct >= 400
                  ? 'hot'
                  : roomPct >= 0
                    ? 'up'
                    : 'down'
              return (
                <>
                  <div className="hero-price-row">
                    <div ref={headerPriceRef} className={`hero-price tabular ${isSelectedDelisted ? 'delisted' : ''}`}>
                      {isSelectedDelisted ? '상장폐지' : formatPriceBean(livePrice)}
                    </div>
                    {selectedPos && !isSelectedDelisted && (
                      <button
                        type="button"
                        className={`hero-pos-chip ${selectedPos.side}${selectedPos.inDanger ? ' danger' : ''}`}
                        onClick={() => setRoomTab('position')}
                      >
                        {selectedPos.inDanger && <AlertTriangleIcon size={11} />}
                        {selectedPos.side === 'long' ? '롱' : '공매도'} {selectedPos.leverage}배
                      </button>
                    )}
                  </div>
                  <div ref={headerSubRef} className={`hero-diff tabular tone-${colorClass}`}>
                    {isSelectedDelisted
                      ? selectedRoom.settlement
                        ? `마지막 거래가 ${formatPriceBean(selectedRoom.settlement.lastTradingPrice)} · 최고가 ${formatPriceBean(selectedRoom.settlement.peakPrice)}`
                        : `최고가 ${formatPriceBean(selectedCoin.basePrice * selectedRoom.peakMult)} → 0${CURRENCY_UNIT}`
                      : selectedRoom.phase === 'countdown'
                        ? `상장 대기 ${Math.max(0, COUNTDOWN_SEC - selectedRoom.phaseElapsed).toFixed(1)}초 · 기준가 ${formatPriceBean(selectedCoin.basePrice)}`
                        : `${refLabel} ${formatSignedBean(diff)} (${formatSignedPercent(roomPct)})`}
                  </div>
                </>
              )
            })()}
          </div>

          {/* 4 Underline Tabs */}
          <nav className="room-tabs" role="tablist" aria-label="종목 상세 탭">
            <button
              type="button"
              role="tab"
              aria-selected={roomTab === 'chart'}
              className={`room-tab-btn${roomTab === 'chart' ? ' active' : ''}`}
              onClick={() => setRoomTab('chart')}
            >
              차트
            </button>
            <button
              type="button"
              role="tab"
              data-tour-id="position" data-tour-demo
              aria-selected={roomTab === 'position'}
              className={`room-tab-btn${roomTab === 'position' ? ' active' : ''}`}
              onClick={() => setRoomTab('position')}
            >
              내 포지션
              {selectedPos && <span className={`tab-dot ${selectedPos.side}`} />}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roomTab === 'info'}
              className={`room-tab-btn${roomTab === 'info' ? ' active' : ''}`}
              onClick={() => setRoomTab('info')}
            >
              종목정보
            </button>
            <button
              type="button"
              role="tab"
              data-tour-id="talk" data-tour-demo
              aria-selected={roomTab === 'talk'}
              className={`room-tab-btn${roomTab === 'talk' ? ' active' : ''}`}
              onClick={() => setRoomTab('talk')}
            >
              한줄톡
              <span className="tab-live-dot" />
            </button>
          </nav>

          {/* Compact Global Theme Event Strip (Room View) */}
          {m.activeEvent && (() => {
            const matched = m.activeEvent.theme === 'all' || m.activeEvent.theme === selectedCoin.theme
            const leftSec = Math.max(0, Math.ceil(m.activeEvent.endsAt - m.nowSec))
            return (
              <div className={`room-event-strip${matched ? ' matched' : ''}`}>
                <span className="room-event-text">
                  ⚡ {m.activeEvent.title} · {m.activeEvent.effectLabel}
                </span>
                <span className="room-event-timer tabular">{leftSec}s</span>
              </div>
            )
          })()}

          {survivalBanner && !isSelectedDelisted && (
            <div className="survival-banner tabular" role="status" aria-live="polite">
              {survivalBanner}
            </div>
          )}

          {/* Tab Panel Body */}
          <div className="room-body">
            {roomTab === 'chart' && (() => {
              return (
                <ChartTab
                  selectedRoom={selectedRoom}
                  selectedCoin={selectedCoin}
                  selectedPos={selectedPos}
                  isSelectedDelisted={isSelectedDelisted}
                  nowSec={m.nowSec}
                  timeframeSec={timeframeSec}
                  setTimeframeSec={setTimeframeSec}
                  theme={theme}
                  wsMode={wsMode}
                  playback={wsMode === 'live' ? playback : undefined}
                  latestChat={latestChat}
                  latestChatReported={latestChat ? reportedIds.has(latestChat.id) : false}
                  serverOffsetMs={serverOffsetMs}
                  onShowTalk={() => setRoomTab('talk')}
                />
              )
            })()}

            {roomTab === 'position' && (
              <PositionTab
                m={m}
                selectedCoin={selectedCoin}
                selectedRoom={selectedRoom}
                displayedPrice={displayedPrice}
                selectedPos={selectedPos}
                isSelectedDelisted={isSelectedDelisted}
                isServerMode={isServerMode}
                serverRecentTrades={serverRecentTrades}
                orderDisabled={orderPending || connState === 'reconnecting'}
                orderFilter={orderFilter}
                setOrderFilter={setOrderFilter}
                posDetailsOpen={posDetailsOpen}
                setPosDetailsOpen={setPosDetailsOpen}
                handleScaleIn={handleScaleIn}
                openOrderSheet={openOrderSheet}
              />
            )}

            {roomTab === 'info' && (
              <InfoTab
                selectedRoom={selectedRoom}
                selectedCoin={selectedCoin}
                isSelectedDelisted={isSelectedDelisted}
                refPrice={getCoinRefPrice(m, selectedCoin.id, selectedCoin.basePrice)}
                hasDailyOpen={hasMarketDailyOpen(m, selectedCoin.id)}
              />
            )}

            {roomTab === 'talk' && (
              <TalkTab
                selectedCoin={selectedCoin}
                selectedRoom={selectedRoom}
                selectedPos={selectedPos}
                isSelectedDelisted={isSelectedDelisted}
                talkFilter={talkFilter}
                setTalkFilter={setTalkFilter}
                roomChats={roomChatsByCoin[selectedCoin.id] ?? []}
                myPublicId={myPublicId}
                wsMode={wsMode}
                blockedIds={blockedIds}
                reportedIds={reportedIds}
                blockedCount={blockedIds.size}
                nowSec={m.nowSec}
                serverOffsetMs={serverOffsetMs}
                attachCandidate={talkAttachCandidate}
                equippedBadge={badgeProfile.equippedBadge}
                onSendChat={handleSendFreeChat}
                onToggleLike={handleToggleChatLike}
                onOpenBadgeSheet={openBadges}
                onOpenChatAction={msg => setChatActionTarget(msg)}
                onOpenBlockList={handleOpenBlockList}
                nickname={m.player.nickname}
              />
            )}
          </div>

          {/* Bottom Fixed CTA Bar */}
          {roomTab !== 'talk' && (
          <div className="room-cta-bar">
            {isSelectedDelisted ? (
              (() => {
                const leftSec = Math.max(0, Math.ceil((selectedRoom.relistAt ?? m.nowSec) - m.nowSec))
                return (
                  <div className="cta-row">
                    <button type="button" className="cta-disabled-btn tabular" disabled>
                      정지 · {leftSec}초
                    </button>
                    <button
                      type="button"
                      className="cta-secondary-btn"
                      onClick={() => {
                        closeAllSheets()
                        setSelectedCoinId(null)
                      }}
                    >
                      다른 종목 보기
                    </button>
                  </div>
                )
              })()
            ) : selectedPos ? (
              (() => {
                const hasOrder = selectedPos.takeProfitPrice != null || selectedPos.stopLossPrice != null
                const liveVal = calcPositionValue(selectedPos, displayedPrice == null ? selectedRoom.mult : displayedPrice / selectedCoin.basePrice)
                const livePnl = liveVal - selectedPos.stake
                const roundedPnl = Math.round(livePnl)
                const pnlText = formatSignedBean(livePnl)
                const pnlTone = roundedPnl > 0 ? 'up' : roundedPnl < 0 ? 'down' : 'flat'
                return (
                  <div className="cta-row holding">
                    <button
                      type="button"
                      className="cta-manage-btn" data-tour-id="entry" data-tour-demo
                      disabled={orderPending || connState === 'reconnecting'}
                      onClick={() => setManageSheetOpen(true)}
                    >
                      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor"
                        strokeWidth="1.65" strokeLinecap="round" aria-hidden="true">
                        <path d="M2 6h3m5 0h8M2 14h8m5 0h3"/>
                        <circle cx="7.5" cy="6" r="2.5"/><circle cx="12.5" cy="14" r="2.5"/>
                      </svg>
                      {connState === 'reconnecting' ? '연결 복구 중...' : '포지션 관리'}
                      {hasOrder && connState === 'live' && <span className="cta-active-dot" aria-label="예약 설정됨" />}
                    </button>
                    <button
                      type="button"
                      className="cta-close-btn"
                      disabled={orderPending || connState === 'reconnecting'}
                      onClick={() => handleExit(selectedCoin.id, 1)}
                    >
                      <span>{orderPending ? '처리 중...' : connState === 'reconnecting' ? '연결 복구 중...' : COPY.exitAllBtn}</span>
                      <span ref={closeBtnPnlRef} className={`cta-close-pnl tabular ${pnlTone}`}>
                        {pnlText}
                      </span>
                    </button>
                  </div>
                )
              })()
            ) : (
              <button
                type="button"
                className="cta-enter-btn" data-tour-id="entry" data-tour-demo
                disabled={orderPending || connState === 'reconnecting'}
                onClick={() => setEntrySheetOpen(true)}
              >
                {connState === 'reconnecting' ? '연결 복구 중...' : '진입하기'}
              </button>
            )}
          </div>
          )}
        </div>
      ) : (
        /* Lobby & Main Tabs */
        <div key={tab} className={`scroll-area lobby lobby-${tab}`}>
          {tab === 'home' && <>
            <HomeTab guide={() => setGuide('start')} state={missionState} openMissions={openMissions} equity={equity}
              count={m.activeCoins.length} holdings={marketBalance.openPositionCount}
              openAssets={() => setTab('portfolio')} trade={trade} claim={handleClaimMission}
              busy={claimingMissionId} error={isServerMode ? missionError : null}
              canRescue={isBankruptNow} onOpenRescue={openRescueModal}/>
            <LeagueHome {...leagueLinks} market={m}/>
            <HomeMarket market={m} live={connState === 'live'} moves={moveLog.current.rows}
              trade={trade} open={id => {
                trade()
                openRoom(id)
              }}/>
          </>}
          {tab === 'market' && (
            <MarketTab
              m={m}
              peak={marketPeakEvent(m, league.now)} now={league.now}
              equity={equity}
              balance={marketBalance}
              favorites={favorites}
              missionState={missionState}
              toggleFavorite={toggleFavorite}
              openRoom={openRoom}
              marketSubTab={marketSubTab}
              setMarketSubTab={setMarketSubTab}
              sort={sort}
              setSort={setSort}
              onMissions={openMissions}
              onOpenPortfolio={() => setTab('portfolio')}
            />
          )}

          {tab === 'portfolio' && (
            <PortfolioTab
              m={m}
              equity={equity}
              balance={marketBalance}
              dailyPnl={dailyPnl.current}
              trade={trade}
              isServerMode={isServerMode}
              serverWallet={serverWallet}
              serverRecentTrades={serverRecentTrades}
              openRoom={openRoom}
              openAccount={() => setPanel('account')}
              canRescue={isBankruptNow}
              onOpenRescue={openRescueModal}
              badgeProfile={badgeProfile}
              openBadges={openBadges}
              links={leagueLinks}
            />
          )}

          {tab === 'ranking' && <RankingTab league={league} openDuel={openDuel}/>}
          {tab === 'more' && <>
            <MoreTab state={missionState} openMissions={openMissions} settings={() => setSettingsOpen(true)}
              badgeProfile={badgeProfile} openBadges={openBadges}
              guide={() => setGuide('menu')} notice={m.activeEvent
                ? m.activeEvent.title + ' · ' + m.activeEvent.effectLabel
                : '일일 미션은 한국 시간 자정에 바뀌어요. 그 전에 보상을 챙겨 주세요.'}>
              <InviteCards league={league}/>
              <section className="section-card">
                <h3>닉네임</h3>
                <form className="nick-form" onSubmit={handleSaveNick}>
                  <input
                    type="text"
                    maxLength={NICKNAME_MAX_LEN}
                    value={nickname}
                    onChange={e => {
                      setNickname(e.target.value)
                      setNickSaved(false)
                    }}
                    placeholder="닉네임 (최대 12자)"
                  />
                  <button type="submit">{nickSaved ? '저장됨' : '저장'}</button>
                </form>
              </section>
            </MoreTab>
          </>}
        </div>
      )}

      </Suspense>
      {panel === 'duel' && <DuelSheet league={league} close={() => setPanel(null)} ranks={() => openRank(2)}/>}
      {panel === 'badges' && (
        <Suspense fallback={null}>
          <BadgeGallerySheet
            profile={badgeProfile}
            nickname={m.player.nickname}
            busy={badgeBusy}
            isServerMode={isServerMode}
            onEquip={handleEquipBadge}
            onClose={() => setPanel(null)}
          />
        </Suspense>
      )}
      {guide && <Suspense fallback={<div role="status" className="order-sheet-backdrop" onClick={closeGuide}>가이드 준비 중…</div>}>
        <GuideTour direct={guide === 'start'} navigate={visitGuidePage} close={closeGuide}
          finish={() => { closeGuide(); showToast('가이드를 마쳤어요.') }}/>
      </Suspense>}
      {panel === 'account' && (
        <BottomSheet label="기본 계좌 관리" className="account-sheet" onClose={() => setPanel(null)}>
          <ModalHeader
            title="기본 계좌 관리"
            subtitle={
              isServerMode
                ? '실시간 서버 계좌는 초기화할 수 없어요'
                : '초기화하면 보유 포지션과 거래 기록이 사라져요'
            }
            onClose={() => setPanel(null)}
          />
          <div className="modal-summary-list">
            <div className="modal-kv-row">
              <span className="modal-kv-label">총자산</span>
              <span className="modal-kv-val">{formatBean(equity)}</span>
            </div>
            <div className="modal-kv-row">
              <span className="modal-kv-label">주문 가능 콩</span>
              <span className="modal-kv-val">{formatBean(marketBalance.cashBeans)}</span>
            </div>
            <div className="modal-kv-row">
              <span className="modal-kv-label">보유 포지션</span>
              <span className="modal-kv-val">{marketBalance.openPositionCount}개</span>
            </div>
          </div>
          <div className="modal-cta-stack">
            {isBankruptNow ? (
              <button
                type="button"
                className="modal-primary-btn"
                onClick={() => {
                  setPanel(null)
                  openRescueModal()
                }}
              >
                무료 콩 받기
              </button>
            ) : (
              <button type="button" className="modal-primary-btn" onClick={openMissions}>
                일일 미션 보기
              </button>
            )}
            <div className="modal-text-links">
              {isBankruptNow && (
                <button type="button" className="modal-text-link" onClick={openMissions}>
                  일일 미션 보기
                </button>
              )}
              {!isServerMode && (
                <button type="button" className="modal-text-link danger" onClick={handleResetAccount}>
                  {formatCompactBean(INITIAL_SEED)}으로 초기화
                </button>
              )}
              <button type="button" className="modal-text-link" onClick={() => setPanel(null)}>
                닫기
              </button>
            </div>
          </div>
        </BottomSheet>
      )}

      {/* Floating Liquid Glass Island Navbar (lobby tabs only) */}
      {!selectedCoin && (
        <nav
          className="bottom-nav liquid-island"
          data-glass-clear={navGlassTransparency >= 100 ? 'true' : undefined}
          aria-label="메인 메뉴"
        >
          {[
            { id: 'home', label: '홈', icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M3 10 12 3 21 10V21H15V14H9V21H3Z"/></svg> },
            { id: 'ranking', label: '랭킹', icon: <TrophyNavIcon size={19}/> },
            { id: 'market', label: '거래', icon: <MarketNavIcon size={19}/> },
            { id: 'portfolio', label: '자산', icon: <WalletNavIcon size={19}/> },
            { id: 'more', label: '더보기', icon: <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor">{[4,12,20].map(x => <circle key={x} cx={x} cy="12" r="2.2"/>)}</svg> }
          ].map(item => (
            <button
              key={item.id}
              data-tour-id={'nav-' + item.id} data-tour-demo
              type="button"
              className={`nav-btn${tab === item.id ? ' active' : ''}`}
              aria-current={tab === item.id ? "page" : undefined}
              onClick={() => setTab(item.id as MainTab)}
            >
              <span className="nav-icon" aria-hidden="true">
                {item.icon}
                {item.id === 'more' && !!missionState?.claimableCount && <i className="reward-dot"/>}
              </span>
              <span className="nav-label">{item.label}</span>
            </button>
          ))}
        </nav>
      )}

      {/* Fixed bottom disclaimer (padding/height preserved) */}
      <footer className="disclaimer-bar">{isAit ? '실제 금융 거래와 무관한 가상 시뮬레이션입니다.' : COPY.disclaimer}</footer>

      <Suspense fallback={null}>
      {/* Entry Bottom Sheet (미보유 '진입하기' 클릭) */}
      {entrySheetOpen && selectedCoin && selectedRoom && !isSelectedDelisted && !selectedPos && (
        <EntrySheet
          selectedCoin={selectedCoin}
          selectedRoom={selectedRoom}
          displayedPrice={displayedPrice}
          refPrice={getCoinRefPrice(m, selectedCoin.id, selectedCoin.basePrice)}
          cash={m.player.cash}
          entryMode={entryMode}
          setEntryMode={setEntryMode}
          leverage={leverage}
          setLeverage={setLeverage}
          pending={orderPending}
          disabledReason={
            connState === 'reconnecting'
              ? '연결 복구 중...'
              : isServerMode && selectedRoom.phase === 'countdown'
                ? '상장 대기 중입니다.'
                : null
          }
          canRescue={isBankruptNow}
          onOpenRescue={openRescueModal}
          handleEnter={handleEnter}
          triggerTap={() => triggerHaptic('tap', mutedRef.current)}
          onClose={() => setEntrySheetOpen(false)}
        />
      )}

      {/* Position Management Bottom Sheet (보유 '포지션 관리' 클릭) */}
      {manageSheetOpen && selectedCoin && selectedRoom && !isSelectedDelisted && selectedPos && (
        <ManageSheet
          selectedCoin={selectedCoin}
          selectedRoom={selectedRoom}
          displayedPrice={displayedPrice}
          selectedPos={selectedPos}
          cash={m.player.cash}
          pending={orderPending}
          disabledReason={orderDisabledReason}
          handleScaleIn={handleScaleIn}
          handleExit={handleExit}
          openOrderSheet={openOrderSheet}
          onClose={() => setManageSheetOpen(false)}
        />
      )}

      {/* TP/SL Order Reservation Sheet */}
      {orderSheetOpen && selectedCoin && selectedRoom && selectedPos && (
        <OrderSheet
          selectedCoin={selectedCoin}
          selectedRoom={selectedRoom}
          displayedPrice={displayedPrice}
          selectedPos={selectedPos}
          pending={orderPending}
          disabledReason={orderDisabledReason}
          handleSaveOrders={handleSaveOrders}
          handleClearAllOrders={handleClearAllOrders}
          onClose={() => setOrderSheetOpen(false)}
        />
      )}

      {/* 1-Second Coin Switcher Sheet */}
      {switcherSheetOpen && (
        <SwitcherSheet
          m={m}
          favorites={favorites}
          selectedCoinId={selectedCoinId}
          toggleFavorite={toggleFavorite}
          openRoom={openRoom}
          onClose={() => setSwitcherSheetOpen(false)}
        />
      )}

      {/* Daily Missions Sheet */}
      {missionSheetOpen && (
        <MissionSheet
          missionState={missionState}
          claimingMissionId={claimingMissionId}
          error={missionError}
          onRetry={() => void refreshMissions()}
          handleClaimMission={handleClaimMission}
          onClose={() => setMissionSheetOpen(false)}
        />
      )}

      {/* Chat Report / Block Action Sheet */}
      {chatActionTarget && (
        <ChatActionSheet
          target={chatActionTarget}
          busy={chatActionBusy}
          onReport={handleReportChat}
          onBlock={handleBlockUser}
          onClose={() => setChatActionTarget(null)}
        />
      )}

      {/* Block List Management Sheet */}
      {blockListOpen && (
        <BlockListSheet
          blocks={blockedUsers}
          loading={blocksLoading}
          busyId={unblockBusyId}
          wsMode={wsMode}
          onUnblock={handleUnblockUser}
          onClose={() => setBlockListOpen(false)}
        />
      )}

      {/* User-Invoked Liquidation Detail Sheet */}
      {liquidationDetail && (
        <LiquidationDetailSheet
          notice={liquidationDetail}
          isBankrupt={isBankruptNow}
          onGoToPositionHistory={coinId => {
            setLiquidationDetail(null)
            if (m.rooms[coinId]) {
              openRoom(coinId)
              setRoomTab('position')
              setOrderFilter('exit')
            } else {
              setSelectedCoinId(null)
              setTab('portfolio')
            }
          }}
          onOpenRescue={openRescueModal}
          onClose={() => setLiquidationDetail(null)}
        />
      )}

      </Suspense>
      {/* Server-Authoritative Free Bean Recharge Modal */}
      {isServerBankrupt && rescueOpen && (() => {
        const freeRemaining = emergencyRescue?.freeRemaining ?? 3
        const freeLimit = emergencyRescue?.freeLimit ?? 3
        const hasFree = freeRemaining > 0
        const inCooldown = !hasFree && serverRescueCooldownLeft > 0
        const rewardText = hasFree ? '200,000' : '100,000'
        const goEarnMore = () => {
          closeRescueModal()
          closeAllSheets()
          setSelectedCoinId(null)
          selectedCoinRef.current = null
          setTab('home')
        }
        return (
          <BottomSheet label="무료 콩 충전" className="rescue-sheet" onClose={closeRescueModal}>
            <ModalHeader
              title={hasFree ? '무료 콩 20만콩을 받을 수 있어요' : '10만콩 무료 충전을 받을 수 있어요'}
              subtitle="보유 콩이 1만콩 미만이고 열린 포지션이 없을 때 충전돼요"
              onClose={closeRescueModal}
            />
            <div className="modal-summary-list">
              <div className="modal-kv-row">
                <span className="modal-kv-label">충전 금액</span>
                <span className="modal-kv-val">+{rewardText}{CURRENCY_UNIT}</span>
              </div>
              <div className="modal-kv-row">
                <span className="modal-kv-label">오늘 남은 무료 충전</span>
                <span className="modal-kv-val">
                  {hasFree ? (
                    <>
                      <span className="modal-tint-badge gold">남음</span>
                      <span>{freeRemaining} / {freeLimit}회</span>
                    </>
                  ) : (
                    <span>오늘 {freeLimit}회 모두 사용 · 10분마다 10만{CURRENCY_UNIT}</span>
                  )}
                </span>
              </div>
              {inCooldown && (
                <div className="modal-kv-row">
                  <span className="modal-kv-label">다음 충전까지</span>
                  <span className="modal-kv-val">
                    <span className="modal-tint-badge muted">대기</span>
                    <span>{formatCooldownKorean(serverRescueCooldownLeft)}</span>
                  </span>
                </div>
              )}
            </div>
            <div className="modal-cta-stack">
              <button
                type="button"
                className="modal-primary-btn tabular"
                disabled={rescuePending || connState !== 'live' || inCooldown}
                onClick={handleServerRescue}
              >
                {rescuePending
                  ? '충전하는 중...'
                  : connState !== 'live'
                    ? '연결을 복구하는 중이에요'
                    : inCooldown
                      ? `${formatCooldownKorean(serverRescueCooldownLeft)} 후 받을 수 있어요`
                      : hasFree
                        ? '20만콩 받기'
                        : '10만콩 받기'}
              </button>
              <div className="modal-text-links">
                <button type="button" className="modal-text-link" onClick={goEarnMore}>
                  미션·대회로 콩 모으기
                </button>
                <button type="button" className="modal-text-link" onClick={closeRescueModal}>
                  다음에 하기
                </button>
              </div>
            </div>
          </BottomSheet>
        )
      })()}

      {/* Offline Fallback Free Bean Recharge Modal (opt-in) */}
      {!isServerMode && isOfflineBankrupt && rescueOpen && (
        <BottomSheet label="무료 콩 충전" className="rescue-sheet" onClose={closeRescueModal}>
          <ModalHeader
            title="무료 콩을 다시 받을 수 있어요"
            subtitle="5초 안에 15회 탭하면 오프라인 시드가 충전돼요"
            onClose={closeRescueModal}
          />
          <div className="modal-summary-list">
            <div className="modal-kv-row">
              <span className="modal-kv-label">탭 진행</span>
              <span className="modal-kv-val">{rescueTaps} / {RESCUE_TARGET_TAPS}회</span>
            </div>
            <div className="modal-kv-row">
              <span className="modal-kv-label">남은 시간</span>
              <span className="modal-kv-val">{rescueLeft.toFixed(1)}초</span>
            </div>
          </div>
          <div className="modal-cta-stack">
            <button
              type="button"
              className="modal-primary-btn tabular"
              onPointerDown={handleRescueTap}
              onClick={e => {
                if (e.detail === 0 && rescueActiveRef.current) {
                  rescueTapsRef.current += 1
                  setRescueTaps(rescueTapsRef.current)
                }
              }}
            >
              탭해서 무료 콩 충전
            </button>
            <div className="modal-text-links">
              <button
                type="button"
                className="modal-text-link"
                onClick={() => {
                  closeRescueModal()
                  setMissionSheetOpen(true)
                }}
              >
                일일 미션 보기
              </button>
              <button type="button" className="modal-text-link" onClick={closeRescueModal}>
                다음에 하기
              </button>
            </div>
          </div>
        </BottomSheet>
      )}
    </div>
  )
}
