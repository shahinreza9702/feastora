"use client";

import { useEffect, useId, useState, type CSSProperties } from "react";
import { useToast } from "@/components/toast-provider";
import { authenticatedApiFetch } from "@/lib/authenticated-api";

type UploadResourceType = "package" | "category" | "profile" | "business";

interface ImageUploadResponse {
  success?: boolean;
  data?: { url?: string };
  message?: string;
}

const maxImageFileSize = 5 * 1024 * 1024;
const allowedImageTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

export function ImageUploadField({
  resourceType,
  packageId,
  value,
  onChange,
}: {
  resourceType: UploadResourceType;
  packageId?: string;
  value: string;
  onChange: (url: string) => void;
}) {
  const inputId = useId();
  const toast = useToast();
  const [previewUrl, setPreviewUrl] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  async function uploadFile(file: File): Promise<void> {
    setErrorMessage("");
    setNotice("");
    if (!allowedImageTypes.has(file.type)) {
      setErrorMessage("Use a JPEG, PNG, GIF, or WebP image.");
      toast.error("Use a JPEG, PNG, GIF, or WebP image.");
      return;
    }
    if (file.size > maxImageFileSize) {
      setErrorMessage("Image files must be 5 MB or smaller.");
      toast.error("Image files must be 5 MB or smaller.");
      return;
    }
    setPreviewUrl(URL.createObjectURL(file));
    setIsUploading(true);
    try {
      const body = new FormData();
      body.set("image", file);
      const params = new URLSearchParams({ resourceType });
      if (packageId) params.set("packageId", packageId);
      const response = await authenticatedApiFetch(
        `/media/images?${params.toString()}`,
        { method: "POST", body },
      );
      const result = (await response.json()) as ImageUploadResponse;
      if (!result.success || !result.data?.url) {
        throw new Error(result.message ?? "The image could not be uploaded.");
      }
      onChange(result.data.url);
      setNotice("Image uploaded. Save the form to apply it.");
      toast.success("Image uploaded. Save the form to apply it.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The image could not be uploaded.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsUploading(false);
    }
  }

  const preview = previewUrl || value;
  let previewStyle: CSSProperties | undefined;
  if (preview) {
    try {
      const url = new URL(preview);
      if (url.protocol === "https:" || url.protocol === "http:" || url.protocol === "blob:") {
        previewStyle = { backgroundImage: `url(${JSON.stringify(url.href)})` };
      }
    } catch {
      previewStyle = undefined;
    }
  }

  return (
    <div className="image-upload-field">
      <label className="image-upload-field__input" htmlFor={inputId}>
        <span>{isUploading ? "Uploading image..." : value ? "Replace image" : "Choose image"}</span>
        <input
          accept="image/jpeg,image/png,image/gif,image/webp"
          disabled={isUploading}
          id={inputId}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void uploadFile(file);
            event.currentTarget.value = "";
          }}
          type="file"
        />
      </label>
      <span className="image-upload-field__hint">
        JPEG, PNG, GIF, or WebP; up to 5 MB.
      </span>
      {previewStyle ? (
        <div
          aria-label={`${resourceType} image preview`}
          className="image-upload-preview"
          role="img"
          style={previewStyle}
        />
      ) : value ? (
        <p className="image-upload-field__hint">Current image URL: {value}</p>
      ) : (
        <p className="image-upload-field__empty">No image selected.</p>
      )}
      {isUploading ? (
        <p aria-live="polite" className="image-upload-field__status" role="status">
          Uploading image securely...
        </p>
      ) : null}
      {notice ? <p className="image-upload-field__success" role="status">{notice}</p> : null}
      {errorMessage ? <p className="image-upload-field__error" role="alert">{errorMessage}</p> : null}
    </div>
  );
}
