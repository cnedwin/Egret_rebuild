param(
    [string]$OutDir = $PSScriptRoot
)

# Generates independent glyph outlines from installed Windows fonts. No font
# files are read into, copied to, or required by the deliverable SVG or JSON.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing.Common

$culture = [Globalization.CultureInfo]::InvariantCulture
$utf8 = [Text.UTF8Encoding]::new($false)
$wordColour = '#0B1112'
$versionColour = '#007F82'
$em = [single]1000
$format = [Drawing.StringFormat]::GenericTypographic
$enFamily = [Drawing.FontFamily]::new('Bahnschrift')
$zhFamily = [Drawing.FontFamily]::new('Microsoft YaHei')
$versionFamily = [Drawing.FontFamily]::new('Segoe UI Semibold')
$style = [Drawing.FontStyle]::Regular
if (!$enFamily.IsStyleAvailable($style) -or !$zhFamily.IsStyleAvailable($style) -or !$versionFamily.IsStyleAvailable($style)) {
    throw 'The required installed font face is not available.'
}

function Read-Glyph([string]$Character, [Drawing.FontFamily]$Family) {
    $path = [Drawing.Drawing2D.GraphicsPath]::new([Drawing.Drawing2D.FillMode]::Winding)
    try {
        $path.AddString($Character, $Family, [int]$style, $em, [Drawing.PointF]::new(0, 0), $format)
        if ($path.PointCount -lt 3) { throw "Empty outline: $Character" }
        $bounds = $path.GetBounds()
        return [pscustomobject]@{
            character = $Character
            points = $path.PathPoints
            types = $path.PathTypes
            bounds = $bounds
        }
    } finally { $path.Dispose() }
}

function Number([double]$Value) {
    if ([Math]::Abs($Value) -lt 0.0005) { $Value = 0 }
    return $Value.ToString('0.###', $culture)
}

function Outline-D($Glyph, [double]$ScaleX, [double]$ScaleY, [double]$Left, [double]$Top) {
    $commands = [Collections.Generic.List[string]]::new()
    $pts = $Glyph.points
    $types = $Glyph.types
    function XY([int]$Index) {
        $p = $pts[$Index]
        return "$(Number (($p.X * $ScaleX) + $Left)) $(Number (($p.Y * $ScaleY) + $Top))"
    }
    $i = 0
    while ($i -lt $pts.Length) {
        $kind = $types[$i] -band 7
        switch ($kind) {
            0 { $commands.Add("M $(XY $i)") }
            1 { $commands.Add("L $(XY $i)") }
            3 {
                if ($i + 2 -ge $pts.Length -or ($types[$i + 1] -band 7) -ne 3 -or ($types[$i + 2] -band 7) -ne 3) {
                    throw 'Incomplete cubic outline.'
                }
                $commands.Add("C $(XY $i) $(XY ($i + 1)) $(XY ($i + 2))")
                $i += 2
            }
            default { throw "Unknown GraphicsPath type $kind" }
        }
        if (($types[$i] -band 128) -ne 0) { $commands.Add('Z') }
        $i++
    }
    return $commands -join ' '
}

function Rounded([double]$Value) { return [Math]::Round($Value, 3) }

function Place-Glyph($Glyph, [double]$ScaleX, [double]$ScaleY, [double]$X,
    [double]$BaseY, [double]$ReferenceY, [string]$Role, [string]$Id) {
    $b = $Glyph.bounds
    $left = $X - $b.X * $ScaleX
    $top = $BaseY - $ReferenceY * $ScaleY
    return [ordered]@{
        id = $Id
        glyph = $Glyph.character
        role = $Role
        d = Outline-D $Glyph $ScaleX $ScaleY $left $top
        fillRule = 'nonzero'
        fill = if ($Role -eq 'version') { $versionColour } else { $wordColour }
        bounds = [ordered]@{
            x = Rounded $X
            y = Rounded (($b.Y - $ReferenceY) * $ScaleY + $BaseY)
            width = Rounded ($b.Width * $ScaleX)
            height = Rounded ($b.Height * $ScaleY)
        }
    }
}

$english = @('E','G','R','E','T','E','N','G','I','N','E' | ForEach-Object { Read-Glyph $_ $enFamily })
$chinese = @('白','鹭','引','擎' | ForEach-Object { Read-Glyph $_ $zhFamily })
$seven = Read-Glyph '7' $versionFamily

