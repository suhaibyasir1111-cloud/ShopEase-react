import ImageKit from "@imagekit/nodejs";
import prisma from "@/app/lib/prisma";
import { Pool, type PoolClient } from "pg";

export type ImageKitConfiguration = {
  privateKey: string;
  urlEndpoint: URL;
  cleanupSecret: string;
};

const productImageLockKey = [184672031, 29137] as const;
const lockWaitLimitMs = 10_000;
const lockRetryIntervalMs = 100;

const globalForImageKit = globalThis as typeof globalThis & {
  productImageLockPool?: Pool;
};

function getProductImageLockPool(): Pool {
  if (globalForImageKit.productImageLockPool) {
    return globalForImageKit.productImageLockPool;
  }

  const connectionString =
    process.env.VERCEL === "1"
      ? process.env.DATABASE_URL
      : process.env.LOCAL_DATABASE_URL;
  if (!connectionString) {
    throw new Error("Product image reference lock database URL is unavailable.");
  }

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: lockWaitLimitMs,
  });
  globalForImageKit.productImageLockPool = pool;
  return pool;
}

export function getImageKitConfiguration(): ImageKitConfiguration | null {
  const {
    IMAGEKIT_PRIVATE_KEY: privateKey,
    IMAGEKIT_URL_ENDPOINT: urlEndpoint,
    IMAGE_CLEANUP_SECRET: cleanupSecret,
  } = process.env;

  if (!privateKey || !urlEndpoint || !cleanupSecret) {
    return null;
  }

  const publicBase = getPublicBaseUrl(urlEndpoint);
  if (!publicBase) {
    return null;
  }

  return { privateKey, urlEndpoint: publicBase, cleanupSecret };
}

function getPublicBaseUrl(value: string): URL | null {
  try {
    const publicBase = new URL(value);
    const localDevelopmentHttp =
      process.env.NODE_ENV === "development" &&
      publicBase.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(publicBase.hostname);

    if (
      (publicBase.protocol !== "https:" && !localDevelopmentHttp) ||
      publicBase.username ||
      publicBase.password ||
      publicBase.search ||
      publicBase.hash
    ) {
      return null;
    }

    return publicBase;
  } catch {
    return null;
  }
}

export function getManagedImageKitFileName(
  imageUrl: string,
  urlEndpoint: URL
): string | null {
  try {
    const parsedUrl = new URL(imageUrl);
    if (
      parsedUrl.origin !== urlEndpoint.origin ||
      parsedUrl.search ||
      parsedUrl.hash ||
      parsedUrl.username ||
      parsedUrl.password
    ) {
      return null;
    }

    const endpointPath = urlEndpoint.pathname.replace(/\/+$/, "");
    const pathPrefix = `${endpointPath}/products/`;
    if (!parsedUrl.pathname.startsWith(pathPrefix)) {
      return null;
    }

    const relativePath = parsedUrl.pathname.slice(endpointPath.length);
    const match =
      /^\/products\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp))$/i.exec(
        relativePath
      );
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

async function cleanupImageKitAssetIfUnused(imageUrl: string): Promise<void> {
  const configuration = getImageKitConfiguration();
  if (!configuration) {
    return;
  }

  const fileName = getManagedImageKitFileName(
    imageUrl,
    configuration.urlEndpoint
  );
  if (!fileName) {
    return;
  }

  try {
    const existingReference = await prisma.product.findFirst({
      where: { image: imageUrl },
      select: { id: true },
    });
    if (existingReference) {
      return;
    }

    const client = new ImageKit({
      privateKey: configuration.privateKey,
      timeout: 5000,
      maxRetries: 0,
    });
    const assets = await client.assets.list({
      type: "file",
      limit: 2,
      searchQuery: `name="${fileName}" AND path="/products/"`,
    });
    const matchingAssets = assets.filter(
      (asset): asset is ImageKit.File =>
        asset.type === "file" &&
        asset.name === fileName &&
        asset.filePath === `/products/${fileName}` &&
        asset.url === imageUrl &&
        typeof asset.fileId === "string"
    );

    if (matchingAssets.length !== 1) {
      return;
    }

    const latestReference = await prisma.product.findFirst({
      where: { image: imageUrl },
      select: { id: true },
    });
    if (latestReference) {
      return;
    }

    const fileId = matchingAssets[0].fileId;
    if (fileId) {
      await client.files.delete(fileId);
    }
  } catch (error) {
    console.error(
      "ImageKit asset cleanup failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
  }
}

export async function withProductImageReferenceLock<T>(
  operation: (cleanupImage: (imageUrl: string) => Promise<void>) => Promise<T>
): Promise<T> {
  const client: PoolClient = await getProductImageLockPool().connect();
  let transactionStarted = false;
  let lockAcquired = false;
  let clientReleased = false;
  let operationSucceeded = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const deadline = Date.now() + lockWaitLimitMs;
    while (!lockAcquired) {
      const result = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock($1, $2) AS locked",
        [...productImageLockKey]
      );
      lockAcquired = result.rows[0]?.locked === true;
      if (!lockAcquired) {
        if (Date.now() >= deadline) {
          throw new Error("Product image reference lock wait timed out.");
        }
        await new Promise((resolve) => setTimeout(resolve, lockRetryIntervalMs));
      }
    }

    const result = await operation(cleanupImageKitAssetIfUnused);
    operationSucceeded = true;
    return result;
  } finally {
    if (lockAcquired) {
      try {
        await client.query(
          "SELECT pg_advisory_unlock($1, $2)",
          [...productImageLockKey]
        );
      } catch (error) {
        client.release(true);
        clientReleased = true;
        console.error(
          "Product image reference lock connection discarded:",
          error instanceof Error ? error.name : "Unknown error"
        );
      }
    }

    if (!clientReleased) {
      try {
        if (transactionStarted) {
          await client.query(operationSucceeded ? "COMMIT" : "ROLLBACK");
        }
      } catch (error) {
        client.release(true);
        clientReleased = true;
        console.error(
          "Product image reference lock transaction failed:",
          error instanceof Error ? error.name : "Unknown error"
        );
      }
    }

    if (!clientReleased) {
      client.release();
    }
  }
}