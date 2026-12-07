export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes unpaid balance for a sale.
 * Legacy Paid invoices without a balanceAmount field count as zero balance.
 */
export function getInvoiceBalance(inv: {
  status?: string;
  isDeleted?: boolean;
  payableAmount?: number;
  grandTotal?: number;
  paidAmount?: number;
  balanceAmount?: number | null;
}): number {
  if (!inv || inv.isDeleted || inv.status === 'Cancelled') return 0;
  if (inv.balanceAmount !== undefined && inv.balanceAmount !== null) {
    return round2(Math.max(0, Number(inv.balanceAmount) || 0));
  }
  if (inv.status === 'Unpaid') {
    const total = Number(inv.payableAmount ?? inv.grandTotal ?? 0);
    const paid = Number(inv.paidAmount ?? 0);
    return round2(Math.max(0, total - paid));
  }
  return 0;
}

export interface LineDiscountInput {
  type?: string;
  isFromPackage?: boolean;
  quantity: number;
  price: number;
  discountPercent?: number | string | null;
  discountAmount?: number | string | null;
  discountInputMode?: 'percent' | 'amount';
}

export interface LineCalculationResult {
  quantity: number;
  price: number;
  gross: number;
  discountPercent: number;
  discountAmount: number;
  total: number;
  error: string | null;
}

/**
 * Computes line total and synchronized discount % / ₹ amount.
 * Uses discountAmount as the authoritative stored value when explicitly provided,
 * while preserving backward compatibility for legacy callers that only pass discountPercent.
 */
export function calculateLineItem(
  item: LineDiscountInput,
  maxAllowedPercent: number = 100
): LineCalculationResult {
  const qty = Number.isFinite(Number(item.quantity)) ? Math.max(0, Number(item.quantity)) : 0;
  const price = Number.isFinite(Number(item.price)) ? Math.max(0, Number(item.price)) : 0;
  const gross = round2(qty * price);

  if (item.type === 'package_use' || item.isFromPackage) {
    return {
      quantity: qty,
      price,
      gross,
      discountPercent: 0,
      discountAmount: 0,
      total: round2(gross),
      error: null,
    };
  }

  const hasExplicitAmount =
    item.discountAmount !== undefined &&
    item.discountAmount !== null &&
    String(item.discountAmount).trim() !== '';

  const hasExplicitPercent =
    item.discountPercent !== undefined &&
    item.discountPercent !== null &&
    String(item.discountPercent).trim() !== '';

  const rawAmt = hasExplicitAmount ? Number(item.discountAmount) : 0;
  const rawPct = hasExplicitPercent ? Number(item.discountPercent) : 0;

  // Determine whether amount or percent is the active source of truth
  const useAmount =
    item.discountInputMode === 'amount' ||
    (hasExplicitAmount && item.discountInputMode !== 'percent' && (rawAmt !== 0 || !hasExplicitPercent || rawPct === 0));

  if (useAmount) {
    if (Number.isNaN(rawAmt)) {
      return {
        quantity: qty,
        price,
        gross,
        discountPercent: 0,
        discountAmount: 0,
        total: gross,
        error: 'Invalid discount amount.',
      };
    }
    if (rawAmt < 0) {
      return {
        quantity: qty,
        price,
        gross,
        discountPercent: 0,
        discountAmount: rawAmt,
        total: gross,
        error: 'Discount cannot be negative.',
      };
    }
    if (rawAmt > gross) {
      return {
        quantity: qty,
        price,
        gross,
        discountPercent: gross > 0 ? round2((rawAmt / gross) * 100) : 0,
        discountAmount: rawAmt,
        total: 0,
        error: `Discount cannot exceed ₹${gross.toLocaleString('en-IN')}.`,
      };
    }

    const discountAmount = round2(rawAmt);
    const discountPercent = gross > 0 ? round2((discountAmount / gross) * 100) : 0;
    if (maxAllowedPercent < 100 && discountPercent > maxAllowedPercent + 0.01) {
      const maxAmt = round2((gross * maxAllowedPercent) / 100);
      return {
        quantity: qty,
        price,
        gross,
        discountPercent,
        discountAmount,
        total: round2(Math.max(0, gross - discountAmount)),
        error: `Exceeds max staff discount (${maxAllowedPercent}% / ₹${maxAmt}).`,
      };
    }

    return {
      quantity: qty,
      price,
      gross,
      discountPercent,
      discountAmount,
      total: round2(Math.max(0, gross - discountAmount)),
      error: null,
    };
  }

  // Percent-driven path
  if (Number.isNaN(rawPct)) {
    return {
      quantity: qty,
      price,
      gross,
      discountPercent: 0,
      discountAmount: 0,
      total: gross,
      error: 'Invalid discount percentage.',
    };
  }
  if (rawPct < 0) {
    return {
      quantity: qty,
      price,
      gross,
      discountPercent: rawPct,
      discountAmount: 0,
      total: gross,
      error: 'Discount cannot be negative.',
    };
  }
  if (rawPct > 100) {
    return {
      quantity: qty,
      price,
      gross,
      discountPercent: rawPct,
      discountAmount: round2((gross * rawPct) / 100),
      total: 0,
      error: 'Discount cannot exceed 100%.',
    };
  }
  if (rawPct > maxAllowedPercent) {
    return {
      quantity: qty,
      price,
      gross,
      discountPercent: rawPct,
      discountAmount: round2((gross * rawPct) / 100),
      total: round2(Math.max(0, gross - (gross * rawPct) / 100)),
      error: `Exceeds max staff discount (${maxAllowedPercent}%).`,
    };
  }

  const discountPercent = round2(rawPct);
  const discountAmount = round2((gross * discountPercent) / 100);
  const total = round2(Math.max(0, gross - discountAmount));

  return {
    quantity: qty,
    price,
    gross,
    discountPercent,
    discountAmount,
    total,
    error: null,
  };
}

