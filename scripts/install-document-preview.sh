#!/usr/bin/env bash
set -euo pipefail

# Rootless package extraction for Render's native Debian runtime. No system packages are installed.
workspace=$(pwd -P)
preview_root="$workspace/.local/document-preview-runtime"
case "$preview_root" in
  "$workspace"/.local/document-preview-runtime) ;;
  *) echo 'Invalid document preview installation directory.' >&2; exit 1 ;;
esac
if ! command -v apt-get >/dev/null || ! command -v dpkg-deb >/dev/null; then
  echo 'Document preview requires the native Debian build environment.' >&2
  exit 1
fi
mkdir -p "$preview_root/apt/lists/partial" "$preview_root/apt/archives/partial" "$preview_root/root"
apt_options=(
  -o Debug::NoLocking=1
  -o "APT::Sandbox::User=$(id -un)"
  -o "Dir::State::lists=$preview_root/apt/lists"
  -o "Dir::Cache::archives=$preview_root/apt/archives"
  -o "Dir::Cache::pkgcache=$preview_root/apt/pkgcache.bin"
  -o "Dir::Cache::srcpkgcache=$preview_root/apt/srcpkgcache.bin"
  -o "Dir::State::extended_states=$preview_root/apt/extended_states"
  -o Acquire::Retries=2
)
apt-get "${apt_options[@]}" update
apt-get "${apt_options[@]}" --yes --download-only --no-install-recommends install \
  libreoffice-writer fontconfig fonts-liberation2 fonts-crosextra-carlito \
  fonts-crosextra-caladea fonts-dejavu-core
for package in "$preview_root"/apt/archives/*.deb; do
  dpkg-deb --extract "$package" "$preview_root/root"
done

cat > "$preview_root/fonts.conf" <<EOF
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>$preview_root/root/usr/share/fonts</dir>
  <dir>/usr/share/fonts</dir>
  <alias><family>Calibri</family><prefer><family>Carlito</family></prefer></alias>
  <alias><family>Cambria</family><prefer><family>Caladea</family></prefer></alias>
  <alias><family>Arial</family><prefer><family>Liberation Sans</family></prefer></alias>
  <alias><family>Times New Roman</family><prefer><family>Liberation Serif</family></prefer></alias>
  <alias><family>Courier New</family><prefer><family>Liberation Mono</family></prefer></alias>
  <cachedir prefix="xdg">fontconfig</cachedir>
</fontconfig>
EOF
cat > "$preview_root/soffice" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
preview_root=$(cd "$(dirname "$0")" && pwd -P)
export LD_LIBRARY_PATH="$preview_root/root/usr/lib/x86_64-linux-gnu:$preview_root/root/lib/x86_64-linux-gnu:$preview_root/root/usr/lib/libreoffice/program"
export FONTCONFIG_FILE="$preview_root/fonts.conf"
exec "$preview_root/root/usr/lib/libreoffice/program/soffice" "$@"
EOF
chmod 700 "$preview_root/soffice"
"$preview_root/soffice" --headless --version
echo 'Local Word-to-PDF runtime prepared.'
