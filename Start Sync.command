#!/bin/zsh
set -eu
cd "$(dirname "$0")"
mkdir -p .build
echo "Preparing Sync…"
xcrun swiftc -module-cache-path .build/modules Sync/LocalHTTP.swift Sync/Party.swift Mac/main.swift -o .build/Sync
exec .build/Sync "$@"
