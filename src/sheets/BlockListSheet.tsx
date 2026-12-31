import type { PublicUser } from '../api'
import { AvatarBadge } from '../Icons'
import { BottomSheet } from './BottomSheet'

type Props = {
  blocks: PublicUser[]
  loading: boolean
  busyId: string | null
  wsMode: 'live' | 'local'
  onUnblock: (publicId: string) => void
  onClose: () => void
}

export function BlockListSheet({ blocks, loading, busyId, wsMode, onUnblock, onClose }: Props) {
  return (
    <BottomSheet label="차단 관리" onClose={onClose} className="block-list-sheet">
      <div className="order-sheet-head">
        <div className="sheet-title-block">
          <strong className="sheet-action-title">차단 관리</strong>
          <span className="sheet-coin-ticker">
            차단한 사용자 {blocks.length}명
          </span>
        </div>
        <button type="button" className="order-close-btn" onClick={onClose}>
          닫기
        </button>
      </div>

      {wsMode !== 'live' ? (
        <div className="block-empty-state">
          실시간 서버 연결 시 차단 목록을 불러오고 관리할 수 있습니다.
        </div>
      ) : loading ? (
        <div className="block-empty-state">차단 목록을 불러오는 중...</div>
      ) : blocks.length === 0 ? (
        <div className="block-empty-state">차단한 사용자가 없습니다.</div>
      ) : (
        <div className="block-list">
          {blocks.map(user => (
            <div key={user.publicId} className="block-row">
              <div className="block-user-info">
                <AvatarBadge name={user.nickname || '개미'} isSelf={false} />
                <span className="block-user-nick">{user.nickname}</span>
              </div>
              <button
                type="button"
                className="block-unblock-btn"
                disabled={busyId === user.publicId}
                onClick={() => onUnblock(user.publicId)}
              >
                {busyId === user.publicId ? '해제 중...' : '차단 해제'}
              </button>
            </div>
          ))}
        </div>
      )}
    </BottomSheet>
  )
}
