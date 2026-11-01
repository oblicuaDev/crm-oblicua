import { useState } from 'react'
import { useAuth } from '../../context/useAuth'
import { useCrm } from '../../context/CrmContext'
import { useToast } from '../../context/ToastContext'
import { productErrorMessage, type ProductInput } from '../../lib/productRepository'
import { Badge, Button, Card, ConfirmDialog, Drawer, Input, Label, MoneyInput, Textarea } from '../../components/ui'
import { cop } from '../../lib/format'
import type { Product } from '../../types'

const EMPTY: ProductInput = { name: '', code: '', description: '', unit: 'unidad', unitPrice: 0, taxRate: 0, active: true }

/** Catálogo de productos y servicios de la cuenta (facturas y cotizaciones). Todo vive en la base de datos. */
export default function Products() {
  const { profile } = useAuth()
  const { products, configLoading } = useCrm()
  const canEdit = profile?.role === 'superadmin' || profile?.role === 'admin'
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  // null: cerrado; 'new': crear; producto: editar.
  const [editing, setEditing] = useState<Product | 'new' | null>(null)

  const term = search.trim().toLowerCase()
  const visible = products.filter((product) => (showInactive || product.active)
    && (!term || product.name.toLowerCase().includes(term) || product.code?.toLowerCase().includes(term)))

  return <div className="space-y-5 max-w-4xl">
    <div className="flex items-start gap-4">
      <div>
        <h2 className="font-semibold text-navy-700">Productos</h2>
        <p className="text-sm text-navy-500 mt-1 max-w-2xl">
          Productos y servicios que se eligen en las líneas de <strong>facturas</strong> y <strong>cotizaciones</strong>. Al elegirlos se
          copian su nombre, precio e IVA; cambiar el catálogo no modifica los documentos ya registrados. Un producto <em>inactivo</em> deja
          de ofrecerse en documentos nuevos.
        </p>
      </div>
      {canEdit && <Button variant="primary" className="ml-auto shrink-0" onClick={() => setEditing('new')}>Crear producto</Button>}
    </div>

    {!canEdit && <p className="rounded-md bg-tan-100 border border-tan-300 px-4 py-3 text-sm text-tan-700">Solo los administradores de la cuenta pueden crear o editar productos.</p>}

    <div className="flex flex-wrap items-center gap-3">
      <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre o código" aria-label="Buscar productos" className="w-full sm:w-72" />
      <label className="flex items-center gap-2 text-sm text-navy-700">
        <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Mostrar inactivos
      </label>
      <span className="ml-auto text-sm text-navy-500">{products.filter((p) => p.active).length} activos de {products.length}</span>
    </div>

    <Card className="overflow-x-auto"><table className="w-full text-sm min-w-[640px]">
      <thead><tr className="border-b border-border-light text-left text-navy-500">
        <th scope="col" className="py-3 px-4 font-medium">Producto</th>
        <th scope="col" className="py-3 px-4 font-medium">Código</th>
        <th scope="col" className="py-3 px-4 font-medium">Unidad</th>
        <th scope="col" className="py-3 px-4 font-medium text-right">Precio</th>
        <th scope="col" className="py-3 px-4 font-medium text-right">IVA</th>
        <th scope="col" className="py-3 px-4 font-medium">Estado</th>
      </tr></thead>
      <tbody>{visible.map((product) => <tr key={product.id} className="border-b border-border-light last:border-0 hover:bg-canvas">
        <td className="py-3 px-4 max-w-80">
          {canEdit
            ? <button type="button" onClick={() => setEditing(product)} className="font-medium text-link-500 hover:text-link-600 hover:underline text-left">{product.name}</button>
            : <span className="font-medium text-navy-700">{product.name}</span>}
          {product.description && <p className="text-xs text-navy-500 truncate">{product.description}</p>}
        </td>
        <td className="py-3 px-4 text-navy-700">{product.code ?? '—'}</td>
        <td className="py-3 px-4 text-navy-700">{product.unit}</td>
        <td className="py-3 px-4 text-right text-navy-700 whitespace-nowrap">{cop.format(product.unitPrice)}</td>
        <td className="py-3 px-4 text-right text-navy-700">{product.taxRate} %</td>
        <td className="py-3 px-4">{product.active ? <Badge tone="success">Activo</Badge> : <Badge>Inactivo</Badge>}</td>
      </tr>)}</tbody>
    </table>
      {configLoading && <p className="p-8 text-center text-sm text-navy-500">Cargando catálogo…</p>}
      {!configLoading && visible.length === 0 && <p className="p-8 text-center text-sm text-navy-500">
        {products.length ? 'No hay productos que coincidan.' : `Aún no hay productos.${canEdit ? ' Crea el primero para usarlo en facturas y cotizaciones.' : ''}`}
      </p>}
    </Card>

    {editing && <ProductDrawer product={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
  </div>
}

function ProductDrawer({ product, onClose }: { product?: Product; onClose: () => void }) {
  const { addProduct, editProduct, removeProduct } = useCrm()
  const toast = useToast()
  const [form, setForm] = useState<ProductInput>(product ? { ...EMPTY, ...product } : EMPTY)
  const [taxText, setTaxText] = useState(String(form.taxRate))
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const set = (patch: Partial<ProductInput>) => setForm((prev) => ({ ...prev, ...patch }))
  const tax = Number(taxText.replace(',', '.'))
  const valid = form.name.trim() && Number.isFinite(tax) && tax >= 0 && tax <= 100

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    try {
      const input = { ...form, taxRate: tax }
      if (product) await editProduct(product.id, input)
      else await addProduct(input)
      toast.success(product ? 'Producto actualizado' : 'Producto creado', { description: form.name.trim() })
      onClose()
    } catch (cause) {
      toast.error('No se pudo guardar el producto', { description: productErrorMessage(cause) })
    } finally { setBusy(false) }
  }

  async function remove() {
    if (!product) return
    setBusy(true)
    try {
      await removeProduct(product.id)
      toast.success('Producto eliminado', { description: product.name })
      onClose()
    } catch (cause) {
      toast.error('No se pudo eliminar el producto', { description: productErrorMessage(cause) })
      setBusy(false)
    }
  }

  return <Drawer open title={product ? 'Editar producto' : 'Crear producto'} onClose={onClose}
    footer={<div className="flex items-center gap-2">
      {product && <button type="button" onClick={() => setConfirming(true)} disabled={busy} className="text-sm text-danger-500 hover:underline">Eliminar</button>}
      <Button type="button" className="ml-auto" onClick={onClose}>Cancelar</Button>
      <Button type="submit" form="product-form" variant="primary" disabled={!valid || busy}>{busy ? 'Guardando…' : 'Guardar'}</Button>
    </div>}>
    <form id="product-form" onSubmit={save} className="space-y-4">
      <div><Label>Nombre *</Label><Input autoFocus required maxLength={200} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ej. Asesoría visa de turismo" /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Código</Label><Input maxLength={60} value={form.code ?? ''} onChange={(e) => set({ code: e.target.value })} placeholder="Opcional" /></div>
        <div><Label>Unidad</Label><Input maxLength={40} value={form.unit} onChange={(e) => set({ unit: e.target.value })} placeholder="unidad, hora, servicio…" /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Precio unitario (antes de IVA)</Label><MoneyInput value={form.unitPrice} onChange={(value) => set({ unitPrice: value ?? 0 })} aria-label="Precio unitario" /></div>
        <div><Label>IVA (%)</Label><Input inputMode="decimal" value={taxText} onChange={(e) => setTaxText(e.target.value)} aria-invalid={!Number.isFinite(tax) || tax < 0 || tax > 100} /></div>
      </div>
      <div><Label>Descripción</Label><Textarea rows={3} maxLength={2000} value={form.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></div>
      <label className="flex items-center gap-2 text-sm text-navy-700">
        <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} /> Activo (se ofrece en facturas y cotizaciones nuevas)
      </label>
    </form>
    <ConfirmDialog open={confirming} busy={busy} title="Eliminar producto"
      message={<>¿Seguro que quieres eliminar <strong>{product?.name}</strong> del catálogo? Las facturas que ya lo usan conservan sus líneas. Si solo quieres dejar de ofrecerlo, márcalo como inactivo.</>}
      onCancel={() => setConfirming(false)} onConfirm={() => { void remove() }} />
  </Drawer>
}
