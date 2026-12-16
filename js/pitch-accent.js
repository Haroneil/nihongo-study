/* GPT 2026-12-16: Tokyo pitch accent renderer; no inferred accents. */
(function(root){
"use strict";
function mora(kana){
 const out=[];
 for(const c of String(kana).normalize("NFC")){
  if(/[ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]/u.test(c)&&out.length) out[out.length-1]+=c;
  else if(/[ぁ-ゖァ-ヺー]/u.test(c)) out.push(c);
  else return [];
 }
 return out;
}
function pattern(kana,accent,particle=false){
 const m=mora(kana);
 if(!m.length||!Number.isInteger(accent)||accent<0||accent>m.length)return null;
 if(particle)m.push("が");
 return m.map((text,i)=>({text,high:accent===1?i===0:i>0&&(accent===0||i<accent)}));
}
function render(kana,accent,mode="line",particle=false){
 const box=document.createElement("span");box.className="pitch-display";
 const p=pattern(kana,accent,particle);
 if(!p){box.textContent="音調未確認";return box;}
 box.setAttribute("aria-label",kana+" "+accent+" "+p.map(x=>x.high?"H":"L").join(" "));
 if(mode==="number"){box.textContent=kana+" ["+accent+"]";return box;}
 p.forEach((x,i)=>{
 const s=document.createElement("span");s.textContent=x.text;
 s.style.cssText="display:inline-block;padding:.15em .08em;";
 if(mode==="color"){s.style.color=x.high?"#c2410c":"#2563eb";s.style.fontWeight="600";}
 else {s.style.borderTop=x.high?"2px solid currentColor":"2px solid transparent";s.style.borderBottom=x.high?"2px solid transparent":"2px solid currentColor";if(i&&p[i-1].high!==x.high)s.style.borderLeft="2px solid currentColor";}
 box.append(s);
 });return box;
}
function esc(t){return String(t).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
// String renderer for template-based cards. accents: array of numbers
// (multiple accepted accents shown separated). Returns "" when unknown:
// unknown must never render as 0 (heiban).
function html(kana,accents,mode="line"){
 if(mode==="off"||!Array.isArray(accents)||!accents.length)return "";
 const parts=accents.map(a=>{
  const pat=pattern(kana,a,false);
  if(!pat)return "";
  if(mode==="number")return esc(kana)+" ["+a+"]";
  return pat.map((x,i)=>{
   let style="display:inline-block;padding:.1em .06em;";
   if(mode==="color")style+="color:"+(x.high?"#c2410c":"#2563eb")+";font-weight:600;";
   else{
    style+="border-top:"+(x.high?"2px solid currentColor":"2px solid transparent")+";";
    style+="border-bottom:"+(x.high?"2px solid transparent":"2px solid currentColor")+";";
    if(i&&pat[i-1].high!==x.high)style+="border-left:2px solid currentColor;";
   }
   return '<span style="'+style+'">'+esc(x.text)+"</span>";
  }).join("");
 }).filter(Boolean);
 if(!parts.length)return "";
 const label=accents.map(a=>kana+" ["+a+"]").join(" / ");
 return '<span class="pitch-display" role="img" aria-label="重音 '+esc(label)+'" title="東京式重音 '+esc(label)+'">'+parts.join('<span style="opacity:.55">／</span>')+"</span>";
}
root.PitchAccent={mora,pattern,render,html};
})(globalThis);
