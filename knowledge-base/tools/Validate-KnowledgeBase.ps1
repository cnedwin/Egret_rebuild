# SPDX-License-Identifier: Apache-2.0
# Thin PowerShell wrapper delegating structural validation to the pure-Node entry.
param(
    [string]$Root = (Split-Path -Parent $PSScriptRoot),
    [switch]$CheckOnly,
    [string]$Node = 'node'
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$arguments = @((Join-Path $repository 'tools/validate-knowledge-base.mjs'), '--root', $Root)
if ($CheckOnly) { $arguments += '--check-only' }
& $Node @arguments
exit $LASTEXITCODE
