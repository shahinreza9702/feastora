import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = {
  title: "Sign in | CaterPro",
  description: "Sign in to your CaterPro account.",
};

export default function LoginPage() {
  return <AuthForm mode="login" />;
}
