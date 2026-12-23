"""Build the Linux lab from Git and pack an offline Windows pilot ZIP."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import tarfile
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TAG = "hongik-ic-lab:sky130a-0.19.0"
IMAGE = "hongik-ic-lab.tar"
LAUNCHERS = ("Start_Design_Environment.bat", "Stop_Design_Environment.bat")
SOURCES = ("Dockerfile", ".dockerignore", "compose.yaml", ".gitattributes",
           "README.md", "CHANGELOG.md", "studio.cmd", *LAUNCHERS, "docker", "studio")


def run(*cmd, **kwargs):
    return subprocess.run(cmd, cwd=ROOT, check=True, **kwargs)


def package(out, revision, prebuilt):
    if out.exists() or out.suffix.lower() != ".zip":
        raise SystemExit("Choose a new .zip file for output.")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        source = work / "source.tar"
        # Exclude uncommitted designs and results, including edits to sample cells.
        tree = run("git", "rev-parse", "--verify", revision + "^{tree}",
                   stdout=subprocess.PIPE, text=True).stdout.strip()
        run("git", "archive", "-o", str(source), tree, "--", *SOURCES)
        if not prebuilt:
            with source.open("rb") as stream:
                run("docker", "build", "--platform", "linux/amd64", "-t", TAG, "-", stdin=stream)
        run("docker", "run", "--rm", "--network", "none", "--platform", "linux/amd64",
            "--pull", "never", TAG, "python3", "smoke.py")
        image = work / IMAGE
        run("docker", "image", "save", "-o", str(image), TAG)
        digest = hashlib.sha256()
        with image.open("rb") as f:
            for chunk in iter(lambda: f.read(1024 * 1024), b""):
                digest.update(chunk)
        with tarfile.open(source) as files:
            def read(name):
                return files.extractfile(name).read()

            launchers = {name: read(name).replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
                         for name in LAUNCHERS}
            if TAG.encode() not in read("compose.yaml") or TAG.encode() not in launchers[LAUNCHERS[0]]:
                raise SystemExit("Image tag differs from Compose or launcher.")
            latest=read("CHANGELOG.md").decode().split("\n## ",1)[1].split()[0]
            if latest!=TAG.rsplit("-",1)[1]:
                raise SystemExit("Update CHANGELOG.md to match the image version.")
            with zipfile.ZipFile(out, "x", zipfile.ZIP_DEFLATED, compresslevel=3) as bundle:
                for name, data in launchers.items():
                    bundle.writestr(name, data)
                bundle.writestr("compose.yaml", read("compose.yaml"))
                bundle.writestr("START_HERE.txt", b"\xef\xbb\xbf" + read("docker/STUDENT.md").replace(b"\n", b"\r\n"))
                bundle.writestr("NOTICES.md", read("docker/NOTICES.md"))
                bundle.writestr("CHANGELOG.md", read("CHANGELOG.md"))
                bundle.writestr("SHA256SUMS.txt", f"{digest.hexdigest()}  {IMAGE}\n")
                bundle.writestr("lab-source.tar", source.read_bytes())
                bundle.write(image, IMAGE)
        print(f"{out} ({out.stat().st_size:,} bytes) from tree {tree}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--revision", default="HEAD", help="Git revision with the classroom samples")
    parser.add_argument("--prebuilt", action="store_true", help="Use an existing image built from this revision")
    args = parser.parse_args()
    package(args.output.resolve(), args.revision, args.prebuilt)
