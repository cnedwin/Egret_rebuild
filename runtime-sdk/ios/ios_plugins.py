# SPDX-License-Identifier: Apache-2.0
"""Translate reviewed, data-only project settings into fixed native capabilities."""
import json
import os
import plistlib
import re

from ios_asset_packs import MANIFEST as PACK_MANIFEST, stage_asset_packs
from ios_distribution import MANIFEST, stage_privacy

CONFIG = "plugins.json"
RESOURCE = "ios-plugins.json"
GAME_CENTER = "com.apple.developer.game-center"
APPLE_SIGN_IN = "com.apple.developer.applesignin"


def _object(pairs):
    data = dict(pairs)
    if len(data) != len(pairs):
        raise ValueError("Duplicate iOS plugin key.")
    return data


def _path(project):
    for part in ("native", "ios"):
        names = os.listdir(project)
        if any(name != part and name.lower() == part for name in names):
            raise ValueError("Use exact spelling for native/ios.")
        if part not in names:
            return None
        project = project / part
        if project.is_symlink() or not project.is_dir():
            raise ValueError("Expected an unlinked native/ios project directory.")
    for item in project.iterdir():
        if item.name == ".DS_Store":
            continue
        if item.name not in (MANIFEST, CONFIG, "network.json", PACK_MANIFEST) or item.is_symlink() or not item.is_file():
            raise ValueError("Only regular plugins.json, network.json, asset-packs.json and PrivacyInfo.xcprivacy belong in native/ios.")
    return project


def network_profile(project, explicit):
    """Use a single authored profile. The shared exporter validates every origin."""
    folder = _path(project)
    if folder is None or not (folder / "network.json").is_file():
        return explicit
    source = folder / "network.json"
    # Wing passes the project file explicitly for kits which only support the CLI flag.
    # Do not admit a second profile, aliases or a different authored spelling.
    if (explicit is not None and (not explicit.is_absolute() or ".." in explicit.parts
                                  or os.fspath(explicit) != os.fspath(source))) or source.stat().st_size > 65536:
        raise ValueError("Supply one network profile, up to 64 KiB.")
    data = json.loads(source.read_text(encoding="utf-8"), object_pairs_hook=_object)
    if not isinstance(data, dict) or data.get("schemaVersion") != 2 or data.get("webSocketRedirects") != "reject":
        raise ValueError("Use a version 2 network profile with webSocketRedirects set to reject.")
    return source


def _settings(source):
    if source.stat().st_size > 65536:
        raise ValueError("iOS plugins.json exceeds 64 KiB.")
    data = json.loads(source.read_text(encoding="utf-8"), object_pairs_hook=_object)
    if (not isinstance(data, dict) or type(data.get("schemaVersion")) is not int or data["schemaVersion"] != 1
            or set(data) - {"schemaVersion", "gameCenter", "storeKit", "signInWithApple"}):
        raise ValueError("Expected iOS plugin schemaVersion 1 with supported plugins only.")
    if "signInWithApple" in data and data["signInWithApple"] != {}:
        raise ValueError("signInWithApple takes no credentials, scopes or endpoint options.")
    if "storeKit" in data:
        store = data["storeKit"]
        if not isinstance(store, dict) or set(store) != {"productIDs"}:
            raise ValueError("Expected a StoreKit productIDs list.")
        values = store["productIDs"]
        if (not isinstance(values, list) or not 1 <= len(values) <= 100 or
                any(not isinstance(item, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", item)
                    for item in values) or len(set(values)) != len(values)):
            raise ValueError("Supply 1–100 unique StoreKit product identifiers.")
    if "gameCenter" in data:
        settings = data["gameCenter"]
        if not isinstance(settings, dict) or set(settings) != {"leaderboardIDs", "achievementIDs"}:
            raise ValueError("Game Center requires leaderboardIDs and achievementIDs.")
        for values in settings.values():
            if (not isinstance(values, list) or len(values) > 100 or
                    any(not isinstance(item, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", item)
                        for item in values) or len(set(values)) != len(values)):
                raise ValueError("Supply up to 100 unique Game Center IDs in each list.")
    return data


def stage_extensions(project, scene, privacy=None):
    """Regenerate build inputs only. Never modify the game's source settings."""
    folder = _path(project)
    data = {}
    grants = {}
    if folder is not None:
        if (folder / MANIFEST).is_file():
            if privacy is not None:
                raise ValueError("Supply only one privacy declaration, in native/ios or via --privacy-manifest.")
            privacy = folder / MANIFEST
        if (folder / CONFIG).is_file():
            data = _settings(folder / CONFIG)
    stage_privacy(privacy, scene)
    plugins = sorted(set(data) - {"schemaVersion"})
    if "gameCenter" in plugins:
        grants[GAME_CENTER] = True
    if "signInWithApple" in plugins:
        grants[APPLE_SIGN_IN] = ["Default"]
    if plugins:
        with (scene / RESOURCE).open("xb") as target:
            target.write((json.dumps(data, sort_keys=True) + "\n").encode())
        with (scene / "Game.entitlements").open("xb") as target:
            target.write(plistlib.dumps(grants))
    return {"iosPlugins": plugins, "privacyManifest": privacy is not None, **stage_asset_packs(folder, scene)}


def verify_extensions(scene, app):
    source, packaged = scene / RESOURCE, app / RESOURCE
    if (packaged.is_symlink() or packaged.exists() != source.is_file()
            or (source.is_file() and source.read_bytes() != packaged.read_bytes())):
        raise ValueError("The iOS plugin configuration differs from the prepared project.")
    return [RESOURCE] if source.is_file() else []


def verify_service_grants(scene, grants, signed):
    expected = scene / "Game.entitlements"
    requested = plistlib.loads(expected.read_bytes()) if expected.is_file() else {}
    if APPLE_SIGN_IN in requested:
        modes = requested.pop(APPLE_SIGN_IN)
        allowed = grants.get(APPLE_SIGN_IN)
        if signed.get(APPLE_SIGN_IN) != modes or not isinstance(allowed, list) or "Default" not in allowed:
            raise ValueError("Missing the Sign in with Apple entitlement in the signature or profile.")
    elif APPLE_SIGN_IN in signed:
        raise ValueError("Unexpected Sign in with Apple entitlement.")
    if any(grants.get(key) is not value or signed.get(key) is not value for key, value in requested.items()):
        raise ValueError("Missing iOS service entitlement. Enable the capability for the App ID and refresh profiles.")
    if GAME_CENTER not in requested and signed.get(GAME_CENTER, False) is not False:
        raise ValueError("Unexpected Game Center entitlement on a game without the plugin.")
