import type { PayloadRequest } from 'payload'
import { roleOf } from '../access/roles'

export type AuditAction =
  | 'article.created'
  | 'article.content_changed'
  | 'article.published'
  | 'article.unpublished'
  | 'article.review_decision_changed'
  | 'article.deleted'
  | 'staff.created'
  | 'staff.role_changed'
  | 'staff.deleted'
  | 'staff.login_succeeded'
  | 'staff.logout'
  | 'media.created'
  | 'media.rights_metadata_changed'
  | 'media.rights_verified'
  | 'media.rights_revoked'
  | 'media.deleted'

export type AuditTargetCollection = 'articles' | 'staff-users' | 'media'

type RecordAuditEventArgs = {
  req: PayloadRequest
  action: AuditAction
  targetCollection: AuditTargetCollection
  targetID: string | number
  previousValue?: string | null
  nextValue?: string | null
}

export const recordAuditEvent = async ({
  req,
  action,
  targetCollection,
  targetID,
  previousValue,
  nextValue,
}: RecordAuditEventArgs): Promise<void> => {
  const actor = req.user as { id?: string | number } | null
  const actorRole = roleOf(req.user)

  if (actor?.id === undefined || actorRole === undefined) return

  await req.payload.create({
    collection: 'audit-events',
    data: {
      actorID: String(actor.id),
      actorRole,
      action,
      targetCollection,
      targetID: String(targetID),
      ...(previousValue !== undefined ? { previousValue } : {}),
      ...(nextValue !== undefined ? { nextValue } : {}),
    },
    overrideAccess: true,
    req,
  })
}
