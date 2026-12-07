/* صوت المأمون — V42
   كل مقطع يُولَّد ثم يُفحص تلقائيًا قبل أن يصل للطالب:
   - الكلمات والجمل: نحوّل الصوت إلى نص (gpt-4o-transcribe) ونقارنه بالنص المطلوب كلمةً كلمة.
     إذا قال «المفتاحة» بدل «المفتاح» أو «الحديدة» بدل «الحليب» نعيد التوليد.
   - المقاطع الصوتية (بَ، عَ، مَا…): نطلب من نموذج صوتي أن يميّز ما سمعه من بين بدائل متشابهة
     (عَ / أَ / هَ …، مَا / مَاءَ / مَ …). إذا لم يطابق نعيد التوليد، ونجرب محرّكًا ثانيًا (gpt-audio).
   - الطلب بطريقة GET يُخزَّن في شبكة Netlify (durable cache)، فيسمع كل الطلاب النسخة نفسها المفحوصة،
     ولا يتكرر التوليد والفحص لكل جهاز. */
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});

const ARABIC=/[؀-ۿ]/u;
const clean=(v)=>String(v||'').normalize('NFC').replace(/[<>\[\]{}\\]/g,'').replace(/\s+/g,' ').trim().slice(0,450);
const SHORT=/^[ء-ي][َُِ]$/u;
const LONG_A=/^[ء-ي]َا$/u;
const LONG_U=/^[ء-ي]ُو$/u;
const LONG_I=/^[ء-ي]ِي$/u;
const TTS_MODEL='gpt-4o-mini-tts-2025-12-15',AUDIO_MODEL='gpt-audio-1.5',STT_MODEL='gpt-4o-transcribe';
const BUDGET_MS=7600;

/* ---------- وصف صوتي لكل حرف (يساعد النموذج على النطق الصحيح) ---------- */
const LET={'ء':['الهمزة','ʔ','وقفة حنجرية قصيرة'],'أ':['الهمزة','ʔ','وقفة حنجرية قصيرة'],'ا':['الألف','ʔ',''],'ب':['الباء','b','من الشفتين'],'ت':['التاء','t','مرققة'],
 'ث':['الثاء','θ','طرف اللسان بين الأسنان مثل th في think، ليست سينًا ولا تاءً'],'ج':['الجيم','dʒ','جيم فصيحة'],'ح':['الحاء','ħ','حلقية مهموسة صافية من وسط الحلق، ليست هاءً ولا خاءً'],
 'خ':['الخاء','x','من أقصى الحلق مع احتكاك، ليست حاءً'],'د':['الدال','d','مرققة'],'ذ':['الذال','ð','طرف اللسان بين الأسنان مثل th في this، ليست زايًا ولا دالًا'],'ر':['الراء','r','مكررة خفيفة'],
 'ز':['الزاي','z','ليست ذالًا'],'س':['السين','s','مرققة، ليست صادًا ولا ثاءً'],'ش':['الشين','ʃ',''],'ص':['الصاد','sˤ','مفخمة، ليست سينًا'],'ض':['الضاد','dˤ','مفخمة، ليست دالًا'],
 'ط':['الطاء','tˤ','مفخمة، ليست تاءً'],'ظ':['الظاء','ðˤ','مفخمة واللسان بين الأسنان، ليست زايًا'],'ع':['العين','ʕ','صوت حلقي مجهور من وسط الحلق مع ضغط خفيف، ليست همزةً وليست هاءً أبدًا'],
 'غ':['الغين','ɣ','من أقصى الحلق مجهورة، ليست خاءً ولا راءً'],'ف':['الفاء','f',''],'ق':['القاف','q','من أقصى اللسان واللهاة، ليست كافًا ولا همزةً'],'ك':['الكاف','k','ليست قافًا'],
 'ل':['اللام','l','مرققة'],'م':['الميم','m',''],'ن':['النون','n',''],'ه':['الهاء','h','نفَس خفيف من الصدر، ليست حاءً'],'و':['الواو','w',''],'ي':['الياء','j','']};
const CONF={'ع':['أ','ه','ح'],'ح':['ه','خ','ع'],'خ':['ح','غ','ك'],'ه':['ح','أ'],'ذ':['ز','د','ث'],'ث':['س','ت','ف'],'ظ':['ذ','ز','ض'],'ض':['د','ظ'],'ص':['س','ث'],'ط':['ت','د'],
 'ق':['ك','أ','غ'],'غ':['خ','ر','ق'],'س':['ص','ث','ش'],'ز':['ذ','ظ','س'],'د':['ض','ذ','ت'],'ت':['ط','ث','د'],'ك':['ق','ت'],'أ':['ع','ه'],'ء':['ع','ه'],'ر':['ل','غ'],'ل':['ر','ن'],
 'ن':['م','ل'],'م':['ن','ب'],'ب':['م','ف','ت'],'ف':['ث','ب'],'ش':['س','ج'],'ج':['ش','ي','ز'],'و':['ف','ب'],'ي':['ج','ل']};
