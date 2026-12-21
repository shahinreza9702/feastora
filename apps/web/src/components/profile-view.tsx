"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  AuthSessionLoading,
  AuthSessionRecovery,
} from "@/components/auth-session-status";
import { ImageUploadField } from "@/components/image-upload-field";
import { useToast } from "@/components/toast-provider";
import { dashboardApiJson } from "@/lib/dashboard";
import { useAuthSession } from "@/lib/use-auth-session";
import type { AppRole } from "@/lib/auth-client";

const labels: Record<AppRole, string> = {
  CUSTOMER: "Customer",
  MANAGER: "Manager",
  ADMIN: "Administrator",
};

interface ProfileData {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: AppRole;
  image?: string | null;
  phone: string;
  address?: string;
  businessName?: string;
  serviceArea?: string;
  businessDescription?: string;
  businessImage?: string;
  contactNumber?: string;
  businessAddress?: string;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

const imageUrlSchema = z
  .string()
  .trim()
  .max(1000, "Image URL is too long")
  .refine((value) => value === "" || isHttpUrl(value), "Enter a valid image URL");

const addressSchema = z
  .string()
  .trim()
  .max(250, "Address must be at most 250 characters")
  .refine((value) => value === "" || value.length >= 5, "Address must be at least 5 characters");

const profileFormSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
    phone: z
      .string()
      .trim()
      .min(7, "Enter a valid phone number")
      .max(25, "Phone must be at most 25 characters")
      .regex(/^[+0-9().\-\s]+$/, "Enter a valid phone number"),
    address: addressSchema,
    image: imageUrlSchema,
    businessName: z.string().trim().max(100).optional(),
    serviceArea: z.string().trim().max(120).optional(),
    businessDescription: z
      .string()
      .trim()
      .max(1000, "Business description must be at most 1000 characters")
      .optional(),
    businessImage: imageUrlSchema.optional(),
    contactNumber: z
      .string()
      .trim()
      .max(25, "Contact number must be at most 25 characters")
      .refine(
        (value) => value === "" || /^[+0-9().\-\s]{7,25}$/.test(value),
        "Enter a valid contact number",
      )
      .optional(),
    businessAddress: addressSchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.businessName !== undefined && value.businessName.length < 2) {
      context.addIssue({
        code: "custom",
        path: ["businessName"],
        message: "Business name must be at least 2 characters",
      });
    }
    if (value.serviceArea !== undefined && value.serviceArea.length < 2) {
      context.addIssue({
        code: "custom",
        path: ["serviceArea"],
        message: "Service area must be at least 2 characters",
      });
    }
  });

