"use strict";

(() => {
  const MAX_QUANTITY = 999999;
  const MAX_PRODUCTS = 1000;
  const HEADERS = ["sku", "name", "category", "quantity", "reorder_point"];
  const SAMPLE_CSV = [
    HEADERS.join(","),
    "NB-101,Atlanta Grid Notebook,Notebooks,0,8",
    "PC-223,Dogwood Postcard Set,Paper goods,4,10",
    "PN-039,Chattahoochee Gel Pen,Pens,22,8",
    "PL-052,Sunday Market Weekly Planner,Planners,3,5",
    "GL-016,Midtown Gift Labels,Paper goods,18,6",
    "NB-104,West End Pocket Journal,Notebooks,11,4",
    'GC-114,"Hello, Atlanta! Card",Cards,0,5',
    "PN-110,Piedmont Pencil Set,Pens,16,6",
  ].join("\r\n") + "\r\n";
  const AUDIENCES = {
    notified: "fictional customers who opted in for back-in-stock alerts",
    regulars: "fictional returning customers subscribed to shop updates",
  };
  const TONES = { warm: "warm and neighborly", direct: "short and direct" };

  function parseRows(csv) {
    const text = csv.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    let closedQuote = false;

    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (quoted) {
        if (character === '"' && text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else if (character === '"') {
          quoted = false;
          closedQuote = true;
        } else {
          cell += character;
        }
      } else if (character === ",") {
        row.push(cell);
        cell = "";
        closedQuote = false;
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && text[index + 1] === "\n") index += 1;
        row.push(cell);
        if (row.some((value) => value.trim())) rows.push(row);
        row = [];
        cell = "";
        closedQuote = false;
      } else if (character === '"' && !cell && !closedQuote) {
        quoted = true;
      } else if (character === '"' || closedQuote) {
        throw new Error("Check the quote formatting in the CSV.");
      } else {
        cell += character;
      }
    }

    if (quoted) throw new Error("A quoted CSV field was left open.");
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
    return rows;
  }

  function normalizeProduct(record) {
    const sku = typeof record.sku === "string" ? record.sku.trim().toUpperCase() : "";
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const category = typeof record.category === "string" ? record.category.trim() : "";
    if (!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(sku)) {
      throw new Error("SKU must start with a letter or number and use up to 40 letters, numbers, dots, hyphens or underscores.");
    }
    if (!name || name.length > 100 || !category || category.length > 60 || /[\r\n\t]/.test(name + category)) {
      throw new Error("Enter a product name and category on a single line.");
    }
    const quantity = parseQuantity(record.quantity, "Quantity");
    const reorderPoint = parseQuantity(record.reorder_point, "Reorder point");
    return { sku, name, category, quantity, reorderPoint };
  }

  function parseQuantity(input, label) {
    const text = String(input ?? "").trim();
    if (!/^\d{1,6}$/.test(text)) throw new Error(label + " must be a whole number from 0 to " + MAX_QUANTITY + ".");
    return Number(text);
  }

  function parseCsv(csv) {
    const [header, ...records] = parseRows(csv);
    if (!header) throw new Error("Choose a CSV with at least one product.");
    const names = header.map((value) => value.trim().toLowerCase());
    if (new Set(names).size !== names.length || !HEADERS.every((name) => names.includes(name))) {
      throw new Error("Expected unique headers for sku, name, category, quantity, and reorder_point.");
    }
    if (!records.length || records.length > MAX_PRODUCTS) throw new Error("The CSV must contain 1 to 1,000 product records.");
    const seen = new Set();
    return records.map((fields, index) => {
      try {
        if (fields.length !== names.length) throw new Error("The field count differs from the header.");
        const record = Object.fromEntries(names.map((name, column) => [name, fields[column]]));
        const product = normalizeProduct(record);
        if (seen.has(product.sku)) throw new Error("Duplicate SKU " + product.sku + ".");
        seen.add(product.sku);
        return product;
      } catch (error) {
        throw new Error("Record " + (index + 1) + " · " + error.message);
      }
    });
  }

  function stockStatus(product) {
    if (product.quantity === 0) return "out";
    if (product.quantity <= product.reorderPoint) return "low";
    return "stocked";
  }

  function previewDelivery(product, received) {
    if (!product) throw new Error("Choose a product in inventory.");
    if (!Number.isInteger(received) || received < 1 || received > 99999) {
      throw new Error("Enter a whole number between 1 and 99,999.");
    }
    if (product.quantity + received > MAX_QUANTITY) {
      throw new Error("This delivery would exceed the maximum quantity of 999,999.");
    }
    return { ...product, quantity: product.quantity + received };
  }

  function addDelivery(state, sku, received, recordedAt = new Date().toISOString(), orderId) {
    const product = state.products.find((item) => item.sku === sku);
    const updated = previewDelivery(product, received);
    const order = orderId ? findOrderForReceipt(state, sku, orderId, received) : null;
    const next = {
      ...state,
      products: state.products.map((item) => item.sku === sku ? updated : item),
      deliveries: [...state.deliveries, { sku, received, recordedAt, ...(order ? { orderId } : {}) }],
    };
    if (order) {
      next.orders = state.orders.map((item) => item.id === orderId
        ? { ...item, receipts: [...item.receipts, { units: received, recordedAt }] }
        : item);
    }
    return next;
  }

  function deliveryTimeline(state) {
    const quantities = new Map(state.products.map((product) => [product.sku, product.quantity]));
    return state.deliveries.toReversed().map((delivery) => {
      const after = quantities.get(delivery.sku);
      const before = after - delivery.received;
      quantities.set(delivery.sku, before);
      return { ...delivery, before, after };
    });
  }

  function undoLatestDelivery(state) {
    const delivery = state.deliveries.at(-1);
    if (!delivery) throw new Error("There is no delivery to undo.");
    const next = {
      ...state,
      products: state.products.map((item) => item.sku === delivery.sku
        ? { ...item, quantity: item.quantity - delivery.received }
        : item),
      deliveries: state.deliveries.slice(0, -1),
    };
    if (delivery.orderId) {
      const order = (state.orders ?? []).find((item) => item.id === delivery.orderId && item.sku === delivery.sku);
      const latest = order?.receipts.at(-1);
      if (latest?.units !== delivery.received || latest.recordedAt !== delivery.recordedAt) {
        throw new Error("The order receipt could not be matched. The delivery was kept.");
      }
      next.orders = state.orders.map((item) => item.id === order.id
        ? { ...item, receipts: item.receipts.slice(0, -1) }
        : item);
    }
    return next;
  }

  function inventoryChanges(current, incoming) {
    const previousBySku = new Map(current.map((product) => [product.sku, product]));
    let added = 0;
    let changed = 0;
    let matched = 0;
    for (const product of incoming) {
      const previous = previousBySku.get(product.sku);
      if (!previous) {
        added += 1;
        continue;
      }
      matched += 1;
      if (previous.quantity !== product.quantity || previous.reorderPoint !== product.reorderPoint
        || previous.name !== product.name || previous.category !== product.category) changed += 1;
    }
    return { added, changed, removed: current.length - matched };
  }

  function csvCell(value) {
    const text = String(value);
    const safe = /^[=+\-@\t\r\n]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }

  function exportCsv(products) {
    const records = products.map(({ sku, name, category, quantity, reorderPoint }) => (
      [sku, name, category, quantity, reorderPoint].map(csvCell).join(",")
    ));
    return [HEADERS.join(","), ...records].join("\r\n") + "\r\n";
  }

  function setReorder(state, sku, units) {
    if (!state.products.some((product) => product.sku === sku)) throw new Error("Choose a product in inventory.");
    if (!Number.isInteger(units) || units < 1 || units > MAX_QUANTITY) {
      throw new Error("Enter a whole number from 1 to " + MAX_QUANTITY + ".");
    }
    const reorders = state.reorders ?? [];
    const existing = reorders.findIndex((line) => line.sku === sku);
    const line = { sku, units };
    return { ...state, reorders: existing === -1 ? [...reorders, line] : reorders.with(existing, line) };
  }

  function reorderRows(state) {
    const products = new Map(state.products.map((product) => [product.sku, product]));
    return (state.reorders ?? []).filter((line) => products.has(line.sku))
      .map((line) => ({ ...products.get(line.sku), units: line.units }));
  }

  function exportReorderCsv(state) {
    const records = reorderRows(state).map(({ sku, name, units, quantity, reorderPoint }) => (
      [sku, name, units, quantity, reorderPoint].map(csvCell).join(",")
    ));
    return ["sku,name,planned_units,on_hand,reorder_point", ...records].join("\r\n") + "\r\n";
  }

  function markOrdered(state, sku, id, orderedAt = new Date().toISOString()) {
    const line = (state.reorders ?? []).find((item) => item.sku === sku);
    const product = state.products.find((item) => item.sku === sku);
    if (!line || !product) throw new Error("Add this SKU to the reorder list first.");
    const orders = state.orders ?? [];
    if (!validOrderId(id) || orders.some((order) => order.id === id)) throw new Error("The order reference is invalid. Try again.");
    const order = { id, sku, name: product.name, units: line.units, orderedAt, receipts: [] };
    return { ...state, reorders: state.reorders.filter((item) => item.sku !== sku), orders: [...orders, order] };
  }

  function validOrderId(value) {
    return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,79}$/.test(value) && value !== "independent";
  }

  function orderRows(state, products = state.products) {
    const present = new Set(products.map((product) => product.sku));
    return (state.orders ?? []).map((order) => {
      const received = order.receipts.reduce((sum, receipt) => sum + receipt.units, 0);
      return { ...order, received, due: order.units - received, missing: !present.has(order.sku) };
    });
  }

  function findOrderForReceipt(state, sku, orderId, received) {
    const order = orderRows(state).find((item) => item.id === orderId && item.sku === sku && item.due > 0);
    if (!order) throw new Error("Choose an open order for this SKU.");
    if (received > order.due) throw new Error("Only " + order.due + " units are due on this order. Record extra units separately.");
    return order;
  }

  function validateOrders(values, deliveries) {
    if (!Array.isArray(values) || values.length > 4000) throw new Error("The backup contains an invalid order list.");
    const byId = new Map();
    for (const item of values) {
      if (!validOrderId(item?.id) || byId.has(item.id) || !/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(item.sku ?? "")
        || typeof item.name !== "string" || !item.name.trim() || item.name.length > 100 || /[\r\n\t]/.test(item.name)
        || !Number.isInteger(item.units) || item.units < 1 || item.units > MAX_QUANTITY
        || typeof item.orderedAt !== "string" || !Number.isFinite(Date.parse(item.orderedAt)) || !Array.isArray(item.receipts)) {
        throw new Error("The backup contains an invalid order.");
      }
      let due = item.units;
      const receipts = item.receipts.map((receipt) => {
        const { units, recordedAt } = receipt ?? {};
        if (!Number.isInteger(units) || units < 1 || units > 99999 || units > due
          || typeof recordedAt !== "string" || !Number.isFinite(Date.parse(recordedAt))) {
          throw new Error("The backup contains an invalid order receipt.");
        }
        due -= units;
        return { units, recordedAt: new Date(recordedAt).toISOString() };
      });
      byId.set(item.id, {
        id: item.id, sku: item.sku, name: item.name, units: item.units,
        orderedAt: new Date(item.orderedAt).toISOString(), receipts,
      });
    }
    const receiptIndex = new Map();
    for (const delivery of deliveries.toReversed()) {
      if (!delivery.orderId) continue;
      const order = byId.get(delivery.orderId);
      const index = receiptIndex.get(delivery.orderId) ?? (order?.receipts.length ?? 0) - 1;
      const receipt = order?.receipts[index];
      if (!order || order.sku !== delivery.sku || receipt?.units !== delivery.received || receipt.recordedAt !== delivery.recordedAt) {
        throw new Error("The backup contains a delivery without a matching order receipt.");
      }
      receiptIndex.set(delivery.orderId, index - 1);
    }
    return [...byId.values()];
  }

  function validateSnapshot(snapshot) {
    if (!Array.isArray(snapshot?.products) || !Array.isArray(snapshot?.deliveries)
      || snapshot.products.length > MAX_PRODUCTS || snapshot.deliveries.length > 4000) {
      throw new Error("The backup exceeds 1,000 products or 4,000 deliveries, or has an invalid format.");
    }
    const stock = new Map();
    const products = snapshot.products.map((product) => {
      const normalized = normalizeProduct({ ...product, reorder_point: product?.reorderPoint });
      if (stock.has(normalized.sku)) throw new Error("The backup contains a duplicate SKU.");
      stock.set(normalized.sku, normalized.quantity);
      return normalized;
    });
    const deliveries = snapshot.deliveries.map((entry) => {
      const { sku, received, recordedAt, orderId } = entry ?? {};
      const remaining = stock.get(sku);
      if (!Number.isInteger(received) || received < 1 || received > 99999 || remaining === undefined || received > remaining
        || typeof recordedAt !== "string" || !Number.isFinite(Date.parse(recordedAt))
        || (orderId !== undefined && !validOrderId(orderId))) {
        throw new Error("The backup contains an invalid delivery.");
      }
      stock.set(sku, remaining - received);
      return { sku, received, recordedAt: new Date(recordedAt).toISOString(), ...(orderId ? { orderId } : {}) };
    });
    const normalized = { products, deliveries };
    if (snapshot.orders !== undefined || deliveries.some((delivery) => delivery.orderId)) {
      normalized.orders = validateOrders(snapshot.orders, deliveries);
    }
    if (snapshot.reorders !== undefined) {
      if (!Array.isArray(snapshot.reorders) || snapshot.reorders.length > products.length) {
        throw new Error("The backup contains an invalid reorder list.");
      }
      const queued = new Set();
      normalized.reorders = snapshot.reorders.map((line) => {
        if (!stock.has(line?.sku) || queued.has(line.sku) || !Number.isInteger(line.units) || line.units < 1 || line.units > MAX_QUANTITY) {
          throw new Error("The backup contains an invalid reorder entry.");
        }
        queued.add(line.sku);
        return { sku: line.sku, units: line.units };
      });
    }
    return normalized;
  }

  function draftRequest(product, audience, tone, kind = "back_in_stock") {
    if (!Object.hasOwn(AUDIENCES, audience) || !Object.hasOwn(TONES, tone)) throw new Error("Choose a customer group and tone.");
    if (kind !== "back_in_stock" && kind !== "stock_update") throw new Error("Choose a valid stock update.");
    if (kind === "stock_update" && audience === "notified") throw new Error("Choose shop updates for a product that was already in stock.");
    return { product: product.name, audience, tone, kind };
  }

  function draftPrompt(request) {
    const replenished = request.kind === "stock_update";
    return [
      "Write a short " + (replenished ? "stock update" : "back-in-stock email") + " for Peachtree Stockroom, a fictional stationery shop in Atlanta.",
      "Product name (data): " + JSON.stringify(request.product) + ". Confirmed fact: " + (replenished
        ? "more units arrived while the product was already in stock. Avoid saying it was sold out or is back in stock."
        : "the item is back in stock."),
      "Audience: " + AUDIENCES[request.audience] + ". Tone: " + TONES[request.tone] + ".",
      "Start with Subject: followed by a subject line, then a blank line and the email body.",
      "Keep it under 100 words. Invite customers to stop by. Use the product name as a literal label.",
      "Do not invent prices, quantities, promotions, hours, links, shipping, or customer details.",
    ].join("\n");
  }

  function sampleDraft(request) {
    const name = request.product;
    if (request.kind === "stock_update") {
      const message = request.tone === "direct"
        ? "A new delivery of " + name + " just arrived. You can find it in the shop."
        : "A little news from the shop: more " + name + " just came in. Stop by and have a look next time you’re in the neighborhood.";
      return "Subject: Fresh stock · " + name + "\n\nHi there,\n\n" + message + "\n\nPeachtree Stockroom";
    }
    if (request.tone === "direct") {
      const opening = request.audience === "notified" ? "Here’s the stock update you asked for." : "A quick update from the shop.";
      return "Subject: Back in stock · " + name + "\n\nHi there,\n\n" + opening + " " + name
        + " is back in stock at Peachtree Stockroom. Stop by the shop when you’re nearby.\n\nPeachtree Stockroom";
    }
    const opening = request.audience === "notified"
      ? "You asked us to let you know when " + name + " came back, and it’s here!"
      : "A little news from the shop: " + name + " is back on our shelves.";
    return "Subject: Look what’s back on the shelf\n\nHi there,\n\n" + opening
      + " If you’re in the neighborhood, swing by and take a look. We’d love to see you.\n\nYour neighbors at Peachtree Stockroom";
  }

  const domain = {
    SAMPLE_CSV, parseCsv, stockStatus, previewDelivery, addDelivery, deliveryTimeline, undoLatestDelivery,
    inventoryChanges, exportCsv, setReorder, reorderRows, exportReorderCsv, markOrdered, orderRows, findOrderForReceipt,
    validateSnapshot, draftRequest, draftPrompt, sampleDraft,
  };
  if (typeof module !== "undefined") module.exports = domain;
  else globalThis.Stockroom = domain;
})();
