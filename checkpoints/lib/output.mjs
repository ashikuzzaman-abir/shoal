// Plain-text output for checkpoints. ASCII only, no colour codes.

export function title(text) {
  console.log(text);
  console.log('-'.repeat(Math.min(text.length, 72)));
}

export function pass(name, detail) {
  console.log(detail ? `PASS ${name} (${detail})` : `PASS ${name}`);
}

export function fail(name, detail, hint) {
  console.log(`FAIL ${name}: ${detail ?? 'no detail'}`);
  if (hint) console.log(`  hint: ${hint}`);
}

// A check that cannot run yet, through no fault of the reader.
export function skip(name, detail, hint) {
  console.log(`SKIP ${name}: ${detail ?? 'no detail'}`);
  if (hint) console.log(`  hint: ${hint}`);
}

export function summary(passed, failed, skipped = 0) {
  console.log('');
  const extra = skipped > 0 ? `, ${skipped} skipped` : '';
  console.log(`${passed} passed, ${failed} failed${extra}`);
}
