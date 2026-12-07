import { NextRequest, NextResponse } from 'next/server';
import clinicService from '@/lib/clinicService';
import { getServerSession } from '@/lib/sessionAuth';

async function requireAdminSession() {
  const session = await getServerSession();
  if (!session) {
    return {
      error: NextResponse.json(
        { success: false, message: 'Unauthorized: Please sign in as Admin to modify or delete sales.' },
        { status: 401 }
      ),
    };
  }
  if (session.role !== 'admin') {
    return {
      error: NextResponse.json(
        { success: false, message: 'Forbidden: Only Admin users can edit or delete sales.' },
        { status: 403 }
      ),
    };
  }
  return { session };
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAdminSession();
    if (auth.error) return auth.error;

    const { id } = await ctx.params;
    const body = await req.json();

    const updated = await clinicService.editSale(
      decodeURIComponent(id),
      body,
      auth.session.name || auth.session.email || 'Admin'
    );

    if (!updated) {
      return NextResponse.json(
        { success: false, message: 'Sale not found or already deleted.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message || 'Failed to edit sale' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAdminSession();
    if (auth.error) return auth.error;

    const { id } = await ctx.params;
    const body = await req.json().catch(() => ({}));
    const reason = String(body?.reason || 'Deleted by Admin from Sales Activity').trim();

    const deleted = await clinicService.softDeleteSale(
      decodeURIComponent(id),
      auth.session.name || auth.session.email || 'Admin',
      reason
    );

    if (!deleted) {
      return NextResponse.json(
        { success: false, message: 'Sale not found or already deleted.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: deleted,
      message: `Sale ${deleted.invoiceNo} deleted (soft-deleted) and linked records updated.`,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message || 'Failed to delete sale' }, { status: 400 });
  }
}
