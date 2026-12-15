import type { ModelCatalog } from '../types';

const API_BASE_URL: string = import.meta.env.VITE_WEBAPI_URL || '/webapi';

/** The provider catalog available to the signed-in user; credentials stay server-side. */
class ModelService {
  async list(): Promise<ModelCatalog> {
    const response = await fetch(`${API_BASE_URL}/models`, {
      cache: 'no-store',
      credentials: 'include',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    return (await response.json()) as ModelCatalog;
  }
}

export default new ModelService();
