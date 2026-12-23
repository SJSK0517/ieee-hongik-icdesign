# Hongik IC Lab 릴리스 노트

최신 버전부터 기록합니다. 날짜는 한국 시간 기준이며 이전 버전은 해당 배포 소스에 연결됩니다.

## 0.19.0 · 2026-12-24 · 파형 탐색과 두 지점 측정

- **추가** 파형에 A·B 커서를 놓고 좌표를 직접 입력하거나 드래그할 수 있다. 시간차, 주파수, 신호별 전압차를 표시하고 선택한 신호의 50% VDD 교차점으로 이동한다.
- **개선** 가로 드래그, Shift + 휠, 트랙패드, 방향키, 전체 파형 탐색 막대로 구간을 이동한다. 비교 버튼을 Pre-sim, 겹쳐 보기, Post-sim으로 통일했다.
- **수정** 확대한 화면 밖의 기준값이 사라지던 문제를 고쳤다. 커서 측정값은 화면을 이동하거나 두 시뮬레이션을 전환해도 유지된다.
- **추가** 왼쪽 위 버전 번호를 누르면 오프라인에서도 이 변경 이력을 읽을 수 있다.

## [0.18.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/f89e795915f88db34bb8bef2d527a570364731b5) · 2026-12-24 · Liberty 내보내기

- **추가** Slew × Load 표를 회로도와 레이아웃별 단일 경로 Liberty로 변환한다. OpenSTA에서 측정점과 중간 보간점을 대조하고 재현용 ZIP을 만든다.
- **개선** 기존 표를 다시 측정하지 않고 변환할 수 있다. 셀 이름이나 설계가 바뀌거나 검증에 실패한 모델은 개별 다운로드에서 제외한다.

## [0.17.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/24d1db3799c0caece0b74af3de3771326b8f5116) · 2026-12-23 · Slew × Load 특성화

- **추가** 입력 전이 시간과 부하를 각각 최대 7개까지 조합해 상승·하강 지연과 전이 시간을 측정한다. 표에서 파형을 확인하고 CSV, 원본 ZIP, 오프라인 HTML로 저장한다.
- **개선** 전이가 없거나 여러 번 발생한 측정점은 표에 오류로 표시한다.

## [0.16.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/e3907050fc5130c682543339a89bc48d02e9e041) · 2026-12-23 · PVT별 Setup / Hold

- **추가** 여러 공정·전압·온도에서 DFF의 Setup / Hold를 일괄 측정한다. 최악 조건을 찾고 해당 조건의 통과·실패 파형을 연다.

## [0.15.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/ff29293996fa702f47fc54e2c7e878143a681ee7) · 2026-12-23 · DFF Setup / Hold

- **추가** 데이터 상승·하강별 Setup / Hold 경계를 찾는다. 음수 Hold를 지원하며 인접한 통과·실패 파형에서 CLK → Q 지연을 비교한다.

## [0.14.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/4ebbd990df88a322774d24b70ffe6add29db44b1) · 2026-12-22 · PVT 일괄 해석

- **추가** 공정 코너에 전압과 온도 축을 더해 PVT 조건을 일괄 실행하고 선택한 두 조건이나 최악 조건을 비교한다.
- **개선** 전원 전압이 다른 과도 파형은 각 VDD에 대한 비율로 겹쳐 표시한다.

## [0.13.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/e4dba184221ba7d59373c1b404568e62f3a87ec9) · 2026-12-22 · 공정 코너 비교

- **추가** SKY130A의 TT, SS, FF, SF, FS 코너를 선택해 실행한다. 조건별 파형을 켜고 끄며 지연과 전압을 비교하고 CSV와 원본 ZIP을 받는다.

## [0.12.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/b5760deb9fb4ec2589fadb6cdca3de3e23870b4a) · 2026-12-22 · 레이아웃 추출 후 시뮬레이션

- **추가** LVS가 일치한 레이아웃에서 기생 커패시턴스를 추출해 ngspice로 해석한다. 회로도 파형과 겹쳐 보고 출력의 50% VDD 교차 시점과 지연 차이를 확인한다. 배선 저항은 제외한다.

## [0.11.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/69f01a2b96d4e0a02576cf6202185e5543147c32) · 2026-12-21 · LVS 오류 추적

- **추가** Netgen 결과에서 불일치한 연결과 소자를 골라 회로도와 레이아웃에서 함께 찾는다.
- **수정** 하위 셀 비교에 성공해도 최상위 포트가 끊긴 설계를 LVS 통과로 표시하지 않도록 고쳤다.

