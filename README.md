# ieee-hongik-icdesign

**Hongik IC Lab**은 SKY130A 기반 풀커스텀 IC 설계를 실습하는 로컬 웹 앱입니다. 회로도와 레이아웃을 같은 셀에 저장하고, 파형과 검증 리포트를 한 창에서 확인할 수 있습니다.

| 작업 | 도구 | 결과 |
| --- | --- | --- |
| 회로도 편집과 넷리스트 생성 | 웹 편집기, Xschem | SCH, SPICE |
| DC 스윕과 과도 해석 | ngspice | 입출력 파형, 전파 지연 |
| 레이아웃 편집과 DRC | 웹 편집기, Magic | 오류 위치, MAG, GDSII |
| 회로도와 레이아웃 비교 | Netgen LVS | 핀, 연결, 소자 속성 비교 |

## 실행

설계 도구와 PDK는 별도로 설치해야 합니다. 테스트한 환경은 Ubuntu 24.04, Python 3.12, Xschem 3.4.4, ngspice 42, Magic 8.3.715, Netgen LVS 1.5.133입니다. Python 패키지 추가 설치는 필요 없습니다.

- `xschem`, `ngspice`, `netgen-lvs`는 PATH에서 실행할 수 있어야 합니다.
- Magic은 `~/ieee-tools/bin/magic`을 사용합니다.
- `$PDK_ROOT/sky130A` 아래에 공정 기술 파일과 `sky130_fd_pr` 소자 라이브러리가 필요합니다. 기본 PDK_ROOT는 `~/ieee-pdk/ff08`입니다.

Windows에서는 WSL의 `Ubuntu-24.04` 배포판에 위 환경을 준비한 뒤 저장소 루트의 [studio.cmd](studio.cmd)를 실행합니다. Linux 또는 WSL 터미널에서는 저장소 루트에서 다음 명령을 실행합니다.

```bash
python3 -B studio/server.py
```

[로컬 작업 화면](http://127.0.0.1:8766/)에서 `inv` 또는 `nand2`를 복제하고 **전체 실행**을 누릅니다. [실습 가이드](studio/README.md)에서 파형 측정 및 DRC·LVS 오류 재현 방법을 확인할 수 있습니다.

## 개발

- [studio/ui](studio/ui)에는 브라우저 편집기와 파형 뷰어가 있습니다.
- [studio/server.py](studio/server.py)는 셀과 실행 결과를 관리하고 [studio/engine.py](studio/engine.py)는 설계 도구를 호출합니다.
- [studio/cells](studio/cells)의 JSON 파일이 편집 원본입니다. `studio/results/`는 실행 시 만들어지며 Git에서 제외됩니다.
- 저장소 루트에서 `python3 -B studio/test_flow.py`를 실행하면 실제 설계 도구로 예제와 오류 검출을 테스트합니다.

현재 범위는 단일 계층 1.8 V CMOS 실습입니다. 시뮬레이션은 회로도 기준이며 레이아웃 추출은 LVS에 사용합니다.
