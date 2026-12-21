<#
.SYNOPSIS
  Sepetlerim Android kalici release keystore olusturma araci (Windows PowerShell 5.1).
.DESCRIPTION
  Android APK guncellemelerinin mevcut uygulamayi silmeden (AsyncStorage sepetlerini koruyarak)
  yapilabilmesi icin kalici bir 2048-bit RSA PKCS12 keystore olusturur.
  Keystore dosyasi git deposunun DISINDA ($env:USERPROFILE\.sepetlerim-keys) saklanir.
#>

[CmdletBinding()]
param(
    [string]$KeystorePassword,
    [string]$KeyPassword,
    [string]$KeyAlias = "sepetlerim",
    [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function New-RandomPassword {
    param([int]$Length = 24)
    $chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    $bytes = New-Object byte[] $Length
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    } finally {
        $rng.Dispose()
    }
    $sb = New-Object System.Text.StringBuilder
    for ($i = 0; $i -lt $Length; $i++) {
        $idx = $bytes[$i] % $chars.Length
        [void]$sb.Append($chars[$idx])
    }
    return $sb.ToString()
}

function Find-KeytoolPath {
    $cmd = Get-Command keytool -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and (Test-Path $cmd.Source)) {
        return $cmd.Source
    }

    if ($env:JAVA_HOME) {
        $javaHomeCandidate = Join-Path $env:JAVA_HOME "bin\keytool.exe"
        if (Test-Path $javaHomeCandidate) {
            return $javaHomeCandidate
        }
    }

    $staticCandidates = @(
        "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe",
        "C:\Program Files\Android\Android Studio\jre\bin\keytool.exe",
        (Join-Path $env:LOCALAPPDATA "Programs\Android Studio\jbr\bin\keytool.exe")
    )
    foreach ($candidate in $staticCandidates) {
        if ($candidate -and (Test-Path $candidate)) {
            return $candidate
        }
    }

    $globPatterns = @(
        "C:\Program Files\Eclipse Adoptium\jdk*\bin\keytool.exe",
        "C:\Program Files\Java\jdk*\bin\keytool.exe",
        "C:\Program Files\Microsoft\jdk*\bin\keytool.exe",
        "C:\Program Files\Zulu\zulu*\bin\keytool.exe",
        "C:\Program Files\Amazon Corretto\jdk*\bin\keytool.exe"
    )
    foreach ($pattern in $globPatterns) {
        $found = Get-ChildItem -Path $pattern -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
        if ($found -and (Test-Path $found.FullName)) {
            return $found.FullName
        }
    }

    return $null
}

$keytoolPath = Find-KeytoolPath
if (-not $keytoolPath) {
    Write-Host ""
    Write-Host "HATA: 'keytool' bulunamadi." -ForegroundColor Red
    Write-Host "Lutfen JDK 17 (veya Android Studio) kurun ve tekrar deneyin." -ForegroundColor Yellow
    Write-Host "Hizli kurulum: winget install EclipseAdoptium.Temurin.17.JDK" -ForegroundColor Cyan
    exit 1
}

$keysDir = Join-Path $env:USERPROFILE ".sepetlerim-keys"
$keystorePath = Join-Path $keysDir "sepetlerim-release.keystore"
$summaryPath = Join-Path $keysDir "github-secrets.txt"

if (-not (Test-Path $keysDir)) {
    New-Item -ItemType Directory -Path $keysDir -Force | Out-Null
}

if ((Test-Path $keystorePath) -and (-not $Force)) {
    Write-Host ""
    Write-Host "UYARI: Keystore zaten mevcut: $keystorePath" -ForegroundColor Yellow
    Write-Host "Mevcut kalici imza anahtarini kaybetmemek icin islem durduruldu." -ForegroundColor Yellow
    Write-Host "Eger gercekten uzerine yazmak istiyorsaniz '-Force' parametresi ile calistirin." -ForegroundColor Cyan
    exit 1
}

if ((Test-Path $keystorePath) -and $Force) {
    Remove-Item -Path $keystorePath -Force
}

