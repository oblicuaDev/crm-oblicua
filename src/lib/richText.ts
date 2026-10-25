/** Etiquetas permitidas en notas: negrita, cursiva, subrayado, enlaces y saltos. */
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'A', 'BR', 'P', 'DIV'])
const SAFE_URL = /^(https?:|mailto:)/i

/** Sanea HTML con lista blanca: descarta scripts, estilos, atributos y URLs no seguras. */
export function sanitizeRichText(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const root = doc.body.firstElementChild as HTMLElement

  function clean(node: Node) {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue
      if (child.nodeType !== Node.ELEMENT_NODE) { child.remove(); continue }
      const element = child as HTMLElement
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
