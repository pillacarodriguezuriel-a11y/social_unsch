'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  FolderOpen,
  Download,
  Upload,
  ThumbsUp,
  Coins,
  X,
  Search,
  Info,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  FileText,
} from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../../components/ui/Button';
import { Alert } from '../../../components/ui/Alert';
import { useCatalogs } from '../../lib/useCatalogs';
import { resolveMediaUrl, uploadMediaBlob } from '../../lib/media-upload';

interface WikiFileItem {
  id: string;
  owner_id: string;
  owner_name: string;
  faculty_id: number | null;
  faculty_name: string | null;
  school_id: number;
  school_name: string | null;
  course_name: string | null;
  academic_cycle: number;
  material_type: string;
  title: string;
  description: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  original_filename: string | null;
  votes_count: number;
  voted_by_me: boolean;
  downloaded_this_semester: boolean;
  credit_cost: number;
  created_at: string;
}

const MATERIAL_TYPES = [
  { value: 'apuntes', label: 'Apuntes' },
  { value: 'examen', label: 'Examen pasado' },
  { value: 'practica', label: 'Práctica / Laboratorio' },
  { value: 'guia', label: 'Guía / Sílabo' },
  { value: 'proyecto', label: 'Proyecto / Informe' },
  { value: 'libro', label: 'Libro / Material de lectura' },
  { value: 'otro', label: 'Otro' },
];

