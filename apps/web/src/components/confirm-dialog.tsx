"use client";

import { useEffect, useId, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  busy = false,
  destructive = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, onClose, open]);

  if (!open) return null;

  return (
    <div
      className="confirm-dialog"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      role="presentation"
    >
      <section
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        className="confirm-dialog__panel"
        role="dialog"
      >
        <span className="eyebrow">Please confirm</span>
        <h2 id={titleId}>{title}</h2>
        {description ? (
          <div className="confirm-dialog__description" id={descriptionId}>
            {description}
          </div>
        ) : null}
        <div className="confirm-dialog__actions">
          <Button disabled={busy} onClick={onClose} type="button" variant="outline">
            {cancelLabel}
          </Button>
          <Button
            disabled={busy}
            onClick={onConfirm}
            type="button"
            variant={destructive ? "destructive" : "default"}
          >
            {busy ? (
              <>
                <LoaderCircle aria-hidden="true" className="auth-spinner" size={16} />
                Working…
              </>
            ) : (
              confirmLabel
            )}
          </Button>
        </div>
      </section>
    </div>
  );
}
