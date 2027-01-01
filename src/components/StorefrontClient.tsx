"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  MessageCircle,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { formatCOP, getSupabaseClient } from "@/lib/supabase";
import { buildInquiryWhatsAppUrl } from "@/lib/whatsapp";
import type { CartItem, PublicProduct } from "@/types/database";

/**
 * Componente cliente de la tienda publica (/).
 *
 * Funciones principales:
 * 1. Suscripcion en tiempo real (Supabase Realtime) a la tabla `public.products`:
 *    si cambias un precio o marcas un producto como "Agotado" en /admin,
 *    la tienda del cliente se actualiza al instante sin recargar la pagina.
 * 2. Buscador y filtros por categoria.
 * 3. Carrito de compras desplegable persistido en localStorage.
 * 4. Flujo hibrido de pedido: guarda la orden en Supabase (/api/orders) y abre
 *    WhatsApp (+57 320 227 2120) con el resumen formateado listo para enviar.
 */

const CART_STORAGE_KEY = "licorera31_cart_v1";
const MIN_ORDER_COP = 40000;

/**
 * Calcula a cuanto suelen vender cada producto en el evento (El Planchón),
 * donde inflan los precios. Sirve como comparacion visual para mostrar
 * cuanto ahorra el cliente comprando con nosotros.
 */
function getPlanchonPrice(price: number): number {
  if (price <= 0) return 0;
  // Productos economicos ($1.000 a $10.000): solo +$1.000 o +$2.000
  if (price >= 1000 && price <= 10000) {
    return price <= 5000 ? price + 1000 : price + 2000;
  }
  if (price < 15000) {
    const raw = Math.max(price * 1.45, price + 4000);
    return Math.ceil(raw / 1000) * 1000;
  }
  const raw = Math.max(price * 1.45, price + 15000);
  return Math.ceil(raw / 5000) * 5000;
}

interface StorefrontClientProps {
  initialProducts: PublicProduct[];
}

interface CompletedOrder {
  orderCode: string;
  whatsappUrl: string;
  total: number;
  customerName: string;
}

