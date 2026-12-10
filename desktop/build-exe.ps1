param(
    [string]$WebView2PkgDir = "C:\Users\Sameer\.gemini\antigravity\brain\a85d4588-43cb-470b-a974-f4b687374076\scratch\wv2\pkg"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    $csc = "C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe"
}
if (-not (Test-Path $csc)) {
    throw "Could not find .NET Framework csc.exe compiler."
}

$coreDll = Join-Path $WebView2PkgDir "lib\net462\Microsoft.Web.WebView2.Core.dll"
$winformsDll = Join-Path $WebView2PkgDir "lib\net462\Microsoft.Web.WebView2.WinForms.dll"
$loaderX64 = Join-Path $WebView2PkgDir "runtimes\win-x64\native\WebView2Loader.dll"
$loaderX86 = Join-Path $WebView2PkgDir "runtimes\win-x86\native\WebView2Loader.dll"
$icoPath = Join-Path $PSScriptRoot "kyorix.ico"
$srcPath = Join-Path $PSScriptRoot "KyorixAdminApp.cs"
$outDir = Join-Path $root "downloads"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$outExe = Join-Path $outDir "Kyorix-Admin.exe"

& $csc `
    /nologo `
    /target:winexe `
    /platform:anycpu `
    /optimize+ `
    /win32icon:"$icoPath" `
    /out:"$outExe" `
    /reference:System.dll `
    /reference:System.Drawing.dll `
    /reference:System.Windows.Forms.dll `
    /reference:"$coreDll" `
    /reference:"$winformsDll" `
    /resource:"$coreDll,Microsoft.Web.WebView2.Core.dll" `
    /resource:"$winformsDll,Microsoft.Web.WebView2.WinForms.dll" `
    /resource:"$loaderX64,WebView2Loader.x64.dll" `
    /resource:"$loaderX86,WebView2Loader.x86.dll" `
    /resource:"$icoPath,kyorix.ico" `
    "$srcPath"

if ($LASTEXITCODE -ne 0) {
    throw "csc.exe compilation failed with exit code $LASTEXITCODE"
}

$info = Get-Item $outExe
Write-Output ("Built standalone EXE: {0} ({1} bytes)" -f $info.FullName, $info.Length)
