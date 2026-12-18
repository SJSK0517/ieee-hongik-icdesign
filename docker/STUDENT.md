Hongik IC Lab 0.4.0 · SKY130A 실습용 시험판
===========================================

처음 실행하기

1. Windows x64 PC에서 Docker Desktop을 설치하고 실행합니다. Linux 컨테이너 모드에서 엔진이 시작될 때까지 기다리세요.
   기본 WSL 2 방식에서는 Windows의 WSL 2와 하드웨어 가상화가 필요합니다. 별도 Ubuntu 배포판은 필요 없습니다.
   https://docs.docker.com/desktop/setup/install/windows-install/
2. 받은 ZIP을 폴더에 모두 풀고 Start_Design_Environment.bat를 더블클릭합니다.
   첫 실행에는 hongik-ic-lab.tar를 가져오는 시간이 걸립니다. TAR 파일은 직접 풀지 마세요.
3. 브라우저가 자동으로 열립니다. 직접 열 때는 http://127.0.0.1:3000/ 에 접속합니다.

학생용 ZIP에는 SKY130A와 설계 도구가 들어 있습니다.
Ubuntu 배포판, Python, Git, 개별 EDA 도구를 별도로 설치할 필요가 없습니다.

첫 실습

- 왼쪽에서 finger_inv를 선택하고 복제를 눌러 inv_lab을 만듭니다.
- 전체 실행을 누르고 파형 탭에서 IN과 OUT을 비교합니다.
- 레이아웃과 리포트에서 DRC 오류 0건, LVS Match를 확인합니다.
- 레이아웃에서 O를 누르고 종류와 행·열을 정한 뒤 클릭해 Via를 놓습니다. Esc로 종료합니다.
- P로 배선을 시작합니다. 전환할 지점을 클릭한 뒤 오른쪽에서 metal5를 고르면 metal1에서 올라갈 때 via1~via4가 생깁니다.
  PgUp과 PgDn으로 한 층씩 이동할 수도 있습니다. 다음 점을 클릭하고 Enter로 완료하세요.
  Backspace로 한 단계, Esc로 진행 중인 배선 전체를 취소합니다. 겹친 비아는 Alt+클릭으로 차례로 선택합니다.
  metal5의 기본 폭은 2.00 µm입니다. 전환 지점 주변에 충분한 공간을 두고 DRC와 LVS를 모두 확인하세요.
- 레이아웃 오른쪽 레이어 목록에서 표시를 끄면 도형이 숨고, 선택만 끄면 그 뒤의 도형을 집을 수 있습니다.
  현재만으로 작업 레이어만 보고 초기화로 전체를 복구합니다. 하위 셀이 잡히면 인스턴스 경계의 선택을 끄세요.
- hier_dff를 실행하면 상승 에지에서 D가 Q에 저장되는지 확인할 수 있습니다.
- 이름 변경은 상위 셀의 참조도 변경합니다. 삭제한 셀은 휴지통에서 복원합니다.
  사용 중인 셀은 먼저 상위 셀에서 해당 인스턴스를 제거해야 삭제할 수 있습니다.

저장하고 종료하기

- Ctrl+S로 저장한 뒤 설계 셀 내보내기를 눌러 PC에 백업합니다.
  이 ZIP에는 저장된 모든 셀의 JSON이 들어갑니다. 휴지통과 실행 결과는 제외합니다.
- GDS, 넷리스트, 파형 데이터 등 제출할 파일은 해당 셀의 결과 파일에서 따로 받습니다.
- Stop_Design_Environment.bat를 더블클릭하면 실습 서버가 종료됩니다.
- 다음에도 같은 PC의 같은 Docker 환경에서 시작하면 저장한 설계와 실행 결과가 남습니다.
  metal3~metal5 또는 via2~via4를 저장한 셀은 0.4.0 이상에서 여세요. 구버전에서는 해당 셀이 목록에서 빠질 수 있습니다.
  Docker 볼륨 hongik-ic-lab-student를 삭제하거나 Docker Desktop을 초기화하면 작업이 사라질 수 있습니다.
  공용 PC에서는 같은 Docker 환경을 쓰는 사람이 설계를 공유합니다.

시작되지 않을 때

- ZIP 안에서 BAT만 실행하지 않았는지, Docker Desktop이 실행 중인지 확인하세요.
- Docker CLI not found가 뜨면 Docker Desktop을 설치했는지 확인합니다. 기본 설치 경로는 자동으로 찾습니다.
- Cannot reach the Docker engine이 뜨면 Docker Desktop이 실행을 마칠 때까지 기다린 뒤 다시 시도합니다.
- The current Docker engine is windows가 뜨면 Docker Desktop에서 Linux 컨테이너로 전환합니다.
- 다른 프로그램이 3000번 포트를 쓰는 경우 충돌할 수 있습니다.
- 오류 창이 뜨면 창을 닫기 전에 화면을 캡처해 담당자에게 보여주세요.
- 설치 파일의 출처 및 라이선스 정보는 NOTICES.md를 참고하세요.
