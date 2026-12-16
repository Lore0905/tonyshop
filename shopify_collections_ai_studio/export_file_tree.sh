#!/bin/sh
set -eu
project_dir="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
python3 "$project_dir/scripts/maintenance/export_file_tree.py" "$project_dir/shopify_collections_ai_studio" > "$project_dir/docs/archive/shopify_collections_ai_studio_file_tree.md"
