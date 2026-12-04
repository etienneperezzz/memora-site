#!/bin/sh
# Memorizzz on Linux (x64 or ARM 64 bits), for the current user, without sudo:
#   curl -fsSL https://memorizzz.com/install.sh | sh
#   curl -fsSL https://memorizzz.com/install.sh | sh -s -- --uninstall
# Downloads the latest release from the public memora-site repo, checks its SHA-256, installs it in
# ~/.local/share/memorizzz (re-running it updates the app), adds it to the applications menu with its icon
# and links `memorizzz` into ~/.local/bin. The library, the settings and the license live elsewhere and are
# never touched. Dev: MEMORIZZZ_TARBALL=/path/Memorizzz-Linux-x64.tar.gz installs a local build.
set -eu

REL="https://github.com/etienneperezzz/memora-site/releases/latest/download"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
DEST="$DATA/memorizzz"
BIN="$HOME/.local/bin"
DESKTOP="$DATA/applications/memorizzz.desktop"
ICON="$DATA/icons/hicolor/512x512/apps/memorizzz.png"

say() { printf '%s\n' "$*"; }
die() { printf 'Erreur : %s\n' "$*" >&2; exit 1; }

refresh_menu() {
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$DATA/applications" 2>/dev/null || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t "$DATA/icons/hicolor" 2>/dev/null || true
}

if [ "${1:-}" = "--uninstall" ]; then
  rm -rf "$DEST" "$DESKTOP" "$ICON"
  [ -L "$BIN/memorizzz" ] && rm -f "$BIN/memorizzz"
  refresh_menu
  say "Memorizzz est désinstallé. Votre bibliothèque de souvenirs n'a pas été touchée."
  exit 0
fi

[ "$(uname -s)" = "Linux" ] || die "ce script est pour Linux. Pour macOS et Windows : https://memorizzz.com"
[ "$(id -u)" != 0 ] || die "lancez-le sans sudo : l'app s'installe pour votre compte."
case "$(uname -m)" in
  x86_64|amd64) ARCH=x64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) die "il faut un système 64 bits (x86_64 ou ARM 64 bits), celui-ci est $(uname -m)." ;;
esac
if ! getconf GNU_LIBC_VERSION >/dev/null 2>&1; then
  die "cette distribution n'utilise pas la glibc (Alpine ?) : Memorizzz n'y fonctionne pas."
