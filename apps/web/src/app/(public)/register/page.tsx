import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = {
  title: "Create an account | CaterPro",
  description: "Create your CaterPro account.",
};

export default function RegisterPage() {
  return <AuthForm mode="register" />;
}