const MAX_WIKI_BYTES = 10 * 1024 * 1024;
const ALLOWED_ACCEPT =
  '.pdf,.docx,.pptx,.xlsx,.txt,.md,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain,text/markdown,image/png,image/jpeg,image/webp';

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function generateIdemKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function WikiFilesPage() {
  const { catalog, status: catalogStatus } = useCatalogs();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [currentUserId, setCurrentUserId] = useState('');
  const [files, setFiles] = useState<WikiFileItem[]>([]);
  const [credits, setCredits] = useState<number>(0);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, has_more: false });

  // Filtros
  const [facultyId, setFacultyId] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [materialType, setMaterialType] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);

  const [loading, setLoading] = useState(true);
  const [alertInfo, setAlertInfo] = useState<{ title: string; description: string; variant: 'info' | 'warning' | 'error' } | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Modal subida / edición
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingFile, setEditingFile] = useState<WikiFileItem | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [courseName, setCourseName] = useState('');
  const [formSchoolId, setFormSchoolId] = useState('');
  const [formCycle, setFormCycle] = useState(3);
  const [formMaterialType, setFormMaterialType] = useState('apuntes');
  const [formCost, setFormCost] = useState(1);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('user');
        if (raw) setCurrentUserId(JSON.parse(raw)?.id || '');
      } catch {
        // ignorar
      }
    }
  }, []);

  const fetchFiles = useCallback(
    async (pageNum: number = 1) => {
      setLoading(true);
      try {
        const params: Record<string, string | number> = { page: pageNum, limit: 15 };
        if (facultyId) params.faculty_id = facultyId;
        if (schoolId) params.school_id = schoolId;
        if (materialType) params.material_type = materialType;
        if (searchQuery.trim()) params.q = searchQuery.trim();
        if (onlyMine) params.mine = 'true';

        const res = await api.get('/wiki/files', { params });
        setFiles(res.data?.data || []);
        setCredits(Number(res.data?.credits_balance ?? 0));
        setPagination(
          res.data?.pagination || { page: pageNum, limit: 15, total: 0, has_more: false }
        );
      } catch (err: any) {
        setAlertInfo({
          title: 'Error de carga',
          description: err.response?.data?.message || 'No se pudo cargar el repositorio Wiki-Files.',
          variant: 'error',
        });
      } finally {
        setLoading(false);
      }
    },
    [facultyId, schoolId, materialType, searchQuery, onlyMine]
  );

  useEffect(() => {
    const t = setTimeout(() => fetchFiles(1), 150);
    return () => clearTimeout(t);
  }, [fetchFiles]);

  const openUploadModal = () => {
    setEditingFile(null);
    setSelectedFile(null);
    setUploadProgress(0);
    setTitle('');
    setDescription('');
    setCourseName('');
    setFormSchoolId(schoolId || (catalog?.schools[0] ? String(catalog.schools[0].id) : ''));
    setFormCycle(3);
    setFormMaterialType('apuntes');
    setFormCost(1);
    setIsModalOpen(true);
  };

  const openEditModal = (file: WikiFileItem) => {
    setEditingFile(file);
    setSelectedFile(null);
    setTitle(file.title);
    setDescription(file.description || '');
    setCourseName(file.course_name || '');
    setFormSchoolId(String(file.school_id));
    setFormCycle(file.academic_cycle);
    setFormMaterialType(file.material_type);
    setFormCost(file.credit_cost);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setAlertInfo(null);

    if (!editingFile) {
      if (!selectedFile) {
        setAlertInfo({
          title: 'Archivo requerido',
          description: 'Selecciona un archivo académico válido (máx. 10 MB).',
          variant: 'error',
        });
        return;
      }
      if (selectedFile.size > MAX_WIKI_BYTES) {
        setAlertInfo({
          title: 'Archivo demasiado grande',
          description: 'El archivo supera el límite máximo configurable de 10 MB.',
          variant: 'error',
        });
        return;
      }
      if (!formSchoolId) {
        setAlertInfo({
          title: 'Escuela profesional requerida',
          description: 'Selecciona la escuela profesional correspondiente.',
          variant: 'error',
        });
        return;
      }
    }

    setSaving(true);
    try {
      if (editingFile) {
        await api.patch(`/wiki/files/${editingFile.id}`, {
          title: title.trim(),
          description: description.trim(),
          course_name: courseName.trim(),
          academic_cycle: formCycle,
          material_type: formMaterialType,
          credit_cost: formCost,
        });
        setAlertInfo({
          title: 'Metadatos actualizados',
          description: 'Los datos del documento se guardaron correctamente.',
          variant: 'info',
        });
      } else {
        const uploaded = await uploadMediaBlob({
          blob: selectedFile!,
          filename: selectedFile!.name,
          purpose: 'wiki_document',
          onProgress: setUploadProgress,
        });

        const res = await api.post('/wiki/files', {
          media_object_id: uploaded.id,
          title: title.trim(),
          description: description.trim(),
          course_name: courseName.trim(),
          school_id: Number(formSchoolId),
          academic_cycle: formCycle,
          material_type: formMaterialType,
          credit_cost: formCost,
        });

        setCredits(Number(res.data?.data?.credits_balance ?? credits));
        setAlertInfo({
          title: 'Aporte publicado',
          description: res.data?.data?.message || 'Documento publicado correctamente.',
          variant: 'info',
        });
      }

      setIsModalOpen(false);
      await fetchFiles(1);
    } catch (err: any) {
      setAlertInfo({
        title: 'Error en la operación',
        description: err.response?.data?.message || err?.message || 'No se pudo completar la operación.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
      setUploadProgress(0);
    }
  };

  const handleDownload = async (file: WikiFileItem) => {
    if (downloadingId) return;
    setDownloadingId(file.id);
    setAlertInfo(null);
    const idemKey = generateIdemKey(`dl-${file.id}`);

    try {
      const res = await api.post(`/wiki/files/${file.id}/download`, {
        idempotency_key: idemKey,
      });
      const data = res.data.data;
      setCredits(Number(data.credits_balance ?? credits));

      const fullUrl = resolveMediaUrl(data.download_url);
      const link = document.createElement('a');
      link.href = fullUrl;
      link.setAttribute('download', data.original_filename || file.title);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setAlertInfo({
        title: 'Descarga autorizada',
        description:
          data.credits_charged > 0
            ? `Se descontó ${data.credits_charged} crédito(s) en PostgreSQL. Re-descargas durante el mismo semestre son gratuitas.`
            : 'Descarga sin costo (archivo propio, gratuito o ya adquirido este semestre).',
        variant: 'info',
      });
      await fetchFiles(pagination.page);
    } catch (err: any) {
      setAlertInfo({
        title: 'No se pudo descargar',
        description: err.response?.data?.message || 'Error al autorizar la descarga.',
        variant: 'error',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleVote = async (fileId: string) => {
    try {
      const res = await api.post(`/wiki/files/${fileId}/vote`);
      const { voted, votes_count } = res.data.data;
      setFiles((prev) =>
        prev.map((f) => (f.id === fileId ? { ...f, voted_by_me: voted, votes_count } : f))
      );
    } catch (err: any) {
      setAlertInfo({
        title: 'Error',
        description: err.response?.data?.message || 'No se pudo registrar tu voto.',
        variant: 'error',
      });
    }
  };

  const handleDelete = async (file: WikiFileItem) => {
    if (!window.confirm(`¿Eliminar "${file.title}" del repositorio?`)) return;
    try {
      await api.delete(`/wiki/files/${file.id}`);
      setAlertInfo({
        title: 'Documento eliminado',
        description: 'El archivo fue retirado del catálogo.',
        variant: 'info',
      });
      await fetchFiles(pagination.page);
    } catch (err: any) {
      setAlertInfo({
        title: 'Error',
        description: err.response?.data?.message || 'No se pudo eliminar el documento.',
        variant: 'error',
      });
    }
  };

  const filteredSchools = (catalog?.schools || []).filter(
    (s) => !facultyId || String(s.faculty_id) === facultyId
  );

  return (
    <div className="flex flex-col gap-6 text-left max-w-6xl mx-auto">
      {/* Cabecera */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-secondary/15 pb-4">
        <div>
          <h1 className="text-xl font-black text-primary flex items-center gap-2 tracking-tight">
            <FolderOpen className="w-6 h-6 text-primary" />
            Wiki-Banco de Archivos
          </h1>
          <p className="text-xs text-neutral-gray font-medium">
            Repositorio académico persistente con almacenamiento compartido, cuotas en servidor y saldo real de créditos en PostgreSQL.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="bg-white border border-secondary/20 rounded-2xl py-2 px-3.5 shadow-sm flex items-center gap-2.5">
            <Coins className="w-4 h-4 text-primary" />
            <div>
              <span className="text-[10px] font-bold text-neutral-gray block uppercase">Tus Créditos</span>
              <span className="text-sm font-black text-primary">{credits} cr</span>
            </div>
          </div>

          <Button
            type="button"
            onClick={openUploadModal}
            className="w-auto py-2.5 px-4 text-xs flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            Subir Archivo
          </Button>
        </div>
      </div>

      {alertInfo && (
        <Alert title={alertInfo.title} description={alertInfo.description} variant={alertInfo.variant} />
      )}

      {/* Aviso transparente sobre formatos y seguridad */}
      <div className="p-3.5 bg-surface border border-secondary/15 rounded-xl flex gap-2.5 text-[11px] text-neutral-gray font-medium">
        <Info className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
        <p>
          <strong>Formatos admitidos (máx. 10 MB):</strong> PDF, DOCX, PPTX, XLSX, TXT, MD, PNG, JPG y WebP. Se bloquean ejecutables, HTML activo, SVG y documentos con macros. Los archivos PDF/Office se conservan intactos para preservar su estructura y firmas digitales (no existe escaneo antivirus automático).
        </p>
      </div>

      {/* Filtros reales */}
      <div className="bg-white border border-secondary/15 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 shadow-sm">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-neutral-gray absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Buscar documentos académicos"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por título, curso o descripción..."
            className="w-full bg-surface/50 border border-secondary/15 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-primary"
          />
        </div>

        <select
          aria-label="Filtrar por facultad"
          value={facultyId}
          disabled={catalogStatus !== 'ready'}
          onChange={(e) => {
            setFacultyId(e.target.value);
            setSchoolId('');
          }}
          className="bg-surface/50 border border-secondary/15 rounded-xl px-3 py-2 text-xs font-bold text-primary"
        >
          <option value="">Todas las facultades</option>
          {(catalog?.faculties || []).map((f) => (
            <option key={f.id} value={String(f.id)}>{f.name}</option>
          ))}
        </select>

        <select
          aria-label="Filtrar por escuela"
          value={schoolId}
          disabled={catalogStatus !== 'ready'}
          onChange={(e) => setSchoolId(e.target.value)}
          className="bg-surface/50 border border-secondary/15 rounded-xl px-3 py-2 text-xs font-bold text-primary"
        >
          <option value="">Todas las escuelas</option>
          {filteredSchools.map((s) => (
            <option key={s.id} value={String(s.id)}>{s.name}</option>
          ))}
        </select>

        <select
          aria-label="Filtrar por tipo de material"
          value={materialType}
          onChange={(e) => setMaterialType(e.target.value)}
          className="bg-surface/50 border border-secondary/15 rounded-xl px-3 py-2 text-xs font-bold text-primary"
        >
          <option value="">Todos los materiales</option>
          {MATERIAL_TYPES.map((mt) => (
            <option key={mt.value} value={mt.value}>{mt.label}</option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 text-xs font-bold text-primary cursor-pointer">
          <input
            type="checkbox"
            checked={onlyMine}
            onChange={(e) => setOnlyMine(e.target.checked)}
            className="accent-primary"
          />
          Solo mis aportes
        </label>
      </div>

      {/* Tabla / Lista de documentos */}
      {loading ? (
        <div className="bg-white border border-secondary/15 rounded-2xl p-12 text-center text-xs font-bold text-neutral-gray">
          Cargando repositorio académico...
        </div>
      ) : files.length === 0 ? (
        <div className="bg-white border border-secondary/15 rounded-2xl p-12 text-center flex flex-col items-center gap-3">
          <FileText className="w-10 h-10 text-secondary/40" />
          <h3 className="text-sm font-black text-primary">No hay archivos académicos disponibles</h3>
          <p className="text-xs text-neutral-gray max-w-sm">
            Sube el primer aporte para esta escuela o curso y gana +2 créditos por contenido único validado.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-secondary/15 rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-surface border-b border-secondary/10 font-black text-primary uppercase">
                  <th className="py-3 px-4">Documento</th>
                  <th className="py-3 px-4">Curso / Escuela</th>
                  <th className="py-3 px-4">Autor / Fecha</th>
                  <th className="py-3 px-4 text-center">Votos</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-secondary/10">
                {files.map((file) => {
                  const isOwner = currentUserId === file.owner_id;
                  return (
                    <tr key={file.id} className="hover:bg-surface/40">
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-extrabold text-primary">{file.title}</span>
                          {file.description && (
                            <span className="text-[11px] text-neutral-gray line-clamp-1">{file.description}</span>
                          )}
                          <span className="text-[10px] text-secondary font-bold">
                            {file.material_type.toUpperCase()} · {formatBytes(file.file_size_bytes)} · Ciclo {file.academic_cycle}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col">
                          <span className="font-bold text-primary">{file.course_name || 'Curso general'}</span>
                          <span className="text-[11px] text-neutral-gray">{file.school_name || 'UNSCH'}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col">
                          <span className="font-bold text-primary">{file.owner_name}</span>
                          <span className="text-[10px] text-neutral-gray">
                            {new Date(file.created_at).toLocaleDateString('es-PE')}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          aria-label={`Votar por ${file.title}`}
                          onClick={() => handleVote(file.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-bold cursor-pointer ${
                            file.voted_by_me
                              ? 'bg-primary/10 text-primary border-primary/30'
                              : 'bg-white text-neutral-gray border-secondary/20 hover:text-primary'
                          }`}
                        >
                          <ThumbsUp className="w-3 h-3" /> {file.votes_count}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={downloadingId === file.id}
                            onClick={() => handleDownload(file)}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer disabled:opacity-50 ${
                              isOwner || file.downloaded_this_semester || file.credit_cost === 0
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-primary text-surface'
                            }`}
                          >
                            <Download className="w-3.5 h-3.5" />
                            {downloadingId === file.id
                              ? '...'
                              : isOwner || file.downloaded_this_semester || file.credit_cost === 0
                                ? 'Descargar (0 cr)'
                                : `Descargar (-${file.credit_cost} cr)`}
                          </button>

                          {isOwner && (
                            <>
                              <button
                                type="button"
                                aria-label="Editar metadatos"
                                onClick={() => openEditModal(file)}
                                className="p-1.5 rounded-lg border border-secondary/20 text-neutral-gray hover:text-primary cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Eliminar archivo"
                                onClick={() => handleDelete(file)}
                                className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Paginación */}
      <div className="flex items-center justify-between bg-white border border-secondary/15 rounded-xl px-4 py-2.5 text-xs font-bold text-neutral-gray">
        <span>
          Página {pagination.page} · {pagination.total} documento(s)
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pagination.page <= 1 || loading}
            onClick={() => fetchFiles(pagination.page - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-secondary/20 text-primary disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Anterior
          </button>
          <button
            type="button"
            disabled={!pagination.has_more || loading}
            onClick={() => fetchFiles(pagination.page + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-secondary/20 text-primary disabled:opacity-40 cursor-pointer"
          >
            Siguiente <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Modal Subir / Editar */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingFile ? 'Editar documento' : 'Subir documento académico'}
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto flex flex-col gap-4">
            <div className="flex justify-between items-center border-b border-secondary/10 pb-3">
              <h3 className="text-sm font-black text-primary">
                {editingFile ? 'Editar Metadatos del Documento' : 'Subir Aporte Académico'}
              </h3>
              <button type="button" aria-label="Cerrar formulario" onClick={() => setIsModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3 text-xs">
              {!editingFile && (
                <div className="flex flex-col gap-1">
                  <label htmlFor="wiki-file-input" className="text-[11px] font-bold text-neutral-gray uppercase">
                    Archivo (PDF, DOCX, PPTX, XLSX, TXT, MD, PNG/JPG/WebP · máx. 10 MB)
                  </label>
                  <input
                    id="wiki-file-input"
                    ref={fileInputRef}
                    type="file"
                    required
                    accept={ALLOWED_ACCEPT}
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="border border-secondary/20 rounded-xl p-2 text-xs text-primary"
                  />
                  {selectedFile && (
                    <span className="text-[11px] text-secondary font-bold">
                      Seleccionado: {selectedFile.name} ({formatBytes(selectedFile.size)})
                    </span>
                  )}
                  {uploadProgress > 0 && (
                    <div className="w-full h-1.5 bg-surface rounded-full overflow-hidden">
                      <div className="h-full bg-primary transition-all" style={{ width: `${uploadProgress}%` }} />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-1">
                <label htmlFor="wiki-title" className="text-[11px] font-bold text-neutral-gray uppercase">Título</label>
                <input
                  id="wiki-title"
                  type="text"
                  required
                  minLength={4}
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Examen Parcial Resuelto 2026-I - Base de Datos"
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="wiki-course" className="text-[11px] font-bold text-neutral-gray uppercase">Curso</label>
                <input
                  id="wiki-course"
                  type="text"
                  required
                  minLength={2}
                  maxLength={150}
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  placeholder="Ej. Base de Datos II"
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="wiki-desc" className="text-[11px] font-bold text-neutral-gray uppercase">Descripción</label>
                <textarea
                  id="wiki-desc"
                  rows={2}
                  maxLength={1500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary resize-none"
                />
              </div>

              {!editingFile && (
                <div className="flex flex-col gap-1">
                  <label htmlFor="wiki-school" className="text-[11px] font-bold text-neutral-gray uppercase">
                    Escuela Profesional
                  </label>
                  <select
                    id="wiki-school"
                    required
                    value={formSchoolId}
                    onChange={(e) => setFormSchoolId(e.target.value)}
                    className="border border-secondary/20 rounded-xl px-3 py-2 font-bold text-primary"
                  >
                    <option value="">Selecciona una escuela</option>
                    {(catalog?.schools || []).map((s) => (
                      <option key={s.id} value={String(s.id)}>{s.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="wiki-type" className="text-[11px] font-bold text-neutral-gray uppercase">Tipo</label>
                  <select
                    id="wiki-type"
                    value={formMaterialType}
                    onChange={(e) => setFormMaterialType(e.target.value)}
                    className="border border-secondary/20 rounded-xl px-2.5 py-2 font-bold text-primary"
                  >
                    {MATERIAL_TYPES.map((mt) => (
                      <option key={mt.value} value={mt.value}>{mt.label}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="wiki-cycle" className="text-[11px] font-bold text-neutral-gray uppercase">Ciclo</label>
                  <input
                    id="wiki-cycle"
                    type="number"
                    min={1}
                    max={10}
                    value={formCycle}
                    onChange={(e) => setFormCycle(Number(e.target.value))}
                    className="border border-secondary/20 rounded-xl px-2.5 py-2 font-semibold text-primary"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="wiki-cost" className="text-[11px] font-bold text-neutral-gray uppercase">Costo (cr)</label>
                  <select
                    id="wiki-cost"
                    value={formCost}
                    onChange={(e) => setFormCost(Number(e.target.value))}
                    className="border border-secondary/20 rounded-xl px-2.5 py-2 font-bold text-primary"
                  >
                    <option value={1}>1 crédito</option>
                    <option value={0}>0 (Gratis)</option>
                  </select>
                </div>
              </div>

              <Button type="submit" disabled={saving} className="mt-2 py-2.5 text-xs flex items-center justify-center gap-1.5">
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                {saving ? 'Procesando...' : editingFile ? 'Guardar Cambios' : 'Subir y Publicar'}
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
