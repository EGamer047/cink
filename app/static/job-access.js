/* Shared access editor for the React and legacy sync job details. */
(() => {
  async function request(id, method = "GET", data) {
    const response = await fetch("/api/jobs/" + encodeURIComponent(id) + "/access", {
      method, headers: {"Content-Type":"application/json", "X-Cink-Request":"1"},
      ...(data ? {body:JSON.stringify(data)} : {})
    });
    const body = await response.json();
    if (!response.ok) throw Error(typeof body.detail === "string" ? body.detail : "Unable to save access controls.");
    return body;
  }
  function element(tag, text, parent) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (parent) parent.append(node);
    return node;
  }
  function choice(parent, text, checked, type = "checkbox", name = "") {
    const label = element("label", "", parent);
    const input = element("input", "", label);
    input.type = type; input.name = name; input.checked = checked;
    label.append(document.createTextNode(text));
    return input;
  }
  async function open(id, trigger) {
    const dialog = element("dialog", "", document.body);
    dialog.className = "job-access-dialog";
    dialog.setAttribute("aria-label", "Sync job access controls");
    const header = element("header", "", dialog);
    element("h2", "Access controls", header);
    const close = element("button", "", header);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [key, value] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",
      "stroke-width":"1.9","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"})) svg.setAttribute(key,value);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M5 5l14 14M5 19 19 5"); svg.append(path); close.append(svg);
    close.type = "button"; close.setAttribute("aria-label", "Close access controls");
    close.onclick = () => dialog.close();
    dialog.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); dialog.close();
      } else if (event.key === "Tab") {
        const focusable = [...dialog.querySelectorAll("button,input,select,textarea,a[href],[tabindex]")]
          .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length &&
            (el.type !== "radio" || el.checked || ![...dialog.querySelectorAll('input[type="radio"]')]
              .some(r => r.name === el.name && r.checked)));
        if (!focusable.length) return;
        if (event.shiftKey && document.activeElement === focusable[0]) {
          event.preventDefault(); focusable.at(-1).focus();
        } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) {
          event.preventDefault(); focusable[0].focus();
        }
      }
    });
    dialog.addEventListener("cancel", event => {
      event.preventDefault(); event.stopPropagation(); dialog.close();
    });
    const content = element("div", "Loading access controls…", dialog);
    content.className = "job-access-content";
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (trigger.isConnected) trigger.focus();
    }, {once:true});
    dialog.showModal();
    try {
      const {policy, accounts, role} = await request(id);
      content.replaceChildren();
      element("p", "Choose who can see and operate this sync job.", content);
      const everyone = choice(content, " Everyone", policy.everyone, "radio", "job-access-mode");
      const restricted = choice(content, " Selected roles or users", !policy.everyone, "radio", "job-access-mode");
      const limits = element("div", "", content);
      element("small", "Your account retains access when you save a restriction.", limits);
      const roles = element("fieldset", "", limits);
      roles.className = "job-access-roles";
      element("legend", "Roles", roles);
      const roleInputs = new Map();
      for (const [value, label] of [["general","General"],["network","Network"],["admin","Admin"]]) {
        if (role === "network" && value === "admin") continue;
        roleInputs.set(value, choice(roles, " " + label, policy.roles.includes(value)));
      }
      if (role === "network") element("small", "Administrators always retain access to network-managed rules.", roles);
      const users = element("fieldset", "", limits);
      element("legend", "Individual users", users);
      const userInputs = new Map();
      for (const account of accounts) {
        userInputs.set(account.id, choice(users, " " + account.username + " (" + account.role + ")",
          policy.users.includes(account.id)));
      }
      const update = () => { limits.hidden = everyone.checked; };
      everyone.onchange = restricted.onchange = update; update();
      const error = element("p", "", content);
      error.setAttribute("role", "alert");
      const footer = element("footer", "", dialog);
      const cancel = element("button", "Cancel", footer); cancel.type = "button"; cancel.onclick = () => dialog.close();
      const save = element("button", "Save access", footer); save.type = "button"; save.className = "primary";
      save.onclick = async () => {
        save.disabled = true; error.textContent = "";
        try {
          await request(id, "PUT", {everyone:everyone.checked,
            roles:[...roleInputs].filter(([,input]) => input.checked).map(([value]) => value),
            users:[...userInputs].filter(([,input]) => input.checked).map(([value]) => value)});
          dialog.close();
        } catch (ex) { error.textContent = ex.message; save.disabled = false; }
      };
    } catch (ex) { content.textContent = ex.message; }
  }
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-job-access]");
    if (button) void open(button.dataset.jobAccess, button);
  });
})();
