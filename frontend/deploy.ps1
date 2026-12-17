# Build the app and publish it to Amplify Hosting (manual deploy, no Git connection needed).
# Usage: .\deploy.ps1   (needs AWS CLI configured for ap-south-1)
$Region = 'ap-south-1'
$AppId = 'd1fipccirhk75a'
$Branch = 'main'
$Zip = Join-Path $env:TEMP 'dor-alert-dist.zip'

Set-Location $PSScriptRoot
npm run build 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Build failed. Run npm run build to see why.' }
$ErrorActionPreference = 'Stop'
# tar.exe writes forward-slash paths; PowerShell 5 Compress-Archive writes backslashes, which break assets/ on Amplify
Remove-Item $Zip -ErrorAction SilentlyContinue
tar.exe -a -c -f $Zip -C dist (Get-ChildItem dist).Name

$dep = aws amplify create-deployment --region $Region --app-id $AppId --branch-name $Branch --output json | ConvertFrom-Json
Invoke-WebRequest -UseBasicParsing -Uri $dep.zipUploadUrl -Method Put -InFile $Zip -ContentType 'application/zip' | Out-Null
aws amplify start-deployment --region $Region --app-id $AppId --branch-name $Branch --job-id $dep.jobId | Out-Null

do {
  Start-Sleep -Seconds 5
  $status = aws amplify get-job --region $Region --app-id $AppId --branch-name $Branch --job-id $dep.jobId --query job.summary.status --output text
} while ($status -in 'PENDING', 'RUNNING')

Write-Output "Deploy $status : https://$Branch.$AppId.amplifyapp.com"
