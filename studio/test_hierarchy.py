"""Exercise hierarchy edits, Xschem subcircuits and independent physical layouts."""
import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import engine
import hierarchy
import server
from build_hierarchy import example


class Hierarchy(unittest.TestCase):
    def setUp(self):
        self.lib=server.catalog()
        self.top=self.lib["tg_dff"]

    def test_reusable_cells(self):
        for key,count,expected in (("tg_latch",8,[1,0,1,1,0]),("tg_dff",18,[1,0,1,1,0])):
            with self.subTest(cell=key),tempfile.TemporaryDirectory() as tmp:
                work=Path(tmp)
                cell=self.lib[key]
                self.assertEqual(cell,example(key))
                self.assertFalse(cell["devices"])
                r=engine.run(work,cell,"all",key,self.lib)
                self.assertNotIn("net",r)
                self.assertEqual(r["drc"]["count"],0)
                self.assertTrue(r["lvs"]["match"],r["lvs"])
                self.assertGreater((work/"design.gds").stat().st_size,0)
                self.assertTrue(r["sim"]["check"]["passed"])
                self.assertTrue(r["post"]["check"]["passed"])
                self.assertEqual([s["actual"] for s in r["sim"]["check"]["samples"][::3]],expected)
                net=(work/"schematic.spice").read_text()
                self.assertEqual(net.count(".subckt hc_inv "),1)
                self.assertEqual(net.count(".subckt hc_tg "),1)
                self.assertEqual(net.count(" hc_tg\n"),2)
                if key=="tg_dff":
                    self.assertEqual(net.count(".subckt hc_tg_latch "),1)
                    self.assertEqual(net.count(" hc_tg_latch\n"),2)
                    self.assertIn("XMASTER D ",net)
                    self.assertIn("XSLAVE ",net)
                    self.assertIn("XCLK CLK ",net)
                with zipfile.ZipFile(work/"xschem.zip") as z:
                    self.assertIsNone(z.testzip())
                    for child in ["design","hc_tg","hc_inv"]+(["hc_tg_latch"] if key=="tg_dff" else []):
                        self.assertIn(child+".sym",z.namelist())
                        self.assertIn(child+".sch",z.namelist())
                physical=(work/"extracted.spice").read_text()
                self.assertEqual(physical.count("sky130_fd_pr__"),count)
                with tempfile.TemporaryDirectory() as tmp2:
                    check=engine.simulate(Path(tmp2),cell,physical)["check"]
                    self.assertTrue(check["passed"])
                    self.assertEqual([p["actual"] for p in check["samples"]], [p["actual"] for p in r["sim"]["check"]["samples"]])

    def test_open_interstage_wire(self):
        self.top["wires"].pop(1)
        with tempfile.TemporaryDirectory() as tmp:
            result=engine.run(Path(tmp),self.top,"sim")
            self.assertIn("error",result["net"])
            self.assertNotIn("tran",result["sim"])

    def test_referenced_mos_changes_lvs(self):
        self.lib["inv"]["devices"][0]["w"]=2.5
        with tempfile.TemporaryDirectory() as tmp:
            r=engine.run(Path(tmp),self.top,"lvs","tg_dff",self.lib)
            self.assertFalse(r["lvs"]["match"])
            self.assertIn("delta=",r["lvs"]["detail"])

    def test_guards(self):
        for name in ("../a","z","X1;","XM1","XMASTER"):
            with self.subTest(name=name),self.assertRaises(ValueError):
                bad=copy.deepcopy(self.top)
                bad["instances"][1]["name"]=name
                engine.validate(bad)
        for child in ("missing","tg_dff"):
            with self.subTest(child=child),self.assertRaises(ValueError):
                bad=copy.deepcopy(self.lib)
                bad["tg_latch"]["instances"][0]["cell"]=child
                hierarchy.resolve("tg_dff",bad["tg_dff"],bad)

    def test_symbol_order(self):
        cell=self.lib["tg"]
        cell["symbol"]={"kind":"block","pins":[["ENB","left"],["A","left"]]}
        engine.validate(cell)
        pins=hierarchy.symbol("tg",cell)["ports"]
        self.assertEqual([p["name"] for p in pins],[p[0] for p in cell["pins"]])
        self.assertLess(pins[3]["y"],pins[0]["y"])
        self.assertEqual(len({(p["x"],p["y"]) for p in pins}),len(pins))
        cell["symbol"]["pins"].append(["ENB","bottom"])
        with self.assertRaises(ValueError):
            engine.validate(cell)

    def test_save_reopen_and_invalidate(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,"CELLS",Path(tmp)), patch.object(server,"RUNS",Path(tmp)/"runs"):
            for key in ["tg","inv","tg_latch","tg_dff"]:
                server.process("save",dict(name=key,cell=self.lib[key]))
            top=server.process("open",dict(name="tg_dff"))
            self.assertEqual(top["cell"],self.top)
            path=server.RUNS/"tg_dff"
            path.mkdir(parents=True)
            server.store(path/"status.json",dict(revision=top["revision"],results={"drc":{"count":0}}))
            self.assertTrue(server.process("open",dict(name="tg_dff"))["results"])
            leaf=server.process("open",dict(name="tg"))
            leaf["cell"]["devices"][0]["w"]=1.8
            server.process("save",leaf)
            self.assertFalse(server.process("open",dict(name="tg_dff"))["results"])
            with self.assertRaises(ValueError):
                server.process("save",top)
            leaf=server.process("open",dict(name="tg"))
            leaf["cell"]["instances"]=[{"name":"X1","cell":"tg_dff","x":0,"y":0}]
            with self.assertRaises(ValueError):
                server.process("save",leaf)
            self.assertNotIn("instances",json.loads((server.CELLS/"tg.json").read_text()))
            leaf=server.process("open",dict(name="tg"))
            leaf["cell"]["pins"]=[]
            with self.assertRaises(ValueError):
                server.process("save",leaf)


if __name__=="__main__":
    unittest.main(verbosity=2)
