(() => {
  const RUNTIME_SRC =
    "https://configure3d.vercel.app/runtime/configure3d-runtime.v1.5.3.js";
  const roots = [...document.querySelectorAll("[data-configure3d-root]")];
  if (!roots.length) return;

  if (!document.querySelector("link[data-configure3d-preconnect]")) {
    const preconnect = document.createElement("link");
    preconnect.rel = "preconnect";
    preconnect.href = "https://configure3d.vercel.app";
    preconnect.crossOrigin = "anonymous";
    preconnect.dataset.configure3dPreconnect = "1";
    document.head.appendChild(preconnect);
  }

  const loadRuntime = () => {
    if (document.querySelector("script[data-configure3d-runtime]")) return;
    const script = document.createElement("script");
    script.src = RUNTIME_SRC;
    script.async = true;
    script.dataset.configure3dRuntime = "1";
    script.onerror = () => {
      document.querySelectorAll("[data-configure3d-root]").forEach((root) => {
        root.innerHTML =
          "<p>Configure3D could not load. Please refresh this page.</p>";
      });
    };
    document.head.appendChild(script);
  };

  if (!("IntersectionObserver" in window)) {
    loadRuntime();
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      loadRuntime();
    },
    { rootMargin: "600px 0px" },
  );

  roots.forEach((root) => observer.observe(root));
})();
