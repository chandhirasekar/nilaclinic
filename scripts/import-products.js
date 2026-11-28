const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

// Read URI from .env.local
const envFile = fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8');
const uriLine = envFile.split(/\r?\n/).find((l) => l.startsWith('MONGODB_URI='));
if (!uriLine) {
  console.error('MONGODB_URI not found in .env.local');
  process.exit(1);
}
const MONGODB_URI = uriLine.replace('MONGODB_URI=', '').trim();

function parseGstPercent(taxStr) {
  const s = String(taxStr || '').trim();
  if (!s) return 0;
  const match = s.match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : 0;
}

function cleanNumber(val, decimals = 2) {
  const n = Number(val);
  if (isNaN(n)) return 0;
  const rounded = Math.round(n * Math.pow(10, decimals)) / Math.pow(10, decimals);
  return Math.abs(rounded) < 0.005 ? 0 : rounded;
}

function parseCsvRows(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length <= 1) return [];
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const category = cols[0] || 'Consumables';
    const name = cols[1] || '';
    if (!name) continue;

    const sku = cols[2] || '';
    const volume = cleanNumber(cols[3], 2);
    const unit = cols[4] || 'pcs';
    const costPrice = cleanNumber(cols[5], 2);
    const sellingPrice = cleanNumber(cols[6], 2);
    const gstPercent = parseGstPercent(cols[7]);
    const stockQty = cleanNumber(cols[8], 2);
    const minLevel = cleanNumber(cols[9], 2);
    const internalUse = String(cols[10] || '').toLowerCase() === 'y';
    const hsnCode = cols[11] || '';

    rows.push({
      category,
      name,
      sku,
      volume,
      unit,
      costPrice,
      sellingPrice,
      gstPercent,
      stockQty,
      minLevel,
      internalUse,
      hsnCode,
    });
  }

  return rows;
}

async function main() {
  const csvPath = path.join(process.cwd(), 'scripts', 'products-sheet.csv');
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const rows = parseCsvRows(csvText);

  console.log(`Parsed ${rows.length} product rows from ${csvPath}`);
  if (rows.length === 0) {
    console.error('No rows found to import.');
    process.exit(1);
  }

  console.log('Connecting to MongoDB...');
  await mongoose.connect(MONGODB_URI);
  const db = mongoose.connection.db;
  console.log('✓ Connected to MongoDB:', db.databaseName);

  // Upsert into products collection
  const productOps = rows.map((r) => ({
    updateOne: {
      filter: { name: r.name, category: r.category },
      update: {
        $set: {
          name: r.name,
          category: r.category,
          sku: r.sku,
          volume: r.volume,
          unit: r.unit,
          costPrice: r.costPrice,
          price: r.sellingPrice,
          gstPercent: r.gstPercent,
          stockQuantity: r.stockQty,
          minLevel: r.minLevel,
          internalUse: r.internalUse,
          hsnCode: r.hsnCode,
          availableStores: ['ALL'],
          isActive: true,
        },
        $setOnInsert: {
          createdAt: new Date(),
        },
      },
      upsert: true,
    },
  }));

  const prodResult = await db.collection('products').bulkWrite(productOps, { ordered: false });
  console.log(
    `✓ Products synced -> inserted: ${prodResult.upsertedCount}, modified: ${prodResult.modifiedCount}, matched: ${prodResult.matchedCount}`
  );

  // Upsert into inventories collection
  const inventoryOps = rows.map((r) => ({
    updateOne: {
      filter: { name: r.name, category: r.category },
      update: {
        $set: {
          name: r.name,
          category: r.category,
          sku: r.sku,
          volume: r.volume,
          unit: r.unit,
          costPrice: r.costPrice,
          unitPrice: r.sellingPrice,
          gstPercent: r.gstPercent,
          stockQty: r.stockQty,
          minThreshold: r.minLevel,
          internalUse: r.internalUse,
          hsnCode: r.hsnCode,
          supplier: r.internalUse ? 'Clinic Internal Supply' : 'Clinic Retail Stock',
        },
      },
      upsert: true,
    },
  }));

  const invResult = await db.collection('inventories').bulkWrite(inventoryOps, { ordered: false });
  console.log(
    `✓ Inventories synced -> inserted: ${invResult.upsertedCount}, modified: ${invResult.modifiedCount}, matched: ${invResult.matchedCount}`
  );

  const totalProducts = await db.collection('products').countDocuments();
  const totalInventories = await db.collection('inventories').countDocuments();
  const catBreakdown = await db
    .collection('products')
    .aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }, { $sort: { count: -1 } }])
    .toArray();

  console.log('\n=== IMPORT SUMMARY ===');
  console.log('Total products in DB:', totalProducts);
  console.log('Total inventories in DB:', totalInventories);
  console.log('Categories:', catBreakdown);

  process.exit(0);
}

main().catch((err) => {
  console.error('Import failed:', err);
  process.exit(1);
});

