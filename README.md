# Document Review

Upload a PDF, review extracted values against verbatim source quotes, and carry forward reviews whose evidence survives a revision.

## Run locally

Copy `.env.example` to `.env` and set `OPENAI_API_KEY` and `OPENAI_MODEL`. Use a model that supports structured outputs. Then run:

```sh
docker compose up
```

Open http://127.0.0.1:3000. The migration service seeds v1 of the three sample documents, and the worker extracts them asynchronously. Open **Invoice — Meridian Office Supplies**, review all five fields, then upload `fixtures/documents/invoice-001.v2.pdf` as a revision. The due date and total amount should return to pending. The other three reviews should carry over. Use the version selector to revisit v1.

Run `pnpm install`, then `pnpm build`, `pnpm lint`, and `pnpm test` for local checks. The worker image includes Poppler's `pdftotext`. After editing the code, use `docker compose up --build` to rebuild. Set `APP_PORT` if port 3000 is in use.

## Workspace and data model

`apps/web` owns the browser workflow and builds independently. `apps/server` keeps the Express API, migrations, and BullMQ worker together so the API and worker share the same database code and schema. They run as separate processes so an extraction cannot block an HTTP request. The API serves the built UI from the same origin. Turborepo runs workspace scripts for builds, checks, and tests.

A document owns ordered versions and each version stores its PDF, parsed text, and extraction status. Extracted values are unique by version and field. Reviews keep corrections and notes beside the model's original result. A carried review links back to its source review. Extraction attempts retain the prompt, provider response when available, and outcome in Postgres.

## Queue and recovery

Uploads commit a queued version to Postgres and return `202` without waiting for Redis or the LLM. The worker reconciles queued rows into BullMQ jobs using version and attempt as the job ID. It claims a version only while that attempt is queued. Final status and extracted fields commit together. A late worker cannot finalize an expired lease or a newer attempt.

Redis coordinates work. Postgres holds the durable job intent, outcomes, values, and reviews. Redis can be flushed and the worker will reconstruct queued jobs. An interrupted extraction becomes visibly failed after its two-minute lease expires. Retry creates a new attempt. The UI polls every two seconds while any document is queued or extracting, then stops. The local workload needs only occasional status updates, so polling keeps the transport and recovery behavior simple.

## Evidence and revisions

The worker checks each quote verbatim against that version's parsed text. Missing fields and unsupported quotes become gaps with reasons. For carry-over, the worker matches the field key in the immediately preceding version and compares the verified quotes after trimming and collapsing whitespace. This tolerates rewrapping and movement across the page. A different excerpt can trigger another review even if its meaning is the same.

An unchanged quote carries forward the approval or correction and its note. Fields with changed or missing evidence remain pending and display the previous result and review. Historic versions retain their own text and reviews at `GET /documents/:id/versions/:number`. A revision upload returns `409` while the current version is queued or extracting.

## Verification and scope

Run `pnpm test:smoke` against a running stack with provider credentials. It creates test documents and makes two live invoice extraction calls. It checks the seeded market report's missing-income gap, exact source quotes, review counts, revision history, and a parser failure followed by retry. Set `SMOKE_URL` for a different app port. Unit tests cover fabricated quotes and evidence comparison after line wrapping and movement.

The live invoice test returned three carried reviews and two pending fields in v2, `due_date` and `total_amount`. We also tested parser failure and retry, duplicate queue delivery, and a Redis flush with full stack restart during an extraction. The restart preserved existing values, reviews, and prior failures. The interrupted document became retryable and completed with five unique fields.

The local scope uses text-based PDFs, one reviewer workflow, and a same-origin web app. OCR, authentication, deployment, and PDF highlighting are future work. At 10,000 documents, I would paginate the list, aggregate progress in the list query, batch reconciliation, store PDF bytes in object storage, and add queue and provider monitoring.
