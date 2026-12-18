"""Check via arrays and multilayer connections through native SKY130A extraction."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import engine
import server
from test_layout import readback


class Vias(unittest.TestCase):
    def setUp(self):
        self.lib=server.catalog()
        self.inv=self.lib["path_inv"]
        self.via=dict(type="via1",x=120,y=-60,cols=2,rows=1)

    def test_geometry_and_limits(self):
        self.assertEqual(list(engine.via_rects(self.via)),[
            ["metal1",73,-82,167,-38],["metal2",73,-82,167,-38],
            ["via1",81,-74,109,-46],["via1",131,-74,159,-46]])
        for bad in (dict(type="unknown"),dict(x=2.5),dict(rows=True),dict(cols=9),
                    dict(y=20000),dict(rows=0),dict(extra=1)):
            with self.subTest(bad=bad),self.assertRaises(ValueError):
                engine.validate(dict(self.inv,vias=[dict(self.via,**bad)]))
        for vias in ("via1",[{}],[self.via]*601,[dict(self.via,rows=8,cols=8)]*38):
            with self.assertRaises(ValueError):
                engine.validate(dict(self.inv,vias=vias))

    def test_via_only_child_save_reopen_and_move(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"CELLS",Path(tmp)),patch.object(server,"RUNS",Path(tmp)/"runs"):
            child=dict(self.inv,devices=[],instances=[],paths=[],rects=[],placements=[],
                       pins=[],wires=[],labels=[],vias=[self.via])
            server.process("save",dict(name="cut",cell=child))
            parent=dict(child,vias=[],placements=[dict(name="X1",cell="cut",x=0,y=0)])
            saved=server.process("save",dict(name="parent",cell=parent))
            opened=server.process("open",dict(name="cut"))
            self.assertEqual(opened["cell"]["vias"],[self.via])
            self.assertEqual(saved["layouts"]["cut"]["rects"],list(engine.via_rects(self.via)))
            opened["cell"]["vias"][0]["x"]+=100
            server.process("save",opened)
            self.assertNotEqual(saved["revision"],server.process("open",dict(name="parent"))["revision"])

    def test_array_drc(self):
        vias=[dict(self.via,x=500*i,y=0,type=kind,rows=8,cols=8)
              for i,kind in enumerate(("polycont","viali","via1"))]
        cell=dict(self.inv,placements=[],paths=[],labels=[],vias=vias)
        with tempfile.TemporaryDirectory() as tmp:
            result=engine.run(Path(tmp),cell,"drc","array",self.lib)
            self.assertEqual(result["drc"]["count"],0,result["drc"])

    def routed(self,layer,cuts):
        cell=deepcopy(self.inv)
        # Move the crossover outside the devices so even a poly bridge has clearance.
        cell["paths"][4:]=[
            dict(layer="metal1",width=40,points=[[220,200],[220,300],[350,300]]),
            dict(layer=layer,width=34,points=[[350,300],[350,510]]),
            dict(layer="metal1",width=40,points=[[350,510],[220,510],[220,650]])]
        cell["labels"][1]=["OUT","metal1",290,510]
        cell["vias"]=[dict(type=k,x=350,y=y,rows=1,cols=1) for y in (300,510) for k in cuts]
        return cell

    def test_via_lvs_and_gds(self):
        for layer,cuts in (("metal2",["via1"]),("locali",["viali"]),("poly",["viali","polycont"])):
            cell=self.routed(layer,cuts)
            with self.subTest(layer=layer),tempfile.TemporaryDirectory() as tmp,tempfile.TemporaryDirectory() as fresh:
                result=engine.run(Path(tmp),cell,"lvs","bridge",self.lib)
                self.assertEqual(result["drc"]["count"],0,result["drc"])
                self.assertTrue(result["lvs"]["match"],result["lvs"])
                count,pins,lvs=readback(Path(tmp),Path(fresh))
                self.assertEqual(count,0)
                self.assertEqual(pins,{"IN","OUT","VDD","VSS"})
                self.assertTrue(lvs["match"],lvs)

    def test_missing_via_is_open(self):
        cell=self.routed("metal2",["via1"])
        cell["vias"].pop()
        with tempfile.TemporaryDirectory() as tmp:
            result=engine.run(Path(tmp),cell,"lvs","bridge",self.lib)
            self.assertEqual(result["drc"]["count"],0)
            self.assertFalse(result["lvs"]["match"])
