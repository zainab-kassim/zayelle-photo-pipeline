// Upload endpoint for app/page.tsx: takes one image, returns both WebP sizes.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Metadata } from "sharp";
import { isSupportedFormat, resizeToWebp } from "../../../src/resize";

export const runtime = "nodejs"; // Sharp needs Node, not the Edge runtime

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB

// Vercel's filesystem is read-only, so only save to output/ when running locally
const SAVE_TO_DISK = !process.env.VERCEL;

const fail = (error: string, status: number) => Response.json({ error }, { status });

export const POST = async (request: Request) => {
  try {
    // 1. Get the uploaded file from the form
    const form = await request.formData();
    const file = form.get("file");

    if (!(file instanceof File)) return fail("No file uploaded", 400);
    if (file.size > MAX_BYTES) return fail("File is over 25 MB", 413);

    // 2. Turn it into a Buffer and check it's an image we support
    const input = Buffer.from(await file.arrayBuffer());

    let meta: Metadata;
    try {
      meta = await sharp(input).metadata();
    } catch {
      return fail("That file isn't an image", 415);
    }

    if (!meta.format || !isSupportedFormat(meta.format)) {
      const hint = meta.format === "heif" ? " — iPhone HEIC isn't supported, upload a JPG or PNG" : "";
      return fail(`Unsupported format: ${meta.format ?? "unknown"}${hint}`, 415);
    }

    // 3. Resize into both WebP sizes
    const start = performance.now();
    const results = await resizeToWebp(input);
    const ms = Math.round(performance.now() - start);

    // 4. Build file names, optionally save to output/, and send back as base64
    const baseName = path.parse(file.name).name.replace(/[^\w-]+/g, "-") || "image";

    if (SAVE_TO_DISK) {
      await mkdir("output", { recursive: true });
    }

    const outputs = [];
    for (const result of results) {
      const fileName = `${baseName}-${result.name}.webp`;

      if (SAVE_TO_DISK) {
        await writeFile(path.join("output", fileName), result.buffer);
      }

      outputs.push({
        name: result.name,
        width: result.width,
        height: result.height,
        bytes: result.bytes,
        fileName,
        dataUrl: `data:image/webp;base64,${result.buffer.toString("base64")}`,
      });
    }

    return Response.json({
      original: {
        name: file.name,
        bytes: file.size,
        width: meta.autoOrient?.width ?? meta.width,
        height: meta.autoOrient?.height ?? meta.height,
        format: meta.format,
      },
      outputs,
      ms,
    });
  } catch (error) {
    console.error(error);
    return fail(error instanceof Error ? error.message : "Something went wrong", 500);
  }
};
