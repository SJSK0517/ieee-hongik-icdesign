"""Reusable symbol views and bounded, acyclic schematic references."""
import re
import pcell

CELL_NAME = r"[A-Za-z][A-Za-z0-9_]{0,31}"
INSTANCE_NAME = re.compile(r"X[A-Za-z0-9_]{1,31}")
KINDS = ("block", "inv", "tg", "latch", "dff")
SIDES = ("left", "right", "top", "bottom")


def pin_role(row, test):
    if len(row) == 4:
        return row[1]
    return {"IN":"pulse", "OUT":"probe", "VDD":"power", "VSS":"ground",
            "B":"high" if test.get("b",1) else "low"}.get(row[0].upper(), "io")


# getcell rotates clockwise. R90 here means counter-clockwise in layout coordinates.
ORIENT = {"R0":"", "R90":"270", "R180":"180", "R270":"90",
          "MX":"v", "MY":"h", "MXR90":"90v", "MYR90":"90h"}


def validate_instances(c, physical):
    instances = c.get("placements" if physical else "instances", [])
    if not isinstance(instances, list) or len(instances) > 128:
        raise ValueError("인스턴스 목록 오류 · 최대 128개")
    used = set()
    for inst in instances:
        allowed = {"name","cell","x","y","params","orient" if physical else "flip"}
        if not isinstance(inst, dict) or set(inst) - allowed:
            raise ValueError("인스턴스 형식 오류")
        name = inst["name"]
        if not INSTANCE_NAME.fullmatch(name) or re.fullmatch(r"XM\d+", name, re.I):
            raise ValueError("인스턴스 이름은 X로 시작해야 합니다. XM + 숫자는 MOS 전용입니다.")
        if name.upper() in used:
            raise ValueError(f"중복 인스턴스 {name}")
        used.add(name.upper())
        if not re.fullmatch(CELL_NAME, inst["cell"]) or type(inst.get("flip", False)) is not bool:
            raise ValueError("참조 셀 이름 또는 방향 오류")
        if "params" in inst:
            pcell.spec(inst["cell"],inst["params"])
        if physical and inst.get("orient","R0") not in ORIENT:
            raise ValueError("레이아웃 회전·반전 방향 오류")


def validate(c):
    validate_instances(c, False)
    validate_instances(c, True)
    spec = c.get("symbol", {})
    if not isinstance(spec,dict) or set(spec) - {"kind","pins"} or spec.get("kind","block") not in KINDS:
        raise ValueError("심볼 형식 오류")
    order = spec.get("pins", [])
    names = {p[0] for p in c["pins"]}
    if not isinstance(order,list) or len(order) > len(names):
        raise ValueError("심볼 핀 목록 오류")
    for name,side in order:
        if name not in names or side not in SIDES:
            raise ValueError("심볼 핀 이름 또는 위치 오류")
        names.remove(name)


