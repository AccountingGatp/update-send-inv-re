"use strict";

let activeInvoice, revision = 0, selection = 0;

function element(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

function resetResults() {
  revision++;
  selection++;
  $("progress").textContent = "";
  $("findings").textContent = "Check an invoice to see changes here.";
  $("source").replaceChildren();
  $("annotation").hidden = true;
  $("preview").querySelectorAll(".flag").forEach(node => node.classList.remove("flag"));
  $("compare").disabled = !activeInvoice?.ready;
}

async function showInvoice(file) {
  const doc = activeInvoice = {rows: [], targets: [], ready: false};
  resetResults();
  $("filename").textContent = file.name;
  $("preview").textContent = "Preparing preview…";
  const container = element("div");
  try {
    const data = await file.arrayBuffer();
    if (/\.pdf$/i.test(file.name)) await renderPDF(data, container, doc);
    else await renderSheets(data, container, doc);
    if (activeInvoice !== doc) return;
    $("preview").replaceChildren(container);
    if (!doc.rows.length || doc.scan) throw Error("Some pages have no readable text. Use a searchable PDF or spreadsheet to check this invoice.");
    doc.ready = true;
    $("compare").disabled = false;
  } catch (error) {
    if (activeInvoice !== doc) return;
    if (!container.isConnected) $("preview").textContent = "Preview unavailable.";
    $("progress").textContent = error.message;
  }
}

async function renderPDF(data, container, doc) {
  const pdf = await import("/pdf.min.mjs");
  pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const book = await pdf.getDocument({data, isEvalSupported:false, useSystemFonts:true}).promise;
  try {
    for (let n = 1; n <= book.numPages && activeInvoice === doc; n++) {
      const page = await book.getPage(n);
      const base = page.getViewport({scale:1});
      const viewport = page.getViewport({scale:Math.min(2, 1500 / Math.max(base.width, base.height))});
      const frame = element("div");
      frame.className = "paper";
      const canvas = element("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      frame.append(canvas);
      container.append(frame);
      await page.render({canvasContext:canvas.getContext("2d"), viewport}).promise;
      const lines = [];
      for (const item of (await page.getTextContent()).items) {
        if (!item.str?.trim()) continue;
        const [x,y] = viewport.convertToViewportPoint(...item.transform.slice(4));
        const h = Math.max(8,item.height) * viewport.scale;
        let line = lines.find(line => Math.abs(line.y-y) < 3 * viewport.scale);
        if (!line) lines.push(line = {y,h,parts:[]});
        line.parts.push({x,text:item.str});
      }
      if (!lines.length) doc.scan = true;
      for (const {y,h,parts} of lines.sort((a,b)=>a.y-b.y)) {
        const band = element("div");
        band.className = "band";
        band.style.top = (y-h)*100/viewport.height + "%";
        band.style.height = h*130/viewport.height + "%";
        frame.append(band);
        doc.targets.push(band);
        doc.rows.push("Page " + n + " | " + parts.sort((a,b)=>a.x-b.x).map(p=>p.text).join(" "));
      }
      page.cleanup();
    }
  } finally {
    await book.destroy();
  }
}

async function renderSheets(data, container, doc) {
  const XLSX = await import("/xlsx.mjs");
  const book = XLSX.read(data, {type:"array", cellHTML:false});
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    if (!sheet["!ref"]) continue;
    const {s,e} = XLSX.utils.decode_range(sheet["!ref"]);
    if ((e.r-s.r+1)*(e.c-s.c+1) > 100000) throw Error("Please export the invoice area as a smaller file.");
    const table = element("table");
    container.append(element("h3",name), table);
    XLSX.utils.sheet_to_json(sheet,{header:1, raw:false, defval:"", blankrows:true}).forEach((cells,i)=>{
      const row = table.insertRow();
      for (const cell of cells) row.insertCell().textContent = cell;
      if (cells.some(Boolean)) {
        doc.rows.push(name + " row " + (s.r+i+1) + " | " + cells.join(" | "));
        doc.targets.push(row);
      }
    });
  }
}

function selectedDate() {
  return new Date(+$("year").value, +$("month").value, +$("day").value);
}

function updatePeriod() {
  const year = +$("year").value, month = +$("month").value;
  const last = new Date(year, month+1, 0).getDate();
  const day = Math.min(last, +$("day").value || today.getDate());
  $("day").replaceChildren();
  for (let i=1; i<=last; i++) $("day").add(new Option(i,i));
  $("day").value = day;
  $("period").textContent = "Search all of " + selectedDate().toLocaleString("en",{month:"long",year:"numeric"}) +
    " for RE1 mail from john.sonmez@gmail.com, including archived messages.";
  resetResults();
}

function initializeCheck() {
  for (let i=0;i<12;i++) $("month").add(new Option(new Date(2020,i,1).toLocaleString("en",{month:"long"}),i));
  for (let y=today.getFullYear()+1;y>=2004;y--) $("year").add(new Option(y,y));
  $("year").value = today.getFullYear();
  $("month").value = today.getMonth();
  updatePeriod();
  $("checkForm").onchange = updatePeriod;
  $("checkForm").onsubmit = checkInvoice;
}

const chargeLabels = {
  missing: "MISSING IN INVOICE",
  different: "AMOUNT MISMATCH",
  applied: "MATCH",
  uncertain: "REVIEW MANUALLY"
};

function chargeDescription(change) {
  const parts = [chargeLabels[change.status], change.entry];
  if (change.emailAmount) parts.push("Email " + change.emailAmount);
  if (change.invoiceAmount) parts.push("Invoice " + change.invoiceAmount);
  return parts.join(" · ");
}

async function checkInvoice(event) {
  event.preventDefault();
  if (!activeInvoice?.ready) return;
  resetResults();
  const run = revision;
  const date = selectedDate(), y = date.getFullYear(), m = date.getMonth();
  const start = new Date(y,m,1), end = new Date(y,m+1,1);
  const params = new URLSearchParams({from:iso(start), to:iso(new Date(y,m+1,0)),
    start:+start, end:+end, scope:"all"});
  const ids = new Set(), changes = [];
  $("compare").disabled = true;
  $("progress").textContent = "Searching Gmail…";
  try {
    do {
      const page = await api("/api/messages?" + params);
      if (run !== revision) return;
      page.messages.forEach(mail=>ids.add(mail.id));
      params.set("pageToken",page.nextPageToken || "");
    } while (params.get("pageToken"));
    for (let i=0;i<ids.size;i+=12) {
      $("progress").textContent = "Comparing emails " + (i+1) + "–" + Math.min(ids.size,i+12) + " of " + ids.size;
      const result = await api("/api/compare",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({date:iso(date), ids:[...ids].slice(i,i+12), rows:activeInvoice.rows})});
      if (run !== revision) return;
      changes.push(...result.changes);
    }
    $("progress").textContent = ids.size ? "Emails checked: " + ids.size +
      (ids.size>12 ? ". Checked in groups of 12. Verify later corrections across groups." : "") :
      "No matching RE1 emails from John. Invoice unverified.";
    $("findings").textContent = changes.length ? "" : ids.size ? "No applicable changes identified. Verify manually." : "";
    changes.sort((a,b)=>Number(a.status==="applied")-Number(b.status==="applied"));
    for (const change of changes) {
      const button = element("button", chargeDescription(change));
      button.className = "finding " + change.status;
      button.onclick = () => selectChange(change, button);
      $("findings").append(button);
    }
    $("findings").firstElementChild?.click();
  } catch (error) {
    if (run === revision) $("progress").textContent = "Check incomplete. " + error.message;
  } finally {
    if (run === revision) $("compare").disabled = false;
  }
}

