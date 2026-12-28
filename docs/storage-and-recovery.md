# BarHQ database recovery

BarHQ stores account records and workspaces together in SQLite. Keep SQLite backups and Settings → Export JSON files private. A SQLite backup includes all workspaces, account details, and password hashes. The Settings export holds one workspace's business records. Use a new sign-in when recovering a workspace from JSON.

Once the service uses persistent storage, point `DATA_DIR` at the mounted writable directory. Only files under that mount survive replacement of the instance. Export and verify the records you need before attaching storage or redeploying. Render Free may offer no way to copy the active database. If that happens, use a verified Settings export to rehearse recovery on a separate machine.

Run the recovery commands with Node.js 22.16 or later.

## Rehearsal and standard procedure

1. On a machine with authorized filesystem access to the database, make a consistent snapshot with the SQLite backup API. Create a private destination directory first.
   `node scripts/sqlite-recovery.cjs backup /path/to/data/barhq.sqlite /private/backup/barhq-YYYY-MM-DD.sqlite`
2. In a separate test environment, restore to a fresh path.
   `node scripts/sqlite-recovery.cjs restore /private/backup/barhq-YYYY-MM-DD.sqlite /private/rehearsal/barhq.sqlite`
3. Start the server with `DATA_DIR` set to that rehearsal directory. Sign in again and verify accounts and representative linked records. Restoring intentionally clears old sessions and crew sharing links. Confirm after a restart that the records still exist.
4. After a successful rehearsal, prepare the production migration to persistent storage. Keep encrypted copies outside the hosting service and verify recovery periodically. Use the backup command to snapshot a running database and restore to a fresh path.

The tool verifies SQLite integrity and foreign keys, writes with mode 0600, and refuses to replace an existing database or sidecar. All commands run locally.

## Recover one workspace from Settings → Export JSON

1. In two separate private directories, set up a blank account template and a place for the restored copy. Start BarHQ on your machine with `HOST=127.0.0.1 DATA_DIR=/private/recovery-template npm start`. Register one account and stop the server while that account is still empty.
2. Run the restore command with your Settings export and the template database. The destination directory must already exist.

   ```sh
   node scripts/sqlite-recovery.cjs restore-workspace /private/barhq-export.json /private/recovery-template/barhq.sqlite /private/rehearsal/barhq.sqlite
   ```

3. Start BarHQ with `HOST=127.0.0.1 DATA_DIR=/private/rehearsal npm start`. Sign in with the recovery account. Check representative bookings and their linked records, stock quantities, issued invoices, and the next invoice number. Restart and confirm those records are still there.

The copy uses the template account's credentials, plan, and trial dates. You can review and re-export the recovered records, including issued invoices above the recovery account's trial limits. Saving changes still requires a workspace within that account's limits. Keep the source export and the template. The recovered data is as recent as the export, and any crew briefing links need to be created again.
