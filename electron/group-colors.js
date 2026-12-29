'use strict';
// Tab group colours (Chrome's nine). The first four are the older KINAN names, still accepted from saved profiles.
const GROUP_COLORS=['grey','blue','red','yellow','green','pink','purple','cyan','orange'];
const LEGACY=['teal','violet','amber'];
const nextGroupColor=count=>GROUP_COLORS[1+count%(GROUP_COLORS.length-1)]; // never grey by default, like Chrome
const validGroupColor=color=>GROUP_COLORS.includes(color)||LEGACY.includes(color);
module.exports={GROUP_COLORS,nextGroupColor,validGroupColor};
