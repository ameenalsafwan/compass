# CSP Source Inventory

**Review date:** 2026-12-21  
**Scope:** COMPASS Next.js 16 / Payload 3.97.0 frontend and admin.  
**Decision:** inventory only. No CSP directive was tightened, no report-only header was added, and no external reporting destination was assumed.

## Current enforced baseline

`src/lib/security-headers.ts` currently emits:

```text
object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'
```

`next.config.ts` applies the security headers to all paths. Production also receives HSTS; the response includes X-Content-Type-Options, X-Frame-Options, Referrer-Policy, and Permissions-Policy.

This is a **partial baseline, not a strict CSP**. It does not define `default-src`, `script-src`, `style-src`, `img-src`, `font-src`, or `connect-src`; those resource classes remain unrestricted by CSP. The existing header tests verify the current baseline only.

## Source inventory

| Resource class | Observed source/use | CSP consequence |
|---|---|---|
| Stylesheets / fonts | `src/app/(frontend)/globals.css` imports IBM Plex Sans Arabic from `https://fonts.googleapis.com`. The English layout imports the same global stylesheet, so the request is not Arabic-only. | If the font remains externally hosted, `style-src` must account for `https://fonts.googleapis.com`. |
| Font files | Google Fonts CSS loads font assets from `https://fonts.gstatic.com`. | If externally hosted, `font-src` must account for `https://fonts.gstatic.com`. Self-hosting the font would remove both external origins. |
| Scripts | No third-party script loader, analytics SDK, tag manager, or external auth script was found. Public article pages embed inline JSON-LD using `script type="application/ld+json"`; Next.js hydration and the Payload admin bundle are first-party, but their inline/bootstrap behavior has not been tested under a restrictive `script-src`. | Do not add `script-src` yet. Playwright tests must establish how JSON-LD, Next hydration, and Payload admin behave; do not guess at `unsafe-inline` or `unsafe-eval`. |
| Images | Public article pages use Payload media `image.url` and `createImageSrcSet(image)`; the admin upload UI also previews selected media. The default storage path is local. | A local deployment needs same-origin images; admin previews may require `blob:` or `data:`. If the optional S3 adapter is enabled, the exact configured public storage origin must be identified before setting `img-src`; do not add a broad `https:` wildcard. |
| API connections | Payload REST/GraphQL and Next server actions are same-origin in the current app. No third-party browser API, analytics, or telemetry connection was found. | Start with `connect-src 'self'` as a test candidate, then validate actual browser traffic. |
| Frames / workers / media | No iframe/embed, external frame, Web Worker, or service-worker source was found in the application code search. | Keep `frame-src` restricted unless a concrete embed is introduced; verify admin behavior before adding worker/media directives. |
| External article references | Article source URLs are rendered as ordinary links after URL validation; they are not fetched by the page as scripts, styles, images, or API connections. | These URLs do not justify broadening `connect-src` or `img-src`. |
| Images from object storage | `src/payload.config.ts` enables the S3 adapter only when its complete environment configuration is present. No provider or production endpoint has been selected. | Do not guess the eventual storage hostname. Add only the exact approved origin after provider selection and a browser test. |

## Initial directive candidates — not yet enforced

- `default-src 'self'`: baseline candidate, but it must be paired with explicit directives and tested against Next/Payload.
- `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'`, `form-action 'self'`: already enforced.
- `connect-src 'self'`: candidate for current same-origin application traffic.
- `style-src`: at minimum self plus Google Fonts CSS while the external import remains; inline style requirements in Payload admin are unknown.
- `font-src`: self plus Google Fonts font origin while the external font remains.
- `img-src`: self, with data/blob only if browser tests prove they are needed for admin previews; add a specific object-storage origin only after it is approved.
- `script-src`: unresolved. The Next/Payload admin boot path must be tested before choosing nonce/hash strategy. Do not add unsafe inline/eval as a shortcut.
- `worker-src`, `frame-src`, and `media-src`: keep narrow and add sources only when a concrete tested feature requires them.

## Reporting and rollout boundary

There is no approved CSP report collector, retention policy, or alert destination. Do not emit `Content-Security-Policy-Report-Only`, `report-uri`, or `report-to` until a real collection path and privacy/retention rules exist. Browser-side `securitypolicyviolation` events in tests can provide compatibility evidence without introducing a production report sink.

## Browser smoke implementation

A Playwright 1.66.1 / Chromium suite is added in `playwright.config.ts` and `e2e/csp-browser-smoke.spec.ts`, with a dedicated PostgreSQL-backed workflow at `.github/workflows/browser-smoke.yml`. It exercises admin login, Articles editor navigation, Media upload with rights metadata, and public article rendering with the uploaded image. It asserts the current CSP header, records Google Fonts origins, checks the media origin, and captures `securitypolicyviolation`, same-origin request failures, server errors, and page errors. It also verifies the inline JSON-LD block is present. CI validation is pending for this change.

This establishes compatibility evidence for the current baseline; it does not prove that a stricter `script-src` or `style-src` is safe.

## Source files reviewed

- `next.config.ts`
- `src/lib/security-headers.ts`
- `src/lib/security-headers.test.ts`
- `src/app/(frontend)/globals.css`
- `src/app/(frontend)/layout.tsx`
- `src/app/(english)/en/layout.tsx`
- `src/app/(payload)/layout.tsx`
- `src/lib/image-srcset.ts`
- `src/payload.config.ts`
- `src/app/(frontend)/articles/[slug]/page.tsx`
- `src/app/(english)/en/articles/[slug]/page.tsx`
