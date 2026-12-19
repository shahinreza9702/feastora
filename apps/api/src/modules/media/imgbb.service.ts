export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const providerTimeoutMs = 15_000;

export class ImageUploadError extends Error {
  readonly status: 400 | 413 | 415 | 502 | 503 | 504;

  constructor(
    message: string,
    status: 400 | 413 | 415 | 502 | 503 | 504,
  ) {
    super(message);
    this.name = "ImageUploadError";
    this.status = status;
  }
}

export interface ImageUploadInput {
  buffer: Buffer;
  originalName: string;
}

export interface HostedImage {
  url: string;
  mimeType: string;
  size: number;
}

export function detectImageMimeType(buffer: Buffer): string | undefined {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 6 &&
    ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))
  ) {
    return "image/gif";
  }
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return undefined;
}

function assertUploadInput(file: ImageUploadInput): string {
  if (!Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new ImageUploadError("Select an image file to upload.", 400);
  }
  if (file.buffer.length > MAX_IMAGE_SIZE_BYTES) {
    throw new ImageUploadError("Image files must be 5 MB or smaller.", 413);
  }
  const mimeType = detectImageMimeType(file.buffer);
  if (!mimeType) {
    throw new ImageUploadError(
      "Use a valid JPEG, PNG, GIF, or WebP image file.",
      415,
    );
  }
  return mimeType;
}

function safeFileName(value: string): string {
  const name = value
    .replace(/[\\/]/g, "/")
    .split("/")
    .pop()
    ?.replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 120);
  return name || "caterpro-image";
}

function providerImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      (url.hostname !== "ibb.co" && !url.hostname.endsWith(".ibb.co"))
    ) {
      return undefined;
    }
    return url.toString();
  } catch {
    return undefined;
  }
}

export async function uploadImageToImgBB(
  file: ImageUploadInput,
  apiKey: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<HostedImage> {
  if (!apiKey?.trim()) {
    throw new ImageUploadError(
      "Image uploads are not configured. Set IMGBB_API_KEY on the API server.",
      503,
    );
  }
  const mimeType = assertUploadInput(file);
  const body = new URLSearchParams({
    image: file.buffer.toString("base64"),
    name: safeFileName(file.originalName),
  });
  const endpoint = new URL("https://api.imgbb.com/1/upload");
  endpoint.searchParams.set("key", apiKey.trim());

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), providerTimeoutMs);
  let response: Response;
  let result: unknown;
  try {
    response = await fetcher(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: controller.signal,
    });
    try {
      result = await response.json();
    } catch {
      throw new ImageUploadError(
        "The image hosting service returned an invalid response.",
        502,
      );
    }
  } catch (error) {
    if (error instanceof ImageUploadError) throw error;
    if (controller.signal.aborted) {
      throw new ImageUploadError("Image upload timed out. Please try again.", 504);
    }
    throw new ImageUploadError(
      "The image hosting service could not be reached. Please try again.",
      502,
    );
  } finally {
    clearTimeout(timeout);
  }

  if (
    !response.ok ||
    typeof result !== "object" ||
    result === null ||
    !("success" in result) ||
    result.success !== true ||
    !("data" in result) ||
    typeof result.data !== "object" ||
    result.data === null
  ) {
    throw new ImageUploadError(
      "The image hosting service could not store this image.",
      502,
    );
  }

  const url = providerImageUrl(
    "url" in result.data ? result.data.url : undefined,
  );
  if (!url) {
    throw new ImageUploadError(
      "The image hosting service returned an invalid image URL.",
      502,
    );
  }
  return { url, mimeType, size: file.buffer.length };
}
