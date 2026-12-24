/* Contextual form actions shared by the React and legacy interfaces. */
(() => {
  const patterns = {
    cancel:/^cancel$/i, next:/^next(?: step)?$/i,
    advanced:/^(?:advanced(?: options| settings| setting| form)?|show advanced(?: options| settings)?)$/i,
    save:/^save(?: (?!as\b).+)?$/i, back:/^back$/i, apply:/^apply$/i
  };
  let bindings = {}, sequence = "", timer;
  window.addEventListener("cink-form-bindings", e => {
    bindings = e.detail || {};
    annotate();
  });
  function actions() {
    if (matchMedia("(max-width: 600px)").matches) return new Map();
    const dialogs = [...document.querySelectorAll("dialog[open]")];
    const root = dialogs.at(-1) || document;
    if (root !== document && root.querySelector(".shortcut-dialog, .legacy-shortcut-body")) return new Map();
    const focusedForm = document.activeElement?.closest("form");
    const result = new Map();
    for (const button of root.querySelectorAll('button, input[type="submit"], input[type="button"]')) {
      if (button.disabled || !button.getClientRects().length ||
          button.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
      if (root === document && !button.closest("form")) continue;
      if (focusedForm && root.contains(focusedForm) && button.closest("form") !== focusedForm) continue;
      const label = (button.getAttribute("aria-label") || button.value && button.tagName === "INPUT" && button.value || button.textContent || "").trim();
      const match = Object.keys(patterns).find(key => patterns[key].test(label));
      if (match && !result.has(match) && bindings["form_"+match])
        result.set(match, button);
    }
    return result;
  }
  function annotate() {
    const current = actions();
    document.querySelectorAll("[data-cink-form-key]").forEach(button => {
      if (![...current.values()].includes(button)) {
        button.removeAttribute("data-cink-form-key");
        button.removeAttribute("aria-keyshortcuts");
      }
    });
    for (const [key, button] of current) {
      button.setAttribute("data-cink-form-key", key);
      const binding = bindings["form_"+key];
      if (!binding.includes(" ")) button.setAttribute("aria-keyshortcuts", binding);
      else button.removeAttribute("aria-keyshortcuts");
      button.setAttribute("data-cink-form-key", binding);
    }
  }
  const modifierNames = {Control:"Ctrl", Alt:"Alt", Shift:"Shift", Meta:"Meta"};
  const pendingModifiers = new Set();
  const held = new Map();
  function handleShortcut(e, tap = "") {
    if (e.repeat || e.isComposing || (!tap && ["Alt","Shift","Control","Meta","AltGraph"].includes(e.key))) return;
    if (document.querySelector(".driver-active")) return;
    let key = e.key === " " ? "Space" : e.key === "+" ? "Plus" : e.key === "\\" ? "Backslash" : e.key;
    const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta"].filter(Boolean);
    if(e.shiftKey&&/^Digit[0-9]$/.test(e.code||""))key=e.code.slice(-1);
    if (mods.length === 1 && mods[0] === "Shift" && key.length === 1 && !/[a-z0-9]/i.test(key)) {}
    else {
      if (key.length === 1) key = mods.length ? key.toUpperCase() : key.toLowerCase();
      key = [...mods, key].join("+");
    }
    if (tap) key = tap;
    const available = [...actions()].map(([id,button]) => [bindings["form_"+id],button]);
    const find = candidate => available.filter(([binding]) => binding === candidate || binding.startsWith(candidate+" "));
    let candidate = sequence ? sequence+" "+key : key;
    let matches = find(candidate);
    if (!matches.length && sequence) { candidate = key; matches = find(key); }
    clearTimeout(timer); sequence = "";
    if (!matches.length) return;
    e.preventDefault();
    e.stopPropagation();
    const exact = matches.find(([binding]) => binding === candidate);
    if (exact) exact[1].click();
    else { sequence = candidate; timer = setTimeout(() => { sequence = ""; }, 1000); }
  }
  document.addEventListener("keydown", e => {
    if (!e.repeat) {
      if (modifierNames[e.key]) pendingModifiers.add(e.key);
      else pendingModifiers.clear();
    }
    let k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const code = e.code || e.key;
    const prefix = [...held.entries()].filter(([c]) => c !== code).map(([,v]) => v);
    const combo = !e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.metaKey&&prefix.length===1&&k.length===1
      ? prefix[0].toUpperCase()+"+"+k.toUpperCase() : "";
    if (!modifierNames[e.key]&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&!e.metaKey&&k.length===1&&!e.repeat) held.set(code,k);
    const hasCombo = combo && [...actions()].some(([id])=>bindings["form_"+id]===combo);
    handleShortcut(e, hasCombo?combo:"");
  }, true);
  document.addEventListener("keyup", e => {
    held.delete(e.code || e.key);
    const tap = pendingModifiers.has(e.key) ? modifierNames[e.key] : "";
    pendingModifiers.delete(e.key);
    if (tap) handleShortcut(e, tap);
  }, true);
  window.addEventListener("blur", () => {pendingModifiers.clear();held.clear()});
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; annotate(); });
  }).observe(document.documentElement, {subtree:true, childList:true, attributes:true,
    attributeFilter:["open","hidden","disabled","aria-label","class"]});
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", annotate);
  else annotate();
})();
