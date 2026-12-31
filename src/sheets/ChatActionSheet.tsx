import { useEffect, useState } from 'react'
import { REPORT_REASONS, type ChatMessageDto, type ReportReason } from '../api'
import { AvatarBadge } from '../Icons'
import { BottomSheet } from './BottomSheet'

const REASON_LABELS: Record<ReportReason, string> = {
  spam: '도배·스팸',
  abuse: '욕설·비방',
  harassment: '괴롭힘·허위 선동',
  inappropriate: '부적절한 내용',
  other: '기타'
}

type Props = {
  target: ChatMessageDto
  busy: boolean
  onReport: (msg: ChatMessageDto, reason: ReportReason) => void
  onBlock: (msg: ChatMessageDto) => void
  onClose: () => void
}

export function ChatActionSheet({ target, busy, onReport, onBlock, onClose }: Props) {
  const [step, setStep] = useState<'menu' | 'report' | 'block'>('menu')
  const [reason, setReason] = useState<ReportReason>('spam')

  useEffect(() => {
    setStep('menu')
    setReason('spam')
  }, [target.id])

  const sideLabel = target.senderSide === 'long' ? '롱' : target.senderSide === 'short' ? '공매도' : null
  const sideClass = target.senderSide ? ` side-${target.senderSide}` : ''

  return (
    <BottomSheet label="채팅 관리" onClose={onClose} className="chat-action-sheet">
      <div className="order-sheet-head">
        <div className="chat-action-user">
          <AvatarBadge name={target.senderNickname || '개미'} side={target.senderSide} isSelf={false} />
          <div className="chat-action-user-meta">
            <div className="chat-action-nick-row">
              <strong>{target.senderNickname}</strong>
              {sideLabel && <span className={`chat-badge${sideClass}`}>{sideLabel}</span>}
            </div>
            <span className="chat-action-snippet">{target.text}</span>
          </div>
        </div>
        <button type="button" className="order-close-btn" onClick={onClose}>
          닫기
        </button>
      </div>

      {step === 'menu' && (
        <div className="chat-action-menu">
          <button
            type="button"
            className="chat-action-item"
            disabled={busy}
            onClick={() => setStep('report')}
          >
            <div>
              <strong>신고하기</strong>
              <small>부적절한 메시지를 운영 기준에 따라 접수합니다</small>
            </div>
            <span className="chat-action-arrow">›</span>
          </button>
          <button
            type="button"
            className="chat-action-item danger"
            disabled={busy}
            onClick={() => setStep('block')}
          >
            <div>
              <strong>이 사용자 차단하기</strong>
              <small>기존 및 앞으로의 메시지가 내 화면에서 숨겨집니다</small>
            </div>
            <span className="chat-action-arrow">›</span>
          </button>
        </div>
      )}

      {step === 'report' && (
        <div className="chat-report-panel">
          <div className="chat-report-label">신고 사유를 선택해 주세요</div>
          <div className="chat-reason-list" role="radiogroup" aria-label="신고 사유 선택">
            {REPORT_REASONS.map(r => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={reason === r}
                className={`chat-reason-btn${reason === r ? ' active' : ''}`}
                onClick={() => setReason(r)}
              >
                <span>{REASON_LABELS[r]}</span>
                <span className={`chat-reason-dot${reason === r ? ' active' : ''}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="dock-row chat-action-btns">
            <button
              type="button"
              className="btn-action-half"
              disabled={busy}
              onClick={() => setStep('menu')}
            >
              이전
            </button>
            <button
              type="button"
              className="btn-long"
              disabled={busy}
              onClick={() => onReport(target, reason)}
            >
              {busy ? '접수 중...' : '신고 접수'}
            </button>
          </div>
        </div>
      )}

      {step === 'block' && (
        <div className="chat-block-confirm">
          <p>
            <strong>{target.senderNickname}</strong>님을 차단할까요?<br />
            차단된 사용자의 메시지는 내 화면에 표시되지 않으며, <strong>차단 관리</strong>에서 언제든 해제할 수 있습니다.
          </p>
          <div className="dock-row chat-action-btns">
            <button
              type="button"
              className="btn-action-half"
              disabled={busy}
              onClick={() => setStep('menu')}
            >
              취소
            </button>
            <button
              type="button"
              className="btn-long"
              disabled={busy}
              onClick={() => onBlock(target)}
            >
              {busy ? '처리 중...' : '차단하기'}
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
