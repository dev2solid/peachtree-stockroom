"use strict";

(() => {
  const domain = globalThis.Stockroom;
  const audit = globalThis.StockroomAudit;
  const resources = globalThis.StockroomResources;
  const key = "peachtree-stockroom.v1";
  const auditKey = "peachtree-stockroom.audit.v1";
  const draftKey = "peachtree-stockroom.draft.v1";
  const byId = (id) => document.getElementById(id);
  const page = document.body.dataset.page;
  const query = new URLSearchParams(window.location.search);
  const linkedSku = query.get("sku");
  const linkedOrder = query.get("order");
  const filterButtons = page === "inventory" ? [...byId("stock-filters").querySelectorAll("button")] : [];
  const number = new Intl.NumberFormat("en-US");
  const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const stockLabels = { stocked: "In stock", low: "Low stock", out: "Out of stock" };
  const sampleState = () => ({ products: domain.parseCsv(domain.SAMPLE_CSV), deliveries: [] });
  let state = sampleState();
  let lastSaved;
  let stockFilter = "all";
  let persistent = true;
  let serverAi = false;
  let generation = 0;
  let deliverySku = "";
  let timeline = [];
  let draftFor = "";
  let savedAudit;
  const legacyLinks = new Map([
    ["#reorder", "reorder.html"],
    ["#outreach", "restock-email.html"],
    ["#workshop", "workshop.html"],
    ["#audit", "workshop.html#audit"],
  ]);
  if (page === "inventory" && legacyLinks.has(window.location.hash)) {
    window.location.replace(legacyLinks.get(window.location.hash));
    return;
  }

  function loadStock() {
    try {
      const stored = localStorage.getItem(key);
      if (stored === lastSaved) return false;
      const parsed = stored ? JSON.parse(stored) : sampleState();
      if (!Array.isArray(parsed?.products) || !Array.isArray(parsed?.deliveries)) return false;
      state = parsed;
      lastSaved = stored;
      persistent = true;
      return true;
    } catch {
      persistent = false;
      return false;
    }
  }

  function productLink(path, sku) {
    return path + "?sku=" + encodeURIComponent(sku);
  }

  function setNotice(id, text = "") {
    const element = byId(id);
    element.textContent = text;
    element.hidden = !text;
  }

  function save(next) {
    state = next;
    if (persistent) {
      try {
        const encoded = JSON.stringify(next);
        localStorage.setItem(key, encoded);
        lastSaved = encoded;
      } catch {
        persistent = false;
      }
    }
    render();
  }

  function countLabel(count) {
    return count === 1 ? "1 product" : number.format(count) + " products";
  }

  function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function renderProduct(product, planned) {
    const status = domain.stockStatus(product);
    const row = element("tr");
    if (product.sku === timeline[0]?.sku) row.className = "is-drafting";
    const identity = element("td");
    identity.append(element("strong", product.name), element("small", product.sku + " · " + product.category));
    const onHand = element("td", number.format(product.quantity), "quantity");
    onHand.append(element("small", "Reorder at " + number.format(product.reorderPoint), "narrow-reorder"));
    const statusCell = element("td");
    statusCell.append(element("span", stockLabels[status], "stock-badge " + status));
    const action = element("td");
    const actions = element("div", undefined, "row-actions");
    const receive = element("button", "Receive", "button secondary row-action");
    receive.type = "button";
    receive.dataset.sku = product.sku;
    receive.setAttribute("aria-label", "Record delivery for " + product.name);
    actions.append(receive);
    if (status !== "stocked" || planned) {
      const plan = element("a", planned ? "Edit plan" : "Plan", "text-button");
      plan.href = productLink("reorder.html", product.sku);
      plan.setAttribute("aria-label", (planned ? "Edit reorder for " : "Plan reorder for ") + product.name);
      actions.append(plan);
    }
    action.append(actions);
    row.append(
      identity,
      onHand,
      element("td", number.format(product.reorderPoint), "quantity reorder-column"),
      statusCell,
      action,
    );
    return row;
  }

  function renderInventory() {
    const search = byId("search").value.trim().toLowerCase();
    const planned = new Set((state.reorders ?? []).map((line) => line.sku));
    filterButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.filter === stockFilter)));
    const products = state.products.filter((product) => {
      const status = domain.stockStatus(product);
      const matches = stockFilter === "all" || stockFilter === status || (stockFilter === "reorder" && status !== "stocked");
      return matches && (product.name.toLowerCase().includes(search) || product.sku.toLowerCase().includes(search));
    });
    byId("product-rows").replaceChildren(...products.map((product) => renderProduct(product, planned.has(product.sku))));
    byId("table-wrap").hidden = !products.length;
    byId("empty-inventory").hidden = Boolean(state.products.length);
    byId("no-results").hidden = !state.products.length || Boolean(products.length);
    byId("inventory-count").textContent = products.length === state.products.length
      ? countLabel(products.length) : products.length + " of " + countLabel(state.products.length);
  }

  function updateReorderForm(fillUnits = false) {
    const product = state.products.find((item) => item.sku === byId("reorder-product").value);
    const existing = (state.reorders ?? []).find((line) => line.sku === product?.sku);
    const units = byId("reorder-units");
    units.disabled = !product;
    if (fillUnits || !product) units.value = existing ? String(existing.units) : "";
    byId("reorder-submit").disabled = !product;
    byId("reorder-submit").textContent = existing ? "Update list" : "Add to list";
    byId("reorder-facts").textContent = product
      ? number.format(product.quantity) + " on hand · reorder at " + number.format(product.reorderPoint) + " · " + stockLabels[domain.stockStatus(product)]
      : "Import inventory to start a buy list.";
  }

  function renderReorders(preferredSku) {
    const picker = byId("reorder-product");
    const previous = picker.value;
    const products = state.products.toSorted((left, right) => {
      return Number(domain.stockStatus(left) === "stocked") - Number(domain.stockStatus(right) === "stocked");
    });
    picker.replaceChildren(...products.map((product) => {
      const option = element("option", product.name + " · " + product.sku);
      option.value = product.sku;
      return option;
    }));
    picker.disabled = !products.length;
    const desired = preferredSku || previous;
    picker.value = products.some((product) => product.sku === desired) ? desired : products[0]?.sku ?? "";
    updateReorderForm(picker.value !== previous);

    const rows = domain.reorderRows(state);
    const entries = rows.map((row) => {
      const item = element("li");
      const identity = element("div", undefined, "reorder-identity");
      identity.append(element("strong", row.name), element("small", row.sku + " · " + number.format(row.quantity) + " on hand"));
      const remove = element("button", "Remove", "text-button");
      remove.type = "button";
      remove.dataset.remove = row.sku;
      remove.setAttribute("aria-label", "Remove " + row.name + " from buy list");
      const ordered = element("button", "Mark ordered", "button secondary");
      ordered.type = "button";
      ordered.dataset.order = row.sku;
      ordered.setAttribute("aria-label", "Mark " + row.name + " as ordered");
      const actions = element("div", undefined, "reorder-actions");
      actions.append(ordered, remove);
      item.append(identity, element("strong", number.format(row.units) + " to buy", "tabular"), actions);
      return item;
    });
    byId("reorder-list").replaceChildren(...entries);
    byId("reorder-empty").hidden = Boolean(rows.length);
    byId("reorder-export").disabled = !rows.length;
    renderOrders();
  }

  function orderLabel(order) {
    return "Order " + order.id.slice(0, 6).toUpperCase();
  }

  function renderOrders() {
    const orders = domain.orderRows(state).toReversed()
      .sort((left, right) => Number(left.due === 0) - Number(right.due === 0));
    const open = orders.filter((order) => order.due > 0);
    const missing = open.filter((order) => order.missing);
    byId("orders-empty").hidden = Boolean(orders.length);
    byId("open-order-count").textContent = open.length ? number.format(open.length) + " open" : "";
    setNotice("order-exceptions", missing.length ? missingOrdersMessage(missing.length) : "");
    byId("orders-list").replaceChildren(...orders.map((order) => {
      const row = element("li", undefined, "order-row");
      const item = element("div", undefined, "reorder-identity");
      item.append(
        element("strong", order.name),
        element("small", order.sku + " · " + orderLabel(order) + " · " + date.format(new Date(order.orderedAt))),
        element("span", number.format(order.units) + " ordered · " + number.format(order.received) + " received · " + number.format(order.due) + " due", "order-counts"),
      );
      const actions = element("div", undefined, "order-row-actions");
      const title = order.due === 0 ? "Received" : order.received ? "Partially received" : "Ordered";
      actions.append(element("span", title, "stock-badge" + (order.due > 0 && order.received ? " low" : "")));
      if (order.due && !order.missing) {
        const receive = element("a", "Receive", "button secondary");
        receive.href = productLink("index.html", order.sku) + "&order=" + encodeURIComponent(order.id);
        receive.setAttribute("aria-label", "Receive for " + orderLabel(order) + " · " + order.name);
        actions.append(receive);
      }
      row.append(item, actions);
      if (order.due && order.missing) {
        row.append(element("p", "SKU missing from inventory. Include it in a CSV import to receive against this order.", "notice order-exception"));
      }
      return row;
    }));
  }

  function renderDraftProducts(preferredSku) {
    const picker = byId("draft-product");
    const previous = preferredSku || picker.value;
    const delivered = new Set(state.deliveries.map((delivery) => delivery.sku));
    const products = state.products.filter((item) => item.quantity > 0 && delivered.has(item.sku));
    const placeholder = element("option", products.length ? "Choose a restocked product" : "Log a delivery first");
    placeholder.value = "";
    picker.replaceChildren(placeholder, ...products.map((item) => {
      const option = element("option", item.name);
      option.value = item.sku;
      return option;
    }));
    const eligible = new Set(products.map((item) => item.sku));
    const latest = state.deliveries.findLast((delivery) => eligible.has(delivery.sku));
    picker.value = eligible.has(previous) ? previous : latest?.sku ?? "";
    picker.disabled = !products.length;
    renderDraftStock();
    updateDraftButton();
  }

  function activeMovement() {
    return timeline.find((delivery) => delivery.sku === byId("draft-product").value);
  }

  function renderDraftStock() {
    const movement = activeMovement();
    const note = byId("draft-stock-note");
    const notified = byId("draft-notified");
    note.hidden = !movement;
    byId("draft-inventory").hidden = Boolean(movement);
    notified.disabled = Boolean(movement?.before);
    if (notified.disabled && byId("draft-audience").value === "notified") byId("draft-audience").value = "regulars";
    if (!movement) {
      byId("draft-description").textContent = "Use Receive on an inventory row to start a draft for that product.";
      return;
    }
    const reopened = movement.before === 0;
    byId("draft-description").textContent = reopened
      ? "This item can go to customers who asked for a restock alert."
      : "This item was already available. Draft an update for shop subscribers.";
    note.dataset.kind = reopened ? "returned" : "replenished";
    byId("draft-stock-title").textContent = reopened ? "Back in stock" : "More units arrived";
    byId("draft-stock-detail").textContent = number.format(movement.before) + " → " + number.format(movement.after) + " on hand";
  }

  function draftSelection() {
    const movement = activeMovement();
    return movement ? [movement.sku, movement.recordedAt, movement.before === 0, byId("draft-audience").value, byId("draft-tone").value].join("|") : "";
  }

  function updateDraftButton() {
    const button = byId("generate-draft");
    const busy = button.dataset.busy === "true";
    button.disabled = busy || !byId("draft-product").value;
    button.textContent = busy ? "Writing draft…" : serverAi ? "Write AI draft" : "Write sample draft";
    byId("draft-mode").textContent = serverAi
      ? "OpenAI drafts from the selected product and audience. Check the result before using it."
      : "Sample drafting works offline. Copy a prompt to try it in ChatGPT.";
    const stale = Boolean(draftFor && draftFor !== draftSelection());
    byId("draft-stale").hidden = !stale;
    byId("copy-draft").disabled = stale;
    byId("copy-prompt").disabled = !activeMovement();
  }

  function renderDeliveryLog() {
    byId("delivery-log").hidden = !timeline.length;
    byId("delivery-log-count").textContent = timeline.length > 5 ? "Latest 5 of " + number.format(timeline.length) : number.format(timeline.length);
    const names = new Map(state.products.map((product) => [product.sku, product.name]));
    const items = timeline.slice(0, 5).map((movement) => {
      const row = element("li");
      const time = element("time", date.format(new Date(movement.recordedAt)));
      time.dateTime = movement.recordedAt;
      row.append(
        element("strong", names.get(movement.sku)),
        element("span", "+" + number.format(movement.received) + " received · " + number.format(movement.before) + " → " + number.format(movement.after)
          + (movement.orderId ? " · " + orderLabel({ id: movement.orderId }) : "")),
        time,
      );
      return row;
    });
    byId("delivery-log-list").replaceChildren(...items);
  }

  function renderInventoryPage() {
    byId("stat-products").textContent = number.format(state.products.length);
    byId("stat-reorder").textContent = number.format(state.products.filter((item) => domain.stockStatus(item) !== "stocked").length);
    byId("stat-out").textContent = number.format(state.products.filter((item) => domain.stockStatus(item) === "out").length);
    byId("stat-deliveries").textContent = number.format(state.deliveries.length);
    byId("export-csv").disabled = !state.products.length;
    byId("storage-status").textContent = persistent ? "Saved in this browser" : "Changes last until you leave this page";
    renderInventory();
    renderDeliveryLog();
    const draftLink = byId("go-to-draft");
    const latest = timeline[0];
    draftLink.hidden = !latest;
    if (latest) draftLink.href = productLink("restock-email.html", latest.sku);
  }

  function render(preferredSku) {
    timeline = domain.deliveryTimeline(state);
    if (page === "inventory") renderInventoryPage();
    if (page === "reorder") renderReorders(preferredSku);
    if (page === "outreach") renderDraftProducts(preferredSku);
  }

  function stopPendingDraft() {
    generation += 1;
    byId("generate-draft").dataset.busy = "false";
    setNotice("draft-error");
    setNotice("draft-feedback");
  }

  async function allowReplacement({ products, sample = false, restoring = false } = {}) {
    if (!state.products.length && restoring) return true;
    const dialog = byId("replace-dialog");
    if (dialog.open) return false;
    byId("replace-title").textContent = restoring ? "Restore Supabase backup?" : sample ? "Reload sample inventory?" : "Review inventory import";
    byId("replace-description").textContent = restoring
      ? "This replaces the current inventory, delivery history, reorder list, and orders with the saved backup."
      : countLabel(products.length) + " ready. This replaces the inventory and starts a fresh delivery log.";
    byId("replace-action").textContent = restoring ? "Restore backup" : sample ? "Reload sample" : "Replace inventory";
    byId("import-review").hidden = restoring;
    setNotice("import-order-warning");
    if (!restoring) {
      const changes = domain.inventoryChanges(state.products, products);
      for (const [field, value] of Object.entries(changes)) byId("import-" + field).textContent = number.format(value);
      const removed = (state.reorders ?? []).length - retainedReorders(products, sample).length;
      if (removed) byId("replace-description").textContent += " " + number.format(removed) + (removed === 1 ? " reorder entry will" : " reorder entries will") + " also be removed.";
      if (sample && state.orders?.length) {
        setNotice("import-order-warning", "Reloading the sample resets " + number.format(state.orders.length) + (state.orders.length === 1 ? " order." : " orders."));
      } else {
        const missing = domain.orderRows(state, products).filter((order) => order.due > 0 && order.missing).length;
        if (missing) setNotice("import-order-warning", missingOrdersMessage(missing));
      }
    }
    dialog.returnValue = "";
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "replace"), { once: true });
      dialog.showModal();
    });
  }

  function missingOrdersMessage(count) {
    return number.format(count) + (count === 1
      ? " open order needs review because its SKU is missing from inventory."
      : " open orders need review because their SKUs are missing from inventory.");
  }

  function retainedReorders(products, sample) {
    if (sample) return [];
    const imported = new Set(products.map((product) => product.sku));
    return (state.reorders ?? []).filter((line) => imported.has(line.sku));
  }

  async function importInventory(csv, sample = false) {
    setNotice("inventory-error");
    try {
      const products = domain.parseCsv(csv);
      if (!await allowReplacement({ products, sample })) return;
      replaceInventory({ products, deliveries: [], reorders: retainedReorders(products, sample), orders: sample ? [] : state.orders ?? [] });
      setNotice("inventory-notice", countLabel(products.length) + (sample ? " loaded from the sample." : " imported."));
    } catch (error) {
      setNotice("inventory-error", error.message);
    }
  }

  function replaceInventory(next) {
    byId("search").value = "";
    stockFilter = "all";
    save(next);
  }

  async function backupAction(restoring) {
    const controls = byId("backup-controls").querySelectorAll("button");
    controls.forEach((button) => { button.disabled = true; });
    setNotice("inventory-error");
    try {
      const request = restoring ? { method: "GET" } : {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state),
      };
      const response = await fetch("api/backup", { ...request, signal: AbortSignal.timeout(12000) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (restoring) {
        if (!await allowReplacement({ restoring: true })) return;
        replaceInventory(result.snapshot);
      }
      setNotice("inventory-notice", restoring ? "Supabase backup restored." : "Inventory, deliveries, reorder plans, and orders were backed up to Supabase.");
    } catch (error) {
      setNotice("inventory-error", error.message || "Supabase backup is unavailable.");
    } finally {
      controls.forEach((button) => { button.disabled = false; });
    }
  }

  function openDelivery(product, preferredOrder) {
    deliverySku = product.sku;
    byId("delivery-product").textContent = product.name + " · " + number.format(product.quantity) + " currently on hand";
    byId("delivery-quantity").value = "";
    const options = domain.orderRows(state).filter((order) => order.sku === product.sku && order.due > 0);
    const picker = byId("delivery-order");
    const placeholder = element("option", "Choose an order or independent delivery");
    placeholder.value = "";
    placeholder.disabled = true;
    const independent = element("option", "Independent delivery");
    independent.value = "independent";
    const choices = options.map((order) => {
      const option = element("option", orderLabel(order) + " · " + number.format(order.due) + " due");
      option.value = order.id;
      return option;
    });
    picker.replaceChildren(placeholder, ...choices, independent);
    picker.value = options.some((order) => order.id === preferredOrder) ? preferredOrder
      : options.length === 1 ? options[0].id : options.length ? "" : "independent";
    byId("delivery-order-field").hidden = !options.length;
    renderDeliveryProjection();
    byId("delivery-dialog").showModal();
    (picker.value ? byId("delivery-quantity") : picker).focus();
  }

  function receiptOrderId() {
    const selected = byId("delivery-order").value;
    if (!selected) throw new Error("Choose an order or independent delivery.");
    return selected === "independent" ? undefined : selected;
  }

  function renderDeliveryProjection() {
    const input = byId("delivery-quantity");
    const preview = byId("delivery-preview");
    preview.hidden = true;
    byId("delivery-submit").disabled = true;
    setNotice("delivery-error");
    setNotice("delivery-order-projection");
    const selected = byId("delivery-order").value;
    const order = domain.orderRows(state).find((item) => item.id === selected);
    byId("delivery-order-hint").textContent = order ? number.format(order.received) + " of " + number.format(order.units) + " received so far." : "";
    if (!input.value) return;
    try {
      const product = state.products.find((item) => item.sku === deliverySku);
      const units = Number(input.value);
      const updated = domain.previewDelivery(product, units);
      const orderId = receiptOrderId();
      if (orderId) {
        const open = domain.findOrderForReceipt(state, deliverySku, orderId, units);
        setNotice("delivery-order-projection", number.format(open.due - units) + " units due after this receipt.");
      }
      const status = domain.stockStatus(updated);
      byId("delivery-projected-quantity").textContent = number.format(updated.quantity) + " on hand";
      byId("delivery-projected-status").textContent = stockLabels[status];
      byId("delivery-projected-status").className = "stock-badge " + status;
      preview.hidden = false;
      byId("delivery-submit").disabled = false;
    } catch (error) {
      setNotice("delivery-error", error.message);
    }
  }

  function currentRequest() {
    const product = state.products.find((item) => item.sku === byId("draft-product").value);
    const movement = activeMovement();
    if (!product || !product.quantity || !movement) {
      throw new Error("Record a delivery and choose an in-stock product first.");
    }
    return domain.draftRequest(product, byId("draft-audience").value, byId("draft-tone").value,
      movement.before === 0 ? "back_in_stock" : "stock_update");
  }

  function download(name, contents, type) {
    const url = URL.createObjectURL(new Blob([contents], { type }));
    const link = element("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copy(text) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch {
        // Local files and some browser settings require the selection fallback.
      }
    }
    const field = element("textarea");
    field.value = text;
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    const active = document.activeElement;
    field.select();
    let copied;
    try {
      copied = document.execCommand("copy");
    } finally {
      field.remove();
      active?.focus();
    }
    if (!copied) throw new Error("Clipboard access is unavailable.");
  }

  function readDraft() {
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey));
      if (typeof draft?.selection !== "string" || typeof draft.text !== "string") return null;
      const [sku, , , audience, tone] = draft.selection.split("|");
      if (!["notified", "regulars"].includes(audience) || !["warm", "direct"].includes(tone)) return null;
      return { ...draft, sku, audience, tone };
    } catch {
      return null;
    }
  }

  function rememberDraft() {
    if (!draftFor) return;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({
        selection: draftFor,
        text: byId("draft-text").value,
        source: byId("draft-source").textContent,
      }));
    } catch {
      // Some browsers disable session storage.
    }
  }

  function restoreDraft(draft) {
    if (!draft || draft.sku !== byId("draft-product").value) return;
    byId("draft-audience").value = draft.audience;
    byId("draft-tone").value = draft.tone;
    draftFor = draft.selection;
    byId("draft-source").textContent = draft.source === "OpenAI draft" ? draft.source : "Offline sample draft";
    byId("draft-text").value = draft.text;
    byId("draft-output").hidden = false;
    renderDraftStock();
    updateDraftButton();
  }

  function bindInventory() {
    byId("load-sample").addEventListener("click", () => importInventory(domain.SAMPLE_CSV, true));
    byId("import-csv").addEventListener("click", () => byId("csv-file").click());
    byId("csv-file").addEventListener("change", async (event) => {
      const file = event.target.files[0];
      event.target.value = "";
      if (!file) return;
      if (file.size > 512 * 1024) return setNotice("inventory-error", "Choose a CSV smaller than 512 KB.");
      try {
        await importInventory(await file.text());
      } catch {
        setNotice("inventory-error", "This file could not be opened.");
      }
    });
    byId("sample-csv").addEventListener("click", () => download("sample-inventory.csv", domain.SAMPLE_CSV, "text/csv"));
    byId("export-csv").addEventListener("click", () => download("peachtree-inventory.csv", domain.exportCsv(state.products), "text/csv"));
    byId("save-backup").addEventListener("click", () => backupAction(false));
    byId("restore-backup").addEventListener("click", () => backupAction(true));
    byId("search").addEventListener("input", renderInventory);
    for (const button of filterButtons) {
      button.addEventListener("click", () => {
        stockFilter = button.dataset.filter;
        renderInventory();
      });
    }

    byId("product-rows").addEventListener("click", (event) => {
      const trigger = event.target.closest("button[data-sku]");
      const product = state.products.find((item) => item.sku === trigger?.dataset.sku);
      if (product) openDelivery(product);
    });

    byId("cancel-delivery").addEventListener("click", () => byId("delivery-dialog").close());
    byId("delivery-quantity").addEventListener("input", renderDeliveryProjection);
    byId("delivery-order").addEventListener("change", renderDeliveryProjection);
    byId("delivery-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const received = Number(byId("delivery-quantity").value);
      const product = state.products.find((item) => item.sku === deliverySku);
      try {
        const orderId = receiptOrderId();
        const updated = domain.addDelivery(state, deliverySku, received, undefined, orderId);
        byId("delivery-dialog").close();
        save(updated);
        setNotice("inventory-error");
        const order = orderId && domain.orderRows(state).find((item) => item.id === orderId);
        const progress = order ? (order.due ? " · " + number.format(order.due) + " still due" : " · Order received in full") : "";
        setNotice("inventory-notice", product.name + " · " + number.format(received) + " received" + progress + ".");
        const replacement = [...byId("product-rows").querySelectorAll("button")].find((button) => button.dataset.sku === deliverySku);
        (replacement ?? filterButtons.find((button) => button.dataset.filter === stockFilter) ?? byId("search")).focus();
      } catch (error) {
        setNotice("delivery-error", error.message);
      }
    });

    byId("undo-delivery").addEventListener("click", () => {
      const latest = timeline[0];
      if (!latest) return;
      const product = state.products.find((item) => item.sku === latest.sku);
      try {
        save(domain.undoLatestDelivery(state));
        setNotice("inventory-error");
        const order = latest.orderId && domain.orderRows(state).find((item) => item.id === latest.orderId);
        const due = order ? " · " + number.format(order.due) + " due on order" : "";
        setNotice("inventory-notice", "Delivery reversed · " + product.name + " is back to " + number.format(latest.before) + " on hand" + due + ".");
        if (!timeline.length) byId("search").focus();
      } catch (error) {
        setNotice("inventory-error", error.message);
      }
    });
  }

  function bindReorder() {
    byId("reorder-product").addEventListener("change", () => {
      updateReorderForm(true);
      setNotice("reorder-error");
    });
    byId("reorder-form").addEventListener("submit", (event) => {
      event.preventDefault();
      setNotice("reorder-error");
      const sku = byId("reorder-product").value;
      const product = state.products.find((item) => item.sku === sku);
      const units = Number(byId("reorder-units").value);
      try {
        save(domain.setReorder(state, sku, units));
        setNotice("reorder-notice", product.name + " · " + number.format(units) + " to buy.");
      } catch (error) {
        setNotice("reorder-error", error.message);
      }
    });
    byId("reorder-list").addEventListener("click", (event) => {
      const ordered = event.target.closest("button[data-order]")?.dataset.order;
      if (ordered) {
        setNotice("reorder-error");
        try {
          save(domain.markOrdered(state, ordered, crypto.randomUUID()));
          if (byId("reorder-product").value === ordered) updateReorderForm(true);
          setNotice("reorder-notice", "Order recorded. Use Receive when the shipment arrives.");
          byId("orders-title").focus();
        } catch (error) {
          setNotice("reorder-error", error.message);
        }
        return;
      }
      const sku = event.target.closest("button[data-remove]")?.dataset.remove;
      if (!sku) return;
      save({ ...state, reorders: (state.reorders ?? []).filter((line) => line.sku !== sku) });
      if (byId("reorder-product").value === sku) updateReorderForm(true);
      setNotice("reorder-error");
      setNotice("reorder-notice", "Product removed from the buy list.");
      byId("reorder-product").focus();
    });
    byId("reorder-export").addEventListener("click", () => download("peachtree-reorder-list.csv", domain.exportReorderCsv(state), "text/csv"));
  }

  function bindOutreach() {
    for (const id of ["draft-product", "draft-audience", "draft-tone"]) {
      byId(id).addEventListener("change", () => {
        stopPendingDraft();
        if (id === "draft-product") {
          renderDraftStock();
        }
        updateDraftButton();
      });
    }
    byId("draft-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      stopPendingDraft();
      const version = generation;
      const selection = draftSelection();
      let draft;
      try {
        const request = currentRequest();
        byId("generate-draft").dataset.busy = "true";
        updateDraftButton();
        if (serverAi) {
          const response = await fetch("api/draft", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(request),
            signal: AbortSignal.timeout(20000),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error);
          draft = result.draft;
        } else {
          draft = domain.sampleDraft(request);
        }
        if (version !== generation) return;
        draftFor = selection;
        byId("draft-source").textContent = serverAi ? "OpenAI draft" : "Offline sample draft";
        byId("draft-text").value = draft;
        byId("draft-output").hidden = false;
        rememberDraft();
        byId("draft-text").focus();
      } catch (error) {
        if (version === generation) setNotice("draft-error", error.message || "Drafting is temporarily unavailable.");
      } finally {
        if (version === generation) {
          byId("generate-draft").dataset.busy = "false";
          updateDraftButton();
        }
      }
    });
    byId("copy-draft").addEventListener("click", async () => {
      if (byId("copy-draft").disabled) return;
      try {
        await copy(byId("draft-text").value);
        setNotice("draft-feedback", "Draft copied.");
      } catch {
        byId("draft-text").select();
        setNotice("draft-feedback", "Draft selected. Use your keyboard’s copy command.");
      }
    });
    byId("copy-prompt").addEventListener("click", async () => {
      const prompt = domain.draftPrompt(currentRequest());
      try {
        await copy(prompt);
        setNotice("draft-feedback", "Prompt copied. Paste it into ChatGPT to write a new version.");
      } catch {
        download("chatgpt-restock-prompt.txt", prompt, "text/plain");
        setNotice("draft-feedback", "Prompt downloaded.");
      }
    });
    byId("draft-text").addEventListener("input", rememberDraft);
  }

  function bindWorkshop() {
    byId("download-audit").addEventListener("click", () => download("small-business-ai-audit.md", resources.audit, "text/markdown"));
    const auditFields = ["task", "before", "after", "runs", "review"];
    try {
      const stored = localStorage.getItem(auditKey);
      if (stored) {
        savedAudit = audit.compare(JSON.parse(stored));
        for (const field of auditFields) byId("audit-" + field).value = String(savedAudit[field]);
        setNotice("audit-result", audit.estimate(savedAudit.weekly));
        byId("audit-export").disabled = false;
      }
    } catch {
      // An absent or unreadable earlier comparison leaves the form empty.
    }
    byId("audit-form").addEventListener("input", () => {
      byId("audit-export").disabled = true;
      setNotice("audit-result");
      setNotice("audit-error");
    });
    byId("audit-form").addEventListener("submit", (event) => {
      event.preventDefault();
      setNotice("audit-error");
      try {
        const input = Object.fromEntries(auditFields.map((field) => [field, byId("audit-" + field).value]));
        savedAudit = audit.compare(input);
        let savedLocally = false;
        try {
          localStorage.setItem(auditKey, JSON.stringify(savedAudit));
          savedLocally = true;
        } catch {
          // The comparison can still be downloaded in private or restricted browsers.
        }
        setNotice("audit-result", audit.estimate(savedAudit.weekly) + (savedLocally ? " Saved in this browser." : " Download a copy to keep it."));
        byId("audit-export").disabled = false;
      } catch (error) {
        setNotice("audit-error", error.message);
      }
    });
    byId("audit-export").addEventListener("click", () => {
      if (savedAudit && !byId("audit-export").disabled) download("peachtree-ai-audit.md", audit.report(savedAudit), "text/markdown");
    });
    byId("download-workshop").addEventListener("click", () => download("workshop-guide.md", resources.workshop, "text/markdown"));
    if (window.location.hash === "#audit") byId("audit").open = true;
  }

  const bindPage = {
    inventory: bindInventory,
    reorder: bindReorder,
    outreach: bindOutreach,
    workshop: bindWorkshop,
  }[page];
  if (!bindPage) return;
  byId("local-file-note").hidden = window.location.protocol !== "file:";
  bindPage();
  loadStock();
  const previousDraft = page === "outreach" ? readDraft() : null;
  render(linkedSku || previousDraft?.sku);
  if (page === "outreach") restoreDraft(previousDraft);
  if (page === "reorder" && linkedSku && byId("reorder-product").value === linkedSku) byId("reorder-units").focus();
  if (page === "outreach" && linkedSku && byId("draft-product").value === linkedSku) byId("generate-draft").focus();
  if (page === "inventory" && linkedOrder) {
    const order = domain.orderRows(state).find((item) => item.id === linkedOrder && item.sku === linkedSku && item.due > 0);
    const product = state.products.find((item) => item.sku === linkedSku);
    if (order && product) openDelivery(product, order.id);
  }

  function refreshStock() {
    if (!loadStock()) return;
    if (page === "outreach") stopPendingDraft();
    render();
  }

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) refreshStock();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) refreshStock();
  });

  if (document.querySelector('meta[name="stockroom-local-server"]')) {
    fetch("api/config", { signal: AbortSignal.timeout(3000) })
      .then((response) => response.ok ? response.json() : {})
      .then((config) => {
        if (page === "inventory") byId("backup-controls").hidden = config.supabase !== true;
        if (page === "outreach") {
          serverAi = config.openai === true;
          updateDraftButton();
        }
      })
      .catch(() => {});
  }
})();
