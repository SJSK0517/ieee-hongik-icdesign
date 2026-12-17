"""Real hierarchical DRC, native file export, GDS readback and LVS regressions."""
from copy import deepcopy
from pathlib import Path
import re
import shutil
import tempfile
import unittest
import zipfile

import build_layout
import engine
import hierarchy
import server


def gds_uses(path):
    """Read structure and reference names directly from binary GDS records."""
    raw=path.read_bytes()
    cells={}
    i=0
    while i<len(raw):
        size=int.from_bytes(raw[i:i+2],"big")
        if size<4 or i+size>len(raw):
            raise ValueError("Invalid GDS record")
        code=raw[i+2]
        if code in (6,18):  # STRNAME / SNAME
            name=raw[i+4:i+size].rstrip(b"\x00").decode("ascii")
            if code==6:
                cells[name]=[]
                current=name
            else:
                cells[current].append(name)
        i+=size
    return cells


def readback(source,work):
    # The GDS stores labels. Restore their Magic port status before LVS.
    for f in ("design.gds","schematic.spice"):
        shutil.copyfile(source/f,work/f)
    script="""drc off
gds flatten false
gds read design.gds
load design
select top cell
expand
port makeall
drc style drc(full)
drc on
drc check
drc catchup
drc count total
extract all
ext2spice lvs
ext2spice hierarchy on
ext2spice -o extracted.spice
quit -noprompt
"""
    out=engine.invoke(work,[engine.MAGIC,"-dnull","-noconsole","-rcfile",
                            str(engine.TECH/"magic/sky130A.magicrc")],"readback.log",script)
    count=int(re.search(r"Total DRC errors found: (\d+)",out)[1])
    net=(work/"extracted.spice").read_text()
    pins=set(re.search(r"^\.subckt design (.+)$",net,re.M)[1].split())
    return count,pins,engine.compare(work)


class Layout(unittest.TestCase):
    def setUp(self):
        self.lib=server.catalog()
        self.top=self.lib["hier_dff"]

    def test_physical_hierarchy(self):
        for key,model in build_layout.designs().items():
            with self.subTest(cell=key),tempfile.TemporaryDirectory() as tmp:
                cell=self.lib[key]
                self.assertEqual(cell,model)
                self.assertTrue(all(box[0] in ("metal1","metal2","viali","via1") for box in cell["rects"]))
                self.assertEqual({(p["cell"],p["name"]) for p in cell["placements"]},
                                 {(p["cell"],p["name"]) for p in cell["instances"]})
                work=Path(tmp)
                r=engine.run(work,cell,"all",key,self.lib)
                self.assertEqual(r["drc"]["count"],0)
                self.assertTrue(r["lvs"]["match"],r["lvs"])
                self.assertTrue(r["sim"]["check"]["passed"])
                self.assertEqual([p["actual"] for p in r["sim"]["check"]["samples"][::3]],[1,0,1,1,0])
                uses=gds_uses(work/"design.gds")
                latch="hc_hier_latch" if key=="hier_dff" else "design"
                self.assertCountEqual(uses[latch],["hc_inv","hc_inv","hc_tg","hc_tg"])
                if key=="hier_dff":
                    self.assertCountEqual(uses["design"],[latch,latch,"hc_inv"])
                with zipfile.ZipFile(work/"magic.zip") as z:
                    self.assertIsNone(z.testzip())
                    self.assertEqual(set(z.namelist()),{n+".mag" for n in uses})
                    self.assertIn(b"transform -1 0 2200 0 1 0",z.read(latch+".mag"))
                with tempfile.TemporaryDirectory() as ext:
                    check=engine.simulate(Path(ext),cell,(work/"extracted.spice").read_text())["check"]
                    self.assertTrue(check["passed"])
                with tempfile.TemporaryDirectory() as fresh:
                    count,pins,lvs=readback(work,Path(fresh))
                    self.assertEqual(count,0)
                    self.assertEqual(pins,{p[0] for p in cell["pins"]})
                    self.assertTrue(lvs["match"],lvs)

    def test_interstage_open(self):
        self.top["rects"].remove(["metal2",2946,518,3414,562])
        with tempfile.TemporaryDirectory() as tmp:
            r=engine.run(Path(tmp),self.top,"lvs","hier_dff",self.lib)
            self.assertEqual(r["drc"]["count"],0)
            self.assertFalse(r["lvs"]["match"])

    def test_clock_shorted_to_supply(self):
        self.top["rects"].append(["metal1",53,283,97,992])
        self.top["rects"].append(["via1",61,956,89,984])
        with tempfile.TemporaryDirectory() as tmp:
            r=engine.run(Path(tmp),self.top,"lvs","hier_dff",self.lib)
            self.assertFalse(r["lvs"]["match"])

    def test_leaf_drc_and_physical_revision(self):
        doc=deepcopy(self.top)
        doc.pop("instances")  # test the layout dependency independently
        rev=server.version("hier_dff",doc,self.lib)
        self.lib["inv"]["rects"].append(["metal1",365,340,370,420])
        self.assertNotEqual(rev,server.version("hier_dff",doc,self.lib))
        with tempfile.TemporaryDirectory() as tmp:
            r=engine.run(Path(tmp),doc,"drc","hier_dff",self.lib)
            self.assertGreater(r["drc"]["count"],0)
            # A violation inside XA occurs in both latch placements.
            x={i["box"][0] for i in r["drc"]["issues"]}
            self.assertTrue({1725,4485}.issubset(x))

    def test_native_transforms(self):
        item=deepcopy(self.top)
        item.update(rects=[],labels=[],placements=[])
        for i,op in enumerate(hierarchy.ORIENT):
            item["placements"].append(dict(name=f"X{i}",cell="inv",x=1900*i,y=-100,orient=op))
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            engine.run(work,item,"drc","hier_dff",self.lib)
            uses=re.findall(r"use hc_inv\s+X(\d+)\ntimestamp \d+\ntransform (.*)",(work/"design.mag").read_text())
            expected=[(1,0,0,1),(0,-1,1,0),(-1,0,0,-1),(0,1,-1,0),
                      (1,0,0,-1),(-1,0,0,1),(0,1,1,0),(0,-1,-1,0)]
            self.assertEqual(len(uses),len(expected))
            for i,transform in uses:
                a,b,c,d=expected[int(i)]
                self.assertEqual(list(map(int,transform.split())),[a,b,int(i)*1900,c,d,-100])

    def test_guard_placements(self):
        for child in ("missing","hier_dff"):
            bad=deepcopy(self.lib)
            bad["hier_latch"]["placements"][0]["cell"]=child
            with self.assertRaises(ValueError):
                hierarchy.resolve("hier_dff",self.top,bad,physical=True)
        for update in (dict(name="XMASTER"),dict(orient="bad"),dict(x=12.7),dict(cell="../inv")):
            bad=deepcopy(self.top)
            bad["placements"][1].update(update)
            with self.assertRaises(ValueError):
                engine.validate(bad)


if __name__=="__main__":
    unittest.main(verbosity=2)