if ([string]::IsNullOrWhiteSpace($KeystorePassword)) {
    $KeystorePassword = New-RandomPassword -Length 24
}
if ([string]::IsNullOrWhiteSpace($KeyPassword)) {
    $KeyPassword = $KeystorePassword
}
if ([string]::IsNullOrWhiteSpace($KeyAlias)) {
    $KeyAlias = "sepetlerim"
}

Write-Host "keytool bulundu: $keytoolPath" -ForegroundColor Green
Write-Host "Kalici Android release keystore olusturuluyor..." -ForegroundColor Cyan

$keytoolArgs = @(
    "-genkeypair",
    "-v",
    "-storetype", "PKCS12",
    "-keystore", $keystorePath,
    "-alias", $KeyAlias,
    "-keyalg", "RSA",
    "-keysize", "2048",
    "-validity", "10000",
    "-storepass", $KeystorePassword,
    "-keypass", $KeyPassword,
    "-dname", "CN=Sepetlerim, OU=Mobile, O=Sepetlerim, L=Istanbul, S=Istanbul, C=TR"
)

& $keytoolPath @keytoolArgs
if ($LASTEXITCODE -ne 0) {
    Write-Host "HATA: keytool keystore olusturamadi (cikis kodu: $LASTEXITCODE)." -ForegroundColor Red
    exit $LASTEXITCODE
}

$keystoreBytes = [System.IO.File]::ReadAllBytes($keystorePath)
$keystoreBase64 = [Convert]::ToBase64String($keystoreBytes)

$summaryLines = @(
    "======================================================================",
    "SEPETLERIM ANDROID RELEASE SIGNING SECRETS (GIZLI - PAYLASMAYIN!)",
    "======================================================================",
    "UYARI: Bu dosyayi ve .keystore dosyasini ASLA git deposuna eklemeyin",
    "veya baskalariyla paylasmayin! Guvenli bir yerde yedekleyin.",
    "",
    "Keystore Dosyasi : $keystorePath",
    "Olusturma Tarihi : $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
    "",
    "GitHub Repository -> Settings -> Secrets and variables -> Actions",
    "bolumune asagidaki 4 secret'i ekleyin:",
    "",
    "1) ANDROID_KEYSTORE_BASE64",
    $keystoreBase64,
    "",
    "2) ANDROID_KEYSTORE_PASSWORD",
    $KeystorePassword,
    "",
    "3) ANDROID_KEY_ALIAS",
    $KeyAlias,
    "",
    "4) ANDROID_KEY_PASSWORD",
    $KeyPassword,
    "======================================================================"
)

[System.IO.File]::WriteAllLines($summaryPath, $summaryLines, [System.Text.Encoding]::UTF8)

Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "Kalici Android release keystore basariyla olusturuldu!" -ForegroundColor Green
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "Keystore konumu : $keystorePath"
Write-Host "Ozet dosyasi    : $summaryPath"
Write-Host ""
Write-Host "ONEMLI: Bu dosyalar git deposunun disindadir; asla repoya commit etmeyin." -ForegroundColor Yellow
Write-Host ""
Write-Host "GitHub Actions imzalama icin asagidaki 4 Repository Secret'i ekleyin:" -ForegroundColor Cyan
Write-Host "  GitHub Repo -> Settings -> Secrets and variables -> Actions -> New repository secret"
Write-Host ""
Write-Host "  1. ANDROID_KEYSTORE_BASE64   (tek satir Base64 - ozet dosyasindan kopyalayin)" -ForegroundColor White
Write-Host "  2. ANDROID_KEYSTORE_PASSWORD = $KeystorePassword" -ForegroundColor White
Write-Host "  3. ANDROID_KEY_ALIAS         = $KeyAlias" -ForegroundColor White
Write-Host "  4. ANDROID_KEY_PASSWORD      = $KeyPassword" -ForegroundColor White
Write-Host ""
Write-Host "Not: ANDROID_KEYSTORE_BASE64 degeri uzun oldugu icin tam metni su dosyadan kopyalayabilirsiniz:" -ForegroundColor Gray
Write-Host "  $summaryPath" -ForegroundColor Gray
Write-Host ""
