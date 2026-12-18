import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { clearTokens, getAccessToken, request, setTokens } from '../lib/api.js'
import { formatDatePk } from '../lib/formatDatePk.js'

const AppContext = createContext(null)

const emptyUser = {
  id: null,
  name: 'User',
  email: '',
  phone: '',
  country: 'Pakistan',
  referralCode: '',
  balance: 0,
  lockedBalance: 0,
  totalDeposits: 0,
  totalEarnings: 0,
  activeInvestments: 0,
  isTwoFactorEnabled: false,
  settings: {
    emailNotifications: true,
    smsNotifications: false,
    investmentUpdates: true,
    referralActivity: true,
  },
}

function normalizePlans(plans = []) {
  return plans.map((plan) => ({
    id: plan.id,
    slug: plan.slug,
    name: plan.name,
    minAmount: Number(plan.minAmount),
    maxAmount: plan.maxAmount === null ? null : Number(plan.maxAmount),
    durationDays: Number(plan.durationDays),
    dailyReturn: Number(plan.dailyReturn),
    totalReturn: Number(plan.totalReturn),
    features: Array.isArray(plan.features) ? plan.features : [],
    imagePath: plan.imagePath || '',
    popular: plan.slug === 'professional',
  }))
}

function normalizeTransactions(items = []) {
  return items.map((txn) => ({
    id: `TXN-${txn.id}`,
    type: txn.type === 'withdrawal' ? 'withdraw' : txn.type,
    rawType: txn.type,
    amount: Number(txn.amount),
    status: String(txn.status || '').toLowerCase(),
    method: txn.method || '-',
    date: txn.createdAt ? formatDatePk(txn.createdAt) : '',
  }))
}

function unwrap(result, fallback = { data: null }) {
  return result.status === 'fulfilled' ? result.value : fallback
}

