// Same regression suite with a 1 s time limit instead of 20 s, so it finishes in seconds (used by CI).
process.env.DISTILL_TEST_TIMEOUT = process.env.DISTILL_TEST_TIMEOUT || '1000';
await import('./regression.mjs');
