const byId=id=>document.getElementById(id);
const HAS_RUBY=/[^\s\[]\[[^\]]+\]/;
const make=(tag, text, cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
const setStatus=text=>{byId('status').textContent=text;};
const base='./';
const params=new URLSearchParams(location.search);
const topicId=params.get('topic');
let speechModule, recording;
let installedTopics=[];
import('../speech/offline-player.js').then(m=>{speechModule=m;}).catch(()=>{});
function annotated(parent, input) {
  const re=/([^\s\[\]ぁ-ゖァ-ヺー。、！？「」]+)\[([^\]]+)\]/g;
  let last=0, spoken='';
  for(const m of input.matchAll(re)) {
    const plain=input.slice(last,m.index);
    parent.append(plain);const ruby=make('ruby');ruby.append(m[1],make('rt',m[2]));parent.append(ruby);
    spoken+=plain+m[2];last=m.index+m[0].length;
  }
  parent.append(input.slice(last));return spoken+input.slice(last);
}
async function play(text){
  try {
    if(!speechModule)throw Error('voice unavailable');
    await speechModule.playJapanese(text,Number(byId('speed').value));
  } catch {
    const voices=window.speechSynthesis?.getVoices().filter(v=>v.localService&&/^ja\b/i.test(v.lang))||[];
    if(!voices.length){setStatus('未能啟動本機日語聲音。請重新連線更新主題冊再試。');return;}
    window.speechSynthesis.cancel();
    const u=new SpeechSynthesisUtterance(text);u.voice=voices[0];u.lang='ja-JP';u.rate=Number(byId('speed').value);
    u.onerror=e=>{if(!['interrupted','canceled'].includes(e.error))setStatus('未能播放，請重試。');};
    window.speechSynthesis.speak(u);
  }
}
// Lesson-note / section classification, same data-driven rules as the main app:
// tip = starts with 留意/注意/提示/小心/記住; formula = contains ＋, <=120 chars, no 。;
// 易錯點 section -> warning card; 同一目的，不同場合 section -> comparison card.
const noteClass=n=>{const t=String(n??'');if(/^(留意|注意|提示|小心|記住)/.test(t))return'br-tip';if(t.includes('＋')&&t.length<=120&&!t.includes('。'))return'br-formula';return'';};
const sectionClass=t=>t==='易錯點'?'br-sec-warning':t==='同一目的，不同場合'?'br-sec-compare':'';
// Short preview under a sheet item, same derivation as the main app.
function lessonSubtitle(lesson){
  const sections=lesson.sections||[];
  if(topicId==='pitch'){
    const parts=[];
    sections.forEach(s=>{const m=/^([^・]+)・(.+)$/.exec(s.title||'');if(!m)return;const tn=(s.notes||[]).find(n=>/東京式音調/.test(n));const tm=tn?/(\d+)\s*型/.exec(tn):null;parts.push(m[1]+(tm?tm[1]:'?')+'型·'+m[2]);});
    return parts.join(' / ');
  }
  if(topicId==='grammar-reference'){
    const usage=sections.find(s=>s.title==='用法'&&(s.notes||[]).length);
    const first=usage||sections.find(s=>(s.notes||[]).length);
    return first?first.notes[0]:'';
  }
  if(topicId==='polysemy'){
    for(const s of sections){const ex=(s.examples||[])[0];if(ex&&ex.zh)return ex.zh;}
    return'';
  }
  const notes=lesson.notes||[];
  if(notes.length)return notes[0];
  for(const s of sections){const ex=(s.examples||[])[0];if(ex&&ex.zh)return ex.zh;}
  if(sections.length)return sections[0].title||'';
  return'';
}
function render(lesson) {
  recording?.pause();speechModule?.stopJapanese();window.speechSynthesis?.cancel();
  const target=byId('lesson');target.replaceChildren(make('h2',lesson.title));
  if(lesson.level)target.append(make('small','#'+lesson.level));
  for(const note of lesson.notes)target.append(make('p',note,noteClass(note)));
  for(const block of lesson.sections){
    const group=make('section',null,sectionClass(block.title));group.append(make('h3',block.title));target.append(group);
    for(const note of block.notes)group.append(make('p',note,noteClass(note)));
    for(const row of block.examples) {
      const fig=make('figure');const jp=make('div','','jp');jp.lang='ja';const speech=annotated(jp,row.jp);
      if(row.label)fig.append(make('small',row.label));fig.append(jp);
      // When the Japanese already shows the reading as ruby, the separate kana
      // line just repeats it: hide it by default (CSS) and only show it when
      // furigana is switched off. When there is no ruby it stays visible.
      if(row.reading&&row.reading!==row.jp)fig.append(make('small',row.reading,HAS_RUBY.test(row.jp)?'kana kana-redundant':'kana'));
      if(row.zh)fig.append(make('p',row.zh));if(row.note)fig.append(make('small',row.note));
      const listen=make('button',row.audio?'聽音調示範':'朗讀','listen-btn');
      listen.onclick=()=>{
        recording?.pause();
        if(!row.audio){void play(row.reading||speech);return;}
        speechModule?.stopJapanese();window.speechSynthesis?.cancel();
        recording=new Audio(row.audio);recording.playbackRate=Number(byId('speed').value);
        recording.play().catch(()=>setStatus('未能播放音調示範，請確認已下載本冊。'));
      };fig.append(listen);group.append(fig);
    }
  }
  if(lesson.links?.length){
    const nav=make('section');nav.append(make('h3','延伸課堂'));
    for(const link of lesson.links){
      if(installedTopics.includes(link.topic)||link.topic===topicId){
        const anchor=make('a',link.label);anchor.href=base+'reader.html?'+new URLSearchParams({topic:link.topic,lesson:link.id});nav.append(anchor);
      }else nav.append(make('span',link.label+'（需下載相關主題）'));
    }
    target.append(nav);
  }
  for(const q of lesson.questions){
    const box=make('section');box.append(make('h3','選擇答案'));
    const stem=make('p');annotated(stem,q.prompt);box.append(stem);
    const result=make('p','','feedback');result.setAttribute('role','status');
    q.choices.forEach((c,i)=>{const option=make('button','','quiz-opt');annotated(option,c);option.onclick=()=>{const ok=i===q.answer;box.querySelectorAll('button').forEach(b=>b.classList.remove('correct','wrong'));option.classList.add(ok?'correct':'wrong');result.classList.toggle('correct',ok);result.classList.toggle('wrong',!ok);result.textContent=(ok?'答啱。':'再試一次。')+(q.feedback?.[i]||q.explanation||'');};box.append(option);});
    box.append(result);target.append(box);
  }
}
const getJSON=async path=>{const res=await fetch(path);if(!res.ok)throw Error('not available');return res.json();};

