$ErrorActionPreference = "Stop"

$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
$solution = Join-Path $root "SCUTScoreChecker.sln"
$project = Join-Path $root "src\SCUTScoreChecker\SCUTScoreChecker.csproj"
$publish = [System.IO.Path]::GetFullPath((Join-Path $root "dist\SCUTScoreChecker"))
$expectedPublish = [System.IO.Path]::GetFullPath((Join-Path $root "dist\SCUTScoreChecker"))

function Invoke-Dotnet([string[]]$Arguments) {
    & dotnet $Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "dotnet command failed: dotnet $($Arguments -join ' ')"
    }
}

if ($publish -ne $expectedPublish -or -not $publish.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Publish directory is outside the project root: $publish"
}

Invoke-Dotnet @("restore", $solution)
Invoke-Dotnet @("test", $solution, "-c", "Release", "-p:Platform=x64", "--no-restore")

if (Test-Path -LiteralPath $publish) {
    Remove-Item -LiteralPath $publish -Recurse -Force
}

Invoke-Dotnet @("publish", $project, "-c", "Release", "-p:Platform=x64", "--no-restore", "-o", $publish)
Get-ChildItem -LiteralPath $publish -Filter *.pdb -File | Remove-Item -Force

$duplicateRuntimes = Join-Path $publish "runtimes"
if ((Test-Path -LiteralPath (Join-Path $publish "WebView2Loader.dll")) -and (Test-Path -LiteralPath $duplicateRuntimes)) {
    Remove-Item -LiteralPath $duplicateRuntimes -Recurse -Force
}

$bytes = (Get-ChildItem -LiteralPath $publish -Recurse -File | Measure-Object Length -Sum).Sum
$megabytes = [math]::Round($bytes / 1MB, 2)
if ($bytes -gt 10MB) {
    throw "Publish directory is $megabytes MB, above the 10 MB limit."
}

Write-Host "Publish complete: $publish ($megabytes MB)"
