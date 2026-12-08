// Public surface of the `knowledge` capability (documents + folders + RAG views).
// Other modules and pages import from here, never from the files underneath.
export { default as documentService } from './api/document';
export { default as folderService } from './api/folder';
export { default as useViewer } from './hooks/useViewer';

export { default as Breadcrumb } from './components/Breadcrumb';
export { default as DocumentCard } from './components/DocumentCard';
export { default as DocumentDetailModal } from './components/DocumentDetailModal';
export { default as DocumentListPanel } from './components/DocumentListPanel';
export { default as DocumentPickerModal } from './components/DocumentPickerModal';
export { default as DocumentSideViewer } from './components/DocumentSideViewer';
export { default as DocumentStatusBadge } from './components/DocumentStatusBadge';
export { default as DocumentTable } from './components/DocumentTable';
export { default as DocumentUploadZone } from './components/DocumentUploadZone';
export { default as FolderCard } from './components/FolderCard';
export { default as KebabMenu } from './components/KebabMenu';
export { default as OcrViewerModal } from './components/OcrViewerModal';

export type { BreadcrumbItem } from './components/Breadcrumb';
