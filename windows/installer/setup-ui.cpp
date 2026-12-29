// Native painting for nsDialogs' accessible Windows controls. No web runtime.
// The layout follows the approved 720x480 installer design: a black brand header,
// one ready page, a real NSIS progress ring and a completion page. The remover uses the
// same window and drawing: screens 4 (confirm), 5 (progress) and 6 (done).
#define UNICODE
#define _UNICODE
#define NOMINMAX
#include <windows.h>
#include <windowsx.h>
#include <commctrl.h>
#include <uxtheme.h>
#include <shlobj.h>
#include <tlhelp32.h>
#include <gdiplus.h>
#include <string>
#include <vector>
#include <algorithm>
#include <cmath>
#include "setup-text.h"
using namespace Gdiplus;

static ULONG_PTR gdip;
static HWND currentPage,actualProgress;
static std::vector<HFONT> fonts;
static bool rtl,dark;
static int dpi=96,screenId,phase=0,shownPercent=0,spin=0,changeWidth=90;
static bool updateMode=false;
static std::wstring installDir;
static HBRUSH bgBrush=0,headBrush=CreateSolidBrush(RGB(10,10,10));
static const wchar_t** texts;
// Layout numbers are 96-dpi units (control() and drawText() apply px()); measure() returns device
// pixels, so a measured width joins a layout number only through lg().
static int px(double n){return (int)std::floor(n*dpi/96.0+0.5);}
static int lg(int device){return (int)std::floor(device*96.0/dpi+0.5);}
// Screens: 1 ready, 2 progress, 3 done (setup); 4 confirm, 5 progress, 6 done (remover).
static bool isProgress(){return screenId==2||screenId==5;}
static bool isDone(){return screenId==3||screenId==6;}
static bool removing(){return screenId>=4;}

struct Palette {
 Color bg,text,sub,faint,line,hair,card,track,off,primary,onPrimary,head,headText,headSub;
};
static Palette pal;

static HFONT brandFont,browserFont,captionFont,h1Font,pTitleFont,doneFont,subFont,pctFont,pctUnitFont,linkFont,smallFont,buttonFont,launchFont,pathFont,optionFont,stepFont,stepBold,noteFont;

// One static face per weight (see windows/installer/fonts). Picking the face by
// name avoids GDI weight synthesis and variable-font instance selection.
static const wchar_t* faceFor(int weight){return weight<=400?L"KINAN Setup":weight<=500?L"KINAN Setup Medium":L"KINAN Setup SemiBold";}
static int weightFor(int weight){return weight<=400?400:weight<=500?500:600;}
static HFONT font(double size,int weight=400,bool underline=false){
 HFONT f=CreateFontW(-px(size),0,0,0,weightFor(weight),FALSE,underline,FALSE,DEFAULT_CHARSET,
  OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,CLEARTYPE_QUALITY,DEFAULT_PITCH,faceFor(weight));
 fonts.push_back(f);return f;
}
static void applyTheme(){
 if(dark){
  pal.bg=Color(255,28,28,28);pal.text=Color(255,242,242,242);pal.sub=Color(255,168,168,168);
  pal.faint=Color(255,124,124,124);
  pal.line=Color(255,58,58,58);pal.hair=Color(255,44,44,44);pal.card=Color(255,36,36,36);
  pal.track=Color(255,51,51,51);pal.off=Color(255,74,74,74);
  pal.primary=Color(255,255,255,255);pal.onPrimary=Color(255,10,10,10);
 }else{
  pal.bg=Color(255,255,255,255);pal.text=Color(255,10,10,10);pal.sub=Color(255,85,85,85);
  pal.faint=Color(255,147,147,140);
  pal.line=Color(255,214,214,214);pal.hair=Color(255,237,237,234);pal.card=Color(255,247,247,245);
  pal.track=Color(255,237,237,234);pal.off=Color(255,214,214,214);
  pal.primary=Color(255,10,10,10);pal.onPrimary=Color(255,255,255,255);
 }
 pal.head=Color(255,10,10,10);pal.headText=Color(255,255,255,255);pal.headSub=Color(255,189,189,189);
 if(bgBrush)DeleteObject(bgBrush);
 bgBrush=CreateSolidBrush(RGB(pal.bg.GetR(),pal.bg.GetG(),pal.bg.GetB()));
}
static void makeFonts(){
 brandFont=font(28,600);browserFont=font(10.5,400);captionFont=font(12.5,400);
 h1Font=font(24,600);pTitleFont=font(22,600);doneFont=font(24,600);subFont=font(13,400);
 pctFont=font(34,600);pctUnitFont=font(15,500);linkFont=font(11.5,400,true);
 smallFont=font(12,500);buttonFont=font(14,500);launchFont=font(13.5,400);
 pathFont=font(13,400);optionFont=font(13.5,500);stepFont=font(13,400);stepBold=font(13,600);
 noteFont=font(11,400);
}
static COLORREF rgb(Color c){return RGB(c.GetR(),c.GetG(),c.GetB());}
static void round(Graphics& g,Color fillColor,Color border,RectF r,float radius,bool edge=true,float width=1){
 GraphicsPath p;float d=radius*2;
 p.AddArc(r.X,r.Y,d,d,180,90);p.AddArc(r.GetRight()-d,r.Y,d,d,270,90);
 p.AddArc(r.GetRight()-d,r.GetBottom()-d,d,d,0,90);p.AddArc(r.X,r.GetBottom()-d,d,d,90,90);
 p.CloseFigure();SolidBrush b(fillColor);g.FillPath(&b,&p);
 if(edge){Pen pen(border,(REAL)px(1)*width);g.DrawPath(&pen,&p);}
}
static int measure(HDC dc,HFONT f,const wchar_t* s,double extra=0){
 HFONT old=(HFONT)SelectObject(dc,f);
 int previous=SetTextCharacterExtra(dc,px(extra));
 SIZE z={};GetTextExtentPoint32W(dc,s,(int)wcslen(s),&z);
 SetTextCharacterExtra(dc,previous);SelectObject(dc,old);
 return z.cx;
}
static void drawText(HDC dc,HFONT f,Color color,const wchar_t* s,int x,int y,int w,int h,UINT flags,double extra=0){
 HFONT old=(HFONT)SelectObject(dc,f);
 int previous=SetTextCharacterExtra(dc,px(extra));
 SetBkMode(dc,TRANSPARENT);SetTextColor(dc,rgb(color));
 RECT r={px(x),px(y),px(x+w),px(y+h)};
 DrawTextW(dc,s,-1,&r,DT_NOPREFIX|flags);
 SetTextCharacterExtra(dc,previous);
 SelectObject(dc,old);
}
static UINT startFlags(){return DT_SINGLELINE|DT_VCENTER|(rtl?DT_RIGHT|DT_RTLREADING:DT_LEFT);}

