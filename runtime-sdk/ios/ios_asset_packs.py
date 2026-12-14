# SPDX-License-Identifier: Apache-2.0
"""Partition prepared, content-addressed iOS media. Never fetch or upload."""
import hashlib
import json
import os
import re
import struct
import zlib

MANIFEST = "asset-packs.json"
DIRECTORY = "asset-packs"
MIB = 1024 * 1024
SHA = re.compile(r"[0-9a-f]{64}")


def _object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate asset pack key.")
    return obj


def _json(data):
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=_object)
    except (ValueError, RecursionError) as exc:
        raise ValueError("Expected well-formed UTF-8 asset pack metadata.") from exc


def _base_url(value):
    if not isinstance(value, str) or len(value) > 2048 or not value.startswith("https://"):
        return False
    host, *path = value[8:].split("/")
    labels = host.split(".")
    return (len(host) <= 253 and len(labels) >= 2 and re.fullmatch(r"[a-zA-Z]{2,63}", labels[-1])
            and all(re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", label) for label in labels)
            and all(part not in (".", "..") and re.fullmatch(r"[a-zA-Z0-9._~-]+", part) for part in path))


def _plan(source):
    if source.is_symlink() or not source.is_file() or source.stat().st_nlink != 1 or source.stat().st_size > MIB:
        raise ValueError("Expected a regular native/ios/asset-packs.json up to 1 MiB.")
    data = _json(source.read_bytes())
    if (not isinstance(data, dict) or set(data) != {"schemaVersion", "baseURL", "budgetBytes", "packs"}
            or type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1
            or not _base_url(data["baseURL"]) or type(data["budgetBytes"]) is not int
            or not MIB <= data["budgetBytes"] <= 1024 * MIB
            or not isinstance(data["packs"], list) or not 1 <= len(data["packs"]) <= 64):
        raise ValueError("Expected asset pack schema 1, HTTPS DNS baseURL, 1 MiB–1 GiB budget and 1–64 packs.")
    ids, selected = set(), {}
    for pack in data.pop("packs"):
        if (not isinstance(pack, dict) or set(pack) != {"id", "assets"} or not isinstance(pack["id"], str)
                or not re.fullmatch(r"[a-z][a-z0-9-]{0,39}", pack["id"]) or pack["id"] in ids
                or not isinstance(pack["assets"], list) or not pack["assets"]):
            raise ValueError("Use unique lowercase pack IDs and nonempty assets lists.")
        ids.add(pack["id"])
        for name in pack["assets"]:
            # Match the portable names accepted by project/input-files.mjs.
            # These keys are never used as paths on disk or as URLs.
            if (not isinstance(name, str) or len(name) > 1024 or name in selected or len(selected) >= 4096
                    or not re.search(r"\.(?:png|jpe?g|glb|wav)\Z", name, re.I | re.ASCII)
                    or any(not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9._-]*", part) or part.endswith(".")
                           or re.match(r"(?:con|prn|aux|nul|(?:com|lpt)[1-9])(?:\.|$)", part, re.I)
                           for part in name.split("/"))):
                raise ValueError("Select up to 4096 unique project PNG, JPEG, WAV or GLB paths.")
            selected[name] = pack["id"]
    return data, selected


def _jpeg(file, size):
    # Require a frame and scan with nonempty data, not just a JPEG prefix.
    file.seek(-2, os.SEEK_END)
    if file.read(2) != b"\xff\xd9":
        return False
    file.seek(2)
    frame = False
    for _ in range(4096):
        marker = file.read(4)
        if len(marker) != 4 or marker[0] != 255:
            return False
        length = int.from_bytes(marker[2:], "big")
        if length < 2 or file.tell() + length >= size:
            return False
        if marker[1] in (192, 193, 194):
            frame = length >= 11
        if marker[1] == 218:
            components = int.from_bytes(file.read(1), "big")
            return frame and 1 <= components <= 4 and length == 6 + 2 * components
        file.seek(length - 2, os.SEEK_CUR)
    return False


def _glb(file, head, size):
    if (size < 32 or size > 8 * MIB or head[:8] != b"glTF\x02\0\0\0" or head[16:20] != b"JSON"
            or int.from_bytes(head[8:12], "little") != size):
        return False
    length = int.from_bytes(head[12:16], "little")
    if length % 4 or length > size - 28:
        return False
    file.seek(20)
    doc = _json(file.read(length))
    binary, kind = struct.unpack("<I4s", file.read(8))
    if (kind != b"BIN\0" or binary + length + 28 != size or binary % 4 or not isinstance(doc, dict)
            or not isinstance(doc.get("asset"), dict) or doc["asset"].get("version") != "2.0"
            or not isinstance(doc.get("buffers"), list) or len(doc["buffers"]) != 1
            or not isinstance(doc["buffers"][0], dict) or not isinstance(doc.get("images", []), list)):
        return False
    buffer = doc["buffers"][0]
    used = buffer.get("byteLength")
    return ("uri" not in buffer and type(used) is int and 0 < used <= binary < used + 4
            and all(isinstance(image, dict) and "uri" not in image for image in doc.get("images", [])))


