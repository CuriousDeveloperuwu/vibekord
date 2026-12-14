$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

$capture = $PSScriptRoot
$desktop = (Resolve-Path "$capture/../..").Path
$version = '33.0.3'
$root = Join-Path ([System.IO.Path]::GetTempPath()) "vibekord-obs-$([guid]::NewGuid())"
$null = New-Item -ItemType Directory -Path $root
try {
    $base = "https://github.com/obsproject/obs-studio/releases/download/$version"
    $archive = "OBS-Studio-$version-Windows-x64.zip"
    $sources = "OBS-Studio-$version-Sources.tar.gz"
    $deps = 'windows-deps-2026-10-23-x64.zip'
    $recipes = 'obs-deps-cbf0a3d8.tar.gz'
    $files = @(
        @($archive, "$base/$archive", '18a68c325adbda6f6082d5281021a8d1e35a6432842800618e8690b71925c107'),
        @($sources, "$base/$sources", '784879e4ce0c5cc69a34bb6ae0ed7f0a7c5fad59950ba04c3b43614f1df41a0c'),
        @($deps, "https://github.com/obsproject/obs-deps/releases/download/2026-10-23/$deps", '7508972a867a0ef68c26cd8bdba61fd999edd0a92fa9eb9585774de9bf51bfbe'),
        @($recipes, 'https://codeload.github.com/obsproject/obs-deps/tar.gz/cbf0a3d8a0a34c07e822bda22a5f8214f91801d7', '8a371287051314b28dab25d37d814b9a2125fd5f41e75fc03fa19cee2b6cb50f')
    )
    foreach ($entry in $files) {
        $file, $url, $digest = $entry
        curl.exe -fsSL --retry 3 $url -o "$root/$file"
        if ((Get-FileHash "$root/$file" -Algorithm SHA256).Hash -ne $digest) {
            throw "OBS download checksum mismatch: $file"
        }
    }

    $obs = New-Item -ItemType Directory -Path "$root/obs"
    tar.exe -xf "$root/$archive" -C $obs
    tar.exe -xf "$root/$sources" -C $root
    $sourceTree = "$root/obs-studio-$version-sources"

    $vswhere = "${env:ProgramFiles(x86)}/Microsoft Visual Studio/Installer/vswhere.exe"
    $vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (!$vs) { throw 'MSVC for Windows x64 is required' }
    Import-Module (Join-Path $vs 'Common7/Tools/Microsoft.VisualStudio.DevShell.dll')
    Enter-VsDevShell -VsInstallPath $vs -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64'

    # The release ZIP has the DLL but no SDK import library. Generate it from
    # those exact exports and compile with the corresponding release headers.
    $exports = dumpbin.exe /nologo /exports "$obs/bin/64bit/obs.dll" | ForEach-Object {
        if ($_ -match '^\s+\d+\s+[A-F0-9]+\s+[A-F0-9]+\s+([A-Za-z_][A-Za-z0-9_]*)\b') { $Matches[1] }
    }
    if ($exports -notcontains 'obs_get_version') { throw 'Invalid OBS exports' }
    @('LIBRARY obs.dll', 'EXPORTS') + $exports | Set-Content -Encoding ascii "$root/obs.def"
    lib.exe /nologo /machine:x64 "/def:$root/obs.def" "/out:$root/obs.lib"
    cmake -S $capture -B "$root/build" -G Ninja -DCMAKE_BUILD_TYPE=Release "-DVIBEKORD_OBS_SOURCE=$sourceTree" "-DVIBEKORD_OBS_IMPORT_LIB=$root/obs.lib"
    cmake --build "$root/build"
    Get-ChildItem "$obs/bin/64bit" -Filter '*.dll' | Copy-Item -Destination "$root/build"
    ctest --test-dir "$root/build" --output-on-failure
    $crt = Get-ChildItem (Join-Path $env:VCToolsRedistDir 'x64') -Directory -Filter 'Microsoft.VC*.CRT' |
        Select-Object -First 1
    if (!$crt) { throw 'MSVC x64 redistributable DLLs are required' }
    python "$capture/stage-windows-runtime.py" --redist $crt.FullName --obs-root $obs --helper "$root/build/vibekord-capture.exe"

    $notices = New-Item -ItemType Directory -Force "$capture/runtime/share/licenses/native-obs"
    Copy-Item "$sourceTree/COPYING" "$notices/COPYING"
    tar.exe -xf "$root/$deps" -C $notices licenses
    Get-ChildItem "$obs" -Recurse -File | Where-Object {
        $_.Name -match '^(LICENSE|COPYING|NOTICE)(\.[a-z]+)?$' -and $_.FullName -notmatch '[/\\]obs-browser[/\\]'
    } | ForEach-Object {
        $relative = [IO.Path]::GetRelativePath($obs.FullName, $_.FullName)
        $destination = Join-Path $notices $relative
        $null = New-Item -ItemType Directory -Force (Split-Path $destination)
        Copy-Item $_.FullName $destination
    }
    Set-Content "$notices/SOURCE.txt" "OBS Studio $version. The matching OBS and Vibekord helper sources and build scripts accompany the official release."
    $null = New-Item -ItemType Directory -Force "$desktop/dist"
    $sourceBundle = New-Item -ItemType Directory "$root/source-bundle"
    Copy-Item "$root/$sources","$root/$recipes","$capture/CMakeLists.txt","$capture/stage-windows-runtime.py","$capture/stage-release-obs-windows.ps1","$capture/src","$capture/tests" $sourceBundle -Recurse
    tar.exe -czf "$desktop/dist/native-obs-windows-sources.tar.gz" -C $sourceBundle .
} finally {
    Remove-Item -Recurse -Force $root
}
