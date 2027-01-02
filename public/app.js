"use strict";

const $ = id => document.getElementById(id);
const state = { status: null, messages: [], selected: "", decisions: [], nextPageToken: "", queryKey: "" };

function notify(message, error) {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = "toast" + (error ? " error" : "");
  toast.hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { toast.hidden = true; }, 4200);
}

async function api(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && data.locked) {
    showLock();
    throw new Error(data.error || "Sign in required.");
  }
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function iso(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

function fromName(value) {
  const name = String(value || "").replace(/<[^>]+>/, "").replaceAll('"', "").trim();
  return name || value || "Unknown sender";
}

function when(message) {
  const date = message.internalDate ? new Date(message.internalDate) : new Date(message.date);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function showLock() {
  $("lock").hidden = false;
  $("app").hidden = true;
}

function showApp() {
  $("lock").hidden = true;
  $("app").hidden = false;
}

function page(name) {
  for (const key of ["inbox", "review", "uploads"]) {
    const active = key === name;
    $(key + "Page").hidden = !active;
    const button = $("nav" + key[0].toUpperCase() + key.slice(1));
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  }
}

function queryKey() {
  return [$("fromDate").value, $("toDate").value, $("fromAddress").value.trim(), $("allMail").checked ? "all" : "inbox"].join("|");
}

function mailParams(pageToken) {
  const params = new URLSearchParams({
    from: $("fromDate").value,
    to: $("toDate").value,
    scope: $("allMail").checked ? "all" : "inbox"
  });
  const address = $("fromAddress").value.trim();
  if (address) params.set("fromAddress", address);
  if (pageToken) params.set("pageToken", pageToken);
  return params;
}

function renderConnection() {
  const status = state.status || {};
  $("mailboxLabel").textContent = status.sender || "Mailbox";
  $("connectionLabel").textContent = !status.configured
    ? "Add Gmail settings in the environment."
    : status.connected ? "Gmail connected" : "Gmail is not connected";
  $("connectGmail").textContent = status.connected ? "Reconnect Gmail" : "Connect Gmail";
  $("connectGmail").disabled = !status.configured;
  $("disconnectGmail").hidden = !status.connected;
  if (!status.openai) $("rangeNote").textContent = "OpenAI is not configured yet. Mail can still be read. Add OPENAI_API_KEY before running an invoice review.";
}

function renderList() {
  const list = $("mailList");
  list.replaceChildren();
  if (!state.messages.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No messages in this range.";
    list.append(empty);
    return;
  }
  const flagged = new Set(state.decisions.filter(item => item.needsNewInvoice).map(item => item.id));
  for (const message of state.messages) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "mail-row" + (message.unread ? " unread" : "") + (message.id === state.selected ? " active" : "");
    row.setAttribute("role", "listitem");
    const who = document.createElement("div");
    who.className = "who";
    who.textContent = fromName(message.from);
    const time = document.createElement("div");
    time.className = "when";
    time.textContent = when(message);
    const line = document.createElement("div");
    line.className = "line";
    const mark = flagged.has(message.id) ? "New invoice · " : "";
    line.textContent = mark + (message.subject || "(no subject)") + " — " + (message.snippet || "");
    row.append(who, time, line);
    row.addEventListener("click", () => openMessage(message.id));
    list.append(row);
  }
  if (state.nextPageToken) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "button";
    more.style.margin = "12px";
    more.textContent = "Load more";
    more.addEventListener("click", () => loadMail(true));
    list.append(more);
  }
}

function renderReader(message) {
  const reader = $("reader");
  reader.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = message.subject || "(no subject)";
  const meta = document.createElement("p");
  meta.className = "meta";
  meta.textContent = (message.from || "Unknown sender") + (message.date ? " · " + message.date : "");
  const body = document.createElement("pre");
  body.className = "body";
  body.textContent = message.body || message.snippet || "This message has no readable text.";
  reader.append(title, meta, body);
}

const selectedEmails = new Set();

function selectCell(row, label, checked, change) {
  const cell = document.createElement(row.parentElement?.tagName === "THEAD" ? "th" : "td");
  cell.className = "selection";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.setAttribute("aria-label", label);
  box.checked = checked;
  box.onchange = () => change(box.checked);
  cell.onclick = event => {
    event.stopPropagation();
    if (event.target === cell) box.click();
  };
  cell.append(box);
  row.prepend(cell);
  return box;
}

