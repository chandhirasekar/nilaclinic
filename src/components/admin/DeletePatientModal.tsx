'use client';

import React from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { ButtonLoader } from '@/components/ui/ButtonLoader';

interface DeletePatientModalProps {
  isOpen: boolean;
  patientName: string;
  patientCode: string;
  isAdmin: boolean;
  isDeleting: boolean;
  errorMessage?: string;
  onClose: () => void;
  onConfirm: (purgeAll: boolean) => void;
}

/** Shared confirmation dialog supporting Admin full-cascade delete (including Paid invoices & clinical records). */
export default function DeletePatientModal({
  isOpen,
  patientName,
  patientCode,
  isAdmin,
  isDeleting,
  errorMessage,
  onClose,
  onConfirm,
}: DeletePatientModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in duration-200 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">Delete Patient Record</h3>
              <p className="text-xs text-slate-500 font-medium">
                {patientName} <span className="font-mono text-slate-700">({patientCode})</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg transition cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed">
          {isAdmin
            ? 'Choose whether to remove only the patient entry (preserves Completed consultations & Paid invoices) or permanently purge every record tied to this patient.'
            : 'This removes the patient entry and any active waiting queue item. Completed consultations and Paid invoices remain protected.'}
        </p>

        {isAdmin && (
          <div className="bg-rose-50/90 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 space-y-1">
            <p className="font-bold">Admin Full Delete removes all linked data:</p>
            <p>Patient Profile + All Invoices (including Paid) + All Visits / Prescriptions / Photos + All Appointments + All Packages.</p>
          </div>
        )}

        {errorMessage && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 rounded-xl text-xs font-medium">
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <ButtonLoader
            type="button"
            isLoading={isDeleting}
            loadingText="Deleting..."
            onClick={() => onConfirm(false)}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl transition cursor-pointer"
          >
            {isAdmin ? 'Entry Only' : 'Delete Entry'}
          </ButtonLoader>
          {isAdmin && (
            <ButtonLoader
              type="button"
              isLoading={isDeleting}
              loadingText="Purging..."
              onClick={() => onConfirm(true)}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-sm inline-flex items-center justify-center space-x-1.5 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete All (Incl. Invoices)</span>
            </ButtonLoader>
          )}
        </div>
      </div>
    </div>
  );
}