fi
command -v tar >/dev/null 2>&1 || die "il manque la commande tar."
get() {
  if command -v curl >/dev/null 2>&1; then curl -fL --retry 3 --progress-bar -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then wget -q -O "$2" "$1"
  else die "il faut curl ou wget."; fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM
FILE="Memorizzz-Linux-$ARCH.tar.gz"

if [ -n "${MEMORIZZZ_TARBALL:-}" ]; then
  cp "$MEMORIZZZ_TARBALL" "$TMP/$FILE"
else
  say "Téléchargement de Memorizzz ($ARCH)…"
  get "$REL/$FILE" "$TMP/$FILE" || die "téléchargement impossible. Vérifiez la connexion et réessayez."
  get "$REL/SHA256SUMS-linux.txt" "$TMP/sums" >/dev/null 2>&1 || die "liste des empreintes introuvable."
  WANT="$(grep " $FILE\$" "$TMP/sums" | cut -d' ' -f1)"
  if command -v sha256sum >/dev/null 2>&1; then GOT="$(sha256sum "$TMP/$FILE" | cut -d' ' -f1)"
  else GOT="$(shasum -a 256 "$TMP/$FILE" | cut -d' ' -f1)"; fi
  [ -n "$WANT" ] && [ "$WANT" = "$GOT" ] || die "le fichier téléchargé est abîmé (empreinte SHA-256 différente). Réessayez."
fi

say "Installation…"
mkdir -p "$TMP/x"
tar -xzf "$TMP/$FILE" -C "$TMP/x"
APPDIR=""
for d in "$TMP"/x/*/; do [ -x "$d/memorizzz" ] && [ -d "$d/resources" ] && APPDIR="${d%/}"; done
[ -n "$APPDIR" ] || die "archive inattendue."

# replace the previous version (a running Memorizzz keeps its files open: they stay valid until it quits)
mkdir -p "$DEST"
rm -rf "$DEST/app.new" "$DEST/app.old"
mv "$APPDIR" "$DEST/app.new"
[ -d "$DEST/app" ] && mv "$DEST/app" "$DEST/app.old"
mv "$DEST/app.new" "$DEST/app"
rm -rf "$DEST/app.old"

# The Chromium sandbox needs unprivileged user namespaces (or a root-owned setuid helper, impossible without
# sudo). Ubuntu 24.04+ restricts them through AppArmor: there the app runs without it, like other user installs.
cat > "$DEST/memorizzz" <<'EOF'
#!/bin/sh
APP="$(dirname "$(readlink -f "$0")")/app"
NOSB=""
# try one (AppArmor, sysctl, seccomp in a container: unshare fails in every case); without unshare, the sysctls
if command -v unshare >/dev/null 2>&1; then
  unshare -Ur true >/dev/null 2>&1 || NOSB="--no-sandbox"
else
  r() { cat "$1" 2>/dev/null || echo "$2"; }
  if [ "$(r /proc/sys/kernel/apparmor_restrict_unprivileged_userns 0)" = 1 ] \
    || [ "$(r /proc/sys/kernel/unprivileged_userns_clone 1)" = 0 ] \
    || [ "$(r /proc/sys/user/max_user_namespaces 1)" = 0 ]; then NOSB="--no-sandbox"; fi
fi
exec "$APP/memorizzz" $NOSB "$@"
EOF
chmod 755 "$DEST/memorizzz"

mkdir -p "$BIN" "$(dirname "$DESKTOP")" "$(dirname "$ICON")"
ln -sf "$DEST/memorizzz" "$BIN/memorizzz"
# the 1024 px app icon (since 0.5.0; web/img/logo.png is only 256 px: blurry in menus and docks)
cp "$DEST/app/resources/icon.png" "$ICON" 2>/dev/null || cp "$DEST/app/resources/web/img/logo.png" "$ICON"
cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=Memorizzz
Comment=Vos souvenirs Snapchat, triés et sur votre ordinateur
Exec="$DEST/memorizzz" %U
Icon=memorizzz
Terminal=false
Categories=Graphics;Photography;
StartupWMClass=Memorizzz
EOF
chmod 644 "$DESKTOP"
refresh_menu

# missing system libraries (minimal installs): say which package to add
MISSING="$(ldd "$DEST/app/memorizzz" 2>/dev/null | grep -c 'not found' || true)"
say ""
say "Memorizzz est installé : cherchez-le dans vos applications (ou tapez memorizzz)."
if [ "${MISSING:-0}" -gt 0 ]; then
  say "Il manque des bibliothèques système ($MISSING). Installez-les avec :"
  if command -v apt-get >/dev/null 2>&1; then
    # Ubuntu 24.04+ / Debian 13 renamed them (64-bit time): the old names are virtual and apt refuses them
    T=""; apt-cache show libasound2t64 >/dev/null 2>&1 && T="t64"
    say "  sudo apt-get install libgtk-3-0$T libnss3 libasound2$T libgbm1"
  elif command -v dnf >/dev/null 2>&1; then say "  sudo dnf install gtk3 nss alsa-lib mesa-libgbm"
  elif command -v pacman >/dev/null 2>&1; then say "  sudo pacman -S gtk3 nss alsa-lib mesa"
  elif command -v zypper >/dev/null 2>&1; then say "  sudo zypper install libgtk-3-0 mozilla-nss libasound2 libgbm1"; fi
fi
case ":$PATH:" in *":$BIN:"*) ;; *) say "(Pour la commande memorizzz, ajoutez ~/.local/bin à votre PATH.)" ;; esac
say "Pour désinstaller : curl -fsSL https://memorizzz.com/install.sh | sh -s -- --uninstall"
