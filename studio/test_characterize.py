"""Timing tables are derived from actual analog transitions for each load."""
import csv
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import characterize as arc
import engine
import server


def waveform(invert=True,offset=60):
    def edge(t,center,width):
        return max(0,min(1,(t-center)/width+.5))
    result=[]
    for t in range(0,13001,2):
        x=edge(t,2000,100)-edge(t,8000,100)
        y=edge(t,2000+offset,200)-edge(t,8000+offset,100)
        result.append([t,x,1-y if invert else y])
    return result


class Characterize(unittest.TestCase):
    def test_trigger_polarity_and_output_thresholds(self):
        for invert in (True,False):
            edges=arc.analyze(waveform(invert),60,1,False)
            a,b=(edges[k] for k in (("fall","rise") if invert else ("rise","fall")))
            self.assertEqual((a["trigger"],b["trigger"]),("rise","fall"))
            self.assertEqual((a["delay"],b["delay"]),(60,60))
            self.assertEqual((a["transition"],b["transition"]),(120,60))
            self.assertEqual(a["input"],[-30,0,30])
            self.assertEqual(a["output"],[0,60,120])
        self.assertEqual(arc.analyze(waveform(offset=-10),60,1,False)["fall"]["delay"],-10)

    def test_reject_constant_glitch_and_wrong_slew(self):
        rows=waveform()
        with self.assertRaises(ValueError):
            arc.analyze(rows,100,1,False)
        rows[1250][2]=1
        with self.assertRaises(ValueError):
            arc.analyze(rows,60,1,False)
        for r in rows:
            r[2]=1
        with self.assertRaises(ValueError):
            arc.analyze(rows,60,1,False)

    def test_duplicate_timestamp_requires_identical_voltages(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/"sample.dat"
            rows="0 0 0 0\n19e-9 0 3.79825004e-7 0\n"
            path.write_text(rows+"19e-9 0 3.79825036e-7 0\n")
            self.assertEqual(len(arc.read_rows(path,True)),2)
            for last in ("19e-9 0 0.7 0","18e-9 0 0 0"):
                path.write_text(rows+last+"\n")
                with self.assertRaises(ValueError):
                    arc.read_rows(path,True)

    def test_reject_invalid_axes_before_netlisting(self):
        lib=server.catalog()
        options=dict(slews=[500,5],loads=[1000,.1])
        cfg=arc.settings(lib["inv"]["test"],options,engine.CORNERS)
        self.assertEqual(cfg["slews"],[5,500])
        self.assertEqual(cfg["loads"],[.1,1000])
        with patch.object(engine,"netlist") as netlist:
            for opt in (None,{},dict(slews=[]),dict(slews=[4.9]),dict(slews=[501]),dict(loads=[True]),
                        dict(loads=[.09]),dict(loads=[1001]),dict(loads=[float("nan")]),dict(loads=[1,1.0]),
                        dict(loads=list(range(1,9))),dict(slews=["5p"]),dict(temp=-41),dict(vdd=2),
                        dict(corner="bad"),dict(extra=1)):
                with self.subTest(opt=opt),self.assertRaises(ValueError):
                    engine.run(Path("."),lib["inv"],"table",options={**options,**opt} if opt else opt)
            netlist.assert_not_called()

    def test_unmatched_layout_and_no_transitions(self):
        lib=server.catalog()
        with tempfile.TemporaryDirectory() as tmp,patch.object(engine,"netlist",return_value="net"), \
                patch.object(engine,"extract",return_value={"count":0}),patch.object(arc,"run") as run:
            args=dict(options=dict(slews=[30],loads=[20]))
            result=engine.run(Path(tmp),lib["inv"],"table_post",**args)
            self.assertIn("skipped",result["table"])
            run.assert_not_called()
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            cell=lib["nand2"]
            cell["test"]["b"]=0
            result=engine.run(work,cell,"table","nand2",lib,**args)["table"]
            self.assertIn("error",result["pre"]["r0c0"])
            with (work/"timingtable.csv").open() as f:
                row=next(csv.DictReader(f))
                self.assertEqual(row["status"],"ERROR")
                self.assertEqual(row["fixed_inputs"],"B=0")
                self.assertFalse(row["cell_fall_ps"])
            with zipfile.ZipFile(work/"timingtable.zip") as z:
                rows=list(csv.reader(z.read("tables/pre/cell_fall_ps.csv").decode().splitlines()))
                self.assertEqual(rows[1],["30",""])

    def test_native_tables_share_layout_and_cancel_preserves_results(self):
        name="finger_inv"
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"RUNS",Path(tmp)):
            info=server.process("open",dict(name=name))
            args=dict(name=name,revision=info["revision"],mode="table_post",job="lab",
                      options=dict(slews=[100,30],loads=[5,20,80],temp=27))
            with patch.object(engine,"extract",wraps=engine.extract) as extract:
                saved=server.process("run",args)
                extract.assert_called_once()
            self.assertEqual(saved["cell"],info["cell"])
            self.assertTrue(saved["results"]["lvs"]["match"])
            t=saved["results"]["table"]
            self.assertEqual(t["config"]["slews"],[30,100])
            for side in ("pre","post"):
                self.assertEqual(len(t[side]),6)
                for edge in arc.EDGES:
                    a,b=[t[side][k][edge] for k in ("r0c0","r0c2")]
                    self.assertGreater(b["delay"],a["delay"])
                    self.assertGreater(b["transition"],a["transition"])
                    self.assertEqual(b["input"],[-15,0,15])
            folder=server.RUNS/name
            files={f:(folder/f).read_bytes() for f in [*arc.EXPORTS,"status.json"]}
            with zipfile.ZipFile(folder/"timingtable.zip") as z:
                self.assertIsNone(z.testzip())
                self.assertEqual(z.read("timingtable.csv"),files["timingtable.csv"])
                self.assertEqual(z.read("timingtable.html"),files["timingtable.html"])
                self.assertEqual(len([p for p in z.namelist() if p.startswith("tables/")]),12)
                grid=list(csv.reader(z.read("tables/delta/rise_transition_ps.csv").decode().splitlines()))
                self.assertEqual(grid[0][1:],["5","20","80"])
                self.assertEqual([row[0] for row in grid[1:]],["30","100"])
                diff=t["post"]["r1c2"]["rise"]["transition"]-t["pre"]["r1c2"]["rise"]["transition"]
                self.assertAlmostEqual(float(grid[2][3]),diff)
                with (folder/"timingtable.csv").open() as f:
                    rows=list(csv.DictReader(f))
                self.assertEqual(len(rows),12)
                self.assertTrue(all(r["file"] in z.namelist() and r["status"]=="OK" for r in rows))
            with patch.object(engine,"invoke",side_effect=lambda *a:server.stop_sweep(dict(job="lab")) and ""), \
                    patch.object(engine,"netlist",return_value=".subckt design IN OUT VDD VSS\n.ends"):
                self.assertEqual(server.process("run",dict(args,mode="table")),{"stopped":True})
            self.assertTrue(all((folder/f).read_bytes()==blob for f,blob in files.items()))
            self.assertIsNone(server.ACTIVE_SWEEP)
