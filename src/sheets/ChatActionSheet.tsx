import { useEffect, useState } from 'react'
import { REPORT_REASONS, type ChatMessageDto, type ReportReason } from '../api'
import { BottomSheet, ModalHeader } from './BottomSheet'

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

  const title =
    step === 'menu'
      ? `${target.senderNickname}님 메시지`
      : step === 'report'
        ? '신고 사유를 선택해 주세요'
        : `${target.senderNickname}님을 차단할까요?`
  const subtitle =
    step === 'menu'
      ? target.text
      : step === 'report'
        ? '부적절한 메시지는 운영 기준에 따라 검토해요'
        : '차단 관리에서 언제든 다시 해제할 수 있어요'

  return (
    <BottomSheet label="채팅 관리" onClose={onClose} className="chat-action-sheet">
      <ModalHeader title={title} subtitle={subtitle} onClose={onClose} />

      {step === 'menu' && (
        <>
          <div className="chat-action-menu">
            <button
              type="button"
              className="chat-action-item"
              disabled={busy}
              onClick={() => setStep('report')}
            >
              <div>
                <strong>신고하기</strong>
                <small>부적절한 메시지를 운영 기준에 따라 접수해요</small>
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
                <small>기존 및 앞으로의 메시지가 내 화면에서 숨겨져요</small>
              </div>
              <span className="chat-action-arrow">›</span>
            </button>
          </div>
          <div className="modal-cta-stack">
            <div className="modal-text-links">
              <button type="button" className="modal-text-link" onClick={onClose}>
                닫기
              </button>
            </div>
          </div>
        </>
      )}

      {step === 'report' && (
        <div className="chat-report-panel">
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
          <div className="modal-cta-stack">
            <button
              type="button"
              className="modal-primary-btn danger"
              disabled={busy}
              onClick={() => onReport(target, reason)}
            >
              {busy ? '접수하는 중...' : '신고 접수'}
            </button>
            <div className="modal-text-links">
              <button type="button" className="modal-text-link" disabled={busy} onClick={() => setStep('menu')}>
                이전
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 'block' && (
        <div className="chat-block-confirm">
          <div className="modal-summary-list">
            <div className="modal-kv-row">
              <span className="modal-kv-label">대상</span>
              <span className="modal-kv-val">{target.senderNickname}</span>
            </div>
            <div className="modal-kv-row">
              <span className="modal-kv-label">적용 범위</span>
              <span className="modal-kv-val">기존·신규 메시지 숨김</span>
            </div>
          </div>
          <div className="modal-cta-stack">
            <button
              type="button"
              className="modal-primary-btn danger"
              disabled={busy}
              onClick={() => onBlock(target)}
            >
              {busy ? '처리하는 중...' : '차단하기'}
            </button>
            <div className="modal-text-links">
              <button type="button" className="modal-text-link" disabled={busy} onClick={() => setStep('menu')}>
                취소
              </button>
            </div>
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
