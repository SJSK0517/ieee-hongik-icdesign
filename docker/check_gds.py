# KLayout batch macro. gds_path is supplied with -rd by smoke.py.
import pya

layout=pya.Layout()
layout.read(gds_path)
top=layout.top_cell()
if top is None or top.name!="design" or top.bbox().empty():
    raise RuntimeError("Missing or empty design")
print("KLayout GDS OK",top.name,layout.cells(),"cells",top.bbox())
