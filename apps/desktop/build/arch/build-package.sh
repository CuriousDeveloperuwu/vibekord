#!/usr/bin/env bash
set -euo pipefail

desktop=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
dist=$(realpath "${1:-$desktop/dist}")
version=${2:?desktop version required}
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-rc\.[1-9][0-9]*)?$ ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cp "$desktop/build/arch/PKGBUILD" "$desktop/build/arch/"*.desktop \
    "$desktop/build/icon.png" "$desktop/../../LICENSE" "$work/"
cp -a "$dist/linux-unpacked" "$work/"
test -x "$work/linux-unpacked/resources/native-capture/runtime/bin/vibekord-capture"

if command -v makepkg >/dev/null && [[ $(id -u) != 0 ]]; then
    (cd "$work" && VIBEKORD_DESKTOP_VERSION="$version" makepkg --nodeps)
else
    docker run --rm -i --platform linux/amd64 \
        --mount "type=bind,src=$work,dst=/work" --workdir /work \
        --env VIBEKORD_DESKTOP_VERSION="$version" \
        archlinux@sha256:7ce4d7b3fadf988721f261c0905557907eaa30f6edc3ada279b0515cdfe567bc \
        bash -s -- "$(id -u)" "$(id -g)" <<'ARCH'
set -euo pipefail
trap 'chown -R "$1:$2" /work' EXIT
printf 'Server = https://archive.archlinux.org/repos/2026/12/14/$repo/os/$arch\n' > /etc/pacman.d/mirrorlist
useradd --no-create-home builder
chown -R builder /work
mapfile -t dependencies < <(runuser -u builder --preserve-environment -- makepkg --printsrcinfo |
    sed -n 's/^[[:space:]]*depends = //p')
test "${#dependencies[@]}" -gt 0
pacman -Syu --noconfirm --needed fakeroot binutils "${dependencies[@]}"
runuser -u builder --preserve-environment -- makepkg
pacman -U --noconfirm -- ./*.pkg.tar.zst
desktop-file-validate /usr/share/applications/com.vibekord.Vibekord.desktop
runtime=/opt/vibekord/resources/native-capture/runtime
for binary in /usr/bin/vibekord "$runtime/bin/vibekord-capture" "$runtime/modules/"*.so; do
    dependencies=$(LD_LIBRARY_PATH="$runtime/lib" ldd "$binary")
    if [[ "$dependencies" == *'not found'* ]]; then
        printf '%s\n' "$dependencies" >&2
        exit 1
    fi
done
LD_LIBRARY_PATH="$runtime/lib" "$runtime/bin/vibekord-capture" --help
ARCH
fi

package="vibekord-${version/-rc./rc}-1-x86_64.pkg.tar.zst"
tar --zstd -tf "$work/$package" > "$work/package-files"
grep -Fxq 'usr/bin/vibekord' "$work/package-files"
grep -Fxq 'opt/vibekord/resources/arch-package' "$work/package-files"
grep -Fxq 'opt/vibekord/resources/native-capture/runtime/bin/vibekord-capture' "$work/package-files"
grep -Fxq 'usr/share/applications/com.vibekord.Vibekord.desktop' "$work/package-files"
cp "$work/$package" "$dist/"