const V={'َ':['فتحة','a'],'ُ':['ضمة','u'],'ِ':['كسرة','i']};
const LONGCH={'a':'ا','u':'و','i':'ي'};
function phon(text){
 if(SHORT.test(text))return{l:text[0],v:V[text[1]][1],mark:text[1],long:false};
 if(LONG_A.test(text)||LONG_U.test(text)||LONG_I.test(text))return{l:text[0],v:V[text[1]][1],mark:text[1],long:true};
 return null}
const syl=(l,mark,long)=>l+mark+(long?LONGCH[V[mark][1]]:'');
const ipaOf=p=>(LET[p.l]||['',p.l])[1]+p.v+(p.long?'ː':'');

function soundInstruction(text,p){
 if(!p)return '';
 const [name,,hint]=LET[p.l]||['هذا الحرف','',''];const vName=V[p.mark][0];
 const core=` هذا مقطع صوتي واحد لتعليم الأطفال: حرف ${name} مع ${vName}${p.long?' ومدّ':''}. النطق الصوتي الدولي: /${ipaOf(p)}/.${hint?' صفة الحرف: '+hint+'.':''} انطق صوت الحرف نفسه لا اسمه.`;
 if(!p.long)return core+' انطق المقطع مرة واحدة فقط. اجعل الحركة قصيرة ومقتضبة بوضوح، من غير أي مد. لا تضف أي كلمة قبل المقطع أو بعده.';
 const ex={a:'بَ وبَا',u:'بُ وبُو',i:'بِ وبِي'}[p.v];
 return core+` انطق المقطع مرة واحدة فقط، ومد الصوت بوضوح إلى نحو ضعفي الحركة القصيرة، حتى يسمع المتعلم الفرق بين ${ex}. ${p.v==='a'?'انتهِ بالألف المفتوحة الممدودة نفسها، بلا همزة ولا وقفة في آخرها (ليست «ماء»).':''} لا تضف أي كلمة أخرى.`;
}

function throatInstruction(text){
 const plain=String(text).replace(/[ً-ْٰ]/g,'');
 const has=c=>plain.includes(c);let t='';
 if(has('ح'))t+=' في النص حرف الحاء (ح): انطقها حاءً صافية من وسط الحلق، ولا تقلبها خاءً ولا هاءً.';
 if(has('خ'))t+=' في النص حرف الخاء (خ): انطقها خاءً واضحة من أقصى الحلق ولا تقلبها حاءً.';
 if(has('ع'))t+=' في النص حرف العين (ع): انطقها عينًا حلقية واضحة، ولا تقلبها همزةً.';
 if(has('ذ'))t+=' في النص حرف الذال (ذ): طرف اللسان بين الأسنان، ولا تقلبها زايًا ولا دالًا.';
 if(has('ث'))t+=' في النص حرف الثاء (ث): طرف اللسان بين الأسنان، ولا تقلبها سينًا ولا تاءً.';
 const w=plain.trim();if(!/\s/.test(w)&&w.length<=7)t+=` الكلمة المطلوبة هي «${text}» بالضبط، فلا تستبدلها بكلمة قريبة منها في النطق ولا تضف لها حروفًا.`;
 return t;
}

