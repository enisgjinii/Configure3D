# Configure3D

Configure3D is a Shopify 3D product configurator for configurable and high-value products. Merchants attach a GLB model to a Shopify product, map model meshes to configurable parts, set visibility/color rules and per-part pricing, then publish the configurator to the storefront.

## V1 capabilities

- Embedded Shopify Admin app built with React Router
- Shopify product binding and product metafield configuration
- `.glb` upload to Shopify Files/CDN
- Three.js viewer with Meshopt-compressed GLB support
- Automatic mesh discovery
- Per-mesh show/hide and color controls
- Per-option live pricing
- Theme App Extension product block
- Cart Transform Shopify Function for configured checkout pricing
- Persistent Shopify sessions in Prisma Postgres
- Production web app on Vercel

## Architecture

```text
Shopify Admin (React Router)
        |
        +-- Shopify Files / GLB CDN
        +-- Product metafields (Configure3D schema)
        |
Theme App Extension
        |
        +-- Configure3D Three.js runtime
        |
Shopify Cart
        |
Cart Transform Function --> configured checkout price
```

The storefront runtime is kept outside the Theme App Extension bundle so the theme loader stays lightweight.

## Local development

Requirements: Node.js 20.19+ or 22.12+, Shopify CLI, a Shopify Partner/Developer app, and PostgreSQL for production-like session storage.

```bash
npm install
npm run setup
npm run dev
```

Useful checks:

```bash
npm run typecheck
npm run build
shopify app build
```

## Production

Web app: `https://configure3d.vercel.app`

Production uses Prisma Postgres for Shopify session persistence. Shopify credentials and database URLs belong in deployment environment variables and are never committed.

Required app scopes for V1:

```text
read_products,write_products,read_files,write_files,read_cart_transforms,write_cart_transforms
```

## Shopify extensions

- `configure3d-product-block` - storefront Theme App Extension
- `configure3d-pricing` - Cart Transform Function

## Status

V1 production infrastructure is live and has been validated against the `Configure3D Demo Cabinet` development-store product, including a configured cart total of GBP 4,500 from a GBP 4,000 base product plus GBP 500 configured options.

---

## Author & maintainer

**Enis Gjini** — Full-Stack Engineer & founder of [ANEN Builds](https://anenbuilds.com)  
Kosovo · Available worldwide

I build software for products that don't fit into templates — real-time 3D configurators, custom commerce platforms, business software and AI-powered tools — from the first interface to the infrastructure behind it.

**Configure3D — Shopify 3D Product Configurator** is part of my project portfolio. It is built with React, Three.js, Vite, TypeScript. See [AUTHOR.md](AUTHOR.md) for my full profile.

[GitHub](https://github.com/enisgjinii) · [Portfolio](https://enis-gjini.framer.website/) · [ANEN Builds](https://anenbuilds.com) · [LinkedIn](https://linkedin.com/in/enisgjinii) · [hello@enis.dev](mailto:hello@enis.dev)
