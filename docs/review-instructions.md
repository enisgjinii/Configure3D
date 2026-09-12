# Shopify review instructions — Configure3D

## Requirements for the review store

- Configure3D is an embedded Shopify Admin app.
- The **Online Store** sales channel is required to test the storefront Theme App Extension.
- Use a store with at least one normal Shopify product and variant.
- Use the supplied reviewer asset `docs/app-store/reviewer-assets/configure3d-review-sample.glb` so the reviewer does not need to source a 3D asset.
- Enter the **test credentials** and store access requested by the Partner Dashboard submission form. Do not place passwords in this repository.

## Primary review path

1. Install Configure3D and open **Apps → Configure3D**.
2. Open **Billing & plans** and choose Starter, Growth, or Scale. Approve the Shopify billing screen shown for the review store. All plans have a 7-day trial and no off-platform payment flow.
3. Open **Get Started** or **Studio** and choose an existing Shopify product.
4. Upload the supplied `.glb` file through Configure3D. The file is stored through Shopify Files.
5. Confirm the model preview loads and the app reports detected meshes/materials.
6. Configure at least one part/customer choice and add a visible price adjustment.
7. Save the draft, review readiness, and **Publish** the product configuration.
8. Open **Online Store → Themes → Customize**, open the relevant product template, and add the **Configure3D Theme App Extension** block. Save the theme.
9. Open the product storefront. Change a Configure3D choice and confirm the configured total updates.
10. Use the share action once. A **saved configuration** is persisted against the exact published product version and appears in **Configure3D → Configurations**. Opening the generated link restores the saved state for that same product.
11. Add the configuration to cart and confirm the cart reflects the configured price through the Configure3D Cart Transform.
12. Return to Shopify Admin and review **Products**, **Configurations**, **Analytics**, **Health**, and **Settings** to confirm the embedded app remains usable without leaving Shopify Admin for core workflows.

## Optional review paths

- **Personalization:** create a print area and text layer; merchant artwork is stored in Shopify Files. Shopper artwork upload is available only when a merchant explicitly enables a customer artwork slot.
- **Quotes / production:** create a quote or production snapshot from a configured product and verify the output remains tied to a versioned Product Graph.
- **AR:** device-dependent progressive enhancement. Do not treat AR support as required to complete the primary review path.

## Billing checks

- Starter: $49/month, 3 configurator products, 500 saved configurations.
- Growth: $99/month, 15 configurator products, 5,000 saved configurations.
- Scale: $299/month, 100 configurator products, 50,000 saved configurations.
- All plans have a 7-day trial.
- Switching between monthly plans uses Shopify's standard subscription replacement behavior.
- Cancelling an active subscription is available from Billing.

## Expected pricing test

For the internal demo product, a GBP 4,000 base product plus a GBP 500 configured adjustment produces a GBP 4,500 configured total. The reviewer can use any normal product and a smaller adjustment; the important check is that the storefront total and cart result agree.

## Data access

Configure3D does not request protected customer profile/order scopes. Product configuration uses product, file, and cart-transform scopes. Merchant-entered quote contact details and personalization data are handled according to the public privacy policy.

## Compliance webhooks

The application verifies Shopify webhook authentication through the official Shopify React Router package and handles:

- `customers/data_request`
- `customers/redact`
- `shop/redact`
- `app/uninstalled`
- `app/scopes_update`

## Failure/recovery path

If a page request fails, Configure3D shows a recovery reference, safe retry/navigation options, sanitized diagnostics, and a **Report issue** link. The Health page remains available as the merchant-facing operational status view.

## Review screencast

The submission includes an English **screencast** covering the same primary path: install → billing → product/GLB → publish → Theme App Extension → storefront → saved configuration → cart pricing.

## Support

configurexk@gmail.com
https://configure3d.vercel.app/support
