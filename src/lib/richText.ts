/** Etiquetas permitidas en notas: negrita, cursiva, subrayado, enlaces, saltos y listas. */
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'A', 'BR', 'P', 'DIV', 'UL', 'OL', 'LI'])
const SAFE_URL = /^(https?:|mailto:)/i
const MENTION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Sanea HTML con lista blanca: descarta scripts, estilos, atributos y URLs no seguras. */
export function sanitizeRichText(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const root = doc.body.firstElementChild as HTMLElement

  function clean(node: Node) {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue
      if (child.nodeType !== Node.ELEMENT_NODE) { child.remove(); continue }
      const element = child as HTMLElement
      // Mención a una persona del equipo: <span data-mention="<id>">@Nombre</span>, solo texto adentro.
      const mention = element.tagName === 'SPAN' ? element.getAttribute('data-mention') : null
      if (mention && MENTION_ID.test(mention)) {
        const text = element.textContent ?? ''
        for (const attribute of [...element.attributes]) element.removeAttribute(attribute.name)
        element.setAttribute('data-mention', mention.toLowerCase())
        element.textContent = text
        continue
      }
      if (!ALLOWED.has(element.tagName)) {
        // Conserva el texto de etiquetas no permitidas (p. ej. <span>), salvo script/style.
        if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(element.tagName)) { element.remove(); continue }
        clean(element)
        element.replaceWith(...element.childNodes)
        continue
      }
      const href = element.getAttribute('href')
      for (const attribute of [...element.attributes]) element.removeAttribute(attribute.name)
      if (element.tagName === 'A') {
        if (href && SAFE_URL.test(href.trim())) {
          element.setAttribute('href', href.trim())
          element.setAttribute('target', '_blank')
          element.setAttribute('rel', 'noopener noreferrer')
        } else {
          element.replaceWith(...element.childNodes)
          continue
        }
      }
      clean(element)
    }
  }

  clean(root)
  return root.innerHTML.trim()
}

/** Texto visible de un HTML, para validar que la nota no esté vacía. */
export function richTextPlain(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? ''
}

/** Texto que trae etiquetas HTML (p. ej. descripciones de tareas importadas de HubSpot). */
export function looksLikeHtml(text: string): boolean {
  return /<\/?(p|div|br|span|strong|b|i|em|u|a|ul|ol|li|table|tr|td|font|h[1-6])\b[^>]*>/i.test(text)
}

/** HTML a texto plano conservando los saltos de línea de párrafos, listas y <br>. */
export function htmlToPlainText(html: string): string {
  const marked = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
  const text = new DOMParser().parseFromString(marked, 'text/html').body.textContent ?? ''
  return text.replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}
