(() => {
  let installPrompt = null;
  function updateButtons() {
    document.querySelectorAll("[data-install-pwa]").forEach(button => {
      button.hidden = !installPrompt;
    });
  }
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    updateButtons();
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    updateButtons();
  });
  document.addEventListener("click", async event => {
    if (!event.target.closest("[data-install-pwa]") || !installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    updateButtons();
    await prompt.prompt();
  });
  // Settings content is rendered after login.
  new MutationObserver(updateButtons).observe(document.documentElement, {childList: true, subtree: true});
  if (window.isSecureContext && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
})();
