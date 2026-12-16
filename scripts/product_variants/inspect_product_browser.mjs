import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const dataDir = fileURLToPath(new URL('../../data/debug/', import.meta.url));
const dataPath = name => path.join(dataDir, name);

const browser = await chromium.launch({
    channel: 'chrome',
    headless: false
});

try {
    const context = await browser.newContext({
        locale: 'it-IT'
    });

    const page = await context.newPage();

    const response = await page.goto(
        'https://autofantasy.it/index.php?controller=product&id_product=153',
        {
            waitUntil: 'domcontentloaded',
            timeout: 60000
        }
    );

    console.log('HTTP Status:', response?.status());
    console.log('URL finale:', page.url());
    console.log('Titolo:', await page.title());

    if (!response?.ok()) {
        throw new Error('Accesso non riuscito');
    }

    await page.waitForSelector(
        '.product-variants select, .product-variants input',
        { timeout: 15000 }
    );

    const html = await page.content();

    await fs.writeFile(dataPath('test_product.html'), html);

    const attributes = await page.evaluate(() => {
        return Array.from(
            document.querySelectorAll('select[name^="group["]')
        ).map(select => ({
            groupId: select.dataset.productAttribute,
            group: select.getAttribute('aria-label'),
            options: Array.from(select.options).map(option => ({
                id: option.value,
                value: option.textContent.trim()
            }))
        }));
    });

    console.log(JSON.stringify(attributes, null, 2));

    await fs.writeFile(dataPath('test_attributes.json'),
        JSON.stringify(attributes, null, 2)
    );

} catch (error) {
    console.error(error.message);
} finally {
    await browser.close();
}
