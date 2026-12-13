import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import Busboy from "busboy";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { NextResponse } from "next/server";
import auth from "@/app/lib/auth";
import { checkAdminUploadRateLimit } from "@/app/lib/adminUploadRateLimit";
import prisma from "@/app/lib/prisma";
import {
  getImageKitConfiguration,
  getManagedImageKitFileName,
  withProductImageReferenceLock,
} from "@/app/lib/imagekit";
import ImageKit, { toFile } from "@imagekit/nodejs";
import sharp from "sharp";

export const runtime = "nodejs";

const maxFileSize = 5 * 1024 * 1024;
const maxMultipartOverhead = 64 * 1024;
const cleanupTokenLifetimeMs = 10 * 60 * 1000;
const maxImageDimension = 12_000;
const maxImagePixels = 20_000_000;
const maxImagePages = 100;
const allowedImageTypes = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

type ParsedImage =
  | { ok: true; mimeType: string; body: Buffer }
  | { ok: false; status: 400 | 413; message: string };

async function* readRequestBody(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function parseImageRequest(request: Request): Promise<ParsedImage> {
  const contentType = request.headers.get("content-type");
  if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) {
    return Promise.resolve({
      ok: false,
      status: 400,
      message: "Upload an image using multipart/form-data.",
    });
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > maxFileSize + maxMultipartOverhead
  ) {
    return Promise.resolve({
      ok: false,
      status: 413,
      message: "Image files must be 5 MB or smaller.",
    });
  }

  const requestBody = request.body;
  if (!requestBody) {
    return Promise.resolve({
      ok: false,
      status: 400,
      message: "The image upload body is missing.",
    });
  }

  return new Promise((resolve) => {
    let fileCount = 0;
    let invalidParts = false;
    let oversized = false;
    let mimeType = "";
    const chunks: Buffer[] = [];
    const parser = Busboy({
      headers: { "content-type": contentType },
      limits: {
        files: 1,
        fields: 0,
        parts: 2,
        fileSize: maxFileSize + 1,
      },
    });
    const bodyLimiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        totalBytes += chunk.length;
        if (totalBytes > maxFileSize + maxMultipartOverhead) {
          oversized = true;
          callback(new Error("Multipart request exceeded its byte limit."));
          return;
        }
        callback(null, chunk);
      },
    });
    let totalBytes = 0;

    parser.on("file", (fieldName, stream, info) => {
      fileCount += 1;
      if (fieldName !== "image" || fileCount > 1) {
        invalidParts = true;
        stream.resume();
        return;
      }

      mimeType = info.mimeType;
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("limit", () => {
        oversized = true;
      });
    });

    parser.on("field", () => {
      invalidParts = true;
    });
    parser.on("filesLimit", () => {
      invalidParts = true;
    });
    parser.on("fieldsLimit", () => {
      invalidParts = true;
    });
    parser.on("partsLimit", () => {
      invalidParts = true;
    });

    void pipeline(
      Readable.from(readRequestBody(requestBody)),
      bodyLimiter,
      parser
    ).then(
      () => {
        if (oversized) {
          resolve({
            ok: false,
            status: 413,
            message: "Image files must be 5 MB or smaller.",
          });
        } else if (invalidParts || fileCount !== 1) {
          resolve({
            ok: false,
            status: 400,
            message: "Select exactly one image file.",
          });
        } else if (chunks.length === 0) {
          resolve({
            ok: false,
            status: 400,
            message: "The selected image is empty.",
          });
        } else {
          resolve({ ok: true, mimeType, body: Buffer.concat(chunks) });
        }
      },
      () => {
        resolve({
          ok: false,
          status: oversized ? 413 : 400,
          message: oversized
            ? "Image files must be 5 MB or smaller."
            : "The image upload form data is invalid.",
        });
      }
    );
  });
}

