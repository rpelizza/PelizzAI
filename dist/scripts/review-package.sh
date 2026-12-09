#!/bin/sh
# PelizzAI — review-package: packages the review material into a file (POSIX variant).
#
# Usage: sh scripts/review-package.sh <BASE> <HEAD>
#        sh scripts/review-package.sh --working-tree
#
# Writes to the safe handoff dir (gitignored in the consumer; temp in source mode):
#  - range mode: the range's commit list, the `git diff --stat` and the `git diff -U10`;
#  - --working-tree mode: status + staged and unstaged diffs + the CONTENT of untracked files.
# Prints the written path. The reviewer reads the FILE — the diff is never pasted into
# the coordinator's context.
#
# A path whose NAME looks sensitive (.env, keys, credentials...) never has its content in the
# package, whether it is untracked or a modified, added, deleted or renamed path of a diff
# (staged or not, working-tree or range mode): an omission line with path and status replaces it.
#
# Blocks use a 4-backtick fence: diffs of .md files contain ``` and would break
# a 3-backtick fence.
#
# IMPORTANT — range is exclusive to the final review. BASE is the `base-sha` persisted in
# the state when the branch was created. Per-task review uses --working-tree. NEVER use
# HEAD~1: that would silently discard part of the delivery.
#
# PowerShell equivalent: scripts/review-package.ps1.

set -u
OUT=

fail() {
  echo "review-package: $1" >&2
  [ -z "${OUT:-}" ] || rm -f "$OUT"
  exit 1
}

handoff_dir() {
  if [ -n "${PELIZZAI_HANDOFF_DIR:-}" ]; then
    printf '%s\n' "$PELIZZAI_HANDOFF_DIR"
  elif [ -f 'pelizzai/.gitignore' ] && git check-ignore -q -- 'pelizzai/data/handoffs/.pelizzai-probe' 2>/dev/null; then
    printf '%s\n' "$(pwd -P)/pelizzai/data/handoffs"
  else
    identity=$(git rev-parse --show-toplevel 2>/dev/null || pwd -P)
    key=$(printf '%s' "$identity" | cksum | awk '{print $1}')
    printf '%s\n' "${TMPDIR:-/tmp}/pelizzai-continuitys-$key"
  fi
}

# Sensitive by NAME, for every path the package would show: untracked content and every changed path of a diff.
is_sensitive_path() {
  leaf=$(printf '%s' "${1##*/}" | tr '[:upper:]' '[:lower:]')
  case "$leaf" in
    .env.example|.env.sample|.env.template) return 1 ;;
    .env|.env.*|.npmrc|.pypirc|.netrc|credentials.json|id_rsa|id_ed25519|secret.json|secret.yaml|secret.yml|secret.toml|secret.ini|secrets.json|secrets.yaml|secrets.yml|secrets.toml|secrets.ini|*.pem|*.key|*.p12|*.pfx) return 0 ;;
    *) return 1 ;;
  esac
}

NL='
'
OMITTED=
EXCLUDES=
EXTRA_SCAN=
SCAN_QUIET=

# Every `git diff` of the package goes through here: raw names (quotepath off), paths relative to the root
# whatever diff.relative says, and pathspec magic honoured whatever GIT_LITERAL_PATHSPECS says (the exclusions
# below are `:(top,exclude,literal)` pathspecs; a literal-pathspecs environment would turn them into file names).
git_diff() {
  git --no-literal-pathspecs -c core.quotepath=off -c diff.relative=false diff "$@"
}

# scan_sensitive <diff-selector...>
# Lists the changed paths of `git diff -M <selector>` (NUL-separated name-status, rename detection forced on, so
# a rename is ONE change: if either name is sensitive both are excluded, otherwise the plain name would show the
# file as new content) and, for each sensitive change, appends its pathspecs to $EXCLUDES and an omission line
# (path and status, never content) to $OMITTED. Changes already excluded by an earlier scan add nothing, and
# a quiet scan ($SCAN_QUIET) only adds exclusions: the omission line belongs to the block that shows the change.
# The listing is read line by line, so a path holding a line break (or any unexpected field) aborts.
scan_sensitive() {
  [ "$(git_diff -z -M --name-status "$@" | tr -cd '\n' | wc -c | tr -d ' ')" = 0 ] \
    || fail "a changed path contains a line break; the diff cannot be filtered safely"
  listing=$(git_diff -z -M --name-status "$@" | tr '\0' '\n')
  while IFS= read -r st; do
    [ -n "$st" ] || continue
    case $st in [ACDMRTUX]*) ;; *) fail "unexpected git diff listing; the diff cannot be filtered safely" ;; esac
    case ${st#?} in *[!0-9]*) fail "unexpected git diff listing; the diff cannot be filtered safely" ;; esac
    p2=
    case $st in
      R*|C*) IFS= read -r p1; IFS= read -r p2 ;;
      *) IFS= read -r p1 ;;
    esac
    if is_sensitive_path "$p1" || { [ -n "$p2" ] && is_sensitive_path "$p2"; }; then
      added=0
      shown=$p1
      for p in "$p1" "$p2"; do
        [ -n "$p" ] || continue
        spec=":(top,exclude,literal)$p"
        case "$NL$EXCLUDES" in
          *"$NL$spec$NL"*) ;;
          *) EXCLUDES="$EXCLUDES$spec$NL"; added=1 ;;
        esac
      done
      [ -z "$p2" ] || shown="$p1 -> $p2"
      [ "$added" = 0 ] || [ -n "$SCAN_QUIET" ] || OMITTED="${OMITTED}_potentially sensitive path — diff omitted (${st}): ${shown}_${NL}"
    fi
  done <<EOF
