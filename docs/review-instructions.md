# Shopify review instructions — Configure3D

## Test path
1. Install Configure3D on the review development store.
2. Open Apps → Configure3D.
3. Choose an existing Shopify product.
4. Upload a `.glb` file. A small GLB test asset should be provided with the review submission if the reviewer doesn't already have one.
5. Confirm the 3D preview loads and meshes are detected.
6. Toggle one or more meshes, change a supported color, and add an option surcharge.
7. Click **Upload & publish to product**.
8. Open Online Store → Themes → Customize and open the relevant product template.
9. Add the **Configure3D** app block to Product information and save.
10. Preview the configured product on the storefront.
11. Change a configured option and add the configuration to cart.
12. Confirm the cart total includes the configured surcharge.

## Expected demo result
The development demo used during internal QA starts with a GBP 4,000 base product and a GBP 500 configured surcharge. The expected configured cart total is GBP 4,500.

## Data access
Configure3D does not request protected customer data. The app requires product, file, and cart transform scopes only.

## Compliance webhooks
The application verifies Shopify webhook HMAC through the official Shopify React Router authentication package and handles:
- customers/data_request
- customers/redact
- shop/redact
- app/uninstalled
- app/scopes_update

## Support
configurexk@gmail.com
https://configure3d.vercel.app/support
