param([string]$OutputPath = (Join-Path $PSScriptRoot 'Listok.exe'))

$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework/v4.0.30319/csc.exe'
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw 'The Windows .NET Framework C# compiler was not found.'
}

$destination = [IO.Path]::GetFullPath($OutputPath)
$outputFolder = [IO.Path]::GetDirectoryName($destination)
[IO.Directory]::CreateDirectory($outputFolder) | Out-Null
$icon = Join-Path $outputFolder ('listok-' + [Guid]::NewGuid().ToString('N') + '.ico')
$png = [IO.File]::ReadAllBytes((Join-Path (Split-Path $PSScriptRoot -Parent) 'listok-favicon.png'))

try {
    $stream = [IO.File]::Create($icon)
    $writer = [IO.BinaryWriter]::new($stream)
    try {
        $writer.Write([UInt16]0)
        $writer.Write([UInt16]1)
        $writer.Write([UInt16]1)
        $writer.Write([Byte]32)
        $writer.Write([Byte]32)
        $writer.Write([UInt16]0)
        $writer.Write([UInt16]1)
        $writer.Write([UInt16]32)
        $writer.Write([UInt32]$png.Length)
        $writer.Write([UInt32]22)
        $writer.Write([byte[]]$png)
    } finally {
        $writer.Dispose()
    }

    $source = Join-Path $PSScriptRoot 'ListokLauncher.cs'
    $manifest = Join-Path $PSScriptRoot 'app.manifest'
    & $compiler /nologo /target:winexe /platform:anycpu /optimize+ /codepage:65001 /reference:System.Windows.Forms.dll "/win32icon:$icon" "/win32manifest:$manifest" "/out:$destination" $source
    if ($LASTEXITCODE -ne 0) { throw 'Listok launcher compilation failed.' }
    Get-Item -LiteralPath $destination
} finally {
    if (Test-Path -LiteralPath $icon) { Remove-Item -LiteralPath $icon }
}
