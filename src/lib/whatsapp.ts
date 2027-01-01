import type { OrderItem } from "@/types/database";
import { formatCOP } from "@/lib/supabase";

/**
 * Utilidades para construir enlaces de WhatsApp (wa.me) con mensajes pre-redactados.
 * Por defecto usa el numero 3202272120 con indicativo de Colombia (+57).
 */
export const WHATSAPP_NUMBER = (
  process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "573202272120"
).replace(/\D/g, "");

interface BuildOrderMessageParams {
  orderCode: string;
  customerName: string;
  customerPhone?: string | null;
  notes?: string | null;
  items: OrderItem[];
  total: number;
}

/** Construye el enlace de WhatsApp con el resumen completo del pedido realizado en la tienda */
export function buildOrderWhatsAppUrl({
  orderCode,
  customerName,
  customerPhone,
  notes,
  items,
  total,
}: BuildOrderMessageParams): string {
  const lines: string[] = [
    `🍾 *NUEVO PEDIDO #${orderCode} — Especial 31 de Diciembre*`,
    "",
    `👤 *Cliente:* ${customerName}`,
  ];

  if (customerPhone && customerPhone.trim().length > 0) {
    lines.push(`📱 *Teléfono:* ${customerPhone.trim()}`);
  }

  lines.push("", "🛒 *Productos:*");

  for (const item of items) {
    const vol = item.volume ? ` (${item.volume})` : "";
    lines.push(
      `• ${item.quantity}x ${item.name}${vol} — ${formatCOP(item.subtotal)}`
    );
  }

  lines.push("", `💰 *TOTAL A PAGAR:* ${formatCOP(total)}`);

  if (notes && notes.trim().length > 0) {
    lines.push("", `📍 *Entrega / Pago / Nota:* ${notes.trim()}`);
  }

  lines.push("", "¡Gracias! Quedo atento para confirmar entrega y forma de pago 🎉");

  const encoded = encodeURIComponent(lines.join("\n"));
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encoded}`;
}

/** Construye el enlace de WhatsApp para consultar precio o disponibilidad de un producto */
export function buildInquiryWhatsAppUrl(productName?: string): string {
  const message = productName
    ? `¡Hola! 👋 Me interesa consultar el precio y disponibilidad de: *${productName}* para este 31 de diciembre.`
    : "¡Hola! 👋 Tengo una pregunta sobre los productos de la venta especial del 31 de diciembre.";
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

/** Construye un enlace directo para escribirle al cliente desde /admin */
export function buildCustomerReplyWhatsAppUrl(
  phone: string,
  orderCode: string,
  customerName: string
): string {
  const clean = phone.replace(/\D/g, "");
  const fullNumber = clean.length === 10 ? `57${clean}` : clean;
  const message = `¡Hola ${customerName}! Recibimos tu pedido *#${orderCode}* de nuestra venta especial del 31 de diciembre. Ya lo estamos preparando 🎉`;
  return `https://wa.me/${fullNumber}?text=${encodeURIComponent(message)}`;
}
