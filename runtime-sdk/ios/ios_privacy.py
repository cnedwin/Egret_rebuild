#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Read-only, per-bundle checks for an iOS .app or .xcarchive."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
from xml.etree import ElementTree


# Match imports and Objective-C names. An API signal still needs human review.
# https://developer.apple.com/documentation/bundleresources/app-privacy-configuration
# https://developer.apple.com/documentation/technotes/tn3181-debugging-invalid-privacy-manifest
_SCOPE = ("Static selected Mach-O imports and Objective-C selectors, plus manifest structure. "
          "This does not establish actual use, reason eligibility, data collection practices, "
          "third-party SDK compliance, signature validity or App Store acceptance.")
_MANIFEST = "PrivacyInfo.xcprivacy"
_API = "NSPrivacyAccessedAPIType"
_DATA = "NSPrivacyCollectedDataType"
_PREFIX = "NSPrivacyAccessedAPICategory"
_RULES = {
    "FileTimestamp": ("DDA9.1 C617.1 3B52.1 0A2A.1",
                      "_stat _fstat _lstat _fstatat _getattrlist _getattrlistbulk _fgetattrlist _getattrlistat "
                      "_NSURLCreationDateKey _NSURLContentModificationDateKey _NSFileModificationDate "
                      "_NSFileCreationDate creationDate modificationDate fileModificationDate"),
    "SystemBootTime": ("35F9.1 8FFB.1 3D61.1", "_mach_absolute_time systemUptime"),
    "DiskSpace": ("85F4.1 E174.1 7D9E.1 B728.1",
                  "_statfs _statvfs _fstatfs _fstatvfs _getattrlist _fgetattrlist _getattrlistat "
                  "_NSURLVolumeAvailableCapacityKey _NSURLVolumeAvailableCapacityForImportantUsageKey "
                  "_NSURLVolumeAvailableCapacityForOpportunisticUsageKey _NSURLVolumeTotalCapacityKey "
                  "_NSFileSystemFreeSize _NSFileSystemSize"),
    "ActiveKeyboards": ("3EC4.1 54BD.1", "activeInputModes"),
    "UserDefaults": ("CA92.1 1C8F.1 C56D.1 AC6B.1", "_OBJC_CLASS_$_NSUserDefaults standardUserDefaults"),
}
_REASONS = {_PREFIX + category: reasons.split() for category, (reasons, _) in _RULES.items()}
_SYMBOLS = {}
for _category, (_, _names) in _RULES.items():
    for _name in _names.split():
        _SYMBOLS.setdefault(_name, []).append(_PREFIX + _category)
_TYPES = {_DATA + suffix for suffix in (
    "Name EmailAddress PhoneNumber PhysicalAddress OtherUserContactInfo Health Fitness PaymentInfo CreditInfo "
    "OtherFinancialInfo PreciseLocation CoarseLocation SensitiveInfo Contacts EmailsOrTextMessages PhotosorVideos "
    "AudioData GameplayContent CustomerSupport OtherUserContent BrowsingHistory SearchHistory UserID DeviceID "
    "PurchaseHistory ProductInteraction AdvertisingData OtherUsageData CrashData PerformanceData OtherDiagnosticData "
    "EnvironmentScanning Hands Head OtherDataTypes").split()}
_PURPOSES = {_DATA + "Purpose" + suffix for suffix in (
    "ThirdPartyAdvertising DeveloperAdvertising Analytics ProductPersonalization AppFunctionality Other").split()}
_DOMAIN = re.compile(r"(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]{0,62}")
_CODE = {".app", ".appex", ".framework", ".xpc"}


def _issue(code, path, message):
    return {"code": code, "path": str(path), "message": message}


class _UniqueKeys(dict):
    def __setitem__(self, key, value):
        if not isinstance(key, str) or key in self:
            raise ValueError("Invalid plist key.")
        super().__setitem__(key, value)


def _check_xml(raw):
    # plistlib silently skips unknown XML tags and accepts multiple root values.
    root = ElementTree.fromstring(raw)
    if root.tag != "plist" or len(root) != 1 or root[0].tag != "dict":
        raise ValueError("Expected one privacy manifest dictionary.")
    for item in root.iter():
        if item.tag not in {"plist", "dict", "array", "string", "key", "true", "false"}:
            raise ValueError("Unexpected privacy manifest XML tag.")
        if ((item.tag not in {"string", "key"} and (item.text or "").strip()) or
                (item.tail or "").strip() or (len(item) and item.tag not in {"plist", "dict", "array"})):
            raise ValueError("Invalid property list XML structure.")
        if any((child.tag == "key") != (item.tag == "dict" and i % 2 == 0) for i, child in enumerate(item)):
            raise ValueError("Invalid property list key or value.")


