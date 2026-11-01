import { useEffect, useState } from 'react'
import { useCrm } from '../context/CrmContext'
import NewCompanyDrawer from '../components/NewCompanyDrawer'
import ImportRecordsModal from '../components/ImportRecordsModal'
import CompanyPreviewDrawer from '../components/CompanyPreviewDrawer'
import RecordOwnerSelect from '../components/RecordOwnerSelect'
import RecordListPage, { NameCell, type ListColumn } from '../components/list/RecordListPage'
import { COMPANY_IMPORT } from '../lib/recordExcel'
import { loadCompanyDomains } from '../lib/recordQueries'
import { companyInitials } from '../lib/initials'
import { Avatar } from '../components/ui'
import { formatDateTime } from '../lib/format'
import type { Company } from '../types'

export default function Companies() {
  const { importCompanies } = useCrm()
  // Dominios existentes para marcar duplicados al importar; solo al abrir la importación.
  const [domains, setDomains] = useState<Set<string> | null>(null)
  const columns: ListColumn<Company>[] = [
    {
      key: 'name', label: 'Nombre de la empresa', sortable: true,
      render: (c, { openPreview }) => <NameCell to={`/companies/${c.id}`} label={c.name} onPreview={openPreview}
        avatar={<Avatar initials={companyInitials(c.name)} size="md" />} />,
    },
    {
      key: 'domain', label: 'Dominio web', sortable: true,
      render: (c) => <a href={`https://${c.domain}`} target="_blank" rel="noopener noreferrer" className="hover:text-link-600 hover:underline">{c.domain}</a>,
    },
    {
      key: 'owner', label: 'Propietario', className: 'py-2 px-4',
      sortable: true,
      render: (c) => <RecordOwnerSelect objectType="company" recordId={c.id} />,
    },
    {
      key: 'lastActivityAt', label: 'Fecha de última actividad', className: 'py-3 px-4 text-navy-500',
      sortable: true,
      render: (c) => (c.lastActivityAt ? formatDateTime(c.lastActivityAt) : '—'),
    },
    { key: 'createdAt', label: 'Fecha de creación', className: 'py-3 px-4 text-navy-500', render: (c) => formatDateTime(c.createdAt) },
  ]

  return <RecordListPage
    objectType="company" title="Empresas" subtitle="Clientes y prospectos con los que trabaja tu equipo." plural="empresas" allLabel="Todas las empresas" mineLabel="Mis empresas"
    addLabel="Agregar empresas" ownerLabel="Propietario de la empresa"
    searchPlaceholder="Buscar en todos los campos"
    columns={columns}
    emptyMessage="Aún no hay empresas. Agrega la primera para comenzar."
    renderCreate={(open, onClose) => <NewCompanyDrawer open={open} onClose={onClose} />}
    renderImport={(open, onClose) => <CompanyImport open={open} onClose={onClose} domains={domains} setDomains={setDomains} importCompanies={importCompanies} />}
    renderPreview={(id, onClose) => <CompanyPreviewDrawer companyId={id} onClose={onClose} />}
  />
}

function CompanyImport({ open, onClose, domains, setDomains, importCompanies }: {
  open: boolean
  onClose: () => void
  domains: Set<string> | null
  setDomains: (domains: Set<string>) => void
  importCompanies: ReturnType<typeof useCrm>['importCompanies']
}) {
  useEffect(() => {
    if (open) void loadCompanyDomains().then(setDomains).catch(() => undefined)
  }, [open, setDomains])
  return <ImportRecordsModal open={open} onClose={onClose} objectType="company" config={COMPANY_IMPORT}
      existing={{ domain: domains ?? new Set() }}
      onImport={(rows, onProgress) => importCompanies(rows.map(({ base, values }) => ({ domain: base.domain, name: base.name, values })), onProgress)} />
}
