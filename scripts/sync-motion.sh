#!/bin/sh
# Copies explain-in-motion's drawing code into render-mermaid/hooks/motion/.
# A mod can import only its own files, so render-mermaid keeps a copy;
# explain-in-motion is the one to edit. Run after changing its canvas, compile, git, schema or
# render files. `--check` fails when the copy is out of date.
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/explain-in-motion"
DEST="$ROOT/render-mermaid/hooks/motion"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

HEADER='// Copied from explain-in-motion by scripts/sync-motion.sh: edit it there, then run the script.'
copy() { # <file under explain-in-motion/hooks> <depth of the copy under DEST: 0 or 1>
  mkdir -p "$OUT/$(dirname "$1")"
  if [ "$2" = 0 ]; then types="'..\/types'"; to="'.\/script'"; else types="'..\/..\/types'"; to="'..\/script'"; fi
  { echo "$HEADER"; sed "s/from $types/from $to/" "$SRC/hooks/$1"; } > "$OUT/$1"
}
for f in canvas.ts compile.ts git.ts schema.ts; do copy "$f" 0; done
for f in "$SRC"/hooks/render/*.ts; do copy "render/$(basename "$f")" 1; done
# The script types, without explain-in-motion's own state contract.
{ echo "$HEADER"; sed '/^declare module/,$d' "$SRC/types/index.d.ts"; } > "$OUT/script.d.ts"

if [ "${1:-}" = "--check" ]; then
  diff -r "$OUT" "$DEST" >/dev/null || { echo "render-mermaid/hooks/motion is out of date: run scripts/sync-motion.sh" >&2; exit 1; }
  exit 0
fi
rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$OUT"/. "$DEST"/