// The approved K mark on its 120x120 grid. The visible artwork is 100x100.
static void kMark(Graphics& g,float x,float y,float size,Color color){
 float s=size/120.0f;GraphicsPath p;
 PointF a[]={PointF(x+16*s,y+36*s),PointF(x+38*s,y+10*s),PointF(x+38*s,y+110*s),PointF(x+16*s,y+110*s)};
 PointF b[]={PointF(x+48*s,y+60*s),PointF(x+90*s,y+10*s),PointF(x+116*s,y+10*s),
  PointF(x+74*s,y+60*s),PointF(x+116*s,y+110*s),PointF(x+90*s,y+110*s)};
 p.AddPolygon(a,4);p.AddPolygon(b,6);SolidBrush br(color);g.FillPath(&br,&p);
}
static void checkMark(Graphics& g,float x,float y,float size,Color color,float stroke){
 float s=size/24.0f;Pen p(color,stroke);
 p.SetStartCap(LineCapRound);p.SetEndCap(LineCapRound);p.SetLineJoin(LineJoinRound);
 PointF pts[]={PointF(x+6*s,y+12.5f*s),PointF(x+10*s,y+16.5f*s),PointF(x+18*s,y+7.5f*s)};
 g.DrawLines(&p,pts,3);
}
static void chevron(Graphics& g,float x,float y,float size,bool left,Color color){
 float s=size/24.0f;Pen p(color,(REAL)px(1.75));
 p.SetStartCap(LineCapRound);p.SetEndCap(LineCapRound);p.SetLineJoin(LineJoinRound);
 PointF pts[]={left?PointF(x+15*s,y+6*s):PointF(x+9*s,y+6*s),
  PointF(x+9*s,y+12*s),left?PointF(x+15*s,y+18*s):PointF(x+9*s,y+18*s)};
 if(!left){pts[1]=PointF(x+15*s,y+12*s);pts[2]=PointF(x+9*s,y+18*s);}
 g.DrawLines(&p,pts,3);
}
static void folderIcon(Graphics& g,float x,float y,float size,Color color){
 float s=size/24.0f;Pen p(color,(REAL)px(1.75));
 p.SetStartCap(LineCapRound);p.SetEndCap(LineCapRound);p.SetLineJoin(LineJoinRound);
 PointF pts[]={PointF(x+4*s,y+5*s),PointF(x+8*s,y+5*s),PointF(x+10*s,y+7.5f*s),
  PointF(x+19*s,y+7.5f*s),PointF(x+20*s,y+9*s),PointF(x+20*s,y+17*s),
  PointF(x+19*s,y+18*s),PointF(x+4*s,y+18*s),PointF(x+3*s,y+17*s),
  PointF(x+3*s,y+9*s),PointF(x+4*s,y+5*s)};
 g.DrawLines(&p,pts,11);
}
static bool focusVisible(HWND h){return GetFocus()==h&&!(SendMessage(h,WM_QUERYUISTATE,0,0)&UISF_HIDEFOCUS);}

static void paintCaption(HWND h,HDC dc,int id){
 RECT rc;GetClientRect(h,&rc);FillRect(dc,&rc,headBrush);
 bool hover=GetPropW(h,L"kinan-hover")!=0,enabled=IsWindowEnabled(h)!=0;
 bool close=id==2006;
 Graphics g(dc);g.SetSmoothingMode(SmoothingModeAntiAlias);
 if(hover&&enabled){
  round(g,close?Color(255,196,43,28):Color(255,31,31,31),close?Color(255,196,43,28):Color(255,31,31,31),
   RectF(.5f,.5f,(REAL)rc.right-1,(REAL)rc.bottom-1),(REAL)px(8),false);
 }
 Color ink=enabled?(hover?Color(255,255,255,255):pal.headSub):Color(255,57,57,57);
 float size=(float)px(14),x=(rc.right-size)/2.0f,y=(rc.bottom-size)/2.0f;
 Pen p(ink,(REAL)px(1.75));p.SetStartCap(LineCapRound);p.SetEndCap(LineCapRound);
 if(close){g.DrawLine(&p,(REAL)(x+size*.25f),(REAL)(y+size*.25f),(REAL)(x+size*.75f),(REAL)(y+size*.75f));
  g.DrawLine(&p,(REAL)(x+size*.75f),(REAL)(y+size*.25f),(REAL)(x+size*.25f),(REAL)(y+size*.75f));}
 else g.DrawLine(&p,(REAL)(x+size*.21f),(REAL)(y+size*.5f),(REAL)(x+size*.79f),(REAL)(y+size*.5f));
 if(focusVisible(h))round(g,Color(0,0,0,0),Color(255,255,255,255),
  RectF((REAL)px(3)+.5f,(REAL)px(3)+.5f,(REAL)(rc.right-px(6))-1,(REAL)(rc.bottom-px(6))-1),(REAL)px(6),true,1.5f);
}

