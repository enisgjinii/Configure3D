# Configure3D review screencast script

Target: one clear English reviewer screencast. Keep the recording continuous where possible and do not hide required setup steps.

## Before recording

- Use a disposable/reviewer-safe Shopify development store.
- Have one normal Shopify product and `docs/app-store/reviewer-assets/configure3d-review-sample.glb` ready.
- Make the storefront reviewer-accessible with the method Shopify allows for the review store.
- Start from the app installation / first-open state if possible.
- Do not show passwords, API keys, access tokens, customer PII, or Partner credentials.

## Shot list

### 0:00-0:30 - Install and billing

1. Open Configure3D from Shopify Admin.
2. Show the three plans and the 7-day Shopify trial.
3. Select a plan and approve Shopify Billing on the review store.

Narration: "Configure3D is an embedded Shopify app. Billing stays inside Shopify, and every plan has a seven-day trial."

### 0:30-1:20 - Product and GLB setup

1. Open Get Started / Studio.
2. Choose the Shopify product.
3. Upload the supplied GLB through Configure3D.
4. Show detected parts, materials, geometry, model health, and the live preview.

Narration: "The merchant connects a Shopify product, stores the model through Shopify Files, and Configure3D analyzes the model before configuration."

### 1:20-2:10 - Customer choices, rules, and pricing

1. Open Product Workspace.
2. Show Customer choices.
3. Show Rules and create or review one deterministic rule.
4. Show Pricing and a visible price adjustment.
5. Show Health/readiness.

Narration: "Choices, dependencies, and price adjustments are saved in the versioned Product Graph and validated before publish."

### 2:10-2:40 - Personalization

1. Open Personalization.
2. Show print-area dimensions, safe margin, bleed, and text/logo workflow.
3. Mention that production output remains tied to exact dimensions and product version.

### 2:40-3:20 - Publish and Theme App Extension

1. Publish the configuration.
2. Open Online Store -> Themes -> Customize.
3. Add the Configure3D app block to the product template and save.

Narration: "The storefront is delivered through a Theme App Extension; no direct theme-code editing is required."

### 3:20-4:15 - Shopper flow, save/share, cart

1. Open the product storefront.
2. Change one customer choice and show the configured total change.
3. Use Share/Save and reopen the generated saved-configuration link.
4. Add the configured product to cart.
5. Show that storefront total and cart result agree.

Narration: "Saved configurations are version-bound, and configured pricing is carried into Shopify cart through Configure3D's cart transform."

### 4:15-4:45 - Admin verification

1. Return to Shopify Admin.
2. Open Configurations, Health, and Analytics.
3. Briefly show Settings / support-recovery path.

Narration: "Merchants can review saved states, QA, runtime signals, and account settings without leaving Shopify Admin."

## Final review before upload

- No edits that conceal required setup.
- No password or secret visible.
- Storefront and cart are readable at normal playback size.
- English narration/captions clearly explain each step.
- The video matches the current pricing and current UI.
