import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config";

// File storage behind one small interface, so photos can move to Cloudflare R2
// later by adding one more class here.
export interface FileStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

/** Keys are made by the server only (shopId/uuid.ext); this guards against path tricks anyway. */
function safeKey(key: string): string {
  if (!/^[a-zA-Z0-9/_.-]+$/.test(key) || key.includes("..") || key.startsWith("/")) throw new Error("Bad storage key");
  return key;
}

export class LocalStore implements FileStore {
  constructor(private dir: string) {}
  private p(key: string) {
    return path.join(this.dir, safeKey(key));
  }
  async put(key: string, bytes: Uint8Array) {
    const file = this.p(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
  }
  async get(key: string) {
    return new Uint8Array(await fs.readFile(this.p(key)));
  }
  async remove(key: string) {
    await fs.rm(this.p(key), { force: true });
  }
}

export class SupabaseStore implements FileStore {
  private ready: Promise<void> | undefined;
  constructor(
    private url: string,
    private serviceKey: string,
    private bucket: string,
  ) {}

  private async client() {
    const { createClient } = await import("@supabase/supabase-js");
    return createClient(this.url, this.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  private async ensureBucket() {
    this.ready ??= (async () => {
      const c = await this.client();
      const { data } = await c.storage.getBucket(this.bucket);
      if (!data) {
        const { error } = await c.storage.createBucket(this.bucket, { public: false, fileSizeLimit: "10MB" });
        if (error && !/already exists/i.test(error.message)) throw error;
      }
    })().catch((e) => {
      this.ready = undefined;
      throw e;
    });
    return this.ready;
  }

  async put(key: string, bytes: Uint8Array, contentType: string) {
    await this.ensureBucket();
    const c = await this.client();
    const { error } = await c.storage.from(this.bucket).upload(safeKey(key), bytes, { contentType, upsert: true });
    if (error) throw error;
  }
  async get(key: string) {
    const c = await this.client();
    const { data, error } = await c.storage.from(this.bucket).download(safeKey(key));
    if (error || !data) throw error ?? new Error("File not found");
    return new Uint8Array(await data.arrayBuffer());
  }
  async remove(key: string) {
    const c = await this.client();
    await c.storage.from(this.bucket).remove([safeKey(key)]);
  }
}

let store: FileStore | undefined;
let override: FileStore | undefined;

export function getStore(): FileStore {
  if (override) return override;
  if (!store) {
    store =
      config.supabaseUrl && config.supabaseServiceKey
        ? new SupabaseStore(config.supabaseUrl, config.supabaseServiceKey, config.storageBucket)
        : new LocalStore(config.localStorageDir);
  }
  return store;
}

export function setStoreForTests(s: FileStore | undefined): void {
  override = s;
}
