# SPDX-License-Identifier: Apache-2.0
"""Run the iOS sample on a temporary simulator and export its actual receipt."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time


def sim(*args, timeout=120):
    command = ["xcrun", "simctl", *args]
    started = time.monotonic()
    print(f"simctl {args[0]} (timeout {timeout}s)", file=sys.stderr, flush=True)
    try:
        result = subprocess.run(command, check=True, timeout=timeout, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if result.stderr:
            print(result.stderr, file=sys.stderr, flush=True)
        return result.stdout.strip()
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        for output in (error.stdout, error.stderr):
            if output:
                print(output.decode("utf-8", "replace") if isinstance(output, bytes) else output,
                      file=sys.stderr, flush=True)
        raise
    finally:
        print(f"simctl {args[0]} elapsed {time.monotonic()-started:.1f}s", file=sys.stderr, flush=True)


def choose_simulator(runtime_version=None, device_name=None):
    installed = json.loads(sim("list", "devices", "available", "--json"))["devices"]
    runtimes = json.loads(sim("list", "runtimes", "--json"))["runtimes"]
    ios = [r for r in runtimes if r.get("isAvailable") and ".iOS-" in r["identifier"]
           and (runtime_version is None or r["version"] == runtime_version)]
    ios.sort(key=lambda r: tuple(int(n) for n in r["version"].split(".")), reverse=True)
    # Preserve the default iPhone run. A tablet run must be selected explicitly.
    family = "iPad" if device_name and device_name.startswith("iPad") else "iPhone"
    for runtime in ios:
        for device in installed.get(runtime["identifier"], []):
            if (device.get("isAvailable") and family in device["name"] and device.get("deviceTypeIdentifier")
                    and (device_name is None or device["name"] == device_name)):
                return device["deviceTypeIdentifier"], runtime["identifier"]
    raise RuntimeError(f"No available iOS Simulator pair: runtime={runtime_version or 'any'}, device={device_name or 'any iPhone'}")


def wait_boot_ready(udid, evidence):
    # Boot status may complete before SpringBoard is live. Only poll this preflight;
    # each app installation and launch is still attempted once. The existing screen wait is unchanged.
    with evidence.open("w", encoding="utf-8") as report:
        # Slow runners can spend the entire first probe starting launchctl.
        # Give the next call time to finish, without skipping the live PID check.
        probe_timeout = 15
        for attempt in range(1, 7):
            report.write(f"attempt {attempt}\n")
            try:
                services = sim("spawn", udid, "launchctl", "list", timeout=probe_timeout)
                probe_timeout = 15
                report.write(services + "\n")
                for line in services.splitlines():
                    parts = line.split()
                    if (len(parts) >= 3 and parts[0].isdigit() and int(parts[0]) > 0
                            and parts[2].casefold() == "com.apple.springboard"):
                        print(f"SpringBoard ready (attempt {attempt})", flush=True)
                        return
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
                if isinstance(error, subprocess.TimeoutExpired):
                    probe_timeout = 45
                report.write(str(error) + "\n")
            report.flush()
            if attempt < 6:
                time.sleep(2)
    raise RuntimeError("SpringBoard did not become ready during bounded simulator preflight")


def require_native_editor(receipt):
    expected = {name: True for name in ("focused", "selection", "normalized", "single", "multiline", "marked",
                                        "committed", "stale", "canceled", "keypad", "digits", "retired")}
    expected["source"] = "controlled-uikit"
    if receipt.get("nativeEditor") != expected:
        raise RuntimeError(f"UIKit native editor receipt: {receipt.get('nativeEditor')}")


def wait_receipt(report, timeout=90):
    deadline = time.monotonic() + timeout
    while not report.is_file() and time.monotonic() < deadline:
        time.sleep(1)
    if not report.is_file():
        raise RuntimeError(f"The installed app produced no verification receipt within {timeout} seconds")
    return report.read_text(encoding="utf-8")


def verify_effects_board(udid, app, out):
    """Use saved panel selection on CI; each screenshot comes from the actual app surface."""
    bundle = "org.egret.runtime.ios.effects"
    sim("install", udid, str(app.resolve()))
    data = Path(sim("get_app_container", udid, bundle, "data"))
    key = hashlib.sha256(b"advanced-2d-panel").hexdigest() + ".save"
    save = data / "Library/Application Support/egret-project-saves-v1" / key
    oracle = Path(__file__).parent / "examples/advanced-2d/check-screen.mjs"
    out.mkdir()
    for panel in ("atlas", "mesh", "material", "effects", "png", "patch", "jpeg"):
        if panel != "atlas":
            save.parent.mkdir(exist_ok=True, parents=True)
            save.write_bytes(panel.encode("ascii"))
        sim("launch", udid, bundle)
        screen = out / (panel + ".png")
        deadline = time.monotonic() + 35
        while True:
            sim("io", udid, "screenshot", str(screen))
            check = subprocess.run(["node", str(oracle), panel, str(screen)], capture_output=True, text=True)
            if check.returncode == 0:
                print(check.stdout, flush=True)
                break
            if time.monotonic() >= deadline:
                raise RuntimeError(f"{panel} composited screen differed from its reference. {check.stderr}")
            time.sleep(0.5)
        sim("terminate", udid, bundle)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--app", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--id", default="org.egret.runtime.ios.sample")
    parser.add_argument("--world-app", type=Path, help="Also install the textured World3D reference on this same boot")
    parser.add_argument("--model-app", type=Path, help="Also install the chunked model reference on this same boot")
    parser.add_argument("--skin-app", type=Path, help="Verify the authored two-bone animation on this same boot")
    parser.add_argument("--duel-app", type=Path, help="Run the pinned streamed duel on this same boot")
    parser.add_argument("--effects-app", type=Path, help="Verify seven native 2D panels using actual simulator screenshots")
    parser.add_argument("--full-app", type=Path, help="Play into the second yard party in the full native game")
    parser.add_argument("--yard-app", type=Path, help="Run the original two-party yard transition on this same boot")
    parser.add_argument("--runtime-version", help="Exact available Simulator runtime version")
    parser.add_argument("--device-name", help="Exact available iPhone or iPad simulator model name")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=False)
    stage = "choose-simulator"
    device = runtime = udid = failure = None
    try:
        device, runtime = choose_simulator(args.runtime_version, args.device_name)
        print(f"Simulator runtime {runtime}; device type {device}", flush=True)
        stage = "create"
        udid = sim("create", "Egret Runtime Verification", device, runtime)
        stage = "boot"
        sim("boot", udid)
        stage = "bootstatus"
        print(sim("bootstatus", udid, "-b", timeout=360), flush=True)
        stage = "boot-readiness"
        wait_boot_ready(udid, args.out / "boot-launchd.txt")
        stage = "install"
        sim("install", udid, str(args.app.resolve()))
        stage = "installed-app-container"
        installed = Path(sim("get_app_container", udid, args.id, "app"))
        if not installed.is_absolute() or not installed.is_dir():
            raise RuntimeError("Installed simulator application container is missing")
        stage = "first-launch"
        sim("launch", udid, args.id, "--egret-verify", "--egret-editor-check")
        stage = "first-receipt"
        data = Path(sim("get_app_container", udid, args.id, "data"))
        report = data / "Documents" / "egret-ios-receipt.json"
        result = wait_receipt(report)
        shutil.copyfile(report, args.out / "receipt.json")
        print(result)
        require_native_editor(json.loads(result))
        if json.loads(result).get("status") == "passed":
            # The submitted drawable travels through Core Animation. Observe the composed display
            # after that transfer and retain the first screenshot that matches the game probes.
            stage = "screen-probes"
            deadline = time.monotonic() + 15
            verify = Path(__file__).with_name("check-receipt.mjs")
            while True:
                sim("io", udid, "screenshot", "--type=png", str(args.out / "screen.png"))
                check = subprocess.run(["node", str(verify), str(args.out / "receipt.json")],
                                       capture_output=True, text=True)
                if check.returncode == 0:
                    break
                if time.monotonic() >= deadline:
                    raise RuntimeError(check.stderr or "Simulator screenshot differs from the expected frame")
                time.sleep(0.5)
        if json.loads(result).get("status") in ("passed", "metal-unavailable"):
            # Keep the installed app and its data. Terminate and relaunch the same bundle
            # to distinguish a persistent save from a value stored in its JS realm.
            stage = "terminate"
            sim("terminate", udid, args.id)
            report.unlink()
            stage = "restart-launch"
            sim("launch", udid, args.id, "--egret-verify", "--egret-editor-check")
            stage = "restart-receipt"
            restarted = wait_receipt(report)
            print(restarted)
            require_native_editor(json.loads(restarted))
            shutil.copyfile(report, args.out / "restart-receipt.json")
        for app, profile, world_id in (
            (args.world_app, "world3d", "org.egret.runtime.ios.world"),
            (args.model_app, "model3d", "org.egret.runtime.ios.model"),
            (args.skin_app, "skin3d", "org.egret.runtime.ios.skin"),
        ):
            if not app:
                continue
            stage = profile + "-install"
            world_out = args.out / profile
            world_out.mkdir()
            sim("install", udid, str(app.resolve()))
            world_data = Path(sim("get_app_container", udid, world_id, "data"))
            world_report = world_data / "Documents" / "egret-ios-receipt.json"
            world_verify = Path(__file__).with_name("check-world-receipt.mjs")
            # Read the size from the independently staged bundle; the game's self-report is checked against it.
            extra = ["--model-manifest", str(app / "assets.json")] if profile == "model3d" else []
            if profile == "skin3d":
                extra = ["--skin-manifest", str(app / "assets.json")]
            for filename in ("receipt.json", "restart-receipt.json"):
                stage = profile + "-" + filename
                sim("launch", udid, world_id, "--egret-verify")
                payload = json.loads(wait_receipt(world_report))
                shutil.copyfile(world_report, world_out / filename)
                if payload.get("status") != "passed":
                    raise RuntimeError(f"World3D simulator receipt: {payload}")
                if profile == "skin3d":
                    prefix = "restart-" if filename.startswith("restart-") else ""
                    for pose in ("neutral.bgra", "bent.bgra"):
                        shutil.copyfile(world_report.parent / pose, world_out / (prefix + pose))
                if filename == "receipt.json":
                    stage = profile + "-screen-probes"
                    deadline = time.monotonic() + 15
                    while True:
                        sim("io", udid, "screenshot", "--type=png", str(world_out / "screen.png"))
                        check = subprocess.run(["node", str(world_verify), str(world_out / filename), *extra],
                                               capture_output=True, text=True)
                        if check.returncode == 0:
                            break
                        if time.monotonic() >= deadline:
                            raise RuntimeError(check.stderr or "Composited World3D screenshot differs")
                        time.sleep(0.5)
                    sim("terminate", udid, world_id)
                    world_report.unlink()
            subprocess.run(["node", str(world_verify), str(world_out / "receipt.json"),
                            str(world_out / "restart-receipt.json"), *extra], check=True)
        if args.duel_app:
            stage = "duel-install"
            bundle_id = "org.egret.runtime.ios.duel"
            out = args.out / "duel"
            out.mkdir()
            sim("install", udid, str(args.duel_app.resolve()))
            report = Path(sim("get_app_container", udid, bundle_id, "data")) / "Documents/egret-ios-receipt.json"
            verify = Path(__file__).with_name("check-duel-receipt.mjs")
            # Game assets stay on the runner. Only the measurements and pixel hashes are published.
            with tempfile.TemporaryDirectory() as tmp:
                screen = str(Path(tmp) / "screen.png")
                for filename in ("receipt.json", "restart-receipt.json"):
                    stage = "duel-" + filename
                    sim("launch", udid, bundle_id, "--egret-verify", "--egret-duel")
                    payload = json.loads(wait_receipt(report, timeout=240))
                    shutil.copyfile(report, out / filename)
                    if payload.get("status") != "passed":
                        raise RuntimeError(f"Streamed duel receipt: {payload}")
                    subprocess.run(["node", str(verify), str(out / filename)], check=True)
                    if filename == "receipt.json":
                        stage = "duel-composited-frame"
                        deadline = time.monotonic() + 15
                        while True:
                            sim("io", udid, "screenshot", "--type=png", screen)
                            check = subprocess.run(["node", str(verify), str(out / filename), "--screen", screen],
                                                   capture_output=True, text=True)
                            if not check.returncode:
                                break
                            if time.monotonic() >= deadline:
                                raise RuntimeError(check.stderr or "Composited duel frame differs")
                            time.sleep(0.5)
                        sim("terminate", udid, bundle_id)
                        report.unlink()
                subprocess.run(["node", str(verify), str(out / "receipt.json"), str(out / "restart-receipt.json")],
                               check=True)
        if args.yard_app:
            stage = "yard-install"
            bundle_id = "org.egret.runtime.ios.yard"
            out = args.out / "yard"
            out.mkdir()
            sim("install", udid, str(args.yard_app.resolve()))
            docs = Path(sim("get_app_container", udid, bundle_id, "data")) / "Documents"
            presented = docs / "yard-presented.json"
            report = docs / "egret-ios-receipt.json"
            verify = Path(__file__).with_name("check-yard-receipt.mjs")
            launch = sim("launch", udid, bundle_id, "--egret-verify", "--egret-yard")
            pid = int(launch.rsplit(":", 1)[1].strip())
            stage = "yard-second-party"
            deadline = time.monotonic() + 420
            while not (docs / "yard-ready-for-background").is_file():
                if report.is_file():
                    shutil.copyfile(report, out / "receipt.json")
                    raise RuntimeError("Yard stopped before presentation: " + report.read_text(encoding="utf-8"))
                if time.monotonic() >= deadline:
                    raise RuntimeError("Second-party gameplay timed out before lifecycle handoff")
                time.sleep(0.5)
            stage = "yard-system-background"
            sim("launch", udid, "com.apple.Preferences")
            wait_receipt(docs / "yard-entered-background", timeout=30)
            stage = "yard-system-foreground"
            resume = sim("launch", udid, bundle_id)
            if int(resume.rsplit(":", 1)[1].strip()) != pid:
                raise RuntimeError("The OS restarted the app instead of resuming its scene")
            deadline = time.monotonic() + 45
            while not presented.is_file():
                if report.is_file():
                    shutil.copyfile(report, out / "receipt.json")
                    raise RuntimeError("Yard failed to restore: " + report.read_text(encoding="utf-8"))
                if time.monotonic() >= deadline:
                    raise RuntimeError("Resumed app did not present the second party")
                time.sleep(0.5)
            stage = "yard-composited-shield"
            shutil.copyfile(presented, out / "presented.json")
            # Keep the shield pixel probe, never the game artwork, in public evidence.
            with tempfile.TemporaryDirectory() as tmp:
                screen = str(Path(tmp) / "screen.png")
                deadline = time.monotonic() + 20
                while True:
                    sim("io", udid, "screenshot", "--type=png", screen)
                    check = subprocess.run(["node", str(verify), str(presented), "--screen", screen],
                                           capture_output=True, text=True)
                    if check.returncode == 0:
                        break
                    if time.monotonic() >= deadline:
                        raise RuntimeError(check.stderr or "Composited shield differs from the rendered mesh")
                    time.sleep(0.5)
            (docs / "yard-screen-verified").write_text("verified\n", encoding="ascii")
            stage = "yard-hot-restart"
            wait_receipt(report, timeout=60)
            shutil.copyfile(report, out / "receipt.json")
            if json.loads(report.read_text(encoding="utf-8")).get("yard", {}).get("lifecycle", {}).get("pid") != pid:
                raise RuntimeError("Receipt came from a different process")
            subprocess.run(["node", str(verify), str(report)], check=True)
        if args.full_app:
            stage = "full-campaign-second-party"
            bundle_id = "org.egret.runtime.ios.campaign"
            sim("install", udid, str(args.full_app.resolve()))
            data = Path(sim("get_app_container", udid, bundle_id, "data"))
            key = hashlib.sha256(b"snow-temple-device-playtest").hexdigest()
            local = data / "Library/Application Support/egret-project-saves-v1" / (key + ".save")
            sim("launch", udid, bundle_id, "--egret-audio-meter")
            deadline = time.monotonic() + 240
            while time.monotonic() < deadline:
                if local.is_file():
                    record = json.loads(local.read_bytes())
                    if record.get("status") == "failed":
                        raise RuntimeError(record.get("error", "Full campaign failed"))
                    second = next((row for row in record["milestones"] if row["id"] == "tier1-party2"), None)
                    if second and second["party"] == 2 and second["heroHp"] > 0 and record["contacts"]["down"] > 0:
                        shutil.copyfile(local, args.out / "full-game-second-party.json")
                        break
                time.sleep(0.5)
            else:
                raise RuntimeError("Full game did not reach the second party")
            sim("terminate", udid, bundle_id)
        if args.effects_app:
            stage = "advanced-2d-screenshots"
            verify_effects_board(udid, args.effects_app, args.out / "advanced-2d")
    except Exception as error:
        failure = error
        diagnostic = {"stage": stage, "runtime": runtime, "deviceType": device, "udid": udid,
                      "developerDir": os.environ.get("DEVELOPER_DIR"), "error": str(error)}
        (args.out / "simulator-failure.json").write_text(json.dumps(diagnostic, indent=2) + "\n", encoding="utf-8")
        # Do not turn a timeout into a pass. Keep bounded OS service evidence before deleting the device.
        if udid:
            try:
                services = sim("spawn", udid, "launchctl", "list", timeout=15)
                (args.out / "failure-launchd.txt").write_text(services + "\n", encoding="utf-8")
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as diagnostic_error:
                print(f"Simulator diagnostic failed: {diagnostic_error}", file=sys.stderr)
        raise
    finally:
        if udid:
            try:
                sim("delete", udid)
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as cleanup_error:
                # Cleanup failure must not overwrite the stage and exception that caused the test to fail.
                if failure is None:
                    raise
                print(f"Simulator cleanup failed: {cleanup_error}", file=sys.stderr)


if __name__ == "__main__":
    main()
