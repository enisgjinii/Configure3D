(() => {
  const src = "https://configure3d-runtime.vercel.app/configure3d-runtime.js";
  const existing = document.querySelector('script[data-configure3d-runtime]');
  if (existing) return;
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  script.dataset.configure3dRuntime = "1";
  script.onerror = () => {
    document.querySelectorAll("[data-configure3d-root]").forEach((root) => {
      root.innerHTML = "<p>Configure3D could not load. Please refresh this page.</p>";
    });
  };
  document.head.appendChild(script);
})();
