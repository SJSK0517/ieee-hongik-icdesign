"""Signed setup/hold limits of a rising-edge DFF, in ps.

Each trial is a fresh transient, including an initialization clock. Distances
increase toward the safe side for both checks. Negative hold is allowed.
"""
import csv
import math
import zipfile

from sequential import crossings

CASES=("setup_rise","setup_fall","hold_rise","hold_fall")
SPAN=1024
SETTLE=900
OBSERVE=3000


def settings(test,options,corners):
    if test.get("bench")!="dff" or not isinstance(options,dict):
        raise ValueError("DFF 상승 에지 테스트벤치를 선택하세요.")
    cfg=dict(corner=options.get("corner",test["corner"]),vdd=options.get("vdd",test["vdd"]),
             temp=options.get("temp",27),step=options.get("step",2),limit=options.get("limit",10))
    if cfg["corner"] not in corners:
        raise ValueError("공정 코너 오류")
    for k,lo,hi in (("vdd",1.2,1.98),("temp",-40,125)):
        if type(cfg[k]) not in (int,float) or not lo<=cfg[k]<=hi:
            raise ValueError(f"{k} 허용 범위 {lo} ~ {hi}")
    if type(cfg["step"]) is not int or cfg["step"] not in (1,2,8):
        raise ValueError("경계 간격은 1, 2, 8 ps 중 선택하세요.")
    if type(cfg["limit"]) is not int or cfg["limit"] not in (0,5,10,20):
        raise ValueError("CLK → Q 지연 증가 허용치를 확인하세요.")
    return cfg


def data_shape(key,margin,t):
    """D crosses at CLK - setup or CLK + hold. Both transitions have equal slew."""
    before,after=(0,t["vdd"]) if key.endswith("rise") else (t["vdd"],0)
    rise=t["rise"]
    if key.startswith("setup"):
        points=[0,before]
        start=6000-margin
    else:
        # Initialize Q to the opposite of the bit to be held. Prepare the
        # target while CLK is high, well before the second rising edge.
        points=[0,after,"3100p",after,f"{3100+rise}p",before]
        start=6000+margin
    return " ".join(map(str,[*points,f"{start}p",before,f"{start+rise}p",after]))


def stimulus(t,batch,step):
    v,r=t["vdd"],t["rise"]
    commands=[f"VIN in 0 PWL(0 0 6n 0 6.05n {v})",
              f"VCLK clk 0 PULSE(0 {v} 2n {r}p {r}p {2000-r}p 4n)",
              f"CL out 0 {t['load']}f",".control","set numdgt=12","set wr_singlescale"]
    # Reuse the parsed models, not the state of the previous transient.
    for key,margin,stem in batch:
        commands.extend([f"alter @vin[pwl] = [ {data_shape(key,margin,t)} ]",
                         f"tran 2p 9500p 4500p {min(step,2)}p",
                         f"wrdata {stem}.dat v(in) v(out) v(clk)","destroy all"])
    return "\n".join(commands+["quit",".endc",".end",""])


def read_rows(path):
    if not path.is_file():
        raise ValueError("ngspice가 측정 파형을 만들지 못했습니다.")
    rows=[]
    for line in path.read_text().splitlines():
        vs=list(map(float,line.split()))
        if len(vs)!=4 or not all(map(math.isfinite,vs)):
            raise ValueError("ngspice 파형 값 오류")
        vs[0]*=1e12
        rows.append(vs)
    return rows


def measure(rows,key,margin,vdd):
    """Rows are time in ps, D, Q, CLK. Never count an aborted transient as a failure."""
    mid=vdd/2
    rise=key.endswith("rise")
    setup=key.startswith("setup")
    target=rise if setup else not rise
    clk=[t for t,up in crossings(rows,3,mid) if up]
    data=list(crossings(rows,1,mid))
    if len(clk)!=1 or len(data)!=1 or data[0][1]!=rise:
        raise ValueError("측정 구간의 CLK와 D 전이를 확인하세요.")
    c=clk[0]
    d=data[0][0]-c
    if abs(((-d) if setup else d)-margin)>.02 or rows[0][0]>c-1200 or rows[-1][0]<c+OBSERVE:
        raise ValueError("D 전이 시점 또는 측정 구간 오류")
    def correct(v,bit):
        return v>=.8*vdd if bit else v<=.2*vdd
    events=[(x-c,up) for x,up in crossings(rows,2,mid) if x<=c+OBSERVE]
    initialized=all(correct(row[2],not target) for row in rows if row[0]<c)
    settled=all(correct(row[2],target) for row in rows if c+SETTLE<=row[0]<=c+OBSERVE)
    event=next((x for x,up in events if x>=0 and up==target),None)
    reason="ok"
    if not initialized:
        reason="initial"
    elif event is None:
        reason="miss"
    elif len(events)!=1:
        reason="glitch"
    elif event>SETTLE or not settled:
        reason="unstable"
    # Preserve the transition regions for the UI. The archive keeps every
    # adaptive time step and all decisions use the original unrounded samples.
    trace=[]
    for x,a,b,clock in rows:
        dt=x-c
        if trace and dt-trace[-1][0]<16 and all(abs(val-prev)<.004 for val,prev in zip((a,b,clock),trace[-1][1:])):
            continue
        trace.append([round(dt,4),round(a,5),round(b,5),round(clock,5)])
    return dict(margin=margin,dataPs=round(d,4),delay=None if event is None else round(event,4),
                reason=reason,trace=trace)


