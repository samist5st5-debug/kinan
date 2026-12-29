# Audit partial A-8.5: ordinary quit checkpoint isolation

Base: hark/audit-fixes-170 at 6e38ccd7c0aeb7107a6eb2576d3935d3e996fe19.

Ordinary quit now gives independent writers their existing time budget when a peer fails. The existing soft and hard deadlines are kept; late writers cannot trigger a second quit. The fast-download checkpoint and safe-mode path are unchanged. The ordinary quit test uses fake timers and exercises the actual handler block.

Validation: `node --check electron/main.js` and `node scripts/quit-flush-isolation-qa.js` passed on Linux. Native Windows shutdown/download resume and a hard deadline before the fast-download checkpoint are still open. Do not count A-8.5 as fully closed.
