import { getAdminOverviewData, type AdminOverviewData, type Database } from '@mera/db';

export interface AdminOverview extends AdminOverviewData {
  generatedAt: string;
}

export async function getAdminOverview(db: Database): Promise<AdminOverview> {
  const data = await getAdminOverviewData(db);
  return { generatedAt: new Date().toISOString(), ...data };
}