## [0.10.1](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/448c7edd585679bfaf1f3a82a2ef83d14415edde) · 2026-12-21 · Cross Probe 기본색

- **개선** 첫 번째로 선택한 넷이나 소자의 강조색을 빨간색으로 바꿨다.

## [0.10.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/b68f30c698c0c41d0e858df3460f9f7dc9d47883) · 2026-12-21 · MOS 컨택 선택

- **추가** MOS 인스턴스에서 바디 컨택과 게이트 컨택의 자동 생성을 각각 끌 수 있다. 멀티핑거 MOS를 배치한 뒤 컨택과 탭을 직접 놓을 수 있다.

## [0.9.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/43e40184012d232cb69111261a57839b135440c1) · 2026-12-21 · 회로도 기반 배치

- **추가** Generate All From Source(G)로 회로도의 MOS, 하위 셀, Metal1 포트를 레이아웃에 배치한다. 기존 배치를 유지하고 누락된 항목을 추가한다.

## [0.8.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/0d7dbe4fede3d82a5eb578b91b9cf50e91c60338) · 2026-12-21 · Cross Probe

- **추가** 회로도와 레이아웃을 나란히 열고 선택한 넷이나 소자를 양쪽에서 강조한다. 연결 탐색기에서 미배선과 쇼트 후보를 찾는다.

## [0.7.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/5b5ce9a3ffe711b764f065f7592152afb28ba851) · 2026-12-19 · 미배선 표시

- **추가** 회로도에서 같은 넷에 속하지만 레이아웃에서 연결되지 않은 핀을 Flight Line으로 표시한다.
- **개선** 실시간 간격 검사를 사각형을 그리는 동안에도 표시한다.

## [0.6.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/baab11b99c5ccc5c1ea408c2c2b2e546774d58d4) · 2026-12-19 · 넷 강조와 쇼트 경고

- **추가** 배선 중 같은 넷을 강조하고 다른 넷과 닿으면 쇼트 경고를 표시한다. 경고 표시를 켜거나 끌 수 있다.

## [0.5.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/e859891edcbd6900308088a024a7bb6a52f920f0) · 2026-12-19 · 실시간 간격 검사

- **추가** Path와 Via를 배치할 때 주변 도형과의 SKY130A 간격 위반 후보를 즉시 표시한다. 전체 규칙은 Magic DRC로 검사한다.

## [0.4.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/587cef8eda4238dabd8d75f0997a5a9ee94a335f) · 2026-12-18 · Metal5까지 배선

- **개선** 배선층을 Metal5까지 확장하고 여러 층을 건너뛸 때 필요한 비아를 연속으로 생성한다.

## [0.3.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/8e968528f80ab2b54487430b83d4adcb368f68ec) · 2026-12-18 · 비아와 다층 배선

- **추가** O 키로 비아를 놓을 수 있다. Path 배선 도중 층을 바꾸면 전환 지점에 비아를 생성한다.
- **개선** 인버터, TG, 래치, DFF 예제의 포트와 상위 배선을 Metal1 기준으로 바꿨다.

## [0.2.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/61b68451f79aabfeea31a075ef3da03cb8817d2b) · 2026-12-18 · 레이어별 표시와 선택

- **추가** 레이아웃에서 레이어를 보이거나 숨기는 설정과 선택 허용 여부를 분리했다. 현재 레이어만 보거나 전체를 복원할 수 있다.

## [0.1.1](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/676191d9bc458c81d48d0a671fb9e956797e145d) · 2026-12-18 · Windows 실행기 수정

- **수정** Docker Desktop이 Linux 컨테이너 모드로 실행 중인데도 시작하라는 메시지가 뜨던 문제를 고쳤다. 실행기와 경로 감지를 갱신했고 이미지 버전은 0.1.0을 유지했다.

## [0.1.0](https://github.com/SJSK0517/ieee-hongik-icdesign/tree/d1fd1eda5436aec1f1d9103bdaa3b761ecc204a6) · 2026-12-18 · 첫 학생용 Docker 배포판

- **추가** Windows 실행기와 SKY130A 도구를 오프라인 ZIP으로 묶었다. 학생별 작업은 Docker 볼륨에 저장한다. 셀 이름 변경, 삭제와 휴지통 복원을 지원한다.
- **기본 기능** 회로도·심볼·레이아웃 편집, 계층형 TG·래치·DFF, 멀티핑거 MOS, 눈금자, Path 배선, ngspice 파형, DRC·LVS와 GDS 내보내기를 포함한다.
- **수정** 내장 브라우저에서도 새 셀 만들기와 복제가 동작하도록 편집기 안에 대화상자를 넣었다.
