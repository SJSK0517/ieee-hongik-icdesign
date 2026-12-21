"""Diagnostics must follow the native LVS run, including hierarchy and failure cases."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import engine
import server
from lvs_debug import read_debug


class LVSDebug(unittest.TestCase):
    def setUp(self):
        self.lib=server.catalog()

    def compare(self,name,passed=False):
        with tempfile.TemporaryDirectory() as tmp:
            lvs=engine.run(Path(tmp),self.lib[name],"lvs",name,self.lib)["lvs"]
            self.assertEqual(lvs["match"],passed,lvs)
            self.assertEqual(lvs["debug"],read_debug(Path(tmp)/"compare.json"))
            return next(r for r in lvs["debug"] if r["cells"]==["design","design"])

    def test_cross_cell_open_and_short(self):
        rects=self.lib["hier_dff"]["rects"]
        bridge=["metal2",2946,518,3414,562]
        rects.remove(bridge)
        broken=self.compare("hier_dff")
        self.assertEqual(broken["nets"],[7,8])
        self.assertEqual(set(broken["badNets"][0][1]),{"XMASTER/Q","XSLAVE/D"})
        rects.extend([bridge,["metal1",30,283,74,820]])
        short=self.compare("hier_dff")
        self.assertEqual(short["nets"],[7,5])
        self.assertEqual(set(short["badNets"][0][0]),{"D","VDD","CLK"})

    def test_missing_and_extra_device(self):
        items=self.lib["path_inv"]["placements"]
        n=items.pop()
        self.assertEqual(self.compare("path_inv")["badDevices"][0][1],[])
        items.extend([n,dict(n,name="XEx",x=1000)])
        extra=self.compare("path_inv")["badDevices"][0]
        self.assertEqual(extra,[[],["hc_nmosXEx"]])

    def test_fingers_change_extracted_width(self):
        self.assertEqual(self.compare("finger_inv",True)["properties"],[])
        self.lib["finger_inv"]["placements"][0]["params"]["nf"]=4
        a,b=self.compare("finger_inv")["properties"][0]
        self.assertAlmostEqual(float(dict(a["values"])["W"]),4.8)
        self.assertAlmostEqual(float(dict(b["values"])["W"]),6.4)

    def test_disconnected_port_even_with_equal_net_counts(self):
        self.lib["inv"]["rects"].remove(["viali",114,295,134,315])
        row=self.compare("inv")
        self.assertEqual(row["nets"],[4,4])
        self.assertIn(["IN",""],row["pins"])

    def test_matched_children_do_not_mask_disconnected_top_pin(self):
        for name,i in (("path_inv",1),("hier_dff",0)):
            with self.subTest(name=name):
                cell=self.lib[name]
                port,layer,_,y=cell["labels"][i]
                cell["labels"][i][2]=-100
                cell["rects"].append([layer,-130,y-30,-70,y+30])
                row=self.compare(name)
                self.assertIn([port,""],row["pins"])

    def test_optional_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"compare.json"
            self.assertEqual(read_debug(path),[])
            for bad in ("","[null]",'[{"name":"design"}]',"not json"):
                path.write_text(bad)
                self.assertEqual(read_debug(path),[])

    def test_cached_old_match_is_ignored_without_losing_other_results(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,"CELLS",Path(tmp)), \
                patch.object(server,"RUNS",Path(tmp)/"results"):
            saved=server.process("save",dict(name="inv",cell=self.lib["inv"]))
            folder=server.RUNS/"inv"
            folder.mkdir(parents=True)
            results={"lvs":{"match":True},"drc":{"count":0}}
            server.store(folder/"status.json",dict(revision=saved["revision"],results=results))
            self.assertEqual(server.process("open",dict(name="inv"))["results"],{"drc":{"count":0}})
