"use strict";

const form = $("invoiceForm");
const lines = $("lines");
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
let sources = [];
let drafts = [];
let current;
const choice = $("draftChoice");

function updateAmounts() {
  let total = 0;
  for (const line of lines.children) {
    const { qty, rate } = line.elements;
    const cents = Math.round(rate.value * 100);
    const amount = Math.sign(cents) * Math.round(Math.abs(cents) * Math.round(qty.value * 100) / 100);
    total += amount;
    line.querySelector("output").textContent = rate.value ? usd.format(amount / 100) : "—";
    line.querySelector("button").disabled = lines.childElementCount === 1;
  }
  const expected = current?.total;
  const incomplete = [...lines.children].some(row => !row.elements.qty.value || !row.elements.rate.value);
  const matches = !incomplete && total === Math.round(Number(expected) * 100);
  $("draftStatus").textContent = current?.warning || (expected
    ? (matches ? "Matches email total " : "Check charges against email total ") + usd.format(expected)
    : "No verified email total. Check the amounts before exporting.");
  $("draftStatus").className = matches ? "status good" : "status";
  $("total").textContent = "Total " + usd.format(total / 100);
}

function addLine(item) {
  if (lines.childElementCount >= 100) {
    $("invoiceError").textContent = "An invoice can have up to 100 lines.";
    return;
  }
  const line = $("lineTemplate").content.firstElementChild.cloneNode(true);
  line.querySelector("legend").textContent = item?.source || "Additional charge";
  if (item) {
    for (const input of line.querySelectorAll("input")) input.value = item[input.name] ?? "";
  }
  line.querySelector("button").onclick = () => {
    line.remove();
    updateAmounts();
  };
  lines.append(line);
  updateAmounts();
}

function showDraft(index) {
  if (current) {
    for (const field of form.querySelectorAll("details [name]")) current[field.name] = field.value;
    current.lines = [...lines.children].map(row => {
      const entry = { source: row.querySelector("legend").textContent };
      for (const field of row.querySelectorAll("input")) entry[field.name] = field.value;
      return entry;
    });
  }
  current = drafts[index];
  for (const field of form.querySelectorAll("details [name]")) field.value = current[field.name] || "";
  lines.replaceChildren();
  if (current.lines.length) current.lines.forEach(addLine);
  else addLine({});
  $("invoiceError").textContent = "";
}

choice.onchange = () => showDraft(choice.selectedIndex);

$("createInvoice").onclick = async () => {
  const items = state.decisions.filter(item => selectedEmails.has(item));
  if (items.length !== sources.length || items.some((item, i) => item !== sources[i])) {
    const button = $("createInvoice");
    button.disabled = true;
    button.textContent = "Reading emails…";
    const results = [];
    for (const item of items) {
      try {
        const data = await api("/api/drafts", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.id })
        });
        if (!data.drafts?.length) throw new Error("No invoice details found.");
        results.push(...data.drafts.map(d => ({ ...d, subject: item.subject })));
      } catch (error) {
        results.push({ subject: item.subject, warning: error.message + " Enter details manually.", lines: [] });
      }
    }
    renderReview();
    if (items.some(item => !selectedEmails.has(item)) || items.length !== selectedEmails.size) return;
    sources = items;
    drafts = results;
    current = null;
    choice.replaceChildren(...drafts.map((d, i) => new Option(
      (i + 1) + ". " + [d.customer || d.legal, d.subject].filter(Boolean).join(" · "), i)));
    showDraft(0);
  }
  $("invoice").showModal();
};
$("closeInvoice").onclick = () => $("invoice").close();
$("addLine").onclick = () => addLine();
lines.oninput = updateAmounts;

form.onsubmit = async event => {
  event.preventDefault();
  const format = event.submitter?.value || "pdf";
  $("invoiceError").textContent = "";
  const data = { format, lines: [] };
  if (format === "pdf") {
    for (const input of form.querySelectorAll("details [name]")) data[input.name] = input.value.trim();
  }
  for (const line of lines.children) {
    const entry = {};
    for (const input of line.querySelectorAll("input")) {
      if (!input.reportValidity()) return;
      entry[input.name] = input.value.trim();
    }
    data.lines.push(entry);
  }
  const buttons = form.querySelectorAll('[type="submit"]');
  buttons.forEach(button => button.disabled = true);
  try {
    const { default: invoiceExport } = await import("/export.js");
    const blob = await invoiceExport(data);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    const number = (form.elements.number.value || form.elements.customer.value).trim().replace(/[^a-zA-Z0-9_-]/g, "_");
    link.download = "Invoice" + (number ? " " + number : "") + "." + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch (error) {
    $("invoiceError").textContent = error.message || "Download failed. Please try again.";
  } finally {
    buttons.forEach(button => button.disabled = false);
  }
};
