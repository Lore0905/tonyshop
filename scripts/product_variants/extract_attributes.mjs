import path from 'node:path';
import { fileURLToPath } from 'node:url';

import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import * as cheerio from 'cheerio';

const dataDir = fileURLToPath(new URL('../../data/product_variants/', import.meta.url));
const dataPath = name => path.join(dataDir, name);

const BASE_URL = 'https://autofantasy.it';
const DELAY_MS = 2000;

const sleep = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

const { products } = JSON.parse(
    await fs.readFile(dataPath('autofantasy_products.json'), 'utf8')
);

const { combinations } = JSON.parse(
    await fs.readFile(dataPath('autofantasy_combinations.json'), 'utf8')
);

const productsMap = new Map(
    products.map(p => [String(p.id), p])
);

const attributes = {
    '35': { groupId: '2', group: 'Colore', value: 'Rosso' },
    '36': { groupId: '2', group: 'Colore', value: 'Verde' },
    '37': { groupId: '2', group: 'Colore', value: 'Blu' },
    '38': { groupId: '2', group: 'Colore', value: 'Arancione' }
};

try {
    const saved = JSON.parse(
        await fs.readFile(dataPath('autofantasy_attributes_map.json'), 'utf8')
    );

    Object.assign(attributes, saved);
} catch {}

const productAttributes = new Map();
const allAttributeIds = new Set();
const attempted = new Set();
const errors = [];

for (const combination of combinations) {
    const productId = String(combination.id_product);

    if (!productAttributes.has(productId)) {
        productAttributes.set(productId, new Set());
    }

    for (const option of
        combination.associations?.product_option_values ?? []) {

        const id = String(option.id);

        productAttributes.get(productId).add(id);
        allAttributeIds.add(id);
    }
}

await fs.mkdir(dataPath('html'), { recursive: true });

function missingAttributes() {
    return [...allAttributeIds].filter(id => !attributes[id]);
}

async function saveResults() {
    const missing = missingAttributes();

    const resolvedProducts = [...productAttributes.entries()]
        .filter(([_, ids]) =>
            [...ids].every(id => attributes[id])
        )
        .map(([id]) => ({
            id,
            reference: productsMap.get(id)?.reference
        }));

    await fs.writeFile(dataPath('autofantasy_attributes_map.json'),
        JSON.stringify(attributes, null, 2)
    );

    await fs.writeFile(dataPath('autofantasy_missing_attributes.json'),
        JSON.stringify(missing, null, 2)
    );

    await fs.writeFile(dataPath('autofantasy_errors.json'),
        JSON.stringify(errors, null, 2)
    );

    await fs.writeFile(dataPath('autofantasy_resolved_products.json'),
        JSON.stringify(resolvedProducts, null, 2)
    );
}

function registerAttribute(id, groupId, group, value, productId) {
    if (!id || !groupId || !group || !value) return;

    id = String(id);
    groupId = String(groupId);
    group = group.trim();
    value = value.trim();

    if (!group || !value) return;
    if (!productAttributes.get(productId)?.has(id)) return;

    if (!attributes[id]) {
        attributes[id] = {
            groupId,
            group,
            value,
            sourceProductId: productId
        };

        console.log(`  + ${id}: ${group} = ${value}`);

    } else if (
        attributes[id].value.toLowerCase() !== value.toLowerCase()
        || attributes[id].groupId !== groupId
    ) {
        errors.push({
            type: 'attribute_conflict',
            productId,
            attributeId: id,
            existing: attributes[id],
            found: { groupId, group, value }
        });

        console.warn(`  ! Conflitto attributo ${id}`);
    }
}

function extractAttributes(html, productId) {
    const $ = cheerio.load(html);

    // Dropdown
    $('select[name^="group["]').each((_, element) => {
        const select = $(element);

        const groupId =
            select.attr('data-product-attribute') ||
            select.attr('name')?.match(/\[(\d+)\]/)?.[1];

        const group =
            select.attr('aria-label') ||
            select.closest('.product-variants-item')
                .find('.control-label').first().text().trim();

        select.find('option').each((_, option) => {
            const item = $(option);

            registerAttribute(
                item.attr('value'),
                groupId,
                group,
                item.attr('title') || item.text(),
                productId
            );
        });
    });

    // Radio button e color swatch
    $('input[name^="group["]').each((_, element) => {
        const input = $(element);
        const label = input.closest('label');

        const groupId =
            input.attr('data-product-attribute') ||
            input.attr('name')?.match(/\[(\d+)\]/)?.[1];

        const group =
            input.closest('.product-variants-item')
                .find('.control-label').first().text().trim();

        const value =
            input.attr('title') ||
            label.attr('title') ||
            label.find('[title]').first().attr('title') ||
            label.find('.sr-only').first().text().trim() ||
            label.text().trim();

        registerAttribute(
            input.attr('value'),
            groupId,
            group,
            value,
            productId
        );
    });
}

