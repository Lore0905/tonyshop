const fs = require('fs');
const path = require('path');

const shopifyData = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../data/catalog/shopify_products.json'), "utf8"));
const vendorData = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../data/catalog/vendor_products.json'), "utf8"));

let data = [];

for (let ix = 0; ix < vendorData.length; ix++) {
    const el = vendorData[ix];

    const key = el['Riferimento'];

    if (!shopifyData[key]) continue;

    data.push(el);
}

  fs.writeFileSync(path.join(__dirname, 'decision_data.json'), Buffer.from(JSON.stringify(data)));





