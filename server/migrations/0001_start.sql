-- One row, made with the database. `last` is the highest number given to a change so far, and
-- `schema` the newest version of the app's tables that a device has used.
CREATE TABLE store (id TEXT NOT NULL, last INTEGER NOT NULL, schema INTEGER NOT NULL);
INSERT INTO store (id, last, schema) VALUES (lower(hex(randomblob(16))), 0, 0);

-- The latest version of every row of every device.
CREATE TABLE rows (
  table_name TEXT NOT NULL, id TEXT NOT NULL, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL,
  data TEXT NOT NULL, number INTEGER NOT NULL, PRIMARY KEY (table_name, id)
) WITHOUT ROWID;
CREATE UNIQUE INDEX rows_by_number ON rows (number);

-- The weekly copies. `last` is the store's number when the copy was taken.
CREATE TABLE copies (id INTEGER PRIMARY KEY, taken_at INTEGER NOT NULL, rows INTEGER NOT NULL, last INTEGER NOT NULL);
CREATE TABLE copy_rows (
  copy_id INTEGER NOT NULL, table_name TEXT NOT NULL, id TEXT NOT NULL, updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (copy_id, table_name, id)
) WITHOUT ROWID;
