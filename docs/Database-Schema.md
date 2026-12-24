# SQLite database schema

Reference for schema version 28. The baseline was generated from a fresh disposable database using `app.database.initialize`, `app.auth.initialize_auth` and the lazy `app.security_audit.record` table creation. No production data is included.

## Relationships

The schema does not declare foreign keys. The following are logical application relationships, so referential integrity is handled by application code.

- `runs`, `state`, `failed_files`, `two_way_state`, `remote_sync_state`, `job_notice_types`, `job_revisions` and `job_access` refer to `jobs.id` through `job_id`. `job_dependencies.job_id` and `parent_id` refer to jobs. Access rules may remain after job deletion to protect historical runs.
- `jobs.source_connection`, `dest_connection` and `directories.connection_id` identify connections. `jobs.source_directory` and `dest_directory` identify directories.
- `sessions.user_id`, `trusted_devices.user_id` and `user_login_events.user_id` identify `owner.id`. Notification deliveries may refer to a job.

## Tables

Nullable columns are marked Yes unless explicitly declared NOT NULL or an INTEGER PRIMARY KEY. SQLite permits NULL in non-integer primary keys unless separately constrained. Defaults are SQL expressions. The DDL below each table records checks and uniqueness constraints.

### `app_events`

Application event log.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | INTEGER | No | — | 1 |
| `ts` | REAL | Yes | — | — |
| `level` | TEXT | Yes | — | — |
| `message` | TEXT | Yes | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE app_events(id INTEGER PRIMARY KEY AUTOINCREMENT,ts REAL,level TEXT,message TEXT);
```

</details>

### `auth_attempts`

Authentication request throttling counters.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `key` | TEXT | Yes | — | 1 |
| `count` | INTEGER | No | — | — |
| `expires` | REAL | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE auth_attempts (
        key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires REAL NOT NULL);
```

</details>

### `automation_tokens`

Scoped automation credentials; digest stores the token hash.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | TEXT | Yes | — | 1 |
| `name` | TEXT | No | — | — |
| `digest` | TEXT | No | — | — |
| `scopes` | TEXT | No | — | — |
| `jobs` | TEXT | No | — | — |
| `expires` | REAL | No | — | — |
| `created` | REAL | No | — | — |
| `created_by` | TEXT | Yes | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE automation_tokens (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, digest TEXT UNIQUE NOT NULL,
                scopes TEXT NOT NULL, jobs TEXT NOT NULL, expires REAL NOT NULL, created REAL NOT NULL, created_by TEXT);
```

</details>

### `connections`

Saved remote or local connection definitions. Passwords are encrypted.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | TEXT | Yes | — | 1 |
| `name` | TEXT | Yes | — | — |
| `protocol` | TEXT | Yes | — | — |
| `host` | TEXT | Yes | — | — |
| `port` | INTEGER | Yes | — | — |
| `username` | TEXT | Yes | — | — |
| `password` | TEXT | Yes | — | — |
| `path` | TEXT | Yes | — | — |
| `verify_tls` | INTEGER | Yes | `1` | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE connections(id TEXT PRIMARY KEY,name TEXT,protocol TEXT,host TEXT,port INTEGER,username TEXT,password TEXT,path TEXT,verify_tls INTEGER DEFAULT 1);
```

</details>

### `directories`

Named paths on a mount or connection.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | TEXT | Yes | — | 1 |
| `name` | TEXT | No | — | — |
| `mount` | TEXT | Yes | — | — |
| `connection_id` | TEXT | Yes | — | — |
| `path` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE directories (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, mount TEXT,
                connection_id TEXT, path TEXT NOT NULL);
```

</details>

### `failed_files`

Per-job failed path records.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `job_id` | TEXT | No | — | 1 |
| `path` | TEXT | No | — | 2 |
| `reason` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE failed_files (
                job_id TEXT NOT NULL, path TEXT NOT NULL, reason TEXT NOT NULL,
                PRIMARY KEY(job_id,path));
```

