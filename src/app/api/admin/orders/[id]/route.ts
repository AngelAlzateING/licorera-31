import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminDbSecret, getSupabaseServerClient } from "@/lib/supabase";

/**
 * PATCH /api/admin/orders/[id] (Protegido)
 * Cambia el estado de un pedido: pendiente | confirmado | entregado | cancelado.
 */
export const dynamic = "force-dynamic";

const ALLOWED_STATUS = new Set([
  "pendiente",
  "confirmado",
  "entregado",
  "cancelado",
]);

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = (await request.json()) as { status?: string };
    const status = String(body.status ?? "").trim();

    if (!ALLOWED_STATUS.has(status)) {
      return NextResponse.json(
        { error: "Estado de pedido inválido." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase.rpc("admin_update_order_status", {
      p_secret: getAdminDbSecret(),
      p_id: id,
      p_status: status,
    });

    if (error) {
      console.error("Error RPC admin_update_order_status:", error);
      return NextResponse.json(
        { error: "No se pudo actualizar el estado del pedido." },
        { status: 500 }
      );
    }

    return NextResponse.json({ order: data });
  } catch (err) {
    console.error("Error en PATCH /api/admin/orders/[id]:", err);
    return NextResponse.json(
      { error: "Error procesando la solicitud." },
      { status: 500 }
    );
  }
}