def classify(points,limit):
    """Bracket the safe interval. Never extrapolate a limit from one side."""
    reference=points[SPAN]
    nominal=reference["delay"] if reference["reason"]=="ok" else None
    maximum=nominal*(1+limit/100) if limit and nominal is not None else None
    trials=sorted(points.values(),key=lambda p:p["margin"])
    for point in trials:
        if point["reason"]=="ok" and maximum is not None and point["delay"]>maximum:
            point["reason"]="slow"
        point["passed"]=point["reason"]=="ok"
    good=[p["margin"] for p in trials if p["passed"]]
    bad=[p["margin"] for p in trials if not p["passed"]]
    status="bounded"
    if nominal is None or any(p["reason"]=="initial" for p in trials):
        status="invalid"
    elif not bad:
        status="below"
    elif max(bad)>min(good):
        status="nonmonotonic"
    return dict(status=status,nominal=nominal,maximum=None if maximum is None else round(maximum,4),
                safe=min(good) if status=="bounded" else None,
                fail=max(bad) if status=="bounded" else None,trials=trials)


def refine(case,step):
    if case is None:
        return [-SPAN,-SPAN//2,0,SPAN//2,SPAN]
    if case["status"]!="bounded":
        return []
    lo,hi=case["fail"],case["safe"]
    if hi-lo<=step:
        return []
    return list(range(lo+max(step,(hi-lo)//4),hi,max(step,(hi-lo)//4)))


def rounds(step):
    return 1+math.ceil(math.log(512/step,4))


def characterize(folder,cell,cfg,net,prepare,invoke,advance):
    t={**cell["test"],"vdd":cfg["vdd"],"corner":cfg["corner"],"temperature":cfg["temp"]}
    folder.mkdir()
    header,signals=prepare({**cell,"test":t},net)
    cases={}
    points={k:{} for k in CASES}
    for i in range(rounds(cfg["step"])):
        batch=[(k,m,f"{k}_{m}") for k in CASES for m in refine(cases.get(k),cfg["step"])]
        if not batch:
            break
        advance(i)
        stem=f"round{i+1}"
        deck=stem+".cir"
        (folder/deck).write_text(header+stimulus(t,batch,cfg["step"]))
        invoke(folder,["ngspice","-b",deck],stem+".log")
        for key,margin,filename in batch:
            trial=measure(read_rows(folder/(filename+".dat")),key,margin,t["vdd"])
            trial["file"]=filename+".dat"
            points[key][margin]=trial
        for key in CASES:
            cases[key]=classify(points[key],cfg["limit"])
    return {"signals":signals,"cases":cases}


def run(work,cell,cfg,decks,prepare,invoke,progress):
    result={"config":cfg}
    count=rounds(cfg["step"])
    for index,(side,net) in enumerate(decks.items()):
        def advance(i):
            if progress:
                progress(str(i+1),side,index*count+i,count*len(decks))
        result[side]=characterize(work/side,cell,cfg,net,prepare,invoke,advance)
    export(work,result,cell["test"])
    return result


TRIAL_FIELDS=["source","check","data_edge","margin_ps","d_minus_clk_ps","clk_q_ps",
              "status","reason","nominal_ps","max_ps","boundary","fail_ps","safe_ps",
              "corner","vdd_v","temperature_c","load_ff","slew_ps","limit_percent","step_ps","file"]


def trial_rows(side,cases,cfg,t,prefix=""):
    for key,case in cases.items():
        for p in case["trials"]:
            yield [side,*key.split("_"),p["margin"],p["dataPs"],p["delay"],
                   "PASS" if p["passed"] else "FAIL",p["reason"],case["nominal"],
                   case["maximum"],case["status"],case["fail"],case["safe"],
                   cfg["corner"],cfg["vdd"],cfg["temp"],t["load"],t["rise"],
                   cfg["limit"],cfg["step"],prefix+side+"/"+p["file"]]


def export(work,result,t):
    cfg=result["config"]
    with (work/"timing.csv").open("w",encoding="utf-8",newline="") as f:
        writer=csv.writer(f)
        writer.writerow(TRIAL_FIELDS)
        for side in ("pre","post"):
            if side in result:
                writer.writerows(trial_rows(side,result[side]["cases"],cfg,t))
    with zipfile.ZipFile(work/"timing.zip","w",zipfile.ZIP_DEFLATED) as z:
        for name in ("timing.csv","schematic.spice","post.spice"):
            if (work/name).is_file():
                z.write(work/name,name)
        for side in ("pre","post"):
            for f in sorted((work/side).glob("*")):
                if f.is_file() and f.suffix in (".dat",".cir",".log"):
                    z.write(f,side+"/"+f.name)
