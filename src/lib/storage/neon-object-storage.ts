import "server-only";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const endpoint = process.env.AWS_ENDPOINT_URL_S3;
const accessKeyId = process.env.NEON_STORAGE_ACCESS_KEY_ID ?? process.env.AWS_ACCESS_KEY_ID;
const secretAccessKey = process.env.NEON_STORAGE_SECRET_ACCESS_KEY ?? process.env.AWS_SECRET_ACCESS_KEY;
const region = process.env.NEON_STORAGE_REGION ?? process.env.AWS_REGION;
export const storageBucket = process.env.NEON_STORAGE_BUCKET || "assets";

export const objectStorageReady = Boolean(endpoint && accessKeyId && secretAccessKey && region);

const client = objectStorageReady
  ? new S3Client({
      endpoint,
      region,
      credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! },
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
    })
  : null;

export async function storeIncidentReport(key: string, body: Uint8Array, contentType: string) {
  if (!client) return false;
  await client.send(new PutObjectCommand({ Bucket: storageBucket, Key: key, Body: body, ContentType: contentType }));
  return true;
}

export async function getIncidentReportUrl(key: string) {
  if (!client) return null;
  return getSignedUrl(client, new GetObjectCommand({ Bucket: storageBucket, Key: key }), { expiresIn: 900 });
}

export async function deleteStoredObject(key: string) {
  if (!client) return;
  await client.send(new DeleteObjectCommand({ Bucket: storageBucket, Key: key }));
}