// Auto-hide sticky header on scroll down
(() => {
  const hdr=byId('readerHeader');
  if(!hdr)return;
  let lastY=window.scrollY||0,tick=false;
  window.addEventListener('scroll',()=>{
    if(tick)return;
    tick=true;
    requestAnimationFrame(()=>{
      const y=window.scrollY||0,dy=y-lastY;
      if(y<40)hdr.classList.remove('header-hidden');
      else if(dy>8&&y>64)hdr.classList.add('header-hidden');
      else if(dy<-6)hdr.classList.remove('header-hidden');
      lastY=y;tick=false;
    });
  },{passive:true});
})();

async function start(){
  const catalog=await getJSON(base+'catalog.json');
  const info=await getJSON(base+'installed.json').catch(()=>({topics:[]}));installedTopics=info.topics;
  if(!topicId){
    const installed=catalog.filter(t=>installedTopics.includes(t.id));
    setStatus(installed.length?'已儲存在這個瀏覽器嘅主題。':'呢部裝置未有主題冊。請連線去全站設定下載。');
    for(const group of new Set(installed.map(t=>t.group))){
      byId('topics').append(make('h2',group));
      for(const t of installed.filter(t=>t.group===group)){const a=make('a',t.title+' · '+t.count+' 項','topic');a.href=base+'reader.html?topic='+encodeURIComponent(t.id);byId('topics').append(a);}
    }
    return;
  }
  const topic=catalog.find(t=>t.id===topicId);if(!topic)throw Error('unknown');
  const lessons=await getJSON(topic.url);
  byId('title').textContent=topic.title;document.title=topic.title+' · 離線主題冊';
  const select=byId('lessons');
  const speeds=['0.5','0.8','1','1.5'];
  function syncBottomBar(){
    const i=select.selectedIndex;
    const prevDis=i<=0,nextDis=i<0||i>=select.options.length-1;
    byId('prev').disabled=prevDis;byId('next').disabled=nextDis;
    byId('rPrev').disabled=prevDis;byId('rNext').disabled=nextDis;
    byId('rReadings').classList.toggle('active',byId('readings').checked);
    byId('rHidePractice').classList.toggle('active',byId('hidePractice').checked);
    byId('rSpeed').textContent=byId('speed').value+'×';
  }
  function renderSheetList(){
    const listEl=byId('sheetList');
    const q=byId('sheetSearch').value.trim().normalize('NFKC').toLowerCase();
    const curVal=select.value;
    listEl.replaceChildren();
    const frag=document.createDocumentFragment();
    lessons.forEach((lesson,i)=>{
      const title=(lesson.level?'#'+lesson.level+' · ':'')+lesson.title;
      const sub=lessonSubtitle(lesson);
      if(q&&!(title+' '+sub).normalize('NFKC').toLowerCase().includes(q))return;
      const btn=make('button',null,'sheet-item'+(String(i)===curVal?' active':''));
      btn.append(make('span',title,'sheet-title'));
      if(sub)btn.append(make('span',sub,'sheet-sub'));
      btn.type='button';
      btn.onclick=()=>{
        if(byId('search').value){byId('search').value='';filter();}
        select.value=String(i);
        byId('lessonSheet').hidden=true;
        display(true);
      };
      frag.append(btn);
    });
    listEl.append(frag);
  }
  function display(scrollTop=false){
    const i=select.selectedIndex;
    syncBottomBar();
    if(i<0){byId('lesson').replaceChildren();setStatus('本冊未有相符項目。');return;}
    setStatus('');render(lessons[Number(select.value)]);
    if(scrollTop)window.scrollTo({top:0,behavior:'smooth'});
  }
  function filter(){
    const q=byId('search').value.trim().normalize('NFKC').toLowerCase();
    select.replaceChildren();
    const fragment=document.createDocumentFragment();
    lessons.forEach((lesson,i)=>{
      const title=(lesson.level?'#'+lesson.level+' · ':'')+lesson.title;
      if(q&&!title.normalize('NFKC').toLowerCase().includes(q))return;
      const opt=make('option',title);opt.value=i;fragment.append(opt);
    });
    select.append(fragment);display(false);
  }
  byId('prev').onclick=()=>{select.selectedIndex--;display(true);};
  byId('next').onclick=()=>{select.selectedIndex++;display(true);};
  byId('rPrev').onclick=()=>{select.selectedIndex--;display(true);};
  byId('rNext').onclick=()=>{select.selectedIndex++;display(true);};
  byId('readings').onchange=e=>{document.documentElement.classList.toggle('hide-readings',!e.target.checked);syncBottomBar();};
  byId('rReadings').onclick=()=>{const cb=byId('readings');cb.checked=!cb.checked;cb.dispatchEvent(new Event('change'));};
  // 遮住練習（與主程式相同機制）：遮住例句卡嘅假名行 + 中文行，逐卡撳一下顯示；
  // 關閉即全部恢復（清除逐卡已顯示狀態）。
  byId('hidePractice').onchange=e=>{document.documentElement.classList.toggle('hide-practice',e.target.checked);document.querySelectorAll('#lesson figure.revealed').forEach(f=>f.classList.remove('revealed'));syncBottomBar();};
  byId('rHidePractice').onclick=()=>{const cb=byId('hidePractice');cb.checked=!cb.checked;cb.dispatchEvent(new Event('change'));};
  // 逐卡顯示／再遮住：朗讀掣、連結除外；換課時 figure 會重建，狀態自然重置。
  byId('lesson').addEventListener('click',e=>{
    if(!document.documentElement.classList.contains('hide-practice'))return;
    const fig=e.target.closest('figure');if(!fig)return;
    if(e.target.closest('button,a'))return;
    fig.classList.toggle('revealed');
  });
  byId('speed').onchange=syncBottomBar;
  byId('rSpeed').onclick=()=>{
    const sel=byId('speed');
    sel.value=speeds[(speeds.indexOf(sel.value)+1)%speeds.length];
    syncBottomBar();
  };
  byId('rLessonsBtn').onclick=()=>{renderSheetList();byId('lessonSheet').hidden=false;};
  byId('sheetClose').onclick=()=>{byId('lessonSheet').hidden=true;};
  byId('lessonSheet').onclick=e=>{if(e.target===byId('lessonSheet'))byId('lessonSheet').hidden=true;};
  byId('sheetSearch').oninput=renderSheetList;
  byId('search').oninput=filter;
  select.onchange=()=>display(false);
  byId('toolbar').hidden=false;
  byId('readerBottomBar').hidden=false;
  filter();
  const index=lessons.findIndex(l=>l.id===params.get('lesson'));
  if(index>=0){select.value=String(index);display(false);}
}
start().catch(()=>setStatus('呢個主題未能讀取。請返回已下載主題，或連線去全站設定重新下載。'));
