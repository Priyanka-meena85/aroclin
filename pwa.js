(function () {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }

  let deferredPrompt = null;

  function renderInstallBanner() {
    if (sessionStorage.getItem("carewell_pwa_dismissed") === "1") return;
    if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone) return;
    if (document.getElementById("carewell-pwa-install-bar")) return;

    const bar = document.createElement("div");
    bar.id = "carewell-pwa-install-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Install CareWell Web App");
    bar.className =
      "fixed bottom-24 left-3 right-3 sm:right-auto sm:bottom-5 sm:left-6 z-50 flex items-center justify-between gap-2.5 rounded-2xl bg-[#0B4F6C] text-white px-3.5 py-2.5 shadow-xl border border-sky-300/30 text-xs";
    bar.innerHTML = `
      <img src="/icon-app.svg" alt="" class="w-7 h-7 rounded-lg shrink-0">
      <div class="leading-tight">
        <strong class="block font-semibold">CareWell Web App</strong>
        <span class="text-[11px] text-sky-200">Install for 1-tap offline access</span>
      </div>
      <button type="button" id="carewell-pwa-install-btn" class="ml-1 px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 transition">Install</button>
      <button type="button" id="carewell-pwa-dismiss-btn" aria-label="Dismiss install prompt" class="px-1.5 py-1 text-sky-200 hover:text-white">✕</button>
    `;
    document.body.appendChild(bar);

    document.getElementById("carewell-pwa-install-btn")?.addEventListener("click", async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try {
        await deferredPrompt.userChoice;
      } catch (e) {}
      deferredPrompt = null;
      bar.remove();
    });

    document.getElementById("carewell-pwa-dismiss-btn")?.addEventListener("click", () => {
      sessionStorage.setItem("carewell_pwa_dismissed", "1");
      bar.remove();
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    renderInstallBanner();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    document.getElementById("carewell-pwa-install-bar")?.remove();
  });
})();
