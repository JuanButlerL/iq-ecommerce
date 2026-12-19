// Fotos de producto con mucho margen blanco: se recorta el borde blanco (o transparente) y se centra en 4:3 con un
// aire chico, así el producto llena la tarjeta. Solo si la esquina es blanca: una foto de ambiente no se toca.
// Si algo falla (formato raro, sharp no disponible), se sube la imagen tal cual.

const PADDING_RATIO = 0.04;

export async function trimWhiteMargins(file: File): Promise<File> {
  try {
    const { default: sharp } = await import("sharp");
    const input = Buffer.from(await file.arrayBuffer());
    const base = sharp(input, { failOn: "none" }).rotate();
    const meta = await base.metadata();
    if (!meta.width || !meta.height) return file;

    // Color de la esquina superior izquierda: tiene que ser blanco (o transparente) para recortar.
    const { data: corner } = await sharp(input, { failOn: "none" }).rotate().ensureAlpha().extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    const [r = 0, g = 0, b = 0, a = 255] = corner;
    const transparent = a < 20;
    if (!transparent && Math.min(r, g, b) < 238) return file;

    const trimmed = await sharp(input, { failOn: "none" }).rotate().trim({ threshold: 20 }).toBuffer({ resolveWithObject: true });
    const { width, height } = trimmed.info;
    // Casi sin margen (o un recorte que se come casi toda la imagen): se deja como estaba.
    if (width * height > meta.width * meta.height * 0.92 || width * height < meta.width * meta.height * 0.05) return file;

    // Se centra en un lienzo 4:3 (el recuadro de las tarjetas) con un aire chico: entra entera con "contain" y con
    // "cover" no se corta en los costados.
    const pad = Math.round(Math.max(width, height) * PADDING_RATIO);
    const canvasWidth = Math.max(width + pad * 2, Math.round(((height + pad * 2) * 4) / 3));
    const canvasHeight = Math.max(height + pad * 2, Math.round((canvasWidth * 3) / 4));
    const left = Math.floor((canvasWidth - width) / 2);
    const top = Math.floor((canvasHeight - height) / 2);
    const background = transparent ? { r: 255, g: 255, b: 255, alpha: 0 } : { r: 255, g: 255, b: 255, alpha: 1 };
    let output = sharp(trimmed.data).extend({ top, bottom: canvasHeight - height - top, left, right: canvasWidth - width - left, background });
    output = file.type === "image/png" ? output.png() : file.type === "image/webp" ? output.webp({ quality: 88 }) : output.jpeg({ quality: 88, mozjpeg: true });
    const buffer = await output.toBuffer();
    return new File([new Uint8Array(buffer)], file.name, { type: file.type });
  } catch (error) {
    console.error("trimWhiteMargins: se sube la imagen sin recortar.", error);
    return file;
  }
}
