import { createSupabaseAdminClient } from "@/lib/auth/supabase/admin";
import { env } from "@/lib/env";
import { writeLocalUpload } from "@/lib/storage/local-storage";

type UploadResult = {
  storagePath: string;
  publicUrl: string;
};

const extensionByMimeType: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

export async function uploadHomeSlideImage(file: File): Promise<UploadResult> {
  return uploadContentImage("home-slides", file);
}

// Same public bucket as product images, under its own folder.
export async function uploadContentImage(folder: string, file: File): Promise<UploadResult> {
  return uploadContentFile(folder, file);
}

// Cualquier archivo público (imágenes y videos): el tipo ya lo valida cada ruta de subida.
export async function uploadContentFile(folder: string, file: File): Promise<UploadResult> {
  if (!env.hasSupabaseAdmin) {
    return writeLocalUpload(folder, "general", file);
  }

  const supabase = createSupabaseAdminClient();
  const extension = extensionByMimeType[file.type] ?? "jpg";
  const storagePath = `${folder}/${crypto.randomUUID()}.${extension}`;
  const arrayBuffer = await file.arrayBuffer();

  const { error } = await supabase.storage.from(env.SUPABASE_PRODUCT_BUCKET).upload(storagePath, arrayBuffer, {
    cacheControl: "31536000",
    contentType: file.type,
    upsert: false,
  });

  if (error) {
    throw error;
  }

  const { data } = supabase.storage.from(env.SUPABASE_PRODUCT_BUCKET).getPublicUrl(storagePath);

  return { storagePath, publicUrl: data.publicUrl };
}
