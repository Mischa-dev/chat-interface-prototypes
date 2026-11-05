// Run the unchanged existing suites against our isolated DB/port. Only rewrite their
// hardcoded DB isolation guards in memory; no source files or other agents' DBs touched.
// DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_fixa node tests/review-existing-suites.mjs memory|uploads
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
assert(process.env.DATABASE_URL?.endsWith('/nook_fixa'));
const suite = process.argv[2];
const path = suite === 'memory' ? 'evals/memory/integration.mjs' : suite === 'uploads' ? 'tests/step2-uploads.mjs' : null;
assert(path, 'Use memory or uploads');
process.env.MEMORY_TEST_URL = process.env.NOOK_TEST_ORIGIN || 'http://127.0.0.1:5203';
process.env.NOOK_TEST_ORIGIN = process.env.MEMORY_TEST_URL;
const source = readFileSync(path, 'utf8').replaceAll('nook_mem', 'nook_fixa').replaceAll('nook_up', 'nook_fixa');
const temp = `${process.cwd()}/tests/.review-existing-${randomUUID()}.mjs`;
try { writeFileSync(temp, source); await import(pathToFileURL(temp).href); }
finally { unlinkSync(temp); }
