#!/usr/bin/env python3
"""Delta scanner for /mnt/c/Users/chuantian/Documents/Nihongo against data/manifest.json."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path

from common import MANIFEST_PATH, SOURCE_ROOT

SUPPORTED_EXTS = {".pdf", ".pptx", ".png", ".jpg", ".jpeg", ".webp"}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def classify_file(rel_path: str) -> str:
    parts = [p.lower() for p in Path(rel_path).parts]
    lower = rel_path.lower()
    if "answer" in parts or "answers" in parts:
        return "homework_answers"
    if any("homework" in p for p in parts):
        return "homework_sheets"
    if "ppt" in parts:
        return "ppt_slides"
    if "textbook" in parts:
        return "textbook_or_handout"
    if lower.endswith((".png", ".jpg", ".jpeg")):
        return "photo"
    return "other"


def scan(commit: bool = False) -> dict:
    existing: dict = {}
    if MANIFEST_PATH.exists():
        existing = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")).get("files", {})

    current: dict = {}
    added, modified, unchanged = [], [], []

    for root, _, filenames in os.walk(SOURCE_ROOT):
        for fname in sorted(filenames):
            ext = Path(fname).suffix.lower()
            if ext not in SUPPORTED_EXTS:
                continue
            fpath = Path(root) / fname
            rel = fpath.relative_to(SOURCE_ROOT).as_posix()
            stat = fpath.stat()
            prev = existing.get(rel)
            # Fast check if size+mtime unchanged, else full sha256
            if prev and prev.get("size") == stat.st_size and prev.get("mtime_ns") == stat.st_mtime_ns:
                digest = prev["sha256"]
            else:
                digest = sha256_file(fpath)

            entry = {
                "sha256": digest,
                "size": stat.st_size,
                "mtime_ns": stat.st_mtime_ns,
                "category": classify_file(rel),
            }
            current[rel] = entry

            if rel not in existing:
                added.append((rel, entry["category"]))
            elif existing[rel].get("sha256") != digest:
                modified.append((rel, entry["category"]))
            else:
                unchanged.append((rel, entry["category"]))

    removed = [r for r in existing if r not in current]

    if commit:
        MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
        MANIFEST_PATH.write_text(
            json.dumps({"source_root": str(SOURCE_ROOT), "files": current}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    return {
        "total": len(current),
        "added_count": len(added),
        "modified_count": len(modified),
        "unchanged_count": len(unchanged),
        "removed_count": len(removed),
        "added": added,
        "modified": modified,
        "removed": removed,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--commit", action="store_true", help="Write updated hashes to data/manifest.json")
    args = parser.parse_args()
    report = scan(commit=args.commit)
    by_cat: dict[str, int] = {}
    for _, cat in report["added"] + report["modified"]:
        by_cat[cat] = by_cat.get(cat, 0) + 1
    print(
        json.dumps(
            {
                "total_tracked": report["total"],
                "added": report["added_count"],
                "modified": report["modified_count"],
                "unchanged": report["unchanged_count"],
                "removed": report["removed_count"],
                "delta_by_category": by_cat,
            },
            indent=2,
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
