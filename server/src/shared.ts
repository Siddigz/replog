// What the app and the online store say to each other.

/** The most rows in one request or reply. */
export const PAGE = 500;

/** The longest `data` that the store takes. It is ASCII, so its length is also its size in bytes. */
export const MAX_DATA = 100_000;

/** One version of a row. `data` is JSON of all its columns but `dirty`. */
export interface Change { table: string; id: string; updated_at: number; deleted: 0 | 1; data: string }

/** `store` is null, and `since` 0, on a device that has never reached a store. */
export interface SyncRequest { schema: number; store: string | null; since: number; changes: Change[] }
export interface SyncReply { store: string; next: number; changes: Change[]; more: boolean }

/** `rows` counts deleted rows too, which a copy also holds. */
export interface CopyInfo { id: number; taken_at: number; rows: number }

/** `next` is what to send as `after` for the rest of the copy, or null at its end. */
export interface CopyReply { changes: Change[]; next: string | null }
