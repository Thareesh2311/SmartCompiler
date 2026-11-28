
$ErrorActionPreference = "Continue"

$root = $PSScriptRoot
$frontend = Join-Path $root "frontend"
$backend = Join-Path $root "backend"

$results = [System.Collections.Generic.List[object]]::new()

function Write-Section {
    param([string]$Title)

    Write-Host ""
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host $Title -ForegroundColor Cyan
    Write-Host "========================================" -ForegroundColor Cyan
}

function Add-Result {
    param(
        [string]$Name,
        [string]$Status,
        [string]$Details = ""
    )

    $results.Add(
        [PSCustomObject]@{
            Check = $Name
            Status = $Status
            Details = $Details
        }
    )

    $color = switch ($Status) {
        "PASS" { "Green" }
        "FAIL" { "Red" }
        "PARTIAL" { "Yellow" }
        "BLOCKED" { "Yellow" }
        "NOT APPLICABLE" { "Gray" }
        default { "White" }
    }

    Write-Host "[$Status] $Name - $Details" -ForegroundColor $color
}

function Check-File {
    param(
        [string]$Base,
        [string]$RelativePath
    )

    $file = Join-Path $Base $RelativePath

    if (!(Test-Path -LiteralPath $file -PathType Leaf)) {
        Add-Result $RelativePath "FAIL" "Missing file"
        return
    }

    $size = (Get-Item -LiteralPath $file).Length

    if ($size -eq 0) {
        Add-Result $RelativePath "FAIL" "Empty file"
        return
    }

    Add-Result $RelativePath "PASS" "$size bytes"
}

function Run-NpmAudit {
    param(
        [string]$Directory,
        [string]$Label,
        [bool]$ProductionOnly
    )

    Push-Location $Directory

    try {
        $arguments = @("audit", "--json")

        if ($ProductionOnly) {
            $arguments += "--omit=dev"
        }

        $raw = (& npm.cmd @arguments 2>$null | Out-String)

        try {
            $audit = $raw | ConvertFrom-Json

            if (
                $audit.error -or
                !$audit.metadata -or
                !$audit.metadata.vulnerabilities
            ) {
                Add-Result $Label "BLOCKED" "Audit response unavailable"
                return
            }

            $v = $audit.metadata.vulnerabilities

            $details = "Critical=$($v.critical), High=$($v.high), Moderate=$($v.moderate), Low=$($v.low), Total=$($v.total)"

            if ($v.critical -gt 0 -or $v.high -gt 0) {
                Add-Result $Label "FAIL" $details
            }
            elseif ($v.total -gt 0) {
                Add-Result $Label "PARTIAL" $details
            }
            else {
                Add-Result $Label "PASS" $details
            }

            if ($audit.vulnerabilities) {
                foreach ($property in $audit.vulnerabilities.PSObject.Properties) {
                    $item = $property.Value

                    Write-Host (
                        "  Package: " +
                        $property.Name +
                        " | Severity: " +
                        $item.severity +
                        " | Range: " +
                        $item.range
                    )
                }
            }

        }
        catch {
            Add-Result $Label "BLOCKED" "Unable to parse npm audit response"
        }
    }
    finally {
        Pop-Location
    }
}

function Check-Environment {
    param(
        [string]$Directory,
        [string]$Label
    )

    Write-Host ""
    Write-Host "$Label environment variable names:"

    $envFiles = Get-ChildItem `
        -LiteralPath $Directory `
        -Force `
        -File |
        Where-Object {
            $_.Name -eq ".env" -or
            $_.Name -like ".env.*"
        }

    if (!$envFiles) {
        Write-Host "No environment files found."
        return
    }

    foreach ($file in $envFiles) {
        Write-Host "File: $($file.Name)"

        foreach ($line in Get-Content -LiteralPath $file.FullName) {
            if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=') {
                $key = $Matches[1]

                Write-Host "  $key = [REDACTED]"

                if (
                    $Label -eq "Frontend" -and
                    $key -match '(?i)(SECRET|TOKEN|PASSWORD|API_KEY|APIKEY|CLIENT_ID|CLIENTID)'
                ) {
                    Add-Result `
                        "Frontend credential: $key" `
                        "FAIL" `
                        "Review and remove private credentials from frontend configuration"
                }
            }
        }
    }
}