function isValidImageReference(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}
function isValidImageSignature(contentType: string, body: Buffer): boolean {
  if (contentType === "image/jpeg") {
    return (
      body.length >= 3 &&
      body[0] === 0xff &&
      body[1] === 0xd8 &&
      body[2] === 0xff
    );
  }

  if (contentType === "image/png") {
    return (
      body.length >= 8 &&
      body[0] === 0x89 &&
      body[1] === 0x50 &&
      body[2] === 0x4e &&
      body[3] === 0x47 &&
      body[4] === 0x0d &&
      body[5] === 0x0a &&
      body[6] === 0x1a &&
      body[7] === 0x0a
    );
  }

  return (
    contentType === "image/webp" &&
    body.length >= 12 &&
    body.toString("ascii", 0, 4) === "RIFF" &&
    body.toString("ascii", 8, 12) === "WEBP"
  );
}

async function isValidDecodedImage(
  contentType: keyof typeof allowedImageTypes,
  body: Buffer
): Promise<boolean> {
  if (!isValidImageSignature(contentType, body)) {
    return false;
  }

  const expectedFormats = {
    "image/jpeg": "jpeg",
    "image/png": "png",
    "image/webp": "webp",
  } as const;

  try {
    const options = {
      animated: true,
      failOn: "error" as const,
      limitInputPixels: maxImagePixels,
    };
    const metadata = await sharp(body, options).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.pageHeight ?? metadata.height ?? 0;
    const pages = metadata.pages ?? 1;

    if (
      metadata.format !== expectedFormats[contentType] ||
      width < 1 ||
      height < 1 ||
      width > maxImageDimension ||
      height > maxImageDimension ||
      pages > maxImagePages ||
      width * height * pages > maxImagePixels
    ) {
      return false;
    }

    await sharp(body, options).stats();
    return true;
  } catch {
    return false;
  }
}

