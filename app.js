'use strict'
const el = id => document.getElementById(id)
const tabs = document.querySelectorAll('[data-tab]')
const panels = document.querySelectorAll('.panel')
const player = el('player')
const historyRows = []
let busy = false
let stopping = false
let current = null
let batch = []
let recorder = null
let recordingTimer

function openPanel(id) {
  player.pause()
  for (const tab of tabs) {
    tab.classList.toggle('active', tab.dataset.tab === id)
    tab.setAttribute('aria-pressed', String(tab.dataset.tab === id))
  }
  for (const panel of panels) panel.classList.toggle('active', panel.id === id)
}
for (const tab of tabs) tab.onclick = () => openPanel(tab.dataset.tab)

function lock(value) {
  busy = value
  for (const tab of tabs) tab.disabled = value
  for (const id of ['pick','run','clear','rec','batchPick','file','files']) el(id).disabled = value
  el('go').disabled = el('reset').disabled = value || !batch.length
}

function show(target, text, kind = '') {
  target.textContent = text
  target.dataset.kind = kind
}

function addRow(list, name) {
  const item = document.createElement('li')
  const description = document.createElement('span')
  const result = document.createElement('strong')
  description.textContent = name
  item.append(description, result)
  list.append(item)
  return result
}

function remember(name, text, kind) {
  historyRows.push([name,text])
  show(addRow(el('log'), name), text, kind)
  el('empty').hidden = true
  el('erase').disabled = el('save').disabled = false
}
el('erase').onclick = () => {
  historyRows.length = 0
  el('log').replaceChildren()
  el('empty').hidden = false
  el('erase').disabled = el('save').disabled = true
}
el('save').onclick = () => {
  const cell = value => {
    const safe = /^[\s]*[=+@-]/.test(value) ? "'" + value : value
    return '"' + safe.replaceAll('"','""') + '"'
  }
  const lines = [['Файл','Результат'], ...historyRows].map(row => row.map(cell).join(';'))
  const link = document.createElement('a')
  link.download = 'ВЕРИТОН.csv'
  link.href = URL.createObjectURL(new Blob(['\ufeff',lines.join('\r\n')], {type:'text/csv;charset=utf-8'}))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

// Для аудио из браузера сохраняем исходный уровень и частоту декодированного сигнала.
async function wav(blob) {
  const context = new AudioContext()
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer())
    const rate = audio.sampleRate
    const frames = Math.min(audio.length, Math.ceil(rate * 4.0375) + 512)
    const channels = audio.numberOfChannels
    if (!frames || channels > 8) throw Error()
    const size = frames * channels * 4
    const data = new DataView(new ArrayBuffer(44 + size))
    const write = (offset, text) => Array.from(text).forEach((c,i) => data.setUint8(offset+i,c.charCodeAt(0)))
    write(0,'RIFF')
    data.setUint32(4,size+36,true)
    write(8,'WAVEfmt ')
    data.setUint32(16,16,true)
    data.setUint16(20,3,true)
    data.setUint16(22,channels,true)
    data.setUint32(24,rate,true)
    data.setUint32(28,rate*channels*4,true)
    data.setUint16(32,channels*4,true)
    data.setUint16(34,32,true)
    write(36,'data')
    data.setUint32(40,size,true)
    for (let ch=0; ch<channels; ch++) {
      const samples = audio.getChannelData(ch)
      for (let i=0; i<frames; i++) data.setFloat32(44+(i*channels+ch)*4,samples[i],true)
    }
    return new Blob([data.buffer], {type:'audio/wav'})
  } finally { await context.close() }
}
let worker;
async function check(file) {
  if (!file.size || file.size > 33554432) throw Error('Выберите непустой файл до 32 МиБ.')
  if (/\.m4a$/i.test(file.name) || file.type === "audio/mp4") {
    try { file = await wav(file) } catch { throw Error("Браузер не смог открыть запись. Попробуйте WAV.") }
  }
  const data = await file.arrayBuffer()
  if (!worker) worker = new Worker('./inference.js')
  return new Promise((resolve,reject) => {
    const fail = message => {
      clearTimeout(timer)
      worker.terminate()
      worker = null
      reject(Error(message))
    }
    const timer = setTimeout(() => fail('Превышено время проверки. Попробуйте ещё раз.'),180000)
    worker.onerror = () => fail('Не удалось запустить модель. Проверьте браузер и файлы сайта.')
    worker.onmessage = ({data}) => {
      clearTimeout(timer)
      if (data.error) reject(Error(data.error))
      else if (['human','synthetic'].includes(data.label)) resolve(data.label)
      else fail('Не удалось выполнить проверку.')
    }
    worker.postMessage(data,[data])
  })
}
async function evaluateFile(file, target) {
  show(target,'Проверяем…')
  try {
    const kind = await check(file)
    const text = kind === 'human' ? 'Вероятно, человеческий голос.' : 'Вероятно, синтезированный голос.'
    show(target,text,kind)
    remember(file.name,text,kind)
    return true
  } catch (error) {
    const text = 'Не удалось выполнить анализ. ' + error.message
    show(target,text,'error')
    remember(file.name,text,'error')
    return false
  }
}

