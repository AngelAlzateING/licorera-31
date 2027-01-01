import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminDbSecret, getSupabaseServerClient } from "@/lib/supabase";

/**
 * /api/admin/products/[id] (Protegido)
 * - PATCH: edita precio rapido, disponibilidad (in_stock) o datos completos del producto.
 * - DELETE: elimina el producto del catalogo.
 */
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = await request.json();
    const supabase = getSupabaseServerClient();
    const secret = getAdminDbSecret();

    // Caso 1: actualizacion rapida solo de precio
    const keys = Object.keys(body);
    if (keys.length === 1 && keys[0] === "price") {
      const price = Math.max(0, Math.round(Number(body.price) || 0));
      const { data, error } = await supabase.rpc("admin_update_product_price", {
        p_secret: secret,
        p_id: id,
        p_price: price,
      });

      if (error) {
        console.error("Error RPC admin_update_product_price:", error);
        return NextResponse.json(
          { error: "No se pudo actualizar el precio." },
          { status: 500 }
        );
      }

      return NextResponse.json({ product: data });
    }

    // Caso 2: cambio rapido solo de disponibilidad (En stock / Agotado)
    if (keys.length === 1 && keys[0] === "in_stock") {
      const { data, error } = await supabase.rpc("admin_toggle_stock", {
        p_secret: secret,
        p_id: id,
        p_in_stock: Boolean(body.in_stock),
      });

      if (error) {
        console.error("Error RPC admin_toggle_stock:", error);
        return NextResponse.json(
          { error: "No se pudo cambiar el estado de stock." },
          { status: 500 }
        );
      }

      return NextResponse.json({ product: data });
    }

    // Caso 2b: actualizacion rapida de existencias numericas (stock_quantity)
    if (keys.length === 1 && keys[0] === "stock_quantity") {
      const parsedQty =
        body.stock_quantity === null ||
        body.stock_quantity === undefined ||
        String(body.stock_quantity).trim() === ""
          ? null
          : Math.max(0, Math.round(Number(body.stock_quantity) || 0));

      const { data, error } = await supabase.rpc("admin_update_stock_quantity", {
        p_secret: secret,
        p_id: id,
        p_stock_quantity: parsedQty,
      });

      if (error) {
        console.error("Error RPC admin_update_stock_quantity:", error);
        return NextResponse.json(
          { error: "No se pudieron actualizar las existencias." },
          { status: 500 }
        );
      }

      return NextResponse.json({ product: data });
    }

    // Caso 3: edicion completa del producto
    const originalPrice =
      body.original_price === null ||
      body.original_price === undefined ||
      body.original_price === ""
        ? null
        : Math.max(0, Math.round(Number(body.original_price) || 0));

    const { data, error } = await supabase.rpc("admin_upsert_product", {
      p_secret: secret,
      p_id: id,
      p_name: body.name ?? null,
      p_description: body.description ?? null,
      p_category: body.category ?? null,
      p_volume: body.volume ?? null,
      p_price:
        body.price !== undefined
          ? Math.max(0, Math.round(Number(body.price) || 0))
          : null,
      p_original_price: originalPrice,
      p_image_url: body.image_url ?? null,
      p_badge: body.badge !== undefined ? String(body.badge ?? "").trim() : null,
      p_in_stock: body.in_stock !== undefined ? Boolean(body.in_stock) : null,
      p_sort_order:
        body.sort_order !== undefined ? Math.round(Number(body.sort_order) || 0) : null,
    });

    if (error) {
      console.error("Error RPC admin_upsert_product (PATCH):", error);
      return NextResponse.json(
        { error: "No se pudo actualizar el producto." },
        { status: 500 }
      );
    }

    let finalProduct = data;
    if ("stock_quantity" in body) {
      const parsedQty =
        body.stock_quantity === null ||
        body.stock_quantity === undefined ||
        String(body.stock_quantity).trim() === ""
          ? null
          : Math.max(0, Math.round(Number(body.stock_quantity) || 0));

      const { data: updatedQty } = await supabase.rpc(
        "admin_update_stock_quantity",
        {
          p_secret: secret,
          p_id: id,
          p_stock_quantity: parsedQty,
        }
      );
      if (updatedQty) finalProduct = updatedQty;
    }

    return NextResponse.json({ product: finalProduct });
  } catch (err) {
    console.error("Error en PATCH /api/admin/products/[id]:", err);
    return NextResponse.json(
      { error: "Error procesando la solicitud." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase.rpc("admin_delete_product", {
      p_secret: getAdminDbSecret(),
      p_id: id,
    });

    if (error) {
      console.error("Error RPC admin_delete_product:", error);
      return NextResponse.json(
        { error: "No se pudo eliminar el producto." },
        { status: 500 }
      );
    }

    return NextResponse.json({ deleted: Boolean(data) });
  } catch (err) {
    console.error("Error en DELETE /api/admin/products/[id]:", err);
    return NextResponse.json(
      { error: "Error eliminando el producto." },
      { status: 500 }
    );
  }
}
