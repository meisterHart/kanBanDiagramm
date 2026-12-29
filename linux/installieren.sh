#!/bin/sh
# Richtet ProjectHub unter Linux für den angemeldeten Benutzer ein (ohne root).
#   curl -fsSL https://raw.githubusercontent.com/meisterHart/kanBanDiagramm/main/linux/installieren.sh | sh
set -eu

BASE="${PROJECTHUB_UPDATE_URL:-https://github.com/meisterHart/kanBanDiagramm/releases/latest/download}"
has_webkit() { ls /usr/lib/libwebkit2gtk-4.1.so.0 /usr/lib64/libwebkit2gtk-4.1.so.0 /usr/lib/*/libwebkit2gtk-4.1.so.0 2>/dev/null | grep -q .; }

case "$(uname -m)" in
  x86_64)
    if has_webkit; then
      asset=projecthub-linux-x64
    else
      asset=projecthub-server-x64
      echo "WebKitGTK 4.1 fehlt – ProjectHub öffnet sich im Browser statt im eigenen Fenster."
      echo "Für das Fenster nachinstallieren und dieses Skript noch einmal starten:"
      echo "  Ubuntu/Debian/Mint:  sudo apt install libwebkit2gtk-4.1-0"
      echo "  Fedora:              sudo dnf install webkit2gtk4.1"
      echo "  Arch:                sudo pacman -S webkit2gtk-4.1"
    fi ;;
  aarch64) asset=projecthub-server-arm64 ;;
  *) echo "Für $(uname -m) gibt es kein fertiges Programm."; exit 1 ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fL --progress-bar -o "$tmp/$asset" "$BASE/$asset"
curl -fsSL -o "$tmp/SHA256SUMS" "$BASE/SHA256SUMS"
(cd "$tmp" && grep " [ *]\{0,1\}$asset\$" SHA256SUMS | sha256sum -c -)
chmod +x "$tmp/$asset"
"$tmp/$asset" install
echo "Start über das Anwendungsmenü oder mit: ~/.local/bin/projecthub"
