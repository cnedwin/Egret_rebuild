#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Build a simulator app, local archive for Organizer, development IPA, or local App Store export."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile
import unicodedata
from xml.sax.saxutils import escape

if __name__ == "__main__":
    sys.dont_write_bytecode = True  # Leave extracted, digest-verified source kits unchanged.

from ios_asset_packs import pack_paths, verify_asset_packs, verify_pack_paths
from ios_distribution import (check_distribution_identity, check_grants, check_manifest_copy,
                              inspect_release, store_options)
from ios_plugins import network_profile, stage_extensions, verify_extensions, verify_service_grants
from ios_symbols import verify_symbols


IOS = Path(__file__).resolve().parent


def digest(path):
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def one(folder, pattern):
    matches = list(folder.glob(pattern))
    if len(matches) != 1:
        raise ValueError(f"Expected one {pattern} in {folder}.")
    return matches[0]


def archive_display_name(project, original, target):
    with (project / "project.json").open(encoding="utf-8") as source:
        descriptor = json.load(source)
    with original.open("rb") as source:
        info = plistlib.load(source)
    if "name" not in descriptor:
        return info.get("CFBundleDisplayName", info["CFBundleName"]), False
    name = descriptor["name"]
    if (not isinstance(name, str) or not name.strip() or
            any(unicodedata.category(char) in ("Cc", "Cs", "Zl", "Zp") for char in name)):
        raise ValueError("A supplied project name must be nonempty, single-line Unicode text.")
    # The already built Info.plist contains concrete target values, so Xcode can skip variable expansion.
    info["CFBundleDisplayName"] = name
    target.write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY))
    return name, True


def verify_rust_notice(app, expected_sha256):
    if digest(app / "rust-library.html") != expected_sha256:
        raise ValueError("The signed Rust library notice differs from the build toolchain copy.")


def validate_options(args):
    if args.format != "simulator" and (not args.team_id or not re.fullmatch(r"[A-Z0-9]{10}", args.team_id)):
        raise ValueError("Supply your existing signing team with --team-id or APPLE_TEAM_ID.")
    fields = (args.display_name, args.version, args.build_number, args.orientation)
    if args.format in ("archive", "app-store") or any(item is not None for item in fields):
        if not all(fields):
            raise ValueError("Supply --display-name, --version, --build-number and --orientation together.")
        if (not args.display_name.strip() or len(args.display_name) > 50 or "$" in args.display_name or
                any(unicodedata.category(c) in ("Cc", "Cs", "Zl", "Zp") for c in args.display_name)):
            raise ValueError("Use a single-line display name of up to 50 characters without build variables.")
        if not re.fullmatch(r"[1-9][0-9]{0,3}(?:\.(?:0|[1-9][0-9]?)){2}", args.version):
            raise ValueError("Supply a three-part marketing version.")
        if not 1 <= args.build_number <= 2100000000:
            raise ValueError("Supply a positive build number up to 2100000000.")
    if args.format in ("archive", "app-store") and (args.bundle_id.lower().startswith(("org.example.", "com.example."))
            or args.bundle_id.lower() == "org.egret.runtime.ios.sample" or not args.app_icon):
        raise ValueError("A release archive requires your own bundle ID and app icon.")


def stage_metadata(args, scene):
    if args.display_name is None:
        return
    orientation = scene / "orientation.txt"
    if orientation.exists() and orientation.read_text(encoding="utf-8").strip() != args.orientation:
        raise ValueError("The release orientation conflicts with project.json.")
    orientation.write_bytes((args.orientation + "\n").encode())
    # No Xcode variables, CMake commands or arbitrary plist keys come from the project.
    fields = {"CFBundleName": args.display_name, "CFBundleDisplayName": args.display_name,
              "CFBundleVersion": str(args.build_number), "CFBundleShortVersionString": args.version}
    xml = "".join(f"<key>{key}</key><string>{escape(value)}</string>\n" for key, value in fields.items())
    (scene / "app-settings.xml").write_bytes(xml.encode())


