import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminDbSecret, getSupabaseServerClient } from "@/lib/supabase";
import type { Product } from "@/types/database";

/**
 * POST /api/admin/products/bulk-stock (Protegido)
 * Guarda las existencias de varios productos en un solo clic desde /admin.
 * Si un producto queda en 0, la RPC lo marca automaticamente como Agotado (in_stock = false).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      updates?: Array<{ id?: string; stock_quantity?: number | null }>;
    };
    const updates = Array.isArray(body.updates) ? body.updates : [];

    if (updates.length === 0) {
      return NextResponse.json(
        { error: "No hay existencias para actualizar." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServerClient();
    const secret = getAdminDbSecret();
    const updatedProducts: Product[] = [];

    for (const item of updates) {
      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id) continue;

      const parsedQty =
        item.stock_quantity === null || item.stock_quantity === undefined
          ? null
          : Math.max(0, Math.round(Number(item.stock_quantity) || 0));

      const { data, error } = await supabase.rpc("admin_update_stock_quantity", {
        p_secret: secret,
        p_id: id,
        p_stock_quantity: parsedQty,
      });

      if (!error && data) {
        updatedProducts.push(data as Product);
      }
    }

    return NextResponse.json({ products: updatedProducts });
  } catch (err) {
    console.error("Error en POST /api/admin/products/bulk-stock:", err);
    return NextResponse.json(
      { error: "Error guardando las existencias." },
      { status: 500 }
    );
  }
}
