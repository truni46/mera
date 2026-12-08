import type { DocumentItem } from './document';

export interface Folder {
  id: string;
  userId?: string | null;
  parentId?: string | null;
  name: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface FolderContents {
  folders: Folder[];
  documents: DocumentItem[];
}
