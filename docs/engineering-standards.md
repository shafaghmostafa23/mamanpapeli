# Engineering standards — required

## Boundaries and releases
Keep the modular Fastify application and a single flock-protected SQLite OCR dispatcher. Routes authorize and validate. Services enforce invariants. Never perform network calls inside write transactions. Preserve identifiers, DTOs, historical paths and opaque text keys. Apply additive migrations on the API before starting a compatible worker. Use an isolated staging database, credentials, bucket, namespace and uploads root. Never mount production as a fallback. No automatic production deploy.

Run gen-app-texts --check, tsc --noEmit for all workspaces, API and shared tests including Persian Tesseract, admin build and repeat the same isolated latency test before and after each phase. Record errors including 429 separately and never count rejected requests as successful throughput. Read p95 <=300 ms, ordinary write <=500 ms, 5xx <=0.5%, no lost references, all critical tests pass. Test rollout and rollback before owner approval.

## Budgets
API 15 s, admin 30 s, PDF upload 180 s, metadata 30 s, rendering and external OCR 120 s, Tesseract 180 s, DB busy wait <=5 s. Budget includes response body and retries. Pass cancellation down to streams and child processes. Proxy timeouts are idle guards, not whole-operation timers. Never retry a failed mutation without an idempotency key or verified content and ownership. At most two retries for transient network failures, 429 and temporary 5xx with jitter, exponential backoff and Retry-After under the remaining deadline. No retries for validation, access denial or invalid files.

## Storage and cache
Private by default. Never accept filesystem paths or object prefixes from a client. Verify type, byte count, checksum, ACL and completed upload before admitting jobs. Use bounded temporary space. Do not remove files referenced by any existing item. Orphan reports are dry-run first, quarantine 30 days and recheck immediately before approved disposal. Never delete from backup or migrate in place. Backup DB and corresponding versioned file manifest every 6 h to encrypted independent storage, retain 7 days at 6 h, 30 daily, 12 monthly. Restore monthly into isolated scratch space and verify integrity, foreign keys, content digests and old links. Stop writes and drain queues before rollback. Preserve dual-read access after switching new writes back to local.

Cache immutable versioned public assets for one year, revalidate HTML, bypass SW cache. Private files, account data and job status require no-store including proxies. Bound application caches by bytes, entries and lifetime. Include scope and invalidate on changes across processes.

## Failure handling
Keep error and message fields stable. Include safe request/incident references and retry classification. Never forward raw upstream messages, headers, credentials, file content, query values or phone numbers. Emit allowlisted JSON diagnostics. Restrict health details and audit history to Owner. Track latency distribution, process pressure, DB busy events, queue age, worker heartbeat, storage failures and space. Rotate logs, cap retention and rehearse outage alerts. Keep liveness independent of OCR. Use distinct service principals and rate limits per action, account and trusted proxy IP.
