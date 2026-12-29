'use strict';
// UTF-8 needs at most three bytes per UTF-16 code unit. The parser still checks characters.
const MAX_CONFIG_CHARS=32*1024;
const MAX_CONFIG_BYTES=3*MAX_CONFIG_CHARS;
module.exports={MAX_CONFIG_CHARS,MAX_CONFIG_BYTES};