/* ---------- التوليد ---------- */
async function genTTS(key,text,{slow,fast,p,variant=0}){
 let instructions='تحدث بالعربية الفصحى الواضحة بصوت دافئ وطبيعي ومحادثي، كرفيق تعليمي ودود لطفل يتعلم العربية كلغة ثانية. لا تتحدث كنظام آلي أو كمذيع. استخدم تنغيمًا بشريًا لطيفًا، والتزم بالنص المكتوب حرفًا حرفًا كما هو، واحترم التشكيل والحركات والمدود بدقة، ولا تغيّر أي كلمة.';
 instructions+=soundInstruction(text,p);
 instructions+=throatInstruction(text);
 instructions+=' انطق النص المكتوب مرة واحدة فقط ثم توقف تمامًا. لا تكرر أي مقطع أو كلمة، ولا تضف أي كلام قبله أو بعده.';
 if(fast)instructions+=' تحدث بحماس وفرح بصوت إنساني دافئ وطبيعي تمامًا، بسرعة كلام طبيعية كأنك تشجع طفلًا متحمسًا، بلا بطء ولا وقفات طويلة.';
 else if(slow)instructions+=' انطق أبطأ قليلًا فقط مع بقاء الإيقاع طبيعيًا. لا تفصل الحروف بطريقة روبوتية.';
 else instructions+=' استخدم سرعة تعليمية هادئة وطبيعية.';
 if(variant)instructions+=' ركّز جيدًا على النطق الدقيق لكل حرف.';
 const speed=p?1.0:(fast?1.06:(slow?0.88:0.98));
 const r=await fetch('https://api.openai.com/v1/audio/speech',{method:'POST',headers:{authorization:`Bearer ${key}`,'content-type':'application/json'},body:JSON.stringify({model:TTS_MODEL,voice:'marin',input:text,instructions,response_format:'mp3',speed})});
 if(!r.ok){const err=await r.text();console.error('mamoun-tts OpenAI error',r.status,err.slice(0,300));const e=new Error('tts_'+r.status);e.status=r.status;throw e}
 return new Uint8Array(await r.arrayBuffer());
}
/* محرك ثانٍ للمقاطع: نموذج صوتي محادثي يلتزم بالوصف الصوتي أكثر */
async function genAudioModel(key,text,p){
 const [name,,hint]=LET[p.l]||['هذا الحرف','',''];
 const prompt=`انطق المقطع العربي «${text}» مرة واحدة فقط ثم اصمت. هو صوت حرف ${name} مع ${V[p.mark][0]}${p.long?' ممدودة':''}، والنطق الصوتي الدولي /${ipaOf(p)}/.${hint?' '+hint+'.':''} لا تقل اسم الحرف ولا أي كلمة أخرى، أخرج هذا الصوت فقط بصوت دافئ وواضح.`;
 const r=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{authorization:`Bearer ${key}`,'content-type':'application/json'},body:JSON.stringify({model:AUDIO_MODEL,store:false,modalities:['text','audio'],audio:{voice:'marin',format:'mp3'},messages:[{role:'system',content:'أنت معلم نطق عربي للأطفال. تخرج الصوت المطلوب فقط، بدقة، بلا أي كلام إضافي.'},{role:'user',content:prompt}]})});
 const d=await r.json().catch(()=>({}));const b64=d?.choices?.[0]?.message?.audio?.data;
 if(!r.ok||!b64)throw new Error('audio_model_'+r.status);
 return new Uint8Array(Buffer.from(b64,'base64'));
}

/* ---------- الفحص ---------- */
const norm=s=>String(s||'').normalize('NFC').replace(/[ً-ٰٟـ]/g,'').replace(/[إأآٱ]/g,'ا').replace(/[ؤئ]/g,'ء').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[^ء-ي\s]/g,' ').replace(/\s+/g,' ').trim();
const strip=w=>w.replace(/^و(?=..)/,'');
function wordScore(target,heard){
 const T=norm(target).split(' ').filter(Boolean),H=norm(heard).split(' ').filter(Boolean);if(!T.length)return 1;
 const hs=new Set([...H,...H.map(strip)]);let ok=0;for(const w of T)if(hs.has(w)||hs.has(strip(w)))ok++;
 /* كلمات زائدة في التسجيل (تكرار أو إضافة) تُنقص الدرجة */
 const extra=Math.max(0,H.length-T.length);return Math.max(0,(ok-extra*.5)/T.length)}
async function transcribe(key,bytes){
 const fd=new FormData();fd.append('file',new Blob([bytes],{type:'audio/mpeg'}),'a.mp3');fd.append('model',STT_MODEL);fd.append('language','ar');fd.append('response_format','json');
 const r=await fetch('https://api.openai.com/v1/audio/transcriptions',{method:'POST',headers:{authorization:`Bearer ${key}`},body:fd});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error('stt_'+r.status);return String(d.text||'')}
/* بدائل متشابهة للمقطع: نفس الحرف بطول مختلف، حروف قريبة المخرج، وللمد بالألف: «ماء» */
function candidates(p){
 const out=[{t:syl(p.l,p.mark,p.long),ok:true}];
 out.push({t:syl(p.l,p.mark,!p.long)});
 (CONF[p.l]||[]).forEach(c=>out.push({t:syl(c,p.mark,p.long)}));
 if(p.long&&p.v==='a')out.push({t:p.l+'َاءَ',note:'بهمزة في آخره'});
 if(p.l!=='ء'&&p.l!=='أ')out.push({t:'اسم الحرف ('+(LET[p.l]||[''])[0]+')',name:true});
 return out}
