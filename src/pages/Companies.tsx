import { useCrm } from '../context/CrmContext'
import NewCompanyDrawer from '../components/NewCompanyDrawer'
import ImportRecordsModal from '../components/ImportRecordsModal'
import CompanyPreviewDrawer from '../components/CompanyPreviewDrawer'
import RecordOwnerSelect from '../components/RecordOwnerSelect'
import RecordListPage, { NameCell, type ListColumn } from '../components/list/RecordListPage'
import { COMPANY_IMPORT } from '../lib/recordExcel'
import { companyInitials } from '../lib/initials'
import { Avatar, formatDateTime } from '../components/ui'
import type { Company } from '../types'

export default function Companies() {
  const { companies, users, companyLoading, companyError, importCompanies } = useCrm()
  const columns: ListColumn<Company>[] = [
    {
      key: 'name', label: 'Nombre de la empresa', sortValue: (c) => c.name,
      render: (c, { openPreview }) => <NameCell to={`/companies/${c.id}`} label={c.name} onPreview={openPreview}
        avatar={<Avatar initials={companyInitials(c.name)} size="md" />} />,
    },
    {
      key: 'domain', label: 'Dominio web', sortValue: (c) => c.domain,
      render: (c) => <a href={`https://${c.domain}`} target="_blank" rel="noopener noreferrer" className="hover:text-teal-600 hover:underline">{c.domain}</a>,
    },
    {
      key: 'owner', label: 'Propietario', className: 'py-2 px-4',
      sortValue: (c) => users.find((user) => user.id === c.ownerId)?.name ?? '',
      render: (c) => <RecordOwnerSelect objectType="company" recordId={c.id} />,
    },
    {
      key: 'lastActivityAt', label: 'Fecha de última actividad', className: 'py-3 px-4 text-navy-500',
      sortValue: (c) => c.lastActivityAt ?? '',
      render: (c) => (c.lastActivityAt ? formatDateTime(c.lastActivityAt) : '—'),
    },
    { key: 'createdAt', label: 'Fecha de creación', className: 'py-3 px-4 text-navy-500', render: (c) => formatDateTime(c.createdAt) },
  ]

  return <RecordListPage<Company>
    objectType="company" title="Empresas" subtitle="Clientes y prospectos con los que trabaja tu equipo." plural="empresas"
    addLabel="Agregar empresas" ownerLabel="Propietario de la empresa"
    records={companies} loading={companyLoading} error={companyError}
    searchPlaceholder="Buscar por nombre o dominio"
    searchText={(c) => `${c.name} ${c.domain}`}
    columns={columns}
    emptyMessage="Aún no hay empresas. Agrega la primera para comenzar."
    renderCreate={(open, onClose) => <NewCompanyDrawer open={open} onClose={onClose} />}
    renderImport={(open, onClose) => <ImportRecordsModal open={open} onClose={onClose} objectType="company" config={COMPANY_IMPORT}
      existing={{ domain: new Set(companies.map((c) => c.domain)) }}
      onImport={(rows, onProgress) => importCompanies(rows.map(({ base, values }) => ({ domain: base.domain, name: base.name, values })), onProgress)} />}
    renderPreview={(id, onClose) => <CompanyPreviewDrawer companyId={id} onClose={onClose} />}
  />
}