export function ProfileView({ role }: { role: AppRole }) {
  const router = useRouter();
  const toast = useToast();
  const { session, status, retry } = useAuthSession();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (status === "authenticated" && session?.user.role !== role) {
      router.replace("/unauthorized");
    }
  }, [role, router, session, status]);

  useEffect(() => {
    if (status !== "authenticated" || !session || session.user.role !== role) {
      return;
    }
    const controller = new AbortController();
    void dashboardApiJson<ProfileData>("/profile", { signal: controller.signal })
      .then((result) => {
        setProfile(result);
        setErrorMessage("");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const message =
            error instanceof Error ? error.message : "Profile could not be loaded.";
          setErrorMessage(message);
          toast.error(message);
        }
      });
    return () => controller.abort();
  }, [refreshKey, role, session, status, toast]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setErrorMessage("");
    setNotice("");
    const payload = {
      name: profile.name,
      phone: profile.phone,
      address: profile.address?.trim() ?? "",
      image: profile.image?.trim() ?? "",
      ...(role === "MANAGER"
        ? {
            businessName: profile.businessName?.trim() ?? "",
            serviceArea: profile.serviceArea?.trim() ?? "",
            businessDescription: profile.businessDescription?.trim() ?? "",
            businessImage: profile.businessImage?.trim() ?? "",
            contactNumber: profile.contactNumber?.trim() ?? "",
            businessAddress: profile.businessAddress?.trim() ?? "",
          }
        : {}),
    };
    const parsed = profileFormSchema.safeParse(payload);
    if (!parsed.success) {
      const message =
        parsed.error.issues[0]?.message ?? "Please check your profile details.";
      setErrorMessage(message);
      toast.error(message);
      return;
    }

    setIsSaving(true);
    try {
      const saved = await dashboardApiJson<ProfileData>("/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      setProfile(saved);
      setNotice("Your profile has been updated.");
      toast.success("Profile saved successfully.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Profile could not be saved.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }

  if (status === "error") return <AuthSessionRecovery onRetry={retry} />;
  if (status !== "authenticated" || !session || session.user.role !== role) {
    return <AuthSessionLoading message="Checking your profile..." />;
  }

  return (
    <main className="profile-page">
      <div className="profile-page__inner">
        <Link className="back-link" href={`/dashboard/${role.toLowerCase()}`}>
          <ArrowLeft aria-hidden="true" size={16} /> Dashboard
        </Link>
        <section className="profile-card">
          <span className="eyebrow">{labels[role]} account</span>
          <h1>Profile</h1>
          {errorMessage ? (
            <p className="notice notice--error" role="alert">
              {errorMessage}{" "}
              {!profile ? (
                <button
                  className="text-button"
                  onClick={() => setRefreshKey((value) => value + 1)}
                  type="button"
                >
                  Retry
                </button>
              ) : null}
            </p>
          ) : null}
          {notice ? (
            <p className="notice" role="status">
              {notice}
            </p>
          ) : null}
          {!profile && !errorMessage ? (
            <p className="notice" role="status">
              Loading profile…
            </p>
          ) : null}
          {profile ? (
            <form
              className="management-form"
              onSubmit={(event) => void saveProfile(event)}
            >
              <label>
                Name
                <input
                  autoComplete="name"
                  maxLength={100}
                  minLength={2}
                  onChange={(event) =>
                    setProfile({ ...profile, name: event.target.value })
                  }
                  required
                  value={profile.name}
                />
              </label>
              <label>
                Email
                <input readOnly value={profile.email} />
              </label>
              <p className="profile-verification">
                Email verification:{" "}
                {profile.emailVerified ? "Verified" : "Not verified"}
              </p>
              <label>
                Phone
                <input
                  autoComplete="tel"
                  maxLength={25}
                  minLength={7}
                  onChange={(event) =>
                    setProfile({ ...profile, phone: event.target.value })
                  }
                  pattern="[+0-9().\s-]+"
                  required
                  value={profile.phone}
                />
              </label>
              <label>
                Address
                <input
                  autoComplete="street-address"
                  maxLength={250}
                  onChange={(event) =>
                    setProfile({ ...profile, address: event.target.value })
                  }
                  placeholder="House, street, city"
                  value={profile.address ?? ""}
                />
              </label>
              <label>
                Profile image URL <small>Updated through upload or saved URL</small>
                <input
                  maxLength={1000}
                  onChange={(event) =>
                    setProfile({ ...profile, image: event.target.value })
                  }
                  placeholder="https://..."
                  type="url"
                  value={profile.image ?? ""}
                />
              </label>
              <ImageUploadField
                onChange={(url) =>
                  setProfile((current) =>
                    current ? { ...current, image: url } : current,
                  )
                }
                resourceType="profile"
                value={profile.image ?? ""}
              />

              {role === "MANAGER" ? (
                <>
                  <label>
                    Business name
                    <input
                      autoComplete="organization"
                      maxLength={100}
                      minLength={2}
                      onChange={(event) =>
                        setProfile({ ...profile, businessName: event.target.value })
                      }
                      required
                      value={profile.businessName ?? ""}
                    />
                  </label>
                  <label>
                    Service area
                    <input
                      maxLength={120}
                      minLength={2}
                      onChange={(event) =>
                        setProfile({ ...profile, serviceArea: event.target.value })
                      }
                      required
                      value={profile.serviceArea ?? ""}
                    />
                  </label>
                  <label>
                    Contact number
                    <input
                      autoComplete="tel"
                      maxLength={25}
                      onChange={(event) =>
                        setProfile({ ...profile, contactNumber: event.target.value })
                      }
                      placeholder="+880..."
                      value={profile.contactNumber ?? ""}
                    />
                  </label>
                  <label>
                    Business address
                    <input
                      autoComplete="street-address"
                      maxLength={250}
                      onChange={(event) =>
                        setProfile({
                          ...profile,
                          businessAddress: event.target.value,
                        })
                      }
                      value={profile.businessAddress ?? ""}
                    />
                  </label>
                  <label>
                    Business description
                    <textarea
                      maxLength={1000}
                      onChange={(event) =>
                        setProfile({
                          ...profile,
                          businessDescription: event.target.value,
                        })
                      }
                      placeholder="Tell customers about your catering team and service style."
                      rows={4}
                      value={profile.businessDescription ?? ""}
                    />
                  </label>
                  <label>
                    Business image URL
                    <input
                      maxLength={1000}
                      onChange={(event) =>
                        setProfile({
                          ...profile,
                          businessImage: event.target.value,
                        })
                      }
                      placeholder="https://..."
                      type="url"
                      value={profile.businessImage ?? ""}
                    />
                  </label>
                  <ImageUploadField
                    onChange={(url) =>
                      setProfile((current) =>
                        current ? { ...current, businessImage: url } : current,
                      )
                    }
                    resourceType="business"
                    value={profile.businessImage ?? ""}
                  />
                </>
              ) : null}
              <button className="button" disabled={isSaving} type="submit">
                {isSaving ? "Saving profile…" : "Save profile"}
              </button>
            </form>
          ) : null}
        </section>
      </div>
    </main>
  );
}
