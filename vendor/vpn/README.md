# KINAN VPN runtime

The Windows release places the signed WireGuard runtime in this directory as
`wireguard.exe` during the release build. The application does not download or
execute an unverified binary at runtime. Until the signed runtime is present,
KINAN keeps the personal WireGuard profile importer available but reports the
independent engine as unavailable; Cloudflare WARP and existing Windows VPN
profiles remain unchanged.
