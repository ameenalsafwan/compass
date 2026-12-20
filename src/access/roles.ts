import type { Access, FieldAccess } from 'payload'

export const staffRoles = ['administrator', 'editor', 'reviewer', 'publisher'] as const
export type StaffRole = (typeof staffRoles)[number]

export const roleOf = (user: unknown): StaffRole | undefined => {
  if (!user || typeof user !== 'object' || !('role' in user)) return undefined

  const role = (user as { role?: unknown }).role
  return typeof role === 'string' && staffRoles.includes(role as StaffRole)
    ? (role as StaffRole)
    : undefined
}

export const allowFieldRoles =
  (...allowedRoles: StaffRole[]): FieldAccess =>
  ({ req }) => {
    const role = roleOf(req.user)
    return role ? allowedRoles.includes(role) : false
  }

export const allowRoles =
  (...allowedRoles: StaffRole[]): Access =>
  ({ req }) => {
    const role = roleOf(req.user)
    return role ? allowedRoles.includes(role) : false
  }

export const publishedOrStaff: Access = ({ req }) => {
  if (roleOf(req.user)) return true

  return {
    _status: {
      equals: 'published',
    },
  }
}

export const manageMediaRights: FieldAccess = ({ req }) => {
  const role = roleOf(req.user)
  return role === 'administrator' || role === 'publisher'
}

export const verifiedMediaOrStaff: Access = ({ req }) => {
  if (roleOf(req.user)) return true

  return {
    rightsVerified: {
      equals: true,
    },
  }
}
