"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Edit3,
  ExternalLink,
  Lock,
  LogOut,
  MessageCircle,
  Minus,
  Package,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { formatCOP } from "@/lib/supabase";
import { buildCustomerReplyWhatsAppUrl } from "@/lib/whatsapp";
import type { Order, OrderStatus, Product } from "@/types/database";

/**
 * Panel privado de administracion (/admin).
 *
 * Funciones pensadas para manejar la venta del 31 desde el celular en segundos:
 * 1. Apartado prioritario "Pendientes de precio" para los productos cuyas fotos no traian etiqueta:
 *    solo escribes el precio (con boton rapido "+$10.000") y guardas uno por uno o todos juntos.
 * 2. Pestana "Todos los productos": editar precio al instante, marcar En stock / Agotado,
 *    ver referencia interna del costo de la foto, editar detalles, eliminar o agregar nuevos.
 * 3. Pestana "Pedidos recibidos": consultar ordenes guardadas desde /, cambiar estado y
 *    escribirle directo al cliente por WhatsApp.
 */

type AdminTab = "pending" | "stock" | "products" | "orders";

interface AdminDashboardClientProps {
  initialAuthenticated: boolean;
  initialProducts: Product[];
  initialOrders: Order[];
}

interface ProductFormState {
  id: string | null;
  name: string;
  description: string;
  category: string;
  volume: string;
  price: string;
  original_price: string;
  image_url: string;
  badge: string;
  in_stock: boolean;
  stock_quantity: string;
  sort_order: string;
}

const EMPTY_FORM: ProductFormState = {
  id: null,
  name: "",
  description: "",
  category: "Aguardiente",
  volume: "750 ml",
  price: "0",
  original_price: "",
  image_url: "/images/products/tapa-roja-special-750.jpg",
  badge: "Edición 31",
  in_stock: true,
  stock_quantity: "",
  sort_order: "10",
};

const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; className: string }
> = {
  pendiente: {
    label: "Pendiente",
    className: "border-amber-400/40 bg-amber-500/15 text-amber-300",
  },
  confirmado: {
    label: "Confirmado",
    className: "border-sky-400/40 bg-sky-500/15 text-sky-300",
  },
  entregado: {
    label: "Entregado",
    className: "border-emerald-400/40 bg-emerald-500/15 text-emerald-300",
  },
  cancelado: {
    label: "Cancelado",
    className: "border-red-400/40 bg-red-500/15 text-red-300",
  },
};