function Assemble-Word($Glyphs, [string]$Language, [bool]$WithVersion) {
    # Use one vertical reference for each complete word. This preserves native
    # cap overshoot/baseline, rather than stretching different letters to fit.
    $minY = ($Glyphs | ForEach-Object { $_.bounds.Y } | Measure-Object -Minimum).Minimum
    $maxY = ($Glyphs | ForEach-Object { $_.bounds.Bottom } | Measure-Object -Maximum).Maximum
    $cap = if ($WithVersion) { if ($Language -eq 'en') { 82.0 } else { 84.0 } } else { 100.0 }
    $scaleY = $cap / ($maxY - $minY)
    $scaleX = $scaleY * $(if ($Language -eq 'en') { 1.28 } else { 1.0 })
    $baseY = (100 - $cap) / 2
    $paths = [Collections.Generic.List[object]]::new()
    $x = 0.0
    for ($i = 0; $i -lt $Glyphs.Count; $i++) {
        $g = $Glyphs[$i]
        $id = "$Language-glyph-$($i + 1)"
        $paths.Add((Place-Glyph $g $scaleX $scaleY $x $baseY $minY 'word' $id))
        $x += $g.bounds.Width * $scaleX
        if ($i -eq $Glyphs.Count - 1) { continue }
        if ($Language -eq 'en') {
            $gap = 0.335
            if ($i -eq 4) { $gap = 0.95 } # Between EGRET and ENGINE.
            elseif ($g.character -eq 'I' -or $Glyphs[$i + 1].character -eq 'I') { $gap = 0.29 }
            elseif ($Glyphs[$i + 1].character -eq 'T') { $gap = 0.30 }
            $x += $cap * $gap
        } else { $x += $cap * 0.15 }
    }
    if ($WithVersion) {
        $x += $(if ($Language -eq 'en') { 67.0 } else { 31.0 })
        $vScale = 100 / $seven.bounds.Height
        $vScaleX = $vScale * 1.19
        $paths.Add((Place-Glyph $seven $vScaleX $vScale $x 0 $seven.bounds.Y 'version' "$Language-version-7"))
        $x += $seven.bounds.Width * $vScaleX
    }
    $label = if ($Language -eq 'en') { 'EGRET ENGINE' } else { '白鹭引擎' }
    if ($WithVersion) { $label += ' 7' }
    return [ordered]@{ label = $label; width = Rounded $x; height = 100; paths = $paths.ToArray() }
}

$en = Assemble-Word $english 'en' $true
$zh = Assemble-Word $chinese 'zh' $true
$enWord = Assemble-Word $english 'en' $false
$zhWord = Assemble-Word $chinese 'zh' $false
$sevenScale = 100 / $seven.bounds.Height
$version = [ordered]@{
    label = '7'
    width = Rounded ($seven.bounds.Width * $sevenScale * 1.19)
    height = 100
    paths = @((Place-Glyph $seven ($sevenScale * 1.19) $sevenScale 0 0 $seven.bounds.Y 'version' 'version-7'))
}
$outlines = [ordered]@{
    schemaVersion = 1
    coordinateSystem = 'SVG user units, x right/y down. Each artwork has height 100; every glyph d is an absolute, pre-positioned path (M, L, C, Z), with no transform or installed font dependency. Use nonzero fill (the installed variable-font contours can overlap). Width is the complete visual extent.'
    colors = [ordered]@{ word = $wordColour; version = $versionColour }
    fontSources = [ordered]@{
        en = [ordered]@{ requestedFamily = 'Bahnschrift'; resolvedFamily = $enFamily.Name; style = 'Regular, optically widened'; installedFile = 'bahnschrift.ttf'; horizontalScale = 1.28 }
        zh = [ordered]@{ requestedFamily = 'Microsoft YaHei'; resolvedFamily = $zhFamily.Name; style = 'Regular (medium visual weight)'; installedFile = 'msyh.ttc'; horizontalScale = 1.0 }
        version = [ordered]@{ requestedFamily = 'Segoe UI Semibold'; resolvedFamily = $versionFamily.Name; style = 'Regular in the installed semibold face, clean slanted numeral'; installedFile = 'seguisb.ttf'; horizontalScale = 1.19 }
        extraction = 'Windows System.Drawing GraphicsPath.AddString, installed font outlines; no font file distributed.'
    }
    layout = [ordered]@{
        en = 'Wide geometric uppercase, optically adjusted letter spacing and distinct inter-word gap; the version numeral is slightly taller.'
        zh = 'Four upright Chinese glyphs use one shared vertical reference and moderate tracking; the independent numeral matches the English lockup.'
    }
    en = $en
    zh = $zh
    enWord = $enWord
    zhWord = $zhWord
    version = $version
}

$directory = [IO.Path]::GetFullPath($OutDir)
if (!(Test-Path -LiteralPath $directory -PathType Container)) { throw "Output directory must already exist: $directory" }
$json = $outlines | ConvertTo-Json -Depth 12
[IO.File]::WriteAllText((Join-Path $directory 'wordmark-outlines.json'), ($json -replace "`r`n", "`n") + "`n", $utf8)

