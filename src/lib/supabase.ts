import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Conexion centralizada con Supabase.
 * - `getSupabaseClient()`: cliente para el navegador (lectura publica y Realtime).
 * - `getSupabaseServerClient()`: cliente para rutas API y Server Components sin cache.
 * - `formatCOP()`: formatea valores enteros a pesos colombianos ($40.000).
 */

let browserClient: SupabaseClient | null = null;

function getSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY en las variables de entorno."
    );
  }

  return { url, anonKey };
}

/** Cliente singleton para el navegador (usado por la tienda publica y Supabase Realtime) */
export function getSupabaseClient(): SupabaseClient {
  if (typeof window === "undefined") {
    return getSupabaseServerClient();
  }

  if (!browserClient) {
    const { url, anonKey } = getSupabaseEnv();
    browserClient = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return browserClient;
}

/** Cliente del servidor que fuerza `cache: 'no-store'` para no servir precios antiguos */
export function getSupabaseServerClient(): SupabaseClient {
  const { url, anonKey } = getSupabaseEnv();
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store",
        }),
    },
  });
}

/** Secreto interno que autoriza los RPC de administracion en Supabase (solo servidor) */
export function getAdminDbSecret(): string {
  const secret = process.env.ADMIN_DB_SECRET;
  if (!secret) {
    throw new Error("Falta ADMIN_DB_SECRET en las variables de entorno del servidor.");
  }
  return secret;
}

/** Formatea un numero entero en pesos colombianos. Ejemplo: 40500 -> "$40.500" */
export function formatCOP(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `$${new Intl.NumberFormat("es-CO", {
    maximumFractionDigits: 0,
  }).format(safe)}`;
}
