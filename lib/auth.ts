import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { query } from "./db";
import { getUser, type User } from "./users";

/**
 * Two kinds of credentials:
 * - Web sessions: a signed JWT in an httpOnly cookie (Genie web app).
 * - MCP bearer tokens: random opaque strings; only their SHA-256 hash is stored,
 *   so a database leak does not leak usable tokens.
 */

export const SESSION_COOKIE = "tg_session";
const SESSION_DAYS = 7;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET must be set (16+ characters)");
  return new TextEncoder().encode(s);
}

export function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function createSessionJwt(userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());
}

export async function userFromSessionJwt(jwt: string | undefined): Promise<User | null> {
  if (!jwt) return null;
  try {
    const { payload } = await jwtVerify(jwt, secret(), { algorithms: ["HS256"] });
    return payload.sub ? getUser(payload.sub) : null;
  } catch {
    return null;
  }
}

export const sessionCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_DAYS * 24 * 3600,
};

function sha256(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

/** Creates a bearer token for MCP. The plain token is returned once and never stored. */
export async function issueApiToken(userId: string, label = "mcp", ttlMinutes?: number): Promise<string> {
  const token = `tg_${randomBytes(24).toString("base64url")}`;
  await query(
    `INSERT INTO api_tokens (user_id, token_hash, label, expires_at)
     VALUES ($1, $2, $3, CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(mins => $4::int) END)`,
    [userId, sha256(token), label, ttlMinutes ?? null],
  );
  return token;
}

export async function userFromApiToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const rows = await query<{ user_id: string }>(
    `UPDATE api_tokens SET last_used_at = now()
     WHERE token_hash = $1 AND (expires_at IS NULL OR expires_at > now())
     RETURNING user_id`,
    [sha256(token)],
  );
  return rows[0] ? getUser(rows[0].user_id) : null;
}

export function bearerToken(req: Request): string | undefined {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m?.[1];
}

/** Reads the session cookie from a Request (route handlers). */
export async function userFromRequestCookie(req: Request): Promise<User | null> {
  const cookie = req.headers.get("cookie") ?? "";
  const m = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(cookie);
  return userFromSessionJwt(m ? decodeURIComponent(m[1]) : undefined);
}
