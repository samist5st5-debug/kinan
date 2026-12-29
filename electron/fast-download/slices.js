'use strict';
// Server conversation: does it allow ranges, and is every slice really the
// slice we asked for? A wrong slice would silently corrupt the file, so any
// doubt here is fatal for the job.

const { httpError } = require('./retry.js');
const { parseContentRange, validatorOf } = require('./ranges.js');
const { fatal, openRequest } = require('./state.js');

// Ask the server, cheaply, whether ranges are usable and how big the file is.
async function probe(ctx) {
  const res = await openRequest(ctx, { ...ctx.headers, Range: 'bytes=0-0' });
  const encoding = String(res.headers['content-encoding'] || 'identity').toLowerCase();
  const compressed = encoding !== '' && encoding !== 'identity';
  const range = res.status === 206 ? parseContentRange(res.headers['content-range']) : null;

  if(res.status===206&&(!range||range.start!==0||range.end!==0||!range.total||compressed)){
    res.close();throw fatal('download-range-mismatch');
  }
  if (res.status === 206) {
    ctx.validator = validatorOf(res.headers);
    ctx.total = range.total;
    try {
      res.close();
    } catch {}
    return { ranged: true };
  }

  // No usable ranges: keep this very response and stream it, so the server is
  // not asked twice for the first byte.
  ctx.validator=validatorOf(res.headers);
  const declared = Number(res.headers['content-length'] || 0);
  if(!Number.isSafeInteger(declared)||declared<0){res.close();throw fatal('download-size-mismatch')}
  ctx.total = declared;
  if (res.status !== 200) {
    try {
      res.close();
    } catch {}
    throw httpError(res.status,res.headers);
  }
  return { ranged: false, body: res };
}

// Open one ranged request and validate its status, start offset and total.
async function openRange(ctx, segment) {
  // The part may be shortened by a split while this request is open: the range asked for is what the answer
  // must match, and transfer.js stops writing at the part's current end.
  const start = segment.start + segment.written;
  const end = segment.end;
  const headers = { ...ctx.headers, Range: `bytes=${start}-${end}` };
  if (ctx.validator && ctx.validator.ifRange) headers['If-Range'] = ctx.validator.ifRange;

  const res = await openRequest(ctx, headers, segment);
  const drop = () => {
    try {
      res.close();
    } catch {}
  };

  if (res.status === 200) {
    drop();
    throw fatal('download-file-changed');
  }
  if (res.status === 416) {
    drop();
    throw fatal('download-range-not-satisfiable');
  }
  if (res.status !== 206) {
    drop();
    throw httpError(res.status,res.headers);
  }
  const range = parseContentRange(res.headers['content-range']);
  if (!range || range.start !== start || range.end !== end) {
    drop();
    throw fatal('download-range-mismatch');
  }
  if (range.total && ctx.total && range.total !== ctx.total) {
    drop();
    throw fatal('download-size-changed');
  }
  const current=validatorOf(res.headers);
  if(String(res.headers['content-encoding']||'identity').toLowerCase()!=='identity'||ctx.validator?.etag&&current.etag!==ctx.validator.etag||!ctx.validator?.etag&&ctx.validator?.lastModified&&current.lastModified!==ctx.validator.lastModified){drop();throw fatal('download-file-changed')}
  res.rangeEnd = end;
  return res;
}

module.exports = { probe, openRange };
