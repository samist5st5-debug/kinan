'use strict';
// Public entry point for the fast download engine.
//
//   const { createFastDownload, createElectronRequest, createLimiter } =
//     require('./fast-download');

const { DEFAULTS, TEMP_SUFFIX } = require('./config.js');
const { createNodeRequest, createElectronRequest, createLimiter } = require('./transport.js');
const { parseContentRange, planSegments, openConnectionsFor, SpeedMeter, validatorOf } = require('./ranges.js');
const { createFastDownload } = require('./engine.js');

module.exports = {
  createFastDownload,
  createNodeRequest,
  createElectronRequest,
  createLimiter,
  planSegments,
  openConnectionsFor,
  parseContentRange,
  validatorOf,
  SpeedMeter,
  DEFAULTS,
  TEMP_SUFFIX,
};
