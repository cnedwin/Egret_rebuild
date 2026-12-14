# SPDX-License-Identifier: Apache-2.0
"""Receipt boundaries plus opt-in actual esbuild and Apple toolchain checks."""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import ios_symbols


IOS = Path(__file__).resolve().parent
UUID = "CFD48DA5-C701-46A2-9C40-7B580E67CE53"


class DeviceFamilies(unittest.TestCase):
    def test_ipad_resizing_preserves_authored_phone_orientations(self):
        template = (IOS / "app/Info.plist").read_text(encoding="utf-8")
        tablet = ["UIInterfaceOrientation" + end for end in
                  ["Portrait", "PortraitUpsideDown", "LandscapeLeft", "LandscapeRight"]]
        for phone in (tablet[:1], tablet[2:], tablet[:1] + tablet[2:]):
            orientations = "".join(f"<string>{item}</string>" for item in phone)
            settings = template.replace("@EGRET_BUNDLE_METADATA@", "").replace("@EGRET_QA_PLIST_SETTINGS@", "")
            info = plistlib.loads(settings.replace("@EGRET_ORIENTATIONS@", orientations).encode())
            self.assertEqual(info["UISupportedInterfaceOrientations"], phone)
            self.assertCountEqual(info["UISupportedInterfaceOrientations~ipad"], tablet)
            self.assertIn("UILaunchScreen", info)
            self.assertFalse(info.get("UIRequiresFullScreen"))


class SymbolChecks(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="egret symbols ")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.archive = self.root / "Game.xcarchive"
        self.app = self.archive / "Products/Applications/EgretPlayer.app"
        self.app.mkdir(parents=True)
        self.binary = self.app / "EgretPlayer"
        self.binary.write_bytes(b"binary")
        (self.app / "Info.plist").write_bytes(plistlib.dumps({"CFBundleExecutable": self.binary.name}))
        self.dwarf = self.archive / "dSYMs/EgretPlayer.app.dSYM/Contents/Resources/DWARF/EgretPlayer"
        self.dwarf.parent.mkdir(parents=True)
        self.dwarf.write_bytes(b"debug data")
        self.scene = self.app / "scene.js"
        self.scene.write_bytes(b"f();\n")
        (self.app / "bootstrap.js").write_bytes(b"let f=()=>0;\n")
        self.mapping = self.root / "symbols/scene.js.map"
        self.mapping.parent.mkdir()
        self.mapping.write_text(json.dumps({"version": 3, "sources": ["game.ts"], "names": [], "mappings": "AAAA"}))
        self.record = {
            "schemaVersion": 1, "sceneSha256": hashlib.sha256(self.scene.read_bytes()).hexdigest(),
            "sourceMapSha256": hashlib.sha256(self.mapping.read_bytes()).hexdigest()
        }
        (self.mapping.parent / "source-map.json").write_text(json.dumps(self.record))
        native = patch.object(ios_symbols, "_dump", side_effect=self.dump)
        self.tool = native.start()
        self.addCleanup(native.stop)

    def dump(self, flag, path):
        if flag == "--uuid":
            return f"UUID: {UUID} (arm64) {path}\n"
        self.assertEqual(flag, "--show-sources")
        return "runtime-sdk/ios/app/GameHost.m\nruntime-sdk/native/src/lib.rs\n"

    def verify(self):
        return ios_symbols.verify_symbols(self.archive, self.app)

    def test_private_metadata_binds_the_exact_scene_and_arm64_image(self):
        receipt = self.verify()
        self.assertEqual(receipt["executableUUID"], UUID)
        self.assertEqual(receipt["dsym"], "Game.xcarchive/dSYMs/EgretPlayer.app.dSYM")
        self.assertEqual(receipt["dsymSha256"], hashlib.sha256(self.dwarf.read_bytes()).hexdigest())
        self.assertEqual(receipt["sceneSha256"], self.record["sceneSha256"])
        self.assertEqual(receipt["sourceMapSha256"], self.record["sourceMapSha256"])
        self.assertNotIn(str(self.root), json.dumps(receipt))

    def test_exported_payload_only_and_no_unrelated_same_name_app(self):
        exported = self.root / ".verify-test/Payload/EgretPlayer.app"
        shutil.copytree(self.app, exported)
        self.assertEqual(ios_symbols.verify_symbols(self.archive, exported), self.verify())
        unrelated = self.root / "EgretPlayer.app"
        exported.rename(unrelated)
        with self.assertRaises(ValueError):
            ios_symbols.verify_symbols(self.archive, unrelated)

    def test_missing_mismatched_and_symbol_free_images_refused(self):
        for result in ("", f"UUID: {UUID} (x86_64) executable\n", f"UUID: {UUID} (arm64) executable\n" * 2,
                       f"UUID: {UUID[:-1]}8 (arm64) executable\n"):
            self.tool.side_effect = lambda flag, path: result if path == self.dwarf and flag == "--uuid" else self.dump(flag, path)
            with self.assertRaisesRegex(ValueError, "UUID"):
                self.verify()
        for sources in ("", "GameHost.m", "lib.rs"):
            self.tool.side_effect = lambda flag, path: sources if flag == "--show-sources" else self.dump(flag, path)
            with self.assertRaisesRegex(ValueError, "source"):
                self.verify()
        self.dwarf.unlink()
        with self.assertRaises((ValueError, FileNotFoundError)):
            self.verify()

    def test_source_map_and_script_bytes_and_private_artifacts(self):
        for path in (self.scene, self.mapping):
            saved = path.read_bytes()
            path.write_bytes(saved + b"\n")
            with self.assertRaises(ValueError):
                self.verify()
            path.write_bytes(saved)
        for name in ("scene.js.map", "secret.dSYM", "source-map.json"):
            leaked = self.app / name
            leaked.write_bytes(b"private")
            with self.assertRaises(ValueError):
                self.verify()
            leaked.unlink()
        for tag in (b"//# sourceMappingURL=data:application/json;base64,e30=", b"/*@ sourceMappingURL=x.map */"):
            (self.app / "bootstrap.js").write_bytes(tag)
            with self.assertRaises(ValueError):
                self.verify()

    def test_invalid_map_is_refused_even_if_the_bytes_match_the_record(self):
        self.mapping.write_bytes(b'{"version":3,"mappings":"","sources":[]}')
        self.record["sourceMapSha256"] = hashlib.sha256(self.mapping.read_bytes()).hexdigest()
        (self.mapping.parent / "source-map.json").write_text(json.dumps(self.record))
        with self.assertRaisesRegex(ValueError, "source map"):
            self.verify()

    def test_no_symlinked_or_misdirected_inputs(self):
        for path in (self.mapping, self.mapping.parent, self.dwarf, self.dwarf.parent, self.scene):
            actual = path.with_name("stored")
            path.rename(actual)
            path.symlink_to(actual, target_is_directory=actual.is_dir())
            with self.assertRaises(ValueError):
                self.verify()
            path.unlink()
            actual.rename(path)
        (self.app / "Info.plist").write_bytes(plistlib.dumps({"CFBundleExecutable": "../EgretPlayer"}))
        with self.assertRaises(ValueError):
            self.verify()


