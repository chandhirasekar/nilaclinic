'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  Calendar,
  Pencil,
  Trash2,
  X,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Building2,
  Printer,
} from 'lucide-react';
import { useClinic } from '@/context/ClinicContext';
import { IInvoice, IQuickSaleItem, IBalancePayment, IClinicSettings } from '@/types';
import { calculateLineItem, round2 } from '@/lib/billingCalculations';
import { ButtonLoader } from '@/components/ui/ButtonLoader';
import ReceiptPrintView from '@/components/admin/ReceiptPrintView';

function getTodayYMD(): string {
  const d = new Date();
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatINR(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function SalesActivityPage() {
  const { user, selectedStore, stores } = useClinic();
  const isAdmin = user?.role === 'admin';

  const [fromDate, setFromDate] = useState<string>(getTodayYMD);
  const [toDate, setToDate] = useState<string>(getTodayYMD);
  const [sales, setSales] = useState<any[]>([]);
  const [totals, setTotals] = useState({
    count: 0,
    tax: 0,
    discount: 0,
    netTotal: 0,
    paidAmount: 0,
    balanceAmount: 0,
  });
  const [balanceSummary, setBalanceSummary] = useState<{
    totalOutstandingBalance: number;
    balanceCollectedInRange: number;
    owingClients: Array<{ customerId?: string; name: string; mobile: string; balance: number }>;
    balancePaymentsInRange: IBalancePayment[];
  }>({
    totalOutstandingBalance: 0,
    balanceCollectedInRange: 0,
    owingClients: [],
    balancePaymentsInRange: [],
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Admin Edit modal state
  const [editingSale, setEditingSale] = useState<IInvoice | null>(null);
  const [editItems, setEditItems] = useState<IQuickSaleItem[]>([]);
  const [editBillDiscountType, setEditBillDiscountType] = useState<'percent' | 'value'>('value');
  const [editBillDiscountValue, setEditBillDiscountValue] = useState<number>(0);
  const [editPaidAmount, setEditPaidAmount] = useState<number>(0);
  const [editRemarks, setEditRemarks] = useState<string>('');
  const [editReason, setEditReason] = useState<string>('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Admin Delete confirmation modal state
  const [deletingSale, setDeletingSale] = useState<IInvoice | null>(null);
  const [deleteReason, setDeleteReason] = useState<string>('');
  const [isDeleting, setIsDeleting] = useState(false);

  // Reprint Receipt state (Change 4)
  const [printingSale, setPrintingSale] = useState<IInvoice | null>(null);
  const [printFormat, setPrintFormat] = useState<'a4' | '80mm'>('a4');
  const [clinicSettings, setClinicSettings] = useState<IClinicSettings | null>(null);

  useEffect(() => {
    fetch('/api/masters/settings')
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) setClinicSettings(json.data);
      })
      .catch(() => {});
  }, []);

  const loadSales = useCallback(async () => {
    if (!fromDate || !toDate) return;
    if (fromDate > toDate) {
      setErrorMsg('From date cannot be after To date.');
      setSales([]);
      setLoading(false);
      return;
    }

    setErrorMsg('');
    setLoading(true);
    try {
      const params = new URLSearchParams({
        storeCode: selectedStore || 'ALL',
        fromDate,
        toDate,
      });
      const res = await fetch(`/api/sales-activity?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        setSales(json.data || []);
        setTotals(
          json.totals || {
            count: 0,
            tax: 0,
            discount: 0,
            netTotal: 0,
            paidAmount: 0,
            balanceAmount: 0,
          }
        );
        setBalanceSummary(
          json.balanceSummary || {
            totalOutstandingBalance: 0,
            balanceCollectedInRange: 0,
            owingClients: [],
            balancePaymentsInRange: [],
          }
        );
      } else {
        setErrorMsg(json.message || 'Failed to load sales activity.');
      }
    } catch {
      setErrorMsg('Network error loading sales activity.');
    } finally {
      setLoading(false);
    }
  }, [selectedStore, fromDate, toDate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSales();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadSales]);

  const branchLabel = (storeCode: string) => {
    const found = stores.find((s) => s.code.toUpperCase() === (storeCode || '').toUpperCase());
    return found ? found.name.replace('Nila Clinic - ', '') : storeCode;
  };

  const openEditModal = (sale: IInvoice) => {
    if (!isAdmin) return;
    setEditingSale(sale);
    setEditItems(
      (sale.items || []).map((it) => ({
        ...it,
        discountAmount:
          it.discountAmount !== undefined
            ? it.discountAmount
            : round2(((Number(it.quantity) || 0) * (Number(it.price) || 0) * (Number(it.discountPercent) || 0)) / 100),
      }))
    );
    setEditBillDiscountType(sale.billDiscountType || 'value');
    setEditBillDiscountValue(
      sale.billDiscountType === 'percent' ? Number(sale.billDiscountValue || 0) : Number(sale.discount || 0)
    );
    setEditPaidAmount(Number(sale.paidAmount ?? sale.payableAmount ?? sale.grandTotal ?? 0));
    setEditRemarks(sale.remarks || '');
    setEditReason('');
  };

  const updateEditRow = (idx: number, field: keyof IQuickSaleItem, value: any) => {
    const updated = [...editItems];
    const current = { ...updated[idx], [field]: value };
    if (field === 'discountPercent') current.discountInputMode = 'percent';
    if (field === 'discountAmount') current.discountInputMode = 'amount';

    if (field === 'quantity' && (value === '' || Number(value) === 0)) {
      current.quantity = 0;
      current.total = 0;
      updated[idx] = current;
      setEditItems(updated);
      return;
    }

    const calc = calculateLineItem(current, 100);
    current.quantity = calc.quantity;
    current.price = calc.price;
    if (field === 'discountAmount') {
      current.discountAmount = value === '' ? 0 : value;
      current.discountPercent = calc.discountPercent;
      current.total = calc.error ? round2(Math.max(0, calc.gross - Math.max(0, Number(value) || 0))) : calc.total;
    } else if (field === 'discountPercent') {
      current.discountPercent = value === '' ? 0 : value;
      current.discountAmount = calc.discountAmount;
      current.total = calc.total;
    } else {
      current.discountPercent = calc.discountPercent;
      current.discountAmount = calc.discountAmount;
      current.total = calc.total;
    }
    updated[idx] = current;
    setEditItems(updated);
  };

  const editRowErrors = editItems.map((it) => calculateLineItem(it, 100).error);
  const editSubtotal = round2(editItems.reduce((sum, it) => sum + (Number(it.total) || 0), 0));
  const editBillDiscount =
    editBillDiscountType === 'percent'
      ? round2((editSubtotal * Math.min(100, Math.max(0, editBillDiscountValue))) / 100)
      : round2(Math.min(editSubtotal, Math.max(0, editBillDiscountValue)));

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSale || !isAdmin || isSavingEdit) return;
    if (editItems.some((it) => (Number(it.quantity) || 0) < 1)) {
      alert('All line items must have a minimum quantity of 1.');
      return;
    }
    const firstErr = editRowErrors.find(Boolean);
    if (firstErr) {
      alert(firstErr);
      return;
    }

    const sanitizedEditItems = editItems.map((it) => ({
      ...it,
      quantity: Math.max(1, Number(it.quantity) || 1),
      price: Math.max(0, Number(it.price) || 0),
      discountPercent: Math.max(0, Number(it.discountPercent) || 0),
      discountAmount: Math.max(0, Number(it.discountAmount) || 0),
    }));

    setIsSavingEdit(true);
    try {
      const targetId = editingSale.invoiceNo || editingSale._id;
      const res = await fetch(`/api/sales-activity/${encodeURIComponent(String(targetId))}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: sanitizedEditItems,
          billDiscountType: editBillDiscountType,
          billDiscountValue: editBillDiscountValue,
          paidAmount: editPaidAmount,
          remarks: editRemarks,
          reason: editReason || 'Edited via Sales Activity',
        }),
      });
      const json = await res.json();
      if (json.success) {
        setStatusBanner({ ok: true, text: `Sale ${editingSale.invoiceNo} updated successfully.` });
        setEditingSale(null);
        await loadSales();
      } else {
        alert(json.message || 'Failed to update sale.');
      }
    } catch {
      alert('Failed to update sale.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSale || !isAdmin || isDeleting) return;
    setIsDeleting(true);
    try {
      const targetId = deletingSale.invoiceNo || deletingSale._id;
      const res = await fetch(`/api/sales-activity/${encodeURIComponent(String(targetId))}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: deleteReason.trim() || 'Deleted by Admin from Sales Activity',
        }),
      });
      const json = await res.json();
      if (json.success) {
        setStatusBanner({ ok: true, text: json.message || `Sale ${deletingSale.invoiceNo} deleted.` });
        setDeletingSale(null);
        setDeleteReason('');
        await loadSales();
      } else {
        alert(json.message || 'Failed to delete sale.');
      }
    } catch {
      alert('Failed to delete sale.');
    } finally {
      setIsDeleting(false);
    }
  };

  if (user?.role === 'doctor') {
    return (
      <div className="bg-amber-50 border border-amber-200 text-amber-800 p-6 rounded-2xl">
        <h3 className="font-bold text-sm">Doctor Access Restricted</h3>
        <p className="text-xs mt-1">Doctors cannot view clinic sales or billing activity.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header + Date Range Picker */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5">
            <Activity className="w-5 h-5 text-emerald-600" />
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Sales Activity</h1>
            <span className="text-xs font-mono font-bold bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-md">
              [{selectedStore}]
            </span>
          </div>
          <p className="text-sm text-slate-500 font-medium mt-1">
            Detailed daily sales register with line items, taxes, payments, and balances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700">
            <Calendar className="w-4 h-4 text-slate-500" />
            <span>From:</span>
            <input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="bg-transparent font-bold text-slate-900 outline-none"
            />
          </div>

          <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700">
            <Calendar className="w-4 h-4 text-slate-500" />
            <span>To:</span>
            <input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="bg-transparent font-bold text-slate-900 outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              const t = getTodayYMD();
              setFromDate(t);
              setToDate(t);
            }}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
          >
            Today
          </button>

          <button
            type="button"
            onClick={loadSales}
            disabled={loading}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {statusBanner && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-bold flex items-center justify-between ${
            statusBanner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>{statusBanner.text}</span>
          </div>
          <button onClick={() => setStatusBanner(null)} className="p-1 hover:opacity-70">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-sm font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Balance Payable Summary (Change 2: above the report) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-xs font-bold text-rose-700 uppercase tracking-wider">Total Outstanding Balance</div>
            <div className="text-xl font-black text-rose-900 mt-1">
              {formatINR(balanceSummary.totalOutstandingBalance)}
            </div>
            <div className="text-[11px] text-rose-700 mt-0.5">
              {balanceSummary.owingClients.length}{' '}
              {balanceSummary.owingClients.length === 1 ? 'client owes' : 'clients owe'} money
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
              Balance Collected ({fromDate === toDate ? fromDate : `${fromDate} – ${toDate}`})
            </div>
            <div className="text-xl font-black text-emerald-900 mt-1">
              {formatINR(balanceSummary.balanceCollectedInRange)}
            </div>
            <div className="text-[11px] text-emerald-700 mt-0.5">
              {balanceSummary.balancePaymentsInRange.length}{' '}
              {balanceSummary.balancePaymentsInRange.length === 1 ? 'collection' : 'collections'} in selected dates
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-600 uppercase tracking-wider">Clients Who Owe Money</div>
            {balanceSummary.owingClients.length === 0 ? (
              <div className="text-xs text-slate-400 mt-2">No clients have an unpaid balance.</div>
            ) : (
              <div className="mt-1.5 max-h-28 overflow-y-auto space-y-1 pr-1">
                {balanceSummary.owingClients.map((c, idx) => (
                  <div
                    key={`${c.customerId || c.mobile}-${idx}`}
                    className="flex items-center justify-between text-xs bg-white px-2.5 py-1 rounded-lg border border-slate-200"
                  >
                    <div className="truncate pr-2">
                      <span className="font-bold text-slate-900">{c.name}</span>
                      <span className="text-slate-500 ml-1.5 font-mono">{c.mobile}</span>
                    </div>
                    <span className="font-black text-rose-700 shrink-0">{formatINR(c.balance)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sales Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold">
              <tr>
                <th className="px-4 py-3">Invoice &amp; Date/Time</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3 min-w-[340px]">Line Items (Item / Staff / Qty / Price / Disc / Total)</th>
                <th className="px-3 py-3 text-right">GST</th>
                <th className="px-3 py-3 text-right">Net Total</th>
                <th className="px-3 py-3 text-right">Paid</th>
                <th className="px-3 py-3 text-right">Balance</th>
                <th className="px-3 py-3">Payment Mode</th>
                <th className="px-3 py-3">Branch</th>
                <th className="px-3 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                    Loading sales activity...
                  </td>
                </tr>
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                    No sales found for {fromDate === toDate ? fromDate : `${fromDate} to ${toDate}`}.
                  </td>
                </tr>
              ) : (
                sales.map((sale: any) => {
                  const timeStr = sale.createdAt
                    ? new Date(sale.createdAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '';
                  const modeDisplay =
                    sale.payments && sale.payments.length > 0
                      ? sale.payments.map((p: any) => `${p.mode} (${formatINR(p.amount)})`).join(', ')
                      : sale.paymentMethod || 'Cash';

                  return (
                    <tr key={sale._id || sale.invoiceNo} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-emerald-700">{sale.invoiceNo}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {sale.date} {timeStr ? `• ${timeStr}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-bold text-slate-900">{sale.customerName}</div>
                        <div className="text-[11px] text-slate-500">
                          {sale.customerMobile || sale.customerPhone || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          {(sale.items || []).map((it: any, idx: number) => {
                            const lineDisc =
                              it.discountAmount !== undefined && it.discountAmount !== null
                                ? Number(it.discountAmount)
                                : round2(((Number(it.quantity) || 0) * (Number(it.price) || 0) * (Number(it.discountPercent) || 0)) / 100);
                            return (
                              <div
                                key={idx}
                                className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100 text-[11px]"
                              >
                                <div className="font-semibold text-slate-800">
                                  <span className="uppercase text-[9px] px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700 mr-1.5 font-bold">
                                    {it.type || 'service'}
                                  </span>
                                  <span>{it.name}</span>
                                  {it.staffName && (
                                    <span className="text-slate-500 font-normal"> • {it.staffName}</span>
                                  )}
                                </div>
                                <div className="text-slate-600 font-mono whitespace-nowrap">
                                  {it.quantity} × ₹{Number(it.price || 0).toLocaleString('en-IN')}
                                  {lineDisc > 0 ? ` − ₹${lineDisc.toLocaleString('en-IN')}` : ''} ={' '}
                                  <strong className="text-slate-900">
                                    ₹{Number(it.total || 0).toLocaleString('en-IN')}
                                  </strong>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-medium text-slate-700">
                        {Number(sale.tax) > 0 ? formatINR(sale.tax) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-black text-slate-900">
                        {formatINR(sale.netTotal)}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-bold text-emerald-700">
                        {formatINR(sale.paidAmount)}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-bold">
                        <span className={sale.balanceAmount > 0 ? 'text-rose-700' : 'text-slate-500'}>
                          {formatINR(sale.balanceAmount)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-700 font-medium max-w-[160px]">{modeDisplay}</td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-slate-700">
                          <Building2 className="w-3 h-3 text-slate-400" />
                          <span>{branchLabel(sale.storeId)}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setPrintingSale(sale)}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-lg font-bold inline-flex items-center space-x-1 cursor-pointer"
                            title="Print receipt"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Print</span>
                          </button>
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(sale)}
                                className="px-2 py-1 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-lg font-bold inline-flex items-center space-x-1 cursor-pointer"
                                title="Edit sale"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingSale(sale)}
                                className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg font-bold inline-flex items-center space-x-1 cursor-pointer"
                                title="Delete sale"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {sales.length > 0 && (
              <tfoot className="bg-slate-900 text-white font-bold text-xs">
                <tr>
                  <td colSpan={3} className="px-4 py-3 uppercase tracking-wider">
                    Range Totals ({totals.count} {totals.count === 1 ? 'sale' : 'sales'})
                  </td>
                  <td className="px-3 py-3 text-right">{formatINR(totals.tax)}</td>
                  <td className="px-3 py-3 text-right font-black">{formatINR(totals.netTotal)}</td>
                  <td className="px-3 py-3 text-right text-emerald-300">{formatINR(totals.paidAmount)}</td>
                  <td className="px-3 py-3 text-right text-rose-300">{formatINR(totals.balanceAmount)}</td>
                  <td colSpan={3} className="px-3 py-3" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Balance Payments Received Entries (Change 2) */}
      {balanceSummary.balancePaymentsInRange.length > 0 && (
        <div className="bg-white rounded-2xl border border-emerald-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
            <h2 className="text-sm font-black text-emerald-950">
              Balance Payments Received ({balanceSummary.balancePaymentsInRange.length})
            </h2>
            <span className="text-xs font-bold text-emerald-800">
              Total Collected: {formatINR(balanceSummary.balanceCollectedInRange)}
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {balanceSummary.balancePaymentsInRange.map((bp) => {
              const displayDate = bp.paidAt
                ? new Date(bp.paidAt).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : bp.date;
              return (
                <div
                  key={bp._id || bp.receiptNo}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs hover:bg-emerald-50/40"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      Balance received {formatINR(bp.amount)} from {bp.customerName} on {bp.date}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Receipt: <span className="font-mono font-semibold text-slate-700">{bp.receiptNo}</span> • Mobile:{' '}
                      {bp.customerMobile || '-'} • Mode: <strong>{bp.paymentMode}</strong> • Collected by:{' '}
                      {bp.collectedBy} ({displayDate}) • Branch: {branchLabel(bp.storeId)}
                    </div>
                    {bp.allocations && bp.allocations.length > 0 && (
                      <div className="text-[11px] text-emerald-700 mt-0.5 font-medium">
                        Settled against:{' '}
                        {bp.allocations
                          .map((a) => `${a.invoiceNo} (${formatINR(a.amountSettled)}, bal left ${formatINR(a.newBalance)})`)
                          .join(', ')}
                      </div>
                    )}
                  </div>
                  <div className="font-black text-emerald-700 text-sm shrink-0">+{formatINR(bp.amount)}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Admin Edit Modal */}
      {isAdmin && editingSale && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 p-5 max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="font-black text-slate-900 text-base">Edit Sale — {editingSale.invoiceNo}</h3>
                <p className="text-xs text-slate-500">
                  {editingSale.customerName} ({editingSale.customerMobile || '-'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSale(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 py-4 space-y-4">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-bold">
                  <tr>
                    <th className="px-2.5 py-2">Item</th>
                    <th className="px-2.5 py-2 w-20 text-center">Qty</th>
                    <th className="px-2.5 py-2 w-24 text-right">Price</th>
                    <th className="px-2.5 py-2 w-20 text-center">Disc %</th>
                    <th className="px-2.5 py-2 w-24 text-center">Disc (₹)</th>
                    <th className="px-2.5 py-2 w-24 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {editItems.map((it, idx) => (
                    <tr key={idx}>
                      <td className="px-2.5 py-2 font-semibold text-slate-800">{it.name}</td>
                      <td className="px-2.5 py-2 text-center">
                        <input
                          type="number"
                          min={1}
                          placeholder="1"
                          value={it.quantity === 0 || it.quantity === undefined ? '' : it.quantity}
                          onChange={(e) =>
                            updateEditRow(
                              idx,
                              'quantity',
                              e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0)
                            )
                          }
                          className="w-16 text-center border border-slate-200 rounded-lg py-1 font-bold"
                        />
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          placeholder="0"
                          disabled={Boolean(it.isFromPackage)}
                          value={it.price === 0 || it.price === undefined ? '' : it.price}
                          onChange={(e) =>
                            updateEditRow(
                              idx,
                              'price',
                              e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          className="w-24 text-right border border-slate-200 rounded-lg py-1 px-2 font-bold"
                        />
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        <input
                          type="number"
                          step="any"
                          disabled={Boolean(it.isFromPackage)}
                          placeholder="0"
                          value={it.discountPercent === 0 || it.discountPercent === undefined ? '' : it.discountPercent}
                          onChange={(e) =>
                            updateEditRow(
                              idx,
                              'discountPercent',
                              e.target.value === '' ? '' : parseFloat(e.target.value)
                            )
                          }
                          className="w-16 text-center border border-slate-200 rounded-lg py-1 font-semibold"
                        />
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        <input
                          type="number"
                          step="any"
                          disabled={Boolean(it.isFromPackage)}
                          placeholder="0"
                          value={it.discountAmount === 0 || it.discountAmount === undefined ? '' : it.discountAmount}
                          onChange={(e) =>
                            updateEditRow(
                              idx,
                              'discountAmount',
                              e.target.value === '' ? '' : parseFloat(e.target.value)
                            )
                          }
                          className={`w-20 text-center border rounded-lg py-1 font-semibold ${
                            editRowErrors[idx] ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200'
                          }`}
                        />
                        {editRowErrors[idx] && (
                          <div className="text-[10px] text-rose-600 font-bold">{editRowErrors[idx]}</div>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-right font-bold">{formatINR(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bill Discount ({editBillDiscountType === 'percent' ? '%' : '₹'})</label>
                  <div className="flex space-x-1.5">
                    <select
                      value={editBillDiscountType}
                      onChange={(e) => setEditBillDiscountType(e.target.value as any)}
                      className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white font-semibold"
                    >
                      <option value="value">₹</option>
                      <option value="percent">%</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="0"
                      value={editBillDiscountValue === 0 ? '' : editBillDiscountValue}
                      onChange={(e) =>
                        setEditBillDiscountValue(
                          e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0)
                        )
                      }
                      className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount Paid (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="0"
                    value={editPaidAmount === 0 ? '' : editPaidAmount}
                    onChange={(e) =>
                      setEditPaidAmount(
                        e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0)
                      )
                    }
                    className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-bold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reason for Edit</label>
                  <input
                    type="text"
                    placeholder="e.g. Discount adjustment"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
                  />
                </div>
              </div>

              <div className="text-xs">
                <label className="block font-bold text-slate-700 mb-1">Remarks</label>
                <input
                  type="text"
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2"
                />
              </div>

              <div className="text-right text-xs font-bold text-slate-700">
                Subtotal: {formatINR(editSubtotal)} • Bill Discount: -{formatINR(editBillDiscount)}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 flex justify-end space-x-2.5">
              <button
                type="button"
                onClick={() => setEditingSale(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl"
              >
                Cancel
              </button>
              <ButtonLoader
                type="submit"
                isLoading={isSavingEdit}
                loadingText="Saving..."
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Save Changes
              </ButtonLoader>
            </div>
          </form>
        </div>
      )}

      {/* Admin Delete Confirmation Modal */}
      {isAdmin && deletingSale && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="p-2.5 bg-rose-100 text-rose-700 rounded-xl shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-base">Delete Sale {deletingSale.invoiceNo}?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  This will soft-delete the sale, keep an audit record, and reverse customer spend/package sittings
                  without deleting the customer or other sales.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Deletion Reason</label>
              <input
                type="text"
                placeholder="e.g. Duplicate entry / wrong bill"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end space-x-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDeletingSale(null);
                  setDeleteReason('');
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl"
              >
                Cancel
              </button>
              <ButtonLoader
                type="button"
                isLoading={isDeleting}
                loadingText="Deleting..."
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Confirm Delete
              </ButtonLoader>
            </div>
          </div>
        </div>
      )}
      {/* Reprint Modal (Change 4) */}
      {printingSale && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:p-0 print:bg-white">
          <div
            className={`bg-white w-full ${
              printFormat === 'a4' ? 'max-w-4xl' : 'max-w-sm'
            } rounded-2xl shadow-2xl p-6 relative my-auto max-h-[92vh] overflow-y-auto print:max-h-none print:overflow-visible print:shadow-none print:rounded-none print:p-0`}
          >
            <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100 print:hidden">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setPrintFormat('a4')}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    printFormat === 'a4' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  A4 Receipt
                </button>
                <button
                  type="button"
                  onClick={() => setPrintFormat('80mm')}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    printFormat === '80mm' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  80mm Thermal (Legacy)
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPrintingSale(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <ReceiptPrintView
              invoice={printingSale}
              store={stores.find((s) => s.code.toUpperCase() === (printingSale.storeId || '').toUpperCase()) || null}
              settings={clinicSettings}
              format={printFormat}
            />

            <div className="mt-6 flex items-center justify-between space-x-3 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-xl flex items-center justify-center space-x-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Receipt ({printFormat === 'a4' ? 'A4' : '80mm'})</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintingSale(null)}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-semibold text-xs rounded-xl hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
