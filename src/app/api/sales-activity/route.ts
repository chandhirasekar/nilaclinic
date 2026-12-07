import { NextResponse } from 'next/server';
import clinicService, { getLocalDateString } from '@/lib/clinicService';
import { getServerSession } from '@/lib/sessionAuth';
import { round2 } from '@/lib/billingCalculations';

export async function GET(req: Request) {
  try {
    const session = await getServerSession();
    if (session && session.role === 'doctor') {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Doctors cannot view billing or sales activity.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const storeCode = searchParams.get('storeCode') || 'ALL';
    const today = getLocalDateString();
    const fromDate = searchParams.get('fromDate') || today;
    const toDate = searchParams.get('toDate') || fromDate;

    if (fromDate > toDate) {
      return NextResponse.json(
        { success: false, message: 'From date cannot be after To date.' },
        { status: 400 }
      );
    }

    // Staff are scoped to their assigned branches on the backend as well
    let effectiveStore = storeCode;
    if (session && session.role === 'staff' && storeCode === 'ALL') {
      effectiveStore = session.assignedStoreIds?.[0] || 'NILA-TH';
    }

    const [sales, balanceSummary] = await Promise.all([
      clinicService.getSalesActivity({
        storeCode: effectiveStore,
        fromDate,
        toDate,
      }),
      clinicService.getSalesActivityBalanceSummary({
        storeCode: effectiveStore,
        fromDate,
        toDate,
      }),
    ]);

    const normalized = sales.map((inv: any) => {
      const netTotal = round2(Number(inv.payableAmount ?? inv.grandTotal ?? 0));
      const paid = round2(
        inv.paidAmount !== undefined && inv.paidAmount !== null
          ? Number(inv.paidAmount)
          : inv.status === 'Paid'
            ? netTotal
            : 0
      );
      const balance = round2(
        inv.balanceAmount !== undefined && inv.balanceAmount !== null
          ? Number(inv.balanceAmount)
          : inv.status === 'Unpaid'
            ? Math.max(0, netTotal - paid)
            : 0
      );

      return {
        ...inv,
        netTotal,
        paidAmount: paid,
        balanceAmount: balance,
      };
    });

    const totals = normalized.reduce(
      (acc, inv: any) => {
        acc.count += 1;
        acc.tax = round2(acc.tax + (Number(inv.tax) || 0));
        acc.discount = round2(acc.discount + (Number(inv.discount) || 0) + (Number(inv.rowDiscountTotal) || 0));
        acc.netTotal = round2(acc.netTotal + (Number(inv.netTotal) || 0));
        acc.paidAmount = round2(acc.paidAmount + (Number(inv.paidAmount) || 0));
        acc.balanceAmount = round2(acc.balanceAmount + (Number(inv.balanceAmount) || 0));
        return acc;
      },
      { count: 0, tax: 0, discount: 0, netTotal: 0, paidAmount: 0, balanceAmount: 0 }
    );

    return NextResponse.json({
      success: true,
      data: normalized,
      totals,
      balanceSummary,
      fromDate,
      toDate,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
