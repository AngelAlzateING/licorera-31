import AdminDashboardClient from "@/components/AdminDashboardClient";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminDbSecret, getSupabaseServerClient } from "@/lib/supabase";
import type { Order, Product } from "@/types/database";

/**
 * Pagina privada de administracion (/admin).
 * - Si el propietario ya inicio sesion (cookie HttpOnly valida), carga en el servidor
 *   los productos (incluyendo `original_price` de las fotos) y los pedidos recibidos.
 * - Si no ha iniciado sesion, muestra solo la pantalla de acceso con contrasena.
 */
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const authenticated = await isAdminAuthenticated();

  let initialProducts: Product[] = [];
  let initialOrders: Order[] = [];

  if (authenticated) {
    try {
      const supabase = getSupabaseServerClient();
      const [productsRes, ordersRes] = await Promise.all([
        supabase
          .from("products")
          .select("*")
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true }),
        supabase.rpc("admin_list_orders", {
          p_secret: getAdminDbSecret(),
        }),
      ]);

      if (!productsRes.error && productsRes.data) {
        initialProducts = productsRes.data as Product[];
      }
      if (!ordersRes.error && ordersRes.data) {
        initialOrders = ordersRes.data as Order[];
      }
    } catch (err) {
      console.error("Error cargando datos iniciales en /admin:", err);
    }
  }

  return (
    <AdminDashboardClient
      initialAuthenticated={authenticated}
      initialProducts={initialProducts}
      initialOrders={initialOrders}
    />
  );
}