def location_purpose(xml):
    return plistlib.loads(f"<plist><dict>{xml}</dict></plist>".encode()).get("NSLocationWhenInUseUsageDescription")


def verify_identity(app, bundle, scene, expected_name, named_project, version=None, build_number=None):
    with (app / "Info.plist").open("rb") as source:
        info = plistlib.load(source)
    if info["CFBundleIdentifier"] != bundle or info.get("UIFileSharingEnabled"):
        raise ValueError("The application identity or production file-sharing settings differ.")
    if (scene / "orientation.txt").is_file():
        orientation = (scene / "orientation.txt").read_text(encoding="utf-8").strip()
        expected = {"landscape": ["UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"],
                    "portrait": ["UIInterfaceOrientationPortrait"]}
        if orientation not in expected or info.get("UISupportedInterfaceOrientations") != expected[orientation]:
            raise ValueError("The signed game orientation differs from the prepared project.")
    # A player for one game must not ask for the place in the words of another, or without any.
    purposes = scene / "purposes.xml"
    purpose = purposes.read_text(encoding="utf-8") if purposes.is_file() else ""
    if location_purpose(purpose) != info.get("NSLocationWhenInUseUsageDescription"):
        raise ValueError("The reason for the location differs from the prepared project.")
    display_name = info.get("CFBundleDisplayName") if named_project else info.get("CFBundleDisplayName", info.get("CFBundleName"))
    if expected_name is not None and display_name != expected_name:
        raise ValueError("The application's signed display name differs from the game project.")
    if version is not None and (info.get("CFBundleShortVersionString") != version or
                                info.get("CFBundleVersion") != str(build_number)):
        raise ValueError("The game version or build number differs from the release settings.")
    if (scene / "Assets.xcassets").exists() and (
            not (app / "Assets.car").is_file() or
            info.get("CFBundleIcons", {}).get("CFBundlePrimaryIcon", {}).get("CFBundleIconName") != "AppIcon"):
        raise ValueError("The game is missing its compiled app icon.")
    return info, display_name


def verify_app(app, bundle, team, scene, temporary, log, rust_notice_sha, expected_name=None, named_project=False,
               version=None, build_number=None, metal=None, distribution=False, asset_packs=None):
    """Match the application, signing certificate and grants to the embedded profile."""
    def output(*args):
        return subprocess.check_output(args, stderr=log)

    info, display_name = verify_identity(app, bundle, scene, expected_name, named_project, version, build_number)
    output("/usr/bin/codesign", "--verify", "--deep", "--strict", app)
    entitlements = plistlib.loads(output("/usr/bin/codesign", "-d", "--entitlements", ":-", app))
    profile = plistlib.loads(output("/usr/bin/security", "cms", "-D", "-i", app / "embedded.mobileprovision"))
    check_grants(profile, entitlements, bundle, team, distribution)
    verify_service_grants(scene, profile["Entitlements"], entitlements)
    # codesign may succeed without writing a certificate for an ad hoc signature.
    with tempfile.TemporaryDirectory(dir=temporary, prefix="signer-") as certificate_dir:
        prefix = Path(certificate_dir) / "certificate-"
        output("/usr/bin/codesign", "-d", "--extract-certificates=" + str(prefix), app)
        leaf = Path(certificate_dir) / "certificate-0"
        if not leaf.is_file() or leaf.read_bytes() not in profile["DeveloperCertificates"]:
            raise ValueError("The application signing certificate is missing or differs from the profile.")
        if distribution:
            check_distribution_identity(app, leaf, team, log)
    if "arm64" not in output("/usr/bin/lipo", "-archs", app / info["CFBundleExecutable"]).decode().split():
        raise ValueError("The signed application has no arm64 device executable.")
    verified = "distributionProfileVerified" if distribution else "developmentProfileVerified"
    return {"displayName": display_name, "signedArm64": True, verified: True,
            **verify_content(app, scene, rust_notice_sha, metal, asset_packs)}


