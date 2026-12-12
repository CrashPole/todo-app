// Sign in, create an account, or reset a password. Same Supabase accounts as the
// classic app (classic/src/views/auth.js). A successful sign-in is picked up by the
// onAuthStateChange listener in App.tsx.
import { Eye, EyeOff } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { isDesktop } from '../lib/desktop.ts'
import { isNativeApp } from '../lib/native.ts'
import { supabase } from '../lib/supabase.ts'

type Mode = 'signin' | 'signup' | 'reset'

/** Where links in emails lead. They open in a browser, so from the desktop app that is the website. */
const appUrl = () =>
  isDesktop || isNativeApp ? 'https://kuteos.com/next/' : new URL(import.meta.env.BASE_URL, window.location.origin).toString()

export function Auth() {
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; ok?: boolean } | null>(null)

  const switchTo = (next: Mode) => {
    setMode(next)
    setMessage(null)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setMessage(null)
    const address = email.trim()
    if (!address) return setMessage({ text: 'Please enter your email.' })
    setBusy(true)
    try {
      if (mode === 'signin') {
        if (!password) return setMessage({ text: 'Please enter your password.' })
        const { error } = await supabase.auth.signInWithPassword({ email: address, password })
        if (error) {
          setMessage({
            text: error.message === 'Invalid login credentials' ? 'Incorrect email or password.' : error.message,
          })
        }
      } else if (mode === 'signup') {
        if (password.length < 6) return setMessage({ text: 'Password must be at least 6 characters.' })
        if (password !== confirm) return setMessage({ text: 'Passwords do not match.' })
        const { error } = await supabase.auth.signUp({
          email: address,
          password,
          options: { emailRedirectTo: appUrl() },
        })
        if (error) setMessage({ text: error.message })
        else setMessage({ text: 'Account created. Check your email to confirm it, then sign in.', ok: true })
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: appUrl() })
        if (error) setMessage({ text: error.message })
        else setMessage({ text: 'Reset link sent. Check your inbox.', ok: true })
      }
    } finally {
      setBusy(false)
    }
  }

  const title = mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Reset password'
  const action = mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'

  return (
    <main className="auth">
      <div className="auth-card">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={36} height={36} />
          <span>Kuteos</span>
        </div>
        <p className="auth-tagline">Dump everything on your mind. Kuteos sorts it.</p>

        {mode !== 'reset' && (
          <div className="segmented" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => switchTo('signin')}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchTo('signup')}
            >
              Create account
            </button>
          </div>
        )}

        <form onSubmit={submit} noValidate aria-label={title}>
          {mode === 'reset' && (
            <p className="muted">Enter your email and we'll send you a link to set a new password.</p>
          )}
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoFocus
            />
          </label>

          {mode !== 'reset' && (
            <label className="field">
              <span className="field-row">
                Password
                {mode === 'signin' && (
                  <button type="button" className="link" onClick={() => switchTo('reset')}>
                    Forgot password?
                  </button>
                )}
              </span>
              <span className="password">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : ''}
                />
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </label>
          )}

          {mode === 'signup' && (
            <label className="field">
              <span>Confirm password</span>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
          )}

          {message && (
            <p className={message.ok ? 'form-msg ok' : 'form-msg'} role="status">
              {message.text}
            </p>
          )}

          <button type="submit" className="primary wide" disabled={busy}>
            {busy ? 'Please wait…' : action}
          </button>
          {mode === 'reset' && (
            <button type="button" className="link center" onClick={() => switchTo('signin')}>
              Back to sign in
            </button>
          )}
        </form>
      </div>
    </main>
  )
}

/** Shown after following a password-reset link: choose a new password. */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password.length < 6) return setMessage('Password must be at least 6 characters.')
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) setMessage(error.message)
    else onDone()
  }

  return (
    <main className="auth">
      <div className="auth-card">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={36} height={36} />
          <span>Kuteos</span>
        </div>
        <form onSubmit={submit} noValidate aria-label="Set a new password">
          <p className="muted">Choose a new password for your account.</p>
          <label className="field">
            <span>New password</span>
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
          </label>
          {message && <p className="form-msg">{message}</p>}
          <button type="submit" className="primary wide" disabled={busy}>
            {busy ? 'Please wait…' : 'Save password'}
          </button>
        </form>
      </div>
    </main>
  )
}
