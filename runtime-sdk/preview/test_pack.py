# SPDX-License-Identifier: Apache-2.0
"""Assemble the committed source kits twice and verify them as a recipient."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

ENTRY = Path(__file__).with_name("pack.py").resolve()
VERSION = "1.4.1"
# How a script names another file, and how a Rust source takes one in.
REFERENCES = {
    ".mjs": re.compile(r"""(?:from|import)\s*\(?\s*['"](\.{1,2}/[^'"]+)['"]|new URL\(\s*['"](\.{1,2}/[^'"]+)['"]"""),
    ".rs": re.compile(r'include_(?:str|bytes)!\(\s*"([^"]+)"'),
}


def missing_sources(kit, committed):
    """Committed files that a file of the kit names and the kit does not have."""
    missing = set()
    for file in sorted(kit.rglob("*")):
        reference = REFERENCES.get(file.suffix)
        if reference is None or file.name.endswith(".test.mjs"):
            continue
        here = file.relative_to(kit)
        for found in reference.finditer(file.read_text(encoding="utf-8")):
            name = Path(os.path.normpath(here.parent / next(filter(None, found.groups())))).as_posix()
            if name in committed and not (kit / name).is_file():
                missing.add(f"{here.as_posix()} -> {name}")
    return sorted(missing)


class PreviewKitTest(unittest.TestCase):
    def test_producer_must_match_selected_revision(self):
        # Check each input which determines ZIP contents independently, including the path policy.
        names = ("runtime-sdk/preview/pack.py", "runtime-sdk/preview/sources.mjs", "tools/lib/file-identity.mjs")
        with tempfile.TemporaryDirectory() as temp:
            checkout = Path(temp) / "producer"
            subprocess.run(["git", "init", "-q", str(checkout)], check=True)
            for name in names:
                destination = checkout / name
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ENTRY.parents[2] / name, destination)

            def git(*args):
                return subprocess.check_output(["git", *args], cwd=checkout).strip()

            git("add", ".")
            git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Producer")
            revision = git("rev-parse", "HEAD").decode("ascii")
            for name in names:
                producer = checkout / name
                original = producer.read_bytes()
                producer.write_bytes(original + b"\n")
                output = Path(temp) / "kits"
                result = subprocess.run([sys.executable, str(checkout / names[0]), "--out", str(output),
                                         "--revision", revision], capture_output=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(("Producer differs: " + name).encode(), result.stderr)
                self.assertFalse(output.exists())
                producer.write_bytes(original)

    def test_handoff(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ENTRY.parents[2]).decode("ascii").strip()
            committed = set(subprocess.check_output(["git", "ls-tree", "-r", "-z", "--name-only", "HEAD"],
                                                    cwd=ENTRY.parents[2]).decode("utf-8").split("\0"))
            for name in ("first", "second"):
                subprocess.run([sys.executable, str(ENTRY), "--out", str(root / name)], check=True)
            sums = []
            for target in ("android", "harmonyos", "ios"):
                filename = f"egret-rsdk-{target}-{VERSION}.zip"
                raw = (root / "first" / filename).read_bytes()
                self.assertEqual(raw, (root / "second" / filename).read_bytes())
                sums.append(f"{hashlib.sha256(raw).hexdigest()}  {filename}\n")
                kit = root / target
                with zipfile.ZipFile(root / "first" / filename) as archive:
                    members = archive.namelist()
                    self.assertEqual(members, sorted(set(members)))
                    self.assertTrue(all("node_modules" not in p.split("/") for p in members))
                    self.assertEqual(archive.read("README.md").splitlines()[0],
                                     f"# Egret Runtime SDK build toolkit {VERSION}".encode("ascii"))
                    for language in ("en", "Cns"):
                        guide = f"knowledge-base/{language}/docs/"
                        self.assertIn(VERSION.encode("ascii"), archive.read(guide + "rsdk-developer-preview.md").splitlines()[0])
                        for name in ("world3d-offline-lod.md", "rsdk-native-adaptive-rendering.md"):
                            self.assertIn(guide + name, members)
                    self.assertIn("runtime-sdk/examples/preview-game/project.json", members)
                    for file in ("shared-game.mjs", "shared-game.d.ts", "shared-game-capabilities.mjs",
                                 "wing-session.mjs", "wing-world.mjs", "wing-vector.mjs", "wing-assets.mjs", "wing-profile.mjs", "wing-palette.mjs", "wing-textures.mjs", "wing-glyphs.mjs", "wing-particles.mjs",
                                 "game-capabilities.mjs", "native-play3d-session.mjs", "native-play3d-session.d.ts",
                                 "portable-engine-project.mjs","portable-viewport.mjs","world-etc2-packet.mjs","world-etc2-resource.mjs", "world-texture-residency.mjs", "native-asset-reader.mjs", "native-assets.d.ts", "network.mjs", "network-profile.mjs", "network-mailbox.mjs", "world3d-glsl-hooks.mjs"):
                        self.assertIn("runtime-sdk/project/" + file, members)
                    self.assertIn("packages/engine/web/world3d/regionHandoff3D.ts", members)
                    for suffix in ("mjs", "d.ts"):
                        adapter = archive.read("runtime-sdk/project/native-play3d-session." + suffix)
                        self.assertIn(b"createRegionHandoff3D", adapter)
                        self.assertIn(b"createTemporalAA3D", adapter)
                    self.assertIn("runtime-sdk/examples/preview-game/prepare.mjs", members)
                    self.assertIn("runtime-sdk/examples/portable-skin/source.mjs", members)
                    self.assertIn("Wing/server/model-lod.mjs", members)
                    self.assertIn("runtime-sdk/project/portable-model-lod.mjs", members)
                    self.assertNotIn("Wing/server/slot-lod.mjs", members)
                    self.assertIn("runtime-sdk/project/world3d-instances.mjs", members)
                    self.assertIn("runtime-sdk/project/world3d-post.mjs", members)
                    self.assertIn("runtime-sdk/project/world3d-depth-post.mjs", members)
                    self.assertIn("runtime-sdk/project/world3d-metal-source.mjs", members)
                    self.assertIn("runtime-sdk/native/src/world_metal_source.rs", members)
                    self.assertIn("knowledge-base/en/docs/rsdk-native-metal-hooks.md", members)
                    self.assertIn("knowledge-base/Cns/docs/rsdk-native-metal-hooks.md", members)
                    self.assertIn("runtime-sdk/scene/project-clips.mjs", members)
                    self.assertIn("runtime-sdk/scene/project-static-layers.mjs", members)
                    self.assertIn("runtime-sdk/scene/project-static-layer-fixtures.mjs", members)
                    self.assertIn("runtime-sdk/scene/project-layer-worldhud-fixtures.mjs", members)
                    self.assertIn("runtime-sdk/scene/coded-color-frame.mjs", members)
                    self.assertIn("runtime-sdk/scene/coded-color-fixtures.mjs", members)
                    self.assertIn("runtime-sdk/native/src/coded_color_frame.rs", members)
                    self.assertIn("runtime-sdk/native/src/project_layers.rs", members)
                    self.assertIn("runtime-sdk/native/src/project_layer_ffi.rs", members)
                    self.assertIn("runtime-sdk/native/src/project_layer_gles.rs", members)
                    self.assertIn("runtime-sdk/native/include/egret_layers2d.h", members)
                    self.assertIn("runtime-sdk/scene/project-affine-clip-probe.mjs", members)
                    self.assertIn("runtime-sdk/scene/project-affine-clip-fixtures.mjs", members)
                    self.assertIn("runtime-sdk/scene/project-spine-tint-probe.mjs", members)
                    self.assertIn("knowledge-base/en/docs/rsdk-native-spine-tint.md", members)
                    self.assertIn("knowledge-base/Cns/docs/rsdk-native-spine-tint.md", members)
                    self.assertIn("runtime-sdk/native/src/frame_spine_tint.rs", members)
                    self.assertIn("runtime-sdk/native/src/frame_affine_clip.rs", members)
                    self.assertIn("runtime-sdk/native/src/project_affine_clip.frag", members)
                    self.assertIn("runtime-sdk/native/src/project_affine_gles.rs", members)
                    self.assertIn("runtime-sdk/native/src/world_post_ssao.frag", members)
                    self.assertIn("runtime-sdk/native/src/world_post_gles.rs", members)
                    self.assertIn("runtime-sdk/native/src/world_post_fxaa.frag", members)
                    self.assertIn("runtime-sdk/native/src/world_sampler_gles.rs", members)
                    self.assertIn("runtime-sdk/examples/rally/source.json", members)
                    for file in ("prepare.mjs", "game.mjs", "main.mjs"):
                        self.assertIn("runtime-sdk/examples/instanced-rally/" + file, members)
                    for file in ("source.json", "prepare.mjs", "game.mjs", "main.mjs", "composable.mjs", "composable-main.mjs", "composable-lighting.mjs", "composable-lighting-main.mjs", "composable-shadow.mjs", "composable-shadow-main.mjs", "composable-maps.mjs", "composable-maps-main.mjs"):
                        self.assertIn("runtime-sdk/examples/mixed-fps/" + file, members)
                    for file in ("game.mjs", "main.mjs", "project.json", "index.html"):
                        self.assertIn("runtime-sdk/examples/additive-particles/" + file, members)
                        self.assertIn("runtime-sdk/examples/alpha-mask-ui/" + file, members)
                    for file in ("prepare-browser.mjs", "browser-bundle.mjs", "browser.mjs", "browser-host.mjs", "browser-assets.mjs"):
                        self.assertIn("runtime-sdk/examples/shared-game/" + file, members)
                    for file in ("DecodeTexture.java", "decode-game-texture.mjs"):
                        self.assertIn("runtime-sdk/examples/snowtemple/" + file, members)
                    for language in ("en", "Cns"):
                        for file in ("rsdk-native-instancing.md", "rsdk-native-mixed-materials.md", "rsdk-native-full-runtime.md", "rsdk-native-composable-lighting.md", "rsdk-native-composable-particles.md","rsdk-native-composable-reflection.md","rsdk-native-composable-samplers.md","rsdk-native-advanced-transparency.md","rsdk-native-glsl-hooks.md", "rsdk-native-composable-tiled-lights.md","rsdk-native-depth-post.md","rsdk-native-large-instances.md","rsdk-native-compressed-etc2.md","rsdk-native-segmented-geometry.md","rsdk-native-ui-host.md","runtime-sdk-android-portable-audio.md","rsdk-native-alpha-mask.md", "rsdk-shared-game-entry.md",
                                     "android-project-player.md", "native-portable-project.md", "runtime-sdk-harmonyos.md", "native-network-production.md","rsdk-native-static-layers.md","rsdk-native-coded-ui.md","rsdk-native-composable-water.md","rsdk-native-fog-sky.md"):
                            self.assertIn("knowledge-base/" + language + "/docs/" + file, members)
                    self.assertIn("examples/play/roll3d.mjs", members)
                    for file in ("prepare.mjs", "main.mjs", "shared.mjs", "hud.mjs"):
                        self.assertIn("runtime-sdk/examples/roll3d/" + file, members)
                    self.assertIn("runtime-sdk/examples/lantern-shadows/prepare-portable.mjs", members)
                    self.assertIn("runtime-sdk/examples/lantern-shadows/portable.mjs", members)
                    self.assertIn("runtime-sdk/examples/shanhai/prepare.mjs", members)
                    self.assertIn("runtime-sdk/examples/shanhai/materials.mjs", members)
                    self.assertIn("packages/engine/web/ktx2.ts", members)
                    for file in ("packages/engine/src/display.ts", "packages/engine/web/display.ts",
                                 "runtime-sdk/project/web-renderers.mjs", "runtime-sdk/project/no-web-renderer.mjs"):
                        self.assertIn(file, members)
                    self.assertEqual("runtime-sdk/android/v8-dependencies.mjs" in members, target == "android")
                    for module in ("EncodedImages3D", "GlbMaterials3D", "GlbWriter3D", "Png3D", "SdfCheck3D",
                                   "SdfField3D", "SdfSweep3D", "tangentSide3D", "turn3D", "winding3D"):
                        self.assertIn(f"packages/engine/rendering/world3d/{module}.ts", members)
                    self.assertIn("runtime-sdk/native/src/world_standard.frag", members)
                    self.assertEqual("runtime-sdk/ios/app/World.metal" in members, target == "ios")
                    self.assertNotIn("Wing/vendor/studio-engine.json", members)
                    self.assertFalse(any(name.startswith("runtime-sdk/desktop/") for name in members))
                    self.assertIn("runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs", members)
                    self.assertIn("runtime-sdk/examples/snowtemple/check-full-project.mjs", members)
                    self.assertFalse(any(name.endswith(".egret-model") for name in members))
                    self.assertIn("runtime-sdk/android/player/v8/project-bootstrap.js", members)
                    self.assertEqual("runtime-sdk/android/player/build-aar.mjs" in members, target == "android")
                    for file in ("pack-build-kit.mjs", "build-kit-dependencies.mjs", "verify-build-kit.mjs",
                                 "handoff.mjs", "prepare-original5.mjs", "original5-abi.mjs", "check-page-alignment.mjs"):
                        self.assertEqual("runtime-sdk/android/player/" + file in members, target == "android")
                    self.assertEqual("runtime-sdk/project/trimmed-unicode-regex.mjs" in members, target == "android")
                    for file in ("package.json", "legacy-web.mjs", "legacy-eui.mjs", "legacy-bones.mjs",
                                 "compat/versions.mjs", "compat/android.mjs", "compat/legacy-textures.mjs",
                                 "compat/legacy-order.mjs", "compat/legacy-pixel.mjs"):
                        self.assertEqual("tools/egret-migrate/" + file in members, target == "android", file)
                    for language in ("en", "Cns"):
                        for file in ("rsdk-trimmed-unicode.md", "android-migration-build-kit.md"):
                            self.assertEqual("knowledge-base/" + language + "/docs/" + file in members,
                                             target == "android")
                    self.assertEqual("runtime-sdk/android/src/audio_jni.c" in members, target == "android")
                    self.assertIn("runtime-sdk/project/portable-run-raster.mjs", members)
                    self.assertIn("runtime-sdk/project/editor-mailbox.mjs", members)
                    for file in ("native-audio.mjs", "native-audio.d.ts", "native-exact-host.d.ts", "native-world-pages.mjs", "native-atlas-labels.mjs", "native-ui-host.mjs", "world3d-depth-post.mjs","world3d-water.mjs","world3d-water-probe.mjs","world3d-water-fixtures.mjs","world3d-fog-sky.mjs","world3d-fog-sky-probe.mjs","world3d-fog-sky-fixtures.mjs","world3d-scene-scale.mjs","native-world3d-helpers.mjs", "world3d-glsl-hooks.mjs"):
                        self.assertIn("runtime-sdk/project/" + file, members)
                    for item in ("AppleServices.swift", "AppleStoreKit.swift", "AppleSignIn.swift", "NativeTextEditor.h", "NativeTextEditor.m", "NativeEditorCheck.m", "NativeNetwork.h", "NativeNetwork.m"):
                        self.assertEqual("runtime-sdk/ios/app/" + item in members, target == "ios")
                    for item in ("raster.mjs", "app/RunRaster.h", "app/RunRaster.m", "app/RunRasterBindings.m"):
                        self.assertEqual("runtime-sdk/ios/" + item in members, target == "ios")
                    for module in ("package-game", "ios_distribution", "ios_plugins", "ios_asset_packs", "verify-simulator", "ios_privacy", "ios_symbols"):
                        self.assertEqual(f"runtime-sdk/ios/{module}.py" in members, target == "ios")
                    self.assertEqual("runtime-sdk/harmonyos/prepare.mjs" in members, target == "harmonyos")
                    self.assertEqual("runtime-sdk/harmonyos/project/entry/src/main/cpp/RuntimeHost.cpp" in members,
                                     target == "harmonyos")
                    self.assertEqual("runtime-sdk/harmonyos/project/commercial-sdk.mjs" in members,
                                     target == "harmonyos")
                    self.assertFalse(any("/.sign/" in name or name.endswith(".p12") for name in members))
                    archive.extractall(kit)
                self.assertEqual(missing_sources(kit, committed), [])
                manifest = json.loads((kit / "kit.json").read_bytes())
                self.assertEqual(manifest["engineVersion"], "7.7.0")
                self.assertEqual((manifest["platform"], manifest["version"], manifest["sourceCommit"]),
                                 (target, VERSION, commit))
                for language in ("en", "Cns"):
                    guide = (kit / "knowledge-base" / language / "docs" / "rsdk-developer-preview.md")
                    instructions = guide.read_text(encoding="utf-8")
                    self.assertIn("rsdk-v" + VERSION, instructions)
                    self.assertIn('"engineVersion": "' + manifest["engineVersion"] + '"', instructions)
                    self.assertIn("egret-rsdk-$PLATFORM-" + VERSION + ".zip", instructions)
                    for name in ("@egret/rsdk", "@egret/rsdk-build-tools", "@cnedwin/egret-rsdk",
                                 "@cnedwin/egret-rsdk-build-tools"):
                        self.assertIn(name + "@" + VERSION, instructions)
                verify = ["node", "runtime-sdk/preview/verify.mjs"]
                subprocess.run(verify, cwd=kit, check=True)
                # A valid digest cannot detect a missing import in the producer's inventory.
                subprocess.run(["node", "--input-type=module", "--eval",
                                "await import('./runtime-sdk/examples/shanhai/prepare.mjs');"
                                "await import('./runtime-sdk/examples/shared-game/browser-bundle.mjs')"], cwd=kit, check=True)
                if target == "android":
                    subprocess.run(["node", "--input-type=module", "--eval",
                                    "import assert from 'node:assert/strict';"
                                    "import { createLegacyBindings } from './tools/egret-migrate/legacy-web.mjs';"
                                    "import { TARGET_ENGINE_VERSION } from './tools/egret-migrate/compat/versions.mjs';"
                                    "assert.equal(typeof createLegacyBindings, 'function');"
                                    "assert.equal(TARGET_ENGINE_VERSION, process.argv[1]);",
                                    manifest["engineVersion"]], cwd=kit, check=True)
                manifest_file = kit / "kit.json"
                recorded_manifest = manifest_file.read_bytes()
                for field in ("sourceCommit", "engineVersion"):
                    invalid = {**manifest, field: "invalid"}
                    manifest_file.write_text(json.dumps(invalid), encoding="utf-8")
                    checked = subprocess.run(verify, cwd=kit, capture_output=True)
                    self.assertNotEqual(checked.returncode, 0)
                    self.assertIn(b"Invalid SDK kit manifest", checked.stderr)
                manifest_file.write_bytes(recorded_manifest)
                sample = kit / "runtime-sdk/examples/preview-game/main.mjs"
                sample.write_bytes(sample.read_bytes() + b" ")
                checked = subprocess.run(verify, cwd=kit, capture_output=True)
                self.assertNotEqual(checked.returncode, 0)
                self.assertIn(b"Digest mismatch", checked.stderr)
            self.assertEqual("".join(sums), (root / "first/SHA256SUMS").read_text())
            refused = subprocess.run([sys.executable, str(ENTRY), "--out", str(root / "first")], capture_output=True)
            self.assertNotEqual(refused.returncode, 0)
            self.assertEqual("".join(sums), (root / "first/SHA256SUMS").read_text())


if __name__ == "__main__":
    unittest.main()
