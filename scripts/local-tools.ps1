# Dot-source from the repository root to use the optional workstation cache.
$project = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $project '.tools'
if (Test-Path -LiteralPath "$tools/cargo/bin/rustup.exe") {
    $env:CARGO_HOME = "$tools/cargo"
    $env:RUSTUP_HOME = "$tools/rustup"
    $env:Path = "$tools/cargo/bin;$env:Path"
}
if (Test-Path -LiteralPath "$tools/wasm-bindgen.exe") {
    $env:Path = "$tools;$env:Path"
}
if (Test-Path -LiteralPath "$tools/python/elftools") {
    $env:PYTHONPATH = "$tools/python;$env:PYTHONPATH"
}
if (Test-Path -LiteralPath 'C:/Program Files/LLVM/bin') {
    $env:Path = "C:/Program Files/LLVM/bin;$env:Path"
}