function choose(file) {
  player.pause()
  if (player.src) URL.revokeObjectURL(player.src)
  player.removeAttribute('src')
  player.load()
  current = file
  el('preview').hidden = !file
  el('name').textContent = file ? file.name : ''
  el('prompt').textContent = file ? 'Запись выбрана' : 'Перетащите аудиофайл сюда'
  show(el('status'),'')
  if (file) player.src = URL.createObjectURL(file)
}
el('pick').onclick = () => el('file').click()
el('file').onchange = event => {
  if (event.target.files.length) choose(event.target.files[0])
  event.target.value = ''
}
el('clear').onclick = () => choose(null)
el('run').onclick = async () => {
  if (!current || busy) return
  player.pause()
  lock(true)
  try { await evaluateFile(current,el('status')) } finally { lock(false) }
}
el('drop').ondragover = event => {
  event.preventDefault()
  if (!busy) el('drop').classList.add('drag')
}
el('drop').ondragleave = () => el('drop').classList.remove('drag')
el('drop').ondrop = event => {
  event.preventDefault()
  el('drop').classList.remove('drag')
  const files = event.dataTransfer.files
  if (busy || !files.length) return
  if (files.length === 1) choose(files[0])
  else { openPanel('batch'); selectBatch(files) }
}

function stopRecording() {
  clearInterval(recordingTimer)
  if (recorder && recorder.state === 'recording') {
    el('rec').disabled = true
    recorder.stop()
    recorder.stream.getTracks().forEach(track => track.stop())
  }
}
window.addEventListener('pagehide',stopRecording)
el('rec').onclick = async () => {
  if (recorder) return stopRecording()
  lock(true)
  player.pause()
  show(el('status'),'Разрешите доступ к микрофону.')
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio:{
      echoCancellation:false,noiseSuppression:false,autoGainControl:false
    }})
    recorder = new MediaRecorder(stream)
    const chunks = []
    recorder.ondataavailable = event => chunks.push(event.data)
    recorder.onstop = async () => {
      clearInterval(recordingTimer)
      stream.getTracks().forEach(track => track.stop())
      el('rec').disabled = true
      try {
        const recording = new Blob(chunks,{type:recorder.mimeType})
        choose(new File([recording], 'Микрофон', {type:recording.type}))
        current = new File([await wav(recording)],'Микрофон',{type:'audio/wav'})
        show(el('status'),'Запись готова. Прослушайте её перед проверкой.')
      } catch {
        choose(null)
        show(el('status'),'Не удалось прочитать запись. Попробуйте загрузить файл.','error')
      } finally {
        recorder = null
        el('rec').textContent = 'Записать с микрофона'
        lock(false)
      }
    }
    recorder.start()
    el('rec').textContent = 'Остановить запись'
    el('rec').disabled = false
    const started = Date.now()
    show(el('status'),'Говорите сейчас. Запись продлится до 15 секунд.')
    recordingTimer = setInterval(() => {
      const seconds = Math.floor((Date.now()-started)/1000)
      show(el('status'),'Идёт запись · ' + seconds + ' с из 15')
      if (seconds >= 15) stopRecording()
    },1000)
  } catch {
    stream?.getTracks().forEach(track => track.stop())
    recorder = null
    lock(false)
    show(el('status'),'Микрофон недоступен. Проверьте разрешение или выберите файл.','error')
  }
}

function selectBatch(files) {
  el('rows').replaceChildren()
  batch = Array.from(files, file => {
    const target = addRow(el('rows'),file.name)
    show(target,'В очереди')
    return {file,target}
  })
  el('files').value = ''
  el('progress').hidden = true
  el('go').textContent = 'Проверить'
  el('count').textContent = batch.length ? 'Выбрано файлов — ' + batch.length : ''
  lock(false)
}
el('batchPick').onclick = () => el('files').click()
el('files').onchange = event => selectBatch(event.target.files)
el('reset').onclick = () => selectBatch([])
el('stop').onclick = () => {
  stopping = true
  el('stop').disabled = true
  el('count').textContent = 'Завершаем текущий файл…'
}
el('go').onclick = async () => {
  if (busy || !batch.length) return
  lock(true)
  stopping = false
  el('stop').hidden = el('stop').disabled = false
  const progress = el('progress')
  progress.hidden = false
  progress.value = 0
  progress.max = batch.length
  let completed = 0
  for (const {target} of batch) show(target,'В очереди')
  try {
    for (const [i,{file,target}] of batch.entries()) {
      if (stopping) { show(target,'Пропущено'); continue }
      el('count').textContent = 'Проверяем ' + (i+1) + ' из ' + batch.length
      if (await evaluateFile(file,target)) completed++
      progress.value = i+1
    }
    el('count').textContent = 'Проверено ' + completed + ' из ' + batch.length
  } finally {
    el('stop').hidden = true
    el('go').textContent = 'Проверить снова'
    lock(false)
  }
}
