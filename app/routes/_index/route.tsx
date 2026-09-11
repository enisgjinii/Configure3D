import type { LoaderFunctionArgs } from "react-router";
import { redirect, Form, useLoaderData } from "react-router";
import { login } from "../../shopify.server";
import styles from "./styles.module.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }
  return { showForm: Boolean(login) };
};

export default function Home() {
  const { showForm } = useLoaderData<typeof loader>();

  return (
    <main className={styles.shell}>
      <section className={styles.hero}>
        <div className={styles.nav}>
          <a className={styles.brand} href="/">Configure3D</a>
          <div className={styles.links}>
            <a href="/demo">Live demo</a>
            <a href="/support">Support</a>
            <a href="/privacy">Privacy</a>
          </div>
        </div>

        <div className={styles.heroGrid}>
          <div className={styles.copy}>
            <p className={styles.eyebrow}>SHOPIFY 3D PRODUCT CONFIGURATOR</p>
            <h1>Turn a GLB model into a sellable Shopify configurator.</h1>
            <p className={styles.lede}>
              Map meshes, colors, visibility and option pricing from one embedded app, then publish an interactive 3D configurator to the product page.
            </p>

            {showForm && (
              <Form className={styles.form} method="post" action="/auth/login">
                <label className={styles.label}>
                  <span>Shop domain</span>
                  <input className={styles.input} type="text" name="shop" placeholder="your-store.myshopify.com" />
                </label>
                <button className={styles.button} type="submit">Open Configure3D</button>
              </Form>
            )}
          </div>

          <div className={styles.preview}>
            <div className={styles.previewTop}><span></span><span></span><span></span></div>
            <div className={styles.modelStage}>
              <div className={styles.cube} aria-hidden="true">3D</div>
            </div>
            <div className={styles.previewFooter}>
              <div><small>MODEL</small><strong>Product.glb</strong></div>
              <div><small>LIVE TOTAL</small><strong>€6,130</strong></div>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.features}>
        <article><span>01</span><h2>Upload one GLB</h2><p>Store the model through Shopify Files/CDN and preview it immediately with Meshopt support.</p></article>
        <article><span>02</span><h2>Map the product</h2><p>Detect meshes automatically, choose visible parts, assign colors, and set option surcharges.</p></article>
        <article><span>03</span><h2>Sell the configuration</h2><p>Publish through a Theme App Extension and carry configuration pricing into Shopify cart and checkout.</p></article>
      </section>

      <footer className={styles.footer}>
        <span>Configure3D</span>
        <div><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/demo">Live demo</a>
            <a href="/support">Support</a></div>
      </footer>
    </main>
  );
}
