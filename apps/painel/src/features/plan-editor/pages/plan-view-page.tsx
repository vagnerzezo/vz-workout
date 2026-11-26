import { Navigate, useLocation, useParams } from 'react-router'
import { PlanEditor } from './plan-editor-page'

/** /fichas/:id — a ficha só para leitura. Link antigo com ?aluno= vai para o editor da cópia do aluno. */
export default function PlanViewPage() {
  const { id = '' } = useParams()
  const { search } = useLocation()
  if (new URLSearchParams(search).has('aluno')) return <Navigate to={`/fichas/${id}/editar${search}`} replace />
  return <PlanEditor readOnly />
}
