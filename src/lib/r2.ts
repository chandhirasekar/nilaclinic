import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const globalForR2 = globalThis as unknown as {
  __r2Client?: S3Client;
  __r2CacheKey?: string;
};

function getR2Config() {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();
  const publicUrl = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');

  return { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl };
}

export function isR2Configured(): boolean {
  const { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl } = getR2Config();
  return Boolean(accountId && accessKeyId && secretAccessKey && bucketName && publicUrl);
}

export function getR2Client(): S3Client {
  const { accountId, accessKeyId, secretAccessKey } = getR2Config();
  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error('Cloudflare R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY) are not configured.');
  }

  const cacheKey = `${accountId}:${accessKeyId}:${secretAccessKey}`;
  if (!globalForR2.__r2Client || globalForR2.__r2CacheKey !== cacheKey) {
    globalForR2.__r2Client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
    globalForR2.__r2CacheKey = cacheKey;
  }

  return globalForR2.__r2Client;
}

export function getR2BucketName(): string {
  const { bucketName } = getR2Config();
  if (!bucketName) {
    throw new Error('R2_BUCKET_NAME is not configured.');
  }
  return bucketName;
}

export function getR2PublicBaseUrl(): string {
  const { publicUrl } = getR2Config();
  if (!publicUrl) {
    throw new Error('R2_PUBLIC_URL is not configured.');
  }
  return publicUrl;
}

export function buildR2PublicUrl(key: string): string {
  const cleanKey = key.replace(/^\/+/, '');
  return `${getR2PublicBaseUrl()}/${cleanKey}`;
}

/**
 * Extracts an R2 object key from a public R2 URL or raw key.
 * Returns null for Base64 data URLs, local `/images/...` paths, or unrelated URLs.
 */
export function extractR2Key(urlOrKey?: string | null): string | null {
  if (!urlOrKey || typeof urlOrKey !== 'string') return null;
  const trimmed = urlOrKey.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('/')) {
    return null;
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      const { publicUrl } = getR2Config();

      if (publicUrl) {
        try {
          const publicParsed = new URL(publicUrl);
          if (parsed.origin === publicParsed.origin) {
            const basePath = publicParsed.pathname.replace(/\/+$/, '');
            const rel = basePath && parsed.pathname.startsWith(basePath)
              ? parsed.pathname.slice(basePath.length)
              : parsed.pathname;
            const key = rel.replace(/^\/+/, '');
            return key || null;
          }
        } catch {
          // Ignore malformed R2_PUBLIC_URL and fall back to hostname check
        }
      }

      if (parsed.hostname.endsWith('.r2.dev')) {
        const key = parsed.pathname.replace(/^\/+/, '');
        return key || null;
      }

      return null;
    } catch {
      return null;
    }
  }

  // Raw R2 object key (e.g. "visits/<uuid>.jpg")
  if (/^[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/.test(trimmed) && !trimmed.includes('..')) {
    return trimmed;
  }

  return null;
}

export async function uploadToR2({
  buffer,
  contentType,
  key,
}: {
  buffer: Buffer;
  contentType: string;
  key: string;
}): Promise<{ key: string; url: string }> {
  const client = getR2Client();
  const bucket = getR2BucketName();
  const cleanKey = key.replace(/^\/+/, '');

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: cleanKey,
      Body: buffer,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  return {
    key: cleanKey,
    url: buildR2PublicUrl(cleanKey),
  };
}

export async function deleteFromR2(urlOrKey?: string | null): Promise<{ deleted: boolean; key?: string }> {
  const key = extractR2Key(urlOrKey);
  if (!key) {
    return { deleted: false };
  }

  if (!isR2Configured()) {
    console.warn('Skipping R2 object deletion because R2 environment variables are not configured.');
    return { deleted: false, key };
  }

  const client = getR2Client();
  const bucket = getR2BucketName();

  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  );

  return { deleted: true, key };
}

export async function deleteMultipleFromR2(urlsOrKeys: Array<string | null | undefined>): Promise<void> {
  const uniqueKeys = Array.from(
    new Set(
      urlsOrKeys
        .map((item) => extractR2Key(item))
        .filter((k): k is string => Boolean(k))
    )
  );

  if (uniqueKeys.length === 0 || !isR2Configured()) return;

  const results = await Promise.allSettled(uniqueKeys.map((key) => deleteFromR2(key)));
  for (const res of results) {
    if (res.status === 'rejected') {
      console.warn('Failed to delete R2 object:', res.reason);
    }
  }
}

