# SPDX-License-Identifier: Apache-2.0
"""Local App Store export policy. No provisioning changes or uploads."""
import datetime
import plistlib
import re
import subprocess

from ios_privacy import inspect_privacy, uses_location, validate_manifest

MANIFEST = "PrivacyInfo.xcprivacy"


def stage_privacy(source, scene):
    if source is None:
        return
    if source.is_symlink() or not source.is_file() or source.stat().st_size > 1024 * 1024:
        raise ValueError("Supply one regular privacy manifest of at most 1 MiB.")
    staged = scene / MANIFEST
    with staged.open("xb") as target:
        target.write(source.read_bytes())
    issues = validate_manifest(staged)
    if issues:
        raise ValueError("Invalid privacy manifest: " + str(issues[0]["message"]))


def check_manifest_copy(scene, app):
    # Xcode may serialize a source XML plist as a binary property list.
    source, installed = scene / MANIFEST, app / MANIFEST
    if (source.is_symlink() or installed.is_symlink() or source.is_file() != installed.is_file() or
            (source.is_file() and plistlib.loads(source.read_bytes()) != plistlib.loads(installed.read_bytes()))):
        raise ValueError("The signed privacy manifest differs from the prepared declaration.")


def _allows(grant, claim):
    # TN3125: profiles carry an allowlist. For example, keychain groups
    # commonly use prefix wildcards and associated domains can use "*".
    if grant == "*" and isinstance(claim, list):
        return all(isinstance(item, str) for item in claim)
    if type(grant) is not type(claim):
        return False
    if isinstance(claim, list):
        return all(any(_allows(option, item) for option in grant) for item in claim)
    if isinstance(claim, dict):
        return all(key in grant and _allows(grant[key], value) for key, value in claim.items())
    if isinstance(grant, str) and grant.endswith("*"):
        return claim.startswith(grant[:-1])
    return grant == claim


def check_grants(profile, entitlements, bundle, team, distribution):
    grant = profile["Entitlements"]
    signed = entitlements.get("application-identifier", "")
    allowed = grant.get("application-identifier", "")
    if not (any(signed == prefix + "." + bundle for prefix in profile["ApplicationIdentifierPrefix"])
            and team in profile["TeamIdentifier"] and entitlements.get("com.apple.developer.team-identifier") == team
            and grant.get("com.apple.developer.team-identifier", team) == team
            and "iOS" in profile["Platform"]
            and profile["ExpirationDate"] > datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)):
        raise ValueError("Provisioning team, application ID, platform or expiry check failed.")
    if distribution:
        # Store exports use an explicit ID, no device list, no enterprise grant
        # and no debugger entitlement. Do not accept a development-signed archive.
        if not (signed == allowed and "*" not in allowed and "ProvisionedDevices" not in profile
                and not profile.get("ProvisionsAllDevices") and len(profile.get("DeveloperCertificates", [])) == 1
                and _allows(grant, entitlements)
                and all(isinstance(group, str) and group and "*" not in group and not group.endswith(".")
                        for group in entitlements.get("keychain-access-groups", []))
                and grant.get("com.apple.developer.team-identifier") == team
                and grant.get("get-task-allow", False) is False
                and entitlements.get("get-task-allow", False) is False
                and grant.get("beta-reports-active") is True and entitlements.get("beta-reports-active") is True
                and ("aps-environment" not in entitlements or
                     entitlements["aps-environment"] == grant.get("aps-environment") == "production")):
            raise ValueError("Expected a non-debug App Store distribution profile and matching entitlements.")
    elif not ((allowed == signed or (allowed.endswith("*") and signed.startswith(allowed[:-1])))
              and grant.get("get-task-allow") is True and entitlements.get("get-task-allow") is True
              and profile.get("ProvisionedDevices")):
        raise ValueError("The embedded profile does not grant this application's current iOS development signature.")


def check_distribution_identity(app, leaf, team, log):
    if not re.fullmatch(r"[A-Z0-9]{10}", team):
        raise ValueError("Invalid signing team.")
    # The leaf must also match the profile's certificate bytes in the caller.
    subprocess.run(["/usr/bin/codesign", "--verify", "--strict", "--deep",
                    '-R=anchor apple generic and certificate leaf[subject.OU] = "' + team + '"', app],
                   check=True, stdout=log, stderr=log)
    subject = subprocess.check_output(["/usr/bin/openssl", "x509", "-inform", "DER", "-in", leaf,
                                       "-subject", "-nameopt", "multiline", "-checkend", "0", "-noout"],
                                      stderr=log)
    if not re.search(rb"(?m)^[ \t]*commonName[ \t]*=[ \t]*(Apple Distribution|iPhone Distribution): ", subject):
        raise ValueError("Expected an Apple distribution signing certificate.")


def store_options(team):
    return {"method": "app-store-connect", "destination": "export", "signingStyle": "automatic",
            "teamID": team, "manageAppVersionAndBuildNumber": False, "uploadSymbols": True}


def inspect_release(app):
    info = plistlib.loads((app / "Info.plist").read_bytes())
    privacy = inspect_privacy(app)
    issues = []

    def require(condition, code, message):
        if not condition:
            issues.append({"code": code, "message": message})

    require(privacy["ok"], "privacy", "Review the bundle privacy findings before distribution.")
    require(info.get("CFBundleSupportedPlatforms") == ["iPhoneOS"], "platform", "A physical device build is required.")
    require(not info.get("UIFileSharingEnabled") and not info.get("LSSupportsOpeningDocumentsInPlace"),
            "qa-access", "Remove development document sharing from the player.")
    require(not info.get("NSAppTransportSecurity", {}).get("NSAllowsArbitraryLoads"), "network",
            "The native player requires secure transport.")
    require(info.get("CFBundleIcons", {}).get("CFBundlePrimaryIcon", {}).get("CFBundleIconName") == "AppIcon"
            and (app / "Assets.car").is_file(), "icon", "Supply the compiled app icon.")
    require(any(key in info for key in ("UILaunchScreen", "UILaunchScreens", "UILaunchStoryboardName",
                                        "UILaunchStoryboards")), "launch", "Configure a launch screen.")
    sdk = re.fullmatch(r"iphoneos(\d+)(?:\.\d+)*", str(info.get("DTSDKName", "")))
    # Local minimum for the current release kit. Apple can change its admission rules.
    require(sdk and int(sdk[1]) >= 26, "sdk", "Build with an iPhoneOS 26 or newer SDK.")
    # Apple refuses an app that can ask for the place of its phone and does not say why, and asks about words that it does not need.
    purpose = info.get("NSLocationWhenInUseUsageDescription")
    require(bool(purpose) == uses_location(app, info), "location-purpose",
            "State why the game asks for the location in NSLocationWhenInUseUsageDescription, and only for a game that does.")
    require(not any(path.suffix.lower() in {".app", ".appex"} for path in app.rglob("*")),
            "nested-app", "This export route verifies one host only. Review nested targets separately.")
    require(not any(path.suffix.lower() in {".map", ".dsym", ".p8", ".p12", ".xctest"} for path in app.rglob("*")),
            "private-files", "Remove debugging, signing or test files from the app.")
    return {"ok": not issues, "status": "blocked" if issues else "pass", "issues": issues,
            "privacy": privacy, "sdk": info.get("DTSDKName"), "appleValidated": False,
            "manualReview": ["privacy purposes and data use", "content rights", "export compliance", "store metadata",
                             *(["location: declare PreciseLocation or CoarseLocation if the game sends it from the phone"]
                               if purpose else [])]}
