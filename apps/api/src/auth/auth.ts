import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin, jwt } from "better-auth/plugins";
import { MongoClient, type Db, type Document, type ObjectId } from "mongodb";
import { authAccessControl, authRoles } from "./roles.ts";

export class AuthConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigurationError";
  }
}

async function createAuth() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new AuthConfigurationError("MONGODB_URI is required for authentication");
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
  try {
    await client.connect();
    const baseURL = (
      process.env.BETTER_AUTH_URL?.trim() ??
      `http://localhost:${process.env.PORT ?? "5000"}`
    ).replace(/\/+$/, "");
    if (process.env.NODE_ENV === "production" && !process.env.BETTER_AUTH_URL) {
      throw new AuthConfigurationError(
        "BETTER_AUTH_URL must be configured in production",
      );
    }
    try {
      const parsedURL = new URL(baseURL);
      if (parsedURL.protocol !== "http:" && parsedURL.protocol !== "https:") {
        throw new Error("Unsupported protocol");
      }
    } catch {
      throw new AuthConfigurationError("BETTER_AUTH_URL must be a valid HTTP URL");
    }

    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret || secret.length < 32) {
      throw new AuthConfigurationError(
        "BETTER_AUTH_SECRET must be configured with at least 32 characters",
      );
    }

    const trustedOrigins = [
      ...new Set([
        ...(process.env.WEB_ORIGIN ?? "http://localhost:3000")
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
        baseURL,
      ]),
    ];
    const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    const cookieDomain = process.env.AUTH_COOKIE_DOMAIN?.trim();
    const isProduction = process.env.NODE_ENV === "production";

    const cookieSameSite = (isProduction ? "none" : "lax") as "none" | "lax";
    const cookieSecure = isProduction;

    const advancedConfig = {
      defaultCookieAttributes: {
        httpOnly: true,
        secure: cookieSecure,
        // Separate web/API domains (cross-origin deployments) require SameSite=None so the
        // session cookie is sent on cross-origin fetch requests such as useSession().
        // SameSite=None requires Secure, which is enforced on HTTPS origins.
        sameSite: cookieSameSite,
      },
      ...(cookieDomain
        ? {
            crossSubDomainCookies: {
              enabled: true,
              domain: cookieDomain,
            },
          }
        : {}),
    };

    const auth = betterAuth({
      appName: "Feastora",
      baseURL,
      basePath: "/api/auth",
      secret,
      trustedOrigins,
      database: mongodbAdapter(client.db(), {
        client,
        transaction: false,
      }),
      emailAndPassword: {
        enabled: true,
        minPasswordLength: 12,
        maxPasswordLength: 128,
      },
      user: {
        additionalFields: {
          phone: {
            type: "string",
            required: false,
            defaultValue: "",
          },
          address: {
            type: "string",
            required: false,
            defaultValue: "",
          },
        },
      },
      advanced: advancedConfig,
      plugins: [
        admin({
          ac: authAccessControl,
          roles: authRoles,
          defaultRole: "CUSTOMER",
          adminRoles: ["ADMIN"],
        }),
        jwt({
          jwks: {
            rotationInterval: 60 * 60 * 24 * 30,
            gracePeriod: 60 * 60 * 24 * 30,
          },
          jwt: {
            issuer: baseURL,
            audience: baseURL,
            expirationTime: "15m",
            definePayload: ({ user, session }) => ({
              id: user.id,
              email: user.email,
              role: user.role ?? "CUSTOMER",
              sid: session.id,
            }),
          },
        }),
      ],
      ...(googleClientId && googleClientSecret
        ? {
            socialProviders: {
              google: {
                clientId: googleClientId,
                clientSecret: googleClientSecret,
              },
            },
          }
        : {}),
      hooks: {
        before: createAuthMiddleware(async (context) => {
          if (context.path !== "/sign-up/email") return;

          const password = context.body?.password;
          if (
            typeof password !== "string" ||
            !/[a-z]/.test(password) ||
            !/[A-Z]/.test(password) ||
            !/[0-9]/.test(password) ||
            !/[^A-Za-z0-9]/.test(password)
          ) {
            throw new APIError("BAD_REQUEST", {
              message:
                "Password must include lowercase and uppercase letters, a number, and a symbol",
            });
          }

          const phone = context.body?.phone;
          if (
            typeof phone !== "string" ||
            !/^[+0-9().\-\s]{7,25}$/.test(phone.trim())
          ) {
            throw new APIError("BAD_REQUEST", {
              message: "A valid contact phone number is required",
            });
          }

          const address = context.body?.address;
          if (
            typeof address !== "string" ||
            address.trim().length < 5 ||
            address.trim().length > 250
          ) {
            throw new APIError("BAD_REQUEST", {
              message: "A contact address is required",
            });
          }
        }),
      },
    });

    authMongoClient = client;
    return auth;
  } catch (error) {
    await client.close();
    throw error;
  }
}

type AuthInstance = Awaited<ReturnType<typeof createAuth>>;

let authMongoClient: MongoClient | undefined;
let authPromise: Promise<AuthInstance> | undefined;

export async function getAuth(): Promise<AuthInstance> {
  if (!authPromise) {
    authPromise = createAuth();
  }

  try {
    return await authPromise;
  } catch (error) {
    authPromise = undefined;
    throw error;
  }
}

export interface AuthUserRecord extends Document {
  _id: ObjectId;
  name?: string;
  email?: string;
  emailVerified?: boolean;
  image?: string | null;
  phone?: string;
  address?: string;
  role?: string;
  banned?: boolean | null;
  banExpires?: Date | null;
}

export interface AuthSessionRecord extends Document {
  _id: ObjectId;
  userId: ObjectId;
  expiresAt: Date;
}

export function getAuthDatabase(): Db {
  const database = authMongoClient?.db();
  if (!database) {
    throw new AuthConfigurationError("The authentication database is not connected");
  }
  return database;
}

export async function closeAuthDatabase(): Promise<void> {
  const client = authMongoClient;
  authMongoClient = undefined;
  if (client) await client.close();
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}