# Independent SVG proof, using only the same serialized paths consumers receive.
$rows = @(
    [pscustomobject]@{ art = $en; x = 64; y = 58; label = 'English / primary' },
    [pscustomobject]@{ art = $enWord; x = 64; y = 224; label = 'English / word only' },
    [pscustomobject]@{ art = $zh; x = 64; y = 390; label = 'Chinese / primary' },
    [pscustomobject]@{ art = $zhWord; x = 650; y = 390; label = 'Chinese / word only' },
    [pscustomobject]@{ art = $version; x = 1205; y = 390; label = 'Version only' }
)
$svg = [Text.StringBuilder]::new()
[void]$svg.AppendLine('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1430 535" width="1430" height="535">')
[void]$svg.AppendLine('<title>Egret 7 wordmark outline proof</title>')
[void]$svg.AppendLine('<rect width="1430" height="535" fill="#FAFAF8"/>')
foreach ($row in $rows) {
    [void]$svg.AppendLine(('<text x="{0}" y="{1}" fill="#667174" font-family="Segoe UI, sans-serif" font-size="16">{2}</text>' -f $row.x, ($row.y - 17), $row.label))
    [void]$svg.AppendLine(('<g transform="translate({0} {1})">' -f $row.x, $row.y))
    foreach ($glyph in $row.art.paths) {
        [void]$svg.AppendLine(('<path id="proof-{0}-{1}-{2}" fill="{3}" fill-rule="{4}" d="{5}"/>' -f $row.x, $row.y, $glyph.id, $glyph.fill, $glyph.fillRule, $glyph.d))
    }
    [void]$svg.AppendLine('</g>')
}
[void]$svg.AppendLine('</svg>')
[IO.File]::WriteAllText((Join-Path $directory 'wordmark-preview.svg'), ($svg.ToString() -replace "`r`n", "`n"), $utf8)

# Raster proof reconstructs each complete serialized SVG path; it does not
# render live font text or substitute font glyphs for the delivered outlines.
function Decode-Outline([string]$D, [double]$X, [double]$Y) {
    $tokens = [regex]::Matches($D, '[MLCZ]|-?\d+(?:\.\d+)?') | ForEach-Object { $_.Value }
    $path = [Drawing.Drawing2D.GraphicsPath]::new([Drawing.Drawing2D.FillMode]::Winding)
    $last = [Drawing.PointF]::new(0, 0)
    function Next-Point {
        $p = [Drawing.PointF]::new([single]([double]::Parse($tokens[$script:pointIndex], $culture) + $X), [single]([double]::Parse($tokens[$script:pointIndex + 1], $culture) + $Y))
        $script:pointIndex += 2
        return $p
    }
    # Each contour starts explicitly, all cubic/line coordinates are absolute.
    $script:pointIndex = 0
    while ($script:pointIndex -lt $tokens.Count) {
        $command = $tokens[$script:pointIndex]
        $script:pointIndex++
        switch ($command) {
            'M' { $path.StartFigure(); $last = Next-Point }
            'L' { $p = Next-Point; $path.AddLine($last, $p); $last = $p }
            'C' {
                $p1 = Next-Point; $p2 = Next-Point; $p3 = Next-Point
                $path.AddBezier($last, $p1, $p2, $p3); $last = $p3
            }
            'Z' { $path.CloseFigure() }
            default { throw "Invalid proof path token: $command" }
        }
    }
    return $path
}

$bitmap = [Drawing.Bitmap]::new(1430, 535, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$caption = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Regular)
$captionBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#667174'))
try {
    $graphics.Clear([Drawing.ColorTranslator]::FromHtml('#FAFAF8'))
    $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    foreach ($row in $rows) {
        $graphics.DrawString($row.label, $caption, $captionBrush, [single]$row.x, [single]($row.y - 35))
        foreach ($glyph in $row.art.paths) {
            $path = Decode-Outline $glyph.d $row.x $row.y
            $brush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($glyph.fill))
            try { $graphics.FillPath($brush, $path) } finally { $brush.Dispose(); $path.Dispose() }
        }
    }
    $bitmap.Save((Join-Path $directory 'wordmark-preview.png'), [Drawing.Imaging.ImageFormat]::Png)
} finally {
    $captionBrush.Dispose(); $caption.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
    $format.Dispose(); $enFamily.Dispose(); $zhFamily.Dispose(); $versionFamily.Dispose()
}

Write-Output ([pscustomobject]@{
    enWidth = $en.width; zhWidth = $zh.width
    enWordWidth = $enWord.width; zhWordWidth = $zhWord.width
    versionWidth = $version.width; height = 100
    output = $directory
})