async function classify(key,bytes,p,seed){
 const c=candidates(p);const order=c.map((x,i)=>({x,k:(i*7+seed*3)%c.length+i/100})).sort((a,b)=>a.k-b.k).map(o=>o.x);
 const lines=order.map((x,i)=>`${i+1}) ${x.t}${x.note?' — '+x.note:''}`).join('\n');
 const prompt=`استمع إلى التسجيل. ما المقطع العربي الذي قيل فيه بالضبط؟ انتبه للحرف (العين غير الهمزة والهاء، الحاء غير الخاء، الذال غير الزاي…) ولطول الحركة (قصيرة أم ممدودة) ولوجود همزة في الآخر.\n${lines}\n${order.length+1}) شيء آخر أو غير واضح أو أكثر من مقطع\nأجب برقم واحد فقط.`;
 const r=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{authorization:`Bearer ${key}`,'content-type':'application/json'},body:JSON.stringify({model:AUDIO_MODEL,store:false,temperature:0,max_completion_tokens:8,modalities:['text'],messages:[{role:'system',content:'أنت خبير أصوات عربية دقيق. تجيب برقم فقط.'},{role:'user',content:[{type:'text',text:prompt},{type:'input_audio',input_audio:{data:Buffer.from(bytes).toString('base64'),format:'mp3'}}]}]})});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error('cls_'+r.status);
 const n=parseInt(String(d?.choices?.[0]?.message?.content||'').replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).match(/\d+/)?.[0]||'0',10);
 const pick=order[n-1];return{ok:!!(pick&&pick.ok),heard:pick?pick.t:'?'}}

/* ---------- توليد مع فحص وإعادة ---------- */
async function produce(key,text,opts){
 const t0=Date.now(),left=()=>BUDGET_MS-(Date.now()-t0);const p=opts.p;
 const plain=norm(text).replace(/\s/g,'');
 const checkable=!p&&plain.length>=2;
 let best=null;
 const plan=p?['tts','audio','tts','audio']:['tts','tts','tts'];
 for(let i=0;i<plan.length;i++){
  if(i>0&&left()<(p?2600:2400))break;
  let bytes;try{bytes=plan[i]==='audio'?await genAudioModel(key,text,p):await genTTS(key,text,{...opts,variant:i})}catch(e){if(e.status===429)throw e;console.error('gen fail',e.message);continue}
  /* مقطع قصير طويل جدًا = غالبًا كلام زائد */
  if(p&&bytes.length>90000){if(!best)best={bytes,score:-1,check:'long'};continue}
  if(!p&&!checkable)return{bytes,check:'unchecked'};
  try{
   if(p){const c=await classify(key,bytes,p,i);if(c.ok)return{bytes,check:'verified',heard:c.heard,tries:i+1};
    if(!best||best.score<0)best={bytes,score:0,check:'best',heard:c.heard}}
   else{const heard=await transcribe(key,bytes);const sc=wordScore(text,heard);const words=norm(text).split(' ').length;
    if(sc>=(words<=5?1:.86))return{bytes,check:'verified',heard,tries:i+1};
    if(!best||sc>best.score)best={bytes,score:sc,check:'best',heard}}
  }catch(e){console.error('check fail',e.message);if(!best)best={bytes,score:0,check:'unchecked'};if(left()<2600)break}
 }
 if(best)return{...best,tries:plan.length};
 throw new Error('no_audio');
}

export default async(request)=>{
 const key=process.env.OPENAI_API_KEY;
 if(!key)return json({error:'missing_api_key'},503);
 try{
  let body={};const isGet=request.method==='GET';
  if(isGet){const u=new URL(request.url);body={text:u.searchParams.get('t'),slow:u.searchParams.get('s')==='1',fast:u.searchParams.get('f')==='1',nocheck:u.searchParams.get('nc')==='1'}}
  else if(request.method==='POST')body=await request.json().catch(()=>({}));
  else return json({error:'method_not_allowed'},405);
  const text=clean(body.text),slow=!!body.slow,fast=!!body.fast;
  if(!text||!ARABIC.test(text))return json({error:'invalid_text'},400);
  const p=phon(text);
  const out=body.nocheck?{bytes:await genTTS(key,text,{slow,fast,p}),check:'unchecked'}:await produce(key,text,{slow,fast,p});
  const verified=out.check==='verified';
  const h={'content-type':'audio/mpeg','x-content-type-options':'nosniff','x-maamoon-voice':'openai-marin','x-maamoon-check':out.check+(out.tries?';'+out.tries:''),
   'cache-control':verified?'public, max-age=604800':'public, max-age=3600'};
  if(isGet){h['netlify-vary']='query';h['netlify-cdn-cache-control']=verified?'public, durable, max-age=31536000, stale-while-revalidate=604800':'public, durable, max-age=21600'}
  if(out.heard)h['x-maamoon-heard']=encodeURIComponent(String(out.heard).slice(0,80));
  return new Response(out.bytes,{status:200,headers:h})
 }catch(e){console.error('mamoun-tts failed',e?.message||e);return json({error:e?.status===429?'rate_limited':'server_error'},e?.status===429?429:500)}
};

export const config={path:'/api/mamoun-tts',method:['GET','POST'],rateLimit:{windowLimit:180,windowSize:60,aggregateBy:['ip','domain']}};