function renderReview() {
  const needed = state.decisions.filter(item => item.needsNewInvoice);
  $("reviewedCount").textContent = String(state.decisions.length);
  $("neededCount").textContent = String(needed.length);
  $("clearCount").textContent = String(state.decisions.length - needed.length);
  const host = $("decisionTable");
  host.replaceChildren();
  const create = $("createInvoice");
  function sync() {
    create.disabled = !selectedEmails.size;
    create.textContent = "Create invoice" + (selectedEmails.size ? " (" + selectedEmails.size + ")" : "");
  }
  sync();
  const visible = $("showClear").checked ? state.decisions : needed;
  if (!state.decisions.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No review yet.";
    host.append(empty);
    return;
  }
  if (!visible.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "None of the reviewed messages ask for a new invoice.";
    host.append(empty);
    return;
  }
  const table = document.createElement("table");
  const head = document.createElement("thead");
  const headings = document.createElement("tr");
  ["Decision", "From", "Subject", "Effective", "Change", "Reason"].forEach(label => {
    const cell = document.createElement("th");
    cell.textContent = label;
    headings.append(cell);
  });
  head.append(headings);
  const all = selectCell(headings, "Select all flagged emails", selectedEmails.size === needed.length, checked => {
    needed.forEach(item => checked ? selectedEmails.add(item) : selectedEmails.delete(item));
    renderReview();
  });
  all.disabled = !needed.length;
  all.checked = needed.length > 0 && selectedEmails.size === needed.length;
  all.indeterminate = selectedEmails.size > 0 && !all.checked;
  const body = document.createElement("tbody");
  for (const item of visible) {
    const row = document.createElement("tr");
    const decision = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = "status " + (item.needsNewInvoice ? "" : "good");
    badge.textContent = item.needsNewInvoice ? "New invoice" : "No invoice";
    decision.append(badge);
    const cells = [decision];
    [item.from, item.subject, item.effectiveDate || "—", item.change || "—", item.reason || item.excerpt || "—"].forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = value;
      cells.push(cell);
    });
    cells[5].className = "reason";
    row.append(...cells);
    if (item.needsNewInvoice) {
      selectCell(row, "Select " + item.subject, selectedEmails.has(item), checked => {
        if (checked) selectedEmails.add(item);
        else selectedEmails.delete(item);
        all.checked = selectedEmails.size === needed.length;
        all.indeterminate = selectedEmails.size > 0 && !all.checked;
        sync();
      });
    } else row.prepend(document.createElement("td"));
    row.addEventListener("click", () => { page("inbox"); openMessage(item.id); });
    row.style.cursor = "pointer";
    body.append(row);
  }
  table.append(head, body);
  host.append(table);
}

async function refreshStatus() {
  state.status = await api("/api/status");
  if (state.status.locked) { showLock(); return; }
  showApp();
  renderConnection();
}

async function loadMail(more) {
  const key = queryKey();
  if (!more || key !== state.queryKey) {
    state.messages = [];
    state.nextPageToken = "";
    state.queryKey = key;
    state.selected = "";
  }
  $("loadMail").disabled = true;
  try {
    const data = await api("/api/messages?" + mailParams(more ? state.nextPageToken : "").toString());
    const seen = new Set(state.messages.map(item => item.id));
    state.messages = state.messages.concat((data.messages || []).filter(item => !seen.has(item.id)));
    state.nextPageToken = data.nextPageToken || "";
    renderList();
    if (!state.messages.length) {
      $("reader").replaceChildren();
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "No messages matched this range.";
      $("reader").append(empty);
    }
    notify(state.messages.length + " message" + (state.messages.length === 1 ? "" : "s") + " loaded.");
  } catch (error) {
    notify(error.message, true);
  } finally {
    $("loadMail").disabled = false;
  }
}

async function openMessage(id) {
  state.selected = id;
  renderList();
  $("reader").replaceChildren();
  const waiting = document.createElement("p");
  waiting.className = "empty";
  waiting.textContent = "Opening message…";
  $("reader").append(waiting);
  try {
    renderReader(await api("/api/message?id=" + encodeURIComponent(id)));
  } catch (error) {
    notify(error.message, true);
  }
}

async function review() {
  if (!state.messages.length) {
    notify("Load mail for the date range first.", true);
    return;
  }
  const ids = state.messages.slice(0, 25).map(item => item.id);
  $("reviewMail").disabled = true;
  $("reviewAgain").disabled = true;
  page("review");
  $("reviewSummary").textContent = "Reading " + ids.length + " message" + (ids.length === 1 ? "" : "s") + "…";
  try {
    const data = await api("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids })
    });
    selectedEmails.clear();
    state.decisions = data.decisions || [];
    $("reviewSummary").textContent = data.summary || "Review complete.";
    renderReview();
    renderList();
    notify(data.needed ? data.needed + " message" + (data.needed === 1 ? "" : "s") + " need a new invoice." : "No new invoice is indicated.");
    if (state.messages.length > 25) notify("Only the first 25 loaded messages were reviewed. Narrow the dates or review the next page separately.", true);
  } catch (error) {
    $("reviewSummary").textContent = error.message;
    notify(error.message, true);
  } finally {
    $("reviewMail").disabled = false;
    $("reviewAgain").disabled = false;
  }
}

