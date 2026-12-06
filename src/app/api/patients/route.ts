import { NextResponse } from 'next/server';
import clinicService from '@/lib/clinicService';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const storeCode = searchParams.get('storeCode') || undefined;
    const search = searchParams.get('search') || undefined;
    const checkPhone = searchParams.get('checkPhone') || undefined;
    const dateParam = searchParams.get('date') || undefined;
    const tzOffsetRaw = searchParams.get('tzOffset');
    const tzOffsetMinutes =
      tzOffsetRaw !== null && tzOffsetRaw !== '' && !Number.isNaN(Number(tzOffsetRaw))
        ? Number(tzOffsetRaw)
        : undefined;
    const limit = Math.min(Number(searchParams.get('limit')) || 25, 100);
    const page = Number(searchParams.get('page')) || 1;

    if (checkPhone) {
      const duplicate = await clinicService.checkDuplicatePatientPhone(checkPhone, storeCode);
      return NextResponse.json({
        success: true,
        isDuplicate: !!duplicate,
        duplicatePatient: duplicate,
      });
    }

    const [customers, total] = await Promise.all([
      clinicService.getCustomers(storeCode, search, {
        limit,
        page,
        dateYMD: dateParam,
        tzOffsetMinutes,
      }),
      clinicService.countCustomers(storeCode, search, {
        dateYMD: dateParam,
        tzOffsetMinutes,
      }),
    ]);
    const patients = customers.map(c => ({
      ...c,
      patientId: c.patientId || c.customerId || c._id,
      phone: c.phone || c.mobile || '',
      mobile: c.mobile || c.phone || '',
      storeId: c.storeId || c.firstStoreId || 'NILA-TH',
    }));

    return NextResponse.json({
      success: true,
      data: patients,
      pagination: {
        page,
        limit,
        count: patients.length,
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
    const { name, phone, storeId, gender, age, email, address, notes } = body;

    if (!name || !phone) {
      return NextResponse.json({ success: false, message: 'Patient name and mobile number are required' }, { status: 400 });
    }

    // FR-10: Check duplicate mobile number flag
    const existing = await clinicService.checkDuplicatePatientPhone(phone, storeId);

    const newPatient = await clinicService.createPatient({
      name,
      phone,
      storeId: storeId || 'NILA-TH',
      gender: gender || 'Female',
      age: age !== undefined && age !== null && age !== '' ? Number(age) : undefined,
      email,
      address,
      notes,
    });

    return NextResponse.json({
      success: true,
      data: newPatient,
      isDuplicatePhone: !!existing,
      message: existing ? 'Warning: A patient with this mobile number already exists!' : 'Patient registered successfully',
    });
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
      return NextResponse.json({ success: false, message: 'Patient ID is required' }, { status: 400 });
    }

    const result = await clinicService.deletePatient(id, { purgeAll, requesterRole });
    return NextResponse.json({
      success: true,
      deletedCounts: result.deletedCounts,
      message: purgeAll
        ? `${result.name || 'Patient'} and all linked records deleted successfully.`
        : `${result.name || 'Patient'} entry deleted successfully.`,
    });
  } catch (err: any) {
    const status = err.message === 'Patient record not found' ? 404 : err.message?.startsWith('Unauthorized') ? 403 : 400;
    return NextResponse.json({ success: false, message: err.message }, { status });
  }
}

