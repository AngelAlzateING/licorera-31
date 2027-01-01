import type { Metadata, Viewport } from "next";
import { Playfair_Display, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

/**
 * Configuracion de tipografias de Google:
 * - Playfair Display: titulos elegantes de edicion especial 31 de diciembre.
 * - Plus Jakarta Sans: cuerpo moderno y muy legible en pantallas moviles.
 */
const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
  display: "swap",
});

// Metadatos SEO y vista previa atractiva al compartir el enlace por WhatsApp
export const metadata: Metadata = {
  title: "Licorera 31 · Especial Fin de Año",
  description:
    "Pide tus licores originales y estampillados para celebrar este 31 de diciembre. Entrega rápida y pedido directo por WhatsApp. Nequi, Daviplata y efectivo.",
  openGraph: {
    title: "Licorera 31 · Especial Fin de Año 🥂",
    description:
      "Aguardiente Amarillo, Rosado del Tolima y Tapa Roja listos para hoy 31. Arma tu pedido en segundos y confírmalo por WhatsApp.",
    type: "website",
    locale: "es_CO",
  },
};

export const viewport: Viewport = {
  themeColor: "#090807",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`${playfair.variable} ${jakarta.variable} dark`}>
      <body className="min-h-screen bg-[#090807] font-sans text-[#FAF7F2] antialiased selection:bg-[#D4AF37]/30 selection:text-[#F3D37A]">
        {children}
      </body>
    </html>
  );
}
