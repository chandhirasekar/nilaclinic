import mongoose, { Schema, Document } from 'mongoose';
import { IInventory } from '@/types';

export interface IInventoryDocument extends Omit<IInventory, '_id'>, Document {}

const InventorySchema: Schema = new Schema({
  name: { type: String, required: true },
  category: { type: String, default: 'Hair Care' },
  sku: { type: String, default: '' },
  volume: { type: Number, default: 0 },
  unit: { type: String, default: 'pcs' },
  costPrice: { type: Number, default: 0 },
  gstPercent: { type: Number, default: 0 },
  stockQty: { type: Number, required: true, default: 0 },
  minThreshold: { type: Number, default: 5 },
  unitPrice: { type: Number, required: true },
  internalUse: { type: Boolean, default: false },
  hsnCode: { type: String, default: '' },
  supplier: { type: String, default: 'L\'Oréal Professional' },
});

InventorySchema.index({ category: 1, name: 1 });
InventorySchema.index({ stockQty: 1 });

export default mongoose.models.Inventory || mongoose.model<IInventoryDocument>('Inventory', InventorySchema);
