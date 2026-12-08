# Peachtree Stockroom

A small business AI starter kit for a fictional Atlanta stationery shop. It turns an inventory CSV into a stock check, a delivery log, and an editable restock email. The audit and workshop guide help an owner repeat the workflow independently.

## Try it in two minutes

Extract or clone the project. On Windows, run **open-peachtree.cmd** with Node.js 22 or newer installed. It starts a local server and opens the demo. On any platform, `node server.mjs` starts the same server at `http://127.0.0.1:4187`.

Use the sidebar to open [Inventory](index.html), [Reorder list](reorder.html), [Restock email](restock-email.html), or [Workshop](workshop.html). Serve the pages together so deliveries and reorder plans follow you between them. To try the CSV import, use [sample-inventory.csv](samples/sample-inventory.csv).

1. The dashboard opens with eight sample products, four at or below their reorder points, and two out of stock. Use **Reload sample** to start over.
2. Click **Receive** on **Atlanta Grid Notebook** and enter **12** units. Check the projected stock status before saving. The stockout count falls to one, and the delivery history shows the move from zero to 12.
3. Under **Restock email**, check the stock change and choose **Back-in-stock subscribers**. Write the offline sample draft, edit it, and copy the text. **Copy ChatGPT prompt** gives you the stock fact and instructions to write a fresh draft in ChatGPT.

Inventory saves in this browser when browser storage is available. CSV import shows how many SKU records will be added, changed, or removed before replacing the list and clearing deliveries. Export CSV preserves current product quantities and reorder points. The delivery history lets you reverse the latest receipt. The shop, products, and customer groups are fictional, and messages stay as drafts.

Use **Plan** beside a low-stock item to carry it into the reorder list. Choose a quantity, update it against on-hand stock, and export the list for the next purchase. Inventory imports retain plans for SKUs still present in the file. **Reload sample** resets the list. Receiving an item updates the on-hand count beside its plan so you can review the quantity before placing an order.

## Follow an order from stockout to delivery

![Illustrated walkthrough of the Peachtree order, receipt, email, and CSV exception](docs/peachtree-walkthrough.gif)

1. Start from the sample inventory. Plan **12 Atlanta Grid Notebooks** and select **Mark ordered**.
2. In **Orders**, choose **Receive** and enter **8**. Confirm **8 on hand** and **4 units due**. Save, then choose **Go to draft** to write a back-in-stock email.
3. Import [the CSV with the notebook missing](samples/inventory-missing-notebook.csv). Review the warning. The order still shows **8 received, 4 due** and flags the missing SKU.
4. Import [the CSV with the notebook restored](samples/inventory-after-partial.csv). Use **Receive** against the order to record the last **4**. The order is now **Received**, and the SKU has **12 on hand**.

**Undo latest delivery** reverses both stock and the matched order receipt. CSV imports start a fresh inventory delivery log and retain order receipts. **Reload sample** offers a full reset for another run.

## Run a session

- Under **Workshop**, open **Small business AI audit** to record before-and-after timings, estimate weekly time saved or added, and download the comparison. The [blank worksheet](docs/small-business-ai-audit.md) works for an offline intake.
- [Workshop guide](docs/workshop-guide.md) for a 30-minute session with a teach-back exercise, sample file, and answer key.

## Run from source

Use Node.js 22 or newer. The project has no package dependencies.

```sh
node scripts/build-demo.mjs
node server.mjs
```

Open `http://127.0.0.1:4187`. The build command regenerates the four HTML pages, workshop downloads, and sample CSV. For a static portfolio deployment, serve the project root with all four HTML files and the `public/` folder. The local and static builds use browser storage and can write sample drafts offline.

### Optional local integrations

The loopback server can enable live drafting and a private inventory backup independently. Copy [.env.example](.env.example) to `.env`, fill only the settings you want, then run `node --env-file=.env server.mjs`. Keep keys in the server environment.

| Integration | Setup |
| --- | --- |
| OpenAI Responses API | Set `STOCKROOM_OPENAI_API_KEY` and `STOCKROOM_OPENAI_MODEL` to a model your personal project can access. The dashboard sends the selected product name, audience group, and tone for a single draft. The owner reviews the result before copying it. |
| Supabase backup | In a dedicated personal project, run [bootstrap.sql](supabase/bootstrap.sql) in the SQL Editor. Set `STOCKROOM_SUPABASE_URL` and `STOCKROOM_SUPABASE_SECRET_KEY` using a server secret key. **Back up to Supabase** saves one snapshot of the inventory, delivery history, reorder list, and orders. **Restore Supabase backup** can replace the current browser copy after confirmation. Each new backup replaces the prior snapshot. The workshop comparison saves separately in the browser. |

The local server binds to loopback for single-user use. Use the static build when sharing the public demo.

- [OpenAI Responses API reference](https://developers.openai.com/api/reference/resources/responses/methods/create)
- [Supabase API key guide](https://supabase.com/docs/guides/getting-started/api-keys)

## How it works

The dashboard calculates stock status from quantities and reorder points. A delivery from zero stock qualifies for a back-in-stock alert. An ordinary replenishment produces a stock update for shop subscribers. When draft settings change, the editor keeps the previous text and waits for a fresh draft before enabling copy. Browser storage gives each visitor an independent demo, and the optional Node server keeps cloud credentials out of the browser.