static void paintButton(HWND h,HDC dc){
 RECT rc;GetClientRect(h,&rc);int id=GetDlgCtrlID(h);
 FillRect(dc,&rc,bgBrush);
 Graphics g(dc);g.SetSmoothingMode(SmoothingModeAntiAlias);
 bool pressed=(SendMessage(h,BM_GETSTATE,0,0)&BST_PUSHED)!=0;
 bool hover=GetPropW(h,L"kinan-hover")!=0;
 wchar_t label[512];GetWindowTextW(h,label,512);
 if(id==2004){
  HFONT f=linkFont;SetBkMode(dc,TRANSPARENT);SetTextColor(dc,rgb(hover?pal.text:pal.sub));
  HFONT old=(HFONT)SelectObject(dc,f);
  RECT t=rc;DrawTextW(dc,label,-1,&t,DT_NOPREFIX|DT_SINGLELINE|DT_VCENTER|(rtl?DT_RIGHT|DT_RTLREADING:DT_LEFT));
  SelectObject(dc,old);
  if(focusVisible(h))round(g,Color(0,0,0,0),pal.text,RectF(0.5f,0.5f,(REAL)rc.right-1,(REAL)rc.bottom-1),(REAL)px(6),true,1.5f);
  return;
 }
 bool primary=id==2001,compact=id==2003;
 float radius=(float)px(compact?9:10);
 Color fill,border,txt;
 if(primary){
  fill=pressed?Color(255,pal.primary.GetR()==255?230:38,pal.primary.GetR()==255?230:38,pal.primary.GetR()==255?230:38):hover?Color(255,pal.primary.GetR()==255?235:38,pal.primary.GetR()==255?235:38,pal.primary.GetR()==255?235:38):pal.primary;
  border=fill;txt=pal.onPrimary;
 }else{
  fill=pressed?pal.track:(hover?pal.card:pal.bg);border=pal.line;txt=pal.text;
 }
 round(g,fill,border,RectF(.5f,.5f,(REAL)rc.right-1,(REAL)rc.bottom-1),radius);
 HFONT f=compact?smallFont:buttonFont;
 UINT flags=DT_NOPREFIX|DT_SINGLELINE|DT_VCENTER|(rtl?DT_RTLREADING:0);
 int tw=measure(dc,f,label);
 bool arrow=primary&&screenId==1;
 int aw=arrow?px(14):0,ag=arrow?px(9):0;
 int group=tw+(arrow?aw+ag:0),start=(rc.right-group)/2;
 RECT t=rc;t.left=start;t.right=start+tw;
 if(arrow&&rtl){t.left=start+aw+ag;t.right=t.left+tw;}
 HFONT old=(HFONT)SelectObject(dc,f);SetBkMode(dc,TRANSPARENT);SetTextColor(dc,rgb(txt));
 DrawTextW(dc,label,-1,&t,flags|DT_LEFT);SelectObject(dc,old);
 if(arrow){
  float ax=rtl?(float)start:(float)(start+tw+ag),ay=(rc.bottom-px(14))/2.0f;
  chevron(g,ax,ay,(float)px(14),rtl,pal.onPrimary);
 }
 if(focusVisible(h))round(g,Color(0,0,0,0),primary?pal.onPrimary:pal.text,
  RectF((REAL)px(3)+.5f,(REAL)px(3)+.5f,(REAL)(rc.right-px(6))-1,(REAL)(rc.bottom-px(6))-1),(REAL)px(7),true,1.5f);
}

static void paintPath(HWND h,HDC dc){
 int reserve=removing()?0:px(changeWidth)+px(11);
 RECT rc;GetClientRect(h,&rc);FillRect(dc,&rc,bgBrush);
 Graphics g(dc);g.SetSmoothingMode(SmoothingModeAntiAlias);
 round(g,pal.card,pal.hair,RectF(.5f,.5f,(REAL)rc.right-1,(REAL)rc.bottom-1),(REAL)px(14));
 int icon=px(18);
 float ix=rtl?(float)(rc.right-px(12)-icon):(float)px(12);
 folderIcon(g,ix,(rc.bottom-rc.top-icon)/2.0f,(float)icon,pal.sub);
 wchar_t value[2048]={};GetWindowTextW(h,value,2048);
 HFONT old=(HFONT)SelectObject(dc,pathFont);SetBkMode(dc,TRANSPARENT);SetTextColor(dc,rgb(pal.sub));
 RECT t={0,0,0,rc.bottom};
 if(rtl){t.left=px(12)+reserve;t.right=(LONG)(ix-px(11));}
 else{t.left=(LONG)(ix+icon+px(11));t.right=rc.right-px(12)-reserve;}
 UINT flags=DT_NOPREFIX|DT_SINGLELINE|DT_VCENTER|DT_PATH_ELLIPSIS|DT_LEFT;
 DrawTextW(dc,value,-1,&t,flags);
 SelectObject(dc,old);
}

static void paintCheck(HWND h,HDC dc){
 RECT rc;GetClientRect(h,&rc);FillRect(dc,&rc,bgBrush);
 bool launch=GetPropW(h,L"kinan-launch")!=0,on=SendMessage(h,BM_GETCHECK,0,0)==BST_CHECKED;
 Graphics g(dc);g.SetSmoothingMode(SmoothingModeAntiAlias);
 if(!launch)round(g,pal.card,pal.hair,RectF(.5f,.5f,(REAL)rc.right-1,(REAL)rc.bottom-1),(REAL)px(14));
 int sw=px(40),sh=px(22),pad=px(2),thumb=px(18);
 int sx,sy=(rc.bottom-sh)/2;
 if(launch)sx=rtl?rc.right-sw:0;
 else sx=rtl?px(14):rc.right-px(14)-sw;
 round(g,on?pal.primary:pal.off,on?pal.primary:pal.off,RectF((REAL)sx,(REAL)sy,(REAL)sw,(REAL)sh),sh/2.0f,false);
 int tx=on?(rtl?sx+pad:sx+sw-pad-thumb):(rtl?sx+sw-pad-thumb:sx+pad);
 SolidBrush thumbBrush(on?pal.onPrimary:Color(255,255,255,255));
 g.FillEllipse(&thumbBrush,(REAL)tx,(REAL)(sy+pad),(REAL)thumb,(REAL)thumb);
 wchar_t label[512];GetWindowTextW(h,label,512);
 RECT t=rc;
 if(launch){int gap=px(11);if(rtl)t.right=sx-gap;else t.left=sx+sw+gap;}
 else if(rtl){int gap=px(12);t.right=rc.right-px(14);t.left=sx+sw+gap;}
 else{int gap=px(12);t.left=px(14);t.right=sx-gap;}
 HFONT old=(HFONT)SelectObject(dc,launch?launchFont:optionFont);
 SetBkMode(dc,TRANSPARENT);SetTextColor(dc,rgb(pal.text));
 DrawTextW(dc,label,-1,&t,DT_NOPREFIX|DT_SINGLELINE|DT_VCENTER|DT_END_ELLIPSIS|(rtl?DT_RIGHT|DT_RTLREADING:DT_LEFT));
 SelectObject(dc,old);
 if(focusVisible(h)){
  if(launch)round(g,Color(0,0,0,0),pal.text,RectF((REAL)(sx-px(3))+.5f,(REAL)(sy-px(3))+.5f,(REAL)(sw+px(6))-1,(REAL)(sh+px(6))-1),(REAL)px(11),true,1.5f);
  else round(g,Color(0,0,0,0),pal.text,RectF((REAL)px(2)+.5f,(REAL)px(2)+.5f,(REAL)(rc.right-px(4))-1,(REAL)(rc.bottom-px(4))-1),(REAL)px(14),true,1.5f);
 }
}