</details>

### `job_access`

Optional per-job access restrictions. No row means everyone has access.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `job_id` | TEXT | Yes | — | 1 |
| `roles` | TEXT | No | — | — |
| `users` | TEXT | No | — | — |
| `authority` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE job_access (
  job_id TEXT PRIMARY KEY, roles TEXT NOT NULL, users TEXT NOT NULL,
  authority TEXT NOT NULL CHECK(authority IN ('network','admin'))
);
```

</details>

### `job_dependencies`

Parent job dependency for a job.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `job_id` | TEXT | Yes | — | 1 |
| `parent_id` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE job_dependencies (
                job_id TEXT PRIMARY KEY, parent_id TEXT NOT NULL);
```

</details>

### `job_notice_types`

Per-job notification event selections.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `job_id` | TEXT | Yes | — | 1 |
| `types` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE job_notice_types (job_id TEXT PRIMARY KEY, types TEXT NOT NULL);
```

</details>

### `job_revisions`

Job configuration change history.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | INTEGER | No | — | 1 |
| `job_id` | TEXT | No | — | — |
| `ts` | REAL | No | — | — |
| `changes` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE job_revisions (
                id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, ts REAL NOT NULL, changes TEXT NOT NULL);
```

</details>

### `jobs`

Sync job definitions, scheduling and transfer options.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | TEXT | Yes | — | 1 |
| `name` | TEXT | Yes | — | — |
| `source_type` | TEXT | Yes | — | — |
| `source_connection` | TEXT | Yes | — | — |
| `source_path` | TEXT | Yes | — | — |
| `dest_mount` | TEXT | Yes | — | — |
| `dest_path` | TEXT | Yes | — | — |
| `enabled` | INTEGER | Yes | `1` | — |
| `interval` | INTEGER | Yes | `0` | — |
| `cron` | TEXT | Yes | `''` | — |
| `include_patterns` | TEXT | Yes | `''` | — |
| `exclude_patterns` | TEXT | Yes | `''` | — |
| `created` | REAL | Yes | — | — |
| `source_mount` | TEXT | Yes | `''` | — |
| `delete_extras` | INTEGER | No | `0` | — |
| `source_directory` | TEXT | Yes | — | — |
| `dest_directory` | TEXT | Yes | — | — |
| `schedule_anchor` | REAL | Yes | — | — |
| `schedule_ui` | TEXT | Yes | — | — |
| `parallel_transfers` | INTEGER | No | `1` | — |
| `retry_attempts` | INTEGER | No | `3` | — |
| `retry_delay` | INTEGER | No | `1` | — |
| `reserve_mib` | INTEGER | No | `0` | — |
| `file_rules` | TEXT | No | `'{}'` | — |
| `bandwidth` | TEXT | No | `'{}'` | — |
| `priority` | INTEGER | No | `1` | — |
| `watch_enabled` | INTEGER | No | `0` | — |
| `watch_delay` | INTEGER | No | `60` | — |
| `trash_retention_days` | INTEGER | No | `0` | — |
| `verify_contents` | INTEGER | No | `0` | — |
| `dest_connection` | TEXT | Yes | — | — |
| `sync_mode` | TEXT | No | `'one_way'` | — |
| `verify_transfers` | INTEGER | No | `1` | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE jobs(id TEXT PRIMARY KEY,name TEXT,source_type TEXT,source_connection TEXT,source_path TEXT,dest_mount TEXT,dest_path TEXT,enabled INTEGER DEFAULT 1,interval INTEGER DEFAULT 0,cron TEXT DEFAULT '',include_patterns TEXT DEFAULT '',exclude_patterns TEXT DEFAULT '',created REAL, source_mount TEXT DEFAULT '', delete_extras INTEGER NOT NULL DEFAULT 0 CHECK(delete_extras IN (0,1)), source_directory TEXT, dest_directory TEXT, schedule_anchor REAL, schedule_ui TEXT, parallel_transfers INTEGER NOT NULL DEFAULT 1 CHECK(parallel_transfers BETWEEN 1 AND 4), retry_attempts INTEGER NOT NULL DEFAULT 3 CHECK(retry_attempts BETWEEN 1 AND 8), retry_delay INTEGER NOT NULL DEFAULT 1 CHECK(retry_delay BETWEEN 1 AND 60), reserve_mib INTEGER NOT NULL DEFAULT 0 CHECK(reserve_mib BETWEEN 0 AND 1048576), file_rules TEXT NOT NULL DEFAULT '{}', bandwidth TEXT NOT NULL DEFAULT '{}', priority INTEGER NOT NULL DEFAULT 1 CHECK(priority BETWEEN 0 AND 2), watch_enabled INTEGER NOT NULL DEFAULT 0, watch_delay INTEGER NOT NULL DEFAULT 60, trash_retention_days INTEGER NOT NULL DEFAULT 0, verify_contents INTEGER NOT NULL DEFAULT 0, dest_connection TEXT, sync_mode TEXT NOT NULL DEFAULT 'one_way' CHECK(sync_mode IN ('one_way','two_way')), verify_transfers INTEGER NOT NULL DEFAULT 1 CHECK(verify_transfers IN (0,1)));
```

</details>

### `notification_deliveries`

Notification delivery attempts and outcomes.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | INTEGER | No | — | 1 |
| `ts` | REAL | No | — | — |
| `provider` | TEXT | No | — | — |
| `event` | TEXT | No | — | — |
| `job_id` | TEXT | Yes | — | — |
| `status` | TEXT | No | — | — |
| `attempts` | INTEGER | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE notification_deliveries (
                id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, provider TEXT NOT NULL,
                event TEXT NOT NULL, job_id TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL);
```

