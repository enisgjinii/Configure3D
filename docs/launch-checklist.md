# Configure3D launch checklist

## Code / infrastructure
- [x] Production Vercel app
- [x] Persistent PostgreSQL session storage
- [x] Shopify embedded app auth
- [x] GLB upload via Shopify Files
- [x] Theme App Extension
- [x] Cart Transform pricing function
- [x] Multi-currency pricing conversion
- [x] CI on main
- [x] Public health endpoint
- [x] Public live demo page with four licensed glTF samples
- [x] Advanced storefront runtime (camera presets, animation, variants, sharing, snapshots)
- [x] Privacy page
- [x] Terms page
- [x] Support page
- [x] Mandatory compliance webhook handler
- [ ] Re-run Shopify app deployment with compliance webhook configuration
- [ ] Trigger test compliance webhook deliveries

## Shopify Partner Dashboard
- [ ] Confirm public App Store distribution
- [ ] Add API/app contact email
- [ ] Add emergency developer email + phone
- [ ] Opt out of protected customer data
- [ ] Configure Shopify App Pricing
- [ ] Create Starter / Pro / Business plans
- [ ] Add 7-day trial where appropriate
- [ ] Add support email and support URL
- [ ] Add privacy policy URL
- [ ] Add app icon (1200 x 1200 PNG/JPEG)
- [ ] Add listing copy
- [ ] Add unique UI screenshots
- [ ] Record English demo screencast
- [ ] Add reviewer testing instructions
- [ ] Run Shopify automated App Store checks
- [ ] Submit for review

## V1.3 performance and Shopify-native UI
- [x] Polaris-native Shopify Admin UI (custom CSS limited to WebGL surface)
- [x] Admin Three.js code-split from initial App Home bundle
- [x] Theme loader defers Three.js runtime until the configurator approaches the viewport
- [x] Storefront rendering pauses off-screen and when the tab is hidden
- [x] Adaptive pixel ratio / mobile WebGL settings and reduced-motion support
- [x] Versioned immutable runtime cache on the main production domain
- [x] Optimized demo GLBs with Meshopt + WebP while preserving animations/material variants
- [x] Merchant model performance score (file size / triangles / materials / animations)

## V1.4 configurator engine
- [x] Exploded view in admin and storefront
- [x] Real-world dimension units and scale mapping (mm/cm/m/in)
- [x] Merchant-selectable default camera
- [x] Click-to-inspect mesh hotspots
- [x] PBR finish presets: Original, Matte, Gloss, Metal, Glass
- [x] Dependency rules between configurable parts
- [x] Dependency-aware live price and cart surcharge calculations
- [x] Undo / redo for merchant part configuration
- [x] V1.4 versioned storefront runtime
