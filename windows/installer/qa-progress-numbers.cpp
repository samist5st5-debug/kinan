// Run as an x86 Windows C++ test with the same libraries as the NSIS plug-in.
// Uses the installer paint function and private production fonts, never runs an install.
#include <cstdio>
#include "setup-ui.cpp"

struct Frame {
 HDC dc=CreateCompatibleDC(nullptr);
 HBITMAP bitmap=nullptr;
 HGDIOBJ previous=nullptr;
 unsigned* pixels=nullptr;
 int width,height;
 Frame(int w,int h):width(w),height(h){
  BITMAPINFO info={};
  info.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth=w;
  info.bmiHeader.biHeight=-h;
  info.bmiHeader.biPlanes=1;
  info.bmiHeader.biBitCount=32;
  info.bmiHeader.biCompression=BI_RGB;
  bitmap=CreateDIBSection(dc,&info,DIB_RGB_COLORS,reinterpret_cast<void**>(&pixels),nullptr,0);
  if(bitmap)previous=SelectObject(dc,bitmap);
 }
 ~Frame(){if(previous)SelectObject(dc,previous);if(bitmap)DeleteObject(bitmap);DeleteDC(dc);}
};

int wmain(int argc,wchar_t** argv){
 if(argc!=2)return 2;
 GdiplusStartupInput input;
 if(GdiplusStartup(&gdip,&input,nullptr)!=Ok)return 2;
 for(int weight:{400,500,600}){
  auto fontPath=std::wstring(argv[1])+L"\\KINANSetup-"+std::to_wstring(weight)+L".ttf";
  if(!AddFontResourceExW(fontPath.c_str(),FR_PRIVATE,nullptr))return 2;
 }
 int checks=0;
 for(int scale:{96,120,144,168,192,240,288}){
  dpi=scale;makeFonts();Frame actual(px(720),px(360)),reference(px(720),px(360));
  if(!actual.pixels||!reference.pixels)return 2;
  const auto previous=SelectObject(reference.dc,pctFont);
  wchar_t face[64]={};
  GetTextFaceW(reference.dc,64,face);
  SelectObject(reference.dc,previous);
  if(wcscmp(face,L"KINAN Setup SemiBold")!=0)return 2;
  for(bool arabic:{false,true})for(bool night:{false,true}){
   rtl=arabic;dark=night;texts=rtl?arText:enText;applyTheme();
   const unsigned background=(pal.bg.GetR()<<16)|(pal.bg.GetG()<<8)|pal.bg.GetB();
   for(int mode:{2,5})for(int percent:{0,9,10,25,37,46,88,99,100}){
    screenId=mode;shownPercent=percent;
    std::fill(actual.pixels,actual.pixels+actual.width*actual.height,background);
    std::fill(reference.pixels,reference.pixels+reference.width*reference.height,background);
    drawProgress(actual.dc);
    const int x=rtl?562:32,y=214;
    wchar_t number[8];wsprintfW(number,L"%d",percent);
    const int nw=lg(measure(reference.dc,pctFont,number)),uw=lg(measure(reference.dc,pctUnitFont,L"%"));
    const int left=x+63-(nw+1+uw)/2;
    // Generous reference rectangles have the same bottom (the original layout
    // anchor) but start high enough to contain the entire GDI font line.
    drawText(reference.dc,pctFont,pal.text,number,left,y+12,nw+12,70,DT_LEFT|DT_BOTTOM|DT_SINGLELINE);
    drawText(reference.dc,pctUnitFont,pal.text,L"%",left+nw+1,y+12,uw+12,70,DT_LEFT|DT_BOTTOM|DT_SINGLELINE);
    GdiFlush();
    int ink=0,missing=0;
    for(int py=px(y+12);py<px(y+82);py++)for(int pxx=px(left);pxx<px(left+nw+uw+13);pxx++){
     const int at=py*actual.width+pxx;
     const unsigned expected=reference.pixels[at]&0xffffff;
     if(expected==background)continue;
     ++ink;
     if((actual.pixels[at]&0xffffff)!=expected)++missing;
    }
    if(!ink||missing){
     std::fprintf(stderr,"Clipped progress ink: dpi=%d rtl=%d dark=%d mode=%d number=%d missing=%d total=%d\n",scale,arabic,night,mode,percent,missing,ink);
     return 1;
    }
    ++checks;
   }
  }
  for(auto f:fonts)DeleteObject(f);
  fonts.clear();
 }
 std::printf("PASS %d native progress number/unit draws (7 DPIs, RTL/LTR, dark/light, setup/removal).\n",checks);
 return 0;
}