</details>

### `owner`

User accounts, roles, password hashes and MFA state.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | INTEGER | No | — | 1 |
| `username` | TEXT | No | — | — |
| `password_hash` | TEXT | No | — | — |
| `must_change` | INTEGER | No | — | — |
| `totp_secret` | TEXT | Yes | — | — |
| `totp_step` | INTEGER | Yes | `-1` | — |
| `pending_secret` | TEXT | Yes | — | — |
| `pending_until` | REAL | Yes | — | — |
| `recovery` | TEXT | Yes | `'[]'` | — |
| `role` | TEXT | No | `'admin'` | — |
| `enabled` | INTEGER | No | `1` | — |
| `force_mfa` | INTEGER | No | `0` | — |
| `last_login` | REAL | Yes | — | — |
| `failed_attempts` | INTEGER | No | `0` | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE owner (
                id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL, must_change INTEGER NOT NULL,
                totp_secret TEXT, totp_step INTEGER DEFAULT -1, pending_secret TEXT,
                pending_until REAL, recovery TEXT DEFAULT '[]',
                role TEXT NOT NULL DEFAULT 'admin', enabled INTEGER NOT NULL DEFAULT 1,
                force_mfa INTEGER NOT NULL DEFAULT 0, last_login REAL,
                failed_attempts INTEGER NOT NULL DEFAULT 0);
```

</details>

### `preferences`

Application settings as serialized values.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `key` | TEXT | Yes | — | 1 |
| `value` | TEXT | Yes | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT);
```

</details>

### `remote_sync_state`

Remote sync comparison metadata by job and path.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `job_id` | TEXT | No | — | 1 |
| `path` | TEXT | No | — | 2 |
| `source_size` | INTEGER | Yes | — | — |
| `source_mtime` | REAL | Yes | — | — |
| `dest_size` | INTEGER | Yes | — | — |
| `dest_mtime` | REAL | Yes | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE remote_sync_state (
                job_id TEXT NOT NULL, path TEXT NOT NULL, source_size INTEGER,
                source_mtime REAL, dest_size INTEGER, dest_mtime REAL,
                PRIMARY KEY(job_id,path));