static LRESULT CALLBACK pathProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR){
 if(msg==WM_SETTEXT){LRESULT result=DefSubclassProc(h,msg,w,l);InvalidateRect(h,0,TRUE);return result;}
 if(msg==WM_ERASEBKGND)return 1;
 return DefSubclassProc(h,msg,w,l);
}
static LRESULT CALLBACK checkProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR){
 if(msg==WM_PAINT){PAINTSTRUCT p;HDC dc=BeginPaint(h,&p);paintCheck(h,dc);EndPaint(h,&p);return 0;}
 if(msg==WM_PRINTCLIENT){paintCheck(h,(HDC)w);return 0;}
 if(msg==WM_ERASEBKGND)return 1;
 if(msg==BM_SETCHECK||msg==BM_CLICK||msg==WM_SETFOCUS||msg==WM_KILLFOCUS||msg==WM_KEYUP||msg==WM_LBUTTONUP){
  LRESULT result=DefSubclassProc(h,msg,w,l);InvalidateRect(h,0,FALSE);return result;
 }
 return DefSubclassProc(h,msg,w,l);
}
static LRESULT CALLBACK buttonProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR){
 if(msg==WM_MOUSEMOVE){
  if(!GetPropW(h,L"kinan-hover")){
   SetPropW(h,L"kinan-hover",(HANDLE)1);
   TRACKMOUSEEVENT track={sizeof(track),TME_LEAVE,h,0};TrackMouseEvent(&track);
   InvalidateRect(h,0,FALSE);
  }
 }else if(msg==WM_MOUSELEAVE){
  RemovePropW(h,L"kinan-hover");InvalidateRect(h,0,FALSE);
 }else if(msg==WM_ENABLE)InvalidateRect(h,0,FALSE);
 return DefSubclassProc(h,msg,w,l);
}
static HWND control(HWND page,const wchar_t* cls,int id,const wchar_t* value,int x,int y,int w,int h,DWORD style,double size=14,int weight=400,bool right=false){
 DWORD ex=rtl?WS_EX_RTLREADING:0;if(right)ex|=WS_EX_RIGHT;
 HWND c=CreateWindowExW(ex,cls,value,WS_CHILD|WS_VISIBLE|style,px(x),px(y),px(w),px(h),page,
  (HMENU)(INT_PTR)id,GetModuleHandleW(0),0);
 SendMessage(c,WM_SETFONT,(WPARAM)font(size,weight),TRUE);SetWindowTheme(c,L"",L"");return c;
}
static HWND button(HWND p,int id,TextKey k,int x,int y,int w,int h,int size=14){
 HWND c=control(p,L"BUTTON",id,texts[k],x,y,w,h,BS_OWNERDRAW|WS_TABSTOP,size,id==2001?600:500);
 SetWindowSubclass(c,buttonProc,1,0);return c;
}
static HWND check(HWND p,int id,TextKey k,int x,int y,int w,int h){
 HWND c=control(p,L"BUTTON",id,texts[k],x,y,w,h,BS_AUTOCHECKBOX|WS_TABSTOP,13);
 SetWindowSubclass(c,checkProc,1,0);return c;
}
static HWND captionButton(HWND p,int id,TextKey k,int x,int y,int w,int h){
 HWND c=control(p,L"BUTTON",id,texts[k],x,y,w,h,BS_OWNERDRAW|WS_TABSTOP,12.5,400);
 SetWindowSubclass(c,buttonProc,1,0);return c;
}

static void drawHeader(HDC dc){
 Graphics g(dc);g.SetSmoothingMode(SmoothingModeAntiAlias);
 SolidBrush head(pal.head);g.FillRectangle(&head,0,0,px(720),px(150));
 kMark(g,(float)px(rtl?60:420),(float)px(-50),(float)px(240),Color(15,255,255,255));
 kMark(g,(float)px(28),(float)px(70),(float)px(58),Color(255,255,255,255));
 int wx=104,top=72;
 int kw=lg(measure(dc,brandFont,L"KINAN",4.5));
 drawText(dc,brandFont,pal.headText,L"KINAN",wx,top,kw+6,30,DT_LEFT|DT_VCENTER|DT_SINGLELINE,4.5);
 int sep=wx+kw+14;
 SolidBrush sepBrush(Color(255,110,110,110));
 g.FillRectangle(&sepBrush,(REAL)px(sep),(REAL)px(77),(REAL)std::max(1,px(1.5)),(REAL)px(26));
 int ax=sep+16;
 drawText(dc,brandFont,pal.headText,L"كــــنــــان",ax,top,190,30,DT_LEFT|DT_VCENTER|DT_SINGLELINE|DT_RTLREADING);
 drawText(dc,browserFont,pal.headSub,L"BROWSER",wx,108,240,18,DT_LEFT|DT_TOP|DT_SINGLELINE,7.4);
 int titleW=400;
 drawText(dc,captionFont,pal.headSub,texts[removing()?TXT_unWindow:TXT_window],rtl?288:28,7,titleW,32,startFlags());
 // The v1.1 progress hairline: a quiet track with the real NSIS percentage.
 SolidBrush track(Color(26,255,255,255));
 g.FillRectangle(&track,0.0f,(REAL)px(148),(REAL)px(720),(REAL)px(2));
 int percent=isProgress()?shownPercent:isDone()?100:0;
 if(percent>0){
  SolidBrush fill(Color(255,255,255,255));
  g.FillRectangle(&fill,0.0f,(REAL)px(148),(REAL)px(720*percent/100),(REAL)px(2));
 }
}

static void drawReady(HDC dc){
 drawText(dc,h1Font,pal.text,texts[TXT_readyTitle],32,168,656,30,startFlags());
 drawText(dc,subFont,pal.sub,texts[TXT_readySub],32,200,656,20,startFlags());
}

// Remover confirm: same title/sub rhythm as the ready page; the note sits under the data card.
static void drawRemove(HDC dc){
 drawText(dc,h1Font,pal.text,texts[TXT_unTitle],32,168,656,30,startFlags());
 drawText(dc,subFont,pal.sub,texts[TXT_unSub],32,200,656,20,startFlags());
 drawText(dc,noteFont,pal.faint,texts[TXT_unDataNote],46,359,628,18,startFlags());
}

