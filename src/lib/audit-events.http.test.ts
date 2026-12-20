import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { REST_DELETE, REST_GET, REST_PATCH, REST_POST } from '@payloadcms/next/routes'
import { getPayload } from 'payload'
import config from '../payload.config'

const handlers = {
  DELETE: REST_DELETE(config),
  GET: REST_GET(config),
  PATCH: REST_PATCH(config),
  POST: REST_POST(config),
}

type Method = keyof typeof handlers
type LoginResult = { token?: string }
type AuditDocument = {
  id: string | number
  actorID: string
  actorRole: string
  action: string
  targetID: string
}

const invoke = (
  method: Method,
  path: string,
  init: RequestInit = {},
): Promise<Response> => {
  const request = new Request(`http://localhost:3000/api/${path}`, init)
  return handlers[method](request, {
    params: Promise.resolve({ slug: path.split('?')[0].split('/').filter(Boolean) }),
  })
}

const login = async (email: string, password: string): Promise<string> => {
  const response = await invoke('POST', 'staff-users/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  assert.equal(response.status, 200, await response.clone().text())
  const body = (await response.json()) as LoginResult
  assert.ok(body.token)
  return body.token
}

test('audit events are created for article changes and protected through REST access', async () => {
  const payload = await getPayload({ config })
  const suffix = randomUUID()
  const password = `Compass-audit-${randomUUID()}-A9!`
  const adminEmail = `compass-audit-admin-${suffix}@example.test`
  const editorEmail = `compass-audit-editor-${suffix}@example.test`
  const userIDs: Array<string | number> = []
  let articleID: string | number | undefined

  try {
    const admin = await payload.create({
      collection: 'staff-users',
      overrideAccess: true,
      data: {
        name: 'Compass audit administrator',
        email: adminEmail,
        password,
        role: 'administrator',
      },
    })
    userIDs.push(admin.id)

    const editor = await payload.create({
      collection: 'staff-users',
      overrideAccess: true,
      data: {
        name: 'Compass audit editor',
        email: editorEmail,
        password,
        role: 'editor',
      },
    })
    userIDs.push(editor.id)

    const adminToken = await login(adminEmail, password)
    const editorToken = await login(editorEmail, password)

    for (const user of [admin, editor]) {
      const loginEvents = await payload.find({
        collection: 'audit-events',
        where: { targetID: { equals: String(user.id) } },
        limit: 10,
        overrideAccess: true,
      })
      const loginEvent = loginEvents.docs.find(
        (event) => event.action === 'staff.login_succeeded',
      ) as unknown as AuditDocument | undefined
      assert.ok(loginEvent, 'Expected successful staff login to be recorded')
      assert.equal(loginEvent.actorID, String(user.id))
      assert.equal(loginEvent.targetID, String(user.id))
      assert.equal(loginEvent.actorRole, user.role)
    }

    const content = {
      root: {
        type: 'root',
        version: 1,
        direction: 'ltr',
        format: '',
        indent: 0,
        children: [
          {
            type: 'paragraph',
            version: 1,
            direction: 'ltr',
            format: '',
            indent: 0,
            children: [
              {
                type: 'text',
                version: 1,
                text: 'Audit event integration fixture',
                format: 0,
                detail: 0,
                mode: 'normal',
                style: '',
              },
            ],
          },
        ],
      },
    }

    const createArticle = await invoke('POST', 'articles?locale=en', {
      method: 'POST',
      headers: {
        authorization: `JWT ${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Audit event integration fixture',
        slug: `audit-event-${suffix}`,
        content,
        _status: 'draft',
      }),
    })
    assert.equal(createArticle.status, 201, await createArticle.clone().text())
    const createdBody = (await createArticle.json()) as { doc?: { id: string | number }; id?: string | number }
    articleID = createdBody.doc?.id ?? createdBody.id
    assert.ok(articleID)

    const found = await payload.find({
      collection: 'audit-events',
      where: { targetID: { equals: String(articleID) } },
      limit: 10,
      overrideAccess: true,
    })
    const createdEvent = found.docs.find(
      (event) => event.action === 'article.created',
    ) as unknown as AuditDocument | undefined
    assert.ok(createdEvent, 'Expected article.created to be recorded')
    assert.equal(createdEvent.actorID, String(admin.id))
    assert.equal(createdEvent.actorRole, 'administrator')
    assert.equal(createdEvent.targetID, String(articleID))

    const adminRead = await invoke('GET', 'audit-events', {
      method: 'GET',
      headers: { authorization: `JWT ${adminToken}` },
    })
    assert.equal(adminRead.status, 200, await adminRead.clone().text())

    const editorRead = await invoke('GET', 'audit-events', {
      method: 'GET',
      headers: { authorization: `JWT ${editorToken}` },
    })
    assert.equal(editorRead.status, 403, await editorRead.clone().text())

    const createAttempt = await invoke('POST', 'audit-events', {
      method: 'POST',
      headers: {
        authorization: `JWT ${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        actorID: String(admin.id),
        actorRole: 'administrator',
        action: 'article.created',
        targetCollection: 'articles',
        targetID: String(articleID),
      }),
    })
    assert.equal(createAttempt.status, 403, await createAttempt.clone().text())

    const updateAttempt = await invoke('PATCH', `audit-events/${createdEvent.id}`, {
      method: 'PATCH',
      headers: {
        authorization: `JWT ${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ nextValue: 'tampered' }),
    })
    assert.equal(updateAttempt.status, 403, await updateAttempt.clone().text())

    const deleteAttempt = await invoke('DELETE', `audit-events/${createdEvent.id}`, {
      method: 'DELETE',
      headers: { authorization: `JWT ${adminToken}` },
    })
    assert.equal(deleteAttempt.status, 403, await deleteAttempt.clone().text())

    await assert.rejects(
      () =>
        payload.update({
          collection: 'audit-events',
          id: createdEvent.id,
          data: { nextValue: 'tampered' },
          overrideAccess: true,
        }),
      /Audit events are immutable and cannot be updated/,
    )
    await assert.rejects(
      () =>
        payload.delete({
          collection: 'audit-events',
          id: createdEvent.id,
          overrideAccess: true,
        }),
      /Audit events are immutable and cannot be deleted/,
    )

    const logoutResponse = await invoke('POST', 'staff-users/logout', {
      method: 'POST',
      headers: { authorization: `JWT ${adminToken}` },
    })
    assert.equal(logoutResponse.status, 200, await logoutResponse.clone().text())

    const logoutEvents = await payload.find({
      collection: 'audit-events',
      where: { targetID: { equals: String(admin.id) } },
      limit: 10,
      overrideAccess: true,
    })
    const logoutEvent = logoutEvents.docs.find(
      (event) => event.action === 'staff.logout',
    ) as unknown as AuditDocument | undefined
    assert.ok(logoutEvent, 'Expected staff logout to be recorded')
    assert.equal(logoutEvent.actorID, String(admin.id))
    assert.equal(logoutEvent.actorRole, 'administrator')
  } finally {
    if (articleID !== undefined) {
      await payload.delete({ collection: 'articles', id: articleID, overrideAccess: true }).catch(() => undefined)
    }
    for (const id of userIDs) {
      await payload.delete({ collection: 'staff-users', id, overrideAccess: true }).catch(() => undefined)
    }

    const auditTargets = [
      ...(articleID !== undefined ? [{ collection: 'articles' as const, id: articleID }] : []),
      ...userIDs.map((id) => ({ collection: 'staff-users' as const, id })),
    ]
    for (const target of auditTargets) {
      const events = await payload.find({
        collection: 'audit-events',
        where: {
          and: [
            { targetCollection: { equals: target.collection } },
            { targetID: { equals: String(target.id) } },
          ],
        },
        limit: 100,
        overrideAccess: true,
      })
      for (const event of events.docs) {
        await payload.db
          .deleteOne({
            collection: 'audit-events',
            where: { id: { equals: event.id } },
            returning: false,
          })
          .catch(() => undefined)
      }
    }
    await payload.destroy()
  }
})
