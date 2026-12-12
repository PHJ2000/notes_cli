#!/bin/sh
set -eu
# Run in the project root with the official Node.js Linux x64 distribution.
node -e "if (process.platform !== 'linux' || process.arch !== 'x64' || Number(process.versions.node.split('.')[0]) < 26) process.exit(1)"
licence="${NODE_LICENSE:-$(node -p "require('node:path').resolve(require('node:path').dirname(process.execPath), '../LICENSE')")}"
test -f "$licence"
npm run build
node --build-sea scripts/sea.json
release/notes --version
cp "$licence" release/NODE-LICENSE.txt
cp README.md release/README.md
archive=release/Maedeup-1.0.0-linux-x86_64.tar.gz
tar --sort=name --mtime='UTC 2026-12-01' --owner=0 --group=0 --numeric-owner -czf "$archive" \
  -C release notes NODE-LICENSE.txt NOTICES.txt README.md -C .. examples
sha256sum "$archive"
