# TonyShop

Shopify catalog tools, inventory automation, and local AI applications.

## Project structure

| Path | Purpose |
| --- | --- |
| `apps/local_decision/` | Browser application for reviewing product decisions |
| `product_background_remover/` | Standalone image processing application |
| `shopify_collections_ai_studio/` | Standalone collection management application |
| `shopify_seo_ai_studio/` | Standalone product SEO application |
| `services/inventory_sync/` | Scheduled Autofantasy to Shopify inventory synchronization |
| `scripts/shopify/` | Shopify authentication and location utilities |
| `scripts/shopify_tags/` | Tag classification and publishing utilities |
| `scripts/shopify_visibility/` | Product visibility utilities |
| `scripts/shopify_seo/content/` | Original batch SEO generation and publishing scripts |
| `scripts/product_variants/` | Supplier attribute extraction, browser inspection, and variant import |
| `scripts/maintenance/` | Repository maintenance utilities |
| `lib/shopify_client.js` | Shared Shopify and supplier client |
| `lib/free_ai_api_v1/` | Reusable AI provider library |
| `data/catalog/` | Product exports and processing inputs |
| `data/product_variants/` | Supplier combinations, attributes, HTML captures, and migration reports |
| `data/shopify_seo/` | SEO prompts and product batches |
| `data/shopify_tags/` | Tag inputs and generated outputs |
| `data/shopify_visibility/` | Product visibility input |
| `data/debug/` | HTTP captures and browser inspection output |
| `docs/finance/` | Sales exports, receipts, invoices, and orders |
| `docs/strategy/` | Store growth notes |
| `docs/archive/` | Historical source snapshots and development notes |

The three standalone Python projects keep their existing locations because their local environments and image database contain absolute paths. Each retains its own dependencies, `data/`, configuration, and startup instructions in its README.

## Naming conventions

- Use English and lowercase `snake_case` for project files and directories: `get_locations.js`, `product_variants/`.
- Keep extensions and tool conventions: `README.md`, `package.json`, `package-lock.json`, `tailwind.config.js`, `.github/`, `.env`, and `index.test.js`.
- Use `YYYY_MM_DD` for dates in new filenames.
- Keep supplier IDs, dependency contents, and application-managed storage names unchanged. These may be identifiers used in databases or external services.
- Store scripts in `scripts/`, reusable code in `lib/`, exports in `data/`, and human documents in `docs/`.
- Resolve script input and output paths from the script location, so commands work from any working directory.

The old-to-new path list is available in [project_file_moves.json](docs/project_file_moves.json). Archived snapshots describe historical code and are not executable instructions.

## Inventory service

From the repository root:

```sh
npm install
npm run test:inventory
npm run sync:dry-run
```

`npm run sync` applies inventory changes. Configuration and workflow details are in [the service README](services/inventory_sync/README.md).

## Variant utilities

```sh
node scripts/product_variants/inspect_product_browser.mjs
node scripts/product_variants/extract_attributes.mjs
node scripts/product_variants/import_variants.mjs --local-check
```

The local check validates source data and writes a migration report without contacting Shopify. Other variant modes and the tag, visibility, and SEO publishing scripts can contact external services; use their existing command options deliberately.

## Local Python applications

Enter the selected application directory and follow its README. For example:

```sh
cd shopify_seo_ai_studio
.venv/bin/python run_server.py
```

Run the existing Python test suites inside each studio with `.venv/bin/python -m pytest`.

## File tree exports

```sh
python3 scripts/maintenance/export_file_tree.py shopify_seo_ai_studio
```

This exports paths only and skips secrets, dependencies, and runtime data.
