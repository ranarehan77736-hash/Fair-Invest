const rawApiBase =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? '/api' : 'http://localhost:5000/api')
const API_BASE = String(rawApiBase).replace(/\/+$/, '')

const ACCESS_KEY = 'horizoninvest-access-token'
const REFRESH_KEY = 'horizoninvest-refresh-token'

let accessToken = localStorage.getItem(ACCESS_KEY) || ''
let refreshToken = localStorage.getItem(REFRESH_KEY) || ''
let refreshPromise = null

function setTokens(nextAccessToken, nextRefreshToken = refreshToken) {
  accessToken = nextAccessToken || ''
  refreshToken = nextRefreshToken || ''

  if (accessToken) localStorage.setItem(ACCESS_KEY, accessToken)
  else localStorage.removeItem(ACCESS_KEY)

  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken)
  else localStorage.removeItem(REFRESH_KEY)
}

function clearTokens() {
  setTokens('', '')
}

function getAccessToken() {
  return accessToken
}

async function refreshAccessToken() {
  if (!refreshToken) {
    throw new Error('Session expired. Please log in again.')
  }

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
          throw new Error(payload?.message || 'Session expired. Please log in again.')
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

function formatErrorMessage(status, data) {
  if (data?.message) return data.message
  if (data?.error) return data.error
  if (status === 401) return 'Session expired. Please log in again.'
  if (status === 403) return 'You do not have permission to perform this action.'
  if (status === 404) return 'Requested resource was not found.'
  if (status === 422 || status === 400) return 'Please check your input and try again.'
  if (status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (status >= 500) return 'Server error. Please try again shortly.'
  return `Request failed (${status}).`
}

async function executeFetch(path, { method = 'GET', body } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
  const headers = {}
  if (!isFormData) {
    headers['Content-Type'] = 'application/json'
  }
  const token = getAccessToken()
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
    headers['X-Access-Token'] = token
    headers['X-HTTP-Authorization'] = `Bearer ${token}`
  }

  const controller = new AbortController()
  const timeoutMs = isFormData ? 30000 : 15000
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: isFormData ? body : body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    const payload = await res.json().catch(() => ({}))
    return { res, payload }
  } finally {
    clearTimeout(timeoutId)
  }
}

const NON_REFRESH_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/verify-reset-otp',
  '/auth/reset-password',
  '/auth/send-otp',
])

async function request(path, { method = 'GET', body, _retry = true } = {}) {
  try {
    let { res, payload } = await executeFetch(path, { method, body })

    if (
      res.status === 401 &&
      _retry &&
      !NON_REFRESH_PATHS.has(path) &&
      refreshToken
    ) {
      try {
        await refreshAccessToken()
        const retried = await executeFetch(path, { method, body })
        res = retried.res
        payload = retried.payload
      } catch (refreshError) {
        clearTokens()
        return {
          ok: false,
          status: 401,
          message: refreshError?.message || 'Session expired. Please log in again.',
          data: null,
        }
      }
    }

    if (
      res.status === 403 &&
      String(payload?.message || '').toLowerCase().includes('blocked')
    ) {
      clearTokens()
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: formatErrorMessage(res.status, payload),
        data: payload?.data ?? null,
      }
    }

    return {
      ok: true,
      status: res.status,
      message: payload?.message || 'Success',
      data: payload?.data ?? payload,
      ...(payload?.cooldown ? { cooldown: payload.cooldown } : {}),
    }
  } catch (error) {
    const isAbort = error?.name === 'AbortError'
    return {
      ok: false,
      status: 0,
      message: isAbort
        ? 'Request timed out. Please check your connection and try again.'
        : 'Unable to reach the server. Please check your connection and try again.',
      data: null,
    }
  }
}

export { request, setTokens, clearTokens, getAccessToken, API_BASE }
