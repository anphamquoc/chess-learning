export interface AuthUser {
  id: string
  email: string
  displayName: string
}

export interface SessionStatus {
  user: AuthUser | null
  configured: boolean
}

export async function fetchCurrentUser(): Promise<SessionStatus> {
  try {
    const res = await fetch('/api/auth?action=me', {
      method: 'GET',
      credentials: 'same-origin',
    })
    if (res.status === 503) {
      return { user: null, configured: false }
    }
    if (!res.ok) {
      return { user: null, configured: true }
    }
    const payload = (await res.json()) as { authenticated?: boolean; user?: AuthUser | null }
    return {
      user: payload.authenticated && payload.user ? payload.user : null,
      configured: true,
    }
  } catch {
    return { user: null, configured: false }
  }
}

export async function loginAccount(input: { email: string; password: string }): Promise<AuthUser> {
  const res = await fetch('/api/auth?action=login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json().catch(() => null)) as { user?: AuthUser; error?: string } | null
  if (!res.ok || !payload?.user) {
    throw new Error(payload?.error ?? 'login_failed')
  }
  return payload.user
}

export async function registerAccount(input: {
  email: string
  password: string
  displayName: string
}): Promise<AuthUser> {
  const res = await fetch('/api/auth?action=register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const payload = (await res.json().catch(() => null)) as { user?: AuthUser; error?: string } | null
  if (!res.ok || !payload?.user) {
    throw new Error(payload?.error ?? 'register_failed')
  }
  return payload.user
}

export async function logoutAccount(): Promise<void> {
  await fetch('/api/auth?action=logout', {
    method: 'POST',
    credentials: 'same-origin',
  }).catch(() => {})
}
