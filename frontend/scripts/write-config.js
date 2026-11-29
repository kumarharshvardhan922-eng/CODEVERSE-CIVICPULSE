const fs = require('fs');
const path = require('path');

const apiBaseUrl = process.env.API_BASE_URL || 'http://localhost:4000/api/v1';
const targetPath = path.resolve(__dirname, '../config.js');
const content = `window.CIVICPULSE_CONFIG = {\n  API_BASE_URL: ${JSON.stringify(apiBaseUrl)}\n};\n`;

fs.writeFileSync(targetPath, content, 'utf8');
// eslint-disable-next-line no-console
console.log(`Wrote ${targetPath} with API_BASE_URL=${apiBaseUrl}`);
