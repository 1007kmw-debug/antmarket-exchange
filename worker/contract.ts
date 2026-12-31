import type { CopyMode } from '../src/copy.ts'

export type Health = { ok: true; copyMode: CopyMode; serverTime: number }
export type PublicUser = { publicId: string; nickname: string }
export type Account = PublicUser & { cash: number; copyMode: CopyMode }
export type GuestSession = Account & { guestId: string; sessionToken: string }
export const REPORT_REASONS = ['spam', 'abuse', 'harassment', 'inappropriate', 'other'] as const
export type ReportReason = typeof REPORT_REASONS[number]
export type Success = { ok: true }
