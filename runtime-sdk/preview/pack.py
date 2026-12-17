# SPDX-License-Identifier: Apache-2.0
"""Package redistributable RSDK source kits from one immutable Git commit."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
VERSION = "1.0.10"
README = f"""# Egret Runtime SDK build toolkit {VERSION}

[Build and run the shared game](knowledge-base/en/docs/rsdk-developer-preview.md) · [构建并运行共用示例](knowledge-base/Cns/docs/rsdk-developer-preview.md)
""".encode("utf-8")


def git(*args, data=None):
    return subprocess.run(["git", *args], cwd=ROOT, input=data, stdout=subprocess.PIPE, check=True).stdout


def verify_producer(commit):
    # A branch's VERSION, generated README and selection policy must not label another revision.
    for name in ("runtime-sdk/preview/pack.py", "runtime-sdk/preview/sources.mjs", "tools/lib/file-identity.mjs"):
        local = ROOT / name
        recorded = subprocess.run(["git", "cat-file", "blob", f"{commit}:{name}"], cwd=ROOT, capture_output=True)
        if (recorded.returncode or local.resolve() != local or not local.is_file()
                or local.read_bytes() != recorded.stdout):
            raise SystemExit(f"Producer differs: {name}. Run the packer from a clean checkout of {commit}.")


def blobs_for(inventory):
    """Read only the admitted blobs, including unmodified upstream notices."""
    ids = sorted({entry["oid"] for files in inventory.values() for entry in files})
    output = io.BytesIO(git("cat-file", "--batch", data=("\n".join(ids) + "\n").encode("ascii")))
    blobs = {}
    for oid in ids:
        found, kind, length = output.readline().split()
        if found.decode("ascii") != oid or kind != b"blob":
            raise ValueError(f"Git refused kit input {oid}")
        raw = output.read(int(length))
        if len(raw) != int(length) or output.read(1) != b"\n":
            raise ValueError(f"Truncated Git blob {oid}")
        blobs[oid] = raw
    return blobs


def write_zip(output, target, files, blobs, commit):
    payload = {item["path"]: (int(item["mode"], 8), blobs[item["oid"]]) for item in files}
    payload["README.md"] = (0o100644, README)
    members = [{"path": name, "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
               for name, (_, raw) in sorted(payload.items())]
    content = "".join(f"{item['sha256']}  {item['path']}\n" for item in members).encode("utf-8")
    # Pin the engine at the selected Git revision without shipping any vendor payload.
    engine = json.loads(git("cat-file", "blob", f"{commit}:Wing/vendor/studio-engine.json"))["version"]
    manifest = {"schemaVersion": 1, "version": VERSION, "platform": target, "engineVersion": engine,
                "sourceCommit": commit, "contentSha256": hashlib.sha256(content).hexdigest(), "files": members}
    payload["kit.json"] = (0o100644, (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    filename = f"egret-rsdk-{target}-{VERSION}.zip"
    # STORE keeps these small source archives byte-identical across host zlib versions.
    with zipfile.ZipFile(output / filename, "x", compression=zipfile.ZIP_STORED) as archive:
        for name, (mode, raw) in sorted(payload.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = mode << 16
            archive.writestr(info, raw)
    sha = hashlib.sha256((output / filename).read_bytes()).hexdigest()
    return f"{sha}  {filename}\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path, help="new output directory")
    parser.add_argument("--revision", default="HEAD", help="commit containing the SDK toolkit sources")
    args = parser.parse_args()
    target = args.out.absolute()
    if target.exists() or target.is_symlink():
        parser.error("Use a new output directory.")
    commit = git("rev-parse", "--verify", "--end-of-options", args.revision + "^{commit}").decode("ascii").strip()
    verify_producer(commit)
    inventory = json.loads(subprocess.check_output(["node", str(HERE / "sources.mjs"), commit], cwd=ROOT))
    blobs = blobs_for(inventory)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as stage:
        output = Path(stage) / "kits"
        output.mkdir()
        sums = "".join(write_zip(output, platform, files, blobs, commit) for platform, files in sorted(inventory.items()))
        (output / "SHA256SUMS").write_bytes(sums.encode("ascii"))
        output.rename(target)
    print(f"RSDK {VERSION} source commit {commit}\n{sums}", end="")


if __name__ == "__main__":
    main()
