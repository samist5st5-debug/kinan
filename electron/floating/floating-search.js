'use strict';
// Fixed known engines only. Read the saved choice for each operation, never cache it at startup.
const ENGINES=Object.freeze({
 google:{home:'https://www.google.com/',search:'https://www.google.com/search?q='},
 bing:{home:'https://www.bing.com/',search:'https://www.bing.com/search?q='},
 duckduckgo:{home:'https://duckduckgo.com/',search:'https://duckduckgo.com/?q='},
 brave:{home:'https://search.brave.com/',search:'https://search.brave.com/search?q='},
 qwant:{home:'https://www.qwant.com/',search:'https://www.qwant.com/?q='},
 startpage:{home:'https://www.startpage.com/',search:'https://www.startpage.com/sp/search?query='}
});
const searchEngine=value=>Object.hasOwn(ENGINES,value)?value:'google';
const searchHome=value=>ENGINES[searchEngine(value)].home;
const SEARCH=Object.freeze(Object.fromEntries(Object.entries(ENGINES).map(([id,item])=>[id,item.search])));
module.exports={ENGINES,SEARCH,searchEngine,searchHome};