function Check-JavaScriptSyntax {
    param(
        [string]$Directory,
        [string]$Label
    )

    if (!(Test-Path $Directory)) {
        Add-Result $Label "BLOCKED" "Directory missing"
        return
    }

    $files = Get-ChildItem `
        -LiteralPath $Directory `
        -Recurse `
        -File |
        Where-Object {
            $_.Extension -in @(".js", ".mjs", ".cjs") -and
            $_.FullName -notmatch '[\\/](node_modules|dist|\.git|coverage)[\\/]'
        }

    $failed = 0
    $checked = 0

    foreach ($file in $files) {
        $checked++

        & node --check $file.FullName 2>$null

        if ($LASTEXITCODE -ne 0) {
            $failed++

            Write-Host "Syntax failure: $($file.FullName)" -ForegroundColor Red
        }
    }

    if ($failed -eq 0) {
        Add-Result $Label "PASS" "$checked JavaScript files checked"
    }
    else {
        Add-Result $Label "FAIL" "$failed of $checked files failed syntax checks"
    }
}

# ==========================================
# 1. DEVELOPMENT ENVIRONMENT
# ==========================================

Write-Section "1. DEVELOPMENT ENVIRONMENT"

Write-Host "Project: $root"

Write-Host "Node:"
node --version

Write-Host "npm:"
npm.cmd --version

Write-Host "Git:"
git --version

if (!(Test-Path $frontend)) {
    throw "Frontend directory missing."
}

if (!(Test-Path $backend)) {
    throw "Backend directory missing."
}

# ==========================================
# 2. FRONTEND SOURCE FILES
# ==========================================

Write-Section "2. FRONTEND SOURCE FILES"

$frontendFiles = @(
    "package.json",
    "package-lock.json",
    "src\App.jsx",
    "src\App.css",
    "src\index.css",
    "src\main.jsx",
    "src\services\browserCompiler.js",
    "src\services\javaCompiler.js",
    "src\services\visualizer.js",
    "src\services\diagnostics.js",
    "src\services\debugger.js",
    "src\services\cInstrumentation.js",
    "src\services\cVisualizer.js",
    "src\services\cppInstrumentation.js",
    "src\services\cppVisualizer.js",
    "src\services\javaInstrumentation.js",
    "src\services\javaVisualizer.js",
    "src\services\workspaceStorage.js",
    "src\hooks\useWorkspace.js",
    "src\components\debugger\DebugAssistant.jsx",
    "src\components\visualizer\ExecutionVisualizer.jsx",
    "src\components\visualizer\Visualizer.css",
    "src\components\workspace\WorkspaceExplorer.jsx",
    "src\components\workspace\WorkspaceTabs.jsx",
    "src\components\workspace\Workspace.css",
    "src\workers\cpp.worker.js",
    "src\workers\javascriptVisualizer.worker.js",
    "public\workers\python.worker.js",
    "public\workers\javascript.worker.js",
    "public\workers\pythonVisualizer.worker.js",
    "scripts\copy-compiler.mjs",
    "scripts\copy-parsers.mjs"
)

foreach ($file in $frontendFiles) {
    Check-File $frontend $file
}

# ==========================================
# 3. BACKEND
# ==========================================

Write-Section "3. BACKEND SOURCE FILES"

Check-File $backend "package.json"
Check-File $backend "package-lock.json"

Get-ChildItem `
    -LiteralPath $backend `
    -Recurse `
    -File |
    Where-Object {
        $_.Extension -in @(".js", ".mjs", ".cjs") -and
        $_.FullName -notmatch '[\\/](node_modules|dist|\.git)[\\/]'
    } |
    Select-Object FullName, Length |
    Format-Table -AutoSize

# ==========================================
# 4. ENVIRONMENT VARIABLES
# ==========================================

Write-Section "4. ENVIRONMENT CONFIGURATION"

Check-Environment $frontend "Frontend"
Check-Environment $backend "Backend"

# ==========================================
# 5. DEPENDENCIES
# ==========================================

Write-Section "5. INSTALLED DEPENDENCIES"

Push-Location $frontend

try {
    Write-Host "Frontend dependencies:"
    npm.cmd ls --depth=0

    if ($LASTEXITCODE -eq 0) {
        Add-Result "Frontend dependencies" "PASS" "Dependency tree available"
    }
    else {
        Add-Result "Frontend dependencies" "FAIL" "Dependency tree has errors"
    }
}
finally {
    Pop-Location
}

Push-Location $backend

try {
    Write-Host "Backend dependencies:"
    npm.cmd ls --depth=0

    if ($LASTEXITCODE -eq 0) {
        Add-Result "Backend dependencies" "PASS" "Dependency tree available"
    }
    else {
        Add-Result "Backend dependencies" "FAIL" "Dependency tree has errors"
    }
}
finally {
    Pop-Location
}

# ==========================================
# 6. VULNERABILITY AUDIT
# ==========================================

Write-Section "6. DEPENDENCY VULNERABILITIES"

Run-NpmAudit $frontend "Frontend production audit" $true

Run-NpmAudit $frontend "Frontend full audit" $false

Run-NpmAudit $backend "Backend production audit" $true

Run-NpmAudit $backend "Backend full audit" $false

# ==========================================
# 7. JAVASCRIPT SYNTAX
# ==========================================

Write-Section "7. JAVASCRIPT SYNTAX"

Check-JavaScriptSyntax `
    (Join-Path $frontend "src") `
    "Frontend JavaScript syntax"

Check-JavaScriptSyntax `
    (Join-Path $frontend "public\workers") `
    "Browser worker syntax"

Check-JavaScriptSyntax `
    $backend `
    "Backend JavaScript syntax"

# ==========================================
# 8. PARSER AND COMPILER ASSETS
# ==========================================

Write-Section "8. COMPILER AND PARSER ASSETS"

$parsers = @(
    "public\parsers\tree-sitter.wasm",
    "public\parsers\tree-sitter-c.wasm",
    "public\parsers\tree-sitter-cpp.wasm",
    "public\parsers\tree-sitter-java.wasm"
)

foreach ($parser in $parsers) {
    Check-File $frontend $parser
}

$compilerDirectory = Join-Path $frontend "public\compiler"

if (Test-Path $compilerDirectory) {
    Get-ChildItem `
        -LiteralPath $compilerDirectory `
        -Recurse `
        -File |
        Select-Object Name, Length |
        Format-Table -AutoSize
}
else {
    Add-Result "Clang assets" "FAIL" "Compiler asset directory missing"
}

# ==========================================
# 9. PRODUCTION BUILD
# ==========================================

Write-Section "9. FRONTEND PRODUCTION BUILD"

Push-Location $frontend

$buildPassed = $false

try {
    npm.cmd run build

    if ($LASTEXITCODE -eq 0) {
        $buildPassed = $true

        Add-Result "Production build" "PASS" "Vite build completed"
    }
    else {
        Add-Result "Production build" "FAIL" "Vite build failed"
    }
}
finally {
    Pop-Location
}

# ==========================================
# 10. BUNDLE SIZE
# ==========================================

Write-Section "10. PRODUCTION BUNDLE SIZE"

$dist = Join-Path $frontend "dist"

if ($buildPassed -and (Test-Path $dist)) {

    $distFiles = Get-ChildItem `
        -LiteralPath $dist `
        -Recurse `
        -File

    $totalBytes = (
        $distFiles |
        Measure-Object Length -Sum
    ).Sum

    $totalMB = [math]::Round(
        $totalBytes / 1MB,
        2
    )

    Write-Host "Total deployment size: $totalMB MB"

    Write-Host ""
    Write-Host "Largest deployment files:"

    $distFiles |
        Sort-Object Length -Descending |
        Select-Object -First 15 `
            Name,
            @{
                Name = "SizeMB"
                Expression = {
                    [math]::Round(
                        $_.Length / 1MB,
                        2
                    )
                }
            } |
        Format-Table -AutoSize

    foreach ($parser in $parsers) {
        $distParser = $parser -replace '^public\\', 'dist\'

        Check-File $frontend $distParser
    }

    Add-Result `
        "Bundle size measurement" `
        "PASS" `
        "$totalMB MB; performance assessment pending"

}
else {
    Add-Result "Bundle inspection" "BLOCKED" "Successful production build required"
}

# ==========================================
# 11. POTENTIAL SECRET EXPOSURE
# ==========================================

Write-Section "11. FRONTEND SECRET EXPOSURE SCAN"

if ($buildPassed -and (Test-Path $dist)) {

    $patterns = @(
        'gsk_[A-Za-z0-9]{20,}',
        'sk-[A-Za-z0-9_-]{20,}',
        'ghp_[A-Za-z0-9]{20,}',
        'github_pat_[A-Za-z0-9_]{20,}',
        'AKIA[A-Z0-9]{16}',
        '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----'
    )

    $hits = 0

    $scanFiles = Get-ChildItem `
        -LiteralPath $dist `
        -Recurse `
        -File |
        Where-Object {
            $_.Extension -in @(
                ".js",
                ".html",
                ".json",
                ".map",
                ".css",
                ".txt"
            )
        }

    foreach ($file in $scanFiles) {

        $content = Get-Content `
            -LiteralPath $file.FullName `
            -Raw

        foreach ($pattern in $patterns) {
            if ($content -match $pattern) {
                $hits++

                Write-Host `
                    "Potential credential in: $($file.Name) [VALUE HIDDEN]" `
                    -ForegroundColor Red
            }
        }
    }

    if ($hits -gt 0) {
        Add-Result `
            "Frontend secret pattern scan" `
            "FAIL" `
            "$hits possible credential matches; investigate locally"
    }
    else {
        Add-Result `
            "Frontend secret pattern scan" `
            "PASS" `
            "No tested credential patterns found; manual review still required"
    }
}
else {
    Add-Result `
        "Frontend secret pattern scan" `
        "BLOCKED" `
        "Production build unavailable"
}

# ==========================================
# 12. MANUAL VERIFICATION
# ==========================================

Write-Section "12. MANUAL VERIFICATION REQUIRED"

Add-Result `
    "IndexedDB persistence" `
    "BLOCKED" `
    "Browser verification required"

Add-Result `
    "Five execution engines" `
    "BLOCKED" `
    "Runtime regression testing required"

Add-Result `
    "Five visualization engines" `
    "BLOCKED" `
    "Runtime regression testing required"

Add-Result `
    "API authentication and abuse protection" `
    "BLOCKED" `
    "Backend source review required"

Add-Result `
    "Execution isolation" `
    "BLOCKED" `
    "Security review required"

Add-Result `
    "Responsive layout" `
    "BLOCKED" `
    "Browser viewport testing required"

# ==========================================
# FINAL REPORT
# ==========================================

Write-Section "SMARTCOMPILER AUDIT SUMMARY"

$results |
    Format-Table `
        Check,
        Status,
        Details `
        -AutoSize

Write-Host ""

foreach ($status in @(
    "PASS",
    "FAIL",
    "PARTIAL",
    "BLOCKED",
    "NOT APPLICABLE"
)) {

    $count = @(
        $results |
        Where-Object {
            $_.Status -eq $status
        }
    ).Count

    Write-Host "$status : $count"
}

Write-Host ""
Write-Host "Baseline audit completed."
Write-Host "No application source files were modified."
Write-Host "PASS results apply only to the individual checks performed."
Write-Host "Do not deploy until critical security findings are resolved."
