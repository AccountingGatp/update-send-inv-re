"use strict";

const form = $("invoiceForm");
const lines = $("lines");
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
let sources = [];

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
  $("total").textContent = "Total " + usd.format(total / 100);
}

function addLine(item) {
  if (lines.childElementCount >= 100) {
    $("invoiceError").textContent = "An invoice can have up to 100 lines.";
    return;
  }
  const line = $("lineTemplate").content.firstElementChild.cloneNode(true);
  line.querySelector("legend").textContent = item ? [item.from, item.subject, item.change].filter(Boolean).join(" · ") : "Additional charge";
  if (item) {
    line.elements.service.value = item.effectiveDate || "";
    line.elements.description.value = (item.change || item.subject || "").slice(0, 300);
  }
  line.querySelector("button").onclick = () => {
    line.remove();
    updateAmounts();
  };
  lines.append(line);
  updateAmounts();
}

$("createInvoice").onclick = () => {
  const items = state.decisions.filter(item => selectedEmails.has(item));
  if (items.length !== sources.length || items.some((item, i) => item !== sources[i])) {
    sources = items;
    form.reset();
    form.elements.issued.value = form.elements.due.value = iso(new Date());
    lines.replaceChildren();
    items.forEach(addLine);
  }
  $("invoiceError").textContent = "";
  $("invoice").showModal();
};
$("closeInvoice").onclick = () => $("invoice").close();
$("addLine").onclick = () => addLine();
lines.oninput = updateAmounts;
form.elements.issued.onchange = () => {
  if (form.elements.terms.value === "Due on receipt") form.elements.due.value = form.elements.issued.value;
};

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
    const response = await fetch("/api/invoice", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
    });
    if (!response.ok) throw new Error((await response.json()).error);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await response.blob());
    const number = form.elements.number.value.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
    link.download = "Invoice" + (number ? " " + number : "") + "." + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch (error) {
    $("invoiceError").textContent = error.message || "Download failed. Please try again.";
  } finally {
    buttons.forEach(button => button.disabled = false);
  }
};
