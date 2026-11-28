import mongoose, { Schema, Document } from 'mongoose';
import { IProduct } from '@/types';

export interface IProductDocument extends Omit<IProduct, '_id'>, Document {}

const ProductSchema: Schema = new Schema({
  name: { type: String, required: true, trim: true },
  category: { type: String, required: true, trim: true },
  sku: { type: String, default: '' },
  volume: { type: Number, default: 0 },
  unit: { type: String, default: 'pcs' },
  costPrice: { type: Number, default: 0 },
  price: { type: Number, required: true },
  gstPercent: { type: Number, default: 18 },
  stockQuantity: { type: Number, default: 0 },
  minLevel: { type: Number, default: 0 },
  internalUse: { type: Boolean, default: false },
  hsnCode: { type: String, default: '' },
  availableStores: { type: [String], default: ['ALL'] },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.models.Product || mongoose.model<IProductDocument>('Product', ProductSchema);

