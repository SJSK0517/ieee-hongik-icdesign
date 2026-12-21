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
                self.assertGreater(r["post"]["parasitics"]["outputFf"],0)
                self.assertAlmostEqual(r["post"]["tran"][-1][0],9,places=3)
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

    def test_six_ports(self):
        def pair(c):
            c["devices"] += [dict(d,x=d["x"]+400) for d in c["devices"]]
            c["wires"] += [[x+400,y,u+400,v] for x,y,u,v in c["wires"]]
            c["wires"] += [[260,y,600,y] for y in (-270,10)]
            c["rects"] += [[k,x+400,y,u+400,v] for k,x,y,u,v in c["rects"]]
            # Only the well and the two power rails span both cells.
            c["rects"] += [[k,u,y,x+400,v] for k,x,y,u,v in c["rects"]
                           if x<400 and (k=="nwell" or (k=="metal1" and y in (25,773)))]
            c["pins"] = [["A_1","pulse",60,-130],["Y_1","probe",300,-130],
                         ["A_2","low",460,-130],["Y_2","out",700,-130],
                         ["VPWR","power",200,-270],["VGND","ground",200,10]]
            c["labels"] = [[n,"metal1",x,305] for n,x in
                           [("A_1",52),("Y_1",278),("A_2",452),("Y_2",678)]]
            c["labels"] += [["VPWR","metal1",131,798],["VGND","metal1",130,50]]
        r=self.execute(mutate=pair)
        self.assertEqual(r["drc"]["count"],0)
        self.assertTrue(r["lvs"]["match"],r["lvs"])
        self.assertEqual(r["sim"]["signals"],{"pulse":"A_1","probe":"Y_1"})
        self.assertEqual(r["post"]["signals"],r["sim"]["signals"])
        self.assertGreater(r["sim"]["tphl"],0)

    def test_pin_validation(self):
        for name in ("in","1bad","a;quit","bad name","a\nb",""):
            with self.assertRaises(ValueError):
                self.execute(mutate=lambda c:c["pins"].append([name,"io",0,0]))

    def test_drc_region(self):
        r=self.execute(mode="drc",mutate=lambda c:c["rects"].append(["metal1",410,50,415,140]))
        self.assertGreater(r["drc"]["count"],0)
        self.assertIn([410,50,415,140],[e["box"] for e in r["drc"]["issues"]])

    def test_width_mismatch(self):
        r=self.execute(mode="lvs",mutate=lambda c:c["devices"][0].update(w=1.5))
        self.assertFalse(r["lvs"]["match"])
        self.assertIn("delta=",r["lvs"]["detail"])

    def test_wire_open(self):
        r=self.execute(mode="lvs",mutate=lambda c:c["rects"].remove(["viali",114,295,134,315]))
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