def _plist(path, manifest=False):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected a regular plist file.")
    try:
        raw = path.read_bytes()
        data = plistlib.loads(raw, dict_type=_UniqueKeys)
        if manifest and not raw.startswith(b"bplist00"):
            _check_xml(raw)
    except Exception as error:
        raise ValueError("Malformed property list or duplicate key.") from error
    if not isinstance(data, dict):
        raise ValueError("Expected a property list dictionary.")
    return data


def _strings(items, allowed):
    return (isinstance(items, list) and bool(items) and
            all(isinstance(item, str) and item in allowed for item in items) and len(set(items)) == len(items))


def _declarations(path, sdk=False):
    data = _plist(path, manifest=True)
    if set(data) - {_API + "s", _DATA + "s", "NSPrivacyTracking", "NSPrivacyTrackingDomains"}:
        raise ValueError("Unexpected privacy manifest key.")
    tracking = data.get("NSPrivacyTracking", False)
    domains = data.get("NSPrivacyTrackingDomains", [])
    if (type(tracking) is not bool or not isinstance(domains, list) or tracking != bool(domains) or
            any(not isinstance(host, str) or len(host) > 253 or not _DOMAIN.fullmatch(host) for host in domains)):
        raise ValueError("Check NSPrivacyTracking and supply bare tracking domains only when tracking.")
    collected = data.get(_DATA + "s", [])
    if not isinstance(collected, list):
        raise ValueError("NSPrivacyCollectedDataTypes must be an array.")
    for entry in collected:
        if (not isinstance(entry, dict) or set(entry) != {_DATA, _DATA+"Linked", _DATA+"Tracking", _DATA+"Purposes"}
                or not isinstance(entry[_DATA], str) or entry[_DATA] not in _TYPES
                or type(entry[_DATA+"Linked"]) is not bool or type(entry[_DATA+"Tracking"]) is not bool
                or (entry[_DATA+"Tracking"] and not tracking) or not _strings(entry[_DATA+"Purposes"], _PURPOSES)):
            raise ValueError("Check the collected data type, linked and tracking flags, and purposes.")
    accessed = data.get(_API + "s", [])
    if not isinstance(accessed, list):
        raise ValueError("NSPrivacyAccessedAPITypes must be an array.")
    declared = {}
    for entry in accessed:
        if not isinstance(entry, dict) or set(entry) != {_API, _API + "Reasons"}:
            raise ValueError("Expected a category and reasons in each accessed API entry.")
        category, reasons = entry[_API], entry[_API + "Reasons"]
        if not isinstance(category, str) or category not in _REASONS or category in declared:
            raise ValueError("Unknown or repeated required reason API category.")
        if not _strings(reasons, _REASONS[category]):
            raise ValueError(f"Check the approved reasons for {category}.")
        if not sdk and {"0A2A.1", "C56D.1"}.intersection(reasons):
            raise ValueError("A third-party SDK wrapper reason cannot be declared by the app or extension.")
        declared[category] = reasons
    return declared


def validate_manifest(path):
    """Validate an app manifest before staging. Do not infer or modify declarations."""
    path = Path(path)
    try:
        _declarations(path)
    except (OSError, ValueError) as error:
        return [_issue("invalid-manifest", path.name, str(error) if isinstance(error, ValueError)
                       else "Cannot read the privacy manifest.")]
    return []


def _tool(*args):
    run = subprocess.run(args, capture_output=True, timeout=60)
    if run.returncode or run.stderr.strip() or not run.stdout.strip():
        raise ValueError(f"{Path(args[0]).name} could not reliably inspect this image.")
    return run.stdout.decode("utf-8", "replace").splitlines()


def _scan_symbols(binary):
    details = _tool("/usr/bin/otool", "-arch", "all", "-hv", "-s", "__TEXT", "__objc_methname", binary)
    headers = [line.split() for line in details if line.startswith("MH_MAGIC")]
    if not headers or any(len(row) < 5 or row[4] not in ("EXECUTE", "DYLIB", "BUNDLE") for row in headers):
        raise ValueError("Expected a linked Mach-O executable, library or bundle.")
    selectors = {line.split()[1] for line in details if re.fullmatch(r"[0-9a-fA-F]+\s+\w+", line)}
    imports = _tool("/usr/bin/nm", "-u", "-j", "-arch", "all", binary)
    if not any(line.startswith("_") for line in imports):
        raise ValueError("Cannot verify imported Mach-O symbols.")
    hits = {}
    for name in set(imports) | selectors:
        plain = re.sub(r"\$(?:INODE64|DARWIN_EXTSN|UNIX2003)$", "", name)
        for category in _SYMBOLS.get(plain, ()):
            hits.setdefault(category, []).append(name)
    return {category: sorted(names) for category, names in sorted(hits.items())}


