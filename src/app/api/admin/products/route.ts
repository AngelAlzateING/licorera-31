import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminDbSecret, getSupabaseServerClient } from "@/lib/supabase";

/**
 * /api/admin/products (Protegido)
 * - GET: devuelve todos los productos incluyendo `original_price` (costo de foto).
 * - POST: crea un nuevo producto usando la RPC segura `admin_upsert_product`.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) {
      return NextResponse.json(
        { error: "Error cargando productos." },
        { status: 500 }
      );
    }

    return NextResponse.json({ products: data ?? [] });
  } catch (err) {
    console.error("Error en GET /api/admin/products:", err);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const body = await request.json();
    const name = String(body.name ?? "").trim();
    const category = String(body.category ?? "Otros").trim();
    const price = Math.max(0, Math.round(Number(body.price) || 0));
    const originalPrice =
      body.original_price === null ||
      body.original_price === undefined ||
      body.original_price === ""
        ? null
        : Math.max(0, Math.round(Number(body.original_price) || 0));

    if (!name) {
      return NextResponse.json(
        { error: "El nombre del producto es obligatorio." },
        { status: 400 }
      );
    }

    const imageUrl =
      String(body.image_url ?? "").trim() || "/images/products/tapa-roja-special-750.jpg";

    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase.rpc("admin_upsert_product", {
      p_secret: getAdminDbSecret(),
      p_id: null,
      p_name: name,
      p_description: String(body.description ?? "").trim(),
      p_category: category,
      p_volume: String(body.volume ?? "").trim(),
      p_price: price,
      p_original_price: originalPrice,
      p_image_url: imageUrl,
      p_badge: body.badge ? String(body.badge).trim() : null,
      p_in_stock: body.in_stock !== false,
      p_sort_order: Number.isFinite(Number(body.sort_order))
        ? Math.round(Number(body.sort_order))
        : 99,
    });

    if (error) {
      console.error("Error RPC admin_upsert_product:", error);
      return NextResponse.json(
        { error: "No se pudo crear el producto." },
        { status: 500 }
      );
    }

    // Si se especifico una cantidad exacta de existencias, guardarla tambien
    let finalProduct = data;
    if (
      body.stock_quantity !== undefined &&
      body.stock_quantity !== null &&
      String(body.stock_quantity).trim() !== ""
    ) {
      const qty = Math.max(0, Math.round(Number(body.stock_quantity) || 0));
      const { data: updatedQty } = await supabase.rpc(
        "admin_update_stock_quantity",
        {
          p_secret: getAdminDbSecret(),
          p_id: data.id,
          p_stock_quantity: qty,
        }
      );
      if (updatedQty) finalProduct = updatedQty;
    }

    return NextResponse.json({ product: finalProduct }, { status: 201 });
  } catch (err) {
    console.error("Error en POST /api/admin/products:", err);
    return NextResponse.json(
      { error: "Error procesando la solicitud." },
      { status: 500 }
    );
  }
}
