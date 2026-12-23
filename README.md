# ieee-hongik-icdesign

**v0.19.0** · [버전별 릴리스 노트](CHANGELOG.md) · [파형 뷰어 사용법](studio/README.md#파형-뷰어)

**Hongik IC Lab**은 SKY130A 기반 풀커스텀 IC 설계를 실습하는 로컬 웹 앱입니다. 회로도와 레이아웃을 같은 셀에 저장하고, 파형과 검증 리포트를 한 창에서 확인할 수 있습니다.

| 작업 | 도구 | 결과 |
| --- | --- | --- |
| 계층 회로도 편집과 심볼 생성 | 웹 편집기, Xschem | SCH, SYM, 계층 SPICE |
| DC 스윕과 과도 해석 | ngspice | 입출력·클록 파형, 전파 지연, DFF 동작 검증 |
| 계층 레이아웃 편집과 DRC | 웹 편집기, Magic | 오류 위치, 계층 MAG, GDSII |
| 회로도와 레이아웃 비교 | Netgen LVS | 핀, 연결, 소자 속성 비교 및 오류 위치 추적 |
| Post-layout | Magic, ngspice | 기생 커패시턴스를 포함한 파형 및 지연 비교 |
| PVT 비교 | SKY130A, ngspice | 공정·전압·온도를 조합한 파형, 지연과 전압 범위, CSV 및 원본 ZIP |
| DFF Setup / Hold | ngspice | D 상승·하강별 통과·실패 파형, CLK → Q 지연과 PVT별 최악 조건 |
| Slew × Load | ngspice | 출력 상승·하강 지연 및 전이 시간의 2차원 표, 셀별 파형, 오프라인 HTML |
| Liberty | OpenSTA | 회로도·레이아웃별 단일 경로 NLDM, 측정점·보간점 대조 및 재현용 ZIP |

## 학생용 Docker 시험판

Windows x64에서 Docker Desktop을 Linux 컨테이너 모드로 실행합니다. **이미지가 든 실습용 ZIP**을 전부 풀고 `Start_Design_Environment.bat`를 더블클릭하면 [실습 화면](http://127.0.0.1:3000/)이 열립니다. 실습 후 Ctrl+S로 저장하고 `Stop_Design_Environment.bat`로 종료합니다. [실습 시작 안내](docker/STUDENT.md)를 참고하세요.

- Xschem, ngspice, Magic, Netgen LVS, KLayout, OpenSTA와 SKY130A 소자 모델을 이미지에 포함합니다. 웹 편집기를 사용하며 KLayout은 GDS 확인에 배치 모드로 사용합니다.
- 한 Docker 환경에 실습 라이브러리 하나를 둡니다. `hongik-ic-lab-student` 볼륨의 `/work/cells`와 `/work/results`가 컨테이너 교체 후에도 남습니다. 예제는 처음에만 복사합니다. 기존 WSL 작업 폴더와는 분리됩니다.
- **이름 변경**은 상위 셀의 회로도와 레이아웃을 함께 갱신합니다. **삭제**한 셀은 **휴지통**에서 복원할 수 있습니다. **설계 셀 내보내기**로 저장된 셀 전체를 백업하세요.
- 이 문서 아래의 예제 링크는 WSL용입니다. Docker에서는 포트 번호를 `8766`에서 `3000`으로 바꾸면 같은 예제가 열립니다.

학생 PC에 별도 Ubuntu 배포판을 설치할 필요가 없습니다. 기본 WSL 2 방식에는 [Windows의 WSL 2와 하드웨어 가상화](https://docs.docker.com/desktop/setup/install/windows-install/)가 필요합니다. [Docker의 WSL 안내](https://docs.docker.com/desktop/features/wsl/)를 참고하세요.

[멀티핑거 인버터](http://127.0.0.1:3000/#finger_inv/wave)를 열고 **Post-layout → 겹쳐 보기**에서 오른쪽 **tPHL**을 누르세요. A와 B가 각각 Pre-sim과 Post-sim의 출력 전이에 놓입니다. 휠로 확대하고 좌우로 드래그하거나 아래 탐색 막대를 움직여 보세요. 왼쪽 위 버전 번호를 누르면 설치된 버전과 변경 이력이 표시됩니다.

**Slew × Load → 회로도 + 레이아웃 → 3 × 3 → 타이밍 표 생성**을 누르세요. 표에서 입력 전이 50 ps, 부하 20 fF를 선택하고 **차이 Δ**로 바꾸면 두 출력 파형을 비교할 수 있습니다. **OpenSTA 통과**를 확인하고 **레이아웃 .lib**와 **검증 ZIP**을 내려받으세요. [Liberty 실습](studio/README.md#liberty와-opensta)에서 측정 범위와 검증 방법을 확인하세요.

[계층형 DFF](http://127.0.0.1:3000/#hier_dff/layout)를 열고 **Setup / Hold → PVT 일괄 측정 → 회로도 + 레이아웃 → 일괄 측정 실행**을 누르세요. 공정·전압·온도를 최대 45조건까지 조합합니다. D 상승과 하강에서 각각 가장 큰 Setup과 Hold 값을 선택해 통과와 실패 파형을 비교하세요. [DFF 타이밍 실습](studio/README.md#setup--hold)에서 단일 조건 측정과 최악 조건 판정 기준을 확인할 수 있습니다.

[PVT 비교](studio/README.md#pvt-sweep)에서 공정 코너, 전원 전압과 온도를 조합해 지연을 확인할 수 있습니다. **PVT 비교 → 회로도 + 레이아웃 → 3 × 3 예시**를 누르고 우선 TT만 선택해 실행하세요. 오른쪽에서 VDD나 온도를 바꾸며 **Q ↑**와 **Q ↓**를 비교할 수 있습니다. **전체 조건 비교** 표에서 가장 빠른 파형과 느린 파형을 확대하거나 두 조건을 직접 선택하세요.

같은 코너에서 회로도와 레이아웃의 출력 파형을 겹쳐 보려면 [Post-layout](studio/README.md#post-layout)을 실행하세요. 지연 표의 **Q ↑**를 눌러 50% VDD 교차점의 시간 차이를 확인할 수 있습니다.

**[LVS Debug](studio/README.md#lvs-debug)** 에서는 Netgen 비교 후 오류 항목을 누르면 회로도와 레이아웃의 대응 위치를 확대합니다. [배선 실습용 인버터](http://127.0.0.1:3000/#path_inv/layout)를 복제해 드레인 사이의 세로 배선을 지우고 **LVS**를 눌러 보세요. 0.11.0부터 하위 셀의 핀이 일치해도 상위 포트가 끊긴 경우를 검출합니다.

0.10.0에서는 MOS마다 **바디 컨택**과 **게이트 컨택**을 따로 켜거나 끕니다. [멀티핑거 인버터](http://127.0.0.1:3000/#finger_inv/layout)를 복제하고 XN 또는 XP를 더블클릭하세요. 둘 다 끄면 각 핑거의 폴리와 소스·드레인 Metal1 접속이 남습니다. **O**로 게이트 컨택이나 바디 탭을 놓고 **P**로 연결하세요. [직접 컨택을 놓는 실습](studio/README.md#바디와-게이트-컨택-직접-놓기)에서 배선 후 DRC와 LVS를 확인합니다. 새 컨택 옵션과 탭을 저장한 셀은 0.10.0 이상에서 여세요.

**Generate All From Source** 또는 **G**로 회로도에서 초기 레이아웃을 만듭니다. [finger_inv](http://127.0.0.1:3000/#finger_inv)를 열고 **복제 → 회로도와 심볼만 복제**를 선택한 뒤 새 셀에서 **G**를 누르세요. MOS 치수와 핑거 수, 컨택 설정을 반영하고 하위 셀과 Metal1 포트를 배치합니다. [일괄 생성 실습](studio/README.md#generate-all-from-source)에서 미배선 확인과 되돌리기를 따라 해 보세요.

[Cross Probe 실습](http://127.0.0.1:3000/#hier_dff/probe)에서 소자나 배선을 클릭하면 회로도와 레이아웃 양쪽에서 빨간색으로 강조합니다. **M**으로 Mark Net을 시작하고 **Shift+클릭**으로 다른 넷을 추가하면 색으로 구분할 수 있습니다. [연결 탐색기](studio/README.md#cross-probe)에서 단자 이름을 검색하거나 미배선, 미배치, 쇼트 위치를 찾을 수 있습니다.

**Flight Line**을 켜면 회로도에서 연결된 핀 중 레이아웃에서 아직 이어지지 않은 핀을 노란 점선으로 표시합니다. 배선을 확정하거나 비아를 놓으면 남은 연결 수가 갱신됩니다. [Flight Line 실습](studio/README.md#flight-line)에서 직접 확인하세요.

**P**로 배선하거나 **O**로 비아를 놓을 때 같은 넷을 청록색으로 강조합니다. 다른 넷에 닿으면 빨간 X와 양쪽 넷 이름을 표시합니다. **사각형**으로 금속을 그릴 때도 넷을 강조하고 간격을 검사합니다. 레이아웃 상단에서 **넷 강조**, **Flight Line**, **Short 경고**, **실시간 DRC**를 각각 켜거나 끌 수 있습니다. [넷 강조와 쇼트 경고](studio/README.md#넷-강조와-쇼트-경고)와 [실시간 간격 검사](studio/README.md#실시간-간격-검사)를 참고하세요.

**metal1~metal5**로 배선할 수 있습니다. 전환점을 클릭하고 metal1에서 metal5로 바꾸면 via1~via4가 같은 위치에 생깁니다. **PgUp/PgDn**으로 한 층씩 이동할 수 있습니다. [Via와 다층 배선 실습](studio/README.md#via와-다층-배선)을 참고하세요.

업데이트할 때는 셀을 저장하고 **설계 셀 내보내기**로 백업합니다. 기존 버전을 종료한 뒤 새 ZIP을 다른 폴더에 풀어 시작합니다. 같은 Docker 환경의 기존 볼륨을 이어서 사용합니다. metal3~metal5 또는 via2~via4가 있는 셀은 0.4.0 이상에서 여세요. Windows에서 `Start_Design_Environment.bat --no-browser`를 실행하면 브라우저를 열지 않고 준비 상태를 확인할 수 있습니다.

### 강사용 이미지와 오프라인 ZIP 만들기

저장소에는 소스만 있습니다. 수업용 예제만 커밋한 상태에서 Git, Python 3.10 이상, Docker를 사용할 수 있는 PC로 저장소 루트에서 실행합니다. 최초 빌드에 인터넷 연결이 필요합니다.

```sh
python3 docker/package.py ../Hongik-IC-Lab-0.19.0-windows-amd64.zip
```

- 스크립트는 Git HEAD의 파일로 Linux AMD64 이미지를 빌드합니다. 커밋하지 않은 실습 변경과 로컬 결과는 제외합니다. 이미지에 넣을 셀 목록은 `.dockerignore`에서 관리합니다.
- 네트워크를 끈 컨테이너에서 `finger_inv`와 `hier_dff`의 시뮬레이션, DRC, LVS, GDS 읽기를 검사한 뒤 이미지 TAR, 실행 파일, 소스와 SHA-256을 묶습니다. 이미지 태그는 `compose.yaml`, 시작 BAT, 패키징 스크립트에서 함께 올리세요.
- 실행 중인 실습 환경은 `docker compose exec -T studio python3 smoke.py`로 재검사할 수 있습니다. 여기서는 임시 폴더와 이미지 안의 기본 예제를 사용합니다.
- 시험판은 로컬 사용을 전제로 합니다. 실습반에 재배포하기 전 [도구와 PDK 고지](docker/NOTICES.md)를 살펴보고, 각 패키지에 필요한 소스 제공 방식을 확인하세요. ZIP의 `lab-source.tar`에는 이 저장소의 앱과 빌드 파일이 들어 있습니다.

## Linux 또는 WSL에서 직접 실행

설계 도구와 PDK는 별도로 설치해야 합니다. 테스트한 환경은 Ubuntu 24.04, Python 3.12, Xschem 3.4.4, ngspice 42, Magic 8.3.715, Netgen LVS 1.5.133입니다. Python 패키지 추가 설치는 필요 없습니다.

- `xschem`, `ngspice`, `netgen-lvs`는 PATH에서 실행할 수 있어야 합니다.
- Magic은 `~/ieee-tools/bin/magic`을 사용합니다.
- `$PDK_ROOT/sky130A` 아래에 공정 기술 파일과 `sky130_fd_pr` 소자 라이브러리가 필요합니다. 기본 PDK_ROOT는 `~/ieee-pdk/ff08`입니다.

Windows에서는 WSL의 `Ubuntu-24.04` 배포판에 위 환경을 준비한 뒤 저장소 루트의 [studio.cmd](studio.cmd)를 실행합니다. Linux 또는 WSL 터미널에서는 저장소 루트에서 다음 명령을 실행합니다.

```bash
python3 -B studio/server.py
```

[로컬 작업 화면](http://127.0.0.1:8766/)에서 예제 셀을 선택하고 **전체 실행**을 누릅니다. 직접 수정할 때는 **복제**로 작업용 셀을 만들면 원본을 보존할 수 있습니다.

- `inv`와 `nand2`에서 DC 스윕과 전파 지연을 확인합니다.
- [Transmission gate](http://127.0.0.1:8766/#tg/wave), [D 래치](http://127.0.0.1:8766/#d_latch/wave), [상승 에지 DFF](http://127.0.0.1:8766/#dff/wave)를 같은 데이터 패턴으로 구동해 전달과 저장 동작을 비교합니다. [실습 가이드](studio/README.md)에 회로 구성, 파형 읽는 법, DRC·LVS 오류 재현 방법이 있습니다.

### MOS 인스턴스와 Path 배선

[멀티핑거 인버터](http://127.0.0.1:8766/#finger_inv/layout)에서 XN을 선택하고 **Q**를 누르면 W, L, 핑거 수를 바꿀 수 있습니다. W는 핑거 하나의 폭입니다. 예제에서 XN은 1.20 µm × 4, XP는 1.60 µm × 3으로 총 채널 폭은 모두 4.80 µm입니다. 회로도에서도 **I**로 MOS를 만들고 **레이아웃에 배치**를 누를 수 있습니다. 크기를 바꾼 뒤에는 상위 배선과 단자 위치를 확인하세요.

[Path 인버터](http://127.0.0.1:8766/#path_inv/layout)에서 **I**로 기본 NMOS·PMOS를 배치하고 **P**로 직각 배선을 그릴 수 있습니다. 오른쪽에서 폭과 레이어를 지정하고 끝점을 더블클릭해 완료합니다. **K**로 폭과 간격을 잽니다. [실습 안내](studio/README.md#mos-인스턴스와-path-배선)에서 단자 연결과 검증 방법을 확인할 수 있습니다.

### 레이아웃에서 하위 셀 재사용하기

[계층형 DFF 레이아웃](http://127.0.0.1:8766/#hier_dff/layout)의 XMASTER와 XSLAVE는 같은 [8T 래치 레이아웃](http://127.0.0.1:8766/#hier_latch/layout)을 참조합니다. 각 래치는 두 TG와 두 인버터로 구성됩니다. DFF에는 클록 반전용 인버터가 하나 더 들어갑니다.

- **I**로 저장한 레이아웃을 배치하고 **R**로 회전합니다. 일반 셀 인스턴스를 더블클릭하면 하위 셀이 열립니다. **Shift+E**로 돌아옵니다.
- 두 셀 모두 Magic DRC 오류 0건, Netgen LVS 일치입니다. GDS를 다시 읽고 검증한 결과도 같습니다. [배치와 검증 절차](studio/README.md#하위-셀로-만드는-계층형-레이아웃)를 따라 해보세요.
- **전체 실행** 후 `magic.zip`을 풀어 `design.mag`를 열면 하위 셀이 함께 로드됩니다. `design.gds`에도 같은 계층이 유지됩니다.

### 심볼로 만든 DFF

[계층형 DFF](http://127.0.0.1:8766/#tg_dff)에서 **XMASTER**를 더블클릭하면 [8T 래치](http://127.0.0.1:8766/#tg_latch)가 열립니다. 래치에서 **XIN**을 더블클릭하면 TG의 PMOS와 NMOS를 볼 수 있습니다. Shift+E로 한 단계 올라갑니다.

- `tg_latch`는 `tg` 두 개와 `inv` 두 개, `tg_dff`는 `tg_latch` 두 개와 클록 반전용 `inv` 한 개를 참조합니다.
- **심볼** 탭에서 모양과 핀 배치를 저장합니다. 상위 회로도에서 I를 눌러 셀을 놓고 W로 연결합니다.
- **전체 실행** 후 `xschem.zip`을 받으면 최상위 회로와 모든 하위 회로의 Xschem 파일이 들어 있습니다. [실습 절차와 검증 결과](studio/README.md#심볼로-만드는-계층형-dff)도 확인할 수 있습니다.

## 개발

- [studio/ui](studio/ui)에는 브라우저 편집기와 파형 뷰어가 있습니다.
- [studio/server.py](studio/server.py)는 셀과 실행 결과를 관리하고 [studio/engine.py](studio/engine.py)는 설계 도구를 호출합니다.
- [studio/cells](studio/cells)의 JSON 파일이 편집 원본입니다. `studio/results/`는 실행 시 만들어지며 Git에서 제외됩니다.
- 저장소 루트에서 `python3 -B -m unittest discover -s studio -v`를 실행하면 실제 설계 도구로 열두 예제와 오류 검출을 테스트합니다.

1.8 V CMOS 계층 회로도와 계층 레이아웃을 지원합니다. **시뮬레이션**은 회로도만 해석합니다. **Post-layout**과 **전체 실행**은 LVS가 일치하면 레이아웃도 같은 조건으로 해석합니다. 레이아웃의 확산 면적, 둘레와 기생 커패시턴스를 반영하며 배선 저항은 제외합니다.
