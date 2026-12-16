"""Real-tool regression tests. Uses temporary directories, never writes to cells/."""
import json
import tempfile
import unittest
from pathlib import Path

import engine
import server


class Flow(unittest.TestCase):
    def execute(self, name="inv", mode="all", mutate=None):
        cell=json.loads((engine.BASE/"cells"/(name+".json")).read_text())
        if mutate:
            mutate(cell)
        with tempfile.TemporaryDirectory() as d:
            work=Path(d)
            result=engine.run(work,cell,mode)
            if mode=="all":
                for f in ("design.mag","design.gds","design.sch","extracted.spice","tran.raw","compare.out"):
                    self.assertGreater((work/f).stat().st_size,0)
            return result

    def test_full_flow(self):
        for name in ("inv","nand2"):
            with self.subTest(name=name):
                r=self.execute(name)
                self.assertEqual(r["drc"]["count"],0)
                self.assertTrue(r["lvs"]["match"])
                s=r["sim"]
                self.assertGreater(s["tphl"],0)
                self.assertGreater(s["tplh"],0)
                self.assertAlmostEqual(s["dc"][0][2],1.8,places=2)
                self.assertAlmostEqual(s["dc"][-1][2],0,places=2)
                self.assertAlmostEqual(s["tran"][-1][0],9,places=3)

    def test_nand_b_low(self):
        r=self.execute("nand2","sim",lambda c:c["test"].update(b=0))
        self.assertGreater(min(p[2] for p in r["sim"]["dc"]),1.7)
        self.assertIsNone(r["sim"]["tplh"])

    def test_drc_region(self):
        r=self.execute(mode="drc",mutate=lambda c:c["rects"].append(["metal1",410,50,415,140]))
        self.assertGreater(r["drc"]["count"],0)
        self.assertIn([410,50,415,140],[e["box"] for e in r["drc"]["issues"]])

    def test_width_mismatch(self):
        r=self.execute(mode="lvs",mutate=lambda c:c["devices"][0].update(w=1.5))
        self.assertFalse(r["lvs"]["match"])
        self.assertIn("delta=",r["lvs"]["detail"])

    def test_wire_open(self):
        r=self.execute(mode="lvs",mutate=lambda c:c["rects"].pop(16))
        self.assertFalse(r["lvs"]["match"])

    def test_floating_gate(self):
        r=self.execute(mode="sim",mutate=lambda c:c["wires"].pop(7))
        self.assertIn("error",r["net"])
        self.assertNotIn("tran",r["sim"])

    def test_schema(self):
        for name in ("../inv","x.cmd","a b"):
            with self.assertRaises(ValueError):
                server.process("open",{"name":name})
        with self.assertRaises(ValueError):
            self.execute(mode="drc",mutate=lambda c:c["rects"][0].__setitem__(0,"invalid_layer"))


if __name__=="__main__":
    unittest.main(verbosity=2)