def _chunks(file, size, png):
    # Check complete container boundaries and CRCs without inflating pixels
    # or allocating buffers sized by an untrusted chunk length.
    file.seek(33 if png else 12)
    data = formatted = False
    while file.tell() < size:
        chunk = file.read(8)
        if len(chunk) != 8:
            return False
        if png:
            length, tag = struct.unpack(">I4s", chunk)
            if length > size - file.tell() - 4 or tag == b"IHDR":
                return False
            data |= tag == b"IDAT" and length > 0
            crc = zlib.crc32(tag)
            for offset in range(0, length, MIB):
                crc = zlib.crc32(file.read(min(length - offset, MIB)), crc)
            if file.read(4) != struct.pack(">I", crc):
                return False
            if tag == b"IEND":
                return data and length == 0 and file.tell() == size
        else:
            tag, length = struct.unpack("<4sI", chunk)
            end = file.tell() + length + length % 2
            if end > size:
                return False
            if tag == b"fmt ":
                if length < 16 or formatted:
                    return False
                codec, channels, rate, byte_rate, alignment, bits = struct.unpack("<HHIIHH", file.read(16))
                if not all((codec, channels, rate, alignment)):
                    return False
                if codec in (1, 3) and (alignment * 8 != channels * bits or byte_rate != alignment * rate):
                    return False
                formatted = True
            data |= tag == b"data" and length > 0 and formatted
            file.seek(end)
    return not png and data and file.tell() == size


def _media(file, suffix, packed, size):
    # Container checks only. The player still decodes the verified bytes.
    head = file.read(52)
    if packed:
        return (suffix == "wav" and head[:12] == b"caff\0\x01\0\0desc"
                and head[28:32] == b"alac" and int.from_bytes(head[40:44], "big") == 4096
                and int.from_bytes(head[44:48], "big") in (1, 2) and size > 52)
    if suffix == "wav":
        return (size >= 44 and head[:4] == b"RIFF" and head[8:12] == b"WAVE"
                and int.from_bytes(head[4:8], "little") + 8 == size and _chunks(file, size, False))
    if suffix == "glb":
        return _glb(file, head, size)
    if suffix == "png" and size > 56:
        return (head[:16] == b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" and all(struct.unpack(">II", head[16:24]))
                and head[29:33] == struct.pack(">I", zlib.crc32(head[12:29])) and _chunks(file, size, True))
    return suffix in ("jpg", "jpeg") and head[:3] == b"\xff\xd8\xff" and _jpeg(file, size)


def _check_blob(path, item, suffix, packed):
    if path.is_symlink() or not path.is_file() or path.stat().st_nlink != 1 or path.stat().st_size != item["bytes"]:
        raise ValueError(f"Missing or wrong-sized asset pack resource: {path.name}.")
    with path.open("rb") as file:
        if not _media(file, suffix, packed, item["bytes"]):
            raise ValueError(f"Unexpected {suffix} media container for {path.name}.")
        file.seek(0)
        actual = hashlib.sha256()
        for block in iter(lambda: file.read(MIB), b""):
            actual.update(block)
    if actual.hexdigest() != item["sha256"]:
        raise ValueError(f"Unexpected asset pack digest: {path.name}.")


def _assets(scene):
    index = scene / "assets.json"
    if index.is_symlink() or not index.is_file():
        raise ValueError("Expected a regular prepared asset index.")
    assets = _json(index.read_bytes())
    if not isinstance(assets, dict) or any(not isinstance(entry, dict) or not isinstance(entry.get("resource"), str)
                                           for entry in assets.values()):
        raise ValueError("Malformed prepared asset index.")
    return assets


def _partition(assets, selected, budget):
    if not selected.keys() <= assets.keys():
        raise ValueError("An asset pack refers to an unknown project asset. Check spelling and case.")
    local, resources, formats = set(), {}, {}
    for name, entry in assets.items():
        resource = entry["resource"]
        if name not in selected:
            local.add(resource)
            continue
        suffix = name.rsplit(".", 1)[-1].lower()
        packed = "codec" in entry
        size = entry.get("storedBytes" if packed else "bytes")
        sha = entry.get("storedSha256" if packed else "sha256")
        if (not isinstance(sha, str) or not SHA.fullmatch(sha) or resource != f"asset-{sha}.data"
                or type(size) is not int or not 0 < size <= budget
                or (packed and (entry["codec"] != "alac-caf-v1" or suffix != "wav"
                                or type(entry.get("bytes")) is not int or not 52 <= size < entry["bytes"] <= 16 * MIB))
                or (not packed and ("storedBytes" in entry or "storedSha256" in entry))):
            raise ValueError(f"Invalid asset identity or stored bytes outside the cache budget for {name}.")
        item = {"pack": selected[name], "bytes": size, "sha256": sha}
        kind = ("jpg" if suffix == "jpeg" else suffix, packed)
        if resources.setdefault(resource, item) != item or formats.setdefault(resource, kind) != kind:
            raise ValueError("All aliases of a physical asset must share one pack and format.")
    if not local or local.intersection(resources):
        raise ValueError("Keep at least one local resource and include every alias of each packed asset.")
    return local, resources, formats


