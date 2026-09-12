import "../legal.css";

export default function Privacy() {
  return (
    <main className="c3d-legal-shell">
      <article className="c3d-legal-card">
        <a className="c3d-legal-brand" href="/">
          Configure3D
        </a>
        <p className="c3d-legal-kicker">LEGAL</p>
        <h1>Privacy Policy</h1>
        <p className="c3d-legal-updated">Last updated: September 12, 2026</p>

        <h2>What Configure3D processes</h2>
        <p>
          Configure3D processes the minimum Shopify store data required to
          provide the app: store identity, product information, product
          variants, app installation/session data, product metafields, uploaded
          3D files, and configuration data created by the merchant.
        </p>

        <h2>How the data is used</h2>
        <p>
          We use this data only to authenticate the Shopify store, let merchants
          create and publish 3D product configurations, store configuration
          settings, serve uploaded 3D assets, and calculate configured cart
          pricing.
        </p>

        <h2>Customer data</h2>
        <p>
          Configure3D does not request protected customer data and does not
          intentionally collect customer names, email addresses, phone numbers,
          shipping addresses, payment details, or order histories. Storefront
          configuration selections may be attached to a cart line so Shopify can
          preserve the selected configuration through cart and checkout. While a
          shopper configures a published product, the current configuration
          state may also be sent transiently to Configure3D to evaluate the
          merchant’s canonical pricing and rule effects. That pricing endpoint
          does not store the submitted configuration state. Configure3D also
          records anonymous product-level usage events such as configurator
          loads, first interaction, share actions, model performance, and
          configured add-to-cart events. These events use an anonymous
          browser-session identifier and do not include customer names, emails,
          addresses, or payment information. Technical runtime telemetry may
          also include coarse device class, device-pixel ratio, browser-reported
          connection class, data-saver state, model-load time, and first-render
          time so merchants can improve storefront performance.
          Choice-interaction telemetry records the choice category and control
          type, not the shopper-entered choice value or custom text. When a
          merchant enables personalization, shopper-entered personalization text
          can be kept in the shopper’s browser autosave/share state and attached
          to the cart configuration so the merchant can fulfill the customized
          order. Merchant-uploaded logo/artwork and shopper-uploaded artwork are
          stored in Shopify Files/CDN. Shopper artwork uses a signed Shopify app
          proxy to request a staged target, then the browser sends file bytes
          directly to Shopify storage. Configure3D stores the resulting Shopify
          URL in the shopper configuration and does not put artwork file bytes
          in Configure3D database records.
        </p>

        <h2>Quote contact data</h2>
        <p>
          If a merchant uses the Quotes workspace, they may manually enter a
          customer or company label and contact email. Configure3D stores that
          information only to provide the merchant’s quote workflow and redacts
          matching quote contact data when a valid Shopify customer-redaction
          request is received. A merchant may create a tokenized public quote
          link containing the product snapshot, customer/company label, public
          notes, total, validity date, and production summary. The public link
          does not expose the customer email or internal sales notes.
        </p>

        <h2>Multi-store organizations</h2>
        <p>
          Stores are isolated by default. An authorized Configure3D Owner can
          explicitly create or join an organization using a one-time expiring
          invite code. Organization records can include store domains, approved
          shared asset snapshots, source-store provenance, import history, and
          staff labels used for audit. Invite codes are stored only as one-way
          hashes. Cross-store items are visible only to stores with explicit
          organization membership, and imports create copies rather than silent
          live links.
        </p>

        <h2>Approval workflow</h2>
        <p>
          When a merchant uses pricing or publish review, Configure3D stores the
          product/draft identifiers, approval type and status, a one-way Product
          Graph fingerprint, requester/reviewer labels, optional review notes,
          and decision timestamps. The fingerprint is used to invalidate an
          approval automatically when the underlying draft changes.
        </p>

        <h2>Team permissions</h2>
        <p>
          Configure3D can use Shopify online staff-session identity to assign
          app-specific roles such as Owner, Designer, Pricing, Production, and
          Viewer. We store the Shopify user identifier, available staff name and
          email, account-owner/collaborator flags, assigned Configure3D role,
          and last-seen time. The Shopify account owner is always treated as an
          Owner.
        </p>

        <h2>Developer API and webhooks</h2>
        <p>
          Merchants may create scoped developer API keys and outbound webhook
          endpoints. API key secrets are stored only as one-way hashes. Webhook
          signing secrets are encrypted at rest and are shown only when created.
          Configure3D stores endpoint URLs, subscribed event names, delivery
          status, response status, and bounded error details for operational
          diagnostics. Webhook requests are HTTPS-only and reject local,
          private, and reserved network targets.
        </p>

        <h2>Augmented reality</h2>
        <p>
          When AR is enabled by a merchant, compatible browsers may request
          camera access through WebXR so the shopper can detect a floor surface
          and place the configured product in their space. Configure3D does not
          receive or store camera frames. On Apple devices, merchants may
          provide a USDZ file that opens in Apple Quick Look instead of WebXR.
        </p>

        <h2>Storage and subprocessors</h2>
        <p>
          Application hosting is provided through Vercel. App session data is
          stored in a managed PostgreSQL database. Merchant-uploaded GLB files,
          personalization artwork, and shopper artwork uploads are stored
          through Shopify Files/CDN. Shopify remains responsible for
          Shopify-hosted commerce and media data.
        </p>

        <h2>Retention and deletion</h2>
        <p>
          App session records are deleted when Shopify notifies Configure3D that
          the app has been uninstalled. Configure3D retains merchant workspace
          data only as needed for service recovery and Shopify compliance. When
          Shopify sends the required shop-redaction webhook, Configure3D deletes
          the shop’s workspace data, analytics events, quotes, backups, material
          presets, audit history, and remaining sessions from the application
          database. Merchant metafields/files stored in Shopify remain
          controlled by the merchant’s store.
        </p>

        <h2>Security</h2>
        <p>
          Configure3D uses Shopify authentication, encrypted HTTPS connections,
          environment-managed credentials, and restricted application scopes.
          Secrets are not stored in the public source repository.
        </p>

        <h2>Your choices</h2>
        <p>
          A merchant can uninstall Configure3D at any time from Shopify Admin.
          For access, correction, deletion, or privacy questions, contact us at{" "}
          <a href="mailto:configurexk@gmail.com">configurexk@gmail.com</a>.
        </p>

        <h2>Changes</h2>
        <p>
          We may update this policy as the app evolves. Material changes will be
          reflected by updating the date shown above.
        </p>
      </article>
    </main>
  );
}
