import "server-only";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";

export interface ObjectStorage {
  readonly kind: "local" | "s3" | "supabase";
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
}

class LocalDisk implements ObjectStorage {
  readonly kind = "local" as const;
  constructor(private root: string) {}
  private p(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Invalid key");
    return full;
  }
  async put(key: string, body: Uint8Array) {
    const f = this.p(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, body);
  }
  async get(key: string) {
    try {
      return new Uint8Array(await readFile(this.p(key)));
    } catch {
      return null;
    }
  }
  async remove(key: string) {
    await unlink(this.p(key)).catch(() => {});
  }
}

/** Any S3-compatible bucket (Supabase Storage S3 endpoint, AWS S3, Cloudflare R2). Objects stay private. */
class S3 implements ObjectStorage {
  readonly kind = "s3" as const;
  private client: AwsClient;
  constructor(private endpoint: string, private bucket: string, accessKeyId: string, secretAccessKey: string, region: string) {
    this.client = new AwsClient({ accessKeyId, secretAccessKey, region, service: "s3" });
  }
  private url(key: string) {
    return `${this.endpoint.replace(/\/$/, "")}/${this.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }
  async put(key: string, body: Uint8Array, contentType: string) {
    const res = await this.client.fetch(this.url(key), { method: "PUT", body: body as unknown as BodyInit, headers: { "content-type": contentType } });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  }
  async get(key: string) {
    const res = await this.client.fetch(this.url(key));
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }
  async remove(key: string) {
    await this.client.fetch(this.url(key), { method: "DELETE" });
  }
}

/**
 * Supabase Storage through its REST API, with the project's service key (never sent to browsers). Used when the
 * Supabase project's URL and key are set but no S3 settings are. The private bucket is made on first upload.
 */
class SupabaseStorage implements ObjectStorage {
  readonly kind = "supabase" as const;
  private ready = false;
  constructor(private base: string, private key: string, private bucket: string) {}
  private headers(extra: Record<string, string> = {}) {
    // Legacy service-role keys are JWTs and go in both headers; the newer sb_secret_ keys go in apikey only.
    return { apikey: this.key, ...(this.key.startsWith("sb_") ? {} : { authorization: `Bearer ${this.key}` }), ...extra };
  }
  private url(path: string, key: string) {
    return `${this.base.replace(/\/$/, "")}/storage/v1/${path}/${this.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }
  private async makeBucket() {
    const res = await fetch(`${this.base.replace(/\/$/, "")}/storage/v1/bucket`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify({ id: this.bucket, name: this.bucket, public: false }),
    });
    // 409 / "already exists" means another request made it first.
    if (!res.ok && !/exist/i.test(await res.text())) throw new Error(`Couldn't create the storage bucket (${res.status})`);
    this.ready = true;
  }
  async put(key: string, body: Uint8Array, contentType: string) {
    const send = () => fetch(this.url("object", key), { method: "POST", body: body as unknown as BodyInit, headers: this.headers({ "content-type": contentType, "x-upsert": "true", "cache-control": "max-age=3600" }) });
    let res = await send();
    if (!res.ok && !this.ready && /bucket not found/i.test(await res.clone().text())) {
      await this.makeBucket();
      res = await send();
    }
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    this.ready = true;
  }
  async get(key: string) {
    const res = await fetch(this.url("object/authenticated", key), { headers: this.headers() });
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }
  async remove(key: string) {
    await fetch(this.url("object", key), { method: "DELETE", headers: this.headers() });
  }
}

let instance: ObjectStorage | null = null;

export function storage(): ObjectStorage {
  if (instance) return instance;
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SECRET_KEY, STORAGE_BUCKET } = process.env;
  const supabaseKey = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_SECRET_KEY;
  instance =
    S3_ENDPOINT && S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY
      ? new S3(S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION ?? "us-east-1")
      : SUPABASE_URL && supabaseKey
        ? new SupabaseStorage(SUPABASE_URL, supabaseKey, STORAGE_BUCKET || "squall-files")
        : new LocalDisk(process.env.STORAGE_DIR ?? (process.env.VERCEL ? "/tmp/.storage" : path.join(process.cwd(), ".storage")));
  return instance;
}

export function storageStatus() {
  const s = storage();
  return { kind: s.kind, durable: s.kind !== "local" || process.env.NODE_ENV !== "production" };
}

const SIGNATURES: [string, number[]][] = [
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/png", [0x89, 0x50, 0x4e, 0x47]],
  ["image/webp", [0x52, 0x49, 0x46, 0x46]],
  ["application/pdf", [0x25, 0x50, 0x44, 0x46]],
];

/** Determine the real type from the file's first bytes (never trust the browser's claim). HEIC is checked by its ftyp box. */
export function sniffType(bytes: Uint8Array): string | null {
  for (const [type, sig] of SIGNATURES) if (sig.every((b, i) => bytes[i] === b)) return type;
  const ftyp = String.fromCharCode(...bytes.slice(4, 12));
  if (ftyp.startsWith("ftypheic") || ftyp.startsWith("ftypheix") || ftyp.startsWith("ftypmif1")) return "image/heic";
  return null;
}
