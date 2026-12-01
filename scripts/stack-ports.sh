#!/usr/bin/env bash
# Frees the local stack's ports on a CI runner before `pnpm stack:up`. The stack binds 54321 and
# 54322, which lie inside Linux's range for outgoing connections. Reserving them stops new
# connections from taking one; a connection made before that (installing the toolchain, say)
# may still hold one, so wait until none does.
set -euo pipefail
ports="54321 54322"
sudo sysctl -qw net.ipv4.ip_local_reserved_ports="${ports// /,}"
pattern=":(${ports// /|})\$"
for _ in $(seq 1 120); do
  busy=$(ss -Htan | awk '{ print $4 }' | grep -E "$pattern" || true)
  [ -z "$busy" ] && exit 0
  sleep 1
done
echo "the stack's ports are still in use after 2 minutes:" >&2
ss -tanp | grep -E ":(${ports// /|})\b" >&2 || true
exit 1
