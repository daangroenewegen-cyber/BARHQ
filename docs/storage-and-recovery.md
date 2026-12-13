# BarHQ database recovery

BarHQ stores account records and workspaces together in SQLite. Keep backup files private: they contain business data and account credentials in hashed form. A backup can preserve existing accounts; Settings → Export JSON only exports one workspace and is not the same as a database backup.

Once the service uses persistent storage, point `DATA_DIR` at the mounted writable directory. Only files under that mount survive replacement of the instance. Do not attach storage or redeploy before exporting any existing records that need to survive. On Render Free, do not assume there is shell access or a way to copy the active database. If the database cannot be reached, plan recovery from a verified workspace export instead; this tool does not import JSON.

## Rehearsal and standard procedure

1. On a machine with authorized filesystem access to the database, make a consistent snapshot with the SQLite backup API. The destination directory must already exist and be private:
   `node scripts/sqlite-recovery.cjs backup /path/to/data/barhq.sqlite /private/backup/barhq-YYYY-MM-DD.sqlite`
2. On a separate test environment, restore to a fresh, empty path:
   `node scripts/sqlite-recovery.cjs restore /private/backup/barhq-YYYY-MM-DD.sqlite /private/rehearsal/barhq.sqlite`
3. Start the server with `DATA_DIR` set to that rehearsal directory. Sign in again and verify accounts and representative linked records. Restoring intentionally clears old sessions and crew sharing links. Confirm after a restart that the records still exist.
4. Only after a successful rehearsal, provision a persistent mount and prepare a production migration. Keep retention-managed encrypted copies outside the hosting service, and verify recovery periodically. Do not copy bare SQLite files from a running server or overwrite an existing production database.

The tool verifies SQLite integrity and foreign keys, writes with mode 0600, and refuses to replace an existing database or sidecar. It does not configure hosting, schedule backups, or upload data anywhere.
