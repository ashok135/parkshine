import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const ALLOWED_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type AllowedPhotoMimeType = (typeof ALLOWED_PHOTO_MIME_TYPES)[number];

export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const MIME_TO_EXTENSION: Record<AllowedPhotoMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const EXTENSION_TO_MIME: Record<string, AllowedPhotoMimeType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export class StorageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageValidationError";
  }
}

export class StorageNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageNotFoundError";
  }
}

export interface UploadPrivatePhotoInput {
  buffer: Buffer;
  mimeType: string;
  bookingId: string;
  photoType: "BEFORE" | "AFTER";
}

export interface UploadPrivatePhotoResult {
  key: string;
  url: string;
  mimeType: AllowedPhotoMimeType;
  sizeBytes: number;
  provider: "r2" | "local";
}

export interface ReadPrivatePhotoResult {
  buffer: Buffer;
  mimeType: string;
  sizeBytes: number;
}

interface R2Config {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

function getR2Config(): R2Config | null {
  const endpoint = process.env.R2_ENDPOINT?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET?.trim();

  if (endpoint && accessKeyId && secretAccessKey && bucket) {
    return {
      endpoint: endpoint.replace(/\/+$/, ""),
      accessKeyId,
      secretAccessKey,
      bucket,
    };
  }
  return null;
}

function validatePhotoInput(
  buffer: Buffer,
  mimeType: string
): AllowedPhotoMimeType {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
    throw new StorageValidationError("Photo file cannot be empty.");
  }
  if (buffer.byteLength > MAX_PHOTO_SIZE_BYTES) {
    throw new StorageValidationError(
      `Photo exceeds maximum size of ${MAX_PHOTO_SIZE_BYTES / (1024 * 1024)} MB.`
    );
  }
  const normalizedMime = mimeType.trim().toLowerCase();
  if (
    !ALLOWED_PHOTO_MIME_TYPES.includes(normalizedMime as AllowedPhotoMimeType)
  ) {
    throw new StorageValidationError(
      `Unsupported photo MIME type "${mimeType}". Allowed: ${ALLOWED_PHOTO_MIME_TYPES.join(", ")}.`
    );
  }
  return normalizedMime as AllowedPhotoMimeType;
}

function sanitizeStorageKey(key: string): string {
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.includes("..")) {
    throw new StorageValidationError(`Invalid storage key: "${key}"`);
  }
  return normalized;
}

function getLocalUploadsRoot(): string {
  return path.resolve(process.cwd(), ".uploads");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Signs an S3/R2 HTTP request using AWS Signature Version 4.
 */
function signR2Request(params: {
  method: "GET" | "PUT";
  url: URL;
  payload: Buffer;
  contentType?: string;
  config: R2Config;
}): Record<string, string> {
  const { method, url, payload, contentType, config } = params;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = "auto";
  const service = "s3";

  const payloadHash = sha256Hex(payload);
  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (contentType) {
    headers["content-type"] = contentType;
  }

  const sortedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${headers[k]}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    method,
    url.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign)
    .digest("hex");

  headers["authorization"] =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return headers;
}

export async function uploadPrivatePhoto(
  input: UploadPrivatePhotoInput
): Promise<UploadPrivatePhotoResult> {
  const mimeType = validatePhotoInput(input.buffer, input.mimeType);
  const ext = MIME_TO_EXTENSION[mimeType];
  const safeBookingId = input.bookingId.replace(/[^a-zA-Z0-9_-]/g, "");
  const fileId = crypto.randomUUID();
  const key = sanitizeStorageKey(
    `bookings/${safeBookingId}/${input.photoType.toLowerCase()}-${fileId}.${ext}`
  );

  const r2 = getR2Config();
  if (r2) {
    const targetUrl = new URL(`${r2.endpoint}/${r2.bucket}/${key}`);
    const headers = signR2Request({
      method: "PUT",
      url: targetUrl,
      payload: input.buffer,
      contentType: mimeType,
      config: r2,
    });

    const response = await fetch(targetUrl, {
      method: "PUT",
      headers,
      body: new Uint8Array(input.buffer),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(
        `R2 upload failed (${response.status}): ${errorText || response.statusText}`
      );
    }

    return {
      key,
      url: `private://${key}`,
      mimeType,
      sizeBytes: input.buffer.byteLength,
      provider: "r2",
    };
  }

  const root = getLocalUploadsRoot();
  const fullPath = path.resolve(root, key);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new StorageValidationError("Invalid upload destination path.");
  }

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, input.buffer);

  return {
    key,
    url: `private://${key}`,
    mimeType,
    sizeBytes: input.buffer.byteLength,
    provider: "local",
  };
}

export async function readPrivatePhoto(
  rawKeyOrUrl: string
): Promise<ReadPrivatePhotoResult> {
  const stripped = rawKeyOrUrl.startsWith("private://")
    ? rawKeyOrUrl.slice("private://".length)
    : rawKeyOrUrl;
  const key = sanitizeStorageKey(stripped);

  const ext = path.extname(key).slice(1).toLowerCase();
  const inferredMime = EXTENSION_TO_MIME[ext] ?? "application/octet-stream";

  const r2 = getR2Config();
  if (r2) {
    const targetUrl = new URL(`${r2.endpoint}/${r2.bucket}/${key}`);
    const headers = signR2Request({
      method: "GET",
      url: targetUrl,
      payload: Buffer.alloc(0),
      config: r2,
    });

    const response = await fetch(targetUrl, {
      method: "GET",
      headers,
    });

    if (response.status === 404) {
      throw new StorageNotFoundError(`Photo not found: ${key}`);
    }
    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(
        `R2 read failed (${response.status}): ${errorText || response.statusText}`
      );
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    return {
      buffer,
      mimeType: response.headers.get("content-type") ?? inferredMime,
      sizeBytes: buffer.byteLength,
    };
  }

  const root = getLocalUploadsRoot();
  const fullPath = path.resolve(root, key);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new StorageValidationError("Invalid photo path.");
  }

  try {
    const buffer = await fs.readFile(fullPath);
    return {
      buffer,
      mimeType: inferredMime,
      sizeBytes: buffer.byteLength,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new StorageNotFoundError(`Photo not found: ${key}`);
    }
    throw error;
  }
}