def uses_location(app, info):
    """Whether the player in this app can look for the place of its phone."""
    binary = app / info.get("CFBundleExecutable", "")
    return binary.is_file() and any("CLLocationManager" in line
                                    for line in _tool("/usr/bin/nm", "-u", "-j", "-arch", "all", binary))


def _app(source):
    if not source.is_dir() or source.is_symlink():
        raise ValueError("Expected an iOS .app or .xcarchive directory.")
    if source.suffix == ".xcarchive":
        products = source / "Products"
        folder = products / "Applications"
        if products.is_symlink() or folder.is_symlink():
            raise ValueError("Linked archive folders are unsupported.")
        apps = [path for path in folder.iterdir() if path.suffix == ".app"]
        if len(apps) != 1:
            raise ValueError("Expected exactly one archived iOS app.")
        source = apps[0]
    if source.suffix != ".app" or source.is_symlink() or not source.is_dir():
        raise ValueError("Expected an iOS application bundle.")
    return source


def _inventory(root):
    def fail(error):
        raise error

    files, targets, manifests = set(), [root], set()
    for directory, folders, names in os.walk(root, onerror=fail):
        parent = Path(directory)
        for name in folders + names:
            path = parent / name
            if path.is_symlink():
                raise ValueError("Linked content is unsupported in this iOS bundle.")
            if name.lower().endswith(".xcprivacy"):
                if name != _MANIFEST or parent.suffix not in _CODE | {".bundle"} or not path.is_file():
                    raise ValueError("Expected PrivacyInfo.xcprivacy at its owning bundle root.")
                manifests.add(path)
        for child in folders:
            if Path(child).suffix in _CODE:
                targets.append(parent / child)
        for child in names:
            path = parent / child
            if not path.is_file():
                raise ValueError("Expected regular files in the iOS bundle.")
            files.add(path)
    return files, sorted(targets), sorted(manifests)


def inspect_privacy(app_or_archive):
    """Check the final bundle owners independently and return only relative evidence."""
    issues, bundles = [], []
    try:
        root = _app(Path(app_or_archive).absolute())
        files, targets, manifests = _inventory(root)
    except (ValueError, OSError) as error:
        issues.append(_issue("invalid-bundle", ".", str(error) if isinstance(error, ValueError)
                             else "Cannot enumerate application contents."))
    else:
        def relative(path):
            return path.relative_to(root).as_posix()

        declarations = {}
        for path in manifests:
            try:
                declarations[path.parent] = _declarations(path, path.parent.suffix in (".framework", ".bundle"))
            except (ValueError, OSError) as error:
                issues.append(_issue("invalid-manifest", relative(path), str(error) if isinstance(error, ValueError)
                                     else "Cannot read the privacy manifest."))

        def inspect(owner, binary):
            manifest = owner / _MANIFEST
            declared = declarations.get(owner, {})
            record = {"path": relative(owner), "executable": relative(binary),
                      "manifest": relative(manifest) if manifest in files else None, "declared": declared,
                      "accesses": {}}
            bundles.append(record)
            try:
                record["accesses"] = _scan_symbols(binary)
            except (ValueError, OSError, subprocess.SubprocessError) as error:
                issues.append(_issue("scan-failed", relative(binary), str(error) if isinstance(error, ValueError)
                                     else "Cannot run Mach-O tools. Check Xcode and the selected developer directory."))
                return
            for category, names in record["accesses"].items():
                if category not in declared:
                    issues.append(_issue("missing-reason", relative(binary),
                                         f"Review {category} ({', '.join(names)}) and its owning manifest."))

        for target in targets:
            try:
                info = _plist(target / "Info.plist")
                name = info.get("CFBundleExecutable")
                if not isinstance(name, str) or not name or Path(name).name != name or target / name not in files:
                    raise ValueError("Missing or invalid CFBundleExecutable.")
            except (ValueError, OSError):
                issues.append(_issue("invalid-executable", relative(target), "Check Info.plist and CFBundleExecutable."))
                continue
            inspect(target, target / name)
        for binary in sorted(files):
            if binary.suffix == ".dylib":
                # A loose library cannot borrow the host's declarations.
                inspect(binary, binary)
    return {"ok": not issues, "status": "blocked" if issues else "pass", "scope": _SCOPE,
            "issues": issues, "bundles": bundles}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    result = inspect_privacy(args.bundle)
    if args.json:
        print(json.dumps(result, sort_keys=True))
    else:
        print(result["status"], result["scope"])
        for bundle in result["bundles"]:
            print(bundle["executable"], bundle["accesses"])
        for issue in result["issues"]:
            print(issue["path"], issue["code"], issue["message"])
    return 0 if result["ok"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
