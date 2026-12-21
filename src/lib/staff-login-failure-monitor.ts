import { AuthenticationError, LockedAuth, type PayloadRequest } from 'payload'

export type StaffLoginFailureCategory = 'invalid_credentials' | 'locked_account'

type MonitorRequest = {
  context?: Record<string, unknown>
  payload: {
    logger: {
      warn: (entry: Record<string, unknown>) => unknown
    }
  }
}

type MonitorArgs = {
  error: unknown
  now?: number
  req: MonitorRequest
}

type WindowState = {
  startedAt: number
  suppressedAttempts: number
}

export const createStaffLoginFailureMonitor = (windowMs = 60_000) => {
  const windows = new Map<StaffLoginFailureCategory, WindowState>()

  return ({ error, now = Date.now(), req }: MonitorArgs): boolean => {
    if (req.context?.staffLoginAttempt !== true) {
      return false
    }

    const category: StaffLoginFailureCategory | undefined =
      error instanceof LockedAuth
        ? 'locked_account'
        : error instanceof AuthenticationError
          ? 'invalid_credentials'
          : undefined

    if (!category) {
      return false
    }

    const previous = windows.get(category)
    if (previous && now >= previous.startedAt && now - previous.startedAt < windowMs) {
      previous.suppressedAttempts += 1
      return false
    }

    windows.set(category, { startedAt: now, suppressedAttempts: 0 })

    try {
      req.payload.logger.warn({
        event: 'staff.login_failed',
        category,
        suppressedAttempts: previous?.suppressedAttempts ?? 0,
      })
    } catch {
      // Monitoring must never change the authentication response.
    }

    return true
  }
}

const monitor = createStaffLoginFailureMonitor()

export const markStaffLoginAttempt = (req: Pick<PayloadRequest, 'context'>): void => {
  req.context = req.context ?? {}
  req.context.staffLoginAttempt = true
}

export const monitorStaffLoginFailure = ({
  error,
  req,
}: {
  error: Error
  req: PayloadRequest
}): void => {
  monitor({
    error,
    req: req as unknown as MonitorRequest,
  })
}
