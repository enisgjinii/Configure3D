# Configure3D launch checklist

## Code / production infrastructure

- [x] Production Vercel app and Frankfurt (`fra1`) compute
- [x] Persistent PostgreSQL sessions with expiring Shopify offline tokens
- [x] Embedded Shopify Admin authentication
- [x] Shopify Files GLB and personalization asset flows
- [x] Theme App Extension
- [x] Shopify Cart Transform pricing function
- [x] Versioned Product Graph, drafts, publish, rollback, QA, and approvals
- [x] Plan-aware configurator product limits
- [x] Plan-aware persistent saved-configuration limits and deletion workflow
- [x] Signed app-proxy saved configuration links
- [x] Signed/direct shopper artwork upload path
- [x] Analytics retention by plan
- [x] Privacy, Terms, Support, Demo, and Health public routes
- [x] Mandatory compliance webhook configuration in `shopify.app.toml`
- [x] `app/uninstalled` and `app/scopes_update` lifecycle handlers
- [x] Customer/shop redact handlers
- [x] Recovery UI with reference IDs, sanitized diagnostics, and support path
- [x] Launch/readiness static audit (`npm run audit:launch`)
- [x] Shopify-admin UI audit (`npm run audit:ui`)
- [x] Production smoke script (`npm run smoke:production`)
- [x] CI gates for UI, launch consistency, core, pricing, security, RBAC, approvals, libraries, and plan limits
- [x] Release the current Shopify app version after the final launch-readiness commit — Shopify 1.6.2 active
- [x] Verify the released compliance subscriptions from Shopify after deployment
- [x] Send a non-destructive signed test webhook (`customers/data_request`) after release
- [x] Prepare App Store icon (1200 x 1200), five unique 1600 x 900 screenshots, alt text, submission fields, and reviewer screencast script
- [x] Prepare reviewer sample GLB and reference it from reviewer instructions/screencast materials
- [x] Verify expired offline-token refresh end-to-end and enforce bounded Shopify/auth network recovery
- [x] Verify repeated cold Studio and Organization Library loads after serverless DB pool tuning with zero P2024/5xx in the validation window

## Merchant QA before broad public launch

- [x] Development-store plan switching: Growth → Starter → Growth → Scale → Growth; final state restored to Growth
- [x] Saved-configuration signed route suite: save/load validation, isolation, billing/plan-limit handling, and invalid-token behavior
- [x] Expired Shopify offline-session refresh and API timeout recovery verified without disabling authentication
- [x] Production smoke covers Health, legal/support/demo/early-access routes, API auth guard, admin auth guard, and unsigned app-proxy rejection
- [x] Existing development-store storefront QA: Theme App Extension/runtime renders the Configure3D Demo Cabinet with six configurable parts and live controls
- [x] Existing development-store cart pricing QA: GBP 4,000 base product resolves to GBP 4,500 configured cart total through authoritative Shopify pricing
- [x] Embedded production Analytics and Health re-entry QA: Analytics rendered live metrics after retry; Health rendered 100/100 with 1 publishable product, 0 errors, and 0 warnings
- [ ] Fresh install → plan → product → GLB → choices/rules → publish → theme block → storefront → cart on a disposable reviewer store
- [ ] On a real Shopify-billed QA store: upgrade/downgrade monthly plans, then cancel and verify publish becomes gated
- [x] Storefront save/share: create persistent saved configuration, reopen the signed app-proxy link, delete it in Admin, and verify usage returns from 1 / 5,000 to 0 / 5,000
- [ ] Test invalid GLB, failed Shopify file processing, pricing mismatch, and failed publish recovery in the reviewer store
- [ ] Test uninstall then reinstall on a disposable QA store; verify old sessions are gone and merchant account becomes active again
- [ ] Test Chrome desktop, Safari desktop, iPhone Safari, Android Chrome, slow network, and reduced-motion mode
- [ ] Test at least two Online Store themes, including a current Shopify reference theme

> QA observation (2026-09-13): the first cold Analytics request hit one bounded 503 after a slow offline-session lookup; the automatic/re-entry request returned 200 and Analytics rendered normally. It was the only 5xx and only slow-session lookup found in the preceding 24-hour production-log check. Keep monitoring, but do not weaken Shopify authentication or session validation to mask transient infrastructure latency.

## Shopify Partner Dashboard — manual account/distribution work

- [x] Confirm **Public App Store distribution** in the Partner/Dev Dashboard — completed 2026-09-12
- [ ] Complete the App Store registration declaration and one-time $19 registration fee (owner action)
- [ ] Confirm API/app contact email
- [ ] Add emergency developer email and phone
- [ ] Confirm protected customer data settings/scopes match the app
- [ ] Configure App Store pricing to match Starter $49 / Growth $99 / Scale $299 and 7-day trial
- [ ] Add support email and support URL
- [ ] Add privacy policy and terms URLs
- [ ] Upload prepared `docs/app-store/app-icon-1200.png`
- [ ] Paste the current listing copy from `docs/app-store-listing.md`
- [ ] Upload the five prepared 1600 × 900 files from `docs/app-store/screenshots/` and paste alt text from `docs/app-store/assets.md`
- [ ] Record/upload the English review screencast using `docs/app-store/review-screencast-script.md`
- [ ] Add reviewer test credentials and the current `docs/review-instructions.md` workflow
- [ ] Run Shopify automated App Store checks
- [ ] Submit for review

## Launch decision

**Paid pilot/private onboarding can begin after the current release passes smoke tests.** Broad self-serve App Store launch waits for the Partner Dashboard/manual QA items above and Shopify approval.
