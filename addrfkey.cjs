
const fs = require('fs')
const path = 'src/renderer/i18n/locales/'
const vals = {
  'cs-cz': 'Formát odpovědi',
  'de-de': 'Antwortformat',
  'el-gr': 'Μορφή απάντησης',
  'en-us': 'Response format',
  'es-es': 'Formato de respuesta',
  'fr-fr': 'Format de réponse',
  'it-it': 'Formato della risposta',
  'ja-jp': '回答の形式',
  'ko-kr': '응답 형식',
  'pl-pl': 'Format odpowiedzi',
  'pt-pt': 'Formato da resposta',
  'ro-ro': 'Formatul răspunsului',
  'ru-ru': 'Формат ответа',
  'th-th': 'รูปแบบคำตอบ',
  'tr-tr': 'Yanıt biçimi',
  'vi-vn': 'Định dạng câu trả lời',
  'zh-cn': '回答格式',
  'zh-tw': '回答格式'
}
const KEY = 'library.config.agent.prompt.block.response_format'
let n = 0
for (const [loc, val] of Object.entries(vals)) {
  const f = path + loc + '.json'
  const raw = fs.readFileSync(f, 'utf-8')
  const o = JSON.parse(raw)
  if (o[KEY] !== undefined) { console.log('skip', loc); continue }
  o[KEY] = val
  const sorted = {}
  Object.keys(o).sort((a, b) => (a > b ? 1 : a < b ? -1 : 0)).forEach((k) => { sorted[k] = o[k] })
  fs.writeFileSync(f, JSON.stringify(sorted, null, 2) + '\n')
  n++
}
console.log('updated', n)
