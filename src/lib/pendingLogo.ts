// Conserva solo el logo, nunca contraseñas ni tokens, durante la confirmación de correo.
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('oblicua-onboarding', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('logos')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('No se pudo conservar el logo en este navegador.'))
  })
}

export async function pendingLogo(action: 'read' | 'save' | 'remove', userId: string, file?: File): Promise<File | undefined> {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('logos', action === 'read' ? 'readonly' : 'readwrite')
      const store = transaction.objectStore('logos')
      const request = action === 'read' ? store.get(userId) : action === 'save' ? store.put(file, userId) : store.delete(userId)
      transaction.oncomplete = () => resolve(action === 'read' ? request.result : undefined)
      transaction.onerror = () => reject(new Error('No se pudo conservar el logo. Puedes subirlo al ingresar.'))
      transaction.onabort = () => reject(new Error('La operación del logo fue interrumpida.'))
    })
  } finally {
    db.close()
  }
}
