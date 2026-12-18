"""Exercise the bundled examples without changing the student's volume."""
from pathlib import Path
import subprocess
import sys
import tempfile
import engine


def run(name):
    lib=engine.catalog(engine.BASE/"cells")
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp)
        r=engine.run(work,lib[name],"all",name,lib)
        for stage,report in r.items():
            if report.get("error"):
                for log in work.glob("*.log"):
                    print(log.name,log.read_text(errors="replace")[-1200:])
                raise RuntimeError(f"{stage} failed: {report['error']}")
        if r["drc"]["count"] or not r["lvs"]["match"]:
            raise RuntimeError((r["drc"],r["lvs"]))
        s=r["sim"]
        if "check" in s:
            assert s["check"]["passed"],s["check"]
        else:
            assert s["dc"][0][2]>1.7 and s["dc"][-1][2]<.1
        print(name,"DRC 0 / LVS match / ngspice OK",s.get("tphl"),s.get("tplh"))
        proc=subprocess.run(["klayout","-b","-r",str(engine.BASE/"check_gds.py"),
                             "-rd","gds_path="+str(work/"design.gds")],
                            text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=60)
        print(proc.stdout[-700:])
        if proc.returncode or "KLayout GDS OK" not in proc.stdout:
            raise RuntimeError("KLayout readback failed")


if __name__=="__main__":
    for name in sys.argv[1:] or ["finger_inv","hier_dff"]:
        run(name)
