"""Transient stimulus and independent checks for the three clocked examples.
Waveform rows use ns and V. Timing is measured on analog 50% crossings.
"""
from bisect import bisect_left

MODES = {"tg", "d_latch", "dff"}
# Rising clocks at 2, 6, 10, 14 and 18 ns. Include a low-phase glitch,
# a repeated one, and data changes while the clock is high.
DATA_EDGES = (0.8, 3.3, 7.3, 11.3, 12.7, 15.3, 19.3)
STOP = 21.5

def stimulus(t,complement=False,prefix=""):
    v=t["vdd"]
    rise=t["rise"]/1000
    points=["0 0"]
    level=0
    for edge in DATA_EDGES:
        points.append(f"{edge}n {level}")
        level=v-level
        points.append(f"{edge+rise:g}n {level}")
    shape=f"2n {rise:g}n {rise:g}n {2-rise:g}n 4n"
    clocks=f"VCLK clk 0 PULSE(0 {v} {shape})"
    probes="v(in) v(out) v(clk)"
    if complement or t["bench"]=="tg":
        clocks+=f"\nVENB clkb 0 PULSE({v} 0 {shape})"
        probes+=" v(clkb)"
    return f"""VIN in 0 PWL({' '.join(points)})
{clocks}
CL out 0 {t['load']}f
.control
set numdgt=10
set wr_singlescale
tran 2p {STOP}n
write {prefix}tran.raw {probes}
wrdata {prefix}tran.dat {probes}
quit
.endc
.end
"""

def crossings(rows, column, mid):
    for a,b in zip(rows, rows[1:]):
        if (a[column]<mid) != (b[column]<mid):
            time=a[0]+(mid-a[column])*(b[0]-a[0])/(b[column]-a[column])
            yield time, b[column]>a[column]

def analyze(rows,t):
    v=t["vdd"]
    mode=t["bench"]
    mid=v/2
    times=[row[0] for row in rows]
    def at(ns):
        return rows[min(bisect_left(times,ns),len(rows)-1)]
    def bit(value):
        return 0 if value<=.2*v else 1 if value>=.8*v else None

    rising=[ns for ns,up in crossings(rows,3,mid) if up]
    if len(rising)!=5:
        raise ValueError("CLK 상승 에지 5개를 확인할 수 없습니다.")
    q_edges=list(crossings(rows,2,mid))
    samples=[]
    unexpected=[]
    delays={False:[],True:[]}
    def check(ns,expected,phase):
        row=at(ns)
        samples.append(dict(time=round(ns,3),expected=expected,actual=bit(row[2]),
                            value=round(row[2],4),phase=phase))
    if mode=="dff":
        # Do not rely on an unreset flop's initial state.
        previous=None
        for i,edge in enumerate(rising):
            expected=bit(at(edge)[1])
            check(edge+.9,expected,"capture")
            check(edge+1.85,expected,"high")
            check(edge+3,expected,"low")
            if i:
                # No wrong-direction, missing or spurious mid-rail transitions.
                events=[(x,up) for x,up in q_edges if edge<=x<edge+.9]
                if expected!=previous and len(events)==1 and events[0][1]==expected:
                    delays[bool(expected)].append(round((events[0][0]-edge)*1000,2))
                elif events or previous!=expected:
                    unexpected.append(i+1)
            previous=expected
    else:
        for i,edge in enumerate(rising):
            # EN=1 passes data. EN=0 holds on the load capacitor (TG)
            # or in the cross-coupled feedback path (static latch).
            check(edge+.85,bit(at(edge)[1]),"pass")
            check(edge+1.9,bit(at(edge+1.7)[1]),"pass")
            check(edge+3,bit(at(edge+1.7)[1]),"hold")
    stable=[]
    for i,start in enumerate(rising):
        end=rising[i+1] if i+1<len(rising) else STOP
        # Test every saved point after settling, including falling CLK.
        threshold=start+(.9 if mode=="dff" else 2.5)
        expected=bit(at(start if mode=="dff" else start+1.7)[1])
        stable.append(all(bit(r[2])==expected for r in rows[bisect_left(times,threshold):bisect_left(times,end-.001)]))
    passed=not unexpected and all(stable) and all(p["expected"] is not None and p["expected"]==p["actual"] for p in samples)
    return dict(bench=mode,passed=passed,edges=[round(x,4) for x in rising],
                samples=samples,stable=stable,unexpected=unexpected,fallPs=delays[False],risePs=delays[True])
