export const CHAT_BADGES = [
  { id: 'monthly_1st', label: '월간 야수왕', condition: '월간 대회 1위 달성', frame: 'crown' },
  { id: 'weekly_1st', label: '주간 챔피언', condition: '주간 대회 1위 달성', frame: 'champion' },
  { id: 'daily_1st', label: '일간 우승', condition: '일간 대회 1위 달성', frame: 'sunrise' },
  { id: 'contest_top3', label: '대회 입상', condition: '대회에서 3위 안에 들기', frame: 'medal' },
  { id: 'streak_3', label: '예측 연승', condition: '오늘의 방향 예측 3회 연속 적중', frame: 'flame' },
  { id: 'asset_10m', label: '천만콩 클럽', condition: '총자산 1,000만콩 달성', frame: 'vault' },
  { id: 'asset_50m', label: '오천만콩 클럽', condition: '총자산 5,000만콩 달성', frame: 'royal' },
  { id: 'asset_100m', label: '1억콩 클럽', condition: '총자산 1억콩 달성', frame: 'obsidian' }
] as const

export type BadgeId = typeof CHAT_BADGES[number]['id']
export type BadgeProfile = { unlockedBadges: BadgeId[]; equippedBadge: BadgeId | null }
export const CLUB_THRESHOLD = 10_000_000
export const ASSET_BADGE_TIERS = [
  { id: 'asset_10m', threshold: 10_000_000 },
  { id: 'asset_50m', threshold: 50_000_000 },
  { id: 'asset_100m', threshold: 100_000_000 }
] as const
