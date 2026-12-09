import { useCallback, useEffect, useState } from 'react'
import { io } from 'socket.io-client'
import { API_ORIGIN, apiRequest } from '../lib/api'

const navigation = [
  { id: 'discover', label: 'Discover', icon: '⌂' },
  { id: 'parties', label: 'My watch parties', icon: '◷' },
  { id: 'friends', label: 'Friends', icon: '♡' },
  { id: 'profile', label: 'Profile', icon: '◉' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
]

function Poster({ title, index = 0 }) {
  const [imageFailed, setImageFailed] = useState(false)
  const hasImage = title.posterUrl && !imageFailed

  return (
    <div className={'poster poster-' + (index % 4)} aria-label={title.name + ' artwork'}>
      {hasImage && <img className="poster-image" src={title.posterUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} />}
      <span className="poster-shade" />
      <span className="poster-kicker">{title.contentType || title.genre?.[0] || 'Featured'}</span>
      <span className="poster-title">{title.name}</span>
      {title.releaseYear && <span className="poster-year">{title.releaseYear}</span>}
    </div>
  )
}

function TitleCard({ title, index, onStartRoom, recommendation }) {
  return (
    <article className="title-card">
      <Poster title={title} index={index} />
      <div className="title-card-info">
        <div className="title-card-copy">
          <h3>{title.name}</h3>
          <p>{title.genre?.slice(0, 2).join(' · ') || 'Feature'}{title.releaseYear ? ' · ' + title.releaseYear : ''}</p>
        </div>
        <button className="button button-outline card-play" type="button" onClick={() => onStartRoom(title)}>
          Start a party <span aria-hidden="true">→</span>
        </button>
      </div>
      {recommendation?.reasons?.[0] && <p className="recommendation-reason">{recommendation.reasons[0]}</p>}
    </article>
  )
}

function PersonAvatar({ name }) {
  return <span className="person-avatar" aria-hidden="true">{name?.slice(0, 1).toUpperCase() || '?'}</span>
}

export default function Dashboard({ user, token, titles, recommendations, loading, error, onStartRoom, onJoinRoom, onOpenRoom, onUserUpdated, onLogout }) {
  const [activePage, setActivePage] = useState('discover')
  const [pageHistory, setPageHistory] = useState([])
  const [showJoin, setShowJoin] = useState(false)
  const [inviteCode, setInviteCode] = useState('')
  const [joinError, setJoinError] = useState('')
  const [joining, setJoining] = useState(false)
  const [startingTitleId, setStartingTitleId] = useState('')
  const [notice, setNotice] = useState('')
  const [socialError, setSocialError] = useState('')
  const [friends, setFriends] = useState([])
  const [requests, setRequests] = useState({ received: [], sent: [] })
  const [invitations, setInvitations] = useState([])
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [watchSpaces, setWatchSpaces] = useState([])
  const [spacesLoading, setSpacesLoading] = useState(false)
  const [profileName, setProfileName] = useState(user.name || '')
  const [profileSaving, setProfileSaving] = useState(false)
  const [selectedFriend, setSelectedFriend] = useState(null)

  function navigateTo(page) {
    if (page !== activePage) setPageHistory((current) => [...current, activePage])
    setActivePage(page)
    setNotice('')
    if (page === 'parties') setSpacesLoading(true)
  }

  function goBack() {
    const previousPage = pageHistory.at(-1) || 'discover'
    setActivePage(previousPage)
    setPageHistory((current) => current.slice(0, -1))
    setNotice('')
  }

  const loadSocial = useCallback(async () => {
    try {
      const [friendResult, requestResult, invitationResult] = await Promise.all([
        apiRequest('/friends', { token }),
        apiRequest('/friends/requests', { token }),
        apiRequest('/friends/invitations', { token }),
      ])
      setFriends(friendResult.friends || [])
      setRequests({ received: requestResult.received || [], sent: requestResult.sent || [] })
      setInvitations(invitationResult.invitations || [])
      setSocialError('')
    } catch (requestError) {
      setSocialError(requestError.message)
    }
  }, [token])

  useEffect(() => {
    const initialLoad = window.setTimeout(loadSocial, 0)
    const socket = io(API_ORIGIN, { auth: { token } })
    socket.on('friend.request', () => {
      setNotice('A friend request just arrived.')
      loadSocial()
    })
    socket.on('friend.request.updated', loadSocial)
    socket.on('room.invite', (event) => {
      setNotice((event.inviter?.name || 'A friend') + ' invited you to a watch party.')
      loadSocial()
    })
    return () => {
      window.clearTimeout(initialLoad)
      socket.disconnect()
    }
  }, [token, loadSocial])

  useEffect(() => {
    if (activePage !== 'parties') return
    let current = true
    apiRequest('/watch-spaces/mine', { token })
      .then((result) => { if (current) setWatchSpaces(result.watchSpaces || []) })
      .catch((requestError) => { if (current) setSocialError(requestError.message) })
      .finally(() => { if (current) setSpacesLoading(false) })
    return () => { current = false }
  }, [activePage, token])

  async function handleJoin(event) {
    event.preventDefault()
    setJoining(true)
    setJoinError('')
    try {
      await onJoinRoom(inviteCode)
      setShowJoin(false)
      setInviteCode('')
    } catch (requestError) {
      setJoinError(requestError.message)
    } finally {
      setJoining(false)
    }
  }

  async function startParty(title) {
    setStartingTitleId(title._id)
    setNotice('')
    await onStartRoom(title)
    setStartingTitleId('')
  }

  async function searchPeople(event) {
    event.preventDefault()
    if (searchTerm.trim().length < 2) return
    setSearching(true)
    setSocialError('')
    try {
      const result = await apiRequest('/friends/search?q=' + encodeURIComponent(searchTerm.trim()), { token })
      setSearchResults(result.users || [])
    } catch (requestError) {
      setSocialError(requestError.message)
    } finally {
      setSearching(false)
    }
  }

  async function sendFriendRequest(person) {
    setBusyId(person.id)
    setSocialError('')
    try {
      await apiRequest('/friends/requests', { method: 'POST', token, body: JSON.stringify({ userId: person.id }) })
      setSearchResults((current) => current.map((item) => item.id === person.id ? { ...item, relationship: { status: 'pending', direction: 'sent' } } : item))
      await loadSocial()
      setNotice('Friend request sent to ' + person.name + '.')
    } catch (requestError) {
      setSocialError(requestError.message)
    } finally {
      setBusyId('')
    }
  }

  async function answerFriendRequest(request, action) {
    setBusyId(request.id)
    setSocialError('')
    try {
      await apiRequest('/friends/requests/' + request.id, { method: 'PATCH', token, body: JSON.stringify({ action }) })
      await loadSocial()
      setNotice(action === 'accept' ? 'You and ' + request.user.name + ' are now friends.' : 'Friend request declined.')
    } catch (requestError) {
      setSocialError(requestError.message)
    } finally {
      setBusyId('')
    }
  }

  async function answerInvitation(invitation, action) {
    setBusyId(invitation.id)
    setSocialError('')
    try {
      const result = await apiRequest('/friends/invitations/' + invitation.id, { method: 'PATCH', token, body: JSON.stringify({ action }) })
      await loadSocial()
      if (action === 'accept' && result.watchSpace) {
        onOpenRoom(result.watchSpace)
      } else {
        setNotice('Party invitation declined.')
      }
    } catch (requestError) {
      setSocialError(requestError.message)
    } finally {
      setBusyId('')
    }
  }

  async function saveProfile(event) {
    event.preventDefault()
    setProfileSaving(true)
    setSocialError('')
    try {
      const result = await apiRequest('/auth/myprofile', { method: 'PATCH', token, body: JSON.stringify({ name: profileName }) })
      onUserUpdated(result.user)
      setNotice('Your profile has been updated.')
    } catch (requestError) {
      setSocialError(requestError.message)
    } finally {
      setProfileSaving(false)
    }
  }

  async function openParty(space) {
    const roomId = space._id || space.id
    try {
      const result = await apiRequest('/watch-spaces/' + roomId, { token })
      const room = result.watchSpace
      onOpenRoom({ ...room, title: room.titleId })
    } catch (requestError) {
      setSocialError(requestError.message)
    }
  }

  const featured = titles.find((title) => title.name === 'Signal Lost') || titles.find((title) => title.isTrending) || titles[0]
  const trending = titles.filter((title) => title.isTrending)
  const movies = titles.filter((title) => title.contentType === 'movie')
  const anime = titles.filter((title) => title.contentType === 'anime')
  const series = titles.filter((title) => title.contentType === 'series')
  const recommendedTitles = recommendations.map((item) => item.title)
  const activeLabel = navigation.find((item) => item.id === activePage)?.label || 'Discover'
  const pendingCount = requests.received.length + invitations.length

  function renderTitleSection(heading, subheading, items, prefix) {
    if (!items.length) return null
    return (
      <section className="library-section" key={prefix}>
        <div className="section-heading">
          <div><p className="eyebrow">{subheading}</p><h2>{heading}</h2></div>
          <span className="section-count">{items.length} picks</span>
        </div>
        <div className="title-grid">
          {items.map((title, index) => <TitleCard key={title._id} title={title} index={index} onStartRoom={startParty} />)}
        </div>
      </section>
    )
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand brand-button" type="button" onClick={() => navigateTo('discover')} aria-label="Watchspace home">
          <span className="brand-mark">W</span><span>watchspace</span>
        </button>
        <div className="side-label">YOUR SPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <button className={'side-link' + (activePage === item.id ? ' active' : '')} type="button" key={item.id} onClick={() => navigateTo(item.id)}>
              <span className="side-icon" aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
              {item.id === 'friends' && pendingCount > 0 && <span className="nav-badge">{pendingCount}</span>}
            </button>
          ))}
          <button className="side-link side-join" type="button" onClick={() => { setJoinError(''); setShowJoin(true) }}>
            <span className="side-icon" aria-hidden="true">＋</span><span>Join with a code</span>
          </button>
        </nav>
        <div className="sidebar-spacer" />
        <button className="sidebar-profile" type="button" onClick={() => navigateTo('profile')}>
          <span className="avatar">{user.name?.slice(0, 1).toUpperCase()}</span>
          <span className="sidebar-user-copy"><strong>{user.name}</strong><span>{user.isGuest ? 'Guest profile' : user.email}</span></span>
          <span className="profile-chevron" aria-hidden="true">›</span>
        </button>
        <button className="sidebar-signout" type="button" onClick={onLogout}>Sign out <span aria-hidden="true">↗</span></button>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-leading">
            <button className="back-button" type="button" onClick={goBack} disabled={!pageHistory.length} aria-label="Go back"><span aria-hidden="true">←</span><span>Back</span></button>
            <div className="breadcrumb"><span>Watchspace</span><b>/</b><strong>{activeLabel}</strong></div>
          </div>
          <div className="topbar-actions"><span className="connection-label"><i /> Ready for movie night</span></div>
        </header>

        <div className="content-wrap">
          {error && <div className="notice notice-error" role="alert">{error}</div>}
          {socialError && <div className="notice notice-error" role="alert">{socialError}</div>}
          {notice && <div className="notice notice-success" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}

          {activePage === 'discover' && (
            <>
              <section className="welcome-row">
                <div>
                  <p className="eyebrow">YOUR NEXT MOVIE NIGHT STARTS HERE</p>
                  <h1>Good evening, {user.name?.split(' ')[0] || 'there'}<span>.</span></h1>
                  <p className="welcome-subtitle">Take your pick, invite a friend, and watch together.</p>
                </div>
              </section>

              {invitations.length > 0 && (
                <section className="invitation-strip">
                  <div><span className="invitation-icon">✉</span><div><strong>{invitations.length === 1 ? 'You have a party invitation' : 'You have party invitations'}</strong><p>Join straight from your friends list. No code needed.</p></div></div>
                  <div className="invitation-actions">
                    {invitations.slice(0, 2).map((invitation) => (
                      <button className="button button-outline" key={invitation.id} type="button" disabled={busyId === invitation.id} onClick={() => answerInvitation(invitation, 'accept')}>
                        {busyId === invitation.id ? 'Joining…' : 'Join ' + (invitation.watchSpaceId?.titleId?.name || 'party')}
                      </button>
                    ))}
                    <button className="text-button" type="button" onClick={() => navigateTo('friends')}>View all</button>
                  </div>
                </section>
              )}

              <section className="feature-panel">
                <div className="feature-art" aria-hidden="true">
                  {featured?.posterUrl && <img src={featured.posterUrl} alt="" />}
                  <div className="feature-glow" />
                  <span className="feature-art-word">TOGETHER</span>
                </div>
                <div className="feature-content">
                  <span className="feature-chip"><i /> WATCH TOGETHER</span>
                  <p className="eyebrow">{featured ? (featured.contentType || 'FEATURED').toUpperCase() + (featured.releaseYear ? ' · ' + featured.releaseYear : '') : 'A BETTER KIND OF MOVIE NIGHT'}</p>
                  <h2>{featured ? featured.name : 'Same story.'}<br /><em>{featured ? 'Start a room with friends.' : 'Same moment.'}</em></h2>
                  <p className="feature-copy">{featured?.description || 'Bring your people into the room. Share the reactions and enjoy the story together.'}</p>
                  <div className="feature-actions">
                    <button className="button button-primary" type="button" onClick={() => featured && startParty(featured)} disabled={!featured || startingTitleId === featured?._id}>
                      {startingTitleId === featured?._id ? 'Starting your party…' : 'Start a party'} <span aria-hidden="true">→</span>
                    </button>
                    <button className="text-button" type="button" onClick={() => navigateTo('friends')}>Find your friends</button>
                  </div>
                </div>
              </section>

              {loading ? <div className="loading-row"><span className="loader" /> Finding your next watch…</div> : titles.length ? (
                <>
                  {renderTitleSection('Trending now', 'POPULAR WITH WATCHSPACE', trending, 'trending')}
                  {renderTitleSection('Movies for tonight', 'FEATURE FILMS', movies, 'movies')}
                  {renderTitleSection('Anime picks', 'ANIMATION & ADVENTURE', anime, 'anime')}
                  {renderTitleSection('Series to settle into', 'EPISODIC STORIES', series, 'series')}
                </>
              ) : (
                <div className="empty-state">
                  <span className="empty-icon">⌁</span>
                  <h3>The catalog is empty right now.</h3>
                  <p>Ask the project owner to seed the demo catalog, then come back to start a watch party.</p>
                </div>
              )}

              {recommendedTitles.length > 0 && (
                <section className="recommend-section">
                  <div className="section-heading"><div><p className="eyebrow">BASED ON YOUR WATCH HISTORY</p><h2>Your kind of story</h2></div></div>
                  <div className="title-grid">{recommendations.map((item, index) => <TitleCard key={item.title._id} title={item.title} index={index + 1} onStartRoom={startParty} recommendation={item} />)}</div>
                </section>
              )}
              <footer className="page-footer"><span>WATCHSPACE</span><span>Made for the moments between the scenes.</span></footer>
            </>
          )}

          {activePage === 'parties' && (
            <section className="page-section">
              <div className="page-heading"><p className="eyebrow">YOUR RECENT ROOMS</p><h1>My watch parties</h1><p>Jump back into a room you’ve joined or hosted.</p></div>
              {spacesLoading ? <div className="loading-row"><span className="loader" /> Loading your parties…</div> : watchSpaces.length ? (
                <div className="party-list">
                  {watchSpaces.map((space) => (
                    <article className="party-card" key={space._id}>
                      <div className="party-poster">{space.titleId?.posterUrl ? <img src={space.titleId.posterUrl} alt="" /> : <span>W</span>}</div>
                      <div className="party-info"><span className={'status-pill status-' + space.status}>{space.status}</span><h2>{space.name}</h2><p>{space.titleId?.name || 'Watch party'} · Hosted by {space.hostUserId?.name || 'a friend'}</p><small>{space.participants?.length || 1} people have joined</small></div>
                      <button className="button button-primary" type="button" onClick={() => openParty(space)}>Open party <span>→</span></button>
                    </article>
                  ))}
                </div>
              ) : <div className="empty-state"><span className="empty-icon">◷</span><h3>No watch parties yet</h3><p>Start a room from Discover or accept an invitation from a friend.</p><button className="button button-outline" type="button" onClick={() => navigateTo('discover')}>Browse titles</button></div>}
            </section>
          )}

          {activePage === 'friends' && (
            <section className="page-section">
              <div className="page-heading"><p className="eyebrow">WATCHING IS BETTER TOGETHER</p><h1>Friends</h1><p>Find people, accept requests, then invite friends into a party directly.</p></div>
              <section className="panel-card people-search">
                <div><h2>Find your people</h2><p>Search by their display name or email address.</p></div>
                <form className="people-search-form" onSubmit={searchPeople}>
                  <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Name or email address" aria-label="Search friends" minLength="2" />
                  <button className="button button-primary" type="submit" disabled={searching || searchTerm.trim().length < 2}>{searching ? 'Searching…' : 'Search'}</button>
                </form>
                {searchResults.length > 0 && <div className="people-list search-results">
                {searchResults.map((person) => (
                    <div className="person-row" key={person.id}>
                      <PersonAvatar name={person.name} /><div className="person-copy"><strong>{person.name}</strong><span>{person.email || 'Watchspace guest'}</span></div>
                      {person.relationship.status === 'accepted' ? <span className="person-state">Already friends</span>
                        : person.relationship.status === 'pending' ? <span className="person-state">{person.relationship.direction === 'received' ? 'Sent you a request' : 'Request sent'}</span>
                          : <button className="button button-outline" type="button" disabled={busyId === person.id} onClick={() => sendFriendRequest(person)}>{busyId === person.id ? 'Sending…' : 'Add friend'}</button>}
                    {person.relationship.status === 'accepted' && <button className="text-button" type="button" onClick={() => setSelectedFriend(person)}>View profile</button>}
                    </div>
                  ))}
                </div>}
                {!searching && searchTerm.trim().length >= 2 && searchResults.length === 0 && <p className="subtle-empty">No matching people found.</p>}
              </section>

              <div className="friends-columns">
                <section className="panel-card">
                  <div className="panel-heading"><div><h2>Friend requests</h2><p>{requests.received.length} waiting for your reply</p></div><span className="section-count">{requests.sent.length} sent</span></div>
                  {requests.received.length ? <div className="people-list">{requests.received.map((request) => (
                    <div className="person-row" key={request.id}><PersonAvatar name={request.user.name} /><div className="person-copy"><strong>{request.user.name}</strong><span>Wants to add you</span></div><button className="button button-primary" type="button" disabled={busyId === request.id} onClick={() => answerFriendRequest(request, 'accept')}>Accept</button><button className="subtle-action" type="button" disabled={busyId === request.id} onClick={() => answerFriendRequest(request, 'decline')}>Decline</button></div>
                  ))}</div> : <p className="subtle-empty">No new requests. They’ll show up here.</p>}
                </section>

                <section className="panel-card">
                  <div className="panel-heading"><div><h2>Your friends</h2><p>{friends.length} people in your circle</p></div></div>
                  {friends.length ? <div className="people-list">{friends.map((friend) => (
                    <div className="person-row friend-row" key={friend.id}>
                      <button className="friend-profile-trigger" type="button" onClick={() => setSelectedFriend(friend)} aria-label={'View ' + friend.name + ' profile'}>
                        <PersonAvatar name={friend.name} /><span className="person-copy"><strong>{friend.name}</strong><span>{friend.email || 'Watchspace friend'}</span></span>
                      </button>
                      <span className="person-state">Ready to watch</span>
                      <button className="text-button" type="button" onClick={() => setSelectedFriend(friend)}>View profile</button>
                    </div>
                  ))}</div> : <p className="subtle-empty">Search by name or email to add your first friend.</p>}
                </section>
              </div>

              <section className="panel-card incoming-invites">
                <div className="panel-heading"><div><h2>Party invitations</h2><p>Accept an invite and go straight into the room.</p></div></div>
                {invitations.length ? <div className="people-list">{invitations.map((invitation) => (
                  <div className="person-row" key={invitation.id}><span className="invitation-icon">✉</span><div className="person-copy"><strong>{invitation.watchSpaceId?.titleId?.name || invitation.watchSpaceId?.name || 'Watch party'}</strong><span>Invited by {invitation.inviterId?.name || 'a friend'} · no code needed</span></div><button className="button button-primary" type="button" disabled={busyId === invitation.id} onClick={() => answerInvitation(invitation, 'accept')}>{busyId === invitation.id ? 'Joining…' : 'Join party'}</button><button className="subtle-action" type="button" onClick={() => answerInvitation(invitation, 'decline')}>Decline</button></div>
                ))}</div> : <p className="subtle-empty">New invitations from your friends will appear here.</p>}
              </section>
            </section>
          )}

          {activePage === 'profile' && (
            <section className="page-section narrow-page">
              <div className="page-heading"><p className="eyebrow">YOUR WATCHSPACE ACCOUNT</p><h1>Your profile</h1><p>Choose the name your friends will see in rooms and chat.</p></div>
              <section className="panel-card profile-card">
                <div className="profile-avatar"><PersonAvatar name={user.name} /></div>
                <form className="profile-form" onSubmit={saveProfile}>
                  <label>Display name<input value={profileName} maxLength="80" onChange={(event) => setProfileName(event.target.value)} required /></label>
                  <label>Email address<input value={user.email || 'Guest account'} readOnly /></label>
                  <div className="profile-footnote">{user.isGuest ? 'You are using a temporary guest account. It expires after seven days.' : 'Your email is private and is only used to sign in.'}</div>
                  <button className="button button-primary" type="submit" disabled={profileSaving || profileName.trim() === user.name}>{profileSaving ? 'Saving…' : 'Save profile'}</button>
                </form>
              </section>
            </section>
          )}

          {activePage === 'settings' && (
            <section className="page-section narrow-page">
              <div className="page-heading"><p className="eyebrow">MAKE IT YOURS</p><h1>Settings</h1><p>Simple controls for your Watchspace account.</p></div>
              <section className="panel-card settings-card">
                <div className="settings-row"><div><strong>Appearance</strong><span>Watchspace uses its red and charcoal theme.</span></div><span className="settings-value"><i /> Dark</span></div>
                <div className="settings-row"><div><strong>Account</strong><span>{user.isGuest ? 'Temporary guest profile' : 'Registered Watchspace account'}</span></div><button className="text-button" type="button" onClick={() => navigateTo('profile')}>View profile →</button></div>
                <div className="settings-row"><div><strong>Invitations</strong><span>Friend requests and room invites appear in Friends.</span></div><button className="text-button" type="button" onClick={() => navigateTo('friends')}>Open friends →</button></div>
                <div className="settings-row"><div><strong>Sign out</strong><span>Leave this account on the current device.</span></div><button className="button button-outline" type="button" onClick={onLogout}>Sign out</button></div>
              </section>
            </section>
          )}
        </div>
      </main>

      {selectedFriend && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedFriend(null) }}>
          <section className="join-modal friend-profile-modal" role="dialog" aria-modal="true" aria-labelledby="friend-profile-title">
            <button className="modal-close" type="button" onClick={() => setSelectedFriend(null)} aria-label="Close profile">×</button>
            <div className="friend-profile-identity">
              <PersonAvatar name={selectedFriend.name} />
              <div><p className="eyebrow">WATCHSPACE FRIEND</p><h2 id="friend-profile-title">{selectedFriend.name}</h2></div>
            </div>
            <div className="friend-profile-details">
              <div><span>Account</span><strong>{selectedFriend.email ? 'Registered member' : 'Guest member'}</strong></div>
              <div><span>Email</span><strong>{selectedFriend.email || 'Not shared for guest accounts'}</strong></div>
              <div><span>Connection</span><strong>Friend</strong></div>
            </div>
            <p className="friend-profile-note">You can invite {selectedFriend.name} directly from a watch party.</p>
            <button className="button button-primary friend-profile-done" type="button" onClick={() => setSelectedFriend(null)}>Done</button>
          </section>
        </div>
      )}

      {showJoin && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowJoin(false) }}>
          <section className="join-modal" role="dialog" aria-modal="true" aria-labelledby="join-title">
            <button className="modal-close" type="button" onClick={() => setShowJoin(false)} aria-label="Close">×</button>
            <p className="eyebrow">YOUR PEOPLE ARE WAITING</p>
            <h2 id="join-title">Join with a code</h2>
            <p className="muted">If a friend invited you directly, accept that invite from Friends instead.</p>
            <form onSubmit={handleJoin}>
              <label className="join-code-label" htmlFor="invite-code">INVITE CODE</label>
              <input id="invite-code" className="invite-input" value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} placeholder="e.g. A1B2C3D4" maxLength={8} autoFocus required />
              {joinError && <p className="form-error" role="alert">{joinError}</p>}
              <button className="button button-primary modal-submit" type="submit" disabled={joining}>{joining ? 'Joining…' : 'Join party'} <span aria-hidden="true">→</span></button>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