async function selectChange(change, button) {
  const current = ++selection;
  $("findings").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
  $("preview").querySelector(".flag")?.classList.remove("flag");
  const target = activeInvoice.targets[change.row-1];
  $("annotation").hidden = false;
  $("annotation").className = change.status;
  $("preview").dataset.status = change.status;
  $("annotation").textContent = chargeDescription(change) +
    (target ? " — " + activeInvoice.rows[change.row-1] : change.status === "missing" ? " — No matching invoice line" : "");
  if (target) {
    target.classList.add("flag");
    const panel = $("preview");
    panel.scrollTop += target.getBoundingClientRect().top-panel.getBoundingClientRect().top-panel.clientHeight/2;
  }
  const source = $("source");
  source.textContent = "Opening email…";
  try {
    const mail = await api("/api/message?id="+encodeURIComponent(change.id));
    if (current !== selection) return;
    source.replaceChildren(element("h3",mail.subject),element("p",mail.from+" · "+mail.date));
    const body = element("div");
    const i = mail.body.indexOf(change.quote);
    if (i>=0) body.append(mail.body.slice(0,i),element("mark",change.quote),mail.body.slice(i+change.quote.length));
    else body.append(element("mark",change.quote),"\n",mail.body);
    source.append(body);
    body.scrollTop += body.querySelector("mark").getBoundingClientRect().top-body.getBoundingClientRect().top-80;
  } catch (error) {
    if (current === selection) source.textContent = error.message;
  }
}
