"""Small, read-only projection of Netgen's hierarchical -json report."""
import json
from itertools import zip_longest


def name(value):
    if not isinstance(value,str):
        raise ValueError("invalid Netgen name")
    return "" if value.lower().startswith("(no matching ") else value


def groups(rows):
    # A group is an equivalence class, not a set of one-to-one matches.
    return [[[name(n) for n,_ in side if name(n)] for side in (left,right)]
            for left,right in rows]


def component(pair):
    device,values=pair
    return {"name":name(device),"values":[[name(k).upper(),str(v)] for k,v in values]}


def comparison(row):
    a,b=row["name"]
    n,m=row["nets"]
    if any(type(v) is not int or v<0 for v in (n,m)):
        raise ValueError("invalid net counts")
    left,right=row.get("pins",[[],[]])
    pins=[[name(x),name(y)] for x,y in zip_longest(left,right,fillvalue="")
          if name(x).upper()!=name(y).upper()]
    return {"cells":[name(a),name(b)],"nets":[n,m],
            "badNets":groups(row.get("badnets",[])),
            "badDevices":groups(row.get("badelements",[])),
            "properties":[[component(x),component(y)] for x,y in row.get("properties",[])],
            "pins":pins}


def read_debug(path):
    # Old Netgen builds and incomplete runs can lack JSON. The text report
    # remains authoritative, even when this optional attachment is unreadable.
    try:
        if path.stat().st_size>8*1024*1024:
            return []
        rows=json.loads(path.read_text(encoding="utf-8"))
        result=[]
        for row in rows:
            item=comparison(row)
            if item["cells"]==["design","design"] or any(item[k] for k in
                    ("badNets","badDevices","properties","pins")):
                result.append(item)
        return result
    except (OSError,ValueError,TypeError,KeyError,RecursionError):
        return []