$listing
EOF
}

# diff_guarded <format-option> <diff-selector...>
# Runs `git diff -M <format-option> <selector>` WITHOUT the sensitive paths and leaves the omission lines in
# $OMITTED. Each selector listed in $EXTRA_SCAN is scanned too, quietly (see the unstaged block).
diff_guarded() {
  fmt=$1
  shift
  OMITTED=
  EXCLUDES=
  scan_sensitive "$@"
  SCAN_QUIET=1
  for extra in $EXTRA_SCAN; do
    scan_sensitive "$extra"
  done
  SCAN_QUIET=
  set -- "$@" --
  while IFS= read -r spec; do
    [ -n "$spec" ] || continue
    set -- "$@" "$spec"
  done <<EOF
$EXCLUDES
EOF
  # $fmt is one fixed option (-U10, --stat), never user input.
  git_diff -M $fmt "$@"
}

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "not a git repository (run from the project root)"

BASE=${1:-}
HEAD=${2:-}
MODE=range
if [ "$BASE" = "--working-tree" ]; then
  MODE=wt
else
  { [ -n "$BASE" ] && [ -n "$HEAD" ]; } || fail "usage: review-package.sh <BASE> <HEAD> | review-package.sh --working-tree"
  git rev-parse --verify --quiet "$BASE^{commit}" >/dev/null || fail "invalid BASE: $BASE"
  git rev-parse --verify --quiet "$HEAD^{commit}" >/dev/null || fail "invalid HEAD: $HEAD"
fi

OUT_DIR=$(handoff_dir)
mkdir -p "$OUT_DIR"
STEM="$OUT_DIR/review-$(date '+%Y%m%d-%H%M%S')-$$"
OUT="$STEM.md"
COLLISION=0
while [ -e "$OUT" ]; do
  COLLISION=$((COLLISION + 1))
  OUT="$STEM-$COLLISION.md"
done
NOW=$(date '+%Y-%m-%d %H:%M')

{
  if [ "$MODE" = "wt" ]; then
    echo "# Review package — working tree"
    echo
    echo "> Generated at $NOW. Working-tree changes not yet committed."
    echo
    echo "## git status --short"
    echo
    echo '````text'
    git -c core.quotepath=off status --short
    echo '````'
    echo
    echo "## Staged — git diff --cached -U10"
    echo
    echo '````diff'
    diff_guarded -U10 --cached
    echo '````'
    printf '%s' "$OMITTED"
    echo
    echo "## Unstaged — git diff -U10"
    echo
    echo '````diff'
    # The unstaged diff only knows the index names: a sensitive file renamed in the index and edited again would
    # show up under its plain new name. The index scan (--cached) pairs that rename however much the worktree
    # rewrote the file afterwards; the scan against HEAD covers a rename the index does not hold.
    EXTRA_SCAN=--cached
    if git rev-parse --verify --quiet HEAD >/dev/null 2>&1; then EXTRA_SCAN="--cached HEAD"; fi
    diff_guarded -U10
    EXTRA_SCAN=
    echo '````'
    printf '%s' "$OMITTED"
    echo
    echo "## New files (untracked) — content"
    echo
    # NUL-separated (-z): names with non-ASCII bytes come out raw instead of quoted with octal escapes.
    # A name with a line break would be read in fragments (any of them could point outside the repository): abort.
    [ "$(git ls-files --others --exclude-standard -z | tr -cd '\n' | wc -c | tr -d ' ')" = 0 ] \
      || fail "a changed path contains a line break; the diff cannot be filtered safely"
    UNTRACKED=$(git ls-files --others --exclude-standard -z | tr '\0' '\n' | grep -v '^pelizzai/data/handoffs/' || true)
    if [ -n "$UNTRACKED" ]; then
      printf '%s\n' "$UNTRACKED" | while IFS= read -r f; do
        echo "### $f"
        echo
        if [ -L "$f" ]; then
          echo "_symbolic link — content omitted to avoid reading outside the repository._"
        elif is_sensitive_path "$f"; then
          echo "_potentially sensitive file — content omitted; review the path locally._"
        elif [ "$(wc -c < "$f" | tr -d ' ')" -gt 262144 ]; then
          echo "_file larger than 256 KiB — content omitted._"
        elif grep -Iq '' "$f" 2>/dev/null; then
          echo '````text'
          cat "$f"
          echo '````'
        else
          echo "_binary — content omitted._"
        fi
        echo
      done
    else
      echo "_None._"
    fi
  else
    echo "# Review package — $BASE..$HEAD"
    echo
    echo "> Generated at $NOW. Final range: BASE = base-sha persisted in the state — never HEAD~1."
    echo
    echo "## Commits ($BASE..$HEAD)"
    echo
    echo '````text'
    git log --oneline "$BASE..$HEAD"
    echo '````'
    echo
    echo "## git diff --stat"
    echo
    echo '````text'
    diff_guarded --stat "$BASE" "$HEAD"
    echo '````'
    printf '%s' "$OMITTED"
    echo
    echo "## git diff -U10"
    echo
    echo '````diff'
    diff_guarded -U10 "$BASE" "$HEAD"
    echo '````'
    printf '%s' "$OMITTED"
  fi
} > "$OUT"

echo "$OUT"