def _receipt(encoded, resources):
    return {"directory": DIRECTORY, "manifestSha256": hashlib.sha256(encoded).hexdigest(),
            "packCount": len({item["pack"] for item in resources.values()}), "resourceCount": len(resources),
            "bytes": sum(item["bytes"] for item in resources.values())}


def pack_paths(project):
    """Read only the selection, after network_profile checked the native/ios directory."""
    source = project / "native" / "ios" / MANIFEST
    return sorted(_plan(source)[1]) if source.is_file() else []


def verify_pack_paths(scene, expected):
    """Fail before Xcode if the pack selection changed during media preparation."""
    index = scene / MANIFEST
    resources = _json(index.read_bytes())["resources"] if index.is_file() else {}
    if not resources and not expected:
        return
    actual = sorted(name for name, entry in _assets(scene).items() if entry["resource"] in resources)
    if actual != expected:
        raise ValueError("Asset pack selection changed during preparation.")


def stage_asset_packs(folder, scene):
    """Validate everything before moving any blob. Keep the logical asset index unchanged."""
    if folder is None or MANIFEST not in os.listdir(folder):
        return {}
    manifest, selected = _plan(folder / MANIFEST)
    local, resources, formats = _partition(_assets(scene), selected, manifest["budgetBytes"])
    if local.union(resources) != {path.name for path in scene.glob("asset-*.data")}:
        raise ValueError("Prepared resources do not match assets.json.")
    for name, item in resources.items():
        _check_blob(scene / name, item, *formats[name])
    manifest["resources"] = resources
    encoded = (json.dumps(manifest, sort_keys=True, separators=(",", ":")) + "\n").encode()
    if len(encoded) > MIB:
        raise ValueError("Generated iOS pack index exceeds 1 MiB.")
    upload = scene.parent / DIRECTORY
    upload.mkdir(mode=0o700)
    for resource in resources:
        (scene / resource).rename(upload / resource)
    for target in (scene, upload):
        with (target / MANIFEST).open("xb") as file:
            file.write(encoded)
    return {"assetPacks": _receipt(encoded, resources)}


def verify_asset_packs(scene, app, expected):
    """Compare with the pre-build identity and rehash the exact upload set."""
    upload = scene.parent / DIRECTORY
    for folder in (scene, app):
        found = {name for name in os.listdir(folder) if name.lower() in (MANIFEST, DIRECTORY)}
        if found != ({MANIFEST} if expected else set()):
            raise ValueError("Unexpected or missing iOS asset pack manifest.")
    if not expected:
        if upload.exists() or upload.is_symlink():
            raise ValueError("Unexpected iOS asset pack output.")
        return []
    if upload.is_symlink() or not upload.is_dir():
        raise ValueError("Missing regular asset pack output directory.")
    for folder in (scene, app, upload):
        path = folder / MANIFEST
        if path.is_symlink() or not path.is_file() or path.stat().st_size > MIB:
            raise ValueError("Expected a regular asset pack index.")
        encoded = path.read_bytes()
        if hashlib.sha256(encoded).hexdigest() != expected["manifestSha256"]:
            raise ValueError("The iOS asset pack index differs from the prepared project.")
    manifest = _json(encoded)
    resources = manifest["resources"]
    if _receipt(encoded, resources) != expected:
        raise ValueError("Unexpected asset pack receipt.")
    assets = _assets(scene)
    selected = {name: resources[item["resource"]]["pack"] for name, item in assets.items()
                if item["resource"] in resources}
    local, projected, formats = _partition(assets, selected, manifest["budgetBytes"])
    if resources != projected or local != {path.name for path in scene.glob("asset-*.data")}:
        raise ValueError("The resource partition no longer matches assets.json.")
    if set(os.listdir(upload)) != set(resources) | {MANIFEST}:
        raise ValueError("Unexpected or missing asset pack upload files.")
    if any(name.lower() in resources for folder in (app, scene) for name in os.listdir(folder)):
        raise ValueError("A remote asset remains in the application bundle.")
    for name, item in resources.items():
        _check_blob(upload / name, item, *formats[name])
    return [MANIFEST]
