# PowerShell script to create placeholder terminal JSON files for missing terminals in Maestri workspaces
# Usage: .\scripts\create-missing-terminals.ps1 -Account <account> -Model <model>

param(
    [Parameter(Mandatory=$true)][string]$Account,
    [Parameter(Mandatory=$true)][string]$Model
)

# Base path for Maestri data
$maestriBase = "$env:USERPROFILE\.maestri"

# Get all workspace IDs
$workspaceDirs = Get-ChildItem -Path "$maestriBase\workspaces" -Directory

foreach ($ws in $workspaceDirs) {
    $terminalsPath = Join-Path $ws.FullName "terminals"
    if (-not (Test-Path $terminalsPath)) {
        New-Item -ItemType Directory -Path $terminalsPath | Out-Null
    }
    # Define a list of expected terminal names – adjust as needed
    $expected = @(
        "ApexDev",
        "GitOps",
        "Sentinel",
        "Certifier",
        "PipelineForge",
        "UnitTestEngine",
        "E2EGuardian",
        "TaskMaster",
        "ClickUp Manager - TaskMaster",
        "Docker Specialist - Harbor",
        "Dev Android - DroidForge",
        "Dev Frontend - NexusWeb",
        "Fullstack NextJS - Vanguard",
        "Tech Lead - Vanguard",
        "Product Designer - ApexUI",
        "Test Specialist - TestCraft"
    )
    foreach ($term in $expected) {
        $jsonFile = Join-Path $terminalsPath "$term.json"
        if (-not (Test-Path $jsonFile)) {
            $obj = @{account = $Account; model = $Model; role = $term}
            $json = $obj | ConvertTo-Json -Depth 3
            Set-Content -Path $jsonFile -Value $json -Encoding UTF8
            Write-Host "Created placeholder for terminal: $term in workspace $($ws.Name)"
        }
    }
}

Write-Host "All missing terminals have been created (or already existed)."
