# Generates build/icon.ico and assets/icon.ico without external tools.
# Design: dark rounded square, gold diamond monogram.

Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$buildDir = Join-Path $projectRoot "build"
$assetsDir = Join-Path $projectRoot "assets"
New-Item -ItemType Directory -Force -Path $buildDir, $assetsDir | Out-Null

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$pngBlobs = New-Object System.Collections.Generic.List[byte[]]

foreach ($size in $sizes) {
    $bitmap = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.Clear([System.Drawing.Color]::Transparent)

    $radius = [Math]::Max(2, [int]($size * 0.22))
    $diameter = $radius * 2
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $path.AddArc(0, 0, $diameter, $diameter, 180, 90)
    $path.AddArc($size - $diameter, 0, $diameter, $diameter, 270, 90)
    $path.AddArc($size - $diameter, $size - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc(0, $size - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()

    $background = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 10, 22, 36))
    $graphics.FillPath($background, $path)

    $borderWidth = [Math]::Max(1.0, $size * 0.018)
    $borderPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(110, 255, 209, 102), $borderWidth)
    $graphics.DrawPath($borderPen, $path)

    $center = $size / 2.0
    $diamondRadius = $size * 0.27
    $diamond = @(
        [System.Drawing.PointF]::new($center, $center - $diamondRadius),
        [System.Drawing.PointF]::new($center + $diamondRadius, $center),
        [System.Drawing.PointF]::new($center, $center + $diamondRadius),
        [System.Drawing.PointF]::new($center - $diamondRadius, $center)
    )

    $glow = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(42, 255, 209, 102))
    $graphics.FillPolygon($glow, $diamond)

    $diamondPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 255, 209, 102), [Math]::Max(1.2, $size * 0.05))
    $diamondPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Miter
    $graphics.DrawPolygon($diamondPen, $diamond)

    if ($size -ge 32) {
        $dotRadius = [Math]::Max(1.0, $size * 0.035)
        $dotBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 209, 102))
        $graphics.FillEllipse($dotBrush, $center - $dotRadius, $center - $dotRadius, $dotRadius * 2, $dotRadius * 2)
        $dotBrush.Dispose()
    }

    $stream = [System.IO.MemoryStream]::new()
    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngBlobs.Add($stream.ToArray())

    $stream.Dispose()
    $background.Dispose()
    $borderPen.Dispose()
    $glow.Dispose()
    $diamondPen.Dispose()
    $graphics.Dispose()
    $bitmap.Dispose()
    $path.Dispose()
}

$iconPath = Join-Path $buildDir "icon.ico"
$file = [System.IO.File]::Create($iconPath)
$writer = [System.IO.BinaryWriter]::new($file)

$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$sizes.Count)

$offset = 6 + (16 * $sizes.Count)
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $size = $sizes[$i]
    $dimension = if ($size -ge 256) { 0 } else { $size }
    $writer.Write([byte]$dimension)
    $writer.Write([byte]$dimension)
    $writer.Write([byte]0)
    $writer.Write([byte]0)
    $writer.Write([UInt16]1)
    $writer.Write([UInt16]32)
    $writer.Write([UInt32]$pngBlobs[$i].Length)
    $writer.Write([UInt32]$offset)
    $offset += $pngBlobs[$i].Length
}

foreach ($blob in $pngBlobs) {
    $writer.Write($blob)
}

$writer.Close()
$file.Close()

Copy-Item -LiteralPath $iconPath -Destination (Join-Path $assetsDir "icon.ico") -Force
Write-Host "Icon written: $iconPath"
