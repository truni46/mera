import type { ChatModelCatalog } from '../types';

const API_BASE_URL: string = import.meta.env.VITE_WEBAPI_URL || '/webapi';

/** Models the server accepts for a chat turn; credentials stay server-side. */
class ModelService {
  async list(): Promise<ChatModelCatalog> {
    const response = await fetch(`${API_BASE_URL}/chat/models`, { credentials: 'include' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    return (await response.json()) as ChatModelCatalog;
  }
}

export default new ModelService();
