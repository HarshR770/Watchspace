const localHost = typeof window === 'undefined' ? 'localhost' : window.location.hostname

export const API_BASE = (
  import.meta.env.VITE_API_URL || `http://${localHost}:5000/api/v1`
).replace(/\/$/, '')

export const API_ORIGIN = API_BASE.replace(/\/api\/v1$/, '')

export async function apiRequest(path, { token, ...options } = {}) {
  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    })
  } catch {
    throw new Error(`Could not reach the API at ${API_ORIGIN}. Check that the backend is running and its local CORS setting allows ${window.location.origin}.`)
  }

  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
  return data
}
