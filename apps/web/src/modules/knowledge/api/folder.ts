import { trpcClient } from '@/lib/trpc';
import type { Folder, FolderContents } from '@mera/types';

class FolderService {
  async createFolder(parentId: string | null, name: string): Promise<Folder> {
    return trpcClient.knowledge.folderCreate.mutate({ parentId, name });
  }

  async getFolderContents(parentId: string | null): Promise<FolderContents> {
    return trpcClient.knowledge.folderContents.query({ parentId });
  }

  async renameFolder(folderId: string, name: string): Promise<Folder> {
    return trpcClient.knowledge.folderRename.mutate({ folderId, name });
  }

  async deleteFolder(folderId: string): Promise<void> {
    await trpcClient.knowledge.folderDelete.mutate({ folderId });
  }
}

export default new FolderService();
