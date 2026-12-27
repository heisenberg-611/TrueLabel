# F24 final verification — Sprint 4 — Member C

Scope: F24 food-label OCR only. Official upstream repository `shovon05/TrueLabel`, base commit `8f018b516c46c62a36e38b81e7634bb9e2da972e`. Fork `CodeArtisanNNZ/TrueLabel`, branch `F24-food-label-ocr-nusaiba`. No production deployment, no production data, no merge.

## Baseline before F24

A clean upstream clone and separate baseline archive were created with official upstream as the base. `npm ci`, `npm run build` and `npm test -- --runInBand` succeeded: **75 suites, 662 unit tests**. Baseline E2E started against a seeded isolated SQL.js database; catalog and N5 community suites passed. The unrelated existing F21/N6 test expected "Related catalog foods" in the blog video page and failed. The original cloud workspace later restarted; no successful count for the entire original E2E process was retained, so none is claimed here.

## Actual OCR and confidence

Python 3.12.16, Tesseract 5.5.0, English (`eng`), two deterministic and fictional food-label PNGs in `ocr-service/tests/fixtures/`. Real extraction is not a mock:

| Synthetic fixture | Tesseract mean valid word confidence | Observed policy |
| --- | ---: | --- |
| Clear label | 81.31 | Ready for review (not automatic analysis) |
| Deliberately blurred copy | 47.29 | Low confidence, correction/manual entry |

The Python test suite ran on the recovered and formatted code: **56 passed, one upstream Starlette TestClient/HTTPX deprecation warning**, in 6.69 s. Ruff E4/E7/E9/F/B/SIM/C90 (complexity ≤10) and Ruff format check for all 27 Python source/test files passed. Tests exercise image signatures and full decode, oversized/pixel limits, malformed/multiple multipart files, bearer authentication, blank results, true Tesseract extraction, native child timeout, busy request limits, temporary-file cleanup and confidence aggregation. Scores are engine estimates from two synthetic examples, not calibrated accuracy or food safety. The configurable default 75 separated these examples. More real, consented non-personal packaging across scripts and capture conditions is required before deployment.

## Actual full HTTP F24 integration

The app and the authenticated FastAPI service ran together in a loopback-only test process against a seeded disposable SQL.js database. The first complete HTTP run exposed a real bug: Multer can remove the upload buffer on rejecting multiple/malformed files; RxJS cleanup attempted to call `fill` on that missing buffer. The fix checks `Buffer.isBuffer` before wiping and always releases the concurrency lease. Regression coverage was added. **Second run: 8/8 passed**, with real Python OCR scores 81.31 / 47.29:

1. Clean label image → OCR response → accurate extraction → corrected user text → seeded F03 analysis.
2. Blurred image → low-confidence review → explicit correction → analysis.
3. Unavailable service → manual entry for manufacturer.
4. Invalid type, unexpected field, multiple files and missing file rejection.
5. Anonymous / inspector / missing-CSRF request rejection.
6. Missing confirmation, wrong session token, and mutation-field rejection.
7. OCR disabled → manual analysis, escaped XSS text.
8. Existing barcode scanner and known barcode catalog lookup remain functional.

No official F04 score generated; product, ingredient, nutrition, formulation-version and score-snapshot entity counts unchanged across these scenarios. F24 does not call write methods; this is a count invariant, not a production DB comparison.

## Frontend verification

The final client JS Node tests passed **7/7**: allowed format/size, preview lifecycle, upload contract, low confidence, fallback text preservation, malformed API response, cancellation/late response rejection, explicit correction/resubmission controls. Real Chromium with local services verified responsive upload and analysis at 320, 360, 390, 768 and 1280 px (document and main content widths equal to viewport; checked primary controls at least 44px). A separately generated synthetic label in the actual browser returned 93.71 confidence; degraded 36.79. Corrected text reached real F03 output, and required unchanged explicit confirmation before submit. Camera capture uses the native file picker where supported; physical devices not tested. Browser QA also intentionally stopped the Python process to verify manual fallback (see actual browser evidence below).

The revised healthy, degraded and deliberately stopped-service browser runs completed with exit 0. Manual fallback returned `status=manual`, `confidence=null`, empty extracted text, and preserved the already typed text; the confirmed manual flow reached real analysis. The browser initially exposed misleading raw `safe` hazard classification on an existing wheat/gluten allergen rule. F24 now displays "Allergen identified" and (if applicable) "Rule classification unknown"; other `safe` rule matches are explicitly not safety verification. The revised real browser asserted no standalone "safe" badge. An immediate preview assertion in the first fallback QA harness raced async image decode; the harness now waits for the preview and passed. No physical phone/camera or staging deployment was tested. [View genuine screenshots and evidence](screenshots/README.md).

## Full final repository checks

The final functional source was `fd004dff1401b998f668f8bbd0c72dee0a8cbbe8`. Documentation, whitespace-only test formatting and generated CSS were committed afterwards; no behavior changes.