```

</details>

### `runs`

Sync execution history.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | TEXT | Yes | — | 1 |
| `job_id` | TEXT | Yes | — | — |
| `start` | REAL | Yes | — | — |
| `end` | REAL | Yes | — | — |
| `status` | TEXT | Yes | — | — |
| `summary` | TEXT | Yes | — | — |
| `logs` | TEXT | Yes | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE runs(id TEXT PRIMARY KEY,job_id TEXT,start REAL,end REAL,status TEXT,summary TEXT,logs TEXT);
```

</details>

### `security_audit`

Bounded security action outcomes.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | INTEGER | No | — | 1 |
| `ts` | REAL | No | — | — |
| `action` | TEXT | No | — | — |
| `status` | INTEGER | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE security_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, action TEXT NOT NULL, status INTEGER NOT NULL);
```

</details>

### `sessions`

Hashed session tokens and session lifecycle.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `token_hash` | TEXT | Yes | — | 1 |
| `purpose` | TEXT | No | — | — |
| `expires` | REAL | No | — | — |
| `last_activity` | REAL | Yes | — | — |
| `user_id` | INTEGER | No | `1` | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY, purpose TEXT NOT NULL, expires REAL NOT NULL, last_activity REAL, user_id INTEGER NOT NULL DEFAULT 1);
```

</details>

### `state`

Local sync comparison metadata by job and path.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `job_id` | TEXT | Yes | — | 1 |
| `path` | TEXT | Yes | — | 2 |
| `size` | INTEGER | Yes | — | — |
| `mtime` | REAL | Yes | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE state(job_id TEXT,path TEXT,size INTEGER,mtime REAL,PRIMARY KEY(job_id,path));
```

</details>

### `trusted_devices`

Hashed trusted-device tokens.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `token_hash` | TEXT | Yes | — | 1 |
| `expires` | REAL | No | — | — |
| `user_id` | INTEGER | No | `1` | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE trusted_devices(token_hash TEXT PRIMARY KEY, expires REAL NOT NULL, user_id INTEGER NOT NULL DEFAULT 1);
```

</details>

### `two_way_state`

Two-way sync digests and metadata for both sides.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `job_id` | TEXT | No | — | 1 |
| `path` | TEXT | No | — | 2 |
| `digest` | TEXT | No | — | — |
| `meta_a` | TEXT | No | — | — |
| `meta_b` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE two_way_state (
                job_id TEXT NOT NULL, path TEXT NOT NULL, digest TEXT NOT NULL,
                meta_a TEXT NOT NULL, meta_b TEXT NOT NULL, PRIMARY KEY(job_id,path));
```

</details>

### `user_login_events`

Login outcomes for user accounts.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `id` | INTEGER | No | — | 1 |
| `user_id` | INTEGER | Yes | — | — |
| `username` | TEXT | No | — | — |
| `ts` | REAL | No | — | — |
| `status` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE user_login_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, username TEXT NOT NULL,
                ts REAL NOT NULL, status TEXT NOT NULL);
```

</details>

### `resource_access`

Role and account restrictions for saved directories, sync sources and mounted storage. Missing rows grant everyone access.

| Column | Type | Nullable | Default | Primary key position |
| --- | --- | --- | --- | --- |
| `kind` | TEXT | No | — | 1 |
| `resource_id` | TEXT | No | — | 2 |
| `roles` | TEXT | No | — | — |
| `users` | TEXT | No | — | — |
| `authority` | TEXT | No | — | — |

<details><summary>Table definition</summary>

```sql
CREATE TABLE resource_access (
    kind TEXT NOT NULL CHECK(kind IN ('directory','source','mount')),
    resource_id TEXT NOT NULL, roles TEXT NOT NULL, users TEXT NOT NULL,
    authority TEXT NOT NULL CHECK(authority IN ('network','admin')),
    PRIMARY KEY(kind,resource_id));
```

</details>

## Indexes

SQLite creates indexes for primary and unique keys where applicable. Explicit indexes are listed below.

```sql
CREATE INDEX runs_job_start ON runs(job_id,start DESC);
```
