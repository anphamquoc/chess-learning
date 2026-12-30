import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AuthUser } from './authClient'
import type { EngineScore } from './engine'
import { t } from './i18n'
import { classifyReviewedMove, computeMoveLossCp, explainReviewedMove } from './reviewInsights'
import type { Language } from './settings'

type CoachProps = {
  language: Language
  user?: AuthUser | null
  onOpenAuth?: () => void
  fen: string
  bestMove: string
  playedMove?: string
  beforeScore?: EngineScore
  afterScore?: EngineScore
}

export function Coach({ language, user = null, onOpenAuth, ...position }: CoachProps) {
  const [prompt, setPrompt] = useState('')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function ask(event: FormEvent) {
    event.preventDefault()
    if (!user) {
      onOpenAuth?.()
      return
    }
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    setAnswer('')
    try {
      const response = await fetch('/api/coach', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...position, prompt: prompt.trim() }),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || typeof result?.text !== 'string')
        throw new Error(result?.error ?? 'Coach is unavailable on this server.')
      if (!controller.signal.aborted) setAnswer(result.text)
    } catch (problem) {
      if (!controller.signal.aborted)
        setError(problem instanceof Error ? problem.message : 'Could not contact the coach.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  function runOfflineFallback() {
    const loss = computeMoveLossCp(position.beforeScore, position.afterScore)
    const cls = classifyReviewedMove({
      lossCp: loss ?? 0,
      playedUci: position.playedMove,
      bestUci: position.bestMove,
    })
    setError('')
    setAnswer(
      explainReviewedMove({
        fenBefore: position.fen,
        playedUci: position.playedMove,
        bestUci: position.bestMove,
        lossCp: loss,
        cls,
        lang: language,
      }),
    )
  }

  return (
    <details className="coach-disclosure">
      <summary>{t(language, 'coachTitle')}</summary>
      <form className="panel-body" style={{ paddingInline: 0 }} onSubmit={(event) => void ask(event)}>
        <p className="subtle-text">{t(language, 'coachNote')}</p>
        <p className="subtle-text" style={{ fontSize: '0.72rem' }}>
          {language === 'vi'
            ? 'Quyền riêng tư: chỉ gửi FEN, nước đã đi/tốt nhất, điểm engine và câu hỏi.'
            : 'Privacy: only the FEN, played/best move, engine eval, and question are sent.'}
        </p>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ alignSelf: 'start' }}
          onClick={runOfflineFallback}
        >
          {language === 'vi' ? 'Giải thích nhanh (Offline)' : 'Quick offline explanation'}
        </button>
        {!user && (
          <div className="header-actions" style={{ flexWrap: 'wrap' }}>
            <span className="subtle-text" style={{ fontSize: '0.78rem' }}>
              {language === 'vi'
                ? 'Đăng nhập để hỏi AI Coach trực tuyến.'
                : 'Sign in to ask the online AI Coach.'}
            </span>
            {onOpenAuth && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenAuth}>
                {language === 'vi' ? 'Đăng nhập / Đăng ký' : 'Sign in / Register'}
              </button>
            )}
          </div>
        )}
        <label className="field">
          {t(language, 'coachQuestion')}
          <textarea
            className="textarea"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            required
            maxLength={600}
            rows={3}
          />
        </label>
        <button
          type="submit"
          className="btn btn-secondary btn-sm"
          disabled={busy || !user || !prompt.trim()}
          style={{ alignSelf: 'start' }}
        >
          {busy ? t(language, 'coachAsking') : t(language, 'coachAsk')}
        </button>
        {error && (
          <p className="status-alert" role="alert">
            {error}
          </p>
        )}
        {answer && (
          <p className="coach-answer" role="status">
            {answer}
          </p>
        )}
      </form>
    </details>
  )
}
