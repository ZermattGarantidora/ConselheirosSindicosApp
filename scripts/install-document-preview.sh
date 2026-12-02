#!/usr/bin/env bash
set -euo pipefail
ulimit -c 0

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

# Debian normally copies these UCF defaults into /etc from package postinst.
# Extraction does not run maintainer scripts, so prepare only the private defaults.
if [ -d "$preview_root/root/usr/lib/libreoffice/share/.registry" ]; then
  mkdir -p "$preview_root/root/etc/libreoffice/registry"
  cp -a "$preview_root/root/usr/lib/libreoffice/share/.registry/." "$preview_root/root/etc/libreoffice/registry/"
fi

# Debian points configuration/registries at /etc and /usr/share. Keep those links inside
# the extracted package tree instead of resolving them against the host filesystem.
while IFS= read -r -d '' link; do
  target=$(readlink "$link")
  case "$target" in
    /*)
      case "$target" in */../*|*/..|*/./*) echo 'Unsafe runtime symlink.' >&2; exit 1 ;; esac
      relocated="$preview_root/root$target"
      if [ -e "$relocated" ] || [ -L "$relocated" ]; then
        ln -sfn "$relocated" "$link"
      fi
      ;;
  esac
done < <(find "$preview_root/root" -type l -print0)

node --input-type=module - "$preview_root/root" <<'NODE'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(process.argv[2]);
for (const relative of [
  'usr/lib/libreoffice/program/fundamentalrc', 'usr/lib/libreoffice/program/bootstraprc',
  'usr/lib/libreoffice/program/sofficerc', 'usr/lib/libreoffice/program/redirectrc',
  'usr/lib/libreoffice/program/unorc', 'usr/lib/libreoffice/program/lounorc'
]) {
  const file = resolve(root, relative);
  if (!existsSync(file)) continue;
  const actual = realpathSync(file);
  if (!actual.startsWith(root + sep)) throw new Error('Runtime configuration escaped its directory');
  let text = readFileSync(actual, 'utf8');
  for (const location of ['/etc/libreoffice', '/usr/lib/libreoffice', '/usr/share/libreoffice', '/usr/lib/ure', '/usr/share/ure'])
    text = text.split('file://' + location).join(pathToFileURL(root + location).href);
  writeFileSync(actual, text);
}
NODE

if [ -d "$preview_root/root/etc/libreoffice/registry" ] && [ ! -e "$preview_root/root/usr/lib/libreoffice/share/registry" ]; then
  mkdir -p "$preview_root/root/usr/lib/libreoffice/share"
  ln -sfn "$preview_root/root/etc/libreoffice/registry" "$preview_root/root/usr/lib/libreoffice/share/registry"
fi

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
ulimit -c 0
# UNO finds unorc relative to the loaded cppuhelper library. Load its canonical
# program path before Debian's compatibility symlink in the multiarch directory.
export LD_LIBRARY_PATH="$preview_root/root/usr/lib/libreoffice/program:$preview_root/root/usr/lib/x86_64-linux-gnu:$preview_root/root/lib/x86_64-linux-gnu"
ulimit -v 1048576
ulimit -f 65536
export MALLOC_ARENA_MAX=2
export FONTCONFIG_FILE="$preview_root/fonts.conf"
export URE_BOOTSTRAP="vnd.sun.star.pathname:$preview_root/root/usr/lib/libreoffice/program/fundamentalrc"
exec "$preview_root/root/usr/lib/libreoffice/program/soffice" "$@"
EOF
chmod 700 "$preview_root/soffice"
mkdir -p "$preview_root/version-home"
if ! env -i PATH="$PATH" HOME="$preview_root/version-home" LANG=C.UTF-8 "$preview_root/soffice" --headless --version; then
  echo 'The extracted Writer runtime could not start. Public package bootstrap configuration:' >&2
  cat "$preview_root/root/usr/lib/libreoffice/program/fundamentalrc" >&2 || true
  exit 1
fi
echo 'Local Word-to-PDF runtime prepared.'
