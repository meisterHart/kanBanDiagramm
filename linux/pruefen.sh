#!/bin/bash
# Baut und prüft beide Linux-Fassungen (Fenster und reiner Server), z. B. in WSL
set -e
cd "$(dirname "$0")/.."
. "$HOME/.cargo/env" 2>/dev/null || true
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/projecthub-target}"
cargo build --release &
CARGO_TARGET_DIR="$CARGO_TARGET_DIR-server" cargo build --release --no-default-features --target x86_64-unknown-linux-musl &
wait -n; wait -n
cargo test --release
ls -l "$CARGO_TARGET_DIR/release/projecthub" "$CARGO_TARGET_DIR-server/x86_64-unknown-linux-musl/release/projecthub"
