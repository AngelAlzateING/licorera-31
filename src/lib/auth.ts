import crypto from "crypto";
import { cookies } from "next/headers";

/**
 * Autenticacion sencilla y segura para el panel privado (/admin).
 * - Valida la contrasena contra la variable de entorno ADMIN_PASSWORD.
 * - Firma una cookie HttpOnly con HMAC-SHA256 usando ADMIN_SESSION_SECRET.
 * - Utiliza `timingSafeEqual` para evitar ataques de temporizacion.
 */

export const ADMIN_COOKIE_NAME = "licorera_admin_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 dias

function getSessionSecret(): string {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret) {
    throw new Error("Falta ADMIN_SESSION_SECRET en las variables de entorno.");
  }
  return secret;
}

/** Comparacion segura en tiempo constante de dos cadenas */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Verifica si la contrasena ingresada coincide con ADMIN_PASSWORD */
export function verifyAdminPassword(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || !input) return false;
  return safeEqual(input, expected);
}

/** Genera un token de sesion firmado con expiracion */
export function createSessionToken(): string {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = `admin:${expiresAt}`;
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

/** Valida la firma y vigencia de un token de sesion */
export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const lastDot = token.lastIndexOf(".");
  if (lastDot <= 0) return false;

  const payload = token.slice(0, lastDot);
  const sig = token.slice(lastDot + 1);

  const [role, expiresRaw] = payload.split(":");
  if (role !== "admin" || !expiresRaw) return false;

  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("hex");

  return safeEqual(sig, expectedSig);
}

/** Helper para Server Components y rutas API: indica si la peticion tiene sesion admin valida */
export async function isAdminAuthenticated(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
    return verifySessionToken(token);
  } catch {
    return false;
  }
}

/** Opciones estandar de seguridad para la cookie de sesion admin */
export function getAdminCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}
