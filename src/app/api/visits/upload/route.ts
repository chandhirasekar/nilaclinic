import { NextResponse } from 'next/server';
import clinicService from '@/lib/clinicService';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2MB compressed limit

export async function POST(req: Request) {
  try {
    const contentType = req.headers.get('content-type') || '';
    let visitId = '';
    let dataUrl = '';
    let label = '';
    let sizeBytes = 0;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      visitId = String(formData.get('visitId') || '').trim();
      label = String(formData.get('label') || '').trim();
      const file = formData.get('file');

      if (!visitId) {
        return NextResponse.json({ success: false, message: 'Visit ID is required' }, { status: 400 });
      }
      if (!file || !(file instanceof File)) {
        return NextResponse.json({ success: false, message: 'Image file is required' }, { status: 400 });
      }
      if (!ALLOWED_TYPES.has(file.type)) {
        return NextResponse.json(
          { success: false, message: 'Invalid image type. Only JPEG, PNG, or WebP images are accepted.' },
          { status: 400 }
        );
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { success: false, message: 'Compressed image exceeds 2MB limit. Please choose a smaller image.' },
          { status: 400 }
        );
      }

      const arrayBuffer = await file.arrayBuffer();
      const base64 = Buffer.from(arrayBuffer).toString('base64');
      dataUrl = `data:${file.type};base64,${base64}`;
      sizeBytes = file.size;
    } else {
      const body = await req.json();
      visitId = String(body.visitId || '').trim();
      dataUrl = String(body.prescriptionImage || '');
      label = String(body.label || '').trim();
      if (!visitId) {
        return NextResponse.json({ success: false, message: 'Visit ID is required' }, { status: 400 });
      }
      if (dataUrl && !/^data:image\/(jpeg|png|webp);base64,/i.test(dataUrl)) {
        return NextResponse.json(
          { success: false, message: 'Invalid prescription file format. Only JPEG, PNG, or WEBP images are allowed.' },
          { status: 400 }
        );
      }
      sizeBytes = Math.round((dataUrl.length * 3) / 4);
      if (sizeBytes > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { success: false, message: 'Image size exceeds 2MB limit after compression.' },
          { status: 400 }
        );
      }
    }

    const existingVisit = await clinicService.getVisitById(visitId);
    if (!existingVisit) {
      return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
    }

    const existingImages =
      existingVisit.clinicalImages && existingVisit.clinicalImages.length > 0
        ? [...existingVisit.clinicalImages]
        : existingVisit.prescriptionImage
        ? [{ url: existingVisit.prescriptionImage, uploadedAt: existingVisit.consultedAt || existingVisit.createdAt }]
        : [];

    const newImageEntry = {
      url: dataUrl,
      uploadedAt: new Date().toISOString(),
      ...(label ? { label } : {}),
    };
    const nextClinicalImages = [...existingImages, newImageEntry];

    const updated = await clinicService.updateVisit(visitId, {
      prescriptionImage: nextClinicalImages[0]?.url || dataUrl,
      clinicalImages: nextClinicalImages,
    });

    if (!updated) {
      return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      prescriptionImage: dataUrl,
      clinicalImages: nextClinicalImages,
      sizeBytes,
      message: 'Prescription image uploaded successfully',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message || 'Upload failed' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const visitId = searchParams.get('visitId');
    const indexParam = searchParams.get('index');

    if (!visitId) {
      return NextResponse.json({ success: false, message: 'Visit ID is required' }, { status: 400 });
    }

    const existingVisit = await clinicService.getVisitById(visitId);
    if (!existingVisit) {
      return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
    }

    let nextImages: { url: string; uploadedAt: string; label?: string }[] = [];
    if (indexParam !== null && indexParam !== undefined && indexParam !== '') {
      const idx = Number(indexParam);
      const current =
        existingVisit.clinicalImages && existingVisit.clinicalImages.length > 0
          ? [...existingVisit.clinicalImages]
          : existingVisit.prescriptionImage
          ? [{ url: existingVisit.prescriptionImage, uploadedAt: existingVisit.createdAt }]
          : [];
      nextImages = current.filter((_, i) => i !== idx);
    }

    const updated = await clinicService.updateVisit(visitId, {
      prescriptionImage: nextImages[0]?.url || '',
      clinicalImages: nextImages,
    });
    if (!updated) {
      return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
    }
    return NextResponse.json({
      success: true,
      clinicalImages: nextImages,
      prescriptionImage: nextImages[0]?.url || '',
      message: 'Prescription image removed',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