export function AppProvider({ children }) {
  const [isAuthenticated, setIsAuthenticated] = useState(!!getAccessToken())
  const [isBootstrapping, setIsBootstrapping] = useState(true)
  const [user, setUser] = useState(emptyUser)
  const [transactions, setTransactions] = useState([])
  const [investments, setInvestments] = useState([])
  const [investmentPlans, setInvestmentPlans] = useState([])
  const [referralTree, setReferralTree] = useState([])
  const [referralCount, setReferralCount] = useState(0)
  const [directReferralCount, setDirectReferralCount] = useState(0)
  const [indirectReferralCount, setIndirectReferralCount] = useState(0)
  const [referralEarnings, setReferralEarnings] = useState(0)
  const [referralEntries, setReferralEntries] = useState([])
  const [commissionStructure, setCommissionStructure] = useState([
    { level: 1, ratePercent: 10 },
    { level: 2, ratePercent: 5 },
    { level: 3, ratePercent: 2 },
  ])
  const [withdrawals, setWithdrawals] = useState([])
  const [withdrawalCooldown, setWithdrawalCooldown] = useState({
    canWithdraw: true,
    nextAllowedAt: null,
    hoursRemaining: 0,
  })
  const [deposits, setDeposits] = useState([])

  const [paymentAccounts, setPaymentAccounts] = useState([])
  const [notifications, setNotifications] = useState([])
  const [socialLinks, setSocialLinks] = useState([])

  const fetchPaymentAccounts = useCallback(async () => {
    try {
      const response = await request('/payment-accounts')
      if (response.ok && Array.isArray(response?.data)) {
        setPaymentAccounts(response.data)
      }
    } catch {
      // keep current state on transient failure
    }
  }, [])

  const fetchSocialLinks = useCallback(async () => {
    try {
      const response = await request('/site-links')
      if (response.ok && Array.isArray(response?.data)) {
        setSocialLinks(response.data)
      } else {
        setSocialLinks([])
      }
    } catch {
      setSocialLinks([])
    }
  }, [])

  const loadReferralExtras = useCallback(() => {
    Promise.allSettled([
      request('/referrals/tree'),
      request('/referrals/earnings'),
      request('/referrals/commission-structure'),
    ])
      .then(([treeRes, earningsRes, structureRes]) => {
        const tree = unwrap(treeRes)
        const earnings = unwrap(earningsRes)
        const structure = unwrap(structureRes)
        setReferralTree(Array.isArray(tree.data) ? tree.data : [])
        const rawEntries = earnings?.data?.entries
        const safeEntries = Array.isArray(rawEntries) ? rawEntries : (Array.isArray(earnings?.data) ? earnings.data : [])
        setReferralEntries(safeEntries)
        if (Array.isArray(structure?.data)) setCommissionStructure(structure.data)
      })
      .catch(() => { })
  }, [])

  const refreshCoreData = useCallback(async () => {
    const paymentAccountsRequest = request('/payment-accounts').catch((error) => {
      if (String(error.message || '').includes('Route not found')) return { data: [] }
      throw error
    })

    const results = await Promise.allSettled([
      request('/users/me'),
      request('/investments/plans'),
      request('/investments/mine'),
      request('/wallet/transactions'),
      request('/referrals/overview'),
      request('/wallet/withdrawals'),
      request('/wallet/deposits'),
      paymentAccountsRequest,
      request('/notifications/mine'),
    ])

    loadReferralExtras()

    const meRes = unwrap(results[0])
    const plansRes = unwrap(results[1])
    const investmentsRes = unwrap(results[2])
    const transactionsRes = unwrap(results[3])
    const referralsOverviewRes = unwrap(results[4])
    const withdrawalsRes = unwrap(results[5])
    const depositsRes = unwrap(results[6])
    const paymentAccountsRes = unwrap(results[7])
    const notificationsRes = unwrap(results[8])

    const investmentsList = investmentsRes.data || []
    const transactionsList = normalizeTransactions(transactionsRes.data || [])
    const earningsTotal =
      Number(referralsOverviewRes?.data?.totalEarnings || 0) +
      transactionsList
        .filter((item) => item.rawType === 'earning')
        .reduce((acc, item) => acc + Number(item.amount), 0)
    const depositsTotal = (depositsRes.data || []).reduce(
      (acc, item) => acc + Number(item.amount || 0),
      0,
    )

    const activeRefCode =
      meRes?.data?.referralCode || referralsOverviewRes?.data?.code || ''

    if (meRes?.data) {
      setUser((prev) => ({
        ...prev,
        ...meRes.data,
        referralCode: activeRefCode || prev.referralCode || '',
        balance: Number(meRes.data?.balance || 0),
        totalDeposits: depositsTotal,
        totalEarnings: earningsTotal,
        activeInvestments: investmentsList.filter((item) => item.status === 'active').length,
        settings: meRes.data?.settings || prev.settings,
      }))
    } else {
      setUser((prev) => ({
        ...prev,
        referralCode: activeRefCode || prev.referralCode || '',
        totalDeposits: depositsTotal,
        totalEarnings: earningsTotal,
        activeInvestments: investmentsList.filter((item) => item.status === 'active').length,
      }))
    }

    const parsedPlans = normalizePlans(plansRes?.ok ? plansRes.data || [] : [])
    if (plansRes?.ok) {
      setInvestmentPlans(parsedPlans)
    }
    setInvestments(
      investmentsList.map((item) => ({
        id: `INV-${item.id}`,
        rawId: item.id,
        planName: item.planName,
        amount: Number(item.amount),
        status: item.status,
        startedAt: item.startDate,
        endDate: item.endDate,
        expectedReturn: Number(item.expectedReturn || 0),
        profit: Number(item.profit || 0),
        claimedEarning: Number(item.claimedEarning || 0),
        accruedEarning: Number(item.accruedEarning || 0),
        availableEarning: Number(item.availableEarning || 0),
        progressPercent: Number(item.progressPercent || 0),
        maturityDate: item.maturityDate || '',
        canClaim: false,
        canWithdrawEarning: !!item.canWithdrawEarning,
      })),
    )
    setTransactions(transactionsList)
    setReferralCount(Number(referralsOverviewRes?.data?.totalReferrals || 0))
    setDirectReferralCount(Number(referralsOverviewRes?.data?.directReferrals || 0))
    setIndirectReferralCount(Number(referralsOverviewRes?.data?.indirectReferrals || 0))
    setReferralEarnings(Number(referralsOverviewRes?.data?.totalEarnings || 0))
    setWithdrawals(
      (withdrawalsRes?.data || []).map((item) => ({
        id: item.id,
        method:
          {
            bank_transfer: 'Bank Transfer',
            opay: 'OPay',
            easypaisa: 'Easypaisa',
            jazzcash: 'JazzCash',
            nayapay: 'NayaPay',
            sadapay: 'SadaPay',
            digit_plus: 'Digit Plus',
            crypto: 'Crypto',
          }[item.method] || item.method,
        date: formatDatePk(item.createdAt),
        amount: `-$${Number(item.amount).toFixed(2)}`,
        status: item.status,
        approvedAmount: Number(item.approvedAmount || 0),
        refundAmount: Number(item.refundAmount || 0),
        adminReason: item.adminReason || '',
        accountDetails: item.accountDetails || {},
      })),
    )
    setWithdrawalCooldown(
      withdrawalsRes?.cooldown || {
        canWithdraw: true,
        nextAllowedAt: null,
        hoursRemaining: 0,
      },
    )
    setDeposits(depositsRes?.ok ? depositsRes.data || [] : [])
    if (paymentAccountsRes?.ok && Array.isArray(paymentAccountsRes?.data)) {
      setPaymentAccounts(paymentAccountsRes.data)
    }
    setNotifications(notificationsRes?.ok ? notificationsRes.data || [] : [])
  }, [loadReferralExtras])

  useEffect(() => {
    let active = true
    const bootstrap = async () => {
      fetchPaymentAccounts().catch(() => { })
      const socialLinksPromise = fetchSocialLinks()
      request('/investments/plans')
        .then((plansRes) => {
          if (active && plansRes?.ok && Array.isArray(plansRes.data)) {
            setInvestmentPlans(normalizePlans(plansRes.data))
          }
        })
        .catch(() => { })
      const token = getAccessToken()

      if (!token) {
        await socialLinksPromise.catch(() => { })
        if (active) setIsBootstrapping(false)
        return
      }

      try {
        const meRes = await request('/users/me')
        if (!active) return

        if (!meRes.ok) {
          if (meRes.status === 401 || meRes.status === 403) {
            clearTokens()
          }
          setIsAuthenticated(false)
          setUser(emptyUser)
          setIsBootstrapping(false)
          socialLinksPromise.catch(() => { })
          return
        }

        setIsAuthenticated(true)
        setUser((prev) => ({
          ...emptyUser,
          ...prev,
          ...meRes.data,
          balance: Number(meRes.data?.balance ?? 0),
          settings: meRes.data?.settings || prev.settings,
        }))
        setIsBootstrapping(false)
        socialLinksPromise.catch(() => { })
        refreshCoreData().catch(() => { })
      } catch {
        if (active) {
          setIsAuthenticated(false)
          setUser(emptyUser)
          setIsBootstrapping(false)
        }
      }
    }
    bootstrap()
    return () => {
      active = false
    }
  }, [fetchPaymentAccounts, fetchSocialLinks, refreshCoreData])

  const login = async ({ email, password }) => {
    const normalized = String(email || '').trim().toLowerCase()
    try {
      const response = await request('/auth/login', {
        method: 'POST',
        body: { email: normalized, password },
      })
      if (!response.ok) {
        return { ok: false, message: response.message || 'Invalid email or password.' }
      }
      setTokens(response.data.accessToken, response.data.refreshToken)
      setIsAuthenticated(true)
      setIsBootstrapping(false)
      if (response.data?.user) {
        setUser((prev) => ({ ...emptyUser, ...prev, ...response.data.user }))
      }
      refreshCoreData().catch(() => { })
      return { ok: true, message: response.message || 'Login successful.' }
    } catch (error) {
      return { ok: false, message: error.message || 'Invalid email or password.' }
    }
  }

  const signup = async ({ name, email, phone, password, referralCode, otp }) => {
    const normalized = String(email || '').trim().toLowerCase()
    try {
      const response = await request('/auth/register', {
        method: 'POST',
        body: {
          name,
          email: normalized,
          phone: phone || undefined,
          password,
          referralCode: referralCode || undefined,
          ...(otp ? { otp } : {}),
        },
      })
      if (!response.ok) {
        return { ok: false, message: response.message || 'Registration failed.' }
      }
      setTokens(response.data.accessToken, response.data.refreshToken)
      setIsAuthenticated(true)
      setIsBootstrapping(false)
      if (response.data?.user) {
        setUser((prev) => ({ ...emptyUser, ...prev, ...response.data.user }))
      }
      refreshCoreData().catch(() => { })
      return { ok: true, message: response.message || 'Registration successful.' }
    } catch (error) {
      return { ok: false, message: error.message || 'Registration failed.' }
    }
  }

  const googleAuth = async (googleEmail, googlePassword) => {
    const normalized = String(googleEmail || '').trim().toLowerCase()
    if (!normalized || !googlePassword) {
      return { ok: false, message: 'Email and password are required.' }
    }
    const userName = normalized.split('@')[0] || 'Investor'

    const loginRes = await login({ email: normalized, password: googlePassword })
    if (loginRes.ok) return loginRes

    const signupRes = await signup({
      name: userName,
      email: normalized,
      password: googlePassword,
    })
    if (signupRes.ok) return signupRes

    return { ok: false, message: signupRes.message || loginRes.message || 'Authentication failed.' }
  }

  const sendOTP = async (email) => {
    const normalized = String(email || '').trim().toLowerCase()
    const response = await request('/auth/send-otp', {
      method: 'POST',
      body: { email: normalized },
    })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Failed to send OTP.' }
    }
    if (response?.data?.otpRequired === false) {
      return {
        ok: true,
        message:
          response.message ||
          'Email verification is not required. Enter 000000 on the next screen to finish signup.',
        verificationSkipped: true,
      }
    }
    return { ok: true, message: response.message || 'OTP sent successfully.' }
  }

  const forgotPassword = async (email) => {
    const normalized = String(email || '').trim().toLowerCase()
    const response = await request('/auth/forgot-password', {
      method: 'POST',
      body: { email: normalized },
    })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to send reset code.' }
    }
    return { ok: true, message: response.message || 'Reset code sent successfully.' }
  }

  const verifyResetOtp = async ({ email, code }) => {
    const normalized = String(email || '').trim().toLowerCase()
    const response = await request('/auth/verify-reset-otp', {
      method: 'POST',
      body: { email: normalized, code },
    })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Invalid or expired verification code.' }
    }
    return { ok: true, message: response.message || 'Code verified successfully.' }
  }

  const resetPassword = async ({ email, code, newPassword }) => {
    const normalized = String(email || '').trim().toLowerCase()
    const response = await request('/auth/reset-password', {
      method: 'POST',
      body: { email: normalized, code, newPassword },
    })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to reset password.' }
    }
    return { ok: true, message: response.message || 'Password reset successful.' }
  }

  const logout = async () => {
    try {
      const savedRefreshToken = localStorage.getItem('horizoninvest-refresh-token')
      if (savedRefreshToken) {
        await request('/auth/logout', {
          method: 'POST',
          body: { refreshToken: savedRefreshToken },
        })
      }
    } catch {
      // ignore logout request errors and clear session locally
    } finally {
      clearTokens()
      localStorage.removeItem('fairinvest-local-user')
      setIsAuthenticated(false)
      setUser(emptyUser)
      setTransactions([])
      setInvestments([])
      setReferralTree([])
      setReferralCount(0)
      setDirectReferralCount(0)
      setIndirectReferralCount(0)
      setReferralEarnings(0)
      setWithdrawals([])
      setDeposits([])
      setPaymentAccounts([])
      setNotifications([])
    }
  }

  const invest = async (planId, amount) => {
    try {
      const response = await request('/investments/invest', {
        method: 'POST',
        body: { planId: Number(planId), amount: Number(amount) },
      })
      if (!response.ok) {
        if (response.status === 401) {
          clearTokens()
          setIsAuthenticated(false)
          setUser(emptyUser)
          return { ok: false, status: 401, message: 'Your session has expired. Please log in again.' }
        }
        return { ok: false, message: response.message || 'Unable to place investment.' }
      }
      refreshCoreData().catch(() => { })
      return { ok: true, message: response.message || 'Investment placed successfully.' }
    } catch (error) {
      return { ok: false, message: error.message || 'Unable to place investment.' }
    }
  }

  const deposit = async ({ amount, method, paymentAccountId, proofFile }) => {
    try {
      if (!proofFile) return { ok: false, message: 'Please attach payment screenshot.' }
      const form = new FormData()
      form.append('amount', String(Number(amount)))
      form.append('method', String(method))
      if (paymentAccountId) form.append('paymentAccountId', String(paymentAccountId))
      form.append('proof', proofFile)
      const response = await request('/wallet/deposit', { method: 'POST', body: form })
      if (!response.ok) {
        if (response.status === 401) {
          clearTokens()
          setIsAuthenticated(false)
          setUser(emptyUser)
          return { ok: false, status: 401, message: 'Your session has expired. Please log in again.' }
        }
        return { ok: false, message: response.message || 'Deposit request failed.' }
      }
      refreshCoreData().catch(() => { })
      return { ok: true, message: response.message || 'Deposit request submitted.' }
    } catch (error) {
      return { ok: false, message: error.message || 'Unable to submit deposit.' }
    }
  }

  const withdraw = async ({ amount, method, accountDetails }) => {
    try {
      const response = await request('/wallet/withdraw', {
        method: 'POST',
        body: { amount: Number(amount), method, accountDetails },
      })
      if (!response.ok) {
        if (response.status === 401) {
          clearTokens()
          setIsAuthenticated(false)
          setUser(emptyUser)
          return { ok: false, status: 401, message: 'Your session has expired. Please log in again.' }
        }
        return { ok: false, message: response.message || 'Withdrawal request failed.' }
      }
      refreshCoreData().catch(() => { })
      return { ok: true, message: response.message || 'Withdrawal request submitted.' }
    } catch (error) {
      return { ok: false, message: error.message || 'Unable to request withdrawal.' }
    }
  }

  const claimInvestment = async (investmentId) => {
    const response = await request(`/investments/${investmentId}/claim`, { method: 'POST' })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to claim investment.' }
    }
    refreshCoreData().catch(() => { })
    return { ok: true, message: response.message || 'Investment claimed successfully.' }
  }

  const withdrawInvestmentEarning = async (investmentId, amount) => {
    const response = await request(`/investments/${investmentId}/withdraw-earning`, {
      method: 'POST',
      body: amount ? { amount: Number(amount) } : {},
    })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to withdraw earning.' }
    }
    refreshCoreData().catch(() => { })
    return { ok: true, message: response.message || 'Earning withdrawn to wallet.' }
  }

  const markNotificationRead = async (notificationId) => {
    const response = await request(`/notifications/${notificationId}/read`, { method: 'PATCH' })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to mark notification as read.' }
    }
    setNotifications((prev) => prev.map((item) => (item.id === notificationId ? { ...item, isRead: true } : item)))
    return { ok: true }
  }

  const updateProfile = async (payload) => {
    const response = await request('/users/me', { method: 'PATCH', body: payload })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to update profile.' }
    }
    refreshCoreData().catch(() => { })
    return { ok: true, message: response.message || 'Profile updated.' }
  }

  const changePassword = async ({ currentPassword, newPassword }) => {
    const response = await request('/users/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to change password.' }
    }
    return { ok: true, message: response.message || 'Password changed.' }
  }

  const setTwoFactor = async (enabled) => {
    const response = await request('/users/two-factor', {
      method: 'PATCH',
      body: { enabled },
    })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to update 2FA.' }
    }
    refreshCoreData().catch(() => { })
    return { ok: true, message: response.message || '2FA updated.' }
  }

  const updateNotifications = async (settings) => {
    const response = await request('/users/notifications', {
      method: 'PATCH',
      body: settings,
    })
    if (!response.ok) {
      return { ok: false, message: response.message || 'Unable to update notifications.' }
    }
    refreshCoreData().catch(() => { })
    return { ok: true, message: response.message || 'Notification settings updated.' }
  }

  const value = useMemo(
    () => ({
      isAuthenticated,
      isBootstrapping,
      user,
      transactions,
      investments,
      referralTree,
      referralCount,
      directReferralCount,
      indirectReferralCount,
      referralEarnings,
      referralEntries,
      commissionStructure,
      withdrawals,
      withdrawalCooldown,
      deposits,
      paymentAccounts,
      notifications,
      socialLinks,
      login,
      googleAuth,
      signup,
      sendOTP,
      forgotPassword,
      verifyResetOtp,
      resetPassword,
      logout,
      invest,
      deposit,
      withdraw,
      updateProfile,
      changePassword,
      setTwoFactor,
      updateNotifications,
      refreshCoreData,
      investmentPlans,
      claimInvestment,
      withdrawInvestmentEarning,
      markNotificationRead,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handler identities omitted to keep a stable provider value
    [
      isAuthenticated,
      isBootstrapping,
      user,
      transactions,
      investments,
      referralTree,
      referralCount,
      directReferralCount,
      indirectReferralCount,
      referralEarnings,
      referralEntries,
      commissionStructure,
      withdrawals,
      withdrawalCooldown,
      deposits,
      paymentAccounts,
      notifications,
      socialLinks,
      refreshCoreData,
      investmentPlans,
      claimInvestment,
      withdrawInvestmentEarning,
      markNotificationRead,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useAppContext() {
  const context = useContext(AppContext)
  if (!context) {
    throw new Error('useAppContext must be used inside AppProvider')
  }
  return context
}
