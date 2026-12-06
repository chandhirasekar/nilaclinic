import { NextResponse } from 'next/server';
import clinicService from '@/lib/clinicService';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const storeCode = searchParams.get('storeCode') || undefined;
    const search = searchParams.get('search') || undefined;
    const mobile = searchParams.get('mobile') || undefined;
    const limit = Math.min(Number(searchParams.get('limit')) || 25, 100);
    const page = Number(searchParams.get('page')) || 1;

    if (mobile) {
      // FR-20 & FR-21: Search by mobile number with dropdown matches (instant indexed lookup)
      const matches = await clinicService.searchCustomerByMobile(mobile);
      return NextResponse.json({ success: true, data: matches });
    }

    const [customers, total] = await Promise.all([
      clinicService.getCustomers(storeCode, search, { limit, page }),
      clinicService.countCustomers(storeCode, search),
    ]);
    return NextResponse.json({
      success: true,
      data: customers,
      pagination: {
        page,
        limit,
        count: customers.length,
        total,
        hasMore: page * limit < total,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { name, mobile, phone, gender, dob, email, area, allergyNotes, skinHairNotes, firstStoreId } = body;

    const targetMobile = mobile || phone;
    if (!name || !targetMobile) {
      return NextResponse.json({
        success: false,
        message: 'Customer name and mobile number are required'
      }, { status: 400 });
    }

    // FR-23: Duplicate check (same mobile + same name is blocked)
    const isDuplicate = await clinicService.checkDuplicateCustomer(name, targetMobile);
    if (isDuplicate) {
      return NextResponse.json({
        success: false,
        isDuplicate: true,
        message: `A client named "${name}" with mobile ${targetMobile} already exists.`
      }, { status: 409 });
    }

    const newCustomer = await clinicService.createCustomer({
      name,
      mobile: targetMobile,
      gender: gender || 'Female',
      dob,
      email,
      area,
      allergyNotes,
      skinHairNotes,
      firstStoreId: firstStoreId || 'NILA-TH',
    });

    return NextResponse.json({ success: true, data: newCustomer });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const purgeAll = searchParams.get('purgeAll') === 'true';
    const requesterRole = (req.headers.get('x-user-role') || '').toLowerCase();

    if (requesterRole && requesterRole !== 'admin' && requesterRole !== 'staff') {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Only Admin or Reception Staff can delete patient entries.' },
        { status: 403 }
      );
    }

    if (purgeAll && requesterRole !== 'admin') {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Only Admin can delete all linked invoices and clinical records.' },
        { status: 403 }
      );
    }

    if (!id) {
      return NextResponse.json({ success: false, message: 'Customer ID is required' }, { status: 400 });
    }

    const result = await clinicService.deleteCustomer(id, { purgeAll, requesterRole });
    return NextResponse.json({
      success: true,
      deletedCounts: result.deletedCounts,
      message: purgeAll
        ? `${result.name || 'Patient'} and all linked records deleted successfully.`
        : `${result.name || 'Patient'} deleted successfully.`,
    });
  } catch (err: any) {
    const status = err.message === 'Patient record not found' ? 404 : err.message?.startsWith('Unauthorized') ? 403 : 400;
    return NextResponse.json({ success: false, message: err.message }, { status });
  }
}
