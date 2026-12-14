#!/usr/bin/env bash
set -euo pipefail

capture=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
output=${1:-"$capture/runtime"}
sources=${2:-"$capture/../../dist/native-obs-sources.tar.gz"}
obs=33.0.3
arch_package="obs-studio-$obs-1-x86_64.pkg.tar.zst"
source_archive="OBS-Studio-$obs-Sources.tar.gz"
arch_image=archlinux@sha256:7ce4d7b3fadf988721f261c0905557907eaa30f6edc3ada279b0515cdfe567bc
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

if [[ -e "$output" || -L "$output" ]]; then
  printf 'Refusing to overwrite an existing OBS runtime at %s\n' "$output" >&2
  exit 1
fi

curl -fsSL --retry 3 "https://archive.archlinux.org/packages/o/obs-studio/$arch_package" -o "$work/$arch_package"
curl -fsSL --retry 3 "https://github.com/obsproject/obs-studio/releases/download/$obs/$source_archive" -o "$work/$source_archive"
curl -fsSL --retry 3 "https://gitlab.archlinux.org/archlinux/packaging/packages/obs-studio/-/raw/$obs-1/PKGBUILD" -o "$work/PKGBUILD"
(
  cd "$work"
  sha256sum --check <<EOF_HASHES
0898d1990c5f7a54aecbdb5e6a9e23c2bbc92cb597ad7556dbc1a5b0b3316bf7  $arch_package
784879e4ce0c5cc69a34bb6ae0ed7f0a7c5fad59950ba04c3b43614f1df41a0c  $source_archive
52bfcfd6fc5fd2d6bd418995f0f0cfbe1c69a10a7b3ef544413641d70ebb5a27  PKGBUILD
EOF_HASHES
)

cp -R "$capture/src" "$capture/tests" "$capture/CMakeLists.txt" "$capture/stage-linux-runtime.py" "$work/"
docker run --rm -i --platform linux/amd64 --mount "type=bind,src=$work,dst=/work" --workdir /work \
  "$arch_image" bash -s -- "$arch_package" "$(id -u)" "$(id -g)" <<'EOF_BUILD'
set -euo pipefail
trap 'chown -R "$2:$3" /work' EXIT
printf 'Server = https://archive.archlinux.org/repos/2026/12/14/$repo/os/$arch\n' > /etc/pacman.d/mirrorlist
pacman -Syu --noconfirm --needed gcc cmake ninja pkgconf python wayland glib2 libx11 \
  ffmpeg libdatachannel libpipewire libpulse jansson libglvnd libdrm libxcb libxkbcommon \
  libvpl libva pciutils simde curl util-linux-libs
tar -xf "$1" -C / usr
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build
ctest --test-dir build --output-on-failure
python3 stage-linux-runtime.py
EOF_BUILD

notices="$work/runtime/share/licenses/native-obs"
mkdir -p "$notices" "$(dirname "$output")" "$(dirname "$sources")"
tar -xOf "$work/$source_archive" "obs-studio-$obs-sources/COPYING" > "$notices/COPYING"
printf 'OBS Studio %s, Arch Linux package %s.\nThe matching OBS and Vibekord helper sources and build scripts accompany the official release.\n' \
  "$obs" "$arch_package" > "$notices/SOURCE.txt"
cp "$capture/stage-release-obs.sh" "$work/"
tar -czf "$sources" -C "$work" "$source_archive" PKGBUILD CMakeLists.txt src tests \
  stage-linux-runtime.py stage-release-obs.sh runtime/host-dependencies.txt
mv "$work/runtime" "$output"
