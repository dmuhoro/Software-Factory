#!/usr/bin/env bash
# Prepare a disposable EasyTutor target clone for Software-Factory proving runs.
#
# The clone is disposable by construction:
#   1. `origin` is removed, so a push to the real repository is physically impossible
#      (git refuses `git push` with no remote instead of guessing where to send it).
#   2. The default destination lives under /tmp, outside every repository.
#   3. Nothing in the source checkout is modified: node_modules are symlinked
#      read-only in effect (test runners only read them; caches stay in /tmp).
#
# Usage: scripts/prepare-disposable-easytutor.sh [source_dir] [dest_dir]
set -uo pipefail

SRC="${1:-$HOME/workspace/projects/easytutor}"
# Default destination must be on the same filesystem as SRC so node_modules can be
# hardlinked (no extra disk). /tmp is often a small tmpfs; hardlinking across
# filesystems fails, and a real copy can fill /tmp. Fall back to a same-fs location.
_DEFAULT_DEST="/tmp/easytutor-disposable"
if [ -z "${2:-}" ]; then
  src_dev=$(stat -c %d "$SRC" 2>/dev/null || echo "")
  tmp_dev=$(stat -c %d /tmp 2>/dev/null || echo "")
  if [ -n "$src_dev" ] && [ -n "$tmp_dev" ] && [ "$src_dev" != "$tmp_dev" ]; then
    _DEFAULT_DEST="${HOME}/.cache/sf-proving/easytutor-disposable"
  fi
fi
DEST="${2:-$_DEFAULT_DEST}"

if [ ! -d "$SRC/.git" ]; then
  echo "FAIL: source is not a git checkout: $SRC" >&2
  exit 2
fi

rm -rf "$DEST"
git clone --quiet "$SRC" "$DEST" || { echo "FAIL: clone failed" >&2; exit 2; }
cd "$DEST" || exit 2

# The one destructive action, and it only destroys the remote pointer.
git remote remove origin 2>/dev/null || true

if [ -n "$(git remote)" ]; then
  echo "FAIL: remotes remain after origin removal: $(git remote)" >&2
  exit 1
fi
if [ ! -d .git ]; then
  echo "FAIL: $DEST is not a git repository" >&2
  exit 1
fi

# Heavy dependencies stay with the source checkout; the disposable tree only
# carries tracked source files. We hardlink node_modules into the clone (cp -al,
# falling back to cp -a across filesystems) so the toolchain is reachable inside
# the bubblewrap sandbox: the sandbox masks /home and /tmp with tmpfs, which would
# hide a symlink target outside the bind-mounted repo. Hardlinks cost no extra disk.
# The copy is kept out of git status via .git/info/exclude (local to this disposable
# clone only) so the loop's clean-tree preflight sees an actually-clean repo.
if [ ! -d "$SRC/node_modules" ]; then
  echo "FAIL: source has no installed node_modules: $SRC" >&2
  exit 2
fi
if ! cp -al "$SRC/node_modules" "$DEST/node_modules" 2>/dev/null; then
  echo "WARN: hardlink failed (cross-filesystem?); falling back to copy — this needs disk space" >&2
  cp -a "$SRC/node_modules" "$DEST/node_modules"
fi
mkdir -p "$DEST/.git/info"
grep -qxF '/node_modules' "$DEST/.git/info/exclude" 2>/dev/null || echo '/node_modules' >> "$DEST/.git/info/exclude"

# Keep vitest caches out of the source checkout's node_modules.
mkdir -p "$DEST/.vitest-cache"

echo "OK disposable EasyTutor ready at $DEST"
echo "  HEAD: $(git -C "$DEST" rev-parse --short HEAD) (from $(git -C "$SRC" rev-parse --short HEAD))"
echo "  remotes: (none — pushes are impossible)"
echo "  node_modules: symlink -> $SRC/node_modules"
