import { NextResponse } from 'next/server';
import clinicService from '@/lib/clinicService';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const storeCode = searchParams.get('storeCode') || undefined;
    const hasPagination = searchParams.has('page') || searchParams.has('limit');

    if (hasPagination) {
      const page = Math.max(1, Number(searchParams.get('page')) || 1);
      const limit = Math.min(Math.max(1, Number(searchParams.get('limit')) || 20), 100);
      const search = searchParams.get('search') || undefined;
      const category = searchParams.get('category') || undefined;
      const result = await clinicService.getServicesPaginated({
        storeCode,
        search,
        category,
        page,
        limit,
      });
      return NextResponse.json({
        success: true,
        data: result.items,
        categories: result.categories,
        totalAll: result.totalAll,
        pagination: {
          page,
          limit,
          count: result.items.length,
          total: result.total,
          hasMore: result.hasMore,
        },
      });
    }

    const services = await clinicService.getServices(storeCode);
    return NextResponse.json({ success: true, data: services });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (!body.name || body.price === undefined || body.price === null || body.price === '') {
      return NextResponse.json({ success: false, message: 'Treatment name and price are required' }, { status: 400 });
    }
    const service = await clinicService.createService(body);
    return NextResponse.json({ success: true, data: service });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const id = body.id || body._id;
    if (!id) {
      return NextResponse.json({ success: false, message: 'Treatment ID is required' }, { status: 400 });
    }
    if (!body.name || body.price === undefined) {
      return NextResponse.json({ success: false, message: 'Treatment name and price are required' }, { status: 400 });
    }
    const updated = await clinicService.updateService(id, body);
    if (!updated) {
      return NextResponse.json({ success: false, message: 'Treatment not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: updated, message: 'Treatment updated successfully' });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ success: false, message: 'Treatment ID is required' }, { status: 400 });
    }
    const deleted = await clinicService.deleteService(id);
    if (!deleted) {
      return NextResponse.json({ success: false, message: 'Treatment not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, message: 'Treatment deleted successfully' });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

