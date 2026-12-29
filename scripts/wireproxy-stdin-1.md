# Wireproxy memory-config fork

Upstream Wireproxy 1.1.3, ISC; original official release executable SHA256
B176B561FD8BF15D828FCAB484CFD5B4FB941CB9F61807901CA64B955AF27E1F.
Upstream source tarball and pinned Go 1.26.5 Windows archive checksum,
go.sum checksum, source patch checksum and rebuilt executable SHA256 are
in build-wireproxy-memory.js. The tracked patch is applied with
core.autocrlf=false and the two patched source files normalized to LF.
Module versions and checksums are kept unchanged; no alternate package provider.
Build uses CGO_ENABLED=0, GOOS=windows, GOARCH=amd64, GOAMD64=v1, trimpath,
readonly modules and a private build cache. The output hash was reproduced
from distinct extracted source paths and distinct build caches. The official
Go ZIP is extracted with .NET to preserve Unicode entry names.

## Runtime contract
KINAN passes no secret config bytes in arguments, process environment, or
disk files. The private inherited stdin stream consists of one 4-byte
big-endian unsigned byte count, 1–16384 UTF-8 config bytes, then EOF.
The wrapper fails closed on truncated, oversized, or trailing bytes,
and rejects conflicting file and daemon modes. The patched parser accepts
only inline Interface, Peer and HTTP sections in stdin mode; external
WGConfig/TLS files and STDIO tunnel sections are prohibited.
Parser errors are generic and do not echo secrets. The existing proxy
ownership/readiness checks and stop exit-confirmation semantics remain.
No old residue is deleted or read automatically. Crash dumps, pagefile
and privileged memory inspection are outside the scope of this filesystem
residue guarantee.

## Acceptance
Build runs wireproxy-parser-only-qa.js against the hash-pinned binary,
always --configtest, using dummy keys and literal loopback endpoints.
It exits before tunnel creation. tunnel-process-qa.js tests host lifecycle,
framing, aborted/failed/stalled delivery, and no config file. Existing
browser-tunnel-e2e.js remains the separate live loopback tunnel gate;
it was not run during this safety review. No real account was used.
