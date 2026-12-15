"""Compile the freestanding programs, then bind their DWARF rows to the binary."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from elftools.elf.elffile import ELFFile
from harbor import generate

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
OUT = Path("programs")
OUT.mkdir(exist_ok=True)


def tool(name):
    for path in [os.getenv(name.upper().replace(".", "_")), shutil.which(name),
                 Path("C:/Program Files/LLVM/bin") / (name + ".exe"),
                 *(shutil.which(f"{name}-{v}") for v in range(23, 14, -1))]:
        if path and Path(path).is_file():
            return str(path)
    raise SystemExit(f"Install LLVM with {name} and RISC-V support")


def source_map(binary, source):
    rows = []
    with binary.open("rb") as f:
        elf = ELFFile(f)
        dwarf = elf.get_dwarf_info()
        for cu in dwarf.iter_CUs():
            program = dwarf.line_program_for_CU(cu)
            if not program:
                continue
            prev = None
            for entry in program.get_entries():
                curr = entry.state
                if curr is None:
                    continue
                if prev and prev.line and prev.address < curr.address:
                    filename = program["file_entry"][prev.file - 1].name.decode()
                    if Path(filename).name == source.name:
                        rows.append([prev.address, curr.address, prev.line])
                prev = None if curr.end_sequence else curr
    assert rows, "Missing source locations"
    return dict(sha256=hashlib.sha256(binary.read_bytes()).hexdigest(),
                file=source.name, source=source.read_text(encoding="utf8"), rows=sorted(rows))


def build(name, source=None):
    source = source or Path(f"firmware/{name}.c")
    flags = ["--target=riscv32-unknown-elf", "-Ifirmware", "-march=rv32i", "-mabi=ilp32",
             "-ffreestanding", "-nostdlib", "-g", "-gdwarf-4", "-O1",
             "-fno-unroll-loops", "-mno-relax", "-msmall-data-limit=0",
             "-fdebug-compilation-dir=.", "-fno-ident"]
    with tempfile.TemporaryDirectory() as tmp:
        objects = []
        for path in [Path("firmware/start.S"), source]:
            obj = Path(tmp) / (path.stem + ".o")
            subprocess.run([tool("clang"), *flags, "-c", path, "-o", obj], check=True)
            objects.append(obj)
        elf = OUT / f"{name}.elf"
        subprocess.run([tool("ld.lld"), "-m", "elf32lriscv", "--no-relax",
                        "-T", "firmware/link.ld", *objects, "-o", elf], check=True)
    mapping = source_map(elf, source)
    (OUT / f"{name}.json").write_text(json.dumps(mapping, indent=2) + "\n",
                                      encoding="utf8", newline="\n")
    print(name, mapping["sha256"], len(mapping["rows"]), "C ranges")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="Build a freestanding C file as programs/local.elf")
    args = parser.parse_args()
    if args.source:
        build("local", args.source.resolve(strict=True))
    else:
        generate()
        for program in ["harbor", "repeat", "tiles"]:
            build(program)