static int stepIndex(){
 if(phase>=5)return 3;
 if(phase<=1)return 0;
 return std::min(3,phase-1);
}
static void drawProgress(HDC dc){
 int rx=rtl?562:32,ry=214;
 Graphics g(dc);g.SetSmoothingMode(SmoothingModeAntiAlias);
 float bx=(float)px(rx+9),by=(float)px(ry+9),bs=(float)px(108);
 Pen track(pal.track,(REAL)px(9));g.DrawEllipse(&track,bx,by,bs,bs);
 if(shownPercent>0){
  Pen arc(pal.text,(REAL)px(9));
  arc.SetStartCap(LineCapRound);arc.SetEndCap(LineCapRound);
  if(shownPercent>=100)g.DrawEllipse(&arc,bx,by,bs,bs);
  else g.DrawArc(&arc,bx,by,bs,bs,-90.0f,360.0f*shownPercent/100.0f);
 }
 wchar_t number[8];wsprintfW(number,L"%d",shownPercent);
 int nw=lg(measure(dc,pctFont,number)),uw=lg(measure(dc,pctUnitFont,L"%"));
 int gap=1,total=nw+gap+uw,left=rx+63-total/2;
 // Keep the designed baseline, but do not clip glyphs to the 42-unit alignment box.
 // The bundled face has a 59-pixel GDI line at 96 DPI, so digits can extend above it.
 drawText(dc,pctFont,pal.text,number,left,ry+40,nw+4,42,DT_LEFT|DT_BOTTOM|DT_SINGLELINE|DT_NOCLIP);
 drawText(dc,pctUnitFont,pal.text,L"%",left+nw+gap,ry+40,uw+4,42,DT_LEFT|DT_BOTTOM|DT_SINGLELINE|DT_NOCLIP);
 int textX=rtl?32:214;
 drawText(dc,pTitleFont,pal.text,texts[removing()?TXT_removing:updateMode?TXT_updateTitle:TXT_installing],textX,214,474,30,startFlags());
 drawText(dc,subFont,pal.sub,texts[!removing()&&updateMode?TXT_updateSub:TXT_progressSub],textX,245,474,20,startFlags());
 // One thin spine behind the four 17px dots (30px rows, 2px gap).
 int spineX=rtl?497:222;
 SolidBrush spine(pal.line);g.FillRectangle(&spine,(REAL)px(spineX),(REAL)px(295),(REAL)std::max(1,px(1)),(REAL)px(98));
 int step=stepIndex();
 for(int i=0;i<4;i++){
  int x=rtl?489:214,y=281+i*32+6;
  bool done=phase>=5||i<step,cur=!done&&i==step;
  SolidBrush dotBg(pal.bg);g.FillEllipse(&dotBg,(REAL)px(x),(REAL)px(y),(REAL)px(17),(REAL)px(17));
  if(done){
   SolidBrush fill(pal.text);g.FillEllipse(&fill,(REAL)px(x),(REAL)px(y),(REAL)px(17),(REAL)px(17));
   checkMark(g,(float)px(x+3.5f),(float)px(y+3.5f),(float)px(10),pal.bg,(REAL)std::max(1,px(1.8)));
  }else{
   Pen ring(cur?pal.text:pal.off,(REAL)px(1.5));g.DrawEllipse(&ring,(REAL)px(x)+.75f,(REAL)px(y)+.75f,(REAL)px(17)-1.5f,(REAL)px(17)-1.5f);
   if(cur){
    Pen spinArc(pal.text,(REAL)px(1.5));
    g.DrawArc(&spinArc,(REAL)px(x+4)+.75f,(REAL)px(y+4)+.75f,(REAL)px(9)-1.5f,(REAL)px(9)-1.5f,(REAL)spin,270);
   }
  }
 }
 if(!installDir.empty())
  drawText(dc,noteFont,pal.faint,installDir.c_str(),32,449,656,18,DT_NOPREFIX|DT_SINGLELINE|DT_VCENTER|DT_PATH_ELLIPSIS|(rtl?DT_RIGHT:DT_LEFT));
}

static void drawDone(HDC dc){
 Graphics g(dc);g.SetSmoothingMode(SmoothingModeAntiAlias);
 int cx=rtl?592:32,cy=222;
 Pen frame(pal.line,(REAL)px(1));g.DrawEllipse(&frame,(REAL)px(cx)+.5f,(REAL)px(cy)+.5f,(REAL)px(96)-1,(REAL)px(96)-1);
 SolidBrush fill(pal.text);g.FillEllipse(&fill,(REAL)px(cx+10),(REAL)px(cy+10),(REAL)px(76),(REAL)px(76));
 checkMark(g,(float)px(cx+29.5f),(float)px(cy+29.5f),(float)px(37),pal.bg,(REAL)px(2.6));
 int x=rtl?32:174,w=514;
 // The remover has no launch switch, so its title and line sit centred on the 96px seal.
 int titleY=removing()?236:235,subY=removing()?272:270;
 drawText(dc,doneFont,pal.text,texts[removing()?TXT_unDoneTitle:TXT_doneTitle],x,titleY,w,32,startFlags());
 drawText(dc,subFont,pal.sub,texts[removing()?TXT_unDoneSub:TXT_doneSub],x,subY,w,20,startFlags());
}

static void drawPage(HDC dc){
 RECT r;GetClientRect(currentPage,&r);FillRect(dc,&r,bgBrush);
 drawHeader(dc);
 if(screenId==1)drawReady(dc);
 else if(screenId==4)drawRemove(dc);
 else if(isProgress())drawProgress(dc);
 else drawDone(dc);
}

static void updatePercent(HWND page){
 int target=0;
 if(actualProgress&&IsWindow(actualProgress)){
  PBRANGE range={};SendMessage(actualProgress,PBM_GETRANGE,0,(LPARAM)&range);
  int pos=(int)SendMessage(actualProgress,PBM_GETPOS,0,0);
  if(range.iHigh>range.iLow)target=std::max(0,std::min(100,100*(pos-range.iLow)/(range.iHigh-range.iLow)));
 }
 if(phase>=5)target=100;
 if(target>shownPercent)shownPercent=std::min(target,shownPercent+3);
 wchar_t number[8];wsprintfW(number,L"%d",shownPercent);
 HWND num=GetDlgItem(page,2020);
 if(num){wchar_t old[8];GetWindowTextW(num,old,8);if(lstrcmpW(old,number))SetWindowTextW(num,number);}
 HDC dc=GetDC(page);
 int nw=measure(dc,pctFont,number);
 ReleaseDC(page,dc);
 int rx=rtl?562:32;
 int start=px(rx+63)-nw/2;
 if(num)MoveWindow(num,start,px(244),0,0,FALSE);
 // Double-buffered page repaint keeps the ring, hairline and step spinner in sync.
 InvalidateRect(page,0,FALSE);
}
static void refreshSteps(HWND page){
 HWND target=GetDlgItem(page,2030);
 if(!target)return;
 int step=stepIndex();
 for(int i=0;i<4;i++){
  HWND item=GetDlgItem(page,2030+i);if(!item)continue;
  SendMessage(item,WM_SETFONT,(WPARAM)((i==step&&phase<5)?stepBold:stepFont),TRUE);
 }
}

