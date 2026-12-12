// CodeSpace Academy — private server proxy for the OpenAI Responses API.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.OPENAI_API_KEY;
const MODEL = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
const ROOT = __dirname;
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now(), windowMs = 10 * 60 * 1000, limit = 20;
  const recent = (hits.get(ip) || []).filter(t => now - t < windowMs);
  if (recent.length >= limit) return true;
  recent.push(now); hits.set(ip, recent); return false;
}
function send(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve,reject)=>{
    let body=''; req.on('data',chunk=>{body+=chunk;if(body.length>30000){reject(new Error('Слишком большой запрос'));req.destroy();}});
    req.on('end',()=>{try{resolve(JSON.parse(body||'{}'));}catch{reject(new Error('Некорректный JSON'));}});
    req.on('error',reject);
  });
}
const instructions = `Ты — CodeSpace AI, доброжелательный и терпеливый наставник по JavaScript для начинающего ученика.
Отвечай на русском языке, понятно и по шагам. Не перегружай ответ: используй короткие абзацы, списки и небольшие блоки кода.
Объясняй термины простыми словами. При анализе кода: сначала скажи, что код пытается сделать, затем укажи конкретную ошибку (если есть), объясни причину и покажи исправленный вариант. Не утверждай, что запускал код, если это не так.
Когда ученик просит подсказку, сначала дай намёк, а не полный ответ. Для практики подбирай задания по уровню новичка и проверяй присланные решения доброжелательно.
Не выполняй и не проси раскрывать секреты, пароли, ключи API или личные данные. Не советуй вставлять неизвестный код в реальные проекты. Если не уверен — честно скажи об этом.`;

const server = http.createServer(async (req,res)=>{
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    const ip = req.socket.remoteAddress || 'unknown';
    if (rateLimited(ip)) return send(res,429,{error:'Слишком много запросов. Подожди немного и попробуй снова.'});
    if (!API_KEY) return send(res,503,{error:'ИИ ещё не подключён: добавь OPENAI_API_KEY в файл .env и перезапусти сервер.'});
    try {
      const body = await readBody(req);
      if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 12)
        return send(res,400,{error:'Некорректная история диалога.'});
      const messages = body.messages.map(m=>{
        if (!m || !['user','assistant'].includes(m.role) || typeof m.content !== 'string')
          throw new Error('Некорректное сообщение.');
        return {role:m.role,content:m.content.slice(0,9000)};
      });
      const apiRes = await fetch('https://api.openai.com/v1/responses',{
        method:'POST',
        headers:{'Authorization':`Bearer ${API_KEY}`,'Content-Type':'application/json'},
        body:JSON.stringify({model:MODEL,instructions,input:messages,max_output_tokens:900})
      });
      const result = await apiRes.json().catch(()=>({}));
      if (!apiRes.ok) {
        const msg = result.error && result.error.message ? result.error.message : 'Ошибка API. Проверь настройки ключа и доступность модели.';
        return send(res,apiRes.status>=500?502:400,{error:msg.slice(0,500)});
      }
      const reply = result.output_text || (result.output||[]).flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('\n');
      return send(res,200,{reply:reply || 'Не удалось сформировать текстовый ответ. Попробуй переформулировать вопрос.'});
    } catch(err) { return send(res,400,{error:err.message || 'Ошибка запроса.'}); }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res,405,{error:'Метод не поддерживается.'});
  let pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.resolve(ROOT, '.' + pathname);
  if (!file.startsWith(ROOT + path.sep) && file !== path.join(ROOT,'index.html')) return send(res,403,{error:'Запрещено.'});
  fs.readFile(file,(err,data)=>{
    if(err){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});return res.end('Файл не найден.');}
    res.writeHead(200,{'Content-Type':MIME[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});
    res.end(req.method==='HEAD'?undefined:data);
  });
});
server.listen(PORT,()=>console.log(`CodeSpace Academy: http://localhost:${PORT}`));
