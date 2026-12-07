import { NextResponse } from 'next/server';
import clinicService, { getLocalDateString } from '@/lib/clinicService';
import { getServerSession } from '@/lib/sessionAuth';

export async function GET(req: Request) {
  try {
    const session = await getServerSession();
    if (session && session.role === 'doctor') {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Doctors cannot access billing balances.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const customerId = searchParams.get('customerId') || undefined;
    const mobile = searchParams.get('mobile') || undefined;

    const data = await clinicService.getClientOutstandingBalance(customerId, mobile);
    return NextResponse.json({ success: true, data });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession();
    if (session && session.role === 'doctor') {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Doctors cannot collect payments.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      storeId,
      customerId,
      customerName,
      customerMobile,
      amount,
      paymentMode,
      date,
      paidAt,
      collectedBy,
      collectedByRole,
      notes,
    } = body;

    if (!customerMobile && !customerId) {
      return NextResponse.json(
        { success: false, message: 'Customer ID or mobile number is required.' },
        { status: 400 }
      );
    }

    const result = await clinicService.collectClientBalance({
      storeId: storeId || 'NILA-TH',
      customerId,
      customerName: customerName || 'Client',
      customerMobile: customerMobile || '',
      amount: Number(amount),
      paymentMode: paymentMode || 'Cash',
      date: date || getLocalDateString(),
      paidAt: paidAt || new Date().toISOString(),
      collectedBy: session?.name || collectedBy || 'Staff',
      collectedByRole: session?.role || collectedByRole || 'staff',
      notes: notes || '',
    });

    return NextResponse.json({
      success: true,
      data: result,
      message: `Collected ₹${result.payment.amount.toLocaleString('en-IN')} against balance. Remaining balance: ₹${result.remainingBalance.toLocaleString('en-IN')}.`,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err.message || 'Failed to collect balance payment.' },
      { status: 400 }
    );
  }
}