def symbol(name, c):
    """The cell's pin order is the SPICE contract. Display order is independent."""
    spec = c.get("symbol", {})
    default = {"d_latch":"latch", "dff":"dff", "tg":"tg"}.get(c["test"].get("bench"))
    kind = spec.get("kind", default or ("inv" if name == "inv" else "block"))
    roles = {p[0]:pin_role(p,c["test"]) for p in c["pins"]}
    sides = dict(spec.get("pins", []))
    for pin,role in roles.items():
        sides.setdefault(pin, {"power":"top","ground":"bottom","clock":"bottom","clock_b":"bottom",
                               "out":"right","probe":"right"}.get(role, "left"))
    groups = {side:[p for p in sides if sides[p] == side] for side in SIDES}
    # Half-dimensions, on a ten-unit grid. Leave room for clock and supply labels.
    w,h = {"inv":(50,40), "tg":(80,60)}.get(kind,(90,70))
    w = max(w, 30 + 25 * (max(len(groups[s]) for s in ("top","bottom"))-1))
    h = max(h, 30 + 20 * (max(len(groups[s]) for s in ("left","right"))-1))
    ports = []
    for pin,role in roles.items():
        side = sides[pin]
        group = groups[side]
        i = group.index(pin)
        if side in ("left","right"):
            x = (-1 if side=="left" else 1)*(w+20)
            y = 40*i - 20*(len(group)-1)
        else:
            x = 50*i - 10*((5*(len(group)-1)+1)//2)
            y = (-1 if side=="top" else 1)*(h+20)
        ports.append(dict(name=pin, role=role, side=side, x=x, y=y))
    return dict(kind=kind, w=w, h=h, ports=ports, order=list(sides),
                children=[i["cell"] for i in c.get("instances",[])], mos=len(c["devices"]))


def has_layout(cell):
    return any(cell.get(k) for k in ("rects","paths","vias","placements"))


def resolve(name, top, library, physical=False):
    """Return reachable definitions once. Bound costs even for repeated subtrees."""
    found, costs = {}, {}
    field="placements" if physical else "instances"
    def walk(key, c, path):
        if key in path:
            raise ValueError("순환 참조 · " + " → ".join(path+[key]))
        if key in costs:
            return costs[key]
        cost, depth = 1+len(c["devices"]), 1
        for inst in c.get(field, []):
            child = inst["cell"]
            if physical:
                if child not in library or not has_layout(library[child]):
                    raise ValueError(f"{key} / {inst['name']} · {child} 레이아웃이 비어 있습니다.")
            elif child not in library or not library[child]["pins"]:
                raise ValueError(f"{key} / {inst['name']} · {child} 셀이나 핀이 없습니다.")
            if len(path) >= 15:
                raise ValueError("지원하는 계층 깊이는 16단계입니다.")
            found[child] = library[child]
            count, levels = walk(child, found[child], path+[key])
            cost += count + inst.get("params",{}).get("nf",1)-1
            depth = max(depth, levels+1)
            if cost > 4096 or depth > 16:
                raise ValueError("계층이 너무 큽니다. 최대 16단계, 전개 후 4096개입니다.")
        costs[key] = (cost,depth)
        return costs[key]
    walk(name,top,[])
    if len({n.lower() for n in found}) != len(found):
        raise ValueError("SPICE 하위 셀 이름은 대소문자로만 구분할 수 없습니다.")
    return found


def direction(kind, role):
    # Both pass-gate terminals can source or sink current independently of
    # which one the standalone testbench happens to drive.
    if kind=="tg" and role in ("pulse","probe"):
        return "inout"
    return {"out":"out","probe":"out","power":"inout","ground":"inout","io":"inout"}.get(role, "in")


def xschem_symbol(name, c):
    sym = symbol(name,c)
    w,h = sym["w"],sym["h"]
    lines = ["v {xschem version=3.4.4 file_version=1.2}", "G {}",
             'K {type=subcircuit\nformat="@name @pinlist @symname"\ntemplate="name=X1"}',
             "V {}", "S {}", "E {}"]
    standard=all((p["y"]==0 if p["side"] in ("left","right") else p["x"]==0)
                 for p in sym["ports"])
    if sym["kind"]=="inv" and standard:
        lines += [f"L 4 {-w} {-h} {w-14} 0 {{}}",f"L 4 {w-14} 0 {-w} {h} {{}}",
                  f"L 4 {-w} {-h} {-w} {h} {{}}",f"A 4 {w-7} 0 7 0 360 {{}}",
                  f"L 4 0 {-h} 0 -17 {{}}",f"L 4 0 {h} 0 17 {{}}"]
    else:
        lines.append(f"P 4 5 {-w} {-h} {w} {-h} {w} {h} {-w} {h} {-w} {-h} {{}}")
    lines.append(f"T {{@name}} {-w} {-h-14} 0 0 0.22 0.22 {{}}")
    if sym["kind"]=="tg":
        lines += ["P 4 5 -24 -22 24 22 24 -22 -24 22 -24 -22 {}",
                  "L 4 -34 0 -24 0 {}", "L 4 24 0 34 0 {}", "L 4 0 -24 0 -13 {}",
                  "A 4 0 -10 3 0 360 {}", "L 4 0 13 0 24 {}"]
    else:
        center=-17 if sym["kind"]=="inv" and standard else 0
        lines.append(f"T {{{name}}} {center} 0 0 0 0.28 0.28 {{hcenter=true vcenter=true}}")
    for port in sym["ports"]:
        pin,x,y = port["name"],port["x"],port["y"]
        pin_dir = direction(sym["kind"],port["role"])
        a,b = max(-w,min(w,x)),max(-h,min(h,y))
        lines.append(f"L 4 {x} {y} {a} {b} {{}}")
        lines.append(f"B 5 {x-2.5} {y-2.5} {x+2.5} {y+2.5} {{name={pin} dir={pin_dir}}}")
        tx,ty = a+(x-a)*.5,b+(y-b)*.5
        lines.append(f"T {{{pin}}} {tx:g} {ty-8:g} 0 0 0.16 0.16 {{hcenter=true vcenter=true}}")
    return "\n".join(lines)+"\n"
