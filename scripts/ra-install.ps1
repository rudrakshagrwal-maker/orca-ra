# RA: Install the manual Windows release without touching agent configurations.
param([switch]$Rollback, [switch]$OnExit)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$orcaHeapArgument = '--js-flags=--max-old-space-size=768'

# RA: use the plain shortcut only while it cannot replace another Orca installation.
function Set-OrcaInstallShortcut {
    param($Shell, [string]$Folder, [string]$AppPath, [string[]]$ShortcutFolders = @($Folder))

    if (-not $Folder) {
        throw 'Windows did not provide a Start menu or desktop folder.'
    }
    $shortcutPath = Join-Path $Folder 'Orca.lnk'
    foreach ($existingFolder in $ShortcutFolders) {
        if (-not $existingFolder) { continue }
        foreach ($name in @('Orca.lnk', 'Orca\Orca.lnk')) {
            $candidate = Join-Path $existingFolder $name
            if ((Test-Path -LiteralPath $candidate -PathType Leaf) -and
                $Shell.CreateShortcut($candidate).TargetPath -ne $AppPath) {
                $shortcutPath = Join-Path $Folder 'Orca-RA\Orca.lnk'
            }
        }
    }
    if ((Test-Path -LiteralPath $shortcutPath -PathType Leaf) -and
        $Shell.CreateShortcut($shortcutPath).TargetPath -ne $AppPath) {
        throw "Refusing to overwrite another installation's shortcut: $shortcutPath"
    }
    New-Item -ItemType Directory -Path (Split-Path -Parent $shortcutPath) -Force | Out-Null
    $shortcut = $Shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $AppPath
    $shortcut.Arguments = $orcaHeapArgument
    $shortcut.WorkingDirectory = Split-Path -Parent $AppPath
    # RA: a fixed .ico outside the install folder; an exe icon goes blank in the shell cache after each install.
    $icon = Join-Path $env:LOCALAPPDATA 'orca-ra-builds\orca.ico'
    $shortcut.IconLocation = if (Test-Path -LiteralPath $icon -PathType Leaf) { "$icon,0" } else { "$AppPath,0" }
    $shortcut.Save()
    if (-not (Test-Path -LiteralPath $shortcutPath -PathType Leaf)) {
        throw "Could not create shortcut $shortcutPath."
    }
    foreach ($name in @('Orca.lnk', 'Orca RA\Orca.lnk', 'Orca-RA\Orca.lnk')) {
        $candidate = Join-Path $Folder $name
        if ($candidate -ne $shortcutPath -and
            (Test-Path -LiteralPath $candidate -PathType Leaf) -and
            $Shell.CreateShortcut($candidate).TargetPath -eq $AppPath) {
            Remove-Item -LiteralPath $candidate
        }
    }
}

if ($env:OS -ne 'Windows_NT') {
    throw 'This installer requires Windows.'
}
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    throw 'GitHub CLI (gh) must be installed and authenticated.'
}

$tempParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
$tempDir = [IO.Path]::GetFullPath((Join-Path $tempParent ('orca-ra-' + [guid]::NewGuid().ToString('N'))))
if (-not $tempDir.StartsWith($tempParent, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Installer staging directory is outside the Windows temp folder."
}
New-Item -ItemType Directory -Path $tempDir | Out-Null
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\Orca-RA'
$appPath = Join-Path $installDir 'Orca.exe'
try {
    # RA: Download only this fork's versioned installer.
    $releaseTag = if ($Rollback) { 'ra-prev' } else { 'ra-latest' }
    gh release download $releaseTag -R rudrakshagrwal-maker/orca-ra -p 'Orca-RA-Setup-*.exe' -D $tempDir --clobber
    if ($LASTEXITCODE -ne 0) {
        throw "Installer download from '$releaseTag' failed with exit code $LASTEXITCODE."
    }
    $installers = @(Get-ChildItem -LiteralPath $tempDir -Filter 'Orca-RA-Setup-*.exe' -File)
    if ($installers.Count -ne 1 -or $installers[0].Length -eq 0) {
        throw 'Expected one non-empty Orca installer in the release.'
    }

    # RA: -OnExit stages the download now and installs only once he closes Orca himself.
    if ($OnExit) {
        $mainOrca = {
            Get-CimInstance Win32_Process -Filter "Name='Orca.exe'" |
                Where-Object { $_.ExecutablePath -eq $appPath -and $_.CommandLine -notmatch '--type=|\.js' }
        }
        do {
            & $mainOrca | ForEach-Object { Wait-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
            # RA 4 Dec: a shutdown also closes Orca. Wait it out so Windows ends this watcher,
            # not a half-run installer (0xC000026B on 4 Dec); a quick reopen re-arms the wait.
            Start-Sleep -Seconds 20
        } while (& $mainOrca)
    }
    $orcaProcesses = @(Get-Process -Name Orca -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $appPath })
    # Let Electron flush while its renderer is still alive.
    foreach ($process in $orcaProcesses) {
        if (-not $process.HasExited -and $process.MainWindowHandle -ne 0 -and $process.CloseMainWindow()) {
            [void]$process.WaitForExit(5000)
        }
    }
    foreach ($process in $orcaProcesses) {
        if (-not $process.HasExited) {
            Stop-Process -InputObject $process -Force -ErrorAction Stop
        }
    }
    $installer = Start-Process -FilePath $installers[0].FullName -ArgumentList "/S /currentuser /D=$installDir" -WindowStyle Hidden -Wait -PassThru
    if ($installer.ExitCode -ne 0) {
        throw "Orca installer failed with exit code $($installer.ExitCode)."
    }
} finally {
    # The directory was created exclusively by this invocation.
    Remove-Item -LiteralPath $tempDir -Recurse -Force
}
if (-not (Test-Path -LiteralPath $appPath -PathType Leaf)) {
    throw "Orca executable was not installed at $appPath."
}

$shell = New-Object -ComObject WScript.Shell
# RA: expose the native CLI and Git Bash shim for this user, with no admin or agent-config edits.
$binDir = Join-Path $installDir 'resources\bin'
if (-not (Test-Path -LiteralPath (Join-Path $binDir 'orca.exe') -PathType Leaf)) {
    throw "Orca CLI was not installed in $binDir."
}
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')
$userPath = ''
$expandable = $false
if ($null -ne $key) {
    try {
        $userPath = $key.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $expandable = $null -ne $userPath -and $key.GetValueKind('Path') -eq [Microsoft.Win32.RegistryValueKind]::ExpandString
    } finally {
        $key.Dispose()
    }
}
$pathEntries = @($userPath -split ';' | Where-Object { $_ })
$alreadyOnPath = $pathEntries | Where-Object {
    $entry = if ($expandable) { [Environment]::ExpandEnvironmentVariables($_) } else { $_ }
    $entry.Trim().Trim('"').TrimEnd('\') -ieq $binDir.TrimEnd('\')
}
if (-not $alreadyOnPath) {
    $nextPath = ($pathEntries + $binDir) -join ';'
    if ($expandable) {
        [Microsoft.Win32.Registry]::SetValue('HKEY_CURRENT_USER\Environment', 'Path', $nextPath, [Microsoft.Win32.RegistryValueKind]::ExpandString)
        # Broadcast WM_SETTINGCHANGE without changing the Path type.
        [Environment]::SetEnvironmentVariable([guid]::NewGuid().ToString('N'), $null, 'User')
    } else {
        [Environment]::SetEnvironmentVariable('Path', $nextPath, 'User')
    }
}
# RA: the app reopened below must also inherit the new CLI path immediately.
if (-not (($env:Path -split ';') | Where-Object { $_.Trim().Trim('"').TrimEnd('\') -ieq $binDir.TrimEnd('\') })) {
    $env:Path = $env:Path.TrimEnd(';') + ';' + $binDir
}

$shortcutFolders = @(
    [Environment]::GetFolderPath('Programs'),
    [Environment]::GetFolderPath('DesktopDirectory')
)
$existingShortcutFolders = $shortcutFolders + @(
    [Environment]::GetFolderPath('CommonPrograms'),
    [Environment]::GetFolderPath('CommonDesktopDirectory')
)
foreach ($folder in $shortcutFolders) {
    Set-OrcaInstallShortcut -Shell $shell -Folder $folder -AppPath $appPath -ShortcutFolders $existingShortcutFolders
}

Write-Host "Orca installed at $appPath"
# RA: reopen Orca after the silent install so agents reattach without a manual start.
Start-Process -FilePath $appPath -ArgumentList $orcaHeapArgument
