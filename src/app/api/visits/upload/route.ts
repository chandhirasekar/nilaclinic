import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import clinicService from '@/lib/clinicService';
import { deleteMultipleFromR2, isR2Configured, uploadToR2 } from '@/lib/r2';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB upload limit

export async function POST(req: Request) {
  try {
    const contentType = req.headers.get('content-type') || '';
    let visitId = '';
    let imageUrl = '';
    let imageKey = '';
    let label = '';
    let sizeBytes = 0;

    if (contentType.includes('multipart/form-data')) {
      if (!isR2Configured()) {
        return NextResponse.json(
          { success: false, message: 'Cloudflare R2 storage is not configured in environment variables.' },
          { status: 500 }
        );
      }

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
          { success: false, message: 'Image exceeds 5MB limit. Please choose a smaller image.' },
          { status: 400 }
        );
      }

      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const ext = MIME_TO_EXT[file.type] || 'jpg';
      const key = `visits/${randomUUID()}.${ext}`;
      const uploaded = await uploadToR2({
        buffer,
        contentType: file.type,
        key,
      });

      imageUrl = uploaded.url;
      imageKey = uploaded.key;
      sizeBytes = file.size;
    } else {
      const body = await req.json();
      visitId = String(body.visitId || '').trim();
      imageUrl = String(body.prescriptionImage || body.url || '').trim();
      imageKey = String(body.key || '').trim();
      label = String(body.label || '').trim();

      if (!visitId) {
        return NextResponse.json({ success: false, message: 'Visit ID is required' }, { status: 400 });
      }
      if (!imageUrl) {
        return NextResponse.json({ success: false, message: 'Image URL is required' }, { status: 400 });
      }

      const isHttpUrl = /^https?:\/\/.+/i.test(imageUrl);
      const isLegacyDataUrl = /^data:image\/(jpeg|png|webp);base64,/i.test(imageUrl);

      if (!isHttpUrl && !isLegacyDataUrl) {
        return NextResponse.json(
          { success: false, message: 'Invalid prescription file format. Only R2 URLs or JPEG, PNG, WEBP images are allowed.' },
          { status: 400 }
        );
      }

      if (isLegacyDataUrl) {
        sizeBytes = Math.round((imageUrl.length * 3) / 4);
        if (sizeBytes > MAX_UPLOAD_BYTES) {
          return NextResponse.json(
            { success: false, message: 'Image size exceeds 5MB limit.' },
            { status: 400 }
          );
        }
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
      url: imageUrl,
      uploadedAt: new Date().toISOString(),
      ...(label ? { label } : {}),
    };
    const nextClinicalImages = [...existingImages, newImageEntry];

    const updated = await clinicService.updateVisit(visitId, {
      prescriptionImage: nextClinicalImages[0]?.url || imageUrl,
      clinicalImages: nextClinicalImages,
    });

    if (!updated) {
      return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      url: imageUrl,
      ...(imageKey ? { key: imageKey } : {}),
      prescriptionImage: imageUrl,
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

    const current =
      existingVisit.clinicalImages && existingVisit.clinicalImages.length > 0
        ? [...existingVisit.clinicalImages]
        : existingVisit.prescriptionImage
        ? [{ url: existingVisit.prescriptionImage, uploadedAt: existingVisit.createdAt }]
        : [];

    let nextImages: { url: string; uploadedAt: string; label?: string }[] = [];
    let removedUrls: string[] = [];

    if (indexParam !== null && indexParam !== undefined && indexParam !== '') {
      const idx = Number(indexParam);
      if (current[idx]?.url) {
        removedUrls = [current[idx].url];
      }
      nextImages = current.filter((_, i) => i !== idx);
    } else {
      removedUrls = [
        ...(existingVisit.prescriptionImage ? [existingVisit.prescriptionImage] : []),
        ...current.map((img) => img.url),
      ];
    }

    const updated = await clinicService.updateVisit(visitId, {
      prescriptionImage: nextImages[0]?.url || '',
      clinicalImages: nextImages,
    });
    if (!updated) {
      return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
    }

    // Remove deleted R2 objects only if no longer referenced in remaining images
    const remainingUrls = new Set(nextImages.map((img) => img.url));
    const urlsToDelete = removedUrls.filter((u) => u && !remainingUrls.has(u));
    if (urlsToDelete.length > 0) {
      await deleteMultipleFromR2(urlsToDelete);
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
