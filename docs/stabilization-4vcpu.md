# Stabilization on the upgraded host

Branch feat/stabilization-4vcpu from 6c5ff8b. The initial lab notes below predate the owner-approved production rollout. Keep the old staging union mount out of isolated tests.

## Production release and PDF upload incident

Released e96d3c1 and then 2f61b1c. API memory limit 2 GiB, CPU weight 200, two password workers. One OCR dispatcher, 100% CPU and 1200 MiB. Local files remain authoritative. Replica activation and independent encrypted backups are separate from this deployment.

The mixed isolated run with 1,000 logins in groups of ten and 20 admin uploads completed all exams and extractions. Total runtime fell from 115,928 to 75,874 ms. The p95 times in ms were login 1089 → 858, config 6 → 2, exam creation 40 → 32, progress 6 → 14, submission 4 → 14, review 2 → 3 and bank 6 → 6. A separate simultaneous burst from a shared IP admitted 98 of 1000 logins and returned 902 HTTP 429 responses. This is an outstanding capacity limitation. These isolated measurements do not establish live throughput.

The first release coupled child-process cancellation to request stream close. A completed HTTP body could cancel pdfinfo and yield a false 400 before enqueueing. In-process injection missed it. The fix ties cancellation to an unfinished response disconnect or deadline. The same 1,158,094-byte five-page input went from HTTP 400 to 200, queued, identical bytes. Verified over loopback on the production host with isolated DB and uploads. Both local and HTTPS readiness passed. No sample questions were published.

Run from apps/api with Node 22 and Poppler installed:

```sh
node --import tsx --test test/http-upload.test.ts
```

Set TEST_PDF to a local sample to repeat with other inputs. Check live POST status codes and queue progress separately. Before rollback drain requests, preserve the verified pre-hotfix SQLite snapshot and current writes, and restart only the API with a compatible build. Reverting to e96d3c1 reintroduces the upload fault. Never overwrite the live database with the snapshot.

## Capacity decision

The shared machine has 4 vCPUs, 7.8 GiB RAM, 99 GB SSD (85 GB available at handoff), 2 GB swap. Observed API ~231 MB, OCR ~97 MB, staging API ~135 MB, staging mount ~95 MB. These are snapshots, not peaks. Only OCR had an explicit CPU quota and memory maximum among these services.

|Isolated single OCR process|Six pages ms|Peak MiB|Throttled intervals|Characters|
|---|---:|---:|---:|---:|
|60%, 800M|8927|155|94|198|
|100%, 1200M|5380|152|13|198|
|200%, 2G|5272|155|0|198|

One run per profile using profile-ocr.ts, synthetic English text at 300 dpi, Poppler and single-thread fas+eng Tesseract. 100% saves 39.7% over 60%. Doubling to 200% saves another 2.0%. This does not establish memory requirements or Persian accuracy on dense scans. Trial 100% with 900M high and 1200M maximum first. Compare against 200%/2G on mixed scans while measuring API tails, RSS, throttling, swap and OOM. Keep a single dispatcher under flock. SQLite claim, cancellation and restart checkpoints do not provide a distributed lease.

Prioritize API with CPUWeight 200 and no hard CPU quota, MemoryHigh 1500M and MemoryMax 2G for a trial. Bound staging API at 50%/768M and staging mount at 25%/384M. Keep staging OCR off during live traffic. Reserve remaining capacity for the OS, Nginx, cache and transient loads. Check staging mount cache disk use separately. Revert trial limits if latency, swap or kills regress. No automated installation.

## Reproducible comparisons

Run apps/api/stage-check.sh from apps/api under Bash with BENCH_LOGINS=20, Node 22.23.5, Poppler and Persian+English Tesseract. The server lab on the upgraded host used a separate dynamic user, no external network, private tmp, protected home and system, read-only source, Nice 15, CPUWeight 5, CPUQuota 200%, MemoryMax 2G. Node reported 2 available CPUs and used one password worker. This protects live traffic and does not measure unrestricted four-core capacity.

Fastify inject, synthetic 20k questions, 5k PDF rows, 20 admins and 1k student accounts. Each small wave measures 20 bank reads (page size 15), 1000 configs, 20 simultaneous logins and reads issued about 100 ms into login. Values are successful p95 ms and maximum event loop delay in ms. Each prior row on the same machine is the comparison. Single runs include scheduling noise. No browser, TLS, real storage or OCR time included.

|Lab phase|Tests passed|Bank|Config|Bank during|Config during|Login|Lag|
|---|---:|---:|---:|---:|---:|---:|---:|
|0|68|85|582|42|529|2599|585|
|1|69|82|575|40|554|2601|610|
|2|69|81|597|45|517|2566|579|
|7 before serialized response cache|76|97|764|43|690|2758|746|
|7 final|77|96|615|43|503|2581|559|

Initial phase 3 lab run passed 62/70. Successful account authentication was incorrectly consuming the failed-login budget. Reset that counter on success. SSH disconnected and automated approval initially failed on quota. Intermediate retests ran on the Mac (Node 26.7.0, 10 CPUs). Final lab reruns cover the combined changes. Do not compare absolute Mac timings with the server.

|Mac phase|Passed locally|Bank|Config|Bank during|Config during|Login|Lag|
|---|---:|---:|---:|---:|---:|---:|---:|
|2 archive, performance only|—|34|130|27|153|499|194|
|3|67|34|128|19|140|473|171|
|4|70|34|125|30|165|522|206|
|5|71|41|129|17|105|424|129|
|6|72|37|131|31|160|525|202|
|7|73|35|126|26|132|487|171|
|7 history and deadlines|73|34|126|17|117|440|145|
|7 serialized config and bounded push|74|35|97|16|84|407|104|

