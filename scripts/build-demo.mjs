import { readFile, writeFile } from "node:fs/promises";
import domain from "../public/inventory.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const write = (path, value) => writeFile(new URL(path, root), value, "utf8");
const pages = [
  { key: "inventory", file: "index.html", label: "Inventory", icon: "grid" },
  { key: "reorder", file: "reorder.html", label: "Reorder list", icon: "grid" },
  { key: "outreach", file: "restock-email.html", label: "Restock email", icon: "mail" },
  { key: "workshop", file: "workshop.html", label: "Workshop", icon: "book" },
];
const [layout, dialogs, audit, workshop] = await Promise.all([
  read("templates/layout.html"),
  read("templates/inventory-dialogs.html"),
  read("docs/small-business-ai-audit.md"),
  read("docs/workshop-guide.md"),
]);

const guide = workshop
  .replace("[the sample inventory](../samples/sample-inventory.csv)", "the sample inventory (available in Inventory)")
  .replace("[AI audit](small-business-ai-audit.md)", "AI audit (available in Workshop)");
const resources = "globalThis.StockroomResources = " + JSON.stringify({ audit, workshop: guide }).replaceAll("<", "\\u003c") + ";\n";
const walkthroughStock = domain.addDelivery({ products: domain.parseCsv(domain.SAMPLE_CSV), deliveries: [] }, "NB-101", 8).products;

await Promise.all([
  write("public/resources.js", resources),
  write("samples/sample-inventory.csv", domain.SAMPLE_CSV),
  write("samples/inventory-missing-notebook.csv", domain.exportCsv(walkthroughStock.filter((product) => product.sku !== "NB-101"))),
  write("samples/inventory-after-partial.csv", domain.exportCsv(walkthroughStock)),
  ...pages.map(async (page) => {
    const content = await read("templates/" + page.key + ".html");
    const navigation = pages.map((link) => {
      const current = page.key === link.key ? ' aria-current="page"' : "";
      return '        <a class="nav-link" href="' + link.file + '"' + current + '><span class="nav-icon '
        + link.icon + '-icon" aria-hidden="true"></span>' + link.label + "</a>";
    }).join("\n");
    const output = layout
      .replace("{{title}}", page.label)
      .replace("{{page}}", page.key)
      .replace("{{navigation}}", () => navigation)
      .replace("{{content}}", () => content.trimEnd().split("\n").map((line) => "        " + line).join("\n"))
      .replace("{{dialogs}}", () => page.key === "inventory" ? dialogs.trimEnd() : "");
    await write(page.file, output);
  }),
]);
