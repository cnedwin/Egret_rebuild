#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail
if [[ $# -ne 4 ]]; then
  echo 'Usage: APPLE_TEAM_ID=<owned-team> bash runtime-sdk/ios/package-device.sh /absolute/project.xcodeproj /absolute/archive.xcarchive /absolute/export-dir /absolute/export-options.plist' >&2
  exit 2
fi
project=$1
archive=$2
export_path=$3
options=$4
if [[ $project != /* || $archive != /* || $export_path != /* || $options != /* ||
      ! -d $project || ! -f $options || -e $archive || -e $export_path ||
      -z ${APPLE_TEAM_ID:-} ]]; then
  echo 'Use a generated Xcode project, new absolute output paths, an existing export options plist and your own Apple team.' >&2
  exit 2
fi
extra=()
if [[ ${EGRET_ALLOW_PROVISIONING_UPDATES:-0} == 1 ]]; then
  extra=(-allowProvisioningUpdates)
fi
xcodebuild archive -project "$project" -scheme EgretPlayer -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" DEVELOPMENT_TEAM="$APPLE_TEAM_ID" "${extra[@]}"
xcodebuild -exportArchive -archivePath "$archive" -exportOptionsPlist "$options" -exportPath "$export_path" "${extra[@]}"
shopt -s nullglob
packages=("$export_path"/*.ipa)
if [[ ${#packages[@]} -eq 0 ]]; then
  echo 'Xcode did not export an IPA.' >&2; exit 1
fi
(cd "$export_path" && shasum -a 256 -- *.ipa > SHA256SUMS.txt)