function createCleanupToken(
  objectKey: string,
  userId: number,
  signingSecret: string
): string {
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      k: objectKey,
      u: userId,
      e: Date.now() + cleanupTokenLifetimeMs,
    }),
    "utf8"
  ).toString("base64url");
  const signature = createHmac("sha256", signingSecret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function verifyCleanupToken(
  token: unknown,
  objectKey: unknown,
  userId: number,
  signingSecret: string
): boolean {
  if (typeof token !== "string" || typeof objectKey !== "string") {
    return false;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return false;
  }

  const [payload, signature] = parts;
  const expectedSignature = createHmac("sha256", signingSecret)
    .update(payload)
    .digest("base64url");

  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expectedSignature);
  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return false;
  }

  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("v" in parsed) ||
      !("k" in parsed) ||
      !("u" in parsed) ||
      !("e" in parsed)
    ) {
      return false;
    }

    return (
      parsed.v === 1 &&
      parsed.k === objectKey &&
      parsed.u === userId &&
      typeof parsed.e === "number" &&
      Number.isSafeInteger(parsed.e) &&
      parsed.e >= Date.now()
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const user = await auth();

    if (!user) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    if (user.role !== "ADMIN") {
      return NextResponse.json(
        { message: "Forbidden: Admin access required" },
        { status: 403 }
      );
    }

    const rateLimit = await checkAdminUploadRateLimit(user.id);
    if (!rateLimit.allowed && "unavailable" in rateLimit) {
      console.error("Persistent admin upload rate limiter is unavailable.");
      return NextResponse.json(
        { message: "Image uploads are temporarily unavailable." },
        { status: 503 }
      );
    }
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { message: "Upload limit reached. Try again later." },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfter) },
        }
      );
    }

    const parsed = await parseImageRequest(request);
    if (!parsed.ok) {
      return NextResponse.json(
        { message: parsed.message },
        { status: parsed.status }
      );
    }

    const config = getImageKitConfiguration();
    const publicBase = config?.urlEndpoint ?? null;
    if (!config || !publicBase) {
      console.error("Product image upload configuration is incomplete or invalid.");
      return NextResponse.json(
        { message: "Image uploads are not configured correctly." },
        { status: 500 }
      );
    }

    if (!Object.prototype.hasOwnProperty.call(allowedImageTypes, parsed.mimeType)) {
      return NextResponse.json(
        { message: "Only JPEG, PNG, and WebP images are allowed." },
        { status: 415 }
      );
    }
    const contentType = parsed.mimeType as keyof typeof allowedImageTypes;
    if (!(await isValidDecodedImage(contentType, parsed.body))) {
      return NextResponse.json(
        { message: "The image is invalid, unsupported, or exceeds size limits." },
        { status: 415 }
      );
    }

    const fileName = `${randomUUID()}.${allowedImageTypes[contentType]}`;

    const client = new ImageKit({
      privateKey: config.privateKey,
    });

    const uploadResult = await client.files.upload({
      file: await toFile(parsed.body, fileName),
      fileName,
      folder: "/products",
    });

    if (!uploadResult.url || !uploadResult.fileId) {
      console.error("Generated product image upload response was incomplete.");
      return NextResponse.json(
        { message: "Image upload could not be completed." },
        { status: 500 }
      );
    }

    const imageUrl = new URL(uploadResult.url);
    if (
      imageUrl.origin !== config.urlEndpoint.origin ||
      imageUrl.search ||
      imageUrl.hash ||
      imageUrl.username ||
      imageUrl.password
    ) {
      console.error("Generated product image URL failed validation.");
      return NextResponse.json(
        { message: "Image upload could not be completed." },
        { status: 500 }
      );
    }

    const objectKey = uploadResult.fileId;

    const cleanupToken = createCleanupToken(
      objectKey,
      user.id,
      config.cleanupSecret
    );

    return NextResponse.json(
      {
        message: "Image uploaded successfully.",
        imageUrl: imageUrl.href,
        objectKey,
        cleanupToken,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error(
      "Product image upload failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return NextResponse.json(
      { message: "The image could not be uploaded. Please try again." },
      { status: 502 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await auth();
    if (!user) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    if (user.role !== "ADMIN") {
      return NextResponse.json(
        { message: "Forbidden: Admin access required" },
        { status: 403 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { message: "Invalid image cleanup request." },
        { status: 400 }
      );
    }

    const objectKey =
      typeof body === "object" && body !== null && "objectKey" in body
        ? body.objectKey
        : null;
    const cleanupToken =
      typeof body === "object" && body !== null && "cleanupToken" in body
        ? body.cleanupToken
        : null;
    if (!isValidImageReference(objectKey)) {
      return NextResponse.json(
        { message: "Invalid image cleanup request." },
        { status: 400 }
      );
    }

    const config = getImageKitConfiguration();
    if (!config) {
      console.error("Product image cleanup configuration is incomplete.");
      return NextResponse.json(
        { message: "Image cleanup is unavailable." },
        { status: 500 }
      );
    }

    if (
      !verifyCleanupToken(
        cleanupToken,
        objectKey,
        user.id,
        config.cleanupSecret
      )
    ) {
      return NextResponse.json(
        { message: "Invalid or expired image cleanup request." },
        { status: 403 }
      );
    }

    const client = new ImageKit({
      privateKey: config.privateKey,
      timeout: 5000,
      maxRetries: 0,
    });
    const cleanupResult = await withProductImageReferenceLock(
      async () => {
        const asset = await client.files.get(objectKey);
        const fileName = asset.url
          ? getManagedImageKitFileName(asset.url, config.urlEndpoint)
          : null;
        if (
          asset.fileId !== objectKey ||
          !asset.url ||
          !fileName ||
          asset.filePath !== `/products/${fileName}`
        ) {
          return "invalid" as const;
        }

        const existingReference = await prisma.product.findFirst({
          where: { image: asset.url },
          select: { id: true },
        });
        if (existingReference) {
          return "referenced" as const;
        }

        await client.files.delete(objectKey);
        return "deleted" as const;
      }
    );

    if (cleanupResult === "invalid") {
      return NextResponse.json(
        { message: "Invalid image cleanup request." },
        { status: 400 }
      );
    }
    if (cleanupResult === "referenced") {
      return NextResponse.json(
        { message: "This image is still used by a product." },
        { status: 409 }
      );
    }

    return NextResponse.json({ message: "Image cleanup completed." });
  } catch (error) {
    console.error(
      "Product image cleanup failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return NextResponse.json(
      { message: "Image cleanup could not be completed." },
      { status: 502 }
    );
  }
}