def verify_metal(app, metal):
    libraries = {file.name: digest(file) for file in app.glob("*.metallib")}
    if libraries != metal:
        raise ValueError("The Metal libraries differ from the target build.")
    return len(libraries)


def verify_content(app, scene, rust_notice_sha, metal=None, asset_packs=None):
    verify_rust_notice(app, rust_notice_sha)
    check_manifest_copy(scene, app)
    resources = ["scene.js", "bootstrap.js", "assets.json", "Quad.metal.txt", "World.metal.txt", "Shader2D.metal.txt",
                 "LICENSE", "NOTICE", "robust-predicates.LICENSE"]
    resources.extend(verify_extensions(scene, app))
    resources.extend(verify_asset_packs(scene, app, asset_packs))
    if (scene / "network-profile.json").is_file() != (app / "network-profile.json").is_file():
        raise ValueError("The signed game contains an unexpected or missing network profile.")
    if (scene / "network-profile.json").is_file():
        resources.append("network-profile.json")
    if (scene / "frame-rate.txt").is_file() != (app / "frame-rate.txt").is_file():
        raise ValueError("The signed game contains an unexpected or missing frame-rate request.")
    if (scene / "frame-rate.txt").is_file():
        resources.append("frame-rate.txt")
    if (scene / "spine-core-4.3.13.LICENSE").is_file():
        resources.append("spine-core-4.3.13.LICENSE")
    assets = {file.name for file in scene.glob("asset-*.data")}
    if assets != {file.name for file in app.glob("asset-*.data")}:
        raise ValueError("The game contains an unexpected or missing asset.")
    resources.extend(sorted(assets))
    # An outdated Xcode folder must never silently reuse another game's cache.
    astc = {file.name for file in scene.glob("astc-*")}
    if astc != {file.name for file in app.glob("astc-*")}:
        raise ValueError("The game contains an unexpected or missing ASTC resource.")
    resources.extend(sorted(astc))
    for name in resources:
        if digest(scene / name) != digest(app / name):
            raise ValueError(f"The signed copy of {name} differs from the prepared game.")
    return {"preparedFilesVerified": len(resources), "metalLibrariesVerified": verify_metal(app, metal or {}),
            "rustLibraryNoticeSha256": rust_notice_sha, "sceneSha256": digest(app / "scene.js"), "assetsManifestSha256": digest(app / "assets.json")}


