import StorefrontClient from "@/components/StorefrontClient";
import { getSupabaseServerClient } from "@/lib/supabase";
import type { PublicProduct } from "@/types/database";

/**
 * Pagina principal de la tienda publica (/).
 * - Se renderiza dinamicamente en cada visita (force-dynamic) para mostrar
 *   siempre los precios y disponibilidad exactos desde Supabase.
 * - Excluye explicitamente `original_price` para nunca filtrar costos internos.
 */
export const dynamic = "force-dynamic";

export default async function HomePage() {
  let products: PublicProduct[] = [];

  try {
    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase
      .from("products")
      .select(
        "id, name, description, category, volume, price, image_url, badge, in_stock, stock_quantity, sort_order, created_at, updated_at"
      )
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (!error && data) {
      products = data as PublicProduct[];
    }
  } catch (err) {
    console.error("Error cargando catalogo inicial en /:", err);
  }

  return <StorefrontClient initialProducts={products} />;
}