export default function StorefrontClient({
  initialProducts,
}: StorefrontClientProps) {
  // Catalogo vivo de productos (se sincroniza con Supabase Realtime)
  const [products, setProducts] = useState<PublicProduct[]>(initialProducts);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Todos");
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  // Estado del carrito y panel desplegable
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Formulario de checkout rapido para WhatsApp
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<CompletedOrder | null>(
    null
  );

  // Aviso discreto al agregar un producto
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // 1. Cargar carrito guardado en el celular del cliente
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CART_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Array<{
          productId: string;
          quantity: number;
        }>;
        const reconstructed: CartItem[] = [];
        for (const row of parsed) {
          const match = initialProducts.find((p) => p.id === row.productId);
          if (match && match.in_stock && match.price > 0 && row.quantity > 0) {
            reconstructed.push({ product: match, quantity: row.quantity });
          }
        }
        setCart(reconstructed);
      }
    } catch {
      // Si localStorage falla o esta vacio, continuamos con carrito vacio
    } finally {
      setCartHydrated(true);
    }
  }, [initialProducts]);

  // Guardar cambios del carrito en localStorage
  useEffect(() => {
    if (!cartHydrated) return;
    try {
      const compact = cart.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
      }));
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, [cart, cartHydrated]);

  // 2. Sincronizar precios y stock en vivo con Supabase Realtime
  useEffect(() => {
    const supabase = getSupabaseClient();

    // Actualiza un producto especifico si llega un evento desde /admin
    const refreshFromApi = async () => {
      try {
        const res = await fetch("/api/products", { cache: "no-store" });
        if (!res.ok) return;
        const payload = (await res.json()) as { products: PublicProduct[] };
        if (Array.isArray(payload.products)) {
          setProducts(payload.products);
        }
      } catch {
        // Silencioso para no interrumpir la navegacion
      }
    };

    const channel = supabase
      .channel("licorera31-products-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        () => {
          void refreshFromApi();
        }
      )
      .subscribe();

    // Respaldo: refrescar si el usuario vuelve a la pestana desde WhatsApp
    const handleFocus = () => {
      void refreshFromApi();
    };
    window.addEventListener("focus", handleFocus);

    return () => {
      window.removeEventListener("focus", handleFocus);
      void supabase.removeChannel(channel);
    };
  }, []);

  // Mantener el carrito alineado con el precio, disponibilidad y existencias mas recientes
  useEffect(() => {
    setCart((prev) =>
      prev
        .map((item) => {
          const latest = products.find((p) => p.id === item.product.id);
          if (!latest || !latest.in_stock || latest.price <= 0) return null;
          if (latest.stock_quantity !== null && latest.stock_quantity <= 0) {
            return null;
          }
          const maxQty =
            latest.stock_quantity !== null
              ? Math.min(latest.stock_quantity, 50)
              : 50;
          return {
            product: latest,
            quantity: Math.min(item.quantity, maxQty),
          };
        })
        .filter((item): item is CartItem => item !== null)
    );
  }, [products]);

  // Categorias unicas disponibles
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return ["Todos", ...Array.from(set)];
  }, [products]);

  // Estadisticas de escasez y urgencia para motivar la compra de lo que queda
  const stockInsights = useMemo(() => {
    const soldOut = products.filter(
      (p) => !p.in_stock || (p.stock_quantity !== null && p.stock_quantity <= 0)
    );
    const available = products.filter(
      (p) => p.in_stock && (p.stock_quantity === null || p.stock_quantity > 0)
    );
    const lowStock = available
      .filter((p) => p.stock_quantity !== null && p.stock_quantity <= 5)
      .sort((a, b) => (a.stock_quantity ?? 99) - (b.stock_quantity ?? 99));
    return {
      soldOutCount: soldOut.length,
      availableCount: available.length,
      lowStock,
    };
  }, [products]);

  // Filtrado por categoria, disponibilidad y busqueda
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const isOut =
        !p.in_stock || (p.stock_quantity !== null && p.stock_quantity <= 0);
      if (onlyAvailable && isOut) return false;
      const matchesCategory =
        selectedCategory === "Todos" || p.category === selectedCategory;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.volume.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [products, searchQuery, selectedCategory, onlyAvailable]);

  // Totales del carrito
  const totalItems = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );
  const totalCOP = useMemo(
    () => cart.reduce((acc, item) => acc + item.product.price * item.quantity, 0),
    [cart]
  );
  const totalPlanchonCOP = useMemo(
    () =>
      cart.reduce(
        (acc, item) => acc + getPlanchonPrice(item.product.price) * item.quantity,
        0
      ),
    [cart]
  );
  const totalSavingsCOP = Math.max(0, totalPlanchonCOP - totalCOP);

  // Obtener cantidad actual de un producto en el carrito
  const getQtyInCart = (productId: string) =>
    cart.find((item) => item.product.id === productId)?.quantity ?? 0;

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2200);
  };

  // Agregar al carrito respetando existencias disponibles
  const addToCart = (product: PublicProduct) => {
    if (!product.in_stock || product.price <= 0) return;
    if (product.stock_quantity !== null && product.stock_quantity <= 0) return;

    const maxQty =
      product.stock_quantity !== null
        ? Math.min(product.stock_quantity, 50)
        : 50;
    const currentQty = getQtyInCart(product.id);
    if (currentQty >= maxQty) {
      showToast(`Máximo disponible: ${maxQty} ${maxQty === 1 ? "unidad" : "unidades"}`);
      return;
    }

    setCompletedOrder(null);
    setOrderError(null);
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: Math.min(item.quantity + 1, maxQty) }
            : item
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    showToast(`Agregado: ${product.name}`);
  };

  // Cambiar cantidad en el carrito (respetando el limite de existencias)
  const updateQuantity = (productId: string, delta: number) => {
    setOrderError(null);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const maxQty =
            item.product.stock_quantity !== null
              ? Math.min(item.product.stock_quantity, 50)
              : 50;
          const nextQty = Math.min(item.quantity + delta, maxQty);
          return { ...item, quantity: nextQty };
        })
        .filter((item) => item.quantity > 0)
    );
  };

  // Eliminar producto del carrito
  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  // Enviar pedido: guarda en Supabase y abre WhatsApp con el mensaje formateado
  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;

    const trimmedName = customerName.trim();
    if (!trimmedName) {
      setOrderError("Escribe tu nombre para poder identificar tu pedido.");
      return;
    }

    if (totalCOP < MIN_ORDER_COP) {
      setOrderError(
        `El pedido mínimo es de ${formatCOP(MIN_ORDER_COP)}. Te faltan ${formatCOP(
          MIN_ORDER_COP - totalCOP
        )} para poder pedir.`
      );
      return;
    }

    setIsSubmitting(true);
    setOrderError(null);

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: trimmedName,
          customerPhone: customerPhone.trim(),
          notes: notes.trim(),
          items: cart.map((item) => ({
            product_id: item.product.id,
            quantity: item.quantity,
          })),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        setOrderError(data.error || "No pudimos procesar tu pedido.");
        return;
      }

      const orderSummary: CompletedOrder = {
        orderCode: data.order.order_code,
        whatsappUrl: data.whatsappUrl,
        total: data.order.total,
        customerName: trimmedName,
      };

      setCompletedOrder(orderSummary);
      setCart([]);
      try {
        window.localStorage.removeItem(CART_STORAGE_KEY);
      } catch {
        // Ignorar
      }

      // Intentar abrir WhatsApp automaticamente (si el celular bloquea el popup, queda el boton grande)
      window.open(data.whatsappUrl, "_blank", "noopener,noreferrer");
    } catch {
      setOrderError("Error de conexión. Revisa tu internet e intenta de nuevo.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen pb-28 sm:pb-16">
      {/* Encabezado fijo superior */}
      <header className="sticky top-0 z-40 border-b border-[#D4AF37]/15 bg-[#090807]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-gradient-to-br from-[#D4AF37]/25 to-[#141210] text-[#F3D37A] shadow-inner">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <span className="block font-display text-xl font-bold leading-none tracking-tight text-[#FAF7F2]">
                Licorera <span className="text-[#F3D37A]">31</span>
              </span>
              <span className="mt-0.5 block text-[11px] font-medium uppercase tracking-[0.18em] text-[#D4AF37]/90">
                Especial Fin de Año
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="relative flex items-center gap-2 rounded-full border border-[#D4AF37]/40 bg-[#141210] px-4 py-2 text-sm font-semibold text-[#FAF7F2] transition hover:border-[#F3D37A] hover:bg-[#1E1A16] active:scale-95"
            aria-label="Abrir carrito de compras"
          >
            <ShoppingBag className="h-4 w-4 text-[#F3D37A]" />
            <span className="hidden sm:inline">Pedido</span>
            {totalItems > 0 ? (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D4AF37] px-1.5 text-xs font-bold text-[#090807]">
                {totalItems}
              </span>
            ) : (
              <span className="text-xs text-[#A89F91]">0</span>
            )}
          </button>
        </div>
      </header>

      {/* Seccion Hero festiva de alta conversion */}
      <section className="mx-auto max-w-6xl px-4 pb-6 pt-8 sm:px-6 sm:pb-10 sm:pt-12">
        <div className="relative overflow-hidden rounded-3xl border border-[#D4AF37]/20 bg-gradient-to-br from-[#191510] via-[#110F0C] to-[#0B0A08] p-6 sm:p-10">
          {/* Destellos decorativos */}
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#D4AF37]/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 left-10 h-48 w-48 rounded-full bg-[#F3D37A]/10 blur-3xl" />

          <div className="relative z-10 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/35 bg-[#D4AF37]/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-[#F3D37A]">
              <Clock className="h-3.5 w-3.5" />
              Venta especial · Hoy 31 de Diciembre
            </div>

            <h1 className="mt-4 font-display text-3xl font-bold leading-tight tracking-tight text-[#FAF7F2] sm:text-5xl">
              Que el brindis de medianoche{" "}
              <span className="bg-gradient-to-r from-[#F3D37A] via-[#D4AF37] to-[#E6C25A] bg-clip-text text-transparent">
                no te falte hoy.
              </span>
            </h1>

            <p className="mt-3 text-sm leading-relaxed text-[#C9C1B4] sm:text-base">
              Licores originales y estampillados listos para tu celebración.
              Elige tus botellas, arma tu pedido en segundos y confírmalo
              directamente por WhatsApp.
            </p>

            {/* Insignias de confianza */}
            <div className="mt-6 grid grid-cols-1 gap-2.5 text-xs text-[#E5DEC9] sm:flex sm:flex-wrap sm:gap-3">
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#F3D37A]" />
                <span>100% originales y estampillados</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2">
                <Truck className="h-4 w-4 shrink-0 text-[#F3D37A]" />
                <span>Domicilio a El Planchón · Pedido mínimo $40.000</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2">
                <Wallet className="h-4 w-4 shrink-0 text-[#F3D37A]" />
                <span>Nequi · Daviplata · Efectivo</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Banner dinamico de urgencia y escasez: motiva a asegurar lo que queda */}
      {(stockInsights.soldOutCount > 0 || stockInsights.lowStock.length > 0) && (
        <section className="mx-auto max-w-6xl px-4 pb-5 sm:px-6">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-400/35 bg-gradient-to-r from-amber-500/15 via-[#1A140C] to-orange-500/10 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                <Flame className="h-5 w-5 animate-pulse" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-amber-200">
                  {stockInsights.soldOutCount > 0
                    ? `¡Se están agotando rápido! Ya volaron ${stockInsights.soldOutCount} ${
                        stockInsights.soldOutCount === 1
                          ? "producto hoy"
                          : "productos hoy"
                      }`
                    : "¡Últimas unidades para el brindis de este 31!"}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#E5DEC9]">
                  {stockInsights.lowStock.length > 0 ? (
                    <>
                      Asegura lo que queda antes de medianoche:{" "}
                      <strong className="text-[#F3D37A]">
                        {stockInsights.lowStock
                          .slice(0, 2)
                          .map(
                            (item) =>
                              `${item.name} (${
                                item.stock_quantity === 1
                                  ? "¡última unidad!"
                                  : `solo ${item.stock_quantity}`
                              })`
                          )
                          .join(" · ")}
                      </strong>
                    </>
                  ) : (
                    `Aún nos quedan ${stockInsights.availableCount} referencias disponibles. ¡Haz tu pedido ahora antes de que se agoten!`
                  )}
                </p>
              </div>
            </div>

            {stockInsights.soldOutCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlyAvailable((v) => !v)}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-amber-400 px-4 py-2 text-xs font-extrabold text-[#090807] transition hover:brightness-110"
              >
                {onlyAvailable
                  ? "Ver todo el catálogo"
                  : `Ver solo lo que queda (${stockInsights.availableCount})`}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </section>
      )}

      {/* Buscador y filtros por categoria */}
      <section id="catalogo-31" className="mx-auto max-w-6xl px-4 pb-5 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Input de busqueda */}
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9E9586]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar Amarillo, Rosado, Tapa Roja..."
              className="w-full rounded-2xl border border-white/10 bg-[#141210] py-3 pl-10 pr-9 text-sm text-[#FAF7F2] placeholder-[#7C7468] outline-none transition focus:border-[#D4AF37]/60 focus:ring-2 focus:ring-[#D4AF37]/20"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#9E9586] hover:text-[#FAF7F2]"
                aria-label="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Pastillas de categorias y filtro rapido de disponibles */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                    active
                      ? "gold-glow bg-gradient-to-r from-[#E6C25A] to-[#D4AF37] text-[#090807]"
                      : "border border-white/10 bg-[#141210] text-[#C9C1B4] hover:border-[#D4AF37]/40 hover:text-[#FAF7F2]"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setOnlyAvailable((v) => !v)}
              className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-bold transition sm:text-sm ${
                onlyAvailable
                  ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                  : "border-white/10 bg-[#141210] text-[#A89F91] hover:border-emerald-400/40 hover:text-emerald-200"
              }`}
            >
              {onlyAvailable ? "✓ Solo disponibles" : "Solo disponibles"}
            </button>
          </div>
        </div>
      </section>

      {/* Grilla del catalogo de productos */}
      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mb-4 flex items-center justify-between text-xs text-[#9E9586]">
          <span>
            {filteredProducts.length}{" "}
            {filteredProducts.length === 1 ? "producto disponible" : "productos"}
          </span>
          <span className="flex items-center gap-1.5 text-[#D4AF37]/90">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            Precios actualizados en vivo
          </span>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="rounded-3xl border border-white/10 bg-[#141210] px-6 py-16 text-center">
            <p className="font-display text-xl text-[#FAF7F2]">
              No encontramos productos con ese filtro
            </p>
            <p className="mt-2 text-sm text-[#9E9586]">
              Prueba otra búsqueda o vuelve a ver todo el catálogo.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setSelectedCategory("Todos");
              }}
              className="mt-5 rounded-full border border-[#D4AF37]/40 px-5 py-2 text-sm font-semibold text-[#F3D37A] hover:bg-[#D4AF37]/10"
            >
              Ver todos los productos
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const qty = getQtyInCart(product.id);
              const hasPrice = product.price > 0;
              const isOutOfStock =
                !product.in_stock ||
                (product.stock_quantity !== null && product.stock_quantity <= 0);
              const maxQty =
                product.stock_quantity !== null
                  ? Math.min(product.stock_quantity, 50)
                  : 50;
              const atStockLimit = qty >= maxQty;

              return (
                <article
                  key={product.id}
                  className="animate-fade-up group flex flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#141210] transition duration-300 hover:border-[#D4AF37]/40"
                >
                  {/* Fotografia limpia de estudio (sin etiquetas de precio) */}
                  <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#0E0C0A]">
                    <img
                      src={product.image_url}
                      alt={product.name}
                      className={`h-full w-full object-cover transition duration-500 ${
                        isOutOfStock
                          ? "opacity-45 grayscale"
                          : "group-hover:scale-[1.03]"
                      }`}
                    />

                    {/* Insignia de marketing */}
                    {product.badge && !isOutOfStock && (
                      <span className="absolute left-3 top-3 rounded-full border border-[#F3D37A]/40 bg-[#090807]/80 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[#F3D37A] backdrop-blur-md">
                        {product.badge}
                      </span>
                    )}

                    {/* Overlay y sello llamativo de Agotado (prueba social de alta demanda) */}
                    {isOutOfStock && (
                      <>
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 p-4">
                          <div className="rounded-2xl border border-red-400/60 bg-[#140909]/90 px-4 py-2.5 text-center shadow-2xl backdrop-blur-md">
                            <span className="block text-sm font-extrabold uppercase tracking-[0.2em] text-red-200">
                              Agotado
                            </span>
                            <span className="mt-0.5 block text-[11px] font-medium text-amber-200/90">
                              ¡Voló hoy 31! 🔥
                            </span>
                          </div>
                        </div>
                        <span className="absolute left-3 top-3 rounded-full border border-red-400/50 bg-red-950/90 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-red-200">
                          Agotado (0 uds)
                        </span>
                      </>
                    )}

                    {/* Indicador de existencias exactas (cuando tiene conteo registrado) */}
                    {!isOutOfStock && product.stock_quantity !== null && (
                      <span
                        className={`absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold backdrop-blur-md ${
                          product.stock_quantity <= 5
                            ? "border-amber-400/60 bg-amber-950/90 text-amber-200"
                            : "border-emerald-400/40 bg-[#090807]/85 text-emerald-300"
                        }`}
                      >
                        {product.stock_quantity <= 5 && (
                          <Flame className="h-3 w-3 text-amber-300" />
                        )}
                        {product.stock_quantity === 1
                          ? "¡Última unidad!"
                          : product.stock_quantity <= 5
                          ? `¡Solo quedan ${product.stock_quantity}!`
                          : `${product.stock_quantity} disponibles`}
                      </span>
                    )}

                    {/* Presentacion (375 ml, 750 ml, 1500 ml) */}
                    {product.volume && (
                      <span className="absolute bottom-3 right-3 rounded-full border border-white/15 bg-[#090807]/85 px-3 py-1 text-xs font-semibold text-[#FAF7F2] backdrop-blur-md">
                        {product.volume}
                      </span>
                    )}
                  </div>

                  {/* Informacion comercial y boton de compra */}
                  <div className="flex flex-1 flex-col p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D4AF37]/85">
                      {product.category}
                    </span>

                    <h2 className="mt-1.5 font-display text-xl font-bold leading-snug text-[#FAF7F2]">
                      {product.name}
                    </h2>

                    <p className="mt-2 line-clamp-3 flex-1 text-sm leading-relaxed text-[#B2A99B]">
                      {product.description}
                    </p>

                    <div className="mt-5 border-t border-white/10 pt-4">
                      {/* Barra motivacional de escasez cuando quedan 5 o menos unidades */}
                      {!isOutOfStock &&
                        product.stock_quantity !== null &&
                        product.stock_quantity <= 5 && (
                          <div className="mb-3.5 rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5">
                            <div className="flex items-center justify-between text-[11px] font-bold text-amber-200">
                              <span className="inline-flex items-center gap-1">
                                <Flame className="h-3.5 w-3.5 text-amber-400" />
                                {product.stock_quantity === 1
                                  ? "¡Corre! Es la última unidad"
                                  : `¡Apresúrate! Solo quedan ${product.stock_quantity}`}
                              </span>
                              <span className="text-amber-300/90">Hoy 31</span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/50">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500"
                                style={{
                                  width: `${Math.max(
                                    18,
                                    Math.min(100, product.stock_quantity * 20)
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                      {isOutOfStock ? (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wide text-red-300">
                              Agotado por hoy
                            </span>
                            <a
                              href={buildInquiryWhatsAppUrl(product.name)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#C9C1B4] hover:text-[#25D366]"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              Preguntar
                            </a>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setOnlyAvailable(true);
                              setSelectedCategory("Todos");
                              document
                                .getElementById("catalogo-31")
                                ?.scrollIntoView({ behavior: "smooth" });
                            }}
                            className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-[#D4AF37]/45 bg-[#D4AF37]/10 px-4 py-2.5 text-xs font-extrabold text-[#F3D37A] transition hover:bg-[#D4AF37] hover:text-[#090807]"
                          >
                            ¡Se acabó rápido! Ver lo que aún queda
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : !hasPrice ? (
                        /* Producto sin precio asignado: nunca permite agregar $0 al carrito */
                        <div className="flex flex-col gap-3">
                          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
                            <Clock className="h-3.5 w-3.5" />
                            Precio por confirmar
                          </span>
                          <a
                            href={buildInquiryWhatsAppUrl(product.name)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#25D366]/50 bg-[#25D366]/10 px-4 py-3 text-sm font-bold text-[#4CE582] transition hover:bg-[#25D366] hover:text-[#090807] active:scale-[0.98]"
                          >
                            <MessageCircle className="h-4 w-4" />
                            Consultar por WhatsApp
                          </a>
                        </div>
                      ) : (
                        /* Producto con precio listo para agregar al carrito + comparacion El Planchón */
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-950/25 px-3 py-1.5 text-[11px]">
                            <span className="text-[#B8AFA0]">
                              En El Planchón:{" "}
                              <span className="font-semibold text-red-300/90 line-through">
                                {formatCOP(getPlanchonPrice(product.price))}
                              </span>
                            </span>
                            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-extrabold text-emerald-300">
                              Ahorras{" "}
                              {formatCOP(
                                getPlanchonPrice(product.price) - product.price
                              )}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <span className="block text-[10px] font-medium uppercase tracking-wider text-[#8E8577]">
                                Nuestro precio
                              </span>
                              <span className="text-2xl font-extrabold tracking-tight text-[#F3D37A]">
                                {formatCOP(product.price)}
                              </span>
                            </div>

                            {qty === 0 ? (
                              <button
                                type="button"
                                onClick={() => addToCart(product)}
                                className="gold-glow inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#F3D37A] to-[#D4AF37] px-5 py-3 text-sm font-bold text-[#090807] transition hover:brightness-110 active:scale-95"
                              >
                                <Plus className="h-4 w-4 stroke-[2.5]" />
                                Agregar
                              </button>
                            ) : (
                              <div className="flex items-center gap-2 rounded-2xl border border-[#D4AF37]/50 bg-[#1D1914] p-1">
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(product.id, -1)}
                                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-black/40 text-[#FAF7F2] transition hover:bg-black/70"
                                  aria-label="Quitar una unidad"
                                >
                                  <Minus className="h-4 w-4" />
                                </button>
                                <span className="min-w-6 text-center text-sm font-bold text-[#F3D37A]">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(product.id, 1)}
                                  disabled={atStockLimit}
                                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D4AF37] text-[#090807] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                                  aria-label="Agregar una unidad"
                                >
                                  <Plus className="h-4 w-4 stroke-[2.5]" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Pie de pagina legal (ley colombiana + enlace discreto a administracion) */}
      <footer className="mx-auto mt-16 max-w-6xl border-t border-white/10 px-4 pt-8 text-center sm:px-6">
        <p className="font-display text-lg font-bold text-[#F3D37A]">
          Licorera 31 · ¡Feliz Año Nuevo!
        </p>
        <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[#9E9586]">
          EL EXCESO DE ALCOHOL ES PERJUDICIAL PARA LA SALUD. Prohíbase el
          expendio de bebidas embriagantes a menores de edad. Venta exclusiva
          para mayores de 18 años en Colombia.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-xs text-[#7E7568]">
          <a
            href={buildInquiryWhatsAppUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#25D366]"
          >
            WhatsApp: +57 320 227 2120
          </a>
          <span>·</span>
          <Link href="/admin" className="hover:text-[#F3D37A]">
            Panel del propietario
          </Link>
        </div>
      </footer>

      {/* Aviso rapido flotante al agregar producto */}
      {toastMessage && (
        <div className="fixed left-1/2 top-20 z-50 -translate-x-1/2 rounded-full border border-[#D4AF37]/40 bg-[#181410]/95 px-4 py-2 text-xs font-semibold text-[#F3D37A] shadow-2xl backdrop-blur-md">
          {toastMessage}
        </div>
      )}

      {/* Barra fija inferior del carrito en celular cuando hay productos */}
      {totalItems > 0 && !isCartOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#D4AF37]/30 bg-[#0D0B09]/95 p-3 backdrop-blur-xl sm:hidden">
          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="gold-glow flex w-full items-center justify-between rounded-2xl bg-gradient-to-r from-[#F3D37A] to-[#D4AF37] px-5 py-3.5 text-sm font-extrabold text-[#090807] active:scale-[0.98]"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              {totalItems} {totalItems === 1 ? "producto" : "productos"}
            </span>
            <span>{formatCOP(totalCOP)} · Ver pedido →</span>
          </button>
        </div>
      )}

      {/* Boton flotante de WhatsApp (se eleva en movil si la barra del carrito esta visible) */}
      <a
        href={buildInquiryWhatsAppUrl()}
        target="_blank"
        rel="noopener noreferrer"
        className={`fixed right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-[#090807] shadow-[0_10px_28px_-6px_rgba(37,211,102,0.7)] transition hover:scale-105 active:scale-95 ${
          totalItems > 0 ? "bottom-24 sm:bottom-6" : "bottom-5 sm:bottom-6"
        }`}
        aria-label="Escribir por WhatsApp"
        title="Pregúntanos por WhatsApp"
      >
        <MessageCircle className="h-7 w-7 fill-[#090807]/15 stroke-[2.2]" />
      </a>

      {/* Drawer / Panel desplegable del carrito y confirmacion por WhatsApp */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Fondo oscuro */}
          <div
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setIsCartOpen(false)}
          />

          <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#D4AF37]/25 bg-[#0F0D0B] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#FAF7F2]">
                  Tu pedido
                </h2>
                <p className="text-xs text-[#9E9586]">
                  Confirma tus datos y envía el resumen por WhatsApp
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-[#C9C1B4] hover:border-[#D4AF37]/50 hover:text-[#FAF7F2]"
                aria-label="Cerrar carrito"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {completedOrder ? (
                /* Pantalla de confirmacion exitosa del pedido */
                <div className="flex flex-col items-center rounded-3xl border border-emerald-500/30 bg-emerald-950/20 px-6 py-8 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                    <CheckCircle2 className="h-9 w-9" />
                  </div>
                  <span className="mt-4 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 text-xs font-bold text-[#F3D37A]">
                    Pedido #{completedOrder.orderCode}
                  </span>
                  <h3 className="mt-3 font-display text-2xl font-bold text-[#FAF7F2]">
                    ¡Gracias, {completedOrder.customerName}!
                  </h3>
                  <p className="mt-2 text-sm text-[#C9C1B4]">
                    Tu pedido por{" "}
                    <strong className="text-[#F3D37A]">
                      {formatCOP(completedOrder.total)}
                    </strong>{" "}
                    quedó registrado. Pulsa abajo para enviarlo a nuestro
                    WhatsApp y coordinar entrega hoy 31.
                  </p>

                  <a
                    href={completedOrder.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-5 py-4 text-sm font-extrabold text-[#090807] transition hover:brightness-110"
                  >
                    <MessageCircle className="h-5 w-5" />
                    Abrir WhatsApp y confirmar
                    <ExternalLink className="h-4 w-4" />
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      setCompletedOrder(null);
                      setIsCartOpen(false);
                    }}
                    className="mt-4 text-xs font-semibold text-[#9E9586] underline hover:text-[#FAF7F2]"
                  >
                    Seguir viendo la tienda
                  </button>
                </div>
              ) : cart.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-16 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-[#171411] text-[#8E8577]">
                    <ShoppingBag className="h-7 w-7" />
                  </div>
                  <p className="mt-4 font-display text-lg font-bold text-[#FAF7F2]">
                    Tu carrito está vacío
                  </p>
                  <p className="mt-1 max-w-xs text-sm text-[#9E9586]">
                    Agrega tus aguardientes favoritos para celebrar este 31.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsCartOpen(false)}
                    className="mt-6 rounded-full border border-[#D4AF37]/40 px-5 py-2.5 text-sm font-semibold text-[#F3D37A] hover:bg-[#D4AF37]/10"
                  >
                    Explorar productos
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Lista de productos en el carrito */}
                  {cart.map((item) => (
                    <div
                      key={item.product.id}
                      className="flex gap-3 rounded-2xl border border-white/10 bg-[#161310] p-3"
                    >
                      <img
                        src={item.product.image_url}
                        alt={item.product.name}
                        className="h-20 w-16 shrink-0 rounded-xl object-cover"
                      />
                      <div className="flex min-w-0 flex-1 flex-col justify-between">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-[#FAF7F2]">
                              {item.product.name}
                            </p>
                            <p className="text-xs text-[#9E9586]">
                              {item.product.volume} ·{" "}
                              {formatCOP(item.product.price)} c/u
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.product.id)}
                            className="rounded-lg p-1 text-[#8E8577] hover:bg-red-950/40 hover:text-red-300"
                            aria-label="Eliminar producto"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2 flex items-center justify-between">
                          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 p-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateQuantity(item.product.id, -1)
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#FAF7F2] hover:bg-white/10"
                              aria-label="Disminuir"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-5 text-center text-xs font-bold text-[#F3D37A]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.product.id, 1)}
                              disabled={
                                item.product.stock_quantity !== null &&
                                item.quantity >= item.product.stock_quantity
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#D4AF37] text-[#090807] disabled:cursor-not-allowed disabled:opacity-40"
                              aria-label="Aumentar"
                            >
                              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                            </button>
                          </div>

                          <span className="text-sm font-extrabold text-[#F3D37A]">
                            {formatCOP(item.product.price * item.quantity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* Formulario rapido de entrega */}
                  <form
                    id="whatsapp-checkout-form"
                    onSubmit={handleCheckout}
                    className="mt-6 space-y-3 border-t border-white/10 pt-5"
                  >
                    <p className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                      Tus datos para la entrega
                    </p>

                    <div>
                      <label
                        htmlFor="customer-name"
                        className="mb-1 block text-xs text-[#C9C1B4]"
                      >
                        Nombre *
                      </label>
                      <input
                        id="customer-name"
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Ej: Andrés Gómez"
                        className="w-full rounded-xl border border-white/10 bg-[#171411] px-3.5 py-2.5 text-sm text-[#FAF7F2] placeholder-[#6E665B] outline-none focus:border-[#D4AF37]/60"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="customer-phone"
                        className="mb-1 block text-xs text-[#C9C1B4]"
                      >
                        Teléfono / WhatsApp (opcional)
                      </label>
                      <input
                        id="customer-phone"
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Ej: 3001234567"
                        className="w-full rounded-xl border border-white/10 bg-[#171411] px-3.5 py-2.5 text-sm text-[#FAF7F2] placeholder-[#6E665B] outline-none focus:border-[#D4AF37]/60"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="customer-notes"
                        className="mb-1 block text-xs text-[#C9C1B4]"
                      >
                        Dirección / barrio / forma de pago (opcional)
                      </label>
                      <textarea
                        id="customer-notes"
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Ej: Barrio Centro, pago por Nequi"
                        className="w-full resize-none rounded-xl border border-white/10 bg-[#171411] px-3.5 py-2.5 text-sm text-[#FAF7F2] placeholder-[#6E665B] outline-none focus:border-[#D4AF37]/60"
                      />
                    </div>

                    {orderError && (
                      <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
                        {orderError}
                      </div>
                    )}
                  </form>
                </div>
              )}
            </div>

            {/* Footer fijo con pedido minimo obligatorio ($40.000), ahorro vs El Planchón y boton WhatsApp */}
            {cart.length > 0 && !completedOrder && (
              <div className="border-t border-[#D4AF37]/25 bg-[#12100D] p-5">
                {totalCOP >= MIN_ORDER_COP ? (
                  <div className="mb-2.5 flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-950/30 px-3 py-2 text-xs font-bold text-emerald-300">
                    <Truck className="h-3.5 w-3.5 shrink-0" />
                    Pedido mínimo cumplido · Domicilio gratis a El Planchón ✅
                  </div>
                ) : (
                  <div className="mb-3 rounded-xl border border-amber-400/45 bg-amber-500/15 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 font-bold text-amber-200">
                      <span className="flex items-center gap-1.5">
                        <Truck className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                        Pedido mínimo obligatorio: {formatCOP(MIN_ORDER_COP)}
                      </span>
                      <span className="text-amber-300">
                        {Math.min(100, Math.round((totalCOP / MIN_ORDER_COP) * 100))}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/50">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-400 to-[#F3D37A] transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((totalCOP / MIN_ORDER_COP) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[#E5DEC9]">
                      <span>
                        Te faltan{" "}
                        <strong className="text-[#F3D37A]">
                          {formatCOP(MIN_ORDER_COP - totalCOP)}
                        </strong>{" "}
                        para pedir
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsCartOpen(false)}
                        className="font-extrabold text-[#F3D37A] underline hover:brightness-110"
                      >
                        + Agregar más
                      </button>
                    </div>
                  </div>
                )}

                {totalSavingsCOP > 0 && (
                  <div className="mb-3 flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs">
                    <span className="text-[#C9C1B4]">
                      En El Planchón:{" "}
                      <span className="text-red-300/90 line-through">
                        {formatCOP(totalPlanchonCOP)}
                      </span>
                    </span>
                    <span className="font-extrabold text-emerald-300">
                      Ahorras {formatCOP(totalSavingsCOP)}
                    </span>
                  </div>
                )}

                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm text-[#C9C1B4]">Total a pagar</span>
                  <span className="text-2xl font-extrabold text-[#F3D37A]">
                    {formatCOP(totalCOP)}
                  </span>
                </div>

                <button
                  type="submit"
                  form="whatsapp-checkout-form"
                  disabled={isSubmitting || totalCOP < MIN_ORDER_COP}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-5 py-4 text-sm font-extrabold text-[#090807] shadow-[0_8px_24px_-6px_rgba(37,211,102,0.6)] transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-[#8E8577] disabled:shadow-none"
                >
                  <MessageCircle className="h-5 w-5" />
                  {isSubmitting
                    ? "Registrando pedido..."
                    : totalCOP < MIN_ORDER_COP
                    ? `Agrega ${formatCOP(MIN_ORDER_COP - totalCOP)} más (mín. $40.000)`
                    : "Hacer pedido por WhatsApp"}
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
