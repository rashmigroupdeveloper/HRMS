# Letter artwork and PDF preview safety — 2026-12-03

Second repair slice from the consolidated simulation/QA findings. The earlier reminder fix remains in the working
tree. No frontend, schema, library, folder-structure or role changes.

## Cause and repair

Image uploads only checked magic bytes. Template readiness described configured image references. PDFKit's png-js
library can throw from its asynchronous zlib callback for damaged compressed data or invalid row filters; that
exception is outside pdfmake's getBuffer promise.

New core/pdf/letter-images.ts validates PNG structure, bounded zlib inflation and row filters (including Adam7 passes),
then uses the existing pdf-lib image embedder to check PNG/JPEG structure. JPEG inputs are copied into an exact
ArrayBuffer because its embedder ignores a pooled Buffer's byte offset. Images are limited to 16 million pixels,
with at most 64 MiB inflated PNG scanlines. JPEG validation is structural/embedding validation, not a full independent
JPEG pixel decoder. PNG chunk CRCs are not checked (the renderer does not use them).

A further probe reproduced png-js mishandling empty Adam7 passes in a valid 2x1 interlaced PNG. Interlaced images
under five pixels wide are now refused as unsupported; re-export them without interlacing. Normal PNG/JPEG and a
supported 8x8 interlaced PNG render successfully.

Letterhead uploads, retained-image selection (including create with imageIds) and company-logo uploads validate
before storage/selection. The shared renderer validates all image inputs again before starting PDFKit, protecting
retained historical header/footer/signature images, default company logos and image blocks. The letter service maps
InvalidLetterImageError to recoverable BAD_REQUEST with an upload-again message. No global exception handlers,
silent omission, duplicate artwork store or rewriting of retained files/PDFs was added. Readiness metadata still
means configured parts, not continuous filesystem-integrity monitoring.

## Access and evidence

Existing scope rules stay in place: shared template changes require group-wide Letter templates Edit;
company-bound templates require whole-company capability; outside-company details remain NOT_FOUND; logo uploads
require whole-company Organization Edit. The shared image catalogue retains its existing visibility rule.

`tests/data-access-letter-image-safety.test.ts` covers:

- Magic-only/truncated PNG and invalid JPEG headers; bad zlib data and invalid row filters; the narrow interlaced case.
- Valid alpha PNG, JPEG passed in a pooled Buffer, and supported interlaced PNG.
- Malformed header/footer/company-logo/image-block inputs rejected before PDFKit runs.
- A real Node child process handles each former crash probe and then renders a valid PDF, remaining alive afterwards.
- Scoped API/service calls reject outside-company template read/write; malformed uploads cannot complete the template.
- Valid artwork makes a template ready. Corrupting only that test's retained header file produces BAD_REQUEST on
  preview and reuse. Restoring the fixture permits preview again. Invalid logo upload leaves hasLogo false.

Focused run: 7/7 passed across the new safety file and existing data-access-company-branding.test.ts.
The first added JPEG probe exposed the byte-offset issue, which was fixed. The first narrow interlaced render probe
exposed the empty-pass exception and timeout, which was fixed by rejecting that unsupported format. An early full
run using the failing JPEG version was stopped; only the later completed run counts as full regression evidence.

A synthetic PDF with alpha header/footer/signature artwork was generated outside the repository, rendered with
Poppler and visually inspected: no clipped text, missing artwork or overlaps. This was a renderer check, not a
browser click-through. No UI files changed, so the desktop/mobile UI screenshot workflow was not applicable.

## Final checks

Final full-suite run: **564/564 tests passed across 106 files** (348.44 seconds), including approval delegation.
Typecheck and production build passed; the existing frontend large-chunk
warning remains. A compiled-production renderer probe also rejected damaged PNG data, then rendered valid artwork
in the same process. API tracker and data-access checks passed (493 APIs; 214 repository functions / 56 watched
tables). Frontend lint passed with the existing HodDialogs Fast Refresh warning.
The test runner emitted existing PostgreSQL client.query deprecation warnings. `git diff --check` passed.
No real employee data, real mail delivery or deployment was used. Other QA findings remain in BACKLOG.md.

Documentation updated: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md and this verification record.