def package(args):
    if not args.bundle_id or not re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+", args.bundle_id):
        raise ValueError("Supply your provisioned reverse-DNS bundle ID with --bundle-id or EGRET_BUNDLE_ID.")
    validate_options(args)
    project, esbuild, out = args.project.absolute(), args.esbuild.absolute(), args.out.absolute()
    if not project.is_dir() or not esbuild.is_dir():
        raise ValueError("Supply an existing game project directory and installed esbuild directory.")
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        out.mkdir(mode=0o700)
    except FileExistsError:
        raise ValueError(f"Use a new output directory. Existing output was preserved at {out}.") from None

    scene, build, archive, exported = (out / name for name in ("scene", "build", "Game.xcarchive", "export"))
    options = out / "ExportOptions.plist"
    env = dict(os.environ, APPLE_TEAM_ID=args.team_id or "", EGRET_BUNDLE_ID=args.bundle_id,
               EGRET_QA_RECEIPT="OFF", EGRET_JS_INSPECTOR="OFF",
               EGRET_ALLOW_PROVISIONING_UPDATES="0", EGRET_IOS_DERIVED_DATA=str(out / "DerivedData"),
               RUSTUP_AUTO_INSTALL="0", RUSTUP_TOOLCHAIN="1.100.0")
    def step(name, command, *, payload=None):
        logfile = out / (name + ".log")
        with logfile.open("xb") as log:
            result = subprocess.run(command, cwd=IOS.parent.parent, env=env, stdout=log, stderr=subprocess.STDOUT,
                                    input=payload)
        if result.returncode:
            raise ValueError(f"{name} failed ({result.returncode}). See {logfile}. Retry in a new output directory.")

    prepare = ["node", IOS / "prepare.mjs", "--project", project, "--esbuild", esbuild, "--out", scene]
    if args.format != "simulator":
        prepare.append("--private-symbols")
    network = network_profile(project, args.network)
    if network:
        prepare.extend(["--network", network.resolve(strict=True)])
    if args.app_icon:
        prepare.extend(["--app-icon", args.app_icon.absolute()])
    # The validated selection can exceed the command line limit. Only pass
    # logical keys, never the CDN settings or an output path from the project.
    remote = pack_paths(project)
    if remote:
        prepare.append("--remote-assets-stdin")
    step("prepare", prepare, payload=json.dumps(remote, separators=(",", ":")).encode() if remote else None)
    stage_metadata(args, scene)
    extensions = stage_extensions(project, scene, args.privacy_manifest)
    asset_packs = extensions.get("assetPacks")
    verify_pack_paths(scene, remote)
    kind = "simulator" if args.format == "simulator" else "device"
    step("build", ["/bin/bash", IOS / "build.sh", kind, build, scene])
    product = build / kind / "product/EgretPlayer.app"
    rust_notice_sha = digest(build / kind / "rust-library.html")
    compiled = json.loads((build / kind / "metal.json").read_bytes())
    if compiled["sdk"] != ("iphonesimulator" if kind == "simulator" else "iphoneos"):
        raise ValueError("The compiled shader target differs from the selected SDK.")
    metal = compiled["hashes"]
    verify_metal(product, metal)
    identity = {"bundleIdentifier": args.bundle_id, **extensions}
    if args.display_name is not None:
        identity.update(version=args.version, versionCode=args.build_number, orientation=args.orientation)
    if kind == "simulator":
        info, name = verify_identity(product, args.bundle_id, scene, args.display_name, args.display_name is not None,
                                     args.version, args.build_number)
        if info.get("CFBundleSupportedPlatforms") != ["iPhoneSimulator"]:
            raise ValueError("Expected a simulator build.")
        save_receipt(out, product, {**identity, "distribution": "simulator", "displayName": name,
                                    "app": product.relative_to(out).as_posix(),
                                    **verify_content(product, scene, rust_notice_sha, metal, asset_packs)})
        return
    env.pop("EGRET_IOS_ARCHIVE_INFO_PLIST", None)
    if args.display_name is None:
        archive_info = out / "GameInfo.plist"
        name, named = archive_display_name(project, product / "Info.plist", archive_info)
        if named:
            env["EGRET_IOS_ARCHIVE_INFO_PLIST"] = str(archive_info)
    else:
        name, named = args.display_name, True
    command = ["/bin/bash", IOS / "package-device.sh", build / "device/EgretIosPlayer.xcodeproj", archive]
    distribution = args.format == "app-store"
    if distribution or args.format == "archive":
        command.append("--archive-only")
    else:
        options.write_bytes(plistlib.dumps({"method": "debugging", "destination": "export", "signingStyle": "automatic",
                                            "teamID": args.team_id, "manageAppVersionAndBuildNumber": False,
                                            "thinning": "<none>"}))
        command.extend([exported, options])
    step("package", command)
    with tempfile.TemporaryDirectory(dir=out, prefix=".verify-") as work, (out / "verify.log").open("xb") as log:
        scratch = Path(work)
        try:
            archived_app = one(archive / "Products/Applications", "*.app")
            checks = (args.bundle_id, args.team_id, scene, scratch, log, rust_notice_sha, name, named,
                      args.version, args.build_number, metal)
            archive_proof = verify_app(archived_app, *checks, asset_packs=asset_packs)
            identity["symbols"] = verify_symbols(archive, archived_app)
            preflight = {**inspect_release(archived_app), "artifact": "archive"}
            identity["releaseCheck"] = preflight
            (out / "release-check.json").write_bytes((json.dumps(preflight, indent=2) + "\n").encode())
            if distribution or args.format == "archive":
                properties = plistlib.loads((archive / "Info.plist").read_bytes())["ApplicationProperties"]
                if any(properties.get(key) != value for key, value in (
                        ("CFBundleIdentifier", args.bundle_id), ("CFBundleVersion", str(args.build_number)),
                        ("CFBundleShortVersionString", args.version))):
                    raise ValueError("Archive metadata differs from the app.")
            if args.format == "archive":
                save_receipt(out, archive, {**identity, "displayName": name, "method": "xcodebuild archive",
                                            "distribution": "organizer", "distributionSigned": False,
                                            "archive": archive.name, "archivedApp": archive_proof})
                return
            if distribution:
                if not preflight["ok"]:
                    raise ValueError("App Store export blocked. Review release-check.json.")
                options.write_bytes(plistlib.dumps(store_options(args.team_id)))
                step("distribution", ["xcodebuild", "-exportArchive", "-archivePath", archive,
                                      "-exportOptionsPlist", options, "-exportPath", exported])
            ipa = one(exported, "*.ipa")
            subprocess.run(["/usr/bin/ditto", "-x", "-k", ipa, scratch], stdout=log, stderr=log, check=True)
            packaged = one(scratch / "Payload", "*.app")
            package_proof = verify_app(packaged, *checks, distribution=distribution, asset_packs=asset_packs)
            if verify_symbols(archive, packaged) != identity["symbols"]:
                raise ValueError("Exported symbols differ from the archive.")
            result = {**inspect_release(packaged), "artifact": "exported-ipa"}
            (out / "release-check.json").write_bytes((json.dumps(result, indent=2) + "\n").encode())
            if distribution and not result["ok"]:
                raise ValueError("Exported application blocked. Review release-check.json.")
            identity["releaseCheck"] = result
        except (OSError, ValueError, KeyError, plistlib.InvalidFileException, subprocess.CalledProcessError) as error:
            log.write((str(error) + "\n").encode("utf-8"))
            raise ValueError(f"Verification failed. See {out / 'verify.log'} and any release-check.json or distribution.log. The original outputs were preserved.") from error
    receipt = {"method": "xcodebuild -exportArchive", "destination": "export",
               "distribution": "app-store-connect" if distribution else "debugging",
               "distributionSigned": distribution, "uploaded": False,
               **identity, "displayName": name, "archive": archive.relative_to(out).as_posix(),
               "ipa": ipa.relative_to(out).as_posix(), "ipaBytes": ipa.stat().st_size, "ipaSha256": digest(ipa),
               "archivedApp": archive_proof, "exportedApp": package_proof}
    save_receipt(out, ipa, receipt)


def save_receipt(out, artifact, receipt):
    pending = out / ".package-receipt.tmp"
    pending.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    pending.replace(out / "package-receipt.json")
    print(artifact)
    print(out / "package-receipt.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("project", "out", "esbuild"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--format", choices=("ipa", "archive", "simulator", "app-store"), default="ipa")
    parser.add_argument("--display-name")
    parser.add_argument("--version")
    parser.add_argument("--build-number", type=int)
    parser.add_argument("--orientation", choices=("landscape", "portrait"))
    parser.add_argument("--app-icon", type=Path)
    parser.add_argument("--privacy-manifest", type=Path, help="Your reviewed Apple PrivacyInfo.xcprivacy file.")
    parser.add_argument("--network", type=Path, help="Explicit TLS origin profile; omit for an offline game.")
    parser.add_argument("--bundle-id", default=os.environ.get("EGRET_BUNDLE_ID"))
    parser.add_argument("--team-id", default=os.environ.get("APPLE_TEAM_ID"))
    os.umask(0o077)
    try:
        package(parser.parse_args())
    except (OSError, ValueError, KeyError, plistlib.InvalidFileException, subprocess.CalledProcessError) as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
