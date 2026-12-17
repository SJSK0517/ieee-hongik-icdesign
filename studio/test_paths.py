"""Exercise saved paths through Magic, GDS readback, Netgen and ngspice."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import engine
import server
from test_layout import gds_uses, readback


class Paths(unittest.TestCase):
    def setUp(self):
        self.lib=server.catalog()
        self.inv=self.lib["path_inv"]

    def test_width_and_grid(self):
        p=dict(layer="metal1",width=15,points=[[-100,0],[20,0],[20,-80]])
        self.assertEqual(list(engine.path_rects(p)),
                         [["metal1",-107,-7,28,8],["metal1",13,-87,28,8]])
        for bad in (dict(width=0),dict(width=1.1),dict(width=True),dict(width=10001),
                    dict(layer="via1"),dict(points=[[1,2]]),dict(points=[[1,2],[1,2]]),
                    dict(points=[[0,1],[2,3]]),dict(points=[[0,0],[0,20000]])):
            with self.subTest(bad=bad),self.assertRaises(ValueError):
                engine.validate(dict(self.inv,paths=[dict(p,**bad)]))

    def test_reopen_path_only_layout(self):
        child=dict(self.inv,placements=[],instances=[],labels=[],rects=[])
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,"CELLS",Path(tmp)), patch.object(server,"RUNS",Path(tmp)/"runs"):
            server.process("save",dict(name="child",cell=child))
            parent=dict(child,paths=[],placements=[dict(name="X1",cell="child",x=0,y=0)])
            server.process("save",dict(name="parent",cell=parent))
            before=server.process("open",dict(name="parent"))
            self.assertEqual(before["layouts"]["child"]["rects"],list(engine.layout_rects(child)))
            opened=server.process("open",dict(name="child"))
            self.assertEqual(opened["cell"]["paths"],self.inv["paths"])
            opened["cell"]["paths"][0]["width"]=60
            server.process("save",opened)
            self.assertNotEqual(before["revision"],server.process("open",dict(name="parent"))["revision"])

    def test_four_terminal_mos(self):
        for name,w in (("nmos",1),("pmos",2)):
            with self.subTest(name=name),tempfile.TemporaryDirectory() as tmp:
                folder=Path(tmp)
                cell=self.lib[name]
                self.assertEqual([p[:2] for p in cell["labels"]],[[k,"metal1"] for k in "DGSB"])
                r=engine.run(folder,cell,"lvs",name,self.lib)
                self.assertEqual(r["drc"]["count"],0)
                self.assertTrue(r["lvs"]["match"],r["lvs"])
                net=(folder/"extracted.spice").read_text()
                self.assertIn(f"sky130_fd_pr__{name[0]}fet_01v8",net)
                self.assertIn(f"w={w} l=0.15",net)

    def test_routed_inverter(self):
        self.assertFalse(self.inv["rects"])
        with tempfile.TemporaryDirectory() as tmp,tempfile.TemporaryDirectory() as fresh:
            folder=Path(tmp)
            r=engine.run(folder,self.inv,"all","path_inv",self.lib)
            self.assertEqual(r["drc"]["count"],0)
            self.assertTrue(r["lvs"]["match"],r["lvs"])
            self.assertGreater(r["sim"]["dc"][0][2],1.7)
            self.assertLess(r["sim"]["dc"][-1][2],0.1)
            self.assertCountEqual(gds_uses(folder/"design.gds")["design"],["hc_nmos","hc_pmos"])
            count,pins,lvs=readback(folder,Path(fresh))
            self.assertEqual(count,0)
            self.assertEqual(pins,{"IN","OUT","VDD","VSS"})
            self.assertTrue(lvs["match"],lvs)

    def test_break_and_narrow_path(self):
        for fault in ("open","narrow"):
            with self.subTest(fault=fault),tempfile.TemporaryDirectory() as tmp:
                cell=deepcopy(self.inv)
                if fault=="open":
                    cell["paths"][4]["points"][1][1]=515
                else:
                    cell["paths"][4]["width"]=5
                r=engine.run(Path(tmp),cell,"lvs","path_inv",self.lib)
                if fault=="open":
                    self.assertFalse(r["lvs"]["match"])
                else:
                    self.assertGreater(r["drc"]["count"],0)
