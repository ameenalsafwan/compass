import type { CollectionConfig } from 'payload'
import { allowRoles, roleOf } from '../access/roles'
import { recordAuditEvent } from '../lib/audit-event'
import { markStaffLoginAttempt } from '../lib/staff-login-failure-monitor'

export const StaffUsers: CollectionConfig = {
  slug: 'staff-users',
  auth: {
    maxLoginAttempts: 5,
    lockTime: 10 * 60 * 1000,
  },
  access: {
    admin: ({ req }) => Boolean(roleOf(req.user)),
    create: allowRoles('administrator'),
    delete: allowRoles('administrator'),
    read: ({ req }) => Boolean(roleOf(req.user)),
    update: allowRoles('administrator'),
  },
  admin: {
    defaultColumns: ['name', 'email', 'role', 'updatedAt'],
    useAsTitle: 'name',
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'role',
      type: 'select',
      required: true,
      defaultValue: 'editor',
      options: [
        { label: 'Administrator', value: 'administrator' },
        { label: 'Editor', value: 'editor' },
        { label: 'Reviewer', value: 'reviewer' },
        { label: 'Publisher', value: 'publisher' },
      ],
    },
  ],
  hooks: {
    beforeOperation: [
      ({ operation, req }) => {
        if (operation === 'login') {
          markStaffLoginAttempt(req)
        }
      },
    ],
    afterLogin: [
      async ({ req, user }) => {
        await recordAuditEvent({
          req,
          action: 'staff.login_succeeded',
          targetCollection: 'staff-users',
          targetID: user.id,
        })
        return user
      },
    ],
    afterLogout: [
      async ({ req }) => {
        const user = req.user as { id?: string | number } | null
        if (user?.id !== undefined) {
          await recordAuditEvent({
            req,
            action: 'staff.logout',
            targetCollection: 'staff-users',
            targetID: user.id,
          })
        }
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, operation, req }) => {
        if (operation === 'create') {
          await recordAuditEvent({
            req,
            action: 'staff.created',
            targetCollection: 'staff-users',
            targetID: doc.id,
            nextValue: doc.role,
          })
        } else if (previousDoc?.role !== doc.role) {
          await recordAuditEvent({
            req,
            action: 'staff.role_changed',
            targetCollection: 'staff-users',
            targetID: doc.id,
            previousValue: previousDoc?.role,
            nextValue: doc.role,
          })
        }
        return doc
      },
    ],
    afterDelete: [
      async ({ doc, req }) => {
        await recordAuditEvent({
          req,
          action: 'staff.deleted',
          targetCollection: 'staff-users',
          targetID: doc.id,
          previousValue: doc.role,
        })
        return doc
      },
    ],
  },
  timestamps: true,
}
