import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminDbSecret, getSupabaseServerClient } from "@/lib/supabase";

/**
 * GET /api/admin/orders (Protegido)
 * Lista los pedidos recibidos desde la tienda publica (ordenados del mas reciente al mas antiguo).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase.rpc("admin_list_orders", {
      p_secret: getAdminDbSecret(),
    });

    if (error) {
      console.error("Error RPC admin_list_orders:", error);
      return NextResponse.json(
        { error: "Error cargando pedidos." },
        { status: 500 }
      );
    }

    return NextResponse.json({ orders: data ?? [] });
  } catch (err) {
    console.error("Error en GET /api/admin/orders:", err);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}