static LRESULT CALLBACK pageProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR){
 if(msg==WM_COMMAND&&HIWORD(w)==BN_CLICKED){
  int id=LOWORD(w);HWND parent=GetParent(h);
  if(id==2001||id==2002){SendMessage(GetDlgItem(parent,id==2001?1:2),BM_CLICK,0,0);return 0;}
  if(id==2003){
   BROWSEINFOW info={};info.hwndOwner=parent;info.lpszTitle=texts[TXT_folder];info.ulFlags=BIF_RETURNONLYFSDIRS|BIF_NEWDIALOGSTYLE;
   PIDLIST_ABSOLUTE result=SHBrowseForFolderW(&info);
   if(result){wchar_t dir[MAX_PATH];if(SHGetPathFromIDListW(result,dir))SetWindowTextW(GetDlgItem(h,2015),dir);CoTaskMemFree(result);}
   return 0;
  }
  if(id==2004){ShellExecuteW(parent,L"open",L"https://github.com/kinanbrowser/windows/blob/main/docs/SECURITY.md",0,0,SW_SHOWNORMAL);return 0;}
  if(id==2005){ShowWindow(parent,SW_MINIMIZE);return 0;}
  if(id==2006){PostMessage(parent,WM_CLOSE,0,0);return 0;}
 }
 if(msg==WM_LBUTTONDOWN||msg==WM_LBUTTONDBLCLK){
  int x=GET_X_LPARAM(l),y=GET_Y_LPARAM(l);
  if(y<px(46)&&x>=0){ReleaseCapture();SendMessage(GetParent(h),WM_NCLBUTTONDOWN,HTCAPTION,0);return 0;}
 }
 if(msg==WM_PAINT){PAINTSTRUCT p;HDC dc=BeginPaint(h,&p);RECT rc;GetClientRect(h,&rc);
  HDC mem=CreateCompatibleDC(dc);HBITMAP bmp=CreateCompatibleBitmap(dc,rc.right,rc.bottom);
  HGDIOBJ old=SelectObject(mem,bmp);drawPage(mem);
  BitBlt(dc,p.rcPaint.left,p.rcPaint.top,p.rcPaint.right-p.rcPaint.left,p.rcPaint.bottom-p.rcPaint.top,
   mem,p.rcPaint.left,p.rcPaint.top,SRCCOPY);
  SelectObject(mem,old);DeleteObject(bmp);DeleteDC(mem);EndPaint(h,&p);return 0;}
 if(msg==WM_PRINTCLIENT){drawPage((HDC)w);return 0;}
 if(msg==WM_ERASEBKGND)return 1;
 if(msg==WM_CTLCOLORSTATIC||msg==WM_CTLCOLORBTN){
  HWND item=(HWND)l;int id=GetDlgCtrlID(item);
  SetBkMode((HDC)w,TRANSPARENT);
  if(id>=2030&&id<2034){
   int step=stepIndex(),index=id-2030;
   SetTextColor((HDC)w,rgb(phase>=5||index<step?pal.sub:index==step?pal.text:pal.faint));
  }else SetTextColor((HDC)w,rgb(pal.text));
  return(LRESULT)bgBrush;
 }
 if(msg==WM_DRAWITEM){
  auto d=(DRAWITEMSTRUCT*)l;
  if(d->CtlID==2015)paintPath(d->hwndItem,d->hDC);
  else if(d->CtlID==2005||d->CtlID==2006)paintCaption(d->hwndItem,d->hDC,d->CtlID);
  else paintButton(d->hwndItem,d->hDC);
  return TRUE;
 }
 if(msg==WM_TIMER&&w==7201){
  spin=(spin+32)%360;updatePercent(h);return 0;
 }
 if(msg==WM_NCDESTROY){KillTimer(h,7201);RemoveWindowSubclass(h,pageProc,1);}
 return DefSubclassProc(h,msg,w,l);
}

