const byId=id=>document.getElementById(id);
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
function render(lesson) {
  recording?.pause();speechModule?.stopJapanese();window.speechSynthesis?.cancel();
  const target=byId('lesson');target.replaceChildren(make('h2',lesson.title));
  if(lesson.level)target.append(make('small','#'+lesson.level));
  for(const note of lesson.notes)target.append(make('p',note));
  for(const block of lesson.sections){
    const group=make('section');group.append(make('h3',block.title));target.append(group);
    for(const note of block.notes)group.append(make('p',note));
    for(const row of block.examples) {
      const fig=make('figure');const jp=make('div','','jp');jp.lang='ja';const speech=annotated(jp,row.jp);
      if(row.label)fig.append(make('small',row.label));fig.append(jp);
      if(row.reading&&row.reading!==row.jp)fig.append(make('small',row.reading,'kana'));
      if(row.zh)fig.append(make('p',row.zh));if(row.note)fig.append(make('small',row.note));
      const listen=make('button',row.audio?'聽音調示範':'朗讀');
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
    q.choices.forEach((c,i)=>{const option=make('button');annotated(option,c);option.onclick=()=>{result.textContent=(i===q.answer?'答啱。':'再試一次。')+(q.feedback?.[i]||q.explanation||'');};box.append(option);});
    box.append(result);target.append(box);
  }
}
const getJSON=async path=>{const res=await fetch(path);if(!res.ok)throw Error('not available');return res.json();};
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
  function display(){
    const i=select.selectedIndex;
    byId('prev').disabled=i<=0;byId('next').disabled=i<0||i>=select.options.length-1;
    if(i<0){byId('lesson').replaceChildren();setStatus('本冊未有相符項目。');return;}
    setStatus('');render(lessons[Number(select.value)]);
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
    select.append(fragment);display();
  }
  byId('prev').onclick=()=>{select.selectedIndex--;display();};
  byId('next').onclick=()=>{select.selectedIndex++;display();};
  byId('search').oninput=filter;
  byId('readings').onchange=e=>{document.documentElement.classList.toggle('hide-readings',!e.target.checked);};
  select.onchange=display;
  byId('toolbar').hidden=false;filter();
  const index=lessons.findIndex(l=>l.id===params.get('lesson'));
  if(index>=0){select.value=String(index);display();}
}
start().catch(()=>setStatus('呢個主題未能讀取。請返回已下載主題，或連線去全站設定重新下載。'));
