(() => {
  const RUNTIME_SRC = "https://configure3d.vercel.app/runtime/configure3d-runtime.v1.4.0.js";
  const roots = [...document.querySelectorAll("[data-configure3d-root]")];
  if (!roots.length) return;

  const loadRuntime = () => {
    if (document.querySelector("script[data-configure3d-runtime]")) return;
    const script = document.createElement("script");
    script.src = RUNTIME_SRC;
    script.async = true;
    script.dataset.configure3dRuntime = "1";
    script.onerror = () => {
      document.querySelectorAll("[data-configure3d-root]").forEach((root) => {
        root.innerHTML = "<p>Configure3D could not load. Please refresh this page.</p>";
      });
    };
    document.head.appendChild(script);
  };

  if (!("IntersectionObserver" in window)) {
    loadRuntime();
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    loadRuntime();
  }, { rootMargin: "600px 0px" });

  roots.forEach((root) => observer.observe(root));
})();