@unittest.skipUnless(os.environ.get("EGRET_RSDK_ESBUILD"), "requires the built workspace and pinned esbuild")
class PrivateMapTests(unittest.TestCase):
    def test_prepare_without_in_app_directives_or_overwrite(self):
        with tempfile.TemporaryDirectory(prefix="egret mapping ") as folder:
            root = Path(folder)
            command = ["node", str(IOS / "prepare.mjs"), "--esbuild", os.environ["EGRET_RSDK_ESBUILD"],
                       "--private-symbols", "--out", str(root / "scene")]
            subprocess.run(command, check=True, capture_output=True)
            symbols = root / "symbols"
            record = json.loads((symbols / "source-map.json").read_bytes())
            mapping = (symbols / "scene.js.map").read_bytes()
            script = (root / "scene/scene.js").read_bytes()
            self.assertNotIn(b"sourceMappingURL=", script)
            self.assertFalse(list((root / "scene").rglob("*.map")))
            self.assertTrue(json.loads(mapping)["mappings"])
            if os.name == "posix":
                self.assertEqual((symbols / "scene.js.map").stat().st_mode & 0o077, 0)
            # Resolve one real minified bridge location back to its authoring site.
            subprocess.run(["node", "--input-type=module", "-e", r"""
                import { SourceMap } from 'node:module';
                import { readFileSync } from 'node:fs';
                import assert from 'node:assert/strict';
                const data = JSON.parse(readFileSync('symbols/scene.js.map','utf8'));
                const lines = readFileSync('scene/scene.js','utf8').split('\n');
                const line = lines.findIndex(s => s.includes('globalThis.EgretIosScene'));
                const entry = new SourceMap(data).findEntry(line, lines[line].indexOf('EgretIosScene'));
                assert.ok(entry.originalSource.endsWith('/runtime-sdk/ios/entry.mjs'));
                const source = data.sourcesContent[data.sources.indexOf(entry.originalSource)];
                assert.ok(source.split('\n')[entry.originalLine].includes('globalThis.EgretIosScene'));
            """], cwd=root, check=True)
            self.assertEqual(record["sourceMapSha256"], hashlib.sha256(mapping).hexdigest())
            self.assertEqual(record["sceneSha256"], hashlib.sha256(script).hexdigest())
            command[-1] = str(root / "different")
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
            self.assertFalse((root / "different").exists())
            self.assertEqual((symbols / "scene.js.map").read_bytes(), mapping)
            self.assertNotEqual(subprocess.run(command + ["--sourcemap"], capture_output=True).returncode, 0)
