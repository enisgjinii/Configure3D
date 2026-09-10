# Configure3D

Shopify-first 3D product configurator MVP.

## What works now

- Three.js product viewer
- Upload self-contained `.glb` files
- Meshopt-compressed GLB support
- Automatic mesh discovery
- Per-mesh visibility toggles
- Per-mesh material color controls when supported
- Per-option price adjustments and live configured estimate
- Serializable product configuration JSON
- Shopify Theme App Extension scaffold
- Storefront viewer bundle
- Shopify `/cart/add.js` integration that persists the selected 3D configuration as line-item metadata
- Responsive desktop/mobile layout

## Local development

```bash
npm install
npm run dev
```

Production QA:

```bash
npm run build:all
```

The storefront bundle is written to:

`extensions/configure3d-theme/assets/configure3d.js`

## Shopify connection

The local prototype is intentionally separated from Shopify credentials. Once a Shopify Dev Dashboard app is created/linked, use the generated `shopify.app.toml` and keep the existing theme extension under `extensions/configure3d-theme`.

`shopify.app.example.toml` documents the minimum app-level shape, but it must not be used with placeholder credentials.

## Pricing note

The V1 storefront displays the configured estimate and saves the configuration in cart line properties. Shopify does not allow arbitrary client-side price mutation. For production dynamic pricing, use a Cart Transform Function. Non-Plus stores should use component/expand pricing; direct line-update price overrides are limited to development stores and Shopify Plus.

## September V1 definition

A merchant can take a GLB product, inspect/configure meshes, define option price adjustments, generate a stable configuration payload, and render that configuration through a Shopify Theme App Extension. Remaining Shopify-specific work is app authentication, persistent per-product storage, Cart Transform activation, billing, and distribution setup after the Shopify account/app is linked.
