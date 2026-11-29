import mongoose, { Schema, Document } from 'mongoose';
import { IVisit } from '@/types';

export interface IVisitDocument extends Omit<IVisit, '_id'>, Document {}

const VisitSchema: Schema = new Schema({
  visitId: { type: String, required: true, unique: true },
  consultationNumber: { type: Number, index: true },
  patientId: { type: String, required: true, index: true },
  patientName: { type: String, required: true },
  patientPhone: { type: String, required: true },
  storeId: { type: String, required: true, index: true },
  doctorId: { type: String, required: true, index: true },
  doctorName: { type: String, required: true },
  status: { type: String, enum: ['Waiting', 'In consultation', 'Done'], default: 'Waiting', index: true },
  caseNotes: { type: String },
  prescriptionText: { type: String },
  prescribedProducts: {
    type: [
      {
        productId: { type: String },
        productName: { type: String, required: true },
        dosage: { type: String },
        frequency: { type: String },
        duration: { type: String },
        instructions: { type: String },
        quantity: { type: Number, default: 1 },
      },
    ],
    default: [],
  },
  patientReview: { type: String, default: '' },
  prescriptionImage: { type: String },
  clinicalImages: {
    type: [
      {
        url: { type: String, required: true },
        uploadedAt: { type: String, required: true },
        label: { type: String },
      },
    ],
    default: [],
  },
  prescriptionHistory: {
    type: [
      {
        previousPrescriptionText: { type: String },
        previousCaseNotes: { type: String },
        previousPatientReview: { type: String },
        editedBy: { type: String },
        editedByRole: { type: String },
        editedAt: { type: String },
        changedFields: { type: [String], default: [] },
      },
    ],
    default: [],
  },
  lastEditedBy: { type: String },
  lastEditedAt: { type: String },
  isReadByDoctor: { type: Boolean, default: false },
  billId: { type: String },
  createdAt: { type: Date, default: Date.now },
  consultedAt: { type: Date },
});

// ESR Compound Indexes for Queue, Doctor workbench, POS Recent Activity, and Patient History
VisitSchema.index({ storeId: 1, status: 1, createdAt: -1 });
VisitSchema.index({ storeId: 1, status: 1, consultedAt: -1 });
VisitSchema.index({ doctorId: 1, status: 1, createdAt: -1 });
VisitSchema.index({ patientId: 1, createdAt: -1 });

export default mongoose.models.Visit || mongoose.model<IVisitDocument>('Visit', VisitSchema);

