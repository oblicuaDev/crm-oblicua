import { useEffect, useRef } from 'react'

export default function LogoPreview({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    if (image.current) image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <img ref={image} alt="Vista previa del logo de la empresa" className="w-20 h-20 object-contain rounded border border-border-light" />
}
