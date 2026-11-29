import { NextResponse } from 'next/server';
import clinicService from '@/lib/clinicService';

export async function GET() {
  try {
    const settings = await clinicService.getSettings();
    return NextResponse.json({ success: true, data: settings });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const roleHeader = String(req.headers.get('x-user-role') || '').toLowerCase();
    if (body?.endOfDayEmail?.smtpPass !== undefined && roleHeader && roleHeader !== 'admin') {
      return NextResponse.json(
        { success: false, message: 'Only Admin can modify SMTP password settings.' },
        { status: 403 }
      );
    }
    const updated = await clinicService.updateSettings(body);
    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