console.log('========== AUTOFANTASY ==========');
console.log(`Prodotti: ${productAttributes.size}`);
console.log(`Combinazioni: ${combinations.length}`);
console.log(`Attributi distinti: ${allAttributeIds.size}`);
console.log(`Attributi mancanti: ${missingAttributes().length}`);

// Recupera prima gli HTML eventualmente già scaricati
for (const productId of productAttributes.keys()) {
    try {
        const html = await fs.readFile(dataPath(`html/${productId}.html`),
            'utf8'
        );

        extractAttributes(html, productId);
    } catch {}
}

await saveResults();

const browser = await chromium.launch({
    channel: 'chrome',
    headless: false
});

try {
    const context = await browser.newContext({
        locale: 'it-IT'
    });

    const page = await context.newPage();

    while (missingAttributes().length > 0) {

        const candidates = [...productAttributes.entries()]
            .filter(([id]) => !attempted.has(id))
            .map(([id, ids]) => ({
                id,
                score: [...ids]
                    .filter(a => !attributes[a]).length
            }))
            .filter(p => p.score > 0)
            .sort((a, b) => b.score - a.score);

        if (!candidates.length) break;

        const { id, score } = candidates[0];

        attempted.add(id);

        const product = productsMap.get(id);

        const url =
            `${BASE_URL}/index.php?controller=product&id_product=${id}`;

        console.log('\n-----------------------------------');
        console.log(`Pagina numero: ${attempted.size}`);
        console.log(`Prodotto: ${id}`);
        console.log(`SKU: ${product?.reference ?? ''}`);
        console.log(`Attributi da recuperare: ${score}`);
        console.log(`GET ${url}`);

        try {
            const response = await page.goto(url, {
                waitUntil: 'domcontentloaded',
                timeout: 60000
            });

            const status = response?.status();

            console.log(`HTTP: ${status}`);
            console.log(`URL finale: ${page.url()}`);

            if (status === 403 || status === 429) {
                errors.push({
                    productId: id,
                    url,
                    status,
                    error: 'Accesso limitato dal server'
                });

                console.warn('Accesso limitato. Interruzione.');
                break;
            }

            if (!response?.ok()) {
                throw new Error(`HTTP ${status}`);
            }

            await page.waitForSelector(
                'select[name^="group["], input[name^="group["]',
                {
                    state: 'attached',
                    timeout: 15000
                }
            );

            const html = await page.content();

            await fs.writeFile(dataPath(`html/${id}.html`), html);

            const before = missingAttributes().length;

            extractAttributes(html, id);

            const after = missingAttributes().length;

            console.log(`Nuovi attributi: ${before - after}`);
            console.log(`Attributi mancanti: ${after}`);

            const percentage = (
                (allAttributeIds.size - after) /
                allAttributeIds.size * 100
            ).toFixed(1);

            console.log(`Completamento: ${percentage}%`);

            if (before === after) {
                errors.push({
                    productId: id,
                    url,
                    error: 'Nessun nuovo attributo estratto'
                });
            }

        } catch (error) {
            console.error(`Errore: ${error.message}`);

            errors.push({
                productId: id,
                url,
                error: error.message
            });
        }

        await saveResults();
        await sleep(DELAY_MS);
    }

} finally {
    await saveResults();
    await browser.close();
}

const resolvedProducts = [...productAttributes.entries()]
    .filter(([_, ids]) =>
        [...ids].every(id => attributes[id])
    ).length;

console.log('\n========== RISULTATO ==========');
console.log(`Pagine visitate: ${attempted.size}`);
console.log(`Attributi totali: ${allAttributeIds.size}`);
console.log(`Attributi mancanti: ${missingAttributes().length}`);
console.log(`Prodotti decodificabili: ${resolvedProducts}`);
console.log(`Errori: ${errors.length}`);
console.log('File salvati correttamente.');