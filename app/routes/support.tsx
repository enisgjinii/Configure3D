import "../legal.css";

export default function Support() {
  return (
    <main className="c3d-legal-shell">
      <article className="c3d-legal-card">
        <a className="c3d-legal-brand" href="/">
          Configure3D
        </a>
        <p className="c3d-legal-kicker">SUPPORT</p>
        <h1>Configure3D Support</h1>
        <p>
          Need help installing the product block, preparing a GLB, mapping
          meshes, or validating configured pricing? Send us the store domain,
          product URL, and a short description of the issue.
        </p>

        <div className="c3d-support-box">
          <strong>Email support</strong>
          <a href="mailto:configurexk@gmail.com">configurexk@gmail.com</a>
          <span>Typical response target: within 1 business day.</span>
        </div>

        <h2>When reporting an app error</h2>
        <p>
          If Configure3D shows a recovery screen, include the recovery reference
          and use <strong>Copy diagnostics</strong>. The diagnostic payload
          redacts token-like values before it is shown.
        </p>

        <h2>Before contacting support</h2>
        <ul>
          <li>
            Confirm the Configure3D app block is enabled on the intended product
            template.
          </li>
          <li>
            Use a valid binary <code>.glb</code> model and keep model size
            reasonable for storefront performance.
          </li>
          <li>
            Publish the product configuration again after changing mesh rules or
            option pricing.
          </li>
          <li>
            If pricing looks incorrect, include the expected base price and
            option surcharge in your message.
          </li>
        </ul>

        <h2>Security issues</h2>
        <p>
          Please report suspected security issues privately by email rather than
          posting them publicly.
        </p>
      </article>
    </main>
  );
}
