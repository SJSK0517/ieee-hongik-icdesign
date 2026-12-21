"""Compare two actual simulations without touching the user's saved cells."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import engine
import server


class PostLayout(unittest.TestCase):
    def test_capacitance_at_output(self):
        caps=engine.capacitance("C0 OUT n1 12a\nC1 N2 out 0.002p\nC2 x y 2f\n"
                                "C3 n1 OUT 1e-15\nC4 OUT OUT 1f\nC5 OUT VSS 0\nCL OUT 0 20f","out")
        self.assertEqual(caps,{"count":4,"outputFf":3.012,"terms":[["N2",2],["n1",1.012]]})
        with self.assertRaises(ValueError):
            engine.capacitance("X0 OUT IN VSS VSS sky130_fd_pr__nfet_01v8","OUT")

    def test_two_decks_independent_port_order_and_results(self):
        cell=server.catalog()["inv"]
        cell["labels"].reverse()
        cell["test"].update(load=12,vdd=1.6,rise=45,corner="ss")
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"CELLS",Path(tmp)), \
                patch.object(server,"RUNS",Path(tmp)/"runs"):
            saved=server.process("save",dict(name="lab",cell=cell))
            data=server.process("run",dict(name="lab",revision=saved["revision"],mode="post"))
            self.assertTrue(data["results"]["lvs"]["match"])
            a,b=data["results"]["sim"],data["results"]["post"]
            self.assertEqual(a["signals"],b["signals"])
            self.assertGreater(b["dc"][0][2],1.5)
            self.assertLess(b["dc"][-1][2],.1)
            self.assertNotEqual(a["tran"],b["tran"])
            self.assertTrue(server.POST_FILES.issubset(data["files"]))
            path=server.RUNS/"lab"
            pre,post=[(path/f).read_text() for f in ("test.cir","post.test.cir")]
            for deck in (pre,post):
                self.assertIn("sky130.lib.spice ss",deck)
                self.assertIn("CL OUT 0 12f",deck)
                self.assertIn("PULSE(0 1.6 1n 45p 45p",deck)
            self.assertIn(".subckt design VSS VDD OUT IN",post)
            self.assertIn("XU port0 port1 out in design",post)
            self.assertNotRegex((path/"extracted.spice").read_text(),r"(?m)^C\d+\s")
            self.assertRegex(post,r"(?m)^C\d+\s")
            self.assertEqual(server.process("open",dict(name="lab"))["results"],data["results"])
            # A failed retry for the same revision must not offer stale traces.
            with patch.object(engine,"run",return_value={"lvs":{"match":False,"debug":[]}}):
                retry=server.process("run",dict(name="lab",revision=saved["revision"],mode="lvs"))
            self.assertNotIn("post",retry["results"])
            self.assertFalse(set(retry["files"])&server.POST_FILES)

    def test_mismatched_layout_has_no_post_trace(self):
        cell=server.catalog()["inv"]
        cell["devices"][0]["w"]=1.5
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            result=engine.run(work,cell,"post")
            self.assertFalse(result["lvs"]["match"])
            self.assertIn("tran",result["sim"])
            self.assertIn("skipped",result["post"])
            self.assertFalse(any(work.glob("post.*")))
