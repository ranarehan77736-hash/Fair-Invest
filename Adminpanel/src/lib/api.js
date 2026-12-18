const rawApiBase =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? '/api' : 'http://localhost:5000/api')
const API_BASE = String(rawApiBase).replace(/\/+$/, '')

const ACCESS_KEY = 'horizoninvest-admin-access-token'
const REFRESH_KEY = 'horizoninvest-admin-refresh-token'

let accessToken = localStorage.getItem(ACCESS_KEY) || ''
let refreshToken = localStorage.getItem(REFRESH_KEY) || ''
let refreshPromise = null

export function getAccessToken() {
  return accessToken
}

export function setTokens(nextAccessToken, nextRefreshToken = refreshToken) {
  accessToken = nextAccessToken || ''
  refreshToken = nextRefreshToken || ''
  if (accessToken) localStorage.setItem(ACCESS_KEY, accessToken)
  else localStorage.removeItem(ACCESS_KEY)
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken)
  else localStorage.removeItem(REFRESH_KEY)
}

export function clearTokens() {
  setTokens('', '')
}

async function refreshAccessToken() {
  if (!refreshToken) throw new Error('Session expired. Please login again.')

  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refreshToken }),
    })
      .then(async (res) => {
        const payload = await res.json().catch(() => ({}))
        if (!res.ok || !payload?.data?.accessToken) {
          throw new Error(payload?.message || 'Session expired. Please login again.')
        }
        setTokens(payload.data.accessToken, refreshToken)
        return payload.data.accessToken
      })
      .finally(() => {
        refreshPromise = null
      })
  }

  return refreshPromise
}

async function request(path, { method = 'GET', body } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
  const controller = new AbortController()
  const timeoutMs = isFormData ? 30000 : 15000
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(accessToken
          ? {
              Authorization: `Bearer ${accessToken}`,
              'X-Access-Token': accessToken,
              'X-HTTP-Authorization': `Bearer ${accessToken}`,
            }
          : {}),
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
      signal: controller.signal,
    })

    const payload = await res.json().catch(() => ({}))
    return { res, payload }
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error('Request timed out. Please try again.')
    }
    throw new Error('Unable to reach the backend server. Please check your connection.')
  } finally {
    clearTimeout(timeoutId)
  }
}

export async function apiRequest(path, { method = 'GET', body, _retry = true } = {}) {
  const { res, payload } = await request(path, { method, body })
  if (res.ok) return payload

  if (res.status === 401 && _retry && path !== '/auth/refresh' && path !== '/auth/login') {
    try {
      await refreshAccessToken()
      const retry = await request(path, { method, body })
      if (retry.res.ok) return retry.payload
      const err = new Error(retry.payload?.message || `Request failed (${retry.res.status})`)
      err.status = retry.res.status
      throw err
    } catch (error) {
      clearTokens()
      throw error
    }
  }

  if (res.status === 403 && String(payload?.message || '').toLowerCase().includes('blocked')) {
    clearTokens()
  }

  const err = new Error(payload?.message || `Request failed (${res.status})`)
  err.status = res.status
  throw err
}

export { API_BASE }
