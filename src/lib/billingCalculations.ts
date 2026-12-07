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
