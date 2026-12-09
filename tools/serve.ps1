# Minimal static file server for local development (no Node/Python required).
# Usage: powershell -ExecutionPolicy Bypass -File .\tools\serve.ps1 [-Port 8080]

param(
    [int]$Port = 8080,
    [string]$Root = ""
)

$ErrorActionPreference = "Stop"

if (-not $Root) {
    $Root = Split-Path -Parent $PSScriptRoot
}
$Root = [System.IO.Path]::GetFullPath($Root)
$RootWithSeparator = $Root.TrimEnd('\') + '\'

$mime = @{
    ".html"    = "text/html; charset=utf-8"
    ".css"     = "text/css; charset=utf-8"
    ".js"      = "text/javascript; charset=utf-8"
    ".mjs"     = "text/javascript; charset=utf-8"
    ".json"    = "application/json; charset=utf-8"
    ".geojson" = "application/geo+json; charset=utf-8"
    ".svg"     = "image/svg+xml"
    ".png"     = "image/png"
    ".jpg"     = "image/jpeg"
    ".jpeg"    = "image/jpeg"
    ".webp"    = "image/webp"
    ".ico"     = "image/x-icon"
    ".woff2"   = "font/woff2"
    ".txt"     = "text/plain; charset=utf-8"
    ".md"      = "text/markdown; charset=utf-8"
}

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
try {
    $listener.Start()
} catch {
    Write-Host "Cannot start server on port $Port. Is it already in use?"
    exit 1
}

Write-Host ""
Write-Host "  IRON ATLAS dev server"
Write-Host "  http://localhost:$Port/"
Write-Host "  Root: $Root"
Write-Host "  Press Ctrl+C to stop."
Write-Host ""

while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
        $stream = $client.GetStream()
        $stream.ReadTimeout = 5000
        $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)

        $requestLine = $reader.ReadLine()
        if ([string]::IsNullOrWhiteSpace($requestLine)) { continue }

        while ($true) {
            $line = $reader.ReadLine()
            if ($null -eq $line -or $line -eq "") { break }
        }

        $parts = $requestLine.Split(' ')
        $method = $parts[0]
        $rawPath = $parts[1]
        $pathOnly = ($rawPath -split '\?')[0]
        $pathOnly = [System.Uri]::UnescapeDataString($pathOnly)

        if ($pathOnly -eq "/") { $pathOnly = "/index.html" }

        $relative = $pathOnly.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
        $fullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $relative))

        $status = "200 OK"
        $contentType = "application/octet-stream"
        $body = $null

        if (-not $fullPath.StartsWith($RootWithSeparator, [System.StringComparison]::OrdinalIgnoreCase)) {
            $status = "403 Forbidden"
        } elseif (Test-Path -LiteralPath $fullPath -PathType Leaf) {
            $body = [System.IO.File]::ReadAllBytes($fullPath)
            $extension = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
            if ($mime.ContainsKey($extension)) {
                $contentType = $mime[$extension]
            }
        } else {
            $status = "404 Not Found"
        }

        $header = "HTTP/1.1 $status`r`nContent-Type: $contentType`r`nCache-Control: no-store`r`nConnection: close`r`n"
        if ($null -ne $body) {
            $header += "Content-Length: $($body.Length)`r`n"
        } else {
            $header += "Content-Length: 0`r`n"
        }
        $header += "`r`n"

        $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
        $stream.Write($headerBytes, 0, $headerBytes.Length)
        if ($null -ne $body -and $method -ne "HEAD") {
            $stream.Write($body, 0, $body.Length)
        }
        $stream.Flush()
    } catch {
        # Broken pipe / timeout - just close the connection.
    } finally {
        $client.Close()
    }
}
