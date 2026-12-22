#!/usr/bin/env bash
# Re-home an existing GitHub Actions self-hosted runner onto a dedicated unprivileged user.
#
# ADR-014 §2 requires a dedicated, unprivileged runner account: no sudo/wheel membership,
# no login shell, no ownership of operator credentials. This script performs the mechanical
# part of that decision on the GitHub Actions verification runner (separate from the loop's
# executor host, which deploy/host/provision-executor-host.sh provisions).
#
# Usage (operator, on the runner host):
#   bash deploy/host/rehome-actions-runner.sh --check                       # read-only status
#   sudo bash deploy/host/rehome-actions-runner.sh --runner-dir <dir>        # perform re-home
#
# No registration token is requested or stored: `svc.sh install <user>` rewrites the systemd
# unit for the existing runner registration. No credential value is read or printed.
set -euo pipefail

RUNNER_USER="${FACTORY_CI_RUNNER_USER:-sfci}"
RUNNER_DIR="${FACTORY_CI_RUNNER_DIR:-}"
CHECK_ONLY=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --check) CHECK_ONLY=1; shift ;;
    --runner-user) RUNNER_USER="${2:?--runner-user needs a value}"; shift 2 ;;
    --runner-dir) RUNNER_DIR="${2:?--runner-dir needs a value}"; shift 2 ;;
    *) printf 'FATAL unknown option: %s\n' "$1" >&2; exit 2 ;;
  esac
done

if [ -z "$RUNNER_DIR" ]; then
  for candidate in \
    "${FACTORY_CI_RUNNER_DIR:-}" \
    "$HOME/actions-runner-sf" \
    /opt/actions-runner \
    /opt/actions-runner-sf
  do
    if [ -n "$candidate" ] && [ -f "$candidate/svc.sh" ]; then RUNNER_DIR="$candidate"; break; fi
  done
fi

PASS=0; FAIL=0
ok()   { printf '  PASS  %s\n' "$1"; PASS=$((PASS+1)); }
bad()  { printf '  FAIL  %s\n' "$1"; FAIL=$((FAIL+1)); }
die()  { printf 'FATAL %s\n' "$1" >&2; exit 2; }

printf '═══ ADR-014 §2 runner account check: %s ═══\n' "$RUNNER_USER"
[ -n "$RUNNER_DIR" ] && [ -f "$RUNNER_DIR/svc.sh" ] || die "cannot find an Actions runner directory (pass --runner-dir)"

if id "$RUNNER_USER" >/dev/null 2>&1; then
  ok "dedicated account '$RUNNER_USER' exists"
else
  bad "dedicated account '$RUNNER_USER' does not exist"
fi

if ! id -u "$RUNNER_USER" >/dev/null 2>&1; then
  bad "cannot verify group membership: '$RUNNER_USER' does not exist"
elif id -nG "$RUNNER_USER" | tr ' ' '\n' | grep -qxE 'sudo|wheel|root'; then
  bad "'$RUNNER_USER' is in a privileged group"
else
  ok "'$RUNNER_USER' has no sudo/wheel/root group"
fi

if [ "$(id -gn "$RUNNER_USER" 2>/dev/null || true)" = "$RUNNER_USER" ]; then
  ok "'$RUNNER_USER' owns its own primary group"
else
  bad "'$RUNNER_USER' does not own a private primary group"
fi

process_owner="$(ps -eo user:32,args | awk '/[R]unner.Listener run/ {print $1; exit}')"
if [ "$process_owner" = "$RUNNER_USER" ]; then
  ok "Runner.Listener runs as '$RUNNER_USER'"
else
  bad "Runner.Listener runs as '${process_owner:-unknown}', expected '$RUNNER_USER'"
fi

[ -n "$process_owner" ] && process_uid="$(id -u "$process_owner" 2>/dev/null || true)" || process_uid=""
if [ -n "$process_uid" ] && [ "$process_uid" -ne 0 ]; then
  ok "runner process is non-root (uid $process_uid)"
else
  bad "runner process is root or missing"
fi

if [ "$(stat -c '%U' "$RUNNER_DIR")" = "$RUNNER_USER" ] \
  && [ "$(stat -c '%U' "$RUNNER_DIR/_work" 2>/dev/null || true)" = "$RUNNER_USER" ] \
  && [ "$(stat -c '%U' "$RUNNER_DIR/_diag" 2>/dev/null || true)" = "$RUNNER_USER" ]; then
  ok "runner dir, _work and _diag owned by '$RUNNER_USER'"
else
  bad "runner dir, _work or _diag is not owned by '$RUNNER_USER'"
fi

unit="$(systemctl list-units --all --no-legend 'actions.runner.*.service' 2>/dev/null | awk '{print $1; exit}' || true)"
if [ -n "$unit" ] && grep -q "^User=$RUNNER_USER\$" "/etc/systemd/system/$unit" 2>/dev/null; then
  ok "systemd unit '$unit' runs as '$RUNNER_USER'"
else
  bad "systemd runner unit is missing or does not set User=$RUNNER_USER"
fi

if [ "$CHECK_ONLY" -eq 1 ]; then
  printf '═══ CHECK: %d passed, %d failed ═══\n' "$PASS" "$FAIL"
  [ "$FAIL" -eq 0 ]
  exit $?
fi

[ "$(id -u)" -eq 0 ] || die "re-homing needs root: run with sudo"
command -v useradd >/dev/null 2>&1 || die "useradd is required"
command -v systemctl >/dev/null 2>&1 || die "systemd is required"

if ! id "$RUNNER_USER" >/dev/null 2>&1; then
  useradd --system --create-home --home-dir "/home/$RUNNER_USER" \
    --shell /usr/sbin/nologin --user-group "$RUNNER_USER"
  printf '  created unprivileged system account: %s\n' "$RUNNER_USER"
fi

if id -nG "$RUNNER_USER" | tr ' ' '\n' | grep -qxE 'sudo|wheel|root'; then
  die "'$RUNNER_USER' is privileged; refusing to run the runner as that account"
fi

printf '  stopping runner service before changing ownership…\n'
"$RUNNER_DIR/svc.sh" stop || true
if [ -n "$unit" ]; then systemctl stop "$unit" || true; fi

chown -R "$RUNNER_USER:$RUNNER_USER" "$RUNNER_DIR"
printf '  runner directory ownership transferred to %s\n' "$RUNNER_USER"

printf '  installing systemd service as %s (existing registration, no token)…\n' "$RUNNER_USER"
"$RUNNER_DIR/svc.sh" install "$RUNNER_USER"
"$RUNNER_DIR/svc.sh" start

printf '\nRe-checking:\n'
exec bash "$0" --check --runner-user "$RUNNER_USER" --runner-dir "$RUNNER_DIR"
