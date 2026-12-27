# Replaces the PC's jobs database with a copy of the server's, to see the website with real
# data. Reads the server, never changes it. From the repository root:
#   scripts\pull-db.ps1
#
# Leaves out the saved pages (large, and the website doesn't read them) and, from phase 5
# on, everything about people: accounts, their searches and their requests.
param([string]$Server = "discount-tracker")
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true

$setting = Get-Content (Join-Path $PSScriptRoot "..\pipeline\.env") | Where-Object { $_ -match "^JOBS_DATABASE_URL=" }
if (-not $setting) { throw "JOBS_DATABASE_URL isn't in pipeline/.env (see pipeline/.env.example)" }
$url = $setting -replace "^JOBS_DATABASE_URL=", ""
if ($url -notmatch "@(localhost|127\.0\.0\.1)[:/]") { throw "JOBS_DATABASE_URL isn't a database on this PC: nothing was changed" }

$dump = New-TemporaryFile
try {
    # As the backup account, which can read every table and change none.
    $private = "jobs.raw_responses", "accounts.*", "jobs.saved_searches", "jobs.company_requests"
    $without = ($private | ForEach-Object { "--exclude-table-data='$_'" }) -join " "
    ssh $Server "cd / && sudo -u jobs-backup pg_dump --format=custom --no-owner --no-privileges $without jobs" > $dump.FullName
    # One transaction: if anything fails, the PC keeps the copy it had.
    & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" --clean --if-exists --no-owner --no-comments --single-transaction --dbname=$url $dump.FullName
} finally {
    Remove-Item $dump.FullName
}
"The PC's jobs database is now a copy of the server's."
