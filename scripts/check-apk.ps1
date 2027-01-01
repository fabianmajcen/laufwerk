# Fails if the APK carries a web file that is not on the list below. Everything in
# public/ is packed into the APK, and the APK is public: a list of what may be in
# there catches a surprise whatever its name.
param([Parameter(Mandatory)][string]$Apk)
$ErrorActionPreference = "Stop"
$allowed = '^assets/public/(index\.html|favicon\.svg|gong\.wav|cordova\.js|cordova_plugins\.js|assets/[\w.-]+\.(js|css))$'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path $Apk).Path)
try { $names = @($zip.Entries | ForEach-Object { $_.FullName }) } finally { $zip.Dispose() }
$web = @($names | Where-Object { $_ -like 'assets/public/*' })
if ($web.Count -eq 0) { throw "APK check: no web files found, is this the right file?" }
$extra = @($web | Where-Object { $_ -notmatch $allowed })
if ($extra.Count) { throw "APK check: unexpected files, NOT safe to publish: $($extra -join ', ')" }
Write-Host "APK check: only the app itself is inside ($($web.Count) web files)" -ForegroundColor Green
