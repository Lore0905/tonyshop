"""Print a project's file tree without dependencies, secrets, or runtime data."""
import argparse
import os
from pathlib import Path

EXCLUDED_DIRECTORIES = {
    '.git', '.venv', 'node_modules', '__pycache__', '.pytest_cache',
    '.npm-cache', 'data',
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    directory = parser.parse_args().directory.resolve(strict=True)
    if not directory.is_dir():
        parser.error('directory must be a folder')
    print(f'# {directory.name} file tree\n\n```text')
    for root, directories, files in os.walk(directory):
        directories[:] = sorted(d for d in directories if d not in EXCLUDED_DIRECTORIES)
        for name in sorted(files):
            if name.startswith('.') and name not in {'.gitignore', '.env.example'}:
                continue
            print((Path(root) / name).relative_to(directory).as_posix())
    print('```')


if __name__ == '__main__':
    main()
