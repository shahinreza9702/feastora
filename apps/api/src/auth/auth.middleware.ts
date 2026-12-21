import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { NextFunction, Request, Response } from "express";
import { ObjectId } from "mongodb";
import {
  getAuthDatabase,
  type AuthSessionRecord,
  type AuthUserRecord,
} from "./auth.ts";
import { isAuthRole, type AuthRole } from "./roles.ts";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  phone?: string;
  address?: string;
  role: AuthRole;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

function objectIdFromClaim(value: string): ObjectId | undefined {
  return /^[a-f\d]{24}$/i.test(value) ? new ObjectId(value) : undefined;
}

function getIssuer(): string {
  const value =
    process.env.BETTER_AUTH_URL?.trim() ??
    `http://localhost:${process.env.PORT ?? "5000"}`;
  return value.replace(/\/+$/, "");
}

function getJWKS(): ReturnType<typeof createRemoteJWKSet> {
  if (!jwks) {
    jwks = createRemoteJWKSet(
      new URL("/api/auth/jwks", getIssuer()),
    );
  }
  return jwks;
}

function reject(
  res: Response,
  status: 401 | 403 | 503,
  message: string,
): void {
  if (status === 401) res.setHeader("WWW-Authenticate", "Bearer");
  res.status(status).json({ success: false, message });
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const match = /^Bearer\s+([^\s]+)$/i.exec(req.get("authorization") ?? "");
  if (!match) {
    reject(res, 401, "A valid Bearer token is required");
    return;
  }

  const issuer = getIssuer();
  let payload;
  try {
    ({ payload } = await jwtVerify(match[1], getJWKS(), {
      issuer,
      audience: issuer,
      algorithms: ["EdDSA"],
    }));
  } catch (error) {
    if (error instanceof errors.JOSEError) {
      reject(res, 401, "The Bearer token is invalid or expired");
      return;
    }
    if (error instanceof TypeError) {
      reject(res, 503, "The authentication verifier is unavailable");
      return;
    }
    next(error);
    return;
  }

  const userId = payload.sub;
  const sessionId = payload.sid;
  if (
    typeof userId !== "string" ||
    typeof sessionId !== "string" ||
    payload.id !== userId ||
    typeof payload.role !== "string"
  ) {
    reject(res, 401, "The Bearer token is missing required claims");
    return;
  }

  const userObjectId = objectIdFromClaim(userId);
  const sessionObjectId = objectIdFromClaim(sessionId);
  if (!userObjectId || !sessionObjectId) {
    reject(res, 401, "The Bearer token contains an invalid identity");
    return;
  }

  try {
    const database = getAuthDatabase();
    const [user, session] = await Promise.all([
      database
        .collection<AuthUserRecord>("user")
        .findOne({ _id: userObjectId }),
      database.collection<AuthSessionRecord>("session").findOne({
        _id: sessionObjectId,
        userId: userObjectId,
        expiresAt: { $gt: new Date() },
      }),
    ]);

    if (!user || !session) {
      reject(res, 401, "The session is no longer active");
      return;
    }

    const banExpires =
      user.banExpires instanceof Date ? user.banExpires : undefined;
    if (user.banned === true && (!banExpires || banExpires > new Date())) {
      reject(res, 403, "This account is currently disabled");
      return;
    }

    if (!isAuthRole(user.role)) {
      reject(res, 403, "This account does not have an application role");
      return;
    }

    if (payload.role !== user.role) {
      reject(res, 401, "The account role changed; refresh your session");
      return;
    }

    if (
      typeof user.name !== "string" ||
      typeof user.email !== "string" ||
      typeof user.emailVerified !== "boolean"
    ) {
      reject(res, 401, "The account profile is incomplete");
      return;
    }

    req.authUser = {
      id: userId,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      image: typeof user.image === "string" ? user.image : null,
      phone: typeof user.phone === "string" ? user.phone : "",
      address: typeof user.address === "string" ? user.address : "",
      role: user.role,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles: AuthRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      reject(res, 401, "Authentication is required");
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      reject(res, 403, "You do not have permission to access this resource");
      return;
    }
    next();
  };
}
