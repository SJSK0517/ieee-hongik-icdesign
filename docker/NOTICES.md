# Hongik IC Lab · Linux AMD64 pilot

The container is built from Ubuntu 24.04. Installed package copyright files are in `/usr/share/doc/<package>/copyright`. Run `dpkg-query -W` inside the container for the installed package versions. Xschem, ngspice, Netgen LVS and KLayout come from the Ubuntu archive.

- [Magic 8.3.715](https://github.com/RTimothyEdwards/magic/tree/2d29aa6a8c54efd5b146f0a47826a9c10341e43c) is compiled from unmodified sources. See `/opt/notices/magic-LICENSE`.
- [OpenSTA 2.7.0](https://github.com/The-OpenROAD-Project/OpenSTA/tree/aa1e53738cea47402012d2be8be705c29a9a49f1) and [CUDD 3.0.0](https://github.com/ivmai/cudd/tree/cudd-3.0.0) are built from unmodified sources. The image contains the verified source archives and license texts in `/opt/sta/notices`. See `docker/build-opensta.sh` and `Dockerfile` in `lab-source.tar` for the build commands and checksums.
- [Ciel SKY130 release](https://github.com/fossi-foundation/ciel-releases/releases/tag/sky130-ff08c23db8359afce3f134c454e7930586d0641c) supplies the sky130A portion of the common and primitive archives. The build verifies SHA-256 before extraction. See [open_pdks](https://github.com/RTimothyEdwards/open_pdks/tree/ff08c23db8359afce3f134c454e7930586d0641c) and [sky130_fd_pr](https://github.com/google/skywater-pdk-libs-sky130_fd_pr/tree/1232782c1b9fab3aacda74d67ce7c92bf7da8105). Both license texts are under `/opt/notices`. Included tool-specific notices remain in `/opt/pdk/sky130A`.

This is a local evaluation build. Before distributing images to a class, review the notices and arrange corresponding source distribution for the packages that require it. Docker Desktop is installed separately. No MyChip PDK or personal project data is bundled.
