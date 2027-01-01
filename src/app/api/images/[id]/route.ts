import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase";

/**
 * GET /api/images/[id]
 * Sirve imagenes subidas al instante desde Supabase con cache inmutable en el CDN de Vercel.
 */
export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const supabase = getSupabaseServerClient();

    const { data, error } = await supabase
      .from("product_images")
      .select("mime_type, data_base64")
      .eq("id", id)
      .single();

    if (error || !data) {
      return new NextResponse("Imagen no encontrada", { status: 404 });
    }

    const buffer = Buffer.from(data.data_base64, "base64");
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": data.mime_type || "image/jpeg",
        "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Error cargando imagen", { status: 500 });
  }
}
