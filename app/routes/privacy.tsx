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
        <p className="c3d-legal-updated">Last updated: September 11, 2026</p>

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
          preserve the selected configuration through cart and checkout.
        </p>

        <h2>Storage and subprocessors</h2>
        <p>
          Application hosting is provided through Vercel. App session data is
          stored in a managed PostgreSQL database. Merchant-uploaded GLB files
          are stored through Shopify Files/CDN. Shopify remains responsible for
          Shopify-hosted commerce data.
        </p>

        <h2>Retention and deletion</h2>
        <p>
          App session records are deleted when Shopify notifies Configure3D that
          the app has been uninstalled. Merchant configuration data stored on
          Shopify products remains under the merchant’s Shopify account and can
          be removed by the merchant or by contacting support.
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
