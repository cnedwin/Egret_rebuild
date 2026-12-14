# SPDX-License-Identifier: Apache-2.0
"""Generated projects and signed-copy controls. No network or signing account."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import wave
import zlib

from ios_plugins import stage_extensions

IOS = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("game_package", IOS / "package-game.py")
game = importlib.util.module_from_spec(spec)
spec.loader.exec_module(game)
NAME = "asset-packs.json"
BASE = "https://cdn.example.org/game"
MIB = 1024 * 1024


def image():
    def chunk(tag, value):
        return struct.pack(">I", len(value)) + tag + value + struct.pack(">I", zlib.crc32(tag + value))

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(b"\0\xff\0\0")) + chunk(b"IEND", b""))


def model(**entries):
    meta = json.dumps({"asset": {"version": "2.0"}, "buffers": [{"byteLength": 4}], **entries}).encode()
    meta += b" " * (-len(meta) % 4)
    return (struct.pack("<4sIII4s", b"glTF", 2, len(meta) + 32, len(meta), b"JSON") + meta +
            struct.pack("<I4sI", 4, b"BIN\0", 1))


class PackTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.project = self.root / "project"
        self.inputs = self.project / "native/ios"
        self.inputs.mkdir(parents=True)
        self.plan = self.inputs / NAME
        self.scene = self.root / "scene"
        self.scene.mkdir()
        self.upload = self.root / "asset-packs"
        self.app = self.root / "Game.app"
        self.assets = {}
        self.local = self.add("intro.bin", b"local")
        self.remote = self.add("level/map.PNG", image())
        self.config = {"schemaVersion": 1, "baseURL": BASE, "budgetBytes": MIB,
                       "packs": [{"id": "chapter2", "assets": ["level/map.PNG"]}]}

    def add(self, path, data):
        sha = hashlib.sha256(data).hexdigest()
        resource = f"asset-{sha}.data"
        self.assets[path] = {"resource": resource, "bytes": len(data), "sha256": sha}
        (self.scene / resource).write_bytes(data)
        (self.scene / "assets.json").write_text(json.dumps(self.assets))
        return resource

    def stage(self, **options):
        self.plan.write_text(json.dumps({**self.config, **options}))
        return stage_extensions(self.project, self.scene)["assetPacks"]

    def copy(self):
        for name in ("scene.js", "bootstrap.js", "Quad.metal.txt", "World.metal.txt",
                     "LICENSE", "NOTICE", "robust-predicates.LICENSE", "rust-library.html"):
            (self.scene / name).write_bytes(b"stub")
        shutil.copytree(self.scene, self.app)

    def verify(self, receipt):
        return game.verify_content(self.app, self.scene, hashlib.sha256(b"stub").hexdigest(),
                                   asset_packs=receipt)

    def test_offline_project_and_unrequested_manifests(self):
        self.assertNotIn("assetPacks", stage_extensions(self.project, self.scene))
        self.assertFalse(self.upload.exists())
        self.copy()
        self.verify(None)
        (self.app / NAME).write_text("{}")
        with self.assertRaises(ValueError):
            self.verify(None)

    def test_real_partition_keeps_logical_names_and_exact_upload_receipt(self):
        self.add("alias.png", image())
        glb = self.add("model.glb", model())
        original = (self.scene / "assets.json").read_bytes()
        receipt = self.stage(packs=[{"id": "chapter2", "assets": ["level/map.PNG", "alias.png"]},
                                    {"id": "boss", "assets": ["model.glb"]}])
        self.assertEqual((self.scene / "assets.json").read_bytes(), original)
        self.assertEqual({p.name for p in self.scene.glob("asset-*.data")}, {self.local})
        self.assertEqual({p.name for p in self.upload.iterdir()}, {self.remote, glb, NAME})
        manifest = (self.scene / NAME).read_bytes()
        self.assertEqual(manifest, (self.upload / NAME).read_bytes())
        self.assertEqual(json.loads(manifest), {
            "schemaVersion": 1, "baseURL": BASE, "budgetBytes": MIB,
            "resources": {item: {"pack": pack, "bytes": len(blob), "sha256": hashlib.sha256(blob).hexdigest()}
                          for item, pack, blob in [(self.remote, "chapter2", image()), (glb, "boss", model())]}})
        self.assertEqual(receipt, {"directory": "asset-packs", "manifestSha256": hashlib.sha256(manifest).hexdigest(),
                                   "packCount": 2, "resourceCount": 2, "bytes": len(image()) + len(model())})
        self.copy()
        self.verify(receipt)
        for key, value in [("directory", "other"), ("resourceCount", 1), ("bytes", 0), ("packCount", 1)]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.verify({**receipt, key: value})
        for directory in [self.scene, self.app]:
            (directory / "assets.json").write_text("{}")
        with self.assertRaises(ValueError):
            self.verify(receipt)
        for directory in [self.scene, self.app]:
            (directory / "assets.json").write_bytes(original)
        for target in [self.upload / NAME, self.app / NAME, self.scene / NAME, self.upload / glb]:
            data = target.read_bytes()
            target.write_bytes(bytes([data[0] ^ 1]) + data[1:])
            with self.subTest(target=target), self.assertRaises(ValueError):
                self.verify(receipt)
            target.write_bytes(data)
        for target in [self.upload / "extra", self.app / glb, self.scene / glb]:
            target.write_bytes(model())
            with self.subTest(target=target), self.assertRaises(ValueError):
                self.verify(receipt)
            target.unlink()
        (self.upload / glb).unlink()
        (self.upload / glb).symlink_to(self.scene / self.local)
        with self.assertRaises(ValueError):
            self.verify(receipt)

    def test_configuration_is_closed_and_input_cannot_select_script_or_partial_alias(self):
        for url in ("http://cdn.example", "HTTPS://cdn.example", BASE + "/", BASE + "?",
                    BASE + "#", BASE + "/.", BASE + "/..", BASE + "/%2f", BASE + "//path",
                    "https://u@cdn.example", "https://127.0.0.1/x", "https://localhost",
                    "https://bad-.example", "https://cdn.example:443", "https://cdn.中文",
                    "https://a\\@cdn.example", BASE + "\n", BASE + "x" * 2048):
            with self.subTest(url=url), self.assertRaises(ValueError):
                self.stage(baseURL=url)
        group = self.config["packs"][0]
        for change in [{"schemaVersion": True}, {"budgetBytes": True}, {"budgetBytes": MIB - 1},
                       {"budgetBytes": 1024 * MIB + 1}, {"budgetBytes": float(MIB)}, {"other": {}},
                       {"packs": []}, {"packs": [group] * 65}, {"packs": [group, group]},
                       {"packs": [{**group, "code": "main.js"}]}, {"packs": [{**group, "id": "a" * 41}]},
                       {"packs": [{**group, "id": "BAD"}]}, {"packs": [{**group, "assets": []}]}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.stage(**change)
        self.plan.write_text(json.dumps(self.config))
        duplicate = self.plan.read_bytes().replace(b'"schemaVersion": 1', b'"schemaVersion":1,"schemaVersion":1')
        for data in (duplicate, b" " * (MIB + 1), b"null"):
            self.plan.write_bytes(data)
            with self.assertRaises(ValueError):
                stage_extensions(self.project, self.scene)
        self.add("main.js", b"export {}")
        self.add("alias.png", image())
        for name in ("../level/map.PNG", "missing.png", "level/map.png", "main.js", "level/map.PNG"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.stage(packs=[{**group, "assets": [name]}])
        with self.assertRaises(ValueError):
            self.stage(packs=[group, {"id": "boss", "assets": ["alias.png", "main.js"]}])
        self.assertTrue((self.scene / self.remote).is_file())
        self.assertFalse(self.upload.exists())

    def test_alias_limits_and_cache_budget_are_measured_per_physical_resource(self):
        names = [f"chapter/{i}.png" for i in range(4095)] + ["level/map.PNG"]
        for name in names:
            self.assets[name] = self.assets["level/map.PNG"]
        (self.scene / "assets.json").write_text(json.dumps(self.assets))
        with self.assertRaises(ValueError):
            self.stage(packs=[{"id": "part1", "assets": names[:-1]}, {"id": "part2", "assets": names[-1:]}])
        with self.assertRaises(ValueError):
            self.stage(packs=[{"id": "part1", "assets": names + ["extra.png"]}])
        with self.assertRaises(ValueError):
            self.stage(packs=[{"id": "part1", "assets": names + [names[0]]}])
        self.assertEqual(self.stage(packs=[{"id": "a" * 40, "assets": names}])["resourceCount"], 1)

    def test_pack_cannot_consume_a_mutable_alias(self):
        source = self.scene / self.remote
        actual = self.root / "other.png"
        source.rename(actual)
        source.symlink_to(actual)
        with self.assertRaises(ValueError):
            self.stage()
        source.unlink()
        os.link(actual, source)
        with self.assertRaises(ValueError):
            self.stage()

    def test_no_empty_local_set_and_no_unverified_media(self):
        malformed_header = bytearray(image())
        malformed_header[17] ^= 1
        fake_pcm = b"fmt \x10\0\0\0" + bytes(16) + b"data\x04\0\0\0abcd"
        for index, (suffix, data) in enumerate([
            ("png", malformed_header), ("png", b"console.log(1)"), ("png", image() + b"extra"), ("jpg", b"\xff\xd8\xffbad\xff\xd9"),
            ("png", image()[:33] + b"-- not an image --" * 2 + image()[-12:]),
            ("wav", b"RIFF" + struct.pack("<I", len(fake_pcm) + 4) + b"WAVE" + fake_pcm),
            ("wav", b"RIFF" + struct.pack("<I", 36) + b"WAVE" + b"z" * 32),
            ("jpeg", image()), ("wav", b"RIFF\x04\0\0\0WAVE"), ("glb", b"glTF"),
            ("glb", model(images=[{"uri": "https://cdn.example.org/other"}])),
            ("glb", model(buffers=[{"byteLength": 5}])), ("glb", model() + b"extra"), ("wav", b"0" * (MIB + 1))
        ]):
            name = f"bad{index}.{suffix}"
            self.add(name, data)
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.stage(packs=[{"id": "extra", "assets": [name]}])
            self.assertFalse(self.upload.exists())
        (self.scene / self.remote).write_bytes(b"x" * len(image()))
        with self.assertRaises(ValueError):
            self.stage()
        (self.scene / self.remote).write_bytes(image())
        (self.scene / "assets.json").write_text(json.dumps({"level/map.PNG": self.assets["level/map.PNG"]}))
        with self.assertRaises(ValueError):
            self.stage()

    def test_valid_unpacked_pcm_respects_the_inclusive_per_blob_budget(self):
        source = self.root / "pcm.wav"
        for size in (MIB + 2, MIB):
            with wave.open(str(source), "wb") as stream:
                stream.setparams((1, 2, 44100, 0, "NONE", "not compressed"))
                stream.writeframes(bytes(size - 44))
            self.add(f"{size}.wav", source.read_bytes())
        with self.assertRaisesRegex(ValueError, "budget"):
            self.stage(packs=[{"id": "music", "assets": [f"{MIB + 2}.wav"]}])
        receipt = self.stage(packs=[{"id": "music", "assets": [f"{MIB}.wav", "level/map.PNG"]}])
        self.assertEqual(receipt["bytes"], MIB + len(image()))
        self.copy()
        self.verify(receipt)

    def test_real_ios_media_staging_measures_stored_audio(self):
        source = self.root / "sample.wav"
        with wave.open(str(source), "wb") as stream:
            stream.setparams((1, 2, 44100, 0, "NONE", "not compressed"))
            stream.writeframes(bytes(88200))
        script = """
          import {stageIosAssets} from './prepare-media.mjs';
          const [target, file, local] = process.argv.slice(1);
          await stageIosAssets(target, [{name:'intro.bin',source:local},{name:'music/level2.wav',source:file}]);
        """
        local = self.root / "intro.bin"
        local.write_bytes(b"local")
        shutil.rmtree(self.scene)
        self.scene.mkdir()
        subprocess.run(["node", "--input-type=module", "-e", script, self.scene, source, local], cwd=IOS, check=True)
        item = json.loads((self.scene / "assets.json").read_bytes())["music/level2.wav"]
        receipt = self.stage(packs=[{"id": "chapter2", "assets": ["music/level2.wav"]}])
        stored = (self.upload / item["resource"]).read_bytes()
        self.assertEqual(receipt["bytes"], item.get("storedBytes", item["bytes"]))
        self.assertEqual(hashlib.sha256(stored).hexdigest(), item.get("storedSha256", item["sha256"]))
        self.copy()
        self.verify(receipt)

    @unittest.skipUnless(sys.platform == "darwin", "requires macOS image tools")
    def test_both_jpeg_suffixes(self):
        source = self.root / "test.png"
        source.write_bytes(image())
        destination = self.root / "image.jpg"
        subprocess.run(["/usr/bin/sips", "-s", "format", "jpeg", source, "--out", destination],
                       stdout=subprocess.DEVNULL, check=True)
        for name in ["a.jpg", "b.jpeg"]:
            self.add(name, destination.read_bytes())
        self.assertEqual(self.stage(packs=[{"id": "images", "assets": ["a.jpg", "b.jpeg"]}])["resourceCount"], 1)
