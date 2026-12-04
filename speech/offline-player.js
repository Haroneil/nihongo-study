// The site and downloaded topic readers share one same-origin speech engine.
const base = new URL('./openjtalk/', import.meta.url);
let engine;
let ready;
let sequence = 0;
const pending = new Map();
let audio;
let current;

function discardEngine(error) {
  engine?.terminate();
  engine = undefined;
  ready = undefined;
  for (const task of pending.values()) task.reject(error);
  pending.clear();
}

function request(method, args) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, {resolve, reject});
    try { engine.postMessage({id, method, args}); }
    catch (error) { pending.delete(id); reject(error); }
  });
}

function prepare() {
  if (ready) return ready;
  engine = new Worker(new URL('browser/worker.js', base), {type: 'module'});
  engine.onmessage = ({data}) => {
    const task = pending.get(data.id);
    if (!task) return;
    pending.delete(data.id);
    if (data.ok) task.resolve(data.result);
    else task.reject(new Error(data.error));
  };
  engine.onerror = () => discardEngine(new Error('未能載入日語語音。請連線後重新下載教材同語音。'));
  ready = request('configure', [{
    dicArchiveUrl: new URL('dictionary.bin', base).href,
    voiceUrl: new URL('openjtalk-voice.htsvoice', base).href
  }]).catch(error => {
    discardEngine(error);
    throw new Error('未能開啟離線語音。請確認教材已下載，並使用支援 WebAssembly 同 gzip 解壓嘅瀏覽器。', {cause: error});
  });
  return ready;
}

export function stopJapanese() {
  const previous = current;
  current = undefined;
  if (previous?.source) previous.source.stop();
  previous?.finish();
}

// The HTS bridge has a 20-second output buffer. Keep natural clauses together
// and subdivide by Japanese word boundaries if a slower rendition overflows.
function splitClause(text) {
  const points = Array.from(text);
  const midpoint = Math.floor(points.length / 2);
  if (midpoint < 1) return [];
  let index = 0;
  if (typeof Intl.Segmenter === 'function') {
    const middle = points.slice(0, midpoint).join('').length;
    const words = [...new Intl.Segmenter('ja', {granularity: 'word'}).segment(text)];
    for (const word of words) if (word.index > 0 && (!index || Math.abs(word.index - middle) < Math.abs(index - middle))) index = word.index;
  }
  if (!index) index = points.slice(0, midpoint).join('').length;
  return [text.slice(0, index), text.slice(index)];
}

export async function playJapanese(text, speed = 1, unlockedAudio) {
  stopJapanese();
  const clauses = String(text).match(/[^。！？!?、，,\n]+[。！？!?、，,]*/gu) || [];
  if (!clauses.length) return;
  const context = unlockedAudio || (audio ||= new AudioContext());
  const rate = Number.isFinite(speed) ? Math.min(1.5, Math.max(0.5, speed)) : 1;
  const playing = {};
  const stopped = new Promise(resolve => { playing.finish = resolve; });
  current = playing;
  const perform = async () => {
    // Resume while the user's playback gesture is still active.
    await Promise.all([context.resume(), prepare()]);
    while (current === playing && clauses.length) {
      const clause = clauses.shift();
      if (!clause.trim()) continue;
      let result;
      try { result = await request('synthesize', [clause, {speed: rate}]); }
      catch (error) {
        if (current !== playing) return;
        if (Array.from(clause).length < 8) throw new Error('呢段文字未能合成日語讀音。', {cause: error});
        clauses.unshift(...splitClause(clause));
        continue;
      }
      if (current !== playing) return;
      const buffer = context.createBuffer(1, result.pcm.length, result.sampleRate);
      const channel = buffer.getChannelData(0);
      // openjtalkjs supplies int16-scaled samples as Float32.
      let scale = 32768;
      for (const sample of result.pcm) scale = Math.max(scale, Math.abs(sample));
      for (let i = 0; i < channel.length; i++) channel[i] = result.pcm[i] / scale;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      playing.source = source;
      await new Promise(resolve => {
        source.onended = () => { source.disconnect(); resolve(); };
        source.start();
      });
      playing.source = undefined;
    }
  };
  try { await Promise.race([perform(), stopped]); }
  finally { if (current === playing) current = undefined; }
}
