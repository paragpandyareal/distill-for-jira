#!/usr/bin/env bash
# Makes the redacted evidence package that CI verifies from, the same way every time (27 Nov: release 27d was packed
# by hand with an extra top folder and CI went red). Usage, from the repo root:
#   bash test-data/make-evidence-release.sh evidence-2026-11-27e
# Steps: redact evidence/ into a temp folder, prove verify.js still says MATCH on the redacted copy, check no personal
# term is left, pack with the files at the TOP of the archive (./transcripts/...), publish a private GitHub release,
# and write the new tag and checksum into .github/workflows/ci.yml.
set -euo pipefail
TAG="${1:?give a release tag, e.g. evidence-2026-11-27e}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
OUT="$WORK/evidence"
cd "$ROOT"
node test-data/redact-evidence.js evidence "$OUT" > "$WORK/redact.json"
grep -q '"leftAfterRedaction": 0' "$WORK/redact.json" || { echo "redaction left personal values"; cat "$WORK/redact.json"; exit 1; }
EVIDENCE_DIR="$OUT" node test-data/verify.js | tail -1 | grep -q "rebuild exactly" || { echo "verify failed on the redacted copy"; exit 1; }
if grep -rIl -i -E "user1xxxxxxxxxxxx|user2xxxxx|site-a-xxxxx|paragpandyareal|Parag Pandya" "$OUT" >/dev/null; then echo "personal term found in the redacted copy"; exit 1; fi
test -d "$OUT/transcripts/subagents" || { echo "layout wrong"; exit 1; }
tar -czf "$WORK/evidence-redacted.tar.gz" -C "$OUT" .
SHA="$(sha256sum "$WORK/evidence-redacted.tar.gz" | cut -d' ' -f1)"
gh release create "$TAG" "$WORK/evidence-redacted.tar.gz" --title "$TAG (redacted evidence for CI)" --notes "Redacted copy of evidence/ for CI. sha256 $SHA"
sed -i -E "s/evidence-2026-[0-9-]+[a-z]? -p evidence-redacted/$TAG -p evidence-redacted/; s/echo \"[0-9a-f]{64}  /echo \"$SHA  /" .github/workflows/ci.yml
grep -n "$TAG\|$SHA" .github/workflows/ci.yml
echo "done: $TAG $SHA"
