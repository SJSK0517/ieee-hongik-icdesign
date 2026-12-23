"""Exercise the bundled examples without changing the student's volume."""
from pathlib import Path
import subprocess
import sys
import tempfile
import engine
import liberty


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
        s,post=r["sim"],r["post"]
        assert post["parasitics"]["outputFf"]>0 and (work/"post.tran.raw").stat().st_size>0
        print(name,"post-layout",post["parasitics"]["count"],"capacitors")
        if "check" in s:
            assert s["check"]["passed"],s["check"]
            assert post["check"]["passed"],post["check"]
        else:
            assert s["dc"][0][2]>1.7 and s["dc"][-1][2]<.1
            assert post["tphl"]>s["tphl"] and post["tplh"]>s["tplh"]
        print(name,"DRC 0 / LVS match / ngspice OK",s.get("tphl"),s.get("tplh"))
        proc=subprocess.run(["klayout","-b","-r",str(engine.BASE/"check_gds.py"),
                             "-rd","gds_path="+str(work/"design.gds")],
                            text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=60)
        print(proc.stdout[-700:])
        if proc.returncode or "KLayout GDS OK" not in proc.stdout:
            raise RuntimeError("KLayout readback failed")
    if name=="hier_dff":
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            data=engine.run(work,lib[name],"timing",name,lib,options={"step":8})["timing"]
            cases=data["pre"]["cases"]
            assert len(cases)==4 and all(c["status"]=="bounded" and c["safe"]-c["fail"]==8
                                         for c in cases.values())
            assert (work/"timing.zip").is_file()
            print(name,"Setup / Hold", {k:c["safe"] for k,c in cases.items()})
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            grid=engine.run(work,lib[name],"timing_grid",name,lib,corners=["ss","ff"],
                            voltages=[1.8],temperatures=[27],options={"step":8})["timingGrid"]
            assert all(c["valid"]==2 for c in grid["worst"]["pre"].values())
            assert grid["worst"]["pre"]["setup_rise"]["keys"]==["ss"]
            assert all((work/f"timinggrid.{ext}").is_file() for ext in ("csv","zip"))
            print(name,"PVT Setup / Hold SS and FF verified")
        # Work only on the in-memory copy of the packaged sample.
        lib[name]["rects"].remove(["metal2",2946,518,3414,562])
        with tempfile.TemporaryDirectory() as tmp:
            lvs=engine.run(Path(tmp),lib[name],"lvs",name,lib)["lvs"]
            assert lvs["match"] is False,lvs
            top=next(r for r in lvs["debug"] if r["cells"]==["design","design"])
            assert any(set(b)=={"XSLAVE/D","XMASTER/Q"} for a,b in top["badNets"]),top
            print(name,"LVS Debug detected disconnected latch pins")
    if name in ("finger_inv","hier_dff"):
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            table=engine.run(work,lib[name],"table",name,lib,options={"slews":[30,100],"loads":[5,80]})["table"]
            assert all("error" not in item for item in table["pre"].values())
            assert table["pre"]["r0c0"]["rise"]["delay"]<table["pre"]["r0c1"]["rise"]["delay"]
            assert table["pre"]["r0c0"]["fall"]["trigger"]=="rise"
            assert all((work/f"timingtable.{ext}").is_file() for ext in ("html","csv","zip"))
            print(name,"2 x 2 Slew x Load and offline report OK")
            model=liberty.publish(work,name,lib[name],table)["pre"]
            assert model["status"]=="verified" and model["grid"]==4 and model["midpoints"]==1,model
            assert (work/"pre.lib").is_file() and (work/"opensta.zip").is_file()
            print(name,"OpenSTA verification OK",model)
    if name=="finger_inv":
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            r=engine.run(work,lib[name],"sweep",name,lib,corners=["ff","ss"],
                         voltages=[1.62,1.98],temperatures=[-40,125])
            runs=r["sweep"]["pre"]
            assert len(runs)==8 and all(x["status"]=="DONE" for x in runs.values())
            assert runs["ss_v0_t0"]["tphl"]>runs["ff_v0_t0"]["tphl"]
            assert runs["ss_v0_t0"]["tphl"]!=runs["ss_v0_t1"]["tphl"]
            assert runs["ss_v0_t0"]["tphl"]!=runs["ss_v1_t0"]["tphl"]
            assert (work/"corners.zip").is_file()
            print(name,"PVT sweep 2 x 2 x 2 OK")


if __name__=="__main__":
    for name in sys.argv[1:] or ["finger_inv","hier_dff"]:
        run(name)
