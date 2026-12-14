import {loadBooks,externalLink} from "../acervo.js";
import {normalizedIsbn} from "../isbn.js";
const e=id=>document.getElementById(id), t=s=>window.editorialLanguage.text(s);
const say=s=>window.editorialLanguage.setText(e("notice"),s);
const isbn=normalizedIsbn(new URLSearchParams(location.search).get("isbn"));
const localIds=new Set(["9786597086986","9786597086993"]);
const key="ujn-reader:"+isbn;
function read(k,d){try{return localStorage.getItem(key+":"+k)??d}catch{return d}}
function write(k,v){try{localStorage.setItem(key+":"+k,String(v))}catch{}}
let flip,pdf,pages=[],busy=new Map(),rendered=new Set();
const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
function loadScript(src){return new Promise((resolve,reject)=>{const s=document.createElement("script");s.src=src;s.onload=resolve;s.onerror=reject;document.head.append(s);});}
function fail(){say("Não foi possível abrir o leitor interativo. Use o PDF original.");e("stage").hidden=true;e("controls").hidden=true;e("tip").hidden=true;}
async function draw(i){if(i<0||i>=pages.length||rendered.has(i))return;if(busy.has(i))return busy.get(i);const promise=(async()=>{const page=await pdf.getPage(i+1);const view=page.getViewport({scale:1});const scale=Math.min(2.2,1250/view.width,1750/view.height);const viewport=page.getViewport({scale});const canvas=pages[i].querySelector("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;pages[i].querySelector(".page-placeholder").hidden=true;rendered.add(i);})().finally(()=>busy.delete(i));busy.set(i,promise);return promise;}
function update(){const i=flip.getCurrentPageIndex();e("page").value=i+1;e("prev").disabled=i<=0;e("next").disabled=i>=pdf.numPages-1;write("page",i);for(let n=i-2;n<=i+4;n++)void draw(n)?.catch(()=>{});for(const n of [...rendered])if(Math.abs(n-i)>8&&!busy.has(n)){const c=pages[n].querySelector("canvas");c.width=c.height=1;pages[n].querySelector(".page-placeholder").hidden=false;rendered.delete(n);}}
function turn(direction){if(!flip)return;if(reduced){direction>0?flip.turnToNextPage():flip.turnToPrevPage();}else{direction>0?flip.flipNext():flip.flipPrev();}update();}
try{
 const b=(await loadBooks()).find(b=>b.isbn===isbn);if(!b)throw Error("book");e("title").textContent=b.title;document.title=b.title+" | UJN Reader";e("back").href="../livro/?isbn="+isbn;
 const original=externalLink("",b.documentUrl);if(original){for(const id of ["pdf","original"]){e(id).href=original.href;e(id).hidden=false;}e("fallback").hidden=false;}
 const url=localIds.has(isbn)?new URL("./pdfs/"+isbn+".pdf"+(isbn==="9786597086993"?"?v=20261214":""),location.href).href:(original&&original.href);
 if(!url)throw Error("PDF");
 const base="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
 const [lib]=await Promise.all([import(base+"pdf.min.mjs"),loadScript("https://cdn.jsdelivr.net/npm/page-flip@2.0.7/dist/js/page-flip.browser.js")]);lib.GlobalWorkerOptions.workerSrc=base+"pdf.worker.min.mjs";
 pdf=await lib.getDocument({url,isEvalSupported:false}).promise;
 const first=await pdf.getPage(1),v=first.getViewport({scale:1}),ratio=v.width/v.height;
 const start=Math.max(0,Math.min(pdf.numPages-1,Number(read("page",0))||0));
 for(let i=0;i<pdf.numPages;i++){const p=document.createElement("div");p.className="reader-page";const c=document.createElement("canvas");c.width=c.height=1;c.setAttribute("aria-label",t("Página")+" "+(i+1));const hint=document.createElement("span");hint.className="page-placeholder";hint.textContent=String(i+1);p.append(c,hint);pages.push(p);}
 e("stage").hidden=false;e("ebook-seal").hidden=!/Livro digital/i.test(b.format || "");const height=Math.max(320,Math.min(720,innerHeight*.73));const width=Math.round(height*ratio);
 flip=new window.St.PageFlip(e("flip"),{width,height,size:"stretch",minWidth:Math.min(240,width),maxWidth:Math.max(width,600),minHeight:300,maxHeight:820,maxShadowOpacity:.45,showCover:true,usePortrait:true,startPage:start,flippingTime:reduced?100:650,mobileScrollSupport:false,autoSize:true});
 flip.loadFromHTML(pages);flip.on("flip",update);flip.on("changeOrientation",update);
 e("page").max=pdf.numPages;e("total").textContent="/ "+pdf.numPages;e("controls").hidden=false;e("tip").hidden=false;e("notice").hidden=true;
 e("prev").onclick=()=>turn(-1);e("next").onclick=()=>turn(1);e("page").onchange=()=>{const i=Math.max(0,Math.min(pdf.numPages-1,(Number(e("page").value)||1)-1));flip.turnToPage(i);update();};
 document.addEventListener("keydown",ev=>{if(ev.target.closest("input,button,select,a,textarea"))return;if(ev.key==="ArrowRight"||ev.key==="ArrowLeft"){ev.preventDefault();turn(ev.key==="ArrowRight"?1:-1);}});
 const night=()=>{const on=read("night","0")==="1";e("reader").classList.toggle("night",on);e("night").setAttribute("aria-pressed",String(on));};night();e("night").onclick=()=>{write("night",read("night","0")==="1"?"0":"1");night();};
 const marker=()=>{e("resume").hidden=read("mark","")==="";};marker();e("mark").onclick=()=>{write("mark",flip.getCurrentPageIndex());marker();};e("resume").onclick=()=>{flip.turnToPage(Math.min(pdf.numPages-1,Math.max(0,Number(read("mark",0))||0)));update();};
 if(!e("reader").requestFullscreen)e("full").hidden=true;else e("full").onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await e("reader").requestFullscreen();}catch{}};
 update();
}catch(err){console.error("UJN Reader",err);fail();}