$("navInbox").addEventListener("click", () => page("inbox"));
$("navReview").addEventListener("click", () => page("review"));
$("loadMail").addEventListener("click", () => loadMail(false));
$("reviewMail").addEventListener("click", review);
$("reviewAgain").addEventListener("click", review);
$("showClear").addEventListener("change", renderReview);
$("disconnectGmail").addEventListener("click", async () => {
  try {
    await api("/api/disconnect", { method: "POST" });
    await refreshStatus();
    notify("Gmail disconnected in this browser.");
  } catch (error) {
    notify(error.message, true);
  }
});
$("connectGmail").addEventListener("click", async () => {
  try {
    $("connectGmail").disabled = true;
    const data = await api("/api/connect", { method: "POST" });
    window.location.href = data.url;
  } catch (error) {
    notify(error.message, true);
    $("connectGmail").disabled = false;
  }
});
$("lockForm").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    await api("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: $("password").value })
    });
    $("password").value = "";
    await refreshStatus();
  } catch (error) {
    notify(error.message, true);
  }
});

const today = new Date();
const start = new Date(today);
start.setDate(today.getDate() - 13);
$("toDate").value = iso(today);
$("fromDate").value = iso(start);

const authNotes = {
  success: "Gmail connected. You can load mail.",
  denied: "Gmail connection was cancelled.",
  invalid: "The Gmail connection expired. Try Connect Gmail again.",
  no_token: "Google did not return a refresh token. Remove the app's access in your Google Account and connect again.",
  wrong_account: "That Google account does not match the mailbox in the environment.",
  failed: "Gmail connection failed. Check the redirect URI and try again."
};
const auth = new URLSearchParams(location.search).get("auth");
if (auth && authNotes[auth]) {
  history.replaceState(null, "", "/");
  setTimeout(() => notify(authNotes[auth], auth !== "success"), 300);
}

refreshStatus().catch(error => notify(error.message, true));

async function withFiles(mode, action) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("invoice-uploads", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files", { autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("files", mode);
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
      try {
        action(transaction.objectStore("files"));
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

async function refreshFiles() {
  const list = $("fileList");
  const rows = document.createDocumentFragment();
  try {
    await withFiles("readonly", store => {
      store.openCursor(null, "prev").onsuccess = event => {
        const cursor = event.target.result;
        if (!cursor) return;
        const file = cursor.value;
        const key = cursor.key;
        const row = document.createElement("div");
        row.className = "file-row";
        const preview = document.createElement("button");
        preview.className = "button";
        preview.textContent = "Preview";
        preview.onclick = () => showInvoice(file, key);
        const download = document.createElement("button");
        download.className = "button";
        download.textContent = "Download";
        download.onclick = () => {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(file);
          link.download = file.name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        };
        const remove = document.createElement("button");
        remove.className = "button";
        remove.textContent = "Remove";
        remove.onclick = async () => {
          if (!confirm("Remove " + file.name + " from this browser?")) return;
          try {
            await withFiles("readwrite", files => files.delete(key));
            clearInvoice(key);
            $("uploadStatus").textContent = "File removed.";
            await refreshFiles();
          } catch {
            $("uploadStatus").textContent = "Could not remove file.";
          }
        };
        row.append(file.name + " (" + Math.ceil(file.size / 1024) + " KB)", preview, download, remove);
        rows.append(row);
        cursor.continue();
      };
    });
    list.replaceChildren(rows.childElementCount ? rows : "No files saved yet.");
  } catch {
    list.textContent = "Could not load files. Check browser storage permissions.";
  }
}

$("navUploads").addEventListener("click", () => {
  page("uploads");
  refreshFiles();
});

$("uploadForm").addEventListener("submit", async event => {
  event.preventDefault();
  const files = Array.from($("documents").files);
  const status = $("uploadStatus");
  if (!files.length || files.some(file => !file.size || !/\.(pdf|xlsx?|csv)$/i.test(file.name))) {
    status.textContent = "Choose non-empty PDF, Excel or CSV files.";
    return;
  }
  const button = event.currentTarget.querySelector("button");
  button.disabled = $("documents").disabled = true;
  status.textContent = "Saving…";
  try {
    let first;
    await withFiles("readwrite", store => {
      for (const file of files) {
        const request = store.add(file);
        if (!first) first = request;
      }
    });
    showInvoice(files[0], first.result);
    $("documents").value = "";
    status.textContent = "Saved to this browser.";
    await refreshFiles();
  } catch {
    status.textContent = "Upload failed. Check available browser storage and permissions.";
  } finally {
    button.disabled = $("documents").disabled = false;
  }
});

initializeCheck();
refreshFiles();
