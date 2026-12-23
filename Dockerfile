# syntax compatible with Docker's built-in frontend. Build for linux/amd64.
FROM ubuntu:24.04@sha256:b70dd3c4c01054b2d52f59986b17a9b070612a0a8eee1bc8a8dde885bd120e18 AS base
ENV LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=Etc/UTC
FROM base AS build
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    build-essential ca-certificates curl m4 libx11-dev tk-dev tcl-dev zlib1g-dev zstd
# Magic generates database.h with a Python build script.
RUN DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 gawk
COPY docker/build-eda.sh /tmp/build-eda.sh
RUN bash /tmp/build-eda.sh

FROM base AS sta-build
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    build-essential ca-certificates curl cmake bison flex swig libeigen3-dev tcl-dev zlib1g-dev
RUN DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends libfl-dev
COPY docker/build-opensta.sh /tmp/build-opensta.sh
RUN bash /tmp/build-opensta.sh

FROM base AS tools
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    python3 xschem=3.4.4-1 ngspice=42+ds-3build1 netgen-lvs=1.5.133-1.2 klayout \
    tcl tk gawk libx11-6 zlib1g libglu1-mesa ca-certificates \
    && mkdir -p /work /home/ubuntu && chown 1000:1000 /work /home/ubuntu \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /opt/ /opt/
ENV PATH="/opt/magic/bin:${PATH}" MAGIC_BIN=/opt/magic/bin/magic \
    PDK_ROOT=/opt/pdk PDK=sky130A HOME=/home/ubuntu QT_QPA_PLATFORM=offscreen \
    LAB_DATA=/work LAB_BIND=0.0.0.0 LAB_PORT=3000 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

FROM tools AS sta-tools
COPY --from=sta-build /opt/sta/ /opt/sta/
ENV PATH="/opt/sta/bin:${PATH}"
RUN sta -version

FROM sta-tools AS lab
WORKDIR /opt/lab
COPY CHANGELOG.md /opt/CHANGELOG.md
COPY studio/*.py ./
COPY studio/ui/ ./ui/
COPY studio/cells/ ./cells/
COPY docker/smoke.py docker/check_gds.py ./
COPY docker/NOTICES.md /opt/notices/README.md
USER 1000:1000
EXPOSE 3000
VOLUME ["/work"]
HEALTHCHECK --interval=8s --timeout=4s --start-period=4s --retries=5 \
    CMD ["python3","-c","from urllib.request import urlopen; assert urlopen('http://127.0.0.1:3000/health', timeout=2).read()==b'Hongik-IC'"]
CMD ["python3","server.py"]
