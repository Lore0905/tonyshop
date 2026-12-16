#!/bin/sh
set -eu
library_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
python3 "$library_dir/../../scripts/maintenance/export_file_tree.py" "$library_dir" > "$library_dir/../../docs/archive/free_ai_api_file_tree.md"
