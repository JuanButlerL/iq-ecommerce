import { assertAdminSection } from "@/lib/auth/admin";
import { AppError } from "@/lib/errors/app-error";
import { routeError, routeOk } from "@/lib/http/route";
import { uploadContentFile } from "@/lib/storage/home-slide-images";

// Videos de las publicaciones mayoristas (versión nueva). Cortos: para algo largo conviene un link de YouTube.
const allowedVideoMimeTypes = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const maxVideoSize = 40 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    await assertAdminSection("wholesale");
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      throw new AppError("Upload inválido.", 400, true);
    }

    if (!allowedVideoMimeTypes.has(file.type)) {
      throw new AppError("Formato de video no soportado. Usá MP4 o WEBM.", 400, true);
    }

    if (file.size > maxVideoSize) {
      throw new AppError("El video supera el máximo de 40 MB. Para uno más largo, pegá el link de YouTube.", 400, true);
    }

    return routeOk(await uploadContentFile("wholesale-video", file));
  } catch (error) {
    return routeError(error);
  }
}
