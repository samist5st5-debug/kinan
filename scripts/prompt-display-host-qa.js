'use strict';
const assert=require('node:assert/strict');
const {displayHost}=require('../electron/prompt-display-host.js');
assert.equal(displayHost('https://EXAMPLE.test:9443/path?q=hidden'),'example.test:9443');
assert.equal(displayHost('https://[::1]:8443/test'),'[::1]:8443');
assert.equal(displayHost('not a URL'),'');
assert.equal(displayHost('about:blank'),'');
console.log('PASS prompt display host: canonical host, port, IPv6 and invalid/hostless labels');
