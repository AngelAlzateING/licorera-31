import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminDbSecret, getSupabaseServerClient } from "@/lib/supabase";
import type { Product } from "@/types/database";

/**
 * POST /api/admin/products/bulk-prices (Protegido)
 * Permite guardar varios precios pendientes en un solo clic desde /admin.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      updates?: Array<{ id?: string; price?: number }>;
    };
    const updates = Array.isArray(body.updates) ? body.updates : [];

    if (updates.length === 0) {
      return NextResponse.json(
        { error: "No hay precios para actualizar." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServerClient();
    const secret = getAdminDbSecret();
    const updatedProducts: Product[] = [];

    for (const item of updates) {
      const id = typeof item.id === "string" ? item.id.trim() : "";
      const price = Math.round(Number(item.price) || 0);
      if (!id || price <= 0) continue;

      const { data, error } = await supabase.rpc("admin_update_product_price", {
        p_secret: secret,
        p_id: id,
        p_price: price,
      });

      if (!error && data) {
        updatedProducts.push(data as Product);
      }
    }

    return NextResponse.json({ products: updatedProducts });
  } catch (err) {
    console.error("Error en POST /api/admin/products/bulk-prices:", err);
    return NextResponse.json(
      { error: "Error guardando los precios." },
      { status: 500 }
    );
  }
}
