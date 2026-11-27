// Lambda handler: runs when a photo is uploaded to the originals bucket,
// resizes it, and saves both WebPs to OUTPUT_BUCKET.
import path from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { S3Event } from "aws-lambda";
import { resizeToWebp } from "./resize";

// Created once, outside the handler, so warm Lambdas reuse the connection
const s3 = new S3Client({});

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".avif"];

export const handler = async (event: S3Event) => {
  const outputBucket = process.env.OUTPUT_BUCKET;
  if (!outputBucket) throw new Error("OUTPUT_BUCKET is not set");

  // One upload is usually one record, but S3 can batch several
  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    // S3 sends keys URL-encoded with spaces as "+", e.g. "red+dress.jpg"
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));

    // 1. Skip anything that isn't an image
    const { name, ext } = path.parse(key);
    if (!IMAGE_EXTENSIONS.includes(ext.toLowerCase())) {
      console.log(`Skipping ${key}: not a supported image`);
      continue;
    }

    // 2. Download the original
    const original = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!original.Body) throw new Error(`${key} has no body`);
    const input = Buffer.from(await original.Body.transformToByteArray());

    // 3. Resize into both WebP sizes
    const start = performance.now();
    const results = await resizeToWebp(input);
    const ms = Math.round(performance.now() - start);

    // 4. Upload both, keeping any folder path: "dresses/red.jpg" -> "dresses/red-large.webp"
    const folder = path.posix.dirname(key);
    const prefix = folder === "." ? "" : `${folder}/`;

    await Promise.all(
      results.map((result) =>
        s3.send(
          new PutObjectCommand({
            Bucket: outputBucket,
            Key: `${prefix}${name}-${result.name}.webp`,
            Body: result.buffer,
            ContentType: "image/webp",
            CacheControl: "public, max-age=31536000, immutable",
          }),
        ),
      ),
    );

    const sizes = results.map((r) => `${r.name} ${r.width}x${r.height} ${Math.round(r.bytes / 1024)}KB`).join(", ");
    console.log(`Resized ${key} (${Math.round(input.length / 1024)}KB) in ${ms}ms -> ${sizes}`);
  }
};
