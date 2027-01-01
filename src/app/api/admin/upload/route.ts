import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { getAdminDbSecret, getSupabaseServerClient } from "@/lib/supabase";

/**
 * POST /api/admin/upload (Protegido)
 * Sube una imagen optimizada directamente a Supabase (public.product_images)
 * y devuelve la URL publica `/api/images/<id>`, lista para usarse al instante
 * sin necesidad de hacer commit ni redesplegar en Vercel.
 */
export const dynamic = "force-dynamic";

const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    let mimeType = "image/jpeg";
    let base64 = "";

    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Falta el archivo de imagen." },
          { status: 400 }
        );
      }
      mimeType = file.type || "image/jpeg";
      const buf = Buffer.from(await file.arrayBuffer());
      base64 = buf.toString("base64");
    } else {
      const body = (await request.json()) as {
        mimeType?: string;
        dataBase64?: string;
      };
      mimeType = body.mimeType || "image/jpeg";
      base64 = (body.dataBase64 || "").replace(/^data:image\/\w+;base64,/, "");
    }

    if (!ALLOWED_MIMES.has(mimeType)) {
      return NextResponse.json(
        { error: "Formato no soportado. Usa JPG, PNG o WEBP." },
        { status: 400 }
      );
    }

    if (!base64 || base64.length > 3_500_000) {
      return NextResponse.json(
        { error: "Imagen vacía o demasiado pesada (máximo 2.5 MB)." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServerClient();
    const { data: imageId, error } = await supabase.rpc("admin_upload_image", {
      p_secret: getAdminDbSecret(),
      p_mime_type: mimeType,
      p_data_base64: base64,
    });

    if (error || !imageId) {
      console.error("Error RPC admin_upload_image:", error);
      return NextResponse.json(
        { error: "No se pudo guardar la imagen." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        id: imageId,
        url: `/api/images/${imageId}`,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Error en POST /api/admin/upload:", err);
    return NextResponse.json(
      { error: "Error subiendo la imagen." },
      { status: 500 }
    );
  }
}
