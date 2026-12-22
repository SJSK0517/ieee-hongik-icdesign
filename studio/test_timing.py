"""Capture timing with signed margins and independent D transitions."""
import csv
import io
import tempfile
import unittest
import zipfile
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

import engine
import server
import timing


def artificial(key,margin,delay=120):
    up=key.endswith("rise")
    setup=key.startswith("setup")
    clk=6025
    def edge(t,start,rising):
        a=max(0,min(1,(t-start+10)/20))
        return a if rising else 1-a
    data=clk+(-margin if setup else margin)
    return [[t,edge(t,data,up),edge(t,clk+delay,up==setup),edge(t,clk,True)]
            for t in range(4500,9501,5)]


class Timing(unittest.TestCase):
    def test_sign_and_capture_target(self):
        for key in timing.CASES:
            for margin in (-42,80):
                p=timing.measure(artificial(key,margin),key,margin,1)
                self.assertEqual(p["reason"],"ok")
                self.assertEqual(p["dataPs"],-margin if key.startswith("setup") else margin)
                self.assertEqual(p["delay"],120)
        self.assertEqual(timing.measure(artificial("hold_rise",-42,940),"hold_rise",-42,1)["reason"],"unstable")

    def test_reject_bad_transients(self):
        rows=artificial("setup_fall",100)
        with self.assertRaises(ValueError):
            timing.measure(rows[:-240],"setup_fall",100,1)
        with self.assertRaises(ValueError):
            timing.measure(rows,"setup_fall",90,1)
        for row in rows:
            if 6520<row[0]<6620:
                row[2]=1
        self.assertEqual(timing.measure(rows,"setup_fall",100,1)["reason"],"glitch")
        for row in rows:
            row[2]=0
        self.assertEqual(timing.measure(rows,"setup_fall",100,1)["reason"],"initial")
        for row in rows:
            row[2]=1
        self.assertEqual(timing.measure(rows,"setup_fall",100,1)["reason"],"miss")

    def test_signed_search_and_delay_limit(self):
        for step in (1,2,8):
            for limit,target in ((0,-17),(10,21)):
                case=None
                points={}
                for _ in range(7):
                    offsets=timing.refine(case,step)
                    if not offsets:
                        break
                    for x in offsets:
                        points[x]=dict(margin=x,delay=100 if x>=21 else 111,
                                       reason="miss" if x< -17 else "ok")
                    case=timing.classify(points,limit)
                self.assertLess(case["fail"],target)
                self.assertGreaterEqual(case["safe"],target)
                self.assertEqual(case["safe"]-case["fail"],step)

    def test_no_boundary_is_never_invented(self):
        for reasons,status in ((["ok"]*3,"below"),(["ok","miss","ok"],"nonmonotonic"),
                               (["miss"]*3,"invalid"),(["initial","ok","ok"],"invalid")):
            data={m:dict(margin=m,delay=30,reason=r) for m,r in zip([-1024,0,1024],reasons)}
            case=timing.classify(data,10)
            self.assertEqual(case["status"],status)
            self.assertIsNone(case["safe"])
            self.assertEqual(timing.refine(case,2),[])

    def test_validation_before_netlisting(self):
        lib=server.catalog()
        with patch.object(engine,"netlist") as run:
            with self.assertRaises(ValueError):
                engine.run(Path("."),lib["inv"],"timing")
            for options in ([],{"step":0},{"step":True},{"limit":-1},{"corner":"off"},
                            {"temp":-41},{"temp":"27"},{"vdd":1.99}):
                with self.assertRaises(ValueError):
                    engine.run(Path("."),lib["hier_dff"],"timing",options=options)
            run.assert_not_called()

    def test_native_extraction_and_trials(self):
        lib=server.catalog()
        cell=lib["hier_dff"]
        original=deepcopy(cell)
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            history=[]
            r=engine.run(work,cell,"timing_post","hier_dff",lib,options=dict(step=8),
                         progress=lambda *args:history.append(args))
            self.assertEqual(cell,original)
            self.assertTrue(r["lvs"]["match"])
            self.assertEqual(r["drc"]["count"],0)
            self.assertEqual([x[2] for x in history],list(range(8)))
            for side in ("pre","post"):
                for key in timing.CASES:
                    case=r["timing"][side]["cases"][key]
                    self.assertEqual(case["status"],"bounded")
                    self.assertEqual(case["safe"]-case["fail"],8)
                    self.assertGreater(case["nominal"],0)
                    self.assertAlmostEqual(case["maximum"],case["nominal"]*1.1,places=3)
            with zipfile.ZipFile(work/"timing.zip") as z:
                self.assertIsNone(z.testzip())
                records=list(csv.DictReader(io.StringIO(z.read("timing.csv").decode())))
                self.assertEqual(len(records),8*(5+3*3))
                self.assertIn("post/round4.cir",z.namelist())
                self.assertTrue(all(row["file"] in z.namelist() for row in records))
                self.assertEqual(z.read("timing.csv"),(work/"timing.csv").read_bytes())