| Check | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | Passed, 766 packages installed from existing lock. Existing upstream deprecation warnings were not suppressed or upgraded. |
| `npm run build` | Passed, exit 0; Tailwind & Nest production build |
| `./node_modules/.bin/tsc --noEmit` | Passed, exit 0 |
| `npm test -- --runInBand` (before final conflict/label refinements, e441203) | **88 suites, 734 tests, all passed** |
| Final `npm test -- --runInBand --testPathPattern='(label-\|ocr-config\|ocr-client\|ocr-confidence\|ocr-rate-limit\|confirm-label-text\|dark-mode)'` | **88 suites, 734 tests, all passed** on final source. The workspace pathname also matched the pattern, so Jest ran the entire suite. 72 more unit tests than upstream baseline. |
| `node --test test/f24-client-ui.test.cjs` | **7/7 passed**, repeated on final source; JS syntax checks passed for OCR client and service worker |
| Python `pytest -q` | **56 passed**, final restored source + formatting; one upstream dependency deprecation warning |
| Python Ruff selected lint/complexity and format | Passed |
| Real F24 HTTP E2E (in complete final regression run) | **8/8 passed** |
| Complete E2E with real loopback OCR and isolated seed data | **9/11 suites passed; 55/57 tests passed; 2 known upstream failures**, reproduced below |
| Browser QA | Healthy, blurred and actual service-failure flows passed; 5 upload and 5 analysis viewport checks, no horizontal overflow, checked controls ≥44px, no JS page errors |

### Existing unrelated failures confirmed on exact upstream

Targeted baseline command on a git archive of official commit `8f018b516c46c62a36e38b81e7634bb9e2da972e`, same synthetic SQL.js database/environment: `DB_TYPE=sqljs NODE_ENV=test DB_DATABASE=<isolated-db> DISABLE_CRON=true npm run test:e2e -- --runInBand f21-n6-sprint3 n3-recovery-diet`. **2 suites failed: 6 tests passed, 2 failed.**

Both exact failures occur in final regression and baseline:
- `test/f21-n6-sprint3.e2e-spec.ts:108`, N6 blog/video page expects "Related catalog foods" absent in response.
- `test/n3-recovery-diet.e2e-spec.ts:42`, N3 urgent medical-help recovery POST expects HTTP 200 but receives HTTP 201.

No modifications made to these other-member features/tests. All F24 tests passed on final code. F01/catalog, F03 analysis, F04 score, F21 formulation assertions, safety, N5 and community-workflows F12/F14, N4, F17 and F18 passed their applicable tested cases; the whole F21/N6 suite has the unrelated N6 failure above. The F11 reviews/rating and F13 report/evidence unit tests passed within all 734 unit tests. F12/F14 moderation, inspector transitions and audit/timeline E2E suite passed with seeded synthetic records.

### Database integration

No F24 table, migration, or production schema change was needed. F24 only reads the active rule base, performs pure calculations, and renders user-confirmed text. Existing F12/F14 migration `database/migrations/20261219_community_workflows.sql` contains inspector assignment/history columns, review moderation references/index, and moderation_actions audit table; its entities remain in existing module registration. Seeded SQL.js community integration succeeded. A production PostgreSQL migration status cannot be inferred from source; PostgreSQL server tools were not available in the isolated environment and no production database was accessed. Team must verify the migration against its authorized staging PostgreSQL database using the existing migration CLI before production deployment (F24 itself requires no additional migration).

## Reproduce the verification

Use a disposable local database and a private loopback OCR service; no actual catalog or client data:

```sh
npm ci
npm run build
npx tsc --noEmit
npm test -- --runInBand
node --test test/f24-client-ui.test.cjs

DB_TYPE=sqljs DB_DATABASE=/tmp/truelabel-f24.sqlite NODE_ENV=development DISABLE_CRON=true npm run seed

# In a separate local shell: install Tesseract and isolated pinned Python dependencies
cd ocr-service
python -m pip install -r requirements-dev.txt
python -m pytest -q
python -m ruff check --select E4,E7,E9,F,B,SIM,C90 --config "lint.mccabe.max-complexity=10" .
python -m ruff format --check .
# Choose a local demo token. Use the same value for both services.
OCR_SERVICE_TOKEN=test-local-only python -m uvicorn main:app --host 127.0.0.1 --port 8094 --no-access-log

# Back in the Nest repository root (same machine):
DB_TYPE=sqljs DB_DATABASE=/tmp/truelabel-f24.sqlite NODE_ENV=test DISABLE_CRON=true OCR_E2E_URL=http://127.0.0.1:8094 OCR_E2E_TOKEN=test-local-only npm run test:e2e -- --runInBand
```

Optional local actual-browser workflow: install Pillow and Playwright in a disposable virtualenv, run Nest with `OCR_ENABLED=true`, the same local OCR URL/token, seed database and `PORT=3095` (development/test only), then run `python test/f24-browser-qa.py --base-url http://127.0.0.1:3095 --screenshots docs/sprint4/screenshots`. Stop only the local Python service, then run the script again with `--expect-service-failure`. Never use real user records. See [API documentation](F24_API_DOCUMENTATION.md) and [Python README](../../ocr-service/README.md).

## Readiness and limitations

Ready for team review and controlled local/staging engineering demonstration. **Production photo OCR remains disabled by default and not deployed.** Official upstream identifies Azure App Service as team hosting; production credentials, private OCR container/host, transport, deployment approval, and faculty AI/ML exception approval remain unverified. The proposal states approval eligibility must be confirmed. No production uploads, migration, payments/data writes, or main-branch merge occurred. The technical tests do not prove nutrition accuracy, label validity, food safety or medical judgment.
