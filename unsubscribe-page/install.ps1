<#
  Sets up the Cloudbox99 unsubscribe page as its own IIS site: unsubscribe.cb99.in

  How to run (on the server, in the folder you unzipped):
      Right-click PowerShell > Run as administrator, then:
      cd <unzipped folder>
      powershell -ExecutionPolicy Bypass -File .\install.ps1

  What it does:
    - finds the main cloudbox99.com site in IIS (only reads it, never changes it)
    - copies the page next to it, in a folder called "unsubscribe"
    - copies config.php from the main site, so it uses the same Gmail login
    - creates the IIS site "unsubscribe" for unsubscribe.cb99.in (http, port 80)
    - creates the folder for the CSV log and lets the site write to it
    - checks that PHP and the mail library load

  Safe to run again: it updates the unsubscribe site's files and nothing else.
#>
#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
Import-Module WebAdministration

$HostName = 'unsubscribe.cb99.in'
$SiteName = 'unsubscribe'
$Source   = $PSScriptRoot
$Files    = @('index.html', 'unsubscribe.php', 'logo.png', 'web.config', 'vendor')

function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "    OK  $m" -ForegroundColor Green }
function Warn($m) { Write-Host "    !!  $m" -ForegroundColor Yellow }

foreach ($f in $Files) {
    if (-not (Test-Path (Join-Path $Source $f))) {
        throw "Missing '$f' next to install.ps1. Unzip the whole package first."
    }
}

# ---------------------------------------------------------------- main site
Step 'Finding the main cloudbox99.com website'
$main = Get-Website | Where-Object {
    $_.bindings.Collection | Where-Object { $_.bindingInformation -match ':(www\.)?cloudbox99\.com$' }
} | Select-Object -First 1
if (-not $main) { throw 'No IIS site with a cloudbox99.com binding was found.' }

$mainPath = [Environment]::ExpandEnvironmentVariables($main.physicalPath)
$parent   = Split-Path $mainPath -Parent
if (-not $parent) { throw "The main site is at a drive root ($mainPath); edit `$target in this script by hand." }
Ok "Main site '$($main.name)' at $mainPath (not changed)"

$mainConfig = Join-Path $mainPath 'config.php'
if (-not (Test-Path $mainConfig)) { throw "config.php not found in $mainPath" }

$target = Join-Path $parent 'unsubscribe'
$logDir = Join-Path $parent 'unsubscribe-data'   # unsubscribe.php writes to ..\unsubscribe-data

# ---------------------------------------------------------------- files
Step "Copying the page to $target"
New-Item -ItemType Directory -Force -Path $target | Out-Null
foreach ($f in $Files) {
    $from = Join-Path $Source $f
    $to   = Join-Path $target $f
    if (Test-Path $from -PathType Container) {
        New-Item -ItemType Directory -Force -Path $to | Out-Null
        Copy-Item (Join-Path $from '*') -Destination $to -Recurse -Force
    } else {
        Copy-Item $from -Destination $to -Force
    }
}
Copy-Item $mainConfig -Destination (Join-Path $target 'config.php') -Force
Ok 'Page files copied'
Ok 'config.php copied from the main site (same Gmail login)'

# ---------------------------------------------------------------- app pool + site
Step "Creating the IIS site '$SiteName'"
if (-not (Test-Path "IIS:\AppPools\$SiteName")) {
    New-WebAppPool -Name $SiteName | Out-Null
    Set-ItemProperty "IIS:\AppPools\$SiteName" -Name managedRuntimeVersion -Value ''
    Ok "App pool '$SiteName' created"
} else {
    Ok "App pool '$SiteName' already exists"
}

$site = Get-Website | Where-Object { $_.name -eq $SiteName }
if (-not $site) {
    $clash = Get-WebBinding | Where-Object { $_.bindingInformation -like "*:$HostName" }
    if ($clash) { throw "Another IIS site already uses $HostName. Remove that binding first." }
    New-Website -Name $SiteName -PhysicalPath $target -HostHeader $HostName -Port 80 -ApplicationPool $SiteName | Out-Null
    Ok "Site created: http://$HostName -> $target"
} else {
    Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value $target
    Ok 'Site already exists; files updated'
}

# ---------------------------------------------------------------- permissions
Step 'Setting folder permissions'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
& icacls $target /grant "IIS AppPool\${SiteName}:(OI)(CI)RX" | Out-Null
& icacls $logDir /grant "IIS AppPool\${SiteName}:(OI)(CI)M"  | Out-Null
Ok "Site can read $target"
Ok "Site can write the CSV log in $logDir"

Start-Website -Name $SiteName -ErrorAction SilentlyContinue

# ---------------------------------------------------------------- checks
Step 'Checking PHP'
$php = Get-WebHandler -PSPath "IIS:\Sites\$SiteName" | Where-Object { $_.path -eq '*.php' } | Select-Object -First 1
if ($php) {
    Ok "PHP handler found: $($php.scriptProcessor)"
    $phpExe = Join-Path (Split-Path ($php.scriptProcessor -split '\|')[0] -Parent) 'php.exe'
    if (Test-Path $phpExe) {
        Push-Location $target
        $out = & $phpExe -r "require 'config.php'; require 'vendor/autoload.php'; echo class_exists('PHPMailer\\PHPMailer\\PHPMailer') && defined('SMTP_USER') ? 'ready' : 'not ready';" 2>&1
        Pop-Location
        if ("$out" -match 'ready$' -and "$out" -notmatch 'not ready') { Ok 'config.php and the mail library load' }
        else { Warn "PHP test said: $out" }
    }
} else {
    Warn 'No PHP handler for this site. In IIS Manager, copy the *.php Handler Mapping from the main site.'
}

Step 'Checking the site answers'
if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
    $code = & curl.exe -s -o NUL -w '%{http_code}' -H "Host: $HostName" 'http://127.0.0.1/'
    if ($code -eq '301') { Ok 'Site answers (sends http to https, as intended)' }
    else { Warn "Expected 301 from http://$HostName, got $code" }
} else {
    Warn 'curl.exe not found; skipped this check'
}

# ---------------------------------------------------------------- next steps
$wacs = Get-ChildItem 'C:\', 'C:\Program Files', 'C:\Program Files (x86)' -Filter 'wacs.exe' -Recurse -Depth 3 -ErrorAction SilentlyContinue | Select-Object -First 1

Write-Host "`n==================== Done ====================" -ForegroundColor Cyan
Write-Host "Next:"
Write-Host "  1. Add DNS:  A record  unsubscribe  ->  this server's IP"
Write-Host "  2. When the DNS works, add the SSL certificate:"
if ($wacs) {
    Write-Host "       run $($wacs.FullName) as administrator,"
} else {
    Write-Host "       install win-acme (https://www.win-acme.com) and run wacs.exe as administrator,"
}
Write-Host "       choose 'Create certificate', then pick the '$SiteName' site."
Write-Host "       It adds the https binding and renews the certificate by itself."
Write-Host "  3. Open https://$HostName/?email=YOUR-EMAIL and submit once to test."
