import { expect, test, type Page, type Response } from '@playwright/test'
import sharp from 'sharp'
import { randomUUID } from 'node:crypto'

type CSPViolation = {
  blockedURI: string
  effectiveDirective: string
  violatedDirective: string
}

declare global {
  interface Window {
    __cspViolations?: CSPViolation[]
  }
}

type APIResult = {
  status: number
  body: unknown
}

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000'
const baseOrigin = new URL(baseURL).origin

const assertCurrentCSP = (response: Response | null): void => {
  expect(response, 'Expected a page response').not.toBeNull()
  const policy = response!.headers()['content-security-policy'] ?? ''
  expect(policy).toContain("object-src 'none'")
  expect(policy).toContain("base-uri 'self'")
  expect(policy).toContain("frame-ancestors 'self'")
  expect(policy).toContain("form-action 'self'")
}

const assertNoCSPViolations = async (page: Page): Promise<void> => {
  const violations = await page.evaluate(() => window.__cspViolations ?? [])
  expect(violations, JSON.stringify(violations)).toEqual([])
}

const browserAPI = async (
  page: Page,
  method: string,
  path: string,
  data?: unknown,
): Promise<APIResult> => {
  const requestBody = data === undefined ? undefined : JSON.stringify(data)
  const response = await page.context().request.fetch(new URL(path, baseURL).toString(), {
    method,
    data: requestBody,
    headers: {
      Origin: baseOrigin,
      Referer: `${baseURL}/admin`,
      ...(requestBody === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
  })
  const text = await response.text()
  let body: unknown = text
  try {
    body = JSON.parse(text)
  } catch {
    // Keep the original response text for useful failure output.
  }
  return { status: response.status(), body }
}

test('admin login, editor navigation, media upload, and public article rendering respect the current CSP baseline', async ({
  page,
}) => {
  test.setTimeout(180_000)

  const email = process.env.E2E_ADMIN_EMAIL
  const password = process.env.E2E_ADMIN_PASSWORD
  expect(email, 'E2E_ADMIN_EMAIL must be configured').toBeTruthy()
  expect(password, 'E2E_ADMIN_PASSWORD must be configured').toBeTruthy()

  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  const sameOriginFailures: string[] = []
  const serverErrors: string[] = []
  const fontRequests: string[] = []

  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('requestfailed', (request) => {
    const url = new URL(request.url())
    const error = request.failure()?.errorText ?? ''
    if (
      url.origin === baseOrigin &&
      !error.includes('ERR_ABORTED') &&
      !url.pathname.includes('/_next/webpack-hmr')
    ) {
      sameOriginFailures.push(`${request.method()} ${url.pathname}: ${error}`)
    }
  })
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (url.origin === baseOrigin && response.status() >= 500) {
      serverErrors.push(`${response.status()} ${url.pathname}`)
    }
  })
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      fontRequests.push(url.origin)
    }
  })

  await page.addInitScript(() => {
    window.__cspViolations = []
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations?.push({
        blockedURI: event.blockedURI,
        effectiveDirective: event.effectiveDirective,
        violatedDirective: event.violatedDirective,
      })
    })
  })

  let mediaId: string | number | undefined
  let articleId: string | number | undefined
  let draftArticleId: string | number | undefined
  let englishArticleId: string | number | undefined
  let englishDraftArticleId: string | number | undefined
  let mediaFilename: string | undefined

  try {
    const loginResponse = await page.goto('/admin/login', { waitUntil: 'domcontentloaded' })
    assertCurrentCSP(loginResponse)
    await expect(page.locator('input[name="email"]')).toBeVisible()
    await page.locator('input[name="email"]').fill(email!)
    await page.locator('input[name="password"]').fill(password!)
    await page.getByRole('button', { name: /log in|login/i }).click()
    await expect(page).not.toHaveURL(/\/admin\/login/)
    await assertNoCSPViolations(page)

    const editorResponse = await page.goto('/admin/collections/articles', {
      waitUntil: 'domcontentloaded',
    })
    assertCurrentCSP(editorResponse)
    await expect(page.getByText('Articles', { exact: true }).first()).toBeVisible()
    await assertNoCSPViolations(page)

    const mediaResponse = await page.goto('/admin/collections/media/create', {
      waitUntil: 'domcontentloaded',
    })
    assertCurrentCSP(mediaResponse)
    await expect(page.locator('input[type="file"]').first()).toBeAttached()

    await page.locator('input[name="rightsHolder"]').fill('COMPASS E2E synthetic asset')
    await page.locator('input[name="licenseName"]').fill('Synthetic test asset')
    await page
      .locator('textarea[name="licenseEvidence"]')
      .fill('Generated synthetic image fixture for the automated browser smoke test.')
    await page.locator('input[name="rightsVerified"]').check()

    const suffix = randomUUID()
    const fileName = `csp-browser-smoke-${suffix}.png`
    const imageBuffer = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 3,
        background: { r: 40, g: 90, b: 150 },
      },
    })
      .png()
      .toBuffer()

    const uploadResponsePromise = page.waitForResponse(
      (response) => {
        const url = new URL(response.url())
        return (
          url.origin === baseOrigin &&
          url.pathname === '/api/media' &&
          response.request().method() === 'POST'
        )
      },
      { timeout: 60_000 },
    )

    await page.locator('input[type="file"]').first().setInputFiles({
      name: fileName,
      mimeType: 'image/png',
      buffer: imageBuffer,
    })
    await page.getByRole('button', { name: /save/i }).first().click()

    const uploaded = await uploadResponsePromise
    const uploadedBody = await uploaded.text()
    expect(
      [200, 201],
      `Media upload failed with HTTP ${uploaded.status()}: ${uploadedBody}`,
    ).toContain(uploaded.status())
    const uploadPayload = JSON.parse(uploadedBody) as {
      doc?: { id?: string | number; filename?: string }
      id?: string | number
      filename?: string
    }
    const uploadedDoc = uploadPayload.doc ?? uploadPayload
    mediaId = uploadedDoc.id
    mediaFilename = uploadedDoc.filename
    expect(mediaId).toBeDefined()
    expect(mediaFilename).toBeTruthy()
    const mediaRead = await browserAPI(page, 'GET', `/api/media/${mediaId}?depth=0`)
    expect(mediaRead.status, JSON.stringify(mediaRead.body)).toBe(200)
    const mediaReadDoc = (
      (mediaRead.body as { doc?: { rightsVerified?: boolean } }).doc ?? mediaRead.body
    ) as { rightsVerified?: boolean }
    expect(mediaReadDoc.rightsVerified).toBe(true)
    await assertNoCSPViolations(page)

    const slug = `csp-browser-smoke-${suffix}`
    const title = `CSP Browser Smoke ${suffix.slice(0, 8)}`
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
                text: 'Browser CSP smoke article content.',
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

    const created = await browserAPI(page, 'POST', '/api/articles?locale=ar', {
      title,
      slug,
      summary: 'إِسْتِخْدَامُ البُوصْلَة في المكتبة مع اختبار المتصفح الآلي.',
      content,
      coverImage: mediaId!,
      publishedAt: new Date().toISOString(),
      _status: 'draft',
    })
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    articleId = (
      created.body as { doc?: { id?: string | number } }
    ).doc?.id
    expect(articleId).toBeDefined()

    const approved = await browserAPI(
      page,
      'PATCH',
      `/api/articles/${articleId}?locale=ar`,
      { reviewStatus: 'approved', reviewNotes: 'Reviewed for the automated browser smoke test.' },
    )
    expect(approved.status, JSON.stringify(approved.body)).toBe(200)
    const approvedRead = await browserAPI(
      page,
      'GET',
      `/api/articles/${articleId}?locale=ar&depth=1`,
    )
    expect(approvedRead.status, JSON.stringify(approvedRead.body)).toBe(200)
    const approvedDoc = (
      (approvedRead.body as { doc?: { reviewStatus?: string; reviewedContentHash?: string | null } }).doc ??
      approvedRead.body
    ) as { reviewStatus?: string; reviewedContentHash?: string | null }
    expect(approvedDoc.reviewStatus).toBe('approved')
    expect(approvedDoc.reviewedContentHash).toBeTruthy()

    const published = await browserAPI(
      page,
      'PATCH',
      `/api/articles/${articleId}?locale=ar`,
      { _status: 'published' },
    )
    expect(published.status, JSON.stringify(published.body)).toBe(200)

    const searchResponse = await page.goto(`/search?q=${encodeURIComponent('Browser CSP smoke')}`, {
      waitUntil: 'domcontentloaded',
    })
    assertCurrentCSP(searchResponse)
    await expect(page.getByRole('heading', { level: 1, name: 'البحث في مكتبة البوصلة' })).toBeVisible()
    await expect(page.getByRole('link', { name: title })).toBeVisible()
    await assertNoCSPViolations(page)

    const normalizedArabicSearchResponse = await page.goto(
      `/search?q=${encodeURIComponent('استخدام البوصلة')}`,
      { waitUntil: 'domcontentloaded' },
    )
    assertCurrentCSP(normalizedArabicSearchResponse)
    await expect(page.getByRole('link', { name: title })).toBeVisible()
    await assertNoCSPViolations(page)

    const draftSlug = `csp-browser-smoke-draft-${suffix}`
    const draftTitle = `Private Draft Search Sentinel ${suffix.slice(0, 8)}`
    const draftCreated = await browserAPI(page, 'POST', '/api/articles?locale=ar', {
      title: draftTitle,
      slug: draftSlug,
      summary: 'This draft must never appear in public search results.',
      content,
      _status: 'draft',
    })
    expect(draftCreated.status, JSON.stringify(draftCreated.body)).toBe(201)
    draftArticleId = (draftCreated.body as { doc?: { id?: string | number } }).doc?.id
    expect(draftArticleId).toBeDefined()

    const draftSearchResponse = await page.goto(
      `/search?q=${encodeURIComponent('Private Draft Search Sentinel')}`,
      { waitUntil: 'domcontentloaded' },
    )
    assertCurrentCSP(draftSearchResponse)
    await expect(page.getByRole('heading', { name: 'لم نعثر على نتائج مطابقة.' })).toBeVisible()
    await expect(page.getByRole('link', { name: draftTitle })).toHaveCount(0)
    await assertNoCSPViolations(page)

    const englishSlug = `csp-browser-smoke-en-${suffix}`
    const englishTitle = `COMPASS English Search Smoke ${suffix.slice(0, 8)}`
    const englishContent = {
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
                text: 'English browser search smoke article content.',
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
    const englishCreated = await browserAPI(page, 'POST', '/api/articles?locale=en', {
      title: englishTitle,
      slug: englishSlug,
      summary: 'A published English article used to verify locale-specific search.',
      content: englishContent,
      publishedAt: new Date().toISOString(),
      _status: 'draft',
    })
    expect(englishCreated.status, JSON.stringify(englishCreated.body)).toBe(201)
    englishArticleId = (englishCreated.body as { doc?: { id?: string | number } }).doc?.id
    expect(englishArticleId).toBeDefined()

    const englishApproved = await browserAPI(
      page,
      'PATCH',
      `/api/articles/${englishArticleId}?locale=en`,
      { reviewStatus: 'approved', reviewNotes: 'Reviewed for the English browser search smoke test.' },
    )
    expect(englishApproved.status, JSON.stringify(englishApproved.body)).toBe(200)
    const englishPublished = await browserAPI(
      page,
      'PATCH',
      `/api/articles/${englishArticleId}?locale=en`,
      { _status: 'published' },
    )
    expect(englishPublished.status, JSON.stringify(englishPublished.body)).toBe(200)

    const englishSearchResponse = await page.goto(
      `/en/search?q=${encodeURIComponent('COMPASS English Search Smoke')}`,
      { waitUntil: 'domcontentloaded' },
    )
    assertCurrentCSP(englishSearchResponse)
    await expect(page.getByRole('heading', { level: 1, name: 'Search the COMPASS library' })).toBeVisible()
    await expect(page.getByRole('link', { name: englishTitle })).toBeVisible()
    await assertNoCSPViolations(page)

    const arabicOnlySearchInEnglish = await page.goto(
      `/en/search?q=${encodeURIComponent('استخدام البوصلة في المكتبة')}`,
      { waitUntil: 'domcontentloaded' },
    )
    assertCurrentCSP(arabicOnlySearchInEnglish)
    await expect(page.getByRole('heading', { name: 'No matching results found.' })).toBeVisible()
    await expect(page.getByRole('link', { name: title })).toHaveCount(0)
    await assertNoCSPViolations(page)

    const englishOnlySearchInArabic = await page.goto(
      `/search?q=${encodeURIComponent('locale-specific search')}`,
      { waitUntil: 'domcontentloaded' },
    )
    assertCurrentCSP(englishOnlySearchInArabic)
    await expect(page.getByRole('heading', { name: 'لم نعثر على نتائج مطابقة.' })).toBeVisible()
    await expect(page.getByRole('link', { name: englishTitle })).toHaveCount(0)
    await assertNoCSPViolations(page)

    const englishDraftSlug = `csp-browser-smoke-en-draft-${suffix}`
    const englishDraftTitle = `Private English Draft Search Sentinel ${suffix.slice(0, 8)}`
    const englishDraftCreated = await browserAPI(page, 'POST', '/api/articles?locale=en', {
      title: englishDraftTitle,
      slug: englishDraftSlug,
      summary: 'This English draft must never appear in public search results.',
      content: englishContent,
      _status: 'draft',
    })
    expect(englishDraftCreated.status, JSON.stringify(englishDraftCreated.body)).toBe(201)
    englishDraftArticleId = (englishDraftCreated.body as { doc?: { id?: string | number } }).doc?.id
    expect(englishDraftArticleId).toBeDefined()

    const englishDraftSearchResponse = await page.goto(
      `/en/search?q=${encodeURIComponent('Private English Draft Search Sentinel')}`,
      { waitUntil: 'domcontentloaded' },
    )
    assertCurrentCSP(englishDraftSearchResponse)
    await expect(page.getByRole('heading', { name: 'No matching results found.' })).toBeVisible()
    await expect(page.getByRole('link', { name: englishDraftTitle })).toHaveCount(0)
    await assertNoCSPViolations(page)

    const articleResponse = await page.goto(`/articles/${slug}`, {
      waitUntil: 'domcontentloaded',
    })
    assertCurrentCSP(articleResponse)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByText('Browser CSP smoke article content.')).toBeVisible()
    const jsonLdScript = page.locator('script[type="application/ld+json"]').first()
    await expect(jsonLdScript).toBeAttached()
    const jsonLd = await jsonLdScript.textContent()
    expect(jsonLd).toContain(title)

    const coverImage = page.locator(`img[src*="${mediaFilename}"]`).first()
    await expect(coverImage).toBeVisible()
    await expect
      .poll(async () => coverImage.evaluate((element) => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)

    const imageSource = await coverImage.getAttribute('src')
    expect(imageSource).toBeTruthy()
    expect(new URL(imageSource!, baseURL).origin).toBe(baseOrigin)

    await page.evaluate(async () => {
      await document.fonts.ready
      return document.fonts.status
    })
    await assertNoCSPViolations(page)

    expect(fontRequests).toContain('https://fonts.googleapis.com')
    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
    expect(sameOriginFailures).toEqual([])
    expect(serverErrors).toEqual([])

    console.info(
      'CSP_BROWSER_INVENTORY',
      JSON.stringify({
        fontOrigins: [...new Set(fontRequests)],
        mediaOrigin: new URL(imageSource!, baseURL).origin,
        jsonLdPresent: true,
        cspViolations: [],
      }),
    )
  } finally {
    if (englishDraftArticleId !== undefined) {
      await browserAPI(page, 'DELETE', `/api/articles/${englishDraftArticleId}?locale=en`).catch(() => undefined)
    }
    if (englishArticleId !== undefined) {
      await browserAPI(page, 'DELETE', `/api/articles/${englishArticleId}?locale=en`).catch(() => undefined)
    }
    if (draftArticleId !== undefined) {
      await browserAPI(page, 'DELETE', `/api/articles/${draftArticleId}?locale=ar`).catch(() => undefined)
    }
    if (articleId !== undefined) {
      await browserAPI(page, 'DELETE', `/api/articles/${articleId}?locale=ar`).catch(() => undefined)
    }
    if (mediaId !== undefined) {
      await browserAPI(page, 'DELETE', `/api/media/${mediaId}`).catch(() => undefined)
    }
  }
})
