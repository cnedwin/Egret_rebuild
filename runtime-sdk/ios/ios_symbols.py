# SPDX-License-Identifier: Apache-2.0
"""Bind private native and script symbols to a verified iOS game build."""
import hashlib
import json
import os
import plistlib
import re
import subprocess


def _file(root, path):
    # Resolve the package output as the authority. Refuse symlinks, aliases
    # and different spellings below it, including in an extracted IPA.
    parts = path.relative_to(root).parts
    cursor = root
    if root.is_symlink():
        raise ValueError("Expected a local symbols owner.")
    for part in parts:
        if part == ".." or part not in os.listdir(cursor):
            raise ValueError("Missing or mismatched symbol verification input.")
        cursor = cursor / part
        if cursor.is_symlink():
            raise ValueError("Symbol verification does not follow links.")
    if not cursor.is_file():
        raise ValueError("Expected a regular symbol verification input.")
    return cursor


def _sha(path):
    result = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def _dump(flag, path):
    return subprocess.check_output(["/usr/bin/xcrun", "dwarfdump", flag, path], text=True)


def _uuid(path):
    match = re.fullmatch(r"UUID: ([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}) \(arm64\) .+",
                         _dump("--uuid", path).strip())
    if not match:
        raise ValueError("Expected one arm64 UUID.")
    return match.group(1).upper()


def verify_symbols(archive, app):
    """Check each archived or exported app against the same private files."""
    root = archive.parent
    relative = app.relative_to(root).parts
    in_payload = (len(relative) == 3 and relative[0].startswith(".verify-")
                  and relative[1:] == ("Payload", "EgretPlayer.app"))
    if app != archive / "Products/Applications/EgretPlayer.app" and not in_payload:
        raise ValueError("Expected the archived app or its extracted verification payload.")
    info = plistlib.loads(_file(root, app / "Info.plist").read_bytes())
    if not isinstance(info, dict) or info.get("CFBundleExecutable") != "EgretPlayer":
        raise ValueError("Expected the EgretPlayer binary.")
    binary = _file(root, app / "EgretPlayer")
    dsym = archive / "dSYMs/EgretPlayer.app.dSYM"
    dwarf = _file(root, dsym / "Contents/Resources/DWARF/EgretPlayer")
    uuid = _uuid(binary)
    if uuid != _uuid(dwarf):
        raise ValueError("The arm64 executable and dSYM UUIDs differ.")
    sources = _dump("--show-sources", dwarf).splitlines()
    if (not any(("/" + name).endswith("/runtime-sdk/ios/app/GameHost.m") for name in sources)
            or not any("/runtime-sdk/native/src/" in "/" + name and name.endswith(".rs") for name in sources)):
        raise ValueError("The dSYM is missing iOS host or Rust source locations.")

    for path in app.rglob("*"):
        if path.is_symlink() or path.name.lower().endswith((".map", ".dsym", "source-map.json")):
            raise ValueError("The app contains a link or private debug files.")
    for name in ("scene.js", "bootstrap.js"):
        script = _file(root, app / name).read_bytes()
        if re.search(rb"/[*/][@#]\s*sourceMappingURL\s*=", script):
            raise ValueError("The app includes an inline or linked source map.")
    mapping = _file(root, root / "symbols/scene.js.map")
    binding = _file(root, root / "symbols/source-map.json")
    scene_sha = _sha(app / "scene.js")
    map_sha = _sha(mapping)
    if json.loads(binding.read_bytes()) != {
        "schemaVersion": 1, "sceneSha256": scene_sha, "sourceMapSha256": map_sha
    }:
        raise ValueError("The scene and private source map do not match the prepared build.")
    data = json.loads(mapping.read_bytes())
    if (not isinstance(data, dict) or data.get("version") != 3
            or not isinstance(data.get("sources"), list) or not data["sources"]
            or not isinstance(data.get("mappings"), str) or not data["mappings"]):
        raise ValueError("Expected a version 3 source map with mapped sources.")
    return {"executableUUID": uuid, "dsym": dsym.relative_to(root).as_posix(), "dsymSha256": _sha(dwarf),
            "sceneSha256": scene_sha, "sourceMap": "symbols/scene.js.map", "sourceMapSha256": map_sha}
