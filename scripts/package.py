#!/usr/bin/env python3
"""Builds the release zip on this computer: the mod needs an installed game to build, so CI cannot.

python3 scripts/package.py [-p:GameDir=... and other dotnet arguments]
"""
import json, shutil, subprocess, sys, zipfile
from pathlib import Path

root = Path(__file__).resolve().parent.parent
dll = root / "mod/bin/Release/netstandard2.1/NuclearOptionAwacs.dll"
# By name: dist/token.js holds this computer's token and must never travel.
files = [
    dll, "dist/index.html", "dist/build.js",
    "voice/serve.py", "voice/share.py", "voice/there.py", "voice/bakeoff.py", "voice/pyproject.toml", "voice/uv.lock",
    "start.sh", "start.bat", "start.mjs", "README.md", "CHANGELOG.md", "LICENSE",
]


def run(*command):
    subprocess.run([shutil.which(command[0]) or command[0], *command[1:]], cwd=root, check=True)


run("pnpm", "build")
# Without debug information the DLL names no folder of this computer. From scratch, or the last build would stay.
run("dotnet", "build", "-c", "Release", "mod", "--no-incremental", "-p:DebugType=none", *sys.argv[1:])

home = str(Path.home())
for file in files:
    data = (root / file).read_bytes()
    if home.encode() in data or home.encode("utf-16-le") in data:
        sys.exit(f"{file} contains your home folder: not packaged")

version = json.loads((root / "package.json").read_text())["version"]
target = root / f"release/NuclearOption-AWACS-{version}.zip"
target.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
    for file in files:
        name = dll.name if file == dll else file
        # From the file, so start.sh stays executable.
        archive.write(root / file, f"NuclearOption-AWACS/{name}")
print(target)