export interface GstConfigInput {
  mode?: 'CGST_SGST' | 'IGST';
  defaultRate?: number;
  cgstRate?: number;
  sgstRate?: number;
  igstRate?: number;
}

export interface GstCalculationResult<T> {
  gstEnabled: boolean;
  gstMode: 'CGST_SGST' | 'IGST';
  gstRate: number;
  taxableAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  tax: number;
  items: T[];
}

/**
 * Computes exclusive GST breakdown from line totals (after line discount) minus bill discount.
 * Matches the reference receipt calculation: Net Amount = Total - Total Discount, then CGST + SGST (or IGST).
 * When gstOnBills is false, returns zero tax and preserves legacy behavior.
 */
export function calculateGstBreakdown<T extends { total: number }>(
  items: T[],
  billDiscountAmount: number,
  gstOnBills: boolean,
  gstConfig?: GstConfigInput
): GstCalculationResult<T & { taxRate: number; taxableAmount: number; taxAmount: number }> {
  const subtotal = round2(Math.max(0, items.reduce((s, it) => s + (Number(it.total) || 0), 0)));
  const taxableAmount = round2(Math.max(0, subtotal - Math.max(0, Number(billDiscountAmount) || 0)));
  const mode: 'CGST_SGST' | 'IGST' = gstConfig?.mode === 'IGST' ? 'IGST' : 'CGST_SGST';

  if (!gstOnBills) {
    return {
      gstEnabled: false,
      gstMode: mode,
      gstRate: 0,
      taxableAmount,
      cgstRate: 0,
      cgstAmount: 0,
      sgstRate: 0,
      sgstAmount: 0,
      igstRate: 0,
      igstAmount: 0,
      tax: 0,
      items: items.map((it) => ({
        ...it,
        taxRate: 0,
        taxableAmount: round2(Number(it.total) || 0),
        taxAmount: 0,
      })),
    };
  }

  let cgstRate = 0;
  let sgstRate = 0;
  let igstRate = 0;
  let totalRate = 0;

  if (mode === 'IGST') {
    igstRate = round2(Math.max(0, Number(gstConfig?.igstRate ?? gstConfig?.defaultRate ?? 5)));
    totalRate = igstRate;
  } else {
    const fallbackTotal = Number(gstConfig?.defaultRate ?? 5);
    cgstRate = round2(Math.max(0, Number(gstConfig?.cgstRate ?? fallbackTotal / 2)));
    sgstRate = round2(Math.max(0, Number(gstConfig?.sgstRate ?? fallbackTotal / 2)));
    totalRate = round2(cgstRate + sgstRate);
  }

  const cgstAmount = mode === 'CGST_SGST' ? round2((taxableAmount * cgstRate) / 100) : 0;
  const sgstAmount = mode === 'CGST_SGST' ? round2((taxableAmount * sgstRate) / 100) : 0;
  const igstAmount = mode === 'IGST' ? round2((taxableAmount * igstRate) / 100) : 0;
  const totalTax = mode === 'IGST' ? igstAmount : round2(cgstAmount + sgstAmount);

  const ratio = subtotal > 0 ? taxableAmount / subtotal : 0;
  const itemsWithTax = items.map((it) => {
    const lineVal = Number(it.total) || 0;
    if (lineVal <= 0 || totalRate <= 0) {
      return { ...it, taxRate: 0, taxableAmount: 0, taxAmount: 0 };
    }
    const lineTaxable = round2(lineVal * ratio);
    const lineTax = round2((lineTaxable * totalRate) / 100);
    return {
      ...it,
      taxRate: totalRate,
      taxableAmount: lineTaxable,
      taxAmount: lineTax,
    };
  });

  // Adjust rounding penny on the last taxable item so line tax amounts sum cleanly to totalTax
  const taxableIndices = itemsWithTax
    .map((it, i) => (it.taxAmount > 0 ? i : -1))
    .filter((i) => i >= 0);
  if (taxableIndices.length > 0) {
    const lastIdx = taxableIndices[taxableIndices.length - 1];
    const sumOthers = round2(
      itemsWithTax.reduce((s, it, i) => (i === lastIdx ? s : s + it.taxAmount), 0)
    );
    itemsWithTax[lastIdx].taxAmount = round2(Math.max(0, totalTax - sumOthers));
  }

  return {
    gstEnabled: true,
    gstMode: mode,
    gstRate: totalRate,
    taxableAmount,
    cgstRate,
    cgstAmount,
    sgstRate,
    sgstAmount,
    igstRate,
    igstAmount,
    tax: totalTax,
    items: itemsWithTax,
  };
}

