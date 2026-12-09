import { useState } from 'react'
import { apiRequest } from '../lib/api'

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [guestLoading, setGuestLoading] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setLoading(true)

    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register'
      const body = mode === 'login' ? { email, password } : { name, email, password }
      const result = await apiRequest(path, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      onAuthenticated(result.token)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }

  async function handleGuestLogin() {
    setError('')
    setGuestLoading(true)
    try {
      const result = await apiRequest('/auth/guest', { method: 'POST' })
      onAuthenticated(result.token)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setGuestLoading(false)
    }
  }

  function changeMode(nextMode) {
    setMode(nextMode)
    setError('')
  }

  return (
    <main className="auth-page">
      <section className="auth-story">
        <div className="brand brand-large"><span className="brand-mark">W</span><span>watchspace</span></div>
        <div className="auth-art" aria-hidden="true">
          <span className="art-orbit orbit-one" />
          <span className="art-orbit orbit-two" />
          <span className="art-screen"><span /></span>
          <span className="art-light" />
        </div>
        <div className="auth-story-copy">
          <p className="eyebrow">A little closer, wherever you are</p>
          <h1>Good stories<br />are better shared.</h1>
          <p>Make a room, invite your people, and press play together.</p>
        </div>
        <div className="auth-story-footer"><span className="live-dot" /> Private rooms for your people</div>
      </section>

      <section className="auth-panel">
        <div className="mobile-brand brand"><span className="brand-mark">W</span><span>watchspace</span></div>
        <div className="auth-form-wrap">
          <p className="eyebrow">Welcome to your watch space</p>
          <h2>{mode === 'login' ? 'Sign in' : 'Create your account'}</h2>
          <p className="muted">{mode === 'login' ? 'Pick up where your group left off.' : 'Your next movie night starts here.'}</p>

          <div className="auth-tabs" role="tablist" aria-label="Account action">
            <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'selected' : ''} onClick={() => changeMode('login')}>Sign in</button>
            <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'selected' : ''} onClick={() => changeMode('register')}>Create account</button>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            {mode === 'register' && (
              <label>
                Your name
                <input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="How your friends know you" required />
              </label>
            )}
            <label>
              Email address
              <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required />
            </label>
            <label>
              Password
              <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === 'login' ? 'Your password' : 'At least 8 characters'} minLength={8} required />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-primary auth-submit" type="submit" disabled={loading}>
              {loading ? 'One moment…' : mode === 'login' ? 'Sign in to Watchspace' : 'Create account'}
              {!loading && <span aria-hidden="true">→</span>}
            </button>
          </form>
          <div className="auth-divider"><span>or</span></div>
          <button className="button button-guest" type="button" onClick={handleGuestLogin} disabled={guestLoading || loading}>
            <span>{guestLoading ? 'Opening a guest space…' : 'Continue as a guest'}</span>
            {!guestLoading && <span aria-hidden="true">↗</span>}
          </button>
          <p className="guest-note">Guest rooms work like usual. Your guest profile expires after seven days.</p>
          <p className="auth-note">Your watch history stays with your account. Room invites are only shared with people you choose.</p>
        </div>
        <div className="auth-bottom">Made for movie nights, not endless scrolling.</div>
      </section>
    </main>
  )
}
