"""Exercise the saved cell drawings through Xschem, Magic, Netgen and ngspice."""
import json
import tempfile
import unittest
from pathlib import Path

import engine
import sequential
from build_sequential import build, CELLS


class Sequential(unittest.TestCase):
    def test_examples(self):
        for kind, count in (("tg",2),("d_latch",10),("dff",18)):
            with self.subTest(cell=kind), tempfile.TemporaryDirectory() as tmp:
                work=Path(tmp)
                c=json.loads((CELLS/(kind+".json")).read_text())
                self.assertEqual(json.loads(json.dumps(build(kind))),c)
                self.assertEqual(len(c["devices"]),count)
                r=engine.run(work,c,"all")
                self.assertEqual(r["drc"]["count"],0)
                self.assertTrue(r["lvs"]["match"],r["lvs"])
                self.assertGreater((work/"design.gds").stat().st_size,0)
                self.assertNotIn("error",r["sim"])
                check=r["sim"]["check"]
                self.assertTrue(r["post"]["check"]["passed"])
                self.assertEqual(r["post"]["signals"],r["sim"]["signals"])
                self.assertTrue(check["passed"],check)
                self.assertEqual(check["stable"],[True]*5)
                self.assertEqual([x["actual"] for x in check["samples"][::3]], [1,0,1,1,0])
                # Keep the schematic waveforms separate from the LVS netlist run.
                with tempfile.TemporaryDirectory() as ext:
                    net=(work/"extracted.spice").read_text()
                    extracted=engine.simulate(Path(ext),c,net)["check"]
                    self.assertTrue(extracted["passed"],extracted)
                    self.assertEqual([p["actual"] for p in extracted["samples"]],
                                     [p["actual"] for p in check["samples"]])
                rows=r["sim"]["tran"]
                self.assertEqual(len(rows[0]),5 if kind=="tg" else 4)
                if kind=="tg":
                    self.assertLess(max(abs(a[3]+a[4]-1.8) for a in rows),.01)
                if kind=="dff":
                    self.assertEqual(len(check["risePs"]),1)
                    self.assertEqual(len(check["fallPs"]),2)
                    self.assertTrue(all(0<t<900 for t in check["risePs"]+check["fallPs"]))
                    # A glitch between the fixed sample points must fail.
                    for row in rows:
                        if 8.5 < row[0] < 8.6:
                            row[2]=1.8
                    self.assertFalse(sequential.analyze(rows,c["test"])["passed"])
                else:
                    self.assertEqual([x["actual"] for x in check["samples"][1::3]], [0,1,0,0,1])

    def test_wrong_enable(self):
        c=build("tg")
        c["pins"][3][1]="low"
        with tempfile.TemporaryDirectory() as temp:
            result=engine.run(Path(temp),c,"sim")
            self.assertIn("ENB",result["sim"]["error"])


if __name__=="__main__":
    unittest.main(verbosity=2)
