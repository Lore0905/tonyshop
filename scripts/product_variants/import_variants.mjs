

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const dataDir = fileURLToPath(new URL('../../data/product_variants/', import.meta.url));
const dataPath = name => path.join(dataDir, name);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({
    path: path.join(__dirname, '..', '..', '.env')
});
const args = process.argv.slice(2), apply = args.includes('--apply'), local = args.includes('--local-check');
const only = args.find(x => x.startsWith('--sku='))?.slice(6)?.toUpperCase();
function required(name) { const value = process.env[name]?.trim(); if (!value) throw Error(`Configurazione mancante: ${name}`); return value; }
const shop = local ? '' : required('SHOPIFY_SHOP_DOMAIN').replace(/^https?:\/\//, '').replace(/\/$/, '');
const version = '2026-07';
let token;
if (!local && !/^[a-z0-9-]+\.myshopify\.com$/i.test(shop)) throw Error('Dominio Shopify non valido: usare il dominio myshopify.com');
const selectedLocation = local ? null : required('DEFAULT_LOCATION_ID').replace(/^(?!gid:\/\/shopify\/Location\/)/, 'gid://shopify/Location/');
if (!local && !/^gid:\/\/shopify\/Location\/\d+$/.test(selectedLocation)) throw Error('DEFAULT_LOCATION_ID non valido');
async function authenticate() {
    const res = await fetch(`https://${shop}/admin/oauth/access_token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: required('SHOPIFY_CLIENT_ID'), client_secret: required('SHOPIFY_CLIENT_SECRET') }), signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw Error(`Autenticazione Shopify fallita: HTTP ${res.status}`);
    const data = await res.json(); if (!data.access_token) throw Error('Shopify non ha restituito un access token'); return data.access_token;
}
const read = async f => JSON.parse(await fs.readFile(dataPath(f), 'utf8'));
const { products } = await read('autofantasy_products.json');
const { combinations } = await read('autofantasy_combinations.json');
const attrs = await read('autofantasy_attributes_map.json');
const groups = new Map();
for (const c of combinations) { const k = String(c.id_product); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
const norm = s => String(s ?? '').trim().toUpperCase();
const counts = new Map(); for (const p of products) { const s = norm(p.reference); counts.set(s, (counts.get(s) || 0) + 1); }
const report = []; const stamp = new Date().toISOString().toLowerCase().replace(/[^a-z0-9]/g, '_');
const reportFile = dataPath(`migration_${stamp}.json`);
async function record(x) { report.push(x); await fs.writeFile(reportFile, JSON.stringify(report, null, 2)); console.log(x.sku, x.status, x.reason ?? ''); }
const pause = ms => new Promise(r => setTimeout(r, ms));
async function gql(query, variables = {}, write = false) {
    for (let i = 0; i < 5; i++) {
        let res; try { res = await fetch(`https://${shop}/admin/api/${version}/graphql.json`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(60000) }); } catch (e) { if (write) throw Error('Esito mutation incerto: verificare Shopify prima di ripetere: ' + e.message); if (i === 4) throw e; await pause(2000); continue; }
        if (res.status === 429 && !write) { await pause(2000 * (i + 1)); continue; }
        const body = await res.json(); if (!res.ok || body.errors?.length) { if (!write && body.errors?.every(e => e.extensions?.code === 'THROTTLED')) { await pause(2000); continue; } throw Error(`HTTP ${res.status}: ${JSON.stringify(body.errors ?? body)}`); }
        return body.data;
    } throw Error('Limite API');
}
function plan(p, cs) {
    const sku = String(p.reference ?? '').trim(); if (!sku || counts.get(norm(sku)) !== 1) throw Error('SKU sorgente assente o duplicato');
    const expected = (p.associations?.combinations ?? []).map(x => String(x.id)).sort(); if (JSON.stringify(expected) !== JSON.stringify(cs.map(c => String(c.id)).sort())) throw Error('Combinazioni non coerenti con catalogo');
    const opts = new Map(), seen = new Set(); let signature;
    const variants = cs.map(c => {
        const ids = (c.associations?.product_option_values ?? []).map(x => String(x.id)); if (!ids.length) throw Error('Combinazione senza attributi'); const values = new Map(); for (const id of ids) { const a = attrs[id]; if (!a?.groupId || !a.group || !a.value) throw Error('Attributo mancante ' + id); const g = String(a.groupId), name = g === '11' ? 'Set multiplo' : a.group.trim(), value = a.value.trim(); if (values.has(g)) throw Error('Gruppo ripetuto'); values.set(g, { name, value }); if (!opts.has(g)) opts.set(g, { name, values: new Set() }); opts.get(g).values.add(value); }
        const keys = [...values.keys()].sort(); const sig = keys.join(','); if (signature && sig !== signature) throw Error('Gruppi non uniformi'); signature = sig; const key = JSON.stringify(keys.map(k => norm(values.get(k).value))); if (seen.has(key)) throw Error('Combinazione duplicata'); seen.add(key); return { id: String(c.id), sku: `${sku}-${c.id}`, optionValues: keys.map(k => ({ optionName: values.get(k).name, name: values.get(k).value })), impact: Number(c.price), weightImpact: Number(c.weight), default: c.default_on === '1' };
    });
    const options = [...opts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, o], i) => ({ name: o.name, position: i + 1, values: [...o.values].map(name => ({ name })) })); if (options.length > 3 || new Set(options.map(o => norm(o.name))).size !== options.length) throw Error('Opzioni Shopify non valide'); return { sku, options, variants };
}
const query = `query($q:String!,$after:String){productVariants(first:100,query:$q,after:$after){pageInfo{hasNextPage endCursor} nodes{id sku product{id title hasOnlyDefaultVariant}}}}`;
async function find(sku) { let after = null, out = []; do { const d = (await gql(query, { q: `sku:${JSON.stringify(sku)}`, after })).productVariants; out.push(...d.nodes.filter(v => norm(v.sku) === norm(sku))); after = d.pageInfo.hasNextPage ? d.pageInfo.endCursor : null; } while (after); return out; }
const detail = `query($id:ID!){product(id:$id){id title hasOnlyDefaultVariant variants(first:100){pageInfo{hasNextPage} nodes{id sku price compareAtPrice taxable barcode inventoryPolicy selectedOptions{name value} metafield(namespace:"autofantasy",key:"combination_id"){value} inventoryItem{tracked requiresShipping unitCost{amount} measurement{weight{value unit}} inventoryLevels(first:100){pageInfo{hasNextPage} nodes{location{id} quantities(names:["available","committed"]){name quantity}}}}}}}}`;
const mutation = `mutation($id:ID!,$input:ProductSetInput!){productSet(identifier:{id:$id},input:$input){product{id} userErrors{field message}}}`;
const metaMutation = `mutation($m:[MetafieldsSetInput!]!){metafieldsSet(metafields:$m){metafields{id} userErrors{field message}}}`;
if (!local) token = await authenticate();
if (apply && local) throw Error('Modalità incompatibili');
if (!local) { const d = await gql('{shop{name myshopifyDomain}}'); console.log('Negozio:', d.shop.name, d.shop.myshopifyDomain); if (d.shop.myshopifyDomain !== shop) throw Error('Negozio errato'); }
for (const p of products) {
    const cs = groups.get(String(p.id)); if (!cs || String(p.id) === '153' || (only && norm(p.reference) !== only)) continue;
    const sku = p.reference; try {
        const pl = plan(p, cs); if (local) { await record({ sku, status: 'local-ok', plan: pl }); continue; }
        const matches = await find(pl.sku); let productId;
        if (matches.length === 1) productId = matches[0].product.id; else if (matches.length === 0) { const hits = await find(pl.variants[0].sku); if (hits.length === 1) productId = hits[0].product.id; else throw Error('SKU non trovato o ambiguo'); } else throw Error('SKU Shopify duplicato');
        const product = (await gql(detail, { id: productId })).product; const old = product.variants.nodes; if (product.variants.pageInfo.hasNextPage) throw Error('Troppe varianti esistenti');
        const already = old.length === pl.variants.length && pl.variants.every(v => old.some(o => o.sku === v.sku && o.metafield?.value === v.id && o.selectedOptions.length === v.optionValues.length && v.optionValues.every(x => o.selectedOptions.some(y => y.name === x.optionName && y.value === x.name)) && o.inventoryPolicy === 'DENY' && o.inventoryItem.tracked && o.inventoryItem.inventoryLevels.nodes.every(l => l.quantities.every(q => q.name !== 'available' || q.quantity === 0))));
        const pm = [{ ownerId: productId, namespace: 'autofantasy', key: 'product_id', type: 'number_integer', value: String(p.id) }, { ownerId: productId, namespace: 'autofantasy', key: 'supplier_reference', type: 'single_line_text_field', value: pl.sku }];
        if (already) { if (apply) { const r = await gql(metaMutation, { m: pm }, true); if (r.metafieldsSet.userErrors.length) throw Error(JSON.stringify(r.metafieldsSet.userErrors)); } await record({ sku, status: 'already-migrated', productId }); continue; }
        if (!product.hasOnlyDefaultVariant || old.length !== 1 || norm(old[0].sku) !== norm(pl.sku)) throw Error('Varianti preesistenti: revisione manuale');
        const base = old[0], inv = base.inventoryItem, levels = inv.inventoryLevels.nodes; if (inv.inventoryLevels.pageInfo.hasNextPage || !levels.some(l => l.location.id === selectedLocation) || levels.some(l => l.quantities.some(q => q.name === 'committed' && q.quantity !== 0))) throw Error('Sede DEFAULT_LOCATION_ID assente, sedi non verificabili o stock impegnato');
        if (pl.variants.some(v => !Number.isFinite(v.impact) || v.impact !== 0 || !Number.isFinite(v.weightImpact) || v.weightImpact !== 0)) throw Error('Differenze prezzo/peso sorgente: revisione manuale');
        for (const v of pl.variants) { if ((await find(v.sku)).length) throw Error('SKU variante già utilizzato: ' + v.sku); }
        const ordered = [...pl.variants].sort((a, b) => Number(b.default) - Number(a.default));
        const input = { productOptions: pl.options, variants: ordered.map((v, i) => ({ ...(i === 0 ? { id: base.id } : {}), sku: v.sku, price: base.price, compareAtPrice: base.compareAtPrice, taxable: base.taxable, optionValues: v.optionValues, inventoryPolicy: 'DENY', inventoryItem: { tracked: true, requiresShipping: inv.requiresShipping, ...(inv.unitCost ? { cost: inv.unitCost.amount } : {}), ...(inv.measurement?.weight ? { measurement: { weight: inv.measurement.weight } } : {}) }, inventoryQuantities: levels.map(l => ({ locationId: l.location.id, name: 'available', quantity: 0 })), metafields: [{ namespace: 'autofantasy', key: 'combination_id', type: 'number_integer', value: v.id }] })) };
        if (!apply) { await record({ sku, status: 'dry-run', productId, oldStock: levels, input }); continue; }
        const r = await gql(mutation, { id: productId, input }, true); if (r.productSet.userErrors.length) throw Error(JSON.stringify(r.productSet.userErrors));
        const updated = (await gql(detail, { id: productId })).product.variants.nodes; if (updated.length !== ordered.length || !ordered.every(v => updated.some(o => o.sku === v.sku && o.metafield?.value === v.id && o.inventoryPolicy === 'DENY' && o.inventoryItem.tracked && o.inventoryItem.inventoryLevels.nodes.every(l => l.quantities.every(q => q.name !== 'available' || q.quantity === 0))))) throw Error('Verifica post-mutation fallita: controllare prodotto');
        const m = await gql(metaMutation, { m: pm }, true); if (m.metafieldsSet.userErrors.length) throw Error('Varianti create, metafield prodotto non completati: ' + JSON.stringify(m.metafieldsSet.userErrors));
        await record({ sku, status: 'updated', productId, variants: updated.map(v => ({ id: v.id, sku: v.sku })) });
    } catch (e) { await record({ sku, status: 'skipped-or-error', reason: e.message }); if (/Esito mutation incerto|401|403/.test(e.message)) break; } finally { if (!local) await pause(300); }
}
console.log('Report:', reportFile, report.reduce((a, r) => (a[r.status] = (a[r.status] || 0) + 1, a), {}));