#!/usr/bin/env bash
set -euo pipefail
cd /tmp
mkdir -p /opt/sta/bin /opt/sta/notices opensta cudd

fetch() {
    local archive=/opt/sta/notices/$2
    curl --fail --silent --show-error --location --retry 4 --proto '=https' "$1" -o "$archive"
    echo "$3  $archive" | sha256sum -c -
    tar -xzf "$archive" -C "$4" --strip-components=1
}

fetch 'https://codeload.github.com/The-OpenROAD-Project/OpenSTA/tar.gz/aa1e53738cea47402012d2be8be705c29a9a49f1' \
    OpenSTA.tar.gz f2f44dacc6bf3122a9ec6c4d8b28a79f267f843fa39976a8bf242823a7e93475 opensta
fetch 'https://codeload.github.com/ivmai/cudd/tar.gz/refs/tags/cudd-3.0.0' \
    cudd.tar.gz 5fe145041c594689e6e7cf4cd623d5f2b7c36261708be8c9a72aed72cf67acce cudd
cp opensta/LICENSE /opt/sta/notices/OpenSTA-LICENSE
cp cudd/LICENSE /opt/sta/notices/cudd-LICENSE
cd cudd
./configure --prefix=/tmp/cudd-install
make -j6
make install
cd /tmp/opensta
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DUSE_TCL_READLINE=OFF -DCUDD_DIR=/tmp/cudd-install
cmake --build build -j6 --target sta
install -m 755 build/sta /opt/sta/bin/sta
/opt/sta/bin/sta -version
