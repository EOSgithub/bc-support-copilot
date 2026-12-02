#!/usr/bin/env bash
# Sparse, Markdown-only clone of the Business Central docs (CC BY 4.0, Microsoft) into data/bc-docs.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data
if [ ! -d data/bc-docs ]; then
  git clone --filter=blob:none --no-checkout --depth 1 --sparse \
    https://github.com/MicrosoftDocs/dynamics365smb-docs.git data/bc-docs
fi
cd data/bc-docs
git sparse-checkout set --no-cone '/business-central/**/*.md' '/business-central/**/toc.yml' '/LICENSE*'
git checkout
git log -1 --format='docs commit: %H (%cd)'
