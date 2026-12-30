import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { EngineScore } from './engine'
import { t } from './i18n'
import type { Language } from './settings'

type CoachProps = {
  language: Language
  fen: string
  bestMove: string
  playedMove?: string
  beforeScore?: EngineScore
  afterScore?: EngineScore
}

export function Coach({ language, ...position }: CoachProps) {
  const [token, setToken] = useState('')
  const [prompt, setPrompt] = useState('')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function ask(event: FormEvent) {
    event.preventDefault()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    setAnswer('')
    try {
      const response = await fetch('/api/coach', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.trim()}` },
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

  return (
    <details className="coach-disclosure">
      <summary>{t(language, 'coachTitle')}</summary>
      <form className="panel-body" style={{ paddingInline: 0 }} onSubmit={(event) => void ask(event)}>
        <p className="subtle-text">{t(language, 'coachNote')}</p>
        <label className="field">
          {t(language, 'coachToken')}
          <input
            className="input"
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            required
            autoComplete="off"
          />
        </label>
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
          disabled={busy || !token.trim() || !prompt.trim()}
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
