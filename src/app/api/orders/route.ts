import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase";
import { buildOrderWhatsAppUrl } from "@/lib/whatsapp";
import type { OrderItem, PublicProduct } from "@/types/database";

/**
 * POST /api/orders
 * Recibe un pedido desde el carrito de la tienda publica (/),
 * RECALCULA los precios directamente contra Supabase (evita manipulaciones),
 * bloquea productos agotados o con precio pendiente ($0),
 * guarda el pedido via RPC segura `create_public_order` y retorna el enlace de WhatsApp.
 */
export const dynamic = "force-dynamic";

interface IncomingOrderPayload {
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  items?: Array<{ product_id?: string; quantity?: number }>;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as IncomingOrderPayload;
    const customerName = (body.customerName ?? "").trim();
    const customerPhone = (body.customerPhone ?? "").trim();
    const notes = (body.notes ?? "").trim();
    const requestedItems = Array.isArray(body.items) ? body.items : [];

    if (!customerName) {
      return NextResponse.json(
        { error: "Por favor escribe tu nombre para registrar el pedido." },
        { status: 400 }
      );
    }

    if (requestedItems.length === 0) {
      return NextResponse.json(
        { error: "Tu carrito está vacío." },
        { status: 400 }
      );
    }

    // Consolidar cantidades por product_id y validar enteros positivos
    const qtyMap = new Map<string, number>();
    for (const row of requestedItems) {
      const id = typeof row.product_id === "string" ? row.product_id.trim() : "";
      const qty = Number(row.quantity);
      if (!id || !Number.isInteger(qty) || qty <= 0 || qty > 50) {
        return NextResponse.json(
          { error: "Cantidad o producto inválido en el carrito." },
          { status: 400 }
        );
      }
      qtyMap.set(id, (qtyMap.get(id) ?? 0) + qty);
    }

    const productIds = Array.from(qtyMap.keys());
    const supabase = getSupabaseServerClient();

    // Consultar precios reales, disponibilidad y existencias vigentes desde Supabase
    const { data: dbProducts, error: fetchError } = await supabase
      .from("products")
      .select("id, name, volume, price, in_stock, stock_quantity")
      .in("id", productIds);

    if (fetchError || !dbProducts) {
      return NextResponse.json(
        { error: "Error verificando disponibilidad de productos." },
        { status: 500 }
      );
    }

    const productMap = new Map<
      string,
      Pick<PublicProduct, "id" | "name" | "volume" | "price" | "in_stock" | "stock_quantity">
    >();
    for (const p of dbProducts) {
      productMap.set(p.id, p);
    }

    const verifiedItems: OrderItem[] = [];
    let total = 0;

    for (const [id, quantity] of qtyMap.entries()) {
      const product = productMap.get(id);
      if (!product) {
        return NextResponse.json(
          { error: "Uno de los productos del carrito ya no está disponible." },
          { status: 400 }
        );
      }
      if (!product.in_stock || (product.stock_quantity !== null && product.stock_quantity <= 0)) {
        return NextResponse.json(
          { error: `"${product.name}" se agotó. Quítalo del carrito para continuar.` },
          { status: 400 }
        );
      }
      if (product.stock_quantity !== null && quantity > product.stock_quantity) {
        return NextResponse.json(
          {
            error: `Solo quedan ${product.stock_quantity} ${
              product.stock_quantity === 1 ? "unidad" : "unidades"
            } de "${product.name}". Ajusta la cantidad en tu carrito.`,
          },
          { status: 400 }
        );
      }
      if (product.price <= 0) {
        return NextResponse.json(
          { error: `"${product.name}" aún no tiene precio confirmado.` },
          { status: 400 }
        );
      }

      const subtotal = product.price * quantity;
      total += subtotal;
      verifiedItems.push({
        product_id: product.id,
        name: product.name,
        volume: product.volume,
        unit_price: product.price,
        quantity,
        subtotal,
      });
    }

    if (total < 40000) {
      return NextResponse.json(
        {
          error:
            "El pedido mínimo para domicilio a El Planchón es de $40.000 COP. Agrega más productos para continuar.",
        },
        { status: 400 }
      );
    }

    // Registrar el pedido en Supabase mediante la funcion SECURITY DEFINER
    const { data: createdOrder, error: rpcError } = await supabase.rpc(
      "create_public_order",
      {
        p_customer_name: customerName,
        p_customer_phone: customerPhone,
        p_notes: notes,
        p_items: verifiedItems,
        p_total: total,
      }
    );

    if (rpcError || !createdOrder) {
      console.error("Error RPC create_public_order:", rpcError);
      return NextResponse.json(
        { error: "No pudimos guardar el pedido en este momento." },
        { status: 500 }
      );
    }

    const whatsappUrl = buildOrderWhatsAppUrl({
      orderCode: createdOrder.order_code,
      customerName,
      customerPhone,
      notes,
      items: verifiedItems,
      total,
    });

    return NextResponse.json({
      order: createdOrder,
      whatsappUrl,
    });
  } catch (err) {
    console.error("Error en POST /api/orders:", err);
    return NextResponse.json(
      { error: "Error procesando el pedido." },
      { status: 500 }
    );
  }
}
