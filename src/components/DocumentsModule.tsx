import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  FileText,
  FolderOpen,
  Lock,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  DOCUMENT_ACCESS_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  formatDateBR,
  formatDateTimeBR,
  formatFileSize,
} from '../lib/formatters';
import {
  ContractRecord,
  DocumentRecord,
  PersonRecord,
  ProcessRecord,
  PropertyRecord,
} from '../types/erp';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export function DocumentsModule({ createSignal = 0 }: { createSignal?: number }) {
  const { activeAgency, apiFetch, getAccessToken, can } = useAuth();
  const { notify } = useToast();

  const [items, setItems] = useState<DocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [expiryFilter, setExpiryFilter] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    doc: DocumentRecord;
    objectUrl: string;
  } | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const canUpload = can('documents_write');
  const canDelete = can('documents_write');

  useEffect(() => {
    if (createSignal > 0) {
      setUploadOpen(true);
    }
  }, [createSignal]);

  useEffect(() => {
    return () => {
      if (previewDoc?.objectUrl) {
        URL.revokeObjectURL(previewDoc.objectUrl);
      }
    };
  }, [previewDoc]);

  const loadDocuments = useCallback(async () => {
    if (!activeAgency) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter) params.set('category', categoryFilter);
      if (expiryFilter) params.set('expiryFilter', expiryFilter);

      const data = await apiFetch<{ items: DocumentRecord[] }>(
        `/api/documents?${params.toString()}`,
      );
      setItems(data.items);
    } catch (err: any) {
      notify(err.message || 'Falha ao carregar documentos.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeAgency, apiFetch, categoryFilter, expiryFilter, notify, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => loadDocuments(), 180);
    return () => window.clearTimeout(timer);
  }, [loadDocuments]);

  const fetchAuthorizedBlob = async (doc: DocumentRecord, inline: boolean): Promise<Blob> => {
    const token = await getAccessToken();
    if (!token || !activeAgency) {
      throw new Error('Sessão expirada.');
    }
    const res = await fetch(`/api/documents/${doc.id}/download${inline ? '?inline=1' : ''}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Agency-Id': String(activeAgency.id),
      },
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || 'Não foi possível acessar o arquivo.');
    }
    return await res.blob();
  };

  const handlePreview = async (doc: DocumentRecord) => {
    setDownloadingId(doc.id);
    try {
      const blob = await fetchAuthorizedBlob(doc, true);
      const objectUrl = URL.createObjectURL(blob);
      setPreviewDoc({ doc, objectUrl });
    } catch (err: any) {
      notify(err.message || 'Falha ao visualizar documento.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownload = async (doc: DocumentRecord) => {
    setDownloadingId(doc.id);
    try {
      const blob = await fetchAuthorizedBlob(doc, false);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = doc.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      notify(err.message || 'Falha ao baixar documento.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (doc: DocumentRecord) => {
    try {
      await apiFetch(`/api/documents/${doc.id}`, { method: 'DELETE' });
      notify(`Documento "${doc.title}" excluído.`, 'success');
      loadDocuments();
    } catch (err: any) {
      notify(err.message || 'Erro ao excluir documento.', 'error');
    }
  };

  const expiredCount = items.filter((d) => d.isExpired).length;
  const expiringSoonCount = items.filter((d) => d.isExpiringSoon).length;

  return (
    <div className="space-y-5">
      {(expiredCount > 0 || expiringSoonCount > 0) && !expiryFilter && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {expiredCount > 0 && `${expiredCount} documento(s) vencido(s)`}
              {expiredCount > 0 && expiringSoonCount > 0 && ' · '}
              {expiringSoonCount > 0 && `${expiringSoonCount} documento(s) vencendo nos próximos 30 dias`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {expiredCount > 0 && (
              <button
                type="button"
                onClick={() => setExpiryFilter('expired')}
                className="rounded-md border border-amber-300 dark:border-amber-700 bg-white/70 dark:bg-slate-900/60 px-2.5 py-1 font-medium cursor-pointer"
              >
                Filtrar vencidos
              </button>
            )}
            {expiringSoonCount > 0 && (
              <button
                type="button"
                onClick={() => setExpiryFilter('expiring_soon')}
                className="rounded-md border border-amber-300 dark:border-amber-700 bg-white/70 dark:bg-slate-900/60 px-2.5 py-1 font-medium cursor-pointer"
              >
                Vencendo em 30d
              </button>
            )}
          </div>
        </div>
      )}

      {/* Barra de pesquisa e filtros */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por título ou nome do arquivo..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="">Todas as categorias</option>
            {Object.entries(DOCUMENT_CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={expiryFilter}
            onChange={(e) => setExpiryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
          >
            <option value="">Todas as validades</option>
            <option value="expiring_soon">Vencendo em 30 dias</option>
            <option value="expired">Vencidos</option>
          </select>
        </div>

        {canUpload && (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="h-4 w-4" /> Enviar Documento
          </button>
        )}
      </div>

      {/* Tabela de documentos */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <FolderOpen className="h-9 w-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
              Nenhum documento encontrado
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
              Centralize matrículas, contratos assinados, laudos de vistoria e documentos pessoais
              com controle de validade e restrição de acesso por perfil.
            </p>
            {canUpload && (
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Enviar Primeiro Arquivo
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-3 px-4 text-left font-medium">Documento</th>
                  <th className="py-3 px-4 text-left font-medium">Categoria</th>
                  <th className="py-3 px-4 text-left font-medium">Vínculos</th>
                  <th className="py-3 px-4 text-left font-medium">Acesso</th>
                  <th className="py-3 px-4 text-left font-medium">Validade</th>
                  <th className="py-3 px-4 text-left font-medium">Envio</th>
                  <th className="py-3 px-4 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((doc) => {
                  const canInlinePreview =
                    doc.mimeType === 'application/pdf' ||
                    doc.mimeType.startsWith('image/') ||
                    doc.mimeType === 'text/plain';

                  const links: string[] = [];
                  if (doc.personName) links.push(doc.personName);
                  if (doc.propertyCode) links.push(`Imóvel ${doc.propertyCode}`);
                  if (doc.contractCode) links.push(`Contrato ${doc.contractCode}`);
                  if (doc.processNumber) links.push(doc.processNumber);

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
                          <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>{doc.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 pl-5">
                          {doc.fileName} · <span className="font-mono">{formatFileSize(doc.fileSize)}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium">
                          {DOCUMENT_CATEGORY_LABELS[doc.category] || doc.category}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-300">
                        {links.length > 0 ? links.join(' · ') : 'Arquivo geral da imobiliária'}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Lock className="h-3 w-3" />
                          {DOCUMENT_ACCESS_LABELS[doc.accessLevel] || doc.accessLevel}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        {doc.expiresAt ? (
                          <span
                            className={
                              doc.isExpired
                                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                : doc.isExpiringSoon
                                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                  : 'text-slate-600 dark:text-slate-300'
                            }
                          >
                            {formatDateBR(doc.expiresAt)}
                            {doc.isExpired ? ' (Vencido)' : doc.isExpiringSoon ? ' (Em breve)' : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">Sem validade</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-500 whitespace-nowrap">
                        <div>{doc.uploadedByName || 'Sistema'}</div>
                        <div className="font-mono">{formatDateTimeBR(doc.createdAt)}</div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canInlinePreview && (
                            <button
                              type="button"
                              disabled={downloadingId === doc.id}
                              onClick={() => handlePreview(doc)}
                              title="Visualizar arquivo"
                              className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 cursor-pointer disabled:opacity-40"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={downloadingId === doc.id}
                            onClick={() => handleDownload(doc)}
                            title="Baixar arquivo"
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-40"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDelete(doc)}
                              title="Excluir"
                              className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {uploadOpen && (
        <DocumentUploadModal
          onClose={() => setUploadOpen(false)}
          onSaved={() => {
            setUploadOpen(false);
            loadDocuments();
          }}
        />
      )}

      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-4xl h-[86vh] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-semibold truncate">
                  {previewDoc.doc.title}
                </h3>
                <p className="text-[11px] text-slate-500 truncate">{previewDoc.doc.fileName}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownload(previewDoc.doc)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Baixar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(previewDoc.objectUrl);
                    setPreviewDoc(null);
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 dark:bg-slate-950 flex items-center justify-center overflow-auto p-3">
              {previewDoc.doc.mimeType.startsWith('image/') ? (
                <img
                  src={previewDoc.objectUrl}
                  alt={previewDoc.doc.title}
                  className="max-w-full max-h-full object-contain rounded"
                />
              ) : (
                <iframe
                  src={previewDoc.objectUrl}
                  title={previewDoc.doc.title}
                  className="w-full h-full rounded bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DocumentUploadModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const { notify } = useToast();

  const [peopleList, setPeopleList] = useState<PersonRecord[]>([]);
  const [propertiesList, setPropertiesList] = useState<PropertyRecord[]>([]);
  const [contractsList, setContractsList] = useState<ContractRecord[]>([]);
  const [processesList, setProcessesList] = useState<ProcessRecord[]>([]);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('contract');
  const [accessLevel, setAccessLevel] = useState('all');
  const [expiresAt, setExpiresAt] = useState('');
  const [personId, setPersonId] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [contractId, setContractId] = useState('');
  const [processId, setProcessId] = useState('');
  const [notes, setNotes] = useState('');

  const [fileName, setFileName] = useState('');
  const [mimeType, setMimeType] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [contentBase64, setContentBase64] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: PersonRecord[] }>('/api/people?limit=100'),
      apiFetch<{ items: PropertyRecord[] }>('/api/properties?limit=100'),
      apiFetch<{ items: ContractRecord[] }>('/api/contracts?limit=100'),
      apiFetch<{ items: ProcessRecord[] }>('/api/processes'),
    ])
      .then(([pe, pr, ct, proc]) => {
        setPeopleList(pe.items);
        setPropertiesList(pr.items);
        setContractsList(ct.items);
        setProcessesList(proc.items);
      })
      .catch(() => {});
  }, [apiFetch]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      notify('Formato não permitido. Envie PDF, PNG, JPG, WEBP, DOCX ou TXT.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('O arquivo excede o limite de 5 MB.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setContentBase64(reader.result);
        setFileName(file.name);
        setMimeType(file.type);
        setFileSize(file.size);
        if (!title.trim()) {
          setTitle(file.name.replace(/\.[^/.]+$/, ''));
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contentBase64) {
      notify('Selecione um arquivo antes de enviar.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          category,
          accessLevel,
          expiresAt: expiresAt || null,
          personId: personId ? Number(personId) : null,
          propertyId: propertyId ? Number(propertyId) : null,
          contractId: contractId ? Number(contractId) : null,
          processId: processId ? Number(processId) : null,
          notes: notes || null,
          fileName,
          mimeType,
          contentBase64,
        }),
      });
      notify('Documento armazenado com segurança.', 'success');
      onSaved();
    } catch (err: any) {
      notify(err.message || 'Erro ao enviar documento.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">Enviar Documento ao Repositório</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 px-4 py-6 cursor-pointer hover:border-blue-500 transition-colors">
            <Upload className="h-6 w-6 text-slate-400 mb-2" />
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
              {fileName ? `${fileName} (${formatFileSize(fileSize)})` : 'Selecionar arquivo (máx. 5 MB)'}
            </span>
            <span className="text-[11px] text-slate-400 mt-1">
              Formatos aceitos: PDF, PNG, JPG, WEBP, DOCX ou TXT
            </span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.docx"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Título do Documento *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Matrícula Atualizada Apt 302"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Categoria *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {Object.entries(DOCUMENT_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Nível de Acesso *</label>
              <select
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {Object.entries(DOCUMENT_ACCESS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Data de Validade (opcional)</label>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Vincular Pessoa</label>
              <select
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {peopleList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Vincular Imóvel</label>
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {propertiesList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Vincular Contrato</label>
              <select
                value={contractId}
                onChange={(e) => setContractId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {contractsList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Vincular Processo Administrativo</label>
              <select
                value={processId}
                onChange={(e) => setProcessId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {processesList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.processNumber} — {p.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Observações</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !contentBase64}
              className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-5 py-2 text-sm font-medium text-white cursor-pointer"
            >
              {saving ? 'Enviando...' : 'Salvar Documento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
