/** Object storage backend. Keys are content-addressed paths like `global/<sha256>.pdf`. */
export interface StorageDriver {
  delete: (key: string) => Promise<void>;
  exists: (key: string) => Promise<boolean>;
  get: (key: string) => Promise<Buffer>;
  put: (key: string, body: Buffer, contentType?: string) => Promise<void>;
}
