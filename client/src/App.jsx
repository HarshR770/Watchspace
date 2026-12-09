import { useCallback, useEffect, useState } from 'react'
import AuthScreen from './components/AuthScreen'
import Dashboard from './components/Dashboard'
import WatchRoom from './components/WatchRoom'
import { apiRequest } from './lib/api'
import './App.css'

function LoadingScreen() {
  return (
    <main className="app-loading">
      <span className="brand-mark">W</span>
      <span className="loader" />
      <p>Making a little room…</p>
    </main>
  )
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem('watchspace-token'))
  const [user, setUser] = useState(null)
  const [titles, setTitles] = useState([])
  const [recommendations, setRecommendations] = useState([])
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem('watchspace-token')))
  const [appError, setAppError] = useState('')
  const [activeRoom, setActiveRoom] = useState(null)

  const loadLibrary = useCallback(async (authToken) => {
    const [titleResult, recommendationResult] = await Promise.all([
      apiRequest('/titles', { token: authToken }),
      apiRequest('/recommendations', { token: authToken }),
    ])
    setTitles(titleResult.titles || [])
    setRecommendations(recommendationResult.recommendations || [])
  }, [])

  useEffect(() => {
    let current = true
    if (!token) return undefined

    async function loadAccount() {
      setLoading(true)
      try {
        const profile = await apiRequest('/auth/myprofile', { token })
        if (!current) return
        setUser(profile.user)
        await loadLibrary(token)
        if (current) setAppError('')
      } catch (error) {
        if (!current) return
        if (error.message.includes('token') || error.message.includes('Authentication')) {
          localStorage.removeItem('watchspace-token')
          setToken(null)
          setUser(null)
        } else {
          setAppError(error.message)
        }
      } finally {
        if (current) setLoading(false)
      }
    }

    loadAccount()
    return () => { current = false }
  }, [token, loadLibrary])

  function handleAuthenticated(newToken) {
    localStorage.setItem('watchspace-token', newToken)
    setToken(newToken)
    setLoading(true)
  }

  function handleLogout() {
    localStorage.removeItem('watchspace-token')
    setToken(null)
    setUser(null)
    setLoading(false)
    setActiveRoom(null)
    setTitles([])
    setRecommendations([])
  }

  function handleUserUpdated(updatedUser) {
    setUser((current) => ({ ...current, ...updatedUser }))
  }

  async function createRoom(title) {
    setAppError('')
    try {
      const result = await apiRequest('/watch-spaces', {
        method: 'POST',
        token,
        body: JSON.stringify({ titleId: title._id, name: `${title.name} night`, maxParticipants: 8 }),
      })
      setActiveRoom({ ...result.watchSpace, title })
    } catch (error) {
      setAppError(error.message)
    }
  }

  async function joinRoom(inviteCode) {
    const result = await apiRequest('/watch-spaces/join', {
      method: 'POST',
      token,
      body: JSON.stringify({ inviteCode }),
    })
    const roomId = result.watchSpace._id
    const details = await apiRequest(`/watch-spaces/${roomId}`, { token })
    const room = details.watchSpace
    setActiveRoom({ ...room, title: room.titleId })
  }

  if (loading) return <LoadingScreen />
  if (!token || !user) return <AuthScreen onAuthenticated={handleAuthenticated} />
  if (activeRoom) {
    return <WatchRoom room={activeRoom} title={activeRoom.title} user={user} token={token} onLeave={() => setActiveRoom(null)} />
  }

  return (
    <Dashboard
      user={user}
      token={token}
      titles={titles}
      recommendations={recommendations}
      loading={false}
      error={appError}
      onStartRoom={createRoom}
      onJoinRoom={joinRoom}
      onOpenRoom={(room) => setActiveRoom({ ...room, title: room.title || room.titleId })}
      onUserUpdated={handleUserUpdated}
      onLogout={handleLogout}
    />
  )
}

export default App
