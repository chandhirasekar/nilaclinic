import mongoose, { Schema, Document } from 'mongoose';
import { IBalancePayment } from '@/types';

export interface IBalancePaymentDocument extends Omit<IBalancePayment, '_id'>, Document {}

const BalanceAllocationSchema: Schema = new Schema({
  invoiceNo: { type: String, required: true },
  invoiceId: { type: String },
  amountSettled: { type: Number, required: true },
  previousBalance: { type: Number, required: true },
  newBalance: { type: Number, required: true },
}, { _id: false });

const BalancePaymentSchema: Schema = new Schema({
  receiptNo: { type: String, required: true, unique: true, index: true },
  storeId: { type: String, required: true, index: true },
  customerId: { type: String, index: true },
  customerName: { type: String, required: true },
  customerMobile: { type: String, required: true, index: true },
  amount: { type: Number, required: true },
  paymentMode: { type: String, required: true, default: 'Cash' },
  date: { type: String, required: true, index: true },
  paidAt: { type: String, required: true },
  collectedBy: { type: String, required: true },
  collectedByRole: { type: String, default: 'staff' },
  notes: { type: String, default: '' },
  allocations: { type: [BalanceAllocationSchema], default: [] },
  createdAt: { type: Date, default: Date.now },
});

BalancePaymentSchema.index({ storeId: 1, date: -1 });
BalancePaymentSchema.index({ customerId: 1, createdAt: -1 });

export default mongoose.models.BalancePayment ||
  mongoose.model<IBalancePaymentDocument>('BalancePayment', BalancePaymentSchema);

