#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Build from one prepared fixture in a private output directory. Reuse the
# Xcode project to catch stale resources and framework links after opt-out.
set -euo pipefail
if [[ $# != 2 || $1 != /* || $2 != /* || ! -f $2/scene.js ]]; then
  echo 'Usage: bash test-game-center-link.sh /absolute/private-output /absolute/prepared-scene' >&2
  exit 2
fi
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
scratch=$(mktemp -d "$1/game-center.XXXXXXXX")
scene="$scratch/scene"
app="$scratch/build/device/product/EgretPlayer.app"
project="$scratch/build/device/EgretIosPlayer.xcodeproj/project.pbxproj"
python3 -B - "$here" "$scratch" "$2" <<'PY'
import json, shutil, sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from ios_plugins import stage_extensions
scratch=Path(sys.argv[2]).resolve()
source=Path(sys.argv[3]).resolve()
if source==scratch or source in scratch.parents or (source/'ios-plugins.json').exists():
    raise ValueError("Use a separate, plugin-free prepared fixture")
scene=shutil.copytree(source,scratch/'scene')
settings=scratch/'project/native/ios'
settings.mkdir(parents=True)
data={"schemaVersion":1,"gameCenter":{"leaderboardIDs":["fixture.scores"],"achievementIDs":["fixture.first"]}}
(settings/'plugins.json').write_bytes((json.dumps(data)+'\n').encode())
stage_extensions(scratch/'project',scene)
PY
for mode in enabled disabled; do
  if [[ $mode == disabled ]]; then
    mv "$scene/Game.entitlements" "$scratch/"
    mv "$scene/ios-plugins.json" "$scratch/"
  fi
  bash "$here/build.sh" device "$scratch/build" "$scene"
  xcrun otool -L "$app/EgretPlayer" > "$scratch/$mode.libraries"
  test ! -e "$app/Game.entitlements"
  if [[ $mode == enabled ]]; then
    cmp "$scene/ios-plugins.json" "$app/ios-plugins.json"
    grep -Fq '/GameKit.framework/GameKit ' "$scratch/$mode.libraries"
    grep -Fq 'CODE_SIGN_ENTITLEMENTS =' "$project"
    grep -Fq 'EGRET_GAME_CENTER=1' "$project"
  else
    test ! -e "$app/ios-plugins.json"
    if grep -Fq '/GameKit.framework/' "$scratch/$mode.libraries" ||
       grep -Eq 'Game.entitlements|EGRET_GAME_CENTER=1|GameCenter.m' "$project"; then
      echo 'Game Center remained in an opted-out player.' >&2
      exit 1
    fi
  fi
done
echo 'Unsigned iOS device Game Center enable/disable build controls passed.'