Local wave had no HTTP errors. Mac counts exclude two loopback integrations and one missing Persian Tesseract test. Both loopback tests passed separately before the final cache change. All four TypeScript checks, 403 generated text keys and admin build passed. Bank JS remains 861 kB minified, 237 kB gzip. Notify/help also have static imports.

Phase 5 local SQL p95 ms, 30 repetitions after three warm-ups. Absent duplicate stem without images 59.074 → 0.044, ID 0.650 → 0.794, text 9.704 → 10.965, bank 1.445 → 1.028, insert 0.141 → 0.140. Indexing 20k in a tight loop took 475 ms. Background batches use 100 records and a 50 ms pause. Search regressions require repeated measurements and image-heavy samples.

## Full burst and release gates

Baseline 6c5ff8b in server lab with 1,000 simultaneous logins succeeded 1,000/1,000, p50/95/99 53955/101452/105731 ms, elapsed 106782 ms, 9/s, lag 804 ms. Bank/config p95 96/542 and during login 40/455. This workload differs from the small waves. The new benchmark exits nonzero on either 429 or error, with rejected calls excluded from latency and goodput. Run node --import tsx scripts/load-benchmark.ts with BENCH_LOGINS unset. A local single-address burst admitted 104/1000, 896 limited, successful p95 1869 ms. This explicitly fails capacity acceptance. Do not increase the waiting list to hide CPU saturation. Test a paced school arrival profile and multiple source addresses, then size password capacity separately. Do not weaken password verification.

Final lab on the same limits, 77 passed, zero failed or skipped. Synthetic VACUUM INTO restore, foreign keys and legacy media hash passed. With test/fixtures/booklet.pdf and 20 logins, 20/20 PDFs queued on first attempt, none throttled. Verified same-owner active duplicate, other-owner cancellation rejected, cancel and retry. Bank/config p95 99/562 and during login 74/548 ms. Login p95 2783 ms, lag 631 ms. Queue admission only. No worker processed these test files.

Full final lab burst from one simulated address admitted 97/1000 and rejected 903 with 429, zero other errors. Success p50/95/99 6201/10962/11380 ms, elapsed 11380 ms, goodput 9/s, maximum lag 895 ms. Bank/config 101/571 and during login 43/441 ms. Exit 1 expected. Admission controls cap waiting work without raising throughput. Do not claim a login speedup by comparing different accepted populations. Config remains over budget despite the final small-wave improvement of 764 → 615 ms. HA, general write p95 and real client throughput are unverified.

## Change boundaries and reversibility

Paths below are relative to apps/api/src except where specified. Preserve additive columns, events, backups and files on rollback.

|Phase|Change and reason|Risk and regression coverage|Rollback|
|---|---|---|---|
|0|stage-check.sh, profile-ocr.ts, generator, AGENTS.md and standards for repeatability|Text drift and cross-environment access. Verify generated keys and isolated fixture|Discard lab and restore previous generator|
|1|monitoring.ts, app.ts and ocr/worker.ts expose readiness, heartbeat and bounded process metrics|Leakage and stale signal. Check unauthorized access and correlation|Remove dashboard dependency first, retain liveness|
|2|media-access.ts, admin API and Nginx protect originals and page previews|Legacy links require auth. Verify ownership, range and cache headers|Keep access guard and compatible authenticated viewer together|
|3|admission.ts, passwords.ts, admin/student routes and badges reduce overload|Shared IP throttling. Check isolation, expiry, success reset, 429 and full burst|Revert tuned thresholds with admission protection intact|
|4|resilience.ts, ocr/queue.ts, jobs.ts and checkpoint.ts bound work and resume pages|Stale snapshots. Test corrupt image, changed settings, slow body and retry budget|Drain and stop single dispatcher, keep source PDF, reprocess without snapshots|
|5|db.ts, ocr/lessons.ts and student config reduce scans and repeated encoding|Missed duplicates and stale data. Test updated stems, legacy rows and changed options. Cache scoped by field, 64 entries/8 MiB/30 s with local and external DB invalidation|Restore old lookup and bypass cache, leave shadow index|
|6|storage.ts, uploads.ts and upload callers stream PDFs and register media|Partial writes. Mock corrupt GET, traversal and legacy restore. Real S3 pending|Keep local originals, disable mirror for new writes, retain metadata and guard|
|7|Owner system page, audit_event, job history, student and admin errors, push.ts|Disclosure, timeout and overflow. Check Owner isolation, bounded delivery and synthetic restore|Revert compatible web artifacts, drain push, retain authorization and history|

Push is best-effort with four active calls and 4096 waiting. Overflow is logged as a count. This is not a durable outbox. A handler deadline does not undo a committed write. Verify status before resubmission. Ready media remains local. Optional MEDIA_MODE=mirror requires MEDIA_ENV=staging, MEDIA_ENDPOINT, MEDIA_BUCKET, MEDIA_REGION, MEDIA_ACCESS and MEDIA_SECRET. Use a private disposable bucket. New keys use staging/ and verified PUT + direct GET. No historical copy, remote serving or deletion is enabled.

Before rollout require a separate stage with no production fallback, complete file/DB inventory and checksum reconciliation, encrypted independent backup and restore rehearsal, restart during OCR, invalid PDF and interrupted upload, mixed Persian scans, real bucket outage and cold/warm reads, browser account switching, old links, simultaneous exam start/submit and uploads. Measure p95 reads ≤300 ms, ordinary writes ≤500 ms, 5xx ≤0.5%, no lost references, zero critical failures and agreed admission success. For rollback stop new writes, drain, restore compatible application artifacts and leave all added data intact. Never restore an old DB over live writes. Production requires separate explicit approval.
