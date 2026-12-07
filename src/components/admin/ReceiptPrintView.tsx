'use client';

import React from 'react';
import { IClinicSettings, IInvoice, IStore } from '@/types';
import { getInvoiceBalance, round2 } from '@/lib/billingCalculations';

interface ReceiptPrintViewProps {
  invoice: IInvoice;
  store?: IStore | null;
  settings?: IClinicSettings | null;
  format?: 'a4' | '80mm';
}

function fmtCurrency(val?: number): string {
  const num = Number(val || 0);
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtReceiptHeaderDate(dateStr?: string, createdAt?: string): string {
  const src = createdAt || dateStr;
  if (!src) return '-';
  const d = new Date(src);
  if (Number.isNaN(d.getTime())) return dateStr || '-';
  const day = d.toLocaleDateString('en-GB', { day: '2-digit' });
  const month = d.toLocaleDateString('en-GB', { month: 'short' });
  const year = d.getFullYear();
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  return `${day} ${month}, ${year} ${time}`;
}

function fmtPaymentDate(dateStr?: string, paidAt?: string, createdAt?: string): string {
  const src = paidAt || createdAt || dateStr;
  if (!src) return '-';
  const d = new Date(src);
  if (Number.isNaN(d.getTime())) return dateStr || '-';
  const day = d.toLocaleDateString('en-GB', { day: '2-digit' });
  const month = d.toLocaleDateString('en-GB', { month: 'short' });
  const year = d.getFullYear();
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  return `${day} ${month} ${year} ${hh}:${mm}`;
}

function fmtExpiryDate(ymd?: string): string {
  if (!ymd) return '';
  const d = new Date(`${ymd}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ymd;
  const day = d.toLocaleDateString('en-GB', { day: '2-digit' });
  const month = d.toLocaleDateString('en-GB', { month: 'short' });
  const year = d.getFullYear();
  return `${day} ${month}, ${year}`;
}

export default function ReceiptPrintView({
  invoice,
  store,
  settings,
  format = 'a4',
}: ReceiptPrintViewProps) {
  // Switchable legacy 80mm thermal template preserved as-is
  if (format === '80mm') {
    return (
      <div
        id="printable-receipt"
        data-print-format="80mm"
        className="text-center space-y-3 font-mono text-xs text-slate-800"
      >
        <div className="border-b border-dashed border-slate-300 pb-3">
          <h2 className="text-base font-bold uppercase tracking-widest text-slate-900">
            {settings?.clinicName || 'NILA CLINIC'}
          </h2>
          <p className="text-[10px] text-slate-600 font-bold">{store?.name || 'Skin & Hair Care Center'}</p>
          <p className="text-[10px] text-slate-500">{store?.address || settings?.address || 'Tamil Nadu'}</p>
          <p className="text-[10px] text-slate-500">
            GSTIN: {store?.gstin || settings?.gstin || ''} • Tel: {store?.phone || settings?.phone || ''}
          </p>
          <div className="mt-2 text-[11px] font-bold text-emerald-700 bg-emerald-50 py-1 rounded">
            INVOICE: {invoice.invoiceNo}
          </div>
        </div>

        <div className="text-left space-y-1 text-[11px]">
          <p><strong>Patient:</strong> {invoice.customerName}</p>
          <p><strong>Mobile:</strong> {invoice.customerMobile || invoice.customerPhone || '-'}</p>
          <p>
            <strong>Date:</strong> {invoice.date}{' '}
            {invoice.createdAt ? `(${new Date(invoice.createdAt).toLocaleTimeString()})` : ''}
          </p>
          <p><strong>Billed By:</strong> {invoice.staffName}</p>
        </div>

        <table className="w-full text-left text-[11px] border-t border-b border-dashed border-slate-300 py-2">
          <thead>
            <tr className="font-bold border-b border-slate-200">
              <th className="py-1">Item</th>
              <th className="py-1 text-center">Qty</th>
              <th className="py-1 text-right">Price</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(invoice.items || []).map((it, idx) => (
              <tr key={idx}>
                <td className="py-1 pr-1">
                  <div>{it.name}</div>
                  {it.staffName && <span className="text-[9px] text-slate-400">By: {it.staffName}</span>}
                </td>
                <td className="py-1 text-center">{it.quantity}</td>
                <td className="py-1 text-right">₹{it.total}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="text-right space-y-1 text-[11px]">
          <p>Subtotal: ₹{invoice.subtotal}</p>
          {invoice.discount > 0 && <p className="text-emerald-600">Discount: -₹{invoice.discount}</p>}
          {invoice.tax > 0 && (
            <p>
              GST{invoice.gstRate ? ` (${invoice.gstRate}%)` : ''}: ₹{invoice.tax}
            </p>
          )}
          {invoice.tipAmount ? <p className="text-indigo-600">Tip: +₹{invoice.tipAmount}</p> : null}
          <p className="text-sm font-bold text-slate-900 pt-1 border-t border-slate-300">
            Total Paid: ₹{invoice.paidAmount ?? invoice.payableAmount ?? invoice.grandTotal}
          </p>
          {getInvoiceBalance(invoice) > 0 && (
            <p className="text-rose-600 font-bold">Outstanding: ₹{getInvoiceBalance(invoice)}</p>
          )}
          <div className="pt-1 text-[10px] text-slate-500">
            {invoice.payments?.map((p, i) => (
              <p key={i}>
                {p.mode}: ₹{p.amount}
              </p>
            ))}
            {invoice.changeAmount ? (
              <p className="font-bold text-slate-700">Cash Change: ₹{invoice.changeAmount}</p>
            ) : null}
          </div>
        </div>

        <div className="border-t border-dashed border-slate-300 pt-3 text-[10px] text-slate-500">
          <p>{settings?.billFooter || 'Thank you for choosing Nila Clinic!'}</p>
        </div>
      </div>
    );
  }

  // New A4 Reference Print Format (matching attached Receipt PDF, with Nila Clinic logo & branding)
  const items = invoice.items || [];
  const grossTotal = round2(
    items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.price) || 0), 0)
  );
  const lineDiscountSum = round2(
    items.reduce((sum, it) => {
      const dAmt =
        it.discountAmount !== undefined && it.discountAmount !== null
          ? Number(it.discountAmount)
          : ((Number(it.quantity) || 0) * (Number(it.price) || 0) * (Number(it.discountPercent) || 0)) / 100;
      return sum + Math.max(0, dAmt);
    }, 0)
  );
  const totalDiscount = round2(lineDiscountSum + (Number(invoice.discount) || 0));
  const netAmount = round2(
    invoice.taxableAmount !== undefined && invoice.taxableAmount !== null && invoice.gstEnabled
      ? Number(invoice.taxableAmount)
      : Math.max(0, grossTotal - totalDiscount)
  );
  const totalTax = round2(Number(invoice.tax) || 0);
  const grandTotal = round2(Number(invoice.payableAmount ?? invoice.grandTotal ?? netAmount + totalTax));
  const amountPaid = round2(
    invoice.paidAmount !== undefined && invoice.paidAmount !== null
      ? Number(invoice.paidAmount)
      : invoice.status === 'Paid'
        ? grandTotal
        : 0
  );
  const outstanding = getInvoiceBalance(invoice);
  const gstin = store?.gstin || settings?.gstin || '';
  const clinicAddress = store?.address || settings?.address || '';
  const primaryPaymentLabel =
    invoice.payments && invoice.payments.length > 0
      ? invoice.payments.map((p) => p.mode).join('/')
      : invoice.paymentMethod && invoice.paymentMethod !== 'Unpaid'
        ? invoice.paymentMethod
        : '';

  const paymentRows =
    invoice.payments && invoice.payments.length > 0
      ? invoice.payments
      : amountPaid > 0
        ? [{ mode: invoice.paymentMethod || 'Cash', amount: amountPaid }]
        : [];

  return (
    <div
      id="printable-receipt"
      data-print-format="a4"
      className="bg-white text-slate-900 font-sans text-[11px] leading-snug w-full max-w-[780px] mx-auto p-2 sm:p-4 print:p-0 print:max-w-none"
    >
      {/* Top Row: Nila Clinic Logo + RECEIPTS title */}
      <div className="flex items-start justify-between mb-6">
        <div className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={settings?.logoUrl || '/logo.png'}
            alt="Nila Clinic Logo"
            className="h-14 w-auto object-contain"
          />
        </div>
        <div className="text-right">
          <h1 className="text-2xl font-normal tracking-wide text-slate-900 uppercase">RECEIPTS</h1>
        </div>
      </div>

      {/* Second Row: RECEIPTS TO (left) + Clinic & Cashier Details (right) */}
      <div className="flex flex-col sm:flex-row print:flex-row justify-between items-start gap-4 mb-5">
        <div className="border-l-4 border-blue-600 pl-3 py-0.5 space-y-0.5">
          <div className="text-[10px] uppercase tracking-wide text-slate-700">RECEIPTS TO</div>
          <div className="font-bold text-xs text-slate-950 uppercase">{invoice.customerName || 'WALK-IN CLIENT'}</div>
          <div className="text-[11px] text-slate-800">{invoice.customerMobile || invoice.customerPhone || '-'}</div>
        </div>

        <div className="text-right space-y-0.5 text-[11px] text-slate-800 ml-auto">
          <div className="font-bold text-xs text-slate-950 uppercase">NILA CLINIC</div>
          <div className="font-bold text-slate-900">Nila Clinic Skin &amp; Hair Care</div>
          {clinicAddress && <div className="max-w-[320px] ml-auto whitespace-pre-line">{clinicAddress}</div>}
          {gstin && <div>GST: {gstin}</div>}
          <div>Cashier : {invoice.staffName || 'Branch Login'}</div>
        </div>
      </div>

      {/* Receipt No & Date Box */}
      <div className="flex justify-end mb-4">
        <table className="border-collapse border border-slate-700 text-center">
          <tbody>
            <tr>
              <td className="border border-slate-700 px-4 py-2 align-top">
                <div className="text-[10px] font-bold uppercase text-slate-800">#RECEIPTS NO.</div>
                <div className="text-xs font-bold text-slate-950 mt-0.5">{invoice.invoiceNo}</div>
              </td>
              <td className="border border-slate-700 px-4 py-2 align-top">
                <div className="text-[10px] font-bold uppercase text-slate-800">#RECEIPTS DATE:</div>
                <div className="text-xs font-bold text-slate-950 mt-0.5">
                  {fmtReceiptHeaderDate(invoice.date, invoice.createdAt)}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Main 8-Column Items Table */}
      <table className="w-full border-collapse border border-slate-700 text-[11px] mb-4">
        <thead>
          <tr className="border-b border-slate-700 bg-white text-[10px] font-bold uppercase text-slate-900">
            <th className="py-2 px-2 text-left">ITEM</th>
            <th className="py-2 px-2 text-left">STAFF</th>
            <th className="py-2 px-2 text-left">DURATION</th>
            <th className="py-2 px-2 text-right">PRICE</th>
            <th className="py-2 px-2 text-center">QTY</th>
            <th className="py-2 px-2 text-right">DISCOUNT</th>
            <th className="py-2 px-2 text-right">TAX</th>
            <th className="py-2 px-2 text-right">TOTAL</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-300">
          {items.map((it, idx) => {
            const lineDisc =
              it.discountAmount !== undefined && it.discountAmount !== null
                ? Number(it.discountAmount)
                : round2(((Number(it.quantity) || 0) * (Number(it.price) || 0) * (Number(it.discountPercent) || 0)) / 100);
            const lineTax = Number(it.taxAmount || 0);
            const lineTaxRate = Number(it.taxRate ?? invoice.gstRate ?? 0);
            const lineTotal = round2((Number(it.total) || 0) + lineTax);

            return (
              <tr key={idx} className="align-middle">
                <td className="py-2.5 px-2 text-left max-w-[210px] break-words">
                  <div className="font-bold text-slate-950">{it.name}</div>
                  {it.type === 'package' && (
                    <div className="text-[10px] font-bold text-slate-800">
                      (Package)
                      {it.validityExpiryDate ? (
                        <div className="font-normal text-slate-700">
                          Expires On {fmtExpiryDate(it.validityExpiryDate)}
                        </div>
                      ) : null}
                    </div>
                  )}
                </td>
                <td className="py-2.5 px-2 text-left uppercase text-slate-800">{it.staffName || '-'}</td>
                <td className="py-2.5 px-2 text-left text-slate-800 whitespace-nowrap">{it.duration || '-'}</td>
                <td className="py-2.5 px-2 text-right whitespace-nowrap">₹ {fmtCurrency(it.price)}</td>
                <td className="py-2.5 px-2 text-center">{it.quantity}</td>
                <td className="py-2.5 px-2 text-right whitespace-nowrap">₹ {fmtCurrency(lineDisc)}</td>
                <td className="py-2.5 px-2 text-right whitespace-nowrap">
                  {lineTax > 0 ? `₹ ${fmtCurrency(lineTax)} (${lineTaxRate}%)` : '₹ 0.00 (-)'}
                </td>
                <td className="py-2.5 px-2 text-right font-medium whitespace-nowrap">₹ {fmtCurrency(lineTotal)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Summary Block (Right-Aligned) */}
      <div className="flex justify-end mb-6">
        <div className="w-72 text-[11px] space-y-1">
          <div className="flex justify-between">
            <span>Total</span>
            <span>₹ {fmtCurrency(grossTotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>Total Discount:</span>
            <span>- ₹ {fmtCurrency(totalDiscount)}</span>
          </div>

          <div className="border-t border-slate-300 pt-1 space-y-1">
            <div className="flex justify-between font-bold text-slate-950">
              <span>Net Amount :</span>
              <span>₹ {fmtCurrency(netAmount)}</span>
            </div>

            {(invoice.gstEnabled || totalTax > 0) && (
              <>
                {invoice.gstMode === 'IGST' ? (
                  <div className="flex justify-between">
                    <span>IGST ({invoice.igstRate ?? invoice.gstRate ?? 0}%)</span>
                    <span>₹ {fmtCurrency(invoice.igstAmount ?? totalTax)}</span>
                  </div>
                ) : (invoice.cgstAmount || 0) > 0 || (invoice.sgstAmount || 0) > 0 ? (
                  <>
                    <div className="flex justify-between">
                      <span>CGST ({invoice.cgstRate ?? 0}%)</span>
                      <span>₹ {fmtCurrency(invoice.cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST ({invoice.sgstRate ?? 0}%)</span>
                      <span>₹ {fmtCurrency(invoice.sgstAmount)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span>GST{invoice.gstRate ? ` (${invoice.gstRate}%)` : ''}</span>
                    <span>₹ {fmtCurrency(totalTax)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span />
                  <span>₹ {fmtCurrency(round2(netAmount + totalTax))}</span>
                </div>
              </>
            )}

            {invoice.tipAmount ? (
              <div className="flex justify-between">
                <span>Tip</span>
                <span>+ ₹ {fmtCurrency(invoice.tipAmount)}</span>
              </div>
            ) : null}
          </div>

          <div className="border-t border-slate-300 pt-1 space-y-1">
            <div className="flex justify-between font-bold text-slate-950">
              <span>{primaryPaymentLabel ? `${primaryPaymentLabel}()Grand Total:` : 'Grand Total:'}</span>
              <span>₹ {fmtCurrency(grandTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Amount Paid:</span>
              <span>₹ {fmtCurrency(amountPaid)}</span>
            </div>
            <div className="flex justify-between">
              <span>Outstanding :</span>
              <span>₹ {fmtCurrency(outstanding)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* PAYMENT BY MODE Table */}
      <div className="mb-14">
        <div className="text-[11px] font-bold uppercase text-slate-900 mb-2">PAYMENT BY MODE</div>
        <table className="w-full border-collapse border border-slate-700 text-[11px]">
          <thead>
            <tr className="border-b border-slate-700 text-[10px] font-bold uppercase text-slate-900">
              <th className="py-2 px-3 text-left w-1/2">PAYMENT MODE</th>
              <th className="py-2 px-3 text-right">AMOUNT</th>
              <th className="py-2 px-3 text-left pl-6">DATE</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {paymentRows.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-2.5 px-3 text-slate-500">
                  No payment recorded yet
                </td>
              </tr>
            ) : (
              paymentRows.map((p, idx) => (
                <tr key={idx}>
                  <td className="py-2.5 px-3">{p.mode}</td>
                  <td className="py-2.5 px-3 text-right">₹ {fmtCurrency(p.amount)}</td>
                  <td className="py-2.5 px-3 pl-6">
                    {fmtPaymentDate(invoice.date, invoice.paidAt, invoice.createdAt)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Signature Row */}
      <div className="flex justify-between items-center text-[11px] font-bold uppercase text-slate-950 pt-6 mb-12">
        <div>CUSTOMER&apos;S SIGNATURE</div>
        <div>AUTHORISED SIGNATORY</div>
      </div>

      {/* Footer */}
      <div className="text-center space-y-1 pt-2">
        <div className="text-xs font-bold text-slate-950">Thank you! Come again!</div>
        <div className="text-[10px] text-slate-700">
          All charges are non-refundable, goods once sold can&apos;t be returned or refunded.
        </div>
      </div>
    </div>
  );
}