static LRESULT CALLBACK frameProc(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR){
 if(msg==WM_NCCALCSIZE&&w)return 0;
 if(msg==WM_GETMINMAXINFO){
  auto info=(MINMAXINFO*)l;info->ptMinTrackSize.x=px(720);info->ptMinTrackSize.y=px(480);
  info->ptMaxTrackSize.x=px(720);info->ptMaxTrackSize.y=px(480);return 0;
 }
 if(msg==WM_SYSCOMMAND&&(w&0xFFF0)==SC_MAXIMIZE)return 0;
 if(msg==WM_ERASEBKGND)return 1;
 if(msg==WM_NCDESTROY)RemoveWindowSubclass(h,frameProc,1);
 return DefSubclassProc(h,msg,w,l);
}
static void roundWindow(HWND h){
 HMODULE dwm=LoadLibraryW(L"dwmapi.dll");if(!dwm)return;
 typedef HRESULT(WINAPI*SetAttr)(HWND,DWORD,LPCVOID,DWORD);
 auto set=(SetAttr)GetProcAddress(dwm,"DwmSetWindowAttribute");
 if(set){
  int corner=2;set(h,33,&corner,sizeof(corner)); // DWMWA_WINDOW_CORNER_PREFERENCE = ROUND
  DWORD border=0xFFFFFFFE;set(h,34,&border,sizeof(border)); // DWMWA_COLOR_NONE
  BOOL darkMode=dark?TRUE:FALSE;set(h,20,&darkMode,sizeof(darkMode));
 }
 FreeLibrary(dwm);
}
static bool readDark(){
 HKEY key=0;DWORD value=1,size=sizeof(value),type=0;
 if(RegOpenKeyExW(HKEY_CURRENT_USER,L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",0,KEY_QUERY_VALUE,&key)==ERROR_SUCCESS){
  if(RegQueryValueExW(key,L"AppsUseLightTheme",0,&type,(LPBYTE)&value,&size)==ERROR_SUCCESS&&type==REG_DWORD&&value==0)dark=true;
  RegCloseKey(key);
 }
 return dark;
}

extern "C" __declspec(dllexport) int __cdecl Init(HWND parent,const wchar_t* fontDir){
 GdiplusStartupInput input;GdiplusStartup(&gdip,&input,0);
 for(int w:{300,400,500,600}){wchar_t file[MAX_PATH];wsprintfW(file,L"%s\\KINANSetup-%d.ttf",fontDir,w);AddFontResourceExW(file,FR_PRIVATE,0);}
 HDC dc=GetDC(parent);dpi=GetDeviceCaps(dc,LOGPIXELSX);ReleaseDC(parent,dc);
 readDark();applyTheme();makeFonts();
 LONG_PTR style=GetWindowLongPtr(parent,GWL_STYLE);
 style&=~(WS_CAPTION|WS_MAXIMIZEBOX);
 style|=WS_THICKFRAME|WS_CLIPCHILDREN;
 SetWindowLongPtr(parent,GWL_STYLE,style);
 LONG_PTR ex=GetWindowLongPtr(parent,GWL_EXSTYLE);
 ex&=~WS_EX_LAYOUTRTL;ex|=WS_EX_APPWINDOW;
 SetWindowLongPtr(parent,GWL_EXSTYLE,ex);
 SetWindowSubclass(parent,frameProc,1,0);
 int width=px(720),height=px(480);
 MONITORINFO monitor={sizeof(monitor)};
 HMONITOR screen=MonitorFromWindow(parent,MONITOR_DEFAULTTONEAREST);
 if(screen&&GetMonitorInfoW(screen,&monitor)){
  RECT work=monitor.rcWork;int x=work.left+(work.right-work.left-width)/2,y=work.top+(work.bottom-work.top-height)/2;
  SetWindowPos(parent,0,x,y,width,height,SWP_NOZORDER|SWP_FRAMECHANGED);
 }else SetWindowPos(parent,0,0,0,width,height,SWP_NOMOVE|SWP_NOZORDER|SWP_FRAMECHANGED);
 roundWindow(parent);
 for(HWND child=GetWindow(parent,GW_CHILD);child;child=GetWindow(child,GW_HWNDNEXT))ShowWindow(child,SW_HIDE);
 return dpi;
}
extern "C" __declspec(dllexport) void __cdecl Theme(int mode){
 if(mode>=0)dark=mode==1;
 applyTheme();
 if(IsWindow(currentPage))InvalidateRect(currentPage,0,TRUE);
}
extern "C" __declspec(dllexport) void __cdecl Render(HWND page,HWND parent,int language,int screen,int update,const wchar_t* dir){
 currentPage=page;screenId=screen;rtl=language==1025;texts=rtl?arText:enText;
 updateMode=update!=0;installDir=dir?dir:L"";
 if(!isProgress())actualProgress=0;
 SetWindowLongPtr(parent,GWL_EXSTYLE,GetWindowLongPtr(parent,GWL_EXSTYLE)&~WS_EX_LAYOUTRTL);
 SetWindowLongPtr(page,GWL_EXSTYLE,GetWindowLongPtr(page,GWL_EXSTYLE)&~WS_EX_LAYOUTRTL);
 for(HWND child=GetWindow(parent,GW_CHILD);child;child=GetWindow(child,GW_HWNDNEXT))if(child!=page)ShowWindow(child,SW_HIDE);
 SetWindowTextW(parent,texts[removing()?TXT_unWindow:TXT_window]);
 SetWindowLongPtr(page,GWL_STYLE,GetWindowLongPtr(page,GWL_STYLE)|WS_CLIPCHILDREN);
 SetWindowLongPtr(parent,GWL_STYLE,GetWindowLongPtr(parent,GWL_STYLE)|WS_CLIPCHILDREN);
 SetWindowLongPtr(page,GWL_EXSTYLE,GetWindowLongPtr(page,GWL_EXSTYLE)|WS_EX_CONTROLPARENT);
 SetWindowPos(page,0,0,0,px(720),px(480),SWP_NOZORDER|SWP_FRAMECHANGED);
 ShowWindow(page,SW_SHOW);
 SetWindowSubclass(page,pageProc,1,0);
 const int bodyX=32,bodyW=656;
 int capY=7,capW=40,capH=32;
 int minX=rtl?28:720-28-capW*2-2;
 int closeX=minX+capW+2;
 if(screen==1){
  HWND path=control(page,L"STATIC",2015,L"",bodyX,233,bodyW,56,SS_OWNERDRAW|SS_NOTIFY,13);
  SetWindowSubclass(path,pathProc,1,0);
  HDC dc=GetDC(page);
  changeWidth=std::max(70,lg(measure(dc,smallFont,texts[TXT_change]))+26);
  ReleaseDC(page,dc);
  int changeX=rtl?bodyX+12:720-bodyX-12-changeWidth;
  button(page,2003,TXT_change,changeX,245,changeWidth,32,12);
  int colA=rtl?364:32,colB=rtl?32:364;
  check(page,2010,TXT_desktop,colA,299,324,52);
  check(page,2011,TXT_startMenu,colB,299,324,52);
  // Three options: the two shortcuts side by side, the default-browser card across the full width.
  check(page,2012,TXT_makeDefault,bodyX,359,bodyW,52);
  int primaryW=150;
  int primaryX=rtl?720-bodyX-primaryW:bodyX;
  HDC dc2=GetDC(page);
  int secW=std::max(92,lg(measure(dc2,buttonFont,texts[TXT_cancel]))+40);
  int linkW=lg(measure(dc2,linkFont,texts[TXT_privacy]));
  ReleaseDC(page,dc2);
  int secX=rtl?primaryX-10-secW:primaryX+primaryW+10;
  int linkX=rtl?bodyX:720-bodyX-linkW;
  button(page,2001,TXT_install,primaryX,422,primaryW,46,14);
  button(page,2002,TXT_cancel,secX,422,secW,46,14);
  HWND link=control(page,L"BUTTON",2004,texts[TXT_privacy],linkX,422,linkW,46,BS_OWNERDRAW|WS_TABSTOP,11.5,400);
  SetWindowSubclass(link,buttonProc,1,0);
  captionButton(page,2005,TXT_minimize,minX,capY,capW,capH);
  captionButton(page,2006,TXT_close,closeX,capY,capW,capH);
  InvalidateRect(page,0,TRUE);SetFocus(GetDlgItem(page,2001));
 }else if(screen==4){
  // Remover confirm: the folder being removed (read-only), the opt-in data card, Uninstall / Cancel.
  HWND path=control(page,L"STATIC",2015,L"",bodyX,233,bodyW,56,SS_OWNERDRAW|SS_NOTIFY,13);
  SetWindowSubclass(path,pathProc,1,0);
  check(page,2016,TXT_unDeleteData,bodyX,299,bodyW,52);
  int primaryW=150;
  int primaryX=rtl?720-bodyX-primaryW:bodyX;
  HDC dc=GetDC(page);
  int secW=std::max(92,lg(measure(dc,buttonFont,texts[TXT_cancel]))+40);
  ReleaseDC(page,dc);
  int secX=rtl?primaryX-10-secW:primaryX+primaryW+10;
  button(page,2001,TXT_uninstall,primaryX,422,primaryW,46,14);
  button(page,2002,TXT_cancel,secX,422,secW,46,14);
  captionButton(page,2005,TXT_minimize,minX,capY,capW,capH);
  captionButton(page,2006,TXT_close,closeX,capY,capW,capH);
  // Removing is the risky choice: the keyboard starts on Cancel.
  InvalidateRect(page,0,TRUE);SetFocus(GetDlgItem(page,2002));
 }else if(isProgress()){
  shownPercent=0;
  control(page,L"STATIC",2020,L"0",0,0,0,0,SS_LEFT|SS_CENTERIMAGE|SS_NOPREFIX,34,600);
  for(int i=0;i<4;i++)control(page,L"STATIC",2030+i,(removing()?texts[TXT_r1+i]:updateMode?texts[TXT_u1+i]:texts[TXT_s1+i]),rtl?32:242,281+i*32,446,30,SS_CENTERIMAGE|(rtl?SS_RIGHT:SS_LEFT),13,400);
  refreshSteps(page);
  captionButton(page,2005,TXT_minimize,minX,capY,capW,capH);
  HWND close=captionButton(page,2006,TXT_close,closeX,capY,capW,capH);
  EnableWindow(close,FALSE);
  HMENU menu=GetSystemMenu(parent,FALSE);EnableMenuItem(menu,SC_CLOSE,MF_BYCOMMAND|MF_GRAYED);DrawMenuBar(parent);
  SetTimer(page,7201,80,0);
  InvalidateRect(page,0,TRUE);SetFocus(page);
 }else{
  if(screen==3){
   HDC dc=GetDC(page);
   int launchW=40+11+lg(measure(dc,launchFont,texts[TXT_launchNow]));
   ReleaseDC(page,dc);
   int launchX=rtl?546-launchW:174;
   HWND launch=check(page,2014,TXT_launchNow,launchX,308,launchW,34);
   SetPropW(launch,L"kinan-launch",(HANDLE)1);
  }
  int finishX=rtl?720-bodyX-150:bodyX;
  button(page,2001,TXT_finish,finishX,422,150,46,14);
  captionButton(page,2005,TXT_minimize,minX,capY,capW,capH);
  captionButton(page,2006,TXT_close,closeX,capY,capW,capH);
  HMENU menu=GetSystemMenu(parent,FALSE);EnableMenuItem(menu,SC_CLOSE,MF_BYCOMMAND|MF_ENABLED);DrawMenuBar(parent);
  InvalidateRect(page,0,TRUE);SetFocus(GetDlgItem(page,2001));
 }
}
extern "C" __declspec(dllexport) void __cdecl Progress(HWND page,HWND nativeBar){
 actualProgress=nativeBar;
 HWND child=GetWindow(page,GW_CHILD);
 while(child){HWND next=GetWindow(child,GW_HWNDNEXT);ShowWindow(child,SW_HIDE);child=next;}
}
extern "C" __declspec(dllexport) void __cdecl Phase(int next){
 phase=next;if(next==5)shownPercent=100;
 if(IsWindow(currentPage)){
  refreshSteps(currentPage);
  InvalidateRect(currentPage,0,FALSE);UpdateWindow(currentPage);
 }
}
extern "C" __declspec(dllexport) int __cdecl CheckTarget(const wchar_t* target,unsigned long requiredKB){
 std::wstring dir(target);if(dir.size()<4||dir[1]!=L':'||dir.find(L'"')!=std::wstring::npos||dir.find(L"..")!=std::wstring::npos)return -3;
 wchar_t windows[MAX_PATH];GetWindowsDirectoryW(windows,MAX_PATH);if(_wcsnicmp(target,windows,wcslen(windows))==0)return -3;
 DWORD attr=GetFileAttributesW(target);
 if(attr!=INVALID_FILE_ATTRIBUTES){
  if(attr&FILE_ATTRIBUTE_REPARSE_POINT)return -3;
  std::wstring app=dir+L"\\KINAN Browser.exe";WIN32_FIND_DATAW item;HANDLE list=FindFirstFileW((dir+L"\\*").c_str(),&item);bool any=false;
  if(list!=INVALID_HANDLE_VALUE){do{if(wcscmp(item.cFileName,L".")&&wcscmp(item.cFileName,L".."))any=true;}while(FindNextFileW(list,&item));FindClose(list);}
  if(any&&GetFileAttributesW(app.c_str())==INVALID_FILE_ATTRIBUTES)return -3;
 }
 while(GetFileAttributesW(dir.c_str())==INVALID_FILE_ATTRIBUTES){size_t at=dir.find_last_of(L"\\/");if(at==std::wstring::npos)return -3;dir.resize(at==2?3:at);}
 ULARGE_INTEGER free={};if(!GetDiskFreeSpaceExW(dir.c_str(),&free,0,0)||free.QuadPart<(ULONGLONG)requiredKB*1024*2)return -2;
 wchar_t temp[80];wsprintfW(temp,L"\\.kinan-write-%lu-%lu.tmp",GetCurrentProcessId(),GetTickCount());
 HANDLE f=CreateFileW((dir+temp).c_str(),GENERIC_WRITE,0,0,CREATE_NEW,FILE_ATTRIBUTE_TEMPORARY|FILE_FLAG_DELETE_ON_CLOSE,0);
 if(f==INVALID_HANDLE_VALUE)return 0;CloseHandle(f);return 1;
}
static bool InFolder(const wchar_t* full,const wchar_t* dir){
 size_t n=wcslen(dir);while(n&&(dir[n-1]==L'\\'||dir[n-1]==L'/'))n--;
 return n&&!_wcsnicmp(full,dir,n)&&(full[n]==L'\\'||full[n]==L'/');
}
static int ForEachInFolder(const wchar_t* dir,bool terminate){
 HANDLE snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);if(snapshot==INVALID_HANDLE_VALUE)return 1;
 PROCESSENTRY32W item={};item.dwSize=sizeof(item);int count=0;const DWORD self=GetCurrentProcessId();
 if(Process32FirstW(snapshot,&item))do{
  if(item.th32ProcessID==self)continue;
  HANDLE process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|(terminate?PROCESS_TERMINATE:0),FALSE,item.th32ProcessID);if(!process)continue;
  wchar_t full[32768];DWORD size=32768;
  if(QueryFullProcessImageNameW(process,0,full,&size)&&InFolder(full,dir)){count++;if(terminate)TerminateProcess(process,1);}
  CloseHandle(process);
 }while(Process32NextW(snapshot,&item));CloseHandle(snapshot);return count;
}
extern "C" __declspec(dllexport) int __cdecl AppRunning(const wchar_t* dir){return ForEachInFolder(dir,false)>0;}
extern "C" __declspec(dllexport) int __cdecl WaitAppExit(const wchar_t* dir,int milliseconds){
 for(int waited=0;;waited+=250){if(!AppRunning(dir))return 0;if(waited>=milliseconds)return 1;Sleep(250);}
}
extern "C" __declspec(dllexport) int __cdecl EndApp(const wchar_t* dir){ForEachInFolder(dir,true);return WaitAppExit(dir,5000);}
extern "C" __declspec(dllexport) int __cdecl StopReminderAgent(){
 HANDLE stop=OpenEventW(EVENT_MODIFY_STATE,FALSE,L"Local\\KINAN.Reminder.Stop");if(!stop)return 0;
 SetEvent(stop);CloseHandle(stop);return 1;
}
