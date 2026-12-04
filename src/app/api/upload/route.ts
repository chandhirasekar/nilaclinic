import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { deleteFromR2, isR2Configured, uploadToR2 } from '@/lib/r2';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const ALLOWED_FOLDERS = new Set(['visits', 'services', 'users', 'clinic']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB max limit

export async function POST(req: Request) {
  try {
    if (!isR2Configured()) {
      return NextResponse.json(
        {
          success: false,
          message: 'Cloudflare R2 storage is not configured in environment variables.',
          error: 'Cloudflare R2 storage is not configured in environment variables.',
        },
        { status: 500 }
      );
    }

    const formData = await req.formData();
    const file = formData.get('file');
    const requestedFolder = String(formData.get('folder') || 'visits').trim().toLowerCase();
    const folder = ALLOWED_FOLDERS.has(requestedFolder) ? requestedFolder : 'visits';

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { success: false, message: 'Image file is required', error: 'Image file is required' },
        { status: 400 }
      );
    }

    const mime = (file.type || '').toLowerCase();
    const ext = MIME_TO_EXT[mime];
    if (!ext) {
      return NextResponse.json(
        {
          success: false,
          message: 'Invalid image type. Only JPEG, PNG, or WebP images are accepted.',
          error: 'Invalid image type. Only JPEG, PNG, or WebP images are accepted.',
        },
        { status: 400 }
      );
    }

    if (file.size <= 0) {
      return NextResponse.json(
        { success: false, message: 'Uploaded file is empty.', error: 'Uploaded file is empty.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          success: false,
          message: 'Image exceeds 10MB limit. Please choose a smaller image.',
          error: 'Image exceeds 10MB limit. Please choose a smaller image.',
        },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const key = `${folder}/${randomUUID()}.${ext}`;

    const { url } = await uploadToR2({
      buffer,
      contentType: mime === 'image/jpg' ? 'image/jpeg' : mime,
      key,
    });

    return NextResponse.json({
      success: true,
      url,
      key,
      size: file.size,
    });
  } catch (err: any) {
    console.error('R2 upload error:', err);
    return NextResponse.json(
      {
        success: false,
        message: err?.message || 'Upload failed',
        error: err?.message || 'Upload failed',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    let target = searchParams.get('key') || searchParams.get('url') || '';

    if (!target) {
      try {
        const body = await req.json();
        target = String(body?.key || body?.url || '').trim();
      } catch {
        // Ignore empty/non-JSON body
      }
    }

    if (!target) {
      return NextResponse.json(
        { success: false, message: 'Object key or URL is required', error: 'Object key or URL is required' },
        { status: 400 }
      );
    }

    const result = await deleteFromR2(target);
    return NextResponse.json({
      success: true,
      deleted: result.deleted,
      key: result.key || null,
    });
  } catch (err: any) {
    console.error('R2 delete error:', err);
    return NextResponse.json(
      {
        success: false,
        message: err?.message || 'Delete failed',
        error: err?.message || 'Delete failed',
      },
      { status: 500 }
    );
  }
}

