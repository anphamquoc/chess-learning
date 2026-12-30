import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { loginAccount, registerAccount } from './authClient'
import type { AuthUser } from './authClient'
import { IconBrandKnight, IconCheck, IconEye, IconEyeOff, IconLock, IconMail, IconUser, IconX } from './Icons'
import type { Language } from './settings'

type AuthTab = 'login' | 'register'

function friendlyAuthError(code: string, lang: Language): string {
  const viMap: Record<string, string> = {
    auth_not_configured: 'Máy chủ chưa cấu hình cơ sở dữ liệu tài khoản.',
    invalid_email: 'Email không hợp lệ.',
    invalid_password: 'Mật khẩu phải từ 8 đến 128 ký tự.',
    invalid_display_name: 'Tên hiển thị không hợp lệ (1–60 ký tự).',
    invalid_credentials: 'Email hoặc mật khẩu không đúng.',
    email_already_registered: 'Email này đã được đăng ký.',
    password_mismatch: 'Mật khẩu xác nhận không khớp.',
    registration_closed: 'Hiện đang tạm đóng đăng ký tài khoản mới.',
    rate_limited: 'Thử lại quá nhiều lần. Vui lòng đợi 1 phút.',
    auth_unavailable: 'Không thể kết nối cơ sở dữ liệu tài khoản.',
    login_failed: 'Đăng nhập thất bại. Vui lòng kiểm tra kết nối máy chủ API.',
    register_failed: 'Đăng ký thất bại. Vui lòng kiểm tra kết nối máy chủ API.',
  }
  const enMap: Record<string, string> = {
    auth_not_configured: 'Account database is not configured on the server.',
    invalid_email: 'Please enter a valid email address.',
    invalid_password: 'Password must be 8–128 characters.',
    invalid_display_name: 'Display name must be 1–60 characters.',
    invalid_credentials: 'Invalid email or password.',
    email_already_registered: 'That email is already registered.',
    password_mismatch: 'Passwords do not match.',
    registration_closed: 'New account registration is currently closed.',
    rate_limited: 'Too many attempts. Please wait a minute.',
    auth_unavailable: 'Unable to reach the account database.',
    login_failed: 'Sign-in failed. Please verify the API server is running.',
    register_failed: 'Registration failed. Please verify the API server is running.',
  }
  return (lang === 'vi' ? viMap[code] : enMap[code]) ?? code
}

function evaluatePasswordStrength(password: string): { score: 0 | 1 | 2 | 3 | 4; hasMinLength: boolean } {
  if (!password) return { score: 0, hasMinLength: false }
  const hasMinLength = password.length >= 8
  let score = 0
  if (hasMinLength) score += 1
  if (password.length >= 12) score += 1
  if ((/[a-z]/.test(password) && /[A-Z]/.test(password)) || (/[a-zA-Z]/.test(password) && /\d/.test(password))) {
    score += 1
  }
  if (/[^a-zA-Z0-9]/.test(password)) score += 1
  const clamped = Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4
  return { score: clamped, hasMinLength }
}

function strengthLabel(score: 0 | 1 | 2 | 3 | 4, lang: Language): string {
  const vi = ['', 'Yếu', 'Trung bình', 'Khá mạnh', 'Mạnh']
  const en = ['', 'Weak', 'Fair', 'Good', 'Strong']
  return lang === 'vi' ? vi[score] : en[score]
}

