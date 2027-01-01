#!/usr/bin/env node
/**
 * Script ultra-rapido para publicar uno o varios productos en Licorera 31
 * EN SEGUNDOS (sin git push y sin redesplegar Vercel).
 *
 * Uso:
 *   node scripts/quick-add.mjs '<JSON_ARRAY_DE_PRODUCTOS>'
 *
 * Cada item del JSON puede incluir:
 *   {
 *     name, description, category, volume, price, original_price,
 *     badge, stock_quantity, sort_order,
 *     image_search?: "texto para buscar packshot oficial en tiendas CO",
 *     image_file?: "ruta local de foto si no se busca en web",
 *     wide?: true/false
 *   }
 */

import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

const BASE_URL = process.env.LICORERA_URL || "https://licorera-31.vercel.app";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "FinDeAno31!";
const STORES = [
  "https://www.jumbocolombia.com",
  "https://www.olimpica.com",
  "https://www.locatelcolombia.com",
  "https://www.mercaldas.com",
];

async function findOfficialPackshot(query) {
  for (const store of STORES) {
    try {
      const url = `${store}/api/catalog_system/pub/products/search/${encodeURIComponent(
        query
      )}?_from=0&_to=2`;
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!r.ok) continue;
      const arr = await r.json();
      const img = Array.isArray(arr) ? arr[0]?.items?.[0]?.images?.[0]?.imageUrl : null;
      if (img) return img;
    } catch {
      // Siguiente tienda
    }
  }
  return null;
}

async function loginAdmin() {
  const res = await fetch(`${BASE_URL}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  if (!res.ok) throw new Error("Fallo login admin: " + res.status);
  return (res.headers.get("set-cookie") || "").split(";")[0];
}

async function uploadLocalJpg(cookie, filePath) {
  const base64 = fs.readFileSync(filePath).toString("base64");
  const res = await fetch(`${BASE_URL}/api/admin/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ mimeType: "image/jpeg", dataBase64: base64 }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error("Fallo upload imagen: " + JSON.stringify(data));
  return data.url;
}

async function main() {
  const rawArg = process.argv[2];
  if (!rawArg) {
    console.error("Pasa un JSON (o ruta a archivo .json) con los productos a agregar.");
    process.exit(1);
  }

  const rawJson = fs.existsSync(rawArg) ? fs.readFileSync(rawArg, "utf8") : rawArg;
  const items = JSON.parse(rawJson);
  const list = Array.isArray(items) ? items : [items];

  const cookie = await loginAdmin();
  const scriptPath = path.resolve("scripts", "studio_frame.py");

  for (const item of list) {
    let imageUrl = item.image_url || "";

    if (!imageUrl) {
      const tmpOut = path.join(os.tmpdir(), `licorera31_${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`);
      let sourceUrl = item.image_source_url || null;
      if (!sourceUrl && item.image_search) {
        sourceUrl = await findOfficialPackshot(item.image_search);
      }

      const pyArgs = [scriptPath, "--out", tmpOut];
      if (sourceUrl) {
        pyArgs.push("--url", sourceUrl);
        if (item.wide) pyArgs.push("--wide");
        if (item.crop_right) pyArgs.push("--crop-right", String(item.crop_right));
      } else if (item.image_file) {
        pyArgs.push("--file", item.image_file);
      } else {
        throw new Error(`No hay imagen para ${item.name}`);
      }

      execFileSync("python", pyArgs, { stdio: "pipe" });
      imageUrl = await uploadLocalJpg(cookie, tmpOut);
      try {
        fs.unlinkSync(tmpOut);
      } catch {}
    }

    const res = await fetch(`${BASE_URL}/api/admin/products`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        name: item.name,
        description: item.description || "",
        category: item.category || "Otros",
        volume: item.volume || "",
        price: Number(item.price) || 0,
        original_price:
          item.original_price !== undefined ? item.original_price : null,
        image_url: imageUrl,
        badge: item.badge || "Edición 31",
        in_stock: item.stock_quantity === 0 ? false : item.in_stock !== false,
        stock_quantity:
          item.stock_quantity !== undefined ? item.stock_quantity : null,
        sort_order: item.sort_order ?? 20,
      }),
    });

    const data = await res.json();
    console.log("LIVE:", res.status, data.product?.name, "->", data.product?.image_url);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
