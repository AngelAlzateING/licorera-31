/**
 * Tipos de datos compartidos entre la tienda publica (/),
 * el panel de administracion (/admin) y las rutas API.
 */

export type OrderStatus = "pendiente" | "confirmado" | "entregado" | "cancelado";

/** Producto almacenado en la tabla public.products de Supabase */
export interface Product {
  id: string;
  name: string;
  description: string;
  category: string;
  volume: string;
  /** Precio final de venta al publico en COP (0 significa precio pendiente por confirmar) */
  price: number;
  /** Precio original detectado en la foto (solo referencia interna para /admin, nunca visible en /) */
  original_price?: number | null;
  image_url: string;
  badge: string | null;
  in_stock: boolean;
  /** Existencias numericas exactas (null = disponible sin limite numerico definido) */
  stock_quantity: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** Version publica del producto enviada a la tienda (sin costo original) */
export type PublicProduct = Omit<Product, "original_price">;

/** Linea de producto guardada dentro del JSONB items de cada pedido */
export interface OrderItem {
  product_id: string;
  name: string;
  volume: string;
  unit_price: number;
  quantity: number;
  subtotal: number;
}

/** Pedido almacenado en la tabla public.orders de Supabase */
export interface Order {
  id: string;
  order_code: string;
  customer_name: string;
  customer_phone: string | null;
  notes: string | null;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  created_at: string;
}

/** Producto en el carrito del navegador */
export interface CartItem {
  product: PublicProduct;
  quantity: number;
}
