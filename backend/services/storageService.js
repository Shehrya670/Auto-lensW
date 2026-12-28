/**
 * AutoLens Neon S3-Compatible Object Storage Service (Phase 10A)
 *
 * Uses AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, and
 * AWS_REGION already configured in backend/.env.
 *
 * Prefix layout:
 *   public/vehicles/{vehicleId}/spin/...      CDN-cacheable 360° frames
 *   public/vehicles/{vehicleId}/3d/model.spz  Front-line 3D Gaussian Splat (.spz)
 *   private/vault/{vehicleId}/...             Raw unmasked plates & documents (<= 10m signed URLs)
 *
 * Gracefully degrades to null/deterministic fallback when S3 env vars are not
 * configured (e.g. unit tests or offline dev).
 */
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

let cachedClient = null;
let cachedSignature = '';

function getStorageConfig() {
    const endpoint = process.env.AWS_ENDPOINT_URL_S3 || '';
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID || '';
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY || '';
    const region = process.env.AWS_REGION || 'us-east-1';
    const bucket = process.env.AWS_S3_BUCKET || 'autolens-media';
    const publicBaseUrl = (process.env.S3_PUBLIC_BASE_URL || '').replace(/\/+$/, '');
    const enabled = Boolean(endpoint && accessKeyId && secretAccessKey && process.env.NODE_ENV !== 'test');
    return { endpoint, accessKeyId, secretAccessKey, region, bucket, publicBaseUrl, enabled };
}

function getS3Client() {
    const cfg = getStorageConfig();
    if (!cfg.enabled) return null;
    const sig = `${cfg.endpoint}|${cfg.accessKeyId}|${cfg.region}`;
    if (cachedClient && cachedSignature === sig) return cachedClient;
    cachedClient = new S3Client({
        endpoint: cfg.endpoint,
        region: cfg.region,
        forcePathStyle: true,
        credentials: {
            accessKeyId: cfg.accessKeyId,
            secretAccessKey: cfg.secretAccessKey,
        },
    });
    cachedSignature = sig;
    return cachedClient;
}

function sanitizeSegment(seg) {
    return String(seg || '')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/^\.+/, '')
        .slice(0, 120) || 'asset';
}

function buildPublicSpinKey(vehicleId, filename) {
    return `public/vehicles/${Number(vehicleId)}/spin/${sanitizeSegment(filename)}`;
}

function buildPublic3DKey(vehicleId, filename = 'model.spz') {
    return `public/vehicles/${Number(vehicleId)}/3d/${sanitizeSegment(filename)}`;
}

function buildPrivateVaultKey(vehicleId, category, filename) {
    return `private/vault/${Number(vehicleId)}/${sanitizeSegment(category)}/${sanitizeSegment(filename)}`;
}

function buildCaptureChunkKey(sessionId, chunkIndex) {
    return `private/captures/${sanitizeSegment(sessionId)}/chunk_${String(Number(chunkIndex)).padStart(4, '0')}`;
}

function resolvePublicUrl(key) {
    const cfg = getStorageConfig();
    if (cfg.publicBaseUrl) return `${cfg.publicBaseUrl}/${key}`;
    if (cfg.endpoint) return `${cfg.endpoint.replace(/\/+$/, '')}/${cfg.bucket}/${key}`;
    return `/${key}`;
}

async function putObjectBuffer({ key, body, contentType = 'application/octet-stream', cacheControl = null }) {
    const cfg = getStorageConfig();
    const client = getS3Client();
    if (!client) {
        return {
            stored: false,
            provider: 'local_fallback',
            key,
            url: resolvePublicUrl(key),
        };
    }

    const input = {
        Bucket: cfg.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
    };
    if (cacheControl) input.CacheControl = cacheControl;

    await client.send(new PutObjectCommand(input));
    return {
        stored: true,
        provider: 'neon_s3',
        bucket: cfg.bucket,
        key,
        url: resolvePublicUrl(key),
    };
}

async function createPresignedUploadUrl({ key, contentType = 'application/octet-stream', expiresInSec = 600 }) {
    const cfg = getStorageConfig();
    const client = getS3Client();
    const clampedTtl = Math.min(3600, Math.max(60, Number(expiresInSec) || 600));
    if (!client) {
        return {
            enabled: false,
            provider: 'local_fallback',
            key,
            upload_url: null,
            public_url: resolvePublicUrl(key),
            expires_in_sec: clampedTtl,
        };
    }

    const command = new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
        ContentType: contentType,
    });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn: clampedTtl });
    return {
        enabled: true,
        provider: 'neon_s3',
        bucket: cfg.bucket,
        key,
        upload_url: uploadUrl,
        public_url: resolvePublicUrl(key),
        expires_in_sec: clampedTtl,
    };
}

/**
 * Generates short-lived presigned GET URLs for private vault documents / raw plates.
 * Strictly capped at 600s (10 minutes) to enforce FR-DOC-05 vault policy.
 */
async function createPresignedReadUrl({ key, expiresInSec = 600 }) {
    const cfg = getStorageConfig();
    const client = getS3Client();
    const clampedTtl = Math.min(600, Math.max(60, Number(expiresInSec) || 600));
    if (!client) {
        return {
            enabled: false,
            provider: 'local_fallback',
            key,
            url: null,
            expires_in_sec: clampedTtl,
        };
    }

    const command = new GetObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
    });
    const url = await getSignedUrl(client, command, { expiresIn: clampedTtl });
    return {
        enabled: true,
        provider: 'neon_s3',
        bucket: cfg.bucket,
        key,
        url,
        expires_in_sec: clampedTtl,
    };
}

async function objectExists(key) {
    const cfg = getStorageConfig();
    const client = getS3Client();
    if (!client) return false;
    try {
        await client.send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
        return true;
    } catch {
        return false;
    }
}

async function deleteObject(key) {
    const cfg = getStorageConfig();
    const client = getS3Client();
    if (!client) return false;
    await client.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return true;
}

module.exports = {
    getStorageConfig,
    getS3Client,
    buildPublicSpinKey,
    buildPublic3DKey,
    buildPrivateVaultKey,
    buildCaptureChunkKey,
    resolvePublicUrl,
    putObjectBuffer,
    createPresignedUploadUrl,
    createPresignedReadUrl,
    objectExists,
    deleteObject,
};
