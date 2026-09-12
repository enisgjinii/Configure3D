# Configure3D Shopify App Store submission fields

Use these values in Shopify Dev/Partner Dashboard after the App Store registration step is unlocked.

## Identity

- App name: `Configure3D`
- Primary language: `English`
- App icon: `docs/app-store/app-icon-1200.png`

## Listing copy

- App card subtitle: `3D product configuration with live pricing and personalization.`
- App introduction: `Turn Shopify products into 3D configurators with personalization, options, and live pricing.`
- App details: copy the **App details** paragraph from `docs/app-store-listing.md`.
- Feature list: copy the short feature bullets from `docs/app-store-listing.md`.

## Pricing

- Starter: `$49/month`, 7-day trial
- Growth: `$99/month`, 7-day trial
- Scale: `$299/month`, 7-day trial
- Billing method: Shopify Billing only

## Support and legal

- Support email: `configurexk@gmail.com`
- Support URL: `https://configure3d.vercel.app/support`
- Privacy policy: `https://configure3d.vercel.app/privacy`
- Terms of service: `https://configure3d.vercel.app/terms`

## Demo

- Public product demo page: `https://configure3d.vercel.app/demo`
- For any field specifically requesting a **demo store URL**, use the real review-store product page after the development store is made reviewer-accessible. Do not use the password page.

## Screenshots

Upload these five files in order and paste the matching alt text from `docs/app-store/assets.md`:

1. `docs/app-store/screenshots/01-studio.png`
2. `docs/app-store/screenshots/02-product-workspace.png`
3. `docs/app-store/screenshots/03-personalization.png`
4. `docs/app-store/screenshots/04-health.png`
5. `docs/app-store/screenshots/05-templates.png`

## Reviewer workflow

- Reviewer instructions: `docs/review-instructions.md`
- Review screencast script: `docs/app-store/review-screencast-script.md`
- Never put store passwords, Partner credentials, or access tokens in the repository. Enter test credentials only in Shopify's protected submission fields.

## Data access summary

Configured API scopes:

- `read_products`
- `write_products`
- `read_files`
- `write_files`
- `read_cart_transforms`
- `write_cart_transforms`

Configure3D does not request Shopify customer/order protected-data scopes. Compliance webhooks remain configured for Shopify's mandatory data-subject lifecycle topics.

## Reviewer sample asset

- Upload/provide `docs/app-store/reviewer-assets/configure3d-review-sample.glb` with the reviewer materials when Shopify provides a file or reviewer-notes field.
- The file is a small binary GLB intended only for reproducing the primary setup flow.
