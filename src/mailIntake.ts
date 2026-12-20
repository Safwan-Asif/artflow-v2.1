import { Buffer } from 'buffer'
export async function mailText(file: File) {
  if (file.size > 5 * 1024 * 1024)
    throw Error('Email exceeds 5 MB. Paste the request instead.')
  let subject = '',
    text = '',
    html = ''
  if (/\.msg$/i.test(file.name)) {
    Object.assign(globalThis, { Buffer })
    const { default: Reader } = await import('@kenjiuno/msgreader')
    const data = new Reader(await file.arrayBuffer()).getFileData()
    subject = data.subject || ''
    text = data.body || ''
    if (data.html) html = new TextDecoder().decode(data.html)
  } else {
    const { default: PostalMime } = await import('postal-mime')
    const mail = await PostalMime.parse(await file.arrayBuffer())
    subject = mail.subject || ''
    text = mail.text || ''
    html = mail.html || ''
  }
  if (!text && html) {
    const doc = document.createElement('template')
    doc.innerHTML = html.replace(/<br\s*\/?>|<\/p>/gi, '\n')
    doc.content.querySelectorAll('style,script').forEach((el) => el.remove())
    text = doc.content.textContent || ''
  }
  const value = [subject, text].filter(Boolean).join('\n').trim()
  if (!value)
    throw Error('Email has no readable text. Paste the request instead.')
  return value
}