export function AuthModal({
  open,
  lang,
  onClose,
  onAuthenticated,
}: {
  open: boolean
  lang: Language
  onClose: () => void
  onAuthenticated: (user: AuthUser) => void
}) {
  const [tab, setTab] = useState<AuthTab>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const emailInputRef = useRef<HTMLInputElement>(null)

  function clearTransientSecrets() {
    setPassword('')
    setConfirmPassword('')
    setShowPassword(false)
    setShowConfirmPassword(false)
    setError('')
  }

  function handleClose() {
    clearTransientSecrets()
    onClose()
  }

  function switchTab(next: AuthTab) {
    setTab(next)
    setError('')
    setConfirmPassword('')
    setShowPassword(false)
    setShowConfirmPassword(false)
  }

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      emailInputRef.current?.focus()
    }, 10)
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPassword('')
        setConfirmPassword('')
        setShowPassword(false)
        setShowConfirmPassword(false)
        setError('')
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose, open])

  if (!open) return null

  const isRegister = tab === 'register'
  const strength = evaluatePasswordStrength(password)
  const confirmMismatch = isRegister && confirmPassword.length > 0 && confirmPassword !== password

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (isRegister && password !== confirmPassword) {
      setError(friendlyAuthError('password_mismatch', lang))
      return
    }
    setBusy(true)
    setError('')
    try {
      const user =
        tab === 'login'
          ? await loginAccount({ email: email.trim(), password })
          : await registerAccount({
              email: email.trim(),
              password,
              displayName: displayName.trim() || email.trim().split('@')[0],
            })
      clearTransientSecrets()
      onAuthenticated(user)
      onClose()
    } catch (err) {
      const code = err instanceof Error ? err.message : 'auth_unavailable'
      setError(friendlyAuthError(code, lang))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop auth-backdrop" onClick={handleClose}>
      <div
        className="panel modal-card auth-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-header">
          <div className="auth-brand-row">
            <span className="auth-brand-badge" aria-hidden="true">
              <IconBrandKnight size={20} />
            </span>
            <div className="auth-title-group">
              <h2 id="auth-modal-title" className="auth-title">
                {isRegister
                  ? lang === 'vi'
                    ? 'Tạo tài khoản mới'
                    : 'Create your account'
                  : lang === 'vi'
                    ? 'Chào mừng trở lại'
                    : 'Welcome back'}
              </h2>
              <p className="auth-subtitle">
                {isRegister
                  ? lang === 'vi'
                    ? 'Lưu tiến độ câu đố, lịch sử ván đấu và đồng bộ AI Coach.'
                    : 'Save puzzle progress, game history, and AI Coach sync.'
                  : lang === 'vi'
                    ? 'Đăng nhập Gambit Journal để tiếp tục luyện tập trên mọi thiết bị.'
                    : 'Sign in to Gambit Journal to pick up right where you left off.'}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon auth-close-btn"
              aria-label={lang === 'vi' ? 'Đóng' : 'Close'}
              onClick={handleClose}
            >
              <IconX size={16} />
            </button>
          </div>
        </div>

        <div className="auth-tabs" role="tablist" aria-label={lang === 'vi' ? 'Chế độ tài khoản' : 'Account mode'}>
          <button
            type="button"
            role="tab"
            className="auth-tab-btn"
            aria-selected={!isRegister}
            onClick={() => switchTab('login')}
          >
            {lang === 'vi' ? 'Đăng nhập' : 'Sign in'}
          </button>
          <button
            type="button"
            role="tab"
            className="auth-tab-btn"
            aria-selected={isRegister}
            onClick={() => switchTab('register')}
          >
            {lang === 'vi' ? 'Đăng ký' : 'Register'}
          </button>
        </div>

        <form className="auth-form" onSubmit={(e) => void submit(e)}>
          {isRegister && (
            <label className="field auth-field">
              <span className="auth-field-head">
                <span>{lang === 'vi' ? 'Tên hiển thị' : 'Display name'}</span>
                <span className="auth-field-opt">{lang === 'vi' ? 'Tùy chọn' : 'Optional'}</span>
              </span>
              <div className="auth-input-wrap">
                <IconUser size={16} className="auth-input-icon" />
                <input
                  type="text"
                  className="input auth-input"
                  value={displayName}
                  maxLength={60}
                  autoComplete="name"
                  placeholder={lang === 'vi' ? 'VD: Minh' : 'e.g. Alex'}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            </label>
          )}

          <label className="field auth-field">
            <span>Email</span>
            <div className="auth-input-wrap">
              <IconMail size={16} className="auth-input-icon" />
              <input
                ref={emailInputRef}
                type="email"
                className="input auth-input"
                required
                value={email}
                autoComplete="email"
                placeholder="you@example.com"
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </label>

          <label className="field auth-field">
            <span>{lang === 'vi' ? 'Mật khẩu' : 'Password'}</span>
            <div className="auth-input-wrap">
              <IconLock size={16} className="auth-input-icon" />
              <input
                type={showPassword ? 'text' : 'password'}
                className="input auth-input auth-input--with-toggle"
                required
                minLength={isRegister ? 8 : 1}
                maxLength={128}
                value={password}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                placeholder={isRegister ? (lang === 'vi' ? 'Tối thiểu 8 ký tự' : 'At least 8 characters') : '••••••••'}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="auth-eye-btn"
                aria-label={
                  showPassword
                    ? lang === 'vi'
                      ? 'Ẩn mật khẩu'
                      : 'Hide password'
                    : lang === 'vi'
                      ? 'Hiện mật khẩu'
                      : 'Show password'
                }
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
              </button>
            </div>
          </label>

          {isRegister && (
            <div className="auth-strength" aria-live="polite">
              <div className="auth-strength-bars" aria-hidden="true">
                {[1, 2, 3, 4].map((idx) => (
                  <span
                    key={idx}
                    className="auth-strength-bar"
                    data-active={strength.score >= idx ? 'true' : undefined}
                    data-level={strength.score}
                  />
                ))}
              </div>
              <div className="auth-strength-meta">
                <span className="auth-rule-chip" data-ok={strength.hasMinLength ? 'true' : undefined}>
                  <IconCheck size={12} />
                  {lang === 'vi' ? 'Tối thiểu 8 ký tự' : '8+ characters'}
                </span>
                {password.length > 0 && (
                  <span className="auth-strength-text" data-level={strength.score}>
                    {strengthLabel(strength.score, lang)}
                  </span>
                )}
              </div>
            </div>
          )}

          {isRegister && (
            <label className="field auth-field">
              <span>{lang === 'vi' ? 'Xác nhận mật khẩu' : 'Confirm password'}</span>
              <div className="auth-input-wrap">
                <IconLock size={16} className="auth-input-icon" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  className={
                    confirmMismatch
                      ? 'input auth-input auth-input--with-toggle auth-input--invalid'
                      : 'input auth-input auth-input--with-toggle'
                  }
                  required
                  minLength={8}
                  maxLength={128}
                  value={confirmPassword}
                  autoComplete="new-password"
                  aria-invalid={confirmMismatch ? 'true' : undefined}
                  placeholder={lang === 'vi' ? 'Nhập lại mật khẩu' : 'Re-enter your password'}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="auth-eye-btn"
                  aria-label={
                    showConfirmPassword
                      ? lang === 'vi'
                        ? 'Ẩn mật khẩu xác nhận'
                        : 'Hide confirm password'
                      : lang === 'vi'
                        ? 'Hiện mật khẩu xác nhận'
                        : 'Show confirm password'
                  }
                  onClick={() => setShowConfirmPassword((v) => !v)}
                >
                  {showConfirmPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                </button>
              </div>
              {confirmMismatch && (
                <span className="auth-field-hint" role="alert">
                  {lang === 'vi' ? 'Mật khẩu xác nhận chưa khớp.' : 'Passwords do not match.'}
                </span>
              )}
            </label>
          )}

          {error && (
            <div className="auth-alert" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
            {busy && <span className="auth-spinner" aria-hidden="true" />}
            {busy
              ? lang === 'vi'
                ? 'Đang xử lý…'
                : 'Working…'
              : isRegister
                ? lang === 'vi'
                  ? 'Tạo tài khoản'
                  : 'Create account'
                : lang === 'vi'
                  ? 'Đăng nhập'
                  : 'Sign in'}
          </button>

          <div className="auth-perks" aria-label={lang === 'vi' ? 'Quyền lợi tài khoản' : 'Account features'}>
            <span className="auth-perk-chip">{lang === 'vi' ? '6.18M câu đố R2' : '6.18M R2 Puzzles'}</span>
            <span className="auth-perk-chip">AI Coach</span>
            <span className="auth-perk-chip">PostgreSQL Sync</span>
          </div>
        </form>

        <div className="auth-footer">
          <div className="auth-switch-row">
            <span>
              {isRegister
                ? lang === 'vi'
                  ? 'Đã có tài khoản?'
                  : 'Already have an account?'
                : lang === 'vi'
                  ? 'Chưa có tài khoản?'
                  : "Don't have an account?"}
            </span>
            <button
              type="button"
              className="auth-link-btn"
              onClick={() => switchTab(isRegister ? 'login' : 'register')}
            >
              {isRegister
                ? lang === 'vi'
                  ? 'Đăng nhập'
                  : 'Sign in'
                : lang === 'vi'
                  ? 'Đăng ký ngay'
                  : 'Create one'}
            </button>
          </div>
          <p className="auth-offline-note">
            {lang === 'vi'
              ? 'Chế độ chơi trên máy vẫn hoạt động bình thường khi chưa đăng nhập.'
              : 'Local offline play always works without signing in.'}
          </p>
        </div>
      </div>
    </div>
  )
}
