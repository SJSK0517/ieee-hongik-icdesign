#!/usr/bin/env bash
set -euo pipefail
cd /tmp
magic=2d29aa6a8c54efd5b146f0a47826a9c10341e43c
pdk=ff08c23db8359afce3f134c454e7930586d0641c
base="https://github.com/fossi-foundation/ciel-releases/releases/download/sky130-$pdk"

fetch() {
    curl --fail --silent --show-error --location --retry 4 --proto '=https' "$1" -o "$2"
    echo "$3  $2" | sha256sum -c -
}

mkdir -p /opt/pdk /opt/notices magic
fetch "https://codeload.github.com/RTimothyEdwards/magic/tar.gz/$magic" magic.tgz \
    0cbec0726a2c119b8e092fcd95481d04769543e6b84528f499f44e693c5fc02f
fetch "$base/common.tar.zst" common.tar.zst \
    7f7e8dcbb7b98ab15a5f9ed0acd3bd3f933f1925171724a9af25b18a1cd6f457
fetch "$base/sky130_fd_pr.tar.zst" sky130_fd_pr.tar.zst \
    a6bdab2e6ff8f8eeb818898b2b4841d9d53fa3dfef6dd2548380ae32f344eb4f
fetch "https://raw.githubusercontent.com/RTimothyEdwards/open_pdks/$pdk/LICENSE" /opt/notices/open_pdks-LICENSE \
    cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30
fetch "https://raw.githubusercontent.com/google/skywater-pdk-libs-sky130_fd_pr/1232782c1b9fab3aacda74d67ce7c92bf7da8105/LICENSE" /opt/notices/sky130_fd_pr-LICENSE \
    cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30
for a in common.tar.zst sky130_fd_pr.tar.zst; do
    tar --zstd --no-same-owner -xf "$a" -C /opt/pdk --wildcards 'sky130A/*'
done
test -s /opt/pdk/sky130A/libs.tech/ngspice/sky130.lib.spice
tar -xzf magic.tgz -C magic --strip-components=1
cd magic
cp LICENSE /opt/notices/magic-LICENSE
./configure --prefix=/opt/magic
make -j4
make install
