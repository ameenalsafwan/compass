import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { REST_DELETE, REST_GET, REST_PATCH, REST_POST, REST_PUT } from '@payloadcms/next/routes'
import { getPayload } from 'payload'
import sharp from 'sharp'
import config from '../payload.config'

const handlers = {
  DELETE: REST_DELETE(config),
  GET: REST_GET(config),
  PATCH: REST_PATCH(config),
  POST: REST_POST(config),
  PUT: REST_PUT(config),
}

type Method = keyof typeof handlers
type StaffRole = 'administrator' | 'editor' | 'reviewer' | 'publisher'
type Document = {
  id: string | number
  rightsVerified?: boolean
  rightsReviewedAt?: string | null
  reviewStatus?: string | null
  title?: string | null
  filename?: string
  sourceUrl?: string | null
  sizes?: { card?: { filename?: string | null }; wide?: { filename?: string | null } }
}
type APIResult = {
  doc?: Document
  id?: string | number
  token?: string
  rightsVerified?: boolean
  rightsReviewedAt?: string | null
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

const aggregateLimitMultipartBody = (
  boundary: string,
  filenames: string[],
  fileSize: number,
): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder()
  const payload = JSON.stringify({
    rightsHolder: 'Compass integration test',
    licenseName: 'Test license',
    licenseEvidence: 'Synthetic aggregate request-size fixture',
    rightsVerified: false,
  })

  async function* chunks(): AsyncGenerator<Uint8Array> {
    for (const filename of filenames) {
      yield encoder.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: image/png\r\n\r\n`,
      )
      let remaining = fileSize
      while (remaining > 0) {
        const size = Math.min(64 * 1024, remaining)
        yield new Uint8Array(size)
        remaining -= size
      }
      yield encoder.encode('\r\n')
    }

    yield encoder.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="_payload"\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--\r\n`,
    )
  }

  const iterator = chunks()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await iterator.next()
      if (next.done) {
        controller.close()
      } else {
        controller.enqueue(next.value)
      }
    },
    cancel() {
      void iterator.return(undefined)
    },
  })
}

