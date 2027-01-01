import type { PublicUser } from '../api'
import { AvatarBadge } from '../Icons'
import { BottomSheet, ModalHeader } from './BottomSheet'

type Props = {
  blocks: PublicUser[]
  loading: boolean
  busyId: string | null
  wsMode: 'live' | 'local'
  onUnblock: (publicId: string) => void
  onClose: () => void
}

export function BlockListSheet({ blocks, loading, busyId, wsMode, onUnblock, onClose }: Props) {
  const isEmpty = wsMode !== 'live' || loading || blocks.length === 0
  return (
    <BottomSheet label="차단 관리" onClose={onClose} className="block-list-sheet">
      <ModalHeader
        title="차단 관리"
        subtitle={`차단한 사용자 ${blocks.length}명`}
        onClose={onClose}
      />

      {wsMode !== 'live' ? (
        <div className="block-empty-state">
          실시간 서버 연결 시 차단 목록을 불러오고 관리할 수 있어요.
        </div>
      ) : loading ? (
        <div className="block-empty-state">차단 목록을 불러오는 중이에요...</div>
      ) : blocks.length === 0 ? (
        <div className="block-empty-state">차단한 사용자가 없어요.</div>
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

      <div className="modal-cta-stack">
        {isEmpty ? (
          <button type="button" className="modal-primary-btn" onClick={onClose}>
            확인
          </button>
        ) : (
          <div className="modal-text-links">
            <button type="button" className="modal-text-link" onClick={onClose}>
              닫기
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  )
}
