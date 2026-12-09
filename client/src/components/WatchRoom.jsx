import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { API_ORIGIN, apiRequest } from '../lib/api'

let youtubeApiPromise

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (youtubeApiPromise) return youtubeApiPromise

  youtubeApiPromise = new Promise((resolve, reject) => {
    const previousCallback = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previousCallback?.()
      resolve(window.YT)
    }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => reject(new Error('Could not load the YouTube player API.'))
    document.head.appendChild(script)
  })
  return youtubeApiPromise
}

function extractYouTubeVideoId(value) {
  try {
    const rawUrl = value.trim()
    const url = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://' + rawUrl)
    const host = url.hostname.replace(/^www\./, '')
    if (host === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0] || ''
    if (host !== 'youtube.com' && !host.endsWith('.youtube.com') && host !== 'youtube-nocookie.com') return ''
    return url.searchParams.get('v') || url.pathname.match(/\/(?:embed|shorts|live)\/([^/?]+)/)?.[1] || ''
  } catch {
    return ''
  }
}

function displayTime(totalSeconds = 0) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

export default function WatchRoom({ room, title, user, token, onLeave }) {
  const videoRef = useRef(null)
  const videoShellRef = useRef(null)
  const youtubeMountRef = useRef(null)
  const youtubePlayerRef = useRef(null)
  const suppressYouTubeEventsRef = useRef(false)
  const suppressYouTubeTimerRef = useRef(null)
  const socketRef = useRef(null)
  const initialMode = room.mediaMode || (title?.videoAssetUrl ? 'file' : 'youtube')
  const [connected, setConnected] = useState(false)
  const [mediaMode, setMediaMode] = useState(initialMode)
  const [youtubeVideoId, setYoutubeVideoId] = useState(room.youtubeVideoId || '')
  const [youtubeUrl, setYoutubeUrl] = useState(room.youtubeVideoId ? 'https://www.youtube.com/watch?v=' + room.youtubeVideoId : '')
  const [youtubePlayerReady, setYoutubePlayerReady] = useState(false)
  const [autoplayBlocked, setAutoplayBlocked] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [playerDuration, setPlayerDuration] = useState(0)
  const [switchingMedia, setSwitchingMedia] = useState(false)
  const [playback, setPlayback] = useState(room.playback || { state: 'paused', positionSeconds: 0 })
  const [messages, setMessages] = useState([])
  const [messageText, setMessageText] = useState('')
  const [roomNotice, setRoomNotice] = useState('Connecting to your room…')
  const [activeTab, setActiveTab] = useState('chat')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState(null)
  const [assistantError, setAssistantError] = useState('')
  const assistantRequestIdRef = useRef(0)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [position, setPosition] = useState(room.playback?.positionSeconds || 0)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [friends, setFriends] = useState([])
  const [friendsLoading, setFriendsLoading] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [invitedFriends, setInvitedFriends] = useState([])
  const [invitingId, setInvitingId] = useState('')

  const roomId = room._id || room.id
  const duration = mediaMode === 'youtube' && playerDuration > 0 ? playerDuration : Math.max(60, title?.durationSeconds || 600)
  const isHost = String(room.hostUserId?._id || room.hostUserId) === String(user.id)
  const progress = useMemo(() => Math.min(100, (playback.positionSeconds / duration) * 100), [playback.positionSeconds, duration])
  const playbackRef = useRef(playback)
  const mediaModeRef = useRef(mediaMode)
  useEffect(() => {
    playbackRef.current = playback
    mediaModeRef.current = mediaMode
  }, [playback, mediaMode])

  useEffect(() => {
    const syncFullscreenState = () => setIsFullscreen(document.fullscreenElement === videoShellRef.current)
    const handleFullscreenEscape = (event) => {
      if (event.key === 'Escape' && !document.fullscreenElement) setIsFullscreen(false)
    }
    document.addEventListener('fullscreenchange', syncFullscreenState)
    window.addEventListener('keydown', handleFullscreenEscape)
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState)
      window.removeEventListener('keydown', handleFullscreenEscape)
    }
  }, [])

  useEffect(() => {
    if (!isFullscreen || document.fullscreenElement) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [isFullscreen])

  const emitPlayback = useCallback((state, nextPosition = playbackRef.current.positionSeconds) => {
    if (!socketRef.current || !isHost) return
    socketRef.current.emit('room.playback.update', {
      watchSpaceId: roomId,
      state,
      positionSeconds: nextPosition,
    }, (result) => {
      if (!result?.ok) setError(result?.error || 'Playback update failed.')
      else setError('')
    })
  }, [isHost, roomId])

  function suppressYouTubeEventsFor(milliseconds = 700) {
    suppressYouTubeEventsRef.current = true
    window.clearTimeout(suppressYouTubeTimerRef.current)
    suppressYouTubeTimerRef.current = window.setTimeout(() => {
      suppressYouTubeEventsRef.current = false
    }, milliseconds)
  }

  function syncYouTubePlayback(nextPlayback) {
    const player = youtubePlayerRef.current
    if (!player || typeof player.getCurrentTime !== 'function') return
    suppressYouTubeEventsFor()
    const nextPosition = Math.max(0, Number(nextPlayback.positionSeconds) || 0)
    if (Math.abs(player.getCurrentTime() - nextPosition) > 1.5) player.seekTo(nextPosition, true)
    if (nextPlayback.state === 'playing') player.playVideo()
    else if (nextPlayback.state === 'paused') player.pauseVideo()
  }

  useEffect(() => {
    let mounted = true
    const connection = io(API_ORIGIN, { auth: { token } })
    socketRef.current = connection

    apiRequest(`/watch-spaces/${roomId}/messages`, { token })
      .then((result) => { if (mounted) setMessages(result.messages || []) })
      .catch((requestError) => { if (mounted) setError(requestError.message) })

    connection.on('connect', () => {
      setConnected(true)
      connection.emit('room:join', { watchSpaceId: roomId }, (result) => {
        if (!mounted) return
        if (result?.ok) {
          setPlayback(result.playback)
          setPosition(result.playback.positionSeconds)
          if (result.mediaMode) setMediaMode(result.mediaMode)
          if (typeof result.youtubeVideoId === 'string') {
            setYoutubeVideoId(result.youtubeVideoId)
            setYoutubeUrl(result.youtubeVideoId ? 'https://www.youtube.com/watch?v=' + result.youtubeVideoId : '')
          }
          setRoomNotice('Your room is live. Share the code to bring everyone in.')
        } else {
          setRoomNotice(result?.error || 'Could not join this room.')
        }
      })
    })
    connection.on('disconnect', () => {
      setConnected(false)
      setRoomNotice('Connection paused. Reconnecting…')
    })
    connection.on('connect_error', (connectionError) => {
      setConnected(false)
      setRoomNotice(connectionError.message || 'Could not connect to the room.')
    })
    connection.on('room.playback.update', (event) => {
      if (!event.playback) return
      setPlayback(event.playback)
      setPosition(event.playback.positionSeconds)
      if (mediaModeRef.current === 'youtube' && String(event.issuedBy) !== String(user.id)) {
        syncYouTubePlayback(event.playback)
      }
    })
    connection.on('room.media.update', (event) => {
      if (event.watchSpaceId !== roomId) return
      assistantRequestIdRef.current += 1
      setMediaMode(event.mediaMode)
      setYoutubeVideoId(event.youtubeVideoId || '')
      setYoutubeUrl(event.youtubeVideoId ? 'https://www.youtube.com/watch?v=' + event.youtubeVideoId : '')
      setPlayerDuration(0)
      setAnswer(null)
      setAssistantError('')
      setSending(false)
    })
    connection.on('room.chat.message', (message) => {
      setMessages((current) => [...current, message].slice(-100))
    })
    connection.on('room.presence.update', (event) => {
      setRoomNotice(`${event.action === 'joined' ? 'Someone joined' : 'Someone left'} the room.`)
    })
    connection.on('room.variation.voteOpen', () => setRoomNotice('A group choice is open in the room.'))
    connection.on('room.variation.applied', (event) => {
      setRoomNotice(event.winnerOptionId ? `The group chose ${event.winnerOptionId}.` : 'The group vote closed without a choice.')
    })
    connection.on('room.session.ended', () => setRoomNotice('The host ended this watch party.'))

    return () => {
      mounted = false
      connection.disconnect()
      socketRef.current = null
    }
  }, [roomId, token, user.id])

  useEffect(() => {
    if (playback.state !== 'playing' || (mediaMode === 'file' && title?.videoAssetUrl)) return undefined
    const timer = window.setInterval(() => {
      if (mediaMode === 'youtube' && youtubePlayerRef.current?.getCurrentTime) {
        const currentTime = youtubePlayerRef.current.getCurrentTime()
        setPlayback((current) => ({ ...current, positionSeconds: currentTime }))
        setPosition(currentTime)
      } else {
        setPlayback((current) => ({ ...current, positionSeconds: Math.min(duration, current.positionSeconds + 1) }))
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [playback.state, duration, mediaMode, title?.videoAssetUrl])

  useEffect(() => {
    const video = videoRef.current
    if (mediaMode !== 'file' || !video || !title?.videoAssetUrl) return
    if (Math.abs(video.currentTime - playback.positionSeconds) > 0.7) {
      video.currentTime = playback.positionSeconds
    }
    if (playback.state === 'playing') video.play().catch(() => {})
    else video.pause()
  }, [playback.state, playback.positionSeconds, mediaMode, title?.videoAssetUrl])

  useEffect(() => {
    if (mediaMode !== 'youtube' || !youtubeVideoId || !youtubeMountRef.current) {
      setYoutubePlayerReady(false)
      return undefined
    }

    let active = true
    let player = null
    const mount = youtubeMountRef.current
    loadYouTubeApi()
      .then((YT) => {
        if (!active) return
        mount.replaceChildren()
        const target = document.createElement('div')
        mount.appendChild(target)
        const bounds = mount.getBoundingClientRect()
        player = new YT.Player(target, {
          width: Math.max(200, Math.round(bounds.width)),
          height: Math.max(200, Math.round(bounds.height)),
          videoId: youtubeVideoId,
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady(event) {
              if (!active) return
              youtubePlayerRef.current = event.target
              setYoutubePlayerReady(true)
              setAutoplayBlocked(false)
              setPlayerDuration(event.target.getDuration() || 0)
              syncYouTubePlayback(playbackRef.current)
            },
            onStateChange(event) {
              const states = window.YT?.PlayerState
              if (suppressYouTubeEventsRef.current) return
              const state = event.data === states?.PLAYING ? 'playing'
                : event.data === states?.PAUSED || event.data === states?.ENDED ? 'paused'
                  : null
              if (!isHost) {
                if (state && state !== playbackRef.current.state) {
                  window.setTimeout(() => syncYouTubePlayback(playbackRef.current), 100)
                }
                return
              }
              if (state) emitPlayback(state, event.target.getCurrentTime())
            },
            onAutoplayBlocked() {
              if (!isHost) {
                setAutoplayBlocked(true)
                setRoomNotice('Your browser paused automatic playback. Sync when you are ready.')
              }
            },
            onError() {
              if (active) setError('This YouTube video cannot be embedded. Try another video link.')
            },
          },
        })
      })
      .catch((requestError) => { if (active) setError(requestError.message) })

    return () => {
      active = false
      window.clearTimeout(suppressYouTubeTimerRef.current)
      if (player) player.destroy()
      if (youtubePlayerRef.current === player) youtubePlayerRef.current = null
      mount.replaceChildren()
      setYoutubePlayerReady(false)
      setPlayerDuration(0)
    }
  }, [mediaMode, youtubeVideoId, isHost, roomId, emitPlayback])

  function updateRoomMedia(nextMode, nextVideoId = '') {
    if (!socketRef.current || !isHost) return
    setSwitchingMedia(true)
    setError('')
    socketRef.current.emit('room.media.update', {
      watchSpaceId: roomId,
      mediaMode: nextMode,
      youtubeVideoId: nextMode === 'youtube' ? nextVideoId : '',
    }, (result) => {
      setSwitchingMedia(false)
      if (!result?.ok) setError(result?.error || 'Could not update the room video.')
    })
  }

  function loadYouTubeVideo(event) {
    event.preventDefault()
    const videoId = extractYouTubeVideoId(youtubeUrl)
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      setError('Paste a valid YouTube watch, share, shorts, or embed URL.')
      return
    }
    updateRoomMedia('youtube', videoId)
  }

  function togglePlayback() {
    if (mediaMode === 'youtube') {
      if (!isHost || !youtubePlayerRef.current) return
      if (playback.state === 'playing') youtubePlayerRef.current.pauseVideo()
      else youtubePlayerRef.current.playVideo()
      return
    }
    emitPlayback(playback.state === 'playing' ? 'paused' : 'playing')
  }

  function syncGuestYouTubePlayer() {
    syncYouTubePlayback(playbackRef.current)
    setAutoplayBlocked(false)
  }

  async function toggleFullscreen() {
    const shell = videoShellRef.current
    if (!shell) return
    if (isFullscreen) {
      if (document.fullscreenElement === shell) {
        try {
          await document.exitFullscreen()
        } catch {
          setIsFullscreen(false)
        }
      } else setIsFullscreen(false)
      return
    }
    try {
      if (shell.requestFullscreen) await shell.requestFullscreen()
      else setIsFullscreen(true)
    } catch {
      setIsFullscreen(true)
    }
  }

  function handleSeek(event) {
    const nextPosition = Number(event.target.value)
    setPosition(nextPosition)
    setPlayback((current) => ({ ...current, positionSeconds: nextPosition }))
  }

  function handleVideoTimeUpdate(event) {
    const currentTime = event.currentTarget.currentTime
    setPlayback((current) => ({ ...current, positionSeconds: currentTime }))
    setPosition(currentTime)
  }

  function finishSeek() {
    if (mediaMode === 'youtube' && youtubePlayerRef.current) {
      suppressYouTubeEventsFor()
      youtubePlayerRef.current.seekTo(position, true)
      emitPlayback('seeking', position)
      window.setTimeout(() => emitPlayback(playback.state === 'playing' ? 'playing' : 'paused', position), 100)
      return
    }
    emitPlayback('seeking', position)
    window.setTimeout(() => emitPlayback(playback.state === 'playing' ? 'playing' : 'paused', position), 80)
  }

  function sendMessage(event) {
    event.preventDefault()
    const body = messageText.trim()
    if (!body || !socketRef.current) return
    socketRef.current.emit('room.chat.message', { watchSpaceId: roomId, body, tsSeconds: playback.positionSeconds }, (result) => {
      if (!result?.ok) setError(result?.error || 'Message could not be sent.')
      else {
        setMessageText('')
        setError('')
      }
    })
  }

  async function askQuestion(event) {
    event.preventDefault()
    if (!question.trim()) return
    const requestId = ++assistantRequestIdRef.current
    setSending(true)
    setAssistantError('')
    setAnswer(null)
    try {
      const result = await apiRequest(`/watch-spaces/${roomId}/ai/ask`, {
        method: 'POST',
        token,
        body: JSON.stringify({ question, currentTs: playback.positionSeconds }),
      })
      if (requestId !== assistantRequestIdRef.current) return
      setAnswer(result)
      setQuestion('')
    } catch (requestError) {
      if (requestId === assistantRequestIdRef.current) setAssistantError(requestError.message)
    } finally {
      if (requestId === assistantRequestIdRef.current) setSending(false)
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(room.inviteCode)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setRoomNotice(`Invite code: ${room.inviteCode}`)
    }
  }

  async function openFriendInvites() {
    setInviteOpen(true)
    setInviteError('')
    setFriendsLoading(true)
    try {
      const result = await apiRequest('/friends', { token })
      setFriends(result.friends || [])
    } catch (requestError) {
      setInviteError(requestError.message)
    } finally {
      setFriendsLoading(false)
    }
  }

  async function inviteFriend(friend) {
    setInvitingId(friend.id)
    setInviteError('')
    try {
      await apiRequest('/watch-spaces/' + roomId + '/invites', {
        method: 'POST',
        token,
        body: JSON.stringify({ friendId: friend.id }),
      })
      setInvitedFriends((current) => current.includes(friend.id) ? current : [...current, friend.id])
    } catch (requestError) {
      setInviteError(requestError.message)
    } finally {
      setInvitingId('')
    }
  }

  return (
    <main className="room-page">
      <header className="room-topbar">
        <button className="back-button room-back-button" type="button" onClick={onLeave}><span aria-hidden="true">←</span><span>Back</span></button>
        <div className="room-top-meta"><span className="room-live"><i /> {connected ? 'IN THE ROOM' : 'RECONNECTING'}</span><span className="room-divider" /> <span>{room.name || 'Movie night'}</span></div>
        <div className="room-header-actions">
          <button className="button button-outline" type="button" onClick={openFriendInvites}>Invite friends</button>
        </div>
      </header>

      <div className="room-layout">
        <section className="player-column">
          <div className="room-heading-row">
            <div><p className="eyebrow">A LITTLE BETTER TOGETHER</p><h1>{title?.name || room.name || 'Your watch party'}</h1></div>
            <div className="room-viewers"><span className="avatar avatar-small">{user.name?.slice(0, 1).toUpperCase()}</span><span>You’re watching with <strong>your people</strong></span></div>
          </div>

          <div className="media-mode-row">
            {isHost ? (
              <div className="media-mode-switch" role="group" aria-label="Viewing mode">
                <button className={mediaMode === 'youtube' ? 'selected' : ''} type="button" disabled={switchingMedia || mediaMode === 'youtube'} onClick={() => updateRoomMedia('youtube', youtubeVideoId)}>YouTube</button>
                <button className={mediaMode === 'netflix' ? 'selected' : ''} type="button" disabled={switchingMedia || mediaMode === 'netflix'} onClick={() => updateRoomMedia('netflix')}>Netflix watch-along</button>
                {title?.videoAssetUrl && <button className={mediaMode === 'file' ? 'selected' : ''} type="button" disabled={switchingMedia || mediaMode === 'file'} onClick={() => updateRoomMedia('file')}>Title video</button>}
              </div>
            ) : <span className="mode-readonly">{mediaMode === 'netflix' ? 'Netflix watch-along' : mediaMode === 'file' ? 'Title video' : 'YouTube'}</span>}
            <span>{isHost ? 'You control playback for everyone.' : 'Playback is controlled by the host.'}</span>
          </div>

          <section ref={videoShellRef} className={'video-shell' + (mediaMode === 'netflix' ? ' video-shell-netflix' : mediaMode === 'youtube' && youtubeVideoId ? ' video-shell-youtube' : '') + (isFullscreen && !document.fullscreenElement ? ' video-shell-app-fullscreen' : '')} aria-label="Watch party player">
            {mediaMode === 'youtube' && youtubeVideoId ? (
              <>
                <div className={'youtube-player-frame' + (!isHost ? ' youtube-player-frame-locked' : '')} ref={youtubeMountRef} aria-label="Synchronized YouTube player" />
                {autoplayBlocked && !isHost && <button className="youtube-guest-sync" type="button" onClick={syncGuestYouTubePlayer}>Sync with host</button>}
              </>
            ) : mediaMode === 'netflix' ? (
              <div className="netflix-watchalong">
                <span className="netflix-mode-mark" aria-hidden="true">N</span>
                <p className="eyebrow">NETFLIX WATCH-ALONG</p>
                <h2>Watch Netflix in another tab.</h2>
                <p className="netflix-intro">Netflix stays outside Watchspace. Keep this room open for chat and shared playback cues.</p>
                <a className="button button-primary" href="https://www.netflix.com/browse" target="_blank" rel="noreferrer">Open Netflix in a new tab <span aria-hidden="true">↗</span></a>
                <ol className="netflix-steps">
                  <li>Everyone opens the same title in Netflix and gets ready at the start.</li>
                  <li>The host uses the controls below and tells the room when to play or pause.</li>
                  <li>When the host seeks, match the shared time shown below in Netflix.</li>
                </ol>
                <div className="netflix-shared-time"><div><span>SHARED ROOM TIME</span><small>{playback.state === 'playing' ? 'Playing with host' : 'Paused with host'}</small></div><strong>{displayTime(playback.positionSeconds)}</strong></div>
              </div>
            ) : mediaMode === 'file' && title?.videoAssetUrl ? (
              <video ref={videoRef} className="video-element" src={title.videoAssetUrl} controls={false} playsInline onTimeUpdate={handleVideoTimeUpdate} />
            ) : (
              <div className="video-placeholder">
                <div className="video-vignette" />
                <div className="video-scene-orb" />
                <div className="video-scene-horizon" />
                <div className="video-scene-copy">
                  <span>{mediaMode === 'youtube' ? 'YOUTUBE WATCH PARTY' : 'WATCHSPACE ORIGINAL'}</span>
                  <strong>{mediaMode === 'youtube' ? 'Choose a video together.' : title?.name || 'The room is yours'}</strong>
                  <small>{mediaMode === 'youtube' ? (isHost ? 'Paste a YouTube link below to load it for everyone.' : 'Waiting for the host to choose a YouTube video.') : 'A story is better when you share the moment.'}</small>
                </div>
              </div>
            )}
            <button className="fullscreen-toggle" type="button" onClick={toggleFullscreen} aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}>
              {isFullscreen ? '⤢' : '⛶'}
            </button>
          </section>

          {mediaMode === 'youtube' && isHost && (
            <form className="youtube-link-form" onSubmit={loadYouTubeVideo}>
              <label htmlFor="youtube-link">YouTube video link</label>
              <input id="youtube-link" type="url" value={youtubeUrl} onChange={(event) => setYoutubeUrl(event.target.value)} placeholder="Paste a YouTube URL" maxLength={300} required />
              <button className="button button-primary" type="submit" disabled={!connected || switchingMedia}>{switchingMedia ? 'Updating…' : youtubeVideoId ? 'Change video' : 'Load video'} <span aria-hidden="true">→</span></button>
            </form>
          )}

          {isHost ? (
            <div className="player-controls">
              <button className="play-control" type="button" onClick={togglePlayback} disabled={!connected || (mediaMode === 'youtube' && !youtubePlayerReady)} aria-label={playback.state === 'playing' ? 'Pause' : 'Play'}>
                {playback.state === 'playing' ? 'Ⅱ' : '▶'}
              </button>
              <span className="time-current">{displayTime(playback.positionSeconds)}</span>
              <input className="seek-bar" type="range" min="0" max={duration} value={Math.min(duration, position)} onChange={handleSeek} onPointerUp={finishSeek} onKeyUp={finishSeek} aria-label="Playback position" disabled={mediaMode === 'youtube' && !youtubePlayerReady} style={{ '--seek-progress': `${progress}%` }} />
              <span className="time-total">{displayTime(duration)}</span>
              <span className="sync-label"><i /> {youtubePlayerReady || mediaMode !== 'youtube' ? 'SYNCED' : 'PLAYER LOADING'}</span>
            </div>
          ) : mediaMode !== 'netflix' && (
            <div className="guest-playback-status" aria-live="polite">
              <span><i className={playback.state === 'playing' ? 'playing' : ''} />{playback.state === 'playing' ? 'Playing with host' : 'Paused with host'}</span>
              <strong>{displayTime(playback.positionSeconds)} / {displayTime(duration)}</strong>
            </div>
          )}

          <div className="room-details-row">
            <div className="room-notice"><span className="notice-spark">✳</span><span>{roomNotice}</span></div>
            <button className="invite-share" type="button" onClick={copyInvite}><span>ROOM CODE</span><strong>{copied ? 'COPIED' : room.inviteCode}</strong><span aria-hidden="true">{copied ? '✓' : '↗'}</span></button>
          </div>
        </section>

        <aside className="room-side-panel">
          <div className="room-side-head"><div><p className="eyebrow">THE GOOD COMPANY</p><h2>Room activity</h2></div><span className="room-count"><i /> {connected ? 'Live' : 'Offline'}</span></div>
          <div className="activity-tabs" role="tablist" aria-label="Room panel">
            <button type="button" role="tab" aria-selected={activeTab === 'chat'} className={activeTab === 'chat' ? 'selected' : ''} onClick={() => setActiveTab('chat')}>Chat <span>{messages.length}</span></button>
            <button type="button" role="tab" aria-selected={activeTab === 'copilot'} className={activeTab === 'copilot' ? 'selected' : ''} onClick={() => setActiveTab('copilot')}>AI assistant</button>
          </div>

          {activeTab === 'chat' ? (
            <>
              <div className="chat-feed" aria-live="polite">
                {messages.length ? messages.map((message, index) => {
                  const messageUser = message.userId
                  const isMe = String(messageUser?._id || messageUser) === String(user.id)
                  const name = message.name || messageUser?.name || (isMe ? 'You' : 'Watcher')
                  return (
                    <article className={`chat-message${isMe ? ' own-message' : ''}`} key={message.messageId || message._id || `${message.createdAt}-${index}`}>
                      <div className="chat-avatar">{name.slice(0, 1).toUpperCase()}</div>
                      <div className="chat-message-content"><div className="chat-message-meta"><strong>{isMe ? 'You' : name}</strong><time>{displayTime(message.tsSeconds)}</time></div><p>{message.body}</p></div>
                    </article>
                  )
                }) : (
                  <div className="chat-empty"><span>✳</span><p>The room is quiet.<br />Start the conversation.</p></div>
                )}
              </div>
              <form className="chat-form" onSubmit={sendMessage}>
                <input value={messageText} onChange={(event) => setMessageText(event.target.value)} placeholder="Say something…" maxLength={1000} aria-label="Chat message" />
                <button type="submit" aria-label="Send message" disabled={!messageText.trim() || !connected}>↑</button>
              </form>
            </>
          ) : (
            <div className="copilot-panel">
              <div className="copilot-intro"><span className="copilot-icon">✳</span><p>Only verified notes for this room and selected video can support an answer. Watchspace can’t inspect YouTube or Netflix playback directly.</p></div>
              <div className="assistant-suggestions" aria-label="Suggested questions">
                <button type="button" onClick={() => setQuestion('Who is the main character?')}>Who is the main character?</button>
                <button type="button" onClick={() => setQuestion('What clue should I notice here?')}>What clue should I notice?</button>
              </div>
              <form className="copilot-form" onSubmit={askQuestion}>
                <textarea value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Who just walked in?" rows="3" maxLength={500} />
                <button className="button button-primary" type="submit" disabled={sending || !question.trim()}>{sending ? 'Thinking…' : 'Ask AI'} <span aria-hidden="true">→</span></button>
              </form>
              {assistantError && <p className="assistant-error" role="alert">{assistantError}</p>}
              {answer && <div className={'answer-card' + (answer.status === 'answered' ? '' : ' answer-card-unavailable')}>
                <span className="eyebrow">{answer.status === 'answered' ? 'VERIFIED VIDEO NOTES' : answer.status === 'no_match' ? 'NO SUPPORTING NOTES' : 'VIDEO ANALYSIS UNAVAILABLE'}</span>
                <p>{answer.answer}</p>
                {answer.status === 'answered' && <small>{answer.sourceEvents.length} verified note{answer.sourceEvents.length === 1 ? '' : 's'} · {displayTime(playback.positionSeconds)}</small>}
              </div>}
            </div>
          )}
          {error && <p className="room-error" role="alert">{error}</p>}
        </aside>
      </div>

      {inviteOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setInviteOpen(false) }}>
          <section className="join-modal friends-invite-modal" role="dialog" aria-modal="true" aria-labelledby="invite-friends-title">
            <button className="modal-close" type="button" onClick={() => setInviteOpen(false)} aria-label="Close">×</button>
            <p className="eyebrow">BRING YOUR PEOPLE IN</p>
            <h2 id="invite-friends-title">Invite friends</h2>
            <p className="muted">They’ll get an invitation and can join this party without entering a code.</p>
            {inviteError && <p className="form-error" role="alert">{inviteError}</p>}
            {friendsLoading ? <div className="loading-row"><span className="loader" /> Loading your friends…</div> : friends.length ? (
              <div className="invite-friend-list">
                {friends.map((friend) => {
                  const alreadyInvited = invitedFriends.includes(friend.id)
                  return (
                    <div className="invite-friend-row" key={friend.id}>
                      <span className="person-avatar" aria-hidden="true">{friend.name?.slice(0, 1).toUpperCase() || '?'}</span>
                      <div className="person-copy"><strong>{friend.name}</strong><span>{friend.email || 'Watchspace friend'}</span></div>
                      <button className="button button-outline" type="button" disabled={alreadyInvited || invitingId === friend.id} onClick={() => inviteFriend(friend)}>
                        {invitingId === friend.id ? 'Sending…' : alreadyInvited ? 'Invite sent' : 'Invite'}
                      </button>
                    </div>
                  )
                })}
              </div>
            ) : <div className="empty-state"><h3>No friends to invite yet</h3><p>Add a friend from the Friends page, then come back here to send a direct invitation.</p></div>}
            <button className="text-button invite-code-fallback" type="button" onClick={copyInvite}>{copied ? 'Room code copied' : 'Or copy the room code'}</button>
          </section>
        </div>
      )}
    </main>
  )
}