const jsonRequest = (method: Method, path: string, token: string, data: unknown) =>
  invoke(method, path, {
    method,
    headers: {
      authorization: `JWT ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(data),
  })

const responseDocument = async (response: Response): Promise<Document> => {
  const body = (await response.json()) as APIResult
  return body.doc ?? body as Document
}

test('media rights are enforced through the Payload REST handlers', async () => {
  const payload = await getPayload({ config })
  const suffix = randomUUID()
  const password = `Compass-test-${randomUUID()}-A9!`
  const roles: StaffRole[] = ['administrator', 'editor', 'reviewer', 'publisher']
  const tokens = new Map<StaffRole, string>()
  const userIDsByRole = new Map<StaffRole, string | number>()
  const mediaIDs: Array<string | number> = []
  const articleIDs: Array<string | number> = []
  const userIDs: Array<string | number> = []
  const png = await sharp({
    create: {
      width: 1600,
      height: 900,
      channels: 3,
      background: { r: 48, g: 96, b: 144 },
    },
  })
    .png()
    .toBuffer()

  const uploadMedia = async (
    token: string,
    rightsVerified: boolean,
    rightsReviewedAt?: string,
    sourceUrl?: string,
  ): Promise<Document> => {
    const form = new FormData()
    const pngBytes = Uint8Array.from(png)
    form.append('file', new File([pngBytes.buffer as ArrayBuffer], 'rights-test.png', { type: 'image/png' }))
    form.append(
      '_payload',
      JSON.stringify({
        rightsHolder: 'Compass integration test',
        licenseName: 'Test license',
        licenseEvidence: 'Synthetic fixture for automated REST testing',
        ...(sourceUrl ? { sourceUrl } : {}),
        rightsVerified,
        ...(rightsReviewedAt ? { rightsReviewedAt } : {}),
      }),
    )

    const response = await invoke('POST', 'media', {
      method: 'POST',
      headers: { authorization: `JWT ${token}` },
      body: form,
    })
    assert.equal(response.status, 201, await response.clone().text())
    const doc = await responseDocument(response)
    mediaIDs.push(doc.id)
    return doc
  }

  const createPublishedArticle = async (
    locale: 'ar' | 'en',
    slug: string,
    mediaID: string | number,
    placement: 'cover' | 'inline',
  ): Promise<string | number> => {
    const content = {
      root: {
        type: 'root',
        version: 1,
        direction: 'ltr',
        format: '',
        indent: 0,
        children: [
          ...(placement === 'inline'
            ? [
                {
                  type: 'upload',
                  version: 1,
                  relationTo: 'media',
                  value: { id: mediaID },
                },
              ]
            : []),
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
                text: 'Compass rights integration fixture',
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
    const response = await jsonRequest(
      'POST',
      `articles?locale=${locale}`,
      tokens.get('publisher')!,
      {
        title: `Rights test ${slug}`,
        slug,
        content,
        ...(placement === 'cover' ? { coverImage: mediaID } : {}),
        _status: 'draft',
      },
    )
    assert.equal(response.status, 201, await response.clone().text())
    const article = await responseDocument(response)
    articleIDs.push(article.id)

    const forbiddenReviewerEdit = await jsonRequest(
      'PATCH',
      `articles/${article.id}?locale=${locale}`,
      tokens.get('reviewer')!,
      { title: 'Reviewer must not edit article content', reviewStatus: 'approved' },
    )
    assert.equal(forbiddenReviewerEdit.status, 200, await forbiddenReviewerEdit.clone().text())
    const reviewerEditResult = await responseDocument(forbiddenReviewerEdit)
    assert.equal(reviewerEditResult.title, `Rights test ${slug}`)
    assert.equal(reviewerEditResult.reviewStatus, 'approved')

    const approval = await jsonRequest(
      'PATCH',
      `articles/${article.id}?locale=${locale}`,
      tokens.get('reviewer')!,
      { reviewStatus: 'approved', reviewNotes: 'Reviewed against the supplied references.' },
    )
    assert.equal(approval.status, 200, await approval.clone().text())

    const contentEdit = await jsonRequest(
      'PATCH',
      `articles/${article.id}?locale=${locale}`,
      tokens.get('editor')!,
      { title: `Updated rights test ${slug}` },
    )
    assert.equal(contentEdit.status, 200, await contentEdit.clone().text())
    const updatedArticle = await responseDocument(contentEdit)
    assert.equal(updatedArticle.reviewStatus, 'pending')

    const staleApprovalPublish = await jsonRequest(
      'PATCH',
      `articles/${article.id}?locale=${locale}`,
      tokens.get('publisher')!,
      { _status: 'published' },
    )
    assert.notEqual(staleApprovalPublish.status, 200)

    const finalApproval = await jsonRequest(
      'PATCH',
      `articles/${article.id}?locale=${locale}`,
      tokens.get('reviewer')!,
      { reviewStatus: 'approved', reviewNotes: 'Re-reviewed after the content update.' },
    )
    assert.equal(finalApproval.status, 200, await finalApproval.clone().text())

    const publication = await jsonRequest(
      'PATCH',
      `articles/${article.id}?locale=${locale}`,
      tokens.get('publisher')!,
      { _status: 'published' },
    )
    assert.equal(publication.status, 200, await publication.clone().text())
    return article.id
  }

  const assertMediaProtection = async (
    mediaID: string | number,
    label: string,
  ): Promise<void> => {
    const revoke = await jsonRequest(
      'PATCH',
      `media/${mediaID}`,
      tokens.get('administrator')!,
      { rightsVerified: false },
    )
    const revokeBody = await revoke.clone().text()
    assert.equal(revoke.status, 500, `Expected rights revocation to be rejected for ${label}: ${revokeBody}`)
    assert.match(revokeBody, /Something went wrong/i)

    const deletion = await invoke('DELETE', `media/${mediaID}`, {
      method: 'DELETE',
      headers: { authorization: `JWT ${tokens.get('administrator')!}` },
    })
    const deletionBody = await deletion.clone().text()
    assert.equal(deletion.status, 500, `Expected deletion to be rejected for ${label}: ${deletionBody}`)
    assert.match(deletionBody, /Something went wrong/i)
  }

  try {
    for (const role of roles) {
      const email = `compass-${role}-${suffix}@example.test`
      const user = await payload.create({
        collection: 'staff-users',
        overrideAccess: true,
        data: {
          name: `Compass ${role}`,
          email,
          password,
          role,
        },
      })
      userIDs.push(user.id)
      userIDsByRole.set(role, user.id)

      const login = await invoke('POST', 'staff-users/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      assert.equal(login.status, 200, await login.clone().text())
      const loginBody = (await login.json()) as APIResult
      assert.ok(loginBody.token, `Expected a JWT for the ${role} account`)
      tokens.set(role, loginBody.token)
    }

    const oversizedFilename = `oversized-${suffix}.png`
    const oversizedForm = new FormData()
    oversizedForm.append(
      'file',
      new File(
        [new Uint8Array(20 * 1024 * 1024 + 1)],
        oversizedFilename,
        { type: 'image/png' },
      ),
    )
    oversizedForm.append(
      '_payload',
      JSON.stringify({
        rightsHolder: 'Compass integration test',
        licenseName: 'Test license',
        licenseEvidence: 'Synthetic oversized upload fixture',
        rightsVerified: false,
      }),
    )
    const oversizedUpload = await invoke('POST', 'media', {
      method: 'POST',
      headers: { authorization: `JWT ${tokens.get('publisher')!}` },
      body: oversizedForm,
    })
    assert.equal(
      oversizedUpload.status,
      413,
      `Expected an oversized media upload to be rejected: ${await oversizedUpload.clone().text()}`,
    )

    const oversizedRecord = await payload.find({
      collection: 'media',
      where: { filename: { equals: oversizedFilename } },
      limit: 1,
      overrideAccess: true,
    })
    assert.equal(oversizedRecord.totalDocs, 0, 'Oversized uploads must not create media records')

    const mediaCollection = payload.config.collections.find(
      (collection) => collection.slug === 'media',
    )
    assert.ok(mediaCollection?.upload && typeof mediaCollection.upload === 'object')
    const oversizedFilePath = resolve(mediaCollection.upload.staticDir!, oversizedFilename)
    await assert.rejects(
      access(oversizedFilePath),
      'Oversized uploads must not leave a partial file on disk',
    )

    const tooManyFileNames = Array.from(
      { length: 4 },
      (_, index) => `too-many-${index}-${suffix}.png`,
    )
    const tooManyFilesForm = new FormData()
    for (const filename of tooManyFileNames) {
      tooManyFilesForm.append(
        'file',
        new File([Uint8Array.from(png)], filename, { type: 'image/png' }),
      )
    }
    tooManyFilesForm.append(
      '_payload',
      JSON.stringify({
        rightsHolder: 'Compass integration test',
        licenseName: 'Test license',
        licenseEvidence: 'Synthetic multipart file-count fixture',
        rightsVerified: false,
      }),
    )
    const tooManyFilesUpload = await invoke('POST', 'media', {
      method: 'POST',
      headers: { authorization: `JWT ${tokens.get('publisher')!}` },
      body: tooManyFilesForm,
    })
    assert.equal(
      tooManyFilesUpload.status,
      413,
      `Expected more than three multipart files to be rejected: ${await tooManyFilesUpload.clone().text()}`,
    )
    for (const filename of tooManyFileNames) {
      const record = await payload.find({
        collection: 'media',
        where: { filename: { equals: filename } },
        limit: 1,
        overrideAccess: true,
      })
      assert.equal(record.totalDocs, 0, 'Rejected multipart file batches must not create media records')
      await assert.rejects(
        access(resolve(mediaCollection.upload.staticDir!, filename)),
        'Rejected multipart file batches must not leave partial files on disk',
      )
    }

    const tooManyFieldsFilename = `too-many-fields-${suffix}.png`
    const tooManyFieldsForm = new FormData()
    tooManyFieldsForm.append(
      'file',
      new File([Uint8Array.from(png)], tooManyFieldsFilename, { type: 'image/png' }),
    )
    tooManyFieldsForm.append(
      '_payload',
      JSON.stringify({
        rightsHolder: 'Compass integration test',
        licenseName: 'Test license',
        licenseEvidence: 'Synthetic multipart field-count fixture',
        rightsVerified: false,
      }),
    )
    for (let index = 0; index < 20; index += 1) {
      tooManyFieldsForm.append(`extra-field-${index}`, 'field-limit fixture')
    }
    const tooManyFieldsUpload = await invoke('POST', 'media', {
      method: 'POST',
      headers: { authorization: `JWT ${tokens.get('publisher')!}` },
      body: tooManyFieldsForm,
    })
    assert.equal(
      tooManyFieldsUpload.status,
      413,
      `Expected more than twenty multipart fields to be rejected: ${await tooManyFieldsUpload.clone().text()}`,
    )
    const tooManyFieldsRecord = await payload.find({
      collection: 'media',
      where: { filename: { equals: tooManyFieldsFilename } },
      limit: 1,
      overrideAccess: true,
    })
    assert.equal(tooManyFieldsRecord.totalDocs, 0, 'Rejected multipart field batches must not create media records')
    await assert.rejects(
      access(resolve(mediaCollection.upload.staticDir!, tooManyFieldsFilename)),
      'Rejected multipart field batches must not leave partial files on disk',
    )

    const oversizedFieldFilename = `oversized-field-${suffix}.png`
    const oversizedFieldForm = new FormData()
    oversizedFieldForm.append(
      'file',
      new File([Uint8Array.from(png)], oversizedFieldFilename, { type: 'image/png' }),
    )
    oversizedFieldForm.append(
      '_payload',
      JSON.stringify({
        rightsHolder: 'Compass integration test',
        licenseName: 'Test license',
        licenseEvidence: 'Synthetic multipart field-size fixture',
        rightsVerified: false,
      }),
    )
    oversizedFieldForm.append('oversized-field', 'x'.repeat(1024 * 1024 + 1))
    const oversizedFieldUpload = await invoke('POST', 'media', {
      method: 'POST',
      headers: { authorization: `JWT ${tokens.get('publisher')!}` },
      body: oversizedFieldForm,
    })
    assert.equal(
      oversizedFieldUpload.status,
      413,
      `Expected a multipart field larger than 1 MiB to be rejected: ${await oversizedFieldUpload.clone().text()}`,
    )
    const oversizedFieldRecord = await payload.find({
      collection: 'media',
      where: { filename: { equals: oversizedFieldFilename } },
      limit: 1,
      overrideAccess: true,
    })
    assert.equal(oversizedFieldRecord.totalDocs, 0, 'Rejected oversized fields must not create media records')
    await assert.rejects(
      access(resolve(mediaCollection.upload.staticDir!, oversizedFieldFilename)),
      'Rejected oversized fields must not leave partial files on disk',
    )

    const aggregateFilenames = Array.from(
      { length: 3 },
      (_, index) => `aggregate-limit-${index}-${suffix}.png`,
    )
    const aggregateBoundary = `compass-aggregate-${suffix}`
    const aggregateBody = aggregateLimitMultipartBody(
      aggregateBoundary,
      aggregateFilenames,
      17 * 1024 * 1024,
    )
    const aggregateLimitUpload = await invoke('POST', 'media', {
      method: 'POST',
      headers: {
        authorization: `JWT ${tokens.get('publisher')!}`,
        'content-type': `multipart/form-data; boundary=${aggregateBoundary}`,
      },
      body: aggregateBody,
      duplex: 'half',
    } as RequestInit)
    assert.equal(
      aggregateLimitUpload.status,
      413,
      `Expected a multipart request larger than 50 MiB to be rejected: ${await aggregateLimitUpload.clone().text()}`,
    )
    for (const filename of aggregateFilenames) {
      const record = await payload.find({
        collection: 'media',
        where: { filename: { equals: filename } },
        limit: 1,
        overrideAccess: true,
      })
      assert.equal(record.totalDocs, 0, 'Rejected aggregate requests must not create media records')
      await assert.rejects(
        access(resolve(mediaCollection.upload.staticDir!, filename)),
        'Rejected aggregate requests must not leave partial files on disk',
      )
    }

    const invalidImageFilename = `invalid-image-${suffix}.png`
    const corruptedPng = Uint8Array.from(png.subarray(0, 33))
    const invalidImageForm = new FormData()
    invalidImageForm.append(
      'file',
      new File([corruptedPng.buffer as ArrayBuffer], invalidImageFilename, { type: 'image/png' }),
    )
    invalidImageForm.append(
      '_payload',
      JSON.stringify({
        rightsHolder: 'Compass integration test',
        licenseName: 'Test license',
        licenseEvidence: 'Synthetic image-processing failure fixture',
        rightsVerified: false,
      }),
    )
    const invalidImageUpload = await invoke('POST', 'media', {
      method: 'POST',
      headers: { authorization: `JWT ${tokens.get('publisher')!}` },
      body: invalidImageForm,
    })
    assert.equal(
      invalidImageUpload.status,
      400,
      `Expected malformed image processing to fail: ${await invalidImageUpload.clone().text()}`,
    )
    const invalidImageRecord = await payload.find({
      collection: 'media',
      where: { filename: { equals: invalidImageFilename } },
      limit: 1,
      overrideAccess: true,
    })
    assert.equal(invalidImageRecord.totalDocs, 0, 'Failed image processing must not create a media record')
    await assert.rejects(
      access(resolve(mediaCollection.upload.staticDir!, invalidImageFilename)),
      'Failed image processing before persistence must not leave a partial file on disk',
    )

    const afterChangeFailureFilename = `after-change-failure-${suffix}.png`
    const afterChangeFailureMarker = `after-change-failure-${suffix}`
    const mediaAfterChangeHooks = mediaCollection.hooks.afterChange
    const originalAfterChangeHookCount = mediaAfterChangeHooks.length
    const afterChangeFailureFilenames: string[] = []
    const afterChangeFailureHook: (typeof mediaAfterChangeHooks)[number] = async ({ doc }) => {
      if (typeof doc.filename === 'string' && doc.filename.includes(afterChangeFailureMarker)) {
        afterChangeFailureFilenames.push(doc.filename)
        const sizes = doc.sizes as
          | Record<string, { filename?: unknown } | null | undefined>
          | undefined
        for (const size of Object.values(sizes ?? {})) {
          if (typeof size?.filename === 'string') {
            afterChangeFailureFilenames.push(size.filename)
          }
        }
        throw new Error('Synthetic afterChange failure for media upload compensation test.')
      }
      return doc
    }
    const afterChangeFailureForm = new FormData()
    afterChangeFailureForm.append(
      'file',
      new File([Uint8Array.from(png)], afterChangeFailureFilename, { type: 'image/png' }),
    )
    afterChangeFailureForm.append(
      '_payload',
      JSON.stringify({
        rightsHolder: 'Compass integration test',
        licenseName: 'Test license',
        licenseEvidence: 'Synthetic post-write failure fixture',
        rightsVerified: false,
      }),
    )
    mediaAfterChangeHooks.push(afterChangeFailureHook)
    let afterChangeFailureUpload: Response
    try {
      afterChangeFailureUpload = await invoke('POST', 'media', {
        method: 'POST',
        headers: { authorization: `JWT ${tokens.get('publisher')!}` },
        body: afterChangeFailureForm,
      })
    } finally {
      mediaAfterChangeHooks.splice(originalAfterChangeHookCount)
    }
    assert.equal(
      afterChangeFailureUpload.status,
      500,
      `Expected the injected afterChange failure to roll back: ${await afterChangeFailureUpload.clone().text()}`,
    )
    const afterChangeFailureRecord = await payload.find({
      collection: 'media',
      where: { filename: { equals: afterChangeFailureFilename } },
      limit: 1,
      overrideAccess: true,
    })
    assert.equal(
      afterChangeFailureRecord.totalDocs,
      0,
      'A failed afterChange hook must roll back the media record',
    )
    assert.equal(
      afterChangeFailureFilenames.length,
      3,
      'The failure fixture must include the original file and both generated image sizes',
    )
    for (const filename of afterChangeFailureFilenames) {
      await assert.rejects(
        access(resolve(mediaCollection.upload.staticDir!, filename)),
        `A failed afterChange hook must remove the already-written local media artifact: ${filename}`,
      )
    }

    const localApiFailureMarker = `local-api-failure-${suffix}`
    const localApiFailureFilename = `${localApiFailureMarker}.png`
    const localApiFailureFilenames: string[] = []
    const localApiFailureHook: (typeof mediaAfterChangeHooks)[number] = async ({ doc }) => {
      if (typeof doc.filename === 'string' && doc.filename.includes(localApiFailureMarker)) {
        localApiFailureFilenames.push(doc.filename)
        const sizes = doc.sizes as
          | Record<string, { filename?: unknown } | null | undefined>
          | undefined
        for (const size of Object.values(sizes ?? {})) {
          if (typeof size?.filename === 'string') {
            localApiFailureFilenames.push(size.filename)
          }
        }
        throw new Error('Synthetic Local API afterChange failure for media upload compensation test.')
      }
      return doc
    }
    const publisherUser = await payload.findByID({
      collection: 'staff-users',
      id: userIDsByRole.get('publisher')!,
      overrideAccess: true,
    })
    mediaAfterChangeHooks.push(localApiFailureHook)
    try {
      await assert.rejects(
        payload.create({
          collection: 'media',
          data: {
            rightsHolder: 'Compass Local API integration test',
            licenseName: 'Test license',
            licenseEvidence: 'Synthetic Local API post-write failure fixture',
            rightsVerified: false,
          },
          file: {
            data: png,
            mimetype: 'image/png',
            name: localApiFailureFilename,
            size: png.byteLength,
          },
          overrideAccess: false,
          user: publisherUser,
        }),
      )
    } finally {
      mediaAfterChangeHooks.splice(originalAfterChangeHookCount)
    }
    assert.equal(
      localApiFailureFilenames.length,
      3,
      'The Local API failure fixture must include the original file and both generated image sizes',
    )
    const localApiFailureRecord = await payload.find({
      collection: 'media',
      where: { filename: { equals: localApiFailureFilename } },
      limit: 1,
      overrideAccess: true,
    })
    assert.equal(localApiFailureRecord.totalDocs, 0, 'A failed Local API hook must roll back the media record')
    for (const filename of localApiFailureFilenames) {
      await assert.rejects(
        access(resolve(mediaCollection.upload.staticDir!, filename)),
        `A failed Local API afterChange hook must remove the written media artifact: ${filename}`,
      )
    }

    const spoofedDate = '2001-01-01T00:00:00.000Z'

    const validSourceMedia = await uploadMedia(
      tokens.get('publisher')!,
      true,
      undefined,
      'https://example.com/media-license',
    )
    assert.equal(validSourceMedia.sourceUrl, 'https://example.com/media-license')

    const mediaCreatedEvents = await payload.find({
      collection: 'audit-events',
      where: {
        and: [
          { targetCollection: { equals: 'media' } },
          { targetID: { equals: String(validSourceMedia.id) } },
        ],
      },
      limit: 10,
      overrideAccess: true,
    })
    const mediaCreatedEvent = mediaCreatedEvents.docs.find(
      (event) => event.action === 'media.created',
    )
    assert.ok(mediaCreatedEvent, 'Expected media.created to be recorded')
    assert.equal(mediaCreatedEvent.actorID, String(userIDsByRole.get('publisher')))
    assert.equal(mediaCreatedEvent.actorRole, 'publisher')
    assert.equal(mediaCreatedEvent.targetID, String(validSourceMedia.id))
    assert.equal(mediaCreatedEvent.previousValue ?? null, null)
    assert.equal(mediaCreatedEvent.nextValue ?? null, null)

    const invalidMediaSourceForm = new FormData()
    const invalidMediaSourceBytes = Uint8Array.from(png)
    invalidMediaSourceForm.append(
      'file',
      new File([invalidMediaSourceBytes.buffer as ArrayBuffer], 'invalid-source.png', { type: 'image/png' }),
    )
    invalidMediaSourceForm.append(
      '_payload',
      JSON.stringify({
        rightsHolder: 'Compass integration test',
        licenseName: 'Test license',
        licenseEvidence: 'Synthetic fixture for automated REST testing',
        rightsVerified: false,
        sourceUrl: 'javascript:alert(1)',
      }),
    )
    const invalidMediaSource = await invoke('POST', 'media', {
      method: 'POST',
      headers: { authorization: `JWT ${tokens.get('publisher')!}` },
      body: invalidMediaSourceForm,
    })
    assert.equal(invalidMediaSource.status, 400, await invalidMediaSource.clone().text())
    const editorMedia = await uploadMedia(tokens.get('editor')!, true, spoofedDate)
    assert.equal(editorMedia.rightsVerified, false)
    assert.equal(editorMedia.rightsReviewedAt ?? null, null)

    const editorUpdate = await jsonRequest(
      'PATCH',
      `media/${editorMedia.id}`,
      tokens.get('editor')!,
      { rightsVerified: true },
    )
    assert.equal(editorUpdate.status, 200, await editorUpdate.clone().text())
    const editorUpdatedDoc = await responseDocument(editorUpdate)
    assert.equal(editorUpdatedDoc.rightsVerified, false)

    const publisherMedia = await uploadMedia(tokens.get('publisher')!, true, spoofedDate)
    assert.equal(publisherMedia.rightsVerified, true)
    assert.ok(publisherMedia.rightsReviewedAt)
    assert.notEqual(publisherMedia.rightsReviewedAt, spoofedDate)

    const originalReviewDate = publisherMedia.rightsReviewedAt
    const publisherTimestampUpdate = await jsonRequest(
      'PATCH',
      `media/${publisherMedia.id}`,
      tokens.get('publisher')!,
      { rightsReviewedAt: spoofedDate },
    )
    assert.equal(
      publisherTimestampUpdate.status,
      200,
      await publisherTimestampUpdate.clone().text(),
    )
    const timestampProtectedDoc = await responseDocument(publisherTimestampUpdate)
    assert.equal(timestampProtectedDoc.rightsReviewedAt, originalReviewDate)

    const editorRightsChange = await jsonRequest(
      'PATCH',
      `media/${publisherMedia.id}`,
      tokens.get('editor')!,
      { licenseEvidence: 'Updated evidence supplied by an editor.' },
    )
    assert.equal(editorRightsChange.status, 200, await editorRightsChange.clone().text())
    const editorRightsChangedDoc = await responseDocument(editorRightsChange)
    assert.equal(editorRightsChangedDoc.rightsVerified, false)
    assert.equal(editorRightsChangedDoc.rightsReviewedAt ?? null, null)

    const publisherReverification = await jsonRequest(
      'PATCH',
      `media/${publisherMedia.id}`,
      tokens.get('publisher')!,
      { rightsVerified: true },
    )
    assert.equal(publisherReverification.status, 200, await publisherReverification.clone().text())
    const reverifiedDoc = await responseDocument(publisherReverification)
    assert.equal(reverifiedDoc.rightsVerified, true)
    assert.ok(reverifiedDoc.rightsReviewedAt)

    const adminMedia = await uploadMedia(tokens.get('administrator')!, false, spoofedDate)
    assert.equal(adminMedia.rightsVerified, false)
    assert.equal(adminMedia.rightsReviewedAt ?? null, null)

    const adminVerification = await jsonRequest(
      'PATCH',
      `media/${adminMedia.id}`,
      tokens.get('administrator')!,
      { rightsVerified: true, rightsReviewedAt: spoofedDate },
    )
    assert.equal(adminVerification.status, 200, await adminVerification.clone().text())
    const adminVerifiedDoc = await responseDocument(adminVerification)
    assert.equal(adminVerifiedDoc.rightsVerified, true)
    assert.ok(adminVerifiedDoc.rightsReviewedAt)
    assert.notEqual(adminVerifiedDoc.rightsReviewedAt, spoofedDate)

    const sourceValidationContent = {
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
                text: 'Source validation fixture',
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
    const invalidSourceCreate = await jsonRequest(
      'POST',
      'articles?locale=en',
      tokens.get('publisher')!,
      {
        title: 'Invalid source fixture',
        slug: `invalid-source-${suffix}`,
        content: sourceValidationContent,
        sources: [{ label: 'Unsafe source', url: 'javascript:alert(1)' }],
        _status: 'draft',
      },
    )
    assert.equal(invalidSourceCreate.status, 400, await invalidSourceCreate.clone().text())

    const validSourceCreate = await jsonRequest(
      'POST',
      'articles?locale=en',
      tokens.get('publisher')!,
      {
        title: 'Valid source fixture',
        slug: `valid-source-${suffix}`,
        content: sourceValidationContent,
        sources: [{ label: 'Reference', url: 'https://example.com/reference' }],
        _status: 'draft',
      },
    )
    assert.equal(validSourceCreate.status, 201, await validSourceCreate.clone().text())
    const validSourceArticle = await responseDocument(validSourceCreate)
    articleIDs.push(validSourceArticle.id)

    const invalidSourceUpdate = await jsonRequest(
      'PATCH',
      `articles/${validSourceArticle.id}?locale=en`,
      tokens.get('publisher')!,
      { sources: [{ label: 'Unsafe source', url: 'data:text/html,unsafe' }] },
    )
    assert.equal(invalidSourceUpdate.status, 400, await invalidSourceUpdate.clone().text())

    assert.ok(publisherMedia.filename, 'Expected the uploaded media to have a stored filename')
    const originalFile = await invoke('GET', `media/file/${publisherMedia.filename}`)
    assert.equal(originalFile.status, 200, await originalFile.clone().text())
    assert.match(originalFile.headers.get('content-type') ?? '', /^image\//)

    const cardFilename = publisherMedia.sizes?.card?.filename
    assert.ok(cardFilename, 'Expected sharp to generate the configured card image size')
    const cardFile = await invoke('GET', `media/file/${cardFilename}`)
    assert.equal(cardFile.status, 200, await cardFile.clone().text())
    assert.match(cardFile.headers.get('content-type') ?? '', /^image\//)

    const anonymousUnverifiedRead = await invoke('GET', `media/${editorMedia.id}`)
    assert.notEqual(anonymousUnverifiedRead.status, 200)

    assert.ok(editorMedia.filename, 'Expected the unverified upload to have a stored filename')
    const anonymousUnverifiedOriginalFile = await invoke('GET', `media/file/${editorMedia.filename}`)
    assert.notEqual(
      anonymousUnverifiedOriginalFile.status,
      200,
      'Anonymous users must not download the original file of an unverified asset',
    )

    const unverifiedCardFilename = editorMedia.sizes?.card?.filename
    assert.ok(unverifiedCardFilename, 'Expected sharp to generate the unverified card image size')
    const anonymousUnverifiedCardFile = await invoke('GET', `media/file/${unverifiedCardFilename}`)
    assert.notEqual(
      anonymousUnverifiedCardFile.status,
      200,
      'Anonymous users must not download a generated size of an unverified asset',
    )

    const anonymousVerifiedRead = await invoke('GET', `media/${publisherMedia.id}`)
    assert.equal(anonymousVerifiedRead.status, 200)

    const coverMedia = await uploadMedia(tokens.get('publisher')!, true)
    const inlineMedia = await uploadMedia(tokens.get('publisher')!, true)
    await createPublishedArticle('ar', `cover-${suffix}`, coverMedia.id, 'cover')
    await createPublishedArticle('en', `inline-${suffix}`, inlineMedia.id, 'inline')

    await assertMediaProtection(coverMedia.id, 'an Arabic published cover')
    await assertMediaProtection(inlineMedia.id, 'an English published inline upload')
  } finally {
    for (const id of articleIDs) {
      await payload.delete({ collection: 'articles', id, overrideAccess: true }).catch(() => undefined)
    }
    for (const id of mediaIDs) {
      await payload.delete({ collection: 'media', id, overrideAccess: true }).catch(() => undefined)
    }
    for (const id of userIDs) {
      await payload
        .delete({ collection: 'staff-users', id, overrideAccess: true })
        .catch(() => undefined)
    }

    const auditTargets = [
      ...articleIDs.map((id) => ({ collection: 'articles' as const, id })),
      ...mediaIDs.map((id) => ({ collection: 'media' as const, id })),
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
