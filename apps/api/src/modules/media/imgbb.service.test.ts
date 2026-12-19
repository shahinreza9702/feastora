import assert from "node:assert/strict";
import test from "node:test";
import {
  ImageUploadError,
  MAX_IMAGE_SIZE_BYTES,
  detectImageMimeType,
  uploadImageToImgBB,
} from "./imgbb.service.ts";

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

test("image signature validation recognizes supported formats and rejects mislabeled content", () => {
  assert.equal(detectImageMimeType(png), "image/png");
  assert.equal(detectImageMimeType(Buffer.from("not an image")), undefined);
});

test("ImgBB uploads require configuration and enforce the file size limit", async () => {
  await assert.rejects(
    uploadImageToImgBB({ buffer: png, originalName: "menu.png" }, ""),
    (error: unknown) =>
      error instanceof ImageUploadError && error.status === 503,
  );
  await assert.rejects(
    uploadImageToImgBB(
      { buffer: Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1), originalName: "large.png" },
      "test-key",
    ),
    (error: unknown) =>
      error instanceof ImageUploadError && error.status === 413,
  );
  await assert.rejects(
    uploadImageToImgBB(
      { buffer: Buffer.from("plain text"), originalName: "image.png" },
      "test-key",
    ),
    (error: unknown) =>
      error instanceof ImageUploadError && error.status === 415,
  );
});

test("ImgBB upload uses a mocked provider and returns only hosted image metadata", async () => {
  let requestUrl = "";
  let requestBody = "";
  const uploaded = await uploadImageToImgBB(
    { buffer: png, originalName: "..\\menu.png" },
    "test-key",
    async (input, init) => {
      requestUrl = String(input);
      requestBody = String(init?.body);
      return new Response(
        JSON.stringify({
          success: true,
          data: { url: "https://i.ibb.co/example/menu.png", delete_url: "private" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  );

  assert.equal(new URL(requestUrl).hostname, "api.imgbb.com");
  assert.equal(new URL(requestUrl).searchParams.has("key"), true);
  assert.equal(requestBody.includes("menu.png"), true);
  assert.deepEqual(uploaded, {
    url: "https://i.ibb.co/example/menu.png",
    mimeType: "image/png",
    size: png.length,
  });
});

test("ImgBB provider failures do not expose provider response content", async () => {
  await assert.rejects(
    uploadImageToImgBB({ buffer: png, originalName: "menu.png" }, "test-key", async () =>
      new Response(
        JSON.stringify({ success: false, error: { message: "private provider data" } }),
        { status: 400 },
      ),
    ),
    (error: unknown) =>
      error instanceof ImageUploadError &&
      error.status === 502 &&
      !error.message.includes("private provider data"),
  );
});