export default function AdminDashboardClient({
  initialAuthenticated,
  initialProducts,
  initialOrders,
}: AdminDashboardClientProps) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Datos cargados en memoria
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [orders, setOrders] = useState<Order[]>(initialOrders);

  // Productos sin precio aparecen primero para agilizar su publicacion
  const pendingCountInitial = initialProducts.filter((p) => p.price === 0).length;
  const [activeTab, setActiveTab] = useState<AdminTab>(
    pendingCountInitial > 0 ? "pending" : "products"
  );

  // Borradores de precios y existencias editables por id de producto
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of initialProducts) {
      map[p.id] = p.price > 0 ? String(p.price) : "";
    }
    return map;
  });

  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of initialProducts) {
      map[p.id] = p.stock_quantity !== null ? String(p.stock_quantity) : "";
    }
    return map;
  });

  const [savingId, setSavingId] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkStockSaving, setBulkStockSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Modal de crear/editar producto
  const [modalOpen, setModalOpen] = useState(false);
  const [formState, setFormState] = useState<ProductFormState>(EMPTY_FORM);
  const [formSaving, setFormSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Listas derivadas y KPIs
  const pendingProducts = useMemo(
    () => products.filter((p) => p.price === 0),
    [products]
  );
  const inStockCount = useMemo(
    () =>
      products.filter(
        (p) => p.in_stock && (p.stock_quantity === null || p.stock_quantity > 0)
      ).length,
    [products]
  );
  const soldOutCount = useMemo(
    () =>
      products.filter(
        (p) => !p.in_stock || (p.stock_quantity !== null && p.stock_quantity <= 0)
      ).length,
    [products]
  );
  const totalSales = useMemo(
    () =>
      orders
        .filter((o) => o.status !== "cancelado")
        .reduce((acc, o) => acc + o.total, 0),
    [orders]
  );

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  const syncDraftsFromProducts = (list: Product[]) => {
    setPriceDrafts((prev) => {
      const next: Record<string, string> = { ...prev };
      for (const p of list) {
        next[p.id] = p.price > 0 ? String(p.price) : prev[p.id] ?? "";
      }
      return next;
    });
    setStockDrafts((prev) => {
      const next: Record<string, string> = { ...prev };
      for (const p of list) {
        next[p.id] = p.stock_quantity !== null ? String(p.stock_quantity) : "";
      }
      return next;
    });
  };

  // Cargar productos y pedidos frescos desde las rutas protegidas
  const refreshAll = async () => {
    setRefreshing(true);
    try {
      const [prodRes, ordRes] = await Promise.all([
        fetch("/api/admin/products", { cache: "no-store" }),
        fetch("/api/admin/orders", { cache: "no-store" }),
      ]);

      if (prodRes.status === 401 || ordRes.status === 401) {
        setAuthenticated(false);
        return;
      }

      if (prodRes.ok) {
        const prodData = (await prodRes.json()) as { products: Product[] };
        setProducts(prodData.products);
        syncDraftsFromProducts(prodData.products);
      }

      if (ordRes.ok) {
        const ordData = (await ordRes.json()) as { orders: Order[] };
        setOrders(ordData.orders);
      }
    } finally {
      setRefreshing(false);
    }
  };

  // Iniciar sesion con ADMIN_PASSWORD
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);

    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "Contraseña incorrecta.");
        return;
      }

      setAuthenticated(true);
      setPassword("");
      await refreshAll();
    } catch {
      setLoginError("Error de conexión. Intenta de nuevo.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/login", { method: "DELETE" });
    setAuthenticated(false);
    setProducts([]);
    setOrders([]);
  };

  // Copiar link publico de ventas al portapapeles
  const handleCopyStoreLink = async () => {
    const url = `${window.location.origin}/`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showFeedback("Enlace de ventas copiado ✅");
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showFeedback(`Copia este enlace: ${url}`);
    }
  };

  // Helper rapido para sumar +$10.000 al valor escrito en el input
  const addTenThousand = (productId: string) => {
    setPriceDrafts((prev) => {
      const digits = (prev[productId] ?? "").replace(/\D/g, "");
      const current = Number(digits) || 0;
      return { ...prev, [productId]: String(current + 10000) };
    });
  };

  // Guardar precio individual (reflejado al instante en /)
  const saveSinglePrice = async (productId: string) => {
    const digits = (priceDrafts[productId] ?? "").replace(/\D/g, "");
    const nextPrice = Number(digits);
    if (!Number.isFinite(nextPrice) || nextPrice < 0) return;

    setSavingId(productId);
    try {
      const res = await fetch(`/api/admin/products/${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price: nextPrice }),
      });
      if (!res.ok) {
        showFeedback("No se pudo guardar el precio.");
        return;
      }
      const data = (await res.json()) as { product: Product };
      setProducts((prev) =>
        prev.map((p) => (p.id === productId ? data.product : p))
      );
      setPriceDrafts((prev) => ({
        ...prev,
        [productId]: data.product.price > 0 ? String(data.product.price) : "",
      }));
      showFeedback(`Precio actualizado a ${formatCOP(data.product.price)} en vivo`);
    } finally {
      setSavingId(null);
    }
  };

  // Guardar todos los precios pendientes de una sola vez
  const saveAllPendingPrices = async () => {
    const updates = pendingProducts
      .map((p) => {
        const digits = (priceDrafts[p.id] ?? "").replace(/\D/g, "");
        return { id: p.id, price: Number(digits) || 0 };
      })
      .filter((u) => u.price > 0);

    if (updates.length === 0) {
      showFeedback("Escribe al menos un precio mayor a $0.");
      return;
    }

    setBulkSaving(true);
    try {
      const res = await fetch("/api/admin/products/bulk-prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      if (!res.ok) {
        showFeedback("Error guardando los precios.");
        return;
      }
      const data = (await res.json()) as { products: Product[] };
      const updatedMap = new Map(data.products.map((p) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedMap.get(p.id) ?? p));
      showFeedback(
        `${data.products.length} ${
          data.products.length === 1 ? "precio publicado" : "precios publicados"
        } en la tienda`
      );
    } finally {
      setBulkSaving(false);
    }
  };

  // Guardar existencias numericas exactas de un producto (si es 0 se marca Agotado automaticamente)
  const saveSingleStock = async (productId: string, overrideQty?: number | null) => {
    const raw = (stockDrafts[productId] ?? "").replace(/\D/g, "");
    const nextQty =
      overrideQty !== undefined ? overrideQty : raw === "" ? null : Number(raw);

    setSavingId(productId);
    try {
      const res = await fetch(`/api/admin/products/${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stock_quantity: nextQty }),
      });
      if (!res.ok) {
        showFeedback("No se pudieron guardar las existencias.");
        return;
      }
      const data = (await res.json()) as { product: Product };
      setProducts((prev) =>
        prev.map((p) => (p.id === productId ? data.product : p))
      );
      setStockDrafts((prev) => ({
        ...prev,
        [productId]:
          data.product.stock_quantity !== null
            ? String(data.product.stock_quantity)
            : "",
      }));
      showFeedback(
        data.product.stock_quantity === 0
          ? `"${data.product.name}" en 0 → marcado como AGOTADO`
          : data.product.stock_quantity === null
          ? "Existencias sin límite numérico"
          : `Existencias actualizadas: ${data.product.stock_quantity} uds`
      );
    } finally {
      setSavingId(null);
    }
  };

  // Ajustar borrador de existencias con botones - / +
  const stepStockDraft = (productId: string, delta: number) => {
    setStockDrafts((prev) => {
      const raw = (prev[productId] ?? "").replace(/\D/g, "");
      const current = raw === "" ? 0 : Number(raw);
      return { ...prev, [productId]: String(Math.max(0, current + delta)) };
    });
  };

  // Guardar todas las existencias modificadas en un solo clic
  const saveAllStock = async () => {
    const updates = products
      .map((p) => {
        const raw = (stockDrafts[p.id] ?? "").replace(/\D/g, "");
        const nextQty = raw === "" ? null : Number(raw);
        return { id: p.id, stock_quantity: nextQty, changed: nextQty !== p.stock_quantity };
      })
      .filter((u) => u.changed)
      .map(({ id, stock_quantity }) => ({ id, stock_quantity }));

    if (updates.length === 0) {
      showFeedback("No hay cambios de existencias por guardar.");
      return;
    }

    setBulkStockSaving(true);
    try {
      const res = await fetch("/api/admin/products/bulk-stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates }),
      });
      if (!res.ok) {
        showFeedback("Error guardando las existencias.");
        return;
      }
      const data = (await res.json()) as { products: Product[] };
      const updatedMap = new Map(data.products.map((p) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedMap.get(p.id) ?? p));
      showFeedback(
        `Existencias actualizadas en ${data.products.length} ${
          data.products.length === 1 ? "producto" : "productos"
        } ✅`
      );
    } finally {
      setBulkStockSaving(false);
    }
  };

  // Alternar En stock / Agotado
  const toggleStock = async (product: Product) => {
    setSavingId(product.id);
    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ in_stock: !product.in_stock }),
      });
      if (!res.ok) {
        showFeedback("Error cambiando disponibilidad.");
        return;
      }
      const data = (await res.json()) as { product: Product };
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? data.product : p))
      );
      showFeedback(
        data.product.in_stock ? "Marcado como En stock" : "Marcado como Agotado"
      );
    } finally {
      setSavingId(null);
    }
  };

  // Eliminar producto
  const deleteProduct = async (product: Product) => {
    const confirmed = window.confirm(
      `¿Eliminar "${product.name}" de la tienda? Esta acción no se puede deshacer.`
    );
    if (!confirmed) return;

    setSavingId(product.id);
    try {
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        showFeedback("No se pudo eliminar el producto.");
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      showFeedback("Producto eliminado.");
    } finally {
      setSavingId(null);
    }
  };

  // Abrir modal para crear o editar producto
  const openCreateModal = () => {
    setFormState({
      ...EMPTY_FORM,
      sort_order: String(products.length + 1),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setFormState({
      id: p.id,
      name: p.name,
      description: p.description,
      category: p.category,
      volume: p.volume,
      price: String(p.price),
      original_price: p.original_price ? String(p.original_price) : "",
      image_url: p.image_url,
      badge: p.badge ?? "",
      in_stock: p.in_stock,
      stock_quantity: p.stock_quantity !== null ? String(p.stock_quantity) : "",
      sort_order: String(p.sort_order),
    });
    setFormError(null);
    setModalOpen(true);
  };

  // Subir foto directa desde celular/PC a /api/admin/upload (al instante, sin redesplegar)
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingPhoto(true);
    setFormError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "No se pudo subir la foto.");
        return;
      }
      setFormState((prev) => ({ ...prev, image_url: data.url }));
      showFeedback("Foto subida al instante ✅");
    } catch {
      setFormError("Error subiendo la foto.");
    } finally {
      setUploadingPhoto(false);
      e.target.value = "";
    }
  };

  // Guardar formulario de producto nuevo o editado
  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) {
      setFormError("El nombre del producto es obligatorio.");
      return;
    }

    setFormSaving(true);
    setFormError(null);

    try {
      const payload = {
        name: formState.name.trim(),
        description: formState.description.trim(),
        category: formState.category.trim() || "Otros",
        volume: formState.volume.trim(),
        price: Number(formState.price.replace(/\D/g, "")) || 0,
        original_price: formState.original_price.trim()
          ? Number(formState.original_price.replace(/\D/g, "")) || null
          : null,
        image_url: formState.image_url.trim(),
        badge: formState.badge.trim(),
        in_stock: formState.in_stock,
        stock_quantity: formState.stock_quantity.trim()
          ? Number(formState.stock_quantity.replace(/\D/g, ""))
          : null,
        sort_order: Number(formState.sort_order) || 10,
      };

      const isEdit = Boolean(formState.id);
      const res = await fetch(
        isEdit ? `/api/admin/products/${formState.id}` : "/api/admin/products",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "No se pudo guardar el producto.");
        return;
      }

      const saved = data.product as Product;
      setProducts((prev) =>
        isEdit ? prev.map((p) => (p.id === saved.id ? saved : p)) : [...prev, saved]
      );
      setPriceDrafts((prev) => ({
        ...prev,
        [saved.id]: saved.price > 0 ? String(saved.price) : "",
      }));
      setStockDrafts((prev) => ({
        ...prev,
        [saved.id]:
          saved.stock_quantity !== null ? String(saved.stock_quantity) : "",
      }));
      setModalOpen(false);
      showFeedback(isEdit ? "Producto actualizado ✅" : "Producto creado ✅");
    } catch {
      setFormError("Error de conexión.");
    } finally {
      setFormSaving(false);
    }
  };

  // Cambiar estado de un pedido
  const handleOrderStatusChange = async (orderId: string, status: OrderStatus) => {
    const res = await fetch(`/api/admin/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      showFeedback("No se pudo actualizar el pedido.");
      return;
    }
    const data = (await res.json()) as { order: Order };
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? data.order : o))
    );
    showFeedback(`Pedido #${data.order.order_code} → ${status}`);
  };

  // Pantalla de inicio de sesion si no esta autenticado
  if (!authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm rounded-3xl border border-[#D4AF37]/30 bg-[#141210] p-7 shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#F3D37A]">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-center font-display text-2xl font-bold text-[#FAF7F2]">
            Panel Privado
          </h1>
          <p className="mt-1 text-center text-sm text-[#9E9586]">
            Licorera 31 · Administra precios y pedidos en tiempo real
          </p>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-xs font-semibold text-[#C9C1B4]"
              >
                Contraseña de administrador
              </label>
              <input
                id="admin-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Ingresa tu contraseña"
                className="w-full rounded-xl border border-white/10 bg-[#0C0A09] px-4 py-3 text-sm text-[#FAF7F2] placeholder-[#6E665B] outline-none focus:border-[#D4AF37]"
              />
            </div>

            {loginError && (
              <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2 text-xs text-red-200">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#F3D37A] to-[#D4AF37] py-3.5 text-sm font-extrabold text-[#090807] transition hover:brightness-110 disabled:opacity-60"
            >
              {loggingIn ? "Verificando..." : "Entrar al panel"}
            </button>
          </form>

          <div className="mt-6 text-center">
            <Link
              href="/"
              className="text-xs font-semibold text-[#9E9586] hover:text-[#F3D37A]"
            >
              ← Volver a la tienda pública
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-16">
      {/* Barra superior del panel de administracion */}
      <header className="sticky top-0 z-40 border-b border-[#D4AF37]/20 bg-[#090807]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#F3D37A]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold leading-none text-[#FAF7F2]">
                Admin · Licorera <span className="text-[#F3D37A]">31</span>
              </h1>
              <span className="mt-0.5 block text-[11px] text-[#9E9586]">
                Cambios sincronizados al instante con /
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyStoreLink}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3.5 py-2 text-xs font-bold text-[#F3D37A] transition hover:bg-[#D4AF37]/20"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedLink ? "Copiado" : "Copiar link de ventas"}
            </button>

            <Link
              href="/"
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#141210] px-3.5 py-2 text-xs font-semibold text-[#FAF7F2] hover:border-[#D4AF37]/50"
            >
              Ver tienda
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>

            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={refreshing}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#141210] text-[#C9C1B4] hover:border-[#D4AF37]/50 hover:text-[#FAF7F2]"
              title="Actualizar datos"
              aria-label="Actualizar datos"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#141210] px-3 py-2 text-xs font-semibold text-[#9E9586] hover:border-red-500/40 hover:text-red-300"
              title="Cerrar sesión"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        {/* Aviso toast de acciones */}
        {feedback && (
          <div className="mb-4 rounded-2xl border border-emerald-500/35 bg-emerald-950/30 px-4 py-2.5 text-sm font-semibold text-emerald-300">
            {feedback}
          </div>
        )}

        {/* KPIs principales */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-[#141210] p-4">
            <span className="text-xs text-[#9E9586]">Total productos</span>
            <p className="mt-1 text-2xl font-extrabold text-[#FAF7F2]">
              {products.length}
            </p>
            <span className="text-[11px] text-[#7E7568]">
              {inStockCount} disponibles
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("pending")}
            className={`rounded-2xl border p-4 text-left transition ${
              pendingProducts.length > 0
                ? "border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/15"
                : "border-emerald-500/30 bg-emerald-950/15"
            }`}
          >
            <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              {pendingProducts.length > 0 ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              )}
              Pendientes de precio
            </span>
            <p
              className={`mt-1 text-2xl font-extrabold ${
                pendingProducts.length > 0
                  ? "text-amber-300"
                  : "text-emerald-300"
              }`}
            >
              {pendingProducts.length}
            </p>
            <span className="text-[11px] text-[#B2A99B]">
              {pendingProducts.length > 0
                ? "Toca aquí para ponerles precio"
                : "¡Todos listos para vender!"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className="rounded-2xl border border-white/10 bg-[#141210] p-4 text-left transition hover:border-[#D4AF37]/40"
          >
            <span className="text-xs text-[#9E9586]">Pedidos recibidos</span>
            <p className="mt-1 text-2xl font-extrabold text-[#FAF7F2]">
              {orders.length}
            </p>
            <span className="text-[11px] text-[#7E7568]">
              {orders.filter((o) => o.status === "pendiente").length} pendientes
            </span>
          </button>

          <div className="rounded-2xl border border-[#D4AF37]/25 bg-gradient-to-br from-[#1A1610] to-[#12100C] p-4">
            <span className="text-xs text-[#D4AF37]">Total en pedidos</span>
            <p className="mt-1 text-2xl font-extrabold text-[#F3D37A]">
              {formatCOP(totalSales)}
            </p>
            <span className="text-[11px] text-[#9E9586]">
              Sin cancelados
            </span>
          </div>
        </div>

        {/* Pestanas de navegacion del panel */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setActiveTab("pending")}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === "pending"
                  ? "bg-amber-400 text-[#090807]"
                  : "border border-white/10 bg-[#141210] text-[#C9C1B4] hover:border-amber-400/50"
              }`}
            >
              <Zap className="h-4 w-4" />
              Pendientes de precio
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] ${
                  activeTab === "pending"
                    ? "bg-[#090807]/15 text-[#090807]"
                    : pendingProducts.length > 0
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-emerald-500/20 text-emerald-300"
                }`}
              >
                {pendingProducts.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("stock")}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === "stock"
                  ? "bg-emerald-400 text-[#090807]"
                  : "border border-white/10 bg-[#141210] text-[#C9C1B4] hover:border-emerald-400/50"
              }`}
            >
              <Boxes className="h-4 w-4" />
              Existencias
              {soldOutCount > 0 && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] ${
                    activeTab === "stock"
                      ? "bg-[#090807]/15 text-[#090807]"
                      : "bg-red-500/20 text-red-300"
                  }`}
                >
                  {soldOutCount} agot.
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("products")}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === "products"
                  ? "gold-glow bg-gradient-to-r from-[#F3D37A] to-[#D4AF37] text-[#090807]"
                  : "border border-white/10 bg-[#141210] text-[#C9C1B4] hover:border-[#D4AF37]/50"
              }`}
            >
              <Package className="h-4 w-4" />
              Todos los productos ({products.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("orders")}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === "orders"
                  ? "gold-glow bg-gradient-to-r from-[#F3D37A] to-[#D4AF37] text-[#090807]"
                  : "border border-white/10 bg-[#141210] text-[#C9C1B4] hover:border-[#D4AF37]/50"
              }`}
            >
              <ClipboardList className="h-4 w-4" />
              Pedidos ({orders.length})
            </button>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/50 bg-[#1A1610] px-4 py-2.5 text-xs font-bold text-[#F3D37A] transition hover:bg-[#D4AF37] hover:text-[#090807]"
          >
            <Plus className="h-4 w-4" />
            Nuevo producto
          </button>
        </div>

        {/* SECCION 1: SOLO PONER PRECIO A LOS PRODUCTOS PENDIENTES */}
        {activeTab === "pending" && (
          <section className="mt-5">
            {pendingProducts.length === 0 ? (
              <div className="rounded-3xl border border-emerald-500/30 bg-emerald-950/15 px-6 py-14 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
                <h2 className="mt-3 font-display text-2xl font-bold text-[#FAF7F2]">
                  ¡Todos tus productos ya tienen precio!
                </h2>
                <p className="mt-2 text-sm text-[#B2A99B]">
                  Tu tienda pública está 100% lista para vender este 31.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("products")}
                  className="mt-5 rounded-full border border-[#D4AF37]/40 px-5 py-2 text-sm font-semibold text-[#F3D37A] hover:bg-[#D4AF37]/10"
                >
                  Ir a todos los productos
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-col justify-between gap-3 rounded-3xl border border-amber-400/40 bg-amber-500/10 p-5 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-xl font-bold text-amber-200">
                      <Zap className="h-5 w-5" />
                      Solo poner precio ({pendingProducts.length})
                    </h2>
                    <p className="mt-1 text-xs text-[#E5DEC9] sm:text-sm">
                      Las fotos de estos productos no mostraban etiqueta. Escribe
                      el precio final en COP (o escribe el costo y pulsa{" "}
                      <strong>+$10.000</strong>) y guarda para publicarlos al
                      instante.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void saveAllPendingPrices()}
                    disabled={bulkSaving}
                    className="shrink-0 rounded-2xl bg-amber-400 px-5 py-3 text-sm font-extrabold text-[#090807] transition hover:brightness-110 disabled:opacity-60"
                  >
                    {bulkSaving ? "Guardando..." : "Guardar todos"}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {pendingProducts.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-col gap-4 rounded-3xl border border-amber-400/30 bg-[#141210] p-4 sm:flex-row sm:items-center"
                    >
                      <img
                        src={p.image_url}
                        alt={p.name}
                        className="h-28 w-24 shrink-0 rounded-2xl object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                          {p.category} · {p.volume}
                        </span>
                        <h3 className="mt-0.5 font-display text-lg font-bold text-[#FAF7F2]">
                          {p.name}
                        </h3>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <div className="relative flex-1 min-w-[130px]">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#9E9586]">
                              $
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={priceDrafts[p.id] ?? ""}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: e.target.value.replace(/\D/g, ""),
                                }))
                              }
                              placeholder="Ej: 45000"
                              className="w-full rounded-xl border border-white/15 bg-[#0A0908] py-2.5 pl-7 pr-3 text-sm font-bold text-[#F3D37A] outline-none focus:border-amber-400"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => addTenThousand(p.id)}
                            className="rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-2.5 text-xs font-bold text-[#F3D37A] hover:bg-[#D4AF37]/20"
                            title="Sumar $10.000 COP al valor escrito"
                          >
                            +$10.000
                          </button>

                          <button
                            type="button"
                            onClick={() => void saveSinglePrice(p.id)}
                            disabled={savingId === p.id}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-extrabold text-[#090807] hover:brightness-110 disabled:opacity-60"
                          >
                            <Save className="h-3.5 w-3.5" />
                            {savingId === p.id ? "..." : "Guardar"}
                          </button>
                        </div>

                        {priceDrafts[p.id] && Number(priceDrafts[p.id]) > 0 && (
                          <p className="mt-1.5 text-[11px] text-[#9E9586]">
                            Se publicará como:{" "}
                            <strong className="text-[#F3D37A]">
                              {formatCOP(Number(priceDrafts[p.id]))}
                            </strong>
                          </p>
                        )}

                        {/* Control rapido de existencias tambien desde aqui */}
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2.5">
                          <span className="text-[11px] font-semibold text-[#B2A99B]">
                            Existencias:
                          </span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={stockDrafts[p.id] ?? ""}
                            onChange={(e) =>
                              setStockDrafts((prev) => ({
                                ...prev,
                                [p.id]: e.target.value.replace(/\D/g, ""),
                              }))
                            }
                            placeholder="Ej: 10"
                            className="w-20 rounded-lg border border-white/15 bg-[#0A0908] px-2.5 py-1.5 text-center text-xs font-bold text-emerald-300 outline-none focus:border-emerald-400"
                          />
                          <button
                            type="button"
                            onClick={() => void saveSingleStock(p.id)}
                            disabled={savingId === p.id}
                            className="rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60"
                          >
                            Guardar uds
                          </button>
                          <button
                            type="button"
                            onClick={() => void saveSingleStock(p.id, 0)}
                            disabled={savingId === p.id}
                            className="rounded-lg border border-red-400/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-60"
                          >
                            0 (Agotar)
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* SECCION 1B: APARTADO DEDICADO DE EXISTENCIAS / INVENTARIO */}
        {activeTab === "stock" && (
          <section className="mt-5 space-y-4">
            <div className="flex flex-col justify-between gap-3 rounded-3xl border border-emerald-400/35 bg-emerald-500/10 p-5 sm:flex-row sm:items-center">
              <div>
                <h2 className="flex items-center gap-2 font-display text-xl font-bold text-emerald-200">
                  <Boxes className="h-5 w-5" />
                  Control de existencias ({inStockCount} disponibles ·{" "}
                  {soldOutCount} agotados)
                </h2>
                <p className="mt-1 text-xs text-[#E5DEC9] sm:text-sm">
                  Pon cuántas unidades tienes de cada producto. Si pones{" "}
                  <strong>0</strong>, aparecerá automáticamente como{" "}
                  <strong>Agotado</strong> en la tienda y motivará a los
                  clientes a comprar lo que queda.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void saveAllStock()}
                disabled={bulkStockSaving}
                className="shrink-0 rounded-2xl bg-emerald-400 px-5 py-3 text-sm font-extrabold text-[#090807] transition hover:brightness-110 disabled:opacity-60"
              >
                {bulkStockSaving ? "Guardando..." : "Guardar todas"}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {products.map((p) => {
                const isZero =
                  !p.in_stock ||
                  (p.stock_quantity !== null && p.stock_quantity <= 0);
                const isLow =
                  !isZero &&
                  p.stock_quantity !== null &&
                  p.stock_quantity <= 5;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center gap-3.5 rounded-3xl border bg-[#141210] p-3.5 ${
                      isZero
                        ? "border-red-500/45"
                        : isLow
                        ? "border-amber-400/45"
                        : "border-white/10"
                    }`}
                  >
                    <img
                      src={p.image_url}
                      alt={p.name}
                      className={`h-20 w-16 shrink-0 rounded-2xl object-cover ${
                        isZero ? "opacity-45 grayscale" : ""
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#D4AF37]">
                          {p.volume}
                        </span>
                        {isZero ? (
                          <span className="rounded-full border border-red-400/50 bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-300">
                            AGOTADO (0)
                          </span>
                        ) : isLow ? (
                          <span className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                            Últimas {p.stock_quantity}
                          </span>
                        ) : p.stock_quantity !== null ? (
                          <span className="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                            {p.stock_quantity} uds
                          </span>
                        ) : (
                          <span className="rounded-full border border-white/15 bg-black/30 px-2 py-0.5 text-[10px] text-[#9E9586]">
                            Sin límite
                          </span>
                        )}
                      </div>

                      <h3 className="mt-0.5 truncate font-display text-sm font-bold text-[#FAF7F2] sm:text-base">
                        {p.name}
                      </h3>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => stepStockDraft(p.id, -1)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0A0908] text-[#FAF7F2] hover:border-[#D4AF37]"
                          aria-label="Restar 1 existencia"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={stockDrafts[p.id] ?? ""}
                          onChange={(e) =>
                            setStockDrafts((prev) => ({
                              ...prev,
                              [p.id]: e.target.value.replace(/\D/g, ""),
                            }))
                          }
                          placeholder="∞"
                          className="h-8 w-16 rounded-lg border border-white/15 bg-[#0A0908] text-center text-sm font-extrabold text-[#FAF7F2] outline-none focus:border-emerald-400"
                        />
                        <button
                          type="button"
                          onClick={() => stepStockDraft(p.id, 1)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0A0908] text-[#FAF7F2] hover:border-[#D4AF37]"
                          aria-label="Sumar 1 existencia"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => void saveSingleStock(p.id)}
                          disabled={savingId === p.id}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-400 px-3 text-xs font-extrabold text-[#090807] hover:brightness-110 disabled:opacity-60"
                        >
                          <Save className="h-3 w-3" />
                          Guardar
                        </button>

                        <button
                          type="button"
                          onClick={() => void saveSingleStock(p.id, 0)}
                          disabled={savingId === p.id}
                          className="h-8 rounded-lg border border-red-400/40 bg-red-500/10 px-2.5 text-[11px] font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-60"
                          title="Poner en 0 y marcar como Agotado"
                        >
                          0
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* SECCION 2: TODOS LOS PRODUCTOS (EDICION RAPIDA EN VIVO) */}
        {activeTab === "products" && (
          <section className="mt-5 grid grid-cols-1 gap-4">
            {products.map((p) => {
              const isPending = p.price === 0;
              return (
                <div
                  key={p.id}
                  className={`flex flex-col gap-4 rounded-3xl border bg-[#141210] p-4 sm:flex-row sm:items-center ${
                    isPending ? "border-amber-400/45" : "border-white/10"
                  }`}
                >
                  <img
                    src={p.image_url}
                    alt={p.name}
                    className={`h-24 w-20 shrink-0 rounded-2xl object-cover ${
                      !p.in_stock ? "opacity-50 grayscale" : ""
                    }`}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D4AF37]">
                        {p.category} · {p.volume}
                      </span>
                      {p.badge && (
                        <span className="rounded-full border border-white/10 bg-black/40 px-2 py-0.5 text-[10px] text-[#C9C1B4]">
                          {p.badge}
                        </span>
                      )}
                      {isPending && (
                        <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          Pendiente de precio
                        </span>
                      )}
                      {p.stock_quantity !== null && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            p.stock_quantity <= 3
                              ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                              : "border-emerald-400/40 bg-emerald-500/10 text-emerald-300"
                          }`}
                        >
                          Stock: {p.stock_quantity} uds
                        </span>
                      )}
                    </div>

                    <h3 className="mt-1 font-display text-lg font-bold text-[#FAF7F2]">
                      {p.name}
                    </h3>

                    {/* Referencia privada del costo detectado en la foto */}
                    {p.original_price ? (
                      <p className="mt-0.5 text-xs text-[#9E9586]">
                        Etiqueta original foto:{" "}
                        <strong className="text-[#C9C1B4]">
                          {formatCOP(p.original_price)}
                        </strong>{" "}
                        → +$10.000 sugerido:{" "}
                        <strong className="text-[#F3D37A]">
                          {formatCOP(p.original_price + 10000)}
                        </strong>
                      </p>
                    ) : (
                      <p className="mt-0.5 text-xs text-[#7E7568]">
                        Sin etiqueta de precio en la foto original
                      </p>
                    )}
                  </div>

                  {/* Controles rapidos: precio, stock, editar y eliminar */}
                  <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                    <div className="relative w-32">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#9E9586]">
                        $
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={priceDrafts[p.id] ?? ""}
                        onChange={(e) =>
                          setPriceDrafts((prev) => ({
                            ...prev,
                            [p.id]: e.target.value.replace(/\D/g, ""),
                          }))
                        }
                        placeholder="Precio"
                        className="w-full rounded-xl border border-white/15 bg-[#0A0908] py-2 pl-6 pr-2 text-sm font-bold text-[#F3D37A] outline-none focus:border-[#D4AF37]"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => void saveSinglePrice(p.id)}
                      disabled={savingId === p.id}
                      className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#F3D37A] to-[#D4AF37] px-3 py-2 text-xs font-extrabold text-[#090807] hover:brightness-110 disabled:opacity-60"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Guardar
                    </button>

                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={stockDrafts[p.id] ?? ""}
                        onChange={(e) =>
                          setStockDrafts((prev) => ({
                            ...prev,
                            [p.id]: e.target.value.replace(/\D/g, ""),
                          }))
                        }
                        placeholder="Uds"
                        title="Existencias (vacío = sin límite)"
                        className="w-16 rounded-xl border border-white/15 bg-[#0A0908] px-2 py-2 text-center text-xs font-bold text-[#FAF7F2] outline-none focus:border-emerald-400"
                      />
                      <button
                        type="button"
                        onClick={() => void saveSingleStock(p.id)}
                        disabled={savingId === p.id}
                        className="rounded-xl border border-white/15 bg-[#1B1814] px-2.5 py-2 text-[11px] font-bold text-[#E5DEC9] hover:border-emerald-400/60 hover:text-emerald-300 disabled:opacity-60"
                        title="Guardar existencias"
                      >
                        Uds
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => void toggleStock(p)}
                      disabled={savingId === p.id}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        p.in_stock
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                          : "border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                      }`}
                    >
                      {p.in_stock ? "En stock" : "Agotado"}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(p)}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-[#C9C1B4] hover:border-[#D4AF37]/50 hover:text-[#FAF7F2]"
                      title="Editar producto"
                      aria-label="Editar producto"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void deleteProduct(p)}
                      disabled={savingId === p.id}
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-[#9E9586] hover:border-red-500/40 hover:text-red-300"
                      title="Eliminar producto"
                      aria-label="Eliminar producto"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* SECCION 3: PEDIDOS RECIBIDOS */}
        {activeTab === "orders" && (
          <section className="mt-5">
            {orders.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-[#141210] px-6 py-16 text-center">
                <ClipboardList className="mx-auto h-10 w-10 text-[#7E7568]" />
                <h2 className="mt-3 font-display text-xl font-bold text-[#FAF7F2]">
                  Aún no hay pedidos registrados
                </h2>
                <p className="mt-1 text-sm text-[#9E9586]">
                  Comparte tu link de ventas por WhatsApp y los pedidos
                  aparecerán aquí automáticamente.
                </p>
                <button
                  type="button"
                  onClick={handleCopyStoreLink}
                  className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/40 px-5 py-2 text-sm font-semibold text-[#F3D37A] hover:bg-[#D4AF37]/10"
                >
                  <Copy className="h-4 w-4" />
                  Copiar link de ventas
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => {
                  const meta = ORDER_STATUS_META[order.status] ?? ORDER_STATUS_META.pendiente;
                  const formattedDate = new Date(order.created_at).toLocaleString(
                    "es-CO",
                    {
                      dateStyle: "short",
                      timeStyle: "short",
                    }
                  );

                  return (
                    <div
                      key={order.id}
                      className="rounded-3xl border border-white/10 bg-[#141210] p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2.5 py-0.5 text-xs font-bold text-[#F3D37A]">
                              #{order.order_code}
                            </span>
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.className}`}
                            >
                              {meta.label}
                            </span>
                            <span className="text-xs text-[#8E8577]">
                              {formattedDate}
                            </span>
                          </div>
                          <h3 className="mt-2 font-display text-lg font-bold text-[#FAF7F2]">
                            {order.customer_name}
                          </h3>
                          {order.customer_phone && (
                            <p className="text-xs text-[#B2A99B]">
                              Tel: {order.customer_phone}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xl font-extrabold text-[#F3D37A]">
                            {formatCOP(order.total)}
                          </span>

                          <select
                            value={order.status}
                            onChange={(e) =>
                              void handleOrderStatusChange(
                                order.id,
                                e.target.value as OrderStatus
                              )
                            }
                            className="rounded-xl border border-white/15 bg-[#0A0908] px-3 py-2 text-xs font-semibold text-[#FAF7F2] outline-none focus:border-[#D4AF37]"
                          >
                            <option value="pendiente">Pendiente</option>
                            <option value="confirmado">Confirmado</option>
                            <option value="entregado">Entregado</option>
                            <option value="cancelado">Cancelado</option>
                          </select>

                          {order.customer_phone && (
                            <a
                              href={buildCustomerReplyWhatsAppUrl(
                                order.customer_phone,
                                order.order_code,
                                order.customer_name
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2 text-xs font-bold text-[#090807] hover:brightness-110"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              WhatsApp
                            </a>
                          )}
                        </div>
                      </div>

                      <ul className="mt-3 space-y-1.5 text-sm text-[#E5DEC9]">
                        {(order.items ?? []).map((item, idx) => (
                          <li
                            key={`${order.id}-${item.product_id}-${idx}`}
                            className="flex items-center justify-between gap-2"
                          >
                            <span>
                              <strong className="text-[#F3D37A]">
                                {item.quantity}x
                              </strong>{" "}
                              {item.name}
                              {item.volume ? ` (${item.volume})` : ""}
                            </span>
                            <span className="text-xs font-semibold text-[#B2A99B]">
                              {formatCOP(item.subtotal)}
                            </span>
                          </li>
                        ))}
                      </ul>

                      {order.notes && (
                        <p className="mt-3 rounded-xl border border-white/10 bg-black/30 px-3.5 py-2 text-xs text-[#C9C1B4]">
                          <strong>Nota / Entrega:</strong> {order.notes}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Modal para crear o editar producto completo */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setModalOpen(false)}
          />

          <div className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#D4AF37]/30 bg-[#141210] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h2 className="font-display text-xl font-bold text-[#FAF7F2]">
                {formState.id ? "Editar producto" : "Nuevo producto"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full border border-white/10 p-1.5 text-[#C9C1B4] hover:text-[#FAF7F2]"
                aria-label="Cerrar modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs text-[#C9C1B4]">
                  Nombre del producto *
                </label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) =>
                    setFormState({ ...formState, name: e.target.value })
                  }
                  placeholder="Ej: Brandy Domecq (Botella)"
                  className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm text-[#FAF7F2] outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#C9C1B4]">
                    Categoría
                  </label>
                  <input
                    type="text"
                    value={formState.category}
                    onChange={(e) =>
                      setFormState({ ...formState, category: e.target.value })
                    }
                    className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm text-[#FAF7F2] outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#C9C1B4]">
                    Presentación
                  </label>
                  <input
                    type="text"
                    value={formState.volume}
                    onChange={(e) =>
                      setFormState({ ...formState, volume: e.target.value })
                    }
                    placeholder="750 ml"
                    className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm text-[#FAF7F2] outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#C9C1B4]">
                    Precio de venta (COP)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formState.price}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        price: e.target.value.replace(/\D/g, ""),
                      })
                    }
                    className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm font-bold text-[#F3D37A] outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#C9C1B4]">
                    Costo foto (opcional)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formState.original_price}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        original_price: e.target.value.replace(/\D/g, ""),
                      })
                    }
                    placeholder="Solo visible aquí"
                    className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm text-[#C9C1B4] outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#C9C1B4]">
                  Descripción de marketing
                </label>
                <textarea
                  rows={3}
                  value={formState.description}
                  onChange={(e) =>
                    setFormState({ ...formState, description: e.target.value })
                  }
                  className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm text-[#FAF7F2] outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[#C9C1B4]">
                    Etiqueta / Badge
                  </label>
                  <input
                    type="text"
                    value={formState.badge}
                    onChange={(e) =>
                      setFormState({ ...formState, badge: e.target.value })
                    }
                    placeholder="Últimas unidades"
                    className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm text-[#FAF7F2] outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#C9C1B4]">
                    Existencias (vacío = sin límite)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formState.stock_quantity}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        stock_quantity: e.target.value.replace(/\D/g, ""),
                      })
                    }
                    placeholder="Ej: 7"
                    className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm font-bold text-emerald-300 outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-[#C9C1B4]">
                    Orden en tienda
                  </label>
                  <input
                    type="number"
                    value={formState.sort_order}
                    onChange={(e) =>
                      setFormState({ ...formState, sort_order: e.target.value })
                    }
                    className="w-full rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm text-[#FAF7F2] outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#C9C1B4]">
                  Foto del producto (sube desde tu celular o pega URL)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={formState.image_url}
                    onChange={(e) =>
                      setFormState({ ...formState, image_url: e.target.value })
                    }
                    placeholder="/images/products/..."
                    className="flex-1 rounded-xl border border-white/10 bg-[#0A0908] px-3.5 py-2.5 text-sm text-[#FAF7F2] outline-none focus:border-[#D4AF37]"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/10 px-3 py-2.5 text-xs font-bold text-[#F3D37A] hover:bg-[#D4AF37]/20">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingPhoto ? "Subiendo..." : "Subir foto"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handlePhotoUpload(e)}
                      className="hidden"
                      disabled={uploadingPhoto}
                    />
                  </label>
                </div>
              </div>

              <label className="flex items-center gap-2.5 pt-1 text-sm text-[#E5DEC9]">
                <input
                  type="checkbox"
                  checked={formState.in_stock}
                  onChange={(e) =>
                    setFormState({ ...formState, in_stock: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#D4AF37]"
                />
                Disponible en stock hoy
              </label>

              {formError && (
                <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2 text-xs text-red-200">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-[#C9C1B4] hover:text-[#FAF7F2]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="gold-glow rounded-xl bg-gradient-to-r from-[#F3D37A] to-[#D4AF37] px-5 py-2.5 text-xs font-extrabold text-[#090807] disabled:opacity-60"
                >
                  {formSaving ? "Guardando..." : "Guardar producto"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
